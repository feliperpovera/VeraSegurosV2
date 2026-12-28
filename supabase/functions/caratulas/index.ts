// Carátulas de pólizas: la Logic App de Azure manda cada PDF que llega a info@ (Outlook) y Claude lo lee.
// POST JSON { mensaje, de, asunto, recibido, nombre, contenido (base64) } con cabecera x-clave = config_interna.caratulas_key.
// También desde el CRM ("Subir póliza"): sesión de un empleado activo en lugar de x-clave (origen manual).
// La Logic App verabot-historial recorre el correo día por día (accion: ventana / avanza) y manda también los ZIP de facturas.
// Quién lee: el conector de IA (_shared/ia.ts). Con ia_proveedor = "nvidia" lee un modelo abierto (texto del PDF, o las fotos de sus páginas si es escaneado); si no, Claude.
// Secretos: NVIDIA_API_KEY o ANTHROPIC_API_KEY. Cada PDF se procesa una sola vez (sha256).
import { createClient } from "jsr:@supabase/supabase-js@2";
import Anthropic from "npm:@anthropic-ai/sdk";
import { unzipSync, strFromU8 } from "npm:fflate@0.8.2";
import { getDocumentProxy, extractText, getResolvedPDFJS } from "npm:unpdf@0.12.1";
import { leerFactura, NIT_VERA } from "./factura.ts";
import { conNvidia, ia } from "../_shared/ia.ts";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const claude = new Anthropic(); // ANTHROPIC_API_KEY
const txt = (v: unknown, n = 200) => (typeof v === "string" ? v.trim().slice(0, n) : "");

const RAMOS = ["Autos", "SOAT", "Salud", "Vida", "Hogar", "Accidentes personales", "Cumplimiento", "Responsabilidad civil", "Empresarial", "ARL", "Otro"];
const nulo = (t: string) => ({ anyOf: [{ type: t }, { type: "null" }] });
const ESQUEMA = {
  type: "object", additionalProperties: false,
  required: ["es_poliza", "es_comisiones", "es_arl", "periodo", "comision_total", "base_total", "detalle", "aseguradora", "ramo", "numero", "anexo", "tipo", "tomador", "documento", "placa", "vigencia_desde", "vigencia_hasta", "prima_neta", "iva", "prima_total", "dudas"],
  properties: {
    es_poliza: { type: "boolean", description: "true solo si es la carátula o certificado de expedición/renovación/modificación de una póliza" },
    es_comisiones: { type: "boolean", description: "true si es un extracto, estado de cuenta o planilla de comisiones que la compañía le liquida a Vera" },
    es_arl: { type: "boolean", description: "true si las comisiones son de riesgos laborales (ARL)" },
    periodo: { type: "string", description: "Mes liquidado en las comisiones, YYYY-MM; vacío si no aplica" },
    comision_total: { type: "number", description: "Total de comisión del documento, en pesos; 0 si no aplica" },
    base_total: { type: "number", description: "Total de primas o aportes sobre los que se calculó la comisión, en pesos; 0 si no aparece" },
    detalle: { type: "array", description: "Las filas por cliente del documento de comisiones, máximo las 100 de mayor comisión; vacío si no es de comisiones",
      items: { type: "object", additionalProperties: false, required: ["cliente", "documento", "base", "tasa", "comision"], properties: {
        cliente: { type: "string" }, documento: { type: "string" }, base: { type: "number" }, tasa: { type: "number", description: "Porcentaje de comisión: 10 para 10%; 0 si no aparece" }, comision: { type: "number" } } } },
    aseguradora: { ...nulo("string"), description: "Nombre corto: SURA, Bolívar, Allianz, AXA Colpatria, Mapfre, HDI, SBS, Equidad, Previsora, Qualitas, Mundial, Solidaria, Zurich, Coomeva…" },
    ramo: { anyOf: [{ type: "string", enum: RAMOS }, { type: "null" }] },
    numero: { ...nulo("string"), description: "Número de póliza. No es el número de cotización ni la referencia de pago (18 o más dígitos), ni el recibo. En SURA es el de 12 dígitos que sigue al de cotización; si aparece «Número de la póliza principal», es ese" },
    anexo: { ...nulo("string"), description: "Número de anexo/certificado/endoso; null si no tiene" },
    tipo: { anyOf: [{ type: "string", enum: ["nueva", "renovacion", "modificacion"] }, { type: "null" }] },
    tomador: { ...nulo("string"), description: "Nombre completo del tomador" },
    documento: { ...nulo("string"), description: "Cédula o NIT del tomador, solo dígitos" },
    placa: nulo("string"),
    vigencia_desde: { ...nulo("string"), description: "YYYY-MM-DD" },
    vigencia_hasta: { ...nulo("string"), description: "YYYY-MM-DD" },
    prima_neta: { ...nulo("number"), description: "Prima sin IVA ni gastos, en pesos, número entero" },
    iva: nulo("number"),
    prima_total: { ...nulo("number"), description: "Total a pagar en pesos" },
    dudas: { type: "array", items: { type: "string" }, description: "Campos que no se leen con certeza; vacío si todo es claro" },
  },
};
const INSTRUCCION = `Eres el lector de carátulas de Vera Seguros, intermediario de seguros en Colombia.
Lee el PDF adjunto y extrae los datos de la póliza. No inventes: si un dato no aparece, usa null y anótalo en "dudas".
Los montos van en pesos colombianos como números (1.234.567,00 → 1234567). Si el documento no es una póliza (factura, cotización, comunicado, extracto), es_poliza = false.
Si es un documento de comisiones, es_comisiones = true y llena periodo, totales y detalle; la aseguradora es la compañía que liquida.`;

