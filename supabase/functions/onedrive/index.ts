// Guardar archivos de clientes en OneDrive desde el CRM, ya con el nombre según los lineamientos (_shared/nombre_archivo.ts).
// Con la sesión del CRM (cualquier empleado activo):
//   { accion: "opciones", persona_id } → carpetas del cliente, sus subcarpetas, tipos y movimientos
//   { accion: "nombre", periodo, tipo, movimiento, detalle, quien, ext } → cómo va a quedar el nombre
//   { accion: "guardar", persona_id, carpeta, subcarpeta, periodo, tipo, movimiento, detalle, quien, archivo (nombre original), contenido (base64) }
// El archivo lo crea el flujo de Azure verabot-guardar (dirección en config_interna.guardar_nube), que solo escribe dentro de _Comercial/Clientes.
// Nunca reemplaza: si el nombre ya existe en la carpeta se guarda con -2, -3… Al terminar llama a lectura {accion:"nube"} para que entre al índice y se lea solo.
// El Mac guarda la dirección del flujo sin mostrarla, con la cabecera x-t (lectura_token): { nube_url }. Tarea (x-tarea): { accion: "probar" } guarda un PDF mínimo en la carpeta de prueba.
import { createClient } from "jsr:@supabase/supabase-js@2";
import { decodeBase64 } from "jsr:@std/encoding@1/base64";
import { carpetaSegura, conSufijo, EXTENSIONES, MOVIMIENTOS, nombreArchivo, pascal, TIPOS } from "../_shared/nombre_archivo.ts";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const ORIGENES = ["https://veraseguros.com", "https://www.veraseguros.com", "http://localhost:4173"];
const SITIO = "https://veraseguroscom.sharepoint.com/sites/VeraSeguros/Documentos%20compartidos/_Comercial/Clientes/", BASE = "/sites/VeraSeguros/Documentos compartidos/_Comercial/Clientes/";
const MAX = 12e6, PRUEBA = "ZZ-PruebaCRM"; // 12 MB por archivo
const conf = async (k: string) => (await db.from("config_interna").select("v").eq("k", k).maybeSingle()).data?.v ?? "";
const enlace = (ruta: string) => SITIO + ruta.normalize("NFC").split("/").map(encodeURIComponent).join("/");

