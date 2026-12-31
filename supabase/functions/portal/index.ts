// Portal de clientes (veraseguros.com/portal-clientes): el cliente escribe su cédula o NIT, recibe un código de 6 dígitos
// en el correo que tiene registrado en el CRM y ve sus seguros como tomador y como asegurado. Sin contraseñas.
// POST { accion: "codigo", documento } | { accion: "entrar", documento, codigo } | { accion: "datos" | "salir", sesion }
//    | { accion: "celular", sesion, celular } | { accion: "dato", sesion, campo: "direccion" | "ciudad", valor } | { accion: "correo_codigo", sesion, correo } | { accion: "correo_confirmar", sesion, correo, codigo }
//    | { accion: "solicitud", sesion, tipo: "modificacion" | "cancelacion" | "documento", poliza?, que, respuestas?, texto? } (prueba: Solicitudes en el portal)
// Cambiar el correo exige un código enviado al correo NUEVO (prueba que es suyo) y avisa al anterior.
// Solicitudes: el cliente pide un cambio, una cancelación o un documento; nace el ticket y la tarea de quien lleva ese seguro (SQL portal_solicitar)
// y aquí mismo ve en qué va. Las ve y las crea quien diga portal_puede_pedir: la identidad de prueba, o todos con parametro.portal_solicitudes = 1.
// Identidad de prueba (documento 1000000000): entra con el código fijo de config_interna.prueba_codigo y no se le envía correo.
// Prueba automática (tools/prueba-portal.mjs): con la ficha del puente en x-puente, { accion: "probar" } abre una sesión de esa identidad
// y { accion: "limpiar", desde } borra las solicitudes que creó desde esa hora.
// Maestro (empleado en la tabla "maestro", con su sesión del CRM en Authorization): { accion: "maestro_estado" | "maestro_codigo" } | { accion: "maestro_verificar", codigo }
//    | { accion: "maestro_entrar", documento } abre el portal de ese cliente sin código y lo deja anotado en portal_cambio.
// Secretos: RESEND_API_KEY. Tablas portal_codigo y portal_sesion (solo service role). Datos: función SQL portal_datos.
import { createClient } from "jsr:@supabase/supabase-js@2";
const LLAVE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const db = createClient(Deno.env.get("SUPABASE_URL")!, LLAVE);
const ORIGENES = ["https://veraseguros.com", "https://www.veraseguros.com", "http://localhost:4173"];
const MIN_CODIGO = 10, MIN_SESION = 15, INTENTOS = 5, MIN_MAESTRO = 720;
const TOPE = { doc15min: 3, docDia: 8, ipHora: 20 }; // códigos pedidos
const PRUEBA = "1000000000";
// Lo que escribe el cliente termina en una tarea y en el historial del CRM: se le quitan los signos < > y se recorta.
const linea = (v: unknown, max: number) => String(v ?? "").replace(/[<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
const NO_SE_PUDO: Record<string, string> = {
  apagado: "Las solicitudes desde el portal todavía no están disponibles. Escríbele a tu asesor.", tipo: "Elige qué necesitas.", que: "Elige qué necesitas.",
  poliza: "No encontramos ese seguro a tu nombre. Elige uno de la lista.", tomador: "Ese cambio lo pide quien tomó el seguro. Si lo necesitas, escríbele a tu asesor.",
  tope: "Ya registraste varias solicitudes hoy. Si es urgente, escríbenos por WhatsApp.", no: "No pudimos registrar tu solicitud.",
};
const GENERICO = "Si tu documento está registrado, te enviamos un código al correo que tenemos de ti. Revisa también la carpeta de correo no deseado.";

// Aseguradoras: nombre comercial, logo y portal de pagos (los mismos de veraseguros.com/companias).
const ASEG: Record<string, [string, string, string]> = {
  sura: ["SURA", "sura.png", "https://pagos.segurossura.com.co/"], bolivar: ["Seguros Bolívar", "bolivar.png", "https://www.segurosbolivar.com/medios-de-pago/pago-en-linea"],
  allianz: ["Allianz", "allianz.png", "https://www.allianz.co/clientes/todos-los-clientes/pagos.html"], axa: ["AXA Colpatria", "axa-colpatria.png", "https://www.axacolpatria.co/pagosenlinea/opcionespago"],
  hdi: ["HDI Seguros", "hdi.png", "https://portal.cliente.hdiseguros.com.co/"], sbs: ["SBS Seguros", "sbs.png", "https://www.sbseguros.co/servicio-al-cliente/alternativas-pagos"],
  solidaria: ["Aseguradora Solidaria", "solidaria.png", "https://aseguradorasolidaria.com.co/realiza-tus-pagos"], assist: ["Assist Card", "assist-card.png", "https://www.assistcard.com/co"],
  mapfre: ["Mapfre", "mapfre.png", "https://cotiza.mapfre.com.co/pagosWeb/"], zurich: ["Zurich", "zurich.png", "https://web.zurichseguros.com.co/zcc-pp-web-app/"],
  estado: ["Seguros del Estado", "estado.png", "https://portaldepago.segurosdelestado.com/seleccionar-recibo"], qualitas: ["Seguros Qualitas", "qualitas-v2.png", "https://www.qualitascolombia.com.co/pago-de-poliza"],
  mundial: ["Seguros Mundial", "mundial.png", "https://www.segurosmundial.com.co/pagos/"], colmena: ["Colmena Seguros", "colmena.png", "https://www.colmenaseguros.com/"],
  previsora: ["Previsora", "previsora.png", "https://previsora.gov.co/previpagos"],
};
function aseguradora(nombre: string) {
  const c = (nombre ?? "").normalize("NFKD").toLowerCase().replace(/[^a-z]/g, "");
  const k = Object.keys(ASEG).find((x) => c.includes(x));
  return k ? { clave: k, nombre: ASEG[k][0], logo: `logos/${ASEG[k][1]}`, pago: ASEG[k][2] } : { clave: "", nombre: nombre ?? "", logo: "", pago: "" };
}

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
const sha = async (t: string) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)));
async function hmac(t: string) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(LLAVE), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(t)));
}
const hace = (min: number) => new Date(Date.now() - min * 60000).toISOString();
const en = (min: number) => new Date(Date.now() + min * 60000).toISOString();
const cuantos = async (col: "doc" | "ip", v: string, min: number) =>
  (await db.from("portal_codigo").select("id", { count: "exact", head: true }).eq(col, v).gte("creado", hace(min))).count ?? 0;

