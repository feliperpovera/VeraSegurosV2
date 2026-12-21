// Autos Allianz por su web service (DSI "Auto Individual 1241-1243", método call4, SOAP con certificado mTLS).
// Solo para empleados del CRM (página /crm/allianz.html). Hoy apunta al ambiente de INTEGRACIÓN de Allianz:
// precios de prueba, nunca se muestran al público.
// Certificado: secretos ALLIANZ_CERT y ALLIANZ_KEY (PEM en base64, una línea). Para producción: cambiar
// los secretos por los del certificado de producción y URL_INT por la URL de producción del DSI.
// Cada llamado queda en allianz_ws con el XML de entrada y salida: es lo que Allianz pide para reportar incidencias.
// Acciones (POST JSON): cotizar, historial.
import { createClient } from "jsr:@supabase/supabase-js@2";

const ORIGENES = ["https://veraseguros.com", "https://www.veraseguros.com", "http://localhost:4173"];
const URL_INT = "https://secure-eu-uat-colombia.apis.allianz.com/drswoc16/services/AutosIndividualWS?codCia=3";
// Encabezado <authentication> que entregó Allianz: config_interna k='allianz_auth_int' (JSON partnerid, agentid, partnercode, agentcode).
let AUTH: Record<string, string> = {};
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

const txt = (v: unknown, n = 40) => String(v ?? "").trim().slice(0, n);
const dig = (v: unknown, n: number) => String(v ?? "").replace(/\D/g, "").slice(0, n);
const xesc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" }[c]!));
const ymd = (d: Date) => d.toISOString().slice(0, 10).replace(/-/g, "");

async function empleado(req: Request) {
  const jwt = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!jwt) return null;
  const { data } = await db.auth.getUser(jwt);
  const email = data?.user?.email?.toLowerCase();
  if (!email) return null;
  const { data: e } = await db.from("empleado").select("email").eq("email", email).eq("activo", true).maybeSingle();
  return e?.email ?? null;
}

let cliente: Deno.HttpClient | null = null;
async function http() {
  if (cliente) return cliente;
  const pem = (k: string) => { try { return atob(Deno.env.get(k) ?? ""); } catch { return ""; } };
  const cert = pem("ALLIANZ_CERT"), key = pem("ALLIANZ_KEY");
  if (!cert.includes("CERTIFICATE") || !key.includes("PRIVATE KEY")) throw new Error("faltan los secretos ALLIANZ_CERT y ALLIANZ_KEY");
  // deno-lint-ignore no-explicit-any
  cliente = Deno.createHttpClient({ cert, key, certChain: cert, privateKey: key } as any);
  return cliente;
}

// Orden de etiquetas = el del ejemplo call4 del DSI (Allianz lo exige).
function chargeRequest(b: Record<string, unknown>) {
  const hoy = new Date(), fin = new Date(hoy); fin.setFullYear(hoy.getFullYear() + 1);
  const doc = dig(b.documento, 15) || "1000000000"; // identidad de prueba de Vera por defecto
  const nuevo = b.nuevo === "S" ? "S" : "N";
  return `<chargerequest><transactionnumber>${Date.now() % 1e10}</transactionnumber>` +
    `<authentication><company>COL</company>${Object.entries(AUTH).map(([k, v]) => `<${k}>${v}</${k}>`).join("")}</authentication>` +
    `<operationheaders><operationtypecode>TA</operationtypecode><productcode>1243</productcode></operationheaders>` +
    `<cap>0</cap><effectivedate>${ymd(hoy)}</effectivedate><TermDate>${ymd(fin)}</TermDate><firstbill>0</firstbill><successive>0</successive>` +
    `<holderdoctype>C</holderdoctype><holderdocnumber>${doc}</holderdocnumber><ownerdoctype>C</ownerdoctype><ownerdocnumber>${doc}</ownerdocnumber>` +
    `<isholderdriver>S</isholderdriver><isholderowner>S</isholderowner><isnewowner>N</isnewowner><risktype>L0008</risktype>` +
    `<vehicleplate>${xesc(txt(b.placa, 10).toUpperCase().replace(/[^A-Z0-9]/g, ""))}</vehicleplate><vehicleorigin>480</vehicleorigin>` +
    `<vehiclefasecoldacode>${dig(b.fasecolda, 8)}</vehiclefasecoldacode><vehicleyear>${dig(b.modelo, 4)}</vehicleyear>` +
    `<riskdata><ownerborndate>${dig(b.nacimiento, 8) || "19850314"}</ownerborndate><ownersex>${b.sexo === "F" ? "F" : "M"}</ownersex>` +
    `<repowered>N</repowered><protectiondevicecode>4</protectiondevicecode><accessoriesvalue>0</accessoriesvalue><shieldingvalue>0</shieldingvalue>` +
    `<gassystemvalue>0</gassystemvalue><isnewvehicle>${nuevo}</isnewvehicle><insuredvalue>${dig(b.valor, 13) || 0}</insuredvalue>` +
    `<continuity>N</continuity><circulationareadanecode>${dig(b.dane, 5) || "11001"}</circulationareadanecode>` +
    // call4 exige estas cuatro aunque no haya extensión de descuento (si faltan: error 709).
    `<discountextension>N</discountextension><providefrom>0</providefrom><typedocdiscount></typedocdiscount><numdocdiscount></numdocdiscount>` +
    `</riskdata></chargerequest>`;
}

