// Gera os workflows do n8n (n8n/workflows/*.json) a partir do código em n8n/codigo/.
// A lógica fica versionada em arquivos .js testáveis; o JSON é derivado.
// Uso: node scripts/build-workflows.mjs
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const codigo = (arq) => readFileSync(join(raiz, 'n8n/codigo', arq), 'utf8');

const uuid = (semente) => {
  const h = createHash('sha1').update(semente).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
};

// ------------------------------------------------------------- fábricas de nós
const webhook = (wf, nome, path, pos) => ({
  parameters: { httpMethod: 'POST', path, responseMode: 'responseNode', options: {} },
  id: uuid(wf + nome), name: nome, type: 'n8n-nodes-base.webhook', typeVersion: 2,
  position: pos, webhookId: uuid(wf + nome + 'hook'),
});

const code = (wf, nome, arquivo, pos, { comSaidaDeErro = false } = {}) => ({
  parameters: { jsCode: codigo(arquivo) },
  id: uuid(wf + nome), name: nome, type: 'n8n-nodes-base.code', typeVersion: 2, position: pos,
  ...(comSaidaDeErro ? { onError: 'continueErrorOutput' } : {}),
});

const rpc = (wf, nome, funcao, corpo, pos) => ({
  parameters: {
    method: 'POST',
    url: `={{ $env.API_URL }}/rpc/${funcao}`,
    sendHeaders: true,
    headerParameters: { parameters: [{ name: 'Authorization', value: '=Bearer {{ $env.API_TOKEN }}' }] },
    sendBody: true,
    specifyBody: 'json',
    jsonBody: `={{ JSON.stringify({ p: ${corpo} }) }}`,
    options: { timeout: 10000 },
  },
  id: uuid(wf + nome), name: nome, type: 'n8n-nodes-base.httpRequest', typeVersion: 4.2, position: pos,
  retryOnFail: true, maxTries: 3, waitBetweenTries: 1000,
});

// Chamada a outro fluxo: falha do destino não derruba o chamador
// (o destino registra a própria falha no painel).
const httpPost = (wf, nome, url, corpo, pos) => ({
  parameters: {
    method: 'POST', url, sendBody: true, specifyBody: 'json',
    jsonBody: `={{ JSON.stringify(${corpo}) }}`, options: { timeout: 30000 },
  },
  id: uuid(wf + nome), name: nome, type: 'n8n-nodes-base.httpRequest', typeVersion: 4.2, position: pos,
  onError: 'continueRegularOutput',
});

const responder = (wf, nome, corpo, pos, status = 200) => ({
  parameters: {
    respondWith: 'json',
    responseBody: `={{ JSON.stringify(${corpo}) }}`,
    options: status === 200 ? {} : { responseCode: status },
  },
  id: uuid(wf + nome), name: nome, type: 'n8n-nodes-base.respondToWebhook', typeVersion: 1.1, position: pos,
});

const condicao = (wf, chave, esquerda, operador, direita = '') => ({
  options: { caseSensitive: true, leftValue: '', typeValidation: 'loose', version: 2 },
  conditions: [{ id: uuid(wf + chave), leftValue: esquerda, rightValue: direita, operator: operador }],
  combinator: 'and',
});

const switchNo = (wf, nome, campo, saidas, pos) => ({
  parameters: {
    rules: {
      values: saidas.map((valor) => ({
        conditions: condicao(wf, nome + valor, `={{ ${campo} }}`, { type: 'string', operation: 'equals' }, valor),
        renameOutput: true,
        outputKey: valor,
      })),
    },
    options: { fallbackOutput: 'extra', renameFallbackOutput: 'outros' },
  },
  id: uuid(wf + nome), name: nome, type: 'n8n-nodes-base.switch', typeVersion: 3.2, position: pos,
});

const ifNo = (wf, nome, expressao, pos) => ({
  parameters: {
    conditions: condicao(wf, nome, `={{ ${expressao} }}`, { type: 'boolean', operation: 'true', singleValue: true }),
    options: {},
  },
  id: uuid(wf + nome), name: nome, type: 'n8n-nodes-base.if', typeVersion: 2.2, position: pos,
});

