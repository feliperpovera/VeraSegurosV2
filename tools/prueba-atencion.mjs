// Prueba de punta a punta de los enlaces de atención (función atencion) con la identidad de prueba: cédula 1000000000, «Cliente de Prueba Vera».
// No toca clientes ni envía mensajes. Crea un enlace, lo abre, valida los rechazos, envía el aviso, sube archivos, mira el estado y borra lo que creó.
// Después hace lo mismo con una cotización de salud y una de vida (sin archivos), y revisa que los precios de referencia sigan al día con el cotizador.
//   node tools/prueba-atencion.mjs               → recorrido completo; imprime ATENCION_OK
//   node tools/prueba-atencion.mjs --dejar       → no borra: deja el caso y las dos cotizaciones para verlos en el CRM e imprime sus enlaces
//   node tools/prueba-atencion.mjs --sin-vencer  → se salta la prueba del enlace vencido (crea un segundo enlace)
//   node tools/prueba-atencion.mjs --limpiar <token>  → borra un caso de prueba que quedó
// La ficha se lee de ~/vera-ia/.puente (no se imprime). El caso de prueba le llega a quien tiene el área «sistema», no a quien lleva siniestros.
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { tarifasSalud } from "./tarifas-salud.mjs";

const API = "https://cwfvqusyvfdohjmgefli.supabase.co/functions/v1/atencion", ORIGEN = "https://veraseguros.com";
const ficha = readFileSync(join(homedir(), "vera-ia/.puente"), "utf8").trim(), tiene = (n) => process.argv.includes(`--${n}`);
const post = async (cuerpo, cab = {}) => { const r = await fetch(API, { method: "POST", signal: AbortSignal.timeout(60000), headers: { origin: ORIGEN, "content-type": "application/json", ...cab }, body: JSON.stringify(cuerpo) }); return { http: r.status, ...(await r.json().catch(() => ({}))) }; };
const puente = (cuerpo) => post(cuerpo, { "x-puente": ficha });
const archivo = async (token, bytes, nombre, etiqueta = "Fotos del daño y del lugar") => { const r = await fetch(API, { method: "POST", signal: AbortSignal.timeout(60000), body: bytes,
  headers: { origin: ORIGEN, "content-type": "application/octet-stream", "x-enlace": token, "x-nombre": encodeURIComponent(nombre), "x-etiqueta": encodeURIComponent(etiqueta) } }); return { http: r.status, ...(await r.json().catch(() => ({}))) }; };
let fallas = 0;
const paso = (nombre, bien, r) => { if (!bien) fallas++; console.log(`${bien ? "OK " : "MAL"} ${nombre}${bien ? "" : " → " + JSON.stringify(r).slice(0, 300)}`); };
const limpiar = async (token) => { const r = await puente({ accion: "limpiar", token }); return r.ok ? `borrado (${r.archivos} archivos)` : r.error === "accion" ? "NO se borró: falta aprobar la migración 20261228f" : `NO se borró: ${JSON.stringify(r)}`; };

if (tiene("limpiar")) { console.log(await limpiar(process.argv[process.argv.indexOf("--limpiar") + 1] ?? "")); process.exit(0); }

const hace3h = new Date(Date.now() - 3 * 3600e3 - 5 * 3600e3).toISOString().slice(0, 16); // hora de Colombia, hace tres horas
const aviso = { accion: "enviar", tipo: "choque", tipo_nombre: "Choque o accidente de tránsito", cuando: hace3h, lugar: "Calle 10 # 43-20, Medellín (prueba)", gps: { lat: 6.21, lon: -75.57, m: 18 },
  relato: "Prueba automática: me chocaron por detrás en un semáforo. No es un caso real.", respuestas: [["¿Quién conducía?", "Yo"], ["¿Hubo personas heridas?", "No"]], autoriza: true };
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

