// Prueba de humo: ejecuta las tres vistas con datos falsos y un DOM mínimo (sin sesión ni red).
import fs from 'node:fs'; import assert from 'node:assert';
const src = fs.readFileSync(process.argv[2], 'utf8');
const toma = (ini, fin) => { const a = src.indexOf(ini), b = src.indexOf(fin, a + 1); assert(a > 0 && b > a, ini); return src.slice(a, b); };
const codigo = ['const esc = ', 'const cop = ', 'const hoy = ', 'const fecha = ', 'const nombreDe = ', 'const fechaLarga = ', 'const MESES = ', 'const ESTADO_REN = ', 'const TONO = ', 'const selEstado = ', 'const nombreMes = ', 'const anillo = ', 'const NOM_CONC = '].map((k) => toma('\n' + k, '\n')).join('\n')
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
sb.rpc = async (f) => ({ data: f === 'conciliacion_filas' ? datos.conciliacion_comision : null, error: null });
await conciliacion(m); assert(m.innerHTML.includes('Ana &lt;b&gt;') && m.innerHTML.includes('Por reclamar · 1') && !m.innerHTML.includes('HDI Hogar') && !/undefined|NaN/.test(m.innerHTML), 'conciliación');
await conciliacion(m, '', ''); assert(m.innerHTML.includes('HDI Hogar') && m.innerHTML.indexOf('SURA Autos') < m.innerHTML.indexOf('HDI Hogar') && !/undefined|NaN/.test(m.innerHTML), 'conciliación todas');
await cruzada(m); assert(m.innerHTML.indexOf('Luis') < m.innerHTML.indexOf('>Ana<') && /Monoproducto<\/small><strong>1</.test(m.innerHTML) && /Sin Salud<\/small><strong>1</.test(m.innerHTML) && !/undefined|NaN/.test(m.innerHTML), 'cruzada');
await cruzada(m, 'Salud', 'e1'); assert(!m.innerHTML.includes('Luis'), 'cruzada filtro');
await renovaciones(m, 2026, '', 12, '', '');
// 4 esperadas, 1 cancelada antes (la sin fecha no cuenta), 3 por renovar, 1 renovada = 33 %, prima 300 de 600 = 50 %
assert(/Esperadas en 2026<\/small><strong>4</.test(m.innerHTML) && /antes de su fecha<\/small><strong>1</.test(m.innerHTML) && /Por renovar<\/small><strong>3</.test(m.innerHTML) && /% renovadas<\/small><strong>33%</.test(m.innerHTML) && /prima renovada<\/small><strong>50%</.test(m.innerHTML), 'renovaciones');
// Avisos automáticos: los cuatro tipos, la cola de hoy (1 a enviar + 1 retenida por alza) y los topes.
Object.assign(datos, { cobro_etapa: [{ clave: 'c', tipo: 'cumpleanos', orden: 2, nombre: 'Cumple <i>', dias_desde: 0, dias_hasta: 0, estilo: '', plantilla: 'Feliz cumpleaños', repetir_dias: 300, activa: false }, { clave: 'r', tipo: 'renovacion', orden: 1, nombre: 'Renueva', dias_desde: -30, dias_hasta: -25, estilo: '', plantilla: 'Renovación próxima', repetir_dias: 60, activa: true }],
  aviso_cola: [{ etapa: 'r', email: 'a@b.co', retenido: false }, { etapa: 'r', email: 'c@d.co', retenido: true }, { etapa: 'r', email: null, retenido: false }, { etapa: 'r', canal: 'whatsapp', email: 'x@y.co', telefono: '604', retenido: false }], plantilla: [{ canal: 'correo', activa: true, nombre: 'Feliz cumpleaños' }, { id: 'w1', canal: 'whatsapp', nombre: 'Cobro <wa>', meta_nombre: 'vera_x', idioma: 'es', variables: ['nombre'], activa: true, meta_estado: 'aprobada', meta_variables: 2 },
    { id: 'w2', canal: 'whatsapp', nombre: 'Sin revisar', meta_nombre: 'vera_y', idioma: 'es', variables: null, activa: false, meta_estado: null, meta_variables: null }], aviso_config: [{ clave: 'celular_pruebas', valor: '3000000000' }], aviso_tope: [{ ramo: 'Salud', tope_pct: 20 }] });
const cobroAuto = new Function('sb', 'esc', 'llamar', toma('\nconst AVISO_TIPOS', '\n') + toma('\nasync function cobroAuto(', '\n}\n') + '\n}\nreturn cobroAuto;')(sb, (v) => String(v ?? '').replace(/</g, '&lt;'), async () => ({ ok: true, token: true }));
await cobroAuto(m); assert(m.innerHTML.indexOf('Renueva') < m.innerHTML.indexOf('Cumple &lt;i>') && m.innerHTML.includes('>1 <span') && m.innerHTML.includes('+1 por alza') && m.innerHTML.includes('value="Salud"') && m.innerHTML.includes('value="20"') && !/undefined|NaN/.test(m.innerHTML), 'avisos');
// Agrupado por tipo, frecuencia prearmada (300 días = «Otro»), canal, WhatsApp solo con plantillas aprobadas, estado en Meta y celular de pruebas.
assert(m.innerHTML.indexOf('<th colspan="11">Renovación') < m.innerHTML.indexOf('<th colspan="11">Cumpleaños') && /<option value="" selected>Otro: cada…<\/option><\/select> <input name="repetir_dias" type="number" value="300"/.test(m.innerHTML)
  && m.innerHTML.includes('<option value="correo" selected>Correo</option>') && m.innerHTML.includes('<option value="Cobro &lt;wa>">Cobro &lt;wa></option>') && !m.innerHTML.includes('<option value="Sin revisar"')
  && m.innerHTML.includes('<span class="chip ok">Aprobada</span>') && m.innerHTML.includes('Meta espera 2') && m.innerHTML.includes('Sin sincronizar') && m.innerHTML.includes('value="3000000000"') && m.innerHTML.includes('data-prueba="whatsapp"'), 'avisos por canal');
// Automatizaciones: horarios UTC ↔ Colombia (con cruce de día), próxima corrida, y la pantalla con un proceso sin catálogo y uno caído.
Object.assign(datos, { parametro: [{ clave: 'p1', valor: 3, unidad: 'días', nombre: 'Vence <pronto>', descripcion: 'd', minimo: 1, maximo: 30, area: 'Control' }, { clave: 'p2', valor: 200000, unidad: '$', nombre: 'Margen', descripcion: 'd', minimo: 0, maximo: 5000000, area: 'Control' }],
  automatizacion_cambio: [{ cuando: '2026-12-14T15:00:00+00:00', quien: 'g@v.co', tipo: 'proceso', objeto: 'vigia', campo: 'horario', anterior: '*/15 * * * *', nuevo: '0 1 * * 2-6' }] });
sb.rpc = async () => ({ data: [{ jobname: 'vigia', nombre: 'Vigía <b>', descripcion: 'Revisa', area: 'Control', riesgo: 'r', horario: '*/15 * * * *', activo: true, ultima: '2026-12-14T15:00:00+00:00', estado: 'succeeded', mensaje: '1 row', fallas_24h: 0, proceso: null },
  { jobname: 'job-raro', nombre: 'job-raro', descripcion: null, area: 'Sin clasificar', riesgo: null, horario: '7 3 1-5 * 2', activo: false, ultima: null, estado: null, mensaje: null, fallas_24h: 0, proceso: null },
  { jobname: 'val', nombre: 'Validación', descripcion: 'Valida', area: 'Pólizas', riesgo: 'r', horario: '35 11 * * *', activo: true, ultima: '2026-12-14T11:35:00+00:00', estado: 'succeeded', mensaje: null, fallas_24h: 2, proceso: { ok: false, error: 'se cayó' } }], error: null });
