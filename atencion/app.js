"use strict";
// Enlace de atención de Vera Seguros: el cliente cuenta su siniestro en tres pasos y después ve aquí mismo en qué va su caso.
// El token viaja en el fragmento de la dirección (#…): no llega al servidor de la página ni a ninguna estadística (esta página no carga ninguna).
// Las preguntas son una propuesta para probar con quien lleva siniestros: se cambian en TIPOS (cada tipo trae sus preguntas y los documentos que pide).
// No pide diagnósticos ni historia clínica. Lo que se escribe queda guardado en este celular hasta enviarlo, por si la persona se interrumpe.
const API = "https://cwfvqusyvfdohjmgefli.supabase.co/functions/v1/atencion";
const WA = "573156705627";
const MAX = 8 * 1024 * 1024;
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
const ERR = {
  cuando: "Revisa la fecha y la hora: no puede ser en el futuro.", lugar: "Dinos dónde pasó.", relato: "Cuéntanos un poco más: con una o dos frases basta.", tipo: "Elige qué pasó.",
  autoriza: "Para enviarlo necesitamos tu autorización.", tope: "ya subiste el máximo de archivos de este caso", cerrado: "este caso ya está cerrado", grande: "pesa más de 8 MB",
  tipo_archivo: "solo recibimos fotos o PDF", red: "No pudimos enviarlo: revisa tu conexión a internet e inténtalo de nuevo. Lo que escribiste sigue aquí.", fallo: "Algo falló de nuestro lado. Inténtalo de nuevo en un momento.",
};
const CHIP = { reportado: ["En revisión", "gris"], documentos: ["Faltan documentos", "ambar"], compania: ["En la aseguradora", "gris"], ajuste: ["En ajuste", "gris"], aprobado: ["Aprobado", "verde"], pagado: ["Pagado", "verde"], objetado: ["Objetado", "rojo"] };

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

/* ---------- estado ---------- */
let datos = null, vista = "", subiendo = false, paso = 0;
let r = { tipo: "", poliza_id: "", relato: "", cuando: "", lugar: "", gps: null, p: {}, autoriza: false };
const archivos = {}; // por documento pedido: los archivos elegidos (no se guardan en el celular: si se interrumpe, se eligen de nuevo)
const LLAVE = "vera-atencion:" + token;
const guarda = () => { try { localStorage.setItem(LLAVE, JSON.stringify({ r: { ...r, autoriza: false }, paso })); } catch { /* sin almacenamiento */ } };
function recupera() {
  try { const g = JSON.parse(localStorage.getItem(LLAVE) || "null"); if (g && g.r) { r = { ...r, ...g.r, p: g.r.p || {}, autoriza: false }; paso = Math.min(Math.max(+g.paso || 0, 0), 2); } } catch { /* borrador dañado: se empieza de cero */ }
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
  pinta(h("section", { class: "at-caja at-centro" }, h("h1", {}, titulo), h("p", { class: "at-texto" }, texto), accion || botonWa("Escríbenos por WhatsApp", "Hola, necesito ayuda con el enlace de mi siniestro.")));
}

/* ---------- campos ---------- */
function opciones(nombre, titulo, lista, valor, alCambiar, corta) {
  return h("fieldset", { id: "f-" + nombre }, h("legend", {}, titulo),
    h("div", { class: "at-ops" + (corta ? " corta" : "") }, lista.map(([v, t]) => h("label", { class: "at-op" },
      h("input", { type: "radio", name: nombre, value: v, checked: v === valor, onchange: () => alCambiar(v) }), h("span", {}, t)))));
}
function campo(nombre, titulo, atributos, ayuda) {
  const id = "c-" + nombre, { area, value, ...resto } = atributos;
  const el = h(area ? "textarea" : "input", { id, name: nombre, ...resto, value: area ? null : value, "aria-describedby": ayuda ? id + "-a" : null });
  if (area) el.value = value || "";
  return h("div", { class: "at-campo", id: "f-" + nombre }, h("label", { for: id }, titulo), el, ayuda ? h("p", { class: "at-ayuda", id: id + "-a" }, ayuda) : null);
}
function marcar(nombre, texto) {
  const f = document.getElementById("f-" + nombre); if (!f) return;
  f.classList.add("at-mal");
  let e = f.querySelector(":scope > .at-err"); if (!e) { e = h("p", { class: "at-err", role: "alert" }); f.append(e); }
  e.textContent = texto;
  const c = f.querySelector("input, textarea"); if (c) c.focus({ preventScroll: true });
  f.scrollIntoView({ block: "center" });
}
const limpia = (f) => { f.classList.remove("at-mal"); const e = f.querySelector(":scope > .at-err"); if (e) e.remove(); };
const desmarcar = () => app.querySelectorAll(".at-mal").forEach(limpia);
const alCorregir = (e) => { const f = e.target.closest(".at-mal"); if (f) limpia(f); }; // el error se va en cuanto la persona corrige ese campo

