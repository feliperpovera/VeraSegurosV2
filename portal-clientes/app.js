"use strict";

const $ = (id) => document.getElementById(id);
const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const MESES_LARGOS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const ICONO_DOC = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h6"/></svg>';
const ICONO_BAJAR = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11m0 0-4-4m4 4 4-4M5 20h14"/></svg>';
const ICONO_FUERA = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 5h5v5M19 5l-8 8M11 6H6a1 1 0 0 0-1 1v11a1 1 0 0 0 1 1h11a1 1 0 0 0 1-1v-5"/></svg>';
const TIPOS_VALOR = {
  ultimo_cobro: "Valor de tu último cobro", prima_sin_iva: "Prima sin IVA", cuota_caratula: "Cuota según tu carátula",
  total_caratula: "Valor anual según tu carátula", anual_caratula: "Valor total anual según tu carátula",
};

let sesion = null;
let datos = null;
let temporizador = null;
let sondeo = null;
let sondeos = 0;
let config = { minutos_sesion: 15, whatsapp: "573156705627", correo: "" };

/* ---------- utilidades ---------- */
function h(etiqueta, atributos, ...hijos) {
  const el = document.createElement(etiqueta);
  for (const [k, v] of Object.entries(atributos || {})) {
    if (v === false || v == null) continue;
    if (k === "class") el.className = v;
    else if (k === "html") el.innerHTML = v; // sólo íconos fijos definidos arriba
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const hijo of hijos.flat(Infinity)) {
    if (hijo == null || hijo === false) continue;
    el.append(hijo.nodeType ? hijo : document.createTextNode(String(hijo)));
  }
  return el;
}

const fecha = (iso) => { const [a, m, d] = iso.split("-").map(Number); return new Date(a, m - 1, d); };
const fechaLarga = (iso) => { if (!iso) return "—"; const f = fecha(iso); return `${f.getDate()} de ${MESES_LARGOS[f.getMonth()]} de ${f.getFullYear()}`; };
const fechaCorta = (iso) => { if (!iso) return "—"; const f = fecha(iso); return `${f.getDate()} ${MESES[f.getMonth()]} ${f.getFullYear()}`; };
const mesAnio = (iso) => { const f = fecha(iso); const m = MESES_LARGOS[f.getMonth()]; return `${m[0].toUpperCase()}${m.slice(1)} ${f.getFullYear()}`; };
const dias = (iso, hoy) => Math.round((fecha(iso) - fecha(hoy)) / 86400000);
const pesos = (n) => new Intl.NumberFormat("es-CO", { style: "currency", currency: "COP", maximumFractionDigits: 0 }).format(n);
const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

function cajaFecha(iso) {
  const f = fecha(iso);
  return h("div", { class: "fecha-caja" }, h("span", { class: "dia" }, f.getDate()), h("span", { class: "mes" }, `${MESES[f.getMonth()]} ${String(f.getFullYear()).slice(2)}`));
}

function chipPlazo(d) {
  if (d < 0) return h("span", { class: "chip rojo" }, `Vencido hace ${plural(-d, "día", "días")}`);
  if (d === 0) return h("span", { class: "chip ambar" }, "Vence hoy");
  if (d <= 7) return h("span", { class: "chip ambar" }, `En ${plural(d, "día", "días")}`);
  return h("span", { class: "chip gris" }, `En ${plural(d, "día", "días")}`);
}

function logoAseg(a, tam) {
  const clase = `aseg${tam ? ` ${tam}` : ""}`;
  if (a && a.logo) return h("span", { class: clase }, h("img", { src: a.logo, alt: a.nombre, loading: "lazy" }));
  return h("span", { class: `${clase} texto` }, (a && a.nombre) || "Seguro");
}

const chipEstado = (p) => h("span", { class: `chip ${p.vigente ? "verde" : "gris"}` }, p.vigente ? "Vigente" : "No vigente");

function botonPagar(p, chico) {
  if (!p.aseguradora || !p.aseguradora.pago) return null;
  return h("a", { class: `boton pagar${chico ? " chico" : ""}`, href: p.aseguradora.pago, target: "_blank", rel: "noopener noreferrer", html: ICONO_FUERA },
    h("span", {}, chico ? "Pagar" : `Pagar en ${p.aseguradora.nombre}`));
}

/* ---------- asistente ---------- */
// Chat con el asistente de Vera (función asistente): responde solo con los datos de este cliente. Aparece si la gerencia lo encendió,
// o como vista previa cuando quien abre el portal es el usuario maestro del CRM (su sesión del CRM vive en este mismo navegador).
const API_ASIS = "https://cwfvqusyvfdohjmgefli.supabase.co/functions/v1/asistente";
const ICONO_CHAT = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/><path d="M9 11h6M9 14h4"/></svg>';
const ICONO_X = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';
const PREGUNTAS = ["¿Cuándo vencen mis seguros?", "¿Qué coberturas tengo?", "¿Cómo pago mi seguro?"];
let charla = [], charlando = false;
async function asis(cuerpo) {
  let crm = ""; try { crm = JSON.parse(localStorage.getItem("sb-cwfvqusyvfdohjmgefli-auth-token") || "null")?.access_token || ""; } catch (e) { /* sin sesión del CRM: es un cliente */ }
  const r = await fetch(API_ASIS, { method: "POST", headers: { "Content-Type": "application/json", ...(crm ? { Authorization: `Bearer ${crm}` } : {}) }, body: JSON.stringify({ ...cuerpo, sesion }) });
  return { ok: r.ok, d: await r.json().catch(() => ({})) };
}
function pintarChat() {
  const log = $("chat-log"); if (!log) return;
  log.replaceChildren(...(charla.length
    ? [...charla.map((t) => h("div", { class: `chat-m ${t.de === "yo" ? "yo" : "el"}${t.error ? " mal" : ""}` }, t.texto)), charlando ? h("div", { class: "chat-m el", role: "status" }, "Buscando en tus seguros…") : null]
    : [h("div", { class: "chat-vacio" }, h("strong", {}, "¿En qué te ayudo?"), h("p", {}, "Pregúntame por tus seguros: fechas, coberturas, valores y pagos."),
        ...PREGUNTAS.map((q) => h("button", { type: "button", class: "boton secundario", onclick: () => preguntarChat(q) }, q)))]).filter(Boolean));
  log.scrollTop = log.scrollHeight;
  $("chat-enviar").disabled = charlando;
}
async function preguntarChat(texto) {
  texto = String(texto || "").trim(); if (!texto || charlando || !sesion) return;
  const historial = charla.filter((t) => !t.error).slice(-10).map(({ de, texto }) => ({ de, texto }));
  charla.push({ de: "yo", texto }); charlando = true; pintarChat();
  const { ok, d } = await asis({ accion: "cliente", pregunta: texto, historial }).catch(() => ({ ok: false, d: {} }));
  charlando = false;
  charla.push(ok && d.respuesta ? { de: "asistente", texto: d.respuesta.replace(/\*\*/g, "") } : { de: "asistente", texto: d.error || "No pude responder. Inténtalo de nuevo o escríbele a tu asesor.", error: true });
  pintarChat(); if ($("chat-texto")) $("chat-texto").focus();
}
function abrirChat(si) { $("chat").hidden = !si; $("chat-boton").hidden = si; if (si) { pintarChat(); $("chat-texto").focus(); } else $("chat-boton").focus(); }
function quitarChat() { for (const id of ["chat", "chat-boton"]) if ($(id)) $(id).remove(); charla = []; charlando = false; }
function montarChat() {
  quitarChat();
  asis({ accion: "cliente_estado" }).then(({ ok, d }) => {
    if (!ok || !d.activo || !sesion || $("chat")) return;
    const campo = h("textarea", { id: "chat-texto", rows: "1", maxlength: "1000", placeholder: "Escribe tu pregunta" });
    campo.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); forma.requestSubmit(); } });
    const forma = h("form", { class: "chat-forma", onsubmit: (e) => { e.preventDefault(); const v = campo.value; campo.value = ""; preguntarChat(v); } },
      h("label", { class: "sr", for: "chat-texto" }, "Tu pregunta"), campo, h("button", { class: "boton primario", id: "chat-enviar" }, "Enviar"));
    const panel = h("section", { class: "chat", id: "chat", role: "dialog", "aria-label": "Asistente de Vera Seguros", hidden: true, onkeydown: (e) => { if (e.key === "Escape") abrirChat(false); } },
      h("div", { class: "chat-cab" }, h("div", {}, h("strong", {}, "Asistente de Vera"), h("small", {}, d.prueba ? "Vista previa: tus clientes todavía no lo ven" : "Responde con los datos de tus seguros")),
        h("button", { type: "button", class: "chat-x", "aria-label": "Cerrar el asistente", onclick: () => abrirChat(false), html: ICONO_X })),
      h("div", { class: "chat-log", id: "chat-log", role: "log", "aria-live": "polite" }), forma,
      h("p", { class: "chat-nota" }, "Es un asistente con inteligencia artificial y puede equivocarse. Lo que vale es lo que dice tu póliza; si tienes dudas, confirma con tu asesor."));
    document.body.append(h("button", { type: "button", class: "chat-boton", id: "chat-boton", "aria-haspopup": "dialog", onclick: () => abrirChat(true), html: `${ICONO_CHAT}<span>Pregúntale a Vera</span>` }), panel);
  }).catch(() => {});
}

