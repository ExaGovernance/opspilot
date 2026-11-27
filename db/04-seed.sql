-- =====================================================================
-- OpsPilot - 04: catálogo e histórico de demonstração (30 dias)
-- Empresa fictícia: Escola Prisma Digital. Todos os dados são inventados
-- (e-mails @example.com e telefones com DDD 00, que não existe).
-- =====================================================================

INSERT INTO core.automations (slug, nome, area, descricao, minutos_por_caso, custo_hora_brl, dono) VALUES
('vendas_recuperacao',  'Recuperação de vendas',     'Vendas',      'Pix/boleto expirado e carrinho abandonado: mensagem de recuperação no WhatsApp, com consentimento.', 6, 35, 'Comercial'),
('atendimento_triagem', 'Triagem de atendimento IA', 'Atendimento', 'Agente de IA classifica a mensagem do aluno, responde o repetitivo e escala o sensível para humano.', 4, 35, 'Suporte'),
('onboarding_acesso',   'Onboarding e acesso',       'Operação',    'Compra aprovada: libera o acesso e envia boas-vindas em segundos.', 3, 35, 'Operação');

DO $$
DECLARE
  nomes text[] := ARRAY['Ana','Bruno','Carla','Diego','Elisa','Felipe','Gabriela','Henrique','Isabela','João',
                        'Karen','Lucas','Marina','Nicolas','Olívia','Pedro','Queila','Rafael','Sofia','Tiago',
                        'Úrsula','Vinícius','Wesley','Yasmin','Larissa','Mateus','Beatriz','Caio','Daniela','Igor'];
  sobrenomes text[] := ARRAY['Silva','Souza','Oliveira','Santos','Lima','Costa','Pereira','Almeida','Ferreira','Rocha',
                             'Barbosa','Carvalho','Gomes','Martins','Araújo','Ribeiro','Teixeira','Moura','Cavalcanti','Nunes'];
  produtos text[] := ARRAY['Formação Excel para Negócios','Planilhas Pro','Mentoria Dados na Prática'];
  precos numeric[] := ARRAY[497, 197, 1497];
  eventos text[] := ARRAY['pix_expirado','boleto_expirado','carrinho_abandonado'];
  duvidas text[][] := ARRAY[
    ['acesso',      'Comprei e ainda não consegui acessar a plataforma'],
    ['acesso',      'Esqueci minha senha da área de membros'],
    ['certificado', 'Como faço para emitir meu certificado?'],
    ['pagamento',   'Preciso da segunda via do boleto'],
    ['pagamento',   'Posso parcelar no cartão?'],
    ['conteudo',    'Onde encontro as planilhas do módulo 3?'],
    ['reembolso',   'Quero cancelar e pedir reembolso'],
    ['reclamacao',  'O suporte não me respondeu ainda, estou insatisfeito'],
    ['outros',      'Vocês têm desconto para empresas?']];
  respostas jsonb := '{
    "acesso": "Seu acesso é enviado por e-mail logo após a compra. Confira também a caixa de spam. Para redefinir a senha, use \"Esqueci minha senha\" na área de membros.",
    "certificado": "O certificado fica disponível na área de membros, em Meus Certificados, após concluir 100% das aulas.",
    "pagamento": "Você pode gerar a segunda via e ver as opções de parcelamento no link de pagamento enviado no seu e-mail de compra.",
    "conteudo": "Os materiais de cada módulo ficam na aba Materiais, logo abaixo do vídeo da aula."
  }';
  d int; i int; n int;
  ts timestamptz; lead_id bigint; prod int; ev text; nome text; tel text; mail text;
  consent boolean; cat text; msg text; auto boolean; conf numeric; seq int := 0; k int;
