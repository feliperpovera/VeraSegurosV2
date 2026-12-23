// La página y los correos deben mostrar el nombre y el texto exactos de la aseguradora, iguales en las dos copias.
// Uso: node tools/prueba-coberturas.mjs
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import assert from 'node:assert';
const h = readFileSync('cotizador-de-autos/index.html', 'utf8'), t = readFileSync('supabase/functions/_shared/coberturas.ts', 'utf8');
const crea = (c) => new Function(c + '\nreturn { COBERTURA, textual, cubre };')();
const web = crea(h.slice(h.indexOf('  var COBERTURA = {'), h.indexOf('  function resumen(o){'))), srv = crea(stripTypeScriptTypes(t).replace(/export /g, ''));
const SI = ['10%, minimo 0 SMMLV', 'Deducible Unico: 1 SMMLV', 'Sin Deducible', '2 SMMLV (100%)', '15 dias P.Totales', '$4.000.000.000', '1.000.000', 'Hasta 50 SMDLV (Ilimitado)', 'SI'], NO = ['No Cubre', 'NO', 'No Cubre perdidas parciales'];
assert.deepEqual(web.COBERTURA, srv.COBERTURA);
for (const c of [web, srv]) { for (const v of [...SI, ...NO]) assert.equal(c.textual(v), v); assert(SI.every(c.cubre)); assert(!NO.some(c.cubre)); }
console.log('COBERTURAS_OK', SI.length + NO.length);
// Inglés: todo texto que ha mandado una aseguradora (tools/coberturas-textos.json, # = cifra) tiene traducción y conserva sus cifras.
const en = readFileSync('cotizador-de-autos/i18n-en.js', 'utf8');
const tr = new Function(en.slice(en.indexOf('  var UI = {'), en.indexOf('  var ATR = ')) + '\nreturn { UI, deAseguradora };')();
const cifras = (x) => (x.match(/\d+/g) ?? []).join(), faltan = [];
for (const x of JSON.parse(readFileSync('tools/coberturas-textos.json', 'utf8'))) {
  let i = 1; const es = web.textual(x).replace(/#(?!#)/g, () => 10 + i++), r = tr.UI[es] ?? tr.deAseguradora(es);
  if (r == null) faltan.push(x); else if (!/^No Cubre dias/.test(x)) assert.equal(cifras(r), cifras(es), x);
}
assert.deepEqual(faltan.filter((x) => !/^(##TU-#|(# SMM?DLV)|(# SMMLV)( \(#%\))?)$/.test(x)), []);
console.log('INGLES_OK');
