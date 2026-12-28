// Cotizador de autos con la API de Agente Motor. La API Key vive solo aquí (secretos AGM_API_KEY y AGM_TENANT).
// Acciones (POST JSON desde veraseguros.com): ciudades, marcas, referencias, vehiculos, sms, cotizar, ofertas.
// Agente Motor llama a ?cb=<id>.<token> con cada oferta (policy_list) o error (error_message).
import { createClient } from "jsr:@supabase/supabase-js@2";
import * as qualitas from "../_shared/qualitas.ts";
import { COBERTURA, cubre, textual } from "../_shared/coberturas.ts";
import { enIdioma } from "../_shared/en.ts";
import { codigoWaOk, enviarCodigoWa } from "../_shared/codigo_wa.ts";
const ORIGENES = ["https://veraseguros.com", "https://www.veraseguros.com", "http://localhost:4173"];
const API = "https://apipro.agentemotor.com";
const SUPA = Deno.env.get("SUPABASE_URL")!;
const TENANT = Deno.env.get("AGM_TENANT") ?? "";
// Valor asegurado que el cliente web elige antes de cotizar: 5 o 10% por debajo de Fasecolda (máximo 10%, también en la base: auto_cotizacion_pct_max). El CRM va siempre al 100%.
const PCTS = [5, 10];
// Aseguradoras con el mismo nombre para comparar (HDI llega como Liberty, AXA como Colpatria).
const canon = (v: unknown) => norm(v).replace(/^liberty.*/, "hdi").replace(/.*colpatria.*|^axa.*/, "axa").replace(/.*del estado.*|^estado$/, "estado");
const CIAS = ["sura", "bolivar", "hdi", "allianz", "axa", "mapfre", "sbs", "zurich", "qualitas", "solidaria", "estado"];
const AVISO_COTIZACIONES = 50; // aviso interno (no bloquea) cada 50 cotizaciones pagadas en el día: cada una cuesta ~$4.790
const VIGENCIA_DIAS = 29; // tope: cada oferta trae su vencimiento (offer_expiration_date, ~29 días); mientras esté vigente no se vuelve a pagar la misma cotización
// Rechazos de la aseguradora por el riesgo frente a fallas técnicas (caídas, tiempos): marca el motivo; ya no se reintenta para no pagar otra comparativa.
const NO_REINTENTAR = /pol[ií]tica|asegurable|no aplica|no v[aá]lid|rechaz|antig[uü]edad|valor|edad|zona|uso|cilindraj/i;
const db = createClient(SUPA, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

let tok = "", tokVence = 0;
// Cotizar exige el access_token de /authentication; la API Key sola solo abre las consultas (marcas, ciudades).
async function token() {
  if (tok && Date.now() < tokVence) return tok;
  const llave = (Deno.env.get("AGM_API_KEY") ?? "").trim(), usuario = (Deno.env.get("AGM_USER") ?? "info@veraseguros.com").trim();
  const r = await fetch(`${API}/app/co/customers/authentication`, { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ username: usuario, password: (Deno.env.get("AGM_PASS") ?? llave).trim(), tenant: TENANT }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) { console.error(`auth ${r.status} ${JSON.stringify(j).slice(0, 200)} user=${Deno.env.get("AGM_USER") ? "si" : "no"}/${usuario.length} pass=${Deno.env.get("AGM_PASS") ? "AGM_PASS" : "AGM_API_KEY"}/${llave.length}`); return llave; }
  tok = j.access_token; tokVence = Date.now() + 45 * 60_000; // ponytail: TTL fijo; leer expires_in si la API lo trae
  return tok;
}
async function agm(path: string, init: RequestInit = {}) {
  const r = await fetch(API + path, { ...init, headers: { "content-type": "application/json", authorization: `Bearer ${await token()}`, ...(init.headers ?? {}) } });
  const body = await r.json().catch(() => null);
  if (r.status >= 400) console.error(`agm ${path.split("?")[0]} ${r.status} ${JSON.stringify(body).slice(0, 200)} tenant=${TENANT}`);
  return { status: r.status, body };
}
// Reserva desde 2026-12-16: las páginas piden el código por WhatsApp (_shared/codigo_wa.ts) o correo.
// Verificación por SMS con Twilio Verify (secretos TWILIO_SID, TWILIO_TOKEN, TWILIO_VERIFY_SID). Sin secretos no se cotiza.
async function verify(path: string, form: Record<string, string>) {
  const r = await fetch(`https://verify.twilio.com/v2/Services/${(Deno.env.get("TWILIO_VERIFY_SID") ?? "").trim()}/${path}`, { method: "POST",
    headers: { authorization: "Basic " + btoa(`${(Deno.env.get("TWILIO_SID") ?? "").trim()}:${(Deno.env.get("TWILIO_TOKEN") ?? "").trim()}`), "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(form) });
  if (!r.ok) console.error(`twilio ${path} ${r.status} ${(await r.text()).slice(0, 300)} sid=${(Deno.env.get("TWILIO_SID") ?? "").trim().slice(0, 2)}/${(Deno.env.get("TWILIO_SID") ?? "").trim().length} token=${!!Deno.env.get("TWILIO_TOKEN")} verify=${(Deno.env.get("TWILIO_VERIFY_SID") ?? "").slice(0, 2)}`);
  return r.ok ? await r.json() : null;
}
const txt = (v: unknown, n = 80) => (typeof v === "string" ? v.trim().slice(0, n) : "");
// Código por correo (alternativa sin costo al SMS; receta del portal de clientes): 6 dígitos, solo se guarda su HMAC, 10 min, 5 intentos.
const MIN_CODIGO = 10, INTENTOS = 5;
async function hmac(t: string) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return Array.from(new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(t))), (b) => b.toString(16).padStart(2, "0")).join("");
}
// Ambiente de prueba (pedido de Felipe, 2026-12-13): este correo + este celular entran con el código fijo de config_interna.prueba_codigo
// (no se envía SMS ni correo). La cotización queda en estado "prueba" con ofertas copiadas de una real reciente: no paga Agentemotor,
// no dispara correos, WhatsApp, avisos al equipo ni expedición. Ver memoria «ambiente-de-prueba».
const PRUEBA = { correo: "pruebas@veraseguros.com", tel: "3000000000" };
const esPrueba = (correo: unknown, tel: unknown) => String(correo ?? "").trim().toLowerCase() === PRUEBA.correo && String(tel ?? "").replace(/\D/g, "").slice(-10) === PRUEBA.tel;
const codigoPrueba = async () => (await db.from("config_interna").select("v").eq("k", "prueba_codigo").maybeSingle()).data?.v ?? null;
const correoValido = (e: string) => /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(e);
async function codigoCorreoOk(correo: string, codigo: string) {
  const { data: c } = await db.from("auto_codigo").select("id,hash,intentos").eq("correo", correo).eq("usado", false).gt("vence", new Date().toISOString()).order("creado", { ascending: false }).limit(1).maybeSingle();
  if (!c || !/^\d{6}$/.test(codigo)) return false;
  if (c.intentos >= INTENTOS) { await db.from("auto_codigo").update({ usado: true }).eq("id", c.id); return false; }
  if (c.hash !== await hmac(`${correo}:${codigo}`)) { await db.from("auto_codigo").update({ intentos: c.intentos + 1 }).eq("id", c.id); return false; }
  await db.from("auto_codigo").update({ usado: true }).eq("id", c.id);
  return true;
}
// Empleado activo del CRM (sesión de Supabase Auth): cotiza sin SMS y sin límite por IP.
async function empleado(req: Request) {
  const jwt = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!jwt) return null;
  const { data } = await db.auth.getUser(jwt);
  const email = data?.user?.email?.toLowerCase();
  if (!email) return null;
  const { data: e } = await db.from("empleado").select("email").eq("email", email).eq("activo", true).maybeSingle();
  return e?.email ?? null;
}
// Firma del callback de Agentemotor: HMAC-SHA256(tareas_token, id.token). El navegador solo conoce el token, no la firma.
async function firma(id: string, t: string) {
  const { data: k } = await db.from("config_interna").select("v").eq("k", "tareas_token").single();
  if (!k?.v) return "";
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(k.v), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return Array.from(new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${id}.${t}`))), (b) => b.toString(16).padStart(2, "0")).join("");
}
const sha = async (s: string) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))), (b) => b.toString(16).padStart(2, "0")).join("");

// Nivel por coberturas (códigos iguales en todas las aseguradoras de Agentemotor):
// Premium = cubre pérdida parcial (DEBPPD); Esencial = cubre pérdida total (DEBPTD); Básica = solo responsabilidad civil.
function nivel(cob: any[]) {
  const t = (tag: string) => cob.find((c) => c.coverage_tag === tag)?.description;
  return cubre(t("DEBPPD")) || cubre(t("DEBPPH")) ? "Premium" : cubre(t("DEBPTD")) || cubre(t("DEBPTH")) || cubre(t("PERTOT")) ? "Esencial" : "Básica";
}
// Nivel comercial de cada plan dentro de su aseguradora (los nombres de plan no cambian). Clave: "aseguradora|plan" normalizado.
// Planes que no estén aquí usan la regla por coberturas de nivel().
const PLANES: Record<string, string> = {
  "qualitas|qualitas - base": "Básica", "qualitas|qualitas - plus": "Esencial", "qualitas|qualitas - amplia": "Premium",
  "allianz|autos esencial": "Básica", "allianz|autos esencial + totales": "Esencial", "allianz|autos plus": "Premium",
  "liberty|ligero": "Básica", "liberty|integral": "Esencial", "liberty|premium": "Premium",
  "zurich|esencial": "Básica", "zurich|plus": "Esencial", "zurich|premium": "Premium",
  "bolivar|clasica": "Básica", "bolivar|standard": "Esencial", "bolivar|premium": "Premium",
  "solidaria|particular familiar plus": "Básica", "solidaria|particular familiar premium": "Esencial", "solidaria|particular familiar elite": "Premium",
  "sura|sura - clasico": "Esencial", "sura|sura - global": "Premium",
  "mapfre|super trebol": "Premium", "mapfre|para la mujer": "Premium",
  "colpatria|au plus nuevo": "Premium", "sbs|full": "Premium",
  // Mundial cobra hasta 20% y 40% de deducible en pérdida total: nunca Premium (Felipe, 2026-12-15).
  "mundial|rodando contigo 1": "Esencial", "mundial|rodando contigo 2": "Esencial", "mundial|rodando contigo 3": "Esencial",
};
const norm = (v: unknown) => String(v ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim();
// Solo lo que la página necesita mostrar de cada oferta.
function oferta(d: any) {
  const p = d?.products?.[0] ?? {}, cob = p.coverages ?? [];
  return { id: d?.id_db ?? null, aseguradora: p.manufacturer ?? "", plan: p.name ?? "", logo: p.logo ?? "", precio: d?.total_price ?? p.price ?? null,
    nivel: PLANES[`${norm(p.manufacturer)}|${norm(p.name)}`] ?? nivel(cob),
    cuotas: d?.financing_installments ?? "", pdf: d?.document_reference?.url ?? "", recomendada: d?.view_status === "Recomendado", vence: d?.offer_expiration_date ?? null,
    coberturas: cob.filter((c: any) => (c.coverage ?? c.description_tag) && !c.is_product_tag && !/^PRODUCT_NAME/.test(c.coverage_tag ?? "") && !/^https?:/.test(String(c.description)))
      .map((c: any) => ({ tag: c.coverage_tag, grupo: c.group, cobertura: c.coverage ?? c.description_tag, valor: c.description }))
      // Valor que asegura de verdad cada aseguradora: Agentemotor aplica el límite de cada una.
      .concat(Number(d?.amount_quoted) > 0 ? [{ tag: "VALASE", grupo: "Valor", cobertura: "Valor asegurado del vehículo", valor: peso(Number(d.amount_quoted)) }] : []) };
}

// PDF de la aseguradora: Agentemotor lo deja en una carpeta temporal; se copia al bucket privado cotizaciones-pdf.
async function guardarPdf(id: string, o: any) {
  if (!/^https:\/\/agm-storage-pro\.s3\.[\w-]+\.amazonaws\.com\//.test(o.pdf ?? "")) return "";
  try {
    const r = await fetch(o.pdf, { signal: AbortSignal.timeout(15_000) });
    if (!r.ok || !/pdf/i.test(r.headers.get("content-type") ?? "")) return "";
    const ruta = `${id}/${String(o.id ?? crypto.randomUUID()).replace(/\W/g, "")}.pdf`;
    const { error } = await db.storage.from("cotizaciones-pdf").upload(ruta, await r.arrayBuffer(), { contentType: "application/pdf", upsert: true });
    return error ? "" : ruta;
  } catch (e) { console.error(`pdf aseguradora ${e}`); return ""; }
}
// Tabla de condiciones (CSV para Excel): una fila por cobertura y una columna por oferta, con el enlace al PDF de cada aseguradora.
function tablaCsv(c: any, ofertas: any[]) {
  const celda = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""').replace(/\s+/g, " ").trim()}"`;
  const nombres: string[] = [];
  for (const o of ofertas) for (const x of o.coberturas ?? []) if (x.tag !== "VALASE" && !nombres.includes(x.cobertura)) nombres.push(x.cobertura);
  const valor = (o: any, n: string) => (o.coberturas ?? []).find((x: any) => x.cobertura === n)?.valor ?? "—";
  const pdf = (o: any) => o.pdf_vera || o.pdf ? `${SUPA}/functions/v1/autos?pdf=${c.id}.${c.token}&o=${o.id}` : "—";
  const filas = [
    ["Aseguradora", ...ofertas.map((o) => o.aseguradora)], ["Plan", ...ofertas.map((o) => o.plan)], ["Nivel", ...ofertas.map((o) => o.nivel)],
    ["Precio anual", ...ofertas.map((o) => o.precio ? peso(o.precio) : "—")], ["Cuotas", ...ofertas.map((o) => String(o.cuotas ?? "").replace(/^.*::\s*/, "") || "—")],
    ["Valor asegurado", ...ofertas.map((o) => valor(o, (o.coberturas ?? []).find((x: any) => x.tag === "VALASE")?.cobertura ?? ""))],
    ...nombres.map((n) => [n, ...ofertas.map((o) => valor(o, n))]), ["PDF de la aseguradora", ...ofertas.map(pdf)],
  ];
  const d = c.datos ?? {};
  return "\uFEFF" + [[`Condiciones de todas las ofertas · ${d.nombre ?? ""} ${d.apellido ?? ""} · ${d.placa || "0 km"} · Vera Seguros`], ...filas].map((f) => f.map(celda).join(";")).join("\r\n");
}
async function callback(req: Request, cb: string) {
  const [id, f] = cb.split(".");
  const { data: c } = await db.from("auto_cotizacion").select("id,token,creado,uso:datos->>uso,veh:respuesta->data->insurable_objects->0->vehicle").eq("id", id).maybeSingle();
  // Antes del 2026-12-03 el callback llevaba el token del cliente: se acepta solo para esas cotizaciones en vuelo.
  const ok = !!c && !!f && (f === await firma(c.id, c.token) || (c.token === f && c.creado < "2026-12-03"));
  if (!ok) return new Response("no", { status: 403 });
  const b = await req.json().catch(() => null);
  if (b?.event_name === "policy_list") {
    // La guía muestra data como lista, pero puede llegar como texto JSON o envuelta en { policy_list: [...] }.
    let d = b.data;
    if (typeof d === "string") try { d = JSON.parse(d); } catch { /* queda texto */ }
    if (d?.policy_list) d = d.policy_list;
    const lista = (Array.isArray(d) ? d : [d]).map((x: any) => x?.products ? x : x?.data?.products ? x.data : x?.policy ?? x?.offer ?? x) // real: [{ name: "update-policy", data: {...} }]
      .filter((x: any) => x && typeof x === "object" && x.view_status !== "Invisible");
    const todas = lista.map((x: any) => ({ cotizacion_id: id, evento: "oferta", data: oferta(x) })).filter((f: any) => f.data.aseguradora);
    // Política de la agencia: no vendemos seguro por kilómetro. No se guarda y se oculta en Agentemotor (así no sale en su PDF comparativo).
    const filas = todas.filter((f: any) => !POR_KM.test(f.data.plan ?? ""));
    await Promise.all(filas.map(async (f: any) => { f.data.pdf_vera = await guardarPdf(id, f.data); }));
    if (filas.length) await db.from("auto_oferta").insert(filas);
    const taxi = esTaxi(c.veh, c.uso);
    for (const f of todas) if (f.data.id && (POR_KM.test(f.data.plan ?? "") || malaTaxi(taxi, f.data))) await agm("/app/co/customers/update_view_status", { method: "POST", body: JSON.stringify({ sale_order: String(f.data.id), view_status: "Oculta", tenant: TENANT }) }).catch((e) => console.error(`ocultar km ${e}`));
    if (!todas.length) console.error(`callback sin ofertas legibles ${JSON.stringify(b).slice(0, 600)}`);
  } else if (b?.event_name === "error_message") {
    const e = b.data?.error ?? {};
    const motivo = `${e.status ?? ""} ${e.message ?? ""}`;
    await db.from("auto_oferta").insert({ cotizacion_id: id, evento: "error", data: { aseguradora: e.insurer ?? "", estado: e.status ?? "", mensaje: String(e.message ?? "").slice(0, 200),
      tecnico: !NO_REINTENTAR.test(motivo) } });
  }
  return new Response("ok");
}

// Sala del WebSocket de Agentemotor (wss://www.agm-dev.com/websocket/) para avisar al cotizador apenas llega cada oferta.
const canal = (id: string) => `vera-${id}@${TENANT}`;
function cuerpo(id: string, f: string, d: any) {
  const vehicle: any = d.ceroKm || !d.placa
    ? { plate: "", model: d.modelo, codification: { code: d.fasecolda }, vehicle_risk: { in_agency: d.ceroKm } }
    : d.fasecolda && d.modelo ? { plate: d.placa, model: d.modelo, force: "code", codification: { code: d.fasecolda } } // placa sin datos en Agentemotor
    : { plate: d.placa };
  if (d.valor) vehicle.vehicle_risk = { in_agency: false, commercial_price: d.valor }; // valor que eligió el cliente
  if (d.factura) vehicle.vehicle_risk = { in_agency: true, commercial_price: d.factura }; // 0 km: se cotiza y se expide por el valor de la factura
  // Pesados y servicio público: según la guía de Agentemotor van dentro de vehicle_risk (fuera de ahí se ignoran y la placa pública se rechaza).
  if (d.uso || d.placa_tipo === "publico") vehicle.vehicle_risk = { ...(vehicle.vehicle_risk ?? { in_agency: false }), ...(d.uso ? { use_type: d.uso } : {}), ...(d.placa_tipo === "publico" ? { plate_type: "publico" } : {}) };
  const utm = d.utm ?? {}, e = d.empresa;
  // Agentemotor nunca recibe el correo del cliente: le mandaba solo una «bienvenida» con planes por kilómetro. Al cliente le escriben únicamente autos y autos-renovacion.
  const contacto = [{ contact_tag: "principal", contact_info: { email: "comunicaciones@veraseguros.com", phone: d.tel, ubication: { ...(e?.direccion ? { address_line1: e.direccion } : {}), place: { city_code: d.ciudad, country_code: "170" } } } }];
  const persona = (x: any) => ({ identification_type: "CC", identification_number: x.doc, firstname: x.nombre, lastname: x.apellido, gender: d.genero, birht_date: d.nac, contact_data: contacto });
  // Persona jurídica: la empresa es el asegurado (NIT con dígito de verificación) y el representante legal va como conductor (lo exige Agentemotor).
  const parties = e ? [{ party_rol: "Asegurado", party_type: "organization", organization: { name: e.razon, identification_type: "NIT", identification_number: e.nit + e.dv, contact_data: contacto } },
    { party_rol: "Conductor", party_type: "person", person: persona(e.rep) }] : [{ party_rol: "Asegurado", party_type: "person", person: persona(d) }];
  return { name: "event-create-quote",
    tenant_data: { name: TENANT, campaign: { campaign: txt(utm.campaign) || "web", medium: txt(utm.medium) || "cotizador", source: txt(utm.source) || "veraseguros.com" } },
    callback: { url_callback: `${SUPA}/functions/v1/autos?cb=${id}.${f}`, callback_param: id, channel_name: canal(id) }, // canal: avisa al navegador en vivo
    data: { business_line: "vehiculos", insurable_objects: [{ type: "vehicle", vehicle }],
      parties,
      ubication: { place: { city_code: d.ciudad, country_code: "170" } } } };
}

// Versiones de una referencia con su valor Fasecolda (consulta sin costo).
async function versiones(marca: unknown, modelo: unknown, ref: unknown, ceroKm: boolean) {
  const r = await agm(`/seguros/co/vehicles/consultar/vehiculos-por-caracteristica?marca=${encodeURIComponent(txt(marca))}&modelo=${Number(modelo) || 0}&ref=${encodeURIComponent(txt(ref))}&ceroKm=${ceroKm}`);
  return (Array.isArray(r.body) ? r.body : []).map((x: any) => { const v = x?.data?.vehicle ?? {}; return { fasecolda: v.codification?.code, linea: v.line, valor: v.vehicle_risk?.commercial_price }; });
}
// Textos para que nunca quede duda de que la cotización va por debajo del valor Fasecolda.
const vaDe = (o: any) => (o?.coberturas ?? []).find((x: any) => x.tag === "VALASE")?.valor ?? "";
const marcaMenor = (d: any) => (d?.valor ? "[DEBAJO DE FASECOLDA] " : "");
const vehTxt = (d: any) => (d.placa ? "tu vehículo de placa " + d.placa : "tu vehículo 0 km") + (d.valor ? `, asegurado por ${peso(d.valor)}: ${d.pct}% por debajo del valor Fasecolda (${peso(d.guia)})` : "");
const avisoMenor = (d: any) => d?.valor ? `<p style="font-size:15px;line-height:1.5;background:#fff8e1;color:#5c4400;padding:12px 14px;border-radius:10px"><b>Estos precios NO son al 100% Fasecolda.</b> Pediste asegurar tu vehículo por <b>${peso(d.valor)}</b>, ${d.pct}% por debajo del valor Fasecolda (<b>${peso(d.guia)}</b>). En pérdida total o hurto recibirías como máximo el valor que asegura cada oferta, menos el deducible. Algunas aseguradoras pagan los daños parciales en proporción y otras no aceptan un valor menor.</p>` : "";

// Dígito de verificación del NIT (DIAN).
function digitoNit(nit: string) {
  const s = [3, 7, 13, 17, 19, 23, 29, 37, 41, 43, 47, 53, 59, 67, 71].reduce((a, p, i) => a + p * Number(nit[nit.length - 1 - i] ?? 0), 0) % 11;
  return String(s > 1 ? 11 - s : s);
}
const TAGS_REN: Record<string, string> = { RESEXT: "Responsabilidad civil", DEBPTD: "Pérdida total por daño", DEBPTH: "Pérdida total por hurto", DEBPPD: "Daños parciales", DEBPPH: "Hurto parcial", VEHRPT: "Vehículo de reemplazo", SERGRU: "Grúa" };
const CUOTAS: Record<string, number> = { anual: 1, semestral: 2, trimestral: 4, mensual: 12 };
function renovacionDe(x: any) {
  // prima = total del año (para comparar); cuota = lo que aparece en la carátula cuando se paga por periodos.
  const periodo = CUOTAS[x.periodo] ? x.periodo : "anual", cuotas = periodo === "anual" ? 1 : Math.min(12, Math.max(2, Math.round(Number(x.cuotas) || CUOTAS[periodo]))), cuota = Math.round(Number(x.prima) || 0);
  const n = (v: unknown) => Math.round(Number(v) || 0), ren = { aseguradora: txt(x.aseguradora, 40), plan: txt(x.plan, 60), numero: txt(x.numero, 40), vence: /^\d{4}-\d{2}-\d{2}$/.test(x.vence) ? x.vence : "", prima: cuota * cuotas, periodo, cuota, cuotas, valor: n(x.valor),
    pdf: /^renovaciones\/[\w-]+\.pdf$/.test(x.pdf ?? "") ? x.pdf : "", cob: Object.fromEntries(Object.keys(TAGS_REN).map((k) => [k, txt(x.cob?.[k], 80)]).filter(([, v]) => v)) };
  return ren.aseguradora && ren.prima >= 50_000 && ren.prima < 200_000_000 ? ren : null;
}
const ofertaRenovacion = (x: any) => ({ id: null, aseguradora: x.aseguradora, plan: `Renovación${x.plan ? " · " + x.plan : ""}`, logo: "", precio: x.prima, nivel: "Renovación", renovacion: true, periodo: x.periodo ?? "anual", cuota: x.cuota ?? x.prima, cuotas: x.periodo && x.periodo !== "anual" ? `${x.cuotas} cuotas de ${peso(x.cuota)}` : "", pdf: "", recomendada: false,
  coberturas: [...Object.entries(x.cob).map(([tag, valor]) => ({ tag, grupo: "Renovación", cobertura: TAGS_REN[tag], valor })), ...(x.valor ? [{ tag: "VALASE", grupo: "Valor", cobertura: "Valor asegurado del vehículo", valor: peso(x.valor) }] : [])] });
// A quién se saluda: en persona jurídica, a la persona de contacto (si dejó a dónde escribirle) o al representante legal.
const saludo = (d: any) => String(d.empresa?.saluda || d.empresa?.rep?.nombre || d.nombre || "");

const USOS = ["particular", "carga_transporte_mercancia_propia", "carga_transporte_mercancia_terceros", "carga_carroceria_especial", "carga_transporte_combustible", "trailer_remolque",
  "utilitario_alquiler_empresas_pasajeros_mercancia", "utilitario_transporte_urbana_mercancia_propia", "utilitario_transporte_urbana_mercancia_terceros", "taxi_hotelero", "taxi_urbano",
  "transporte_pasajeros_escolar", "transporte_pasajeros_tripulaciones", "transporte_pasajeros_urbano", "transporte_pasajeros_intermunicipal", "transporte_pasajeros_interdepartamental"];
// Servicio del vehículo por placa, sin costo: lo que Agentemotor leyó en cotizaciones anteriores de esa placa.
// Pública solo si Agentemotor la leyó como pública (reintento automático o rechazo «público» previo), nunca por una elección manual.
async function tipoPlaca(placa: string) {
  const def = { tipo: "particular", conocida: false };
  if (!/^[A-Z]{3}\d{2}[A-Z0-9]$/.test(placa)) return def;
  const { data: cs } = await db.from("auto_cotizacion").select("estado,datos,veh:respuesta->data->insurable_objects->0->vehicle,msg:respuesta->>message").eq("datos->>placa", placa).order("creado", { ascending: false }).limit(10);
  const pub = (cs ?? []).some((c: any) => c.datos?.placa_auto || /p[uú]blico/i.test(c.msg ?? ""));
  const ok = (cs ?? []).find((c: any) => c.estado === "aceptada" && c.veh?.type && (pub || c.datos?.placa_tipo !== "publico"));
  if (!ok && !pub) return def;
  const tipoVeh = String(ok?.veh?.type ?? ""), uso = String(ok?.veh?.vehicle_risk?.use_type ?? "");
  if (pub) return { tipo: "publico", conocida: true, vehiculo: tipoVeh, uso: USOS.includes(uso) && uso !== "particular" ? uso : "" };
  if (/FURG|REPAR|CAMION\b|CAMI[OÓ]N|VOLQUETA|ESTACAS|PLANCH|REMOLCADOR/i.test(tipoVeh)) return { tipo: "utilitario", conocida: true, vehiculo: tipoVeh, uso: USOS.includes(uso) && uso !== "particular" ? uso : "utilitario_transporte_urbana_mercancia_propia" };
  return { tipo: "particular", conocida: true, vehiculo: tipoVeh, uso: "" };
}
async function cotizar(b: any, ip: string, emp: string | null) {
  const placa = txt(b.placa, 7).toUpperCase().replace(/[^A-Z0-9]/g, "");
  const fasecolda = txt(b.fasecolda, 10).replace(/\D/g, ""), modelo = Number(b.modelo) || 0;
  const doc = txt(b.empresa ? b.empresa.nit : b.cedula, 12).replace(/\D/g, ""), ciudad = txt(b.ciudad, 6).replace(/\D/g, "");
  const nac = /^\d{4}-\d{2}-\d{2}$/.test(b.nacimiento) ? b.nacimiento : "";
  const genero = b.genero === "F" ? "F" : "M";
  const nombre = txt(b.empresa ? b.empresa.razon : b.nombre, b.empresa ? 100 : 60), apellido = b.empresa ? "" : txt(b.apellido, 60), email = txt(b.email, 120), tel = txt(b.telefono, 15).replace(/\D/g, "");
  const ceroKm = !!b.ceroKm;
  // Pesados y servicio público (guía Agentemotor): uso del vehículo y tipo de placa. Sin dato: particular.
  const uso = USOS.includes(b.uso) && b.uso !== "particular" ? b.uso : "", placaPub = b.placa_tipo === "publico";
  // Persona jurídica: nombre = razón social y doc = NIT (sin dígito), para que el CRM la una con la empresa.
  let empresa: any = null;
  if (b.empresa) {
    const x = b.empresa, nit = txt(x.nit, 12).replace(/\D/g, ""), rep = { nombre: txt(x.rep?.nombre, 60), apellido: txt(x.rep?.apellido, 60), doc: txt(x.rep?.doc, 12).replace(/\D/g, ""), tel: txt(x.rep?.tel, 15).replace(/\D/g, ""), email: txt(x.rep?.email, 120) };
    // Contacto opcional: su teléfono y correo ya vienen como los de la cotización (b.telefono y b.email); aquí se guarda quién es.
    const con = { nombre: txt(x.contacto?.nombre, 60), tel: txt(x.contacto?.tel, 15).replace(/\D/g, ""), email: txt(x.contacto?.email, 120) };
    empresa = { razon: txt(x.razon, 100), nit, dv: digitoNit(nit), direccion: txt(x.direccion, 120), rep, ...(con.nombre || con.tel || con.email ? { contacto: con } : {}), ...(con.nombre && (con.tel || con.email) ? { saluda: con.nombre } : {}) };
    if (!/^\d{9}$/.test(nit) || empresa.razon.length < 3 || !rep.nombre || !rep.apellido || rep.doc.length < 5) return { status: 400, body: { ok: false, error: "empresa" } };
  }
  // 0 km: valor de la factura obligatorio, es el valor con el que las aseguradoras expiden.
  const factura = ceroKm ? Math.round(Number(b.factura) || 0) : 0;
  if (ceroKm && !(factura >= 1_000_000 && factura <= 3_000_000_000)) return { status: 400, body: { ok: false, error: "factura" } };
  // Renovación (solo CRM): la oferta de la carátula entra al comparativo y se quitan compañías.
  const ren = emp && b.renovacion ? renovacionDe(b.renovacion) : null;
  if (emp && b.renovacion && !ren) return { status: 400, body: { ok: false, error: "renovacion" } };
  const excluir = (emp || b.sura?.id) && Array.isArray(b.excluir) ? // landing SURA: solo SURA en ofertas, correos y WhatsApp
    b.excluir.map(canon).filter((x: string) => CIAS.includes(x)) : [];
  if (email && !/^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(email)) return { status: 200, body: { ok: false, error: "correo" } }; // Agentemotor lo rechaza
  if ((!placa && !(fasecolda && modelo)) || doc.length < 5 || !ciudad || !nac || !nombre || (!apellido && !b.empresa) || tel.length < 10 || !b.acepta)
    return { status: 400, body: { ok: false, error: "datos" } };

  if (doc === tel) return { status: 200, body: { ok: false, error: "iguales" } }; // Agentemotor rechaza cédula = celular

  const pct = emp ? 0 : Number(b.menor?.pct) || 0;
  if (pct && (!PCTS.includes(pct) || b.menor.acepta !== true || ceroKm || !placa || !fasecolda || !modelo)) return { status: 400, body: { ok: false, error: "datos" } };

  let previo: any = null;
  if (b.completar?.id && fasecolda && modelo) {
    const { data } = await db.from("auto_cotizacion").select("id,token,estado,creado,datos").eq("id", txt(b.completar.id, 40)).maybeSingle();
    if (data && data.token === b.completar.t && data.estado === "rechazada" && data.datos?.tel === tel && Date.now() - Date.parse(data.creado) < 72 * 3_600_000) previo = data; // 72 h: también desde el enlace del correo
  }
  const codigo = txt(b.codigo, 8).replace(/\D/g, "");
  // Respaldo de la landing SURA: el celular ya se verificó con SMS en autos-sura hace menos de 30 min (no se pide otro código).
  let viaSura = false;
  if (b.sura?.id && b.sura?.t) {
    const { data: sc } = await db.from("sura_cotizacion").select("token,datos,creado").eq("id", txt(b.sura.id, 40)).maybeSingle();
    viaSura = !!sc && sc.token === b.sura.t && sc.datos?.tel === tel && Date.now() - Date.parse(sc.creado) < 30 * 60_000;
  }
  // Sin límite de cotizaciones (decisión de Felipe, 2026-12-09): toda persona con el celular verificado por SMS puede cotizar.
  const ip_hash = await sha(ip + new Date().toISOString().slice(0, 10));
  const porCorreo = b.via === "correo", prueba = !emp && esPrueba(email, tel);
  if (prueba ? !codigo || codigo !== await codigoPrueba() : !previo && !emp && !viaSura && (!codigo || !(porCorreo ? await codigoCorreoOk(email.toLowerCase(), codigo) : b.via === "whatsapp" ? await codigoWaOk(db, tel, codigo) : (await verify("VerificationCheck", { To: "+57" + tel, Code: codigo }))?.status === "approved")))
    return { status: 200, body: { ok: false, error: "codigo" } };

  // El valor Fasecolda lo consulta el servidor (consulta sin costo), no se confía en el del navegador.
  let guia = 0, valor = 0;
  if (pct) {
    guia = Number((await versiones(b.menor.marca, modelo, b.menor.ref, false)).find((x: any) => String(x.fasecolda) === fasecolda)?.valor) || 0;
    if (!guia) return { status: 200, body: { ok: false, error: "fasecolda" } };
    valor = Math.round(guia * (1 - pct / 100) / 100_000) * 100_000;
  }

  // Misma cédula, mismo vehículo, ciudad, valor y uso, con ofertas aún vigentes: no se vuelve a pagar en Agentemotor.
  // Mismo celular y mismo origen (web o el mismo asesor): se muestra esa cotización. Si cambia el celular o quién cotiza (caso Gabriel, CRM): registro nuevo con las mismas ofertas.
  let q = db.from("auto_cotizacion").select("id,token,creado,opp_id,respuesta,pdf_url,datos").eq("estado", "aceptada").eq("datos->>doc", doc).eq("datos->>ciudad", ciudad)
    .gte("creado", new Date(Date.now() - VIGENCIA_DIAS * 86_400_000).toISOString());
  q = valor ? q.eq("datos->>valor", String(valor)) : q.is("datos->>valor", null);
  q = factura ? q.eq("datos->>factura", String(factura)) : q.is("datos->>factura", null);
  q = ren ? q.eq("datos->renovacion->>prima", String(ren.prima)).eq("datos->renovacion->>aseguradora", ren.aseguradora) : q.is("datos->renovacion", null);
  q = uso ? q.eq("datos->>uso", uso) : q.is("datos->>uso", null);
  q = placa ? q.eq("datos->>placa", placa) : q.eq("datos->>fasecolda", fasecolda).eq("datos->>modelo", String(modelo));
  const { data: vigente } = await q.order("creado", { ascending: false }).limit(1).maybeSingle();
  let copiarDe: any = null;
  if (vigente) {
    const { data: ofs } = await db.from("auto_oferta").select("data").eq("cotizacion_id", vigente.id).eq("evento", "oferta");
    const hoyCo = new Date(Date.now() - 5 * 3_600_000).toISOString().slice(0, 10);
    const vencida = (ofs ?? []).some((o: any) => o.data?.vence && String(o.data.vence).slice(0, 10) < hoyCo);
    const mismo = vigente.datos?.tel === tel && (vigente.datos?.empleado ?? null) === (emp ?? null);
    if (!vencida && (ofs?.length || Date.now() - Date.parse(vigente.creado) < 10 * 60_000)) { // sin ofertas aún: pueden seguir llegando los primeros minutos
      if (mismo) {
        if (previo) await db.from("auto_cotizacion").update({ estado: "completada" }).eq("id", previo.id);
        // Cambió de idioma o de contacto de la empresa: los mensajes que falten salen en el nuevo idioma y a la nueva persona.
        const idiomaNuevo = !emp && (vigente.datos?.idioma === "en") !== (b.idioma === "en"), contactoNuevo = !!empresa && (vigente.datos?.email !== email || JSON.stringify(vigente.datos?.empresa?.contacto ?? null) !== JSON.stringify(empresa.contacto ?? null));
        if (idiomaNuevo || contactoNuevo) await db.from("auto_cotizacion").update({ datos: { ...vigente.datos, ...(idiomaNuevo ? { idioma: b.idioma === "en" ? "en" : null } : {}), ...(contactoNuevo ? { email, empresa } : {}) } }).eq("id", vigente.id);
        return { status: 200, body: { ok: true, id: vigente.id, t: vigente.token, reusada: true, canal: canal(vigente.id) } };
      }
      if (ofs?.length) copiarDe = vigente;
    }
  }


  const guia0 = factura && b.marca ? Number((await versiones(b.marca, modelo, b.ref, true).catch(() => [])).find((x: any) => String(x.fasecolda) === fasecolda)?.valor) || 0 : 0; // solo para comparar
  const quien = emp ? (await db.from("empleado").select("nombre").eq("email", emp).maybeSingle()).data?.nombre ?? emp : null;
  const codigo_via = emp || viaSura ? null : previo ? previo.datos?.codigo_via : porCorreo ? "correo" : b.via === "whatsapp" ? "whatsapp" : "sms"; // correo = celular sin confirmar
  const datos = { ...(codigo_via ? { codigo_via } : {}), ...(!emp && b.idioma === "en" ? { idioma: "en" } : {}), placa, fasecolda, modelo, ceroKm, doc, ciudad, nac, genero, nombre, apellido, email, tel, ...(uso || previo?.datos?.uso ? { uso: uso || previo.datos.uso } : {}), ...(placaPub || previo?.datos?.placa_tipo ? { placa_tipo: "publico" } : {}), // al retomar por correo se conserva el uso
    utm: emp ? { source: "crm", medium: "asesor" } : b.utm ?? null,
    ...(empresa ? { empresa } : {}), ...(factura ? { factura, guia0 } : {}), ...(ren ? { renovacion: ren } : {}), ...(excluir.length ? { excluir } : {}),
    ...(valor ? { guia, valor, pct, consentimiento: { fecha: new Date().toISOString(), version: "2026-11-24" } } : {}), ...(emp ? { empleado: emp, empleado_nombre: quien } : {}) };
  const t = crypto.randomUUID().replace(/-/g, "");
  if (prueba) { // ofertas de la última cotización real con ofertas (sin costo y sin efectos fuera de la base)
    const { data: base } = await db.from("auto_cotizacion").select("id,respuesta").eq("estado", "aceptada").is("datos->>copia_de", null).is("datos->renovacion", null).not("opp_id", "is", null).lte("creado", new Date(Date.now() - 30 * 60_000).toISOString()).eq("respuesta->data->insurable_objects->0->vehicle->vehicle_risk->>use_type", "particular").order("creado", { ascending: false }).limit(1).maybeSingle();
    const { data: n, error: e1 } = await db.from("auto_cotizacion").insert({ token: t, ip_hash, estado: "prueba", respuesta: base?.respuesta ?? null, datos: { ...datos, prueba: true, utm: { source: "prueba" }, ...(base ? { prueba_de: base.id } : {}) } }).select("id").single();
    if (e1) return { status: 500, body: { ok: false } };
    const { data: filas } = base ? await db.from("auto_oferta").select("evento,data").eq("cotizacion_id", base.id) : { data: [] };
    if (filas?.length) await db.from("auto_oferta").insert(filas.map((f: any) => ({ cotizacion_id: n.id, evento: f.evento, data: f.data })));
    return { status: 200, body: { ok: true, id: n.id, t, reusada: true, prueba: true, canal: canal(n.id) } };
  }
  if (copiarDe) { // misma cotización vigente: registro nuevo con sus ofertas, sin pagar otra en Agentemotor
    const { data: n, error: e1 } = await db.from("auto_cotizacion").insert({ token: t, ip_hash, datos: { ...datos, copia_de: copiarDe.id }, estado: "aceptada", opp_id: copiarDe.opp_id, respuesta: copiarDe.respuesta, pdf_url: copiarDe.pdf_url }).select("id").single();
    if (!e1) {
      const { data: filas } = await db.from("auto_oferta").select("evento,data").eq("cotizacion_id", copiarDe.id);
      if (filas?.length) await db.from("auto_oferta").insert(filas.map((f: any) => ({ cotizacion_id: n.id, evento: f.evento, data: f.data })));
      if (previo) await db.from("auto_cotizacion").update({ estado: "completada" }).eq("id", previo.id);
      return { status: 200, body: { ok: true, id: n.id, t, reusada: true, canal: canal(n.id) } };
    }
  }
  const { data: c, error } = await db.from("auto_cotizacion").insert({ token: t, ip_hash, datos }).select("id").single();
  if (error) return { status: 500, body: { ok: false } };

  if (ren) await db.from("auto_oferta").insert({ cotizacion_id: c.id, evento: "oferta", data: ofertaRenovacion(ren) });
  // Quálitas directo (sin costo por cotización, solo particulares: cotiza siempre «Amplia» particular) en paralelo a Agentemotor; llega al cotizador como una oferta más.
  if (!empresa && fasecolda && modelo && !datos.uso && !datos.placa_tipo && !excluir.includes("qualitas") && (await qualitas.cred().catch(() => null))?.user) {
    const t0 = qualitasDirecto(c.id, datos, b).catch((e) => console.error(`qualitas ${e}`));
    (globalThis as any).EdgeRuntime?.waitUntil?.(t0);
  }
  let r = await agm("/app/co/customers/quotation", { method: "POST", body: JSON.stringify(cuerpo(c.id, await firma(c.id, t), datos)) });
  // Placa de servicio público: Agentemotor la lee del RUNT y rechaza si se envía como particular. Se reintenta solo, sin preguntarle al cliente:
  // primero como placa pública (con el uso que haya elegido) y, si aún falla, con uso utilitario urbano (el que aceptan las aseguradoras para camionetas y furgones).
  for (const uso of [datos.uso ?? null, "utilitario_transporte_urbana_mercancia_propia"]) {
    if (r.status === 200 || !/p[uú]blico/i.test(String(r.body?.message ?? "")) || (datos.placa_tipo === "publico" && (datos.uso ?? null) === uso)) continue;
    Object.assign(datos, { placa_tipo: "publico", placa_auto: true }, uso ? { uso } : {});
    await db.from("auto_cotizacion").update({ datos }).eq("id", c.id);
    r = await agm("/app/co/customers/quotation", { method: "POST", body: JSON.stringify(cuerpo(c.id, await firma(c.id, t), datos)) });
  }
  const ok = r.status === 200;
  await db.from("auto_cotizacion").update({ estado: ok ? "aceptada" : "rechazada", opp_id: r.body?.opp_id ? String(r.body.opp_id) : null, respuesta: r.body,
    pdf_url: r.body?.url_pdf_comparativo ?? null }).eq("id", c.id);
  if (previo && ok) await db.from("auto_cotizacion").update({ estado: "completada" }).eq("id", previo.id); // ya no cuenta como intento abierto
  if (ok) {
    const { count: hoyN } = await db.from("auto_cotizacion").select("id", { count: "exact", head: true }).eq("estado", "aceptada").is("datos->>copia_de", null).gte("creado", new Date(Date.now() - 86_400_000).toISOString());
    if (hoyN && hoyN % AVISO_COTIZACIONES === 0) await correo(EQUIPO, `Aviso: ${hoyN} cotizaciones de autos en las últimas 24 horas`, `<p style="font-family:Arial,sans-serif;font-size:15px">Van <b>${hoyN}</b> cotizaciones pagadas en 24 horas (aprox. ${peso(hoyN * 4790)} en Agentemotor). No hay límite: si es una campaña, todo normal; si no, revisa que no sea abuso.</p>`).catch(() => false);
  }
  const msg = String(r.body?.message ?? "");
  const sinVehiculo = r.status === 400 && !fasecolda && /placa no encontrada|fasecolda|consultando el veh/i.test(msg);
  // Un solo correo al equipo por cotización: si Agentemotor la rechaza, ya; si no, cuando llegan las ofertas finales (tareas, 12 min).
  // Placa que Agentemotor no conoce: el cliente todavía puede elegir marca y versión; si no lo hace en 15 min, avisa tareas().
  if (!ok && !ren && !sinVehiculo) await correo(EQUIPO, `${marcaCrm(datos)}${marcaMenor(datos)}Cotización autos RECHAZADA: ${nombre} ${apellido} · ${placa || "0 km"} · ${msg.slice(0, 70)}`,
    htmlInterno({ id: c.id, token: t, datos, estado: "rechazada", opp_id: null, creado: new Date().toISOString(), pdf_url: null }, [], [])).catch(() => false);
  if (r.status === 403 && /saldo/i.test(msg)) await avisoSinSaldo(msg).catch((e) => console.error(`sin saldo ${e}`));
  if (!ok) return { status: 200, body: { ok: false, id: c.id, t, error: /p[uú]blico/i.test(msg) ? "publico" : sinVehiculo ? "placa" : /no pueden ser iguales/i.test(msg) ? "iguales" : "servicio" } };
  return { status: 200, body: { ok: true, id: c.id, t, canal: canal(c.id) } };
}
async function qualitasDirecto(id: string, d: any, b: any) {
  const valor = d.factura || d.valor || Number((await versiones(b.marca ?? b.menor?.marca, d.modelo, b.ref ?? b.menor?.ref, d.ceroKm)).find((x: any) => String(x.fasecolda) === d.fasecolda)?.valor) || 0;
  if (!valor) return console.error(`qualitas sin valor fasecolda ${d.fasecolda}`);
  const [a, m, dia] = d.nac.split("-"), muni = d.ciudad.padStart(5, "0"); // ponytail: asume city_code de Agentemotor = DIVIPOLA; confirmar en QA
  const q = await qualitas.cotizar({ fasecolda: d.fasecolda.padStart(8, "0"), modelo: d.modelo, valor, placa: d.placa, departamento: muni.slice(0, 2), municipio: muni,
    nacimiento: `${dia}/${m}/${a}`, genero: d.genero });
  if (!q.ok) return void await db.from("auto_oferta").insert({ cotizacion_id: id, evento: "error", data: { aseguradora: "Qualitas", estado: "directo", mensaje: String(q.error).slice(0, 200), tecnico: !NO_REINTENTAR.test(String(q.error)) } });
  await db.from("auto_oferta").insert({ cotizacion_id: id, evento: "oferta", data: { id: `qualitas-${q.cotizacion}`, aseguradora: "Qualitas", plan: "Qualitas - Amplia", logo: "", precio: q.total,
    nivel: "Premium", cuotas: "", pdf: "", recomendada: false, directo: true, cotizacion_qualitas: q.cotizacion,
    coberturas: [{ tag: "VALASE", grupo: "Valor", cobertura: "Valor asegurado del vehículo", valor: peso(valor) }] } });
}
// Agentemotor sin saldo: ninguna cotización sale. Correo urgente al equipo, máximo uno cada 2 horas (config_interna agm_sin_saldo).
async function avisoSinSaldo(msg: string) {
  const { data: u } = await db.from("config_interna").select("v").eq("k", "agm_sin_saldo").maybeSingle();
  if (u?.v && Date.now() - Date.parse(u.v) < 2 * 3_600_000) return;
  await db.from("config_interna").upsert({ k: "agm_sin_saldo", v: new Date().toISOString() });
  await correo(EQUIPO, "URGENTE: Agentemotor sin saldo, no se están cotizando autos", `<div style="font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;max-width:560px;color:#1d2433">
  <h2 style="color:#a3231f;margin:0 0 12px">Agentemotor no tiene saldo</h2>
  <p style="font-size:15px;line-height:1.5">Las cotizaciones de autos de la web, el CRM y WhatsApp están fallando desde ${esc(new Date().toLocaleString("es-CO", { timeZone: "America/Bogota" }))}. Hay que recargar la cuenta en Agentemotor.</p>
  <p style="font-size:13px;color:#646a78">Respuesta de Agentemotor: ${esc(msg.slice(0, 160))}. Este aviso se repite cada 2 horas mientras siga sin saldo.</p></div>`).catch(() => false);
}

// Alertas internas de autos (web y WhatsApp): a info@, comercial@ y feliperestrepo@ (secreto CORREO_INTERNO).
const EQUIPO = (Deno.env.get("CORREO_INTERNO") ?? "info@veraseguros.com,comercial@veraseguros.com,feliperestrepo@veraseguros.com").split(",");
// Enlaces de correo y WhatsApp: UTM para verlos como canal propio en Analytics.
const utm = (canal: string, campana: string) => `utm_source=${canal}&utm_medium=${canal === "correo" ? "email" : "whatsapp"}&utm_campaign=${campana}`;
const peso = (n: number) => "$" + Math.round(n).toLocaleString("es-CO");
const esc = (v: unknown) => String(v ?? "").replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch]!));
// pdf: url_pdf_comparativo_b64 de Agentemotor (JSON { pdfBase64 }); se adjunta el PDF. Si falla, el correo sale sin adjunto.
async function correo(para: string | string[], asunto: string, html: string, pdf?: string | null, extra: { filename: string; content: string }[] = []) {
  const llave = Deno.env.get("RESEND_API_KEY");
  if (!llave) return false; // sin proveedor de correo configurado: no se marca como enviado
  let adjunto = "";
  if (pdf) try { adjunto = (await (await fetch(pdf, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(25_000) })).json())?.pdfBase64 ?? ""; } catch (e) { console.error(`pdf ${e}`); }
  const r = await fetch(`${SUPA}/functions/v1/correo`, { method: "POST", headers: { authorization: `Bearer ${llave}`, "content-type": "application/json" }, // Microsoft 365 (buzón felipec@); Resend solo de respaldo dentro de `correo`
    body: JSON.stringify({ from: Deno.env.get("CORREO_DE") ?? "Vera Seguros <cotizaciones@veraseguros.com>", reply_to: "info@veraseguros.com", to: [para].flat(), subject: asunto, html,
      ...(adjunto || extra.length ? { attachments: [...(adjunto ? [{ filename: "Comparativo seguro todo riesgo - Vera Seguros.pdf", content: adjunto }] : []), ...extra] } : {}) }) });
  if (!r.ok) console.error(`correo ${r.status} ${(await r.text()).slice(0, 200)}`);
  return r.ok;
}
async function correo_(para: string, codigo: string, idioma = "") {
  return correo(para, ...enIdioma({ idioma }, `${codigo} es tu código para ver tus precios · Vera Seguros`, `<div style="background:#f5f5f7;padding:24px 12px"><div style="font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;max-width:480px;margin:0 auto;background:#fff;border:1px solid #e2e3e8;border-radius:22px;padding:28px;color:#1d2433;font-size:15px;line-height:1.5">
  <img src="https://veraseguros.com/assets/logo-vera-wordmark.png" alt="Vera Seguros" width="120" style="display:block;margin:0 0 18px">
  <p style="margin:0 0 8px">Tu código para ver los precios de tu seguro todo riesgo:</p>
  <p style="font-size:34px;font-weight:700;letter-spacing:8px;margin:8px 0 14px">${codigo}</p>
  <p style="margin:0;color:#646a78">Vence en ${MIN_CODIGO} minutos y sirve una sola vez. Si no lo pediste, ignora este correo. Vera Seguros nunca te pedirá este código por teléfono ni por WhatsApp.</p>
  <p style="font-size:12px;color:#646a78;margin-top:24px;border-top:1px solid #e2e3e8;padding-top:14px">Vera Asesores Ltda., NIT 901.039.892-0, Medellín.</p></div></div>`));
}
// Correo al cliente: las 2 mejores Premium y la mejor Básica en tarjetas, y solo dos botones: WhatsApp o llamar a un asesor.
const LOGOS_CIA: [RegExp, string][] = [[/allianz/i, "allianz"], [/qu[aá]litas/i, "qualitas"], [/sura/i, "sura"], [/bol[ií]var/i, "bolivar"], [/axa|colpatria/i, "axa-colpatria"],
  [/hdi|liberty/i, "hdi"], [/mapfre/i, "mapfre"], [/mundial/i, "mundial"], [/sbs/i, "sbs"], [/solidaria/i, "solidaria"], [/zurich/i, "zurich"], [/estado/i, "estado"]];
