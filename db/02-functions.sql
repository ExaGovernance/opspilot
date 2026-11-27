-- =====================================================================
-- OpsPilot - 02: funções de escrita (RPC)
-- Toda escrita passa por aqui: valida os dados, aplica as regras de
-- negócio e mantém o histórico consistente. Chamadas pelo n8n com o
-- papel "automacao" via POST /rpc/<funcao>.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Localiza ou cria um lead por e-mail ou telefone
-- ---------------------------------------------------------------------
CREATE FUNCTION core.upsert_lead(
  p_nome text, p_email text, p_telefone text, p_origem text, p_consentimento boolean
) RETURNS core.leads
LANGUAGE plpgsql AS $$
DECLARE
  v core.leads;
BEGIN
  p_email    := nullif(lower(trim(p_email)), '');
  p_telefone := nullif(regexp_replace(coalesce(p_telefone,''), '[^0-9+]', '', 'g'), '');

  IF p_email IS NULL AND p_telefone IS NULL THEN
    RAISE EXCEPTION 'lead sem e-mail e sem telefone' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v FROM core.leads
   WHERE (p_email IS NOT NULL AND email = p_email)
      OR (p_telefone IS NOT NULL AND telefone = p_telefone)
   ORDER BY id LIMIT 1;

  IF NOT FOUND THEN
    INSERT INTO core.leads (nome, email, telefone, origem, consentimento_whatsapp)
    VALUES (coalesce(nullif(trim(p_nome),''), 'Sem nome'), p_email, p_telefone,
            coalesce(p_origem,'desconhecida'), coalesce(p_consentimento,false))
    RETURNING * INTO v;
  ELSE
    UPDATE core.leads SET
      nome     = coalesce(nullif(trim(p_nome),''), nome),
      email    = coalesce(email, CASE WHEN NOT EXISTS (SELECT 1 FROM core.leads x WHERE x.email = p_email) THEN p_email END),
      telefone = coalesce(telefone, CASE WHEN NOT EXISTS (SELECT 1 FROM core.leads x WHERE x.telefone = p_telefone) THEN p_telefone END),
      consentimento_whatsapp = consentimento_whatsapp OR coalesce(p_consentimento,false),
      atualizado_em = now()
    WHERE id = v.id
    RETURNING * INTO v;
  END IF;
  RETURN v;
END $$;

