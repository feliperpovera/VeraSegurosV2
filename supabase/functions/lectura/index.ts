// Gran lectura: Claude lee el texto de los documentos de póliza (el PDF se queda en OneDrive o en el correo; aquí solo llega el texto).
// El Mac (cabecera x-t = config_interna.lectura_token): {textos:[{ruta,hash,tipo,periodo,tamano,modificado,texto,error}]} guarda el texto que sacó de cada PDF (tools: datos/lectura-cola/gran_lectura.py);
// {indice:[{carpeta,ruta,nombre,producto,tipo,anio,mes,ext,tamano,modificado}], vuelta, fin} manda por tandas el listado completo de archivos (indexar_onedrive.py) y con fin:true la base lo compara con documento_cliente.
// Tareas (cabecera x-tarea = config_interna.tareas_token, JSON): {accion:"enviar", modelo, desde, hasta, n, relectura, clave} arma un lote (clave: true solo documentos de póliza, false solo los demás) (Batch API, mitad de precio) sin pasar de config_interna.lectura_tope;
// {accion:"recoger"} guarda lo leído de los lotes que ya terminaron; {accion:"clausulados", n} arma el lote de fichas de clausulados; {accion:"correos"} el de fichas de correos enviados y {accion:"saber"} saca de ellas las respuestas tipo; {accion:"estado"} cuenta cómo va; {accion:"probar", modelo, n, salto} mide costo y acierto contra carátulas ya leídas, sin guardar nada.
// {accion:"nube"} busca en OneDrive (SharePoint) los archivos nuevos y saca el texto de las pólizas que falten, sin el Mac: usa el flujo de Azure verabot-archivos (config_interna.lectura_nube, solo lectura).
// Cada PDF se procesa en una llamada aparte ({accion:"nube_doc"}) porque sacar el texto gasta procesador; los escaneados los lee Claude directamente del PDF. {accion:"nube", barrido:true} repasa de noche la biblioteca completa
// para ver qué se movió o se borró, y {accion:"nube", dificiles:true} reintenta los escaneados y con clave. Después del cierre del crédito inicial el gasto se limita por mes (función lectura_cupo, config_interna.lectura_tope_mes).
// Quién lee: el conector de IA (_shared/ia.ts). Con config_interna.ia_proveedor = "nvidia" leen modelos abiertos, sin lotes: {accion:"enviar"} lee en directo unos pocos documentos por vuelta
// y {accion:"probar", modelo:"proveedor/modelo"} mide cualquier modelo de NVIDIA contra carátulas ya leídas. Secretos: NVIDIA_API_KEY o ANTHROPIC_API_KEY.
import { createClient } from "jsr:@supabase/supabase-js@2";
import Anthropic from "npm:@anthropic-ai/sdk@1.25.0";
import { getResolvedPDFJS } from "npm:unpdf@0.12.1";
import { decodeBase64 } from "jsr:@std/encoding@1/base64";
import { conNvidia, ia, imagenesConClaude, plan } from "../_shared/ia.ts";
import { ESQUEMA, ESQUEMA_CLAUSULADO, ESQUEMA_CORREO, ESQUEMA_SABER, INSTRUCCION, INSTRUCCION_CLAUSULADO, INSTRUCCION_CORREO, INSTRUCCION_SABER, mensaje, TEMAS } from "./esquema.ts";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
export const PRECIO: Record<string, { entra: number; sale: number }> = { "claude-haiku-5-5": { entra: 0.1, sale: 0.5 }, "claude-sonnet-5-6": { entra: 2, sale: 10 } }; // USD por millón de tokens; en lote (Batch API) es la mitad
const COSTO: Record<string, number> = { "claude-haiku-5-5": 0.0005, "claude-sonnet-5-6": 0.0123 }; // USD por documento en lote, medido el 2026-12-23 con 60 y 24 carátulas reales
const conf = async (k: string) => (await db.from("config_interna").select("v").eq("k", k).maybeSingle()).data?.v ?? "";
const dig = (v: unknown) => String(v ?? "").replace(/\D/g, "").replace(/^0+/, "");
const llano = (v: unknown) => String(v ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/seguros|generales|de vida|del|de|s\.?a\.?/g, "").replace(/[^a-z0-9]/g, "");
const cerca = (a: unknown, b: unknown) => { const x = Number(a) || 0, y = Number(b) || 0; return Math.abs(x - y) <= Math.max(5, 0.01 * Math.max(x, y)); };

// OneDrive desde el servidor. El flujo verabot-archivos recibe {uri} (consulta a la API de SharePoint, siempre GET) o {archivo} (contenido de un archivo) y responde 502 con el detalle si SharePoint falla.
const BIBLIOTECA = "/sites/VeraSeguros/Documentos compartidos", CLIENTES = `${BIBLIOTECA}/_Comercial/Clientes/`;
// Misma clasificación por nombre que indexar_onedrive.py (gana el primero que coincide)
const TIPOS: [string, RegExp][] = [["Carátula", /car[aá]tula|caratula/i], ["Recibo", /recibo/i], ["Renovación", /renovaci/i], ["Cotización", /cotizaci/i], ["Certificado", /certificad/i], ["Reclamación", /reclamaci|siniestro/i],
  ["Identificación", /c[eé]dula|identificaci|pasaporte/i], ["Póliza", /p[oó]liza/i], ["Contrato", /contrato/i], ["Endoso", /endoso/i], ["Formato", /formato|formulario/i], ["Factura", /factura/i], ["Sarlaft", /sarlaft/i], ["RUT", /\brut\b/i], ["Carta", /carta/i]];
const CLAVES = ["901039892", "9010398920", "39892"]; // NIT de Vera, NIT con dígito y SURA; después van las cédulas del cliente
const guardarConf = (k: string, v: string) => db.from("config_interna").upsert({ k, v });