const nota = (wf, texto, pos, largura = 420, altura = 160) => ({
  parameters: { content: texto, width: largura, height: altura },
  id: uuid(wf + texto), name: `Nota ${uuid(wf + texto).slice(0, 4)}`,
  type: 'n8n-nodes-base.stickyNote', typeVersion: 1, position: pos,
});

// conexões: [origem, saídaIndex, destino]
const ligar = (pares) => {
  const c = {};
  for (const [de, saida, para] of pares) {
    c[de] ??= { main: [] };
    while (c[de].main.length <= saida) c[de].main.push([]);
    c[de].main[saida].push({ node: para, type: 'main', index: 0 });
  }
  return c;
};

const workflow = (id, nome, nodes, connections) => ({
  id, name: nome, nodes, connections, active: true, pinData: {},
  settings: { executionOrder: 'v1', saveDataErrorExecution: 'all', saveDataSuccessExecution: 'all' },
  tags: [], meta: { templateCredsSetupCompleted: true },
});

// ---------------------------------------------------- 01 Vendas e recuperação
const W1 = 'vendas';
const inicio1 = `$('Validar payload').first().json`;
const wf1 = workflow('OpsPilotVendas01', 'OpsPilot 01 - Vendas e recuperação', [
  nota(W1, '## 01 Vendas e recuperação\nWebhook da plataforma (Hotmart/Kiwify).\n- **Compra aprovada** → dispara o onboarding\n- **Pix/boleto expirado ou carrinho** → mensagem de recuperação, só com consentimento\n- Toda execução é registrada para medir impacto', [-40, -120], 520, 190),
  webhook(W1, 'Webhook vendas', 'vendas', [0, 300]),
  code(W1, 'Validar payload', 'validar-venda.js', [220, 300], { comSaidaDeErro: true }),
  rpc(W1, 'Registrar evento (RPC)', 'registrar_evento_venda', '$json.evento', [440, 280]),
  switchNo(W1, 'Próxima ação', '$json.acao', ['recuperar', 'onboarding'], [660, 280]),
  code(W1, 'Compor mensagem', 'compor-recuperacao.js', [900, 100]),
  code(W1, 'Enviar WhatsApp', 'enviar-whatsapp.js', [1120, 100], { comSaidaDeErro: true }),
  rpc(W1, 'Registrar mensagem', 'registrar_mensagem',
    `{ lead_id: $('Enviar WhatsApp').first().json.lead_id, direcao: 'saida', autor: 'automacao', conteudo: $('Enviar WhatsApp').first().json.mensagem, categoria: 'recuperacao' }`,
    [1360, 20]),
  rpc(W1, 'Registrar execução: sucesso', 'registrar_execucao',
    `{ automacao: 'vendas_recuperacao', status: 'sucesso', duracao_ms: Date.now() - ${inicio1}._inicio, referencia: ${inicio1}.evento.external_id, detalhe: { evento: ${inicio1}.evento.evento, envio: $('Enviar WhatsApp').first().json.envio } }`,
    [1580, 20]),
  responder(W1, 'Responder: recuperação', `{ status: 'mensagem_enviada', acao: 'recuperar', envio: $('Enviar WhatsApp').first().json.envio }`, [1800, 20]),
  rpc(W1, 'Registrar execução: falha', 'registrar_execucao',
    `{ automacao: 'vendas_recuperacao', status: 'falha', duracao_ms: Date.now() - ${inicio1}._inicio, referencia: ${inicio1}.evento.external_id, detalhe: { erro: String($json.error || 'erro desconhecido') } }`,
    [1360, 200]),
  // 200 de propósito: o evento foi aceito e a falha fica no painel para reprocessar.
  // Um 5xx faria a plataforma reenviar, e o reenvio seria barrado como duplicado.
  responder(W1, 'Responder: falha no envio', `{ status: 'falha', erro: 'envio não concluído; registrado no painel para reprocessar' }`, [1580, 200]),
  httpPost(W1, 'Disparar onboarding', `={{ $env.N8N_INTERNAL_URL }}/webhook/onboarding`, '$json', [900, 320]),
  responder(W1, 'Responder: onboarding', `{ status: 'ok', acao: 'onboarding', recuperado: $('Registrar evento (RPC)').first().json.recuperado }`, [1120, 320]),
  rpc(W1, 'Registrar execução: ignorado', 'registrar_execucao',
    `{ automacao: 'vendas_recuperacao', status: 'ignorado', duracao_ms: Date.now() - ${inicio1}._inicio, referencia: ${inicio1}.evento.external_id, detalhe: { motivo: $json.acao } }`,
    [900, 500]),
  responder(W1, 'Responder: ignorado', `{ status: 'ignorado', motivo: $('Registrar evento (RPC)').first().json.acao }`, [1120, 500]),
  responder(W1, 'Responder: payload inválido', `{ status: 'erro', erro: String($json.error) }`, [440, 500], 400),
], ligar([
  ['Webhook vendas', 0, 'Validar payload'],
  ['Validar payload', 0, 'Registrar evento (RPC)'],
  ['Validar payload', 1, 'Responder: payload inválido'],
  ['Registrar evento (RPC)', 0, 'Próxima ação'],
  ['Próxima ação', 0, 'Compor mensagem'],
  ['Próxima ação', 1, 'Disparar onboarding'],
  ['Próxima ação', 2, 'Registrar execução: ignorado'],
  ['Compor mensagem', 0, 'Enviar WhatsApp'],
  ['Enviar WhatsApp', 0, 'Registrar mensagem'],
  ['Enviar WhatsApp', 1, 'Registrar execução: falha'],
  ['Registrar mensagem', 0, 'Registrar execução: sucesso'],
  ['Registrar execução: sucesso', 0, 'Responder: recuperação'],
  ['Registrar execução: falha', 0, 'Responder: falha no envio'],
  ['Disparar onboarding', 0, 'Responder: onboarding'],
  ['Registrar execução: ignorado', 0, 'Responder: ignorado'],
]));

