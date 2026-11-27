// Nó "Liberar acesso" - simula a API da área de membros (Hotmart Club,
// Memberkit, etc.) e gera o link de primeiro acesso.
const saida = [];
for (const item of $input.all()) {
  const d = item.json.body || item.json;
  if (!d.order_id || !d.lead_id) throw new Error('order_id e lead_id são obrigatórios');
  const pctFalha = Number($env.FALHA_SIMULADA_PCT || 0);
  if (Math.random() * 100 < pctFalha) throw new Error('timeout na API da área de membros (falha simulada)');

  const token = Math.random().toString(36).slice(2, 10);
  const primeiroNome = String(d.nome || '').split(' ')[0] || 'aluno(a)';
  saida.push({
    json: {
      ...d,
      _inicio: Date.now(),
      link_acesso: `https://membros.escolaprisma.example/primeiro-acesso/${token}`,
      mensagem:
        `Bem-vindo(a) à Escola Prisma, ${primeiroNome}! Seu acesso a ${d.produto} já está liberado. ` +
        `Crie sua senha aqui: https://membros.escolaprisma.example/primeiro-acesso/${token}`,
    },
  });
}
return saida;