// Un elemento de la biblioteca → fila de documento_cliente (o null si es carpeta o está fuera de las carpetas de clientes)
export function fila(x: any) {
  const ref = String(x?.FileRef ?? "").normalize("NFC");
  if (Number(x?.FSObjType) !== 0 || !ref.startsWith(CLIENTES)) return null;
  const ruta = ref.slice(CLIENTES.length), seg = ruta.split("/"), nombre = seg[seg.length - 1];
  if (!nombre || nombre.startsWith(".") || nombre.startsWith("~$") || nombre.toLowerCase() === "icon\r") return null;
  const m = nombre.match(/^(\d{4})[-_ ]?(\d{2})/), a = m ? +m[1] : 0, me = m ? +m[2] : 0, ok = a >= 2000 && a <= 2030 && me >= 1 && me <= 12;
  return { carpeta: seg[0], ruta, nombre, producto: seg.length > 2 ? seg[1] : null, tipo: TIPOS.find(([, rx]) => rx.test(nombre))?.[0] ?? "Otro", anio: ok ? a : null, mes: ok ? me : null,
    ext: nombre.includes(".") ? nombre.split(".").pop()!.toLowerCase() : null, tamano: x.File?.Length != null ? Number(x.File.Length) : null, modificado: x.Modified ?? null };
}
async function sp(cuerpo: { uri?: string; archivo?: string }) {
  const url = await conf("lectura_nube"); if (!url) throw new Error("Falta conectar OneDrive (flujo verabot-archivos)");
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(cuerpo), signal: AbortSignal.timeout(100_000) });
  if (r.ok) return { estado: 200, r };
  const t = await r.text(); let dentro = r.status; try { dentro = Number(JSON.parse(t).statusCode) || r.status; } catch { /* no vino como JSON */ }
  return { estado: dentro, motivo: (t.match(/"message":\s*"([^"]{0,220})/)?.[1] ?? t.slice(0, 160)).replace(/sig=[\w%-]+/g, "") };
}
// Elementos con número mayor que `desde`, en orden. El número tiene índice en SharePoint: así no choca con el límite de 5.000 de las listas grandes.
async function listar(desde: number, top: number, orden = "asc"): Promise<any[]> {
  const q = (extra: string) => `_api/web/GetList('${encodeURI(BIBLIOTECA)}')/items?$select=Id,FileRef,FSObjType,Modified${extra}&$filter=Id%20gt%20${desde}&$orderby=Id%20${orden}&$top=${top}`;
  let x = await sp({ uri: q(",File/Length&$expand=File") });
  if (x.estado === 400) x = await sp({ uri: q("") }); // sin el tamaño, por si la biblioteca no lo entrega junto con las carpetas
  if (!x.r) throw new Error(`OneDrive ${x.estado}: ${x.motivo}`);
  const j = await x.r.json(); return j.value ?? j.d?.results ?? [];
}
async function bajar(ruta: string): Promise<{ estado: number; bytes?: Uint8Array; motivo?: string }> {
  let x = await sp({ archivo: `/Documentos compartidos/_Comercial/Clientes/${ruta}` });
  if (!x.r && x.estado !== 404) x = await sp({ uri: `_api/web/GetFileByServerRelativePath(decodedurl='${encodeURIComponent(CLIENTES + ruta).replace(/'/g, "''")}')/$value` });
  if (!x.r) return { estado: x.estado, motivo: x.motivo };
  if ((x.r.headers.get("content-type") ?? "").includes("json")) { // el flujo puede entregar el archivo envuelto en base64
    const j = await x.r.json(); if (!j?.$content) return { estado: 502, motivo: "respuesta sin contenido" };
    return { estado: 200, bytes: decodeBase64(j.$content) };
  }
  return { estado: 200, bytes: new Uint8Array(await x.r.arrayBuffer()) };
}
// Texto de las primeras 8 páginas (igual que el lector del Mac y que la función caratulas). Con clave prueba las de siempre y las cédulas del cliente
// en una sola apertura del PDF: abrirlo una vez por clave agotaba el procesador de la función con archivos grandes.
async function sacarTexto(bytes: Uint8Array, claves: string[]): Promise<{ texto?: string; paginas?: number; cifrado?: boolean; error?: string }> {
  const { getDocument } = await getResolvedPDFJS(); let i = 0, cifrado = false, doc: any;
  const tarea: any = getDocument({ data: bytes.slice(), isEvalSupported: false, useSystemFonts: true }); // pdf.js se queda con la copia que recibe
  tarea.onPassword = (dar: (c: string) => void) => { cifrado = true; if (i >= claves.length) throw new Error("clave"); dar(claves[i++]); };
  try { doc = await tarea.promise; } catch { return { error: cifrado ? "clave" : "pdf dañado" }; }
  const partes: string[] = [];
  for (let n = 1; n <= Math.min(doc.numPages, 8); n++) { const c = await (await doc.getPage(n)).getTextContent(); partes.push(c.items.map((x: any) => (x.str ?? "") + (x.hasEOL ? "\n" : "")).join("")); }
  return { texto: partes.join("\n\n").replace(/[ \t]+/g, " ").replace(/ ?\n ?/g, "\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, 60000), paginas: doc.numPages, cifrado };
}
// Barrido completo de la biblioteca, por partes: documento_indexar agrega lo nuevo, marca lo que ya no está y no toca nada si el listado llega corto.
// Con ensayo solo deja el listado en documento_indice (para compararlo con el índice antes de confiar en él): no agrega ni marca nada.
async function barrer(ensayo: boolean) {
  const hoy = new Date(Date.now() - 5 * 36e5).toISOString().slice(0, 10), K = ensayo ? "lectura_barrido_ensayo" : "lectura_barrido"; // día en Bogotá
  let e: any = {}; try { e = JSON.parse((await conf(K)) || "{}"); } catch { /* estado dañado: empieza de nuevo */ }
  if (e.hecho === hoy) return { barrido: "ya se hizo hoy", resultado: e.resultado };
  if (!e.vuelta || e.dia !== hoy) e = { vuelta: `${ensayo ? "ensayo" : "nube"}-${hoy}`, dia: hoy, id: 0, n: 0 };
  for (let i = 0; i < 2; i++) { // cada página de 5.000 tarda unos 45 s en SharePoint: dos por llamada caben holgadas en el tiempo de la función
    const xs = await listar(e.id, 5000), filas = xs.map(fila).filter(Boolean);
    for (let j = 0; j < filas.length; j += 2500) { const { data, error } = await db.rpc("documento_indexar", { filas: filas.slice(j, j + 2500), p_vuelta: e.vuelta, p_fin: false }); if (error) throw error; if (data?.error) throw new Error(data.error); }
    if (xs.length) e.id = Math.max(...xs.map((x: any) => Number(x.Id ?? x.ID) || 0)); e.n += filas.length;
    if (xs.length < 5000) {
      let data: any = { ensayo: true, vuelta: e.vuelta, en_clientes: e.n };
      if (!ensayo) { const x = await db.rpc("documento_indexar", { filas: [], p_vuelta: e.vuelta, p_fin: true }); if (x.error) throw x.error; data = x.data; }
      await guardarConf(K, JSON.stringify({ hecho: hoy, cuando: new Date().toISOString(), resultado: data })); return { barrido: "terminado", ...data };
    }
    await guardarConf(K, JSON.stringify(e));
  }
  return { barrido: "sigue", van: e.n };
}
const cupoIA = async () => { const { data, error } = await db.rpc("lectura_cupo"); if (error) throw error; return data as { cupo: number; gastado: number; tope: number; regla: string }; };
// Un PDF ya descargado: saca el texto y lo deja para el lector; si es escaneado, Claude lo lee directamente. Con ensayo no escribe en lectura_doc (solo anota el costo).
async function leerPdf(base: { ruta: string; tipo: unknown; periodo: unknown }, bytes: Uint8Array, modificado: unknown, cedulas: string[], ensayo = false) {
  const ruta = base.ruta, cargar = async (f: Record<string, unknown>) => { if (ensayo) return; const { error } = await db.rpc("lectura_cargar", { filas: [{ ...base, ...f }] }); if (error) throw error; };
  await cargar({ error: "no se pudo leer en el servidor" }); // si la función se cae con este PDF, queda a la vista como no leído en vez de reintentarse sin fin
  if (bytes.length > 30e6) { await cargar({ tamano: bytes.length, modificado, error: "pesa más de 30 MB" }); return { ruta, estado: "muy grande" }; }
  const meta = { hash: Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), (x) => x.toString(16).padStart(2, "0")).join(""), tamano: bytes.length, modificado };
  const t = await sacarTexto(bytes, [...CLAVES, ...cedulas].slice(0, 28)), ver = ensayo ? { paginas: t.paginas, cifrado: t.cifrado, letras: t.texto?.length, inicio: t.texto?.slice(0, 240) } : {};
  if (t.error) { await cargar({ ...meta, error: t.error }); return { ruta, estado: t.error }; }
  if (t.texto!.length >= 200) { await cargar({ ...meta, texto: t.texto }); return { ruta, estado: "texto", ...ver }; }
  // Escaneado: la IA lo lee directamente (antes era OCR en el Mac). Solo documentos cortos y, con Claude, con cupo, para no gastar de más.
  const pago = await imagenesConClaude(), modelo = String(base.periodo ?? "") >= ((await conf("lectura_precisa_desde")) || "999999") ? "claude-sonnet-5-6" : "claude-haiku-5-5";
  if (t.cifrado || t.paginas! > 12 || bytes.length > 8e6 || (pago && (await cupoIA()).cupo < 0.5)) { await cargar({ ...meta, texto: t.texto }); return { ruta, estado: "imagen", ...ver }; }
  try {
    const r = await leer(modelo, `<archivo>${ruta}</archivo>\nEl documento está escaneado: léelo de las imágenes de sus páginas.`, bytes), usd = +r.usd.toFixed(4);
    const { error } = ensayo ? await db.from("lectura_lote").insert({ id: `ensayo:${crypto.randomUUID()}`, modelo: r.modelo, docs: 1, estimado: usd, usd, estado: "terminado", terminado: new Date().toISOString() })
      : await db.rpc("lectura_directa", { f: { ...base, ...meta, texto: "(Escaneado: Claude leyó el PDF directamente.)", modelo: r.modelo, datos: r.d, entra: r.entra, sale: r.sale, usd, error: r.d ? null : `se detuvo: ${r.fin}` } });
    if (error) throw error;
    return { ruta, estado: r.d ? "leido" : "imagen", usd, ...(ensayo ? { ...ver, modelo: r.modelo, entra: r.entra, sale: r.sale, fin: r.fin, datos: r.d } : {}) };
  } catch (e) { console.error("leerPdf", e); await cargar({ ...meta, texto: t.texto }); return { ruta, estado: "imagen", ...(ensayo ? { falla: String((e as any)?.message ?? e).slice(0, 200) } : {}) }; }
}

