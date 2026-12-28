// {accion:"aprender", buzon, dias, hasta} (tarea) guarda en correo_ejemplo lo que ese buzón envió hacia afuera, para aprender las respuestas frecuentes.
// Agente diario de Vera. El equipo (sesión): {accion:"responder"|"descartar", clave} aprueba o descarta la respuesta escrita de su tarea.
// Tareas (cabecera x-tarea, JSON): {accion:"leer"} trae el correo nuevo de cada buzón (solo lectura, nada queda como leído), lo clasifica y,
// si agente_tareas = 1, crea tareas y siniestros; {accion:"dia"} arma y (si agente_envio = 1) manda a cada quien su día. Gerencia (sesión): POST {accion:"vista"} muestra lo que saldría.
// Secretos: GRAPH_URL (buzón de Felipe e info@), RESEND_API_KEY (entrada a la función correo). config_interna.correo_leer: flujo verabot-leer (buzones del equipo).
import { createClient } from "jsr:@supabase/supabase-js@2";
import { base, clasificar, correoDia, corte, destinos, enHtml, habil, hueco, paraCuando, type Item, limpio, numeros, propio } from "../_shared/agente.ts";
import { leerConIA } from "./ia.ts";
import { type Caso, redactar } from "./respuesta.ts";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const ORIGENES = ["https://veraseguros.com", "https://www.veraseguros.com", "http://localhost:4173"];
const FELIPE = "feliperestrepo@veraseguros.com";
const EQUIPO = ["operaciones1", "operaciones2", "mariaisabelhernandez", "comercial", "lauracastro"].map((b) => `${b}@veraseguros.com`);
const conf = async (k: string) => (await db.from("config_interna").select("v").eq("k", k).maybeSingle()).data?.v ?? "";
const par = async (k: string) => Number((await db.from("parametro").select("valor").eq("clave", k).maybeSingle()).data?.valor ?? 0);
const bogota = (d = new Date()) => new Date(d.getTime() - 5 * 36e5).toISOString().slice(0, 10);
const pedir = async (url: string, cuerpo: unknown) => {
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(cuerpo), signal: AbortSignal.timeout(100_000) });
  if (!r.ok) { const t = await r.text(); throw new Error(/40[13]/.test(t) ? "sin permiso para leer este buzón" : `Azure ${r.status}`); }
  const t = await r.text(); return t.trim() ? JSON.parse(t) : {}; // enviar responde 202 sin cuerpo
};
type Crudo = { id: string; mid: string; de: string; de_nombre?: string; para: string[]; asunto: string; recibido: string; vista: string; cuerpo: string };
const dirs = (v: unknown) => String(v ?? "").toLowerCase().split(/[;,]/).map((s) => s.trim()).filter((s) => s.includes("@"));

