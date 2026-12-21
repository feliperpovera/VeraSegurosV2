// Autos Allianz por su web service (DSI "Auto Individual 1241-1243", método call4, SOAP con certificado mTLS).
// Solo para empleados del CRM (página /crm/allianz.html). El ambiente (integración o producción) lo decide la URL
// guardada en el CRM; con la de integración los precios son de prueba y nunca se muestran al público.
// URL, usuario y códigos: CRM → APIs propias → Allianz; certificado: secretos ALLIANZ_CERT y ALLIANZ_KEY (ver _shared/allianz.ts).
// Cada llamado queda en allianz_ws con el XML de entrada y salida: es lo que Allianz pide para reportar incidencias.
// Acciones (POST JSON): cotizar, expedir, historial.
import { createClient } from "jsr:@supabase/supabase-js@2";
import * as allianz from "../_shared/allianz.ts";

const ORIGENES = ["https://veraseguros.com", "https://www.veraseguros.com", "http://localhost:4173"];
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

// Orden de etiquetas = el del ejemplo call4 del DSI (Allianz lo exige).
function chargeRequest(b: Record<string, unknown>, AUTH: Record<string, string>) {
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
  const c = await allianz.cred();
  const xmlIn = chargeRequest(b, c.auth);
  const sobre = `<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:ws="http://ws.allianz.com"><soapenv:Body><ws:call4><ws:xml>${xesc(xmlIn)}</ws:xml></ws:call4></soapenv:Body></soapenv:Envelope>`;
  const t0 = Date.now();
  let xmlOut = "";
  try {
    const r = await fetch(c.url, { method: "POST", client: allianz.http(), signal: AbortSignal.timeout(90_000),
      headers: { "content-type": "text/xml; charset=utf-8", SOAPAction: "urn:call4" }, body: sobre } as RequestInit);
    const t = await r.text();
    xmlOut = t.includes("return>") ? unesc(tag(t.replace(/<(\/?)ns\d*:return>/g, "<$1return>"), "return")) : `HTTP ${r.status} ${t.slice(0, 2000)}`;
  } catch (e) { xmlOut = `ERROR ${(e as Error).message}`; }
  const res = leer(xmlOut);
  await db.from("allianz_ws").insert({ empleado: quien, operacion: "cotizar", ambiente: allianz.ambiente(c.url), estado: res.estado || "E",
    cotizacion: res.cotizacion || null, xml_in: xmlIn, xml_out: xmlOut, ms: Date.now() - t0 });
  return { ok: res.estado === "S", ...res };
}