let panelAvisos = 0, panelReglas = 0;
const A = new Function('sb', 'yo', 'esc', 'plural', 'ventana', 'preguntar', 'aviso', 'guardo', 'cobroAuto', 'autoReglas', toma('\n// ───────── Automatizaciones', '\n// ───────── Ajustes') + '\nreturn { automatizaciones, cronHumano, cronDe, proximaCorrida, CRON_OK };')(sb, yo, (v) => String(v ?? '').replace(/</g, '&lt;'), (n, u, v) => `${n} ${n === 1 ? u : v}`, () => {}, () => {}, aviso, guardo, () => panelAvisos++, () => panelReglas++);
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
assert(panelAvisos === 1 && panelReglas === 1 && m.innerHTML.includes('<div id="autoReglas"></div>') && m.innerHTML.includes('<div id="cobroAuto"></div>'), 'Automatizaciones carga el panel de avisos');
// Financiero: 2025 completo y 2026 hasta noviembre (diciembre en curso). Ingresos 100 al mes, gasto operacional 60 → EBITDA 440 y margen 40 %; 2025 con 80 al mes → crecimiento 25 %.
const meses = (a, n, f) => Array.from({ length: n }, (_, i) => f(a, i + 1));
const DF = { gerente: true, hoy: '2026-12-15', corte: 11, par: { fin_crecimiento_alerta: 5, fin_crecimiento_objetivo: 10, fin_ebitda_alerta: 15, fin_ebitda_objetivo: 25, fin_neto_alerta: 10, fin_neto_objetivo: 18, fin_ret_clientes_alerta: 85, fin_ret_clientes_objetivo: 92, fin_ret_comisiones_alerta: 90, fin_ret_comisiones_objetivo: 95,
    fin_nomina_alerta: 60, fin_nomina_objetivo: 50, fin_aseguradora_alerta: 50, fin_aseguradora_objetivo: 30, fin_top10_alerta: 40, fin_top10_objetivo: 25, fin_regla20_meta: 25, fin_alerta_comision_dias: 30, fin_alerta_cliente_pct: 2, fin_alerta_renovacion_dias: 30, fin_alerta_renovacion_prima: 5e6,
    fin_prob_pendiente: 50, fin_prob_en_gestion: 50, fin_prob_renovada: 100, fin_prob_no_renueva: 0, fin_multiplo_bajo: 4, fin_multiplo_medio: 6, fin_multiplo_alto: 8 },
  fin: [...meses(2025, 12, (a, m) => [a, m, 80, 0, 80]), ...meses(2026, 12, (a, m) => [a, m, 100, 0, 100])],
  com: [...meses(2025, 12, (a, m) => [a, m, 'SURA', 'vida', 800, 80, false]), ...meses(2026, 11, (a, m) => [a, m, 'SURA', 'vida', 900, 90, false]), ...meses(2026, 11, (a, m) => [a, m, 'HDI <x>', 'general', 100, 10, false])],
  cats: [['Nómina y prestaciones', 'operacional', ''], ['Comisiones a terceros', 'operacional', ''], ['Financieros', 'financieros', ''], ['Impuestos', 'impuestos', ''], ['No es gasto', 'fuera', ''], ['Sin clasificar', 'operacional', '']],
  gas: [2025, 2026].flatMap((a) => meses(a, a === 2026 ? 11 : 12, (_, m) => [[a, m, 'Nómina y prestaciones', 40, 'banco'], [a, m, 'Comisiones a terceros', 20, 'banco'], [a, m, 'Financieros', 5, 'banco'], [a, m, 'No es gasto', 30, 'banco']]).flat()),
  flu: [2025, 2026].flatMap((a) => meses(a, a === 2026 ? 11 : 12, (_, m) => [a, m, 120, 95, 'banco'])).concat([[2026, 12, 0, 50, 'mensual']]), cla: [['banco', 23, 1000, 10]],
  tip: [[2026, 3, 'nueva', 30], [2026, 3, 'renovacion', 60], [2026, 3, 'sin', 10], [2025, 3, 'renovacion', 50]], rep: [[2026, 2, 'VERA', 70], [2026, 2, 'JER', 30]],
  cxa: [[true, 'SURA', 'Autos', 'e1', 'nueva', 30, 300, 2], [true, 'SURA', 'Vida <v>', null, 'renovacion', 60, 500, 3], [false, 'SURA', 'Autos', 'e1', 'renovacion', 20, 200, 1], [true, 'SURA', null, null, null, 10, 90, 0]],
  cli: [['Ana <b>', 50, 40, 'p1'], ['Luis', 10, 0, 'p2']], cli_total: [90, 100, 5], ret: { desde: '2025-12-15', base: 10, perdidos: 2 }, vig: [40, 30, 5000],
  perd: [['Empresa Grande', 400, '2026-06-01', 'p9']], conc: [['Revisar', 3, 25, 40, 15], ['Pagado', 9, 0, 90, 90]], sin_pago: [2, 12],
  ren: [['2027-01', 'SURA', 'Autos', 'e1', 'pendiente', 2, 1000], ['2027-02', 'HDI', 'Hogar', null, 'renovada', 1, 500]], ren_alerta: [['Ana <b>', 'SURA', 'Autos', '77', '2027-01-05', 6e6, 'p1']],
  emb: [], nuevas: [], datos: [['empleados', '2026-12', 5], ['operativos', '2026-12', 4], ['comerciales', '2026-12', 1]] };
let prefGuardada = null, graficas = 0, anios = 0;
datos.movimiento = [{ id: 7, fuente: 'banco', anio: 2026, mes: 3, fecha: null, titular: 'OTRO', concepto: 'PAGOAPROVEX', cuenta: 'DIVERSOS', egreso: 500, categoria: 'Sin clasificar' }];
const finCodigo = ['const MESES = ', 'const plural = ', 'const millones = ', 'const pct = ', 'const CIAS = ', 'const nombreCia = '].map((k) => toma('\n' + k, '\n')).join('\n') + toma('\nfunction variacion(', '\n') + toma('\n// ───────── Financiero: tablero gerencial', '\nfunction formMes()');
const cadena = (t) => { const q = { then: (ok) => ok({ data: datos[t], error: null }) }; for (const k of ['select', 'gt', 'eq', 'order', 'limit']) q[k] = () => q; return q; };
const F = new Function('sb', 'esc', 'cop', 'anillo', 'nombreMes', 'ESTADO_REN', 'equipo', 'nombreDe', 'opcionesEquipo', 'prefFin', 'guardarFin', 'grafica', 'finAnios', 'enlazar', 'aviso', 'guardo', 'preguntar', 'aNumero', "const cancViejo = () => false, opcionesAsesor = () => '', chipsFiltro = () => '', permitida = () => true, ir = () => {}, produccion = () => { globalThis.dentro = 'produccion'; }, cancelaciones = () => { globalThis.dentro = 'cancelaciones'; }; let vista = 'financiero', tableroVisto = '';\n" + finCodigo + '\nreturn { financiero, finModelo, finIndicadores };')(
  { rpc: async () => ({ data: DF, error: null }), from: cadena }, (v) => String(v ?? '').replace(/</g, '&lt;'), (n) => '$' + Math.round(n || 0).toLocaleString('es-CO'), () => '<anillo>', (k) => k, { pendiente: 'Pendiente', renovada: 'Renovada' },
  [{ id: 'e1', nombre: 'Asesor Uno', rol: 'asesor', codigo: null, activo: true }, { id: 'e2', nombre: 'Juan', rol: 'comercial', codigo: 'JER', activo: true }], (id) => (id === 'e1' ? 'Asesor Uno' : '—'), () => '', () => ({}), (p) => { prefGuardada = p; }, () => graficas++, () => anios++, () => {}, () => {}, async () => true, async () => false, Number);