/* ---------- paso 1: qué pasó ---------- */
// Con qué seguro: si el enlace ya lo trae o el cliente solo tiene uno de ese ramo, no se pregunta.
function polizasPara(tipo) {
  if (datos.poliza || !tipo) return { fija: datos.poliza || null, lista: [] };
  const suyas = datos.polizas.filter((p) => tipo.ramos.includes(p.ramo));
  if (suyas.length === 1) return { fija: suyas[0], lista: [] };
  const lista = suyas.length ? suyas : datos.polizas;
  return { fija: null, lista: lista.length > 8 ? [] : lista };
}
function paso1() {
  const seguro = h("div", { id: "at-seguro" });
  const pintaSeguro = () => {
    const { fija, lista } = polizasPara(TIPOS.find((t) => t.k === r.tipo));
    if (fija && !datos.poliza) r.poliza_id = fija.id;
    seguro.replaceChildren(...(fija ? [h("p", { class: "at-fijo" }, "Seguro: ", h("b", {}, fija.texto))]
      : lista.length ? [opciones("poliza", "¿Con cuál seguro?", [...lista.map((p) => [p.id, p.texto]), ["", "No estoy seguro"]], r.poliza_id, (v) => { r.poliza_id = v; guarda(); })] : []));
  };
  pintaSeguro();
  return [
    opciones("tipo", "Elige lo que más se parece", TIPOS.map((t) => [t.k, t.n]), r.tipo, (v) => { r.tipo = v; r.p = {}; r.poliza_id = ""; pintaSeguro(); guarda(); }),
    seguro,
    campo("relato", "Cuéntanos con tus palabras qué pasó", { area: true, value: r.relato, rows: 5, maxlength: 4000, oninput: (e) => { r.relato = e.target.value; guarda(); } },
      "Puedes dictarlo con el micrófono del teclado. No incluyas diagnósticos ni historia clínica."),
  ];
}

/* ---------- paso 2: cuándo y dónde ---------- */
function pregunta(q) {
  const extra = h("div", {});
  const pintaExtra = () => { const m = q.mas && q.mas[r.p[q.k]]; extra.replaceChildren(...(m ? [campo(m.k, m.t, { type: "text", value: r.p[m.k] || "", maxlength: 120, oninput: (e) => { r.p[m.k] = e.target.value; guarda(); } })] : [])); };
  const f = opciones(q.k, q.t, q.op.map((o) => [o, o]), r.p[q.k], (v) => { r.p[q.k] = v; guarda(); pintaExtra(); }, true);
  pintaExtra(); f.append(extra);
  return f;
}
function paso2(tipo) {
  const aviso = h("p", { class: "at-ayuda", role: "status" }, r.gps ? "Ubicación guardada." : "");
  const ubicar = () => {
    if (!navigator.geolocation) { aviso.textContent = "Este celular no comparte la ubicación. Escribe la dirección o un punto de referencia."; return; }
    aviso.textContent = "Buscando tu ubicación…";
    navigator.geolocation.getCurrentPosition((p) => { r.gps = { lat: p.coords.latitude, lon: p.coords.longitude, m: p.coords.accuracy }; guarda(); aviso.textContent = "Ubicación guardada. Escribe también la dirección o un punto de referencia."; },
      () => { aviso.textContent = "No pudimos leer tu ubicación. Escribe la dirección o un punto de referencia."; }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 });
  };
  return [
    campo("cuando", "¿Cuándo pasó?", { type: "datetime-local", value: r.cuando, max: ahoraLocal(), oninput: (e) => { r.cuando = e.target.value; guarda(); } }, "Fecha y hora. Si no recuerdas la hora exacta, pon una aproximada."),
    campo("lugar", "¿Dónde pasó?", { type: "text", value: r.lugar, maxlength: 300, placeholder: "Dirección o punto de referencia, y ciudad", oninput: (e) => { r.lugar = e.target.value; guarda(); } }),
    h("div", { class: "at-campo" }, h("button", { type: "button", class: "boton secundario chico", onclick: ubicar }, ico("pin"), "Sigo en el lugar: usar mi ubicación"), aviso),
    tipo.preguntas.map(pregunta),
  ];
}

