# Arquitetura

```mermaid
flowchart LR
    subgraph Fontes
        P[Plataforma de vendas<br/>Hotmart / Kiwify]
        W[Aluno no WhatsApp]
    end

    subgraph n8n[n8n - orquestração]
        F1[01 Vendas e recuperação]
        F2[02 Atendimento com IA]
        F3[03 Onboarding e acesso]
    end

    subgraph Dados[Dados - padrão Supabase]
        API[PostgREST<br/>API REST + JWT]
        DB[(PostgreSQL<br/>schemas core e api)]
    end

    LLM[OpenAI API<br/>opcional]
    UI[Painel de automações<br/>e mini CRM]

    P -- webhook --> F1
    W -- webhook --> F2
    F1 -- venda aprovada --> F3
    F2 -. classificação .-> LLM
    F1 & F2 & F3 -- RPC com token do papel automacao --> API
    API --> DB
    UI -- leitura das views com papel web_anon --> API
```

## Componentes

| Componente | Tecnologia | Papel |
|---|---|---|
| Orquestração | **n8n** | Recebe webhooks, aplica a lógica de cada fluxo, chama a IA e registra tudo |
| Banco | **PostgreSQL 16** | Fonte única de verdade: leads, pedidos, mensagens, chamados e execuções |
| API | **PostgREST** (o mesmo motor da API do **Supabase**) | Expõe views de leitura e funções (RPC) de escrita, com papéis e JWT |
| Agente de IA | **OpenAI API** (opcional) | Classifica a intenção das mensagens. Sem chave, o fluxo usa um classificador por regras |
| Painel | **HTML + JavaScript** (sem build) | Indicadores de impacto, saúde das automações, mini CRM e fila de atendimento |
| Simulador e evals | **Node.js** | Geram eventos realistas e medem a qualidade do agente |

O projeto roda 100% local com Docker. Para usar o **Supabase** em nuvem, basta aplicar os arquivos de `db/` no SQL Editor do projeto e apontar `API_URL` para `https://<projeto>.supabase.co/rest/v1`: o esquema, as views e as funções são compatíveis.

## Modelo de dados

```mermaid
erDiagram
    leads ||--o{ orders : faz
    leads ||--o{ messages : troca
    leads ||--o{ tickets : abre
    automations ||--o{ automation_runs : registra
    leads {
        bigint id
        text nome
        text email
        text telefone
        bool consentimento_whatsapp
        bool opt_out
        text status
    }
    orders {
        bigint id
        text external_id "único - idempotência"
        text evento
        numeric valor
        bool recuperado
    }
    automation_runs {
        text automacao
        text status
        int minutos_economizados
        numeric valor_brl
    }
```

## Decisões de segurança

- **Duas camadas de schema.** As tabelas ficam em `core`, inacessível pela API. A API só enxerga o schema `api`, com views e funções.
- **Menor privilégio.** O painel usa o papel `web_anon`, que só lê views. As escritas exigem o papel `automacao`, via JWT, e acontecem apenas por funções (RPC) que validam os dados.
- **Dados pessoais mascarados no painel.** As views expõem e-mail e telefone parcialmente ocultos (LGPD: minimização).
- **Idempotência.** Cada evento de venda tem `external_id` único, e o reenvio do webhook não duplica pedidos nem mensagens.
- **Consentimento.** A recuperação só envia mensagem a quem consentiu e nunca a quem pediu para sair.
- **Segredos fora do código.** Chaves ficam no `.env`, que está no `.gitignore`. O `.env.example` traz valores de demonstração que **devem ser trocados** fora do ambiente local.
