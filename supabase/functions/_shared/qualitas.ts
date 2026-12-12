// Cotización directa con el WS de Quálitas Colombia (docs: "ALIADOS Contrato Uso SW Emision y Cotizacion v0.3" + "Esquema de Emisión v0.3").
// Credenciales en CRM → APIs (respaldo: secretos QUALITAS_URL, QUALITAS_USER, QUALITAS_PASS, QUALITAS_NEGOCIO, QUALITAS_AGENTE).
// ponytail: solo cotización (mov. 02). Emisión (03) y consulta (15) cuando Quálitas entregue credenciales y probemos QA.
import { createClient } from "jsr:@supabase/supabase-js@2";
const env = (k: string) => (Deno.env.get(k) ?? "").trim();
const URL_QA = "http://serviciosqa.qualitascolombia.com.co/Emision_QA/api";
// Credenciales: las de la página APIs del CRM (tabla api_aseguradora + Vault); si no hay, los secretos QUALITAS_*.
let cache: { user: string; pass: string; url: string; negocio: string; agente: string; hasta: number } | null = null;
export const olvidar = () => { cache = null; };
export async function cred() {
  if (cache && Date.now() < cache.hasta) return cache;
  const { data } = await createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY")).rpc("api_credencial", { p_cia: "qualitas" }).maybeSingle();
  const d: any = data ?? {};
  cache = { user: d.usuario || env("QUALITAS_USER"), pass: d.clave || env("QUALITAS_PASS"), url: (d.url || env("QUALITAS_URL") || URL_QA).replace(/\/+$/, ""),
    negocio: d.extra?.negocio || env("QUALITAS_NEGOCIO"), agente: d.extra?.agente || env("QUALITAS_AGENTE"), hasta: Date.now() + 5 * 60_000 };
  return cache;
}
const auth = (c: { user: string; pass: string }) => "Basic " + btoa(`${c.user}:${c.pass}`);

export async function disponible() {
  const c = await cred();
  if (!c.user || !c.pass) return { ok: false, msg: "Sin usuario o contraseña" };
  const r = await fetch(`${c.url}/ConDisp`, { headers: { authorization: auth(c) }, signal: AbortSignal.timeout(10_000) });
  if (r.status === 401) return { ok: false, msg: "401: usuario o contraseña rechazados" };
  const j = await r.json().catch(() => ({}));
  return { ok: j?.Status === 201, msg: String(j?.Mensaje ?? `HTTP ${r.status}`) };
}

export type Entrada = {
  fasecolda: string; modelo: string | number; valor: number; placa: string;
  departamento: string; municipio: string; // DIVIPOLA: "11", "11001"
  nacimiento: string; genero: "M" | "F"; // nacimiento dd/mm/aaaa
  paquete?: "01" | "02"; inicio?: string; // aaaa-mm-dd
};

const regla = (NoConsideracion: string, TipoRegla: string, ValorRegla: string) => ({ NoConsideracion, TipoRegla, ValorRegla });
const cob = (NoCobertura: string, SumaAsegurada: number | string, Deducible: string, TipoSuma: string) =>
  ({ NoCobertura, SumaAsegurada: String(SumaAsegurada), Deducible, TipoSuma });

