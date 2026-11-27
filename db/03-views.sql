-- =====================================================================
-- OpsPilot - 03: views de leitura (o que o painel consome)
-- Janela padrão: últimos 30 dias. Dados pessoais sempre mascarados.
-- =====================================================================

-- Indicadores gerais de impacto
CREATE VIEW api.v_resumo AS
WITH r AS (
  SELECT r.*, a.custo_hora_brl
    FROM core.automation_runs r JOIN core.automations a ON a.slug = r.automacao
   WHERE r.criado_em >= now() - interval '30 days'
)
SELECT
  round(sum(minutos_economizados) / 60.0, 1)                                    AS horas_economizadas,
  round(sum(minutos_economizados * custo_hora_brl / 60.0), 2)                   AS economia_brl,
  coalesce(sum(valor_brl) FILTER (WHERE status = 'conversao'), 0)               AS receita_recuperada,
  count(*) FILTER (WHERE status IN ('sucesso','falha'))                         AS execucoes,
  round(100.0 * count(*) FILTER (WHERE status = 'sucesso')
        / nullif(count(*) FILTER (WHERE status IN ('sucesso','falha')), 0), 1)  AS taxa_sucesso,
  count(*) FILTER (WHERE status = 'falha' AND criado_em >= now() - interval '7 days') AS falhas_7d,
  round(sum(minutos_economizados) / 60.0 / 30, 1)                               AS horas_por_dia,
  (SELECT round(100.0 * count(*) FILTER (WHERE resolucao = 'automatica') / nullif(count(*),0), 1)
     FROM core.tickets WHERE criado_em >= now() - interval '30 days')           AS atendimento_automatico_pct,
  (SELECT count(*) FROM core.tickets WHERE status = 'aberto')                   AS fila_humana
FROM r;

-- Desempenho por automação
CREATE VIEW api.v_automacoes AS
SELECT
  a.slug, a.nome, a.area, a.dono, a.minutos_por_caso,
  count(r.*) FILTER (WHERE r.status IN ('sucesso','falha'))                       AS execucoes,
  count(r.*) FILTER (WHERE r.status = 'sucesso')                                  AS sucessos,
  count(r.*) FILTER (WHERE r.status = 'falha')                                    AS falhas,
  count(r.*) FILTER (WHERE r.status = 'ignorado')                                 AS ignorados,
  round(100.0 * count(r.*) FILTER (WHERE r.status = 'sucesso')
        / nullif(count(r.*) FILTER (WHERE r.status IN ('sucesso','falha')), 0), 1) AS taxa_sucesso,
  round(coalesce(sum(r.minutos_economizados),0) / 60.0, 1)                        AS horas_economizadas,
  round(coalesce(sum(r.minutos_economizados),0) * a.custo_hora_brl / 60.0, 2)     AS economia_brl,
  coalesce(sum(r.valor_brl) FILTER (WHERE r.status = 'conversao'), 0)             AS receita_recuperada,
  round(avg(r.duracao_ms) FILTER (WHERE r.status = 'sucesso'))                    AS duracao_media_ms,
  max(r.criado_em)                                                                AS ultima_execucao
FROM core.automations a
LEFT JOIN core.automation_runs r
       ON r.automacao = a.slug AND r.criado_em >= now() - interval '30 days'
GROUP BY a.slug, a.nome, a.area, a.dono, a.minutos_por_caso, a.custo_hora_brl;

-- Série diária para o gráfico
CREATE VIEW api.v_execucoes_diarias AS
SELECT
  d::date AS dia,
  a.slug  AS automacao,
  count(r.*) FILTER (WHERE r.status = 'sucesso')  AS sucessos,
  count(r.*) FILTER (WHERE r.status = 'falha')    AS falhas,
  coalesce(sum(r.minutos_economizados), 0)        AS minutos_economizados
FROM generate_series((now() - interval '29 days')::date, now()::date, interval '1 day') d
CROSS JOIN core.automations a
LEFT JOIN core.automation_runs r
       ON r.automacao = a.slug AND r.criado_em::date = d::date
GROUP BY d, a.slug;

