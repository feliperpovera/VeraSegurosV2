// Enlaces de atención (veraseguros.com/atencion/#<token>): el cliente cuenta su siniestro, o pide su cotización de salud, de vida o empresarial
// (veraseguros.com/atencion/cotizacion/#<token>), en la página que le manda el equipo desde el CRM y después ve ahí mismo en qué va.
// Sin contraseñas: el token del enlace (122 bits al azar, creado por un empleado) es la llave.
// POST JSON desde veraseguros.com: { accion: "ver", token } | { accion: "listo", token } (terminó de subir archivos)
//    | siniestro: { accion: "enviar", token, tipo, tipo_nombre, poliza_id?, cuando, lugar, gps?, relato, respuestas, autoriza }
//    | cotización: { accion: "enviar", token, clase: "cotizacion_salud", personas: [{ quien, edad, sexo }], ciudad, busca, respuestas, nota?, autoriza }
//                  { accion: "enviar", token, clase: "cotizacion_vida", edad, ocupacion, valor?, respuestas, nota?, autoriza }
//                  { accion: "enviar", token, clase: "cotizacion_empresarial", razon, nit?, actividad, direccion, ciudad, bienes: [{ que, valor? }], respuestas, nota?, autoriza }
// Archivos: POST con el archivo como cuerpo y las cabeceras x-enlace (token), x-nombre y x-etiqueta (codificadas). Fotos y PDF, máximo 8 MB cada uno.
// La lógica vive en SQL (atencion_ver, atencion_enviar, atencion_cotizar, atencion_cupo, atencion_archivo, atencion_documentos; solo service_role).
// Aquí no se envía ningún mensaje: el aviso crea el siniestro (o la oportunidad), el ticket y la tarea, y quien lo lleva lo ve en el CRM.
// Las cotizaciones no preguntan datos médicos. Solo la empresarial recibe archivos (la carátula de la póliza actual); la lee el CRM con atencion-lectura.
// Prueba automática (tools/prueba-atencion.mjs): con la ficha del puente en x-puente, { accion: "probar", tipo?: "salud" | "vida" | "empresarial" } crea un enlace
// de la identidad de prueba (cédula 1000000000) y { accion: "vencer" | "limpiar", token } lo vence o lo borra. No toca clientes.
import { createClient } from "jsr:@supabase/supabase-js@2";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const ORIGENES = ["https://veraseguros.com", "https://www.veraseguros.com", "http://localhost:4173"];
const MAX = 8 * 1024 * 1024, MAX_JSON = 64 * 1024, TOKEN = /^[0-9a-f]{32}$/;