const tag = (x: string, t: string) => x.match(new RegExp(`<${t}>([\\s\\S]*?)</${t}>`))?.[1]?.trim() ?? "";
const todos = (x: string, t: string) => [...x.matchAll(new RegExp(`<${t}>([\\s\\S]*?)</${t}>`, "g"))].map((m) => m[1]);
const unesc = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

function leer(x: string) {
  return {
    estado: tag(x, "Status"), errores: todos(x, "Error"), cotizacion: tag(x, "QuotationNumber"),
    vehiculo: { marca: tag(x, "Brand"), clase: tag(x, "Class"), tipo: tag(x, "Type"), modelo: tag(x, "VehicleYear") },
    paquetes: todos(x, "Package").map((p) => ({
      id: tag(p, "PackageId"), nombre: tag(p, "PackageName"),
      coberturas: todos(p, "Coverage").map((c) => ({ nombre: tag(c, "CoverageName"), valor: Number(tag(c, "InsuredValue")), deducible: Number(tag(c, "Deductible")) })),
      pagos: Object.fromEntries(todos(p, "Payment").map((y) => [tag(y, "PaymentId"), Number(tag(y, "PremiumValue"))])),
    })),
  };
}

async function cotizar(b: Record<string, unknown>, quien: string) {
  if (!AUTH.agentcode) AUTH = JSON.parse((await db.from("config_interna").select("v").eq("k", "allianz_auth_int").single()).data!.v);
  const xmlIn = chargeRequest(b);
  const sobre = `<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:ws="http://ws.allianz.com"><soapenv:Body><ws:call4><ws:xml>${xesc(xmlIn)}</ws:xml></ws:call4></soapenv:Body></soapenv:Envelope>`;
  const t0 = Date.now();
  let xmlOut = "";
  try {
    const r = await fetch(URL_INT, { method: "POST", client: await http(), signal: AbortSignal.timeout(90_000),
      headers: { "content-type": "text/xml; charset=utf-8", SOAPAction: "urn:call4" }, body: sobre } as RequestInit);
    const t = await r.text();
    xmlOut = t.includes("return>") ? unesc(tag(t.replace(/<(\/?)ns\d*:return>/g, "<$1return>"), "return")) : `HTTP ${r.status} ${t.slice(0, 2000)}`;
  } catch (e) { xmlOut = `ERROR ${(e as Error).message}`; }
  const res = leer(xmlOut);
  await db.from("allianz_ws").insert({ empleado: quien, operacion: "cotizar", ambiente: "integracion", estado: res.estado || "E",
    cotizacion: res.cotizacion || null, xml_in: xmlIn, xml_out: xmlOut, ms: Date.now() - t0 });
  return { ok: res.estado === "S", ...res };
}

Deno.serve(async (req) => {
  const origin = req.headers.get("origin") ?? "";
  const cors = { "Access-Control-Allow-Origin": ORIGENES.includes(origin) ? origin : ORIGENES[0], "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "content-type, authorization", "Content-Type": "application/json" };
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST" || !ORIGENES.includes(origin)) return new Response('{"ok":false}', { status: 403, headers: cors });
  const quien = await empleado(req);
  if (!quien) return new Response('{"ok":false,"error":"solo empleados"}', { status: 401, headers: cors });
  const b = await req.json().catch(() => ({}));
  try {
    const r = b.accion === "cotizar" ? await cotizar(b, quien)
      : b.accion === "historial" ? { ok: true, filas: (await db.from("allianz_ws").select("id,creado,empleado,operacion,estado,cotizacion,ms,xml_in,xml_out").order("creado", { ascending: false }).limit(30)).data }
      : { ok: false };
    return new Response(JSON.stringify(r), { headers: cors });
  } catch (e) {
    console.error(e);
    return new Response(JSON.stringify({ ok: false, error: (e as Error).message }), { status: 500, headers: cors });
  }
});
