// CSV de pólizas de autos emitidas que llegaron por Google Ads. Lo lee Google Ads (Data manager → HTTPS) con usuario "google" y la clave config_interna.ads_ventas_key.
// Sin datos personales: gclid, hora, comisión estimada e id interno. Reglas y consentimiento en public.ads_ventas().
import { createClient } from "jsr:@supabase/supabase-js@2";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
Deno.serve(async (req) => {
  const { data: k } = await db.from("config_interna").select("v").eq("k", "ads_ventas_key").maybeSingle();
  if (!k?.v || req.headers.get("authorization") !== "Basic " + btoa("google:" + k.v)) return new Response("No autorizado", { status: 401, headers: { "WWW-Authenticate": 'Basic realm="ads-ventas"' } });
  const { data, error } = await db.rpc("ads_ventas");
  if (error) return new Response("Error", { status: 500 });
  const filas = (data as { gclid: string; hora: string; valor: number; orden: string }[]).filter((f) => /^[\w-]+$/.test(f.gclid)).map((f) => [f.gclid, "Poliza emitida autos", f.hora, f.valor, "COP", f.orden, "Granted", "Granted"].join(","));
  return new Response(["Google Click ID,Conversion Name,Conversion Time,Conversion Value,Conversion Currency,Order ID,Ad User Data,Ad Personalization", ...filas].join("\n") + "\n", { headers: { "content-type": "text/csv; charset=utf-8", "cache-control": "no-store" } });
});
