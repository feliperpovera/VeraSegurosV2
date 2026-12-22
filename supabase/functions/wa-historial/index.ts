// Trae las conversaciones de WhatsApp de Woztell a wa_mensaje: cliente, bot y asesor (con el agente que escribió).
// Solo la llama el cron con la cabecera x-tarea. Avanza desde config_interna.wa_historial_desde; si se atrasa, se pone al día sola en las siguientes corridas.
// Secreto: WOZTELL_LECTURA (permisos conversation:read, member:getConversation, member:getDetails; no puede enviar ni cambiar nada).
import { createClient } from "jsr:@supabase/supabase-js@2";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const PAGINAS = 70, DIA = 864e5; // Woztell permite 60 consultas por minuto y responde 504 si se le pide un rango largo: se va día por día
const Q = `query($c:String,$f:Long,$t:Long,$a:String){apiViewer{conversationHistory(first:100,channelId:$c,from:$f,to:$t,after:$a){pageInfo{hasNextPage endCursor} edges{node{_id createdAt readAt failedAt from messageEvent member{externalId}}}}}}`;

export function fila(n: any) {
  const e = n.messageEvent ?? {}, esAsesor = e.type === "INBOX_AGENT_MESSAGE", m = esAsesor ? e.data ?? {} : e, d = m.data ?? {};
  const tel = String(n.member?.externalId ?? "").match(/^57(3\d{9})$/)?.[1];
  if (!tel || (!esAsesor && !["MEMBER", "BOT", "ADMIN"].includes(n.from)) || !m.type) return null; // otros países y movimientos de carpeta no se guardan
  let texto = d.text ?? d.body?.text ?? d.title ?? d.fileName ?? d.filename ?? "";
  if (m.type === "TEMPLATE") {
    const p = (d.components ?? []).find((c: any) => c.type === "body")?.parameters ?? [];
    texto = String((d.content ?? []).find((c: any) => c.type === "BODY")?.text ?? d.elementName ?? "").replace(/\{\{\s*(\d+)\s*\}\}/g, (_: string, i: string) => p[+i - 1]?.text ?? "");
    if (/codigo|otp|verif/i.test(d.elementName ?? "")) texto = "(código de verificación)"; // los códigos no se guardan
  }
  return { id: String(m.messageId ?? n._id), tel, de: esAsesor || n.from === "ADMIN" ? "asesor" : n.from === "BOT" ? "bot" : "cliente", agente: esAsesor ? e.metadata?.agent?.user ?? null : null,
    tipo: m.type, plantilla: d.elementName ?? null, idioma: d.languageCode ?? null, texto: String(texto).slice(0, 1500) || null, creado: new Date(Number(n.createdAt)).toISOString(),
    leido: n.readAt ? new Date(Number(n.readAt)).toISOString() : null, fallo: !!n.failedAt };
}

