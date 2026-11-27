// OpsPilot - painel de automações (JavaScript puro, sem build)
// Consome as views do schema "api" via PostgREST em /api (somente leitura).
'use strict';

const API = window.OPSPILOT_API || '/api';
const CORES = { vendas_recuperacao: 'var(--a1)', atendimento_triagem: 'var(--a2)', onboarding_acesso: 'var(--a3)' };
const ROTULO_STATUS = { novo: 'Novo', em_recuperacao: 'Em recuperação', cliente: 'Cliente', perdido: 'Perdido' };

const $ = (s) => document.querySelector(s);
// Todo texto vindo do banco é escapado: mensagens de clientes são entrada não confiável
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const brl = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
const n1 = (v) => Number(v || 0).toLocaleString('pt-BR', { maximumFractionDigits: 1 });
const n2 = (v) => Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const int = (v) => Number(v || 0).toLocaleString('pt-BR');
const quando = (iso) => {
  if (!iso) return '-';
  const min = Math.round((Date.now() - new Date(iso)) / 60000);
  if (min < 1) return 'agora';
  if (min < 60) return `há ${min} min`;
  if (min < 1440) return `há ${Math.round(min / 60)} h`;
  return new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
};

async function get(caminho) {
  const r = await fetch(`${API}/${caminho}`);
  if (!r.ok) throw new Error(`${caminho}: HTTP ${r.status}`);
  return r.json();
}

// ------------------------------------------------------------------ visão geral
async function carregarVisao() {
  const [[resumo], automacoes, diario, [funil], falhas] = await Promise.all([
    get('v_resumo'),
    get('v_automacoes?order=slug'),
    get('v_execucoes_diarias?order=dia'),
    get('v_funil_recuperacao'),
    get('v_falhas_recentes?order=criado_em.desc&limit=6'),
  ]);

  $('#kpis').innerHTML = [
    ['Horas economizadas', n1(resumo.horas_economizadas) + ' h', `${n1(resumo.horas_por_dia)} h por dia`, true],
    ['Economia operacional', brl(resumo.economia_brl), 'custo-hora da equipe'],
    ['Receita recuperada', brl(resumo.receita_recuperada), 'vendas após recuperação', true],
    ['Taxa de sucesso', n1(resumo.taxa_sucesso) + '%', `${int(resumo.execucoes)} execuções`],
    ['Atendimento pela IA', n1(resumo.atendimento_automatico_pct) + '%', 'só o repetitivo'],
    ['Fila humana', int(resumo.fila_humana), 'casos aguardando equipe'],
  ].map(([rot, val, det, d]) => `<div class="kpi${d ? ' destaque' : ''}"><div class="rot">${rot}</div><div class="val">${val}</div><div class="det">${det}</div></div>`).join('');

  desenharGrafico(diario, automacoes);
  desenharFunil(funil);

  $('#tab-automacoes').innerHTML = `
    <tr><th>Automação</th><th>Área</th><th>Dono</th><th class="num">Execuções</th><th class="num">Sucesso</th>
        <th class="num">Falhas</th><th class="num">Horas</th><th class="num">Economia</th><th class="num">Receita</th>
        <th class="num">Duração</th><th>Última</th><th>Saúde</th></tr>` +
    automacoes.map((a) => {
      const taxa = Number(a.taxa_sucesso || 0);
      const saude = taxa >= 98 ? ['ok', 'Saudável'] : taxa >= 95 ? ['atencao', 'Atenção'] : ['critico', 'Crítica'];
      return `<tr>
        <td><i style="display:inline-block;width:9px;height:9px;border-radius:3px;background:${CORES[a.slug]};margin-right:7px"></i><b>${esc(a.nome)}</b></td>
        <td>${esc(a.area)}</td><td>${esc(a.dono)}</td>
        <td class="num">${int(a.execucoes)}</td><td class="num">${n1(a.taxa_sucesso)}%</td>
        <td class="num">${int(a.falhas)}</td><td class="num">${n1(a.horas_economizadas)}</td>
        <td class="num">${brl(a.economia_brl)}</td><td class="num">${Number(a.receita_recuperada) ? brl(a.receita_recuperada) : '-'}</td>
        <td class="num">${a.duracao_media_ms ? n1(a.duracao_media_ms / 1000) + ' s' : '-'}</td>
        <td>${quando(a.ultima_execucao)}</td>
        <td><span class="pill ${saude[0]}">${saude[1]}</span></td></tr>`;
    }).join('');

  $('#falhas').innerHTML = falhas.length
    ? falhas.map((f) => `<div class="falha"><span class="q">!</span><div style="flex:1"><b>${esc(f.nome)}</b> · ${esc(f.detalhe?.erro || 'erro')} <span class="dica">${esc(f.referencia || '')}</span></div><span class="t">${quando(f.criado_em)}</span></div>`).join('')
    : '<div class="vazio">Nenhuma falha registrada</div>';
}

