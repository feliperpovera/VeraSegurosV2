// Gran lectura: Claude lee el texto de los documentos de póliza (el PDF se queda en OneDrive o en el correo; aquí solo llega el texto).
// El Mac (cabecera x-t = config_interna.lectura_token): {textos:[{ruta,hash,tipo,periodo,tamano,modificado,texto,error}]} guarda el texto que sacó de cada PDF (tools: datos/lectura-cola/gran_lectura.py);
// {indice:[{carpeta,ruta,nombre,producto,tipo,anio,mes,ext,tamano,modificado}], vuelta, fin} manda por tandas el listado completo de archivos (indexar_onedrive.py) y con fin:true la base lo compara con documento_cliente.
// Tareas (cabecera x-tarea = config_interna.tareas_token, JSON): {accion:"enviar", modelo, desde, hasta, n, relectura, clave} arma un lote (clave: true solo documentos de póliza, false solo los demás) (Batch API, mitad de precio) sin pasar de config_interna.lectura_tope;
// {accion:"recoger"} guarda lo leído de los lotes que ya terminaron; {accion:"clausulados", n} arma el lote de fichas de clausulados; {accion:"correos"} el de fichas de correos enviados y {accion:"saber"} saca de ellas las respuestas tipo; {accion:"estado"} cuenta cómo va; {accion:"probar", modelo, n, salto} mide costo y acierto contra carátulas ya leídas, sin guardar nada.
// Secreto: ANTHROPIC_API_KEY.
import { createClient } from "jsr:@supabase/supabase-js@2";
import Anthropic from "npm:@anthropic-ai/sdk@1.25.0";
import { ESQUEMA, ESQUEMA_CLAUSULADO, ESQUEMA_CORREO, ESQUEMA_SABER, INSTRUCCION, INSTRUCCION_CLAUSULADO, INSTRUCCION_CORREO, INSTRUCCION_SABER, mensaje, TEMAS } from "./esquema.ts";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
export const PRECIO: Record<string, { entra: number; sale: number }> = { "claude-haiku-5-5": { entra: 0.1, sale: 0.5 }, "claude-sonnet-5-6": { entra: 2, sale: 10 } }; // USD por millón de tokens; en lote (Batch API) es la mitad
const COSTO: Record<string, number> = { "claude-haiku-5-5": 0.0005, "claude-sonnet-5-6": 0.0123 }; // USD por documento en lote, medido el 2026-12-23 con 60 y 24 carátulas reales
const conf = async (k: string) => (await db.from("config_interna").select("v").eq("k", k).maybeSingle()).data?.v ?? "";
const dig = (v: unknown) => String(v ?? "").replace(/\D/g, "").replace(/^0+/, "");
const llano = (v: unknown) => String(v ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/seguros|generales|de vida|del|de|s\.?a\.?/g, "").replace(/[^a-z0-9]/g, "");
const cerca = (a: unknown, b: unknown) => { const x = Number(a) || 0, y = Number(b) || 0; return Math.abs(x - y) <= Math.max(5, 0.01 * Math.max(x, y)); };

// OneDrive desde el servidor: el flujo de Azure GRAPH_URL (el mismo puente del agente) llama a Microsoft Graph como Felipe. Solo lectura (GET).
const GRAPH = "https://graph.microsoft.com/v1.0", SITIO = `${GRAPH}/sites/veraseguroscom.sharepoint.com:/sites/VeraSeguros:`;
async function nube(url: string) {
  const r = await fetch(Deno.env.get("GRAPH_URL")!, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ metodo: "GET", url, cuerpo: "" }), signal: AbortSignal.timeout(100_000) });
  return { estado: r.status, texto: await r.text() };
}

async function leer(claude: Anthropic, modelo: string, nombre: string, texto: string) {
  const r = await claude.messages.create({ model: modelo, max_tokens: 8000, system: INSTRUCCION, output_config: { effort: "low", format: { type: "json_schema", schema: ESQUEMA } }, messages: [{ role: "user", content: mensaje(nombre, texto) }] } as any);
  const t = r.content.find((b: any) => b.type === "text") as any;
  let d = null; if (r.stop_reason === "end_turn") try { d = JSON.parse(t?.text ?? "null"); } catch { /* respuesta que no cumple el esquema: se cuenta como fallida */ }
  return { d, entra: r.usage.input_tokens, sale: r.usage.output_tokens, fin: r.stop_reason };
}