// ¿Ya hay un archivo en esa ruta? Se pregunta con el flujo de solo lectura (verabot-archivos). null = no se pudo saber.
async function existe(ruta: string): Promise<boolean | null> {
  const url = await conf("lectura_nube"); if (!url) return null;
  try {
    const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(30_000),
      body: JSON.stringify({ uri: `_api/web/GetFileByServerRelativePath(decodedurl='${encodeURIComponent(BASE + ruta).replace(/'/g, "''")}')?$select=Name` }) });
    if (r.ok) return true;
    const t = await r.text(); return /"statusCode":\s*404|does not exist|no existe|FileNotFound/i.test(t) ? false : null;
  } catch { return null; }
}
async function crear(carpeta: string, nombre: string, contenido: string) {
  const url = await conf("guardar_nube"); if (!url) throw new Error("Falta conectar el guardado en OneDrive (flujo verabot-guardar)");
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ carpeta, nombre, contenido }), signal: AbortSignal.timeout(110_000) });
  const t = await r.text();
  if (!r.ok) throw Object.assign(new Error((t.match(/"message":\s*"([^"]{0,200})/)?.[1] ?? t.slice(0, 200)).replace(/sig=[\w%-]+/g, "")), { yaExiste: /already exists|ya existe/i.test(t), estado: r.status });
  try { return JSON.parse(t); } catch { return {}; }
}
// Guarda sin reemplazar: prueba el nombre y, si ya está, los siguientes con sufijo.
async function guardarSinPisar(carpeta: string, nombre: string, contenido: string) {
  for (let n = 1; n <= 6; n++) {
    const intento = conSufijo(nombre, n), ya = await existe(`${carpeta}/${intento}`);
    if (ya === true) continue;
    if (ya === null) throw new Error("No se pudo revisar si el archivo ya existe en OneDrive. Intenta de nuevo en un momento.");
    try { await crear(carpeta, intento, contenido); return intento; } catch (e) { if ((e as any).yaExiste) continue; throw e; }
  }
  throw new Error("Ya hay varios archivos con ese nombre en la carpeta. Cambia el detalle.");
}
async function carpetasDe(id: string) {
  const [{ data: p }, { data: cs }] = await Promise.all([db.from("persona").select("id,nombre,carpeta").eq("id", id).maybeSingle(), db.from("carpeta_persona").select("carpeta").eq("persona_id", id)]);
  return { p, carpetas: [...new Set([p?.carpeta, ...(cs ?? []).map((c) => c.carpeta)].filter(Boolean))] as string[] };
}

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
      return res({ listo: !!(await conf("guardar_nube")), carpetas, subcarpetas: subs ?? [], carpeta_nueva: carpetas.length ? null : pascal(p.nombre, true), quien: carpetas[0] ?? pascal(p.nombre, true),
        tipos: TIPOS, movimientos: MOVIMIENTOS, extensiones: EXTENSIONES, max_mb: MAX / 1e6 });
    }
    if (b.accion === "guardar") {
      const { p, carpetas } = await carpetasDe(String(b.persona_id ?? "")); if (!p) return res({ error: "No está el cliente" }, 404);
      const ext = String(b.archivo ?? "").split(".").pop() ?? ""; let nombre: string;
      try { nombre = nombreArchivo({ ...b, ext }); } catch (e) { return res({ error: (e as Error).message }, 400); }
      const contenido = String(b.contenido ?? "").replace(/^data:[^,]*,/, "");
      let bytes = 0; try { bytes = decodeBase64(contenido).length; } catch { return res({ error: "El archivo llegó dañado. Vuelve a elegirlo." }, 400); }
      if (!bytes) return res({ error: "Elige un archivo." }, 400);
      if (bytes > MAX) return res({ error: `El archivo pesa más de ${MAX / 1e6} MB.` }, 400);
      // La carpeta del cliente solo puede ser una de las suyas; si no tiene, se crea con el nombre que se confirmó en el CRM.
      const nueva = !carpetas.length, raiz = nueva ? pascal(b.carpeta) : carpetas.find((c) => c === b.carpeta) ?? (b.carpeta ? "" : carpetas[0]);
      if (!raiz) return res({ error: nueva ? "Escribe el nombre de la carpeta del cliente." : "Esa carpeta no es de este cliente." }, 400);
      if (nueva && (await db.from("carpeta_persona").select("persona_id").eq("carpeta", raiz).limit(1)).data?.length) return res({ error: `La carpeta ${raiz} ya es de otro cliente. Escribe otro nombre.` }, 409);
      const sub = carpetaSegura(b.subcarpeta), carpeta = sub ? `${raiz}/${sub}` : raiz, final = await guardarSinPisar(carpeta, nombre, contenido), ruta = `${carpeta}/${final}`;
      if (nueva) { await db.from("carpeta_persona").insert({ carpeta: raiz, persona_id: p.id, como: "creado en el CRM" }); await db.from("persona").update({ carpeta: raiz, actualizado: new Date().toISOString() }).eq("id", p.id); }
      await db.from("evento").insert({ persona_id: p.id, canal: "crm", texto: `Archivo guardado en OneDrive: ${ruta}`, enlace: enlace(ruta), empleado_id: emp.id });
      // Que entre al índice y se lea sin esperar la vuelta de la media hora. No se espera la respuesta.
      const aviso = fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/lectura`, { method: "POST", headers: { "content-type": "application/json", "x-tarea": token }, body: JSON.stringify({ accion: "nube" }), signal: AbortSignal.timeout(8000) }).catch(() => {});
      (globalThis as any).EdgeRuntime?.waitUntil?.(aviso);
      return res({ ok: true, nombre: final, carpeta, ruta, enlace: enlace(ruta), cambio: final !== nombre });
    }
    return res({ error: "Acción desconocida" }, 400);
  } catch (e) { console.error("onedrive", e); return res({ error: String((e as any)?.message ?? e).slice(0, 300) }, 500); }
});
