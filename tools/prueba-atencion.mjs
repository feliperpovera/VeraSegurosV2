// Prueba de punta a punta de los enlaces de atención (función atencion) con la identidad de prueba: cédula 1000000000, «Cliente de Prueba Vera».
// No toca clientes ni envía mensajes. Crea un enlace, lo abre, valida los rechazos, envía el aviso, sube archivos, mira el estado y borra lo que creó.
// Después hace lo mismo con una cotización de salud y una de vida (sin archivos), y revisa que los precios de referencia sigan al día con el cotizador.
// Por último, la cotización empresarial: sube una carátula inventada (un PDF que arma esta misma prueba) y la lee con atencion-lectura.
//   node tools/prueba-atencion.mjs               → recorrido completo; imprime ATENCION_OK
//   node tools/prueba-atencion.mjs --dejar       → no borra: deja el caso y las dos cotizaciones para verlos en el CRM e imprime sus enlaces
//   node tools/prueba-atencion.mjs --sin-vencer  → se salta la prueba del enlace vencido (crea un segundo enlace)
//   node tools/prueba-atencion.mjs --sin-lectura → no pide la lectura de la carátula (usa modelos abiertos y puede tardar un minuto)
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
// ---------- cotización empresarial: solicitud, carátula y lectura ----------
// Un PDF de una página con texto, sin compresión: lo justo para que el servidor lo reconozca y el lector le saque el texto. Todo lo que dice es inventado.
function pdfDeTexto(lineas) {
  const contenido = "BT /F1 11 Tf 50 760 Td 15 TL\n" + lineas.map((l) => `(${l.replace(/[\\()]/g, "\\$&")}) Tj T*`).join("\n") + "\nET", largo = (t) => Buffer.byteLength(t, "latin1");
  const objetos = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>", "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${largo(contenido)} >>\nstream\n${contenido}\nendstream`, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>"];
  let doc = "%PDF-1.4\n"; const donde = objetos.map((o, i) => { const p = largo(doc); doc += `${i + 1} 0 obj\n${o}\nendobj\n`; return p; }), tabla = largo(doc);
  doc += `xref\n0 ${objetos.length + 1}\n0000000000 65535 f \n${donde.map((p) => String(p).padStart(10, "0") + " 00000 n \n").join("")}trailer\n<< /Size ${objetos.length + 1} /Root 1 0 R >>\nstartxref\n${tabla}\n%%EOF\n`;
  return Buffer.from(doc, "latin1");
}
const CARATULA = pdfDeTexto(["ASEGURADORA DE PRUEBA S.A.", "POLIZA DE SEGURO PYME - CARATULA", "Numero de poliza: PYME-000123", "Tomador y asegurado: Panaderia La Prueba SAS   NIT 900123456",
  "Vigencia desde: 01/03/2026   Vigencia hasta: 01/03/2027", "Actividad: Panaderia y reposteria", "Direccion del riesgo: Calle 10 # 43-20, Medellin, Antioquia", "BIENES ASEGURADOS",
  "Edificio: $ 280.000.000", "Contenidos: $ 60.000.000", "AMPAROS", "Incendio y rayo: $ 340.000.000. Deducible: 10 % del valor de la perdida, minimo 1 SMMLV",
  "Sustraccion con violencia: $ 60.000.000. Deducible: 10 % del valor de la perdida, minimo 2 SMMLV", "Prima neta: $ 4.200.000   IVA: $ 798.000   Total a pagar: $ 4.998.000", "Documento inventado para una prueba automatica. No es una poliza real."]);
const empresa = { accion: "enviar", clase: "cotizacion_empresarial", razon: "Panadería La Prueba SAS", nit: "900123456", actividad: "Panadería y repostería", direccion: "Calle 10 # 43-20", ciudad: "Medellín",
  bienes: [{ que: "Edificio o local", valor: 300000000 }, { que: "Mercancías o inventario", valor: 50000000 }, { que: "Maquinaria", valor: null }],
  respuestas: [["Medidas de seguridad", "Alarma monitoreada, Cámaras"], ["¿Ha tenido siniestros en los últimos 3 años?", "No"], ["¿Tiene hoy un seguro para esto?", "Sí, con Aseguradora de Prueba, vence marzo de 2027"]], nota: "Prueba automática: no es una solicitud real.", autoriza: true };
{ const LECTURA = API.replace(/atencion$/, "atencion-lectura"), leer = async (cuerpo, cab = {}) => { const x = await fetch(LECTURA, { method: "POST", signal: AbortSignal.timeout(150000), headers: { origin: ORIGEN, "content-type": "application/json", ...cab }, body: JSON.stringify(cuerpo) }); return { http: x.status, ...(await x.json().catch(() => ({}))) }; };
  r = await puente({ accion: "probar", tipo: "empresarial" }); const tk = r.token ?? "", id = r.id ?? ""; paso("empresarial: crea un enlace de cotización para la identidad de prueba", /^[0-9a-f]{32}$/.test(tk) && r.tipo === "cotizacion_empresarial" && /^[0-9a-f-]{36}$/.test(id), r);
  r = await post({ accion: "ver", token: tk }); paso("empresarial: el enlace abre el formulario", r.estado === "nuevo" && r.tipo === "cotizacion_empresarial" && r.empresa === false && !("polizas" in r), r);
  r = await archivo(tk, CARATULA, "caratula.pdf", "Carátula de la póliza actual"); paso("empresarial: no recibe archivos antes de la solicitud", r.http === 404, r);
  for (const [nombre, cambio, error] of [["sin autorización", { autoriza: false }, "autoriza"], ["sin el nombre de la empresa", { razon: " " }, "razon"], ["sin actividad", { actividad: "" }, "actividad"], ["sin dirección", { direccion: "x" }, "direccion"],
    ["sin nada que asegurar", { bienes: [] }, "bienes"], ["de salud en un enlace empresarial", { clase: "cotizacion_salud", personas: [{ quien: "Yo", edad: 30, sexo: "F" }], busca: "poliza" }, "clase"]]) {
    r = await post({ ...empresa, ...cambio, token: tk }); paso(`empresarial: rechaza la solicitud ${nombre}`, r.http === 400 && r.error === error, r); }
  r = await post({ ...empresa, token: tk }); const num = r.numero; paso("empresarial: envía la solicitud y recibe número y responsable", r.ok && (num === null || num > 100000) && !!r.atiende, r);
  r = await post({ ...empresa, token: tk }); paso("empresarial: enviarla dos veces no crea otra", r.ok && r.numero === num, r);
  r = await leer({ enlace: id }, { "x-puente": ficha }); paso("empresarial: sin archivos no hay nada que leer", r.ok && r.lectura === null && r.motivo === "sin_archivos", r);
  r = await archivo(tk, CARATULA, "Carátula póliza (2026).pdf", "Carátula de la póliza actual"); paso("empresarial: recibe la carátula en PDF", r.ok && r.nombre === "Caratula poliza _2026_.pdf", r);
  r = await archivo(tk, PNG, "fachada.png", ""); paso("empresarial: recibe una foto", r.ok && r.nombre === "fachada.png", r);
  r = await archivo(tk, Buffer.from("MZ\x90\x00 no soy un pdf"), "programa.pdf"); paso("empresarial: rechaza un archivo que no es foto ni PDF", r.http === 415, r);
  r = await post({ accion: "listo", token: tk }); paso("empresarial: anota los archivos en el historial", r.ok && r.archivos === 2, r);
  r = await post({ accion: "listo", token: tk }); paso("empresarial: no los anota dos veces", r.ok && r.archivos === 0, r);
  r = await post({ accion: "ver", token: tk });
  paso("empresarial: el mismo enlace muestra en qué va y sus documentos", r.estado === "enviado" && r.caso?.estado === "revision" && r.caso.abierto && r.caso.sube === true && r.caso.archivos?.length === 2 && r.caso.archivos[0].nombre === "Carátula de la póliza actual · Caratula poliza _2026_.pdf"
    && r.caso.que === "Panadería La Prueba SAS · Panadería y repostería · Medellín · 3 bienes ($350.000.000)" && r.numero === num && !("respuestas" in r) && !("lectura" in r) && !JSON.stringify(r).includes("cotizacion/"), r);
  console.log(`   solicitud ${num ? "V-" + num : "sin ticket"} · atiende ${r.atiende} · ${r.caso?.que}`);
  r = await leer({ enlace: id }); paso("empresarial: la lectura exige ser del equipo", r.http === 403, r);
  r = await leer({ enlace: "00000000-0000-4000-8000-000000000000" }, { "x-puente": ficha }); paso("empresarial: no lee un enlace que no existe", r.http === 404, r);
  if (!tiene("sin-lectura")) {
    r = await leer({ enlace: id }, { "x-puente": ficha }); const l = r.lectura ?? {};
    paso("empresarial: lee la carátula que subió el cliente", r.ok && l.es_poliza === true && /prueba/i.test(l.aseguradora ?? "") && /000123/.test(l.numero ?? "") && l.vigencia_hasta === "2027-03-01" && l.prima_neta === 4200000 && l.prima_total === 4998000
      && l.bienes?.some((b) => /edificio/i.test(b.nombre) && b.valor === 280000000) && l.coberturas?.some((c) => /incendio/i.test(c.nombre) && /SMMLV/i.test(c.deducible ?? "")) && l.escaneado === false && !/claude/i.test(l.modelo ?? ""), r);
    console.log(`   leída con ${l.modelo ?? "?"}: ${l.aseguradora} · ${l.numero} · ${l.bienes?.length ?? 0} bienes · ${l.coberturas?.length ?? 0} coberturas`);
    r = await leer({ enlace: id }, { "x-puente": ficha }); paso("empresarial: lo ya leído no se vuelve a leer", r.ok && r.guardada === true && r.lectura?.numero === l.numero, r);
  }
  if (tiene("dejar")) console.log(`   quedó para verla: ${ORIGEN}/atencion/cotizacion/#${tk}`); else console.log("   cotización empresarial de prueba: " + await limpiar(tk));
}
// Los precios de referencia que ve el cliente salen del cotizador de la web: si alguien cambia sus tablas, este archivo se vuelve a generar.
const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), "..");
let alDia = false; try { alDia = readFileSync(join(RAIZ, "atencion/tarifas-salud.js"), "utf8") === tarifasSalud(RAIZ); } catch { /* falta el archivo */ }
paso("los precios de referencia de salud están al día con el cotizador (si no: node tools/tarifas-salud.mjs)", alDia, {});
console.log(fallas ? `ATENCION_MAL (${fallas})` : "ATENCION_OK"); process.exit(fallas ? 1 : 0);
