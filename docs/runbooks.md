# Runbooks - automações do OpsPilot

Um runbook por fluxo: o que faz, como saber se está saudável e o que fazer quando falha. **Dono** é quem responde pela automação no dia a dia.

Regra geral: **toda falha aparece no painel** (Visão geral → Falhas recentes) com o motivo. A execução completa, nó a nó, fica em n8n → Executions.

---

## 01 · Vendas e recuperação

| | |
|---|---|
| **Dono** | Comercial |
| **Gatilho** | Webhook `POST /webhook/vendas`, chamado pela plataforma de vendas |
| **Faz** | Registra o evento. Compra aprovada → dispara o fluxo 03. Pix, boleto ou carrinho abandonado → envia a mensagem de recuperação (só com consentimento) |
| **Economia por caso** | 6 min de trabalho manual |
| **Saudável quando** | Taxa de sucesso ≥ 98% e última execução recente em horário comercial |

**Exemplo de payload:**
```json
{
  "external_id": "HP-123456", "plataforma": "hotmart", "evento": "pix_expirado",
  "produto": "Planilhas Pro", "valor": 197,
  "cliente": { "nome": "Ana Lima", "email": "ana@example.com", "telefone": "+5500911112222", "consentimento_whatsapp": true }
}
```

| Sintoma | Causa provável | O que fazer |
|---|---|---|
| Falha "WhatsApp API indisponível" | Instância do WhatsApp fora do ar ou desconectada | Verificar a instância (QR code/sessão). Os abandonos do período podem ser reprocessados em n8n → Executions → **Retry** |
| Resposta 400 "Payload inválido" | A plataforma mudou o formato do webhook | Comparar o payload recebido (Executions) com o exemplo acima e ajustar o nó "Validar payload" |
| Muitos "ignorados" por `sem_consentimento` | O checkout não está coletando o consentimento | Revisar o formulário de checkout. **Não** remover a regra de consentimento |
| Receita recuperada caiu | Mensagem pouco eficaz ou envio fora do horário | Comparar a taxa de recuperação por tipo de evento e testar uma nova versão do texto em "Compor mensagem" |

---

## 02 · Atendimento com IA

| | |
|---|---|
| **Dono** | Suporte |
| **Gatilho** | Webhook `POST /webhook/atendimento` (mensagem recebida no WhatsApp) |
| **Faz** | Classifica a mensagem; resolve as repetitivas com a base aprovada; encaminha o resto para a fila humana |
| **Economia por caso** | 4 min quando resolve; 1 min quando só faz a triagem |
| **Saudável quando** | 0 casos críticos resolvidos sem humano nos evals e fila humana sob controle |

**Regras que não podem ser desligadas:**
1. Reembolso, cancelamento e reclamação **sempre** vão para humano.
2. A resposta automática vem **só** da base aprovada (nó "Política de resposta"), nunca de texto livre do modelo.
3. Confiança abaixo de `LIMIAR_CONFIANCA` (padrão 0,75) → humano.

| Sintoma | Causa provável | O que fazer |
|---|---|---|
| Aviso "IA indisponível, usado classificador por regras" | Chave inválida, limite de uso ou instabilidade do provedor | O fluxo continua funcionando com regras. Verificar a chave e o consumo na conta da OpenAI |
| Aluno reclama de resposta errada | Categoria errada com confiança alta | Adicionar o caso em `evals/casos.json`, rodar os evals e só então ajustar a regra ou o prompt |
| Fila humana crescendo | Pico de dúvidas novas ou limiar alto demais | Ver as categorias da fila. Se uma dúvida nova é repetitiva, **criar a resposta aprovada** e o caso de eval antes de automatizar |

**Mudou algo no agente? Rode os evals antes de publicar:**
```bash
node evals/rodar.mjs --local
```
O comando falha se algum caso crítico for resolvido sem humano.

---

## 03 · Onboarding e acesso

| | |
|---|---|
| **Dono** | Operação |
| **Gatilho** | Webhook `POST /webhook/onboarding`, chamado pelo fluxo 01 |
| **Faz** | Libera o acesso na área de membros e envia as boas-vindas com o link de primeiro acesso |
| **Economia por caso** | 3 min de trabalho manual |
| **Saudável quando** | Taxa de sucesso ≥ 97%. Cada falha é um aluno pago **sem acesso**: prioridade máxima |

| Sintoma | Causa provável | O que fazer |
|---|---|---|
| Falha "timeout na API da área de membros" | Instabilidade da plataforma de membros | Reprocessar em n8n → Executions → **Retry**. Se persistir, liberar à mão e avisar o aluno |
| Aluno diz que não recebeu as boas-vindas | Telefone inválido ou envio falhou | Buscar o aluno no Mini CRM e ver a linha do tempo |

---

## Manutenção

| Tarefa | Como |
|---|---|
| Alterar a lógica de um nó | Editar o arquivo em `n8n/codigo/`, rodar `node scripts/build-workflows.mjs` e reiniciar o n8n (`docker compose restart n8n`) |
| Trocar o segredo da API | Novo `JWT_SECRET` no `.env`, gerar o token com `node scripts/gerar-token.mjs <segredo>`, atualizar `API_TOKEN` e reiniciar |
| Ajustar o tempo manual de referência | `UPDATE core.automations SET minutos_por_caso = ... WHERE slug = ...` (vale para as próximas execuções) |