/* ---------- ingreso ---------- */
const API = "https://cwfvqusyvfdohjmgefli.supabase.co/functions/v1/portal";
async function api(cuerpo) {
  const r = await fetch(API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo) });
  return { ok: r.ok, estado: r.status, d: await r.json().catch(() => ({})) };
}
// Dos pasos: primero se pide el código al correo registrado; con el código se entra.
async function consultar(evento) {
  evento.preventDefault();
  const boton = $("boton-ingreso"), error = $("error-ingreso"), paso2 = !$("bloque-verificacion").hidden;
  const documento = $("documento").value.replace(/\D/g, "");
  error.hidden = true;
  if (documento.length < 5) { error.textContent = "Escribe tu número de documento completo."; error.hidden = false; return; }
  boton.disabled = true; boton.textContent = paso2 ? "Entrando…" : "Enviando…";
  try {
    if (!paso2) {
      const { ok, d } = await api({ accion: "codigo", documento });
      if (!ok) { error.textContent = d.error || "No pudimos enviar el código."; error.hidden = false; return; }
      $("aviso-codigo").textContent = d.mensaje;
      $("bloque-verificacion").hidden = false;
      $("verificacion").focus();
      return;
    }
    const { ok, d } = await api({ accion: "entrar", documento, codigo: $("verificacion").value.replace(/\D/g, "") });
    if (!ok) { error.textContent = d.error || "No pudimos completar la consulta."; error.hidden = false; return; }
    abrir(d.sesion, d);
  } catch (e) {
    error.textContent = "No pudimos conectarnos. Revisa tu conexión e inténtalo de nuevo.";
    error.hidden = false;
  } finally {
    boton.disabled = false; boton.textContent = $("bloque-verificacion").hidden ? "Enviar código" : "Entrar";
  }
}

function abrir(token, d) {
  sesion = token;
  datos = d;
  clearTimeout(temporizador);
  temporizador = setTimeout(() => salir("Tu sesión terminó por seguridad. Ingresa de nuevo."), (d.minutos_sesion || config.minutos_sesion) * 60000);
  $("vista-ingreso").hidden = true;
  $("vista-portal").hidden = false;
  if (location.hash && location.hash !== "#/") history.replaceState(null, "", "#/");
  pintar();
  montarChat();
}

function salir(mensaje) {
  if (sesion) api({ accion: "salir", sesion }).catch(() => {});
  sesion = null; datos = null; quitarChat();
  clearTimeout(temporizador); clearTimeout(sondeo);
  $("contenido").replaceChildren();
  $("vista-portal").hidden = true;
  $("vista-ingreso").hidden = false;
  $("form-ingreso").reset();
  $("bloque-verificacion").hidden = true;
  history.replaceState(null, "", location.pathname);
  const error = $("error-ingreso");
  error.hidden = !mensaje;
  if (mensaje) error.textContent = mensaje;
  $("documento").focus();
}

/* Mientras el servidor termina de leer las carátulas, se vuelve a consultar */
function programarSondeo(reiniciar) {
  clearTimeout(sondeo);
  if (reiniciar) sondeos = 0;
  if (!sesion || !datos || !datos.analizando || sondeos >= 40) return;
  sondeo = setTimeout(async () => {
    sondeos += 1;
    try {
      const r = await fetch("/api/datos", { headers: { "X-Sesion": sesion } });
      if (r.status === 401) { salir("Tu sesión terminó por seguridad. Ingresa de nuevo."); return; }
      if (r.ok) {
        const nuevo = await r.json();
        const cambio = nuevo.analizando !== datos.analizando;
        datos = nuevo;
        if (cambio) pintar(true);
      }
    } catch (e) { /* se reintenta en el siguiente ciclo */ }
    programarSondeo(false);
  }, 6000);
}

/* ---------- descargas ---------- */
async function descargar(doc, boton) {
  const original = boton.lastChild.textContent;
  boton.disabled = true; boton.lastChild.textContent = "Descargando…";
  try {
    const r = await fetch(`/api/documento/${doc.id}`, { headers: { "X-Sesion": sesion } });
    if (r.status === 401) { salir("Tu sesión terminó por seguridad. Ingresa de nuevo."); return; }
    if (!r.ok) throw new Error();
    const url = URL.createObjectURL(await r.blob());
    const a = h("a", { href: url, download: doc.nombre });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  } catch (e) {
    alert("No pudimos descargar el documento. Inténtalo de nuevo en un momento.");
  } finally {
    boton.disabled = false; boton.lastChild.textContent = original;
  }
}

function botonDescarga(doc, textoBoton, clase) {
  const boton = h("button", { type: "button", class: `boton ${clase || "secundario chico"}`, html: ICONO_BAJAR }, h("span", {}, textoBoton || "Descargar"));
  boton.addEventListener("click", () => descargar(doc, boton));
  return boton;
}

function filaCaratula(doc, conRamo) {
  const detalle = doc.nombre.replace(/\.pdf$/i, "").split("-")
    .filter((p) => !/^\d{4,8}$/.test(p) && !/^(car[aá]tula|nuevoseguro|renovaci[oó]n|modificaci[oó]n|endoso)$/i.test(p))
    .join(" · ").replace(/([a-záéíóúñ])([A-ZÁÉÍÓÚÑ])/g, "$1 $2");
  const titulo = [doc.operacion || "Carátula", doc.fecha && mesAnio(doc.fecha)].filter(Boolean).join(" · ");
  const sub = [conRamo && doc.ramo, doc.grupo, detalle].filter(Boolean).join(" · ");
  return h("div", { class: "fila" },
    h("div", { class: "icono", html: ICONO_DOC }),
    h("div", { class: "texto" },
      h("div", { class: "titulo" }, titulo, doc.vigente ? [" ", h("span", { class: "chip verde" }, "Vigente")] : null,
        doc.cancelada ? [" ", h("span", { class: "chip gris" }, "Cancelada")] : null),
      sub ? h("div", { class: "sub" }, sub) : null),
    botonDescarga(doc));
}