Deno.serve(async (req) => {
  const res = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });
  const cfg = Object.fromEntries(((await db.from("config_interna").select("k,v").in("k", ["tareas_token", "wa_historial_desde", "wa_historial_paso", "wa_hueco_desde", "wa_hueco_paso", "wa_hueco_hasta"])).data ?? []).map((x) => [x.k, x.v]));
  if (!cfg.tareas_token || req.headers.get("x-tarea") !== cfg.tareas_token) return res({ error: "no" }, 403);
  // { "hueco": true }: rellena un tramo viejo (wa_hueco_desde → wa_hueco_hasta) sin frenar lo reciente
  const k = (await req.json().catch(() => ({}))).hueco ? "wa_hueco" : "wa_historial";
  if (k === "wa_hueco" && !(cfg.wa_hueco_desde < cfg.wa_hueco_hasta)) return res({ ok: true, hueco: "completo" });
  const token = (Deno.env.get("WOZTELL_LECTURA") ?? "").trim();
  if (!token) return res({ error: "Falta WOZTELL_LECTURA" }, 500);
  const c = Deno.env.get("WOZTELL_CANAL") ?? "68fa428f24db78a9c72f8dcc", inicio = Date.now(), ahora = k === "wa_hueco" ? Date.parse(cfg.wa_hueco_hasta) : inicio, marca = Date.parse(cfg[k + "_desde"]);
  const f = marca - (ahora - marca < 36e5 ? 5 * 6e4 : 0); // al día repasa 5 minutos; atrasado no, porque un envío masivo llena la corrida solo con el repaso
  let a: string | null = null, total = 0, ini = f, ultimo = f, falla = "", paso = Number(cfg[k + "_paso"]) || DIA / 4, vistos = 0, lentos = 0; const tipos: Record<string, number> = {}; // paso: tramo que Woztell alcanza a responder, se recuerda entre corridas
  for (let i = 0; i < (k === "wa_hueco" ? 40 : PAGINAS) && ini < ahora && Date.now() - inicio < 8e4; i++) {
    const t = Math.min(ini + paso, ahora);
    const r = await fetch("https://open.api.woztell.com/v3", { signal: AbortSignal.timeout(2e4), method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ query: Q, variables: { c, f: ini, t, a } }) }).catch(() => new Response("", { status: 504 }));
    const j = await r.json().catch(() => ({})), h = j.data?.apiViewer?.conversationHistory;
    if (!h) { falla = `Woztell ${r.status}: ${String(j.errors?.[0]?.message ?? "sin respuesta").slice(0, 200)}`;
      if (r.status < 500 || paso <= 1e4) break;
      lentos++; paso = Math.max(1e4, Math.round(paso / 4)); a = null; ini = Math.max(ini, ultimo); continue; } // 504: el tramo es muy pesado para Woztell, se pide uno más corto
    falla = "";
    const nodos = h.edges.map((e: any) => e.node), filas = nodos.map(fila).filter(Boolean) as NonNullable<ReturnType<typeof fila>>[];
    // Lo que escribe un asesor llega dos veces (como agente y como bot) con el mismo id: gana el agente.
    const deAsesor = new Map(filas.filter((x) => x.de === "asesor").map((x) => [x.id, x]));
    const otros = new Map(filas.filter((x) => x.de !== "asesor" && !deAsesor.has(x.id)).map((x) => [x.id, x]));
    for (const [lote, op] of [[[...otros.values()], { ignoreDuplicates: true }], [[...deAsesor.values()], {}]] as const) {
      if (!lote.length) continue;
      const { error } = await db.from("wa_mensaje").upsert(lote, { onConflict: "id", ...op });
      if (error) return res({ error: error.message }, 500);
    }
    // Catálogo de plantillas aprobadas, para las automatizaciones del CRM. "simple" = texto y botones de respuesta rápida: se puede enviar sin adjuntos ni enlaces variables.
    const pls = new Map();
    for (const n of nodos) { const e = n.messageEvent ?? {}, m = e.type === "INBOX_AGENT_MESSAGE" ? e.data ?? {} : e, d = m.data ?? {}, cuerpo = (d.content ?? []).find((c: any) => c.type === "BODY")?.text;
      if (m.type !== "TEMPLATE" || !d.elementName || !cuerpo || n.failedAt) continue;
      pls.set(d.elementName + d.languageCode, { nombre: d.elementName, idioma: d.languageCode ?? "es", cuerpo, variables: new Set(cuerpo.match(/\{\{\s*\w+\s*\}\}/g) ?? []).size, ultimo_uso: new Date(Number(n.createdAt)).toISOString(),
        estructura: { componentes: (d.components ?? []).map((c: any) => ({ type: c.type, sub: c.sub_type, params: (c.parameters ?? []).map((x: any) => x.type) })), contenido: (d.content ?? []).map((c: any) => ({ type: c.type, format: c.format, botones: (c.buttons ?? []).map((x: any) => x.type) })) },
        simple: !/codigo|otp|verif/i.test(d.elementName) && (d.components ?? []).every((c: any) => c.type === "body" || c.sub_type === "quick_reply") && (d.content ?? []).every((c: any) => c.type !== "HEADER" || !c.format || c.format === "TEXT") }); }
    if (pls.size) await db.from("wa_plantilla").upsert([...pls.values()], { onConflict: "nombre,idioma" });
    for (const n of nodos) if (!fila(n)) { const x = `${n.from}/${n.messageEvent?.type}/${/^57/.test(n.member?.externalId ?? "") ? "CO" : String(n.member?.externalId ?? "").slice(0, 3)}`; tipos[x] = (tipos[x] ?? 0) + 1; }
    vistos += nodos.length; total += filas.length; if (nodos.length) ultimo = Math.max(ultimo, ...nodos.map((n: any) => Number(n.createdAt)));
    if (h.pageInfo?.hasNextPage) a = h.pageInfo.endCursor; else { a = null; ini = t; ultimo = Math.max(ultimo, t); paso = Math.min(Math.round(paso * 1.6), DIA); }
  }
  if (ultimo > f) await db.from("config_interna").update({ v: new Date(ultimo).toISOString() }).eq("k", k + "_desde");
  await db.from("config_interna").upsert({ k: k + "_paso", v: String(paso) });
  return res({ ok: !falla, historial: total, vistos, lentos, descartados: tipos, paso_min: Math.round(paso / 6e4), hasta: new Date(ultimo).toISOString(), al_dia: ini >= ahora, ...(falla ? { error: falla } : {}) }, falla && ultimo === f ? 502 : 200);
});
