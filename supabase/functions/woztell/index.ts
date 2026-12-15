// API propia de Woztell (WhatsApp Business). Solo gerencia con sesión del CRM, o el cron con cabecera x-tarea. Nunca devuelve tokens.
// POST { accion }:
//   estado                      → si hay tokens, canal configurado, canales de la cuenta (nombre e id) y si hay celular de pruebas.
//   plantillas                  → plantillas de WhatsApp de la cuenta: nombre, idioma, categoría, estado en Meta, cuerpo y número de variables.
//   sincronizar                 → pone al día la tabla plantilla (canal whatsapp): estado en Meta de cada una y crea las que falten, APAGADAS. No borra ni enciende nada.
//   enviar_prueba { plantilla_id } → envía esa plantilla con datos ficticios SOLO al celular de pruebas de gerencia (aviso_config.celular_pruebas).
//   entrega { mensaje_id }      → enviado / entregado / leído / fallido de un mensaje (cobro_aviso.mensaje_id).
// Secretos: WOZTELL_TOKEN, WOZTELL_CANAL_TOKEN (ver _shared/woztell.ts).
import { createClient } from "jsr:@supabase/supabase-js@2";
import { canal, celularPruebas, enviarPlantilla, hayToken, openApi, plantillasMeta, SIN_CELULAR } from "../_shared/woztell.ts";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const ORIGENES = ["https://veraseguros.com", "https://www.veraseguros.com", "http://localhost:4173"];
const EJEMPLO: Record<string, string> = { nombre: "María", nombre_completo: "María Prueba Ejemplo", mensaje: "Este es un mensaje de prueba de Vera Seguros.", poliza: "900000000001", ramo: "Autos", aseguradora: "SURA",
  saldo: "$1.250.000", fecha_limite: "15 de enero de 2027", dias: "5", plazo: "faltan 5 días", vence: "15 de enero de 2027", prima: "$1.850.000", placa: "ABC123", asesor: "Equipo Vera" };
const fecha = (ms: unknown) => (ms ? new Date(Number(ms)).toISOString() : null);

async function sincronizar() {
  const { error, lista } = await plantillasMeta();
  if (error) return { error };
  const { data: mias } = await db.from("plantilla").select("id,nombre,meta_nombre,idioma").eq("canal", "whatsapp");
  const ahora = new Date().toISOString(), vistas = new Set<string>(), nombres = new Set((mias ?? []).map((m) => m.nombre));
  let creadas = 0, actualizadas = 0;
  for (const p of lista) {
    const meta = { meta_estado: p.estado, meta_categoria: p.categoria, meta_variables: p.variables, meta_revisado: ahora, ...(p.cuerpo ? { cuerpo: p.cuerpo } : {}) };
    const mismas = (mias ?? []).filter((m) => m.meta_nombre === p.nombre);
    // La del mismo idioma; si no, una local cuyo idioma no existe en Meta (p. ej. "es" guardado y "es_CO" aprobado) toma el idioma real.
    const mia = mismas.find((m) => m.idioma === p.idioma) ?? mismas.find((m) => !vistas.has(m.id) && !lista.some((o) => o.nombre === p.nombre && o.idioma === m.idioma));
    if (mia) { vistas.add(mia.id); actualizadas++; await db.from("plantilla").update({ ...meta, idioma: p.idioma }).eq("id", mia.id); continue; }
    const nombre = nombres.has(p.nombre) ? `${p.nombre} (${p.idioma})` : p.nombre;
    nombres.add(nombre); creadas++;
    await db.from("plantilla").insert({ canal: "whatsapp", nombre, meta_nombre: p.nombre, idioma: p.idioma, variables: [], activa: false, ...meta });
  }
  const faltan = (mias ?? []).filter((m) => !vistas.has(m.id));
  if (faltan.length) await db.from("plantilla").update({ meta_estado: "no_existe", meta_revisado: ahora }).in("id", faltan.map((m) => m.id));
  const por_estado: Record<string, number> = {};
  for (const p of lista) por_estado[p.estado] = (por_estado[p.estado] ?? 0) + 1;
  return { ok: true, en_woztell: lista.length, por_estado, creadas, actualizadas, no_existen_en_meta: faltan.map((m) => m.meta_nombre) };
}

