// Puente a los modelos de NVIDIA para las herramientas que corren en el Mac de Vera (NeMo Compass, Deep Researcher, Hermes…).
// Habla como la API de OpenAI: base https://<proyecto>.supabase.co/functions/v1/ia-puente/v1 y, como llave, la ficha guardada en ~/vera-ia/.puente.
// La llave de NVIDIA no sale de Supabase: aquí solo se compara la huella (SHA-256) de la ficha con config_interna.ia_puente_hash. Para cortar el acceso: cambiar esa huella.
import { createClient } from "jsr:@supabase/supabase-js@2";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const RUTAS = /^\/v1\/(chat\/completions|completions|embeddings|models|ranking)$/;
let huella = "", leida = 0;
async function permitido(ficha: string) {
  if (ficha.length < 32) return false;
  if (Date.now() - leida > 60_000) { huella = (await db.from("config_interna").select("v").eq("k", "ia_puente_hash").maybeSingle()).data?.v ?? ""; leida = Date.now(); }
  const h = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(ficha)))].map((b) => b.toString(16).padStart(2, "0")).join("");
  return !!huella && h === huella;
}
Deno.serve(async (req) => {
  const u = new URL(req.url), ruta = u.pathname.replace(/^.*\/ia-puente/, "") || "/";
  const json = (b: unknown, status: number) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });
  if (!(await permitido((req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "")))) return json({ error: { message: "Sin acceso" } }, 401);
  if (!RUTAS.test(ruta) || !["GET", "POST"].includes(req.method)) return json({ error: { message: "Ruta no permitida" } }, 404);
  const llave = Deno.env.get("NVIDIA_API_KEY"); if (!llave) return json({ error: { message: "Falta la llave de NVIDIA en Supabase" } }, 503);
  const r = await fetch(`https://integrate.api.nvidia.com${ruta}${u.search}`, { method: req.method, body: req.method === "POST" ? req.body : undefined,
    headers: { authorization: `Bearer ${llave}`, "content-type": "application/json", accept: req.headers.get("accept") ?? "application/json" } });
  return new Response(r.body, { status: r.status, headers: { "content-type": r.headers.get("content-type") ?? "application/json", "cache-control": "no-store" } });
});