// ───────── Expedición (call4, operationtypecode EM) ─────────
// Tomador = asegurado = propietario (persona natural). ponytail: tomador distinto, persona jurídica, beneficiario
// acreedor e inspección a domicilio cuando un caso real lo pida (campos en el DSI 4.1.4).
// Allianz valida la placa en el RUNT, exige el PDF del SARLAFT y deja la póliza en estado B (bloqueo) cuando falta
// inspección o continuidad: en ese caso la póliza existe pero la libera Allianz.
const VERA_CEL = "3156705627"; // línea oficial de Vera (la del sitio): contacto del intermediario para la inspección
const x = (t: string, v: unknown) => `<${t}>${xesc(String(v ?? ""))}</${t}>`;
function issueRequest(b: Record<string, any>, AUTH: Record<string, string>, quien: string) {
  const hoy = new Date(), fin = new Date(hoy); fin.setFullYear(hoy.getFullYear() + 1);
  const p = b.persona ?? {}, doc = dig(p.documento, 15), nac = dig(p.nacimiento, 8), dane = dig(p.dane, 5) || "11001";
  const nombre = [p.nombres, p.apellido1, p.apellido2].map((s) => txt(s, 30)).filter(Boolean).join(" ").toUpperCase();
  const pdf = String(b.sarlaft ?? "").replace(/^data:[^,]*,/, "");
  const figura = (t: string) => `<${t}>${x("doctype", "C")}${x("docnumber", doc)}${x("completename", nombre.slice(0, 50))}${x("surname", txt(p.apellido1, 30).toUpperCase())}` +
    `${x("secondsurname", txt(p.apellido2, 30).toUpperCase())}${x("isforeignclient", "N")}${x("clientcountrycode", "480")}<type> </type>` +
    `<address>${x("remainingdata1", txt(p.direccion, 20).toUpperCase())}${x("remainingdata2", txt(String(p.direccion ?? "").slice(20), 30).toUpperCase())}${x("danecode", dane)}<departmentname></departmentname><cityname></cityname>${x("countrycode", "480")}</address>` +
    `${x("birthdate", nac)}${x("gendercode", p.sexo === "F" ? "F" : "M")}${x("maritalstatus", txt(p.estado_civil, 1) || "S")}${x("occupationcode", dig(p.ocupacion, 4) || "16")}` +
    `${x("phonenumber", dig(p.celular, 10))}${x("cellphonenumber", dig(p.celular, 10))}<secondphonenumber></secondphonenumber>${x("email", txt(p.correo, 40))}<secondemail></secondemail>` +
    `${x("employmentsituation", dig(p.situacion, 4) || "2")}${x("cnaecode", txt(p.ciiu, 8) || "0010")}<lopd>S</lopd><businessprofile>N</businessprofile><mailauthorization>N</mailauthorization>` +
    `<sarlaft>${x("updatedate", ymd(hoy))}<isexempted>N</isexempted><exemptedcomment></exemptedcomment>${x("publicperson", p.pep === "S" ? "S" : "N")}` +
    `${x("monthlyincome", dig(p.ingresos, 13) || 0)}${x("monthlyexpenses", dig(p.egresos, 13) || 0)}${x("totalassets", dig(p.activos, 13) || 0)}${x("totalliabilities", dig(p.pasivos, 13) || 0)}` +
    // El SARLAFT de persona natural pide el "accionista": Allianz acepta la misma persona (tipo 2 = cédula).
    `<idtype>2</idtype>${x("idnumber", doc)}${x("businessname", nombre.slice(0, 50))}<sarlaftfile>${pdf}</sarlaftfile></sarlaft>` +
    `<legalrepdoctype></legalrepdoctype><legalrepdocnumber></legalrepdocnumber><legalrepname></legalrepname></${t}>`;
  const v = b.inspeccion === "S";
  return `<issuerequest><transactionnumber>${Date.now() % 1e10}</transactionnumber>` +
    `<authentication><company>COL</company>${Object.entries(AUTH).map(([k, val]) => `<${k}>${val}</${k}>`).join("")}</authentication>` +
    `<operationheaders><operationtypecode>EM</operationtypecode><productcode>1243</productcode></operationheaders>` +
    `${x("effectivedate", ymd(hoy))}${x("termdate", ymd(fin))}<renovationtype>A</renovationtype><firstbill>2</firstbill><successive>2</successive>` +
    `<holderdoctype>C</holderdoctype>${x("holderdocnumber", doc)}<isholderdriver>S</isholderdriver><isholderowner>S</isholderowner><ownerdoctype>C</ownerdoctype>${x("ownerdocnumber", doc)}` +
    // isnewowner=S: si el dueño en el RUNT es otra persona, con N Allianz responde "figurasIntervinientes.diferentes".
    `${x("isnewowner", b.propietario_nuevo === "N" ? "N" : "S")}<risktype>L0008</risktype>${x("vehicleplate", txt(b.placa, 10).toUpperCase().replace(/[^A-Z0-9]/g, ""))}<vehicleorigin>480</vehicleorigin><cap>0</cap>` +
    `<riskdata>${x("ownerborndate", nac)}${x("ownersex", p.sexo === "F" ? "F" : "M")}<repowered>N</repowered><protectiondevicecode>4</protectiondevicecode><accessoriesvalue>0</accessoriesvalue><shieldingvalue>0</shieldingvalue><gassystemvalue>0</gassystemvalue>` +
    `${x("isnewvehicle", b.nuevo === "S" ? "S" : "N")}${x("insuredvalue", dig(b.valor, 13) || 0)}${x("continuity", b.continuidad === "S" ? "S" : "N")}${x("circulationareadanecode", dig(b.dane, 5) || "11001")}` +
    `<discountextension>N</discountextension><providefrom>0</providefrom><typedocdiscount></typedocdiscount><numdocdiscount></numdocdiscount><binaryfile></binaryfile></riskdata>` +
    `${x("packageid", dig(b.paquete, 4))}${x("paymentid", ["A", "M", "T", "S"].includes(b.pago) ? b.pago : "A")}<secondowner>T</secondowner><secondownerdoctype></secondownerdoctype><secondownerdocnum></secondownerdocnum>` +
    `<beneficiarydata><creditorbeneficiary>N</creditorbeneficiary><accounttype></accounttype><bankaccount></bankaccount><accountnumber></accountnumber><lendreference></lendreference></beneficiarydata>` +
    `<documentshipping>INTERMEDIARIO</documentshipping><copynumber>1</copynumber>${figura("holder")}${figura("owner")}` +
    // Sin beneficiario Allianz igual pide la ciudad (error 709 "Falta información de la ciudad - Beneficiario").
    `<beneficiary><doctype></doctype><docnumber></docnumber><completename></completename><surname></surname><secondsurname></secondsurname><address><remainingdata1></remainingdata1><remainingdata2></remainingdata2>${x("danecode", dane)}<departmentname></departmentname><cityname></cityname><countrycode>480</countrycode></address><lendexpiration>0</lendexpiration><lendamount>0</lendamount><participationpercentage>0</participationpercentage></beneficiary>` +
    `<virtualinspection>${x("isvirtual", v ? "S" : "N")}${x("contactname", v ? nombre.slice(0, 64) : "")}${x("cellphonenumbercontact", v ? dig(p.celular, 12) : "")}${x("emailcontact", v ? txt(p.correo, 60) : "")}` +
    `${x("insurancebrokername", v ? "VERA ASESORES LTDA" : "")}${x("insurancebrokercellphone", v ? dig(b.asesor_celular, 12) || VERA_CEL : "")}${x("insurancebrokercellemail", v ? txt(b.asesor_correo, 60) || quien : "")}` +
    `${x("inspectionplaceaddress", v ? txt(p.direccion, 80).toUpperCase() : "")}${x("danecode", v ? dane : "")}</virtualinspection>` +
    `<onsiteinspection><isonsite>N</isonsite><contactname></contactname><cellphonenumbercontact></cellphonenumbercontact><insurancebrokercellphone></insurancebrokercellphone><inspectionplaceaddress></inspectionplaceaddress><danecode></danecode></onsiteinspection>` +
    `<avaluodocument></avaluodocument><isconcessionaire>N</isconcessionaire></issuerequest>`;
}