async function traer(buzon: string, carpeta: "Inbox" | "SentItems", desde: Date, url: string, hasta?: Date): Promise<Crudo[]> {
  if (buzon === FELIPE) {
    const q = `$top=100&$orderby=receivedDateTime desc&$select=id,internetMessageId,subject,from,toRecipients,receivedDateTime,bodyPreview,body&$filter=receivedDateTime ge ${desde.toISOString()}${hasta ? ` and receivedDateTime lt ${hasta.toISOString()}` : ""}`, xs = [];
    for (let i = 0; i < 6; i++) { // máximo 600 por pasada
      const r = await pedir(Deno.env.get("GRAPH_URL")!, { metodo: "GET", url: encodeURI(`https://graph.microsoft.com/v1.0/me/mailFolders/${carpeta}/messages?${q}&$skip=${i * 100}`), cuerpo: "" });
      xs.push(...r.value); if (r.value.length < 100) break;
    }
    return xs.map((m: any) => ({ id: m.id, mid: m.internetMessageId, de: (m.from?.emailAddress?.address ?? "").toLowerCase(), de_nombre: m.from?.emailAddress?.name, para: (m.toRecipients ?? []).map((t: any) => t.emailAddress.address.toLowerCase()), asunto: m.subject ?? "", recibido: m.receivedDateTime, vista: m.bodyPreview, cuerpo: m.body?.content ?? "" }));
  }
  // La búsqueda de Outlook es por día completo; el corte exacto se hace aquí.
  const r = await pedir(url, { buzon, carpeta, busqueda: `received>=${bogota(desde)}${hasta ? ` AND received<=${bogota(hasta)}` : ""}`, top: 250 });
  return r.filter((m: any) => new Date(m.recibido) >= desde && (!hasta || new Date(m.recibido) < hasta)).map((m: any) => ({ ...m, de: (m.de ?? "").toLowerCase(), para: dirs(m.para), asunto: m.asunto ?? "", cuerpo: m.cuerpo ?? "" }));
}
async function leer(buzon: string, horas: number, url: string) {
  const desde = new Date(Date.now() - horas * 36e5), res: any = { buzon };
  try {
    const [ent, sal] = await Promise.all([traer(buzon, "Inbox", desde, url), traer(buzon, "SentItems", desde, url)]);
    const fila = (m: Crudo, enviado: boolean) => {
      const texto = limpio(m.cuerpo), c = clasificar({ de: m.de, asunto: m.asunto, vista: m.vista, texto, enviado }), util = !["ruido", "enviado"].includes(c.tipo);
      return { mid: m.mid, ids: { [buzon]: m.id }, de: m.de, de_nombre: m.de_nombre && !m.de_nombre.includes("@") ? m.de_nombre : null, para: m.para, asunto: m.asunto.slice(0, 300), base: base(m.asunto), recibido: m.recibido, vista: util ? propio(limpio(m.vista ?? "")).slice(0, 300) : null, texto: util ? texto.slice(0, 2500) : null,
        numeros: util ? numeros(`${m.asunto}\n${texto.slice(0, 6000)}`) : [], ...c };
    };
    const filas = [...ent.map((m) => fila(m, false)), ...sal.map((m) => fila(m, true))].filter((f) => f.mid);
    for (let i = 0; i < filas.length; i += 100) { const { error } = await db.rpc("agente_guardar", { filas: filas.slice(i, i + 100) }); if (error) throw error; }
    Object.assign(res, { ok: true, recibidos: ent.length, enviados: sal.length });
  } catch (e) { Object.assign(res, { ok: false, error: String((e as Error).message ?? e).slice(0, 160) }); }
  return res;
}

// Los correos nuevos pasan una vez por la IA. Si falla o se llega al tope del mes, quedan las reglas y el día sale igual.
async function conIA() {
  const mes = bogota().slice(0, 7), g = JSON.parse(await conf("agente_ia_gasto") || "{}"), gasto = g.mes === mes ? g : { mes, usd: 0, correos: 0 }, tope = await par("agente_ia_tope");
  if (gasto.usd >= tope) return { ...gasto, tope: true };
  const { data: xs, error } = await db.from("agente_correo").select("mid,de,asunto,texto").is("ia", null).eq("vinculado", true).not("tipo", "in", "(ruido,enviado,oferta)").gte("recibido", new Date(Date.now() - 10 * 864e5).toISOString()).order("recibido", { ascending: false }).limit(120);
  if (error) throw error;
  if (!xs?.length) return gasto;
  const { filas, usd, errores } = await leerConIA(xs), { data: n, error: e } = await db.rpc("agente_ia", { filas });
  if (e) throw e;
  const nuevo = { ...gasto, mes, usd: +(gasto.usd + usd).toFixed(5), correos: gasto.correos + (n ?? 0), error: errores[0] ?? null, cuando: new Date().toISOString() }; // conserva el contador de respuestas
  await db.from("config_interna").upsert({ k: "agente_ia_gasto", v: JSON.stringify(nuevo) });
  return nuevo;
}

