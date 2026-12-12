// Menos texto a la vista, sin borrar texto. En cada bloque .prosa:
// 1) índice de secciones en pastillas, 2) cada sección muestra su primer párrafo
// y pliega el resto tras «Ver más» (hidden="until-found": Google y Ctrl+F lo encuentran),
// 3) las notas de fuentes quedan plegadas. Las listas y cifras se estilan en diseno.css.
(function () {
  var en = /^en/i.test(document.documentElement.lang || '');
  var MAS = en ? 'Read more' : 'Ver más', MENOS = en ? 'Show less' : 'Ver menos';
  var FUENTES = en ? 'See sources' : 'Ver fuentes';
  function palabras(n) { return (n.textContent || '').trim().split(/\s+/).length; }
  function slug(t) { return t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60); }
  function plegar(nodos, etiqueta) {
    var caja = document.createElement('div');
    caja.className = 'v-mas';
    caja.setAttribute('hidden', 'until-found');
    nodos[0].parentNode.insertBefore(caja, nodos[0]);
    nodos.forEach(function (n) { caja.appendChild(n); });
    var b = document.createElement('button');
    b.type = 'button'; b.className = 'v-mas-btn'; b.textContent = etiqueta;
    b.setAttribute('aria-expanded', 'false');
    caja.parentNode.insertBefore(b, caja);
    function abrir(si) { if (si) caja.removeAttribute('hidden'); else caja.setAttribute('hidden', 'until-found'); b.setAttribute('aria-expanded', si); b.textContent = si ? MENOS : etiqueta; }
    b.addEventListener('click', function () { abrir(caja.hasAttribute('hidden')); });
    caja.addEventListener('beforematch', function () { abrir(true); });
  }
  document.querySelectorAll('.prosa, main .block > .wrap').forEach(function (p) {
    var h2s = [].slice.call(p.children).filter(function (n) { return n.tagName === 'H2'; });
    if (h2s.length >= 4) {
      var nav = document.createElement('nav');
      nav.className = 'v-indice'; nav.setAttribute('aria-label', en ? 'On this page' : 'En esta página');
      h2s.forEach(function (h) {
        if (!h.id) h.id = slug(h.textContent);
        var a = document.createElement('a'); a.href = '#' + h.id; a.textContent = h.textContent.replace(/^¿|\?$/g, '');
        nav.appendChild(a);
      });
      p.insertBefore(nav, h2s[0]);
    }
    // Secciones: desde cada h2 hasta el siguiente. Se ve el primer párrafo; el resto se pliega si es largo.
    h2s.forEach(function (h) {
      var resto = [], n = h.nextElementSibling, visto = 0;
      while (n && n.tagName !== 'H2' && n.tagName !== 'NAV') {
        if (!visto && !resto.length && n.tagName === 'P') visto = 1; else resto.push(n);
        n = n.nextElementSibling;
      }
      var w = resto.reduce(function (s, x) { return s + palabras(x); }, 0);
      var enl = resto.reduce(function (s, x) { return s + [].reduce.call(x.querySelectorAll('a'), function (t, l) { return t + palabras(l); }, x.tagName === 'A' ? palabras(x) : 0); }, 0);
      if (enl > w / 2) return;   // listas de enlaces (índices, guías): se quedan a la vista
      if ((w > 40 || resto.some(function (x) { return x.matches('.tabla-wrap,table,ul,ol'); })) && !resto.some(function (x) { return x.matches('form,.v-mas,.v-mas-btn') || x.querySelector('form'); })) plegar(resto, resto.some(function (x) { return x.matches('.tabla-wrap,table'); }) ? (en ? 'See table' : 'Ver tabla') : MAS);
    });
    // Párrafos largos que quedan a la vista: 3 líneas y «Ver más» (el texto completo sigue en la página).
    p.querySelectorAll(':scope > p').forEach(function (x) {
      if (palabras(x) <= 40 || x.closest('.v-mas') || x.classList.contains('fuente')) return;
      x.classList.add('v-corto');
      var sig = x.nextElementSibling;   // ya hay botón de sección debajo: ese mismo abre el párrafo
      if (sig && sig.classList.contains('v-mas-btn')) { sig.addEventListener('click', function () { x.classList.toggle('v-corto', sig.getAttribute('aria-expanded') !== 'true'); }); return; }
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'v-mas-btn v-mas-mini'; b.textContent = MAS; b.setAttribute('aria-expanded', 'false');
      x.after(b);
      b.addEventListener('click', function () { var si = x.classList.toggle('v-corto') === false; b.setAttribute('aria-expanded', si); b.textContent = si ? MENOS : MAS; });
    });
    p.querySelectorAll('.fuente').forEach(function (f) { if (palabras(f) > 30 && !f.closest('.v-mas')) plegar([f], FUENTES); });
  });
})();
