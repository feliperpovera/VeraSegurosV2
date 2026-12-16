// Contraseñas del CRM: solo un gerente activo crea o cambia la contraseña de un empleado (por correo) o de "junta".
// POST { accion: "invitar", email } (gerente, o cabecera x-tarea): crea la cuenta si falta y manda al empleado un correo de un solo uso para que ponga su contraseña.
// POST { email | usuario, clave } con la sesión del gerente. La cuenta queda lista para entrar (sin correo de confirmación).
import { createClient } from "jsr:@supabase/supabase-js@2";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const ORIGENES = ["https://veraseguros.com", "https://www.veraseguros.com", "http://localhost:4173"];

async function idPorCorreo(email: string) {
  for (let page = 1; page <= 10; page++) {
    const { data } = await db.auth.admin.listUsers({ page, perPage: 200 });
    const u = data?.users.find((x) => x.email?.toLowerCase() === email);
    if (u) return u.id;
    if (!data || data.users.length < 200) return null;
  }
  return null;
}

Deno.serve(async (req) => {
  const origin = req.headers.get("origin") ?? "";
  const cors = { "Access-Control-Allow-Origin": ORIGENES.includes(origin) ? origin : ORIGENES[0], "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "content-type, authorization, apikey, x-client-info", "Content-Type": "application/json" };
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  const res = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: cors });
  const tarea = req.headers.get("x-tarea");
  const interno = !!tarea && tarea === (await db.from("config_interna").select("v").eq("k", "tareas_token").single()).data?.v;
  if (req.method !== "POST" || (!interno && !ORIGENES.includes(origin))) return res({ ok: false }, 403);

  const jwt = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const yo = jwt ? (await db.auth.getUser(jwt)).data?.user?.email?.toLowerCase() : null;
  const { data: g } = yo ? await db.from("empleado").select("id").eq("email", yo).eq("rol", "gerente").eq("activo", true).maybeSingle() : { data: null };
  if (!g && !interno) return res({ ok: false, error: "Solo acceso total" }, 403);

  const b = await req.json().catch(() => ({}));
  if (b.accion === "invitar") {
    const { data: e } = await db.from("empleado").select("email,nombre").eq("email", String(b.email ?? "").toLowerCase()).eq("activo", true).in("rol", ["gerente", "asesor"]).maybeSingle();
    if (!e) return res({ ok: false, error: "Ese correo no es de un empleado con acceso" }, 404);
    const existe = await idPorCorreo(e.email), tipo = existe ? "recovery" : "invite";
    const { data: l, error } = await db.auth.admin.generateLink({ type: tipo, email: e.email });
    if (error || !l.properties) { console.error(`invitar: ${error?.message}`); return res({ ok: false, error: "No se pudo crear la invitación" }, 500); }
    // El enlace abre el CRM y solo se gasta al pulsar el botón: los filtros de correo que abren enlaces no lo queman.
    const url = `https://veraseguros.com/crm/#invitacion=${l.properties.hashed_token}&t=${tipo}`;
    const r = await fetch("https://api.resend.com/emails", { method: "POST", headers: { authorization: `Bearer ${Deno.env.get("RESEND_API_KEY")}`, "content-type": "application/json" },
      body: JSON.stringify({ from: "Vera Seguros <cotizaciones@veraseguros.com>", to: [e.email], subject: "Crea tu contraseña del CRM de Vera Seguros",
        html: `<div style="font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;max-width:480px;margin:0 auto;padding:28px;color:#1d2433;font-size:15px;line-height:1.55"><img src="https://veraseguros.com/assets/logo-vera-wordmark.png" alt="Vera Seguros" width="120" style="display:block;margin:0 0 18px"><p>Hola ${e.nombre.replace(/[<>&"]/g, "")}:</p><p>Ya tienes usuario en el CRM de Vera Seguros. Tu usuario es <b>${e.email}</b>. Pulsa el botón y crea tu contraseña:</p><p style="margin:22px 0"><a href="${url}" style="background:#203152;color:#fff;padding:12px 22px;border-radius:980px;text-decoration:none;font-weight:600;display:inline-block">Crear mi contraseña</a></p><p style="color:#646a78">El enlace es personal, sirve una sola vez y vence pronto. Si ya venció, pídele a gerencia otro.</p></div>` }) });
    if (!r.ok) { console.error("resend", r.status); return res({ ok: false, error: "No se pudo enviar el correo" }, 502); }
    return res({ ok: true, nuevo: !existe });
  }
  const clave = typeof b.clave === "string" ? b.clave : "";
  if (clave.length < 10 || !/[A-Za-z]/.test(clave) || !/\d/.test(clave)) return res({ ok: false, error: "Mínimo 10 caracteres, con letras y números" });

  // A quién: un lector (junta) por usuario, o un empleado activo con acceso (no socios sin usuario) por correo.
  let email = "", lectorId = "";
  if (b.usuario) {
    const { data: l } = await db.from("lector").select("id,email").eq("usuario", String(b.usuario)).eq("activo", true).maybeSingle();
    if (l) { email = l.email; lectorId = l.id; }
  } else {
    const { data: e } = await db.from("empleado").select("email").eq("email", String(b.email ?? "").toLowerCase()).eq("activo", true).in("rol", ["gerente", "asesor"]).maybeSingle();
    if (e) email = e.email;
  }
  if (!email) return res({ ok: false, error: "Usuario no existe o no tiene acceso" }, 404);

  const id = await idPorCorreo(email);
  const { data, error } = id
    ? await db.auth.admin.updateUserById(id, { password: clave, email_confirm: true, user_metadata: { clave_creada: true, clave_propia: false } })
    : await db.auth.admin.createUser({ email, password: clave, email_confirm: true, user_metadata: { clave_creada: true, clave_propia: false } });
  if (error || !data.user) { console.error(`cuentas ${email}: ${error?.message}`); return res({ ok: false, error: "No se pudo guardar" }); }
  if (lectorId) await db.from("lector").update({ user_id: data.user.id }).eq("id", lectorId);
  return res({ ok: true });
});
