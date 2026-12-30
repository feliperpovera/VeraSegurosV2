// Conector único de IA. Con config_interna.ia_proveedor = "nvidia" todo corre en modelos abiertos de NVIDIA (build.nvidia.com,
// API compatible con OpenAI, secreto NVIDIA_API_KEY); con "anthropic" sigue en Claude (ANTHROPIC_API_KEY). Los chats (función asistente) siempre usan NVIDIA.
// Qué modelo hace cada trabajo: config_interna.ia_modelos, JSON {trabajo: [modelos en orden]}. Si el primero falla, está saturado o lo retiran, sigue el siguiente.
// Un modelo escrito con ":pensar" al final razona antes de responder (más lento: úsese solo donde la medición muestre que mejora). Sin eso responde directo.
// Escaneados: con config_interna.ia_imagenes = "claude" (como quedó el 2026-12-28, porque NVIDIA no estaba sirviendo imágenes) los lee Claude directamente del PDF;
// con "nvidia" van al lector de documentos de NVIDIA y, si falla, al modelo que ve imágenes.
// Cada llamada se suma en ia_uso (día, trabajo, modelo, tokens) para ver el consumo en el CRM.
import { createClient } from "jsr:@supabase/supabase-js@2";
import Anthropic from "npm:@anthropic-ai/sdk@1.25.0";
import { decodeBase64, encodeBase64 } from "jsr:@std/encoding@1/base64";
import { aJson, cumple, fotos } from "./ia_texto.ts";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const URL_NVIDIA = "https://integrate.api.nvidia.com/v1/chat/completions";
// Trabajos: lectura (texto de pólizas → datos), vision (pólizas escaneadas), agente (clasificar correos), redaccion (correos de respuesta),
// chat (asistente del equipo, con consultas a la base) y cliente (asistente del portal). Medidos con casos reales: accion "probar" de lectura, agente y asistente.
// Medido el 2026-12-28 con la cuenta de Vera: Nemotron 3.5 Super VL lee una póliza real en 2 a 3 s sin razonar; con razonamiento pasaba de 45 s.
// Kimi K3.1 Pro, Step 5, Inkling 2 Small, GLM 5.3 y MiniMax M3.1 no respondieron en 55 s en el servicio gratis, y Nemotron 3 Ultra no está habilitado para la cuenta.
const BASE = ["nvidia/nemotron-3.5-super-vl-120b-a12b", "nvidia/nemotron-3.5-lightning-30b-a3b", "thinkingmachines/inkling-2-mini"];
export const DEFECTO: Record<string, string[]> = { lectura: BASE, vision: [BASE[0], BASE[2]], agente: BASE, redaccion: BASE, chat: BASE, cliente: BASE };
const PRECIO: Record<string, [number, number]> = { "claude-haiku-5-5": [0.1, 0.5], "claude-sonnet-5-6": [2, 10] }; // USD por millón de tokens (entrada, salida)
// Cada familia enciende o apaga el razonamiento a su manera (tomado de la ficha de cada modelo en build.nvidia.com).
const pensar = (m: string, si: boolean) => /nemotron|qwen/.test(m) ? { chat_template_kwargs: { enable_thinking: si } } : /inkling/.test(m) ? { reasoning_effort: si ? "high" : "low" } : {};

export type Pedido = {
  system?: string; user?: string; pdf?: Uint8Array; // pdf: documento escaneado; Claude lo recibe entero y con NVIDIA primero se saca el texto de sus páginas (textoDeFotos)
  mensajes?: unknown[]; herramientas?: unknown[]; obliga?: string; // conversación con herramientas (formato OpenAI), solo NVIDIA
  esquema?: any; max?: number; espera?: number; // esquema JSON de la respuesta, tokens de salida y milisegundos en total
  modelo?: string; // obliga un modelo de NVIDIA (para medirlo)
  claude?: string; esfuerzo?: string; soloNvidia?: boolean;
};
export type Respuesta = { d: any; texto: string; mensaje: any; entra: number; sale: number; fin: string; usd: number; modelo: string; ms: number };