// Deja escrita la respuesta de las tareas que nacieron de un correo, las más importantes primero. Comparte el tope mensual de la IA.
async function respuestas() {
  if (await par("agente_respuestas") !== 1) return { apagado: true };
  const mes = bogota().slice(0, 7), g = JSON.parse(await conf("agente_ia_gasto") || "{}"), gasto = g.mes === mes ? g : { mes, usd: 0, correos: 0 };
  if (gasto.usd >= await par("agente_ia_tope")) return { tope: true };
  const { data: xs, error } = await db.rpc("agente_por_redactar", { n: 24 }); if (error) throw error;
  if (!xs?.length) return { escritas: 0 };
  const { data: saber } = await db.from("agente_saber").select("tema,destinatario,pregunta,plantilla,adjuntos,de_donde").eq("estado", "aprobada").order("ejemplos", { ascending: false }).limit(40);
  const { filas, usd, errores } = await redactar(xs as Caso[], saber ?? []);
  if (filas.length) { const { error: e } = await db.from("agente_respuesta").upsert(filas, { onConflict: "clave", ignoreDuplicates: true }); if (e) throw e; }
  await db.from("config_interna").upsert({ k: "agente_ia_gasto", v: JSON.stringify({ ...gasto, usd: +(gasto.usd + usd).toFixed(5), respuestas: (gasto.respuestas ?? 0) + filas.length }) });
  return { escritas: filas.length, error: errores[0] ?? null };
}

// Sale del buzón del responsable, en el mismo hilo si va para quien escribió. Si Microsoft no deja enviar por esa persona, queda en sus Borradores.
async function enviar(buzon: string, id: string | null, m: { para: string[]; asunto: string; html: string }): Promise<{ enviado: boolean; enlace: string | null }> {
  const mensaje = { subject: m.asunto, body: { contentType: "HTML", content: m.html }, toRecipients: m.para.map((address) => ({ emailAddress: { address } })) };
  const cuerpo = JSON.stringify(id ? { comment: m.html } : mensaje);
  if (buzon !== FELIPE) { const r = await pedir(await conf("correo_responder"), { buzon, id: id ?? "", cuerpo }); return { enviado: !!r.enviado, enlace: r.enlace ?? null }; }
  const g = (u: string, c: string) => pedir(Deno.env.get("GRAPH_URL")!, { metodo: "POST", url: `https://graph.microsoft.com/v1.0/me/messages${u}`, cuerpo: c });
  const b = await g(id ? `/${encodeURIComponent(id)}/createReply` : "", cuerpo);
  return await g(`/${b.id}/send`, "{}").then(() => ({ enviado: true, enlace: null }), () => ({ enviado: false, enlace: b.webLink ?? null }));
}
async function responder(emp: { id: string; nombre: string; email: string }, b: any) {
  const clave = String(b.clave ?? ""), { data: t } = await db.from("tarea").select("id,asignada_a").eq("clave", clave).is("cerrada_at", null).maybeSingle();
  if (!t) return { error: "Esta tarea ya está cerrada." };
  if (t.asignada_a !== emp.id) return { error: "Solo la persona responsable puede enviarla, porque sale de su correo." };
  if (b.accion === "descartar") { await db.from("agente_respuesta").update({ estado: "descartada", por: emp.id, cuando: new Date().toISOString() }).eq("clave", clave).eq("estado", "lista"); return { ok: true }; }
  const para = destinos(b.para), asunto = String(b.asunto ?? "").trim().slice(0, 200), texto = String(b.cuerpo ?? "").trim().slice(0, 8000);
  if (!para) return { error: "Revisa la dirección de correo." };
  if (!asunto || texto.length < 5) return { error: "Falta el asunto o el texto." };
  if (hueco(texto) || hueco(asunto)) return { error: "Completa lo que está entre corchetes antes de enviar." };
  // Se aparta antes de enviar: dos clics no mandan dos correos.
  const { data: x } = await db.from("agente_respuesta").update({ estado: "enviando", por: emp.id, cuando: new Date().toISOString(), final: texto, para_final: para.join(", "), error: null }).eq("clave", clave).eq("estado", "lista").select("mid,agente_correo(de,ids)").maybeSingle() as any;
  if (!x) return { error: "Esta respuesta ya se envió o se está enviando." };
  const buzon = emp.email.toLowerCase(), id = para.length === 1 && para[0] === x.agente_correo?.de ? x.agente_correo.ids?.[buzon] ?? null : null;
  try {
    const r = await enviar(buzon, id, { para, asunto, html: enHtml(texto, emp.nombre) });
    await db.from("agente_respuesta").update({ estado: r.enviado ? "enviada" : "borrador" }).eq("clave", clave);
    if (r.enviado) await db.from("tarea").update({ cerrada_at: new Date().toISOString(), resultado: "hecho" }).eq("id", t.id);
    return { ok: true, ...r };
  } catch (e) {
    await db.from("agente_respuesta").update({ estado: "lista", error: String((e as Error).message ?? e).slice(0, 200) }).eq("clave", clave);
    return { error: "No se pudo enviar. Mira en Enviados antes de volver a intentarlo." };
  }
}