// Claude no abre PDF con clave: se saca el texto con la clave guardada (config_interna.pdf_clave, el NIT de Vera).
async function textoConClave(bytes: Uint8Array) {
  const { data } = await db.from("config_interna").select("v").eq("k", "pdf_clave").single();
  const doc = await getDocumentProxy(bytes.slice(), { password: data!.v });
  return (await extractText(doc, { mergePages: true })).text as string;
}

// Quién está asegurado en la póliza: formatos de SURA para salud, autos y vida. Nunca debe tumbar la lectura.
async function guardarAsegurados(bytes: Uint8Array, ruta: string, polizaId: string, d: { numero?: string | null; ramo?: string | null; vigencia_desde?: string | null }) {
  try {
    const { data } = await db.from("config_interna").select("v").eq("k", "pdf_clave").single();
    const t = ((await extractText(await getDocumentProxy(bytes.slice(), { password: data!.v }), { mergePages: true })).text as string).replace(/\s+/g, " ");
    const o = new Map<string, { cedula: string; parentesco: string }>();
    for (const m of t.matchAll(/Nombre y apellidos (.+?) Tipo de identificación .+? Número de identificación (\d+) Parentesco (\S+)/g)) o.set(m[1], { cedula: m[2], parentesco: m[3] });
    for (const m of t.matchAll(/ASEGURADO(?: \(PROPIETARIO[^)]*\)| Y [A-Z]+)? Nombres?(?: y apellidos)? [^0-9]*?(?:Edad|documento) ([A-ZÁÉÍÓÚÑÜ&.\- ]{5,70}?) (?:CÉDULA[A-ZÁÉÍÓÚ ]* |NIT )?(\d{6,})/g)) if (!o.has(m[1])) o.set(m[1], { cedula: m[2], parentesco: "ASEGURADO" });
    if (!o.size) return;
    const { data: p } = await db.from("poliza").select("persona_id").eq("id", polizaId).single();
    await db.from("poliza_asegurado").upsert([...o].map(([nombre, x]) => ({ ruta, nombre, ...x, numero: d.numero, persona_id: p?.persona_id, producto: d.ramo, anio: Number(d.vigencia_desde?.slice(0, 4)) || null })), { onConflict: "ruta,nombre" });
  } catch (e) { console.error(`asegurados ${ruta}: ${e}`); }
}

