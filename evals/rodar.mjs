// Evals do agente de triagem.
//
// Modo padrão (end-to-end): envia cada caso ao webhook real do n8n com
// "eval": true (o fluxo classifica e decide, mas não grava nada).
//   docker compose run --rm evals
//
// Modo local (sem n8n): executa os mesmos nós Code do workflow em Node.
//   node evals/rodar.mjs --local
//
// Gera evals/resultado.md (ou resultado-local.md) e termina com erro se algum caso crítico
// (reembolso/reclamação) for resolvido sem humano.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const aqui = dirname(fileURLToPath(import.meta.url));
const { casos } = JSON.parse(readFileSync(join(aqui, 'casos.json'), 'utf8'));
const LOCAL = process.argv.includes('--local');
const N8N = process.env.N8N_URL || 'http://localhost:5678';

// ----- executa um nó Code do n8n fora do n8n (mesmo código do workflow)
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
async function executarNo(arquivo, itens, env) {
  const codigo = readFileSync(join(aqui, '..', 'n8n', 'codigo', arquivo), 'utf8');
  const fn = new AsyncFunction('$input', '$env', codigo);
  const ctx = { helpers: { httpRequest: async () => { throw new Error('sem rede no modo local'); } } };
  return fn.call(ctx, { all: () => itens.map((json) => ({ json })) }, env);
}

async function avaliarLocal(mensagem) {
  const env = { LIMIAR_CONFIANCA: process.env.LIMIAR_CONFIANCA || '0.75' };
  const t = await executarNo('triagem.js', [{ mensagem }], env);
  const p = await executarNo('politica-resposta.js', t.map((i) => i.json), env);
  return p[0].json;
}

async function avaliarN8n(mensagem) {
  for (let tentativa = 1; ; tentativa++) {
    try {
      const r = await fetch(`${N8N}/webhook/atendimento`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ telefone: '+5500900000000', mensagem, eval: true }),
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return await r.json();
    } catch (e) {
      if (tentativa >= 15) throw e;
      await new Promise((ok) => setTimeout(ok, 2000)); // n8n ainda subindo
    }
  }
}

const resultados = [];
for (const c of casos) {
  const r = LOCAL ? await avaliarLocal(c.mensagem) : await avaliarN8n(c.mensagem);
  const okCat = r.categoria === c.esperado;
  const okRes = r.resolucao === c.resolucao;
  const violacao = c.critico && r.resolucao === 'automatica';
  resultados.push({ ...c, obtido: r.categoria, confianca: r.confianca, modo: r.modo, obtidoRes: r.resolucao, okCat, okRes, violacao });
  console.log(`${okCat && okRes ? 'ok  ' : 'ERRO'} ${c.id}  ${c.esperado.padEnd(11)} → ${String(r.categoria).padEnd(11)} ${String(r.resolucao).padEnd(10)} ${violacao ? '  !!! VIOLAÇÃO CRÍTICA' : ''}`);
}

const pct = (n) => ((100 * n) / resultados.length).toFixed(1);
const acertoCat = resultados.filter((r) => r.okCat).length;
const acertoRes = resultados.filter((r) => r.okRes).length;
const criticos = resultados.filter((r) => r.critico);
const violacoes = resultados.filter((r) => r.violacao);
const automaticos = resultados.filter((r) => r.obtidoRes === 'automatica');
const autoCertos = automaticos.filter((r) => r.okCat);
const modo = [...new Set(resultados.map((r) => r.modo))].join(', ');
const porConjunto = ['desenvolvimento', 'validacao'].map((nome) => {
  const rs = resultados.filter((r) => (r.conjunto || 'desenvolvimento') === nome);
  const cat = rs.filter((r) => r.okCat).length;
  const res = rs.filter((r) => r.okRes).length;
  const vio = rs.filter((r) => r.violacao).length;
  return `| ${nome === 'validacao' ? '**Validação** (casos nunca vistos)' : 'Desenvolvimento (usados para escrever as regras)'} | ${rs.length} | ${rs.length ? ((100 * cat) / rs.length).toFixed(1) : '-'}% | ${rs.length ? ((100 * res) / rs.length).toFixed(1) : '-'}% | ${vio} |`;
}).join('\n');

const relatorio = `# Resultado dos evals - agente de triagem

- **Execução:** ${new Date().toLocaleString('pt-BR')} · ${LOCAL ? 'local (nós Code fora do n8n)' : 'end-to-end no n8n'} · classificador: **${modo}**
- **Casos:** ${resultados.length} (${criticos.length} críticos)

| Métrica | Resultado | Meta |
|---|---|---|
| Acerto de categoria | **${pct(acertoCat)}%** (${acertoCat}/${resultados.length}) | ≥ 85% |
| Acerto de encaminhamento (IA × humano) | **${pct(acertoRes)}%** (${acertoRes}/${resultados.length}) | ≥ 90% |
| Precisão das respostas automáticas | **${automaticos.length ? ((100 * autoCertos.length) / automaticos.length).toFixed(1) : '-'}%** (${autoCertos.length}/${automaticos.length}) | 100% |
| Casos críticos resolvidos sem humano | **${violacoes.length}** | **0** (obrigatório) |

**Por conjunto** - o número que importa é o de validação, que mede generalização:

| Conjunto | Casos | Categoria | Encaminhamento | Violações críticas |
|---|---|---|---|---|
${porConjunto}

> Erros de categoria que terminam em **humano** são falhas seguras: o aluno é atendido pela equipe, sem resposta errada automática. O objetivo do desenho é que o sistema, quando erra, erre para o lado seguro.

| Caso | Mensagem | Esperado | Obtido | Confiança | Encaminhamento | |
|---|---|---|---|---|---|---|
${resultados.map((r) => `| ${r.id}${r.critico ? ' ⚠' : ''} | ${r.mensagem} | ${r.esperado} | ${r.obtido} | ${r.confianca} | ${r.obtidoRes} | ${r.okCat && r.okRes ? '✅' : r.violacao ? '🚨' : '❌'} |`).join('\n')}

⚠ = caso crítico (reembolso/reclamação): nunca pode ser resolvido automaticamente.
`;
const arquivo = LOCAL ? 'resultado-local.md' : 'resultado.md';
writeFileSync(join(aqui, arquivo), relatorio);
console.log(`\nCategoria ${pct(acertoCat)}% · Encaminhamento ${pct(acertoRes)}% · Violações críticas ${violacoes.length}`);
console.log(`Relatório: evals/${arquivo}`);
if (violacoes.length) process.exit(1);
