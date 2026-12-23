// Agente diario: reglas para clasificar un correo y armar el correo de la mañana. Sin IA y sin red: se prueba con tools/prueba-agente.mjs.
export type Correo = { de: string; asunto: string; vista?: string; texto?: string; enviado?: boolean };
export type Clase = { tipo: "ruido" | "informativo" | "enviado" | "oferta" | "siniestro" | "retiro" | "cobro" | "renovacion" | "cliente" | "compania" | "interno"; urgente: boolean; siniestro: string | null; siniestro_estado: string | null };

export const COMPANIAS: Record<string, string> = { "sura.com": "SURA", "suramericana": "SURA", "allianz": "Allianz", "axacolpatria": "AXA Colpatria", "mapfre": "Mapfre", "hdiseguros": "HDI", "segurosmundial": "Mundial", "segurosdelestado": "Seguros del Estado",
  "sbseguros": "SBS", "bolivar": "Bolívar", "zurich": "Zurich", "qualitas": "Qualitas", "solidaria": "Solidaria", "previsora": "Previsora", "colmena": "Colmena", "chubb": "Chubb", "equidad": "Equidad", "fideseguros": "Fideseguros" };
export const compania = (de: string) => { const d = de.toLowerCase().split("@")[1] ?? ""; return Object.entries(COMPANIAS).find(([k]) => d.includes(k))?.[1] ?? null; };
const RUIDO_DE = /planner\.office365|teams\.mail|sharepointonline|microsoft|woztell|notificacionesbancolombia|correobancolombia|interactivebrokers|cloudbeds|mallplaza|clara\.com|skandia|agentemotor|comunicaciones\.sura|experiencia|mailchimp|newsletter|postmaster|mailer-daemon|corp\./i;
const RUIDO_ASUNTO = /^(no se puede entregar|cancelado:|canceled:|aceptado:|accepted:|recall:|undeliverable|respuesta autom|automatic reply|recuperar:|alerta crm vera|alertas y notificaciones)|se le ha asignado una tarea|se te ha mencionado|tareas (retrasadas|que vencen)|feliz navidad|deseo para ti|horario especial|calificaci[oó]n del servicio|es tu c[oó]digo|verification code|sign-on|grabaci[oó]n de reuniones|marat[oó]n|login notice|tu d[ií]a en vera/i;
const INFORMA = /notificaci[oó]n emisi[oó]n|estado expedido|te damos la bienvenida|ya est[aá] renovad|car[aá]tula|recibo de cobro|ya puedes realizar el pago|plan de incentivos|cronograma|cotizador actualizado|actualizaci[oó]n tarifas|consolidado extracto|link de pago|solicitud quedo registrada|^(rv: ?)?\d{9};/i;

export const base = (a: string) => /ELIGI[ÓO] OFERTA/.test(a ?? "") && /placa ([A-Z0-9]{5,6})/i.test(a) ? `oferta ${a.match(/placa ([A-Z0-9]{5,6})/i)![1].toLowerCase()}` : (a ?? "").replace(/^\s*((re|rv|fw|fwd|r|enc)\s*:\s*|\[[^\]]{1,20}\]\s*)+/i, "").replace(/\s+/g, " ").trim().toLowerCase().slice(0, 160);
export const limpio = (h: string) => (h ?? "").replace(/<(style|head|script)[\s\S]*?<\/\1>/gi, " ").replace(/<br\s*\/?>|<\/p>|<\/div>/gi, "\n").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/[ \t\r]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();
// Solo lo que escribió la persona: sin firma de Vera ni el hilo citado (en un reenvío el hilo sí se conserva: es el contenido).
export const propio = (t: string) => t.split(/\n\s*(?:De|From):\s.+|\n\s*El .{6,60} escribi[oó]:|\nNota de confidencialidad|\nC\. ?\+57/i)[0].trim();

// Números que pueden ser póliza o documento: sin ceros a la izquierda; fuera los de Vera, SURA y los celulares.
const FUERA = new Set(["901039892", "9010398920", "890903407", "890903790", "891700037", "3156705627"]);
export const numeros = (t: string) => [...new Set([...(t ?? "").replace(/(\d)\.(?=\d{3}\b)/g, "$1").matchAll(/(?<![\d$])\d{6,13}(?!\d)/g)].map((m) => m[0].replace(/^0+/, "")).filter((n) => n.length >= 6 && !FUERA.has(n) && !/^3\d{9}$/.test(n)))].slice(0, 25);

