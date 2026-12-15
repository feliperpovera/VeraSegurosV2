// Woztell (WhatsApp Business): lo común de las funciones cobro y woztell. Los tokens solo viven aquí dentro (secretos de las funciones); nunca van al cliente ni a la base.
//   WOZTELL_TOKEN        token de la cuenta. Bot API (enviar; permiso bot:sendResponses) y Open API (lo que sus permisos dejen).
//   WOZTELL_CANAL_TOKEN  token del canal de WhatsApp Cloud (Woztell → Settings → Channels → Edit → Platform → Advanced Access). Solo para listar plantillas.
// Documentación: https://doc.woztell.com/docs/reference/bot-api-reference · esquema GraphQL de https://open.api.woztell.com/v3 ·
//                https://doc.woztell.com/docs/integrations/whatsapp/wa-cloud-public-api
export const CEL = /^3\d{9}$/; // celular colombiano
export const canal = () => Deno.env.get("WOZTELL_CANAL") ?? "68fa428f24db78a9c72f8dcc";
const token = () => Deno.env.get("WOZTELL_TOKEN") ?? "";
export const hayToken = () => !!token();

// Variables de la plantilla en orden. Meta rechaza saltos de línea, tabulaciones y 4 o más espacios seguidos dentro de una variable.
export const parametros = (nombres: string[], v: Record<string, string>) =>
  nombres.map((k) => ({ type: "text", text: (v[k] ?? "").replace(/\s*[\n\t]+\s*/g, " · ").replace(/ {4,}/g, "   ").trim().slice(0, 900) || "-" }));

// Envía una plantilla aprobada a un celular colombiano (10 dígitos). Devuelve el error ("" si salió) y el id del mensaje en Woztell.
export async function enviarPlantilla(tel: string, t: { meta_nombre: string; idioma: string; variables?: string[] | null }, v: Record<string, string>): Promise<{ error: string; id?: string }> {
  if (!token()) return { error: "Falta WOZTELL_TOKEN" };
  if (!CEL.test(tel)) return { error: "Celular no válido" };
  const params = parametros(t.variables ?? [], v);
  const r = await fetch(`https://bot.api.woztell.com/sendResponses?accessToken=${encodeURIComponent(token())}`, { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ channelId: canal(), recipientId: "57" + tel,
      response: [{ type: "TEMPLATE", elementName: t.meta_nombre, languageCode: t.idioma, components: params.length ? [{ type: "body", parameters: params }] : [] }] }) });
  const j = await r.json().catch(() => ({}));
  const uno = j.sendResult?.result?.[0];
  if (!r.ok || j.ok !== 1 || uno?.error) return { error: `Woztell ${r.status} ${JSON.stringify(uno?.error ?? j).slice(0, 150)}` };
  return { error: "", id: uno?.messageEvent?.messageId };
}

// Celular de pruebas que guardó gerencia (tabla aviso_config). "" si no hay.
export async function celularPruebas(db: any): Promise<string> {
  const c = (await db.from("aviso_config").select("valor").eq("clave", "celular_pruebas").maybeSingle()).data?.valor ?? "";
  return CEL.test(c) ? c : "";
}
export const SIN_CELULAR = "No hay celular de pruebas. Gerencia debe guardarlo primero (Automatizaciones → WhatsApp; tabla aviso_config, clave celular_pruebas).";

// Open API (GraphQL). Cada consulta pide sus permisos: channels → channel:list; chat → conversation:read.
export async function openApi(query: string, variables: Record<string, unknown> = {}): Promise<{ data: any; error: string }> {
  if (!token()) return { data: null, error: "Falta WOZTELL_TOKEN" };
  const r = await fetch("https://open.api.woztell.com/v3", { method: "POST", headers: { authorization: `Bearer ${token()}`, "content-type": "application/json" }, body: JSON.stringify({ query, variables }) });
  const j = await r.json().catch(() => ({}));
  const e = (j.errors ?? []).map((x: any) => String(x.message)).join("; ");
  return { data: j.data ?? null, error: r.ok && !e ? "" : `Open API ${r.status}: ${e.slice(0, 250) || "sin respuesta"}`.replace("Not Authorized: At least one of these scope", "al token le falta uno de estos permisos:").replace(" missing.", "") };
}

export type PlantillaMeta = { nombre: string; idioma: string; categoria: string; estado: string; cuerpo: string; variables: number };
const ESTADO: Record<string, string> = { APPROVED: "aprobada", PENDING: "pendiente", IN_APPEAL: "pendiente", REJECTED: "rechazada" };
const PUBLICA = "https://api.whatsapp-cloud.woztell.sanuker.com/v1.2/api/";

// Plantillas de WhatsApp de la cuenta (una por nombre e idioma), con su estado en Meta.
export async function plantillasMeta(): Promise<{ error: string; lista: PlantillaMeta[] }> {
  const t = Deno.env.get("WOZTELL_CANAL_TOKEN");
  if (!t) return { error: "Falta el secreto WOZTELL_CANAL_TOKEN: el token del canal de WhatsApp Cloud (Woztell → Settings → Channels → Edit → Platform → Advanced Access → Generate). El WOZTELL_TOKEN actual solo permite enviar.", lista: [] };
  const pide = async (ruta: string, q: Record<string, string>) => (await fetch(`${PUBLICA}${ruta}?${new URLSearchParams({ accessToken: t, ...q })}`)).json().catch(() => ({}));
  const falla = (donde: string, j: any) => `Woztell ${donde}: ${String(j?.message ?? j?.error ?? "sin respuesta").slice(0, 150)}`;
  const w = await pide("waba-info", { channelId: canal() });
  const wabaId = w?.result?.wabaId;
  if (!wabaId) return { error: falla("waba-info", w), lista: [] };
  const lista: PlantillaMeta[] = [];
  let after = "";
  for (let i = 0; i < 10; i++) { // ponytail: hasta 1.000 plantillas; subir el tope si la cuenta crece
    const p = await pide("whatsapp-message-templates", { wabaId, first: "100", ...(after ? { after } : {}) });
    if (p?.ok !== 1) return { error: falla("whatsapp-message-templates", p), lista };
    for (const x of p.data ?? []) for (const y of x.templates ?? []) {
      const cuerpo = String((y.components ?? []).find((c: any) => c.type === "BODY")?.text ?? "");
      lista.push({ nombre: x.name, idioma: y.language, categoria: String(x.category ?? "").toLowerCase(), estado: ESTADO[y.status] ?? String(y.status ?? "").toLowerCase(), cuerpo, variables: new Set(cuerpo.match(/\{\{\s*\w+\s*\}\}/g) ?? []).size });
    }
    after = p.paging?.hasNext ? p.paging?.cursors?.after ?? "" : "";
    if (!after) break;
  }
  return { error: "", lista };
}