const ver = async (tab, extra = {}) => { await F.financiero(m, { tab, ...extra }); assert(!/undefined|NaN|Falta|sin dato/.test(m.innerHTML), 'financiero ' + tab + ': ' + (m.innerHTML.match(/.{60}(undefined|NaN|Falta|sin dato).{40}/s)?.[0] ?? '')); return m.innerHTML; };
const nodo = () => ({ innerHTML: '', querySelector: nodo, querySelectorAll: () => [], addEventListener() {} }); m.querySelector = nodo;
// Financiero quedó con dos pestañas (Felipe, 2026-12-23): Resumen y Cancelaciones. Una pestaña vieja guardada abre Resumen.
{ const x = await ver('cancelaciones'); assert(globalThis.dentro === 'cancelaciones' && x.includes('data-ftab="cancelaciones" aria-pressed="true"') && x.includes('data-ftab="resumen"') && (x.match(/data-ftab=/g) ?? []).length === 2, 'pestaña cancelaciones'); }
for (const t of ['produccion', 'esencial', 'pyg', 'alertas']) { const x = await ver(t); assert(x.includes('aria-pressed="true">Resumen') && (x.match(/data-ftab=/g) ?? []).length === 2 && !/Producción<\/button>|Lo esencial|Tablero de ventas|Resultados<\/button>/.test(x), 'pestaña quitada ' + t); }
let h = await ver('resumen');
// 11 meses cerrados: ingresos 1.100, EBITDA 1.100 − 660 = 440 (40 %), utilidad 440 − 55 = 385, crecimiento 1.100/880 = 25 %, regla del 20 = 25 + 20 = 45; diciembre (en curso) no entra.
assert(h.includes('<strong>$1.100</strong>') && h.includes('<strong>$440</strong>') && h.includes('<strong>40%</strong>') && h.includes('<strong>$385</strong>') && h.includes('<strong>25%</strong>') && h.includes('<strong>80%</strong>') && h.includes('enero a nov de 2026'), 'resumen: cifras');
assert(h.includes('Cierre 2026 proyectado: $1.200') && h.includes('Cierre 2026 proyectado: $480') && h.includes('SURA') && !h.includes('Mercadeo') && !h.includes('Presupuesto') && !/Caja disponible|Meses de caja/.test(h), 'resumen: proyección');
assert(h.includes('<strong>$236</strong>') && h.includes('EBITDA por empleado: $92') && h.includes('Últimos 12 meses ÷ 5 empleados'), 'resumen: ingreso por empleado = (80 + 1.100) / 5 y EBITDA (20 + 440) / 5');
// Sin movimientos de caja no hay EBITDA: desaparecen sus tarjetas. Un año anterior no muestra fotos de hoy.
Object.assign(DF, { gas: [], flu: [] }); h = await ver('resumen');
assert(h.includes('Ingresos por comisiones') && !h.includes('EBITDA') && !h.includes('Flujo de caja') && h.includes('aria-pressed="true">Resumen'), 'sin movimientos');
h = await ver('resumen', { anio: 2025 }); assert(!h.includes('Retención de clientes') && !h.includes('Comisiones pendientes') && h.includes('<strong>$960</strong>'), 'año anterior');
// Seguros con Vera por ramo: el grupo más grande va primero, afuera dice asegurados y placas, el cliente no se repite como único asegurado y "Otro" se muestra como ramo por definir.
{ const cod = ['const esc = ', 'const cop = ', 'const plural = ', 'const RAMO_ICONO = ', 'const ramoTxt = '].map((k) => toma('\n' + k, '\n')).join('\n') + toma('\nconst llanoSeg = ', '\nfunction tarjetaSeguro(') + toma('\nfunction tarjetaSeguro(', '\n}\n') + '\n}\n' + toma('\nfunction gruposSeguros(', '\n}\n') + '\n}\n';
  const G = new Function('diasHasta', 'fechaLarga', 'ESTADO_REN', 'I', 'enlaceDoc', 'yo', cod + '\nreturn { gruposSeguros, aseguradosDe, segurosDe, primaSeguro };')((f) => (f > '2026-12-31' ? 100 : -100), (f) => f, {}, { archivo: '', carpeta: '' }, () => '', { rol: 'gerente' });
  const pol = (id, ramo, extra = {}) => ({ id, ramo, aseguradora: 'SURA', numero: 'N' + id, estado: 'vigente', vigencia_desde: '2026-01-01', vigencia_hasta: '2027-01-01', prima_neta: 100, ...extra });
  const vig = [pol('1', 'Salud'), pol('2', 'Salud'), pol('3', 'Autos', { placa: 'ABC123' }), pol('4', 'Otro'), pol('5', 'Salud'), pol('6', 'Vida'), pol('7', 'Salud')], yoCli = { nombre: 'Cliente Uno', cedula: '900' };
  const aseg = { 1: [{ nombre: 'Ana Pérez', cedula: '123', parentesco: 'AFILIADO(A)' }], 2: [{ nombre: 'Cliente Uno', cedula: '900', parentesco: null }], 6: [{ nombre: 'Luis Gómez', cedula: '456', parentesco: 'HIJO(A)' }, { nombre: 'Cliente Uno', cedula: '900' }] };
  const g = G.gruposSeguros(vig, aseg, yoCli);
  assert(g.indexOf('>Salud</span>') > 0 && g.indexOf('>Salud</span>') < g.indexOf('>Autos</span>') && g.includes('Ramo por definir') && !g.includes('>Otro<'), 'grupos por ramo en orden');
  assert(g.includes('4 seguros') && g.includes('$400 en prima') && g.includes('Asegurado: Ana Pérez') && g.includes('Placa: ABC123') && g.includes('Asegurados: Luis Gómez, Cliente Uno'), 'lo que dice afuera cada grupo');
  assert(g.includes('id="segBusca"') && !g.includes('<details class="seg-grupo" data-abierto="1"') && g.includes('data-b="salud sura n1 ana perez 123 afiliado(a)"') && g.includes('data-d="1 123"') && g.includes('<b>Ana Pérez</b> · 123 · Afiliado(a)'), 'buscador, grupos cerrados y asegurado en la tarjeta');
  assert(G.aseguradosDe(vig[1], aseg, yoCli).length === 0 && G.aseguradosDe(vig[5], aseg, yoCli).length === 2 && !/undefined|NaN/.test(g), 'el cliente solo no se repite');
  const pocos = G.gruposSeguros(vig.slice(0, 3), aseg, yoCli); assert(!pocos.includes('segBusca') && pocos.includes('data-abierto="1" open'), 'con pocos seguros: abiertos y sin buscador');
  // Colectiva: sus certificados cuentan como un solo seguro; la prima es la de la principal o la suma de certificados (la mayor), más las inclusiones.
  const col = [pol('8', 'Autos', { colectiva: 'sura:1', colectiva_rol: 'principal', colectiva_nombre: 'Colectiva N.º 1', prima_neta: 500 }), pol('9', 'Autos', { colectiva: 'sura:1', colectiva_rol: 'certificado', placa: 'XYZ987', prima_neta: 200 }),
    pol('10', 'Autos', { colectiva: 'sura:1', colectiva_rol: 'inclusion', prima_neta: 50 }), pol('11', 'Autos', { forma_pago: 'mensual', cuota: 10, prima_neta: 120 }), pol('12', 'Vida', { colectiva: 'sola' })];
  const gc = G.gruposSeguros(col, {}, yoCli);
  assert(gc.includes('2 seguros') && gc.includes('$670 en prima') && gc.includes('Colectiva · 3 certificados') && gc.includes('Colectiva N.º 1') && gc.includes('$550 en prima') && !/undefined|NaN/.test(gc), 'colectiva como un solo seguro');
  assert(gc.includes('pago mensual de $10') && G.segurosDe(col).length === 3 && G.segurosDe(col)[2].x.id === '12' && G.primaSeguro({ xs: [pol('a', 'Vida', { prima_neta: 10 }), pol('b', 'Vida', { prima_neta: 30 })] }) === 40, 'forma de pago, colectiva de una sola fila y suma sin principal');
  // Una sola vigencia (Cumplimiento): termina, no "vence", y no se pinta como alarma.
  const uv = G.gruposSeguros([pol('13', 'Cumplimiento', { renovacion: 'una_vigencia' }), pol('14', 'Autos', { renovacion: 'pendiente' })], {}, yoCli);
  assert(uv.includes('Termina en 100 días') && uv.includes('Vence en 100 días') && !/undefined|NaN/.test(uv), 'una sola vigencia termina, no vence'); }