function desenharGrafico(diario, automacoes) {
  const dias = [...new Set(diario.map((d) => d.dia))];
  const slugs = automacoes.map((a) => a.slug);
  const horas = (dia, slug) => (diario.find((d) => d.dia === dia && d.automacao === slug)?.minutos_economizados || 0) / 60;
  const totais = dias.map((dia) => slugs.reduce((s, sl) => s + horas(dia, sl), 0));
  const max = Math.max(1, ...totais) * 1.1;
  const L = 760, A = 230, mE = 34, mB = 22, larg = (L - mE) / dias.length;

  let svg = `<svg viewBox="0 0 ${L} ${A}" role="img" aria-label="Horas economizadas por dia">`;
  for (let i = 0; i <= 4; i++) {
    const v = (max / 4) * i, y = A - mB - ((A - mB - 8) * v) / max;
    svg += `<line x1="${mE}" x2="${L}" y1="${y}" y2="${y}" stroke="#E3E8EF"/><text x="${mE - 6}" y="${y + 4}" font-size="10" fill="#5B6678" text-anchor="end">${n1(v)}h</text>`;
  }
  dias.forEach((dia, i) => {
    let base = A - mB;
    slugs.forEach((sl) => {
      const h = ((A - mB - 8) * horas(dia, sl)) / max;
      base -= h;
      svg += `<rect x="${mE + i * larg + 2}" y="${base}" width="${larg - 4}" height="${h}" rx="2" fill="${CORES[sl]}"><title>${esc(dia)} · ${esc(sl)}: ${n1(horas(dia, sl))} h</title></rect>`;
    });
    if (i % 5 === 0 || i === dias.length - 1) {
      const [, m, d] = dia.split('-');
      svg += `<text x="${mE + i * larg + larg / 2}" y="${A - 6}" font-size="10" fill="#5B6678" text-anchor="middle">${d}/${m}</text>`;
    }
  });
  $('#grafico').innerHTML = svg + '</svg>';
  $('#legenda').innerHTML = automacoes.map((a) => `<span><i style="background:${CORES[a.slug]}"></i>${esc(a.nome)}</span>`).join('');
}

function desenharFunil(f) {
  const base = Math.max(1, f.abandonos);
  const etapas = [
    ['Abandonos (Pix, boleto, carrinho)', f.abandonos],
    ['Contatados com consentimento', f.contatados],
    ['Recuperados (compraram)', f.recuperados],
  ];
  $('#funil').innerHTML = etapas.map(([r, v]) => `
    <div class="etapa"><div class="cab"><span>${r}</span><b>${int(v)}</b></div>
    <div class="barra"><div style="width:${Math.max(2, (100 * v) / base)}%"></div></div></div>`).join('') + `
    <div class="receita"><span>Receita recuperada<br><span class="dica" style="color:#B7C3D6">taxa de ${n1(f.taxa_recuperacao)}% dos contatados</span></span><b>${brl(f.receita_recuperada)}</b></div>
    <div class="nota">${int(f.sem_consentimento)} abandonos não receberam mensagem por falta de consentimento.</div>`;
}

// ------------------------------------------------------------------ CRM
let leadSelecionado = null;
async function carregarCRM() {
  const busca = $('#busca').value.trim();
  const status = $('#filtro-status').value;
  let q = 'v_crm_leads?order=ultima_interacao.desc.nullslast&limit=60';
  if (busca) q += `&nome=ilike.*${encodeURIComponent(busca)}*`;
  if (status) q += `&status=eq.${status}`;
  const leads = await get(q);
  $('#tab-leads').innerHTML = `<tr><th>Nome</th><th>Contato</th><th>Status</th><th class="num">Pago</th><th>Recuperação</th><th>Última interação</th></tr>` +
    (leads.length ? leads.map((l) => `
      <tr class="clicavel${l.id === leadSelecionado ? ' sel' : ''}" data-id="${l.id}">
        <td><b>${esc(l.nome)}</b>${l.opt_out ? ' <span class="pill critico">saiu</span>' : ''}</td>
        <td class="dica">${esc(l.telefone || l.email)}</td>
        <td><span class="pill st-${esc(l.status)}">${ROTULO_STATUS[l.status] || esc(l.status)}</span></td>
        <td class="num">${Number(l.total_pago) ? brl(l.total_pago) : '-'}</td>
        <td>${l.teve_recuperacao ? '<span class="pill ok">recuperado</span>' : ''}</td>
        <td>${quando(l.ultima_interacao)}</td></tr>`).join('')
    : '<tr><td colspan="6" class="vazio">Nenhum lead encontrado</td></tr>');
  document.querySelectorAll('#tab-leads tr.clicavel').forEach((tr) =>
    tr.addEventListener('click', () => { leadSelecionado = Number(tr.dataset.id); carregarCRM(); carregarLinhaTempo(); }));
}

