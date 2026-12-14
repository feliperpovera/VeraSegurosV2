// Cobro automático de cartera por etapas (tabla cobro_etapa: periodo + estilo + plantilla). Cada correo va personalizado
// con el nombre, el seguro, el número de póliza, el valor y la fecha límite.
// POST { accion: "vista" | "prueba", etapa }  → gerente con sesión del CRM. La prueba usa datos ficticios y llega SOLO al correo de quien la pide.
// POST {} con cabecera x-tarea (cron diario) → envía la cola del día (vista cobro_cola) de las etapas ENCENDIDAS y lo anota en cobro_aviso.
// Secretos: RESEND_API_KEY.
import { createClient } from "jsr:@supabase/supabase-js@2";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const ORIGENES = ["https://veraseguros.com", "https://www.veraseguros.com", "http://localhost:4173"];
const TOPE_DIA = 150; // ponytail: tope fijo de correos por corrida; subirlo si la cartera crece
const esc = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const titulo = (s: string) => s.toLowerCase().replace(/(^|\s)\p{L}/gu, (m) => m.toUpperCase());
const pesos = (n: number) => "$" + Math.round(n).toLocaleString("es-CO");
const fechaLarga = (iso: string) => new Date(iso + "T12:00:00Z").toLocaleDateString("es-CO", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

type Fila = { nombre: string; email: string; aseguradora: string; ramo: string; numero: string; saldo: number; pago_limite: string; dias: number; asesor?: string };
export function variables(f: Fila) {
  const completo = titulo(String(f.nombre ?? "").trim()), primero = completo.split(" ")[0];
  const empresa = /\b(s\.?\s?a\.?\s?s|s\.\s?a|ltda|s\.?\s?en\s?c|e\.\s?u|cia|corp|inc)\.?$/i.test(completo);
  const plazo = f.dias < 0 ? `faltan ${-f.dias} día${f.dias === -1 ? "" : "s"}` : f.dias === 0 ? "vence hoy" : `venció hace ${f.dias} día${f.dias === 1 ? "" : "s"}`;
  const v: Record<string, string> = { nombre: empresa ? completo : /\d/.test(primero) ? "cliente" : primero || "cliente", nombre_completo: completo,
    poliza: f.numero, ramo: f.ramo, aseguradora: f.aseguradora, saldo: pesos(f.saldo), fecha_limite: fechaLarga(f.pago_limite), dias: String(Math.abs(f.dias)), plazo,
    asesor: f.asesor || "Equipo de cartera" };
  v.mensaje = `Seguro: ${f.ramo} ${f.aseguradora}\nPóliza: ${f.numero}\nValor a pagar: ${v.saldo}\nFecha límite: ${v.fecha_limite} (${plazo})\nPaga en línea: https://veraseguros.com/paga-tu-seguro/`;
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
    const { data: cola } = await db.from("cobro_cola").select("*").eq("activa", true).limit(TOPE_DIA);
    let enviados = 0, fallas = 0;
    for (const f of cola ?? []) {
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(f.email ?? "")) continue;
      const m = await armar(f, f as Fila);
      if (!m) continue;
      const error = await correo(f.email, m.asunto, m.html);
      await db.from("cobro_aviso").insert({ poliza_id: f.poliza_id, etapa: f.etapa, canal: "correo", resultado: error || "enviado" });
      error ? fallas++ : enviados++;
    }
    await db.from("proceso_corrida").insert({ proceso: "cobro_automatico", fin: new Date().toISOString(), ok: fallas === 0, filas: enviados, error: fallas ? `${fallas} correos fallaron` : null });
    return res({ enviados, fallas });
  }

  // Gerente: ver o mandarse una prueba con datos ficticios.
  const jwt = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const email = jwt.split(".").length === 3 ? (await db.auth.getUser(jwt)).data?.user?.email?.toLowerCase() : null;
  const emp = email ? (await db.from("empleado").select("nombre,email,rol").eq("email", email).eq("activo", true).maybeSingle()).data : null;
  if (!emp || emp.rol !== "gerente") return res({ error: "Solo gerencia" }, 403);
  const etapa = (await db.from("cobro_etapa").select("*").eq("clave", String(b.etapa ?? "")).maybeSingle()).data;
  if (!etapa || !["vista", "prueba"].includes(b.accion)) return res({ error: "Etapa o acción no válida" }, 400);
  const dias = Math.min(Math.max(Math.round((etapa.dias_desde + Math.min(etapa.dias_hasta, etapa.dias_desde + 14)) / 2), -30), 60);
  const limite = new Date(Date.now() - 5 * 3600e3 - dias * 864e5).toISOString().slice(0, 10);
  const m = await armar(etapa, { nombre: "María Prueba Ejemplo", email: emp.email, aseguradora: "SURA", ramo: "Autos", numero: "900000000001", saldo: 1250000, pago_limite: limite, dias, asesor: emp.nombre });
  if (!m) return res({ error: `No hay plantilla de correo activa llamada "${etapa.plantilla}".` }, 400);
  if (b.accion === "vista") return res({ ok: true, ...m });
  const error = await correo(emp.email, `[PRUEBA · ${etapa.nombre}] ${m.asunto}`, m.html);
  return error ? res({ error: "No se pudo enviar: " + error }, 502) : res({ ok: true, para: emp.email });
});