// Una lectura. modelo: uno de Claude (rige cuando el proveedor es Anthropic) o "proveedor/modelo" para obligar uno de NVIDIA. pdf: documento escaneado.
async function leer(modelo: string, user: string, pdf?: Uint8Array, espera = 100_000) {
  const r = await ia(pdf ? "vision" : "lectura", { modelo, claude: modelo, esfuerzo: "low", max: 8000, espera, system: INSTRUCCION, esquema: ESQUEMA, user, pdf });
  return { ...r, d: r.fin === "ok" ? r.d : null }; // respuesta que no cumple el esquema: se cuenta como fallida
}
// Con modelos abiertos no hay lotes: cada vuelta aparta unos pocos documentos, los lee en directo y deja el resto en la fila para la siguiente.
async function enviarAbierto(b: any) {
  const t0 = Date.now(), marca = `nvidia:${t0}:${crypto.randomUUID()}`, modelo = (await plan()).modelos.lectura[0];
  // Lo que una vuelta anterior apartó y no alcanzó a leer (la función se cortó) vuelve a la fila.
  await db.from("lectura_doc").update({ estado: "texto", lote: null, modelo: null }).eq("estado", "enviado").like("lote", "nvidia:%").lt("lote", `nvidia:${t0 - 300_000}`);
  const { data: xs, error } = await db.rpc("lectura_tomar", { p_n: Math.min(Number(b.n) || 12, 12), p_desde: String(b.desde ?? "000000"), p_hasta: String(b.hasta ?? "999999"), p_marca: marca, p_modelo: modelo, p_relectura: !!b.relectura, p_clave: typeof b.clave === "boolean" ? b.clave : null });
  if (error) throw error;
  if (!xs?.length) return { docs: 0 };
  const filas: any[] = []; let i = 0, saturada = "";
  try {
    await Promise.all(Array.from({ length: 4 }, async () => { while (i < xs.length && !saturada && Date.now() - t0 < 85_000) { const x = xs[i++];
      try { const r = await leer("", mensaje(x.ruta, x.texto), undefined, Math.max(10_000, 110_000 - (Date.now() - t0))); filas.push({ clave: x.clave, datos: r.d, entra: r.entra, sale: r.sale, error: r.d ? null : r.fin === "corte" ? "se detuvo: corte" : "no cumple el formato", modelo: r.modelo }); }
      catch (e) { saturada = String((e as Error).message ?? e).slice(0, 200); } } })); // ningún modelo respondió: se deja de insistir en esta vuelta
    if (filas.length) {
      await db.from("lectura_lote").insert({ id: marca, modelo, docs: filas.length, estimado: 0, usd: 0, estado: "terminado", clase: "documento" });
      const { error: e1 } = await db.rpc("lectura_guardar", { p_lote: marca, filas }); if (e1) throw e1;
      for (const m of new Set(filas.map((f) => f.modelo))) if (m !== modelo) await db.from("lectura_doc").update({ modelo: m }).eq("lote", marca).in("clave", filas.filter((f) => f.modelo === m).map((f) => f.clave)); // lo leyó el modelo de respaldo
      const { error: e2 } = await db.rpc("lectura_cerrar", { p_lote: marca, p_usd: 0, p_cuenta: { succeeded: filas.filter((f) => !f.error).length, errored: filas.filter((f) => f.error).length } }); if (e2) throw e2;
    }
  } finally { await db.from("lectura_doc").update({ estado: "texto", lote: null, modelo: null }).eq("lote", marca).eq("estado", "enviado"); } // lo que no se alcanzó a leer vuelve a la fila
  return { docs: xs.length, leidos: filas.filter((f) => !f.error).length, fallidos: filas.filter((f) => f.error).length, devueltos: xs.length - filas.length, ...(saturada ? { saturada } : {}), ms: Date.now() - t0 };
}

