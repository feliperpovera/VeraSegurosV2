// Prueba del agente diario (sin red): node tools/prueba-agente.mjs
import assert from "node:assert";
import { clasificar, numeros, numeroSiniestro, base, repartir, correoDia, habil, festivos, corte, paraCuando, destinos, hueco, enHtml } from "../supabase/functions/_shared/agente.ts";
const t = (de, asunto, x = {}) => clasificar({ de, asunto, ...x });
const casos = [
  ["felipec@veraseguros.com", "Cotización autos: Ana Prueba · AAA000 · desde $445.508", "ruido"], ["felipec@veraseguros.com", "ELIGIÓ OFERTA (faltan documentos) autos: Ana Prueba · placa AAA000", "oferta"],
  ["noreply@planner.office365.com", "Tienes tareas retrasadas", "ruido"], ["Comercial@veraseguros.com", "Se le ha asignado una tarea", "ruido"], ["sura@comunicaciones.sura.com", "Un deseo para ti", "ruido"],
  ["Info@veraseguros.com", "RV: Confirmación de reclamación número 9260000000001", "siniestro"], ["cliente@gmail.com", "Re: Reembolso de Salud -Ana", "siniestro"], ["cliente@hotmail.com", "SOLICITUD DE RETIRO PLAN COMPLEMENTARIO ", "retiro"],
  ["cliente@gmail.com", "Cancelación salud para todos", "retiro"], ["x@sura.com.co", "RECORDATORIO DE PAGO PENDIENTE COBRO DICIEMBRE", "cobro"], ["x@sura.com.co", "RE: Solicitud condiciones de renovación – Transporte", "renovacion"],
  ["Info@veraseguros.com", "RV: Te damos la bienvenida a tu Seguro de Salud", "informativo"], ["Info@veraseguros.com", "RV: Estado de tramite", "interno"], ["x@allianz.co", "RE: Urgente NC poliza autos", "compania"], ["rrhh@empresa.com", "Documentos del vehículo", "cliente"],
  ["x@cliente.com", "Carta de no siniestro", "cliente"], ["operaciones1@veraseguros.com", "Definición de reclamación – Siniestro No. 9260000000001", "informativo"], ["Info@veraseguros.com", "RV: Cancelar Póliza Vehículo Placa AAA000", "retiro"],
  ["x@mapfre.com.co", "PRESENTACION DE CIFRAS 150816000000005 póliza 1508220000114", "siniestro"], ["proyectos@otra.com", "Cancelado: Seguimiento", "ruido"]];
for (const [de, a, q] of casos) assert.equal(t(de, a).tipo, q, `${a} → ${t(de, a).tipo}, se esperaba ${q}`);
assert.equal(t("a@b.co", "x", { enviado: true }).tipo, "enviado");
assert.deepEqual([t("Info@veraseguros.com", "RV: Hemos autorizado el pago de la reclamación número 9260000000001 del asegurado").siniestro, t("Info@veraseguros.com", "RV: Hemos autorizado el pago de la reclamación número 9260000000001").siniestro_estado], ["9260000000001", "aprobado"]);
assert.equal(numeroSiniestro("Siniestro No. BS6232608190003 – empresa"), "BS6232608190003"); assert.equal(numeroSiniestro("pago de $9.260.000"), null);
assert.deepEqual(numeros("Póliza 090001476204 CC 1.037.645.789 cel 3156705627 NIT 901039892"), ["90001476204", "1037645789"]);
assert.equal(base("RE: [EXTERNO] RV: Renovación  póliza"), "renovación póliza");
const it = (puntos, i) => ({ titulo: `T${i} <b>`, motivo: "m", puntos, tipo: "x" }), r = repartir([40, 90, 70, 66, 67, 68, 69, 55].map(it));
assert.deepEqual([r.primero.length, r.hoy.length, r.despues.length], [5, 2, 1]); assert.equal(r.primero[0].puntos, 90);
assert(!correoDia({ nombre: "Ana", fecha: "miércoles", items: [it(90, 1)], notas: [], informativos: 0 }).html.includes("T1 <b>"));
assert(habil("2026-12-24") && !habil("2026-12-25") && !habil("2026-12-26") && !habil("2027-01-11"));
assert.equal(numeroSiniestro("siniestro 9260000000001 y siniestro 9260000000002"), null); assert.equal(base("[X] ELIGIÓ OFERTA autos: Ana · placa AAA000 · SBS"), "oferta aaa000");
assert.deepEqual([...festivos(2027)].sort(), "2027-01-01 2027-01-11 2027-03-22 2027-03-25 2027-03-26 2027-05-01 2027-05-10 2027-05-31 2027-06-07 2027-07-05 2027-07-20 2027-08-07 2027-08-16 2027-10-18 2027-11-01 2027-11-15 2027-12-08 2027-12-25".split(" "));
assert(!habil("2026-04-02") && !habil("2026-04-03") && !habil("2025-04-18") && !habil("2028-04-14")); // Semana Santa de otros años
const co = (f) => { const c = corte(f); return [c.desde.toISOString(), c.texto]; };
assert.deepEqual([co("2027-01-18"), co("2027-01-12"), co("2026-12-28"), co("2026-12-24")], [["2027-01-15T21:30:00.000Z", "el viernes"], ["2027-01-08T21:30:00.000Z", "el viernes"], ["2026-12-24T21:30:00.000Z", "el jueves"], ["2026-12-23T21:30:00.000Z", "ayer"]]);
assert.deepEqual(["2027-01-15T21:29:00Z", "2027-01-15T21:30:00Z", "2027-01-17T15:00:00Z", "2027-01-08T23:00:00Z", "2026-12-25T15:00:00Z"].map((x) => paraCuando(new Date(x))), ["2027-01-15", "2027-01-18", "2027-01-18", "2027-01-12", "2026-12-28"]);
const lun = correoDia({ nombre: "Ana", fecha: "lunes", desde: "el viernes", informativos: 0, notas: [], items: [{ ...it(60, 1), nueva: true }, { ...it(40, 2), nueva: true }, it(55, 3)] }).html;
assert(lun.includes("Llegó desde el viernes a las 4:30 p. m. (2)") && lun.includes("También para hoy (1)") && !lun.includes("Puede esperar"));
assert.deepEqual([destinos("Ana@x.com; b@y.co"), destinos("ana"), destinos(""), destinos("a@x.com\nBcc: z@z.com")], [["ana@x.com", "b@y.co"], null, null, null]);
assert(hueco("Su cita es el [fecha de la cita].") && !hueco("Todo listo."));
assert(enHtml("Hola <b>\nchao", "Ana").includes("Hola &lt;b&gt;<br>chao<br><br>Ana<br>Vera Seguros"));
const cur = correoDia({ nombre: "Ana", fecha: "lunes", informativos: 0, notas: [], items: [it(90, 1), { ...it(80, 2), parcial: true, nota: "el anexo", espera: "compania" }] }).html;
assert(cur.includes("En curso (1)") && cur.includes("Falta: el anexo · espera a la compañía") && cur.includes("1 está en curso.") && cur.indexOf("Primero esto") < cur.indexOf("En curso (1)"));
console.log("AGENTE_OK", casos.length);
