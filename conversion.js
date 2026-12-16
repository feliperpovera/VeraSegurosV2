// Todos los botones de contacto (WhatsApp y llamar) pasan por /gracias.html:
// allí se mide la conversión en Google Tag Manager (Google Ads, GA4 y Meta) y
// luego se abre WhatsApp o el marcador. Se carga en todas las páginas.
(function () {
  // ID del clic del anuncio (gclid/gbraid/wbraid): solo en esta pestaña, para la "Conversación real" de /gracias.html.
  // No depende de la cookie _gcl_aw, que no existe si la persona no acepta cookies de publicidad.
  var clic = '';
  try {
    var u = new URLSearchParams(location.search), p = [];
    ['gclid', 'gbraid', 'wbraid'].forEach(function (k) { if (u.get(k)) p.push(k + '=' + encodeURIComponent(u.get(k))); });
    if (p.length) sessionStorage.setItem('vera_clic', p.join('&'));
    clic = sessionStorage.getItem('vera_clic') || '';
  } catch (err) {}
  document.addEventListener('click', function (e) {
    var a = e.target && e.target.closest && e.target.closest('a[href*="wa.me/573156705627"], a[href^="tel:"]');
    if (!a) return;
    var tel = /^tel:/i.test(a.getAttribute('href'));
    var canal = tel ? 'llamada' : 'whatsapp';
    var texto = (a.innerText || a.getAttribute('aria-label') || canal).trim().slice(0, 80);
    var boton = (a.className.match(/btn-(?:wa|tel)-[a-z0-9-]+/) || [tel ? 'btn-tel' : 'btn-wa'])[0];   // la clase específica (btn-wa-hero…) identifica el botón
    var seguro = a.getAttribute('data-seguro') || '';
    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push({ event: tel ? 'llamada_click' : 'whatsapp_click', canal: canal, link_url: a.href, link_text: texto,
      page_path: location.pathname, seguro: seguro, boton: boton, 'gtm.element': a, 'gtm.elementUrl': a.href, 'gtm.elementText': texto });
    try {
      e.preventDefault();
      // Solo salud cuenta como conversión de Google Ads (/gracias.html); el resto va a /gracias-contacto.html.
      var salud = /^\/(seguros\/salud\/|en\/health-insurance\/|cotizador-de-salud\/)/.test(location.pathname);
      var g = (salud ? '/gracias.html' : '/gracias-contacto.html') + '?to=' + encodeURIComponent(a.href) + '&c=' + canal + '&b=' + encodeURIComponent(boton)
        + '&s=' + encodeURIComponent(seguro) + '&o=' + encodeURIComponent(location.pathname)
        + (/^en/i.test(document.documentElement.lang || '') ? '&l=en' : '') + (salud && clic ? '&' + clic : '');
      if (!tel && a.getAttribute('target') === '_blank') { var w = window.open(g, '_blank'); if (!w) location.href = g; }
      else location.href = g;
    } catch (err) {}
  }, true);
})();
// Carga simple.js (menos texto a la vista) en las mismas páginas que este archivo.
(function () { var s = document.createElement('script'); s.src = '/simple.js?v=19'; s.defer = true; document.head.appendChild(s); })();
// Tema de la página (según la ruta): elige la foto del encabezado en diseno.css.
(function () {
  var r = location.pathname.toLowerCase(), t = 'general';
  if (/salud|health|prepagada|medic|eps|embaraz/.test(r)) t = 'salud';
  else if (/utilitari|camion|\/carga|cargo|mercanc|logistic|taxi/.test(r)) t = 'carga';
  else if (/auto|carro|moto|soat|vehic|\/car/.test(r)) t = 'autos';
  else if (/hogar|arrend|home/.test(r)) t = 'hogar';
  else if (/vida|pension|exequi|life|accident/.test(r)) t = 'vida';
  else if (/viaje|travel|extranj/.test(r)) t = 'viaje';
  else if (/empres|pyme|cumplimiento|arl|cyber|transporte|rc|fraude|business/.test(r)) t = 'empresas';
  document.documentElement.setAttribute('data-tema', t);
})();
