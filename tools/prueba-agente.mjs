// Prueba del agente diario (sin red): node tools/prueba-agente.mjs
import assert from "node:assert";
import { clasificar, numeros, numeroSiniestro, base, repartir, correoDia, habil } from "../supabase/functions/_shared/agente.ts";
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
console.log("AGENTE_OK", casos.length);
