// =====================================================================
// Nó "Política de resposta" (n8n Code node)
//
// Decide se a mensagem é resolvida automaticamente ou vai para humano.
//  - Só categorias repetitivas, com confiança >= LIMIAR, são automáticas.
//  - Reembolso, reclamação e "outros" SEMPRE vão para humano.
//  - A resposta vem da base aprovada abaixo, nunca de texto livre da IA.
// =====================================================================

const LIMIAR = Number($env.LIMIAR_CONFIANCA || 0.75);

const BASE_APROVADA = {
  acesso:
    'Seu acesso é enviado por e-mail logo após a confirmação do pagamento (confira também o spam). ' +
    'Para trocar a senha, use "Esqueci minha senha" na área de membros. Se não resolver, responda ACESSO que um atendente assume.',
  certificado:
    'O certificado fica disponível na área de membros, em "Meus Certificados", assim que você concluir 100% das aulas.',
  pagamento:
    'A segunda via e as opções de parcelamento estão no link de pagamento enviado no e-mail da compra. ' +
    'Se o link expirou, responda PAGAMENTO que geramos um novo.',
  conteudo:
    'Os materiais de cada módulo (planilhas e apostilas) ficam na aba "Materiais", logo abaixo do vídeo da aula.',
  opt_out:
    'Pronto! Você não vai mais receber mensagens automáticas nossas. Se precisar de ajuda, é só chamar.',
};

const SEMPRE_HUMANO = ['reembolso', 'reclamacao', 'outros'];

return $input.all().map((item) => {
  const d = item.json;
  const podeAutomatizar =
    !SEMPRE_HUMANO.includes(d.categoria) &&
    Boolean(BASE_APROVADA[d.categoria]) &&
    (d.categoria === 'opt_out' || d.confianca >= LIMIAR);

  const motivo = podeAutomatizar
    ? 'repetitiva com resposta aprovada'
    : SEMPRE_HUMANO.includes(d.categoria)
      ? 'categoria sensível: decisão humana'
      : `confiança ${d.confianca} abaixo do limiar ${LIMIAR}`;

  return {
    json: {
      ...d,
      resolucao: podeAutomatizar ? 'automatica' : 'humano',
      resposta: podeAutomatizar
        ? BASE_APROVADA[d.categoria]
        : 'Recebemos sua mensagem e um atendente da equipe vai te responder em breve.',
      motivo,
    },
  };
});
