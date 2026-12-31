"use strict";
// Enlace de atención de Vera Seguros. Según el enlace que le mandó el equipo, el cliente cuenta su siniestro (tres pasos)
// o pide su cotización de salud o de vida (dos pasos) o la del seguro de su empresa (tres pasos, con la carátula de la póliza actual),
// y después ve aquí mismo en qué va.
// El token viaja en el fragmento de la dirección (#…): no llega al servidor de la página ni a ninguna estadística (esta página no carga ninguna).
// Las preguntas son una propuesta para probar con quien lleva cada tema: las de siniestros están en TIPOS (cada tipo trae sus preguntas y los
// documentos que pide) y las de cotización en la sección «cotizaciones». No se piden diagnósticos, enfermedades ni historia clínica.
// Lo que se escribe queda guardado en este celular hasta enviarlo, por si la persona se interrumpe.
const API = "https://cwfvqusyvfdohjmgefli.supabase.co/functions/v1/atencion";
const WA = "573156705627";
const MAX = 8 * 1024 * 1024;
const BASE = document.currentScript ? document.currentScript.src : location.href; // de aquí cuelgan las tarifas de referencia de salud
const token = (location.hash.slice(1).match(/^[0-9a-f]{32}$/) || [""])[0];
const app = document.getElementById("app");

const SI_NO = ["Sí", "No"];
const TIPOS = [
  { k: "choque", n: "Choque o accidente de tránsito", ramos: ["Autos"],
    preguntas: [
      { k: "conductor", t: "¿Quién conducía?", op: ["Yo", "Otra persona"], mas: { "Otra persona": { k: "conductor_nombre", t: "Nombre de quien conducía" } } },
      { k: "heridos", t: "¿Hubo personas heridas?", op: SI_NO },
      { k: "tercero", t: "¿Hay otro vehículo o un tercero involucrado?", op: SI_NO, mas: { "Sí": { k: "tercero_placa", t: "Placa del otro vehículo, si la tienes" } } },
      { k: "transito", t: "¿Llegó tránsito o hay un informe del accidente?", op: SI_NO },
      { k: "movil", t: "¿El vehículo se puede mover?", op: SI_NO },
    ],
    docs: ["Fotos del daño y del lugar", "Licencia de conducción", "Tarjeta de propiedad", "Informe de tránsito, si lo hay"] },
  { k: "robo", n: "Robo del vehículo o de sus partes", ramos: ["Autos"],
    preguntas: [
      { k: "que", t: "¿Qué se robaron?", op: ["El vehículo completo", "Partes o accesorios"] },
      { k: "denuncia", t: "¿Ya pusiste la denuncia?", op: ["Sí", "Todavía no"] },
    ],
    docs: ["Denuncia, si ya la tienes", "Tarjeta de propiedad", "Fotos, si fueron partes"] },
  { k: "hogar", n: "Daño o robo en mi casa", ramos: ["Hogar", "Arrendamiento"],
    preguntas: [
      { k: "causa", t: "¿Qué lo causó?", op: ["Agua", "Incendio", "Robo", "Daño eléctrico", "Vidrios", "Otra causa"] },
      { k: "habitable", t: "¿Se puede seguir viviendo en la casa?", op: SI_NO },
    ],
    docs: ["Fotos de los daños", "Facturas o cotización del arreglo, si las tienes", "Denuncia, si fue robo"] },
  { k: "empresa", n: "Daño o pérdida en mi empresa", ramos: ["Empresarial", "Transporte", "Maquinaria", "Manejo", "Ciber"],
    preguntas: [
      { k: "afectado", t: "¿Qué se afectó?", op: ["Edificio o local", "Mercancía o contenidos", "Maquinaria o equipos", "Dinero o valores", "Otra cosa"] },
      { k: "operacion", t: "¿La empresa puede seguir operando?", op: ["Sí", "En parte", "No"] },
    ],
    docs: ["Fotos de los daños", "Facturas o inventario de lo afectado", "Denuncia o informe, si aplica"] },
  { k: "tercero", n: "Un tercero me reclama por un daño", ramos: ["Responsabilidad civil", "Empresarial", "Cumplimiento"],
    preguntas: [{ k: "reclamo", t: "¿Ya recibiste una reclamación escrita o una demanda?", op: SI_NO }],
    docs: ["Reclamación o demanda, si la recibiste", "Fotos o soportes de lo que pasó"] },
  { k: "otro", n: "Otra cosa", ramos: [], preguntas: [], docs: ["Fotos o documentos que ayuden a entender lo que pasó"] },
];
// Cotizaciones: las opciones que se ofrecen. Propuesta para validar con quien cotiza salud y vida.
const QUIEN = ["Yo", "Mi pareja", "Hijo o hija", "Papá o mamá", "Otra persona"];
const SEXO = [["F", "Mujer"], ["M", "Hombre"]];
const BUSCA = [["poliza", "Póliza de salud"], ["prepagada", "Medicina prepagada"], ["complementario", "Plan complementario de mi EPS"], ["asesoria", "No sé, quiero que me asesoren"]];
const EPS = ["EPS Sura", "Nueva EPS", "Sanitas", "Salud Total", "Compensar", "Famisanar", "Coosalud", "Savia Salud", "Otra", "No tengo EPS"];
const CIUDADES = ["Medellín", "Envigado", "Itagüí", "Bello", "Sabaneta", "Rionegro", "Bogotá", "Cali", "Barranquilla", "Cartagena", "Bucaramanga", "Pereira", "Manizales"];
const FUMA = ["No", "Sí", "Prefiero decirlo después"];
const VALOR = ["$100 millones", "$200 millones", "$300 millones", "$500 millones", "Otro valor", "No sé, asesórenme"];
const PROTEGE = ["Mi pareja e hijos", "Mis hijos", "Mi pareja", "Mis papás", "Otra persona"];
const MAX_PERSONAS = 8;

const ERR = {
  cuando: "Revisa la fecha y la hora: no puede ser en el futuro.", lugar: "Dinos dónde pasó.", relato: "Cuéntanos un poco más: con una o dos frases basta.", tipo: "Elige qué pasó.",
  autoriza: "Para enviarlo necesitamos tu autorización.", tope: "ya subiste el máximo de archivos", cerrado: "ya está cerrado", grande: "pesa más de 8 MB",
  tipo_archivo: "solo recibimos fotos o PDF", red: "No pudimos enviarlo: revisa tu conexión a internet e inténtalo de nuevo. Lo que escribiste sigue aquí.", fallo: "Algo falló de nuestro lado. Inténtalo de nuevo en un momento.",
  personas: "Revisa la edad y el sexo de cada persona.", ciudad: "Dinos en qué ciudad viven.", busca: "Elige qué tipo de plan buscas.", edad: "Escribe tu edad en años: entre 18 y 85.", ocupacion: "Dinos a qué te dedicas.", elige: "Elige una opción.",
  razon: "Escribe el nombre de la empresa.", actividad: "Dinos a qué se dedica la empresa.", direccion: "Escribe la dirección del lugar que quieres asegurar.", bienes: "Marca al menos una cosa que quieras asegurar.",
};
const CHIP = { reportado: ["En revisión", "gris"], documentos: ["Faltan documentos", "ambar"], compania: ["En la aseguradora", "gris"], ajuste: ["En ajuste", "gris"], aprobado: ["Aprobado", "verde"], pagado: ["Pagado", "verde"], objetado: ["Objetado", "rojo"] };
const CHIP_COT = { revision: ["En revisión", "gris"], faltan_datos: ["Falta un dato tuyo", "ambar"], preparando: ["En preparación", "gris"], aseguradoras: ["En las aseguradoras", "gris"], presentada: ["Cotización lista", "verde"],
  expedicion: ["Expidiendo tu póliza", "verde"], expedida: ["Póliza expedida", "verde"], cerrada: ["Cerrada", "gris"] };