/* ---------- vista principal ---------- */
/* ---------- seguros por ramo: el mismo patrón de la ficha del CRM ---------- */
const RAMO_ICONO = { Autos: "auto", SOAT: "soat", Salud: "salud", Vida: "vida", Hogar: "hogar", Empresarial: "empresa", Cumplimiento: "cumplimiento", Arrendamiento: "arrendamiento", Viajes: "viaje", Transporte: "transporte", "Responsabilidad civil": "rc", Ciber: "cyber", Bicicletas: "moto", Maquinaria: "pyme", Manejo: "empresa" };
const iconoRamo = (ramo) => h("img", { src: `/assets/icons/${RAMO_ICONO[ramo] || "claridad"}.svg`, alt: "", loading: "lazy", class: "ramo-icono" });
const llano = (t) => String(t == null ? "" : t).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const listaCorta = (titulo, vs, max) => `${titulo}: ${vs.slice(0, max).join(", ")}${vs.length > max ? ` y ${vs.length - max} más` : ""}`;
// Asegurados de una póliza, sin repetir al mismo cliente cuando es el único.
function aseguradosDe(p) {
  // El nombre puede venir escrito distinto (guiones, S.A.S.): se compara solo por letras.
  const xs = p.asegurados || [], letras = (t) => llano(t).replace(/[^a-z0-9]/g, ""), yo = letras(datos && datos.cliente && datos.cliente.nombre);
  const soyYo = (a) => yo.length >= 8 && (letras(a.nombre).includes(yo) || yo.includes(letras(a.nombre)));
  return xs.length && xs.every(soyYo) ? [] : xs;
}

function tarjetaSeguro(p) {
  const quien = aseguradosDe(p);
  const filas = [
    ["Póliza", p.poliza],
    p.rol !== "Tomador" && ["Tu vínculo", p.rol],
    p.fin && [p.fin_estimado ? "Próxima renovación" : "Vigente hasta", fechaCorta(p.fin)],
    p.periodicidad && ["Forma de pago", p.periodicidad],
  ].filter(Boolean);
  return h("button", { type: "button", class: "seguro", "data-b": llano([p.ramo, p.compania, p.poliza, p.placa, p.producto, ...quien.map((a) => a.nombre)].filter(Boolean).join(" ")), onclick: () => { location.hash = `#/seguro/${p.id}`; } },
    h("div", { class: "seguro-cabeza" }, h("h3", { class: "ramo" }, iconoRamo(p.ramo), p.ramo), chipEstado(p)),
    h("div", { class: "seguro-cia" }, logoAseg(p.aseguradora, "chica"), p.producto && p.producto !== p.ramo ? h("p", { class: "producto" }, p.producto) : null),
    quien.length ? h("p", { class: "quien" }, listaCorta(quien.length === 1 ? "Asegurado" : `Asegurados (${quien.length})`, quien.map((a) => (a.parentesco ? `${a.nombre} · ${a.parentesco}` : a.nombre)), 4)) : null,
    h("dl", { class: "datos" }, filas.map(([k, v]) => [h("dt", {}, k), h("dd", {}, v)])),
    h("span", { class: "enlace" }, "Ver detalle y cómo reclamar"));
}

function filaPago(p, hoy) {
  const pp = p.proximo_pago;
  return h("div", { class: "pago" },
    cajaFecha(pp.fecha),
    h("div", {}, h("div", { class: "pago-titulo" }, p.ramo, " ", chipPlazo(dias(pp.fecha, hoy))),
      h("div", { class: "pago-sub" }, `Póliza ${p.poliza}${p.compania ? ` · ${p.compania}` : ""}${p.periodicidad ? ` · Pago ${p.periodicidad.toLowerCase()}` : ""}`)),
    h("div", { class: "pago-valor" },
      pp.valor ? h("div", { class: "monto" }, pesos(pp.valor)) : h("div", { class: "monto sin" }, "Valor por confirmar"),
      TIPOS_VALOR[pp.tipo_valor] ? h("div", { class: "tipo" }, TIPOS_VALOR[pp.tipo_valor]) : null),
    botonPagar(p, true));
}

/* ---------- vinculaciones: las 4 protecciones principales ---------- */
const VINCULOS = [["Salud", /salud/i, "tu salud y la de tu familia"], ["Vida", /vida/i, "el futuro de los tuyos"], ["Autos", /^auto/i, "tu carro o tu moto"], ["Hogar", /hogar/i, "tu casa y lo que hay en ella"]];
const CHULO = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>';
function tarjetaVinculaciones(vigentes) {
  const estado = VINCULOS.map(([nombre, patron, que]) => ({ nombre, que, tiene: vigentes.some((p) => patron.test(p.ramo)) }));
  const n = estado.filter((x) => x.tiene).length, largo = 2 * Math.PI * 52, falta = estado.filter((x) => !x.tiene);
  const anillo = `<svg viewBox="0 0 120 120" role="img" aria-label="${n} de 4 vinculaciones"><circle cx="60" cy="60" r="52" class="anillo-fondo"/><circle cx="60" cy="60" r="52" class="anillo-avance${n === 4 ? " completo" : ""}" stroke-dasharray="${(largo * n / 4).toFixed(1)} ${largo.toFixed(1)}" transform="rotate(-90 60 60)"/><text x="60" y="58" class="anillo-num">${n}/4</text><text x="60" y="78" class="anillo-sub">${n === 4 ? "completo" : "vinculaciones"}</text></svg>`;
  const pedir = (x) => `https://wa.me/${config.whatsapp}?text=${encodeURIComponent(`Hola, soy cliente de Vera Seguros y quiero cotizar un seguro de ${x.nombre.toLowerCase()}.`)}`;
  return h("section", { class: "seccion" }, h("h2", {}, "Tus vinculaciones"),
    h("p", { class: "bajada" }, n === 4 ? "Tienes las cuatro protecciones principales con nosotros. Tu familia y tu patrimonio están cubiertos."
      : `Tienes ${n} de las 4 protecciones principales. Te ${falta.length === 1 ? "falta" : "faltan"}: ${falta.map((x) => x.nombre.toLowerCase()).join(", ").replace(/, ([^,]*)$/, " y $1")}.`),
    h("div", { class: "panel vinculos" }, h("div", { class: "anillo", html: anillo }),
      h("ul", { class: "vinculos-lista" }, estado.map((x) => h("li", { class: x.tiene ? "si" : "no" },
        h("span", { class: "marca", html: x.tiene ? CHULO : "" }),
        h("div", {}, h("strong", {}, x.nombre), h("span", {}, x.tiene ? "Protegido con Vera Seguros" : `Aún no proteges ${x.que}`)),
        x.tiene ? null : h("a", { class: "boton pagar chico", href: pedir(x), target: "_blank", rel: "noopener noreferrer" }, "Cotizar"))))));
}

/* ---------- mis datos: el cliente actualiza su celular y su correo ---------- */
function tarjetaDatos() {
  const k = datos.contacto || {}, caja = h("div", { class: "panel misdatos" });
  const fila = (titulo, valor, campo) => {
    const zona = h("div", { class: "misdatos-form" }), msj = h("p", { class: "nota", role: "status" });
    const abrir = () => {
      const esCorreo = campo === "correo", [modo, auto, largo, ejemplo] = { correo: ["email", "email", "120", "tucorreo@ejemplo.com"], celular: ["numeric", "tel", "10", "3001234567"], direccion: ["text", "street-address", "120", "Calle 10 # 20-30, apto 401"], ciudad: ["text", "address-level2", "60", "Medellín"] }[campo];
      const entrada = h("input", { type: "text", inputmode: modo, autocomplete: auto, maxlength: largo, placeholder: ejemplo, "aria-label": `${titulo}: nuevo dato` });
      const codigo = h("input", { type: "text", inputmode: "numeric", autocomplete: "one-time-code", maxlength: "6", placeholder: "Código de 6 dígitos", "aria-label": "Código de confirmación", hidden: true });
      const boton = h("button", { type: "button", class: "boton primario chico" }, "Guardar");
      boton.onclick = async () => {
        boton.disabled = true; msj.className = "nota";
        try {
          const paso2 = esCorreo && !codigo.hidden;
          const r = await api(esCorreo ? { accion: paso2 ? "correo_confirmar" : "correo_codigo", sesion, correo: entrada.value, codigo: codigo.value.replace(/\D/g, "") } : campo === "celular" ? { accion: "celular", sesion, celular: entrada.value } : { accion: "dato", sesion, campo, valor: entrada.value });
          if (r.estado === 401 && !paso2) { salir("Tu sesión terminó por seguridad. Ingresa de nuevo."); return; }
          if (!r.ok) { msj.textContent = r.d.error || "No pudimos guardar el cambio."; msj.className = "error"; return; }
          if (esCorreo && !paso2) { codigo.hidden = false; entrada.readOnly = true; boton.textContent = "Confirmar"; msj.textContent = r.d.mensaje; codigo.focus(); return; }
          datos.contacto = r.d.contacto; pintar(true);
        } catch (e) { msj.textContent = "No pudimos conectarnos. Inténtalo de nuevo."; msj.className = "error"; }
        finally { boton.disabled = false; }
      };
      zona.replaceChildren(entrada, codigo, boton, h("button", { type: "button", class: "boton secundario chico", onclick: () => zona.replaceChildren() }, "Cancelar"), msj);
      entrada.focus();
    };
    return h("div", { class: "misdatos-fila" }, h("div", {}, h("span", { class: "misdatos-titulo" }, titulo), h("strong", {}, valor || "Sin registrar")),
      h("button", { type: "button", class: "boton secundario chico", onclick: abrir }, valor ? "Cambiar" : "Agregar"), zona);
  };
  caja.append(fila("Celular", k.celular, "celular"), fila("Correo", k.correo, "correo"), fila("Dirección", k.direccion, "direccion"), fila("Ciudad", k.ciudad, "ciudad"));
  return h("section", { class: "seccion" }, h("h2", {}, "Actualiza tus datos"),
    h("p", { class: "bajada" }, "Lo que cambies aquí queda de inmediato en Vera Seguros: ahí te avisamos de renovaciones y pagos, y a tu correo llega el código para entrar."), caja);
}