Deno.serve(async (req) => {
  const res = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });
  const b = await req.json().catch(() => ({})), local = req.headers.get("x-t");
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
      const modelo = COSTO[b.modelo] ? String(b.modelo) : null; if (!modelo) return res({ error: "Modelo desconocido" }, 400);
      const tope = Number(await conf("lectura_tope")) || 0, { data: ls } = await db.from("lectura_lote").select("usd,estimado"), gastado = (ls ?? []).reduce((a, l) => a + Number(l.usd ?? l.estimado), 0);
      // El tope se revisa antes de apartar nada: el lote se achica a lo que cabe, y si no cabe ni un documento no sale.
      const n = Math.min(Number(b.n) || 500, 800, Math.floor((tope - gastado) / (COSTO[modelo] * 1.15)));
      if (n < 1) return res({ error: `Tope: van ${gastado.toFixed(2)} de ${tope} USD` }, 409);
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
      const modelo = "claude-sonnet-5-6", n = Math.min(Number(b.n) || 100, 150), tope = Number(await conf("lectura_tope")) || 0, { data: ls } = await db.from("lectura_lote").select("usd,estimado"), gastado = (ls ?? []).reduce((a, l) => a + Number(l.usd ?? l.estimado), 0);
      const { data: xs, error } = await db.from("clausulado").select("id,aseguradora,ramo,titulo,texto").eq("estado", "texto").order("id").limit(n); if (error) throw error;
      if (!xs?.length) return res({ docs: 0 });
      // En lote, Sonnet cuesta US$ 1 por millón de tokens de entrada y US$ 5 de salida; un token son unos 3 caracteres.
      // El primer lote costó 16 % más que este cálculo con margen de 1,2 (5,82 contra 5,02): el margen sube a 1,5 para que el tope no se pase.
      const estimado = +((xs.reduce((a, x) => a + Math.min(x.texto.length, 240000) / 3, 0) + xs.length * 4000 * 5) / 1e6 * 1.5).toFixed(2);
      if (gastado + estimado > tope) return res({ error: `Tope: van ${gastado.toFixed(2)} de ${tope} USD y estos clausulados costarían ${estimado}` }, 409);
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
      const modelo = "claude-haiku-5-5", n = Math.min(Number(b.n) || 1000, 1500), tope = Number(await conf("lectura_tope")) || 0, { data: ls } = await db.from("lectura_lote").select("usd,estimado"), gastado = (ls ?? []).reduce((a, l) => a + Number(l.usd ?? l.estimado), 0);
      const { data: xs, error } = await db.from("correo_ejemplo").select("id,asunto,texto").eq("estado", "texto").order("id").limit(n); if (error) throw error;
      if (!xs?.length) return res({ docs: 0 });
      const estimado = +(xs.length * COSTO[modelo] * 1.15).toFixed(2);
      if (gastado + estimado > tope) return res({ error: `Tope: van ${gastado.toFixed(2)} de ${tope} USD` }, 409);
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
      const tope = Number(await conf("lectura_tope")) || 0, { data: ls } = await db.from("lectura_lote").select("usd,estimado"), gastado = (ls ?? []).reduce((a, l) => a + Number(l.usd ?? l.estimado), 0);
      if (gastado + pendientes.length * 0.25 > tope) return res({ error: `Tope: van ${gastado.toFixed(2)} de ${tope} USD` }, 409);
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
    if (b.accion === "nube_probar") { // diagnóstico: ¿el puente llega a los archivos?
      const url = String(b.url ?? `${SITIO}/drive?$select=id,name,webUrl`);
      if (![`${GRAPH}/sites/veraseguroscom.sharepoint.com`, `${GRAPH}/drives/`, `${GRAPH}/me/drive`].some((x) => url.startsWith(x))) return res({ error: "Solo archivos de Vera" }, 400);
      const r = await nube(url); return res({ estado: r.estado, largo: r.texto.length, inicio: r.texto.slice(0, Number(b.ver) || 400) });
    }
    if (b.accion === "probar") {
      const modelo = PRECIO[b.modelo] ? b.modelo : "claude-haiku-5-5", n = Math.min(Number(b.n) || 30, 80), salto = Number(b.salto) || 0, p = PRECIO[modelo];
      const { data, error } = await db.from("caratula").select("id,nombre,texto,datos").eq("estado", "poliza").not("texto", "is", null).order("hash").range(salto, salto + n * 2);
      if (error) throw error;
      const xs = (data ?? []).filter((x) => x.texto.length >= 800 && x.datos?.numero).slice(0, n), claude = new Anthropic({ timeout: 90_000, maxRetries: 1 });
      const sal: any[] = []; let i = 0;
      await Promise.all(Array.from({ length: 6 }, async () => { while (i < xs.length) { const x = xs[i++]; try { sal.push({ x, ...(await leer(claude, modelo, x.nombre ?? "", x.texto)) }); } catch (e) { sal.push({ x, d: null, entra: 0, sale: 0, fin: String((e as Error).message ?? e).slice(0, 80) }); } } }));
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
      return res({ modelo, docs: sal.length, leidos: buenos, sin_respuesta: sal.filter((s) => !s.d).map((s) => s.fin), entra_prom: Math.round(entra / sal.length), sale_prom: Math.round(sale / sal.length), usd_total: +usd.toFixed(4), usd_doc: +(usd / sal.length).toFixed(5), usd_doc_lote: +(usd / sal.length / 2).toFixed(5), acuerdo, fallas,
        extra: { con_asegurados: sal.filter((s) => s.d?.asegurados?.length).length, con_oneroso: sal.filter((s) => s.d?.beneficiario_oneroso).length, con_cuota: sal.filter((s) => s.d?.cuota_valor).length, con_dudas: sal.filter((s) => s.d?.dudas?.length).length, clases: sal.reduce((a: any, s) => (s.d && (a[s.d.clase] = (a[s.d.clase] ?? 0) + 1), a), {}) } });
    }
    return res({ error: "Acción desconocida" }, 400);
  } catch (e) { console.error("lectura", e); return res({ error: String((e as any)?.message ?? e).slice(0, 300) }, 500); }
});