const logoCia = (a: string) => { const l = LOGOS_CIA.find(([r]) => r.test(a)); return l ? `https://veraseguros.com/assets/lg/${l[1]}.png` : ""; };
const nombreCia = (a: string) => /liberty/i.test(a) ? "HDI" : a;
const TEL_VERA = "573156705627";
function propuesta(ofertas: any[]) {
  const ok = ofertas.filter((o) => o.precio && !o.renovacion && !POR_KM.test(o.plan)).sort((a, b) => a.precio - b.precio);
  const prem: any[] = [];
  for (const o of ok.filter((o) => o.nivel === "Premium")) if (prem.length < 2 && !prem.some((x) => norm(x.aseguradora) === norm(o.aseguradora))) prem.push(o);
  const basica = ok.find((o) => (o.nivel || "Básica") === "Básica") ?? ok.find((o) => o.nivel === "Esencial");
  return [...prem.map((o) => ({ o, tag: "Premium" })), ...(basica ? [{ o: basica, tag: basica.nivel === "Esencial" ? "Esencial" : "Básica" }] : [])];
}
function htmlSeguimiento(c: any, ofertas: any[], horas: number) {
  const d = c.datos, vehiculo = d.placa ? `placa ${d.placa}` : "tu vehículo 0 km";
  const u = utm("correo", `autos_ofertas_${horas}h`);
  const wa = `https://wa.me/${TEL_VERA}?text=` + encodeURIComponent(`Hola Vera Seguros, soy ${d.nombre} ${d.apellido}. Quiero el seguro todo riesgo para la ${d.placa ? "placa " + d.placa : "(vehículo 0 km)"}${d.valor ? ` por debajo del valor Fasecolda (${peso(d.valor)})` : ""}.${c.opp_id ? " Ref. " + c.opp_id : ""}`);
  const det = (o: any) => `https://veraseguros.com/seguros/auto/?ver=${c.id}.${c.token}&det=${encodeURIComponent(String(o.id ?? ""))}&${u}#cotizador`;
  const cob = (o: any, tag: string) => (o.coberturas ?? []).find((x: any) => x.tag === tag)?.valor ?? "";
  const dato = (o: any, tag: string) => { const v = cob(o, tag); return v ? `<tr><td style="padding:6px 10px 0 0;font-size:13px;color:#646a78;vertical-align:top;width:45%">${COBERTURA[tag]}</td><td style="padding:6px 0 0;font-size:13px;font-weight:700;vertical-align:top;color:${cubre(v) ? "#1d2433" : "#B23B4E"}">${esc(textual(v))}</td></tr>` : ""; };
  const tarjetas = propuesta(ofertas).map(({ o, tag }, k) => `
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 12px;border:${k === 0 ? "2px solid #25D366" : "1px solid #e2e3e8"};border-radius:16px;background:${k === 0 ? "#f3fcf6" : "#ffffff"}">
    ${k === 0 && tag === "Premium" ? `<tr><td style="padding:10px 18px 0;font-size:13px;font-weight:800;color:#0f7a3a;letter-spacing:.02em">★ PROPUESTA ESTRELLA · el mejor precio en Premium</td></tr>` : ""}
    <tr><td style="padding:16px 18px">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
        <td style="vertical-align:middle">${logoCia(o.aseguradora) ? `<img src="${logoCia(o.aseguradora)}" alt="${esc(nombreCia(o.aseguradora))}" height="26" style="display:block;height:26px;max-width:110px;border:0;margin:0 0 6px">` : ""}
          <div style="font-size:16px;font-weight:700;color:#1d2433">${esc(nombreCia(o.aseguradora))}</div><div style="font-size:13px;color:#646a78">${esc(o.plan)}</div></td>
        <td style="vertical-align:top;text-align:right;white-space:nowrap"><span style="display:inline-block;font-size:11px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:${tag === "Premium" ? "#203152" : "#5c4400"};background:${tag === "Premium" ? "#e7ecf8" : "#fff3d6"};border-radius:980px;padding:4px 10px">${tag !== "Premium" ? "Mejor precio · " : ""}${tag}</span>
          <div style="font-size:22px;font-weight:800;color:#203152;margin-top:8px">${peso(o.precio)}</div><div style="font-size:12px;color:#646a78">al año</div></td></tr></table>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:6px">${["RESEXT", "DEBPTD", "DEBPTH", "DEBPPD", "VEHRPT"].map((t) => dato(o, t)).join("")}</table>
      ${d.valor ? `<div style="font-size:13px;color:#5c4400;margin-top:8px">Asegura ${esc(vaDe(o) || "un valor por confirmar")}</div>` : ""}
      ${o.id ? `<a href="${det(o)}" style="display:inline-block;margin-top:10px;font-size:13px;color:#2d4777;text-decoration:none;font-weight:600">+ Ver detalle de la póliza</a>` : ""}
    </td></tr></table>`).join("");
  const boton = (h: string, t: string, bg: string, fg: string) => `<a href="${h}" style="display:block;margin:0 0 10px;padding:15px 16px;border-radius:14px;background:${bg};color:${fg};text-align:center;text-decoration:none;font-weight:700;font-size:16px">${t}</a>`;
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Vera Seguros</title></head>
  <body style="margin:0;padding:0;background:#f2f4f8"><div style="display:none;max-height:0;overflow:hidden;opacity:0">${horas === 0 ? "Tus mejores precios de seguro todo riesgo, listos para comparar." : "Tus precios siguen disponibles. Te ayudamos a elegir sin costo."}</div>
  <div style="padding:20px 12px"><div style="font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;max-width:560px;margin:0 auto;color:#1d2433">
  <div style="background:#203152;border-radius:20px 20px 0 0;padding:24px 22px 22px">
    <img src="https://veraseguros.com/assets/logo-vera-blanco.png" alt="Vera Seguros" width="96" style="display:block;border:0;margin:0 0 18px">
    <div style="font-size:24px;line-height:1.25;font-weight:800;color:#ffffff">${esc(saludo(d))}, ${horas === 0 ? "tus ofertas están listas" : "no pierdas esta oportunidad"}</div>
    <div style="font-size:15px;color:#c9d3ea;margin-top:8px">Seguro todo riesgo · ${esc(vehiculo)}</div>
  </div>
  <div style="background:#ffffff;border-radius:0 0 20px 20px;padding:20px 18px 22px">
    <p style="font-size:15px;line-height:1.5;color:#4b5263;margin:0 0 16px">${horas === 0 ? "Comparamos las aseguradoras por ti. Estas son las mejores opciones:" : "Tus precios todavía están disponibles. Un asesor te ayuda a elegir, sin costo:"}</p>${avisoMenor(d)}
    ${tarjetas}
    <div style="margin:20px 0 6px">${boton(wa, "Hablar por WhatsApp", "#25D366", "#0b2217")}${boton(`tel:+${TEL_VERA}`, "Llamar a un asesor", "#203152", "#ffffff")}${boton(`https://veraseguros.com/seguros/auto/?ver=${c.id}.${c.token}&pdf=1&${u}#cotizador`, "Ver mi propuesta en PDF", "#e7ecf8", "#203152")}</div>
    <p style="font-size:13px;color:#646a78;text-align:center;margin:4px 0 0">Te acompañamos en la expedición, sin costo.</p>
  </div>
  <p style="font-size:12px;color:#646a78;line-height:1.5;margin:16px 6px 0">Recibes este correo porque ${delCrm(d) ? "un asesor de Vera Seguros cotizó tu seguro contigo" : "cotizaste en veraseguros.com"} y autorizaste el contacto sobre tu cotización. Precios sujetos a inspección y aceptación de cada aseguradora. SMMLV o SMLMV: salario mínimo mensual legal vigente. SMDLV o SMLDV: salario mínimo diario legal vigente. Vera Asesores Ltda., NIT 901.039.892-0, Medellín. Para no recibir más correos responde "no más".</p>
  </div></div></body></html>`;
}
// Cotización hecha por el equipo en el cotizador del CRM: no es un cliente nuevo de la web.
const delCrm = (d: any) => d?.utm?.source === "crm";
const marcaCrm = (d: any) => (delCrm(d) ? "[Desde el CRM] " : "");
const avisoCrm = (d: any) => delCrm(d) ? `<p style="font-size:14px;background:#e6ebf4;color:#203152;padding:10px 12px;border-radius:8px;margin:0 0 14px">Cotizada desde el CRM${d.empleado_nombre || d.empleado ? " por " + esc(d.empleado_nombre || d.empleado) : ""}. No es un cliente nuevo de la web: el equipo de autos la está gestionando en el aplicativo.</p>` : "";
const filaContacto = (d: any, fila: (k: string, v: unknown) => string) => d.empresa?.contacto ? fila("Persona de contacto", [d.empresa.contacto.nombre, d.empresa.contacto.tel, d.empresa.contacto.email].filter(Boolean).join(" · ")) : "";
// Aviso interno a info@ con los datos del cliente y todas sus ofertas, para hacerle seguimiento.
function htmlInterno(c: any, ofertas: any[], fallas: any[]) {
  const d = c.datos ?? {}, fila = (k: string, v: unknown) => `<tr><td style="padding:4px 12px 4px 0;color:#646a78">${k}</td><td style="padding:4px 0">${esc(v || "—")}</td></tr>`;
  const premium = ofertas.find((o) => o.nivel === "Premium"); // ofertas va de barata a cara: la Premium de mejor precio
  const wa = `https://wa.me/57${d.tel}?text=` + encodeURIComponent(`Hola ${saludo(d)}, te escribo de Vera Seguros por la cotización de tu seguro todo riesgo${d.placa ? " para la placa " + d.placa : ""}${d.valor ? `, asegurado por ${peso(d.valor)}, por debajo del valor Fasecolda (${peso(d.guia)})` : ""}.${premium ? ` La mejor opción Premium en precio es ${lineaVera(premium)} al año.` : ""} Aquí está tu comparativo en PDF: ${pdfVera(c)}${premium ? " ¿Te ayudo a expedirla?" : ""}`);
  return `<div style="font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;max-width:620px;color:#1d2433">
  <h2 style="color:#203152;margin:0 0 12px">${delCrm(d) ? "Cotización de autos desde el CRM" : "Nueva cotización de autos"}: ${esc(d.nombre)} ${esc(d.apellido)}</h2>${avisoCrm(d)}
  <table style="font-size:14px;border-collapse:collapse">${fila("Celular", d.tel + (d.codigo_via === "correo" ? " (sin confirmar)" : ""))}${d.uso || d.placa_tipo ? fila("Uso del vehículo", `${String(d.uso || "particular").replace(/_/g, " ")}${d.placa_tipo === "publico" ? " · placa pública" : ""}`) : ""}${fila("Correo", d.email)}${d.empresa ? fila("Empresa", `${d.empresa.razon} · NIT ${d.empresa.nit}-${d.empresa.dv}`) + filaContacto(d, fila) + fila("Representante legal", [`${d.empresa.rep.nombre} ${d.empresa.rep.apellido}`, `C.C. ${d.empresa.rep.doc}`, d.empresa.rep.tel, d.empresa.rep.email].filter(Boolean).join(" · ")) + (d.empresa.direccion ? fila("Dirección", d.empresa.direccion) : "") : fila("Cédula", d.doc)}${fila("Nacimiento", d.nac)}${fila("Género", d.genero)}${fila("Ciudad (código)", d.ciudad)}${fila("Vehículo", [d.placa ? "Placa " + d.placa : "0 km", c.veh?.brand ? `${c.veh.brand} ${c.veh.line ?? ""} · ${c.veh.model ?? ""}` : d.modelo ? "modelo " + d.modelo : ""].filter(Boolean).join(" · "))}${fila("Fasecolda", c.veh?.codification?.code ?? d.fasecolda)}${d.factura ? fila("Valor factura (cotizado)", peso(d.factura)) + fila("Valor Fasecolda 0 km", d.guia0 ? peso(d.guia0) : "") : d.valor ? fila("Valor Fasecolda", peso(d.guia)) + fila("Valor pedido", `${peso(d.valor)} (${d.pct}% por debajo de Fasecolda; el cliente aceptó)`) : fila("Valor asegurado", c.veh?.vehicle_risk?.commercial_price ? peso(c.veh.vehicle_risk.commercial_price) : "")}${fila("Estado", c.estado)}${fila("Ref. Agente Motor", c.opp_id)}${fila("Fecha", new Date(c.creado).toLocaleString("es-CO", { timeZone: "America/Bogota" }))}${fila("Origen", d.utm ? [d.utm.source, d.utm.medium, d.utm.campaign].filter(Boolean).join(" / ") : "")}</table>
  <h3 style="color:#203152;margin:20px 0 8px">Ofertas (${ofertas.length})</h3>
  ${ofertas.length ? `<table style="width:100%;font-size:14px;border-collapse:collapse">${ofertas.map((o) => `<tr><td style="padding:6px 0;border-bottom:1px solid #e2e3e8">${esc(o.aseguradora)} · ${esc(o.plan)}${o.nivel ? ` <span style="color:#646a78">(${esc(o.nivel)})</span>` : ""}${d.valor || d.factura ? ` · asegura ${esc(vaDe(o) || "por confirmar")}` : ""}${o.id && (o.pdf_vera || o.pdf) ? ` · <a href="${SUPA}/functions/v1/autos?pdf=${c.id}.${c.token}&o=${o.id}" style="color:#2d4777">PDF</a>` : ""}</td><td style="padding:6px 0;border-bottom:1px solid #e2e3e8;text-align:right;font-weight:700">${peso(o.precio)}</td></tr>`).join("")}</table>` : "<p>Sin ofertas.</p>"}
  ${fallas.length ? `<p style="font-size:13px;color:#646a78">No cotizaron: ${fallas.map((f) => esc(`${f.aseguradora} (${f.estado || f.mensaje})`)).join(", ")}</p>` : ""}
  ${[[wa, "Escribirle por WhatsApp", "#25D366", "#0b2217"], [`https://veraseguros.com/cotizador-de-autos/?wz=${c.id}.${c.token}`, "Enviar por Woztell", "#203152", "#ffffff"],
    [pdfVera(c), "Propuesta Vera (PDF)", "#e7ecf8", "#203152"], [`https://veraseguros.com/seguros/auto/?ver=${c.id}.${c.token}&pdf=todas#cotizador`, "Todas las condiciones (PDF)", "#e7ecf8", "#203152"]]
    .map(([h, t, bg, fg]) => `<a href="${h}" style="display:block;max-width:420px;margin:10px 0;padding:13px 16px;border-radius:12px;background:${bg};color:${fg};text-align:center;text-decoration:none;font-weight:600;font-size:15px">${t}</a>`).join("")}
  <p style="margin:16px 0 8px;font-size:14px;line-height:2">${[[`https://veraseguros.com/seguros/auto/?ver=${c.id}.${c.token}#cotizador`, "Ver sus ofertas"], [`${SUPA}/functions/v1/autos?tabla=${c.id}.${c.token}`, "Condiciones en Excel"]]
    .map(([h, t]) => `<a href="${h}" style="color:#2d4777">${t}</a>`).join("<br>")}</p>
  ${c.pdf_url ? `<p style="margin:18px 0 0;font-size:11px;color:#9aa0ab">Uso interno: <a href="${esc(c.pdf_url)}" style="color:#9aa0ab">comparativo de Agentemotor</a></p>` : ""}</div>`;
}
function htmlBloqueado(c: any, ofertas: any[]) {
  const d = c.datos ?? {}, top = propuesta(ofertas).map((x) => x.o);
  const wa = `https://wa.me/57${d.tel}?text=` + encodeURIComponent(`Hola ${saludo(d)}, te escribo de Vera Seguros. Ya están las ofertas del seguro todo riesgo${d.placa ? " para la placa " + d.placa : ""}:${top.map((o) => `\n• ${lineaVera(o)}`).join("")}\nAquí las puedes ver completas: ${pdfVera(c)}\n¿Te ayudo a elegir?`);
  return `<div style="font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;max-width:620px;color:#1d2433;font-size:15px;line-height:1.5">
  <h2 style="color:#203152;margin:0 0 8px">Llama a ${esc(d.nombre)} ${esc(d.apellido)}</h2>
  <p style="margin:0 0 12px">WhatsApp bloqueó el mensaje con sus ofertas y no le llegó. Reenviarlo por Woztell no sirve hoy: llámale o escríbele desde otro celular.</p>
  <p style="margin:0 0 12px">Celular: <b>${esc(d.tel)}</b><br>Vehículo: <b>${esc(d.placa || "0 km")}</b><br>Correo: ${esc(d.email || "—")}</p>
  ${top.map((o) => `<div style="padding:6px 0;border-bottom:1px solid #e2e3e8">${esc(lineaVera(o))}</div>`).join("")}
  ${[[`tel:+57${d.tel}`, "Llamar ahora", "#203152", "#ffffff"], [wa, "Escribirle desde mi WhatsApp", "#25D366", "#0b2217"], [pdfVera(c), "Ver su propuesta (PDF)", "#e7ecf8", "#203152"]]
    .map(([h, t, bg, fg]) => `<a href="${h}" style="display:block;max-width:420px;margin:12px 0;padding:13px 16px;border-radius:12px;background:${bg};color:${fg};text-align:center;text-decoration:none;font-weight:600">${t}</a>`).join("")}</div>`;
}
// Aviso interno de una solicitud hecha en el cotizador de WhatsApp (bot de Woztell): solo datos, sin ofertas.
// Lo mismo que pide el cotizador web, para que el vendedor reciba el chat listo para cotizar.
// Campos del bot: tipo (persona|empresa), nit, razon, rep_nombre, rep_apellido, rep_cedula, nombres, apellidos, cedula, nac, genero,
// ciudad, correo, placa | ceroKm + marca, modelo (año), referencia, factura, autoriza. Sin valor frente a Fasecolda: eso es solo de la web (se cotiza al 100%).
function faltanWa(d: any) {
  const emp = /empresa|nit/i.test(d.tipo ?? "") || !!d.nit, f: string[] = [];
  const pide = (ok: unknown, n: string) => { if (!ok) f.push(n); };
  if (emp) { pide(/^\d{6,12}$/.test(String(d.nit ?? "").replace(/\D/g, "")), "NIT"); pide(d.razon, "razón social"); pide(d.rep_nombre && d.rep_apellido, "nombre del representante legal"); pide(d.rep_cedula, "cédula del representante"); }
  else { pide(d.nombres || d.nombre, "nombres"); pide(d.apellidos || d.apellido, "apellidos"); pide(d.cedula, "cédula"); pide(d.nac, "fecha de nacimiento"); pide(d.genero, "género"); }
  pide(d.ciudad, "ciudad donde circula"); pide(d.correo, "correo");
  if (d.placa) pide(/^[A-Z]{3}\d{2}[A-Z0-9]$/i.test(String(d.placa).replace(/\W/g, "")), "placa válida");
  else { pide(d.marca, "marca"); pide(d.modelo, "año"); pide(d.referencia, "referencia y versión"); pide(Number(String(d.factura ?? "").replace(/\D/g, "")) >= 5_000_000, "valor de la factura"); }
  pide(d.autoriza, "autorización de datos"); // el valor frente a Fasecolda solo se elige en la web
  return f;
}
// Enlace de WhatsApp al cliente con el mensaje ya escrito (sin cédula ni datos sensibles en el enlace).
const waCliente = (tel: string, mensaje: string) => `https://wa.me/${tel}?text=${encodeURIComponent(mensaje)}`;
const primerNombre = (v: unknown) => { const n = txt(v, 60).split(/\s+/)[0].toLowerCase(); return n ? " " + n[0].toUpperCase() + n.slice(1) : ""; };
function mensajeLeadWa(d: any, faltan: string[]) {
  const emp = /empresa|nit/i.test(d.tipo ?? "") || !!d.nit;
  const veh = d.placa ? `tu vehículo de placa ${String(d.placa).toUpperCase()}` : `tu vehículo 0 km${[d.marca, d.referencia, d.modelo].some(Boolean) ? " (" + [d.marca, d.referencia, d.modelo].filter(Boolean).join(" ") + ")" : ""}`;
  return `Hola${primerNombre(emp ? d.rep_nombre : d.nombres || d.nombre)}, te escribo de Vera Seguros por el seguro todo riesgo que pediste para ${veh}${d.ciudad ? `, que circula en ${d.ciudad}` : ""}. `
    + (faltan.length ? `Para cotizarlo me falta: ${faltan.join(", ")}. ¿Me ayudas con eso?` : "Ya tengo tus datos completos y estoy preparando tu cotización. Te la envío por aquí.");
}
function htmlLeadWa(d: any) {
  const fila = (k: string, v: unknown) => `<tr><td style="padding:4px 12px 4px 0;color:#646a78">${k}</td><td style="padding:4px 0">${esc(v || "—")}</td></tr>`;
  const tel = String(d.cel || d.wa || "").replace(/\D/g, "").replace(/^57/, "");
  const nombre = d.razon || d.nombre || [d.nombres, d.apellidos].filter(Boolean).join(" ");
  const emp = /empresa|nit/i.test(d.tipo ?? "") || !!d.nit, faltan = faltanWa(d), pct = Number(d.valor_pct) || 0;
  const veh = d.placa ? `Placa ${d.placa}` : `0 km · ${[d.marca, d.modelo, d.referencia].filter(Boolean).join(" ")}${d.factura ? " · factura " + peso(Number(String(d.factura).replace(/\D/g, ""))) : ""}`;
  return `<div style="font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;max-width:620px;color:#1d2433">
  <h2 style="color:#203152;margin:0 0 12px">${d.parcial ? "Cotización PARCIAL" : "Cotizar auto"} (WhatsApp): ${esc(nombre || "sin nombre")}</h2>
  <p style="font-size:14px;padding:10px 12px;border-radius:8px;margin:0 0 14px;${faltan.length ? "background:#fff4d6;color:#5c4400\">Falta: " + esc(faltan.join(", ")) : "background:#e3f6ea;color:#0b5b2a\">Datos completos: lista para cotizar"}</p>
  <table style="font-size:14px;border-collapse:collapse">${emp ? fila("Empresa", d.razon) + fila("NIT", d.nit) + fila("Representante", [d.rep_nombre, d.rep_apellido].filter(Boolean).join(" ")) + fila("Cédula representante", d.rep_cedula) : fila("Nombres", d.nombres || d.nombre) + fila("Apellidos", d.apellidos || d.apellido) + fila("Cédula", d.cedula) + fila("Nacimiento", d.nac) + fila("Género", d.genero)}
  ${fila("Celular", tel)}${fila("Correo", d.correo)}${fila("Ciudad donde circula", d.ciudad)}${fila("Vehículo", veh)}${fila("Valor a asegurar", pct ? (pct >= 100 ? "100% Fasecolda" : `${100 - pct}% por debajo de Fasecolda`) : "")}${fila("Autorizó datos", d.autoriza ? "Sí" : "")}${fila("Fecha", new Date().toLocaleString("es-CO", { timeZone: "America/Bogota" }))}</table>
  <p style="font-size:14px">${d.parcial ? "El cliente empezó el cotizador de WhatsApp y dejó de responder hace 8 minutos. Estos son los datos que alcanzó a dar: conviene escribirle para terminar." : "El chat quedó asignado a comercial@ en Woztell. Falta cotizarlo en Agente Motor y enviarle las ofertas."}</p>
  ${tel ? `<p style="margin:20px 0"><a href="${esc(waCliente("57" + tel, mensajeLeadWa(d, faltan)))}" style="background:#25D366;color:#0b2217;padding:10px 18px;border-radius:980px;text-decoration:none;font-weight:600">Escribirle por WhatsApp</a></p>` : ""}</div>`;
}
// Aviso interno de un lead de Salud (Estrategia Digital) en WhatsApp: el bot manda los campos ya armados.
function htmlLeadEd(d: any) {
  const campos = Object.entries(d.campos ?? {}).slice(0, 20);
  const tel = String(d.wa || "").replace(/\D/g, "");
  return `<div style="font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;max-width:620px;color:#1d2433">
  <h2 style="color:#203152;margin:0 0 12px">Salud ED (WhatsApp): ${esc(d.evento)} · ${esc(d.nombre || "sin nombre")}</h2>
  <table style="font-size:14px;border-collapse:collapse">${campos.map(([k, v]) => `<tr><td style="padding:4px 12px 4px 0;color:#646a78">${esc(k)}</td><td style="padding:4px 0">${esc(v || "—")}</td></tr>`).join("")}</table>
  ${tel ? `<p style="margin:20px 0"><a href="${esc(waCliente(tel, `Hola${primerNombre(d.nombre)}, te escribo de Vera Seguros por tu consulta de seguro de salud. ¿Te puedo ayudar por aquí?`))}" style="background:#25D366;color:#0b2217;padding:10px 18px;border-radius:980px;text-decoration:none;font-weight:600">Escribirle por WhatsApp</a></p>` : ""}</div>`;
}
// Ofertas sin repetir (el reintento puede duplicarlas), de la más barata a la más cara. Sin planes por kilómetro.
const POR_KM = /kil[oó]metr|por\s*km/i;
// Compañías quitadas del comparativo de una renovación (la carátula de la renovación siempre queda).
const quitada = (excluir: any) => (o: any) => !o.renovacion && Array.isArray(excluir) && excluir.includes(canon(o.aseguradora));
// Taxi: solo valen planes de taxi («Au Taxis»). SURA responde a un taxi con «Utilitarios y Pesados» y Quálitas directo con planes de particular:
// no sirven y no se muestran (pedido de Felipe, 2026-12-15, caso TEK392).
const esTaxi = (veh: any, uso?: unknown) => /^taxi/i.test(String(veh?.vehicle_risk?.use_type ?? uso ?? "")) || /\btaxi\b/i.test(String(veh?.line ?? ""));
const malaTaxi = (taxi: boolean, o: any) => taxi && !o?.renovacion && !/taxi/i.test(String(o?.plan ?? ""));
async function ofertasUnicas(id: string) {
  const [{ data: o }, { data: c }] = await Promise.all([db.from("auto_oferta").select("data").eq("cotizacion_id", id).eq("evento", "oferta"), db.from("auto_cotizacion").select("excluir:datos->excluir,uso:datos->>uso,veh:respuesta->data->insurable_objects->0->vehicle").eq("id", id).maybeSingle()]);
  const taxi = esTaxi(c?.veh, c?.uso);
  const m = new Map<string, any>(), fuera = quitada(c?.excluir);
  for (const x of o ?? []) if (!fuera(x.data)) m.set(`${x.data.aseguradora}|${x.data.plan}`, x.data);
  return [...m.values()].filter((x) => x.precio && !POR_KM.test(x.plan) && !malaTaxi(taxi, x)).sort((a, b) => a.precio - b.precio);
}
// Las 3 que van en el WhatsApp: Sura y Bolívar primero (si cotizaron), luego la más barata de otra aseguradora. Una por aseguradora.
function destacadas(of: any[]) {
  const una = new Map<string, any>();
  for (const o of of) if (!una.has(norm(o.aseguradora))) una.set(norm(o.aseguradora), o); // of va de barata a cara
  const pref = ["sura", "bolivar"].map((k) => una.get(k)).filter(Boolean);
  return [...pref, ...[...una.values()].filter((o) => !pref.includes(o))].slice(0, 3).sort((a, b) => a.precio - b.precio);
}
const linea = (o: any) => (o ? `${o.aseguradora} ${String(o.plan).replace(new RegExp("^" + o.aseguradora + "[\\s\\-·:]*", "i"), "")}: ${peso(o.precio)}`.replace(/\s+/g, " ") : "—");
const lineaVera = (o: any) => linea(o).replace(/^Liberty/i, "HDI");
const pdfVera = (c: any) => `https://veraseguros.com/seguros/auto/?ver=${c.id}.${c.token}&pdf=1#cotizador`; // comparativo con diseño Vera, listo para guardar en PDF
// WhatsApp con plantilla aprobada por Meta, enviada por la Bot API de Woztell (secreto WOZTELL_TOKEN, permiso bot:sendResponses).
// Botones de ambas plantillas, en este orden: 0 "Hablar con un asesor", 1 "No me interesa" (respuestas rápidas).
// WOZTELL_TOKEN2 = enviar + mover a carpeta ED (esta función). WOZTELL_TOKEN = solo enviar (lo usa la función enviar del CRM).
const wozToken = () => Deno.env.get("WOZTELL_TOKEN2") ?? Deno.env.get("WOZTELL_TOKEN") ?? "";
// resultado_cotizacion_autos_v1: plantilla de Utilidad (aprobada 2026-12-16). Reemplaza a cotizacion_autos_ofertas_v1_1, que es de Marketing y Meta
// bloqueaba en la mitad de los casos. Sin precios ni frases de venta: si se agregan, Meta la vuelve Marketing. Solo para quien pidió la cotización.
// v2 (corta, con el enlace en el botón "Ver mi cotización") se activa con config_interna wa_autos_plantilla = "v2" cuando Meta la apruebe.
const varsResultado = (c: any) => [primerNombre(saludo(c.datos)).trim() || "cliente", c.datos?.placa ? "tu vehículo de placa " + c.datos.placa : "tu vehículo 0 km"];
// Seguimiento de 24 h: seguimiento_cotizacion_autos_v1 (Utilidad) se activa con config_interna wa_autos_24h = "v1" cuando Meta la apruebe; si no, la de Marketing.
async function whatsapp24(c: any, top: any) {
  const { data } = await db.from("config_interna").select("v").eq("k", "wa_autos_24h").maybeSingle();
  return data?.v === "v1" ? whatsapp(c, "seguimiento_cotizacion_autos_v1", varsResultado(c), `${c.id}.${c.token}`)
    : whatsapp(c, "cotizacion_autos_ofertas_24h_v1_1", [saludo(c.datos).split(" ")[0], vehTxt(c.datos), linea(top)]);
}
async function whatsappResultado(c: any) {
  const ref = `${c.id}.${c.token}`, vars = varsResultado(c);
  const { data } = await db.from("config_interna").select("v").eq("k", "wa_autos_plantilla").maybeSingle();
  return data?.v === "v2" ? whatsapp(c, "resultado_cotizacion_autos_v2", vars, ref)
    : whatsapp(c, "resultado_cotizacion_autos_v1", [...vars, `https://veraseguros.com/seguros/auto/?ver=${ref}#cotizador`]);
}
// enlace: código del botón de enlace; si la plantilla lo tiene, va primero (0) y las respuestas rápidas quedan en 1 y 2.
async function whatsapp(c: any, plantilla: string, vars: string[], enlace = "") {
  const llave = wozToken();
  if (!llave) return false; // sin token: no se marca como enviado
  const ref = `${c.id}.${c.token}`;
  const r = await fetch(`https://bot.api.woztell.com/sendResponses?accessToken=${encodeURIComponent(llave)}`, { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ channelId: Deno.env.get("WOZTELL_CANAL") ?? "68fa428f24db78a9c72f8dcc", recipientId: "57" + c.datos.tel, response: [{ type: "TEMPLATE", elementName: plantilla, languageCode: "es",
      components: [
        { type: "body", parameters: vars.map((text) => ({ type: "text", text })) },
        ...(enlace ? [{ type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: enlace }] }] : []),
        { type: "button", sub_type: "quick_reply", index: enlace ? "1" : "0", parameters: [{ type: "payload", payload: "AUTO_ASESOR:" + ref }] },
        { type: "button", sub_type: "quick_reply", index: enlace ? "2" : "1", parameters: [{ type: "payload", payload: "AUTO_NOINTERES:" + ref }] }] }] }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.ok !== 1) console.error(`woztell ${plantilla} ${r.status} ${JSON.stringify(j).slice(0, 300)}`);
  if (r.ok && j.ok === 1) await aCarpetaEd(c.datos.tel);
  return r.ok && j.ok === 1;
}
// Deja el chat en la carpeta DigitalEstrategia (ed) del Inbox: ejecuta la postacción del nodo Autos_A_Carpeta_ED (bot EstrategiaDigital_v2),
// que no envía nada ni cambia la posición del cliente. Requiere el permiso bot:redirectMemberToNode; si falla, el mensaje ya salió y solo queda el registro.
async function aCarpetaEd(tel: string) {
  try {
    const r = await fetch(`https://bot.api.woztell.com/redirectMemberToNode?accessToken=${encodeURIComponent(wozToken())}`, { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ channelId: Deno.env.get("WOZTELL_CANAL") ?? "68fa428f24db78a9c72f8dcc", recipientId: "57" + tel,
        redirect: { tree: "6acf8d73dd3ccba1439e92d8", nodeCompositeId: "SUwZmk0CEBDeYsva", runPreAction: false, sendResponse: false, runPostAction: true } }) });
    const j = await r.json().catch(() => ({}));
    if (r.ok && j.ok === 1) return "ok";
    const e = `${r.status} ${JSON.stringify(j).slice(0, 200)}`;
    console.error(`woztell carpeta ed ${e}`);
    return e;
  } catch (e) { const m = (e as Error).name; console.error(`woztell carpeta ed ${m}`); return m; }
}
// Cotizaciones a medias. Parcial de WhatsApp: el bot avisa cuando el cliente deja de responder; se guarda para recordarle
// el mismo día con un enlace que llena el cotizador (?p=). Placa no encontrada en la web: correo con enlace (?c=) que pide solo marca y versión.
async function guardarParcial(d: any) {
  const tel = String(d.cel || d.wa || "").replace(/\D/g, "").replace(/^57/, "").slice(0, 10);
  if (!/^3\d{9}$/.test(tel)) return;
  const { count } = await db.from("auto_parcial").select("id", { count: "exact", head: true }).eq("tel", tel).gte("creado", new Date(Date.now() - 86_400_000).toISOString());
  if (count) return; // un recordatorio por celular al día
  const f = String(d.nac ?? "").trim(), dmy = f.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})$/);
  const nac = /^\d{4}-\d{2}-\d{2}$/.test(f) ? f : dmy ? `${dmy[3]}-${dmy[2].padStart(2, "0")}-${dmy[1].padStart(2, "0")}` : "";
  const email = txt(d.correo, 120);
  await db.from("auto_parcial").insert({ token: crypto.randomUUID().replace(/-/g, ""), tel, email: /^[^@\s]+@[^@\s]+\.\w+$/.test(email) ? email : null,
    datos: { nombre: txt(d.nombres || d.nombre, 60), apellido: txt(d.apellidos || d.apellido, 60), cedula: String(d.cedula ?? "").replace(/\D/g, "").slice(0, 12), nac,
      genero: /^f/i.test(d.genero ?? "") ? "F" : /^m/i.test(d.genero ?? "") ? "M" : "", ciudad: txt(d.ciudad, 60), placa: txt(d.placa, 7).toUpperCase().replace(/[^A-Z0-9]/g, "") } });
}
// Texto libre por WhatsApp: solo vale dentro de las 24 h desde el último mensaje del cliente (ventana de Meta).
async function whatsappTexto(tel: string, texto: string) {
  const llave = wozToken();
  if (!llave) return false;
  const r = await fetch(`https://bot.api.woztell.com/sendResponses?accessToken=${encodeURIComponent(llave)}`, { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ channelId: Deno.env.get("WOZTELL_CANAL") ?? "68fa428f24db78a9c72f8dcc", recipientId: "57" + tel, response: [{ type: "TEXT", text: texto }] }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.ok !== 1) console.error(`woztell texto ${r.status} ${JSON.stringify(j).slice(0, 300)}`);
  if (r.ok && j.ok === 1) await aCarpetaEd(tel);
  return r.ok && j.ok === 1;
}
function htmlRetomar(nombre: string, titulo: string, texto: string, link: string, boton: string) {
  return `<div style="font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;max-width:560px;margin:0 auto;color:#1d2433">
  <img src="https://veraseguros.com/assets/logo-vera-wordmark.png" alt="Vera Seguros" width="120" style="margin:16px 0">
  <h1 style="font-size:22px;color:#203152;margin:0 0 8px">${esc(nombre ? nombre + ", " + titulo : titulo.charAt(0).toUpperCase() + titulo.slice(1))}</h1>
  <p style="font-size:15px;line-height:1.5;color:#4b5263">${texto}</p>
  <p style="margin:24px 0"><a href="${link}" style="background:#25D366;color:#0b2217;padding:14px 24px;border-radius:980px;text-decoration:none;font-weight:700;display:inline-block">${boton}</a></p>
  <p style="font-size:14px;color:#4b5263">Comparamos SURA, Bolívar, HDI, Allianz, Mapfre y más aseguradoras, y expides en línea sin salir de la página.</p>
  <p style="font-size:12px;color:#646a78;line-height:1.5;margin-top:28px">Recibes este correo porque empezaste una cotización con Vera Seguros y autorizaste el contacto. Vera Asesores Ltda., NIT 901.039.892-0, Medellín. Para no recibir más correos responde "no más".</p></div>`;
}
async function tareas() {
  const ahora = Date.now(), hace = (min: number) => new Date(ahora - min * 60_000).toISOString();
  // WhatsApp (solo con config_interna wa_autos = "on"): ofertas a los 4–60 min de cotizar y seguimiento a las 23 h
  // si no ha respondido, solo de 7 a.m. a 8 p.m. (Bogotá) y hasta 30 h después. Uno de cada uno por cotización.
  let whatsapps = 0;
  const { data: on } = await db.from("config_interna").select("v").eq("k", "wa_autos").maybeSingle();
  if (on?.v === "on") {
    const { data: porWa } = await db.from("auto_cotizacion").select("id,token,datos").eq("estado", "aceptada").is("datos->renovacion", null).is("whatsapp_enviado", null).lte("creado", hace(4)).gte("creado", hace(60)).limit(10);
    for (const c of porWa ?? []) {
      const top = destacadas(await ofertasUnicas(c.id));
      if (!top.length || !/^3\d{9}$/.test(c.datos?.tel ?? "")) continue;
      if (await whatsappResultado(c)) { await db.from("auto_cotizacion").update({ whatsapp_enviado: new Date().toISOString() }).eq("id", c.id); whatsapps++; }
    }
    const hora = (new Date(ahora).getUTCHours() + 19) % 24; // Bogotá = UTC−5
    if (hora >= 7 && hora < 20) {
      const { data: por24 } = await db.from("auto_cotizacion").select("id,token,datos").not("whatsapp_enviado", "is", null).is("whatsapp_24h", null).is("datos->renovacion", null).is("wa_respuesta", null).is("wa_eleccion", null).or(`whatsapp_manual.is.null,whatsapp_manual.lt."${hace(20 * 60)}"`).lte("creado", hace(23 * 60)).gte("creado", hace(30 * 60)).limit(10);
      for (const c of por24 ?? []) {
        const top = destacadas(await ofertasUnicas(c.id));
        if (await whatsapp24(c, top[0])) { await db.from("auto_cotizacion").update({ whatsapp_24h: new Date().toISOString() }).eq("id", c.id); whatsapps++; }
      }
    }
  }
  // WhatsApp bloqueado por Meta (lo marca wa-conv): aviso al equipo, una vez por cotización, para llamar o escribir desde otro número.
  // Solo con config_interna wa_fallo_correo = "on". Apagado desde 2026-12-11 (cambio de línea y cupo de Resend); el bloqueo se sigue guardando en wa_fallo.
  const { data: avisar } = await db.from("config_interna").select("v").eq("k", "wa_fallo_correo").maybeSingle();
  const { data: bloqueados } = avisar?.v !== "on" ? { data: [] } : await db.from("auto_cotizacion").select("id,token,datos").not("wa_fallo", "is", null).is("wa_fallo_aviso", null).is("wa_respuesta", null).gte("wa_fallo", hace(24 * 60)).limit(10);
  for (const c of bloqueados ?? []) {
    const d = c.datos ?? {};
    if (await correo(EQUIPO, `LLAMAR: no le llegó el WhatsApp a ${d.nombre} ${d.apellido ?? ""} · ${d.placa || "0 km"} · ${d.tel}`, htmlBloqueado(c, await ofertasUnicas(c.id)))) await db.from("auto_cotizacion").update({ wa_fallo_aviso: new Date().toISOString() }).eq("id", c.id);
  }
  // Placa que Agentemotor no conoce y el cliente no terminó de elegir marca y versión en 15 min: aviso al equipo para ayudarle.
  const { data: aMedias } = await db.from("auto_cotizacion").select("id,token,datos,creado").eq("estado", "rechazada").is("correo_interno", null).is("datos->renovacion", null).ilike("respuesta->>message", "%placa no encontrada%").lte("creado", hace(15)).gte("creado", hace(180)).limit(10);
  for (const c of aMedias ?? []) {
    const d = c.datos ?? {};
    const { count: otra } = await db.from("auto_cotizacion").select("id", { count: "exact", head: true }).eq("datos->>placa", d.placa ?? "").gt("creado", c.creado).in("estado", ["aceptada", "completada"]);
    if (otra || await correo(EQUIPO, `${marcaCrm(d)}No terminó de cotizar, ayudarle: ${d.nombre} ${d.apellido} · ${d.placa} · ${d.tel}`,
      htmlInterno({ ...c, estado: "falta elegir marca, año y versión (Agentemotor no conoce la placa)", opp_id: null, pdf_url: null }, [], []))) await db.from("auto_cotizacion").update({ correo_interno: new Date().toISOString() }).eq("id", c.id);
  }
  // Pasos de CRM → Correos: el gerente puede apagar cada uno.
  const { data: pasos } = await db.from("correo_paso").select("id,activo").in("id", ["autos_propuesta", "autos_24h"]);
  const apagado = (id: string) => (pasos ?? []).some((x: any) => x.id === id && x.activo === false);
  // Propuesta al equipo y al cliente a la vez, cuando respondieron las 10 aseguradoras o a los 15 min (las que falten ya no llegan). Solo las de las últimas 3 h.
  const completa = async (c: any) => { if (c.creado <= hace(15)) return true;
    const { data: o } = await db.from("auto_oferta").select("data").eq("cotizacion_id", c.id);
    return new Set((o ?? []).map((x: any) => norm(x.data?.aseguradora)).filter(Boolean)).size >= 10; };
  let internos = 0;
  const { data: nuevas } = await db.from("auto_cotizacion").select("id,token,datos,estado,opp_id,pdf_url,creado,pdf_b64:respuesta->>url_pdf_comparativo_b64,veh:respuesta->data->insurable_objects->0->vehicle").is("correo_interno", null).eq("estado", "aceptada").is("datos->renovacion", null).lte("creado", hace(2)).gte("creado", hace(180)).limit(10);
  for (const c of nuevas ?? []) {
    if (!(await completa(c))) continue;
    const { data: o } = await db.from("auto_oferta").select("evento,data").eq("cotizacion_id", c.id);
    const ofertas = await ofertasUnicas(c.id), cotizaron = new Set(ofertas.map((x) => norm(x.aseguradora)));
    const taxi = esTaxi(c.veh, c.datos?.uso);
    const fallas = [...(o ?? []).filter((x) => x.evento === "error" && !cotizaron.has(norm(x.data.aseguradora))).map((x) => x.data),
      ...(o ?? []).filter((x) => x.evento === "oferta" && malaTaxi(taxi, x.data)).map((x) => ({ aseguradora: x.data.aseguradora, estado: `cotizó «${x.data.plan}» ${peso(x.data.precio)}, no es plan de taxi: no se le mostró al cliente` }))];
    const d = c.datos ?? {};
    if (await correo(EQUIPO, `${marcaCrm(d)}${marcaMenor(d)}Cotización autos: ${d.nombre} ${d.apellido} · ${d.placa || "0 km"} · ${ofertas.length ? "desde " + peso(ofertas[0].precio) : taxi ? "TAXI sin oferta, buscarle plan" : c.datos?.uso || c.datos?.placa_tipo ? "UTILITARIO/PÚBLICO sin oferta, buscarle plan" : c.estado}`, htmlInterno(c, ofertas, fallas), ofertas.length ? c.pdf_b64 : null)) {
      await db.from("auto_cotizacion").update({ correo_interno: new Date().toISOString() }).eq("id", c.id); internos++;
    }
  }
  // Al cliente: la propuesta (mismo momento que el equipo), el cierre a las 24 h y nada más hasta el día 16 (autos-semanal).
  let clientes = 0;
  const { data: paraCliente } = apagado("autos_propuesta") ? { data: [] } : await db.from("auto_cotizacion").select("id,token,datos,opp_id,creado,pdf_b64:respuesta->>url_pdf_comparativo_b64").eq("estado", "aceptada").is("datos->renovacion", null).is("correo_cliente", null).lte("creado", hace(2)).gte("creado", hace(180)).limit(10);
  for (const c of paraCliente ?? []) {
    if (!(await completa(c))) continue;
    const ofertas = await ofertasUnicas(c.id);
    if (!c.datos?.email || !ofertas.length) { if (!c.datos?.email || c.creado < hace(60)) await db.from("auto_cotizacion").update({ correo_cliente: new Date().toISOString() }).eq("id", c.id); continue; }
    if (await correo(c.datos.email, ...enIdioma(c.datos, `${saludo(c.datos)}, tus ofertas de seguro todo riesgo para ${c.datos.placa || "tu vehículo 0 km"}`, htmlSeguimiento(c, ofertas, 0)), null)) {
      await db.from("auto_cotizacion").update({ correo_cliente: new Date().toISOString() }).eq("id", c.id); clientes++;
    }
  }
  // Cierre a las 24 horas, solo si no ha expedido, elegido ni pedido no recibir más.
  let correos = 0;
  for (const [h, col] of (apagado("autos_24h") ? [] : [[24, "correo_24h"]]) as [number, string][]) {
    const { data: lista } = await db.from("auto_cotizacion").select("id,token,datos,opp_id,creado,wa_eleccion,retoma_baja,pdf_b64:respuesta->>url_pdf_comparativo_b64").eq("estado", "aceptada").is("datos->renovacion", null).is(col, null).lte("creado", hace(h * 60)).gte("creado", hace((h + 12) * 60)).limit(20);
    for (const c of lista ?? []) {
      const { count: exp } = await db.from("auto_expedicion").select("id", { count: "exact", head: true }).eq("cotizacion_id", c.id);
      const d = c.datos ?? {}, { data: cliente } = exp ? { data: true } : await db.rpc("ya_es_cliente", { p_tel: d.tel ?? "", p_email: d.email ?? "", p_cedula: d.cedula ?? "", p_placa: d.placa ?? "", p_desde: c.creado });
      if (!c.datos?.email || exp || c.wa_eleccion || c.retoma_baja || cliente !== false) { // ya lo tomó (CRM, correo) o no se pudo comprobar
        await db.from("auto_cotizacion").update({ [col]: new Date().toISOString() }).eq("id", c.id); continue; }
      const ofertas = await ofertasUnicas(c.id);
      if (await correo(c.datos.email, ...enIdioma(c.datos, `${saludo(c.datos)}, no pierdas la oferta de tu seguro todo riesgo`, htmlSeguimiento(c, ofertas, h)), null)) {
        await db.from("auto_cotizacion").update({ [col]: new Date().toISOString() }).eq("id", c.id); correos++;
      }
    }
  }
  // Retomar cotizaciones a medias, el mismo día y solo de 7 a.m. a 9 p.m. (Bogotá).
  let retomas = 0;
  const hb = (new Date(ahora).getUTCHours() + 19) % 24;
  if (hb >= 7 && hb < 21) {
    const { data: ps } = await db.from("auto_parcial").select("id,token,tel,email,datos,creado").is("avisado", null).lte("creado", hace(30)).gte("creado", hace(12 * 60)).limit(10);
    for (const p of ps ?? []) {
      const { count } = await db.from("auto_cotizacion").select("id", { count: "exact", head: true }).eq("datos->>tel", p.tel).gte("creado", p.creado);
      if (count) { await db.from("auto_parcial").update({ avisado: new Date().toISOString(), aviso: { omitido: "ya cotizó" } }).eq("id", p.id); continue; }
      const link = (canal: string) => `https://veraseguros.com/seguros/auto/?p=${p.id}.${p.token}&${utm(canal, "autos_parcial")}#cotizador`, n = String(p.datos?.nombre || "").split(" ")[0], placa = p.datos?.placa ? " para la placa " + p.datos.placa : "";
      const wa = await whatsappTexto(p.tel, `Hola${n ? " " + n : ""}, te escribe Vera Seguros. No alcanzaste a terminar la cotización de tu seguro todo riesgo${placa}. Te guardamos tus datos: termínala aquí en 2 minutos, compara las aseguradoras y expide en línea: ${link("whatsapp")}`);
      const mail = p.email ? await correo(p.email, `${n || "Hola"}, no pierdas tu cotización del seguro todo riesgo`, htmlRetomar(n, "no pierdas tu cotización", `No alcanzaste a terminar la cotización de tu seguro todo riesgo${esc(placa)}. Te guardamos tus datos: termínala en 2 minutos, compara los precios de las aseguradoras y expide tu póliza en línea.`, link("correo"), "Terminar mi cotización")) : false;
      await db.from("auto_parcial").update({ avisado: new Date().toISOString(), aviso: { wa, mail } }).eq("id", p.id); retomas++;
    }
    // Placa no encontrada (web): el cliente no terminó con marca y versión. Otros rechazos (edad, públicos) no se pueden retomar así.
    const { data: rech } = await db.from("auto_cotizacion").select("id,token,datos,creado,msg:respuesta->>message").eq("estado", "rechazada").is("datos->renovacion", null).is("correo_cliente", null).lte("creado", hace(20)).gte("creado", hace(24 * 60)).limit(10);
    for (const c of rech ?? []) {
      const d = c.datos ?? {};
      const { count } = await db.from("auto_cotizacion").select("id", { count: "exact", head: true }).eq("datos->>tel", d.tel ?? "").neq("estado", "rechazada").gte("creado", c.creado);
      let ok = false;
      if (!count && d.email && /placa no encontrada/i.test(c.msg ?? "")) {
        ok = await correo(d.email, ...enIdioma(d, `${saludo(d)}, te falta un paso para ver los precios de tu seguro`, htmlRetomar(saludo(d), "te falta un paso", `No encontramos los datos de la placa ${esc(d.placa || "")} en el sistema de las aseguradoras. Ya tenemos todos tus datos: solo elige marca, año y versión de tu vehículo y verás los precios al instante, sin otro código SMS.`, `https://veraseguros.com/seguros/auto/?c=${c.id}.${c.token}&${utm("correo", "autos_placa")}#cotizador`, "Ver mis precios")));
        if (ok) retomas++;
      }
      await db.from("auto_cotizacion").update({ correo_cliente: new Date().toISOString() }).eq("id", c.id);
    }
  }
  return { correos, whatsapps, internos, clientes, retomas };
}