let guardado: { t: number; nvidia: boolean; imagenes: string; modelos: Record<string, string[]> } | null = null;
export async function plan() {
  if (guardado && Date.now() - guardado.t < 60_000) return guardado;
  const { data } = await db.from("config_interna").select("k,v").in("k", ["ia_proveedor", "ia_modelos", "ia_imagenes"]), c = Object.fromEntries((data ?? []).map((x) => [x.k, x.v]));
  let m: Record<string, string[]> = {}; try { m = JSON.parse(c.ia_modelos || "{}"); } catch { /* configuración dañada: usa los modelos por defecto */ }
  return guardado = { t: Date.now(), nvidia: c.ia_proveedor === "nvidia" && !!Deno.env.get("NVIDIA_API_KEY"), imagenes: c.ia_imagenes === "nvidia" || !Deno.env.get("ANTHROPIC_API_KEY") ? "nvidia" : "claude", modelos: { ...DEFECTO, ...m } };
}
export const conNvidia = async () => (await plan()).nvidia;
export const imagenesConClaude = async () => { const p = await plan(); return !p.nvidia || p.imagenes === "claude"; }; // ¿un escaneado se va a cobrar en Claude?
const anotar = (trabajo: string, modelo: string, entra: number, sale: number, ok: boolean) =>
  db.rpc("ia_anotar", { p_trabajo: trabajo, p_modelo: modelo, p_entra: entra, p_sale: sale, p_ok: ok }).then(() => {}, () => {}); // el contador nunca tumba una lectura