let r = await fetch(API, { method: "POST", signal: AbortSignal.timeout(60000), headers: { origin: "https://otro-sitio.example", "content-type": "application/json" }, body: "{}" }); paso("otro sitio no puede llamar", r.status === 403, { http: r.status });
r = await post({ accion: "ver", token: "0".repeat(32) }); paso("enlace inventado no existe", r.estado === "no", r);
r = await post({ accion: "ver", token: "'; drop table enlace; --" }); paso("token con basura se rechaza", r.estado === "no", r);
r = await post({ accion: "probar" }, { "x-puente": "x".repeat(40) }); paso("la prueba exige la ficha", r.http === 403, r);
r = await puente({ accion: "probar" }); const token = r.token ?? ""; paso("crea un enlace para la identidad de prueba", /^[0-9a-f]{32}$/.test(token), r);
r = await post({ accion: "ver", token }); paso("el enlace nuevo abre el formulario", r.estado === "nuevo" && r.nombre === "Cliente" && Array.isArray(r.polizas) && !("cedula" in r), r);
r = await archivo(token, PNG, "antes.png"); paso("no recibe archivos antes del aviso", r.http === 404, r);
for (const [nombre, cambio, error] of [["sin autorización", { autoriza: false }, "autoriza"], ["relato muy corto", { relato: "corto" }, "relato"], ["fecha en el futuro", { cuando: "2031-01-01T10:00" }, "cuando"], ["fecha mal escrita", { cuando: "ayer" }, "cuando"], ["sin lugar", { lugar: " " }, "lugar"]]) {
  r = await post({ ...aviso, ...cambio, token }); paso(`rechaza el aviso ${nombre}`, r.http === 400 && r.error === error, r); }
r = await post({ accion: "enviar", clase: "cotizacion_vida", edad: 41, ocupacion: "Docente", autoriza: true, token }); paso("un enlace de siniestro no recibe una cotización", r.http === 400 && r.error === "clase", r);
r = await post({ ...aviso, token }); const numero = r.numero; paso("envía el aviso y recibe número y responsable", r.ok && (numero === null || numero > 100000) && !!r.atiende && !("siniestro" in r), r);
r = await post({ ...aviso, token }); paso("enviarlo dos veces no crea otro caso", r.ok && r.numero === numero, r);
r = await archivo(token, PNG, "Foto del daño (1).png"); paso("recibe una foto", r.ok && r.nombre === "Foto del dano _1_.png", r);
r = await archivo(token, Buffer.from("<html><script>alert(1)</script></html>"), "foto.jpg"); paso("rechaza un archivo que no es foto ni PDF", r.http === 415, r);
r = await archivo(token, Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(8 * 1024 * 1024)]), "enorme.jpg"); paso("rechaza un archivo de más de 8 MB", r.http === 413, r);
r = await post({ accion: "listo", token }); paso("anota los archivos en el seguimiento", r.ok && r.archivos === 1, r);
r = await post({ accion: "listo", token }); paso("no los anota dos veces", r.ok && r.archivos === 0, r);
r = await post({ accion: "ver", token }); paso("el mismo enlace muestra el estado", r.estado === "enviado" && r.caso?.estado === "reportado" && r.caso.abierto && r.caso.archivos.length === 1 && r.caso.etapas.length === 1 && r.numero === numero && !("respuestas" in r), r);
console.log(`   caso ${numero ? "V-" + numero : "sin ticket"} · atiende ${r.atiende}`);

if (!tiene("sin-vencer")) {
  const v = (await puente({ accion: "probar" })).token ?? ""; await puente({ accion: "vencer", token: v });
  r = await post({ accion: "ver", token: v }); paso("un enlace vencido no abre", r.estado === "vencido", r);
  r = await post({ ...aviso, token: v }); paso("ni recibe avisos", r.http === 410 && r.error === "vencido", r);
  console.log("   enlace vencido: " + await limpiar(v));
}
if (tiene("dejar")) console.log(`   quedó para verlo: ${ORIGEN}/atencion/#${token}`); else console.log("   caso de prueba: " + await limpiar(token));

// ---------- cotizaciones de salud y de vida ----------
const salud = { accion: "enviar", clase: "cotizacion_salud", personas: [{ quien: "Yo", edad: 34, sexo: "F" }, { quien: "Mi pareja", edad: 36, sexo: "M" }, { quien: "Hijo o hija", edad: 5, sexo: "M" }], ciudad: "Medellín", busca: "poliza",
  respuestas: [["EPS", "EPS Sura"], ["¿Tienen hoy un plan adicional de salud?", "No"], ["Presupuesto mensual aproximado", "$400.000"]], nota: "Prueba automática: no es una solicitud real.", autoriza: true };
