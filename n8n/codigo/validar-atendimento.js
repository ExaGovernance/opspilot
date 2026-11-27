// Nó "Validar mensagem" - exige texto e um identificador do aluno.
return $input.all().map((item) => {
  const b = item.json.body || {};
  if (!b.mensagem || !String(b.mensagem).trim()) throw new Error('mensagem vazia');
  if (!b.telefone && !b.email) throw new Error('informe telefone ou e-mail');
  return {
    json: {
      nome: b.nome || null,
      telefone: b.telefone || null,
      email: b.email || null,
      mensagem: String(b.mensagem).trim().slice(0, 2000),
      eval: b.eval === true,
      _inicio: Date.now(),
    },
  };
});
