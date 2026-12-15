// Prueba de humo: ejecuta las tres vistas con datos falsos y un DOM mínimo (sin sesión ni red).
import fs from 'node:fs'; import assert from 'node:assert';
const src = fs.readFileSync(process.argv[2], 'utf8');
const toma = (ini, fin) => { const a = src.indexOf(ini), b = src.indexOf(fin, a + 1); assert(a > 0 && b > a, ini); return src.slice(a, b); };
const codigo = ['const esc = ', 'const cop = ', 'const hoy = ', 'const fecha = ', 'const nombreDe = ', 'const fechaLarga = ', 'const MESES = ', 'const ESTADO_REN = ', 'const TONO = ', 'const selEstado = ', 'const nombreMes = ', 'const anillo = '].map((k) => toma('\n' + k, '\n')).join('\n')
  + toma('\nasync function todas(', '\n}\n') + '\n}\n' + toma('\nasync function renovaciones(', '\n}\n') + '\n}\n' + toma('\nconst ESTADOS_CONC', '\n}\n') + '\n}\n' + toma('\nasync function cruzada(', '\n}\n') + '\n}\n';
const datos = {
  conciliacion_comision: [{ id: '1', persona_id: 'p1', cliente: 'Ana <b>', aseguradora: 'SURA', ramo: 'Autos', numero: '1', vigencia_desde: '2026-01-01', vigencia_hasta: '2027-01-01', prima: 1000, prima_pagada: 0, tasa_esperada: 0.125, comision_esperada: 125, esperada_hoy: 125, comision_pagada: 0, diferencia: 125, estado: 'Revisar', en_informes: false, colectiva: false },
    { id: '2', persona_id: null, cliente: null, aseguradora: 'HDI', ramo: 'Hogar', numero: '2', vigencia_desde: '2026-02-01', vigencia_hasta: null, prima: null, prima_pagada: 500, tasa_esperada: null, comision_esperada: null, esperada_hoy: null, comision_pagada: 100, diferencia: null, estado: 'Pagado', en_informes: true, colectiva: true }],
  venta_cruzada: [{ id: 'p1', nombre: 'Ana', telefono: '3000000000', asesor_id: 'e1', polizas: 1, prima: 900, tiene: 'Autos', falta: ['Salud', 'Vida', 'Hogar'] }, { id: 'p2', nombre: 'Luis', telefono: null, asesor_id: null, polizas: 2, prima: 5000, tiene: 'Autos, Salud', falta: ['Vida', 'Hogar'] }],
  produccion: [{ id: 'a', persona_id: 'p1', aseguradora: 'SURA', ramo: 'Autos', numero: '1', vigencia_hasta: '2026-12-20', renovacion: 'pendiente', prima_neta: 100 }],
  poliza_activa: [{ id: 'a', estado: 'vigente', renovacion: 'renovada', prima_neta: 300, vigencia_hasta: '2026-03-01', ramo: 'Autos', aseguradora: 'SURA' }, { id: 'b', estado: 'cancelada', renovacion: 'no_renueva', prima_neta: 100, vigencia_hasta: '2026-05-01', cancelada_el: '2026-02-01', ramo: 'Autos', aseguradora: 'SURA' },
    { id: 'c', estado: 'cancelada', renovacion: 'no_renueva', prima_neta: 100, vigencia_hasta: '2026-06-01', cancelada_el: null, ramo: 'Autos', aseguradora: 'SURA' }, { id: 'd', estado: 'no_vigente', renovacion: 'no_renueva', prima_neta: 200, vigencia_hasta: '2026-07-01', ramo: 'Autos', aseguradora: 'SURA' }],
};
const consulta = (t) => { const q = { then: (ok) => ok({ data: datos[t], error: null }) }; for (const k of ['select', 'gte', 'lte', 'neq', 'order', 'range', 'in', 'eq', 'limit']) q[k] = () => q; return q; };
const sb = { from: consulta }, recordado = {}, equipo = [{ id: 'e1', nombre: 'Asesor Uno' }], yo = { rol: 'gerente' };
const m = { innerHTML: '', querySelector: () => ({}), querySelectorAll: () => [] };
const enlazar = () => {}, personas = async () => ({ p1: { id: 'p1', nombre: 'Ana' } }), subirPolizas = () => {}, endosos = () => {}, guardo = () => {}, gestionar = () => {}, aviso = () => {};
const { conciliacion, cruzada, renovaciones } = new Function('sb', 'recordado', 'equipo', 'yo', 'enlazar', 'personas', 'subirPolizas', 'endosos', 'guardo', 'gestionar', 'aviso', codigo + '\nreturn { conciliacion, cruzada, renovaciones };')(sb, recordado, equipo, yo, enlazar, personas, subirPolizas, endosos, guardo, gestionar, aviso);
await conciliacion(m); assert(m.innerHTML.includes('Ana &lt;b&gt;') && m.innerHTML.includes('Revisar · 1') && !m.innerHTML.includes('HDI Hogar') && !/undefined|NaN/.test(m.innerHTML), 'conciliación');
await conciliacion(m, '', ''); assert(m.innerHTML.includes('HDI Hogar') && m.innerHTML.indexOf('SURA Autos') < m.innerHTML.indexOf('HDI Hogar') && !/undefined|NaN/.test(m.innerHTML), 'conciliación todas');
await cruzada(m); assert(m.innerHTML.indexOf('Luis') < m.innerHTML.indexOf('>Ana<') && /Monoproducto<\/small><strong>1</.test(m.innerHTML) && /Sin Salud<\/small><strong>1</.test(m.innerHTML) && !/undefined|NaN/.test(m.innerHTML), 'cruzada');
await cruzada(m, 'Salud', 'e1'); assert(!m.innerHTML.includes('Luis'), 'cruzada filtro');
await renovaciones(m, 2026, '', 12, '', '');
// 4 esperadas, 1 cancelada antes (la sin fecha no cuenta), 3 por renovar, 1 renovada = 33 %, prima 300 de 600 = 50 %
assert(/Esperadas en 2026<\/small><strong>4</.test(m.innerHTML) && /antes de su fecha<\/small><strong>1</.test(m.innerHTML) && /Por renovar<\/small><strong>3</.test(m.innerHTML) && /% renovadas<\/small><strong>33%</.test(m.innerHTML) && /prima renovada<\/small><strong>50%</.test(m.innerHTML), 'renovaciones');
// Avisos automáticos: los cuatro tipos, la cola de hoy (1 a enviar + 1 retenida por alza) y los topes.
Object.assign(datos, { cobro_etapa: [{ clave: 'c', tipo: 'cumpleanos', orden: 2, nombre: 'Cumple <i>', dias_desde: 0, dias_hasta: 0, estilo: '', plantilla: 'Feliz cumpleaños', repetir_dias: 300, activa: false }, { clave: 'r', tipo: 'renovacion', orden: 1, nombre: 'Renueva', dias_desde: -30, dias_hasta: -25, estilo: '', plantilla: 'Renovación próxima', repetir_dias: 60, activa: true }],
  aviso_cola: [{ etapa: 'r', email: 'a@b.co', retenido: false }, { etapa: 'r', email: 'c@d.co', retenido: true }, { etapa: 'r', email: null, retenido: false }], plantilla: [{ nombre: 'Feliz cumpleaños' }], aviso_tope: [{ ramo: 'Salud', tope_pct: 20 }] });
