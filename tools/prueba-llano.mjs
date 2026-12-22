// La página (cotizador-de-autos/index.html) y los correos (supabase/functions/_shared/llano.ts) deben traducir igual las coberturas.
// Uso: node tools/prueba-llano.mjs [index.html] [llano.ts]
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import assert from 'node:assert';
const h = readFileSync(process.argv[2] ?? 'cotizador-de-autos/index.html', 'utf8'), t = readFileSync(process.argv[3] ?? 'supabase/functions/_shared/llano.ts', 'utf8');
const crea = (c) => new Function(c + '\nreturn { LLANO, llano, cubre };')();
const web = crea(h.slice(h.indexOf('  var LLANO = {'), h.indexOf('  function resumen(o){'))), srv = crea(stripTypeScriptTypes(t).replace(/export /g, ''));
const CASOS = [
  ['DEBPTD', '10%, minimo 0 SMMLV', 'Te cubre el 90%. Tú pagas el 10%'], ['DEBPPD', '10%, minimo 1 SMMLV', 'Te cubre el 90%. Tú pagas el 10% (mínimo 1 salario mínimo)'],
  ['DEBPPD', '0% - minimo 0.8 SMMLV', 'Tú pagas 0,8 salarios mínimos; el resto lo paga el seguro'], ['DEBPTD', 'Deducible Unico: 0 SMMLV', 'Te cubre el 100%'], ['DEBPTD', 'Sin Deducible', 'Te cubre el 100%'],
  ['DEBPPD', '1.000.000', 'Tú pagas $1.000.000; el resto lo paga el seguro'], ['DEBPPD', 'No Cubre perdidas parciales', 'No te cubre'], ['DEBPPD', 'NO', 'No te cubre'],
  ['DEBPPD', '2 SMMLV (100%)', 'Si el arreglo cuesta menos de 2 salarios mínimos, lo pagas tú; si cuesta más, el seguro paga todo'],
  ['VEHRPT', '15 dias P.Totales', 'Hasta 15 días (solo si es pérdida total)'], ['VEHRPT', 'PP 7 dias y PT 21 dias', 'Hasta 7 días si es un daño parcial y 21 días si es pérdida total'],
  ['RESEXT', '$4.000.000.000', 'Te cubre hasta $4.000.000.000'], ['SERGRU', '50 SMDLV', 'Hasta 50 salarios mínimos diarios'],
];
assert.deepEqual(web.LLANO, srv.LLANO);
for (const [k, v, ok] of CASOS) { assert.equal(web.llano(k, v), ok); assert.equal(srv.llano(k, v), ok); assert.equal(web.cubre(v), srv.cubre(v)); }
console.log('LLANO_OK', CASOS.length);