// Asistente: el texto del modelo se escapa completo y solo se arman negritas, código y tablas.
{ const tx = new Function('esc', 'SP', 'I', toma('\nfunction textoAsis(', '\n}\n') + '\n}\nreturn textoAsis;')((v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])), 'https://sp/', { archivo: '<svg></svg>' });
  const od = tx('La carátula:\n[[onedrive:Ana Pérez/Autos/2027 01-Carátula (1) & <b>.pdf]]\ny el **PDF**: [[pdf:2026-12/abc_1.pdf]]');
  assert(od.includes('href="https://sp/Ana%20P%C3%A9rez/Autos/2027%2001-Car%C3%A1tula%20(1)%20%26%20%3Cb%3E.pdf"') && od.includes('<span>2027 01-Carátula (1) &amp; &lt;b&gt;.pdf</span>') && od.includes('data-pdf="2026-12/abc_1.pdf"') && od.includes('<b>PDF</b>'), 'asistente: enlaces a documentos');
  assert(!/<a /.test(tx('[[onedrive:../secreto.pdf]] [[onedrive:https://malo.com/x.pdf]] [[onedrive:/etc/x]] [[pdf:a" onmouseover="x.pdf]] [[pdf:../../x.pdf]]')), 'asistente: rutas no válidas no se enlazan');
  const h = tx('**Total:** $1.200\n<img src=x onerror=alert(1)>\n| Cliente | Prima |\n|---|---|\n| Ana | $900 |\nfin');
  assert(tx('*Nota: solo vigentes.*').includes('<i>Nota: solo vigentes.</i>') && tx('2 * 3 * 4') === '2 * 3 * 4', 'asistente: cursiva');
  assert(h.includes('<b>Total:</b>') && !h.includes('<img') && h.includes('&lt;img') && h.includes('<th>Cliente</th>') && h.includes('<td>$900</td>') && !h.includes('---') && h.endsWith('fin'), 'asistente: texto seguro');
  // Voz del navegador: se lee por frases, sin botones de archivo ni tablas, con los valores en pesos; lo largo se corta en una frase completa y nunca en mitad de una cifra.
  const pv = new Function(toma('\nconst paraVoz = ', '\n') + '\nreturn paraVoz;')();
  const fr = pv('**Hola**. **Ana** paga $51.817.500 al año.\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n- Deducible: 10% de la pérdida, mínimo 1.5 SMMLV\n[[onedrive:Ana/x.pdf]]');
  assert(fr[0] === 'Hola.' && fr[1] === 'Ana paga 51.817.500 pesos al año.' && fr.some((x) => x.includes('mínimo 1.5 salarios mínimos')) && fr.at(-1) === 'La tabla queda en pantalla.' && !/onedrive|\||\*/.test(fr.join(' ')), `asistente: lo que se lee en voz alta (${JSON.stringify(fr)})`);
  const largo = pv('La prima es de $1.234.567 al año. '.repeat(40)); assert(largo.at(-1) === 'El resto está en pantalla.' && largo.slice(0, -1).every((x) => x === 'La prima es de 1.234.567 pesos al año.') && largo.join(' ').length < 800, 'asistente: la lectura larga se corta por frases completas');
  // Encendida, lee la respuesta frase por frase con una voz en español; apagada, no dice nada.
  { const dichas = [], sint = { cancel: () => dichas.push('(calla)'), speak: (u) => dichas.push(`${u.lang}|${u.text}`), getVoices: () => [{ lang: 'en-US', name: 'Inglés' }, { lang: 'es-MX', name: 'Eddy (español (México))' }, { lang: 'es-ES', name: 'Mónica' }, { lang: 'es_MX', name: 'Paulina' }] }, estado = { voz: false };
    const hablar = new Function('sintesis', 'asis', 'SpeechSynthesisUtterance', toma('\nconst paraVoz = ', '\n') + toma('\nconst callarAsis = ', '\n') + toma('\nfunction hablarAsis(', '\n}\n') + '\n}\nreturn hablarAsis;')(sint, estado, function (t) { this.text = t; });
    hablar('Hola. Tienes 3 tareas.'); assert(dichas.length === 0, 'asistente: con la voz apagada no lee');
    estado.voz = true; hablar('Hola. Tienes 3 tareas.'); assert(dichas.join(' ~ ') === '(calla) ~ es_MX|Hola. ~ es_MX|Tienes 3 tareas.', `asistente: lee por frases en español (${dichas.join(' ~ ')})`); }
  console.log('ok asistente'); }