BEGIN
  PERFORM setseed(0.42);

  FOR d IN REVERSE 29..0 LOOP
    -- ~25 compras por dia (com variação e fins de semana mais fracos)
    n := 18 + floor(random()*14)::int - CASE WHEN extract(dow FROM now() - d * interval '1 day') IN (0,6) THEN 6 ELSE 0 END;
    FOR i IN 1..n LOOP
      seq := seq + 1;
      ts  := date_trunc('day', now() - d * interval '1 day') + (8 + random()*14) * interval '1 hour';
      IF ts > now() THEN ts := now() - random() * interval '3 hours'; END IF;
      nome := nomes[1 + floor(random()*30)::int] || ' ' || sobrenomes[1 + floor(random()*20)::int];
      mail := 'aluno' || seq || '@example.com';
      tel  := '+55009' || lpad((10000000 + seq)::text, 8, '0');
      prod := 1 + floor(random()*3)::int;

      INSERT INTO core.leads (nome, email, telefone, origem, consentimento_whatsapp, status, criado_em, atualizado_em)
      VALUES (nome, mail, tel, (ARRAY['hotmart','kiwify'])[1 + floor(random()*2)::int], random() < 0.8, 'cliente', ts, ts)
      RETURNING id INTO lead_id;

      INSERT INTO core.orders (lead_id, external_id, plataforma, produto, valor, evento, criado_em)
      VALUES (lead_id, 'HIST-C-' || seq, 'hotmart', produtos[prod], precos[prod], 'compra_aprovada', ts);

      IF random() < 0.03 THEN
        INSERT INTO core.automation_runs (automacao, status, duracao_ms, referencia, detalhe, criado_em)
        VALUES ('onboarding_acesso', 'falha', 30000, 'HIST-C-' || seq,
                '{"erro":"timeout na API da área de membros"}', ts + interval '20 seconds');
      ELSE
        INSERT INTO core.automation_runs (automacao, status, duracao_ms, minutos_economizados, referencia, criado_em)
        VALUES ('onboarding_acesso', 'sucesso', 900 + floor(random()*1500)::int, 3, 'HIST-C-' || seq, ts + interval '5 seconds');
        INSERT INTO core.messages (lead_id, direcao, autor, conteudo, categoria, criado_em)
        VALUES (lead_id, 'saida', 'automacao', 'Bem-vindo(a) à Escola Prisma! Seu acesso a ' || produtos[prod] || ' já está liberado.', 'onboarding', ts + interval '5 seconds');
      END IF;
    END LOOP;

    -- ~15 abandonos por dia
    n := 10 + floor(random()*10)::int;
    FOR i IN 1..n LOOP
      seq := seq + 1;
      ts  := date_trunc('day', now() - d * interval '1 day') + (8 + random()*14) * interval '1 hour';
      IF ts > now() THEN ts := now() - random() * interval '3 hours'; END IF;
      nome := nomes[1 + floor(random()*30)::int] || ' ' || sobrenomes[1 + floor(random()*20)::int];
      mail := 'lead' || seq || '@example.com';
      tel  := '+55009' || lpad((10000000 + seq)::text, 8, '0');
      prod := 1 + floor(random()*3)::int;
      ev   := eventos[1 + floor(random()*3)::int];
      consent := random() < 0.82;

      INSERT INTO core.leads (nome, email, telefone, origem, consentimento_whatsapp, status, criado_em, atualizado_em)
      VALUES (nome, mail, tel, 'hotmart', consent, CASE WHEN consent THEN 'em_recuperacao' ELSE 'novo' END, ts, ts)
      RETURNING id INTO lead_id;

      INSERT INTO core.orders (lead_id, external_id, plataforma, produto, valor, evento, criado_em)
      VALUES (lead_id, 'HIST-A-' || seq, 'hotmart', produtos[prod], precos[prod], ev, ts);

      IF NOT consent THEN
        INSERT INTO core.automation_runs (automacao, status, duracao_ms, referencia, detalhe, criado_em)
        VALUES ('vendas_recuperacao', 'ignorado', 300, 'HIST-A-' || seq, '{"motivo":"sem_consentimento"}', ts + interval '3 seconds');
        CONTINUE;
      END IF;

      IF random() < 0.02 THEN
        INSERT INTO core.automation_runs (automacao, status, duracao_ms, referencia, detalhe, criado_em)
        VALUES ('vendas_recuperacao', 'falha', 15000, 'HIST-A-' || seq, '{"erro":"WhatsApp API indisponível (503)"}', ts + interval '10 seconds');
        CONTINUE;
      END IF;

      INSERT INTO core.messages (lead_id, direcao, autor, conteudo, categoria, criado_em)
      VALUES (lead_id, 'saida', 'automacao',
              'Oi, ' || split_part(nome,' ',1) || '! Vi que sua inscrição em ' || produtos[prod] ||
              ' não foi concluída. Posso te ajudar a finalizar? Se não quiser receber mensagens, responda SAIR.',
              'recuperacao', ts + interval '4 seconds');
      INSERT INTO core.automation_runs (automacao, status, duracao_ms, minutos_economizados, referencia, criado_em)
      VALUES ('vendas_recuperacao', 'sucesso', 700 + floor(random()*1200)::int, 6, 'HIST-A-' || seq, ts + interval '4 seconds');

      -- ~22% dos contatados compram em até 2 dias
      IF random() < 0.22 AND ts + interval '2 days' < now() THEN
        ts := ts + (2 + random()*40) * interval '1 hour';
        INSERT INTO core.orders (lead_id, external_id, plataforma, produto, valor, evento, recuperado, criado_em)
        VALUES (lead_id, 'HIST-R-' || seq, 'hotmart', produtos[prod], precos[prod], 'compra_aprovada', true, ts);
        UPDATE core.orders SET recuperado = true WHERE external_id = 'HIST-A-' || seq;
        UPDATE core.leads SET status = 'cliente', atualizado_em = ts WHERE id = lead_id;
        INSERT INTO core.automation_runs (automacao, status, valor_brl, referencia, detalhe, criado_em)
        VALUES ('vendas_recuperacao', 'conversao', precos[prod], 'HIST-R-' || seq,
                jsonb_build_object('pedido_abandonado', 'HIST-A-' || seq), ts);
        INSERT INTO core.automation_runs (automacao, status, duracao_ms, minutos_economizados, referencia, criado_em)
        VALUES ('onboarding_acesso', 'sucesso', 1100, 3, 'HIST-R-' || seq, ts + interval '5 seconds');
      ELSIF random() < 0.04 THEN
        INSERT INTO core.messages (lead_id, direcao, autor, conteudo, categoria, criado_em)
        VALUES (lead_id, 'entrada', 'cliente', 'SAIR', 'opt_out', ts + interval '1 hour');
        UPDATE core.leads SET opt_out = true, status = 'perdido' WHERE id = lead_id;
      END IF;
    END LOOP;

    -- ~45 mensagens de atendimento por dia
    n := 35 + floor(random()*20)::int;
    FOR i IN 1..n LOOP
      ts := date_trunc('day', now() - d * interval '1 day') + (7 + random()*16) * interval '1 hour';
      IF ts > now() THEN ts := now() - random() * interval '3 hours'; END IF;
      SELECT id INTO lead_id FROM core.leads WHERE status = 'cliente' AND criado_em <= ts
        ORDER BY random() LIMIT 1;
      CONTINUE WHEN lead_id IS NULL;

      -- distribuição: 60% repetitivas
      k := 1 + floor(random()*9)::int;
      IF random() < 0.35 THEN k := 1 + floor(random()*6)::int; END IF;
      cat := duvidas[k][1];
      msg := duvidas[k][2];
      conf := round((0.62 + random()*0.37)::numeric, 3);
      auto := cat IN ('acesso','certificado','pagamento','conteudo') AND conf >= 0.75;

      INSERT INTO core.messages (lead_id, direcao, autor, conteudo, categoria, criado_em)
      VALUES (lead_id, 'entrada', 'cliente', msg, cat, ts);

      INSERT INTO core.tickets (lead_id, mensagem, categoria, confianca, modo_classificacao, resolucao, status, resposta, criado_em, resolvido_em)
      VALUES (lead_id, msg, cat, conf, 'ia',
              CASE WHEN auto THEN 'automatica' ELSE 'humano' END,
              CASE WHEN auto OR d > 0 THEN 'resolvido' ELSE 'aberto' END,
              CASE WHEN auto THEN respostas->>cat END,
              ts, CASE WHEN auto THEN ts + interval '3 seconds' WHEN d > 0 THEN ts + interval '4 hours' END);

      IF auto THEN
        INSERT INTO core.messages (lead_id, direcao, autor, conteudo, categoria, criado_em)
        VALUES (lead_id, 'saida', 'agente_ia', respostas->>cat, cat, ts + interval '3 seconds');
        INSERT INTO core.automation_runs (automacao, status, duracao_ms, minutos_economizados, referencia, detalhe, criado_em)
        VALUES ('atendimento_triagem', 'sucesso', 1500 + floor(random()*2500)::int, 4, 'ticket',
                jsonb_build_object('categoria', cat, 'resolucao', 'automatica'), ts + interval '3 seconds');
      ELSIF random() < 0.015 THEN
        INSERT INTO core.automation_runs (automacao, status, duracao_ms, referencia, detalhe, criado_em)
        VALUES ('atendimento_triagem', 'falha', 20000, 'ticket', '{"erro":"tempo limite da API do modelo"}', ts + interval '20 seconds');
      ELSE
        -- triagem e encaminhamento poupam ~1 min mesmo quando o humano resolve
        INSERT INTO core.automation_runs (automacao, status, duracao_ms, minutos_economizados, referencia, detalhe, criado_em)
        VALUES ('atendimento_triagem', 'sucesso', 1200 + floor(random()*2000)::int, 1, 'ticket',
                jsonb_build_object('categoria', cat, 'resolucao', 'humano'), ts + interval '3 seconds');
      END IF;
    END LOOP;
  END LOOP;
END $$;

-- Ajusta as sequências e mantém a fila humana pequena e realista
SELECT setval(pg_get_serial_sequence('core.leads','id'), (SELECT max(id) FROM core.leads));