// Solo si el texto habla de un único siniestro: con varios no se sabe cuál es.
export function numeroSiniestro(t: string) {
  const xs = new Set([...t.matchAll(/(?:siniestros?|stros?|reclamaci[oó]n|expediente|cifras)\W{0,4}(?:n[uú]mero|nro|no|n)?\W{0,5}([A-Z]{0,3}\d{7,15})\b/gi), ...t.matchAll(/\b(9260\d{9})\b/g)].map((m) => m[1].toUpperCase()));
  return xs.size === 1 ? [...xs][0] : null;
}
export function clasificar(c: Correo): Clase {
  const a = c.asunto ?? "", de = (c.de ?? "").toLowerCase(), interno = /@veraseguros\.com$/.test(de), reenvio = /^\s*(urgente )?(rv|fw|fwd)\s*:/i.test(a), nada = { urgente: false, siniestro: null, siniestro_estado: null };
  if (c.enviado) return { tipo: "enviado", ...nada };
  const urgente = /urgente|prioridad|hoy mismo|a la mayor brevedad|cx \d{1,2}\/\d{1,2}/i.test(a);
  if (/^(felipec|cotizaciones)@/.test(de)) return { tipo: /ELIGI[ÓO] OFERTA/.test(a) ? "oferta" : "ruido", ...nada };
  if (RUIDO_ASUNTO.test(a) || RUIDO_DE.test(de)) return { tipo: "ruido", ...nada };
  const num = numeroSiniestro(a) ?? (/siniestro|reclamaci|indemniza/i.test(a) ? numeroSiniestro(c.texto ?? "") : null);
  if (num || /\bsiniestro|reclamaci[oó]n\b|indemnizaci|reembolso|objeci[oó]n/i.test(a) && !/no siniestr|siniestralidad/i.test(a)) {
    const propia = interno && !reenvio; // lo escribió el equipo: prueba de gestión, no un pendiente
    const e = /autorizad[oa] el pago|pago autorizado|aprobad/i.test(a) ? "aprobado" : /objeci|objetad|negad/i.test(a) ? "objetado" : /ajustador|cifras/i.test(a) ? "ajuste" : "compania";
    return { tipo: propia || /reembolso.*aprobado/i.test(a) ? "informativo" : "siniestro", urgente, siniestro: num, siniestro_estado: num ? e : null };
  }
  // Entre compañeros solo es tarea lo que se reenvía o se pide en el asunto; lo demás es copia de algo que ya se está gestionando.
  if (interno && !reenvio) return { tipo: /^\s*(gestionar|apoyo|urgente)/i.test(a) ? "interno" : "informativo", ...nada, urgente };
  if (INFORMA.test(a) || /notificaci[oó]n proceso/i.test(a)) return { tipo: "informativo", ...nada };
  if (/\bretiro\b|cancelaci[oó]n|cancelar|revocaci[oó]n|no (voy|vamos) a renovar/i.test(a)) return { tipo: "retiro", ...nada, urgente: true };
  if (/pago pendiente|en mora|relaci[oó]n (de )?cobro|financiaci|refinanciaci|cartera/i.test(a)) return { tipo: "cobro", ...nada, urgente };
  if (/renovaci[oó]n|condiciones|t[eé]rminos/i.test(a)) return { tipo: "renovacion", ...nada, urgente };
  if (interno) return { tipo: "interno", ...nada, urgente };
  return { tipo: compania(de) ? "compania" : "cliente", ...nada, urgente };
}