async function aviso(para: string, asunto: string, texto: string) {
  const r = await fetch("https://api.resend.com/emails", { method: "POST", headers: { authorization: `Bearer ${Deno.env.get("RESEND_API_KEY")}`, "content-type": "application/json" },
    body: JSON.stringify({ from: "Vera Seguros <cotizaciones@veraseguros.com>", to: [para], subject: asunto,
      html: `<div style="font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;max-width:480px;margin:0 auto;padding:28px;color:#1d2433;font-size:15px;line-height:1.5"><img src="https://veraseguros.com/assets/logo-vera-wordmark.png" alt="Vera Seguros" width="120" style="display:block;margin:0 0 18px"><p>${texto}</p><p style="color:#646a78">Si no fuiste tú, escríbenos de inmediato por WhatsApp al 315 670 5627.</p></div>` }) });
  if (!r.ok) console.error("resend aviso", r.status);
}
async function correoCodigo(para: string, codigo: string, uso = "entrar al portal de clientes") {
  const html = `<div style="background:#f5f5f7;padding:24px 12px"><div style="font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;max-width:480px;margin:0 auto;background:#fff;border:1px solid #e2e3e8;border-radius:22px;padding:28px;color:#1d2433;font-size:15px;line-height:1.5">
  <img src="https://veraseguros.com/assets/logo-vera-wordmark.png" alt="Vera Seguros" width="120" style="display:block;margin:0 0 18px">
  <p style="margin:0 0 8px">Tu código para ${uso}:</p>
  <p style="font-size:34px;font-weight:700;letter-spacing:8px;margin:8px 0 14px">${codigo}</p>
  <p style="margin:0;color:#646a78">Vence en ${MIN_CODIGO} minutos y sirve una sola vez. Si no lo pediste, ignora este correo: nadie puede entrar sin él. Vera Seguros nunca te pedirá este código por teléfono ni por WhatsApp.</p>
  <p style="font-size:12px;color:#646a78;margin-top:24px;border-top:1px solid #e2e3e8;padding-top:14px">Vera Asesores Ltda., NIT 901.039.892-0, Medellín.</p></div></div>`;
  const r = await fetch("https://api.resend.com/emails", { method: "POST", headers: { authorization: `Bearer ${Deno.env.get("RESEND_API_KEY")}`, "content-type": "application/json" },
    body: JSON.stringify({ from: "Vera Seguros <cotizaciones@veraseguros.com>", to: [para], subject: `${codigo} es tu código de Vera Seguros`, html }) });
  if (!r.ok) console.error("resend", r.status, (await r.text()).slice(0, 200));
}