// ---------------------------------------------------- 02 Atendimento com IA
const W2 = 'atendimento';
const wf2 = workflow('OpsPilotAtend002', 'OpsPilot 02 - Atendimento com IA', [
  nota(W2, '## 02 Atendimento com IA\n- A IA **classifica**; a resposta vem de uma **base aprovada**\n- Reembolso, reclamação e dúvidas fora da base → **humano**\n- Confiança abaixo do limiar → **humano**\n- `eval: true` → só avalia, não grava (usado pelos evals)', [-40, -140], 520, 200),
  webhook(W2, 'Webhook atendimento', 'atendimento', [0, 300]),
  code(W2, 'Validar mensagem', 'validar-atendimento.js', [220, 300], { comSaidaDeErro: true }),
  code(W2, 'Agente de triagem', 'triagem.js', [440, 280]),
  code(W2, 'Política de resposta', 'politica-resposta.js', [660, 280]),
  ifNo(W2, 'É avaliação (eval)?', '$json.eval === true', [880, 280]),
  responder(W2, 'Responder: avaliação', `{ categoria: $json.categoria, confianca: $json.confianca, modo: $json.modo, resolucao: $json.resolucao, motivo: $json.motivo, resposta: $json.resposta }`, [1100, 140]),
  rpc(W2, 'Registrar atendimento', 'registrar_atendimento',
    `{ nome: $json.nome, telefone: $json.telefone, email: $json.email, mensagem: $json.mensagem, categoria: $json.categoria, confianca: $json.confianca, modo: $json.modo, resolucao: $json.resolucao, resposta: $json.resposta }`,
    [1100, 380]),
  rpc(W2, 'Registrar execução', 'registrar_execucao',
    `{ automacao: 'atendimento_triagem', status: 'sucesso', minutos_economizados: $('Política de resposta').first().json.resolucao === 'automatica' ? 4 : 1, duracao_ms: Date.now() - $('Validar mensagem').first().json._inicio, referencia: 'ticket-' + $json.ticket_id, detalhe: { categoria: $('Política de resposta').first().json.categoria, resolucao: $('Política de resposta').first().json.resolucao, modo: $('Política de resposta').first().json.modo, aviso: $('Política de resposta').first().json.aviso } }`,
    [1320, 380]),
  responder(W2, 'Responder ao aluno', `{ resposta: $('Política de resposta').first().json.resposta, resolucao: $('Política de resposta').first().json.resolucao, categoria: $('Política de resposta').first().json.categoria }`, [1540, 380]),
  responder(W2, 'Responder: mensagem inválida', `{ status: 'erro', erro: String($json.error) }`, [440, 500], 400),
], ligar([
  ['Webhook atendimento', 0, 'Validar mensagem'],
  ['Validar mensagem', 0, 'Agente de triagem'],
  ['Validar mensagem', 1, 'Responder: mensagem inválida'],
  ['Agente de triagem', 0, 'Política de resposta'],
  ['Política de resposta', 0, 'É avaliação (eval)?'],
  ['É avaliação (eval)?', 0, 'Responder: avaliação'],
  ['É avaliação (eval)?', 1, 'Registrar atendimento'],
  ['Registrar atendimento', 0, 'Registrar execução'],
  ['Registrar execução', 0, 'Responder ao aluno'],
]));

