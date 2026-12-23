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