// Tickets (prueba beta): tablero con estados calculados, filtros, escape de HTML y la prueba apagada.
{ const escT = (v) => String(v ?? '').replace(/[&<>"']/g, (x) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[x]));
  const filasTk = [{ numero: 100001, canal: 'correo', tipo: 'cancelacion', estado: 'nuevo', espera: null, asunto: 'Cancelar póliza <b>', solicitante: 'ana@x.co', solicitante_nombre: 'Ana', persona_id: 'p1', cliente: 'Ana Pérez', asignada_a: 'e1', abierto: '2026-12-27T15:00:00+00:00', primera_respuesta: null, respuesta_por: null },
    { numero: 100002, canal: 'correo', tipo: 'expedicion', estado: 'esperando', espera: 'cliente', asunto: 'Luis · placa ABC123', solicitante: 'cotizaciones@veraseguros.com', solicitante_nombre: null, persona_id: null, cliente: null, asignada_a: 'e1', abierto: '2026-12-28T15:00:00+00:00', primera_respuesta: '2026-12-28T15:20:00+00:00', respuesta_por: 'whatsapp' },
    { numero: 100003, canal: 'crm', tipo: 'asesoria', estado: 'resuelto', espera: null, asunto: 'Cotizar hogar', persona_id: null, cliente: null, asignada_a: null, abierto: '2026-12-20T15:00:00+00:00', primera_respuesta: '2026-12-22T15:00:00+00:00', respuesta_por: 'correo', resuelto: '2026-12-23T15:00:00+00:00' },
    { numero: 100004, canal: 'correo', tipo: 'pago', estado: 'anulado', espera: null, asunto: 'Publicidad', persona_id: null, asignada_a: 'e1', abierto: '2026-12-21T15:00:00+00:00', anulado: '2026-12-22T15:00:00+00:00' }];
  const sbT = { rpc: async (fn) => ({ data: fn === 'tickets_tablero' ? filasTk : null, error: null }) }, mT = { innerHTML: '', querySelector: () => ({ addEventListener() {} }), querySelectorAll: () => [] }, rec = {};
  const hacer = (ver) => new Function('sb', 'recordado', 'verTickets', 'esc', 'plural', 'nombreDe', 'delEquipo', 'yo', 'sugerencias', 'enlazar', 'aviso', 'verTicket',
    toma('\nconst TK_TIPO', '\nasync function tickets(') + toma('\nasync function tickets(', '\n}\n') + '\n}\nreturn tickets;')(sbT, rec, ver, escT, (n, a, b) => `${n} ${n === 1 ? a : b}`, (id) => id === 'e1' ? 'Asesor Uno' : '—', () => [{ id: 'e1', nombre: 'Asesor Uno' }], { id: 'e1' }, () => {}, () => {}, () => {}, () => {});
  await hacer(true)(mT);
  assert(mT.innerHTML.includes('V-100001') && mT.innerHTML.includes('Cancelar póliza &lt;b&gt;') && mT.innerHTML.includes('Esperando al cliente') && mT.innerHTML.includes('20 min <span class="muted">por WhatsApp') && !mT.innerHTML.includes('V-100003') && !mT.innerHTML.includes('Publicidad')
    && /Abiertos <span class="muted">2</.test(mT.innerHTML) && /Resueltos <span class="muted">1</.test(mT.innerHTML) && /Anulados <span class="muted">1</.test(mT.innerHTML) && /Nuevos<\/small><strong>1</.test(mT.innerHTML) && mT.innerHTML.includes('Mediana de 2 tickets') && !/undefined|NaN/.test(mT.innerHTML), 'tickets: abiertos');
  rec.tickets.estado = 'resuelto'; await hacer(true)(mT); assert(mT.innerHTML.includes('V-100003') && mT.innerHTML.includes('Sin responsable') && mT.innerHTML.includes('2 días <span class="muted">por correo') && !mT.innerHTML.includes('V-100001'), 'tickets: resueltos');
  rec.tickets.estado = 'anulado'; await hacer(true)(mT); assert(mT.innerHTML.includes('Publicidad') && !mT.innerHTML.includes('V-100001'), 'tickets: anulados');
  await hacer(false)(mT); assert(mT.innerHTML.includes('está apagada') && !mT.innerHTML.includes('V-1000'), 'tickets: prueba apagada');
  console.log('ok tickets'); }
// Siniestros: los casos de la identidad de prueba se marcan y no cuentan en las cifras; los enlaces sin llenar salen con su estado.
{ const dia = (d) => new Date(Date.now() + d * 864e5).toISOString();
  const sin = [{ id: 's1', persona_id: 'p1', estado: 'reportado', creado: dia(-2), descripcion: 'Choque <b>', poliza: { aseguradora: 'SURA', ramo: 'Autos', numero: '1' }, valor_pagado: 500 },
    { id: 's2', persona_id: 'pp', estado: 'reportado', creado: dia(-1), descripcion: 'Caso de prueba', poliza: null, valor_pagado: 900 }];
  const enl = [{ id: 'e1', token: 'a'.repeat(32), persona_id: 'p1', creado: dia(-1), abierto: null, vence: dia(6), creado_por: 'e1' }, { id: 'e2', token: 'b'.repeat(32), persona_id: 'pp', creado: dia(-9), abierto: dia(-8), vence: dia(-2), creado_por: null }];
  const q = (data) => { const o = { then: (ok) => ok({ data, error: null }) }; for (const k of ['select', 'order', 'range', 'eq', 'is', 'gte']) o[k] = () => o; return o; };
  const sbS = { from: (t) => q(t === 'siniestro' ? sin : t === 'enlace' ? enl : []) }, mS = { innerHTML: '', querySelector: () => ({ addEventListener() {} }), querySelectorAll: () => [] };
  const gente = async () => ({ p1: { id: 'p1', nombre: 'Ana', cedula: '123' }, pp: { id: 'pp', nombre: 'Cliente de Prueba Vera', cedula: '1000000000' } });
  const base = ['const esc = ', 'const cop = ', 'const hoy = ', 'const diasHasta = ', 'const diasEntre = '].map((k) => toma('\n' + k, '\n')).join('\n') + toma('\nasync function todas(', '\n}\n') + '\n}\n';
  const hacer = (ver) => new Function('sb', 'recordado', 'verEnlaces', 'personas', 'masDias', 'nombreDe', 'sugerencias', 'ir', 'enlazar', 'aviso', 'preguntar', 'guardo', 'tiemposCompania', 'tkCuando', 'location',
    base + toma('\nconst ESTADO_SIN', '\n// Enlaces de atención') + toma('\nconst URL_ENLACE', '\nasync function enlaceAtencion(') + toma('\nasync function siniestros(', '\n}\n') + '\n}\nreturn siniestros;')(
    sbS, {}, ver, gente, () => '2026-01-01', (id) => id === 'e1' ? 'Asesor Uno' : '—', () => {}, () => {}, () => {}, () => {}, () => {}, () => {}, () => '', () => 'ayer', { origin: 'https://veraseguros.com' });
  await hacer(true)(mS);
  assert(mS.innerHTML.includes('Enlaces enviados sin llenar · 2') && mS.innerHTML.includes('Sin abrir') && mS.innerHTML.includes('Vencido') && mS.innerHTML.includes('por Asesor Uno') && mS.innerHTML.includes(`data-cop="${'a'.repeat(32)}"`)
    && mS.innerHTML.includes('Mejor') === false && /Abiertos<\/small><strong>1</.test(mS.innerHTML) && mS.innerHTML.includes('$500') && !mS.innerHTML.includes('$1.400') && mS.innerHTML.includes('Choque &lt;b&gt;')
    && (mS.innerHTML.match(/<span class="chip">Prueba<\/span>/g) ?? []).length === 2 && !/undefined|NaN/.test(mS.innerHTML), 'siniestros: enlaces y casos de prueba');
  await hacer(false)(mS); assert(!mS.innerHTML.includes('Enlaces enviados') && /Abiertos<\/small><strong>1</.test(mS.innerHTML), 'siniestros: sin permiso de enlaces');
  console.log('ok siniestros'); }
// Enlaces de atención en el CRM: la ventana que crea el enlace, la ficha de un siniestro que entró por enlace y su ticket.
{ const T = 'c'.repeat(32), ahora = Date.now(), dia = (h) => new Date(ahora + h * 3600e3).toISOString();
  const fila = { id: 'e1', token: T, ticket: 100036, creado: dia(-3), abierto: dia(-2.5), enviado: dia(-2), vence: dia(160), siniestro_id: 's1', respuestas: { gps: { lat: 6.21, lon: -75.57, m: 18 } } };
  const tablas = (con) => ({ siniestro: { id: 's1', persona_id: 'pp', estado: 'reportado', creado: dia(-2), fecha_siniestro: '2026-12-28', descripcion: 'Choque <b>', reporte_cliente: 'Qué pasó: Choque\n<script>', responsable_id: 'e1', poliza: null },
    siniestro_evento: [{ id: 1, nota: 'Enlace de siniestro creado para el cliente', empleado_id: 'e1', creado: dia(-3) }, { id: 2, nota: 'El cliente abrió el enlace', empleado_id: null, creado: dia(-2.5) }, { id: 3, estado: 'reportado', empleado_id: null, creado: dia(-2) }],
    siniestro_archivo: [{ id: 1, nombre: 'Fotos · foto <1>.jpg', ruta: 'enlace/s1/1-foto.jpg', creado: dia(-2), subido_por: null }], enlace: con ? fila : null, poliza: [],
    tarea: [{ id: 't1', titulo: 'Siniestro nuevo de Cliente de Prueba Vera: revisar el aviso y radicar', asignada_a: 'e1', creado: dia(-2), cerrada_at: null, estado: 'pendiente' }] });
  const cliente = (con, anota = {}) => { const d = tablas(con), q = (t) => { const o = { uno: false, then: (ok) => ok({ data: o.uno && Array.isArray(d[t]) ? d[t][0] ?? null : d[t], error: null }) };
      for (const k of ['select', 'eq', 'neq', 'is', 'gt', 'order', 'limit']) o[k] = () => o; o.single = o.maybeSingle = () => (o.uno = true, o); o.insert = (x) => (anota.insert = x, d[t] = { ...fila, ...x, enviado: null, vence: dia(168) }, o); return o; };
    return { from: q, rpc: async (f) => ({ data: f === 'tickets_tablero' ? [{ numero: 100036, canal: 'crm', tipo: 'siniestro', estado: 'nuevo', asunto: 'Siniestro: Choque', persona_id: 'pp', cliente: 'Cliente de Prueba Vera', asignada_a: 'e1', abierto: dia(-2) }] : [], error: null }) }; };
  const base = ['const esc = ', 'const hoy = ', 'const fecha = ', 'const fechaLarga = ', 'const diasHasta = ', 'const diasEntre = ', 'const diasDesde = '].map((k) => toma('\n' + k, '\n')).join('\n') + toma('\nconst TK_TIPO', '\nasync function tickets(')
    + toma('\nconst ESTADO_SIN', '\n// Enlaces de atención') + toma('\nconst URL_ENLACE', '\nasync function enlaceAtencion(');
  const nombre = (id) => id === 'e1' ? 'Asesor Uno' : '—', gente = async () => ({ pp: { id: 'pp', nombre: 'Cliente de Prueba Vera', cedula: '1000000000' } }), nada = () => {};
  const mF = { innerHTML: '', querySelector: () => ({ addEventListener() {} }), querySelectorAll: () => [] };
  const ficha = (con, tk) => new Function('sb', 'personas', 'opcionesEquipo', 'nombreDe', 'verTickets', 'ir', 'guardo', 'aviso', 'verTicket', 'enlazar', 'yo', 'location', 'plural',
    base + toma('\nasync function fichaSiniestro(', '\n}\n') + '\n}\nreturn fichaSiniestro;')(cliente(con), gente, () => '', nombre, tk, nada, nada, nada, nada, nada, { id: 'e1', nombre: 'Felipe R' }, { origin: 'https://veraseguros.com' }, (n, a, b) => `${n} ${n === 1 ? a : b}`);
  await ficha(true, true)(mF, 's1');
  assert(mF.innerHTML.includes('Lo reportó el cliente por el enlace') && mF.innerHTML.includes('id="sinTk" type="button">V-100036<') && mF.innerHTML.includes('<span class="chip">Prueba</span>') && mF.innerHTML.includes('maps?q=6.21,-75.57')
    && mF.innerHTML.includes('lo subió el cliente') && (mF.innerHTML.match(/el cliente, por el enlace/g) ?? []).length === 2 && mF.innerHTML.includes('· Asesor Uno<') && mF.innerHTML.includes('rows="14"') && mF.innerHTML.includes('1 h después de creado')
    && mF.innerHTML.includes('foto &lt;1&gt;.jpg') && mF.innerHTML.includes('&lt;script&gt;') && !mF.innerHTML.includes('<script>') && !/undefined|NaN/.test(mF.innerHTML), 'ficha de siniestro: entró por enlace');
  await ficha(true, false)(mF, 's1'); assert(!mF.innerHTML.includes('sinTk') && mF.innerHTML.includes('Lo reportó el cliente'), 'ficha de siniestro: sin acceso a tickets no muestra el número');
  await ficha(false, true)(mF, 's1'); assert(!mF.innerHTML.includes('Lo reportó el cliente') && !mF.innerHTML.includes('sinTk') && mF.innerHTML.includes('rows="4"') && !mF.innerHTML.includes('lo subió el cliente') && !/undefined|NaN/.test(mF.innerHTML), 'ficha de siniestro: reportado a mano');
  // La ventana del enlace y la del ticket (se captura lo que pintarían)
  let html = ''; const ventana = async (h, alAbrir) => { html = h; alAbrir?.({ querySelector: () => ({ addEventListener() {} }), querySelectorAll: () => [], close() {} }); };
  const otras = (con, anota) => new Function('sb', 'ventana', 'nombreDe', 'aviso', 'preguntar', 'guardo', 'ir', 'yo', 'equipo', 'location', 'plural',
    base + toma('\nasync function enlaceAtencion(', '\n}\n') + '\n}\n' + toma('\nasync function verTicket(', '\n}\n') + '\n}\nreturn { enlaceAtencion, verTicket };')(cliente(con, anota), ventana, nombre, nada, nada, nada, nada, { id: 'e1', nombre: 'Felipe R' }, [], { origin: 'https://veraseguros.com' }, (n, a, b) => `${n} ${n === 1 ? a : b}`);
  const anota = {}; await otras(false, anota).enlaceAtencion({ id: 'pp', nombre: 'Ana María <b>' }, 'siniestro', 'pol1');
  assert(anota.insert?.persona_id === 'pp' && anota.insert.tipo === 'siniestro' && anota.insert.poliza_id === 'pol1' && anota.insert.creado_por === 'e1' && html.includes(`value="https://veraseguros.com/atencion/#${T}"`) && html.includes('Hola, Ana. Soy Felipe, de Vera Seguros.')
    && html.includes('Ana María &lt;b&gt;') && html.includes('Listo.') && !/undefined|NaN/.test(html), 'enlace: crea uno nuevo y arma el mensaje');
  const anota2 = {}; await otras(true, anota2).enlaceAtencion({ id: 'pp', nombre: 'Ana' }); assert(!anota2.insert && html.includes('Ya tenía uno sin llenar'), 'enlace: reutiliza el que está sin llenar');
  await otras(true).verTicket(100036); assert(html.includes('V-100036') && html.includes('Enlace de atención') && html.includes('Abrir el siniestro') && !html.includes('Creado en el CRM') && !/undefined|NaN/.test(html), 'ticket de un enlace');
  await otras(false).verTicket(100036); assert(html.includes('Creado en el CRM') && !html.includes('Abrir el siniestro'), 'ticket creado a mano');
  console.log('ok enlaces de atención'); }
// Cotizaciones por enlace en el CRM: la ventana del enlace de salud y de vida, la solicitud que llenó el cliente, su ticket,
// el tablero de ventas (tarjetas con su solicitud y enlaces sin llenar) y la ficha del cliente.
{ const T = 'd'.repeat(32), ahora = Date.now(), dia = (h) => new Date(ahora + h * 3600e3).toISOString(), nada = () => {};
  const nombre = (id) => id === 'e1' ? 'Asesor Uno' : id === 'e2' ? 'Julián' : '—', plural = (n, a, b) => `${n} ${n === 1 ? a : b}`;
  const gente = async () => ({ p1: { id: 'p1', nombre: 'Ana' }, pp: { id: 'pp', nombre: 'Cliente de Prueba Vera', cedula: '1000000000' } });
  const enlace = { id: 'en1', token: T, tipo: 'cotizacion_salud', persona_id: 'pp', ticket: 100040, creado: dia(-5), abierto: dia(-4.5), enviado: dia(-4), vence: dia(160), creado_por: 'e1', oportunidad_id: 'o1',
    respuestas: { resumen: '3 personas (34, 36 y 5 años) · Medellín · Póliza de salud', reporte: 'Cotización de salud\nPersonas: 3\n<script>alert(1)</script>' }, oportunidad: { etapa: 'nuevo', producto: 'Salud', asesor_id: 'e1' } };
  const enCurso = [{ titulo: 'Cotización de salud', asignada_a: 'e2', estado: 'parcial', espera: 'compania', nota: 'que SURA mande <la tarifa>', cerrada_at: null }];
  const cliente = (d, anota = {}) => { const q = (t) => { const o = { uno: false, then: (ok) => ok({ data: o.uno && Array.isArray(d[t]) ? d[t][0] ?? null : d[t] ?? null, error: null }) };
      for (const k of ['select', 'eq', 'neq', 'is', 'gt', 'gte', 'not', 'order', 'limit', 'range']) o[k] = () => o; o.single = o.maybeSingle = () => (o.uno = true, o);
      o.insert = (x) => (anota.insert = x, d[t] = { id: 'nuevo', token: T, ...x, creado: dia(0), enviado: null, vence: dia(168) }, o); return o; };
    return { from: q, rpc: async (f) => ({ data: f === 'tickets_tablero' ? [{ numero: 100040, canal: 'enlace', tipo: 'expedicion', estado: 'nuevo', asunto: 'Cotización de salud: 3 personas', persona_id: 'pp', cliente: 'Cliente de Prueba Vera', asignada_a: 'e2', abierto: dia(-4) }] : f === 'poliza_asegurados' ? {} : [], error: null }) }; };
  const base = ['const esc = ', 'const hoy = ', 'const fecha = ', 'const fechaLarga = ', 'const diasHasta = ', 'const diasEntre = ', 'const diasDesde = ', 'const ETAPA_TXT = ', 'const ESPERA = '].map((k) => toma('\n' + k, '\n')).join('\n')
    + toma('\nconst TK_TIPO', '\nasync function tickets(') + toma('\nconst URL_ENLACE', '\nasync function enlaceAtencion(');
  let html = ''; const avisos = [], ventana = async (h, alAbrir) => { html = h; alAbrir?.({ querySelector: () => ({ addEventListener() {} }), querySelectorAll: () => [], close() {} }); };
  const crm = (d, tk, anota) => new Function('sb', 'ventana', 'personas', 'nombreDe', 'verTickets', 'aviso', 'preguntar', 'guardo', 'ir', 'yo', 'equipo', 'location', 'plural',
    base + toma('\nasync function enlaceAtencion(', '\n}\n') + '\n}\n' + toma('\nasync function verSolicitud(', '\n}\n') + '\n}\n' + toma('\nasync function verTicket(', '\n}\n') + '\n}\nreturn { enlaceAtencion, verSolicitud, verTicket };')(
    cliente(d, anota), ventana, gente, nombre, tk, (t) => avisos.push(t), nada, nada, nada, { id: 'e1', nombre: 'Felipe R' }, [], { origin: 'https://veraseguros.com' }, plural);
  // La ventana del enlace: dirección propia de cotización, mensaje según el ramo y saludo sin nombre cuando no lo hay
  const a1 = {}; await crm({ enlace: null }, true, a1).enlaceAtencion({ id: 'pp', nombre: 'Sin nombre 3001112233' }, 'cotizacion_salud');
  assert(a1.insert?.tipo === 'cotizacion_salud' && a1.insert.poliza_id === null && a1.insert.creado_por === 'e1' && html.includes(`value="https://veraseguros.com/atencion/cotizacion/#${T}"`) && html.includes('Enlace de cotización de salud para Sin nombre')
    && html.includes('Hola. Soy Felipe, de Vera Seguros. En este enlace nos cuentas para quién es el seguro de salud') && html.includes('precios de referencia') && html.includes('; cuando lo llene, la solicitud entra sola, con la tarea para quien cotiza salud.') && html.includes('Listo.') && !/undefined|NaN/.test(html), 'enlace de cotización de salud');
  const a2 = {}; await crm({ enlace: null }, true, a2).enlaceAtencion({ id: 'pp', nombre: 'Empresa <X> SAS', tipo_doc: 'NIT' }, 'cotizacion_vida');
  assert(a2.insert?.tipo === 'cotizacion_vida' && html.includes('Enlace de cotización de vida para Empresa &lt;X&gt; SAS') && html.includes('Hola. Soy Felipe') && html.includes('cotizar tu seguro de vida') && html.includes('/atencion/cotizacion/#') && !html.includes('precios de referencia') && !/undefined|NaN/.test(html), 'enlace de cotización de vida');
  const a3 = {}; await crm({ enlace: { ...enlace, enviado: null } }, true, a3).enlaceAtencion({ id: 'pp', nombre: 'Ana Gómez' }, 'cotizacion_salud'); assert(!a3.insert && html.includes('Ya tenía uno sin llenar') && html.includes('Hola, Ana. Soy'), 'enlace de cotización: reutiliza el que está sin llenar');
  // La solicitud: lo que contestó el cliente (sin que su texto pinte etiquetas), en qué va y quién la tiene
  await crm({ enlace, tarea: enCurso }, true).verSolicitud('en1');
  assert(html.includes('Cotización de salud · Cliente de Prueba Vera') && html.includes('<span class="chip">Prueba</span>') && html.includes('id="solTk" type="button">V-100040<') && html.includes('En curso: espera a la compañía') && html.includes('<b>Julián</b>')
    && html.includes('por Asesor Uno') && html.includes('1 h después de creado') && html.includes('que SURA mande &lt;la tarifa&gt;') && html.includes('&lt;script&gt;alert(1)') && !html.includes('<script>') && html.includes('<b>3 personas (34, 36 y 5 años) · Medellín · Póliza de salud</b>')
    && html.includes('Copiar el enlace del cliente') && !/undefined|NaN/.test(html), 'solicitud de cotización en curso');
  await crm({ enlace, tarea: [{ ...enCurso[0], estado: 'pendiente', espera: null, nota: null }] }, false).verSolicitud('en1'); assert(html.includes('<b>Sin empezar</b>') && !html.includes('solTk') && !html.includes('<small>Falta</small>') && !/undefined|NaN/.test(html), 'solicitud sin empezar y sin acceso a tickets');
  await crm({ enlace: { ...enlace, tipo: 'cotizacion_vida', oportunidad: { ...enlace.oportunidad, etapa: 'cotizado' } }, tarea: [{ ...enCurso[0], cerrada_at: dia(-1) }] }, true).verSolicitud('en1');
  assert(html.includes('Cotización de vida · ') && html.includes('<small>En qué va</small><b>Cotización</b>') && !html.includes('<small>Falta</small>') && !/undefined|NaN/.test(html), 'solicitud ya presentada');
  await crm({ enlace: { ...enlace, oportunidad: null }, tarea: [] }, true).verSolicitud('en1'); assert(html.includes('La oportunidad ya no existe') && !/undefined|NaN/.test(html), 'solicitud sin oportunidad');
  html = ''; await crm({ enlace: { ...enlace, enviado: null }, tarea: [] }, true).verSolicitud('en1'); assert(html === '' && avisos.at(-1) === 'No se pudo abrir la solicitud.', 'un enlace sin enviar no tiene solicitud');
  await crm({ enlace: { id: 'en1', siniestro_id: null, oportunidad_id: 'o1' }, tarea: enCurso }, true).verTicket(100040);
  assert(html.includes('V-100040') && html.includes('Expedición') && html.includes('Enlace de atención') && html.includes('Ver la solicitud') && !html.includes('Abrir el siniestro') && !/undefined|NaN/.test(html), 'ticket de una cotización por enlace');

  // Tablero de ventas: cada tarjeta que nació de un enlace abre su solicitud; la de prueba va marcada; arriba, los enlaces sin llenar
  const ops = [{ id: 'o1', persona_id: 'pp', producto: 'Salud', origen: 'prueba', etapa: 'nuevo', asesor_id: 'e1', actualizado: dia(-4) }, { id: 'o2', persona_id: 'p1', producto: 'Vida', origen: 'enlace', etapa: 'cotizado', asesor_id: 'e2', actualizado: dia(-30) },
    { id: 'o3', persona_id: 'p1', producto: 'Autos', origen: 'whatsapp', etapa: 'nuevo', asesor_id: 'e2', actualizado: dia(-1) }];
  const enls = [{ ...enlace, respuestas: undefined, oportunidad: undefined }, { id: 'en2', token: 'e'.repeat(32), tipo: 'cotizacion_vida', persona_id: 'p1', creado: dia(-40), abierto: dia(-39), enviado: dia(-38), vence: dia(100), creado_por: null, oportunidad_id: 'o2' },
    { id: 'en3', token: 'f'.repeat(32), tipo: 'cotizacion_salud', persona_id: 'p1', creado: dia(-2), abierto: null, enviado: null, vence: dia(166), creado_por: 'e1', oportunidad_id: null },
    { id: 'en4', token: '9'.repeat(32), tipo: 'cotizacion_vida', persona_id: 'pp', creado: dia(-300), abierto: dia(-299), enviado: null, vence: dia(-130), creado_por: null, oportunidad_id: null }];
  const mV = { innerHTML: '', querySelector: () => ({ addEventListener() {} }), querySelectorAll: () => [] };
  const tablero = (ver) => new Function('sb', 'recordado', 'verEnlaces', 'personas', 'masDias', 'nombreDe', 'opcionesEquipo', 'opcionesOperativo', 'pilarDe', 'marcarMenu', 'pintarPilar', 'ir', 'enlazar', 'aviso', 'preguntar', 'guardo', 'gestionar', 'pedirFecha', 'verSolicitud', 'copiarTexto', 'location', 'cop', 'ESTADO_REN', 'ESTADO_END', 'ESTADO_SIN', 'ESTADO_CAR', 'yo',
    ['const esc = ', 'const hoy = ', 'const fechaLarga = ', 'const diasDesde = ', 'const ETAPA_TXT = ', 'const tkCuando = ', 'const URL_ENLACE = '].map((k) => toma('\n' + k, '\n')).join('\n') + toma('\nasync function todas(', '\n}\n') + '\n}\nlet tableroVisto = "ventas";'
      + toma('\nfunction tableros(', '\n}\n') + '\n}\n' + toma('\nasync function tareas(', '\n}\n') + '\n}\nreturn tareas;')(
    cliente({ oportunidad: ops, enlace: enls }), {}, ver, gente, () => '2026-01-01', nombre, () => '', () => '', () => '', nada, nada, nada, nada, nada, nada, nada, nada, nada, nada, nada, { origin: 'https://veraseguros.com' }, (v) => '$' + v, {}, {}, {}, {}, { id: 'e1', rol: 'gerente' });
  await tablero(true)(mV, { tablero: 'ventas', resp: '', ramo: '' }); let hv = mV.innerHTML;
  assert(hv.includes('Enlaces de cotización sin llenar · 2') && hv.includes('Sin abrir') && hv.includes('Vencido') && hv.includes(`data-cop="${'f'.repeat(32)}" data-tipo="cotizacion_salud"`) && hv.includes('· Vida · creado') && hv.includes('por Asesor Uno')
    && (hv.match(/data-sol="en[12]"/g) ?? []).length === 2 && !hv.includes('data-sol="en3"') && (hv.match(/<span class="chip">Prueba<\/span>/g) ?? []).length === 1 && hv.includes('Salud · prueba · <button') && hv.includes('Autos · whatsapp</div>') && /<small>Prospecto<\/small><strong>1<\/strong>/.test(hv) && hv.includes('Prospecto <span class="muted">2</span>') && !/undefined|NaN/.test(hv), 'ventas: solicitudes y enlaces sin llenar');
  await tablero(false)(mV, { tablero: 'ventas', resp: '', ramo: '' }); hv = mV.innerHTML; assert(!hv.includes('sin llenar') && (hv.match(/data-sol=/g) ?? []).length === 2 && !/undefined|NaN/.test(hv), 'ventas: quien no envía enlaces igual abre las solicitudes');

  // Ficha del cliente: se ejecuta de verdad con lo demás simulado (cualquier ayudante que no esté aquí devuelve texto vacío)
  const pedidos = [], mC = { innerHTML: '', querySelector: () => ({ addEventListener() {} }), querySelectorAll: (q) => (pedidos.push(q), []) };
  const fichaCon = (ver) => { const propio = { sb: cliente({ persona: { id: 'pp', nombre: 'Cliente de Prueba Vera', cedula: '1000000000', tipo_doc: 'CC' }, produccion: [], evento: [], documento_cliente: [], cliente_resumen: null, biblioteca_vigencia: [],
        oportunidad: [{ id: 'o1', producto: 'Salud', etapa: 'nuevo', origen: 'prueba', creado: dia(-4) }, { id: 'o9', producto: 'Autos', etapa: 'cotizado', origen: 'whatsapp', creado: dia(-90) }], enlace: [{ id: 'en1', oportunidad_id: 'o1' }] }),
      verEnlaces: ver, soyMaestro: false, yo: { id: 'e1', rol: 'gerente', nombre: 'Felipe R' }, I: {}, tarjetaCasos: async () => ({ html: '', abiertos: 0 }), aseguradoEn: async () => '', segurosDe: (v) => v, hoy: () => '2026-12-30',
      ETAPAS: ['nuevo', 'contactado', 'cotizado', 'expedicion', 'emitido', 'perdido'], RAMOS_POL: ['Autos', 'Salud', 'Vida'], nombreDe: nombre,
      ...new Function(['const esc = ', 'const ETAPA_TXT = ', 'const fecha = '].map((k) => toma('\n' + k, '\n')).join('\n') + '\nreturn { esc, ETAPA_TXT, fecha };')() }; // lo real que usa la tarjeta de oportunidades
    const mundo = new Proxy(propio, { has: () => true, get: (o, k) => k === Symbol.unscopables ? undefined : k in o ? o[k] : k in globalThis ? globalThis[k] : () => '' });
    return new Function('mundo', 'with (mundo) { ' + toma('\nasync function ficha(', '\n}\n') + '\n}\nreturn ficha; }')(mundo); };
  await fichaCon(true)(mC, 'pp'); let hc = mC.innerHTML, trozo = hc.slice(hc.indexOf('<h2>Oportunidades</h2>'), hc.indexOf('<h2>Historial</h2>'));
  assert(trozo.includes('Enviar enlace de cotización:') && trozo.includes('data-cot="cotizacion_salud">Salud<') && trozo.includes('data-cot="cotizacion_vida">Vida<') && (trozo.match(/data-sol="en1">Ver solicitud</g) ?? []).length === 1
    && trozo.includes('data-op-quitar="o9"') && trozo.includes('<option value="cotizado" selected>Cotización</option>') && trozo.includes('prueba · ') && pedidos.includes('[data-cot]') && pedidos.includes('[data-sol]') && !/undefined|NaN/.test(trozo), 'ficha del cliente: enlaces de cotización y solicitud');
  await fichaCon(false)(mC, 'pp'); hc = mC.innerHTML; assert(!hc.includes('Enviar enlace de cotización') && hc.includes('data-sol="en1">Ver solicitud<'), 'ficha del cliente: sin permiso no envía enlaces, pero ve la solicitud');
  console.log('ok cotizaciones por enlace'); }
console.log('HUMO_OK');
// Embudo de autos: 5 personas, una por paso (la 5 compró sin marcar interés y cuenta en todos los pasos).
{ const dia = (d) => new Date(Date.now() - d * 864e5).toISOString(), caso = (tel, x) => ({ tel, nombre: 'C' + tel, origen: 'Orgánico', canal: 'Cotizador web', producto: 'Autos', estado: 'cotizado', inicio: dia(5), ultima: dia(1), ...x });
  const E = [caso('1', { estado: 'perdido' }), caso('2', { cotizado_en: dia(5) }), caso('3', { cotizado_en: dia(5), interes_en: dia(4) }), caso('4', { cotizado_en: dia(5), interes_en: dia(4), eligio_en: dia(4), precio: 900, nombre: 'Ana <b>' }), caso('5', { estado: 'ganado', ganado_en: dia(1) })];
  const cod = toma('\nconst PASOS_AUTO', '\n}\n') + '\n}\n';
  const ver = new Function('sb', 'todas', 'recordado', 'esc', 'cop', 'fechaLarga', 'masDias', 'segCom', 'enlazarCom', 'enlazar', cod + 'return embudoAutos;')(null, async () => E, {}, (v) => String(v ?? '').replace(/</g, '&lt;'), (v) => '$' + v, (v) => v, (d) => new Date(Date.now() + d * 864e5).toLocaleDateString('en-CA', { timeZone: 'America/Bogota' }), () => '', () => {}, () => {});
  const w = { innerHTML: '', querySelector: () => ({}), querySelectorAll: () => [] }; await ver(w); const h = w.innerHTML;
  assert(!/undefined|NaN/.test(h) && h.includes('<strong>20 %</strong><small>1 de 5 personas') && h.includes('Ana &lt;b>') && h.includes('$900') && !h.includes('>C3<'), 'embudo autos');
  assert.deepEqual([...h.matchAll(/<b>\d\. [^<]+<\/b><span><b>(\d)<\/b>/g)].map((x) => +x[1]), [5, 4, 3, 2, 1], 'embudo autos: pasos');
  console.log('ok embudo autos'); }
