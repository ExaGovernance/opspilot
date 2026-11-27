// Gera o JWT do papel "automacao" para o n8n escrever na API (PostgREST).
// Uso: node scripts/gerar-token.mjs <JWT_SECRET>   (mínimo 32 caracteres)
import { createHmac } from 'node:crypto';

const segredo = process.argv[2] || process.env.JWT_SECRET;
if (!segredo || segredo.length < 32) {
  console.error('Informe um JWT_SECRET com pelo menos 32 caracteres.');
  process.exit(1);
}
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const cabecalho = b64({ alg: 'HS256', typ: 'JWT' });
const carga = b64({ role: 'automacao', iss: 'opspilot' });
const assinatura = createHmac('sha256', segredo).update(`${cabecalho}.${carga}`).digest('base64url');
console.log(`${cabecalho}.${carga}.${assinatura}`);