/* ---------- líneas de las compañías e instructivos de reclamación (datos en ayuda.js) ---------- */
const ICONO_TEL = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3h3l2 5-2.5 1.5a11 11 0 0 0 6 6L16 13l5 2v3a3 3 0 0 1-3 3A15 15 0 0 1 3 6a3 3 0 0 1 3-3z"/></svg>';
const marcar = (n) => `tel:${n.replace(/\D/g, "")}`;
const esSalud = (ramo) => /salud/i.test(ramo || "");
function lineasDe(clave, ramo) {
  const l = LINEAS[clave];
  if (/\barl\b/i.test(ramo || "")) return l && l.arl;   // la ARL no atiende en la línea de seguros
  return l && esSalud(ramo) && l.salud ? { ...l, ...l.salud } : l;
}
// Botón que marca la línea gratuita. El código corto va como texto: el iPhone no deja marcar enlaces con #.
function bloqueLineas(clave, ramo) {
  const l = lineasDe(clave, ramo);
  if (!l) return h("p", { class: "aviso sin-margen" }, "Aún no tenemos la línea de esta compañía. Escríbele a tu asesor y te comunicamos.");
  return h("div", { class: "lineas" },
    l.marca ? h("p", { class: "marca-corta" }, h("strong", {}, l.marca), h("span", {}, "Márcalo desde tu celular")) : null,
    h("a", { class: "boton primario", href: marcar(l.linea), html: ICONO_TEL }, h("span", {}, `Llamar al ${l.linea}`)),
    l.wa ? h("a", { class: "boton secundario", href: `https://wa.me/57${l.wa.replace(/\D/g, "")}`, target: "_blank", rel: "noopener noreferrer" }, `WhatsApp ${l.wa}`) : null,
    l.ciudad ? h("ul", { class: "lineas-ciudad" }, l.ciudad.map(([c, n]) => h("li", {}, `${c} `, h("a", { href: marcar(n) }, n)))) : null,
    l.nota ? h("p", { class: "aviso" }, l.nota) : null);
}
function avisarAsesor(p) {
  const texto = `Hola, soy cliente de Vera Seguros y necesito ayuda para reclamar mi seguro de ${p.ramo}${p.compania ? ` con ${p.compania}` : ""}, póliza ${p.poliza}.`;
  return h("a", { class: "boton pagar", href: `https://wa.me/${config.whatsapp}?text=${encodeURIComponent(texto)}`, target: "_blank", rel: "noopener noreferrer" }, "Pedir ayuda a mi asesor");
}
function seccionReclamar(p) {
  const i = instructivoDe(p.ramo), l = lineasDe(p.aseguradora && p.aseguradora.clave, p.ramo);
  return h("section", { class: "seccion reclamar", id: "reclamar" }, h("h2", {}, i.titulo),
    h("div", { class: "detalle-rejilla" },
      h("div", { class: "bloque" },
        h("ol", { class: "pasos" }, i.pasos.map((x) => h("li", {}, x))),
        i.ojo ? h("p", { class: "ojo" }, h("strong", {}, "Ten en cuenta: "), i.ojo) : null,
        i.sinPlazo ? null : h("p", { class: "aviso" }, AVISO_LEY)),
      h("div", { class: "columna" },
        h("div", { class: "bloque" }, h("h2", {}, p.compania ? `Llama a ${p.compania}` : "Línea de tu compañía"), bloqueLineas(p.aseguradora && p.aseguradora.clave, p.ramo)),
        h("div", { class: "bloque" }, h("h2", {}, "Documentos que te pueden pedir"), h("ul", { class: "lista-docs" }, i.docs.map((x) => h("li", {}, x))),
          h("div", { class: "acciones" }, avisarAsesor(p),
            l ? h("a", { class: "boton secundario", href: l.fuente, target: "_blank", rel: "noopener noreferrer", html: ICONO_FUERA }, h("span", {}, `Página de ${p.compania}`)) : null)))),
    h("p", { class: "aviso" }, `Guía general. Las coberturas, documentos y plazos exactos son los de tu póliza. Líneas revisadas el ${AYUDA_REVISADO}.`));
}
function vistaEmergencias(c) {
  const vigentes = datos.polizas.filter((p) => p.vigente), grupos = new Map();
  for (const p of vigentes) {
    const l = lineasDe(p.aseguradora && p.aseguradora.clave, p.ramo), k = l ? p.aseguradora.clave + l.linea : `x${p.compania}`;
    if (!grupos.has(k)) grupos.set(k, []);
    grupos.get(k).push(p);
  }
  c.append(h("section", { class: "seccion" }, h("h1", {}, "Líneas y reclamos"),
    h("p", { class: "bajada" }, "Los teléfonos de las compañías de tus seguros y qué hacer si necesitas usarlos."),
    h("a", { class: "emergencia", href: "tel:123", html: ICONO_TEL }, h("span", {}, h("strong", {}, "¿Hay heridos o peligro?"), " Llama primero al 123")),
    grupos.size ? h("div", { class: "rejilla" }, [...grupos.values()].map((ps) => h("div", { class: "bloque compania" },
      h("div", { class: "seguro-cabeza" }, logoAseg(ps[0].aseguradora)),
      bloqueLineas(ps[0].aseguradora && ps[0].aseguradora.clave, ps[0].ramo),
      h("h3", {}, "Cómo reclamar"),
      h("ul", { class: "lista-enlaces" }, ps.map((p) => h("li", {}, h("a", { class: "enlace", href: `#/seguro/${p.id}/reclamar` }, `${p.ramo} · Póliza ${p.poliza}`))))))) :
      h("div", { class: "panel" }, h("p", { class: "vacio" }, "No encontramos seguros vigentes a tu nombre.")),
    h("p", { class: "aviso" }, `Líneas tomadas de la página oficial de cada compañía, revisadas el ${AYUDA_REVISADO}.`)));
}

// Cada colectiva cuenta como un solo seguro, con sus certificados adentro. Misma regla del CRM: la llave la pone la base (colectivas_afinar).
function segurosDe(ps) {
  const cols = new Map(), ss = [];
  for (const p of ps) { if (!p.colectiva) { ss.push({ p }); continue; }
    let c = cols.get(p.colectiva); if (!c) { c = { nombre: p.colectiva_nombre, ps: [] }; cols.set(p.colectiva, c); ss.push(c); } c.ps.push(p); }
  return ss.map((s) => s.ps && s.ps.length === 1 ? { p: s.ps[0] } : s);
}
const afueraDe = (ps) => { const gente = [...new Map(ps.flatMap(aseguradosDe).map((a) => [llano(a.nombre), a.nombre])).values()], placas = [...new Set(ps.map((p) => p.placa).filter(Boolean))];
  return [gente.length ? listaCorta(gente.length === 1 ? "Asegurado" : "Asegurados", gente, 4) : "", placas.length ? listaCorta(placas.length === 1 ? "Placa" : "Placas", placas, 4) : ""].filter(Boolean).join(" · "); };
