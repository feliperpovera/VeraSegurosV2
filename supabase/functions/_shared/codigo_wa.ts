// Código de confirmación del celular por WhatsApp (reemplazo del SMS de Twilio): lo genera y valida Vera; Woztell lo envía con la plantilla
// de Autenticación codigo_verificacion_v1 (aprobada 2026-12-16; texto fijo de Meta, botón "Copiar código", vence en 10 min).
// Se guarda en auto_codigo con la clave "wa:<celular>" y solo el HMAC del código. 5 intentos, un solo uso.
const MIN = 10, INTENTOS = 5, PLANTILLA = "codigo_verificacion_v1";
const clave = (tel: string) => `wa:${tel}`;
async function hmac(t: string) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return Array.from(new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(t))), (b) => b.toString(16).padStart(2, "0")).join("");
}
async function porWoztell(tel: string, codigo: string) {
  const llave = Deno.env.get("WOZTELL_TOKEN2") ?? Deno.env.get("WOZTELL_TOKEN") ?? "";
  if (!llave) return { ok: false, detalle: "sin token" };
  const p = [{ type: "text", text: codigo }]; // Meta exige el código dos veces: en el texto y en el botón
  const r = await fetch(`https://bot.api.woztell.com/sendResponses?accessToken=${encodeURIComponent(llave)}`, { method: "POST", headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(20_000),
    body: JSON.stringify({ channelId: Deno.env.get("WOZTELL_CANAL") ?? "68fa428f24db78a9c72f8dcc", recipientId: "57" + tel, response: [{ type: "TEMPLATE", elementName: PLANTILLA, languageCode: "es",
      components: [{ type: "body", parameters: p }, { type: "button", sub_type: "url", index: "0", parameters: p }] }] }) }).catch((e) => e as Error);
  if (r instanceof Error) { console.error(`codigo wa ${r.name}`); return { ok: false, detalle: r.name }; }
  const j = await r.json().catch(() => ({})), ok = r.ok && j.ok === 1 && j.sendResult?.result?.[0]?.ok === 1; // j.ok solo dice que Woztell recibió; el de adentro, que Meta aceptó
  const detalle = `${r.status} ${JSON.stringify(j).replaceAll(codigo, "******").slice(0, 400)}`; // el código nunca va a los registros
  if (!ok) console.error(`codigo wa ${detalle}`);
  return { ok, detalle };
}
// 3 códigos cada 15 min y 8 al día por celular; 60 por hora por IP.
export async function enviarCodigoWa(db: any, tel: string, ip_hash: string, enviar = porWoztell) {
  if (!/^3\d{9}$/.test(tel)) return { ok: false, error: "telefono" };
  const cuenta = (col: string, v: string, min: number) => db.from("auto_codigo").select("id", { count: "exact", head: true }).eq(col, v).gte("creado", new Date(Date.now() - min * 60_000).toISOString());
  const [ip, c15, dia] = await Promise.all([cuenta("ip_hash", ip_hash, 60), cuenta("correo", clave(tel), 15), cuenta("correo", clave(tel), 1440)]);
  if (ip.error || c15.error || dia.error) return { ok: false, error: "servicio" };
  if (ip.count >= 60 || c15.count >= 3 || dia.count >= 8) return { ok: false, error: "limite" };
  const codigo = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, "0");
  await db.from("auto_codigo").update({ usado: true }).eq("correo", clave(tel)).eq("usado", false);
  const { error } = await db.from("auto_codigo").insert({ correo: clave(tel), hash: await hmac(`${clave(tel)}:${codigo}`), ip_hash, vence: new Date(Date.now() + MIN * 60_000).toISOString() });
  if (error) return { ok: false, error: "servicio" };
  const r = await enviar(tel, codigo);
  return r.ok ? { ok: true, detalle: r.detalle } : { ok: false, error: "envio", detalle: r.detalle };
}
export const codigoWaOk = (db: any, tel: string, codigo: string) => /^3\d{9}$/.test(tel) ? codigoOk(db, clave(tel), codigo) : Promise.resolve(false);
// id: "wa:<celular>" o el correo en minúsculas (los códigos por correo los crea la función autos con la misma receta).
export async function codigoOk(db: any, id: string, codigo: string) {
  if (!id || !/^\d{6}$/.test(codigo)) return false;
  const { data: c } = await db.from("auto_codigo").select("id,hash,intentos").eq("correo", id).eq("usado", false).gt("vence", new Date().toISOString()).order("creado", { ascending: false }).limit(1).maybeSingle();
  if (!c || c.intentos >= INTENTOS) return false;
  const bien = c.hash === await hmac(`${id}:${codigo}`);
  // El filtro por intentos hace de candado: dos solicitudes a la vez no gastan el mismo intento ni usan el código dos veces.
  const { data: tomado } = await db.from("auto_codigo").update({ intentos: c.intentos + 1, usado: bien }).eq("id", c.id).eq("intentos", c.intentos).eq("usado", false).select("id");
  return bien && !!tomado?.length;
}
