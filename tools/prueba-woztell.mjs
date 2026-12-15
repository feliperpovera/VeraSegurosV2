// Prueba sin red de supabase/functions/_shared/woztell.ts: node tools/prueba-woztell.mjs (Node 24: lee TypeScript directo).
import assert from 'node:assert';
const env = { WOZTELL_TOKEN: 'tk' }, pedidos = [];
globalThis.Deno = { env: { get: (k) => env[k] } };
let respuestas = [];
globalThis.fetch = async (url, o) => { pedidos.push({ url: String(url), cuerpo: o?.body ? JSON.parse(o.body) : null }); const j = respuestas.shift(); return { ok: true, status: 200, json: async () => j }; };
const w = await import('../supabase/functions/_shared/woztell.ts');

// Variables: en orden, sin saltos de línea ni 4+ espacios, y nunca vacías.
assert.deepEqual(w.parametros(['nombre', 'mensaje', 'falta'], { nombre: 'Ana', mensaje: 'Seguro: Autos\nPóliza: 1\t\n  Valor:      $5' }).map((p) => p.text), ['Ana', 'Seguro: Autos · Póliza: 1 · Valor:   $5', '-']);

// Envío: celular colombiano con prefijo 57, plantilla y variables; devuelve el id del mensaje.
respuestas = [{ ok: 1, sendResult: { result: [{ ok: 1, messageEvent: { messageId: 'm1' } }] } }];
assert.deepEqual(await w.enviarPlantilla('3001234567', { meta_nombre: 'vera_x', idioma: 'es', variables: ['nombre'] }, { nombre: 'Ana' }), { error: '', id: 'm1' });
assert.equal(pedidos[0].cuerpo.recipientId, '573001234567');
assert.deepEqual(pedidos[0].cuerpo.response[0], { type: 'TEMPLATE', elementName: 'vera_x', languageCode: 'es', components: [{ type: 'body', parameters: [{ type: 'text', text: 'Ana' }] }] });
// Celular que no es colombiano de 10 dígitos: no sale nada.
for (const malo of ['6041234567', '300123456', '573001234567', '']) assert.equal((await w.enviarPlantilla(malo, { meta_nombre: 'x', idioma: 'es' }, {})).error, 'Celular no válido');
assert.equal(pedidos.length, 1);
// Woztell responde error.
respuestas = [{ ok: 0, err_code: 100 }];
assert.match((await w.enviarPlantilla('3001234567', { meta_nombre: 'x', idioma: 'es' }, {})).error, /^Woztell 200 .*100/);

// Plantillas: sin token del canal avisa; con token, una fila por nombre e idioma con estado en español y variables contadas.
assert.match((await w.plantillasMeta()).error, /WOZTELL_CANAL_TOKEN/);
env.WOZTELL_CANAL_TOKEN = 'canal';
respuestas = [{ ok: 1, result: { wabaId: 'W1' } }, { ok: 1, paging: { hasNext: false }, data: [
  { name: 'vera_cartera_vencida', category: 'UTILITY', templates: [{ language: 'es', status: 'APPROVED', components: [{ type: 'HEADER', format: 'TEXT', text: 'Vera' }, { type: 'BODY', text: 'Hola {{1}}: {{2}}. Gracias, {{1}}.' }] }] },
  { name: 'vera_soat', category: 'MARKETING', templates: [{ language: 'es', status: 'REJECTED', components: [{ type: 'BODY', text: 'Tu SOAT vence' }] }, { language: 'en', status: 'PENDING', components: [] }] }] }];
const r = await w.plantillasMeta();
assert.equal(r.error, '');
assert.deepEqual(r.lista.map((p) => [p.nombre, p.idioma, p.categoria, p.estado, p.variables]), [['vera_cartera_vencida', 'es', 'utility', 'aprobada', 2], ['vera_soat', 'es', 'marketing', 'rechazada', 0], ['vera_soat', 'en', 'marketing', 'pendiente', 0]]);
assert(pedidos.at(-1).url.includes('whatsapp-message-templates') && pedidos.at(-1).url.includes('wabaId=W1'));

// Open API: el error de permisos sale claro.
respuestas = [{ errors: [{ message: 'Not Authorized: At least one of these scope api:admin, channel:list missing.' }] }];
assert.match((await w.openApi('{ x }')).error, /al token le falta uno de estos permisos: api:admin, channel:list$/);
console.log('woztell: bien');