function tarjetaColectiva(s) {
  const afuera = afueraDe(s.ps), cia = s.ps[0].compania;
  return h("details", { class: "seg-col" },
    h("summary", {}, h("span", { class: "nombre" }, s.nombre || "Colectiva"), h("span", { class: "chip gris" }, `Colectiva · ${plural(s.ps.length, "certificado", "certificados")}`), cia ? h("span", { class: "cia" }, cia) : null,
      h("span", { class: "flecha", "aria-hidden": "true" }, "▾"), afuera ? h("span", { class: "quien" }, afuera) : null),
    h("div", { class: "rejilla" }, s.ps.map(tarjetaSeguro)));
}
function vistaPrincipal(c) {
  const d = datos;
  const vigentes = d.polizas.filter((p) => p.vigente);
  const proximos = vigentes.filter((p) => p.proximo_pago).sort((a, b) => a.proximo_pago.fecha.localeCompare(b.proximo_pago.fecha));
  const cl = d.cliente || {}, nombre = cl.pila || cl.nombre; // sin ficha de cliente (la identidad de prueba): el portal abre igual, vacío

  c.append(h("section", { class: "saludo" },
    h("h1", {}, nombre ? `Hola, ${nombre}` : "Tus seguros"),
    h("p", {}, `${cl.tipo || ""} ${cl.documento || ""}${cl.pila && cl.nombre ? ` · ${cl.nombre}` : ""}`.trim())));

  // Resumen: las tres cifras que más se consultan, como en el CRM.
  const porRamo = {}; for (const p of vigentes) (porRamo[p.ramo] = porRamo[p.ramo] || []).push(p);
  const grupos = Object.entries(porRamo).map(([ramo, ps]) => [ramo, ps, segurosDe(ps)]).sort((a, b) => b[2].length - a[2].length || a[0].localeCompare(b[0], "es"));
  const nSeg = grupos.reduce((t, g) => t + g[2].length, 0);
  const proxRen = vigentes.filter((p) => p.fin && !p.una_vigencia).sort((a, b) => a.fin.localeCompare(b.fin))[0], pago = proximos[0];
  c.append(h("section", { class: "kpis" },
    h("div", { class: "kpi hl" }, h("small", {}, "Seguros vigentes"), h("strong", {}, nSeg), h("small", {}, grupos.length ? `en ${plural(grupos.length, "ramo", "ramos")}` : "Aún no tienes seguros activos")),
    h("div", { class: "kpi" }, h("small", {}, "Próximo pago"), h("strong", {}, pago ? fechaCorta(pago.proximo_pago.fecha) : "—"),
      h("small", {}, pago ? `${pago.ramo}${pago.proximo_pago.valor ? ` · ${pesos(pago.proximo_pago.valor)}` : ""}` : "Sin pagos programados")),
    h("div", { class: "kpi" }, h("small", {}, "Próxima renovación"), h("strong", {}, proxRen ? fechaCorta(proxRen.fin) : "—"),
      h("small", {}, proxRen ? `${proxRen.ramo} · en ${plural(Math.max(0, dias(proxRen.fin, d.hoy)), "día", "días")}` : ""))));

  c.append(tarjetaVinculaciones(vigentes));

  // 1. Seguros vigentes, agrupados por ramo. Con pocos seguros los grupos van abiertos; con muchos, cerrados y con buscador.
  const seguros = h("section", { class: "seccion" }, h("h2", {}, "Tus seguros vigentes"),
    h("p", { class: "bajada" }, vigentes.length ? `${plural(nSeg, "seguro activo", "seguros activos")}. Abre un ramo y entra a cada seguro para ver su detalle.` : ""));
  if (!vigentes.length) seguros.append(h("div", { class: "panel" }, h("p", { class: "vacio" }, "No encontramos seguros vigentes a tu nombre. Si crees que es un error, comunícate con tu asesor.")));
  else {
    const abiertos = nSeg <= 6 || grupos.length === 1;
    const cajas = grupos.map(([ramo, ps, ss]) => {
      const afuera = afueraDe(ps), sueltos = ss.filter((x) => x.p);
      return h("details", { class: "seg-grupo", open: abiertos, "data-abierto": abiertos ? "1" : "0" },
        h("summary", {}, h("span", { class: "ramo" }, iconoRamo(ramo), ramo), h("span", { class: "chip gris" }, plural(ss.length, "seguro", "seguros")), h("span", { class: "flecha", "aria-hidden": "true" }, "▾"),
          afuera ? h("span", { class: "quien" }, afuera) : null),
        ss.filter((x) => x.ps).map(tarjetaColectiva), sueltos.length ? h("div", { class: "rejilla" }, sueltos.map((x) => tarjetaSeguro(x.p))) : null);
    });
    if (vigentes.length >= 5) {
      const cuenta = h("span", { class: "seg-cuenta", role: "status" });
      const buscar = (e) => {
        const q = llano(e.target.value).trim(); let n = 0;
        for (const g of cajas) {
          let en = 0;
          for (const t of g.querySelectorAll(".seguro")) { const ok = !q || t.dataset.b.includes(q); t.hidden = !ok; en += ok; }
          for (const col of g.querySelectorAll(".seg-col")) { const k = col.querySelectorAll(".seguro:not([hidden])").length; col.hidden = !k; col.open = !!q && k > 0; }
          g.hidden = !en; g.open = q ? en > 0 : g.dataset.abierto === "1"; n += en;
        }
        cuenta.textContent = !q ? "" : n ? `${n} de ${vigentes.length}` : "Ningún seguro coincide. Prueba con otro nombre, número de póliza o placa.";
      };
      seguros.append(h("div", { class: "seg-busca" }, h("input", { type: "search", id: "seg-busca", placeholder: "Buscar por asegurado, póliza o placa", "aria-label": "Buscar en tus seguros", autocomplete: "off", oninput: buscar }), cuenta));
    }
    seguros.append(h("div", { class: "panel seg-lista" }, cajas));
  }
  c.append(seguros);

  // 2. Pagos
  const pagos = h("section", { class: "seccion" }, h("h2", {}, "Fechas y valores de pago"),
    h("p", { class: "bajada" }, "Tus próximos pagos, del más cercano al más lejano, con acceso al portal de pagos de cada compañía."));
  if (d.pendientes.length) {
    pagos.append(h("div", { class: "panel separado" }, d.pendientes.map((x) => {
      const dd = x.fecha_max ? dias(x.fecha_max, d.hoy) : 0;
      return h("div", { class: `pago${dd < 0 ? " vencido" : ""}` },
        x.fecha_max ? cajaFecha(x.fecha_max) : h("div", {}),
        h("div", {}, h("div", { class: "pago-titulo" }, x.ramo, " ", chipPlazo(dd)),
          h("div", { class: "pago-sub" }, `Póliza ${x.poliza} · Fecha límite de pago${x.medio ? ` · ${x.medio}` : ""}`)),
        h("div", { class: "pago-valor" }, h("div", { class: "monto" }, pesos(x.saldo)), h("div", { class: "tipo" }, "Saldo por pagar")));
    })));
  }
  if (proximos.length) {
    pagos.append(h("div", { class: "panel" }, proximos.map((p) => filaPago(p, d.hoy))));
    pagos.append(h("p", { class: "aviso" }, "Las fechas se calculan según el inicio de vigencia y la forma de pago de cada póliza. El valor exacto puede variar; confírmalo en el portal de la compañía o con tu asesor."));
  } else if (!d.pendientes.length) {
    pagos.append(h("div", { class: "panel" }, h("p", { class: "vacio" }, "No tienes pagos programados en este momento.")));
  }
  c.append(pagos);

  // 3. Histórico de seguros (todos)
  const hist = h("section", { class: "seccion" }, h("h2", {}, "Histórico de seguros"),
    h("p", { class: "bajada" }, "Todos tus seguros, vigentes y no vigentes. Entra a cada uno para descargar sus carátulas."));
  hist.append(d.polizas.length
    ? h("div", { class: "panel" }, d.polizas.map((p) => h("button", { type: "button", class: "fila", onclick: () => { location.hash = `#/seguro/${p.id}`; } },
        logoAseg(p.aseguradora, "chica"),
        h("div", { class: "texto" },
          h("div", { class: "titulo" }, p.ramo, " ", chipEstado(p)),
          h("div", { class: "sub" }, [`Póliza ${p.poliza}`, p.producto && p.producto !== p.ramo && p.producto,
            p.fin && `${p.vigente ? "hasta" : "terminó"} ${fechaCorta(p.fin)}`, plural(p.caratulas.length, "carátula", "carátulas")].filter(Boolean).join(" · "))),
        h("span", { class: "flecha" }))))
    : h("div", { class: "panel" }, h("p", { class: "vacio" }, "Aún no tenemos seguros registrados a tu nombre.")));
  if (d.otras.length) {
    const cuerpo = h("div", { class: "cuerpo" });
    let anio = null;
    for (const x of d.otras) {
      const a = x.fecha ? x.fecha.slice(0, 4) : "Sin fecha";
      if (a !== anio) { anio = a; cuerpo.append(h("div", { class: "grupo-anio" }, a)); }
      cuerpo.append(filaCaratula(x, true));
    }
    hist.append(h("details", { class: "plegable" },
      h("summary", {}, h("span", {}, "Otras carátulas de tu archivo", h("span", { class: "cuenta" }, d.otras.length))), cuerpo));
  }
  if (d.analizando) hist.append(h("p", { class: "estado-analisis" }, `Estamos organizando ${plural(d.analizando, "carátula", "carátulas")} más de tu archivo; aparecerán en su seguro en unos momentos.`));
  c.append(hist);
}

