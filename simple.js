// Vista tipo app, sin borrar texto. En cada bloque de contenido:
// 1) carrusel horizontal de tarjetas (ícono + título) que lleva a cada sección,
// 2) cada sección queda en su título con ícono; el contenido se abre al tocarlo
//    (hidden="until-found": Google y Ctrl+F lo encuentran), 3) la intro larga se corta a 3 líneas.
(function () {
  if (!document.querySelector('link[href*="diseno.css"]')) return;   // sin su hoja de estilos la barra sale con íconos gigantes (landing SURA)
  if (window.veraSimple) return; window.veraSimple = 1;   // conversion.js puede cargarse dos veces
  var en = /^en/i.test(document.documentElement.lang || '');
  var MAS = en ? 'Read more' : 'Ver más', MENOS = en ? 'Show less' : 'Ver menos';
  // Íconos de trazo (24×24) elegidos por palabras del título; el último es el de siempre.
  var IC = [
    [/precio|cuest|\bvale\b|valor|\bpag(ar|o|os)\b|tarifa|price|cost|\bpay/i, '<path d="M12 3v18M17 7H9.5a3 3 0 0 0 0 6h5a3 3 0 0 1 0 6H6"/>'],
    [/cubr|cobertura|incluy|protec|cover|exclu|siniestro|acompa|liability|claim|legal|protection/i, '<path d="M12 3l8 4v5c0 5-3.5 8-8 9-4.5-1-8-4-8-9V7z"/><path d="M8.5 12l2.5 2.5 4.5-5"/>'],
    [/compañ|aseguradora|empresa|hogar|casa|arrend|home|rent|business|bond|cargo|transit|construction|\bsura\b|coomeva|colsanitas|allianz|bol[ií]var|compan|insurer/i, '<path d="M4 21V8l8-5 8 5v13M9 21v-6h6v6M3 21h18"/>'],
    [/edad|mayor|niñ|hij|famil|\bvida\b|life|funeral|pension|accident|education|pet\b|embaraz|mujer|age|family|child|senior/i, '<circle cx="9" cy="8" r="3"/><circle cx="17" cy="9" r="2.5"/><path d="M3 20a6 6 0 0 1 12 0M14 20a4 4 0 0 1 7-2.6"/>'],
    [/c[oó]mo|paso|contrat|tr[aá]mite|solicit|how|step|apply/i, '<path d="M4 6h3M4 12h3M4 18h3M10 6h10M10 12h10M10 18h10"/>'],
    [/diferencia|compar|mejor|vs|elegir|cu[aá]l|better|best|choose/i, '<path d="M12 3v18M5 8l-3 6h6zM19 8l-3 6h6zM5 8h14"/>'],
    [/pregunta|duda|qu[eé] es|faq|what is/i, '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14M12 17.5v.01"/>'],
    [/m[eé]dic|cl[ií]nica|hospital|salud|doctor|health|clinic|illness|malpractice/i, '<path d="M12 21s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 11c0 5.5-7 10-7 10z"/><path d="M12 10v4M10 12h4"/>'],
    [/auto|carro|moto|veh[ií]c|soat|\bcar\b|bicycle|bicic|travel|viaje/i, '<path d="M5 17h14M3 13l2-6h14l2 6v4H3zM7 17v2M17 17v2"/>'],
    [/fuente|dato|metodolog|source|explic|clausul/i, '<path d="M6 3h9l4 4v14H6zM9 12h7M9 16h7"/>'],
    [/renov|revis|actualiz/i, '<path d="M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5"/>'],
    [/./, '<path d="M4 5h16M4 12h16M4 19h10"/>']
  ];
  function icono(t) {
    for (var i = 0; i < IC.length; i++) if (IC[i][0].test(t)) return '<span class="v-ic v-c' + i + '"><svg viewBox="0 0 24 24" aria-hidden="true">' + IC[i][1] + '</svg></span>';
  }
  function palabras(n) { return (n.textContent || '').trim().split(/\s+/).length; }
  function slug(t) { return t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60); }

  var abierta = null;
  // Barra inferior tipo app (solo celular; el estilo está en diseno.css).
  {
    var TABS = [['/', 'Inicio', '<path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z"/>'], ['/Seguros.dc.html', 'Seguros', '<path d="M12 3l8 4v5c0 5-3.5 8-8 9-4.5-1-8-4-8-9V7z"/>'],
      ['/seguros/salud/', 'Salud', '<path d="M12 21s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 11c0 5.5-7 10-7 10z"/>'], ['/seguros/auto/', 'Autos', '<path d="M5 17h14M3 13l2-6h14l2 6v4H3zM7 17v2M17 17v2"/>']];
    if (en) {
      TABS[0][0] = '/en/'; TABS[0][1] = 'Home';
      TABS[1][0] = '/en/insurance/'; TABS[1][1] = 'Insurance';
      TABS[2][0] = '/en/health-insurance/'; TABS[2][1] = 'Health';
      TABS[3][0] = '/en/insurance/car-insurance/'; TABS[3][1] = 'Cars';
    }
    var bar = document.createElement('nav'), ruta = location.pathname, mejor = -1;
    bar.className = 'v-tabbar'; bar.setAttribute('aria-label', en ? 'Quick access' : 'Accesos rápidos');
    TABS.forEach(function (t, i) { if (/^\/(en\/)?$/.test(t[0]) ? ruta === t[0] : ruta.indexOf(t[0]) === 0 || (i === 1 && /^\/(seguros|en\/insurance)\//.test(ruta) && mejor < 0)) mejor = i; });
    TABS.forEach(function (t, i) {
      var a = document.createElement('a'); a.href = t[0];
      a.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true">' + t[2] + '</svg><span>' + t[1] + '</span>';
      a.setAttribute('aria-label', t[1]); if (i === mejor) a.setAttribute('aria-current', 'page');
      bar.appendChild(a);
    });
    var wa = document.createElement('a');
    wa.href = 'https://wa.me/573156705627?text=' + encodeURIComponent(en ? 'Hello Vera Seguros, I would like an insurance quote.' : 'Hola Vera Seguros, quiero cotizar un seguro.');
    wa.className = 'v-tab-wa btn-wa btn-wa-barra'; wa.target = '_blank'; wa.rel = 'noopener'; wa.setAttribute('aria-label', en ? 'Get a quote on WhatsApp' : 'Cotizar por WhatsApp');
    wa.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20l1.3-4.2A8 8 0 1 1 8.6 19z"/></svg><span>' + (en ? 'Quote' : 'Cotizar') + '</span>';
    bar.appendChild(wa);
    document.body.appendChild(bar);
  }
  var fondo = document.createElement('div');
  fondo.className = 'v-fondo';
  fondo.addEventListener('click', function () { if (abierta) abierta(false); });
  document.body.appendChild(fondo);
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && abierta) abierta(false); });
  // Convierte una caja oculta en hoja de app que sube al tocar el botón (el contenido sigue en su lugar del HTML).
  function hoja(caja, titulo, b) {
    var cab = document.createElement('div');
    cab.className = 'v-hoja-cab';
    cab.innerHTML = '<b></b><button type="button" class="v-cerrar" aria-label="' + (en ? 'Close' : 'Cerrar') + '">✕</button>';
    cab.querySelector('b').textContent = titulo;
    caja.insertBefore(cab, caja.firstChild);
    caja.setAttribute('role', 'dialog'); caja.setAttribute('aria-modal', 'true'); caja.setAttribute('aria-label', titulo);
    function abrir(si) {
      if (si && abierta && abierta !== abrir) abierta(false);
      if (si) caja.removeAttribute('hidden'); else caja.setAttribute('hidden', 'until-found');
      b.setAttribute('aria-expanded', si);
      document.documentElement.classList.toggle('v-hoja-on', si);
      abierta = si ? abrir : null;
      if (si) { caja.scrollTop = 0; cab.querySelector('button').focus({ preventScroll: true }); } else b.focus({ preventScroll: true });
    }
    cab.querySelector('button').addEventListener('click', function () { abrir(false); });
    b.addEventListener('click', function () { abrir(caja.hasAttribute('hidden')); });
    caja.addEventListener('beforematch', function () { abrir(true); });
    return abrir;
  }
  // Listas de texto del inicio y de las páginas .dc → rejilla de íconos; el texto de cada ítem va a su hoja.
  function rejillas() {
    document.querySelectorAll('ul.relacionados:not(.v-grid)').forEach(function (ul) {
      var as = ul.querySelectorAll(':scope > li > a');
      if (as.length < 6 || as.length !== ul.children.length) return;
      ul.classList.add('v-grid');
      [].forEach.call(as, function (a) {
        var t = a.textContent.trim();
        a.classList.add('v-app'); a.innerHTML = icono(t) + '<span></span>'; a.lastChild.textContent = t;
      });
    });
  document.querySelectorAll('main ul.v-cols, .v-tile ul:not([class]), ul.v-cols').forEach(function (ul) {
    var lis = [].slice.call(ul.children);
    if (ul.classList.contains('v-grid') || !lis.length || !lis.every(function (li) { return li.querySelector('h3, strong'); })) return;
    ul.classList.add('v-grid');
    lis.forEach(function (li, k) {
      var titulo = li.querySelector('h3, strong').textContent.trim().replace(/:$/, '');
      var caja = document.createElement('div');
      caja.className = 'v-mas'; caja.setAttribute('hidden', 'until-found');
      while (li.firstChild) caja.appendChild(li.firstChild);
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'v-app'; b.setAttribute('aria-expanded', 'false');
      b.innerHTML = icono(titulo) + '<span></span>';
      b.lastChild.textContent = titulo;
      li.appendChild(b); li.appendChild(caja);
      hoja(caja, titulo, b);
    });
    // Párrafos sueltos junto a la lista: plegados tras «Ver más».
    var ps = [].slice.call(ul.parentNode.children).filter(function (n) { return n.tagName === 'P'; });
    if (ps.length && ul.parentNode.matches('div.v-sub')) {
      var caja = document.createElement('div');
      caja.className = 'v-pleg'; caja.setAttribute('hidden', 'until-found');
      ul.after(caja); ps.forEach(function (x) { caja.appendChild(x); });
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'v-mas-mini'; b.textContent = MAS; b.setAttribute('aria-expanded', 'false');
      ul.after(b);
      var ver = function (si) { if (si) caja.removeAttribute('hidden'); else caja.setAttribute('hidden', 'until-found'); b.setAttribute('aria-expanded', si); b.textContent = si ? MENOS : MAS; };
      b.addEventListener('click', function () { ver(caja.hasAttribute('hidden')); });
      caja.addEventListener('beforematch', function () { ver(true); });
    }
  });
  // Subtítulos largos: ocultos.
  document.querySelectorAll('.v-head p.v-sub, p.sub, .hero p.lead').forEach(function (x) {
    if (palabras(x) <= 18 || x.dataset.vc) return;
    x.dataset.vc = 1; x.setAttribute('hidden', 'until-found');   // sigue en la página; Ctrl+F y Google lo encuentran
  });
  // Preguntas frecuentes del inicio: todas cerradas al entrar.
  if (!rejillas.faq) { var q = document.querySelector('.v-faq-q[aria-expanded=true]'); if (q) { rejillas.faq = 1; q.click(); } }
  }
  rejillas();
  // Las páginas .dc pintan su contenido después (React): se repite cuando aparece.
  var raiz = document.getElementById('dc-root');
  if (raiz && window.MutationObserver) {
    var t, mo = new MutationObserver(function () { clearTimeout(t); t = setTimeout(rejillas, 250); });
    mo.observe(raiz, { childList: true, subtree: true });
    setTimeout(function () { mo.disconnect(); }, 12000);
  }
  document.querySelectorAll('.prosa, main .block > .wrap').forEach(function (p) {
    var h2s = [].slice.call(p.children).filter(function (n) { return n.tagName === 'H2'; });
    var secciones = [];
    h2s.forEach(function (h) {
      var resto = [], n = h.nextElementSibling;
      while (n && n.tagName !== 'H2') { resto.push(n); n = n.nextElementSibling; }
      if (!resto.length || resto.some(function (x) { return x.matches('form') || x.querySelector('form'); })) return;
      var w = resto.reduce(function (s, x) { return s + palabras(x); }, 0);
      var enl = resto.reduce(function (s, x) { return s + [].reduce.call(x.querySelectorAll('a'), function (t, l) { return t + palabras(l); }, 0); }, 0);
      if (enl > w / 2) return;   // listas de enlaces (índices, guías): se quedan a la vista
      var titulo = h.textContent.trim();
      if (!h.id) h.id = slug(titulo);
      var caja = document.createElement('div');
      caja.className = 'v-mas'; caja.id = h.id + '-c';
      caja.setAttribute('hidden', 'until-found');
      h.after(caja);
      resto.forEach(function (x) { caja.appendChild(x); });
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'v-sec';
      b.setAttribute('aria-expanded', 'false'); b.setAttribute('aria-controls', caja.id);
      b.innerHTML = icono(titulo) + '<span class="v-sec-t"></span>';
      b.querySelector('.v-sec-t').textContent = titulo;
      h.textContent = ''; h.appendChild(b); h.classList.add('v-h');
      var abrir = hoja(caja, titulo, b);
      secciones.push({ h: h, t: titulo, abrir: abrir });
    });
    // Carrusel horizontal de temas (desliza de lado); tocar una tarjeta abre su sección.
    if (secciones.length >= 3) {
      var nav = document.createElement('nav');
      nav.className = 'v-carrusel'; nav.setAttribute('aria-label', en ? 'On this page' : 'En esta página');
      secciones.forEach(function (s) {
        var a = document.createElement('a');
        a.href = '#' + s.h.id; a.className = 'v-tarjeta';
        a.innerHTML = icono(s.t) + '<span class="v-tarjeta-t"></span>';
        a.querySelector('.v-tarjeta-t').textContent = s.t.replace(/^¿|\?$/g, '');
        a.addEventListener('click', function (e) { e.preventDefault(); s.abrir(true); });
        nav.appendChild(a);
      });
      p.insertBefore(nav, secciones[0].h);
    }
    // Intro antes del primer título: 3 líneas y «Ver más».
    p.querySelectorAll(':scope > p').forEach(function (x) {
      if (palabras(x) <= 40 || x.closest('.v-mas')) return;
      x.classList.add('v-corto');
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'v-mas-mini'; b.textContent = MAS; b.setAttribute('aria-expanded', 'false');
      x.after(b);
      b.addEventListener('click', function () { var si = !x.classList.toggle('v-corto'); b.setAttribute('aria-expanded', si); b.textContent = si ? MENOS : MAS; });
    });
  });
})();