// fin: "ok" si el modelo terminó (y, con esquema, la respuesta lo cumple); "formato" si respondió otra cosa; "corte" si se quedó sin tokens.
// Si ningún modelo responde lanza "IA saturada": quien llama deja el trabajo en la fila para la siguiente vuelta.
export async function ia(trabajo: string, o: Pedido): Promise<Respuesta> {
  const p = await plan(), uno = o.modelo?.includes("/") ? o.modelo : null;
  if (!uno && !o.soloNvidia && (!p.nvidia || (o.pdf && p.imagenes === "claude"))) return claude(trabajo, o);
  const llave = Deno.env.get("NVIDIA_API_KEY"); if (!llave) throw new Error("Falta la llave de NVIDIA (secreto NVIDIA_API_KEY)");
  const modelos = uno ? [uno] : p.modelos[trabajo] ?? DEFECTO.lectura, t0 = Date.now(), espera = o.espera ?? 90_000, fallas: string[] = [];
  let mensajes = o.mensajes as any[] | undefined;
  if (!mensajes) {
    // Escaneado: primero el lector de documentos (texto y tablas de cada página); si no entrega texto, las fotos van directo al modelo que ve imágenes.
    let imgs: string[] = [], leido = "";
    if (o.pdf) { leido = await textoDeFotos(o.pdf, Math.min(espera * 0.6, 60_000)).catch((e) => { fallas.push(String((e as Error).message ?? e).slice(0, 140)); return ""; });
      if (leido.length < 200) { leido = ""; imgs = fotos(o.pdf, 4, 3e6); if (!imgs.length) throw new Error("Escaneado sin páginas legibles"); } } // hasta 4 páginas y 3 MB: más pesa demasiado para una sola llamada
    if (leido) o = { ...o, user: `${o.user ?? ""}\nEste es el texto que un lector óptico sacó de sus páginas; puede traer errores de lectura, márcalos en dudas:\n<documento>\n${leido.slice(0, 60000)}\n</documento>` };
    const sys = (o.system ?? "") + (o.esquema ? `\n\nResponde únicamente con un objeto JSON válido que cumpla este esquema, sin texto antes ni después y sin bloque de código:\n${JSON.stringify(o.esquema)}` : "");
    mensajes = [...(sys ? [{ role: "system", content: sys }] : []), { role: "user", content: imgs.length ? [{ type: "text", text: o.user ?? "" }, ...imgs.map((x) => ({ type: "image_url", image_url: { url: `data:image/jpeg;base64,${x}` } }))] : o.user ?? "" }];
  }
  for (let i = 0; i < modelos.length; i++) {
    const escrito = modelos[i], razona = escrito.endsWith(":pensar"), m = escrito.replace(/:pensar$/, ""), queda = espera - (Date.now() - t0); if (queda < 5000) break;
    // ponytail: respuesta de una sola vez (sin transmisión); si un modelo empieza a cortar respuestas largas, pasar a stream como en la sonda de asistente.
    const cuerpo: any = { model: m, messages: mensajes, max_tokens: (o.max ?? 8000) + (razona ? 8000 : 0), temperature: 0.3, top_p: 0.95, stream: false, ...pensar(m, razona) }; // el razonamiento también gasta de max_tokens
    if (o.herramientas?.length) { cuerpo.tools = o.herramientas; cuerpo.tool_choice = o.obliga && /nemotron/.test(m) ? { type: "function", function: { name: o.obliga } } : "auto"; } // obliga: esta vuelta tiene que llamar esa herramienta (medido en Nemotron el 30-dic-2026)
    if (o.esquema && !sinFormato.has(m)) cuerpo.response_format = { type: "json_schema", json_schema: { name: "respuesta", strict: true, schema: o.esquema } };
    try {
      const pedir = () => fetch(URL_NVIDIA, { method: "POST", headers: { authorization: `Bearer ${llave}`, "content-type": "application/json", accept: "application/json" }, body: JSON.stringify(cuerpo),
        signal: AbortSignal.timeout(Math.max(5000, i < modelos.length - 1 ? Math.min(queda, espera * 0.65) : queda)) });
      let r = await pedir();
      // 429 = NVIDIA rechaza por cupo. Si es una ráfaga (el 30-dic, 3 de 8 llamadas simultáneas), basta esperar un segundo y repetir con el mismo modelo, que lee y propone mejor que el de respaldo.
      // Si el cupo está agotado de verdad, esperar solo vuelve lento el chat: tras un reintento fallido no se espera más por ese modelo durante 30 s.
      if (r.status === 429 && Date.now() > (sinCupo.get(m) ?? 0) && espera - (Date.now() - t0) > 12_000) { await new Promise((ok) => setTimeout(ok, 1000 + Math.random() * 700)); r = await pedir(); if (r.status === 429) sinCupo.set(m, Date.now() + 30_000); }
      if (r.status === 400 && cuerpo.response_format) { sinFormato.add(m); delete cuerpo.response_format; r = await pedir(); } // este modelo no acepta salida con esquema: va solo con la instrucción
      if (r.status === 401 || r.status === 403) throw Object.assign(new Error(`NVIDIA rechazó la llave (${r.status})`), { fatal: true });
      if (!r.ok) { fallas.push(`${m}: ${r.status} ${(await r.text()).slice(0, 120)}`); anotar(trabajo, escrito, 0, 0, false); continue; }
      const j = await r.json(), c = j.choices?.[0], msg = c?.message ?? {}, texto = String(msg.content ?? "").replace(/<think>[\s\S]*?<\/think>/g, "").trim();
      const entra = j.usage?.prompt_tokens ?? 0, sale = j.usage?.completion_tokens ?? 0, d = o.esquema ? aJson(texto) : null;
      const fin = c?.finish_reason === "length" ? "corte" : o.esquema && !cumple(d, o.esquema) ? "formato" : msg.tool_calls?.length || texto ? "ok" : "vacio";
      anotar(trabajo, escrito, entra, sale, fin === "ok");
      if (fin !== "ok" && i < modelos.length - 1) { fallas.push(`${m}: ${fin}`); continue; } // respondió mal: prueba el siguiente antes de darlo por fallido
      return { d: fin === "ok" ? d : null, texto, mensaje: msg, entra, sale, fin, usd: 0, modelo: escrito, ms: Date.now() - t0, respaldo: i > 0 }; // respaldo: no respondió el primer modelo de la lista
    } catch (e) {
      if ((e as any)?.fatal) throw e;
      fallas.push(`${m}: ${(e as any)?.name === "TimeoutError" ? "no respondió a tiempo" : String((e as any)?.message ?? e).slice(0, 100)}`); anotar(trabajo, escrito, 0, 0, false);
    }
  }
  throw new Error(`IA saturada: ${fallas.join(" | ").slice(0, 260)}`);
}
const sinFormato = new Set<string>();
const sinCupo = new Map<string, number>(); // modelo → hasta cuándo no vale la pena esperarlo (cupo agotado)