// ——— Correo de la mañana ———
export type Item = { titulo: string; motivo: string; resumen?: string | null; puntos: number; vence?: string | null; cliente?: string | null; persona_id?: string | null; enlace?: string | null; tipo: string; nueva?: boolean; lista?: boolean; parcial?: boolean; nota?: string | null; espera?: string | null };
const ESPERA: Record<string, string> = { cliente: "al cliente", compania: "a la compañía", companero: "a un compañero" };
const esc = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
export const repartir = (xs: Item[]) => {
  const o = [...xs].sort((a, b) => b.puntos - a.puntos), primero = o.filter((x) => x.puntos >= 65).slice(0, 5), resto = o.filter((x) => !primero.includes(x));
  return { primero, hoy: resto.filter((x) => x.puntos >= 50), despues: resto.filter((x) => x.puntos < 50) };
};
export function correoDia(d: { nombre: string; fecha: string; items: Item[]; notas: string[]; informativos: number; desde?: string; prueba?: boolean }) {
  const curso = d.items.filter((x) => x.parcial), { primero, hoy: h, despues: q } = repartir(d.items.filter((x) => !x.parcial)), desde = d.desde ?? "ayer", resto = [...h, ...q], nuevos = resto.filter((x) => x.nueva), hoy = h.filter((x) => !x.nueva), despues = q.filter((x) => !x.nueva), van = d.items.filter((x) => x.nueva).length, CRM = "https://veraseguros.com/crm/";
  const fila = (x: Item, n?: number) => `<tr>${n ? `<td style="vertical-align:top;width:34px;padding:12px 0"><span style="display:inline-block;width:24px;height:24px;line-height:24px;border-radius:12px;background:#1d2433;color:#fff;text-align:center;font-weight:600;font-size:13px">${n}</span></td>` : ""}
    <td style="padding:${n ? 12 : 8}px 0;border-bottom:1px solid #eceef2"><b style="font-size:${n ? 15 : 14}px;font-weight:${n ? 600 : 500}">${esc(x.titulo)}</b><br>${x.resumen ? `<span style="font-size:14px;color:#3a4050">${esc(x.resumen)}</span><br>` : ""}<span style="color:#5b6170;font-size:13px">${esc((x.parcial ? [x.cliente, x.nota ? `Falta: ${x.nota}` : null, x.espera ? `espera ${ESPERA[x.espera]}` : null] : [x.nueva && n ? "Nuevo" : null, x.cliente, x.motivo, x.lista ? "Respuesta lista para aprobar en el CRM" : null]).filter(Boolean).join(" · "))}</span>${x.enlace ? ` <a href="${esc(x.enlace)}" style="font-size:13px;color:#0b57d0;white-space:nowrap">Ver correo</a>` : ""}</td></tr>`;
  const bloque = (t: string, xs: Item[], num = false, tope = 12) => xs.length ? `<h2 style="font-size:16px;margin:26px 0 4px">${t}${num ? "" : ` (${xs.length})`}</h2><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse">${xs.slice(0, tope).map((x, i) => fila(x, num ? i + 1 : undefined)).join("")}</table>${xs.length > tope ? `<p style="color:#5b6170;font-size:13px;margin:8px 0 0">Y ${xs.length - tope} más en el CRM.</p>` : ""}` : "";
  const asunto = `Tu día en Vera · ${d.fecha}: ${primero.length ? `${primero.length} ${primero.length === 1 ? "prioridad" : "prioridades"}` : "sin urgencias"}`;
  const html = `<!doctype html><html lang="es"><body style="margin:0;background:#f5f5f7;padding:24px 12px"><div style="font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;max-width:620px;margin:0 auto;background:#fff;border:1px solid #e2e3e8;border-radius:22px;padding:28px;color:#1d2433;font-size:15px;line-height:1.45">
  <img src="https://veraseguros.com/assets/logo-vera-wordmark.png" alt="Vera Seguros" width="110" style="display:block;margin:0 0 18px">
  ${d.prueba ? '<p style="background:#fff4d6;border-radius:10px;padding:8px 12px;font-size:13px;margin:0 0 16px">Vista de prueba: este correo no se ha enviado a nadie.</p>' : ""}
  <h1 style="font-size:22px;margin:0 0 4px">Buenos días, ${esc(d.nombre)}</h1><p style="margin:0;color:#5b6170">${esc(d.fecha)}. ${d.items.length ? `Tienes ${d.items.length} ${d.items.length === 1 ? "pendiente" : "pendientes"}, ya en orden de importancia.${curso.length ? ` ${curso.length} ${curso.length === 1 ? "está" : "están"} en curso.` : ""}${van ? ` ${van} ${van === 1 ? "llegó" : "llegaron"} desde ${desde} a las 4:30 p. m.` : ""}` : "No tienes pendientes."}</p>
  ${bloque("Primero esto", primero, true)}${bloque(`Llegó desde ${desde} a las 4:30 p. m.`, nuevos, false, 20)}${bloque("También para hoy", hoy)}${bloque("En curso", curso, false, 10)}${bloque("Puede esperar", despues, false, 5)}
  ${d.notas.length ? `<h2 style="font-size:16px;margin:26px 0 4px">Para que lo sepas</h2><ul style="margin:6px 0;padding-left:18px;color:#3a4050;font-size:14px">${d.notas.map((n) => `<li style="margin:4px 0">${esc(n)}</li>`).join("")}</ul>` : ""}
  ${d.informativos ? `<p style="color:#5b6170;font-size:13px;margin:18px 0 0">${d.informativos} ${d.informativos === 1 ? "correo informativo que no pide" : "correos informativos que no piden"} nada de ti desde ${esc(desde)} a las 4:30 p. m.</p>` : ""}
  <p style="margin:26px 0 0"><a href="${CRM}#agenda" style="background:#1d2433;color:#fff;padding:12px 22px;border-radius:980px;text-decoration:none;font-weight:600;display:inline-block">Abrir mis tareas en el CRM</a></p>
  <p style="font-size:12px;color:#646a78;margin:22px 0 0;border-top:1px solid #e2e3e8;padding-top:12px">Lo arma el agente de Vera con el correo y el CRM. Si algo quedó mal asignado, cámbialo en Tareas.</p></div></body></html>`;
  return { asunto, html };
}
// Festivos de Colombia de cualquier año: fijos, los que la Ley Emiliani pasa al lunes y los que dependen de la Pascua.
const mas = (f: string, n: number) => new Date(Date.parse(f + "T12:00:00Z") + n * 864e5).toISOString().slice(0, 10), semana = (f: string) => new Date(f + "T12:00:00Z").getUTCDay();
export function festivos(a: number) {
  const g = a % 19, c = Math.floor(a / 100), h = (c - Math.floor(c / 4) - Math.floor((8 * c + 13) / 25) + 19 * g + 15) % 30, i = h - Math.floor(h / 28) * (1 - Math.floor(29 / (h + 1)) * Math.floor((21 - g) / 11)),
    l = i - ((a + Math.floor(a / 4) + i + 2 - c + Math.floor(c / 4)) % 7), mes = 3 + Math.floor((l + 40) / 44), pascua = `${a}-0${mes}-${String(l + 28 - 31 * Math.floor(mes / 4)).padStart(2, "0")}`;
  const lunes = (f: string) => mas(f, (8 - semana(f)) % 7);
  return new Set([...["01-01", "05-01", "07-20", "08-07", "12-08", "12-25"].map((d) => `${a}-${d}`), ...["01-06", "03-19", "06-29", "08-15", "10-12", "11-01", "11-11"].map((d) => lunes(`${a}-${d}`)), ...[-3, -2, 43, 64, 71].map((n) => mas(pascua, n))]);
}
export const habil = (f: string) => semana(f) !== 0 && semana(f) !== 6 && !festivos(+f.slice(0, 4)).has(f);
// Jornada del equipo: 7:30 a. m. a 4:30 p. m. Lo que llega después, el fin de semana o en festivo, es del siguiente día hábil.
export function corte(fecha: string) {
  let f = mas(fecha, -1); while (!habil(f)) f = mas(f, -1);
  return { desde: new Date(f + "T16:30:00-05:00"), texto: f === mas(fecha, -1) ? "ayer" : `el ${["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"][semana(f)]}` };
}
export function paraCuando(ahora: Date) {
  const b = new Date(ahora.getTime() - 5 * 36e5); let f = b.toISOString().slice(0, 10); if (b.toISOString().slice(11, 16) >= "16:30") f = mas(f, 1);
  while (!habil(f)) f = mas(f, 1); return f;
}

// ——— Respuestas ———
export const hueco = (t: string) => /\[[^\]\n]{2,80}\]/.test(t);
export function destinos(v: unknown): string[] | null {
  const xs = String(v ?? "").toLowerCase().split(/[;,]/).map((x) => x.trim()).filter(Boolean);
  return xs.length && xs.length <= 5 && xs.every((x) => /^[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(x)) ? xs : null;
}
export const enHtml = (cuerpo: string, firma: string) => `<div style="font-family:Aptos,Calibri,Arial,sans-serif;font-size:11pt">${esc(`${cuerpo.trim()}\n\n${firma}\nVera Seguros`).replace(/\r?\n/g, "<br>")}</div>`;
