/* Vera Seguros — Ayuda en línea del cotizador (pedido de Felipe, 2026-12-28).
   Acompaña a la persona mientras cotiza y expide, en lenguaje sencillo, sin quitarle protagonismo al WhatsApp:
   el botón va abajo a la IZQUIERDA (el WhatsApp flotante va abajo a la derecha), en celular queda encima de la barra inferior del sitio,
   y el panel trae su propio botón de WhatsApp.
   Responde la función asistente (accion "publico"): no ve datos de clientes; sabe lo que Vera hace y no hace y lo que el
   cotizador le cuenta de la pantalla (mensajes { veraCotizador: 'ayuda' }, sin placa, nombres ni contacto).
   Se carga con <script src="/ayuda-vera.js?v=1" defer></script> en las páginas que incrustan el cotizador (no en el CRM).
   Prueba: node tools/prueba-ayuda.mjs */
(function () {
  if (window.veraAyuda || window.top !== window) return; window.veraAyuda = 1;
  var API = 'https://cwfvqusyvfdohjmgefli.supabase.co/functions/v1/asistente';
  var EN = /^en/i.test(document.documentElement.lang || '');
  var WA = 'https://wa.me/573156705627?text=' + encodeURIComponent(EN ? 'Hi Vera Seguros! (English, please) I have a question about my quote.' : 'Hola Vera Seguros, tengo una duda sobre mi cotización.');
  var T = EN ? {
    boton: 'Questions?', cerrar: 'Close help', titulo: 'Vera Seguros help', sub: 'Plain answers while you compare',
    hola: 'Hi! I can explain any part of your quote in plain words: deductibles, coverages or what comes next to get your policy.',
    sug: ['What is a deductible?', 'What happens after I choose an offer?', 'What is the difference between Premium, Essential and Basic?'], sugOf: 'With which of these offers do I pay less if I crash?',
    campo: 'Your question', ph: 'Type your question', enviar: 'Send', pensando: 'Writing…', aviso: 'Automated assistant: it can make mistakes. Do not share ID numbers, passwords or payment details here.',
    wa: 'Talk to an advisor on WhatsApp', falla: 'I could not answer right now. An advisor can help you on WhatsApp.'
  } : {
    boton: '¿Dudas?', cerrar: 'Cerrar la ayuda', titulo: 'Ayuda de Vera Seguros', sub: 'Respuestas sencillas mientras comparas',
    hola: 'Hola. Te explico en palabras sencillas cualquier parte de tu cotización: deducibles, coberturas o qué sigue para tener tu póliza.',
    sug: ['¿Qué es un deducible?', '¿Qué pasa después de elegir una oferta?', '¿Qué diferencia hay entre Premium, Esencial y Básica?'], sugOf: '¿Con cuál de estas ofertas pago menos si choco?',
    campo: 'Tu pregunta', ph: 'Escribe tu pregunta', enviar: 'Enviar', pensando: 'Escribiendo…', aviso: 'Asistente automático: puede equivocarse. No escribas cédulas, claves ni datos de pago.',
    wa: 'Hablar con un asesor por WhatsApp', falla: 'No pude responder en este momento. Un asesor te ayuda por WhatsApp.'
  };
  var CSS = '#va-btn{position:fixed;left:20px;bottom:20px;z-index:80;display:inline-flex;align-items:center;gap:8px;min-height:48px;padding:0 18px 0 14px;border:0;border-radius:999px;background:var(--navy,#203152);color:#fff;font:600 15px/1 var(--font,system-ui,sans-serif);box-shadow:0 12px 28px -12px rgba(32,49,82,.75);cursor:pointer}' +
    '#va-btn:hover{background:#2d4777}#va-btn:focus-visible,#va-panel :focus-visible{outline:3px solid var(--accent,#218166);outline-offset:2px}#va-btn svg{flex:none}' +
    '#va-panel{position:fixed;left:20px;bottom:80px;z-index:81;display:flex;flex-direction:column;width:min(380px,calc(100vw - 32px));height:min(560px,calc(100dvh - 104px));background:#fff;color:var(--ink,#1d2433);border:1px solid var(--hairline,#e2e3e8);border-radius:18px;box-shadow:0 26px 60px -26px rgba(29,36,51,.5);overflow:hidden;font:15px/1.45 var(--font,system-ui,sans-serif)}' +
    '#va-panel[hidden]{display:none}#va-panel header{display:flex;align-items:center;gap:10px;padding:12px 8px 12px 16px;background:var(--navy,#203152);color:#fff}#va-panel header div{flex:1;min-width:0}#va-panel header b{display:block;font-size:15px}#va-panel header small{display:block;font-size:12.5px;color:#dbe2ee}' +
    '#va-x{flex:none;width:44px;height:44px;border:0;border-radius:50%;background:none;color:#fff;cursor:pointer}#va-x:hover{background:rgba(255,255,255,.14)}' +
    '#va-msgs{flex:1;overflow:auto;padding:14px;display:flex;flex-direction:column;gap:10px;background:var(--parchment,#f5f5f7)}' +
    '.va-m{max-width:90%;padding:9px 12px;border-radius:14px;white-space:pre-wrap;overflow-wrap:anywhere}.va-m.yo{align-self:flex-end;background:var(--navy,#203152);color:#fff;border-bottom-right-radius:4px}' +
    '.va-m.bot{align-self:flex-start;background:#fff;border:1px solid var(--hairline,#e2e3e8);border-bottom-left-radius:4px}.va-m a{color:#2d4777;font-weight:600;text-decoration:underline;text-underline-offset:2px}.va-m.pen{color:var(--ink-3,#646a78)}' +
    '#va-sug{display:flex;flex-direction:column;align-items:flex-start;gap:8px}#va-sug button{min-height:40px;padding:8px 14px;border:1px solid #7f8aa1;border-radius:999px;background:#fff;color:var(--navy,#203152);font:600 14px/1.25 var(--font,system-ui,sans-serif);text-align:left;cursor:pointer}#va-sug button:hover{background:#eef1f7}' +
    '#va-f{display:flex;gap:8px;align-items:flex-end;padding:10px 12px 6px;border-top:1px solid var(--hairline,#e2e3e8);background:#fff}#va-t{flex:1;min-height:44px;max-height:96px;resize:none;border:1px solid #7f8aa1;border-radius:12px;padding:10px 12px;font:16px/1.35 var(--font,system-ui,sans-serif);color:inherit;background:#fff}' +
    '#va-f button{flex:none;min-height:44px;padding:0 16px;border:0;border-radius:12px;background:var(--navy,#203152);color:#fff;font:600 15px/1 var(--font,system-ui,sans-serif);cursor:pointer}#va-f button:disabled{opacity:.55;cursor:default}' +
    '#va-pie{padding:4px 12px 12px;background:#fff}#va-pie p{margin:0 0 8px;font-size:12.5px;line-height:1.35;color:var(--ink-2,#4b5263)}' +
    '#va-wa{display:flex;align-items:center;justify-content:center;gap:8px;min-height:44px;border-radius:12px;background:var(--cta,#25D366);color:var(--cta-ink,#0b2217);font-weight:700;text-decoration:none}#va-wa:hover{background:var(--cta-hover,#3ce17c)}' +
    '.va-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}' +
    'body:has(#vera-ck) #va-btn,body:has(#vera-ck) #va-panel{display:none}' + /* mientras esté el aviso de cookies (ocupa esa esquina) */
    '@media (max-width:833px){#va-btn{left:14px;bottom:calc(88px + env(safe-area-inset-bottom))}#va-panel{left:8px;bottom:calc(146px + env(safe-area-inset-bottom));width:min(380px,calc(100vw - 16px));height:min(60dvh,500px)}}' + /* en celular y tableta el sitio tiene una barra inferior fija (.v-tabbar, con el botón de WhatsApp): la ayuda va encima, sin taparla */
    '@media (prefers-reduced-motion:no-preference){#va-panel:not([hidden]){animation:va-in .18s ease-out}@keyframes va-in{from{opacity:0;transform:translateY(8px)}}}' +
    '@media print{#va-btn,#va-panel{display:none!important}}';
  var ICONO = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/><path d="M9.6 9.6a2.5 2.5 0 1 1 3.6 2.2c-.7.4-1.2.9-1.2 1.7"/><path d="M12 16.6h.01"/></svg>';
  var EN_RUTAS = {'/seguros/salud/': '/en/health-insurance/', '/seguros/auto/': '/en/insurance/car-insurance/'}; // en las páginas en inglés, estas dos tienen versión en inglés
  var ctx = {}, historial = [], ocupado = false, medido = {};
  function medir(e) { if (medido[e]) return; medido[e] = 1; (window.dataLayer = window.dataLayer || []).push({ event: e }); }
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  // Texto del asistente → HTML seguro: se escapa todo y solo se convierten **negritas** y enlaces a páginas del sitio o al WhatsApp de Vera.
  function html(t) {
    return esc(t).replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
      .replace(/\[([^\]\n]{1,80})\]\((\/[a-z0-9\/-]{1,80}|https:\/\/wa\.me\/573156705627[^)\s]{0,200})\)/gi, function (_, rotulo, url) { var sitio = url.charAt(0) === '/'; if (EN && EN_RUTAS[url]) url = EN_RUTAS[url]; return '<a href="' + (sitio ? url : WA) + '" target="_blank" rel="noopener"' + (sitio ? '' : ' data-wa') + '>' + rotulo + '</a>'; });
  }
  // El cotizador cuenta en qué paso va la persona y qué ofertas ve.
  window.addEventListener('message', function (ev) { var d = ev.data; if (ev.origin === location.origin && d && d.veraCotizador === 'ayuda') ctx = { paso: d.paso, vehiculo: d.vehiculo, valor: d.valor, arreglo: d.arreglo, total: d.total, elegida: d.elegida, ofertas: d.ofertas }; });

  var st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
  var btn = document.createElement('button'); btn.id = 'va-btn'; btn.type = 'button'; btn.setAttribute('aria-expanded', 'false'); btn.setAttribute('aria-controls', 'va-panel'); btn.innerHTML = ICONO + '<span>' + T.boton + '</span>';
  var p = document.createElement('section'); p.id = 'va-panel'; p.hidden = true; p.setAttribute('role', 'dialog'); p.setAttribute('aria-label', T.titulo);
  p.innerHTML = '<header><div><b>' + T.titulo + '</b><small>' + T.sub + '</small></div><button type="button" id="va-x" aria-label="' + T.cerrar + '"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></header>' +
    '<div id="va-msgs" role="log" aria-live="polite"><div class="va-m bot">' + T.hola + '</div><div id="va-sug"></div></div>' +
    '<form id="va-f"><label class="va-sr" for="va-t">' + T.campo + '</label><textarea id="va-t" rows="1" maxlength="500" placeholder="' + T.ph + '"></textarea><button>' + T.enviar + '</button></form>' +
    '<div id="va-pie"><p>' + T.aviso + '</p><a id="va-wa" data-wa href="' + WA + '" target="_blank" rel="noopener">' + T.wa + '</a></div>';
  document.body.appendChild(btn); document.body.appendChild(p);
  var msgs = p.querySelector('#va-msgs'), sug = p.querySelector('#va-sug'), txt = p.querySelector('#va-t'), form = p.querySelector('#va-f');

  function sugerencias() { // con ofertas en pantalla, la tercera sugerencia habla de ellas
    var l = T.sug.slice(); if (ctx.ofertas && ctx.ofertas.length > 1) l[2] = T.sugOf;
    sug.innerHTML = l.map(function (q) { return '<button type="button">' + esc(q) + '</button>'; }).join('');
  }
  function burbuja(clase, contenido) { var d = document.createElement('div'); d.className = 'va-m ' + clase; d.innerHTML = contenido; msgs.appendChild(d); msgs.scrollTop = msgs.scrollHeight; return d; }
  function abrir(si) {
    p.hidden = !si; btn.setAttribute('aria-expanded', String(si));
    if (si) { if (!historial.length) sugerencias(); medir('ayuda_abrir'); txt.focus({ preventScroll: true }); } else btn.focus({ preventScroll: true });
  }
  function preguntar(q) {
    q = String(q || '').trim().slice(0, 500); if (!q || ocupado) return;
    ocupado = true; form.querySelector('button').disabled = true; sug.remove(); txt.value = ''; burbuja('yo', esc(q)); medir('ayuda_pregunta');
    var espera = burbuja('bot pen', T.pensando), corta = new AbortController(), reloj = setTimeout(function () { corta.abort(); }, 50000);
    fetch(API, { method: 'POST', headers: { 'content-type': 'application/json' }, signal: corta.signal, body: JSON.stringify({ accion: 'publico', pregunta: q, historial: historial.slice(-6), contexto: ctx, idioma: EN ? 'en' : 'es' }) })
      .then(function (r) { return r.json(); }).catch(function () { return {}; })
      .then(function (r) {
        clearTimeout(reloj); espera.remove();
        var t = r.respuesta || r.error || T.falla; burbuja('bot', html(t));
        if (r.respuesta) historial.push({ de: 'yo', texto: q }, { de: 'asistente', texto: r.respuesta });
        ocupado = false; form.querySelector('button').disabled = false; txt.focus({ preventScroll: true });
      });
  }
  btn.addEventListener('click', function () { abrir(p.hidden); });
  p.querySelector('#va-x').addEventListener('click', function () { abrir(false); });
  p.addEventListener('keydown', function (e) { if (e.key === 'Escape') abrir(false); });
  form.addEventListener('submit', function (e) { e.preventDefault(); preguntar(txt.value); });
  txt.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); preguntar(txt.value); } });
  sug.addEventListener('click', function (e) { var b = e.target.closest && e.target.closest('button'); if (b) preguntar(b.textContent); });
  p.addEventListener('click', function (e) { if (e.target.closest && e.target.closest('[data-wa]')) medir('ayuda_whatsapp'); });
})();
