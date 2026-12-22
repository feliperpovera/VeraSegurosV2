// Automatizaciones de WhatsApp creadas en el CRM (tabla auto_regla): el CRM decide a quién y cuándo (auto_candidatos) y Woztell envía, así todo queda en su Inbox.
// POST {} con cabecera x-tarea (cron) → ejecuta las reglas ENCENDIDAS, lunes a sábado y dentro del horario de cada una.
// POST { accion: "prueba", regla_id } → gerente con sesión: envía el mensaje con datos ficticios SOLO al celular de pruebas (aviso_config.celular_pruebas).
// Secreto: WOZTELL_TOKEN.
import { createClient } from "jsr:@supabase/supabase-js@2";
import { canal, CEL, celularPruebas, enviarPlantilla, SIN_CELULAR } from "../_shared/woztell.ts";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const ORIGENES = ["https://veraseguros.com", "https://www.veraseguros.com", "http://localhost:4173"];
const POR_CORRIDA = 20;

function valores(c: any): Record<string, string> {
  const n = String(c.nombre ?? "").trim().split(/\s+/)[0] ?? "";
  return { nombre: !n || /^(sin|cliente)$/i.test(n) || /\d/.test(n) ? "cliente" : n[0].toUpperCase() + n.slice(1).toLowerCase(), producto: !c.producto || c.producto === "Sin definir" ? "tu seguro" : c.producto,
    precio: c.precio ? "$" + Math.round(c.precio).toLocaleString("es-CO") : "tu cotización" };
}
async function mandar(r: any, tel: string, c: any): Promise<{ error: string; id?: string }> {
  if (!CEL.test(tel)) return { error: "Celular no válido" };
  const v = valores(c);
  if (r.accion === "plantilla") {
    const t = (await db.from("wa_plantilla").select("variables,simple").eq("nombre", r.plantilla).eq("idioma", r.idioma).maybeSingle()).data;
    if (!t?.simple || t.variables !== r.variables.length) return { error: "La plantilla no existe, lleva adjuntos o no tiene todas sus variables" };
    const nombres = r.variables.map((_: string, i: number) => String(i + 1)); // "=texto" es un texto fijo; lo demás, un dato del cliente
    return enviarPlantilla(tel, { meta_nombre: r.plantilla, idioma: r.idioma, variables: nombres }, Object.fromEntries(r.variables.map((x: string, i: number) => [String(i + 1), x.startsWith("=") ? x.slice(1) : v[x] ?? ""])));
  }
  const texto = r.texto.replace(/\{(nombre|producto|precio)\}/g, (_: string, k: string) => v[k]);
  const x = await fetch(`https://bot.api.woztell.com/sendResponses?accessToken=${encodeURIComponent(Deno.env.get("WOZTELL_TOKEN") ?? "")}`, { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ channelId: canal(), recipientId: "57" + tel, response: [{ type: "TEXT", text: texto }] }) });
  const j = await x.json().catch(() => ({})), uno = j.sendResult?.result?.[0];
  return !x.ok || j.ok !== 1 || uno?.error ? { error: `Woztell ${x.status} ${JSON.stringify(uno?.error ?? j).slice(0, 150)}` } : { error: "", id: uno?.messageEvent?.messageId };
}

Deno.serve(async (req) => {
  const origin = req.headers.get("origin") ?? "";
  const cors = { "Access-Control-Allow-Origin": ORIGENES.includes(origin) ? origin : ORIGENES[0], "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "content-type, authorization, apikey, x-client-info", "Content-Type": "application/json" };
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  const res = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: cors });
  const tarea = req.headers.get("x-tarea");
  if (!tarea) {
    const jwt = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
    const email = jwt.split(".").length === 3 ? (await db.auth.getUser(jwt)).data?.user?.email?.toLowerCase() : null;
    const emp = email ? (await db.from("empleado").select("rol").eq("email", email).eq("activo", true).maybeSingle()).data : null;
    if (emp?.rol !== "gerente") return res({ error: "Solo gerencia" }, 403);
    const b = await req.json().catch(() => ({}));
    const r = b.accion === "prueba" ? (await db.from("auto_regla").select("*").eq("id", String(b.regla_id ?? "")).maybeSingle()).data : null;
    if (!r) return res({ error: "Esa automatización no existe" }, 404);
    if (r.accion === "tarea") return res({ error: "Esta automatización crea una tarea; no envía mensajes" }, 400);
    const cel = await celularPruebas(db);
    if (!cel) return res({ error: SIN_CELULAR }, 400);
    const e = await mandar(r, cel, { nombre: "María Prueba", producto: "Autos", precio: 1850000 });
    return e.error ? res({ error: e.error }, 502) : res({ ok: true });
  }
  const k = (await db.from("config_interna").select("v").eq("k", "tareas_token").single()).data?.v;
  if (!k || tarea !== k) return res({ error: "no" }, 403);

  const bog = new Date(Date.now() - 5 * 36e5), hora = bog.getUTCHours(), hoy = bog.toISOString().slice(0, 10), out: Record<string, unknown> = {};
  if (bog.getUTCDay() === 0) return res({ ok: true, domingo: true });
  let cupo = POR_CORRIDA;
  for (const r of (await db.from("auto_regla").select("*").eq("activa", true).order("creado")).data ?? []) {
    if (hora < r.hora_desde || hora >= r.hora_hasta || cupo <= 0) continue;
    const { count } = await db.from("auto_envio").select("id", { count: "exact", head: true }).eq("regla_id", r.id).gte("creado", hoy + "T05:00:00Z");
    const { data: cs, error } = await db.rpc("auto_candidatos", { p_regla: r.id });
    if (error) { out[r.nombre] = error.message; continue; }
    let bien = 0, mal = 0;
    for (const c of (cs ?? []).slice(0, Math.max(0, Math.min(r.tope_dia - (count ?? 0), cupo)))) {
      // Primero se aparta el turno (único por regla, celular y caso): si dos corridas se cruzan, solo una envía.
      const { data: fila, error: ya } = await db.from("auto_envio").insert({ regla_id: r.id, tel: c.tel, caso: c.caso, persona_id: c.persona_id, estado: "enviando" }).select("id").single();
      if (ya) continue;
      cupo--;
      let e: { error: string; id?: string };
      if (r.accion === "tarea") {
        const v = valores(c), { error: te } = await db.from("tarea").insert({ persona_id: c.persona_id, asignada_a: r.empleado_id, titulo: `${r.texto.replace(/\{(nombre|producto|precio)\}/g, (_: string, x: string) => x === "nombre" ? c.nombre : v[x])} · ${c.tel}`.slice(0, 300), vence: hoy });
        e = { error: te?.message ?? "" };
      } else e = await mandar(r, c.tel, c).catch((x) => ({ error: String(x).slice(0, 150) }));
      e.error ? mal++ : bien++;
      await db.from("auto_envio").update({ estado: e.error ? "fallo" : r.accion === "tarea" ? "tarea" : "enviado", error: e.error || null, mensaje_id: e.id ?? null }).eq("id", fila.id);
      if (!e.error && c.persona_id && r.accion !== "tarea") await db.from("evento").insert({ persona_id: c.persona_id, canal: "crm", texto: `Automatización «${r.nombre}»: WhatsApp enviado` });
    }
    out[r.nombre] = { bien, mal };
  }
  return res({ ok: true, automatizar: out });
});