async function carregarLinhaTempo() {
  if (!leadSelecionado) return;
  const msgs = await get(`v_mensagens?lead_id=eq.${leadSelecionado}&order=criado_em&limit=50`);
  const autor = { cliente: 'cliente', agente_ia: 'agente de IA', automacao: 'automação', humano: 'equipe' };
  $('#linha-tempo').innerHTML = `<div class="cab-lead"><b>${esc(msgs[0]?.nome || 'Lead')}</b> <span class="dica">${msgs.length} interações</span></div>` +
    (msgs.length ? msgs.map((m) => `<div class="msg ${m.direcao}">${esc(m.conteudo)}
      <div class="meta">${autor[m.autor] || esc(m.autor)} · ${esc(m.categoria || '')} · ${new Date(m.criado_em).toLocaleString('pt-BR')}</div></div>`).join('')
      : '<div class="vazio">Sem mensagens</div>');
}

// ------------------------------------------------------------------ atendimento
async function carregarAtendimento() {
  const [cats, fila] = await Promise.all([get('v_atendimento_categorias?order=total.desc'), get('v_fila_humana?order=criado_em.desc&limit=15')]);
  const max = Math.max(1, ...cats.map((c) => c.total));
  $('#categorias').innerHTML = cats.map((c) => `
    <div class="cat"><div class="cab"><span><b>${esc(c.categoria)}</b> <span class="dica">confiança média ${n2(c.confianca_media)}</span></span><span>${int(c.automaticos)} IA · ${int(c.humanos)} humano</span></div>
    <div class="barra" style="width:${(100 * c.total) / max}%"><div class="a" style="width:${(100 * c.automaticos) / c.total}%"></div><div class="h" style="width:${(100 * c.humanos) / c.total}%"></div></div></div>`).join('') +
    `<div class="legenda"><span><i style="background:var(--ciano)"></i>resolvido pela IA</span><span><i style="background:var(--violeta)"></i>encaminhado para humano</span></div>`;
  $('#fila').innerHTML = fila.length ? fila.map((t) => `
    <div class="fila-item"><div class="topo-f"><b>${esc(t.nome)}</b><span class="t dica">${quando(t.criado_em)}</span></div>
    <div>${esc(t.mensagem)}</div>
    <div class="dica"><span class="pill ${['reembolso', 'reclamacao'].includes(t.categoria) ? 'critico' : 'atencao'}">${esc(t.categoria)}</span> confiança ${n2(t.confianca)} · ${esc(t.modo_classificacao)}</div></div>`).join('')
    : '<div class="vazio">Fila vazia</div>';
}

// ------------------------------------------------------------------ ciclo
let abaAtual = 'visao';
const carregadores = { visao: carregarVisao, crm: async () => { await carregarCRM(); await carregarLinhaTempo(); }, atendimento: carregarAtendimento };

async function atualizar() {
  try {
    await carregadores[abaAtual]();
    $('#pulso').classList.remove('erro');
    $('#atualizado').textContent = 'atualizado às ' + new Date().toLocaleTimeString('pt-BR');
  } catch (e) {
    $('#pulso').classList.add('erro');
    $('#atualizado').textContent = 'API indisponível: ' + e.message;
  }
}

function abrirAba(nome) {
  if (!carregadores[nome]) nome = 'visao';
  document.querySelectorAll('.aba, .painel-aba').forEach((el) => el.classList.remove('ativa'));
  document.querySelector(`.aba[data-aba="${nome}"]`).classList.add('ativa');
  $(`#aba-${nome}`).classList.add('ativa');
  abaAtual = nome;
  atualizar();
}
document.querySelectorAll('.aba').forEach((b) => b.addEventListener('click', () => {
  history.replaceState(null, '', '#' + b.dataset.aba);
  abrirAba(b.dataset.aba);
}));
// Endereços compartilháveis: #crm, #atendimento, #crm:<id do lead>
const [abaInicial, leadInicial] = location.hash.slice(1).split(':');
if (leadInicial) leadSelecionado = Number(leadInicial);
let tempoBusca;
$('#busca').addEventListener('input', () => { clearTimeout(tempoBusca); tempoBusca = setTimeout(carregarCRM, 300); });
$('#filtro-status').addEventListener('change', carregarCRM);

abrirAba(abaInicial || 'visao');
setInterval(atualizar, 10000);