/* ---------- detalle de un seguro ---------- */
function tablaCoberturas(resumen) {
  const filas = resumen.coberturas;
  const conDeducible = filas.some((f) => f.deducible);
  const conValor = filas.some((f) => f.valor);
  const columnas = 1 + (conValor ? 1 : 0) + (conDeducible ? 1 : 0);
  const cuerpo = h("tbody", {});
  let grupo = "";
  for (const f of filas) {
    if (f.grupo !== grupo && (f.grupo || grupo)) cuerpo.append(h("tr", { class: "grupo" }, h("td", { colspan: columnas }, f.grupo || "Otras coberturas")));
    grupo = f.grupo;
    cuerpo.append(h("tr", {}, h("td", {}, f.nombre), conValor ? h("td", { class: "num" }, f.valor || "—") : null, conDeducible ? h("td", {}, f.deducible || "—") : null));
  }
  const esBeneficio = !filas.some((f) => /\$/.test(f.valor));
  return h("div", { class: "tabla-envoltura" }, h("table", { class: "coberturas" },
    h("thead", {}, h("tr", {}, h("th", {}, "Cobertura"), conValor ? h("th", {}, esBeneficio ? "Beneficio" : "Valor asegurado") : null, conDeducible ? h("th", {}, "Deducible") : null)),
    cuerpo));
}

function vistaSeguro(c, p) {
  const d = datos;
  const actual = p.caratulas.find((x) => x.vigente) || p.caratulas[0];
  c.append(h("div", { class: "volver" }, h("a", { class: "enlace atras", href: "#/" }, "Volver a tus seguros")));
  c.append(h("section", { class: "detalle-cabeza" },
    logoAseg(p.aseguradora, "grande"),
    h("div", {}, h("h1", {}, p.ramo), h("p", { class: "producto" }, [p.producto && p.producto !== p.ramo && p.producto, `Póliza ${p.poliza}`].filter(Boolean).join(" · "), " ", chipEstado(p)))));

  if (p.vigente) c.append(seccionReclamar(p));

  // Datos + documentos
  const filas = [
    p.compania && ["Compañía", p.compania],
    ["Número de póliza", p.poliza],
    ["Tu vínculo", p.rol],
    p.inicio && ["Inicio de vigencia", fechaCorta(p.inicio)],
    p.fin && [p.vigente ? (p.fin_estimado ? "Próxima renovación (estimada)" : "Vigente hasta") : "Vigencia hasta", fechaCorta(p.fin)],
    p.periodicidad && ["Forma de pago", p.periodicidad],
  ].filter(Boolean);

  const docs = h("div", { class: "bloque" }, h("h2", {}, "Documentos de tu seguro"));
  const acciones = h("div", { class: "acciones" });
  if (actual) acciones.append(botonDescarga(actual, actual.vigente ? "Descargar carátula vigente" : "Descargar última carátula", "primario"));
  if (p.clausulados.length === 1) {
    acciones.append(h("a", { class: "boton secundario", href: p.clausulados[0].url, target: "_blank", rel: "noopener noreferrer", html: ICONO_FUERA }, h("span", {}, "Descargar clausulado vigente")));
  }
  docs.append(acciones);
  if (!actual) docs.append(h("p", { class: "aviso" }, d.analizando ? "Estamos organizando tus carátulas; aparecerán aquí en unos momentos." : "Aún no tenemos la carátula de este seguro disponible para descarga. Solicítala a tu asesor."));
  if (p.clausulados.length > 1) {
    docs.append(h("ul", { class: "lista-enlaces" }, p.clausulados.map((x) => h("li", {},
      h("a", { class: "enlace", href: x.url, target: "_blank", rel: "noopener noreferrer" }, `Clausulado: ${x.titulo}`)))));
  }
  if (p.clausulados.length) {
    const delaCaratula = p.clausulados.some((x) => x.origen === "caratula");
    docs.append(h("p", { class: "aviso" }, delaCaratula
      ? `El clausulado se abre en el sitio oficial de ${p.compania || "la compañía"}, desde el enlace que trae tu carátula.`
      : `El clausulado se abre en el sitio oficial de ${p.compania || "la compañía"}; su código (${p.clausulados[0].codigo}) coincide con el que indica tu carátula.`));
  } else if (p.proformas.length) {
    docs.append(h("p", { class: "aviso" }, `Tu carátula indica el clausulado con código ${p.proformas.join(", ")}. Solicítalo a tu asesor mientras lo habilitamos para descarga directa.`));
  } else if (actual) {
    docs.append(h("p", { class: "aviso" }, "Las condiciones generales están descritas en tu carátula. Si necesitas el clausulado, solicítalo a tu asesor."));
  }

  if (d.puede_pedir && !d.solo_ver && p.vigente) docs.append(h("p", { class: "aviso" }, "¿Necesitas otro documento o un cambio en este seguro? ", h("a", { href: `#/solicitudes/${p.id}` }, "Haz una solicitud")));

  const pago = h("div", { class: "bloque" }, h("h2", {}, "Pago"));
  if (p.proximo_pago) {
    const pp = p.proximo_pago;
    pago.append(h("div", { class: "proximo" }, cajaFecha(pp.fecha),
      h("div", {}, pp.valor ? h("div", { class: "monto" }, pesos(pp.valor)) : h("div", { class: "tipo" }, "Valor por confirmar"),
        h("div", { class: "tipo" }, [TIPOS_VALOR[pp.tipo_valor], `Próximo pago · ${p.periodicidad.toLowerCase()}`].filter(Boolean).join(" · ")))));
  } else {
    pago.append(h("p", { class: "aviso sin-margen" }, p.vigente ? "No tenemos una fecha de pago programada para este seguro. Consúltala en el portal de la compañía o con tu asesor." : "Este seguro ya no está vigente."));
  }
  const bp = p.vigente ? botonPagar(p, false) : null;
  if (bp) pago.append(h("div", { class: "acciones" }, bp));

  c.append(h("div", { class: "detalle-rejilla" },
    h("div", { class: "columna" }, docs, pago),
    h("div", { class: "bloque" }, h("h2", {}, "Datos del seguro"), h("dl", { class: "datos" }, filas.map(([k, v]) => [h("dt", {}, k), h("dd", {}, v)])))));

  // Coberturas
  const cob = h("section", { class: "seccion" }, h("h2", {}, "Resumen de coberturas"));
  if (p.resumen && p.resumen.coberturas.length) {
    cob.append(h("p", { class: "bajada" }, "Valores asegurados y deducibles de tu seguro."));
    cob.append(h("div", { class: "panel" }, tablaCoberturas(p.resumen)));
    cob.append(h("p", { class: "aviso" }, `Resumen tomado automáticamente de tu carátula${p.resumen.fecha ? ` de ${mesAnio(p.resumen.fecha).toLowerCase()}` : ""}. Puede no incluir todas las coberturas: el documento oficial es la carátula.`));
  } else {
    cob.append(h("div", { class: "panel" }, h("p", { class: "vacio" }, actual
      ? "Consulta los valores asegurados, deducibles y coberturas en tu carátula."
      : "Cuando tengamos la carátula de este seguro verás aquí el resumen de coberturas.")));
  }
  c.append(cob);

  // Histórico de carátulas del seguro
  const hist = h("section", { class: "seccion" }, h("h2", {}, "Histórico de carátulas"),
    h("p", { class: "bajada" }, "Todas las carátulas de este seguro, de la más reciente a la más antigua."));
  if (p.caratulas.length) {
    const panel = h("div", { class: "panel" });
    let anio = null;
    for (const x of p.caratulas) {
      const a = x.fecha ? x.fecha.slice(0, 4) : "Sin fecha";
      if (a !== anio) { anio = a; panel.append(h("div", { class: "grupo-anio" }, a)); }
      panel.append(filaCaratula(x, false));
    }
    hist.append(panel);
  } else {
    hist.append(h("div", { class: "panel" }, h("p", { class: "vacio" }, "No hay carátulas de este seguro en tu archivo.")));
  }
  c.append(hist);
}

