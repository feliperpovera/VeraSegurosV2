// Avisos automáticos por etapas (tabla cobro_etapa: tipo + periodo + estilo + plantilla). Tipos: cartera (días desde la fecha límite de pago),
// renovacion y soat (días desde el vencimiento de la póliza) y cumpleanos (días desde el cumpleaños). Cada correo va personalizado.
// Cada etapa sale por los canales de cobro_etapa.canales: correo (Resend) y/o whatsapp (plantilla aprobada en Meta, enviada por Woztell).
// POST { accion: "vista" | "prueba", etapa, canal?: "correo" | "whatsapp" }  → gerente con sesión del CRM. La prueba usa datos ficticios y llega SOLO
//   al correo de quien la pide o, por WhatsApp, al celular de pruebas de gerencia (aviso_config.celular_pruebas).
// POST {} con cabecera x-tarea (cron diario) → envía la cola del día (vista aviso_cola, una fila por canal, sin las renovaciones retenidas por alza)
//   de las etapas ENCENDIDAS y anota cada canal por separado en cobro_aviso.
// Secretos: RESEND_API_KEY, WOZTELL_TOKEN.
import { createClient } from "jsr:@supabase/supabase-js@2";
import { CEL, celularPruebas, enviarPlantilla, parametros, SIN_CELULAR } from "../_shared/woztell.ts";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const ORIGENES = ["https://veraseguros.com", "https://www.veraseguros.com", "http://localhost:4173"];
const PRUEBAS = "pruebas@veraseguros.com", CEL_PRUEBAS = "3000000000"; // identidad de prueba: se anota en la bitácora pero nunca se le envía
const TOPE_DIA = 150; // ponytail: tope fijo de correos por corrida; subirlo si la cartera crece
const esc = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const titulo = (s: string) => s.toLowerCase().replace(/(^|\s)\p{L}/gu, (m) => m.toUpperCase());
const pesos = (n: number) => "$" + Math.round(n).toLocaleString("es-CO");
const fechaLarga = (iso: string) => new Date(iso + "T12:00:00Z").toLocaleDateString("es-CO", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

type Fila = { tipo?: string; nombre: string; email: string; telefono?: string; aseguradora?: string; ramo?: string; numero?: string; saldo?: number; pago_limite?: string; dias: number; asesor?: string; vence?: string; prima?: number; placa?: string };
export function variables(f: Fila) {
  const completo = titulo(String(f.nombre ?? "").trim()), primero = completo.split(" ")[0];
  const empresa = /\b(s\.?\s?a\.?\s?s|s\.\s?a|ltda|s\.?\s?en\s?c|e\.\s?u|cia|corp|inc)\.?$/i.test(completo);
  const plazo = f.dias < 0 ? `faltan ${-f.dias} día${f.dias === -1 ? "" : "s"}` : f.dias === 0 ? "vence hoy" : `venció hace ${f.dias} día${f.dias === 1 ? "" : "s"}`;
  const cartera = (f.tipo ?? "cartera") === "cartera";
  const v: Record<string, string> = { nombre: empresa ? completo : /\d/.test(primero) ? "cliente" : primero || "cliente", nombre_completo: completo,
    poliza: f.numero ?? "", ramo: f.ramo ?? "", aseguradora: f.aseguradora ?? "", saldo: f.saldo == null ? "" : pesos(f.saldo), fecha_limite: f.pago_limite ? fechaLarga(f.pago_limite) : "",
    dias: String(Math.abs(f.dias)), plazo, vence: f.vence ? fechaLarga(f.vence) : "", prima: f.prima ? pesos(f.prima) : "", placa: f.placa ?? "",
    asesor: f.asesor || (cartera ? "Equipo de cartera" : "Equipo Vera") };
  v.mensaje = cartera ? `Seguro: ${v.ramo} ${v.aseguradora}\nPóliza: ${v.poliza}\nValor a pagar: ${v.saldo}\nFecha límite: ${v.fecha_limite} (${plazo})\nPaga en línea: https://veraseguros.com/paga-tu-seguro/`
    : f.vence ? `Seguro: ${v.ramo} ${v.aseguradora}\nPóliza: ${v.poliza}${v.placa ? `\nPlaca: ${v.placa}` : ""}\nVence: ${v.vence} (${plazo})` : "";
  return v;
}
const llenar = (t: string, v: Record<string, string>) => t.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k) => v[k] ?? "");
function html(cuerpo: string, v: Record<string, string>) {
  const c = esc(llenar(cuerpo, v)).split(/\n{2,}/).map((p) => `<p>${p.replace(/\n/g, "<br>").replace(/(https:\/\/veraseguros\.com\/[^\s<]+)/g, '<a href="$1" style="color:#2d4777">$1</a>')}</p>`).join("");
  return `<div style="background:#f5f5f7;padding:24px 12px"><div style="font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;max-width:560px;margin:0 auto;background:#fff;border:1px solid #e2e3e8;border-radius:22px;padding:28px;color:#1d2433;font-size:15px;line-height:1.55">
  <img src="https://veraseguros.com/assets/logo-vera-wordmark.png" alt="Vera Seguros" width="120" style="display:block;margin:0 0 18px">${c}
  <p style="margin:18px 0"><a href="https://wa.me/573156705627" style="background:#25D366;color:#0b2217;padding:11px 20px;border-radius:980px;text-decoration:none;font-weight:600;display:inline-block">Escríbenos por WhatsApp</a></p>
  <p style="font-size:12px;color:#646a78;line-height:1.5;margin-top:24px;border-top:1px solid #e2e3e8;padding-top:14px">Vera Asesores Ltda., NIT 901.039.892-0, Medellín.</p></div></div>`;
}
async function correo(para: string, asunto: string, cuerpoHtml: string) {
  const r = await fetch("https://api.resend.com/emails", { method: "POST", headers: { authorization: `Bearer ${Deno.env.get("RESEND_API_KEY")}`, "content-type": "application/json" },
    body: JSON.stringify({ from: "Vera Seguros <cotizaciones@veraseguros.com>", reply_to: "info@veraseguros.com", to: [para], subject: asunto, html: cuerpoHtml }) });
  return r.ok ? "" : `${r.status} ${(await r.text()).slice(0, 160)}`;
}
async function armar(etapa: { plantilla: string }, f: Fila) {
  const p = (await db.from("plantilla").select("asunto,cuerpo").eq("canal", "correo").eq("nombre", etapa.plantilla).eq("activa", true).maybeSingle()).data;
  if (!p) return null;
  const v = variables(f);
  return { asunto: llenar(p.asunto ?? "Tu seguro con Vera", v), html: html(p.cuerpo, v) };
}
// Plantilla de WhatsApp de una etapa y por qué no se podría enviar ("" = lista). Solo salen las aprobadas en Meta y con las variables completas.
async function plantillaWa(nombre: string) {
  const t = (await db.from("plantilla").select("nombre,cuerpo,meta_nombre,idioma,variables,meta_estado,meta_variables,activa").eq("canal", "whatsapp").eq("nombre", nombre)
    .order("activa", { ascending: false }).limit(1)).data?.[0];
  const n = (t?.variables ?? []).length;
  const falta = !t ? `no hay plantilla de WhatsApp llamada "${nombre}"`
    : t.meta_estado !== "aprobada" ? `la plantilla de WhatsApp "${nombre}" no está aprobada en Meta (${t.meta_estado ?? "sin sincronizar"})`
    : t.meta_variables != null && t.meta_variables !== n ? `la plantilla de WhatsApp "${nombre}" lleva ${t.meta_variables} variables en Meta y tiene ${n} configuradas` : "";
  return { t, falta, apagada: !!t && !t.activa };
}