async function datos(doc: string, maestro = false) {
  const { data, error } = await db.rpc("portal_datos", { p_doc: doc });
  if (error || !data) throw new Error(error?.message ?? "sin datos");
  data.contacto = (await db.rpc("portal_contacto", { p_doc: doc })).data ?? { correo: "", celular: "" };
  // Solicitudes (prueba): quién puede pedir y lo que ya pidió. El usuario maestro las mira, pero no pide a nombre del cliente.
  data.puede_pedir = (await db.rpc("portal_puede_pedir", { p_doc: doc })).data === true;
  data.solicitudes = data.puede_pedir ? (await db.rpc("portal_solicitudes", { p_doc: doc })).data ?? [] : [];
  data.solo_ver = maestro;
  for (const p of data.polizas) { p.aseguradora = aseguradora(p.compania); p.compania = p.aseguradora.nombre; if (p.tomador) p.producto = [p.producto, `Tomador: ${p.tomador}`].filter(Boolean).join(" · "); }
  return data;
}
async function sesionDe(token: unknown) {
  if (typeof token !== "string" || token.length < 40) return null;
  const s = (await db.from("portal_sesion").select("hash,doc,vence,maestro").eq("hash", await sha(token)).maybeSingle()).data;
  return s && s.vence > new Date().toISOString() ? s : null;
}