// Expedición desde la página: el cliente elige una oferta, llena el SARLAFT y sube tarjeta de propiedad y cédula.
// Las fotos quedan en el bucket privado "expediciones"; el equipo recibe todo por correo y la oferta se marca
// "Recomendada" en Agentemotor para que el asesor la encuentre en el CRM y la expida.
const TIPOS: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic", "application/pdf": "pdf" };
async function expedir(b: any) {
  const { data: c } = await db.from("auto_cotizacion").select("id,token,datos,opp_id,creado,pdf_b64:respuesta->>url_pdf_comparativo_b64").eq("id", txt(b.id, 40)).maybeSingle();
  if (!c || c.token !== b.t) return { status: 403, body: { ok: false } };
  if (!b.acepta) return { status: 400, body: { ok: false, error: "acepta" } };
  if (c.datos?.prueba) return { status: 200, body: { ok: true, prueba: true } }; // ambiente de prueba: sin archivos, correos ni Agentemotor
  const { count } = await db.from("auto_expedicion").select("id", { count: "exact", head: true }).eq("cotizacion_id", c.id);
  if ((count ?? 0) >= 3) return { status: 429, body: { ok: false, error: "limite" } };
  // La oferta tiene que ser de esta cotización (no se confía en el precio que manda el navegador).
  const { data: ofs } = await db.from("auto_oferta").select("data").eq("cotizacion_id", c.id).eq("evento", "oferta");
  const of = (ofs ?? []).map((x) => x.data).find((o) => (b.oferta?.id && String(o.id) === String(b.oferta.id)) || (!b.oferta?.id && o.aseguradora === b.oferta?.aseguradora && o.plan === b.oferta?.plan));
  if (!of) return { status: 400, body: { ok: false, error: "oferta" } };
  // Campos del SARLAFT como [sección, campo, valor]; el formulario decide cuáles, aquí solo se limitan.
  const campos = (Array.isArray(b.campos) ? b.campos : []).slice(0, 150).map((x: any) => [txt(x?.[0], 60), txt(x?.[1], 120), txt(String(x?.[2] ?? ""), 400)]).filter((x: string[]) => x[1]);
  const archivos = (Array.isArray(b.archivos) ? b.archivos : []).slice(0, 6);
  if (!archivos.some((a: any) => a?.rol === "tarjeta" || a?.rol === "factura") || !archivos.some((a: any) => a?.rol === "cedula")) return { status: 400, body: { ok: false, error: "archivos" } };
  const rutas: string[] = [], adjuntos: { filename: string; content: string }[] = [];
  for (const [i, a] of archivos.entries()) {
    const ext = TIPOS[a?.tipo]; const b64 = typeof a?.b64 === "string" ? a.b64.replace(/^data:[^,]+,/, "") : "";
    if (!ext || !b64 || b64.length > 8_400_000) return { status: 400, body: { ok: false, error: "archivo" } }; // ~6 MB
    const bytes = Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0));
    const nombre = `${txt(a.rol, 20).replace(/\W/g, "") || "archivo"}-${i + 1}.${ext}`, ruta = `${c.id}/${Date.now()}-${nombre}`;
    const { error } = await db.storage.from("expediciones").upload(ruta, bytes, { contentType: a.tipo });
    if (error) { console.error(`storage ${error.message}`); return { status: 500, body: { ok: false } }; }
    rutas.push(ruta); adjuntos.push({ filename: nombre, content: b64 });
  }
  const { data: e } = await db.from("auto_expedicion").insert({ cotizacion_id: c.id, oferta: of, sarlaft: campos, archivos: rutas }).select("id").single();
  await db.from("auto_cotizacion").update({ wa_eleccion: { aseguradora: of.aseguradora, plan: of.plan, precio: of.precio, fecha: new Date().toISOString(), via: "web" } }).eq("id", c.id);
  if (of.id) await agm("/app/co/customers/update_view_status", { method: "POST", body: JSON.stringify({ sale_order: String(of.id), view_status: "Recomendada", tenant: TENANT }) }).catch(() => null);
  const d = c.datos ?? {}, veh = d.placa ? "placa " + d.placa : "vehículo 0 km";
  const fila = (k: string, v: unknown) => `<tr><td style="padding:4px 12px 4px 0;color:#646a78;vertical-align:top">${esc(k)}</td><td style="padding:4px 0">${esc(v || "—")}</td></tr>`;
  let sec = "", tabla = "";
  for (const [s, k, v] of campos) { if (s !== sec) { sec = s; tabla += `<tr><td colspan="2" style="padding:14px 0 4px;font-weight:700;color:#203152">${esc(s)}</td></tr>`; } tabla += fila(k, v); }
  const htmlEquipo = `<div style="font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;max-width:680px;color:#1d2433">
  <h2 style="color:#203152;margin:0 0 6px">EXPEDIR: ${esc(d.nombre)} ${esc(d.apellido)} · ${esc(veh)}</h2>${avisoCrm(d)}
  <p style="font-size:15px;margin:0 0 14px"><b>${esc(of.aseguradora)} · ${esc(of.plan)}</b>${of.nivel ? " (" + esc(of.nivel) + ")" : ""} · <b>${of.precio ? peso(of.precio) : "—"}</b> al año · Ref. Agente Motor ${esc(c.opp_id || "—")}</p>
  ${d.valor ? `<p style="font-size:14px;background:#fdecea;padding:10px 12px;border-radius:8px"><b>POR DEBAJO DEL VALOR FASECOLDA.</b> Pidió ${peso(d.valor)} (valor Fasecolda ${peso(d.guia)}) y esta oferta asegura ${esc(vaDe(of) || "un valor por confirmar")}. Confirma el valor con la aseguradora antes de expedir.</p>` : ""}
  <p style="font-size:14px;background:#fff8e1;padding:10px 12px;border-radius:8px">El cliente ya eligió y envió SARLAFT, ${d.placa ? "tarjeta de propiedad" : "factura de compra (vehículo 0 km, sin matrícula; la fecha de entrega va en la tabla)"} y cédula (adjuntos). En Agente Motor la oferta quedó como <b>Recomendada</b>. Falta expedir con la aseguradora y enviarle la póliza.</p>
  <table style="font-size:14px;border-collapse:collapse">${fila("Celular", d.tel)}${fila("Correo", d.email)}${fila("Cédula", d.doc)}</table>
  <table style="font-size:14px;border-collapse:collapse;margin-top:6px">${tabla}</table>
  <p style="margin:20px 0"><a href="${esc(waCliente("57" + d.tel, `Hola${primerNombre(saludo(d))}, te escribo de Vera Seguros. Recibimos tus documentos para expedir tu póliza ${of.aseguradora} ${of.plan} (${veh}). Yo te acompaño en los pasos que siguen.`))}" style="background:#25D366;color:#0b2217;padding:10px 18px;border-radius:980px;text-decoration:none;font-weight:600">Escribirle por WhatsApp</a>
  &nbsp; <a href="https://veraseguros.com/seguros/auto/?ver=${c.id}.${c.token}#cotizador" style="color:#2d4777">Ver sus ofertas</a></p></div>`;
  const okEq = await correo(EQUIPO, `${marcaCrm(d)}${marcaMenor(d)}EXPEDIR póliza autos: ${d.nombre} ${d.apellido} · ${veh} · ${of.aseguradora} ${of.plan} ${of.precio ? peso(of.precio) : ""}`, htmlEquipo, c.pdf_b64, adjuntos);
  let okCl = false;
  if (d.email) okCl = await correo(d.email, ...enIdioma(d, `${saludo(d)}, tu póliza ${of.aseguradora} quedó en proceso de expedición`, `<div style="font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;max-width:560px;margin:0 auto;color:#1d2433">
  <img src="https://veraseguros.com/assets/logo-vera-wordmark.png" alt="Vera Seguros" width="120" style="margin:16px 0">
  <h1 style="font-size:22px;color:#203152;margin:0 0 8px">${esc(saludo(d))}, tu póliza quedó en proceso de expedición</h1>
  <p style="font-size:15px;line-height:1.5;color:#4b5263">Recibimos tus datos y documentos para el seguro todo riesgo de tu ${esc(veh)}:</p>
  <p style="font-size:16px;font-weight:700;color:#203152">${esc(of.aseguradora)} · ${esc(of.plan)} · ${of.precio ? peso(of.precio) : ""} al año</p>${d.valor ? `<p style="font-size:15px;line-height:1.5;background:#fff8e1;color:#5c4400;padding:12px 14px;border-radius:10px">Esta oferta asegura <b>${esc(vaDe(of) || "un valor por confirmar")}</b>. Valor Fasecolda: ${peso(d.guia)}. En pérdida total o hurto recibirías como máximo el valor asegurado, menos el deducible.</p>` : ""}
  <p style="font-size:15px;line-height:1.5;color:#4b5263">Un asesor de Vera Seguros te contacta para confirmar la inspección (si la aseguradora la pide), el pago y enviarte la póliza.</p>
  <p style="margin:24px 0"><a href="https://wa.me/573156705627?text=${encodeURIComponent(`Hola Vera Seguros, soy ${d.nombre} ${d.apellido}. Envié los documentos para expedir ${of.aseguradora} ${of.plan} para la ${veh}.${c.opp_id ? " Ref. " + c.opp_id : ""}`)}" style="background:#25D366;color:#0b2217;padding:14px 24px;border-radius:980px;text-decoration:none;font-weight:600;display:inline-block">Hablar con mi asesor</a></p>
  <p style="font-size:12px;color:#646a78;line-height:1.5;margin-top:28px">La expedición está sujeta a la aceptación de la aseguradora, a la inspección del vehículo cuando aplique y al pago. Vera Asesores Ltda., NIT 901.039.892-0, Medellín.</p></div>`), c.pdf_b64);
  await db.from("auto_expedicion").update({ correo_equipo: okEq ? new Date().toISOString() : null, correo_cliente: okCl ? new Date().toISOString() : null }).eq("id", e!.id);
  return { status: 200, body: { ok: true } };
}

