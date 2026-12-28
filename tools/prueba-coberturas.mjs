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
const tr = new Function(en.slice(en.indexOf('  var UI = {'), en.indexOf("  if (typeof document === 'undefined')")) + '\nreturn { UI, deAseguradora };')(); // hasta antes de la salida para el servidor, que corta la función
const cifras = (x) => (x.match(/\d+/g) ?? []).join(), faltan = [];
for (const x of JSON.parse(readFileSync('tools/coberturas-textos.json', 'utf8'))) {
  let i = 1; const es = web.textual(x).replace(/#(?!#)/g, () => 10 + i++), r = tr.UI[es] ?? tr.deAseguradora(es);
  if (r == null) faltan.push(x); else if (!/^No Cubre dias/.test(x)) assert.equal(cifras(r), cifras(es), x);
}
assert.deepEqual(faltan.filter((x) => !/^(##TU-#|(# SMM?DLV)|(# SMMLV)( \(#%\))?)$/.test(x)), []);
console.log('INGLES_OK');

// Ejemplos en lenguaje sencillo: el analizador entiende los textos reales de deducibles (los de 60 días de ofertas) y no calcula lo dudoso.
const ej = (en) => new Function('location', 'textual', 'cubre', 'peso', h.slice(h.indexOf('  // ---------- Ejemplos en lenguaje sencillo'), h.indexOf('  // ---------- fin de los ejemplos')) + '\nreturn { SMMLV, deducible, tuParte, ejemplo, arregloDe };')({ search: en ? '?lang=en' : '' }, web.textual, web.cubre, (n) => '$' + Math.round(n).toLocaleString('es-CO'));
const E = ej(false), S = E.SMMLV;
assert(S > 1_700_000, 'falta el salario mínimo de este año en SMMLV (cotizador-de-autos/index.html)');
const D = { '10%, minimo 1 SMMLV': [10, S], '10%, minimo 1.0 SMMLV': [10, S], '15%, mínimo 1 SMMLV': [15, S], '20%, minimo 2 SMMLV': [20, 2 * S], '10% - minimo 1 SMMLV': [10, S], '0% - minimo 0.8 SMMLV': [0, 0.8 * S], '0% - minimo 1.25 SMMLV': [0, 1.25 * S],
  '10%, minimo 0 SMMLV': [10, 0], '10%, minimo 0.0 SMMLV': [10, 0], '40%, minimo 0 SMMLV': [40, 0], '10%': [10, 0], 'Deducible Unico: 1 SMMLV': [0, S], 'Deducible Unico: 0.5 SMMLV': [0, 0.5 * S], 'Deducible Unico: 0 SMMLV': [0, 0], '1 SMMLV': [0, S], '0,5 SMMLV': [0, 0.5 * S], '0,8 SMMLV': [0, 0.8 * S],
  'Deducible Unico: 1.200.000': [0, 1_200_000], '$1.400.000': [0, 1_400_000], '1.000.000': [0, 1_000_000], 'Sin Deducible': [0, 0], 'Sin deducible': [0, 0] };
for (const [x, [pct, min]] of Object.entries(D)) assert.deepEqual(E.deducible(x), { pct, min }, x);
for (const x of ['No Cubre', 'NO', 'No Cubre perdidas parciales']) assert.deepEqual(E.deducible(x), { no: 1 }, x);
for (const x of ['2 SMMLV (100%)', 'Hasta 20 dias', 'SI']) assert.equal(E.deducible(x), null, x); // dudoso: no se calcula
const fr = E.deducible('Deducible Franquicia: Si el arreglo cuesta menos de 2 SMLMV deberas asumirlo, si es superior, todo lo paga SURA');
assert.deepEqual(fr, { franquicia: 2 * S }); assert.equal(E.tuParte(fr, 3_000_000), 3_000_000); assert.equal(E.tuParte(fr, 6_000_000), 0);
assert.equal(E.tuParte({ pct: 10, min: S }, 6_000_000), S); assert.equal(E.tuParte({ pct: 10, min: S }, 30_000_000), 3_000_000); assert.equal(E.tuParte({ pct: 0, min: S }, 1_000_000), 1_000_000); assert.equal(E.tuParte({ pct: 0, min: 0 }, 6_000_000), 0);
assert.equal(E.arregloDe(60_000_000), 6_000_000); assert.equal(E.arregloDe(20_000_000), 2_000_000); assert.equal(E.arregloDe(8_000_000), 1_000_000); assert.equal(E.arregloDe(0), 6_000_000);
const p = (n) => '$' + Math.round(n).toLocaleString('es-CO'), sin = (x) => x.replace(/<[^>]+>/g, '');
assert.equal(sin(E.ejemplo('DEBPPD', '10%, minimo 1 SMMLV', 60_000_000)), `Si chocas y el arreglo cuesta $6.000.000, tú pagas ${p(S)} y la aseguradora ${p(6_000_000 - S)}.`);
assert.equal(sin(E.ejemplo('DEBPTD', '10%, minimo 0 SMMLV', 60_000_000)), 'Si el carro queda destruido en un accidente, te pagan cerca de $54.000.000: el valor asegurado ($60.000.000) menos tu parte ($6.000.000).');
assert.equal(sin(E.ejemplo('DEBPTH', 'Sin Deducible', 60_000_000)), 'Si te roban el carro y no aparece, te pagan el valor asegurado completo: cerca de $60.000.000.');
assert.equal(sin(E.ejemplo('DEBPTH', 'No Cubre', 60_000_000)), 'Si te roban el carro y no aparece, este plan no te paga.');
assert.equal(sin(E.ejemplo('RESEXT', '$4.000.000.000', 0)), 'Si le causas daños a otra persona, a su carro o a sus cosas, la aseguradora paga hasta $4.000 millones.');
assert.equal(sin(E.ejemplo('DEBPPD', '2 SMMLV (100%)', 60_000_000)), 'Es tu parte cuando chocas y el carro se puede arreglar.'); // sin cifras inventadas
assert(/^If you crash and the repair costs \$6\.000\.000, you pay /.test(sin(ej(true).ejemplo('DEBPPD', '10%, minimo 1 SMMLV', 60_000_000))));
for (const tag of ['RESEXT', 'DEBPTD', 'DEBPTH', 'DEBPPD', 'VEHRPT', 'SERGRU']) for (const v of ['No Cubre', 'SI', '10%, minimo 1 SMMLV', 'Hasta 20 dias', '$800.000.000']) for (const V of [0, 45_000_000]) { const r = sin(E.ejemplo(tag, v, V)); assert(r.length > 15 && !/NaN|undefined|null|Infinity/.test(r), `${tag} ${v}: ${r}`); }
console.log('EJEMPLOS_OK', Object.keys(D).length);