// Quién es el maestro que llama: valida la sesión del CRM, que sea empleado activo y que esté en la tabla maestro.
async function maestroDe(req: Request) {
  const jwt = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const email = jwt.split(".").length === 3 ? (await db.auth.getUser(jwt)).data?.user?.email?.toLowerCase() : null;
  if (!email) return null;
  const e = (await db.from("empleado").select("id,email").eq("email", email).eq("activo", true).maybeSingle()).data;
  if (!e || !(await db.from("maestro").select("empleado_id").eq("empleado_id", e.id).maybeSingle()).data) return null;
  const sid = JSON.parse(atob(jwt.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).session_id as string | undefined;
  if (!sid) return null;
  const verificado = !!(await db.from("maestro_sesion").select("hasta").eq("session_id", sid).gt("hasta", new Date().toISOString()).maybeSingle()).data;
  return { id: e.id as string, email: e.email as string, sid, verificado };
}

Deno.serve(async (req) => {
  const origin = req.headers.get("origin") ?? "";
  const cors = { "Access-Control-Allow-Origin": ORIGENES.includes(origin) ? origin : ORIGENES[0], "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "content-type, authorization, apikey, x-client-info", "Content-Type": "application/json", "Cache-Control": "no-store", Vary: "Origin" };
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  const res = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: cors });
  if (req.method !== "POST" || !ORIGENES.includes(origin)) return res({ error: "No permitido" }, 403);
  const b = await req.json().catch(() => ({}));
  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "?";
  const doc = String(b.documento ?? "").replace(/\D/g, "");
  try {
    // ---------- Prueba automática: solo la identidad de prueba ----------
    const ficha = req.headers.get("x-puente");
    if (ficha !== null) {
      const huella = (await db.from("config_interna").select("v").eq("k", "ia_puente_hash").maybeSingle()).data?.v;
      if (ficha.length < 32 || !huella || (await sha(ficha)) !== huella) return res({ error: "Sin acceso" }, 403);
      if (b.accion === "probar") {
        const token = hex(crypto.getRandomValues(new Uint8Array(32)).buffer);
        await db.from("portal_sesion").insert({ hash: await sha(token), doc: PRUEBA, vence: en(MIN_SESION), ip });
        return res({ ok: true, sesion: token });
      }
      if (b.accion === "limpiar" && !isNaN(Date.parse(String(b.desde ?? "")))) return res((await db.rpc("portal_prueba", { p_accion: "limpiar", p_desde: new Date(String(b.desde)).toISOString() })).data ?? { error: "fallo" });
      return res({ error: "accion" }, 400);
    }
    if (String(b.accion ?? "").startsWith("maestro_")) {
      const m = await maestroDe(req);
      if (b.accion === "maestro_estado") return res({ maestro: !!m, verificado: !!m?.verificado });
      if (!m) return res({ error: "No permitido" }, 403);
      const clave = `maestro:${m.sid}`, mal = () => res({ error: "El código no es correcto o ya venció. Pide uno nuevo." }, 401);
      if (b.accion === "maestro_codigo") {
        if (await cuantos("doc", clave, 15) >= TOPE.doc15min || await cuantos("ip", ip, 60) >= TOPE.ipHora) return res({ error: "Ya pediste varios códigos. Espera unos minutos e inténtalo de nuevo." }, 429);
        const codigo = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, "0");
        await db.from("portal_codigo").update({ usado: true }).eq("doc", clave).eq("usado", false);
        await db.from("portal_codigo").insert({ doc: clave, hash: await hmac(`${clave}:${codigo}`), vence: en(MIN_CODIGO), ip });
        await correoCodigo(m.email, codigo, "entrar al CRM como usuario maestro");
        return res({ ok: true, correo: m.email.replace(/^(.).*(@.*)$/, "$1•••$2") });
      }
      if (b.accion === "maestro_verificar") {
        const c = (await db.from("portal_codigo").select("id,hash,intentos").eq("doc", clave).eq("usado", false).gt("vence", new Date().toISOString()).order("creado", { ascending: false }).limit(1).maybeSingle()).data;
        if (!c || !/^\d{6}$/.test(String(b.codigo ?? ""))) return mal();
        if (c.intentos >= INTENTOS) { await db.from("portal_codigo").update({ usado: true }).eq("id", c.id); return mal(); }
        if (c.hash !== await hmac(`${clave}:${b.codigo}`)) { await db.from("portal_codigo").update({ intentos: c.intentos + 1 }).eq("id", c.id); return mal(); }
        await db.from("portal_codigo").update({ usado: true }).eq("id", c.id);
        const { error } = await db.from("maestro_sesion").upsert({ session_id: m.sid, empleado_id: m.id, hasta: en(MIN_MAESTRO) });
        if (error) throw new Error(error.message);
        return res({ ok: true });
      }
      if (b.accion === "maestro_entrar") {
        if (!m.verificado) return res({ error: "Confirma primero tu código de usuario maestro." }, 401);
        if (!/^\d{5,12}$/.test(doc) || !((await db.rpc("portal_personas", { p_doc: doc })).data ?? []).length) return res({ error: "Ese documento no tiene portal: no aparece como tomador ni asegurado." }, 404);
        const token = hex(crypto.getRandomValues(new Uint8Array(32)).buffer);
        await db.from("portal_sesion").insert({ hash: await sha(token), doc, vence: en(MIN_SESION), ip, maestro: m.id });
        await db.from("portal_cambio").insert({ doc, campo: "ingreso_maestro", despues: m.email, ip });
        return res({ ok: true, sesion: token });
      }
      return res({ error: "No permitido" }, 400);
    }
    if (b.accion === "codigo") {
      if (!/^\d{5,12}$/.test(doc)) return res({ error: "Escribe tu número de documento completo, solo números." }, 400);
      if (await cuantos("ip", ip, 60) >= TOPE.ipHora || await cuantos("doc", doc, 15) >= TOPE.doc15min || await cuantos("doc", doc, 1440) >= TOPE.docDia)
        return res({ error: "Ya pediste varios códigos. Espera unos minutos e inténtalo de nuevo." }, 429);
      // La identidad de prueba entra con su código fijo y no recibe correo (su buzón no existe).
      const fijo = doc === PRUEBA ? ((await db.from("config_interna").select("v").eq("k", "prueba_codigo").maybeSingle()).data?.v as string | undefined) ?? null : null;
      const correo = doc === PRUEBA ? (fijo ? "prueba" : null) : (await db.rpc("portal_correo", { p_doc: doc })).data as string | null;
      const codigo = fijo ?? String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, "0");
      // Se registra el intento aunque el documento no exista: así el tope aplica igual y la respuesta no revela quién es cliente.
      await db.from("portal_codigo").update({ usado: true }).eq("doc", doc).eq("usado", false);
      await db.from("portal_codigo").insert({ doc, hash: correo ? await hmac(`${doc}:${codigo}`) : "-", vence: en(MIN_CODIGO), ip, usado: !correo });
      // El envío va en segundo plano: la respuesta tarda lo mismo exista o no el documento.
      if (correo && !fijo) { const envio = correoCodigo(correo, codigo), er = (globalThis as any).EdgeRuntime; if (er?.waitUntil) er.waitUntil(envio); else await envio; }
      return res({ ok: true, mensaje: GENERICO, minutos: MIN_CODIGO });
    }
    if (b.accion === "entrar") {
      const mal = () => res({ error: "El código no es correcto o ya venció. Pide uno nuevo." }, 401);
      if (!/^\d{5,12}$/.test(doc) || !/^\d{6}$/.test(String(b.codigo ?? ""))) return mal();
      const c = (await db.from("portal_codigo").select("id,hash,intentos").eq("doc", doc).eq("usado", false).gt("vence", new Date().toISOString()).order("creado", { ascending: false }).limit(1).maybeSingle()).data;
      if (!c) return mal();
      if (c.intentos >= INTENTOS) { await db.from("portal_codigo").update({ usado: true }).eq("id", c.id); return mal(); }
      if (c.hash !== await hmac(`${doc}:${b.codigo}`)) { await db.from("portal_codigo").update({ intentos: c.intentos + 1 }).eq("id", c.id); return mal(); }
      await db.from("portal_codigo").update({ usado: true }).eq("id", c.id);
      const token = hex(crypto.getRandomValues(new Uint8Array(32)).buffer);
      await db.from("portal_sesion").insert({ hash: await sha(token), doc, vence: en(MIN_SESION), ip });
      return res({ ...(await datos(doc)), sesion: token, minutos_sesion: MIN_SESION });
    }
    if (["datos", "salir", "celular", "dato", "correo_codigo", "correo_confirmar", "solicitud"].includes(b.accion)) {
      const s = await sesionDe(b.sesion);
      if (!s) return res({ error: "Tu sesión terminó." }, 401);
      if (b.accion === "solicitud") {
        if (s.maestro) return res({ error: "Estás viendo el portal como usuario maestro: las solicitudes las crea el cliente." }, 403);
        const tipo = String(b.tipo ?? ""), que = linea(b.que, 160), numero = linea(b.poliza, 40);
        const texto = String(b.texto ?? "").replace(/[<>]/g, " ").replace(/[^\S\n]+/g, " ").replace(/\n{3,}/g, "\n\n").trim().slice(0, 1500);
        const respuestas = (Array.isArray(b.respuestas) ? b.respuestas : []).slice(0, 12).map((p: unknown) => Array.isArray(p) ? [linea(p[0], 80), linea(p[1], 300)] : ["", ""]).filter(([k, v]: string[]) => k && v);
        if (!["modificacion", "cancelacion", "documento"].includes(tipo) || !que) return res({ error: NO_SE_PUDO.que }, 400);
        if (tipo === "modificacion" && texto.length < 5) return res({ error: "Cuéntanos qué quieres cambiar." }, 400);
        const detalle = [...respuestas.map(([k, v]: string[]) => k.endsWith("?") ? `${k} ${v}` : `${k.replace(/:$/, "")}: ${v}`), ...(texto ? [...(respuestas.length ? [""] : []), "Lo que escribió:", texto] : [])].join("\n");
        const { data: r, error } = await db.rpc("portal_solicitar", { p_doc: s.doc, p_tipo: tipo, p_numero: numero || null, p_d: { que, detalle, respuestas, texto }, p_ip: ip });
        if (error) throw new Error(error.message);
        if (!r?.ok) return res({ error: NO_SE_PUDO[r?.error] ?? NO_SE_PUDO.no }, r?.error === "tope" ? 429 : r?.error === "apagado" ? 403 : 400);
        return res({ ok: true, numero: r.numero ?? null, atiende: r.atiende ?? null, solicitudes: (await db.rpc("portal_solicitudes", { p_doc: s.doc })).data ?? [] });
      }
      if (b.accion === "celular") {
        const cel = String(b.celular ?? "").replace(/\D/g, "");
        if (!/^3\d{9}$/.test(cel)) return res({ error: "Escribe un celular de 10 dígitos que empiece por 3." }, 400);
        const { error } = await db.rpc("portal_actualizar", { p_doc: s.doc, p_campo: "telefono", p_valor: cel, p_ip: ip });
        if (error) throw new Error(error.message);
        return res({ ok: true, contacto: (await db.rpc("portal_contacto", { p_doc: s.doc })).data });
      }
      if (b.accion === "dato") {
        const valor = String(b.valor ?? "").replace(/\s+/g, " ").trim();
        if (!["direccion", "ciudad"].includes(b.campo) || valor.length < 3 || valor.length > 120 || /[<>]/.test(valor)) return res({ error: "Escribe un dato válido (entre 3 y 120 caracteres)." }, 400);
        const { error } = await db.rpc("portal_actualizar", { p_doc: s.doc, p_campo: b.campo, p_valor: valor, p_ip: ip });
        if (error) throw new Error(error.message);
        return res({ ok: true, contacto: (await db.rpc("portal_contacto", { p_doc: s.doc })).data });
      }
      if (b.accion === "correo_codigo" || b.accion === "correo_confirmar") {
        const nuevo = String(b.correo ?? "").trim().toLowerCase(), clave = `correo:${s.doc}`;
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(nuevo) || nuevo.length > 120) return res({ error: "Escribe un correo válido." }, 400);
        if (b.accion === "correo_codigo") {
          if (await cuantos("doc", clave, 60) >= TOPE.doc15min) return res({ error: "Ya pediste varios códigos. Espera unos minutos e inténtalo de nuevo." }, 429);
          const codigo = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, "0");
          await db.from("portal_codigo").update({ usado: true }).eq("doc", clave).eq("usado", false);
          await db.from("portal_codigo").insert({ doc: clave, hash: await hmac(`${clave}:${nuevo}:${codigo}`), vence: en(MIN_CODIGO), ip });
          await correoCodigo(nuevo, codigo);
          return res({ ok: true, mensaje: `Te enviamos un código a ${nuevo}. Escríbelo para confirmar el cambio.` });
        }
        const mal = () => res({ error: "El código no es correcto o ya venció. Pide uno nuevo." }, 401);
        const c = (await db.from("portal_codigo").select("id,hash,intentos").eq("doc", clave).eq("usado", false).gt("vence", new Date().toISOString()).order("creado", { ascending: false }).limit(1).maybeSingle()).data;
        if (!c || !/^\d{6}$/.test(String(b.codigo ?? ""))) return mal();
        if (c.intentos >= INTENTOS) { await db.from("portal_codigo").update({ usado: true }).eq("id", c.id); return mal(); }
        if (c.hash !== await hmac(`${clave}:${nuevo}:${b.codigo}`)) { await db.from("portal_codigo").update({ intentos: c.intentos + 1 }).eq("id", c.id); return mal(); }
        await db.from("portal_codigo").update({ usado: true }).eq("id", c.id);
        const { data: antes, error } = await db.rpc("portal_actualizar", { p_doc: s.doc, p_campo: "email", p_valor: nuevo, p_ip: ip });
        if (error) throw new Error(error.message);
        if (antes && String(antes).toLowerCase() !== nuevo && /@/.test(antes)) await aviso(antes, "Cambiaste tu correo en Vera Seguros", "El correo de tu portal de clientes de Vera Seguros se cambió. Desde ahora los códigos de ingreso llegan al correo nuevo.");
        return res({ ok: true, contacto: (await db.rpc("portal_contacto", { p_doc: s.doc })).data });
      }
      if (b.accion === "salir") { await db.from("portal_sesion").update({ vence: new Date().toISOString() }).eq("hash", s.hash); return res({ ok: true }); }
      return res(await datos(s.doc, !!s.maestro));
    }
    return res({ error: "No permitido" }, 400);
  } catch (e) {
    console.error("portal", (e as Error).message);
    return res({ error: "No pudimos completar la consulta. Inténtalo de nuevo en un momento." }, 500);
  }
});
