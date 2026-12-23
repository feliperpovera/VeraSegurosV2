// Arma TODOS los correos de autos al cliente con el código real (sin red ni base: ambos simulados) en español y en inglés.
// Falla si al inglés le queda español, si un enlace no abre la página en inglés o si el correo en español cambia de idioma.
// node tools/prueba-correos-en.mjs [carpeta]   → con carpeta, guarda cada correo en .html para verlo.
import { registerHooks } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const EXPORTA = { '/autos/index.ts': 'correo_, tareas, expedir', '/autos-elegir/index.ts': 'elegir', '/autos-semanal/index.ts': 'html, asunto' };
registerHooks({
  resolve: (s, c, n) => /^(jsr|npm):/.test(s) ? { url: 'data:text/javascript,export const createClient=()=>globalThis.DB', shortCircuit: true } : n(s, c),
  load: (u, c, n) => { const r = n(u, c), k = Object.keys(EXPORTA).find((x) => u.endsWith('functions' + x)); return k ? { ...r, source: String(r.source) + `\nexport { ${EXPORTA[k]} };` } : r; } });
const tablas = {}, enviados = [];
const cadena = (t) => new Proxy(() => {}, { get: (_, k) => k === 'then' ? (ok) => ok({ data: tablas[t] ?? null, count: 0 }) : ['single', 'maybeSingle'].includes(k) ? () => Promise.resolve({ data: [tablas[t]].flat()[0] ?? null, count: 0 }) : (...a) => cadena(t) });
globalThis.DB = { from: cadena, rpc: async () => ({ data: false }), storage: { from: () => ({ upload: async () => ({}) }) } };
globalThis.Deno = { env: { get: (k) => k === 'SUPABASE_URL' ? 'http://x' : k === 'CORREO_INTERNO' || k === 'CORREO_DE' || /^WOZ/.test(k) ? undefined : 'x' }, serve() {} };
globalThis.fetch = async (u, o) => { if (String(u).endsWith('/functions/v1/correo')) enviados.push(JSON.parse(o.body)); return new Response('{}', { status: 200 }); };
const hoy = new Date().toISOString().slice(0, 10); Date.now = () => Date.parse(hoy + 'T15:00:00Z'); // 10 a.m. en Bogotá
const autos = await import('../supabase/functions/autos/index.ts'), eleg = await import('../supabase/functions/autos-elegir/index.ts'), sem = await import('../supabase/functions/autos-semanal/index.ts');
const N = { RESEXT: ['Responsabilidad Civil Extracontractual (Limite global)', '$4.000.000.000'], DEBPTD: ['Deducible Pérdida Total Daños', '10%, minimo 0 SMMLV'], DEBPTH: ['Deducible Pérdida Total Hurto', 'Sin Deducible'],
  DEBPPD: ['Deducible Pérdida Parcial Daños', 'Deducible Franquicia: Si el arreglo cuesta menos de 2 SMLMV deberas asumirlo, si es superior, todo lo paga SURA'], VEHRPT: ['Vehículo de reemplazo ante Pérdidas Totales', '15 dias P.Totales'] };
const cob = [...Object.entries(N).map(([tag, [cobertura, valor]]) => ({ tag, cobertura, valor })), { tag: 'VALASE', cobertura: 'Valor asegurado del vehículo', valor: '$51.000.000' }];
const ofs = [['SURA', 'Global', 'Premium', 3e6], ['Allianz', 'Auto', 'Premium', 4e6], ['Mapfre', 'Trebol', 'Básica', 2e6]].map(([aseguradora, plan, nivel, precio], i) => ({ evento: 'oferta', data: { id: 'o' + i, aseguradora, plan, nivel, precio, coberturas: cob } }));
const variantes = { placa: { placa: 'ABC123' }, cero: { placa: '' }, menor: { placa: 'ABC123', valor: 51e6, guia: 6e7, pct: 15 } };
const todo = async (idioma, extra) => {
  enviados.length = 0;
  const d = { nombre: 'Prueba', apellido: 'Vera', email: 'pruebas@veraseguros.com', tel: '3000000000', doc: '1000000000', ...extra, ...(idioma ? { idioma } : {}) };
  Object.assign(tablas, { auto_oferta: ofs, auto_parcial: [], correo_paso: [], config_interna: null, auto_expedicion: { id: 1 }, auto_cotizacion: [{ id: 'c1', token: 't1', datos: d, estado: 'aceptada', msg: 'Placa no encontrada', creado: new Date(Date.now() - 20 * 60_000).toISOString() }] });
  await autos.correo_(d.email, '123456', idioma);
  await autos.tareas();
  const png = 'iVBORw0KGgo=', rol = (r, tipo = 'image/png') => ({ rol: r, tipo, b64: png });
  await autos.expedir({ id: 'c1', t: 't1', acepta: true, oferta: { id: 'o0', aseguradora: 'SURA', plan: 'Global' }, campos: Array.from({ length: 30 }, (_, i) => ['Datos', 'Campo ' + i, 'x']), archivos: [rol('tarjeta'), rol('factura'), rol('cedula'), rol('cedula-reverso'), rol('firma')] });
  await eleg.elegir({ id: 'c1', t: 't1', oferta: { id: 'o0' } });
  const c = tablas.auto_cotizacion[0], { enIdioma } = await import('../supabase/functions/_shared/en.ts');
  const [a, h] = enIdioma(d, sem.asunto(d), sem.html(c, 'https://x/baja')); enviados.push({ to: [d.email], subject: a, html: h });
  return enviados.filter((m) => m.to.includes(d.email));
};
const limpio = (h) => h.replace(/<style[\s\S]*?<\/style>/g, '').split(/<[^>]*>/).map((x) => x.replace(/\s+/g, ' ').trim()).filter(Boolean);
const ES = /[áéíóúñ¿¡]|\b(de|del|la|el|los|las|por|para|hasta|sin|con|tu|tus|una|un|precio|oferta|ofertas|póliza|poliza|placa|seguro|asegura|nuevo|correo|valor|ver)\b/i;
const permitido = (x) => ES.test(x.replace(/Medellín|“no más”|Bolívar/g, ''));
let malos = [];
for (const [v, extra] of Object.entries(variantes)) {
  const es = await todo('', extra).then((x) => structuredClone(x)), en = await todo('en', extra);
  assert.equal(en.length, es.length); assert.ok(es.length >= 7, `solo ${es.length} correos`);
  es.forEach((m) => assert.ok(ES.test(m.subject) && !/car-insurance|your|insurer/i.test(m.html), 'el español cambió: ' + m.subject));
  en.forEach((m, i) => { if (process.argv[2]) { mkdirSync(process.argv[2], { recursive: true }); writeFileSync(`${process.argv[2]}/${v}-${i}.html`, '<meta charset="utf-8">' + m.html); }
    malos.push(...[m.subject, ...limpio(m.html)].filter(permitido).map((x) => `${v}-${i}: ${x}`));
    assert.ok(!m.html.includes('veraseguros.com/seguros/auto/'), 'enlace en español: ' + m.subject);
    assert.equal((m.html.match(/\$[\d.]+/g) ?? []).join(), (es[i].html.match(/\$[\d.]+/g) ?? []).join(), 'cambió una cifra: ' + m.subject); });
  if (v === 'placa') console.log(en.map((m) => '· ' + m.subject).join('\n'));
}
assert.deepEqual([...new Set(malos)], []); console.log('CORREOS_EN_OK');
