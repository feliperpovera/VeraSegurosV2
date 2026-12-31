// Prueba de punta a punta de las solicitudes del portal de clientes (función portal) con la identidad de prueba: cédula 1000000000.
// No toca clientes ni envía correos: la ficha del puente abre una sesión de esa identidad, sin código. Pide un documento y un cambio,
// revisa los rechazos y lo que el portal muestra, y al final borra lo que creó.
//   node tools/prueba-portal.mjs           → recorrido completo; imprime PORTAL_OK
//   node tools/prueba-portal.mjs --dejar   → no borra: deja las dos solicitudes para verlas en el CRM y en el portal
// La ficha se lee de ~/vera-ia/.puente (no se imprime). Las solicitudes de prueba le llegan a quien tiene el área «sistema».
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const API = "https://cwfvqusyvfdohjmgefli.supabase.co/functions/v1/portal", ORIGEN = "https://veraseguros.com";
const ficha = readFileSync(join(homedir(), "vera-ia/.puente"), "utf8").trim(), dejar = process.argv.includes("--dejar");
const post = async (cuerpo, cab = {}) => { const r = await fetch(API, { method: "POST", signal: AbortSignal.timeout(60000), headers: { origin: ORIGEN, "content-type": "application/json", ...cab }, body: JSON.stringify(cuerpo) }); return { http: r.status, ...(await r.json().catch(() => ({}))) }; };
const puente = (cuerpo) => post(cuerpo, { "x-puente": ficha });
let fallas = 0;
const paso = (nombre, bien, r) => { if (!bien) fallas++; console.log(`${bien ? "OK " : "MAL"} ${nombre}${bien ? "" : " → " + JSON.stringify(r).slice(0, 300)}`); };

const desde = new Date(Date.now() - 5000).toISOString();
let r = await fetch(API, { method: "POST", signal: AbortSignal.timeout(60000), headers: { origin: "https://otro-sitio.example", "content-type": "application/json" }, body: "{}" }); paso("otro sitio no puede llamar", r.status === 403, { http: r.status });
r = await post({ accion: "probar" }, { "x-puente": "x".repeat(40) }); paso("la prueba exige la ficha", r.http === 403 && !r.sesion, r);
r = await puente({ accion: "probar" }); const sesion = r.sesion ?? ""; paso("abre una sesión de la identidad de prueba", /^[0-9a-f]{64}$/.test(sesion), { http: r.http, error: r.error });
r = await post({ accion: "datos", sesion });
paso("el portal dice que puede pedir y trae sus solicitudes", r.http === 200 && r.puede_pedir === true && Array.isArray(r.solicitudes) && r.solo_ver === false && Array.isArray(r.polizas), { http: r.http, puede_pedir: r.puede_pedir, solo_ver: r.solo_ver });
const antes = r.solicitudes?.length ?? 0;
r = await post({ accion: "solicitud", sesion: "0".repeat(64), tipo: "documento", que: "Certificado de la póliza" }); paso("sin sesión no se puede pedir", r.http === 401, r);
const doc = { accion: "solicitud", sesion, tipo: "documento", que: "Certificado de la póliza", texto: "Prueba automática: no es una solicitud real. <b>para el banco</b>" };
for (const [nombre, cambio] of [["de un tipo que no existe", { tipo: "queja" }], ["sin decir qué necesita", { que: " " }], ["de un cambio sin contarlo", { tipo: "modificacion", que: "Otro cambio", texto: "" }],
  ["de cancelación sin decir cuál seguro", { tipo: "cancelacion", que: "Ya no lo necesito" }], ["de un seguro que no es suyo", { poliza: "NO-EXISTE-123" }]]) {
  r = await post({ ...doc, ...cambio }); paso(`rechaza la solicitud ${nombre}`, r.http === 400 && typeof r.error === "string" && r.error.length > 5 && !r.numero, r); }
r = await post(doc); const num = r.numero; const fila = r.solicitudes?.[0];
paso("pide un documento y recibe número y responsable", r.ok && (num === null || num > 100000) && !!r.atiende && fila?.tipo === "documento" && fila.que === "Certificado de la póliza" && fila.estado === "recibida" && fila.numero === num && r.solicitudes.length === antes + 1, r);
paso("la lista del portal no trae lo que escribió ni datos internos", !JSON.stringify(r.solicitudes).includes("Prueba automática") && !("detalle" in (fila ?? {})) && !("doc" in (fila ?? {})), fila);
r = await post(doc); paso("pedir lo mismo dos veces seguidas no crea otra", r.ok && r.numero === num && r.solicitudes.length === antes + 1, r);
r = await post({ ...doc, tipo: "modificacion", que: "La forma o la fecha de pago", texto: "Prueba automática: pasar el pago a mensual." });
paso("pide un cambio", r.ok && r.numero !== num && r.solicitudes?.[0]?.tipo === "modificacion" && r.solicitudes.length === antes + 2, r);
console.log(`   solicitudes ${num ? "V-" + num : "sin ticket"} y ${r.numero ? "V-" + r.numero : "sin ticket"} · atiende ${r.atiende}`);
r = await post({ accion: "datos", sesion }); paso("al volver a entrar siguen ahí", r.solicitudes?.length === antes + 2 && r.solicitudes.every((x) => ["recibida", "en_curso", "falta_dato", "aseguradora", "resuelta", "cerrada"].includes(x.estado)), r.solicitudes);
r = await puente({ accion: "limpiar", desde: "ayer" }); paso("limpiar exige una fecha", r.http === 400, r);
if (dejar) console.log("   quedaron para verlas en el CRM (Tareas y Tickets) y en el portal de la identidad de prueba.");
else { r = await puente({ accion: "limpiar", desde }); paso("borra lo que creó la prueba", r.ok && r.solicitudes === 2, r);
  r = await post({ accion: "datos", sesion }); paso("y el portal queda como estaba", r.solicitudes?.length === antes, r.solicitudes); }
r = await post({ accion: "salir", sesion }); r = await post({ accion: "datos", sesion }); paso("al salir la sesión deja de servir", r.http === 401, r);
console.log(fallas ? `PORTAL_MAL (${fallas})` : "PORTAL_OK"); process.exit(fallas ? 1 : 0);