async function leer(pdf: string, texto?: string) {
  const r = await claude.beta.messages.create({
    model: "claude-opus-5-5",
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "low", format: { type: "json_schema", schema: ESQUEMA } },
    messages: [{ role: "user", content: [
      texto ? { type: "text", text: texto } : { type: "document", source: { type: "base64", media_type: "application/pdf", data: pdf } },
      { type: "text", text: INSTRUCCION },
    ] }],
  } as any);
  if (r.stop_reason === "refusal") throw new Error("Claude no leyó el documento (refusal)");
  const t = r.content.find((b: any) => b.type === "text") as any;
  return JSON.parse(t?.text ?? "null");
}

// Lectura con modelos abiertos: no reciben el PDF, así que va el texto de sus primeras 15 páginas; si no trae texto (escaneado), las fotos de las páginas.
// Claves para abrir un PDF protegido: la de siempre (NIT de Vera) y, como las pólizas suelen abrir con la cédula del tomador,
// la cédula de quien envió el correo (si es un cliente del CRM) y los números que vengan en el asunto o en el nombre del archivo.
async function clavesPdf(pistas: string) {
  const { data } = await db.from("config_interna").select("v").eq("k", "pdf_clave").single();
  const correos = [...new Set((pistas.toLowerCase().match(/[\w.+-]+@[\w-]+\.[\w.-]+/g) ?? []).filter((x) => !x.endsWith("@veraseguros.com")))].slice(0, 4);
  const cedulas = correos.length ? (await Promise.all(["email", "email2"].map((col) => db.from("persona").select("cedula").in(col, correos).not("cedula", "is", null).limit(6)))).flatMap((r) => r.data ?? []).map((x) => String(x.cedula).replace(/\D/g, "")) : [];
  return [...new Set([data!.v, "901039892", "9010398920", ...cedulas, ...(pistas.match(/\b\d{6,11}\b/g) ?? [])])].filter(Boolean).slice(0, 20);
}
async function leerAbierto(bytes: Uint8Array, pistas = "") {
  let t = "";
  try {
    const cs = await clavesPdf(pistas), { getDocument } = await getResolvedPDFJS(), tarea: any = getDocument({ data: bytes.slice(), isEvalSupported: false, useSystemFonts: true }), partes: string[] = []; let i = 0;
    tarea.onPassword = (dar: (c: string) => void) => { if (i >= cs.length) throw new Error("clave"); dar(cs[i++]); }; // prueba todas las claves en una sola apertura
    const doc = await tarea.promise;
    for (let n = 1; n <= Math.min(doc.numPages, 15); n++) { const c = await (await doc.getPage(n)).getTextContent(); partes.push(c.items.map((x: any) => (x.str ?? "") + (x.hasEOL ? "\n" : "")).join("")); }
    t = partes.join("\n\n").replace(/[ \t]+/g, " ").trim().slice(0, 90000);
  } catch { /* con otra clave o dañado: se intenta por las fotos y, si tampoco, queda como con clave o error */ }
  const r = t.length >= 200 ? await ia("lectura", { system: INSTRUCCION, user: `<documento>\n${t}\n</documento>`, esquema: ESQUEMA, max: 16000, espera: 110_000 })
    // Escaneado: si los modelos no responden ("IA saturada") se queda en cola para el reintento de la hora siguiente; si el PDF no trae fotos legibles queda como error.
    : await ia("vision", { system: INSTRUCCION, user: "El documento está escaneado: léelo de las imágenes de sus páginas.", pdf: bytes, esquema: ESQUEMA, max: 16000, espera: 90_000, claude: "claude-sonnet-5-6" });
  if (r.fin !== "ok" || !r.d) throw new Error(`La IA no leyó el documento (${r.fin})`);
  // Control de lo que un modelo abierto puede confundir: un número de 16 o más dígitos (cotización o referencia de pago) o que no está escrito en el documento,
  // y todo lo leído de fotos. Queda como duda, así la póliza entra a Por revisar en vez de darse por buena.
  const d = r.d, n = String(d.numero ?? "").replace(/\D/g, ""), dudas = Array.isArray(d.dudas) ? d.dudas : [];
  if (t.length < 200) dudas.push("Leído de un documento escaneado: confirmar los datos");
  else if (d.es_poliza && n && (n.length >= 16 || !t.replace(/[\s.\-]/g, "").includes(n))) dudas.push("Confirmar el número de póliza");
  return { ...d, dudas };
}