// ---------------------------------------------------- 03 Onboarding e acesso
const W3 = 'onboarding';
const wf3 = workflow('OpsPilotOnboard3', 'OpsPilot 03 - Onboarding e acesso', [
  nota(W3, '## 03 Onboarding e acesso\nChamado pelo fluxo 01 a cada compra aprovada.\nLibera o acesso na área de membros e envia boas-vindas em segundos (antes: ~5 h).', [-40, -100], 520, 150),
  webhook(W3, 'Webhook onboarding', 'onboarding', [0, 300]),
  code(W3, 'Liberar acesso', 'liberar-acesso.js', [220, 300], { comSaidaDeErro: true }),
  rpc(W3, 'Registrar boas-vindas', 'registrar_mensagem',
    `{ lead_id: $json.lead_id, direcao: 'saida', autor: 'automacao', conteudo: $json.mensagem, categoria: 'onboarding' }`,
    [440, 200]),
  rpc(W3, 'Registrar execução: sucesso', 'registrar_execucao',
    `{ automacao: 'onboarding_acesso', status: 'sucesso', duracao_ms: Date.now() - $('Liberar acesso').first().json._inicio, referencia: 'pedido-' + $('Liberar acesso').first().json.order_id, detalhe: { produto: $('Liberar acesso').first().json.produto } }`,
    [660, 200]),
  responder(W3, 'Responder: acesso liberado', `{ status: 'acesso_liberado', link: $('Liberar acesso').first().json.link_acesso }`, [880, 200]),
  rpc(W3, 'Registrar execução: falha', 'registrar_execucao',
    `{ automacao: 'onboarding_acesso', status: 'falha', referencia: 'pedido-' + ($('Webhook onboarding').first().json.body.order_id || '?'), detalhe: { erro: String($json.error || 'erro desconhecido') } }`,
    [440, 420]),
  responder(W3, 'Responder: falha', `{ status: 'falha', erro: 'acesso não liberado; registrado no painel' }`, [660, 420], 502),
], ligar([
  ['Webhook onboarding', 0, 'Liberar acesso'],
  ['Liberar acesso', 0, 'Registrar boas-vindas'],
  ['Liberar acesso', 1, 'Registrar execução: falha'],
  ['Registrar boas-vindas', 0, 'Registrar execução: sucesso'],
  ['Registrar execução: sucesso', 0, 'Responder: acesso liberado'],
  ['Registrar execução: falha', 0, 'Responder: falha'],
]));

mkdirSync(join(raiz, 'n8n/workflows'), { recursive: true });
for (const [arq, wf] of [['01-vendas-recuperacao.json', wf1], ['02-atendimento-ia.json', wf2], ['03-onboarding-acesso.json', wf3]]) {
  // valida conexões: todo destino precisa existir
  const nomes = new Set(wf.nodes.map((n) => n.name));
  for (const [de, { main }] of Object.entries(wf.connections)) {
    if (!nomes.has(de)) throw new Error(`${arq}: origem inexistente ${de}`);
    for (const saida of main) for (const c of saida) if (!nomes.has(c.node)) throw new Error(`${arq}: destino inexistente ${c.node}`);
  }
  writeFileSync(join(raiz, 'n8n/workflows', arq), JSON.stringify(wf, null, 2) + '\n');
  console.log(`ok  n8n/workflows/${arq}  (${wf.nodes.length} nós)`);
}