/* ---------- utilidades ---------- */
function h(etiqueta, atributos, ...hijos) {
  const el = document.createElement(etiqueta);
  for (const [k, v] of Object.entries(atributos || {})) {
    if (v === false || v == null) continue;
    if (k === "class") el.className = v;
    else if (k === "html") el.innerHTML = v; // solo los íconos fijos de abajo
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const hijo of hijos.flat(Infinity)) if (hijo != null && hijo !== false) el.append(hijo.nodeType ? hijo : document.createTextNode(String(hijo)));
  return el;
}
const svg = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const I = { ok: svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>'), mas: svg('<path d="M12 5v14M5 12h14"/>'), x: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
  pin: svg('<path d="M12 21s7-6.2 7-11a7 7 0 1 0-14 0c0 4.8 7 11 7 11z"/><circle cx="12" cy="10" r="2.5"/>') };
const ico = (k) => h("span", { class: "at-ico", "aria-hidden": "true", html: I[k] });
const botonWa = (texto, mensaje) => h("a", { class: "boton secundario", href: `https://wa.me/${WA}?text=${encodeURIComponent(mensaje)}`, target: "_blank", rel: "noopener noreferrer" }, texto);
const ahoraLocal = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);
const fechaHora = (iso) => iso ? new Date(iso).toLocaleString("es-CO", { day: "numeric", month: "long", hour: "numeric", minute: "2-digit" }) : "";
const fechaDia = (dia) => dia ? new Date(dia + "T12:00:00").toLocaleDateString("es-CO", { day: "numeric", month: "long", year: "numeric" }) : "";
const peso = (n) => n < 1048576 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1048576).toFixed(1).replace(".", ",")} MB`;
const cuantos = (n) => n === 1 ? "1 archivo" : `${n} archivos`;
const edadDe = (v) => /^\d{1,2}$/.test(String(v).trim()) ? +v : null; // años cumplidos, de 0 a 99
const miles = (v, cifras = 9) => { const d = String(v).replace(/\D/g, "").slice(0, cifras); return d ? Number(d).toLocaleString("es-CO") : ""; };

/* ---------- estado ---------- */
// clase: de qué es el enlace mientras el servidor no lo ha dicho (por la dirección). Sirve para los mensajes de un enlace que no abre.
let datos = null, vista = "", subiendo = false, paso = 0, clase = /\/cotizacion\//.test(location.pathname) ? "cotizacion" : "siniestro";
let r = { tipo: "", poliza_id: "", relato: "", cuando: "", lugar: "", gps: null, p: {}, autoriza: false, // siniestro
  personas: [{ quien: "Yo", edad: "", sexo: "" }], ciudad: "", busca: "", eps: "", plan: "", plan_cual: "", presupuesto: "", nota: "", // salud
  edad: "", ocupacion: "", fuma: "", valor: "", valor_otro: "", protege: "", credito: "", credito_con: "", // vida
  razon: "", nit: "", actividad: "", direccion: "", bienes: {}, medidas: [], siniestros: "", siniestros_cual: "", tiene: "", aseguradora: "", vence: "" }; // empresarial (bienes: lo marcado, con su valor)
const archivos = {}; // por documento pedido: los archivos elegidos (no se guardan en el celular: si se interrumpe, se eligen de nuevo)
const LLAVE = "vera-atencion:" + token;
const guarda = () => { try { localStorage.setItem(LLAVE, JSON.stringify({ r: { ...r, autoriza: false }, paso })); } catch { /* sin almacenamiento */ } };
function recupera() {
  try { const g = JSON.parse(localStorage.getItem(LLAVE) || "null"); if (g && g.r) { r = { ...r, ...g.r, p: g.r.p || {}, autoriza: false }; paso = Math.min(Math.max(+g.paso || 0, 0), FORM[datos.tipo].pasos.length - 1); } } catch { /* borrador dañado: se empieza de cero */ }
  r.personas = (Array.isArray(r.personas) && r.personas.length ? r.personas : [{}]).slice(0, MAX_PERSONAS).map((x) => ({ quien: x && QUIEN.includes(x.quien) ? x.quien : "Yo", edad: x && x.edad != null ? String(x.edad).replace(/\D/g, "").slice(0, 2) : "", sexo: x && (x.sexo === "F" || x.sexo === "M") ? x.sexo : "" }));
  r.bienes = r.bienes && typeof r.bienes === "object" && !Array.isArray(r.bienes) ? Object.fromEntries(BIENES.filter((b) => b in r.bienes).map((b) => [b, String(r.bienes[b] ?? "").replace(/\D/g, "").slice(0, 12)])) : {};
  r.medidas = Array.isArray(r.medidas) ? MEDIDAS.filter((m) => r.medidas.includes(m)) : [];
  if (datos.tipo !== "siniestro") return;
  if (!TIPOS.some((t) => t.k === r.tipo)) { r.tipo = ""; paso = 0; }
  if (r.poliza_id && !datos.polizas.some((p) => p.id === r.poliza_id)) r.poliza_id = "";
}
async function pedir(cuerpo) {
  const res = await fetch(API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...cuerpo, token }) });
  return res.json().catch(() => ({ error: "fallo" }));
}
function pinta(...nodos) {
  app.replaceChildren(...nodos.flat(Infinity).filter(Boolean));
  const t = app.querySelector("h1"); if (t) { t.tabIndex = -1; t.focus({ preventScroll: true }); }
  window.scrollTo(0, 0);
}
function mensaje(titulo, texto, accion) {
  vista = "mensaje";
  pinta(h("section", { class: "at-caja at-centro" }, h("h1", {}, titulo), h("p", { class: "at-texto" }, texto),
    accion || botonWa("Escríbenos por WhatsApp", clase === "cotizacion" ? "Hola, necesito ayuda con el enlace de mi cotización." : "Hola, necesito ayuda con el enlace de mi siniestro.")));
}

/* ---------- campos ---------- */
function opciones(nombre, titulo, lista, valor, alCambiar, corta) { // corta: true reparte las opciones en columnas; "dos", en dos columnas iguales
  return h("fieldset", { id: "f-" + nombre }, h("legend", {}, titulo),
    h("div", { class: "at-ops" + (corta ? ` ${corta === true ? "corta" : corta}` : "") }, lista.map(([v, t]) => h("label", { class: "at-op" },
      h("input", { type: "radio", name: nombre, value: v, checked: v === valor, onchange: () => alCambiar(v) }), h("span", {}, t)))));
}
function campo(nombre, titulo, atributos, ayuda) {
  const id = "c-" + nombre, { area, value, ...resto } = atributos;
  const el = h(area ? "textarea" : "input", { id, name: nombre, ...resto, value: area ? null : value, "aria-describedby": ayuda ? id + "-a" : null });
  if (area) el.value = value || "";
  return h("div", { class: "at-campo", id: "f-" + nombre }, h("label", { for: id }, titulo), el, ayuda ? h("p", { class: "at-ayuda", id: id + "-a" }, ayuda) : null);
}
function lista(nombre, titulo, valores, valor, alCambiar, vacia) {
  const id = "c-" + nombre;
  return h("div", { class: "at-campo", id: "f-" + nombre }, h("label", { for: id }, titulo),
    h("select", { id, name: nombre, onchange: (e) => alCambiar(e.target.value) }, vacia ? h("option", { value: "" }, vacia) : null, valores.map((o) => h("option", { value: o, selected: o === valor }, o))));
}
// Una pregunta de opciones con un campo que aparece según la respuesta (¿cuál?, ¿con quién?).
function conDetalle(pregunta, cuando, detalle) {
  const extra = h("div", {}); let visto = null;
  const pintar = () => { const v = !!cuando(); if (v !== visto) { visto = v; extra.replaceChildren(...(v ? [detalle()] : [])); } };
  pintar(); pregunta.append(extra); pregunta.addEventListener("change", pintar);
  return pregunta;
}
const escribe = (k) => (e) => { r[k] = e.target.value; guarda(); };
const elige = (k) => (v) => { r[k] = v; guarda(); };
function marcar(nombre, texto, foco) { // foco: el campo que recibe el cursor, si no es el primero del grupo
  const f = document.getElementById("f-" + nombre); if (!f) return;
  f.classList.add("at-mal");
  let e = f.querySelector(":scope > .at-err"); if (!e) { e = h("p", { class: "at-err", role: "alert" }); f.append(e); }
  e.textContent = texto;
  const c = (foco && document.getElementById(foco)) || f.querySelector("input, textarea, select"); if (c) c.focus({ preventScroll: true });
  f.scrollIntoView({ block: "center" });
}
const limpia = (f) => { f.classList.remove("at-mal"); const e = f.querySelector(":scope > .at-err"); if (e) e.remove(); };
const desmarcar = () => app.querySelectorAll(".at-mal").forEach(limpia);
const alCorregir = (e) => { const f = e.target.closest(".at-mal"); if (f) limpia(f); }; // el error se va en cuanto la persona corrige ese campo
const consentimiento = (para) => [h("div", { id: "f-autoriza" }, h("label", { class: "at-check" }, h("input", { type: "checkbox", checked: r.autoriza, onchange: (e) => { r.autoriza = e.target.checked; } }),
  h("span", {}, `Autorizo a Vera Seguros a usar estos datos${para}, según su `, h("a", { href: "/politica-tratamiento-datos.html", target: "_blank", rel: "noopener" }, "política de tratamiento de datos"), "."))),
  h("div", { id: "f-envio" })];

/* ---------- siniestro, paso 1: qué pasó ---------- */
const tipoSin = () => TIPOS.find((t) => t.k === r.tipo);
// Con qué seguro: si el enlace ya lo trae o el cliente solo tiene uno de ese ramo, no se pregunta.
function polizasPara(tipo) {
  if (datos.poliza || !tipo) return { fija: datos.poliza || null, lista: [] };
  const suyas = datos.polizas.filter((p) => tipo.ramos.includes(p.ramo));
  if (suyas.length === 1) return { fija: suyas[0], lista: [] };
  const todas = suyas.length ? suyas : datos.polizas;
  return { fija: null, lista: todas.length > 8 ? [] : todas };
}
function paso1() {
  const seguro = h("div", { id: "at-seguro" });
  const pintaSeguro = () => {
    const { fija, lista: varias } = polizasPara(tipoSin());
    if (fija && !datos.poliza) r.poliza_id = fija.id;
    seguro.replaceChildren(...(fija ? [h("p", { class: "at-fijo" }, "Seguro: ", h("b", {}, fija.texto))]
      : varias.length ? [opciones("poliza", "¿Con cuál seguro?", [...varias.map((p) => [p.id, p.texto]), ["", "No estoy seguro"]], r.poliza_id, elige("poliza_id"))] : []));
  };
  pintaSeguro();
  return [
    opciones("tipo", "Elige lo que más se parece", TIPOS.map((t) => [t.k, t.n]), r.tipo, (v) => { r.tipo = v; r.p = {}; r.poliza_id = ""; pintaSeguro(); guarda(); }),
    seguro,
    campo("relato", "Cuéntanos con tus palabras qué pasó", { area: true, value: r.relato, rows: 5, maxlength: 4000, oninput: escribe("relato") },
      "Puedes dictarlo con el micrófono del teclado. No incluyas diagnósticos ni historia clínica."),
  ];
}

/* ---------- siniestro, paso 2: cuándo y dónde ---------- */
function pregunta(q) {
  const extra = h("div", {});
  const pintaExtra = () => { const m = q.mas && q.mas[r.p[q.k]]; extra.replaceChildren(...(m ? [campo(m.k, m.t, { type: "text", value: r.p[m.k] || "", maxlength: 120, oninput: (e) => { r.p[m.k] = e.target.value; guarda(); } })] : [])); };
  const f = opciones(q.k, q.t, q.op.map((o) => [o, o]), r.p[q.k], (v) => { r.p[q.k] = v; guarda(); pintaExtra(); }, true);
  pintaExtra(); f.append(extra);
  return f;
}
function paso2() {
  const aviso = h("p", { class: "at-ayuda", role: "status" }, r.gps ? "Ubicación guardada." : "");
  const ubicar = () => {
    if (!navigator.geolocation) { aviso.textContent = "Este celular no comparte la ubicación. Escribe la dirección o un punto de referencia."; return; }
    aviso.textContent = "Buscando tu ubicación…";
    navigator.geolocation.getCurrentPosition((p) => { r.gps = { lat: p.coords.latitude, lon: p.coords.longitude, m: p.coords.accuracy }; guarda(); aviso.textContent = "Ubicación guardada. Escribe también la dirección o un punto de referencia."; },
      () => { aviso.textContent = "No pudimos leer tu ubicación. Escribe la dirección o un punto de referencia."; }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 });
  };
  return [
    campo("cuando", "¿Cuándo pasó?", { type: "datetime-local", value: r.cuando, max: ahoraLocal(), oninput: escribe("cuando") }, "Fecha y hora. Si no recuerdas la hora exacta, pon una aproximada."),
    campo("lugar", "¿Dónde pasó?", { type: "text", value: r.lugar, maxlength: 300, placeholder: "Dirección o punto de referencia, y ciudad", oninput: escribe("lugar") }),
    h("div", { class: "at-campo" }, h("button", { type: "button", class: "boton secundario chico", onclick: ubicar }, ico("pin"), "Sigo en el lugar: usar mi ubicación"), aviso),
    tipoSin().preguntas.map(pregunta),
  ];
}

/* ---------- siniestro, paso 3: fotos y documentos ---------- */
function revisar(elegidos) {
  const ok = [], mal = [];
  for (const f of elegidos) {
    const foto = /^image\//.test(f.type) || /\.(heic|heif)$/i.test(f.name), pdf = f.type === "application/pdf";
    if (!foto && !pdf) mal.push(`${f.name}: ${ERR.tipo_archivo}.`);
    else if (f.size > (pdf ? MAX : 5 * MAX)) mal.push(`${f.name}: ${ERR.grande}.`);
    else ok.push(f);
  }
  return { ok, mal: mal.join(" ") };
}
function ranura(d) {
  const puestos = h("ul", { class: "at-arch" }), mal = h("p", { class: "at-err", role: "alert", hidden: true });
  const pintar = () => puestos.replaceChildren(...(archivos[d] || []).map((f, i) => h("li", {}, h("span", {}, f.name), h("small", {}, peso(f.size)),
    h("button", { type: "button", class: "at-quita", "aria-label": `Quitar ${f.name}`, onclick: () => { archivos[d].splice(i, 1); pintar(); } }, ico("x")))));
  const entrada = h("input", { type: "file", accept: "image/*,application/pdf", multiple: true, "aria-label": `Agregar: ${d}`, onchange: (e) => {
    const x = revisar([...e.target.files]); e.target.value = "";
    archivos[d] = [...(archivos[d] || []), ...x.ok].slice(0, 10); mal.hidden = !x.mal; mal.textContent = x.mal; pintar();
  } });
  pintar();
  return h("div", { class: "at-doc" }, h("div", { class: "at-doc-cab" }, h("b", {}, d), h("span", { class: "boton secundario chico at-sube" }, ico("mas"), "Agregar", entrada)), puestos, mal);
}
function paso3() {
  return [
    h("p", { class: "at-texto" }, "Súbelos ahora si los tienes a la mano. Si no, puedes enviarlos después en este mismo enlace."),
    tipoSin().docs.map(ranura),
    consentimiento(" y documentos para atender mi siniestro y tramitarlo ante la aseguradora"),
  ];
}
const VALIDA = [
  () => !r.tipo ? ["tipo", ERR.tipo] : r.relato.trim().length < 10 ? ["relato", ERR.relato] : null,
  () => {
    if (!r.cuando) return ["cuando", "Dinos cuándo pasó. Si no recuerdas la hora exacta, pon una aproximada."];
    if (r.cuando > ahoraLocal()) return ["cuando", ERR.cuando];
    if (r.lugar.trim().length < 3) return ["lugar", ERR.lugar];
    const falta = tipoSin().preguntas.find((q) => !r.p[q.k]);
    return falta ? [falta.k, ERR.elige] : null;
  },
  () => r.autoriza ? null : ["autoriza", ERR.autoriza],
];
function cuerpoSiniestro() {
  const tipo = tipoSin();
  const respuestas = tipo.preguntas.flatMap((q) => { const v = r.p[q.k], m = q.mas && q.mas[v], extra = m ? (r.p[m.k] || "").trim() : ""; return [[q.t, v], ...(extra ? [[m.t, extra]] : [])]; });
  return { tipo: tipo.k, tipo_nombre: tipo.n, poliza_id: r.poliza_id || null, cuando: r.cuando, lugar: r.lugar, gps: r.gps, relato: r.relato, respuestas };
}

/* ---------- cotización de salud ---------- */
// Paso 1: quiénes se van a asegurar (edad y sexo de cada uno) y dónde viven. Con eso ya hay precio de referencia.
function saludQuien() {
  const caja = h("div", { id: "at-personas" });
  const mas = h("button", { type: "button", class: "boton secundario chico", onclick: () => { r.personas.push({ quien: r.personas.length === 1 ? "Mi pareja" : "Hijo o hija", edad: "", sexo: "" }); guarda(); pintar(r.personas.length - 1); } }, ico("mas"), "Agregar otra persona");
  const persona = (x, i) => h("fieldset", { class: "at-persona", id: "f-persona-" + i },
    h("legend", {}, r.personas.length > 1 ? `Persona ${i + 1}` : "Quién se va a asegurar"),
    r.personas.length > 1 ? h("button", { type: "button", class: "at-quita at-persona-x", "aria-label": `Quitar a la persona ${i + 1}`, onclick: () => { r.personas.splice(i, 1); guarda(); pintar(); } }, ico("x")) : null,
    h("div", { class: "at-dos" },
      h("div", { class: "at-campo" }, h("label", { for: "c-quien-" + i }, "¿Quién es?"),
        h("select", { id: "c-quien-" + i, onchange: (e) => { x.quien = e.target.value; guarda(); } }, QUIEN.map((q) => h("option", { value: q, selected: q === x.quien }, q)))),
      h("div", { class: "at-campo" }, h("label", { for: "c-edad-" + i }, "Edad (años)"),
        h("input", { id: "c-edad-" + i, type: "text", inputmode: "numeric", pattern: "[0-9]*", maxlength: 2, autocomplete: "off", value: x.edad, oninput: (e) => { x.edad = e.target.value = e.target.value.replace(/\D/g, ""); guarda(); } }))),
    opciones("sexo-" + i, "Sexo", SEXO, x.sexo, (v) => { x.sexo = v; guarda(); }, true));
  function pintar(foco) {
    caja.replaceChildren(...r.personas.map(persona));
    mas.hidden = r.personas.length >= MAX_PERSONAS;
    if (foco != null) { const e = document.getElementById("c-edad-" + foco); if (e) { e.focus({ preventScroll: true }); e.scrollIntoView({ block: "center" }); } }
  }
  pintar();
  return [caja, h("div", { class: "at-campo" }, mas),
    campo("ciudad", "¿En qué ciudad viven?", { type: "text", value: r.ciudad, maxlength: 80, list: "at-ciudades", autocomplete: "address-level2", oninput: escribe("ciudad") }),
    h("datalist", { id: "at-ciudades" }, CIUDADES.map((c) => h("option", { value: c })))];
}
// Paso 2: qué buscan. Solo esa pregunta es obligatoria; lo demás ayuda a afinar.
function saludBusca() {
  return [
    opciones("busca", "¿Qué tipo de plan buscas?", BUSCA, r.busca, elige("busca")),
    lista("eps", "¿A qué EPS están afiliados? (opcional)", EPS, r.eps, elige("eps"), "Elige…"),
    conDetalle(opciones("plan", "¿Tienen hoy un plan adicional de salud? (opcional)", SI_NO.map((o) => [o, o]), r.plan, elige("plan"), true), () => r.plan === "Sí",
      () => campo("plan_cual", "¿Cuál plan y con qué compañía?", { type: "text", value: r.plan_cual, maxlength: 120, oninput: escribe("plan_cual") })),
    campo("presupuesto", "Presupuesto mensual aproximado (opcional)", { type: "text", inputmode: "numeric", value: miles(r.presupuesto), maxlength: 12, placeholder: "Ej.: 400.000", autocomplete: "off",
      oninput: (e) => { r.presupuesto = e.target.value.replace(/\D/g, "").slice(0, 9); e.target.value = miles(r.presupuesto); guarda(); } }, "En pesos, para todas las personas."),
    campo("nota", "¿Algo más que debamos saber? (opcional)", { area: true, value: r.nota, rows: 3, maxlength: 1500, oninput: escribe("nota") },
      "Por ejemplo, una clínica o un médico que quieras tener. No escribas enfermedades ni diagnósticos: eso se le declara a la aseguradora al contratar."),
    consentimiento(" para preparar mi cotización de salud y pedirla a las aseguradoras"),
  ];
}
const VALIDA_SALUD = [
  () => {
    for (const [i, x] of r.personas.entries()) {
      if (edadDe(x.edad) == null) return ["persona-" + i, "Escribe la edad en años cumplidos. Si es un bebé, pon 0.", "c-edad-" + i];
      if (!x.sexo) return ["sexo-" + i, "Elige si es mujer u hombre."];
    }
    return r.ciudad.trim().length < 2 ? ["ciudad", ERR.ciudad] : null;
  },
  () => !r.busca ? ["busca", ERR.busca] : r.autoriza ? null : ["autoriza", ERR.autoriza],
];
const refSalud = () => ({ personas: r.personas.map((x) => ({ edad: edadDe(x.edad), sexo: x.sexo })), ciudad: r.ciudad, busca: r.busca });
const cuerpoSalud = () => ({ clase: "cotizacion_salud", personas: r.personas.map((x) => ({ quien: x.quien, edad: edadDe(x.edad), sexo: x.sexo })), ciudad: r.ciudad.trim(), busca: r.busca, nota: r.nota,
  respuestas: [["EPS", r.eps], ["¿Tienen hoy un plan adicional de salud?", r.plan === "Sí" && r.plan_cual.trim() ? `Sí: ${r.plan_cual.trim()}` : r.plan],
    ["Presupuesto mensual aproximado", miles(r.presupuesto) ? "$" + miles(r.presupuesto) : ""]].filter(([, v]) => v) });

/* ---------- cotización de vida ---------- */
function vidaTi() {
  return [
    campo("edad", "¿Cuántos años tienes?", { type: "text", inputmode: "numeric", pattern: "[0-9]*", maxlength: 2, autocomplete: "off", value: r.edad, oninput: (e) => { r.edad = e.target.value = e.target.value.replace(/\D/g, ""); guarda(); } }),
    campo("ocupacion", "¿A qué te dedicas?", { type: "text", value: r.ocupacion, maxlength: 80, placeholder: "Tu ocupación u oficio", autocomplete: "organization-title", oninput: escribe("ocupacion") }),
    opciones("fuma", "¿Fumas?", FUMA.map((o) => [o, o]), r.fuma, elige("fuma"), true),
    h("p", { class: "at-ayuda at-campo" }, "No preguntamos por enfermedades: la declaración de salud la pide la aseguradora al contratar."),
  ];
}
function vidaProteger() {
  return [
    conDetalle(opciones("valor", "¿Cuánto quieres dejar asegurado?", VALOR.map((o) => [o, o]), r.valor, elige("valor"), "dos"), () => r.valor === "Otro valor",
      () => campo("valor_otro", "¿Cuánto?", { type: "text", value: r.valor_otro, maxlength: 40, placeholder: "Ej.: $150 millones", oninput: escribe("valor_otro") })),
    opciones("protege", "¿A quién quieres proteger?", PROTEGE.map((o) => [o, o]), r.protege, elige("protege"), "dos"),
    conDetalle(opciones("credito", "¿Este seguro respalda un crédito?", SI_NO.map((o) => [o, o]), r.credito, elige("credito"), true), () => r.credito === "Sí",
      () => campo("credito_con", "¿Con qué banco o entidad? (opcional)", { type: "text", value: r.credito_con, maxlength: 80, oninput: escribe("credito_con") })),
    campo("nota", "¿Algo más que debamos saber? (opcional)", { area: true, value: r.nota, rows: 3, maxlength: 1500, oninput: escribe("nota") }, "No escribas enfermedades ni diagnósticos."),
    consentimiento(" para preparar mi cotización de vida y pedirla a las aseguradoras"),
  ];
}
const VALIDA_VIDA = [
  () => { const e = edadDe(r.edad); return e == null || e < 18 || e > 85 ? ["edad", ERR.edad] : r.ocupacion.trim().length < 2 ? ["ocupacion", ERR.ocupacion] : !r.fuma ? ["fuma", ERR.elige] : null; },
  () => !r.valor ? ["valor", ERR.elige] : r.valor === "Otro valor" && r.valor_otro.trim().length < 2 ? ["valor_otro", "Escribe el valor que quieres asegurar."]
    : !r.protege ? ["protege", ERR.elige] : !r.credito ? ["credito", ERR.elige] : r.autoriza ? null : ["autoriza", ERR.autoriza],
];
const cuerpoVida = () => ({ clase: "cotizacion_vida", edad: edadDe(r.edad), ocupacion: r.ocupacion.trim(), valor: r.valor === "Otro valor" ? r.valor_otro.trim() : r.valor, nota: r.nota,
  respuestas: [["¿Fumas?", r.fuma], ["¿A quién quieres proteger?", r.protege], ["¿Este seguro respalda un crédito?", r.credito === "Sí" && r.credito_con.trim() ? `Sí, con ${r.credito_con.trim()}` : r.credito]].filter(([, v]) => v) });

/* ---------- cotización empresarial ---------- */
// Tres pasos: la empresa y el lugar, qué se asegura y por cuánto, y la póliza actual. La carátula que suba la lee después el CRM,
// así que aquí no se le pide copiar coberturas ni valores de esa póliza.
const BIENES = ["Edificio o local", "Muebles, equipos y contenidos", "Maquinaria", "Mercancías o inventario"];
const MEDIDAS = ["Alarma monitoreada", "Cámaras", "Vigilancia", "Extintores", "Rejas o puerta de seguridad"];
const CARATULA = "Carátula de la póliza actual";
const casilla = (texto, marcada, alCambiar) => h("label", { class: "at-op casilla" }, h("input", { type: "checkbox", checked: marcada, onchange: (e) => alCambiar(e.target.checked) }), h("span", {}, texto));
function empresaDatos() {
  if (datos.empresa && !r.razon) r.razon = datos.nombre || ""; // el enlace es de una empresa del CRM: su nombre ya viene puesto
  return [
    campo("razon", "Nombre o razón social de la empresa", { type: "text", value: r.razon, maxlength: 120, autocomplete: "organization", oninput: escribe("razon") }),
    datos.empresa ? null : campo("nit", "NIT (opcional)", { type: "text", inputmode: "numeric", pattern: "[0-9]*", value: r.nit, maxlength: 12, autocomplete: "off", oninput: (e) => { r.nit = e.target.value = e.target.value.replace(/\D/g, ""); guarda(); } }, "Solo números."),
    campo("actividad", "¿A qué se dedica la empresa?", { type: "text", value: r.actividad, maxlength: 120, placeholder: "Ej.: panadería, taller, bodega", oninput: escribe("actividad") }),
    campo("direccion", "Dirección del lugar que quieres asegurar", { type: "text", value: r.direccion, maxlength: 160, autocomplete: "street-address", oninput: escribe("direccion") },
      "El local, la bodega o la oficina. Si son varias sedes, pon la principal y cuéntanos las demás al final."),
    campo("ciudad", "Ciudad", { type: "text", value: r.ciudad, maxlength: 80, list: "at-ciudades", autocomplete: "address-level2", oninput: escribe("ciudad") }),
    h("datalist", { id: "at-ciudades" }, CIUDADES.map((c) => h("option", { value: c }))),
  ];
}
function empresaBienes() {
  const fila = (que, i) => {
    const extra = h("div", {});
    const pintar = () => extra.replaceChildren(...(que in r.bienes ? [campo("valor-" + i, "Valor aproximado en pesos (opcional)", { type: "text", inputmode: "numeric", maxlength: 15, autocomplete: "off", placeholder: "Ej.: 300.000.000",
      "aria-label": `Valor aproximado en pesos de: ${que} (opcional)`, value: miles(r.bienes[que], 12), oninput: (e) => { r.bienes[que] = e.target.value.replace(/\D/g, "").slice(0, 12); e.target.value = miles(r.bienes[que], 12); guarda(); } })] : []));
    pintar();
    return h("div", { class: "at-bien-fila" }, casilla(que, que in r.bienes, (si) => { if (si) r.bienes[que] = ""; else delete r.bienes[que]; guarda(); pintar(); }), extra);
  };
  return [
    h("fieldset", { id: "f-bienes" }, h("legend", {}, "Marca lo que quieres asegurar"), h("div", { class: "at-ops" }, BIENES.map(fila)),
      h("p", { class: "at-ayuda" }, "El valor es lo que costaría reponerlo hoy. Si no lo sabes, déjalo en blanco: tu asesor te ayuda a calcularlo.")),
    h("fieldset", { id: "f-medidas" }, h("legend", {}, "¿Qué medidas de seguridad tiene? (opcional)"),
      h("div", { class: "at-ops pares" }, MEDIDAS.map((m) => casilla(m, r.medidas.includes(m), (si) => { r.medidas = MEDIDAS.filter((x) => x === m ? si : r.medidas.includes(x)); guarda(); })))),
    conDetalle(opciones("siniestros", "¿Ha tenido robos, incendios, daños u otros siniestros en los últimos 3 años?", SI_NO.map((o) => [o, o]), r.siniestros, elige("siniestros"), true), () => r.siniestros === "Sí",
      () => campo("siniestros_cual", "¿Qué pasó y cuánto costó, más o menos? (opcional)", { area: true, value: r.siniestros_cual, rows: 3, maxlength: 300, oninput: escribe("siniestros_cual") })),
  ];
}
function empresaPoliza() {
  return [
    conDetalle(opciones("tiene", "¿La empresa tiene hoy un seguro para esto?", SI_NO.map((o) => [o, o]), r.tiene, (v) => { r.tiene = v; if (v !== "Sí") delete archivos[CARATULA]; guarda(); }, true), () => r.tiene === "Sí",
      () => h("div", {},
        campo("aseguradora", "¿Con qué aseguradora? (opcional)", { type: "text", value: r.aseguradora, maxlength: 60, oninput: escribe("aseguradora") }),
        campo("vence", "¿Cuándo vence? (opcional)", { type: "text", value: r.vence, maxlength: 40, placeholder: "Ej.: marzo de 2027", oninput: escribe("vence") }),
        h("p", { class: "at-texto at-campo" }, "Si tienes la carátula de esa póliza, súbela en PDF o en foto: de ahí tomamos las coberturas y los valores, y no tienes que escribirlos."),
        ranura(CARATULA))),
    campo("nota", "¿Algo más que debamos saber? (opcional)", { area: true, value: r.nota, rows: 3, maxlength: 1500, oninput: escribe("nota") }, "Por ejemplo, otras sedes o algo que te preocupe especialmente."),
    consentimiento(" y documentos para preparar la cotización del seguro de mi empresa y pedirla a las aseguradoras"),
  ];
}
const VALIDA_EMPRESA = [
  () => r.razon.trim().length < 2 ? ["razon", ERR.razon] : r.actividad.trim().length < 3 ? ["actividad", ERR.actividad] : r.direccion.trim().length < 5 ? ["direccion", ERR.direccion] : r.ciudad.trim().length < 2 ? ["ciudad", "Dinos en qué ciudad queda."] : null,
  () => !BIENES.some((b) => b in r.bienes) ? ["bienes", ERR.bienes] : !r.siniestros ? ["siniestros", ERR.elige] : null,
  () => !r.tiene ? ["tiene", ERR.elige] : r.autoriza ? null : ["autoriza", ERR.autoriza],
];
const cuerpoEmpresa = () => ({ clase: "cotizacion_empresarial", razon: r.razon.trim(), nit: r.nit, actividad: r.actividad.trim(), direccion: r.direccion.trim(), ciudad: r.ciudad.trim(), nota: r.nota,
  bienes: BIENES.filter((b) => b in r.bienes).map((que) => ({ que, valor: Number(r.bienes[que]) || null })),
  respuestas: [["Medidas de seguridad", r.medidas.join(", ") || "No marcó ninguna"],
    ["¿Ha tenido siniestros en los últimos 3 años?", r.siniestros === "Sí" && r.siniestros_cual.trim() ? `Sí: ${r.siniestros_cual.trim()}` : r.siniestros],
    ["¿Tiene hoy un seguro para esto?", r.tiene === "Sí" ? ["Sí", r.aseguradora.trim() && `con ${r.aseguradora.trim()}`, r.vence.trim() && `vence ${r.vence.trim()}`].filter(Boolean).join(", ") : r.tiene]].filter(([, v]) => v) });

/* ---------- el formulario ---------- */
// Cada tipo de enlace: sus pasos, sus validaciones, lo que envía y a qué paso volver si el servidor rechaza un dato.
const FORM = {
  siniestro: { sobre: "Reporta tu siniestro", entrada: "Cuéntanos lo que pasó. Son tres pasos y toma unos dos minutos.", enviar: "Enviar aviso",
    pasos: [["¿Qué pasó?", paso1], ["¿Cuándo y dónde?", paso2], ["Fotos y documentos", paso3]], valida: VALIDA, cuerpo: cuerpoSiniestro,
    donde: { cuando: [1, "cuando"], lugar: [1, "lugar"], relato: [0, "relato"], tipo: [0, "tipo"] } },
  cotizacion_salud: { sobre: "Cotiza tu seguro de salud", entrada: "Son dos pasos y toma un minuto. No preguntamos por enfermedades.", enviar: "Pedir cotización",
    pasos: [["¿Para quién es?", saludQuien], ["¿Qué buscas?", saludBusca]], valida: VALIDA_SALUD, cuerpo: cuerpoSalud,
    donde: { personas: [0, "persona-0"], ciudad: [0, "ciudad"], busca: [1, "busca"] } },
  cotizacion_vida: { sobre: "Cotiza tu seguro de vida", entrada: "Son dos pasos y toma un minuto. No preguntamos por enfermedades.", enviar: "Pedir cotización",
    pasos: [["Sobre ti", vidaTi], ["¿Qué quieres proteger?", vidaProteger]], valida: VALIDA_VIDA, cuerpo: cuerpoVida,
    donde: { edad: [0, "edad"], ocupacion: [0, "ocupacion"] } },
  cotizacion_empresarial: { sobre: "Cotiza el seguro de tu empresa", entrada: "Son tres pasos y toma unos tres minutos. Si la empresa ya tiene póliza, ten la carátula a la mano.", enviar: "Pedir cotización",
    pasos: [["Tu empresa", empresaDatos], ["¿Qué quieres asegurar?", empresaBienes], ["Tu póliza actual", empresaPoliza]], valida: VALIDA_EMPRESA, cuerpo: cuerpoEmpresa,
    donde: { razon: [0, "razon"], actividad: [0, "actividad"], direccion: [0, "direccion"], ciudad: [0, "ciudad"], bienes: [1, "bienes"] }, err: { ciudad: "Dinos en qué ciudad queda." } },
};
function formulario() {
  vista = "formulario";
  const F = FORM[datos.tipo], total = F.pasos.length, n = paso + 1;
  pinta(
    h("div", { class: "at-saludo" }, h("p", { class: "sobretitulo" }, F.sobre), h("h1", {}, F.pasos[paso][0]),
      paso === 0 ? h("p", { class: "at-texto" }, `${datos.nombre && !datos.empresa ? `Hola, ${datos.nombre}. ` : ""}${F.entrada}`) : null),
    h("div", { class: "at-avance" }, h("span", {}, `Paso ${n} de ${total}`), h("progress", { value: n, max: total, "aria-label": `Paso ${n} de ${total}` })),
    h("form", { class: "at-caja", novalidate: true, oninput: alCorregir, onchange: alCorregir, onsubmit: (e) => { e.preventDefault(); seguir(); } }, F.pasos[paso][1](),
      h("div", { class: "at-acc" }, paso ? h("button", { type: "button", class: "boton secundario", onclick: () => { paso--; guarda(); formulario(); } }, "Atrás") : null,
        h("button", { type: "submit", class: "boton primario", id: "at-seguir" }, n === total ? F.enviar : "Seguir"))));
}
function seguir() {
  desmarcar();
  const F = FORM[datos.tipo], mal = F.valida[paso]();
  if (mal) return marcar(...mal);
  if (paso < F.pasos.length - 1) { paso++; guarda(); return formulario(); }
  enviar();
}
async function enviar() {
  const F = FORM[datos.tipo], b = document.getElementById("at-seguir");
  b.disabled = true; b.textContent = "Enviando…";
  let res;
  try { res = await pedir({ accion: "enviar", ...F.cuerpo(), autoriza: true }); }
  catch { res = { error: "red" }; }
  if (res.ok) { try { localStorage.removeItem(LLAVE); } catch { /* nada */ } return recibido(res); }
  if (res.error === "no" || res.error === "vencido") return abrir();
  const donde = F.donde[res.error];
  if (donde) { paso = donde[0]; formulario(); return marcar(donde[1], (F.err && F.err[res.error]) || ERR[res.error]); }
  b.disabled = false; b.textContent = F.enviar;
  marcar(res.error === "autoriza" ? "autoriza" : "envio", ERR[res.error] || ERR.fallo);
}

/* ---------- archivos ---------- */
// Las fotos grandes se reducen antes de subir (2.000 px, JPEG): suben rápido con datos del celular y siguen sirviendo para el ajuste.
async function liviano(f) {
  if (!/^image\//.test(f.type) || f.size < 700 * 1024) return f;
  try {
    const img = await createImageBitmap(f), k = Math.min(1, 2000 / Math.max(img.width, img.height)), c = document.createElement("canvas");
    c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    const b = await new Promise((ok) => c.toBlob(ok, "image/jpeg", 0.82));
    return b && b.size < f.size ? b : f;
  } catch { return f; }
}
async function subir(pendientes, avance) {
  const fallas = [];
  for (let i = 0; i < pendientes.length; i++) {
    avance(i);
    const { archivo, etiqueta } = pendientes[i];
    try {
      const cuerpo = await liviano(archivo);
      if (cuerpo.size > MAX) throw new Error("grande");
      const res = await fetch(API, { method: "POST", body: cuerpo, headers: { "Content-Type": "application/octet-stream", "x-enlace": token, "x-nombre": encodeURIComponent(archivo.name), "x-etiqueta": encodeURIComponent(etiqueta) } });
      const j = await res.json().catch(() => ({}));
      if (!j.ok) throw new Error(j.error === "tipo" ? "tipo_archivo" : j.error || "fallo");
    } catch (e) { fallas.push({ archivo, etiqueta, motivo: e.message }); }
  }
  if (fallas.length < pendientes.length) await pedir({ accion: "listo" }).catch(() => null);
  return fallas;
}
async function subirTodo(pendientes, zona) {
  subiendo = true;
  const barra = h("progress", { max: pendientes.length, value: 0 }), texto = h("p", {});
  zona.replaceChildren(texto, barra);
  const fallas = await subir(pendientes, (i) => { texto.textContent = `Subiendo ${i + 1} de ${pendientes.length}…`; barra.value = i; });
  subiendo = false;
  const bien = pendientes.length - fallas.length;
  zona.replaceChildren(...[bien ? h("p", {}, `${cuantos(bien)} ${bien === 1 ? "recibido" : "recibidos"}.`) : null,
    fallas.length ? h("p", { class: "at-err" }, `No pudimos subir ${cuantos(fallas.length)}: ${fallas.map((f) => `${f.archivo.name} (${ERR[f.motivo] && f.motivo !== "fallo" ? ERR[f.motivo] : "falló la conexión"})`).join(", ")}.`) : null,
    fallas.length ? h("button", { type: "button", class: "boton secundario chico", onclick: () => subirTodo(fallas, zona) }, "Intentar de nuevo") : null].filter(Boolean));
  return fallas;
}

/* ---------- precios de referencia de salud ---------- */
// Las mismas tablas y el mismo cálculo del comparador de la web (atencion/tarifas-salud.js, generado por tools/tarifas-salud.mjs).
// Por nivel de plan: lo que suman todas las personas en el plan más económico y en el más costoso. Un plan que no recibe a alguna por edad no cuenta.
let tarifas = null;
const cargarTarifas = () => tarifas || (tarifas = new Promise((listo) => {
  const s = document.createElement("script"); s.src = new URL("tarifas-salud.js?v=1", BASE).href;
  s.onload = () => listo(window.VERA_SALUD || null); s.onerror = () => listo(null); document.head.append(s);
}));
async function referencia(ref) {
  const personas = ref && Array.isArray(ref.personas) ? ref.personas.filter((x) => x && Number.isInteger(x.edad) && (x.sexo === "F" || x.sexo === "M")) : [];
  if (!personas.length || personas.length !== ref.personas.length) return null;
  const S = await cargarTarifas(); if (!S) return null;
  const ciudad = String(ref.ciudad || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const filas = S.NIVELES.filter((n) => ref.busca === "poliza" ? n.k !== "mp" : ref.busca === "prepagada" ? n.k === "mp" : true).map((n) => {
    const totales = n.planes.map((p) => { let suma = 0; for (const x of personas) { const q = S.cotizar(p.t, x.edad, ciudad, p.c, x.sexo); if (q.price == null) return null; suma += q.price; } return suma; }).filter((v) => v != null);
    return totales.length ? { titulo: n.t, min: Math.min(...totales), max: Math.max(...totales), planes: totales.length } : null;
  }).filter(Boolean);
  if (!filas.length) return null;
  const pesos = (v) => "$" + (Math.round(v / 1000) * 1000).toLocaleString("es-CO"), n = personas.length;
  return h("section", { class: "at-caja" }, h("h2", {}, "Precios de referencia"),
    h("p", { class: "at-texto" }, `Lo que pagarían al mes ${n === 1 ? "por una persona de esa edad" : `por las ${n} personas`}, antes de IVA, según las tablas de precios que publicamos en la web.`),
    h("dl", { class: "at-datos at-precios" }, filas.map((f) => h("div", {}, h("dt", {}, f.titulo, h("small", {}, f.planes === 1 ? "1 plan" : `${f.planes} planes`)),
      h("dd", {}, pesos(f.min) === pesos(f.max) ? pesos(f.min) : `${pesos(f.min)} a ${pesos(f.max)}`)))),
    h("p", { class: "at-ayuda" }, "Son precios de referencia, no una cotización en firme: tu asesor te confirma el valor exacto de cada plan. ",
      h("a", { href: "/seguros/salud/", target: "_blank", rel: "noopener" }, "Ver el comparador completo")));
}
// Se agrega cuando llega, sin frenar la pantalla; si la persona ya pasó a otra vista, no se pinta.
const ponReferencia = (ref, enVista, antes) => referencia(ref).then((t) => { if (t && vista === enVista) antes && antes.isConnected ? antes.before(t) : app.append(t); }).catch(() => null);

/* ---------- aviso o solicitud recibida ---------- */
async function recibido(res) {
  vista = "recibido";
  const cot = datos.tipo !== "siniestro", sube = !cot || datos.tipo === "cotizacion_empresarial";
  const pendientes = !sube ? [] : Object.entries(archivos).flatMap(([etiqueta, fs]) => fs.map((archivo) => ({ archivo, etiqueta })));
  const zona = h("div", { class: "at-sub", role: "status" });
  const ver = h("button", { type: "button", class: "boton primario ancho", disabled: pendientes.length > 0, onclick: abrir }, cot ? "Ver en qué va mi cotización" : "Ver el estado de mi caso");
  pinta(h("section", { class: "at-caja at-centro" }, h("div", { class: "at-bien" }, ico("ok")), h("h1", {}, cot ? "Recibimos tu solicitud" : "Recibimos tu aviso"),
    res.numero ? [h("p", { class: "at-texto at-junto" }, cot ? "Número de tu solicitud" : "Número de tu caso"), h("p", { class: "at-num" }, `V-${res.numero}`)] : null,
    h("p", { class: "at-texto" }, res.atiende ? `Te atiende ${res.atiende}, del equipo de Vera Seguros.` : cot ? "El equipo de Vera Seguros ya tiene tu solicitud." : "El equipo de Vera Seguros ya tiene tu caso.",
      cot ? " Te contacta con la cotización formal." : ""),
    zona, h("p", { class: "at-ayuda" }, cot ? `Guarda este enlace: aquí ves en qué va tu cotización${sube ? " y puedes subir más documentos" : ""}.` : "Guarda este enlace: aquí ves en qué va tu caso y puedes subir más documentos."), ver));
  if (datos.tipo === "cotizacion_salud") ponReferencia(refSalud(), "recibido");
  if (pendientes.length) { await subirTodo(pendientes, zona); ver.disabled = false; }
}

/* ---------- en qué va el caso ---------- */
const VOZ = { hecha: "Hecho", curso: "En curso", falta: "Pendiente", mal: "No aprobado" };
const linea = (pasos) => h("ol", { class: "at-linea" }, pasos.map((e) => h("li", { class: e.como },
  h("span", { class: "at-punto", "aria-hidden": "true", html: e.como === "hecha" ? I.ok : e.como === "mal" ? I.x : "" }), h("b", {}, e.t, h("span", { class: "sr" }, ` (${VOZ[e.como]})`)), e.nota ? h("span", { class: "at-nota" }, e.nota) : null)));
const dato = (k, v) => v ? h("div", {}, h("dt", {}, k), h("dd", {}, v)) : null;
function etapas(d) {
  const c = d.caso, n = { reportado: 1, documentos: 1, compania: 3, ajuste: 3, aprobado: 5, pagado: 6, objetado: 4 }[c.estado] || 1, objetado = c.estado === "objetado";
  const dia = (e) => { const x = c.etapas.find((y) => y.estado === e); return x ? fechaHora(x.cuando) : ""; };
  const ajustador = c.ajustador ? `Ajustador: ${c.ajustador.nombre}${c.ajustador.telefono ? `, tel. ${c.ajustador.telefono}` : ""}.` : "";
  return [
    ["Aviso recibido", fechaHora(d.recibido)],
    ["Revisión de Vera", n > 1 ? "Revisamos tu póliza y lo que enviaste." : c.estado === "documentos" ? "Nos faltan documentos para radicar tu caso. Súbelos aquí abajo." : "Estamos revisando tu póliza y lo que enviaste."],
    ["Radicado en la aseguradora", n >= 3 ? [fechaDia(c.fecha_radicado), c.radicado ? `N.º de radicado: ${c.radicado}` : ""].filter(Boolean).join(" · ") : ""],
    ["Ajuste", n === 3 ? `${c.estado === "ajuste" ? "La aseguradora está evaluando el daño." : "La aseguradora recibió tu caso y va a evaluarlo."} ${ajustador}`.trim() : n > 3 ? ajustador : ""],
    [objetado ? "Decisión: objetado" : "Decisión", objetado ? `La aseguradora objetó la reclamación. ${d.atiende || "Tu asesor"} te explica los motivos y las opciones.` : n >= 5 ? ["Aprobado", dia("aprobado")].filter(Boolean).join(" · ") : ""],
    ["Pago", c.estado === "pagado" ? `Pagado${c.fecha_pago ? ` el ${fechaDia(c.fecha_pago)}` : ""}. Caso cerrado.` : n === 5 ? "Falta el pago de la aseguradora." : ""],
  ].map(([t, nota], i) => ({ t, nota, como: objetado && i === 4 ? "mal" : i < n ? "hecha" : i === n && !objetado ? "curso" : "falta" }));
}
// Subir más archivos después de enviado; al terminar bien se vuelve a pintar el estado con la lista al día.
const masArchivos = (titulo, zona) => h("span", { class: "boton secundario at-sube" }, ico("mas"), titulo, h("input", { type: "file", accept: "image/*,application/pdf", multiple: true, "aria-label": titulo, onchange: async (e) => {
  const x = revisar([...e.target.files]); e.target.value = "";
  if (x.mal) zona.replaceChildren(h("p", { class: "at-err", role: "alert" }, x.mal));
  if (x.ok.length && !(await subirTodo(x.ok.slice(0, 10).map((archivo) => ({ archivo, etiqueta: "" })), zona)).length) abrir();
} }));
function estado(d) {
  vista = "estado";
  const c = d.caso, [texto, color] = CHIP[c.estado] || ["En curso", "gris"], zona = h("div", { class: "at-sub", role: "status" });
  const agregar = c.abierto ? masArchivos("Agregar fotos o documentos", zona) : null;
  pinta(
    h("div", { class: "at-saludo" }, h("p", { class: "sobretitulo" }, "Tu siniestro"), h("h1", {}, d.numero ? `Caso V-${d.numero}` : "Tu caso"), h("p", {}, h("span", { class: "chip " + color }, texto))),
    h("section", { class: "at-caja" }, h("h2", {}, "En qué va"), linea(etapas(d))),
    h("section", { class: "at-caja" }, h("h2", {}, "Tu caso"), h("dl", { class: "at-datos" }, dato("Qué pasó", c.que), dato("Seguro", c.poliza), dato("Te atiende", d.atiende))),
    h("section", { class: "at-caja" }, h("h2", {}, "Fotos y documentos"),
      c.archivos.length ? h("ul", { class: "at-arch at-largo" }, c.archivos.map((a) => h("li", {}, h("span", {}, a.nombre)))) : h("p", { class: "at-texto" }, "Todavía no has subido archivos."), agregar, zona),
    h("section", { class: "at-caja at-centro" }, h("p", { class: "at-texto" }, "¿Tienes una duda sobre tu caso?"), botonWa("Escríbenos por WhatsApp", `Hola, escribo por mi caso${d.numero ? ` V-${d.numero}` : ""}.`),
      h("p", { class: "at-ayuda" }, "Guarda este enlace para volver a ver tu caso. No lo compartas.")));
}

/* ---------- en qué va la cotización ---------- */
// El estado lo calcula la base con la tarea de quien cotiza y la oportunidad: nadie lo mueve a mano.
function etapasCotizacion(d) {
  const e = d.caso.estado, quien = d.atiende || "Tu asesor";
  const hechas = { revision: 1, faltan_datos: 1, preparando: 2, aseguradoras: 2, presentada: 4, expedicion: 4, expedida: 5, cerrada: 1 }[e] || 1;
  return [
    ["Solicitud recibida", fechaHora(d.recibido)],
    ["Revisión de tus datos", e === "faltan_datos" ? `${quien} necesita un dato más de tu parte. Te escribe por WhatsApp.` : e === "revision" ? `${quien} está revisando lo que enviaste.` : ""],
    ["Cotización con las aseguradoras", e === "aseguradoras" ? "Pedimos tu cotización a las aseguradoras." : e === "preparando" ? `${quien} está preparando tu cotización.` : ""],
    ["Cotización lista", hechas >= 4 ? `${quien} ya te la presentó. Si no la has visto, escríbele.` : ""],
    ["Tu decisión", e === "presentada" ? "Cuando decidas, cuéntale a tu asesor." : e === "expedicion" ? "Estamos expidiendo tu póliza." : e === "expedida" ? "Tu póliza quedó expedida. Gracias por confiar en Vera Seguros."
      : e === "cerrada" ? "Cerramos esta solicitud. Si quieres retomarla, escríbenos." : ""],
  ].map(([t, nota], i) => ({ t, nota, como: i < hechas ? "hecha" : i === hechas && d.caso.abierto ? "curso" : "falta" }));
}
function estadoCotizacion(d) {
  vista = "estado";
  const c = d.caso, [texto, color] = CHIP_COT[c.estado] || ["En curso", "gris"], de = { cotizacion_vida: "de vida", cotizacion_empresarial: "empresarial" }[d.tipo] || "de salud";
  const zona = h("div", { class: "at-sub", role: "status" }), suyos = c.archivos || [];
  // Solo la empresarial lleva documentos: la carátula de la póliza actual y lo que quiera agregar mientras la solicitud siga abierta.
  const documentos = d.tipo !== "cotizacion_empresarial" ? null : h("section", { class: "at-caja" }, h("h2", {}, "Documentos"),
    suyos.length ? h("ul", { class: "at-arch at-largo" }, suyos.map((a) => h("li", {}, h("span", {}, a.nombre))))
      : h("p", { class: "at-texto" }, c.sube ? "Si tienes la carátula de tu póliza actual, súbela aquí: con ella no hay que escribir coberturas ni valores." : "No subiste documentos."),
    c.sube ? masArchivos("Agregar documentos", zona) : null, zona);
  const ayuda = h("section", { class: "at-caja at-centro" }, h("p", { class: "at-texto" }, c.estado === "presentada" ? "¿Ya decidiste o tienes una duda?" : "¿Tienes una duda sobre tu cotización?"),
    botonWa("Escríbenos por WhatsApp", `Hola, escribo por mi cotización ${de}${d.numero ? ` V-${d.numero}` : ""}.`), h("p", { class: "at-ayuda" }, "Guarda este enlace para volver a ver tu cotización. No lo compartas."));
  pinta(
    h("div", { class: "at-saludo" }, h("p", { class: "sobretitulo" }, `Tu cotización ${de}`), h("h1", {}, d.numero ? `Solicitud V-${d.numero}` : "Tu solicitud"), h("p", {}, h("span", { class: "chip " + color }, texto))),
    h("section", { class: "at-caja" }, h("h2", {}, "En qué va"), linea(etapasCotizacion(d))),
    h("section", { class: "at-caja" }, h("h2", {}, "Tu solicitud"), h("dl", { class: "at-datos" }, dato("Qué pediste", c.que), dato("Te atiende", d.atiende))),
    documentos, ayuda);
  if (c.ref && c.abierto) ponReferencia(c.ref, "estado", ayuda);
}

/* ---------- arranque ---------- */
async function abrir() {
  const otraVez = h("button", { type: "button", class: "boton primario", onclick: abrir }, "Intentar de nuevo");
  if (!token) return mensaje("Este enlace no está completo", "Ábrelo de nuevo desde el mensaje que te envió tu asesor. Si no lo encuentras, escríbenos.");
  let d;
  try { d = await pedir({ accion: "ver" }); } catch { return mensaje("No pudimos abrir tu enlace", "Revisa tu conexión a internet e inténtalo de nuevo.", otraVez); }
  if (d.tipo) { clase = d.tipo === "siniestro" ? "siniestro" : "cotizacion"; document.title = `${clase === "cotizacion" ? "Tu cotización" : "Tu caso"} · Vera Seguros`; }
  if (d.estado === "nuevo" && FORM[d.tipo]) { datos = d; recupera(); return formulario(); }
  if (d.estado === "enviado" && d.caso) return d.tipo === "siniestro" ? estado(d) : estadoCotizacion(d);
  if (d.estado === "vencido") return mensaje("Este enlace ya venció", "Pídele uno nuevo a tu asesor: te lo envía en un momento.");
  if (d.estado === "anulado" || d.estado === "no") return mensaje("Este enlace ya no está activo", clase === "cotizacion" ? "Si quieres cotizar un seguro o saber de tu solicitud, escríbenos." : "Si necesitas reportar un siniestro o saber de tu caso, escríbenos.");
  mensaje("No pudimos abrir tu enlace", "Inténtalo de nuevo en unos minutos o escríbenos.", otraVez);
}
// Al volver a la pestaña, el estado se actualiza solo.
document.addEventListener("visibilitychange", () => { if (!document.hidden && vista === "estado" && !subiendo) abrir(); });
window.addEventListener("hashchange", () => location.reload()); // otro enlace en la misma pestaña
abrir();