// Lo que escribe el cliente termina en la ficha, en tareas y en avisos del CRM: se le quitan los signos < > por si algún lugar no los escapa.
const linea = (v: unknown, max: number) => String(v ?? "").replace(/[<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
const asc = (b: Uint8Array, desde: number, n: number) => String.fromCharCode(...b.subarray(desde, desde + n));
// El tipo sale de los primeros bytes del archivo, no de lo que diga quien lo manda: solo fotos y PDF.
function clase(b: Uint8Array): { mime: string; ext: string } | null {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { mime: "image/jpeg", ext: "jpg" };
  if (asc(b, 0, 8) === "\x89PNG\r\n\x1a\n") return { mime: "image/png", ext: "png" };
  if (asc(b, 0, 4) === "RIFF" && asc(b, 8, 4) === "WEBP") return { mime: "image/webp", ext: "webp" };
  if (asc(b, 0, 5) === "%PDF-") return { mime: "application/pdf", ext: "pdf" };
  if (asc(b, 4, 4) === "ftyp" && /^(heic|heix|hevc|mif1|msf1)$/.test(asc(b, 8, 4))) return { mime: "image/heic", ext: "heic" };
  return null;
}
const nombreSeguro = (n: string, ext: string) =>
  `${n.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/\.[A-Za-z0-9]{1,5}$/, "").replace(/[^\w\- ]+/g, "_").replace(/_+/g, "_").trim().slice(0, 60) || "archivo"}.${ext}`;
// Lee el cuerpo sin guardar más del tope. Lo que no cabe se lee y se descarta (hasta 4 veces el tope) para poder contestarle a quien sube:
// si se deja de leer, la subida se queda esperando y nunca recibe el rechazo. Pasado eso, se corta.
async function cuerpo(req: Request, max: number): Promise<Uint8Array | null> {
  const partes: Uint8Array[] = []; let n = 0;
  if (req.body) for await (const p of req.body) { n += p.length; if (n <= max) partes.push(p); else { partes.length = 0; if (n > 4 * max) break; } }
  if (n > max) return null;
  const b = new Uint8Array(n); let o = 0; for (const p of partes) { b.set(p, o); o += p.length; }
  return b;
}
// Lo que contó el cliente, en texto para la ficha del siniestro («Lo que mandó el cliente»). Las etiquetas vienen de la página; todo se recorta.
function armar(b: Record<string, unknown>, ahora = new Date()) {
  const cuando = String(b.cuando ?? ""), lugar = linea(b.lugar, 300), relato = String(b.relato ?? "").replace(/[<>]/g, " ").replace(/[^\S\n]+/g, " ").replace(/\n{3,}/g, "\n\n").trim().slice(0, 4000);
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(cuando) || isNaN(Date.parse(`${cuando}:00-05:00`))) return { error: "cuando" };
  if (lugar.length < 3) return { error: "lugar" };
  if (relato.length < 10) return { error: "relato" };
  if (b.autoriza !== true) return { error: "autoriza" };
  const tipoNombre = linea(b.tipo_nombre, 80); if (!tipoNombre) return { error: "tipo" };
  const g = b.gps as { lat?: unknown; lon?: unknown; m?: unknown } | undefined, lat = Number(g?.lat), lon = Number(g?.lon);
  const gps = g && Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat: +lat.toFixed(5), lon: +lon.toFixed(5), m: Math.round(Math.min(Math.max(Number(g.m) || 0, 0), 99999)) } : null;
  const respuestas = (Array.isArray(b.respuestas) ? b.respuestas : []).slice(0, 30).map((p) => Array.isArray(p) ? [linea(p[0], 80), linea(p[1], 600)] : ["", ""]).filter(([k, v]) => k && v);
  const hora = (d: Date) => d.toLocaleString("es-CO", { weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Bogota" });
  const reporte = [`Qué pasó: ${tipoNombre}`, `Cuándo: ${hora(new Date(`${cuando}:00-05:00`))}`, `Dónde: ${lugar}`,
    ...(gps ? [`Ubicación del celular: https://www.google.com/maps?q=${gps.lat},${gps.lon}${gps.m ? ` (precisión de ${gps.m} m)` : ""}`] : []),
    ...respuestas.map(([k, v]) => k.endsWith("?") ? `${k} ${v}` : `${k.replace(/:$/, "")}: ${v}`), "", "Relato del cliente:", relato, "",
    `Autorizó el tratamiento de sus datos para atender este caso el ${hora(ahora)}`].join("\n");
  const pol = String(b.poliza_id ?? "");
  return { datos: { tipo: linea(b.tipo, 40), tipo_nombre: tipoNombre, poliza_id: /^[0-9a-f-]{36}$/.test(pol) ? pol : null, cuando, lugar, gps, relato, respuestas, autoriza: true, autorizado: ahora.toISOString(), reporte } };
}

// Una solicitud de cotización: lo que importa (personas, ciudad, edad, ocupación) se valida aquí; las demás respuestas llegan como
// pares pregunta-respuesta para poder cambiar las preguntas en la página sin tocar esta función. Todo se recorta y pierde los signos < >.
const BUSCA: Record<string, string> = { poliza: "Póliza de salud", prepagada: "Medicina prepagada", complementario: "Plan complementario de la EPS", asesoria: "Quiere que lo asesoren" };
function armarCotizacion(b: Record<string, unknown>, ahora = new Date()) {
  const clase = String(b.clase ?? "");
  if (!["cotizacion_salud", "cotizacion_vida", "cotizacion_empresarial"].includes(clase)) return { error: "clase" };
  const anos = (n: number) => `${n} ${n === 1 ? "año" : "años"}`, lineas: string[] = [], extra: Record<string, unknown> = {};
  let resumen = "";
  if (clase === "cotizacion_salud") {
    const personas = (Array.isArray(b.personas) ? b.personas : []).slice(0, 8).map((p) => { const o = (p ?? {}) as Record<string, unknown>;
      return { quien: linea(o.quien, 40) || "Persona", edad: typeof o.edad === "number" ? o.edad : NaN, sexo: o.sexo === "F" || o.sexo === "M" ? o.sexo : "" }; });
    if (!personas.length || personas.some((p) => !Number.isInteger(p.edad) || p.edad < 0 || p.edad > 99 || !p.sexo)) return { error: "personas" };
    const ciudad = linea(b.ciudad, 80), busca = String(b.busca ?? "");
    if (ciudad.length < 2) return { error: "ciudad" };
    if (!BUSCA[busca]) return { error: "busca" };
    const edades = personas.map((p) => p.edad), junto = edades.length > 1 ? `${edades.slice(0, -1).join(", ")} y ${anos(edades.at(-1)!)}` : anos(edades[0]);
    resumen = `${personas.length === 1 ? "1 persona" : `${personas.length} personas`} (${junto}) · ${ciudad} · ${BUSCA[busca]}`;
    lineas.push("Cotización de salud", `Personas: ${personas.length}`, ...personas.map((p, i) => `${i + 1}. ${p.quien} · ${p.sexo === "F" ? "mujer" : "hombre"} · ${anos(p.edad)}`), `Ciudad: ${ciudad}`, `Busca: ${BUSCA[busca]}`);
    Object.assign(extra, { personas, ciudad, busca });
  } else if (clase === "cotizacion_empresarial") {
    const razon = linea(b.razon, 120), actividad = linea(b.actividad, 120), direccion = linea(b.direccion, 160), ciudad = linea(b.ciudad, 80), nit = String(b.nit ?? "").replace(/\D/g, "").slice(0, 12);
    if (razon.length < 2) return { error: "razon" };
    if (actividad.length < 3) return { error: "actividad" };
    if (direccion.length < 5) return { error: "direccion" };
    if (ciudad.length < 2) return { error: "ciudad" };
    const bienes = (Array.isArray(b.bienes) ? b.bienes : []).slice(0, 8).map((x) => { const o = (x ?? {}) as Record<string, unknown>;
      return { que: linea(o.que, 60), valor: typeof o.valor === "number" && Number.isFinite(o.valor) && o.valor > 0 && o.valor <= 1e13 ? Math.round(o.valor) : null }; }).filter((x) => x.que);
    if (!bienes.length) return { error: "bienes" };
    const total = bienes.reduce((s, x) => s + (x.valor ?? 0), 0), pesos = (v: number) => "$" + v.toLocaleString("es-CO");
    resumen = [razon, actividad, ciudad, `${bienes.length === 1 ? "1 bien" : `${bienes.length} bienes`}${total ? ` (${pesos(total)})` : ""}`].join(" · ");
    lineas.push("Cotización empresarial", `Empresa: ${razon}`, ...(nit ? [`NIT: ${nit}`] : []), `Actividad: ${actividad}`, `Dirección del riesgo: ${direccion}, ${ciudad}`, "Qué quiere asegurar:",
      ...bienes.map((x) => `- ${x.que}: ${x.valor ? pesos(x.valor) : "valor por definir"}`), ...(total ? [`Total: ${pesos(total)}`] : []));
    Object.assign(extra, { razon, nit, actividad, direccion, ciudad, bienes });
  } else {
    const edad = typeof b.edad === "number" ? b.edad : NaN, ocupacion = linea(b.ocupacion, 80), valor = linea(b.valor, 60);
    if (!Number.isInteger(edad) || edad < 18 || edad > 85) return { error: "edad" };
    if (ocupacion.length < 2) return { error: "ocupacion" };
    resumen = [anos(edad), ocupacion, valor].filter(Boolean).join(" · ");
    lineas.push("Cotización de vida", `Edad: ${anos(edad)}`, `Ocupación: ${ocupacion}`, ...(valor ? [`Valor asegurado que busca: ${valor}`] : []));
    Object.assign(extra, { edad, ocupacion, valor });
  }
  if (b.autoriza !== true) return { error: "autoriza" };
  const respuestas = (Array.isArray(b.respuestas) ? b.respuestas : []).slice(0, 30).map((p) => Array.isArray(p) ? [linea(p[0], 80), linea(p[1], 300)] : ["", ""]).filter(([k, v]) => k && v);
  const nota = String(b.nota ?? "").replace(/[<>]/g, " ").replace(/[^\S\n]+/g, " ").replace(/\n{3,}/g, "\n\n").trim().slice(0, 1500);
  const hora = ahora.toLocaleString("es-CO", { weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Bogota" });
  lineas.push(...respuestas.map(([k, v]) => k.endsWith("?") ? `${k} ${v}` : `${k.replace(/:$/, "")}: ${v}`), ...(nota ? ["", "Algo más que escribió:", nota] : []),
    ...(clase === "cotizacion_salud" ? ["", "Al enviarla, la página le mostró precios de referencia de las tablas de la web (no es una cotización)."] : []),
    "", `Autorizó el tratamiento de sus datos para esta cotización el ${hora}`);
  return { datos: { clase, resumen: resumen.slice(0, 160), reporte: lineas.join("\n"), ...extra, respuestas, nota, autoriza: true, autorizado: ahora.toISOString() } };
}

Deno.serve(async (req) => {
  const origin = req.headers.get("origin") ?? "";
  const cors = { "Access-Control-Allow-Origin": ORIGENES.includes(origin) ? origin : ORIGENES[0], "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "content-type, authorization, apikey, x-client-info, x-enlace, x-nombre, x-etiqueta", "Access-Control-Max-Age": "86400",
    "Content-Type": "application/json", "Cache-Control": "no-store", Vary: "Origin" };
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  const res = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: cors });
  if (req.method !== "POST" || !ORIGENES.includes(origin)) return res({ error: "No permitido" }, 403);
  const rpc = async (fn: string, args: Record<string, unknown>) => { const { data, error } = await db.rpc(fn, args); if (error) throw new Error(`${fn}: ${error.message}`); return data as Record<string, unknown>; };
  try {
    // ---------- Un archivo ----------
    const enlace = req.headers.get("x-enlace");
    if (enlace !== null) {
      if (!TOKEN.test(enlace)) return res({ error: "no" }, 404);
      const cupo = await rpc("atencion_cupo", { p_token: enlace, p_bytes: Number(req.headers.get("content-length") ?? 0) || 0 });
      if (!cupo.carpeta) return res({ error: cupo.error ?? "no" }, cupo.error === "tope" ? 429 : cupo.error === "cerrado" ? 409 : 404);
      const b = await cuerpo(req, MAX);
      if (!b) return res({ error: "grande" }, 413);
      const t = b.length >= 12 ? clase(b) : null;
      if (!t) return res({ error: "tipo" }, 415);
      const cab = (k: string, max: number) => { try { return linea(decodeURIComponent(req.headers.get(k) ?? ""), max); } catch { return ""; } };
      const nombre = nombreSeguro(cab("x-nombre", 120), t.ext), etiqueta = cab("x-etiqueta", 60);
      const ruta = `${cupo.carpeta}/${Date.now()}-${crypto.randomUUID().slice(0, 8)}-${nombre.replace(/ /g, "_")}`; // enlace/<siniestro>/… o cotizacion/<enlace>/…
      const sub = await db.storage.from("siniestros").upload(ruta, b, { contentType: t.mime, upsert: false });
      if (sub.error) { console.error("atencion subir", sub.error.message); return res({ error: "subir" }, 502); }
      const r = await rpc("atencion_archivo", { p_token: enlace, p_nombre: etiqueta ? `${etiqueta} · ${nombre}` : nombre, p_ruta: ruta, p_tamano: b.length }).catch((e) => ({ error: String(e) }));
      if (!r.ok) { await db.storage.from("siniestros").remove([ruta]); console.error("atencion archivo", r.error); return res({ error: "guardar" }, 500); }
      return res({ ok: true, nombre });
    }

    const crudo = await cuerpo(req, MAX_JSON);
    if (!crudo) return res({ error: "grande" }, 413);
    let b: Record<string, unknown> = {}; try { b = JSON.parse(new TextDecoder().decode(crudo)) ?? {}; } catch { /* queda vacío */ }
    const token = String(b.token ?? "");

    // ---------- Prueba automática: solo la identidad de prueba ----------
    const ficha = req.headers.get("x-puente");
    if (ficha !== null) {
      const h = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(ficha)))].map((x) => x.toString(16).padStart(2, "0")).join("");
      const huella = (await db.from("config_interna").select("v").eq("k", "ia_puente_hash").maybeSingle()).data?.v;
      if (ficha.length < 32 || !huella || h !== huella) return res({ error: "Sin acceso" }, 403);
      if (b.accion === "probar") return res(await rpc("atencion_prueba", { p_accion: ["salud", "vida", "empresarial"].includes(String(b.tipo)) ? `crear_${b.tipo}` : "crear" }));
      if (b.accion !== "vencer" && b.accion !== "limpiar") return res({ error: "accion" }, 400);
      const r = await rpc("atencion_prueba", { p_accion: b.accion, p_token: token });
      const rutas = (r.rutas as string[] | undefined) ?? [];
      if (rutas.length) await db.storage.from("siniestros").remove(rutas);
      return res({ ...r, rutas: undefined, archivos: rutas.length });
    }

    if (!TOKEN.test(token)) return res({ estado: "no", error: "no" }, b.accion === "ver" ? 200 : 404);
    if (b.accion === "ver") return res(await rpc("atencion_ver", { p_token: token }));
    if (b.accion === "listo") return res(await rpc("atencion_documentos", { p_token: token }));
    if (b.accion === "enviar") {
      const a = "clase" in b ? armarCotizacion(b) : armar(b);
      if (a.error) return res({ error: a.error }, 400);
      const r = await rpc("atencion_enviar", { p_token: token, p_d: a.datos });
      if (!r.ok) return res({ error: r.error ?? "no" }, r.error === "no" ? 404 : r.error === "vencido" ? 410 : 400);
      return res({ ok: true, numero: r.numero ?? null, atiende: r.atiende ?? null });
    }
    return res({ error: "accion" }, 400);
  } catch (e) {
    console.error("atencion", (e as Error).message);
    return res({ error: "fallo" }, 500);
  }
});
