-- =====================================================================
-- OpsPilot - 01: papéis, schemas e tabelas
-- Compatível com PostgreSQL 15+ e com o Supabase (aplicar no SQL Editor).
-- =====================================================================

-- Papéis da API (padrão PostgREST/Supabase)
--   authenticator : usuário de login da API (troca de papel conforme o JWT)
--   web_anon      : leitura das views do painel (sem token)
--   automacao     : escrita via funções RPC (token JWT usado pelo n8n)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'web_anon') THEN
    CREATE ROLE web_anon NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'automacao') THEN
    CREATE ROLE automacao NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticator') THEN
    -- Senha de DEMONSTRAÇÃO. Troque fora do ambiente local.
    CREATE ROLE authenticator LOGIN NOINHERIT PASSWORD 'demo_authenticator';
  END IF;
END $$;

GRANT web_anon  TO authenticator;
GRANT automacao TO authenticator;

-- core: tabelas (nunca expostas diretamente)
-- api : views de leitura e funções de escrita (o que a API enxerga)
CREATE SCHEMA IF NOT EXISTS core;
CREATE SCHEMA IF NOT EXISTS api;

-- ---------------------------------------------------------------------
-- Catálogo de automações: base do cálculo de impacto
-- ---------------------------------------------------------------------
CREATE TABLE core.automations (
  slug               text PRIMARY KEY,
  nome               text NOT NULL,
  area               text NOT NULL,
  descricao          text NOT NULL,
  minutos_por_caso   int  NOT NULL CHECK (minutos_por_caso >= 0),   -- tempo manual levantado no diagnóstico
  custo_hora_brl     numeric(10,2) NOT NULL CHECK (custo_hora_brl >= 0),
  dono               text NOT NULL
);

-- ---------------------------------------------------------------------
-- Mini CRM
-- ---------------------------------------------------------------------
CREATE TABLE core.leads (
  id                      bigserial PRIMARY KEY,
  nome                    text NOT NULL,
  email                   text UNIQUE,
  telefone                text UNIQUE,
  origem                  text NOT NULL DEFAULT 'desconhecida',
  consentimento_whatsapp  boolean NOT NULL DEFAULT false,
  opt_out                 boolean NOT NULL DEFAULT false,
  status                  text NOT NULL DEFAULT 'novo'
                          CHECK (status IN ('novo','em_recuperacao','cliente','perdido')),
  criado_em               timestamptz NOT NULL DEFAULT now(),
  atualizado_em           timestamptz NOT NULL DEFAULT now(),
  CHECK (email IS NOT NULL OR telefone IS NOT NULL)
);

CREATE TABLE core.orders (
  id            bigserial PRIMARY KEY,
  lead_id       bigint NOT NULL REFERENCES core.leads(id),
  external_id   text NOT NULL UNIQUE,                 -- idempotência do webhook
  plataforma    text NOT NULL,
  produto       text NOT NULL,
  valor         numeric(10,2) NOT NULL CHECK (valor >= 0),
  evento        text NOT NULL
                CHECK (evento IN ('compra_aprovada','pix_expirado','boleto_expirado','carrinho_abandonado')),
  recuperado    boolean NOT NULL DEFAULT false,
  criado_em     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON core.orders (lead_id, produto, criado_em);

CREATE TABLE core.messages (
  id         bigserial PRIMARY KEY,
  lead_id    bigint NOT NULL REFERENCES core.leads(id),
  canal      text NOT NULL DEFAULT 'whatsapp',
  direcao    text NOT NULL CHECK (direcao IN ('entrada','saida')),
  autor      text NOT NULL CHECK (autor IN ('cliente','agente_ia','automacao','humano')),
  conteudo   text NOT NULL,
  categoria  text,
  criado_em  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON core.messages (lead_id, criado_em);

CREATE TABLE core.tickets (
  id                   bigserial PRIMARY KEY,
  lead_id              bigint NOT NULL REFERENCES core.leads(id),
  mensagem             text NOT NULL,
  categoria            text NOT NULL,
  confianca            numeric(4,3) CHECK (confianca BETWEEN 0 AND 1),
  modo_classificacao   text NOT NULL CHECK (modo_classificacao IN ('ia','regras')),
  resolucao            text NOT NULL CHECK (resolucao IN ('automatica','humano')),
  status               text NOT NULL DEFAULT 'aberto' CHECK (status IN ('aberto','resolvido')),
  resposta             text,
  criado_em            timestamptz NOT NULL DEFAULT now(),
  resolvido_em         timestamptz
);
CREATE INDEX ON core.tickets (status, criado_em);

-- ---------------------------------------------------------------------
-- Registro de execuções: o que permite MEDIR o impacto
-- ---------------------------------------------------------------------
CREATE TABLE core.automation_runs (
  id                    bigserial PRIMARY KEY,
  automacao             text NOT NULL REFERENCES core.automations(slug),
  status                text NOT NULL CHECK (status IN ('sucesso','falha','ignorado','conversao')),
  duracao_ms            int CHECK (duracao_ms >= 0),
  minutos_economizados  int NOT NULL DEFAULT 0,
  valor_brl             numeric(12,2) NOT NULL DEFAULT 0,   -- receita recuperada (conversões)
  referencia            text,
  detalhe               jsonb NOT NULL DEFAULT '{}'::jsonb,
  criado_em             timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON core.automation_runs (automacao, criado_em);
CREATE INDEX ON core.automation_runs (criado_em);

-- Máscaras para exibir dados pessoais no painel (LGPD: minimização)
CREATE FUNCTION core.mascarar_email(e text) RETURNS text
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN e IS NULL THEN NULL
              ELSE left(split_part(e,'@',1),2) || '***@' || split_part(e,'@',2) END
$$;

CREATE FUNCTION core.mascarar_telefone(t text) RETURNS text
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN t IS NULL THEN NULL
              ELSE left(t, 6) || '*****' || right(t, 2) END
$$;
