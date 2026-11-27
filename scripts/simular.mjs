// Simulador de operação: dispara eventos realistas nos webhooks do n8n
// para ver os fluxos, o banco e o painel funcionando juntos.
//
//   docker compose run --rm simulador          (dentro do Docker)
//   N8N_URL=http://localhost:5678 node scripts/simular.mjs   (no seu computador, Node 18+)
//
// Cenário: compras, abandonos com e sem consentimento, webhook repetido,
// vendas recuperadas, pedido de "SAIR" e mensagens de atendimento.
const N8N = process.env.N8N_URL || 'http://localhost:5678';
const PAUSA_MS = Number(process.env.PAUSA_MS || 400);
const esperar = (ms) => new Promise((ok) => setTimeout(ok, ms));
const agora = String(Date.now());
const rodada = agora.slice(-6);

const PRODUTOS = [
  ['Formação Excel para Negócios', 497],
  ['Planilhas Pro', 197],
  ['Mentoria Dados na Prática', 1497],
];
const NOMES = ['Renata Lopes', 'Gustavo Prado', 'Aline Freitas', 'Marcos Tavares', 'Jéssica Amaral',
  'Leonardo Brito', 'Paula Mendes', 'André Siqueira', 'Camila Duarte', 'Rodrigo Pires', 'Fernanda Lins', 'Otávio Sales'];

let seq = 0;
const cliente = (i, consentimento = true) => ({
  nome: NOMES[i % NOMES.length],
  email: `sim-${rodada}-${i}@example.com`,
  telefone: `+55009${agora.slice(-3)}${String(10000 + i).slice(-5)}`,
  consentimento_whatsapp: consentimento,
});

async function post(caminho, corpo) {
  for (let t = 1; ; t++) {
    try {
      const r = await fetch(`${N8N}/webhook/${caminho}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo),
      });
      const txt = await r.text();
      let json; try { json = JSON.parse(txt); } catch { json = { bruto: txt }; }
      return { ...json, http: r.status };
    } catch (e) {
      if (t >= 20) throw new Error(`n8n não respondeu em ${N8N}: ${e.message}`);
      if (t === 1) console.log('aguardando o n8n ficar pronto...');
      await esperar(3000);
    }
  }
}

const venda = (evento, i, produto, extra = {}) => ({
  external_id: `SIM-${rodada}-${++seq}`, plataforma: i % 2 ? 'kiwify' : 'hotmart',
  evento, produto: produto[0], valor: produto[1], cliente: cliente(i, extra.consentimento ?? true),
});

const contagem = {};
const anotar = (r) => { const k = r.http === 200 ? (r.motivo || r.acao || r.resolucao || r.status || 'ok') : `HTTP ${r.http}`; contagem[k] = (contagem[k] || 0) + 1; };

console.log(`Simulação ${rodada} → ${N8N}\n`);

// 1) Compras diretas
for (let i = 0; i < 4; i++) {
  const r = await post('vendas', venda('compra_aprovada', i, PRODUTOS[i % 3]));
  anotar(r); console.log(`compra aprovada        → ${r.http === 200 ? r.acao + ' (acesso liberado e boas-vindas)' : JSON.stringify(r)}`);
  await esperar(PAUSA_MS);
}

// 2) Abandonos com consentimento
const abandonos = [];
for (let i = 4; i < 9; i++) {
  const ev = ['pix_expirado', 'boleto_expirado', 'carrinho_abandonado'][i % 3];
  const corpo = venda(ev, i, PRODUTOS[i % 3]);
  const r = await post('vendas', corpo);
  anotar(r); abandonos.push(corpo);
  console.log(`${ev.padEnd(22)} → ${r.acao || r.status} (${r.envio || r.erro || r.motivo || ''})`);
  await esperar(PAUSA_MS);
}

// 3) Abandono sem consentimento (não pode receber mensagem)
{
  const r = await post('vendas', venda('carrinho_abandonado', 9, PRODUTOS[0], { consentimento: false }));
  anotar(r); console.log(`abandono sem consent.  → ${r.motivo} (nenhuma mensagem enviada)`);
}

// 4) Webhook repetido (idempotência)
{
  const r = await post('vendas', abandonos[0]);
  anotar(r); console.log(`webhook repetido       → ${r.motivo || r.acao} (nada duplicado)`);
}

// 5) Dois abandonos viram venda (recuperação atribuída)
for (const a of abandonos.slice(1, 3)) {
  await esperar(PAUSA_MS);
  const corpo = { ...a, external_id: `SIM-${rodada}-${++seq}`, evento: 'compra_aprovada' };
  const r = await post('vendas', corpo);
  anotar(r); console.log(`venda após recuperação → ${r.acao} · recuperada: ${r.recuperado}`);
}

// 6) Atendimento
const mensagens = [
  ['Comprei e ainda não recebi o acesso', 0],
  ['Como emito meu certificado?', 1],
  ['Preciso da segunda via do boleto', 2],
  ['Onde ficam as planilhas do módulo 2?', 3],
  ['Quero cancelar e pedir reembolso', 4],
  ['Vou reclamar no Procon, ninguém me responde', 5],
  ['Vocês têm desconto para empresas?', 6],
  ['SAIR', 7],
];
for (const [texto, i] of mensagens) {
  await esperar(PAUSA_MS);
  const c = cliente(i);
  const r = await post('atendimento', { nome: c.nome, telefone: c.telefone, mensagem: texto });
  anotar(r); console.log(`atendimento: "${texto.slice(0, 38).padEnd(38)}" → ${r.categoria} · ${r.resolucao}`);
}

console.log('\nResumo:', contagem);
console.log('Abra o painel em http://localhost:8080 para ver o impacto atualizado.');
