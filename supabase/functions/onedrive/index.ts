// Guardar archivos de clientes en OneDrive desde el CRM, ya con el nombre según los lineamientos (_shared/nombre_archivo.ts). La lógica vive en _shared/onedrive.ts.
// Con la sesión del CRM (cualquier empleado activo):
//   { accion: "opciones", persona_id } → carpetas del cliente, sus subcarpetas, tipos y movimientos
//   { accion: "nombre", periodo, tipo, movimiento, detalle, quien, ext } → cómo va a quedar el nombre
//   { accion: "guardar", persona_id, carpeta, subcarpeta, periodo, tipo, movimiento, detalle, quien, archivo (nombre original), contenido (base64) }
// El Mac guarda la dirección del flujo sin mostrarla, con la cabecera x-t (lectura_token): { nube_url }. Tarea (x-tarea): { accion: "probar" } guarda un PDF mínimo en la carpeta de prueba.
import { createClient } from "jsr:@supabase/supabase-js@2";
import { carpetaSegura, EXTENSIONES, MOVIMIENTOS, nombreArchivo, pascal, TIPOS } from "../_shared/nombre_archivo.ts";
import { carpetasDe, conectado, enlace, guardarDeCliente, guardarSinPisar, MAX } from "../_shared/onedrive.ts";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const ORIGENES = ["https://veraseguros.com", "https://www.veraseguros.com", "http://localhost:4173"], PRUEBA = "ZZ-PruebaCRM";
const conf = async (k: string) => (await db.from("config_interna").select("v").eq("k", k).maybeSingle()).data?.v ?? "";

Deno.serve(async (req) => {
  const origin = req.headers.get("origin") ?? "", cors = { "Access-Control-Allow-Origin": ORIGENES.includes(origin) ? origin : ORIGENES[0], "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "content-type, authorization, apikey, x-client-info", "Content-Type": "application/json", "Cache-Control": "no-store", Vary: "Origin" };
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  const res = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: cors });
  const b = await req.json().catch(() => ({}));
  try {
    if (req.headers.get("x-t")) { // el Mac guarda la dirección del flujo, leída de Azure, sin mostrarla
      const t = await conf("lectura_token"); if (!t || req.headers.get("x-t") !== t) return res({ error: "Sin acceso" }, 403);
      const u = String(b.nube_url ?? ""); if (!/^https:\/\/[a-z0-9.-]+\.logic\.azure\.com(:443)?\/workflows\//.test(u)) return res({ error: "Dirección no válida" }, 400);
      const { error } = await db.from("config_interna").upsert({ k: "guardar_nube", v: u }); return error ? res({ error: error.message }, 500) : res({ ok: true });
    }
    const token = await conf("tareas_token");
    if (token && req.headers.get("x-tarea") === token) {
      if (b.accion !== "probar") return res({ error: "Acción desconocida" }, 400);
      // Un PDF mínimo en la carpeta de prueba, dos veces seguidas: la segunda debe quedar con -2 (nunca reemplaza).
      const pdf = btoa("%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n");
      const nombre = nombreArchivo({ periodo: new Date().toISOString().slice(0, 7), tipo: "Formato", movimiento: "", detalle: "Prueba del CRM", quien: "Prueba Crm", ext: "pdf" }), t0 = Date.now();
      const sub = b.subcarpeta ? carpetaSegura(b.subcarpeta) : "", carpeta = sub ? `${PRUEBA}/${sub}` : PRUEBA, uno = await guardarSinPisar(carpeta, nombre, pdf), dos = b.repetir ? await guardarSinPisar(carpeta, nombre, pdf) : null;
      return res({ carpeta, primero: uno, segundo: dos, seg: +((Date.now() - t0) / 1000).toFixed(1), enlace: enlace(`${carpeta}/${uno}`) });
    }
    const jwt = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, ""), email = jwt.split(".").length === 3 ? (await db.auth.getUser(jwt)).data?.user?.email?.toLowerCase() : null;
    const emp = email ? (await db.from("empleado").select("id,nombre,rol").eq("email", email).eq("activo", true).maybeSingle()).data : null;
    if (!emp) return res({ error: "Sin acceso" }, 403);

    if (b.accion === "nombre") { try { return res({ nombre: nombreArchivo(b) }); } catch (e) { return res({ falta: (e as Error).message }); } }
    if (b.accion === "opciones") {
      const { p, carpetas } = await carpetasDe(String(b.persona_id ?? "")); if (!p) return res({ error: "No está el cliente" }, 404);
      const { data: subs } = carpetas.length ? await db.rpc("carpeta_subcarpetas", { p_carpetas: carpetas }) : { data: [] };
      return res({ listo: await conectado(), carpetas, subcarpetas: subs ?? [], carpeta_nueva: carpetas.length ? null : pascal(p.nombre, true), quien: carpetas[0] ?? pascal(p.nombre, true),
        tipos: TIPOS, movimientos: MOVIMIENTOS, extensiones: EXTENSIONES, max_mb: MAX / 1e6 });
    }
    if (b.accion === "guardar") {
      try { return res({ ok: true, ...(await guardarDeCliente(b, emp.id)) }); } catch (e) { return res({ error: String((e as Error).message ?? e).slice(0, 300) }, 400); }
    }
    return res({ error: "Acción desconocida" }, 400);
  } catch (e) { console.error("onedrive", e); return res({ error: String((e as any)?.message ?? e).slice(0, 300) }, 500); }
});