Deno.serve(async (req) => {
  const url = new URL(req.url);
  const cb = url.searchParams.get("cb");
  if (cb && req.method === "POST") return callback(req, cb);
  if (url.searchParams.has("tareas") && req.method === "POST") {
    const { data: k } = await db.from("config_interna").select("v").eq("k", "tareas_token").single();
    if (!k?.v || req.headers.get("x-tarea") !== k.v) return new Response("no", { status: 403 });
    // ?tareas&reenvio24=<ids>: reenvío puntual del WhatsApp de 24 h (p. ej. tras una caída de Woztell). Solo a quien no lo recibió.
    // Mover a ED chats ya enviados (no manda mensajes): ?tareas&carpeta_ed=<id de cotización>,<id>
    const aEd = (url.searchParams.get("carpeta_ed") ?? "").split(",").map((x) => txt(x, 40)).filter(Boolean).slice(0, 50);
    if (aEd.length) {
      const { data: cs } = await db.from("auto_cotizacion").select("id,datos").in("id", aEd);
      const r: Record<string, string> = {};
      for (const c of cs ?? []) r[c.id] = /^3\d{9}$/.test(c.datos?.tel ?? "") ? await aCarpetaEd(c.datos.tel) : "sin celular";
      return new Response(JSON.stringify(r), { headers: { "content-type": "application/json" } });
    }
    const ids = (url.searchParams.get("reenvio24") ?? "").split(",").map((x) => txt(x, 40)).filter(Boolean).slice(0, 50);
    if (ids.length) {
      let enviados = 0;
      const { data: cs } = await db.from("auto_cotizacion").select("id,token,datos").in("id", ids).is("whatsapp_24h", null);
      for (const c of cs ?? []) {
        const top = destacadas(await ofertasUnicas(c.id));
        if (!top.length || !/^3\d{9}$/.test(c.datos?.tel ?? "")) continue;
        if (await whatsapp24(c, top[0])) {
          await db.from("auto_cotizacion").update({ whatsapp_24h: new Date().toISOString() }).eq("id", c.id); enviados++;
        }
      }
      return new Response(JSON.stringify({ enviados, de: ids.length }), { headers: { "content-type": "application/json" } });
    }
    return new Response(JSON.stringify(await tareas()), { headers: { "content-type": "application/json" } });
  }
  // El bot de Woztell avisa al equipo cuando alguien termina el cotizador de WhatsApp (llave en config_interna bot_key).
  if (url.searchParams.get("alerta") === "wa" && req.method === "POST") {
    const { data: k } = await db.from("config_interna").select("v").eq("k", "bot_key").single();
    if (!k?.v || req.headers.get("x-bot") !== k.v) return new Response("no", { status: 403 });
    const d = await req.json().catch(() => ({}));
    if (d.area === "ED") return new Response(JSON.stringify({ ok: await correo(EQUIPO, `Salud ED (WhatsApp): ${txt(d.evento, 40)} · ${txt(d.nombre, 60) || "sin nombre"}`, htmlLeadEd(d)) }), { headers: { "content-type": "application/json" } });
    console.log(`alerta wa parcial=${!!d.parcial} cel=${!!d.cel} wa=${!!d.wa} campos=${Object.keys(d).join(",")}`);
    if (d.parcial) await guardarParcial(d).catch((e) => console.error(`parcial ${e}`));
    const ok = await correo(EQUIPO, `${d.parcial ? "Cotización PARCIAL auto" : "Cotizar auto"} (WhatsApp): ${txt(d.nombre || d.nombres, 60) || "sin nombre"} · ${txt(d.placa, 10) || "0 km"}`, htmlLeadWa(d));
    return new Response(JSON.stringify({ ok }), { headers: { "content-type": "application/json" } });
  }
  // El bot de Woztell (sin Origin) consulta las ofertas con ?wa=<id>.<token> y registra la elegida con POST {"elegida": índice}.
  // ?tabla=<id>.<token>: Excel (CSV) con todas las condiciones · ?pdf=<id>.<token>&o=<oferta>: PDF de la aseguradora (copia propia si existe).
  const tabla = url.searchParams.get("tabla") ?? url.searchParams.get("pdf");
  if (tabla && req.method === "GET") {
    const [id, t] = tabla.split(".");
    const { data: c } = await db.from("auto_cotizacion").select("id,token,datos").eq("id", txt(id, 40)).maybeSingle();
    if (!c || c.token !== t) return new Response("Enlace no válido", { status: 403 });
    if (url.searchParams.has("pdf")) {
      const { data: o } = await db.from("auto_oferta").select("data").eq("cotizacion_id", c.id).eq("evento", "oferta").eq("data->>id", txt(url.searchParams.get("o"), 20)).limit(1).maybeSingle();
      let destino = /^https:\/\/agm-storage-pro\.s3\.[\w-]+\.amazonaws\.com\//.test(o?.data?.pdf ?? "") ? o.data.pdf : ""; // solo S3 de Agentemotor
      if (o?.data?.pdf_vera) destino = (await db.storage.from("cotizaciones-pdf").createSignedUrl(o.data.pdf_vera, 600)).data?.signedUrl ?? destino;
      return destino ? Response.redirect(destino, 302) : new Response("Esta aseguradora no envió PDF", { status: 404 });
    }
    const csv = tablaCsv(c, await ofertasUnicas(c.id));
    return new Response(csv, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="Condiciones ${txt(c.datos?.placa, 8) || "0km"} - Vera Seguros.csv"` } });
  }
  const wa = url.searchParams.get("wa");
  if (wa) {
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    const [id, t] = wa.split(".");
    const { data: c } = await db.from("auto_cotizacion").select("id,token,datos").eq("id", txt(id, 40)).maybeSingle();
    if (!c || c.token !== t) return json({ ok: false }, 403);
    const ofertas = (await ofertasUnicas(c.id)).slice(0, 10).map((o) => ({ aseguradora: o.aseguradora, plan: o.plan, precio: o.precio }));
    if (req.method === "POST") {
      const o = ofertas[Number((await req.json().catch(() => ({}))).elegida)];
      if (o) await db.from("auto_cotizacion").update({ wa_eleccion: { ...o, fecha: new Date().toISOString() } }).eq("id", c.id);
      return json({ ok: !!o, elegida: o ?? null });
    }
    await db.from("auto_cotizacion").update({ wa_respuesta: new Date().toISOString() }).eq("id", c.id).is("wa_respuesta", null);
    const d = c.datos ?? {};
    return json({ ok: true, nombre: d.nombre ?? "", vehiculo: d.valor ? vehTxt(d) : d.placa || "tu vehículo 0 km", ofertas,
      datos: { nombre: d.nombre, apellido: d.apellido, cedula: d.doc, nac: d.nac, genero: d.genero, ciudad: d.ciudad, correo: d.email, cel: d.tel, placa: d.placa, modelo: d.modelo, ceroKm: d.ceroKm } });
  }

  const origin = req.headers.get("origin") ?? "";
  const cors = { "Access-Control-Allow-Origin": ORIGENES.includes(origin) ? origin : ORIGENES[0], "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "content-type, authorization", "Content-Type": "application/json" };
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST" || !ORIGENES.includes(origin)) return new Response('{"ok":false}', { status: 403, headers: cors });
  const res = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: cors });
  const b = await req.json().catch(() => ({}));
  try {
    switch (b.accion) {
      case "ciudades": {
        const q = txt(b.q, 30); if (q.length < 3) return res([]);
        const r = await agm(`/seguros/geozone/co/?city_name_like=${encodeURIComponent(q)}`);
        return res((r.body?.response ?? []).slice(0, 12).map((c: any) => ({ code: c.city_code, nombre: `${c.city_name}, ${c.state_name}` })));
      }
      case "placa": return res(await tipoPlaca(txt(b.placa, 7).toUpperCase().replace(/[^A-Z0-9]/g, "")));
      case "marcas": return res((await agm("/seguros/co/vehicles/consultar/lista-marcas")).body ?? []);
      case "referencias": return res((await agm(`/seguros/co/vehicles/consultar/lista-ref-abr?marca=${encodeURIComponent(txt(b.marca))}&modelo=${Number(b.modelo) || 0}`)).body ?? []);
      case "vehiculos": return res((await versiones(b.marca, b.modelo, b.ref, !!b.ceroKm)).slice(0, 40));
      case "sms": { // Twilio limita por número; aquí 60 por IP cada hora y 3000 al día en total, solo contra fraude de SMS (tabla auto_sms)
        const tel = txt(b.telefono, 10).replace(/\D/g, "");
        if (!/^3\d{9}$/.test(tel)) return res({ ok: false, error: "telefono" }, 400);
        if (tel === PRUEBA.tel) return res({ ok: true }); // ambiente de prueba: sin Twilio
        const ip_hash = await sha((req.headers.get("x-forwarded-for")?.split(",")[0] ?? "") + new Date().toISOString().slice(0, 10));
        const [{ count: mias }, { count: total }] = await Promise.all([
          db.from("auto_sms").select("id", { count: "exact", head: true }).eq("ip_hash", ip_hash).gte("creado", new Date(Date.now() - 3_600_000).toISOString()),
          db.from("auto_sms").select("id", { count: "exact", head: true }).gte("creado", new Date(Date.now() - 86_400_000).toISOString())]);
        if ((mias ?? 0) >= 60 || (total ?? 0) >= 3000) return res({ ok: false, error: "limite" }, 429); // solo antifraude de SMS: en celular muchas personas comparten IP
        await db.from("auto_sms").insert({ ip_hash });
        return res({ ok: !!(await verify("Verifications", { To: "+57" + tel, Channel: "sms", Locale: "es" })) });
      }
      case "codigo_wa": { // código por WhatsApp (Woztell); los topes están en _shared/codigo_wa.ts
        const tel = txt(b.telefono, 15).replace(/\D/g, "");
        if (tel === PRUEBA.tel) return res({ ok: true }); // ambiente de prueba: el código es fijo, no se envía
        const r = await enviarCodigoWa(db, tel, await sha((req.headers.get("x-forwarded-for")?.split(",")[0] ?? "") + new Date().toISOString().slice(0, 10)));
        return res(r.ok ? { ok: true } : { ok: false, error: r.error });
      }
      case "codigo_correo": { // código al correo (sin costo); mismos topes por IP que el SMS + 3 cada 15 min y 8 al día por correo
        const correo = txt(b.correo, 120).toLowerCase();
        if (!correoValido(correo)) return res({ ok: false, error: "correo" }, 400);
        if (correo === PRUEBA.correo) return res({ ok: true }); // ambiente de prueba: el código es fijo, no se envía
        const ip_hash = await sha((req.headers.get("x-forwarded-for")?.split(",")[0] ?? "") + new Date().toISOString().slice(0, 10));
        const cuenta = (col: string, v: string, min: number) => db.from("auto_codigo").select("id", { count: "exact", head: true }).eq(col, v).gte("creado", new Date(Date.now() - min * 60_000).toISOString());
        const [{ count: ipH }, { count: c15 }, { count: cDia }] = await Promise.all([cuenta("ip_hash", ip_hash, 60), cuenta("correo", correo, 15), cuenta("correo", correo, 1440)]);
        if ((ipH ?? 0) >= 60 || (c15 ?? 0) >= 3 || (cDia ?? 0) >= 8) return res({ ok: false, error: "limite" }, 429);
        const codigo = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, "0");
        await db.from("auto_codigo").update({ usado: true }).eq("correo", correo).eq("usado", false);
        await db.from("auto_codigo").insert({ correo, hash: await hmac(`${correo}:${codigo}`), ip_hash, vence: new Date(Date.now() + MIN_CODIGO * 60_000).toISOString() });
        const ok = await correo_(correo, codigo, b.idioma);
        return res({ ok });
      }
      case "auth": { await token(); return res({ ok: tok !== "" }); } // diagnóstico sin costo
      case "cotizar": { const r = await cotizar(b, req.headers.get("x-forwarded-for")?.split(",")[0] ?? "", await empleado(req)); return res(r.body, r.status); }
      case "expedir": { const r = await expedir(b); return res(r.body, r.status); }
      case "wz": { // botón "Enviar por Woztell" del correo interno: plantilla de Utilidad con el enlace a sus ofertas
        const { data: c } = await db.from("auto_cotizacion").select("id,token,datos,whatsapp_manual,wa_fallo").eq("id", txt(b.id, 40)).maybeSingle();
        if (!c || c.token !== b.t) return res({ ok: false }, 403);
        if (c.wa_fallo && c.whatsapp_manual && c.wa_fallo > c.whatsapp_manual && Date.now() - Date.parse(c.wa_fallo) < 24 * 3_600_000) return res({ ok: false, error: "bloqueado" }); // Meta bloqueó hoy este mismo envío: insistir no sirve
        if (c.whatsapp_manual && Date.now() - Date.parse(c.whatsapp_manual) < 12 * 3_600_000) return res({ ok: false, error: "reciente" });
        const of = await ofertasUnicas(c.id), d = c.datos ?? {};
        if (!of.length || !/^3\d{9}$/.test(d.tel ?? "")) return res({ ok: false, error: "datos" });
        const ok = await whatsappResultado(c);
        if (ok) await db.from("auto_cotizacion").update({ whatsapp_manual: new Date().toISOString() }).eq("id", c.id);
        return res({ ok, nombre: d.nombre ?? "" });
      }
      case "previo": { // datos para retomar desde un enlace: tipo p = parcial de WhatsApp, c = cotización con placa no encontrada
        const [id, t] = txt(b.ref, 80).split(".");
        if (b.tipo === "p") {
          const { data: p } = await db.from("auto_parcial").select("token,tel,email,datos").eq("id", txt(id, 40)).maybeSingle();
          if (!p || p.token !== t) return res({ ok: false }, 403);
          return res({ ok: true, datos: { ...p.datos, tel: p.tel, email: p.email ?? "" } });
        }
        const { data: c } = await db.from("auto_cotizacion").select("token,estado,datos").eq("id", txt(id, 40)).maybeSingle();
        if (!c || c.token !== t) return res({ ok: false }, 403);
        const d = c.datos ?? {};
        return res({ ok: true, completar: c.estado === "rechazada", datos: { nombre: d.nombre, apellido: d.apellido, cedula: d.doc, nac: d.nac, genero: d.genero, placa: d.placa, tel: d.tel, email: d.email, ciudadCode: d.ciudad, ...(d.empresa ? { empresa: d.empresa } : {}) } });
      }
      case "ofertas": {
        const { data: c } = await db.from("auto_cotizacion").select("id,token,estado,pdf_url,creado,opp_id,datos,veh:respuesta->data->insurable_objects->0->vehicle").eq("id", txt(b.id, 40)).maybeSingle();
        if (!c || c.token !== b.t) return res({ ok: false }, 403);
        // Ficha técnica del vehículo que cotizó Agentemotor (guía Fasecolda), para que el cliente confirme que es el suyo.
        const v: any = c.veh ?? {}, vc = v.vehicle_codification ?? {};
        const vehiculo = v.brand ? { marca: v.brand, linea: v.line, modelo: v.model, tipo: v.type, fasecolda: v.codification?.code ?? c.datos?.fasecolda, valor: v.vehicle_risk?.commercial_price ?? v.price_sugested,
          cilindraje: v.cylinder, combustible: vc.fuel, caja: vc.tipo_caja, servicio: vc.servicio, pasajeros: vc.number_passengers, cero_km: !!v.vehicle_risk?.in_agency, foto: v.imagen?.codigo_foto?.[0]?.nombre ?? "" } : null;
        const { data: o } = await db.from("auto_oferta").select("evento,data").eq("cotizacion_id", c.id).order("id");
        const unicas = new Map<string, any>(), fallas = new Map<string, any>();
        const fuera = quitada(c.datos?.excluir), taxi = esTaxi(c.veh, c.datos?.uso);
        for (const x of o ?? []) {
          if (fuera(x.data)) continue;
          if (x.evento === "oferta" && malaTaxi(taxi, x.data)) fallas.set(String(x.data.aseguradora).toLowerCase(), { aseguradora: x.data.aseguradora, motivo: "Sin plan para taxi", tecnico: false });
          else if (x.evento === "oferta") { if (!POR_KM.test(x.data.plan)) unicas.set(x.data.id ? String(x.data.id) : `${x.data.aseguradora}|${x.data.plan}|${x.data.precio}`, x.data); }
          else fallas.set(String(x.data.aseguradora).toLowerCase(), { aseguradora: x.data.aseguradora, motivo: x.data.estado, tecnico: !!x.data.tecnico });
        }
        const ofertas = [...unicas.values()], cotizaron = new Set(ofertas.map((x) => String(x.aseguradora).toLowerCase()));
        return res({ ok: true, taxi, trabajo: !!(c.datos?.uso || c.datos?.placa_tipo), estado: c.estado, pdf: c.pdf_url, opp: c.opp_id, previo: { nombre: c.datos?.nombre, apellido: c.datos?.apellido, doc: c.datos?.doc, nac: c.datos?.nac, genero: c.datos?.genero, email: c.datos?.email, tel: c.datos?.tel, ciudad: c.datos?.ciudad }, cliente: `${c.datos?.nombre ?? ""} ${c.datos?.apellido ?? ""}`.trim(), placa: c.datos?.placa ?? "", vehiculo, menor: c.datos?.valor ? { menor: true, guia: c.datos.guia, valor: c.datos.valor, pct: c.datos.pct } : null, factura: c.datos?.factura ? { valor: c.datos.factura, guia: c.datos.guia0 || 0 } : null, empresa: c.datos?.empresa?.razon ?? "",
          renovacion: c.datos?.renovacion ? { ...c.datos.renovacion, pdf: !!c.datos.renovacion.pdf, excluir: c.datos.excluir ?? [], enviada: c.datos.renovacion_enviada ?? null } : null, reintento: false, segundos: Math.round((Date.now() - Date.parse(c.creado)) / 1000), ofertas,
          sin_oferta: [...fallas.entries()].filter(([k]) => !cotizaron.has(k)).map(([, v]) => v) });
      }
    }
    return res({ ok: false }, 400);
  } catch (e) {
    console.error(e);
    return res({ ok: false, error: "servicio" }, 502);
  }
});
