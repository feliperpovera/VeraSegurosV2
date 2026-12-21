// Web service de autos de Allianz (DSI "Auto Individual 1241-1243", call4, SOAP con certificado mTLS).
// Credenciales en CRM → Cotizar → APIs propias → Allianz (tabla api_aseguradora, cia 'allianz'):
//   url = endpoint (integración o producción), usuario = agentid (CA…),
//   datos adicionales: partnerid, partnercode, agentcode.
// El certificado es demasiado largo para ese formulario: va en los secretos ALLIANZ_CERT y ALLIANZ_KEY
// (PEM directo o en base64). Para producción: cambiar URL y datos en el CRM y los dos secretos en Supabase.
import { createClient } from "jsr:@supabase/supabase-js@2";
const env = (k: string) => (Deno.env.get(k) ?? "").trim();
const URL_INT = "https://secure-eu-uat-colombia.apis.allianz.com/drswoc16/services/AutosIndividualWS?codCia=3";

let cache: { url: string; auth: Record<string, string>; hasta: number } | null = null;
export const olvidar = () => { cache = null; };
export async function cred() {
  if (cache && Date.now() < cache.hasta) return cache;
  const { data } = await createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY")).rpc("api_credencial", { p_cia: "allianz" }).maybeSingle();
  const d: any = data ?? {}, x = d.extra ?? {};
  cache = { url: d.url || URL_INT, auth: { partnerid: x.partnerid ?? "", agentid: d.usuario ?? "", partnercode: x.partnercode ?? "", agentcode: x.agentcode ?? "" },
    hasta: Date.now() + 30_000 };
  return cache;
}
export const ambiente = (url: string) => /-uat-|-dev-/i.test(url) ? "integracion" : "produccion";

let cliente: Deno.HttpClient | null = null;
export function http() {
  if (cliente) return cliente;
  const pem = (k: string) => { const v = env(k); if (v.includes("-----BEGIN")) return v; try { return atob(v.replace(/\s+/g, "")); } catch { return ""; } };
  const cert = pem("ALLIANZ_CERT"), key = pem("ALLIANZ_KEY");
  if (!cert.includes("CERTIFICATE") || !key.includes("PRIVATE KEY")) {
    const d = (k: string) => `${k}: ${env(k).length ? `${env(k).length} caracteres, no se reconoce` : "vacío"}`;
    throw new Error(`certificado inválido (${d("ALLIANZ_CERT")}; ${d("ALLIANZ_KEY")})`);
  }
  // deno-lint-ignore no-explicit-any
  cliente = Deno.createHttpClient({ cert, key, certChain: cert, privateKey: key } as any);
  return cliente;
}

// Chequeo sin costo para CRM → APIs → Probar: pide el WSDL con el certificado (prueba URL + certificado + datos completos).
export async function disponible() {
  olvidar();
  const c = await cred();
  const falta = Object.entries(c.auth).filter(([, v]) => !v).map(([k]) => k);
  const r = await fetch(c.url.replace(/\?.*$/, "") + "?wsdl", { client: http(), signal: AbortSignal.timeout(15_000) } as RequestInit);
  const t = await r.text();
  const ok = r.ok && t.includes("call4") && !falta.length;
  return { ok, msg: !r.ok ? `HTTP ${r.status}: el certificado o la URL no sirven` : falta.length ? `Conecta, pero falta ${falta.join(", ")}` : `Conecta · ${ambiente(c.url)}` };
}