Deno.serve(async (req) => {
  const origin = req.headers.get("origin") ?? "";
  const cors = { "Access-Control-Allow-Origin": ORIGENES.includes(origin) ? origin : ORIGENES[0], "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "content-type, authorization, apikey, x-client-info", "Content-Type": "application/json" };
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  const res = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: cors });
  const tarea = req.headers.get("x-tarea");
  if (tarea) {
    const k = (await db.from("config_interna").select("v").eq("k", "tareas_token").single()).data?.v;
    if (!k || tarea !== k) return res({ error: "no" }, 403);
  } else {
    const jwt = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
    const email = jwt.split(".").length === 3 ? (await db.auth.getUser(jwt)).data?.user?.email?.toLowerCase() : null;
    const emp = email ? (await db.from("empleado").select("rol").eq("email", email).eq("activo", true).maybeSingle()).data : null;
    if (emp?.rol !== "gerente") return res({ error: "Solo gerencia" }, 403);
  }
  const b = await req.json().catch(() => ({}));

  if (b.accion === "estado") {
    const c = await openApi(`{ apiViewer { channels(first: 100) { edges { node { _id name type on connected } } } } }`);
    const canales = (c.data?.apiViewer?.channels?.edges ?? []).map((e: any) => e.node).filter((n: any) => /whatsapp|waba/i.test(n.type ?? ""))
      .map((n: any) => ({ id: n._id, nombre: n.name, tipo: n.type, encendido: n.on, conectado: n.connected, es_el_de_envio: n._id === canal() }));
    return res({ ok: true, token: hayToken(), token_canal: !!Deno.env.get("WOZTELL_CANAL_TOKEN"), canal_envio: canal(), canales, canales_error: c.error || null, celular_pruebas: !!(await celularPruebas(db)) });
  }
  if (b.accion === "plantillas") {
    const { error, lista } = await plantillasMeta();
    return error ? res({ error }, 502) : res({ ok: true, plantillas: lista });
  }
  if (b.accion === "sincronizar") { const r = await sincronizar(); return res(r, r.error ? 502 : 200); }
  if (b.accion === "entrega") {
    const r = await openApi(`query ($c: ID!, $m: ID) { apiViewer { chat(channelId: $c, messageId: $m) { sentAt deliveredAt readAt failedAt errors } } }`, { c: canal(), m: String(b.mensaje_id ?? "") });
    const m = r.data?.apiViewer?.chat;
    if (r.error || !m) return res({ error: r.error || "Woztell no tiene ese mensaje" }, r.error ? 502 : 404);
    return res({ ok: true, estado: m.failedAt ? "fallido" : m.readAt ? "leído" : m.deliveredAt ? "entregado" : m.sentAt ? "enviado" : "en cola",
      enviado: fecha(m.sentAt), entregado: fecha(m.deliveredAt), leido: fecha(m.readAt), fallo: m.failedAt ?? null, error: m.errors ? JSON.stringify(m.errors).slice(0, 200) : null });
  }
  if (b.accion === "enviar_prueba") {
    const cel = await celularPruebas(db);
    if (!cel) return res({ error: SIN_CELULAR }, 400);
    const t = (await db.from("plantilla").select("nombre,meta_nombre,idioma,variables,meta_variables").eq("canal", "whatsapp").eq("id", String(b.plantilla_id ?? "")).maybeSingle()).data;
    if (!t) return res({ error: "Esa plantilla de WhatsApp no existe" }, 404);
    // Sin variables con nombre (recién sincronizada): se llenan tantas como tenga el cuerpo aprobado.
    const nombres: string[] = t.variables?.length ? t.variables : Array.from({ length: t.meta_variables ?? 0 }, (_, i) => String(i + 1));
    const r = await enviarPlantilla(cel, { ...t, variables: nombres }, Object.fromEntries(nombres.map((k) => [k, EJEMPLO[k] ?? `Prueba ${k}`])));
    return r.error ? res({ error: "No se pudo enviar: " + r.error }, 502) : res({ ok: true, para: "celular de pruebas", mensaje_id: r.id ?? null });
  }
  return res({ error: "Acción no válida" }, 400);
});
