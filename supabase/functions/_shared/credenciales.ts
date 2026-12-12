// Credenciales de APIs propias (CRM → Cotizar autos → APIs propias): tabla api_aseguradora + contraseña en Vault.
// Devuelve un mapa con los mismos nombres de los secretos (<PREFIJO>_APIKEY, _USUARIO, _URL y _<DATO> por cada dato adicional).
// Lo que no esté en el CRM sigue saliendo de los secretos de Supabase: cambiar una clave nunca deja la API sin credencial.
import { createClient } from "jsr:@supabase/supabase-js@2";
export async function credenciales(cia: string, prefijo: string): Promise<Record<string, string>> {
  try {
    const { data } = await createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!).rpc("api_credencial", { p_cia: cia }).maybeSingle();
    const d: any = data ?? {}, m: Record<string, string> = {};
    if (d.clave) m[`${prefijo}_APIKEY`] = d.clave;
    if (d.usuario) m[`${prefijo}_USUARIO`] = d.usuario;
    if (d.url) m[`${prefijo}_COTIZA_URL`] = d.url;
    for (const [k, v] of Object.entries(d.extra ?? {})) if (v) m[`${prefijo}_${k.toUpperCase()}`] = String(v);
    return m;
  } catch (e) { console.error(`credenciales ${cia}: ${e}`); return {}; } // sin base: quedan los secretos
}