// Une la póliza al cliente (por cédula) y cierra su oportunidad del mismo ramo como emitida.
async function alCrm(d: any, polizaId: string, historial: boolean) {
  const doc = String(d.documento ?? "").replace(/\D/g, "");
  if (!doc || !d.tomador) return;
  let { data: p } = await db.from("persona").select("id,asesor_id").eq("cedula", doc).maybeSingle();
  if (!p) p = (await db.from("persona").insert({ nombre: d.tomador, cedula: doc }).select("id,asesor_id").single()).data;
  if (!p) return;
  await db.from("poliza").update({ persona_id: p.id, asesor_id: p.asesor_id }).eq("id", polizaId);
  await db.from("evento").insert({ persona_id: p.id, canal: "correo", texto: `Póliza ${d.tipo ?? ""} ${d.aseguradora} ${d.ramo} N.º ${d.numero}`.replace(/\s+/g, " ") });
  if (!historial) await db.from("oportunidad").update({ etapa: "emitido", actualizado: new Date().toISOString() })
    .eq("persona_id", p.id).eq("producto", d.ramo).not("etapa", "in", "(emitido,perdido)");
}

// En el recorrido histórico solo se guardan PDF que parecen pólizas, comisiones o avisos de cancelación (para el tablero de cancelaciones).
const INTERESA = /p[oó]liza|car[aá]tula|renov|expedici|certificad|anexo|endoso|comisi|extracto|planilla|estado de cuenta|soat|arl|riesgos lab|cancel|revoca|anula|terminaci|no pago|mora/i;
const hoyBogota = () => new Date(Date.now() - 5 * 36e5).toISOString().slice(0, 10);
const CURSOR = () => db.from("config_interna").select("v").eq("k", "correo_cursor").single();
// Lecturas de Claude de este mes. Al llegar al tope el recorrido se detiene sin saltarse días; sigue si se sube correo_tope.
async function sinCupo() {
  const { data: tope } = await db.from("config_interna").select("v").eq("k", "correo_tope").single();
  const { count } = await db.from("caratula").select("id", { count: "exact", head: true }).gte("creado", `${hoyBogota().slice(0, 7)}-01`).in("estado", ["poliza", "no_es_poliza", "comisiones"]);
  return (count ?? 0) >= Number(tope?.v);
}
// Búsquedas urgentes (carpeta|consulta, una por línea): se atienden antes que el recorrido por días.
const PRIORIDAD = async () => ((await db.from("config_interna").select("v").eq("k", "correo_prioridad").maybeSingle()).data?.v ?? "").split("\n").filter(Boolean);
async function ventana() {
  const [urgente] = await PRIORIDAD();
  if (urgente) { const [carpeta, busqueda] = urgente.split("|"); return { fin: false, dia: "prioridad", carpeta, busqueda }; }
  const [dia, carpeta] = (await CURSOR()).data!.v.split("|");
  return { fin: dia >= hoyBogota() || await sinCupo(), dia, carpeta, busqueda: `received:${dia} AND hasattachments:true` }; // hoy se lee mañana, ya completo
}
async function avanza(vistos: unknown) {
  const { dia, carpeta, busqueda } = await ventana();
  if (dia === "prioridad") {
    console.log(`correo ${busqueda}: ${vistos} correos`);
    await db.from("config_interna").update({ v: (await PRIORIDAD()).slice(1).join("\n") }).eq("k", "correo_prioridad");
    return;
  }
  const siguiente = new Date(Date.parse(dia) + 864e5).toISOString().slice(0, 10);
  console.log(`correo ${dia} ${carpeta}: ${vistos} correos`);
  await db.from("config_interna").update({ v: carpeta === "Inbox" ? `${dia}|SentItems` : `${siguiente}|Inbox` }).eq("k", "correo_cursor");
}