const vida = { accion: "enviar", clase: "cotizacion_vida", edad: 41, ocupacion: "Ingeniera civil (prueba)", valor: "$300 millones",
  respuestas: [["¿Fumas?", "No"], ["¿A quién quieres proteger?", "Mis hijos"], ["¿Este seguro respalda un crédito?", "No"]], nota: "Prueba automática: no es una solicitud real.", autoriza: true };
const MALAS = {
  salud: [["sin autorización", { autoriza: false }, "autoriza"], ["sin personas", { personas: [] }, "personas"], ["con una edad imposible", { personas: [{ quien: "Yo", edad: 140, sexo: "F" }] }, "personas"], ["con la edad en letras", { personas: [{ quien: "Yo", edad: "treinta", sexo: "F" }] }, "personas"],
    ["sin ciudad", { ciudad: " " }, "ciudad"], ["sin decir qué busca", { busca: "" }, "busca"], ["de vida en un enlace de salud", { clase: "cotizacion_vida", edad: 41, ocupacion: "Docente" }, "clase"]],
  vida: [["sin autorización", { autoriza: false }, "autoriza"], ["de un menor de edad", { edad: 15 }, "edad"], ["sin ocupación", { ocupacion: " " }, "ocupacion"]],
};
for (const [tipo, cuerpo] of [["salud", salud], ["vida", vida]]) {
  r = await puente({ accion: "probar", tipo }); const tk = r.token ?? ""; paso(`${tipo}: crea un enlace de cotización para la identidad de prueba`, /^[0-9a-f]{32}$/.test(tk) && r.tipo === `cotizacion_${tipo}`, r);
  r = await post({ accion: "ver", token: tk }); paso(`${tipo}: el enlace abre el formulario de cotización`, r.estado === "nuevo" && r.tipo === `cotizacion_${tipo}` && r.nombre === "Cliente" && !("polizas" in r), r);
  for (const [nombre, cambio, error] of MALAS[tipo]) { r = await post({ ...cuerpo, ...cambio, token: tk }); paso(`${tipo}: rechaza la solicitud ${nombre}`, r.http === 400 && r.error === error, r); }
  r = await post({ ...aviso, token: tk }); paso(`${tipo}: no recibe un aviso de siniestro`, r.http === 400 && r.error === "clase", r);
  r = await post({ ...cuerpo, token: tk }); const num = r.numero; paso(`${tipo}: envía la solicitud y recibe número y responsable`, r.ok && (num === null || num > 100000) && !!r.atiende && !("oportunidad" in r), r);
  r = await post({ ...cuerpo, token: tk }); paso(`${tipo}: enviarla dos veces no crea otra`, r.ok && r.numero === num, r);
  r = await archivo(tk, PNG, "foto.png"); paso(`${tipo}: una cotización no recibe archivos`, r.http === 404, r);
  r = await post({ accion: "ver", token: tk });
  paso(`${tipo}: el mismo enlace muestra en qué va`, r.estado === "enviado" && r.caso?.estado === "revision" && r.caso.abierto && r.numero === num && !("respuestas" in r) && !JSON.stringify(r).includes("Prueba automática")
    && (tipo === "salud" ? r.caso.ref?.personas?.length === 3 && r.caso.ref.busca === "poliza" && r.caso.que === "3 personas (34, 36 y 5 años) · Medellín · Póliza de salud" : r.caso.ref == null && r.caso.que === "41 años · Ingeniera civil (prueba) · $300 millones"), r);
  console.log(`   solicitud ${num ? "V-" + num : "sin ticket"} · atiende ${r.atiende} · ${r.caso?.que}`);
  if (tiene("dejar")) console.log(`   quedó para verla: ${ORIGEN}/atencion/cotizacion/#${tk}`); else console.log(`   cotización de ${tipo} de prueba: ` + await limpiar(tk));
}
// Los precios de referencia que ve el cliente salen del cotizador de la web: si alguien cambia sus tablas, este archivo se vuelve a generar.
const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), "..");
let alDia = false; try { alDia = readFileSync(join(RAIZ, "atencion/tarifas-salud.js"), "utf8") === tarifasSalud(RAIZ); } catch { /* falta el archivo */ }
paso("los precios de referencia de salud están al día con el cotizador (si no: node tools/tarifas-salud.mjs)", alDia, {});
console.log(fallas ? `ATENCION_MAL (${fallas})` : "ATENCION_OK"); process.exit(fallas ? 1 : 0);