Deno.serve(async (req) => {
  const origin = req.headers.get("origin") ?? "";
  const cors = { "Access-Control-Allow-Origin": ORIGENES.includes(origin) ? origin : ORIGENES[0], "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "content-type, authorization, apikey, x-client-info", "Content-Type": "application/json" };
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  const res = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: cors });
  const b = await req.json().catch(() => ({}));

  // Cron: envía la cola de las etapas encendidas.
  const tarea = req.headers.get("x-tarea");
  if (tarea) {
    const k = (await db.from("config_interna").select("v").eq("k", "tareas_token").single()).data?.v;
    if (!k || tarea !== k) return res({ error: "no" }, 403);
    const cola = async (canal: string, tope: number) => (await db.from("aviso_cola").select("*").eq("activa", true).eq("retenido", false).eq("canal", canal).limit(tope)).data ?? [];
    let enviados = 0, fallas = 0, whatsapp = 0, omitidos = 0;
    for (const f of await cola("correo", TOPE_DIA)) {
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(f.email ?? "")) continue;
      const m = await armar(f, f as Fila);
      if (!m) continue;
      const error = f.email.toLowerCase() === PRUEBAS ? "" : await correo(f.email, m.asunto, m.html);
      await db.from("cobro_aviso").insert({ poliza_id: f.poliza_id, persona_id: f.persona_id, etapa: f.etapa, canal: "correo", resultado: error || "enviado" });
      error ? fallas++ : enviados++;
    }
    // WhatsApp: tope propio. Lo que no se puede enviar (sin celular, plantilla sin aprobar) queda anotado y no se reintenta hasta la siguiente repetición.
    const topeWa = Math.round(Number((await db.from("parametro").select("valor").eq("clave", "aviso_tope_whatsapp").maybeSingle()).data?.valor ?? 100));
    const plantillas = new Map<string, Awaited<ReturnType<typeof plantillaWa>>>();
    for (const f of topeWa > 0 ? await cola("whatsapp", topeWa) : []) {
      const nombre = f.plantilla_whatsapp || f.plantilla;
      if (!plantillas.has(nombre)) plantillas.set(nombre, await plantillaWa(nombre));
      const p = plantillas.get(nombre)!;
      const no = p.falta || (p.apagada ? `la plantilla de WhatsApp "${nombre}" está apagada` : "") || (CEL.test(f.telefono ?? "") ? "" : "sin celular válido");
      const prueba = f.telefono === CEL_PRUEBAS || (f.email ?? "").toLowerCase() === PRUEBAS;
      const r = no || prueba ? { error: "" } as { error: string; id?: string } : await enviarPlantilla(f.telefono, p.t!, variables(f as Fila));
      await db.from("cobro_aviso").insert({ poliza_id: f.poliza_id, persona_id: f.persona_id, etapa: f.etapa, canal: "whatsapp", resultado: no ? `no enviado: ${no}` : r.error || "enviado", mensaje_id: r.id ?? null });
      no ? omitidos++ : r.error ? fallas++ : whatsapp++;
    }
    await db.from("proceso_corrida").insert({ proceso: "cobro_automatico", fin: new Date().toISOString(), ok: fallas === 0, filas: enviados + whatsapp, error: fallas ? `${fallas} avisos fallaron` : null,
      detalle: { correo: enviados, whatsapp, omitidos } });
    return res({ enviados, whatsapp, omitidos, fallas });
  }

  // Gerente: ver o mandarse una prueba con datos ficticios.
  const jwt = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const email = jwt.split(".").length === 3 ? (await db.auth.getUser(jwt)).data?.user?.email?.toLowerCase() : null;
  const emp = email ? (await db.from("empleado").select("nombre,email,rol").eq("email", email).eq("activo", true).maybeSingle()).data : null;
  if (!emp || emp.rol !== "gerente") return res({ error: "Solo gerencia" }, 403);
  const etapa = (await db.from("cobro_etapa").select("*").eq("clave", String(b.etapa ?? "")).maybeSingle()).data;
  if (!etapa || !["vista", "prueba"].includes(b.accion)) return res({ error: "Etapa o acción no válida" }, 400);
  const dias = Math.min(Math.max(Math.round((etapa.dias_desde + Math.min(etapa.dias_hasta, etapa.dias_desde + 14)) / 2), -30), 60);
  const fecha = new Date(Date.now() - 5 * 3600e3 - dias * 864e5).toISOString().slice(0, 10), t = etapa.tipo;
  const ficticia: Fila = { tipo: t, nombre: "María Prueba Ejemplo", email: emp.email, dias, asesor: emp.nombre,
    ...(t === "cumpleanos" ? {} : { aseguradora: "SURA", ramo: t === "soat" ? "SOAT" : "Autos", numero: "900000000001", placa: "ABC123" }),
    ...(t === "cartera" ? { saldo: 1250000, pago_limite: fecha } : t === "cumpleanos" ? {} : { vence: fecha, prima: 1850000 }) };
  if (b.canal === "whatsapp") {
    const p = await plantillaWa(etapa.plantilla_whatsapp || etapa.plantilla), v = variables(ficticia);
    if (!p.t) return res({ error: p.falta }, 400);
    const ps = parametros(p.t.variables ?? [], v);
    if (b.accion === "vista") return res({ ok: true, canal: "whatsapp", plantilla: p.t.nombre, aviso: p.falta || (p.apagada ? "La plantilla está apagada: el envío diario no la usará." : null),
      texto: String(p.t.cuerpo ?? "").replace(/\{\{\s*(\d+)\s*\}\}/g, (_, i) => ps[i - 1]?.text ?? ""), variables: (p.t.variables ?? []).map((k: string, i: number) => `${k}: ${ps[i].text}`) });
    if (p.falta) return res({ error: "No se puede enviar: " + p.falta }, 400);
    const cel = await celularPruebas(db);
    if (!cel) return res({ error: SIN_CELULAR }, 400);
    const r = await enviarPlantilla(cel, p.t, v);
    return r.error ? res({ error: "No se pudo enviar: " + r.error }, 502) : res({ ok: true, para: "celular de pruebas" });
  }
  const m = await armar(etapa, ficticia);
  if (!m) return res({ error: `No hay plantilla de correo activa llamada "${etapa.plantilla}".` }, 400);
  if (b.accion === "vista") return res({ ok: true, ...m });
  const error = await correo(emp.email, `[PRUEBA · ${etapa.nombre}] ${m.asunto}`, m.html);
  return error ? res({ error: "No se pudo enviar: " + error }, 502) : res({ ok: true, para: emp.email });
});