/* ---------- solicitudes: el cliente pide un cambio, una cancelación o un documento (prueba) ---------- */
// Las ve quien diga el servidor (datos.puede_pedir: la identidad de prueba, o todos cuando gerencia las encienda). Cada solicitud le llega como
// tarea a quien lleva ese seguro y aquí se ve en qué va: el estado sale de esa tarea, nadie lo mueve a mano.
// Las opciones de cada tipo son una propuesta para validar con el equipo: se cambian aquí, sin tocar el servidor.
const PEDIR = {
  documento: { titulo: "Un documento", ayuda: "Certificados, carátula, clausulado o constancias.", pregunta: "¿Qué documento necesitas?", sinSeguro: "No es de un seguro en particular",
    opciones: ["Certificado de la póliza", "Copia de la carátula", "Clausulado o condiciones", "Constancia de pago", "Otro documento"], extra: "¿Para quién o para qué lo necesitas? (opcional)" },
  modificacion: { titulo: "Cambiar algo de mi seguro", ayuda: "Pagos, asegurados, beneficiarios o datos del seguro.", pregunta: "¿Qué quieres cambiar?", sinSeguro: "No estoy seguro de cuál", soloTomador: true,
    opciones: ["La forma o la fecha de pago", "Incluir o retirar un asegurado", "Los beneficiarios", "Datos del bien asegurado", "Valores o coberturas", "Otro cambio"], extra: "Cuéntanos el cambio", obligatorio: "Cuéntanos qué quieres cambiar.",
    nota: "No escribas claves ni datos de tarjetas." },
  cancelacion: { titulo: "Cancelar un seguro", ayuda: "Tu asesor te contacta para confirmar antes de cancelarlo.", pregunta: "¿Por qué lo quieres cancelar?", soloTomador: true, conSeguro: true,
    opciones: ["Ya no lo necesito", "Vendí el bien asegurado", "Está muy costoso", "Me cambio de aseguradora", "Otro motivo"], extra: "¿Algo más que debamos saber? (opcional)",
    nota: "El seguro no se cancela de inmediato: tu asesor te contacta para confirmar la solicitud." },
};
const TIPO_SOL = { documento: "Documento", modificacion: "Cambio", cancelacion: "Cancelación" };
const ESTADO_SOL = { recibida: ["Recibida", "gris"], en_curso: ["En curso", "gris"], falta_dato: ["Falta un dato tuyo", "ambar"], aseguradora: ["En la aseguradora", "gris"], resuelta: ["Resuelta", "verde"], cerrada: ["Cerrada", "gris"] };
const diaDe = (iso) => new Date(iso).toLocaleDateString("es-CO", { day: "numeric", month: "short", year: "numeric" });
function filaSolicitud(x) {
  const [texto, color] = ESTADO_SOL[x.estado] || ESTADO_SOL.recibida;
  return h("div", { class: "fila solicitud" }, h("div", { class: "texto" }, h("div", { class: "titulo" }, `${TIPO_SOL[x.tipo] || "Solicitud"}: ${x.que}`),
    h("div", { class: "sub" }, [x.numero && `V-${x.numero}`, x.seguro, diaDe(x.creado), x.estado === "resuelta" && x.resuelta ? `resuelta el ${diaDe(x.resuelta)}` : x.atiende && x.estado !== "cerrada" && `la atiende ${x.atiende}`].filter(Boolean).join(" · ")),
    x.estado === "falta_dato" ? h("div", { class: "sub" }, "Tu asesor te escribe para pedirte el dato que falta.") : null),
    h("span", { class: `chip ${color}` }, texto));
}
const listaSolicitudes = () => h("div", { class: "panel" }, (datos.solicitudes || []).length ? datos.solicitudes.map(filaSolicitud) : h("p", { class: "vacio" }, "Todavía no has hecho solicitudes."));
function vistaSolicitudes(c, deSeguro) {
  const e = { tipo: "", poliza: deSeguro && deSeguro.vigente ? deSeguro.poliza : "", que: "", texto: "" };
  const vigentes = [...new Map(datos.polizas.filter((p) => p.vigente).map((p) => [p.poliza, p])).values()]; // una colectiva repite el número en sus certificados
  const zona = h("div", {}), lista = h("div", {}, listaSolicitudes());
  const campoDe = (id, titulo, control, ayuda) => h("div", { class: "pedir-campo", id: "f-" + id }, h("label", { for: id }, titulo), control, ayuda ? h("p", { class: "nota" }, ayuda) : null);
  const falta = (id, texto) => { const f = $("f-" + id), ctl = $(id); f.append(h("p", { class: "pedir-mal", role: "alert" }, texto)); ctl.setAttribute("aria-invalid", "true"); ctl.focus(); };
  const corregido = (ev) => { const f = ev.target.closest(".pedir-campo"), m = f && f.querySelector(".pedir-mal"); if (m) { m.remove(); ev.target.removeAttribute("aria-invalid"); } };
  function montar() {
    const detalle = h("div", { class: "pedir-detalle" }), msj = h("p", { class: "error", role: "alert", hidden: true }), boton = h("button", { type: "submit", class: "boton primario" }, "Enviar solicitud");
    const pintarDetalle = () => {
      const T = PEDIR[e.tipo];
      if (!T) return detalle.replaceChildren();
      const propias = vigentes.filter((p) => !T.soloTomador || p.rol === "Tomador");
      if (T.conSeguro && !propias.length) return detalle.replaceChildren(h("p", { class: "aviso sin-margen" }, "No tienes seguros vigentes a tu nombre para cancelar. Si necesitas ayuda, escríbele a tu asesor."));
      if (!propias.some((p) => p.poliza === e.poliza)) e.poliza = "";
      const seguro = h("select", { id: "pedir-seguro", onchange: (ev) => { e.poliza = ev.target.value; } }, h("option", { value: "" }, T.conSeguro ? "Elige el seguro…" : T.sinSeguro),
        propias.map((p) => h("option", { value: p.poliza, selected: p.poliza === e.poliza }, [p.ramo, p.compania, `Póliza ${p.poliza}`, p.placa].filter(Boolean).join(" · "))));
      const que = h("select", { id: "pedir-que", onchange: (ev) => { e.que = ev.target.value; } }, h("option", { value: "" }, "Elige…"), T.opciones.map((o) => h("option", { value: o, selected: o === e.que }, o)));
      const texto = h("textarea", { id: "pedir-texto", rows: "4", maxlength: "1500", oninput: (ev) => { e.texto = ev.target.value; } }); texto.value = e.texto;
      msj.hidden = true;
      detalle.replaceChildren(...[propias.length ? campoDe("pedir-seguro", "¿De cuál seguro?", seguro, T.soloTomador && propias.length < vigentes.length ? "Los cambios y las cancelaciones los pide quien tomó el seguro." : null) : null,
        campoDe("pedir-que", T.pregunta, que), campoDe("pedir-texto", T.extra, texto, T.nota), msj, h("div", { class: "acciones" }, boton)].filter(Boolean));
    };
    const enviar = async (ev) => {
      ev.preventDefault();
      const T = PEDIR[e.tipo]; if (!T || boton.disabled) return;
      detalle.querySelectorAll(".pedir-mal").forEach((m) => m.remove()); detalle.querySelectorAll("[aria-invalid]").forEach((x) => x.removeAttribute("aria-invalid")); msj.hidden = true;
      if (T.conSeguro && !e.poliza) return falta("pedir-seguro", "Elige el seguro que quieres cancelar.");
      if (!e.que) return falta("pedir-que", "Elige una opción.");
      if ((T.obligatorio || /^Otro/.test(e.que)) && e.texto.trim().length < 5) return falta("pedir-texto", T.obligatorio || "Cuéntanos un poco más.");
      boton.disabled = true; boton.textContent = "Enviando…";
      try {
        const r = await api({ accion: "solicitud", sesion, tipo: e.tipo, poliza: e.poliza, que: e.que, texto: e.texto });
        if (r.estado === 401) { salir("Tu sesión terminó por seguridad. Ingresa de nuevo."); return; }
        if (!r.ok) { msj.textContent = r.d.error || "No pudimos registrar tu solicitud."; msj.hidden = false; return; }
        if (r.d.solicitudes) { datos.solicitudes = r.d.solicitudes; lista.replaceChildren(listaSolicitudes()); }
        Object.assign(e, { tipo: "", que: "", texto: "" });
        const otra = h("button", { type: "button", class: "boton secundario", onclick: montar }, "Hacer otra solicitud");
        zona.replaceChildren(h("div", { class: "bloque pedir-ok", role: "status" }, h("span", { class: "marca", html: CHULO }),
          h("div", {}, h("h2", {}, r.d.numero ? `Recibimos tu solicitud V-${r.d.numero}` : "Recibimos tu solicitud"),
            h("p", {}, r.d.atiende ? `La atiende ${r.d.atiende}, del equipo de Vera Seguros.` : "El equipo de Vera Seguros ya la tiene.", " Abajo ves en qué va."), h("div", { class: "acciones" }, otra))));
        otra.focus();
      } catch (err) { msj.textContent = "No pudimos conectarnos. Revisa tu conexión e inténtalo de nuevo."; msj.hidden = false; }
      finally { boton.disabled = false; boton.textContent = "Enviar solicitud"; }
    };
    // Las tres opciones no se vuelven a pintar al elegir: quien navega con el teclado no pierde el foco.
    const tipos = h("fieldset", { class: "pedir-tipos" }, h("legend", {}, "¿Qué necesitas?"), h("div", {}, Object.entries(PEDIR).map(([k, t]) => h("label", { class: "pedir-tipo" },
      h("input", { type: "radio", name: "pedir-tipo", value: k, checked: e.tipo === k, onchange: () => { e.tipo = k; e.que = ""; pintarDetalle(); } }), h("strong", {}, t.titulo), h("span", {}, t.ayuda)))));
    pintarDetalle();
    zona.replaceChildren(h("form", { class: "bloque pedir", novalidate: true, onsubmit: enviar, oninput: corregido, onchange: corregido }, tipos, detalle));
  }
  if (datos.solo_ver) zona.append(h("div", { class: "bloque" }, h("p", { class: "aviso sin-margen" }, "Estás viendo el portal como usuario maestro: aquí ves las solicitudes del cliente, pero las crea el cliente.")));
  else montar();
  c.append(h("section", { class: "seccion" }, h("h1", {}, "Solicitudes"),
    h("p", { class: "bajada" }, "Pide aquí un cambio en tu seguro, una cancelación o un documento. Le llega a quien lleva ese seguro en Vera Seguros y aquí ves en qué va."), zona),
    h("section", { class: "seccion" }, h("h2", {}, "Tus solicitudes"), lista));
}

