# Estudo de caso - Escola Prisma Digital

> **Empresa fictícia**, criada para esta demonstração. Os números do diagnóstico são hipóteses realistas de uma operação de infoprodutos de porte médio, usadas para mostrar o método. As métricas do painel são geradas pelo próprio sistema em funcionamento.

## 1. Contexto

A Escola Prisma Digital vende cursos online por plataformas como Hotmart e Kiwify, com cerca de **25 vendas por dia** e picos de 5 a 10 vezes esse volume em lançamentos. A equipe de operação tem **3 pessoas** que fazem atendimento, recuperação de vendas e liberação de acesso, quase tudo à mão pelo WhatsApp e por planilhas.

O sintoma relatado pela gestão: *"a equipe está sempre apagando incêndio e mesmo assim perdemos vendas"*.

## 2. Diagnóstico: como o trabalho acontece hoje (as-is)

Mapeamento feito acompanhando a rotina da equipe por uma semana.

| Processo | Volume/dia | Tempo manual por caso | Horas/dia | Problema principal |
|---|---:|---:|---:|---|
| **Recuperação de Pix/boleto expirado e carrinho abandonado** | 40 eventos | 6 min | 4,0 h | Só metade dos eventos é tratada; o resto expira sem contato. Recuperação de 8%. |
| **Atendimento a alunos (WhatsApp)** | 120 mensagens | 4 min | 8,0 h | 60% das mensagens são repetitivas (acesso, certificado, segunda via). Tempo de resposta de 6 h. |
| **Liberação de acesso e onboarding** | 25 vendas | 3 min | 1,25 h | Feito em lote 2x ao dia: o aluno espera em média 5 h e 12% abrem chamado "não recebi o acesso". |
| **Total** | | | **13,25 h/dia** | Quase 2 pessoas em tempo integral só em tarefas repetitivas |

**Fluxo atual da recuperação (as-is):**

```
Plataforma avisa por e-mail → alguém vê (quando vê) → copia nome e telefone para a planilha
→ abre o WhatsApp Web → escreve a mensagem do zero → anota na planilha → ninguém mede o resultado
```

**Gargalos encontrados:**
1. **Ninguém mede nada.** Não se sabe quanto foi recuperado, quanto tempo se gasta nem o que funciona.
2. **Dependência de pessoas.** Se a pessoa da recuperação falta, as vendas expiram.
3. **O atendimento repetitivo** consome o tempo que deveria ir para casos complexos (reembolso, reclamação).
4. **O onboarding atrasado** gera chamados de atendimento, ou seja, um processo ruim alimenta outro.

## 3. Priorização

Critério: impacto (receita, horas e experiência do aluno) contra esforço e risco de implantação.

| Automação | Impacto | Esforço | Risco | Decisão |
|---|---|---|---|---|
| Onboarding automático após a compra | Médio (1,25 h/dia e elimina 12% dos chamados) | **Baixo** | Baixo | **Fazer primeiro**: ganho rápido, reduz a fila do atendimento |
| Recuperação de vendas | **Alto** (receita direta) | Médio | Médio (consentimento e tom) | **Fazer**, com regra de consentimento e opção de sair |
| Triagem de atendimento com IA | **Alto** (8 h/dia) | Médio | **Alto** (resposta errada ao aluno) | **Fazer com controle**: IA responde só o repetitivo; o sensível vai para humano; evals antes de ligar |

## 4. Desenho da solução (to-be)

```
Plataforma de vendas ──webhook──► n8n ──► Banco (Supabase/PostgreSQL) ◄── Painel de automações
                                   │
         ┌─────────────────────────┼──────────────────────────┐
         ▼                         ▼                          ▼
   Venda aprovada            Pix/carrinho              Mensagem do aluno
   → acesso + boas-vindas    → mensagem de             → agente de IA classifica
     em segundos               recuperação               → responde o repetitivo
                               (com consentimento)       → escala o sensível
         └─────────────────────────┴──────────────────────────┘
                                   ▼
              Toda execução é registrada: status, tempo economizado e R$
```

**Regras de negócio e governança desenhadas junto com a gestão:**
- Recuperação **só para quem consentiu** e com opção de sair ("responda SAIR"). Quem pede para sair nunca mais recebe.
- **Idempotência:** se a plataforma reenviar o mesmo webhook, nada é duplicado.
- O agente de IA **nunca** decide sozinho sobre reembolso, cancelamento ou reclamação: esses casos sempre vão para humano.
- Se a IA estiver indisponível ou com baixa confiança, o caso vai para humano (o sistema não "chuta").
- Toda automação registra a própria execução, para que o impacto seja **medido, não estimado**.

## 5. Como o impacto é medido

Cada automação tem no catálogo o **tempo manual por caso** levantado no diagnóstico e o **custo-hora** da equipe (R$ 35/h). A cada execução bem-sucedida, o sistema registra:

- **minutos economizados** = tempo manual do caso;
- **economia em R$** = minutos × custo-hora ÷ 60;
- **receita recuperada** = valor da venda paga depois de uma mensagem de recuperação (atribuição em até 7 dias).

O painel mostra esses números por automação, por dia e no total, junto com a taxa de falhas, para que a operação saiba **o que funciona, quanto retorna e onde agir**.

## 6. Resultado esperado

| Indicador | Antes | Meta |
|---|---|---|
| Horas/dia em tarefas repetitivas | 13,25 h | < 4 h |
| Eventos de recuperação tratados | 50% | 100% (com consentimento) |
| Tempo para o aluno receber o acesso | ~5 h | < 1 min |
| Mensagens resolvidas sem humano | 0% | 50 a 60% (só as repetitivas) |
| Impacto medido | não existia | painel em tempo real |