/* ---------- paso 3: fotos y documentos ---------- */
function revisar(lista) {
  const ok = [], mal = [];
  for (const f of lista) {
    const foto = /^image\//.test(f.type) || /\.(heic|heif)$/i.test(f.name), pdf = f.type === "application/pdf";
    if (!foto && !pdf) mal.push(`${f.name}: ${ERR.tipo_archivo}.`);
    else if (f.size > (pdf ? MAX : 5 * MAX)) mal.push(`${f.name}: ${ERR.grande}.`);
    else ok.push(f);
  }
  return { ok, mal: mal.join(" ") };
}
function ranura(d) {
  const lista = h("ul", { class: "at-arch" }), mal = h("p", { class: "at-err", role: "alert", hidden: true });
  const pintar = () => lista.replaceChildren(...(archivos[d] || []).map((f, i) => h("li", {}, h("span", {}, f.name), h("small", {}, peso(f.size)),
    h("button", { type: "button", class: "at-quita", "aria-label": `Quitar ${f.name}`, onclick: () => { archivos[d].splice(i, 1); pintar(); } }, ico("x")))));
  const entrada = h("input", { type: "file", accept: "image/*,application/pdf", multiple: true, "aria-label": `Agregar: ${d}`, onchange: (e) => {
    const x = revisar([...e.target.files]); e.target.value = "";
    archivos[d] = [...(archivos[d] || []), ...x.ok].slice(0, 10); mal.hidden = !x.mal; mal.textContent = x.mal; pintar();
  } });
  pintar();
  return h("div", { class: "at-doc" }, h("div", { class: "at-doc-cab" }, h("b", {}, d), h("span", { class: "boton secundario chico at-sube" }, ico("mas"), "Agregar", entrada)), lista, mal);
}
function paso3(tipo) {
  return [
    h("p", { class: "at-texto" }, "Súbelos ahora si los tienes a la mano. Si no, puedes enviarlos después en este mismo enlace."),
    tipo.docs.map(ranura),
    h("div", { id: "f-autoriza" }, h("label", { class: "at-check" }, h("input", { type: "checkbox", checked: r.autoriza, onchange: (e) => { r.autoriza = e.target.checked; } }),
      h("span", {}, "Autorizo a Vera Seguros a usar estos datos y documentos para atender mi siniestro y tramitarlo ante la aseguradora, según su ",
        h("a", { href: "/politica-tratamiento-datos.html", target: "_blank", rel: "noopener" }, "política de tratamiento de datos"), "."))),
    h("div", { id: "f-envio" }),
  ];
}