async function expedir(b: Record<string, any>, quien: string) {
  const p = b.persona ?? {};
  const falta = [["placa", b.placa], ["paquete", b.paquete], ["documento", p.documento], ["nombres", p.nombres], ["primer apellido", p.apellido1],
    ["fecha de nacimiento", p.nacimiento], ["dirección", p.direccion], ["celular", p.celular], ["correo", p.correo], ["PDF del SARLAFT", b.sarlaft]]
    .filter(([, v]) => !String(v ?? "").trim()).map(([k]) => k);
  if (falta.length) return { ok: false, estado: "N", errores: [`Falta: ${falta.join(", ")}`] };
  if (String(b.sarlaft).length > 4_000_000) return { ok: false, estado: "N", errores: ["El PDF del SARLAFT pesa más de 3 MB"] };
  const c = await allianz.cred();
  const xmlIn = issueRequest(b, c.auth, quien);
  const sobre = `<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:ws="http://ws.allianz.com"><soapenv:Body><ws:call4><ws:xml>${xesc(xmlIn)}</ws:xml></ws:call4></soapenv:Body></soapenv:Envelope>`;
  const t0 = Date.now();
  let xmlOut = "";
  try {
    const r = await fetch(c.url, { method: "POST", client: allianz.http(), signal: AbortSignal.timeout(120_000),
      headers: { "content-type": "text/xml; charset=utf-8", SOAPAction: "urn:call4" }, body: sobre } as RequestInit);
    const t = await r.text();
    xmlOut = t.includes("return>") ? unesc(tag(t.replace(/<(\/?)ns\d*:return>/g, "<$1return>"), "return")) : `HTTP ${r.status} ${t.slice(0, 2000)}`;
  } catch (e) { xmlOut = `ERROR ${(e as Error).message}`; }
  // Respuesta sin XML (p. ej. "Vehículo no registrado en el RUNT…") = texto plano de error.
  const estado = tag(xmlOut, "Status") || "N", poliza = tag(xmlOut, "PolicyNumber");
  const errores = todos(xmlOut, "Error").length ? todos(xmlOut, "Error") : xmlOut.includes("<") ? [] : [xmlOut.slice(0, 300)];
  const pdf = tag(xmlOut, "pdf");
  // El log no guarda PDFs (SARLAFT ni póliza): los PDF viven fuera de Supabase.
  const sinPdf = (s: string) => s.replace(/<(sarlaftfile|pdf)>[\s\S]*?<\/\1>/g, (_m, t) => `<${t}>[pdf omitido]</${t}>`);
  await db.from("allianz_ws").insert({ empleado: quien, operacion: "expedir", ambiente: allianz.ambiente(c.url), estado,
    poliza: poliza && poliza !== "0" ? poliza : null, xml_in: sinPdf(xmlIn), xml_out: sinPdf(xmlOut), ms: Date.now() - t0 });
  return { ok: estado === "S", estado, poliza: poliza !== "0" ? poliza : "", recibo: tag(xmlOut, "BillingNumber"), errores,
    prima: Number(todos(xmlOut, "PremiumValue").at(-1) || 0), // el último PremiumValue es el total sin IVA (el primero es el del paquete) iva: Number(tag(xmlOut, "IVA") || 0), total: Number(tag(xmlOut, "TotalPremiumValue") || 0),
    limite: tag(xmlOut, "LimitPayDate"), paquete: tag(xmlOut, "PackageName"), pdf };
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
      : b.accion === "expedir" ? await expedir(b, quien)
      : b.accion === "historial" ? { ok: true, filas: (await db.from("allianz_ws").select("id,creado,empleado,operacion,estado,cotizacion,poliza,ms,xml_in,xml_out").order("creado", { ascending: false }).limit(30)).data }
      : { ok: false };
    return new Response(JSON.stringify(r), { headers: cors });
  } catch (e) {
    console.error(e);
    return new Response(JSON.stringify({ ok: false, error: (e as Error).message }), { status: 500, headers: cors });
  }
});