-- Funil de recuperação de vendas
CREATE VIEW api.v_funil_recuperacao AS
WITH ab AS (
  SELECT * FROM core.orders
   WHERE evento <> 'compra_aprovada' AND criado_em >= now() - interval '30 days'
)
SELECT
  (SELECT count(*) FROM ab)                                                        AS abandonos,
  (SELECT count(*) FROM core.automation_runs
    WHERE automacao = 'vendas_recuperacao' AND status = 'sucesso'
      AND criado_em >= now() - interval '30 days')                                 AS contatados,
  (SELECT count(*) FROM core.automation_runs
    WHERE automacao = 'vendas_recuperacao' AND status = 'ignorado'
      AND detalhe->>'motivo' = 'sem_consentimento'
      AND criado_em >= now() - interval '30 days')                                 AS sem_consentimento,
  (SELECT count(*) FROM ab WHERE recuperado)                                       AS recuperados,
  round(100.0 * (SELECT count(*) FROM ab WHERE recuperado)
        / nullif((SELECT count(*) FROM core.automation_runs
                   WHERE automacao = 'vendas_recuperacao' AND status = 'sucesso'
                     AND criado_em >= now() - interval '30 days'), 0), 1)          AS taxa_recuperacao,
  (SELECT coalesce(sum(valor_brl),0) FROM core.automation_runs
    WHERE automacao = 'vendas_recuperacao' AND status = 'conversao'
      AND criado_em >= now() - interval '30 days')                                 AS receita_recuperada;

-- Mini CRM: visão de cada lead
CREATE VIEW api.v_crm_leads AS
SELECT
  l.id, l.nome,
  core.mascarar_email(l.email)        AS email,
  core.mascarar_telefone(l.telefone)  AS telefone,
  l.origem, l.status, l.consentimento_whatsapp, l.opt_out,
  coalesce(sum(o.valor) FILTER (WHERE o.evento = 'compra_aprovada'), 0) AS total_pago,
  count(o.*) FILTER (WHERE o.evento = 'compra_aprovada')                  AS compras,
  bool_or(o.recuperado)                                                   AS teve_recuperacao,
  (SELECT max(m.criado_em) FROM core.messages m WHERE m.lead_id = l.id)   AS ultima_interacao,
  l.criado_em
FROM core.leads l
LEFT JOIN core.orders o ON o.lead_id = l.id
GROUP BY l.id;

-- Linha do tempo de mensagens (o painel filtra por lead_id)
CREATE VIEW api.v_mensagens AS
SELECT m.id, m.lead_id, l.nome, m.canal, m.direcao, m.autor, m.conteudo, m.categoria, m.criado_em
  FROM core.messages m JOIN core.leads l ON l.id = m.lead_id;

-- Atendimento por categoria
CREATE VIEW api.v_atendimento_categorias AS
SELECT categoria,
       count(*)                                          AS total,
       count(*) FILTER (WHERE resolucao = 'automatica')  AS automaticos,
       count(*) FILTER (WHERE resolucao = 'humano')      AS humanos,
       round(avg(confianca), 2)                          AS confianca_media
  FROM core.tickets
 WHERE criado_em >= now() - interval '30 days'
 GROUP BY categoria;

-- Fila para a equipe humana
CREATE VIEW api.v_fila_humana AS
SELECT t.id, t.lead_id, l.nome, core.mascarar_telefone(l.telefone) AS telefone,
       t.categoria, t.confianca, t.modo_classificacao, t.mensagem, t.criado_em
  FROM core.tickets t JOIN core.leads l ON l.id = t.lead_id
 WHERE t.status = 'aberto';

-- Falhas recentes (para agir rápido)
CREATE VIEW api.v_falhas_recentes AS
SELECT r.id, r.automacao, a.nome, r.referencia, r.detalhe, r.criado_em
  FROM core.automation_runs r JOIN core.automations a ON a.slug = r.automacao
 WHERE r.status = 'falha';

-- Leitura: painel (web_anon) e automações
GRANT USAGE ON SCHEMA api TO web_anon, automacao;
GRANT SELECT ON ALL TABLES IN SCHEMA api TO web_anon, automacao;