async function dias() {
  const fecha = bogota(), larga = new Date(fecha + "T12:00:00Z").toLocaleDateString("es-CO", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
  const [{ data: plan, error }, { data: emps }, { data: sin }, { data: repa }, { data: lect }] = await Promise.all([db.rpc("agente_plan").limit(1000), db.from("empleado").select("id,nombre,email,rol").eq("activo", true).neq("rol", "comercial"),
    db.rpc("agente_siniestros"), db.from("reparto").select("area,empleado_id"), db.from("config_interna").select("v").eq("k", "agente_lectura").maybeSingle()]);
  if (error) throw error;
  const pers = [...new Set((plan ?? []).map((p: any) => p.persona_id).filter(Boolean))], mids = (plan ?? []).map((p: any) => p.correo).filter(Boolean);
  const lote = async (t: string, c: string, col: string, xs: string[]) => (await Promise.all(Array.from({ length: Math.ceil(xs.length / 50) }, (_, i) => db.from(t).select(c).in(col, xs.slice(i * 50, i * 50 + 50))))).flatMap((r) => r.data ?? []) as any[];
  const [gente, correos, escritas, tareas] = await Promise.all([lote("persona", "id,nombre", "id", pers), lote("agente_correo", "mid,ids,ia,recibido", "mid", mids), lote("agente_respuesta", "clave,estado", "mid", mids), lote("tarea", "id,estado,nota,espera", "id", (plan ?? []).map((p: any) => p.tarea_id).filter(Boolean))]),
    enCurso = Object.fromEntries(tareas.filter((t) => t.estado === "parcial").map((t) => [t.id, t])), listas = new Set(escritas.filter((x) => x.estado === "lista").map((x) => x.clave));
  const nombre = Object.fromEntries(gente.map((g) => [g.id, g.nombre])), ids = Object.fromEntries(correos.map((c) => [c.mid, c.ids])), resumen = Object.fromEntries(correos.map((c) => [c.mid, c.ia?.resumen]));
  const { desde, texto } = corte(fecha), nuevos = new Set(correos.filter((c) => new Date(c.recibido) >= desde).map((c) => c.mid)); // el lunes trae todo desde el viernes a las 4:30 p. m.; igual con festivos
  const { data: inf } = await db.from("agente_correo").select("responsable_id").eq("tipo", "informativo").gte("recibido", desde.toISOString()).limit(1000);
  const area = (a: string) => repa?.find((r) => r.area === a)?.empleado_id, fallas = Object.values(JSON.parse(lect?.v ?? "{}")).filter((b: any) => !b.ok) as any[];
  return (emps ?? []).map((e) => {
    const items: Item[] = (plan ?? []).filter((p: any) => p.asignada_a === e.id).map((p: any) => { const id = p.correo && ids[p.correo]?.[e.email.toLowerCase()];
      return { titulo: p.titulo, motivo: p.motivo, resumen: resumen[p.correo] ?? null, puntos: p.puntos, vence: p.vence, tipo: p.tipo, persona_id: p.persona_id, cliente: nombre[p.persona_id] ?? null, enlace: id ? `https://outlook.office.com/mail/deeplink/read/${encodeURIComponent(id)}` : null, nueva: nuevos.has(p.correo), lista: listas.has(p.clave), parcial: !!enCurso[p.tarea_id], nota: enCurso[p.tarea_id]?.nota ?? null, espera: enCurso[p.tarea_id]?.espera ?? null }; });
    const notas: string[] = [];
    if (e.id === area("siniestros") && sin?.length) notas.push(`${sin.length} ${sin.length === 1 ? "siniestro del correo no está" : "siniestros del correo no están"} en el CRM: ${sin.slice(0, 6).map((s: any) => s.numero).join(", ")}${sin.length > 6 ? "…" : ""}`);
    if (e.email.toLowerCase() === FELIPE) {
      for (const x of emps!.filter((x) => x.id !== e.id)) { const suyas = (plan ?? []).filter((p: any) => p.asignada_a === x.id); if (suyas.length) notas.push(`${x.nombre}: ${suyas.length} pendientes, ${suyas.filter((p: any) => p.puntos >= 65).length} prioritarios.`); }
      for (const b of fallas) notas.push(`No pude leer ${b.buzon}: ${b.error}.`);
    }
    return { empleado: e, items, notas, larga, desde: texto, informativos: (inf ?? []).filter((i) => i.responsable_id === e.id).length };
  }).filter((x) => x.items.length || x.notas.length);
}
type Dia = Awaited<ReturnType<typeof dias>>[number];
const armar = (x: Dia, prueba: boolean) => correoDia({ nombre: x.empleado.nombre, fecha: x.larga, items: x.items, notas: x.notas, informativos: x.informativos, desde: x.desde, prueba });

Deno.serve(async (req) => {
  const origin = req.headers.get("origin") ?? "", cors = { "Access-Control-Allow-Origin": ORIGENES.includes(origin) ? origin : ORIGENES[0], "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "content-type, authorization, apikey, x-client-info", "Content-Type": "application/json" };
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  const res = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: cors });
  const b = await req.json().catch(() => ({})), token = await conf("tareas_token"), tarea = !!token && req.headers.get("x-tarea") === token;
  try {
    if (!tarea) {
      const jwt = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, ""), email = jwt ? (await db.auth.getUser(jwt)).data?.user?.email?.toLowerCase() : null;
      const emp = email ? (await db.from("empleado").select("id,nombre,email,rol").eq("email", email).eq("activo", true).maybeSingle()).data : null;
      if (emp && ["responder", "descartar"].includes(b.accion)) return res(await responder(emp, b));
      if (emp?.rol !== "gerente") return res({ error: "Sin acceso" }, 403);
      if (b.accion !== "vista") return res({ error: "Acción desconocida" }, 400);
      const xs = await dias(), { data: siniestros } = await db.rpc("agente_siniestros");
      return res({ ia: { ...JSON.parse(await conf("agente_ia_gasto") || "{}"), tope: await par("agente_ia_tope") }, lectura: JSON.parse(await conf("agente_lectura") || "{}"), siniestros, personas: xs.map((x) => ({ nombre: x.empleado.nombre, email: x.empleado.email, pendientes: x.items.length, prioritarios: x.items.filter((i) => i.puntos >= 65).length, ...armar(x, true) })) });
    }
    if (b.accion === "probar") { // mide un modelo de NVIDIA contra correos que ya clasificó la IA; no guarda nada
      const { data: xs, error } = await db.from("agente_correo").select("mid,de,asunto,texto,ia").not("ia", "is", null).order("recibido", { ascending: false }).range(Number(b.salto) || 0, (Number(b.salto) || 0) + Math.min(Number(b.n) || 24, 36) - 1);
      if (error) throw error;
      const t0 = Date.now(), r = await leerConIA(xs ?? [], String(b.modelo ?? "")), antes = new Map((xs ?? []).map((x) => [x.mid, x.ia])), igual: Record<string, number> = { accion: 0, urgente: 0, tipo: 0, area: 0 }, distintos: unknown[] = [];
      for (const f of r.filas as any[]) { const a = antes.get(f.mid) ?? {}; for (const k of Object.keys(igual)) if (a[k] === f[k]) igual[k]++; else if (distintos.length < 10) distintos.push({ campo: k, antes: a[k], ahora: f[k], titulo_antes: a.titulo, titulo_ahora: f.titulo }); }
      return res({ modelo: b.modelo, correos: xs?.length ?? 0, leidos: r.filas.length, seg: +((Date.now() - t0) / 1000).toFixed(1), igual, distintos, errores: r.errores, ejemplos: (r.filas as any[]).slice(0, 4).map((f) => ({ titulo: f.titulo, resumen: f.resumen })) });
    }
    if (b.accion === "leer") {
      const url = await conf("correo_leer"), horas = Math.min(Number(b.horas) || 6, 24 * 21), buzones = b.buzon ? [b.buzon].filter((x: string) => x === FELIPE || EQUIPO.includes(x)) : [FELIPE, ...EQUIPO];
      const r = await Promise.all(buzones.map((x: string) => leer(x, horas, url))), { data: vinculados, error } = await db.rpc("agente_vincular");
      if (error) throw error;
      const previa = JSON.parse(await conf("agente_lectura") || "{}"); for (const x of r) previa[x.buzon] = { ...x, cuando: new Date().toISOString() };
      await db.from("config_interna").upsert({ k: "agente_lectura", v: JSON.stringify(previa) });
      const ia = await conIA().catch((e) => ({ error: String(e?.message ?? e).slice(0, 200) }));
      const { error: e3 } = await db.rpc("agente_vincular"); if (e3) throw e3;
      const { data: aplicado, error: e2 } = await db.rpc("agente_aplicar", { para: paraCuando(new Date()) }); if (e2) throw e2;
      const escritas = await respuestas().catch((e) => ({ error: String(e?.message ?? e).slice(0, 200) }));
      return res({ buzones: r, vinculados, ia, aplicado, respuestas: escritas });
    }
    if (b.accion === "aprender") { // correos que el equipo ya envió, por semanas hacia atrás, para sacar las respuestas frecuentes. Solo lectura: nada queda como leído.
      const url = await conf("correo_leer"), buzon = String(b.buzon ?? ""), t0 = Date.now(); if (buzon !== FELIPE && !EQUIPO.includes(buzon)) return res({ error: "Buzón desconocido" }, 400);
      const limite = new Date(Date.now() - (Number(b.dias) || 90) * 864e5); let fin = b.hasta ? new Date(`${b.hasta}T05:00:00Z`) : new Date(), vistos = 0, guardados = 0;
      while (fin > limite && Date.now() - t0 < 100_000) {
        const ini = new Date(Math.max(fin.getTime() - 7 * 864e5, limite.getTime())), xs = await traer(buzon, "SentItems", ini, url, fin); vistos += xs.length;
        // Solo lo que salió hacia afuera y tiene texto propio; el correo trae debajo el mensaje al que responde.
        const filas = xs.filter((m) => m.mid && m.para.some((p) => !p.endsWith("@veraseguros.com"))).map((m) => ({ mid: m.mid, buzon, para: m.para.slice(0, 8), asunto: m.asunto.slice(0, 300), enviado: m.recibido, texto: limpio(m.cuerpo).slice(0, 6000) })).filter((f) => f.texto.length >= 80);
        if (filas.length) { const { error, count } = await db.from("correo_ejemplo").upsert(filas, { onConflict: "mid", ignoreDuplicates: true, count: "exact" }); if (error) throw error; guardados += count ?? 0; }
        fin = ini;
      }
      return res({ buzon, vistos, guardados, sigue: fin > limite ? fin.toISOString().slice(0, 10) : null });
    }
    if (b.accion === "dia") {
      if (!habil(bogota())) return res({ festivo: true });
      if (await par("agente_envio") !== 1) return res({ apagado: true });
      const fecha = bogota(), hecho = [];
      for (const x of await dias()) {
        // La fila se aparta antes de enviar: si el cron se repite, nadie recibe dos veces.
        const { asunto, html } = armar(x, false), { error: ya } = await db.from("agente_envio").insert({ fecha, empleado_id: x.empleado.id, asunto, items: x.items });
        if (ya) { hecho.push({ quien: x.empleado.nombre, ya: true }); continue; }
        const r = await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/correo`, { method: "POST", headers: { authorization: `Bearer ${Deno.env.get("RESEND_API_KEY")}`, "content-type": "application/json" }, body: JSON.stringify({ from: "Vera Seguros <cotizaciones@veraseguros.com>", to: [x.empleado.email], subject: asunto, html }) });
        await db.from("agente_envio").update(r.ok ? { enviado: new Date().toISOString() } : { error: `correo ${r.status}` }).eq("fecha", fecha).eq("empleado_id", x.empleado.id);
        hecho.push({ quien: x.empleado.nombre, ok: r.ok });
      }
      return res({ hecho });
    }
    return res({ error: "Acción desconocida" }, 400);
  } catch (e) { console.error("agente", e); return res({ error: String((e as any)?.message ?? e).slice(0, 200) }, 500); }
});
