// Guardar un archivo de un cliente en OneDrive con el nombre según los lineamientos (nombre_archivo.ts). Lo usan la función onedrive (ventana del CRM) y el asistente.
// El archivo lo crea el flujo de Azure verabot-guardar (config_interna.guardar_nube), que solo escribe dentro de _Comercial/Clientes.
// Nunca reemplaza: si el nombre ya existe en la carpeta se guarda con -2, -3… Al terminar llama a lectura {accion:"nube"} para que entre al índice y se lea solo.
import { createClient } from "jsr:@supabase/supabase-js@2";
import { decodeBase64 } from "jsr:@std/encoding@1/base64";
import { carpetaSegura, conSufijo, nombreArchivo, pascal } from "./nombre_archivo.ts";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const SITIO = "https://veraseguroscom.sharepoint.com/sites/VeraSeguros/Documentos%20compartidos/_Comercial/Clientes/", BASE = "/sites/VeraSeguros/Documentos compartidos/_Comercial/Clientes/";
export const MAX = 12e6; // 12 MB por archivo
const conf = async (k: string) => (await db.from("config_interna").select("v").eq("k", k).maybeSingle()).data?.v ?? "";
export const enlace = (ruta: string) => SITIO + ruta.normalize("NFC").split("/").map(encodeURIComponent).join("/");
export const conectado = async () => !!(await conf("guardar_nube"));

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
  if (!r.ok) throw Object.assign(new Error((t.match(/"message":\s*"([^"]{0,200})/)?.[1] ?? t.slice(0, 200)).replace(/sig=[\w%-]+/g, "")), { yaExiste: /already exists|ya existe/i.test(t) });
}
// Guarda sin reemplazar: prueba el nombre y, si ya está, los siguientes con sufijo.
export async function guardarSinPisar(carpeta: string, nombre: string, contenido: string) {
  for (let n = 1; n <= 6; n++) {
    const intento = conSufijo(nombre, n), ya = await existe(`${carpeta}/${intento}`);
    if (ya === true) continue;
    if (ya === null) throw new Error("No se pudo revisar si el archivo ya existe en OneDrive. Intenta de nuevo en un momento.");
    try { await crear(carpeta, intento, contenido); return intento; } catch (e) { if ((e as any).yaExiste) continue; throw e; }
  }
  throw new Error("Ya hay varios archivos con ese nombre en la carpeta. Cambia el detalle.");
}
export async function carpetasDe(id: string) {
  const [{ data: p }, { data: cs }] = await Promise.all([db.from("persona").select("id,nombre,carpeta").eq("id", id).maybeSingle(), db.from("carpeta_persona").select("carpeta").eq("persona_id", id)]);
  return { p, carpetas: [...new Set([p?.carpeta, ...(cs ?? []).map((c) => c.carpeta)].filter(Boolean))] as string[] };
}
export type Archivo = { persona_id: unknown; carpeta?: unknown; subcarpeta?: unknown; periodo: unknown; tipo: unknown; movimiento?: unknown; detalle?: unknown; quien?: unknown; archivo: unknown; contenido?: unknown };
// Con simular = true solo dice cómo y dónde quedaría (no hace falta el contenido). cliente_nuevo: nombre del cliente que se va a crear en el mismo paso.
export async function guardarDeCliente(o: Archivo, empleado_id: string | null, simular = false, cliente_nuevo?: string) {
  const { p, carpetas } = cliente_nuevo ? { p: { id: null, nombre: cliente_nuevo }, carpetas: [] as string[] } : await carpetasDe(String(o.persona_id ?? ""));
  if (!p) throw new Error("No está el cliente del archivo");
  const ext = String(o.archivo ?? "").split(".").pop() ?? "";
  // La carpeta del cliente solo puede ser una de las suyas; si no tiene, se crea con el nombre confirmado (o el del cliente).
  const nueva = !carpetas.length, raiz = nueva ? pascal(o.carpeta) || pascal(p.nombre, true) : carpetas.find((c) => c === o.carpeta) ?? (o.carpeta ? "" : carpetas[0]);
  if (!raiz) throw new Error(nueva ? "Falta el nombre de la carpeta del cliente." : "Esa carpeta no es de este cliente.");
  const nombre = nombreArchivo({ periodo: o.periodo, tipo: o.tipo, movimiento: o.movimiento, detalle: o.detalle, quien: o.quien || raiz, ext });
  const s0 = carpetaSegura(o.subcarpeta), sub = s0.toLowerCase() === raiz.toLowerCase() ? "" : s0, carpeta = sub ? `${raiz}/${sub}` : raiz; // la subcarpeta nunca repite la carpeta del cliente
  if (simular) return { nombre, carpeta, ruta: `${carpeta}/${nombre}`, enlace: "", nueva, cambio: false };
  const contenido = String(o.contenido ?? "").replace(/^data:[^,]*,/, "");
  let bytes = 0; try { bytes = decodeBase64(contenido).length; } catch { throw new Error("El archivo llegó dañado. Vuelve a elegirlo."); }
  if (!bytes) throw new Error("Falta el archivo.");
  if (bytes > MAX) throw new Error(`El archivo pesa más de ${MAX / 1e6} MB.`);
  if (nueva && (await db.from("carpeta_persona").select("persona_id").eq("carpeta", raiz).limit(1)).data?.length) throw new Error(`La carpeta ${raiz} ya es de otro cliente. Escribe otro nombre.`);
  const final = await guardarSinPisar(carpeta, nombre, contenido), ruta = `${carpeta}/${final}`;
  if (nueva && p.id) { await db.from("carpeta_persona").insert({ carpeta: raiz, persona_id: p.id, como: "creado en el CRM" }); await db.from("persona").update({ carpeta: raiz, actualizado: new Date().toISOString() }).eq("id", p.id); }
  if (p.id) await db.from("evento").insert({ persona_id: p.id, canal: "crm", texto: `Archivo guardado en OneDrive: ${ruta}`, enlace: enlace(ruta), empleado_id });
  // Que entre al índice y se lea sin esperar la vuelta de la media hora. No se espera la respuesta.
  const aviso = fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/lectura`, { method: "POST", headers: { "content-type": "application/json", "x-tarea": await conf("tareas_token") }, body: JSON.stringify({ accion: "nube" }), signal: AbortSignal.timeout(8000) }).catch(() => {});
  (globalThis as any).EdgeRuntime?.waitUntil?.(aviso);
  return { nombre: final, carpeta, ruta, enlace: enlace(ruta), nueva, cambio: final !== nombre };
}