const cobroAuto = new Function('sb', 'esc', toma('\nconst AVISO_TIPOS', '\n') + toma('\nasync function cobroAuto(', '\n}\n') + '\n}\nreturn cobroAuto;')(sb, (v) => String(v ?? '').replace(/</g, '&lt;'));
await cobroAuto(m); assert(m.innerHTML.indexOf('Renueva') < m.innerHTML.indexOf('Cumple &lt;i>') && m.innerHTML.includes('>1 <span') && m.innerHTML.includes('+1 por alza') && m.innerHTML.includes('value="Salud"') && m.innerHTML.includes('value="20"') && !/undefined|NaN/.test(m.innerHTML), 'avisos');
// Automatizaciones: horarios UTC ↔ Colombia (con cruce de día), próxima corrida, y la pantalla con un proceso sin catálogo y uno caído.
Object.assign(datos, { parametro: [{ clave: 'p1', valor: 3, unidad: 'días', nombre: 'Vence <pronto>', descripcion: 'd', minimo: 1, maximo: 30, area: 'Control' }, { clave: 'p2', valor: 200000, unidad: '$', nombre: 'Margen', descripcion: 'd', minimo: 0, maximo: 5000000, area: 'Control' }],
  automatizacion_cambio: [{ cuando: '2026-12-14T15:00:00+00:00', quien: 'g@v.co', tipo: 'proceso', objeto: 'vigia', campo: 'horario', anterior: '*/15 * * * *', nuevo: '0 1 * * 2-6' }] });
