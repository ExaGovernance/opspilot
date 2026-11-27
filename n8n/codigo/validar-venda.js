// Nó "Validar payload" - recusa eventos incompletos antes de tocar no banco
// e marca o início da execução para medir a duração.
const EVENTOS = ['compra_aprovada', 'pix_expirado', 'boleto_expirado', 'carrinho_abandonado'];

return $input.all().map((item) => {
  const b = item.json.body || {};
  const erros = [];
  if (!b.external_id) erros.push('external_id ausente');
  if (!EVENTOS.includes(b.evento)) erros.push(`evento inválido: ${b.evento}`);
  if (!b.produto) erros.push('produto ausente');
  if (typeof b.valor !== 'number' || b.valor < 0) erros.push('valor deve ser número >= 0');
  if (!b.cliente || (!b.cliente.email && !b.cliente.telefone)) erros.push('cliente sem e-mail e sem telefone');
  if (erros.length) throw new Error(`Payload inválido: ${erros.join('; ')}`);
  return { json: { evento: b, _inicio: Date.now() } };
});