/* ---------- pintado y navegación ---------- */
function pintar(conservarPosicion) {
  if (!datos) return;
  const y = window.scrollY;
  const c = $("contenido");
  c.replaceChildren();
  const m = location.hash.match(/^#\/seguro\/(\d+)(\/reclamar)?$/);
  const p = m ? datos.polizas.find((x) => x.id === Number(m[1])) : null;
  const enDatos = location.hash === "#/datos", enLineas = location.hash === "#/emergencias";
  const sol = datos.puede_pedir ? location.hash.match(/^#\/solicitudes(?:\/(\d+))?$/) : null; // #/solicitudes/<n>: con ese seguro ya elegido
  if (p) vistaSeguro(c, p); else if (sol) vistaSolicitudes(c, sol[1] ? datos.polizas.find((x) => x.id === Number(sol[1])) : null); else if (enDatos) c.append(tarjetaDatos()); else if (enLineas) vistaEmergencias(c); else vistaPrincipal(c);
  $("tab-solicitudes").hidden = !datos.puede_pedir;
  for (const [id, activa] of [["tab-seguros", !enDatos && !enLineas && !sol], ["tab-emergencias", enLineas], ["tab-solicitudes", !!sol], ["tab-datos", enDatos]]) activa ? $(id).setAttribute("aria-current", "page") : $(id).removeAttribute("aria-current");

  $("pie-actualizado").textContent = datos.corte_base ? `Información actualizada al ${fechaLarga(datos.corte_base)}.` : "";
  const contacto = $("pie-contacto");
  contacto.replaceChildren();
  if (config.whatsapp || config.correo) {
    contacto.append("¿Necesitas ayuda? ");
    if (config.whatsapp) contacto.append(h("a", { href: `https://wa.me/${config.whatsapp.replace(/\D/g, "")}`, target: "_blank", rel: "noopener" }, "Escríbenos por WhatsApp"));
    if (config.whatsapp && config.correo) contacto.append(" · ");
    if (config.correo) contacto.append(h("a", { href: `mailto:${config.correo}` }, config.correo));
  }
  window.scrollTo(0, conservarPosicion ? y : 0);
  if (m && m[2] && !conservarPosicion && $("reclamar")) $("reclamar").scrollIntoView();
}

$("form-ingreso").addEventListener("submit", consultar);
$("boton-salir").addEventListener("click", () => salir());
$("documento").addEventListener("input", () => { $("bloque-verificacion").hidden = true; $("verificacion").value = ""; $("boton-ingreso").textContent = "Enviar código"; });
window.addEventListener("hashchange", () => pintar());
$("otro-codigo").addEventListener("click", () => { $("bloque-verificacion").hidden = true; $("verificacion").value = ""; $("form-ingreso").requestSubmit(); });
// El usuario maestro del CRM abre el portal de un cliente con una sesión ya creada (#m=…): se usa y se borra de la dirección.
{
  const m = location.hash.match(/^#m=([0-9a-f]{64})$/);
  if (m) { history.replaceState(null, "", location.pathname); api({ accion: "datos", sesion: m[1] }).then(({ ok, d }) => { if (ok) abrir(m[1], d); }).catch(() => {}); }
}
