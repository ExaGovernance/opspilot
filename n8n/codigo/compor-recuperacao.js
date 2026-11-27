// Nó "Compor mensagem" - texto de recuperação por tipo de evento.
// Sempre identifica a escola e oferece a opção de sair (consentimento/LGPD).
const MODELOS = {
  pix_expirado: (n, p) =>
    `Oi, ${n}! Aqui é da Escola Prisma. O Pix da sua inscrição em ${p} expirou, mas sua vaga ainda está reservada. Quer que eu gere um novo código?`,
  boleto_expirado: (n, p) =>
    `Oi, ${n}! Aqui é da Escola Prisma. O boleto de ${p} venceu. Posso te enviar um novo ou, se preferir, o link para pagar no cartão?`,
  carrinho_abandonado: (n, p) =>
    `Oi, ${n}! Aqui é da Escola Prisma. Vi que você começou a inscrição em ${p} e não concluiu. Ficou alguma dúvida que eu possa responder?`,
};

return $input.all().map((item) => {
  const d = item.json;
  const primeiroNome = String(d.nome || '').split(' ')[0] || 'tudo bem';
  const texto = MODELOS[d.evento](primeiroNome, d.produto) + '\n\nSe não quiser receber mensagens, responda SAIR.';
  return { json: { ...d, mensagem: texto } };
});
