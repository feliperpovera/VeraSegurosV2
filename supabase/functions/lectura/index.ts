// Gran lectura: Claude lee el texto de los documentos de póliza (el PDF se queda en OneDrive o en el correo; aquí solo llega el texto).
// Tareas (cabecera x-tarea = config_interna.tareas_token, JSON): {accion:"probar", modelo, n, salto} mide costo y acierto contra carátulas que ya leyó el lector anterior. No guarda nada.
// Secreto: ANTHROPIC_API_KEY.
import { createClient } from "jsr:@supabase/supabase-js@2";
import Anthropic from "npm:@anthropic-ai/sdk@1.25.0";
import { ESQUEMA, INSTRUCCION, mensaje } from "./esquema.ts";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
export const PRECIO: Record<string, { entra: number; sale: number }> = { "claude-haiku-5-5": { entra: 0.1, sale: 0.5 }, "claude-sonnet-5-6": { entra: 2, sale: 10 } }; // USD por millón de tokens; en lote (Batch API) es la mitad
const conf = async (k: string) => (await db.from("config_interna").select("v").eq("k", k).maybeSingle()).data?.v ?? "";
const dig = (v: unknown) => String(v ?? "").replace(/\D/g, "").replace(/^0+/, "");
const llano = (v: unknown) => String(v ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/seguros|generales|de vida|del|de|s\.?a\.?/g, "").replace(/[^a-z0-9]/g, "");
const cerca = (a: unknown, b: unknown) => { const x = Number(a) || 0, y = Number(b) || 0; return Math.abs(x - y) <= Math.max(5, 0.01 * Math.max(x, y)); };

async function leer(claude: Anthropic, modelo: string, nombre: string, texto: string) {
  const r = await claude.messages.create({ model: modelo, max_tokens: 8000, system: INSTRUCCION, output_config: { effort: "low", format: { type: "json_schema", schema: ESQUEMA } }, messages: [{ role: "user", content: mensaje(nombre, texto) }] } as any);
  const t = r.content.find((b: any) => b.type === "text") as any;
  let d = null; if (r.stop_reason === "end_turn") try { d = JSON.parse(t?.text ?? "null"); } catch { /* respuesta que no cumple el esquema: se cuenta como fallida */ }
  return { d, entra: r.usage.input_tokens, sale: r.usage.output_tokens, fin: r.stop_reason };
}

Deno.serve(async (req) => {
  const res = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });
  const token = await conf("tareas_token");
  if (!token || req.headers.get("x-tarea") !== token) return res({ error: "Sin acceso" }, 403);
  const b = await req.json().catch(() => ({}));
  try {
    if (b.accion === "probar") {
      const modelo = PRECIO[b.modelo] ? b.modelo : "claude-haiku-5-5", n = Math.min(Number(b.n) || 30, 80), salto = Number(b.salto) || 0, p = PRECIO[modelo];
      const { data, error } = await db.from("caratula").select("id,nombre,texto,datos").eq("estado", "poliza").not("texto", "is", null).order("hash").range(salto, salto + n * 2);
      if (error) throw error;
      const xs = (data ?? []).filter((x) => x.texto.length >= 800 && x.datos?.numero).slice(0, n), claude = new Anthropic({ timeout: 90_000, maxRetries: 1 });
      const sal: any[] = []; let i = 0;
      await Promise.all(Array.from({ length: 6 }, async () => { while (i < xs.length) { const x = xs[i++]; try { sal.push({ x, ...(await leer(claude, modelo, x.nombre ?? "", x.texto)) }); } catch (e) { sal.push({ x, d: null, entra: 0, sale: 0, fin: String((e as Error).message ?? e).slice(0, 80) }); } } }));
      const CAMPOS: Record<string, (v: any, d: any) => [unknown, unknown, boolean] | null> = {
        aseguradora: (v, d) => v.aseguradora ? [v.aseguradora, d.aseguradora, llano(v.aseguradora) === llano(d.aseguradora) || llano(d.aseguradora).includes(llano(v.aseguradora)) || llano(v.aseguradora).includes(llano(d.aseguradora) || "~")] : null,
        ramo: (v, d) => v.ramo ? [v.ramo, d.ramo, v.ramo === d.ramo] : null,
        numero: (v, d) => v.numero ? [v.numero, d.numero, dig(v.numero) === dig(d.numero)] : null,
        documento: (v, d) => dig(v.documento) ? [v.documento, d.tomador_documento, dig(v.documento) === dig(d.tomador_documento) || dig(v.documento) === dig(d.asegurado_documento) || dig(v.documento).slice(0, -1) === dig(d.tomador_documento)] : null,
        vigencia_desde: (v, d) => v.vigencia_desde ? [v.vigencia_desde, d.vigencia_desde, String(v.vigencia_desde).slice(0, 10) === d.vigencia_desde || (v.fecha_aprox && !d.vigencia_desde)] : null,
        vigencia_hasta: (v, d) => v.vigencia_hasta ? [v.vigencia_hasta, d.vigencia_hasta, String(v.vigencia_hasta).slice(0, 10) === d.vigencia_hasta] : null,
        prima_neta: (v, d) => Number(v.prima_neta) > 0 ? [v.prima_neta, d.prima_neta, cerca(v.prima_neta, d.prima_neta)] : null,
        prima_total: (v, d) => Number(v.prima_total) > 0 ? [v.prima_total, d.prima_total, cerca(v.prima_total, d.prima_total)] : null,
      };
      const acuerdo: Record<string, [number, number]> = {}, fallas: unknown[] = []; let buenos = 0, entra = 0, sale = 0;
      for (const s of sal) { entra += s.entra; sale += s.sale; if (!s.d) continue; buenos++;
        for (const [k, f] of Object.entries(CAMPOS)) { const c = f(s.x.datos, s.d); if (!c) continue; (acuerdo[k] ??= [0, 0])[1]++; if (c[2]) acuerdo[k][0]++; else if (fallas.length < 14) fallas.push({ archivo: String(s.x.nombre ?? "").slice(0, 40), campo: k, antes: c[0], ahora: c[1] }); } }
      const usd = (entra * p.entra + sale * p.sale) / 1e6;
      return res({ modelo, docs: sal.length, leidos: buenos, sin_respuesta: sal.filter((s) => !s.d).map((s) => s.fin), entra_prom: Math.round(entra / sal.length), sale_prom: Math.round(sale / sal.length), usd_total: +usd.toFixed(4), usd_doc: +(usd / sal.length).toFixed(5), usd_doc_lote: +(usd / sal.length / 2).toFixed(5), acuerdo, fallas,
        extra: { con_asegurados: sal.filter((s) => s.d?.asegurados?.length).length, con_oneroso: sal.filter((s) => s.d?.beneficiario_oneroso).length, del_periodo: sal.filter((s) => s.d?.prima_del_periodo).length, con_dudas: sal.filter((s) => s.d?.dudas?.length).length, clases: sal.reduce((a: any, s) => (s.d && (a[s.d.clase] = (a[s.d.clase] ?? 0) + 1), a), {}) } });
    }
    return res({ error: "Acción desconocida" }, 400);
  } catch (e) { console.error("lectura", e); return res({ error: String((e as any)?.message ?? e).slice(0, 300) }, 500); }
});