sb.rpc = async () => ({ data: [{ jobname: 'vigia', nombre: 'Vigía <b>', descripcion: 'Revisa', area: 'Control', riesgo: 'r', horario: '*/15 * * * *', activo: true, ultima: '2026-12-14T15:00:00+00:00', estado: 'succeeded', mensaje: '1 row', fallas_24h: 0, proceso: null },
  { jobname: 'job-raro', nombre: 'job-raro', descripcion: null, area: 'Sin clasificar', riesgo: null, horario: '7 3 1-5 * 2', activo: false, ultima: null, estado: null, mensaje: null, fallas_24h: 0, proceso: null },
  { jobname: 'val', nombre: 'Validación', descripcion: 'Valida', area: 'Pólizas', riesgo: 'r', horario: '35 11 * * *', activo: true, ultima: '2026-12-14T11:35:00+00:00', estado: 'succeeded', mensaje: null, fallas_24h: 2, proceso: { ok: false, error: 'se cayó' } }], error: null });
const A = new Function('sb', 'yo', 'esc', 'plural', 'ventana', 'preguntar', 'aviso', 'guardo', toma('\n// ───────── Automatizaciones', '\n// ───────── Ajustes') + '\nreturn { automatizaciones, cronHumano, cronDe, proximaCorrida, CRON_OK };')(sb, yo, (v) => String(v ?? '').replace(/</g, '&lt;'), (n, u, v) => `${n} ${n === 1 ? u : v}`, () => {}, () => {}, aviso, guardo);
const limpio = (t) => t?.replace(/[  ]/g, ' ');
for (const [c, t] of [['*/15 * * * *', 'cada 15 minutos'], ['* * * * *', 'cada minuto'], ['25 * * * *', 'cada hora, al minuto 25'], ['35 11 * * *', 'todos los días a las 6:35 a. m.'], ['0 14 * * *', 'todos los días a las 9:00 a. m.'], ['0 18 19 12 *', 'cada año el 19 de diciembre a la 1:00 p. m.'],
  ['*/20 13-20 * * 1-5', 'lunes a viernes cada 20 min de 8 a. m. a 3 p. m.'], ['0 16 * * 6', 'los sábados a las 11:00 a. m.'], ['0 1 * * 2-6', 'lunes a viernes a las 8:00 p. m.'], ['30 3 * * 1', 'los domingos a las 10:30 p. m.'], ['0 16 * * 2,6', 'los martes y sábados a las 11:00 a. m.'], ['7 3 1-5 * 2', null]])
  assert.equal(limpio(A.cronHumano(c)), t, c);
assert.equal(A.cronDe('diario', '06:00'), '0 11 * * *'); assert.equal(A.cronDe('diario', '21:30'), '30 2 * * *'); assert.equal(A.cronDe('habiles', '08:00'), '0 13 * * 1-5'); assert.equal(A.cronDe('habiles', '20:00'), '0 1 * * 2-6'); assert.equal(A.cronDe('c15'), '*/15 * * * *');
for (const h of ['00:00', '06:15', '18:59', '19:00', '23:45']) assert.equal(limpio(A.cronHumano(A.cronDe('habiles', h))), `lunes a viernes a la${[1, 13].includes(+h.slice(0, 2)) ? '' : 's'} ${(+h.slice(0, 2)) % 12 || 12}:${h.slice(3)} ${+h.slice(0, 2) < 12 ? 'a. m.' : 'p. m.'}`, h);
assert(A.CRON_OK.test('*/20 13-20 * * 1-5') && !A.CRON_OK.test('* * * *') && !A.CRON_OK.test('0 9 * * MON') && !A.CRON_OK.test('@daily') && !A.CRON_OK.test('0 9 * * *; drop'), 'patrón de cron');
const lunes = Date.UTC(2026, 11, 14, 15, 7); // lunes 14-dic-2026 15:07 UTC
assert.equal(A.proximaCorrida('*/15 * * * *', lunes).toISOString(), '2026-12-14T15:15:00.000Z'); assert.equal(A.proximaCorrida('35 11 * * *', lunes).toISOString(), '2026-12-15T11:35:00.000Z');
assert.equal(A.proximaCorrida('0 16 * * 6', lunes).toISOString(), '2026-12-19T16:00:00.000Z'); assert.equal(A.proximaCorrida('0 0 29 2 *', lunes), null);
await A.automatizaciones(m);
assert(m.innerHTML.includes('Vigía &lt;b>') && m.innerHTML.includes('2 de 3') && m.innerHTML.includes('<code>7 3 1-5 * 2</code>') && m.innerHTML.includes('Proceso sin descripción') && m.innerHTML.includes('se cayó') && m.innerHTML.includes('2 fallas en 24 h')
  && m.innerHTML.includes('Vence &lt;pronto>') && m.innerHTML.includes('max="5000000"') && limpio(m.innerHTML).includes('Lunes a viernes a las 8:00 p. m.'.toLowerCase()) && m.innerHTML.includes('Vera: cargar comisiones y cartera nuevas al CRM') && !/undefined|NaN/.test(m.innerHTML), 'automatizaciones');
console.log('HUMO_OK');