-- ---------------------------------------------------------------------
-- 01 Vendas: registra o evento da plataforma e decide a próxima ação
--   Retorna "acao": onboarding | recuperar | sem_consentimento | ja_cliente | duplicado
-- ---------------------------------------------------------------------
CREATE FUNCTION api.registrar_evento_venda(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = core, pg_temp AS $$
DECLARE
  v_evento   text := p->>'evento';
  v_valor    numeric := coalesce((p->>'valor')::numeric, 0);
  v_lead     core.leads;
  v_order    core.orders;
  v_abandono core.orders;
  v_existe   core.orders;
BEGIN
  IF v_evento NOT IN ('compra_aprovada','pix_expirado','boleto_expirado','carrinho_abandonado') THEN
    RAISE EXCEPTION 'evento inválido: %', v_evento USING ERRCODE = '22023';
  END IF;
  IF coalesce(p->>'external_id','') = '' OR coalesce(p->>'produto','') = '' THEN
    RAISE EXCEPTION 'external_id e produto são obrigatórios' USING ERRCODE = '22023';
  END IF;
  IF v_valor < 0 THEN
    RAISE EXCEPTION 'valor negativo' USING ERRCODE = '22023';
  END IF;

  -- Idempotência: a plataforma pode reenviar o mesmo webhook
  SELECT * INTO v_existe FROM orders WHERE external_id = p->>'external_id';
  IF FOUND THEN
    RETURN jsonb_build_object('acao','duplicado','order_id',v_existe.id,'lead_id',v_existe.lead_id);
  END IF;

  v_lead := core.upsert_lead(
    p#>>'{cliente,nome}', p#>>'{cliente,email}', p#>>'{cliente,telefone}',
    coalesce(p->>'plataforma','desconhecida'),
    coalesce((p#>>'{cliente,consentimento_whatsapp}')::boolean, false));

  INSERT INTO orders (lead_id, external_id, plataforma, produto, valor, evento)
  VALUES (v_lead.id, p->>'external_id', coalesce(p->>'plataforma','desconhecida'),
          p->>'produto', v_valor, v_evento)
  RETURNING * INTO v_order;

  -- Compra aprovada: atribui a recuperação (até 7 dias após a mensagem) e segue para o onboarding
  IF v_evento = 'compra_aprovada' THEN
    SELECT o.* INTO v_abandono
      FROM orders o
     WHERE o.lead_id = v_lead.id
       AND o.produto = v_order.produto
       AND o.evento <> 'compra_aprovada'
       AND o.recuperado = false
       AND o.criado_em >= now() - interval '7 days'
       AND EXISTS (SELECT 1 FROM messages m
                    WHERE m.lead_id = v_lead.id AND m.categoria = 'recuperacao'
                      AND m.direcao = 'saida' AND m.criado_em >= o.criado_em)
     ORDER BY o.criado_em DESC LIMIT 1;

    IF FOUND THEN
      UPDATE orders SET recuperado = true WHERE id IN (v_abandono.id, v_order.id);
      INSERT INTO automation_runs (automacao, status, valor_brl, referencia, detalhe)
      VALUES ('vendas_recuperacao', 'conversao', v_order.valor, v_order.external_id,
              jsonb_build_object('pedido_abandonado', v_abandono.external_id, 'evento_original', v_abandono.evento));
    END IF;

    UPDATE leads SET status = 'cliente', atualizado_em = now() WHERE id = v_lead.id;

    RETURN jsonb_build_object(
      'acao','onboarding', 'lead_id',v_lead.id, 'order_id',v_order.id,
      'nome',v_lead.nome, 'email',v_lead.email, 'telefone',v_lead.telefone,
      'produto',v_order.produto, 'recuperado', (v_abandono.id IS NOT NULL));
  END IF;

  -- Abandono: só recupera quem consentiu e não pediu para sair
  IF v_lead.opt_out OR NOT v_lead.consentimento_whatsapp OR v_lead.telefone IS NULL THEN
    RETURN jsonb_build_object('acao','sem_consentimento','lead_id',v_lead.id,'order_id',v_order.id);
  END IF;

  IF EXISTS (SELECT 1 FROM orders WHERE lead_id = v_lead.id AND produto = v_order.produto
                AND evento = 'compra_aprovada') THEN
    RETURN jsonb_build_object('acao','ja_cliente','lead_id',v_lead.id,'order_id',v_order.id);
  END IF;

  UPDATE leads SET status = 'em_recuperacao', atualizado_em = now()
   WHERE id = v_lead.id AND status <> 'cliente';

  RETURN jsonb_build_object(
    'acao','recuperar', 'lead_id',v_lead.id, 'order_id',v_order.id,
    'evento',v_evento, 'nome',v_lead.nome, 'telefone',v_lead.telefone,
    'produto',v_order.produto, 'valor',v_order.valor);
END $$;

-- ---------------------------------------------------------------------
-- Registra uma mensagem. "SAIR" vindo do cliente ativa o opt-out.
-- ---------------------------------------------------------------------
CREATE FUNCTION api.registrar_mensagem(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = core, pg_temp AS $$
DECLARE
  v_lead_id bigint := (p->>'lead_id')::bigint;
  v_id      bigint;
  v_lead    core.leads;
BEGIN
  IF v_lead_id IS NULL THEN
    v_lead := core.upsert_lead(p->>'nome', p->>'email', p->>'telefone', 'whatsapp', null);
    v_lead_id := v_lead.id;
  END IF;

  INSERT INTO messages (lead_id, canal, direcao, autor, conteudo, categoria)
  VALUES (v_lead_id, coalesce(p->>'canal','whatsapp'), p->>'direcao', p->>'autor',
          p->>'conteudo', p->>'categoria')
  RETURNING id INTO v_id;

  IF p->>'direcao' = 'entrada' AND upper(trim(p->>'conteudo')) = 'SAIR' THEN
    UPDATE leads SET opt_out = true, atualizado_em = now() WHERE id = v_lead_id;
  END IF;

  RETURN jsonb_build_object('message_id', v_id, 'lead_id', v_lead_id);
END $$;

-- ---------------------------------------------------------------------
-- 02 Atendimento: registra mensagem, chamado e resposta automática
-- ---------------------------------------------------------------------
CREATE FUNCTION api.registrar_atendimento(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = core, pg_temp AS $$
DECLARE
  v_lead    core.leads;
  v_ticket  bigint;
  v_auto    boolean := (p->>'resolucao') = 'automatica';
BEGIN
  IF (p->>'resolucao') NOT IN ('automatica','humano') THEN
    RAISE EXCEPTION 'resolucao inválida' USING ERRCODE = '22023';
  END IF;

  v_lead := core.upsert_lead(p->>'nome', p->>'email', p->>'telefone', 'whatsapp', null);

  INSERT INTO messages (lead_id, direcao, autor, conteudo, categoria)
  VALUES (v_lead.id, 'entrada', 'cliente', p->>'mensagem', p->>'categoria');

  INSERT INTO tickets (lead_id, mensagem, categoria, confianca, modo_classificacao,
                       resolucao, status, resposta, resolvido_em)
  VALUES (v_lead.id, p->>'mensagem', p->>'categoria', (p->>'confianca')::numeric,
          coalesce(p->>'modo','regras'), p->>'resolucao',
          CASE WHEN v_auto THEN 'resolvido' ELSE 'aberto' END,
          p->>'resposta', CASE WHEN v_auto THEN now() END)
  RETURNING id INTO v_ticket;

  IF v_auto AND coalesce(p->>'resposta','') <> '' THEN
    INSERT INTO messages (lead_id, direcao, autor, conteudo, categoria)
    VALUES (v_lead.id, 'saida', 'agente_ia', p->>'resposta', p->>'categoria');
  END IF;

  -- "SAIR" também vale quando chega pelo atendimento
  IF upper(trim(p->>'mensagem')) = 'SAIR' THEN
    UPDATE leads SET opt_out = true, atualizado_em = now() WHERE id = v_lead.id;
  END IF;

  RETURN jsonb_build_object('ticket_id', v_ticket, 'lead_id', v_lead.id);
END $$;

-- ---------------------------------------------------------------------
-- Registro de execução de qualquer automação (base do painel de impacto)
-- Minutos economizados vêm do catálogo; só contam execuções com sucesso.
-- ---------------------------------------------------------------------
CREATE FUNCTION api.registrar_execucao(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = core, pg_temp AS $$
DECLARE
  v_aut   core.automations;
  v_id    bigint;
  v_min   int;
BEGIN
  SELECT * INTO v_aut FROM automations WHERE slug = p->>'automacao';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'automação desconhecida: %', p->>'automacao' USING ERRCODE = '22023';
  END IF;

  v_min := CASE WHEN p->>'status' = 'sucesso'
                THEN coalesce((p->>'minutos_economizados')::int, v_aut.minutos_por_caso)
                ELSE 0 END;

  INSERT INTO automation_runs (automacao, status, duracao_ms, minutos_economizados,
                               valor_brl, referencia, detalhe)
  VALUES (v_aut.slug, p->>'status', (p->>'duracao_ms')::int, v_min,
          coalesce((p->>'valor_brl')::numeric, 0), p->>'referencia',
          coalesce(p->'detalhe', '{}'::jsonb))
  RETURNING id INTO v_id;

  RETURN jsonb_build_object('run_id', v_id, 'minutos_economizados', v_min);
END $$;

-- Escrita: somente o papel "automacao"
REVOKE ALL ON FUNCTION api.registrar_evento_venda(jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION api.registrar_mensagem(jsonb)     FROM PUBLIC;
REVOKE ALL ON FUNCTION api.registrar_atendimento(jsonb)  FROM PUBLIC;
REVOKE ALL ON FUNCTION api.registrar_execucao(jsonb)     FROM PUBLIC;
GRANT EXECUTE ON FUNCTION api.registrar_evento_venda(jsonb) TO automacao;
GRANT EXECUTE ON FUNCTION api.registrar_mensagem(jsonb)     TO automacao;
GRANT EXECUTE ON FUNCTION api.registrar_atendimento(jsonb)  TO automacao;
GRANT EXECUTE ON FUNCTION api.registrar_execucao(jsonb)     TO automacao;