Deno.serve(async (req) => {
  const res = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });
  const local = req.headers.get("x-t"), pdf = local && req.headers.get("content-type") === "application/pdf" ? new Uint8Array(await req.arrayBuffer()) : null, b = pdf ? {} : await req.json().catch(() => ({}));
  if (local) { // el Mac sube textos
    const t = await conf("lectura_token"); if (!t || local !== t) return res({ error: "Sin acceso" }, 403);
    if (b.clausulados) { // catálogo de clausulados: lo arma una investigación y lo sube el Mac
      const filas = (b.clausulados as any[]).filter((x) => x.aseguradora && x.titulo).map((x) => ({ aseguradora: String(x.aseguradora).slice(0, 80), ramo: x.ramo ?? null, producto: x.producto ?? null, titulo: String(x.titulo).slice(0, 300),
        pagina: x.pagina ?? null, pdf: x.pdf ?? null, codigo: x.codigo ?? null, fecha: x.fecha ?? null, verificado: !!x.verificado, nota: x.nota ?? null }));
      const { error, count } = await db.from("clausulado").upsert(filas, { onConflict: "aseguradora,titulo", count: "exact" });
      return error ? res({ error: error.message }, 500) : res({ cargados: count });
    }
    if (b.clausulo_textos) { // texto de cada clausulado, sacado en el Mac del PDF descargado
      let n = 0;
      for (const x of (b.clausulo_textos as any[]).slice(0, 40)) { const t = String(x.texto ?? ""), ok = t.length >= 2000;
        const { error, count } = await db.from("clausulado").update({ archivo: x.archivo ?? null, texto: ok ? t.slice(0, 400000) : null, estado: ok ? "texto" : "error", error: ok ? null : String(x.error ?? "sin texto").slice(0, 120) }, { count: "exact" })
          .eq("aseguradora", x.aseguradora).eq("titulo", x.titulo).in("estado", ["catalogo", "error", "texto"]);
        if (!error) n += count ?? 0; }
      return res({ cargados: n });
    }
    if (b.nube_url) { // dirección del flujo verabot-archivos: la manda un programa local leyéndola de Azure, sin mostrarla
      const u = String(b.nube_url); if (!/^https:\/\/[a-z0-9.-]+\.logic\.azure\.com(:443)?\/workflows\//.test(u)) return res({ error: "Dirección no válida" }, 400);
      const { error } = await guardarConf("lectura_nube", u); return error ? res({ error: error.message }, 500) : res({ ok: true });
    }
    if (pdf) { // ensayo con un PDF que manda el Mac: mismo camino de un archivo de OneDrive, sin escribir en lectura_doc
      return res(await leerPdf({ ruta: decodeURIComponent(req.headers.get("x-ruta") ?? "ensayo.pdf"), tipo: null, periodo: req.headers.get("x-periodo") }, pdf, null, (req.headers.get("x-claves") ?? "").split(",").filter(Boolean), true));
    }
    if (b.indice) { // listado completo de las carpetas de clientes (solo nombres, tamaños y fechas): la base agrega lo nuevo y marca lo que ya no está en esa ruta
      if (!b.vuelta) return res({ error: "Falta la vuelta" }, 400);
      const { data, error } = await db.rpc("documento_indexar", { filas: (b.indice as unknown[]).slice(0, 3000), p_vuelta: String(b.vuelta).slice(0, 40), p_fin: !!b.fin });
      return error ? res({ error: error.message }, 500) : res(data);
    }
    if (b.dificiles) { const { data, error } = await db.rpc("lectura_dificiles"); return error ? res({ error: error.message }, 500) : res(data); } // escaneados y con clave, para el OCR local
    const { data, error } = await db.rpc("lectura_cargar", { filas: (b.textos ?? []).slice(0, 200) });
    return error ? res({ error: error.message }, 500) : res({ cargados: data });
  }
  const token = await conf("tareas_token");
  if (!token || req.headers.get("x-tarea") !== token) return res({ error: "Sin acceso" }, 403);
  try {
    if (b.accion === "estado") {
      const [{ data: ds }, { data: ls }] = await Promise.all([db.from("lectura_doc").select("estado,modelo").limit(50000), db.from("lectura_lote").select("id,modelo,docs,estimado,usd,estado,cuenta,creado,terminado").order("creado")]);
      const cuenta: Record<string, number> = {}; for (const d of ds ?? []) { const k = d.estado + (d.modelo ? ` ${d.modelo}` : ""); cuenta[k] = (cuenta[k] ?? 0) + 1; }
      return res({ documentos: cuenta, lotes: ls, gastado: +(ls ?? []).reduce((a, l) => a + Number(l.usd ?? l.estimado), 0).toFixed(2), tope: Number(await conf("lectura_tope")) || 0 });
    }
    if (b.accion === "enviar") {
      if (await conNvidia()) return res(await enviarAbierto(b));
      const modelo = COSTO[b.modelo] ? String(b.modelo) : null; if (!modelo) return res({ error: "Modelo desconocido" }, 400);
      const { tope, gastado } = await cupoIA();
      // El tope se revisa antes de apartar nada: el lote se achica a lo que cabe, y si no cabe ni un documento no sale.
      const n = Math.min(Number(b.n) || 500, 800, Math.floor((tope - gastado) / (COSTO[modelo] * 1.15)));
      if (n < 1) return res({ error: `Tope: van ${Number(gastado).toFixed(2)} de ${tope} USD` }, 409);
      const marca = `pendiente:${crypto.randomUUID()}`, { data: xs, error } = await db.rpc("lectura_tomar", { p_n: n, p_desde: String(b.desde ?? "000000"), p_hasta: String(b.hasta ?? "999999"), p_marca: marca, p_modelo: modelo, p_relectura: !!b.relectura, p_clave: typeof b.clave === "boolean" ? b.clave : null });
      if (error) throw error;
      if (!xs?.length) return res({ docs: 0 });
      try {
        const lote = await new Anthropic({ timeout: 120_000, maxRetries: 1 }).messages.batches.create({ requests: xs.map((x: any) => ({ custom_id: x.clave,
          params: { model: modelo, max_tokens: 8000, system: INSTRUCCION, output_config: { effort: "low", format: { type: "json_schema", schema: ESQUEMA } }, messages: [{ role: "user", content: mensaje(x.ruta, x.texto) }] } })) } as any);
        const estimado = +(xs.length * COSTO[modelo] * 1.15).toFixed(2);
        await db.from("lectura_lote").insert({ id: lote.id, modelo, docs: xs.length, estimado });
        await db.from("lectura_doc").update({ lote: lote.id }).eq("lote", marca);
        return res({ lote: lote.id, docs: xs.length, estimado, gastado: +(gastado + estimado).toFixed(2), tope });
      } catch (e) { // el lote no se creó: los documentos vuelven a la fila
        await db.from("lectura_doc").update({ estado: "texto", lote: null, modelo: null }).eq("lote", marca);
        throw e;
      }
    }
    if (b.accion === "clausulados") { // ficha de cada clausulado con el modelo fuerte, en lote
      const modelo = "claude-sonnet-5-6", n = Math.min(Number(b.n) || 100, 150), { tope, gastado } = await cupoIA();
      const { data: xs, error } = await db.from("clausulado").select("id,aseguradora,ramo,titulo,texto").eq("estado", "texto").order("id").limit(n); if (error) throw error;
      if (!xs?.length) return res({ docs: 0 });
      // En lote, Sonnet cuesta US$ 1 por millón de tokens de entrada y US$ 5 de salida; un token son unos 3 caracteres.
      // El primer lote costó 16 % más que este cálculo con margen de 1,2 (5,82 contra 5,02): el margen sube a 1,5 para que el tope no se pase.
      const estimado = +((xs.reduce((a, x) => a + Math.min(x.texto.length, 240000) / 3, 0) + xs.length * 4000 * 5) / 1e6 * 1.5).toFixed(2);
      if (gastado + estimado > tope) return res({ error: `Tope: van ${Number(gastado).toFixed(2)} de ${tope} USD y estos clausulados costarían ${estimado}` }, 409);
      const marca = `pendiente:${crypto.randomUUID()}`; await db.from("clausulado").update({ estado: "enviado", lote: marca }).in("id", xs.map((x) => x.id));
      try {
        const lote = await new Anthropic({ timeout: 120_000, maxRetries: 1 }).messages.batches.create({ requests: xs.map((x) => ({ custom_id: `c${x.id}`,
          params: { model: modelo, max_tokens: 12000, system: INSTRUCCION_CLAUSULADO, output_config: { effort: "medium", format: { type: "json_schema", schema: ESQUEMA_CLAUSULADO } },
            messages: [{ role: "user", content: `<clausulado aseguradora="${String(x.aseguradora).replace(/["<>]/g, " ")}" ramo="${String(x.ramo ?? "").replace(/["<>]/g, " ")}" titulo="${String(x.titulo).replace(/["<>]/g, " ")}">\n${x.texto.slice(0, 240000)}\n</clausulado>` }] } })) } as any);
        await db.from("lectura_lote").insert({ id: lote.id, modelo, docs: xs.length, estimado, clase: "clausulado" });
        await db.from("clausulado").update({ lote: lote.id }).eq("lote", marca);
        return res({ lote: lote.id, docs: xs.length, estimado, gastado: +(gastado + estimado).toFixed(2), tope });
      } catch (e) { await db.from("clausulado").update({ estado: "texto", lote: null }).eq("lote", marca); throw e; }
    }
    if (b.accion === "correos") { // ficha de cada correo enviado, con el modelo económico, en lote
      const modelo = "claude-haiku-5-5", n = Math.min(Number(b.n) || 1000, 1500), { tope, gastado } = await cupoIA();
      const { data: xs, error } = await db.from("correo_ejemplo").select("id,asunto,texto").eq("estado", "texto").order("id").limit(n); if (error) throw error;
      if (!xs?.length) return res({ docs: 0 });
      const estimado = +(xs.length * COSTO[modelo] * 1.15).toFixed(2);
      if (gastado + estimado > tope) return res({ error: `Tope: van ${Number(gastado).toFixed(2)} de ${tope} USD` }, 409);
      const marca = `pendiente:${crypto.randomUUID()}`; for (let i = 0; i < xs.length; i += 300) await db.from("correo_ejemplo").update({ estado: "enviado", lote: marca }).in("id", xs.slice(i, i + 300).map((x) => x.id));
      try {
        const lote = await new Anthropic({ timeout: 120_000, maxRetries: 1 }).messages.batches.create({ requests: xs.map((x) => ({ custom_id: `e${x.id}`,
          params: { model: modelo, max_tokens: 6000, system: INSTRUCCION_CORREO, output_config: { effort: "low", format: { type: "json_schema", schema: ESQUEMA_CORREO } }, messages: [{ role: "user", content: `<correo>\nAsunto: ${x.asunto ?? ""}\n${x.texto}\n</correo>` }] } })) } as any);
        await db.from("lectura_lote").insert({ id: lote.id, modelo, docs: xs.length, estimado, clase: "correo" });
        await db.from("correo_ejemplo").update({ lote: lote.id }).eq("lote", marca);
        return res({ lote: lote.id, docs: xs.length, estimado });
      } catch (e) { await db.from("correo_ejemplo").update({ estado: "texto", lote: null }).eq("lote", marca); throw e; }
    }
    if (b.accion === "saber") { // respuestas tipo por tema, a partir de las fichas de los correos. Queda como propuesta: el equipo la aprueba en el CRM.
      const { count: faltan } = await db.from("correo_ejemplo").select("id", { count: "exact", head: true }).in("estado", ["texto", "enviado"]); if (faltan) return res({ espera: faltan });
      const { data: hechos } = await db.from("agente_saber").select("tema,destinatario").eq("fuente", "correo"), ya = new Set((hechos ?? []).map((h) => `${h.tema}|${h.destinatario}`));
      const pendientes = TEMAS.flatMap((t) => ["cliente", "aseguradora"].map((d) => [t, d])).filter(([t, d]) => t !== "otro" && !ya.has(`${t}|${d}`)).slice(0, Number(b.max) || 5);
      if (!pendientes.length) return res({ listo: true });
      // Cada tema puede costar hasta US$ 0,25 (60 fichas de entrada y hasta 12.000 tokens de salida, sin descuento de lote): también respeta el tope.
      const { tope, gastado } = await cupoIA();
      if (gastado + pendientes.length * 0.25 > tope) return res({ error: `Tope: van ${Number(gastado).toFixed(2)} de ${tope} USD` }, 409);
      const claude = new Anthropic({ timeout: 120_000, maxRetries: 1 }), p = PRECIO["claude-sonnet-5-6"]; let usd = 0;
      const sal = await Promise.all(pendientes.map(async ([tema, destinatario]) => { try {
        const { data: fs } = await db.from("correo_ejemplo").select("ficha").eq("estado", "leido").eq("ficha->>tema", tema).eq("ficha->>destinatario", destinatario).eq("ficha->>util", "true").order("enviado", { ascending: false }).limit(60);
        // Con menos de 3 ejemplos no hay nada que generalizar: queda una marca para no volver a intentarlo.
        if ((fs ?? []).length < 3) { await db.from("agente_saber").insert({ tema, destinatario, pregunta: "(sin ejemplos suficientes)", plantilla: "", estado: "descartada", ejemplos: (fs ?? []).length }); return { tema, destinatario, respuestas: 0 }; }
        const r: any = await claude.messages.create({ model: "claude-sonnet-5-6", max_tokens: 12000, system: INSTRUCCION_SABER, output_config: { effort: "medium", format: { type: "json_schema", schema: ESQUEMA_SABER } },
          messages: [{ role: "user", content: `Tema: ${tema}. Destinatario: ${destinatario}.\n` + fs!.map((f: any, i: number) => `<ficha n="${i + 1}">\nPregunta: ${f.ficha.pregunta}\nRespuesta: ${f.ficha.respuesta}\nPlantilla: ${f.ficha.plantilla}\nAdjuntos: ${(f.ficha.adjuntos ?? []).join(", ")}\nDe dónde: ${f.ficha.de_donde}\n</ficha>`).join("\n") }] } as any);
        usd += (r.usage.input_tokens * p.entra + r.usage.output_tokens * p.sale) / 1e6;
        let xs: any[] = []; if (r.stop_reason === "end_turn") try { xs = JSON.parse(r.content.find((c: any) => c.type === "text")?.text ?? "{}").respuestas ?? []; } catch { /* sin respuestas */ }
        xs = xs.filter((x) => x.pregunta && x.plantilla).slice(0, 8);
        await db.from("agente_saber").insert(xs.length ? xs.map((x) => ({ tema, destinatario, pregunta: String(x.pregunta).slice(0, 300), cuando: String(x.cuando ?? "").slice(0, 500), plantilla: String(x.plantilla).slice(0, 3000), adjuntos: (x.adjuntos ?? []).slice(0, 8), de_donde: String(x.de_donde ?? "").slice(0, 300), ejemplos: Number(x.ejemplos) || 0 }))
          : [{ tema, destinatario, pregunta: "(sin respuestas repetidas)", plantilla: "", estado: "descartada", ejemplos: fs!.length }]);
        return { tema, destinatario, respuestas: xs.length };
      } catch (e) { return { tema, destinatario, error: String((e as Error)?.message ?? e).slice(0, 160) }; } })); // un tema que falla se reintenta en la siguiente corrida; lo ya cobrado queda en el libro
      await db.from("lectura_lote").insert({ id: `directo:saber:${crypto.randomUUID()}`, modelo: "claude-sonnet-5-6", docs: pendientes.length, estimado: +usd.toFixed(4), usd: +usd.toFixed(4), estado: "terminado", clase: "saber", terminado: new Date().toISOString() });
      return res({ hechos: sal, usd: +usd.toFixed(4) });
    }
    if (b.accion === "ver") { // cómo quedó un lote en Anthropic (también uno cancelado: lo que alcanzó a procesar sí se cobra)
      const claude = new Anthropic({ timeout: 120_000, maxRetries: 1 }), r: any = await claude.messages.batches.retrieve(String(b.lote)); let entra = 0, sale = 0, modelo = "";
      if (r.processing_status === "ended" && b.costo) for await (const x of await claude.messages.batches.results(r.id) as any) { const m = x.result?.message; if (m) { entra += m.usage.input_tokens; sale += m.usage.output_tokens; modelo = m.model; } }
      const p = Object.entries(PRECIO).find(([k]) => modelo.startsWith(k))?.[1];
      return res({ id: r.id, estado: r.processing_status, cuenta: r.request_counts, entra, sale, usd: p ? +((entra * p.entra + sale * p.sale) / 2e6).toFixed(4) : null });
    }
    if (b.accion === "cancelar") { // lo que el lote aún no procesó no se cobra
      const r: any = await new Anthropic({ timeout: 60_000, maxRetries: 1 }).messages.batches.cancel(String(b.lote));
      return res({ id: r.id, estado: r.processing_status, cuenta: r.request_counts });
    }
    if (b.accion === "recoger") {
      const { data: ls } = await db.from("lectura_lote").select("id,modelo,clase").eq("estado", "en_proceso").order("creado"), claude = new Anthropic({ timeout: 120_000, maxRetries: 1 }), sal: unknown[] = [];
      for (const l of ls ?? []) {
        const lote: any = await claude.messages.batches.retrieve(l.id);
        if (lote.processing_status !== "ended") { sal.push({ id: l.id, estado: lote.processing_status, cuenta: lote.request_counts }); continue; }
        let filas: unknown[] = [], entra = 0, sale = 0, n = 0;
        const guardar = async () => { if (!filas.length) return;
          if (l.clase === "correo") await Promise.all((filas as any[]).map((f) => db.from("correo_ejemplo").update({ ficha: f.datos, estado: f.error ? "error" : "leido", error: f.error }).eq("id", Number(String(f.clave).slice(1))).eq("lote", l.id)));
          else if (l.clase === "clausulado") await Promise.all((filas as any[]).map((f) => db.from("clausulado").update({ ficha: f.datos, estado: f.error ? "error" : "leido", error: f.error, leido: new Date().toISOString() }).eq("id", Number(String(f.clave).slice(1))).eq("lote", l.id)));
          else { const { error } = await db.rpc("lectura_guardar", { p_lote: l.id, filas }); if (error) throw error; }
          filas = []; };
        for await (const r of await claude.messages.batches.results(l.id) as any) {
          const m = r.result?.message; let datos = null, error: string | null = null;
          if (r.result?.type === "succeeded") {
            entra += m.usage.input_tokens; sale += m.usage.output_tokens;
            if (m.stop_reason === "end_turn") try { datos = JSON.parse(m.content.find((c: any) => c.type === "text")?.text ?? "null"); } catch { /* cae abajo */ }
            if (!datos) error = m.stop_reason === "end_turn" ? "no cumple el formato" : `se detuvo: ${m.stop_reason}`;
          } else error = String(r.result?.type ?? "sin resultado");
          filas.push({ clave: r.custom_id, datos, entra: m?.usage?.input_tokens ?? 0, sale: m?.usage?.output_tokens ?? 0, error }); n++;
          if (filas.length >= (l.clase === "documento" ? 200 : 25)) await guardar();
        }
        await guardar();
        const usd = +((entra * PRECIO[l.modelo].entra + sale * PRECIO[l.modelo].sale) / 2e6).toFixed(4), { error } = await db.rpc("lectura_cerrar", { p_lote: l.id, p_usd: usd, p_cuenta: lote.request_counts });
        if (error) throw error;
        sal.push({ id: l.id, estado: "terminado", docs: n, usd, cuenta: lote.request_counts });
      }
      return res({ lotes: sal });
    }
    if (b.accion === "nube") {
      const t0 = Date.now(), visto = (x: Record<string, unknown>) => guardarConf("lectura_nube_visto", JSON.stringify({ cuando: new Date().toISOString(), ...x }));
      try {
        if (b.barrido) return res(await barrer(!!b.ensayo));
        // 1. Lo nuevo de la biblioteca. La primera vez arranca 5.000 elementos atrás: lo que ya estaba en el índice no se repite.
        let desde = Number(await conf("lectura_nube_id")) || 0, nuevos = 0, vistos = 0; const primera = !desde, dificiles = !!b.dificiles; // dificiles: reintenta escaneados y con clave (una vez por semana)
        if (primera && !dificiles) desde = Math.max(0, (Number((await listar(0, 1, "desc"))[0]?.Id) || 0) - 5000);
        for (let i = 0; i < 6 && !dificiles; i++) {
          const xs = await listar(desde, 1000); if (!xs.length) break;
          const filas = xs.map(fila).filter(Boolean) as { ruta: string }[]; vistos += xs.length;
          // La primera vez se compara con el índice que ya había: si las rutas llegan escritas distinto, no se agrega nada (saldrían repetidos).
          if (primera && filas.length >= 50) { const { data: c, error } = await db.rpc("documento_conocidos", { rutas: filas.map((f) => f.ruta) }); if (error) throw error;
            if ((c ?? 0) < 0.8 * filas.length) throw new Error(`Las rutas de OneDrive no coinciden con el índice (${c} de ${filas.length}): no se agregó nada`); }
          if (b.ensayo) { const { error } = await db.rpc("documento_indexar", { filas, p_vuelta: "ensayo-nuevo", p_fin: false }); if (error) throw error; nuevos += filas.length; }
          else if (filas.length) { const { data, error } = await db.rpc("documento_nuevos", { filas }); if (error) throw error; nuevos += data ?? 0; }
          desde = Math.max(...xs.map((x: any) => Number(x.Id ?? x.ID) || 0)); if (!b.ensayo) await guardarConf("lectura_nube_id", String(desde));
          if (xs.length < 1000) break;
        }
        if (b.ensayo) return res({ ensayo: true, vistos, en_clientes: nuevos, hasta: desde }); // quedó en documento_indice (vuelta ensayo-nuevo) para compararlo
        // 2. Texto de las pólizas que falten: una llamada por archivo, tres a la vez, hasta donde alcance el tiempo. Lo que no alcance sale en la siguiente vuelta.
        const { data: ps, error } = await db.rpc(dificiles ? "lectura_nube_dificiles" : "lectura_nube_pendientes", { p_n: Math.min(Number(b.n) || 25, 28) }); if (error) throw error; // máximo 28 por vuelta: en la primera corrida, de 40 llamadas internas solo pasaron 30
        const yo = `${Deno.env.get("SUPABASE_URL")}/functions/v1/lectura`, cuenta: Record<string, number> = {}, fallas: string[] = []; let i = 0;
        await Promise.all(Array.from({ length: 3 }, async () => { while (i < (ps ?? []).length && Date.now() - t0 < 80_000) { const p = ps![i++];
          const x: any = await fetch(yo, { method: "POST", headers: { "content-type": "application/json", "x-tarea": token }, body: JSON.stringify({ accion: "nube_doc", ...p }), signal: AbortSignal.timeout(55_000) })
            .then(async (r) => { const t = await r.text(); try { return JSON.parse(t); } catch { return { estado: "falló", motivo: `${r.status}: ${t.slice(0, 100)}` }; } })
            .catch((e) => (e?.name === "TimeoutError" ? { estado: "sigue" } : { estado: "falló", motivo: String(e?.message ?? e).slice(0, 140) })); // sigue: la llamada tardó más de la espera y termina por su cuenta
          const k = String(x.estado ?? "falló"); cuenta[k] = (cuenta[k] ?? 0) + 1; if (k === "falló" && fallas.length < 3) fallas.push(String(x.motivo ?? x.error ?? "sin motivo")); } }));
        const sal = { vistos, nuevos, pendientes: (ps ?? []).length, ...cuenta, ...(fallas.length ? { fallas } : {}) }; if (!dificiles) await visto(sal); return res(sal);
      } catch (e) { await visto({ error: String((e as any)?.message ?? e).slice(0, 200) }); throw e; }
    }
    if (b.accion === "nube_doc") {
      const ruta = String(b.ruta ?? ""), d = await bajar(ruta);
      if (d.estado === 404) { await db.from("documento_cliente").update({ falta: true }).eq("ruta", ruta); return res({ ruta, estado: "ya no está" }); } // lo movieron o le cambiaron el nombre
      if (!d.bytes) return res({ ruta, estado: "reintentar", motivo: d.motivo }); // OneDrive no lo entregó: no se escribe nada y sale en la siguiente vuelta
      return res(await leerPdf({ ruta, tipo: b.tipo ?? null, periodo: b.periodo ?? null }, d.bytes, b.modificado ?? null, (b.cedulas as string[]) ?? []));
    }
    if (b.accion === "probar") {
      const abierto = String(b.modelo ?? "").includes("/"), modelo = abierto || PRECIO[b.modelo] ? String(b.modelo) : "claude-haiku-5-5", n = Math.min(Number(b.n) || 30, abierto ? 12 : 80), salto = Number(b.salto) || 0, p = PRECIO[modelo] ?? { entra: 0, sale: 0 };
      const { data, error } = await db.from("caratula").select("id,nombre,texto,datos").eq("estado", "poliza").not("texto", "is", null).order("hash").range(salto, salto + n * 2);
      if (error) throw error;
      const xs = (data ?? []).filter((x) => x.texto.length >= 800 && x.datos?.numero).slice(0, n), t0 = Date.now();
      const sal: any[] = []; let i = 0;
      await Promise.all(Array.from({ length: abierto ? 4 : 6 }, async () => { while (i < xs.length && Date.now() - t0 < 95_000) { const x = xs[i++]; try { sal.push({ x, ...(await leer(modelo, mensaje(x.nombre ?? "", x.texto), undefined, 45_000)) }); } catch (e) { sal.push({ x, d: null, entra: 0, sale: 0, fin: String((e as Error).message ?? e).slice(0, 80) }); } } }));
      const CAMPOS: Record<string, (v: any, d: any) => [unknown, unknown, boolean] | null> = {
        aseguradora: (v, d) => v.aseguradora ? [v.aseguradora, d.aseguradora, llano(v.aseguradora) === llano(d.aseguradora) || llano(d.aseguradora).includes(llano(v.aseguradora)) || llano(v.aseguradora).includes(llano(d.aseguradora) || "~")] : null,
        ramo: (v, d) => v.ramo ? [v.ramo, d.ramo, v.ramo === d.ramo] : null,
        numero: (v, d) => v.numero ? [v.numero, d.numero, dig(v.numero) === dig(d.numero)] : null,
        documento: (v, d) => dig(v.documento) ? [v.documento, d.tomador_documento, dig(v.documento) === dig(d.tomador_documento) || dig(v.documento) === dig(d.asegurado_documento) || dig(v.documento).slice(0, -1) === dig(d.tomador_documento)] : null,
        vigencia_desde: (v, d) => v.vigencia_desde ? [v.vigencia_desde, d.vigencia_desde, String(v.vigencia_desde).slice(0, 10) === d.vigencia_desde || (v.fecha_aprox && !d.vigencia_desde)] : null,
        vigencia_hasta: (v, d) => v.vigencia_hasta ? [v.vigencia_hasta, d.vigencia_hasta, String(v.vigencia_hasta).slice(0, 10) === d.vigencia_hasta] : null,
        prima_neta: (v, d) => Number(v.prima_neta) > 0 ? [v.prima_neta, d.prima_neta, cerca(v.prima_neta, d.prima_neta)] : null,
        prima_total: (v, d) => Number(v.prima_total) > 0 ? [v.prima_total, d.prima_total, cerca(v.prima_total, d.prima_total)] : null,
      };
      const acuerdo: Record<string, [number, number]> = {}, fallas: unknown[] = []; let buenos = 0, entra = 0, sale = 0;
      for (const s of sal) { entra += s.entra; sale += s.sale; if (!s.d) continue; buenos++;
        for (const [k, f] of Object.entries(CAMPOS)) { const c = f(s.x.datos, s.d); if (!c) continue; (acuerdo[k] ??= [0, 0])[1]++; if (c[2]) acuerdo[k][0]++; else if (fallas.length < 14) fallas.push({ archivo: String(s.x.nombre ?? "").slice(0, 40), campo: k, antes: c[0], ahora: c[1] }); } }
      const usd = (entra * p.entra + sale * p.sale) / 1e6;
      return res({ modelo, docs: sal.length, leidos: buenos, seg_prom: +(sal.reduce((a, s) => a + (s.ms ?? 0), 0) / Math.max(sal.length, 1) / 1000).toFixed(1), sin_respuesta: sal.filter((s) => !s.d).map((s) => s.fin), entra_prom: Math.round(entra / sal.length), sale_prom: Math.round(sale / sal.length), usd_total: +usd.toFixed(4), usd_doc: +(usd / sal.length).toFixed(5), usd_doc_lote: +(usd / sal.length / 2).toFixed(5), acuerdo, fallas,
        extra: { con_asegurados: sal.filter((s) => s.d?.asegurados?.length).length, con_oneroso: sal.filter((s) => s.d?.beneficiario_oneroso).length, con_cuota: sal.filter((s) => s.d?.cuota_valor).length, con_dudas: sal.filter((s) => s.d?.dudas?.length).length, clases: sal.reduce((a: any, s) => (s.d && (a[s.d.clase] = (a[s.d.clase] ?? 0) + 1), a), {}) } });
    }
    return res({ error: "Acción desconocida" }, 400);
  } catch (e) { console.error("lectura", e); return res({ error: String((e as any)?.message ?? e).slice(0, 300) }, 500); }
});