/* ---------- el formulario ---------- */
const VALIDA = [
  () => !r.tipo ? ["tipo", ERR.tipo] : r.relato.trim().length < 10 ? ["relato", ERR.relato] : null,
  (tipo) => {
    if (!r.cuando) return ["cuando", "Dinos cuándo pasó. Si no recuerdas la hora exacta, pon una aproximada."];
    if (r.cuando > ahoraLocal()) return ["cuando", ERR.cuando];
    if (r.lugar.trim().length < 3) return ["lugar", ERR.lugar];
    const falta = tipo.preguntas.find((q) => !r.p[q.k]);
    return falta ? [falta.k, "Elige una opción."] : null;
  },
  () => r.autoriza ? null : ["autoriza", ERR.autoriza],
];
function formulario() {
  vista = "formulario";
  const tipo = TIPOS.find((t) => t.k === r.tipo), n = paso + 1;
  pinta(
    h("div", { class: "at-saludo" }, h("p", { class: "sobretitulo" }, "Reporta tu siniestro"), h("h1", {}, ["¿Qué pasó?", "¿Cuándo y dónde?", "Fotos y documentos"][paso]),
      paso === 0 ? h("p", { class: "at-texto" }, `${datos.nombre ? `Hola, ${datos.nombre}. ` : ""}Cuéntanos lo que pasó. Son tres pasos y toma unos dos minutos.`) : null),
    h("div", { class: "at-avance" }, h("span", {}, `Paso ${n} de 3`), h("progress", { value: n, max: 3, "aria-label": `Paso ${n} de 3` })),
    h("form", { class: "at-caja", novalidate: true, oninput: alCorregir, onchange: alCorregir, onsubmit: (e) => { e.preventDefault(); seguir(); } }, [paso1, paso2, paso3][paso](tipo),
      h("div", { class: "at-acc" }, paso ? h("button", { type: "button", class: "boton secundario", onclick: () => { paso--; guarda(); formulario(); } }, "Atrás") : null,
        h("button", { type: "submit", class: "boton primario", id: "at-seguir" }, paso === 2 ? "Enviar aviso" : "Seguir"))));
}
function seguir() {
  desmarcar();
  const mal = VALIDA[paso](TIPOS.find((t) => t.k === r.tipo));
  if (mal) return marcar(...mal);
  if (paso < 2) { paso++; guarda(); return formulario(); }
  enviar();
}
async function enviar() {
  const b = document.getElementById("at-seguir"), tipo = TIPOS.find((t) => t.k === r.tipo);
  b.disabled = true; b.textContent = "Enviando…";
  const respuestas = tipo.preguntas.flatMap((q) => { const v = r.p[q.k], m = q.mas && q.mas[v], extra = m ? (r.p[m.k] || "").trim() : ""; return [[q.t, v], ...(extra ? [[m.t, extra]] : [])]; });
  let res;
  try { res = await pedir({ accion: "enviar", tipo: tipo.k, tipo_nombre: tipo.n, poliza_id: r.poliza_id || null, cuando: r.cuando, lugar: r.lugar, gps: r.gps, relato: r.relato, respuestas, autoriza: true }); }
  catch { res = { error: "red" }; }
  if (res.ok) { try { localStorage.removeItem(LLAVE); } catch { /* nada */ } return recibido(res); }
  if (res.error === "no" || res.error === "vencido") return abrir();
  const donde = { cuando: 1, lugar: 1, relato: 0, tipo: 0 }[res.error];
  if (donde !== undefined) { paso = donde; formulario(); return marcar(res.error, ERR[res.error]); }
  b.disabled = false; b.textContent = "Enviar aviso";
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
async function subir(lista, avance) {
  const fallas = [];
  for (let i = 0; i < lista.length; i++) {
    avance(i);
    const { archivo, etiqueta } = lista[i];
    try {
      const cuerpo = await liviano(archivo);
      if (cuerpo.size > MAX) throw new Error("grande");
      const res = await fetch(API, { method: "POST", body: cuerpo, headers: { "Content-Type": "application/octet-stream", "x-enlace": token, "x-nombre": encodeURIComponent(archivo.name), "x-etiqueta": encodeURIComponent(etiqueta) } });
      const j = await res.json().catch(() => ({}));
      if (!j.ok) throw new Error(j.error === "tipo" ? "tipo_archivo" : j.error || "fallo");
    } catch (e) { fallas.push({ archivo, etiqueta, motivo: e.message }); }
  }
  if (fallas.length < lista.length) await pedir({ accion: "listo" }).catch(() => null);
  return fallas;
}
async function subirTodo(lista, zona) {
  subiendo = true;
  const barra = h("progress", { max: lista.length, value: 0 }), texto = h("p", {});
  zona.replaceChildren(texto, barra);
  const fallas = await subir(lista, (i) => { texto.textContent = `Subiendo ${i + 1} de ${lista.length}…`; barra.value = i; });
  subiendo = false;
  const bien = lista.length - fallas.length;
  zona.replaceChildren(...[bien ? h("p", {}, `${cuantos(bien)} ${bien === 1 ? "recibido" : "recibidos"}.`) : null,
    fallas.length ? h("p", { class: "at-err" }, `No pudimos subir ${cuantos(fallas.length)}: ${fallas.map((f) => `${f.archivo.name} (${ERR[f.motivo] && f.motivo !== "fallo" ? ERR[f.motivo] : "falló la conexión"})`).join(", ")}.`) : null,
    fallas.length ? h("button", { type: "button", class: "boton secundario chico", onclick: () => subirTodo(fallas, zona) }, "Intentar de nuevo") : null].filter(Boolean));
  return fallas;
}

/* ---------- aviso recibido ---------- */
async function recibido(res) {
  vista = "recibido";
  const lista = Object.entries(archivos).flatMap(([etiqueta, fs]) => fs.map((archivo) => ({ archivo, etiqueta })));
  const zona = h("div", { class: "at-sub", role: "status" });
  const ver = h("button", { type: "button", class: "boton primario ancho", disabled: lista.length > 0, onclick: abrir }, "Ver el estado de mi caso");
  pinta(h("section", { class: "at-caja at-centro" }, h("div", { class: "at-bien" }, ico("ok")), h("h1", {}, "Recibimos tu aviso"),
    res.numero ? [h("p", { class: "at-texto at-junto" }, "Número de tu caso"), h("p", { class: "at-num" }, `V-${res.numero}`)] : null,
    h("p", { class: "at-texto" }, res.atiende ? `Te atiende ${res.atiende}, del equipo de Vera Seguros.` : "El equipo de Vera Seguros ya tiene tu caso."),
    zona, h("p", { class: "at-ayuda" }, "Guarda este enlace: aquí ves en qué va tu caso y puedes subir más documentos."), ver));
  if (lista.length) { await subirTodo(lista, zona); ver.disabled = false; }
}

/* ---------- en qué va el caso ---------- */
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
function estado(d) {
  vista = "estado";
  const c = d.caso, [texto, color] = CHIP[c.estado] || ["En curso", "gris"], zona = h("div", { class: "at-sub", role: "status" });
  const dato = (k, v) => v ? h("div", {}, h("dt", {}, k), h("dd", {}, v)) : null;
  const agregar = c.abierto ? h("span", { class: "boton secundario at-sube" }, ico("mas"), "Agregar fotos o documentos", h("input", { type: "file", accept: "image/*,application/pdf", multiple: true, "aria-label": "Agregar fotos o documentos", onchange: async (e) => {
    const x = revisar([...e.target.files]); e.target.value = "";
    if (x.mal) zona.replaceChildren(h("p", { class: "at-err", role: "alert" }, x.mal));
    if (x.ok.length && !(await subirTodo(x.ok.slice(0, 10).map((archivo) => ({ archivo, etiqueta: "" })), zona)).length) abrir();
  } })) : null;
  const VOZ = { hecha: "Hecho", curso: "En curso", falta: "Pendiente", mal: "No aprobado" };
  pinta(
    h("div", { class: "at-saludo" }, h("p", { class: "sobretitulo" }, "Tu siniestro"), h("h1", {}, d.numero ? `Caso V-${d.numero}` : "Tu caso"), h("p", {}, h("span", { class: "chip " + color }, texto))),
    h("section", { class: "at-caja" }, h("h2", {}, "En qué va"), h("ol", { class: "at-linea" }, etapas(d).map((e) => h("li", { class: e.como },
      h("span", { class: "at-punto", "aria-hidden": "true", html: e.como === "hecha" ? I.ok : e.como === "mal" ? I.x : "" }), h("b", {}, e.t, h("span", { class: "sr" }, ` (${VOZ[e.como]})`)), e.nota ? h("span", { class: "at-nota" }, e.nota) : null)))),
    h("section", { class: "at-caja" }, h("h2", {}, "Tu caso"), h("dl", { class: "at-datos" }, dato("Qué pasó", c.que), dato("Seguro", c.poliza), dato("Te atiende", d.atiende))),
    h("section", { class: "at-caja" }, h("h2", {}, "Fotos y documentos"),
      c.archivos.length ? h("ul", { class: "at-arch at-largo" }, c.archivos.map((a) => h("li", {}, h("span", {}, a.nombre)))) : h("p", { class: "at-texto" }, "Todavía no has subido archivos."), agregar, zona),
    h("section", { class: "at-caja at-centro" }, h("p", { class: "at-texto" }, "¿Tienes una duda sobre tu caso?"), botonWa("Escríbenos por WhatsApp", `Hola, escribo por mi caso${d.numero ? ` V-${d.numero}` : ""}.`),
      h("p", { class: "at-ayuda" }, "Guarda este enlace para volver a ver tu caso. No lo compartas.")));
}

/* ---------- arranque ---------- */
async function abrir() {
  const otraVez = h("button", { type: "button", class: "boton primario", onclick: abrir }, "Intentar de nuevo");
  if (!token) return mensaje("Este enlace no está completo", "Ábrelo de nuevo desde el mensaje que te envió tu asesor. Si no lo encuentras, escríbenos.");
  let d;
  try { d = await pedir({ accion: "ver" }); } catch { return mensaje("No pudimos abrir tu enlace", "Revisa tu conexión a internet e inténtalo de nuevo.", otraVez); }
  if (d.estado === "nuevo") { datos = d; recupera(); return formulario(); }
  if (d.estado === "enviado") return estado(d);
  if (d.estado === "vencido") return mensaje("Este enlace ya venció", "Pídele uno nuevo a tu asesor: te lo envía en un momento.");
  if (d.estado === "anulado" || d.estado === "no") return mensaje("Este enlace ya no está activo", "Si necesitas reportar un siniestro o saber de tu caso, escríbenos.");
  mensaje("No pudimos abrir tu enlace", "Inténtalo de nuevo en unos minutos o escríbenos.", otraVez);
}
// Al volver a la pestaña, el estado del caso se actualiza solo.
document.addEventListener("visibilitychange", () => { if (!document.hidden && vista === "estado" && !subiendo) abrir(); });
window.addEventListener("hashchange", () => location.reload()); // otro enlace en la misma pestaña
abrir();