// ZIP de factura electrónica: solo interesan las que emite Vera.
async function zip(b: any, base64: string, json: (x: unknown, s?: number) => Response) {
  const archivos = unzipSync(Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)), { filter: (f) => f.name.toLowerCase().endsWith(".xml") });
  for (const x of Object.values(archivos)) {
    const f = leerFactura(strFromU8(x));
    if (!f?.numero || f.emisor !== NIT_VERA) continue;
    const { emisor: _, ...fila } = f;
    const { error } = await db.from("factura").upsert({ ...fila, mensaje: txt(b.mensaje), asunto: txt(b.asunto), recibido: Date.parse(b.recibido) ? b.recibido : null }, { onConflict: "numero" });
    if (error) throw error;
    return json({ ok: true, factura: f.numero });
  }
  return json({ ok: true, omitido: "zip sin factura de Vera" });
}

// Lee un PDF ya guardado y lo lleva al CRM. La usan la entrada normal y la cola.
async function procesar(b: any, pdf: string, bytes: Uint8Array, hash: string, ruta: string, c: any, emp: any, historial: boolean, json: (x: unknown, s?: number) => Response) {
  try {
    const conClave = new TextDecoder("latin1").decode(bytes).includes("/Encrypt");
    const d = b.datos ?? (await conNvidia() ? await leerAbierto(bytes, `${b.de ?? ""} ${b.asunto ?? ""} ${b.nombre ?? ""}`) : await leer(pdf).catch(async (e) => { if (conClave) return leer("", await textoConClave(bytes)); throw e; }));
    if (!d?.es_poliza) {
      await db.from("caratula").update({ estado: d?.es_comisiones ? "comisiones" : "no_es_poliza", pdf_path: ruta, datos: d }).eq("id", c.id);
      if (d?.numero && /renovar[aá]n sus seguros|se acerca la renovaci/i.test(txt(b.asunto) ?? "")) await db.rpc("aviso_renovacion", { num: d.numero, aviso: txt(b.asunto) });
      return json({ ok: true, poliza: false });
    }
    const dudosa = d.dudas?.length || !d.numero || !d.aseguradora || !d.prima_neta || !d.vigencia_desde;
    const fila = { aseguradora: d.aseguradora ?? "Sin leer", ramo: d.ramo ?? "Otro", numero: d.numero ?? `sin-numero-${hash.slice(0, 8)}`, anexo: d.anexo ?? "0",
      tipo: d.tipo ?? "nueva", vigencia_desde: d.vigencia_desde, vigencia_hasta: d.vigencia_hasta, prima_neta: d.prima_neta, prima_total: d.prima_total,
      pdf_path: ruta, revision: dudosa || historial ? "pendiente" : "ok", origen: emp ? "manual" : "caratula", datos: d };
    // La póliza ya estaba (importada de la base): se le pega el PDF y no se crea otra.
    const { data: ya } = await db.from("poliza").select("id").eq("numero", fila.numero).eq("vigencia_desde", fila.vigencia_desde).limit(1).maybeSingle();
    if (ya) {
      await db.from("poliza").update({ pdf_path: ruta }).eq("id", ya.id);
      await db.from("caratula").update({ estado: "poliza", pdf_path: ruta, datos: d, poliza_id: ya.id }).eq("id", c.id);
      await guardarAsegurados(bytes, ruta, ya.id, d);
      return json({ ok: true, poliza: true, existente: true });
    }
    const { data: pol, error: e2 } = await db.from("poliza").upsert(fila, { onConflict: "aseguradora,numero,anexo", ignoreDuplicates: true }).select("id").maybeSingle();
    if (e2) throw e2;
    await db.from("caratula").update({ estado: "poliza", pdf_path: ruta, datos: d, poliza_id: pol?.id ?? null }).eq("id", c.id);
    if (pol) { await alCrm(d, pol.id, historial); await guardarAsegurados(bytes, ruta, pol.id, d); }
    return json({ ok: true, poliza: true, revisar: !!dudosa, datos: { aseguradora: fila.aseguradora, ramo: fila.ramo, numero: fila.numero, tomador: d.tomador, vigencia_hasta: d.vigencia_hasta, prima_neta: d.prima_neta } });
  } catch (e) {
    console.error(`caratula ${c.id}: ${e}`);
    if (/credit balance|IA saturada/i.test(String(e))) { // Sin crédito o con los modelos saturados no es culpa del PDF: vuelve a la cola.
      await db.from("caratula").update({ estado: "en_cola", pdf_path: ruta, error: null }).eq("id", c.id);
      return json({ ok: false, error: "sin_credito" }, 503);
    }
    if (new TextDecoder("latin1").decode(bytes).includes("/Encrypt")) { // PDF con clave: queda guardado hasta tener la clave
      await db.from("caratula").update({ estado: "con_clave", pdf_path: ruta }).eq("id", c.id);
      return json({ ok: true, omitido: "con clave" });
    }
    await db.from("caratula").update({ estado: "error", pdf_path: ruta, error: String(e).slice(0, 300) }).eq("id", c.id);
    return json({ ok: false, error: "lectura" }, 500); // la Logic App reintenta; el hash evita duplicar
  }
}

