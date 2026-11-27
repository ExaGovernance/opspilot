// Nó "Enviar WhatsApp"
// - Com WHATSAPP_API_URL definido: envia de verdade (formato compatível com
//   Evolution API / Z-API: POST { number, text }).
// - Sem ele: modo simulação (o envio é só registrado no banco).
// FALHA_SIMULADA_PCT permite testar o caminho de erro e o alerta no painel.
const saida = [];
for (const item of $input.all()) {
  const d = item.json;
  const pctFalha = Number($env.FALHA_SIMULADA_PCT || 0);
  if (Math.random() * 100 < pctFalha) {
    throw new Error('WhatsApp API indisponível (falha simulada)');
  }
  if ($env.WHATSAPP_API_URL) {
    await this.helpers.httpRequest({
      method: 'POST',
      url: $env.WHATSAPP_API_URL,
      headers: { apikey: $env.WHATSAPP_API_KEY || '', 'Content-Type': 'application/json' },
      body: { number: d.telefone, text: d.mensagem },
      json: true,
      timeout: 15000,
    });
    saida.push({ json: { ...d, envio: 'whatsapp' } });
  } else {
    saida.push({ json: { ...d, envio: 'simulado' } });
  }
}
return saida;
