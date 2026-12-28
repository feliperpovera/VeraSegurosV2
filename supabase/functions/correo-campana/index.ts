// Campaña de correo con medición (primera: cierre_2026, aprobada por Felipe el 2026-12-22). Sale por el Outlook de Felipe Restrepo (config_interna.outlook_flujo).
// La lista se arma por SQL en campana_correo; aquí solo se envía y se mide. Cada fila se intenta UNA vez: si falla o queda en duda no se repite sola.
// GET ?c=<id> clic (lleva al cotizador con los datos llenos) · GET ?o=<id> apertura · POST con x-tarea: {modo:"ejemplo"} | {modo:"enviar", campana, n}
import { createClient } from "jsr:@supabase/supabase-js@2";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const FN = "https://cwfvqusyvfdohjmgefli.supabase.co/functions/v1", FELIPE = "feliperestrepo@veraseguros.com", UUID = /^[0-9a-f-]{36}$/;
const GIF = Uint8Array.from(atob("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"), (c) => c.charCodeAt(0));
const esc = (v: unknown) => String(v ?? "").replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch]!));
const primer = (d: any) => { const x = String((d.empresa ? d.empresa.saluda || d.empresa.rep?.nombre : d.nombre) || "").trim().split(/\s+/)[0]; return x && !/^(inversiones|conergy|grupo|sas)$/i.test(x) ? x[0].toUpperCase() + x.slice(1).toLowerCase() : ""; };
const asunto = (n: string) => `${n ? n + ", cierra" : "Cierra"} el 2026 con tu carro asegurado`;
const cotizador = (id: string, t: string) => `https://veraseguros.com/seguros/auto/?c=${id}.${t}&utm_source=correo&utm_medium=email&utm_campaign=autos_cierre_2026#cotizador`;
function html(d: any, vencida: boolean, u: Record<string, string>) {
  const n = primer(d);
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Vera Seguros</title></head>
<body style="margin:0;padding:0;background:#f5f5f7"><div style="display:none;max-height:0;overflow:hidden;opacity:0">Tus datos ya están listos: en 2 minutos ves los precios actualizados.</div>
<div style="padding:20px 12px"><div style="font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;max-width:520px;margin:0 auto;background:#ffffff;border-radius:22px;overflow:hidden;color:#1d2433;font-size:16px;line-height:1.55">
<a href="${u.cotizar}" style="display:block;text-decoration:none"><img src="https://veraseguros.com/assets/correo/cierra-2026.jpg" width="520" alt="Cierra el año con tu carro asegurado. Cotizar de nuevo" style="display:block;width:100%;height:auto;border:0;background:#203152;color:#ffffff;font-size:20px;font-weight:700"></a>
<div style="padding:26px 28px 28px">
<p style="margin:0 0 14px">Hola${n ? " " + esc(n) : ""},</p>
<p style="margin:0 0 14px">Soy Felipe Restrepo, de Vera Seguros. Hace unas semanas cotizaste el seguro todo riesgo para ${d.placa ? `la placa ${esc(d.placa)}` : "tu vehículo 0 km"}${vencida ? " y esos precios ya vencieron" : ""}.</p>
<p style="margin:0 0 20px">Es buen momento para volver a cotizar. Te ayudamos a tomar tu seguro al mejor precio que encontremos antes de que termine el 2026.</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 14px"><tr><td align="center" bgcolor="#25D366" style="border-radius:980px"><a href="${u.cotizar}" style="display:block;padding:16px 12px;color:#0b2217;text-decoration:none;font-weight:700;font-size:17px;line-height:1.2;border-radius:980px">Ver mis precios de hoy</a></td></tr></table>
<p style="margin:0 0 22px;text-align:center;font-size:15px">¿Prefieres que lo haga por ti? <a href="${u.wa}" style="color:#2d4777">Escríbeme por WhatsApp</a> o responde este correo.</p>
<p style="margin:0 0 22px">Un abrazo,<br><strong>Felipe Restrepo</strong><br><span style="color:#4b5263">Vera Seguros · Medellín</span></p>
<p style="font-size:12px;color:#646a78;line-height:1.5;border-top:1px solid #e2e3e8;padding-top:14px;margin:0">Recibes este correo porque cotizaste en veraseguros.com y autorizaste el contacto. Precios sujetos a inspección y aceptación de cada aseguradora. Vera Asesores Ltda., NIT 901.039.892-0, Medellín. <a href="${u.baja}" style="color:#2d4777">No recibir más correos</a>.</p>
</div></div></div><img src="${u.pixel}" width="1" height="1" alt="" style="display:block;border:0"></body></html>`;
}
Deno.serve(async (req) => {
  const q = new URL(req.url).searchParams, clic = q.get("c") ?? "", abre = q.get("o") ?? "";
  if (abre) {
    if (UUID.test(abre)) await db.rpc("campana_marca", { p_id: abre, p_que: "o" });
    return new Response(GIF, { headers: { "content-type": "image/gif", "cache-control": "no-store" } });
  }
  if (clic) {
    let destino = "https://veraseguros.com/seguros/auto/#cotizador"; // si algo falla, igual llega al cotizador
    if (UUID.test(clic)) {
      const { data: cot } = await db.rpc("campana_marca", { p_id: clic, p_que: "c" });
      const { data: c } = cot ? await db.from("auto_cotizacion").select("id,token").eq("id", cot).maybeSingle() : { data: null };
      if (c) destino = cotizador(c.id, c.token);
    }
    return new Response(null, { status: 302, headers: { location: destino, "cache-control": "no-store" } });
  }
  const { data: k } = await db.from("config_interna").select("v").eq("k", "tareas_token").single();
  if (req.method !== "POST" || !k?.v || req.headers.get("x-tarea") !== k.v) return new Response("no", { status: 403 });
  const { data: fl } = await db.from("config_interna").select("v").eq("k", "outlook_flujo").maybeSingle();
  if (!fl?.v) return Response.json({ error: "sin flujo de Outlook" }, { status: 500 });
  const b = await req.json().catch(() => ({})), ejemplo = b.modo === "ejemplo";
  if (!ejemplo && b.modo !== "enviar") return Response.json({ error: "modo" }, { status: 400 });
  // ejemplo: solo la identidad de prueba, siempre al correo de Felipe
  const { data: filas, error } = await db.from("campana_correo").select("id,email,vencida,cot:auto_cotizacion(id,token,datos)").eq("campana", ejemplo ? "ejemplo" : String(b.campana ?? "")).is("intento", null).order("id").limit(ejemplo ? 1 : Math.min(Number(b.n) || 1, 35));
  if (error) return Response.json({ error: error.message }, { status: 500 });
  let enviados = 0; const fallidos: string[] = [];
  for (const f of filas ?? []) {
    const c: any = f.cot, d = c.datos ?? {};
    const { data: toma } = await db.from("campana_correo").update({ intento: new Date().toISOString() }).eq("id", f.id).is("intento", null).select("id");
    if (!toma?.length) continue;
    const u = { cotizar: `${FN}/correo-campana?c=${f.id}`, pixel: `${FN}/correo-campana?o=${f.id}`, baja: `${FN}/autos-semanal?baja=${c.id}.${c.token}`,
      wa: `https://wa.me/573176678204?text=${encodeURIComponent(`Hola Felipe, quiero volver a cotizar el seguro todo riesgo${d.placa ? " de la placa " + d.placa : ""}.`)}` };
    try {
      const r = await fetch(fl.v, { method: "POST", headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(20_000),
        body: JSON.stringify({ para: ejemplo ? FELIPE : f.email, asunto: (ejemplo ? "[EJEMPLO] " : "") + asunto(primer(d)), html: html(d, f.vencida, u) }) });
      if (!r.ok) throw new Error(`${r.status} ${(await r.text()).slice(0, 120)}`);
      await db.from("campana_correo").update({ enviado: new Date().toISOString() }).eq("id", f.id); enviados++;
      // cuenta como el correo del día 16, para que el automático no le repita
      if (!ejemplo && d.tel) await db.from("auto_cotizacion").update({ correo_16d: new Date().toISOString() }).eq("datos->>tel", d.tel).is("correo_16d", null);
    } catch (e) { const m = String(e).slice(0, 160); fallidos.push(m); await db.from("campana_correo").update({ error: m }).eq("id", f.id); if (fallidos.length >= 3) break; }
    await new Promise((s) => setTimeout(s, 2000)); // Outlook acepta 30 por minuto
  }
  return Response.json({ enviados, fallidos });
});