const ORIGENES = ["https://veraseguros.com", "https://www.veraseguros.com", "http://localhost:4173"];
async function empleado(req: Request) {
  const jwt = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!jwt) return null;
  const { data } = await db.auth.getUser(jwt);
  const email = data?.user?.email?.toLowerCase();
  return email ? (await db.from("empleado").select("id,nombre").eq("email", email).eq("activo", true).maybeSingle()).data : null;
}

Deno.serve(async (req) => {
  const origin = req.headers.get("origin") ?? "";
  const cors: Record<string, string> = ORIGENES.includes(origin) ? { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "content-type, authorization, apikey, x-client-info" } : {};
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, "content-type": "application/json" } });
  if (req.method !== "POST") return new Response("ok");
  const { data: k } = await db.from("config_interna").select("v").eq("k", "caratulas_key").single();
  const emp = k?.v && req.headers.get("x-clave") === k.v ? null : await empleado(req);
  if (!(k?.v && req.headers.get("x-clave") === k.v) && !emp) return json({ ok: false }, 403);

  const b = await req.json().catch(() => ({}));
  if (!emp && b.accion === "ventana") return json(await ventana());
  if (!emp && b.accion === "avanza") { await avanza(b.vistos); return json({ ok: true }); }
  if (!emp && b.accion === "texto") { // Saca el texto de lo que está en cola para leerlo desde Claude Code, sin la API.
    const { data: filas } = await db.from("caratula").select("id,pdf_path").eq("estado", "en_cola").is("texto", null).limit(Math.min(Number(b.n) || 10, 20));
    const { data: clave } = await db.from("config_interna").select("v").eq("k", "pdf_clave").single();
    for (const f of filas ?? []) {
      const blob = (await db.storage.from("caratulas").download(f.pdf_path)).data;
      const t = blob ? await getDocumentProxy(new Uint8Array(await blob.arrayBuffer()), { password: clave!.v }).then((d) => extractText(d, { mergePages: true })).then((r) => String(r.text)).catch(() => "") : "";
      await db.from("caratula").update({ texto: t.replace(/\s+/g, " ").slice(0, 200000) }).eq("id", f.id);
    }
    return json({ ok: true, n: filas?.length ?? 0 });
  }
  if (!emp && b.accion === "cola") { // Aplica al CRM lo que ya está leído (datos en la fila). Con modelos abiertos también lee lo que quedó en cola sin leer:
    // cada minuto los que traen texto (3 por vuelta, lo más reciente primero) y, con escaneados:true (una vez por hora), los que solo son fotos.
    // Van aparte para que un escaneado que no se deja leer no le quite el turno a los demás.
    const nv = await conNvidia(), q = db.from("caratula").select("id,hash,de,nombre,asunto,recibido,creado,pdf_path,datos,texto").eq("estado", "en_cola");
    let { data: filas } = await (nv ? q.order("recibido", { ascending: false }).limit(15) : q.not("datos", "is", null).order("recibido").limit(Math.min(Number(b.n) || 10, 20)));
    if (nv) { const sinLeer = (filas ?? []).filter((f) => !f.datos && f.texto != null), conTexto = (f: any) => f.texto.trim().length >= 200; // texto null: todavía no se le ha sacado (lo hace la acción "texto")
      filas = b.escaneados ? sinLeer.filter((f) => !conTexto(f)).slice(0, 2) : [...(filas ?? []).filter((f) => f.datos), ...sinLeer.filter(conTexto)].slice(0, 3); }
    const estados = [];
    for (const f of filas ?? []) {
      const blob = (await db.storage.from("caratulas").download(f.pdf_path)).data;
      if (!blob) { estados.push(404); continue; }
      const viejo = Date.parse(f.recibido) < Date.parse(f.creado) - 2 * 864e5; // correo histórico: no cierra oportunidades
      estados.push((await procesar({ asunto: f.asunto, datos: f.datos, de: f.de, nombre: f.nombre }, "", new Uint8Array(await blob.arrayBuffer()), f.hash, f.pdf_path, f, null, viejo, json)).status);
    }
    return json({ ok: true, estados });
  }
  const pdf = txt(b.contenido, 20_000_000).replace(/\s/g, "");
  if (!emp && pdf.startsWith("UEsDB")) return await zip(b, pdf, json).catch((e) => { console.error(`zip ${b.nombre}: ${e}`); return json({ ok: true, omitido: "zip dañado" }); }); // "PK" en base64
  if (!pdf.startsWith("JVBER")) return json({ ok: true, omitido: "no es PDF" }); // "%PDF" en base64
  const bytes = Uint8Array.from(atob(pdf), (c) => c.charCodeAt(0));
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), (x) => x.toString(16).padStart(2, "0")).join("");

  const historial = !emp && b.historial === true;
  if (historial) { // El correo viejo trae miles de PDF, y Claude cobra por cada lectura.
    // ponytail: filtro por palabras en asunto y archivo; un PDF de póliza con nombre genérico se pierde. Subir póliza en el CRM lo cubre.
    if (!INTERESA.test(`${b.asunto} ${b.nombre}`)) return json({ ok: true, omitido: "no parece póliza ni comisiones" });
    const { count: yaEsta } = await db.from("poliza").select("id", { count: "exact", head: true }).eq("pdf_path", `df/${hash}.pdf`);
    if (yaEsta) return json({ ok: true, omitido: "repetido" });
  }

  let { data: c, error } = await db.from("caratula").insert({ hash, mensaje: txt(b.mensaje), de: txt(b.de), asunto: txt(b.asunto),
    recibido: Date.parse(b.recibido) ? b.recibido : new Date().toISOString(), nombre: txt(b.nombre), ...(emp ? { de: `CRM · ${emp.nombre}` } : {}) }).select("id").single();
  if (error) { // hash único: ya llegó antes. Solo se vuelve a leer si la vez anterior falló.
    const { data: antes } = await db.from("caratula").select("id,estado").eq("hash", hash).single();
    if (antes?.estado !== "error") return json({ ok: true, omitido: "repetido" }); // ya está en el CRM
    c = antes;
  }

  const ruta = `${new Date().toISOString().slice(0, 7)}/${hash}.pdf`;
  await db.storage.from("caratulas").upload(ruta, bytes, { contentType: "application/pdf", upsert: true });
  // Modo sin API: el PDF queda guardado en cola y se lee después, sin gastar crédito.
  const { data: cola } = await db.from("config_interna").select("v").eq("k", "solo_guardar").maybeSingle();
  if (!emp && cola?.v === "1") {
    await db.from("caratula").update({ estado: "en_cola", pdf_path: ruta, error: null }).eq("id", c.id);
    return json({ ok: true, en_cola: true });
  }
  return await procesar(b, pdf, bytes, hash, ruta, c, emp, historial, json);
});
