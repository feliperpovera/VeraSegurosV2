// Prueba de humo: ejecuta las tres vistas con datos falsos y un DOM mínimo (sin sesión ni red).
import fs from 'node:fs'; import assert from 'node:assert';
const src = fs.readFileSync(process.argv[2], 'utf8');
const toma = (ini, fin) => { const a = src.indexOf(ini), b = src.indexOf(fin, a + 1); assert(a > 0 && b > a, ini); return src.slice(a, b); };
const codigo = ['const esc = ', 'const cop = ', 'const hoy = ', 'const fecha = ', 'const nombreDe = ', 'const fechaLarga = ', 'const MESES = ', 'const ESTADO_REN = ', 'const TONO = ', 'const selEstado = ', 'const nombreMes = '].map((k) => toma('\n' + k, '\n')).join('\n')
  + toma('\nasync function todas(', '\n}\n') + '\n}\n' + toma('\nasync function renovaciones(', '\n}\n') + '\n}\n' + toma('\nconst ESTADOS_CONC', '\n}\n') + '\n}\n' + toma('\nasync function cruzada(', '\n}\n') + '\n}\n';
const datos = {
  conciliacion_comision: [{ id: '1', persona_id: 'p1', cliente: 'Ana <b>', aseguradora: 'SURA', ramo: 'Autos', numero: '1', vigencia_desde: '2026-01-01', vigencia_hasta: '2027-01-01', prima: 1000, prima_pagada: 0, tasa_esperada: 0.125, comision_esperada: 125, esperada_hoy: 125, comision_pagada: 0, diferencia: 125, estado: 'Revisar', en_informes: false, colectiva: false },
    { id: '2', persona_id: null, cliente: null, aseguradora: 'HDI', ramo: 'Hogar', numero: '2', vigencia_desde: '2026-02-01', vigencia_hasta: null, prima: null, prima_pagada: 500, tasa_esperada: null, comision_esperada: null, esperada_hoy: null, comision_pagada: 100, diferencia: null, estado: 'Pagado', en_informes: true, colectiva: true }],
  venta_cruzada: [{ id: 'p1', nombre: 'Ana', telefono: '3000000000', asesor_id: 'e1', polizas: 1, prima: 900, tiene: 'Autos', falta: ['Salud', 'Vida', 'Hogar'] }, { id: 'p2', nombre: 'Luis', telefono: null, asesor_id: null, polizas: 2, prima: 5000, tiene: 'Autos, Salud', falta: ['Vida', 'Hogar'] }],
  produccion: [{ id: 'a', persona_id: 'p1', aseguradora: 'SURA', ramo: 'Autos', numero: '1', vigencia_hasta: '2026-12-20', renovacion: 'pendiente', prima_neta: 100 }],
  poliza_activa: [{ id: 'a', estado: 'vigente', renovacion: 'renovada', prima_neta: 300, vigencia_hasta: '2026-03-01', ramo: 'Autos', aseguradora: 'SURA' }, { id: 'b', estado: 'cancelada', renovacion: 'no_renueva', prima_neta: 100, vigencia_hasta: '2026-05-01', cancelada_el: '2026-02-01', ramo: 'Autos', aseguradora: 'SURA' },
    { id: 'c', estado: 'cancelada', renovacion: 'no_renueva', prima_neta: 100, vigencia_hasta: '2026-06-01', cancelada_el: null, ramo: 'Autos', aseguradora: 'SURA' }, { id: 'd', estado: 'no_vigente', renovacion: 'no_renueva', prima_neta: 200, vigencia_hasta: '2026-07-01', ramo: 'Autos', aseguradora: 'SURA' }],
};
const consulta = (t) => { const q = { then: (ok) => ok({ data: datos[t], error: null }) }; for (const k of ['select', 'gte', 'lte', 'neq', 'order', 'range', 'in', 'eq']) q[k] = () => q; return q; };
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
console.log('HUMO_OK');
