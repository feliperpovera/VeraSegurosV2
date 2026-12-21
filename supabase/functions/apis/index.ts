// Página APIs del CRM (solo acceso total). POST { accion: "listar" | "guardar" | "probar", ... }.
// Las contraseñas se guardan en Vault (api_guardar_clave) y nunca vuelven al navegador.
import { createClient } from "jsr:@supabase/supabase-js@2";
import * as qualitas from "../_shared/qualitas.ts";
import * as allianz from "../_shared/allianz.ts";
import { credenciales } from "../_shared/credenciales.ts";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const ORIGENES = ["https://veraseguros.com", "https://www.veraseguros.com", "http://localhost:4173"];
const COLS = "cia,nombre,via,url,usuario,clave_id,extra,nota,actualizado,actualizado_por,chequeo,chequeo_ok,chequeo_msg";

// Chequeo por compañía con API directa: una llamada sin costo que prueba la conexión y las credenciales.
const PRUEBAS: Record<string, () => Promise<{ ok: boolean; msg: string }>> = {
  qualitas: () => (qualitas.olvidar(), qualitas.disponible()),
  allianz: () => allianz.disponible(),
  // ponytail: SURA no tiene un método gratis de "ping"; se revisa que estén la llave y la oficina. Prueba real = cotizar desde la pestaña.
  sura: async () => {
    const c = await credenciales("sura", "SURA"), v = (k: string) => c[k] || (Deno.env.get(k) ?? "").trim();
    const falta = ["SURA_APIKEY", "SURA_OFICINA"].filter((k) => !v(k));
    return { ok: !falta.length, msg: falta.length ? `Falta ${falta.join(" y ")}` : `Credenciales completas · ${/labsura/i.test(v("SURA_COTIZA_URL") || "labsura") ? "laboratorio" : "producción"}` };
  },
  agentemotor: async () => {
    const { data } = await db.rpc("api_credencial", { p_cia: "agentemotor" }).maybeSingle();
    const d: any = data ?? {}, env = (k: string) => (Deno.env.get(k) ?? "").trim();
    const r = await fetch(`${d.url || "https://apipro.agentemotor.com"}/app/co/customers/authentication`, { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ username: d.usuario || env("AGM_USER") || "info@veraseguros.com", password: d.clave || env("AGM_PASS") || env("AGM_API_KEY"), tenant: d.extra?.tenant || env("AGM_TENANT") }),
      signal: AbortSignal.timeout(10_000) });
    const j = await r.json().catch(() => ({}));
    return { ok: r.ok && !!j.access_token, msg: r.ok && j.access_token ? "Autenticación correcta" : `HTTP ${r.status} ${String(j.message ?? j.detail ?? "").slice(0, 120)}` };
  },
};

async function probar(cia: string) {
  const f = PRUEBAS[cia];
  const x = f ? await f().catch((e) => ({ ok: false, msg: String(e).slice(0, 150) })) : { ok: false, msg: "Sin prueba: la compañía no tiene API directa" };
  if (f) await db.from("api_aseguradora").update({ chequeo: new Date().toISOString(), chequeo_ok: x.ok, chequeo_msg: x.msg }).eq("cia", cia);
  return x;
}

Deno.serve(async (req) => {
  const origin = req.headers.get("origin") ?? "";
  const cors = { "Access-Control-Allow-Origin": ORIGENES.includes(origin) ? origin : ORIGENES[0], "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "content-type, authorization, apikey, x-client-info", "Content-Type": "application/json" };
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  const res = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: cors });
  if (req.method !== "POST" || !ORIGENES.includes(origin)) return res({ ok: false }, 403);

  const jwt = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const yo = jwt ? (await db.auth.getUser(jwt)).data?.user?.email?.toLowerCase() : null;
  const { data: g } = yo ? await db.from("empleado").select("id").eq("email", yo).eq("rol", "gerente").eq("activo", true).maybeSingle() : { data: null };
  if (!g) return res({ ok: false, error: "Solo acceso total" }, 403);

  const b = await req.json().catch(() => ({}));
  const cia = String(b.cia ?? "").toLowerCase().replace(/[^a-z0-9_]/g, "");
  if (b.accion === "listar") {
    const { data } = await db.from("api_aseguradora").select(COLS).order("via").order("nombre");
    return res({ ok: true, apis: (data ?? []).map(({ clave_id, ...a }: any) => ({ ...a, tiene_clave: !!clave_id, prueba: !!PRUEBAS[a.cia] })) });
  }
  if (b.accion === "guardar") {
    if (!cia) return res({ ok: false, error: "Falta la compañía" }, 400);
    const via = ["directa", "agentemotor", "sin_api"].includes(b.via) ? b.via : "agentemotor";
    const extra: Record<string, string> = {};
    for (const [k, v] of Object.entries(b.extra ?? {})) if (/^[a-z_]{1,30}$/.test(k) && String(v).trim()) extra[k] = String(v).trim().slice(0, 200);
    const fila = { cia, nombre: String(b.nombre ?? cia).trim().slice(0, 80) || cia, via, url: String(b.url ?? "").trim().slice(0, 300) || null,
      usuario: String(b.usuario ?? "").trim().slice(0, 200) || null, extra, nota: String(b.nota ?? "").trim().slice(0, 500) || null,
      actualizado: new Date().toISOString(), actualizado_por: yo };
    if (fila.url && !/^https?:\/\//.test(fila.url)) return res({ ok: false, error: "La URL debe empezar por http:// o https://" }, 400);
    const { error } = await db.from("api_aseguradora").upsert(fila);
    if (error) { console.error(`apis guardar ${cia}: ${error.message}`); return res({ ok: false, error: "No se pudo guardar" }); }
    if (typeof b.clave === "string" && b.clave) {
      const { error: e2 } = await db.rpc("api_guardar_clave", { p_cia: cia, p_clave: b.clave.slice(0, 500) });
      if (e2) { console.error(`apis clave ${cia}: ${e2.message}`); return res({ ok: false, error: "Se guardó todo menos la contraseña" }); }
    }
    return res({ ok: true, prueba: PRUEBAS[cia] ? await probar(cia) : null });
  }
  if (b.accion === "probar") {
    const cias = cia ? [cia] : Object.keys(PRUEBAS);
    return res({ ok: true, resultados: Object.fromEntries(await Promise.all(cias.map(async (c) => [c, await probar(c)]))) });
  }
  return res({ ok: false, error: "Acción desconocida" }, 400);
});