export function cuerpo(e: Entrada, c = { negocio: "", agente: "" }, hoy = new Date().toISOString().slice(0, 10)) {
  const ini = e.inicio ?? hoy, fin = `${+ini.slice(0, 4) + 1}${ini.slice(4)}`, v = Math.round(e.valor);
  return { Movimientos: [{ Movimiento: {
    TipoMovimiento: "2", NoNegocio: c.negocio,
    DatosAsegurado: { Departamento: e.departamento, CodigoMunicipio: e.municipio, ConsideracionesAdicionalesDA: [
      regla("40", "19", "1"), regla("40", "20", e.nacimiento), regla("40", "56", e.genero)] },
    DatosVehiculo: [{ NoInciso: "1", ClaveFasecolda: e.fasecolda, Modelo: String(e.modelo), Uso: "1", Servicio: "1", Paquete: e.paquete ?? "01",
      // ponytail: sumas y deducibles del ejemplo del contrato; ajustar a lo que Quálitas tenga parametrizado en el negocio de Vera.
      Coberturas: [
        cob("01", v, "M|0|1500000", "02"), cob("02", v, "P|C|5", "02"), cob("03", v, "M|0|2000000", "02"), cob("74", v, "P|C|10", "02"),
        cob("04", 4_000_000_000, "", "01"), cob("05", 3_093_333, "", "01"), cob("07", 40_000_000, "0", "01"), cob("14", "03", "0", "01"),
        cob("15", "LLAVES|1200000", "0", "02"), cob("17", 1_500_000, "", "01"), cob("28", 75_000, "", "30"), cob("43", 1_200_000, "25", "01"),
        cob("48", Math.round(v * 0.05), "20", "02"), cob("75", 4_000_000, "0", "01"), cob("76", 5_000_000, "", "01"), cob("77", 1_200_000, "", "01")],
      ConsideracionesAdicionalesDV: [regla("37", "0", "N"), regla("58", "", e.placa.toUpperCase())] }],
    DatosGenerales: { FechaEmision: hoy, FechaInicio: ini, FechaTermino: fin, Moneda: "00", Agente: c.agente, FormaPago: "A",
      PorcentajeDescuento: "0.0", ConsideracionesAdicionalesDG: [regla("26", "", "62"), regla("56", "", "")] },
  } }] };
}

// Respuesta → { ok, cotizacion, prima, iva, total, error }. Totales de la consideración 168: PRIMA|DERECHO|RECARGO|IVA|TOTAL.
export function leer(j: any) {
  const m = j?.Movimientos?.[0], r = m?.Respuesta_Solicitud;
  if (r?.status !== 201 || !r?.transaction) return { ok: false, error: String(r?.msn ?? j?.Message ?? "sin respuesta") };
  const dv = m.Movimiento?.DatosVehiculo?.[0]?.ConsideracionesAdicionalesDV ?? [];
  const [prima, derecho, recargo, iva, total] = String(dv.find((c: any) => c.NoConsideracion === "168")?.ValorRegla ?? "").split("|").map(Number);
  return { ok: !!total, cotizacion: m.Movimiento?.NoCotizacion, prima, derecho, recargo, iva, total, error: total ? undefined : "sin total" };
}

export async function cotizar(e: Entrada) {
  const c = await cred();
  const r = await fetch(`${c.url}/Emision`, { method: "POST", headers: { authorization: auth(c), "content-type": "application/json" },
    body: JSON.stringify(cuerpo(e, c)), signal: AbortSignal.timeout(30_000) });
  if (r.status === 401) return { ok: false, error: "401 credenciales Quálitas" };
  return leer(await r.json().catch(() => ({})));
}

if (import.meta.main) { // deno run qualitas.ts → autoprueba con la respuesta de ejemplo del contrato
  const ej = { Movimientos: [{ Respuesta_Solicitud: { status: 201, transaction: true, msn: "ok" }, Movimiento: { NoCotizacion: "0000009934",
    DatosVehiculo: [{ ConsideracionesAdicionalesDV: [{ NoConsideracion: "168", TipoRegla: "", ValorRegla: "3554615|35000|0|682027|4271641" }] }] } }] };
  const x = leer(ej);
  console.assert(x.ok && x.total === 4271641 && x.iva === 682027 && x.cotizacion === "0000009934", "leer", x);
  console.assert(!leer({ Movimientos: [{ Respuesta_Solicitud: { status: 500, msn: "0004-- El agente no coincide" } }] }).ok, "error");
  console.assert(cuerpo({ fasecolda: "03206102", modelo: 2021, valor: 117.8e6, placa: "oas063", departamento: "11", municipio: "11001",
    nacimiento: "31/05/1973", genero: "F", inicio: "2025-02-12" }, { negocio: "N", agente: "A" }).Movimientos[0].Movimiento.DatosGenerales.FechaTermino === "2026-02-12", "fechas");
  console.log("ok", x);
}