// Texto de un PDF escaneado con el lector de documentos de NVIDIA (nemotron-3.5-parse): recibe la foto de una página por llamada y devuelve su texto y sus tablas.
// Va por una dirección distinta a la de los modelos de chat, así que sigue sirviendo cuando el filtro de imágenes de esos modelos está caído.
const URL_LECTOR = "https://ai.api.nvidia.com/v1/retrieval/nvidia/nemotron-3.5-parse/parse";
export async function textoDeFotos(pdf: Uint8Array, espera = 60_000): Promise<string> {
  const llave = Deno.env.get("NVIDIA_API_KEY"); if (!llave) throw new Error("Falta la llave de NVIDIA (secreto NVIDIA_API_KEY)");
  const paginas = fotos(pdf, 6, 12e6), t0 = Date.now(); if (!paginas.length) throw new Error("Escaneado sin páginas legibles");
  try {
    const partes = await Promise.all(paginas.map(async (b64, i) => {
      const f = new FormData(); f.append("document", new Blob([decodeBase64(b64)], { type: "image/jpeg" }), `pagina-${i + 1}.jpg`);
      f.append("options", new Blob([JSON.stringify({ decoding: { max_output_tokens: 4096 } })], { type: "application/json" }));
      const r = await fetch(URL_LECTOR, { method: "POST", headers: { authorization: `Bearer ${llave}`, accept: "application/json" }, body: f, signal: AbortSignal.timeout(Math.max(5000, espera - (Date.now() - t0))) });
      if (!r.ok) throw new Error(`lector de documentos ${r.status} ${(await r.text()).slice(0, 140)}`);
      const j = await r.json(); return String(j.content ?? j.text ?? "");
    }));
    anotar("vision", "nvidia/nemotron-3.5-parse", 0, 0, true);
    return partes.join("\n\n").trim();
  } catch (e) { anotar("vision", "nvidia/nemotron-3.5-parse", 0, 0, false); throw e; }
}

async function claude(trabajo: string, o: Pedido): Promise<Respuesta> {
  const modelo = o.claude ?? "claude-haiku-5-5", t0 = Date.now();
  const r: any = await new Anthropic({ timeout: o.espera ?? 90_000, maxRetries: 1 }).messages.create({ model: modelo, max_tokens: o.max ?? 8000, system: o.system,
    output_config: { effort: o.esfuerzo ?? "low", ...(o.esquema ? { format: { type: "json_schema", schema: o.esquema } } : {}) },
    messages: [{ role: "user", content: o.pdf ? [{ type: "document", source: { type: "base64", media_type: "application/pdf", data: encodeBase64(o.pdf) } }, { type: "text", text: o.user ?? "" }] : o.user ?? "" }] } as any);
  const texto = r.content.find((b: any) => b.type === "text")?.text ?? "", entra = r.usage.input_tokens, sale = r.usage.output_tokens, pr = PRECIO[modelo] ?? [0, 0];
  let d = null; if (o.esquema && r.stop_reason === "end_turn") d = aJson(texto);
  const fin = r.stop_reason !== "end_turn" ? String(r.stop_reason) : o.esquema && !d ? "formato" : "ok";
  anotar(trabajo, modelo, entra, sale, fin === "ok");
  return { d, texto, mensaje: null, entra, sale, fin, usd: (entra * pr[0] + sale * pr[1]) / 1e6, modelo, ms: Date.now() - t0 };
}
