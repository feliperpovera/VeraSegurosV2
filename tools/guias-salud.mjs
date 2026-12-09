// Guías del clúster de salud (/seguros/salud/<tema>/).
// Los precios se leen del propio cotizador (misma tabla y misma función de cálculo),
// así una guía nunca contradice al comparador. Las reglas de edad y maternidad
// vienen de los clausulados oficiales revisados en agosto de 2026.

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

// Tarifas y cálculo, tomados del cotizador sin copiarlos (también los usa guias-salud-en.mjs).
export function cargarCotizador(ROOT) {
  const h = fs.readFileSync(path.join(ROOT, 'cotizador-de-salud/index.html'), 'utf8');
  const tomar = (desde, hasta) => {
    const i = h.indexOf(desde), j = h.indexOf(hasta, i);
    if (i < 0 || j < 0) throw new Error('No se encontró en el cotizador: ' + desde);
    return h.slice(i, j);
  };
  const ctx = {};
  vm.runInNewContext(
    tomar('const DATA = [', '\nconst COB_ROWS').replace('const DATA =', 'DATA =') +
    tomar('const fmt =', '\nconst WA_ICON').replace('const fmt =', 'fmt =').replace('const lookup =', 'lookup =') +
    '\nthis.cotizar = cotizar; this.PREPAGADA = PREPAGADA;', ctx);
  return ctx;
}

export function guiasSalud({ ROOT, SITE, HOY, esc, WA, ICON_WA, MSG_60, SELLO_SURA }) {
  const { DATA, cotizar, fmt, PREPAGADA } = cargarCotizador(ROOT);
  const plan = (id, k) => DATA.find((c) => c.id === id)[k];
  const precio = (id, k, edad, ciudad = 'medellin') => cotizar(plan(id, k), edad, ciudad, id);
  const celda = (q) => (q.price != null ? `${fmt(q.price)} <small class="iva">+ IVA</small>` : `<span class="na-txt">${esc(q.na)}</span>`);
  // Medicina prepagada Coomeva: la tarifa cambia por sexo, así que se muestran hombre (H) y mujer (M).
  const sx = (t, e, s) => cotizar(t, e, 'medellin', 'coomeva', s);
  const celdaSx = (t, e) => {
    const h = sx(t, e, 'M'), m = sx(t, e, 'F');
    if (h.price == null) return `<span class="na-txt">${esc(h.na)}</span>`;
    return Math.round(h.price) === Math.round(m.price) ? celda(h) : `H ${fmt(h.price)}<br>M ${fmt(m.price)} <small class="iva">+ IVA</small>`;
  };
  const tablaPrepagada = (edades, programas) => `<div class="tabla-wrap"><table class="dato num">
<caption class="vh">Precio mensual 2026 de los programas de Coomeva Medicina Prepagada por edad</caption>
<thead><tr><th scope="col">Programa Coomeva</th>${edades.map((e) => `<th scope="col">${e} años</th>`).join('')}</tr></thead>
<tbody>${programas.map((c) => `<tr><th scope="row">${esc(c.mp.plan)}</th>${edades.map((e) => `<td>${celdaSx(c.mp, e)}</td>`).join('')}</tr>`).join('')}</tbody>
</table></div>
<p class="fuente">Tarifas oficiales 2026 de Coomeva Medicina Prepagada (Plan Familiar), valor mensual antes de IVA (5 %). H: hombre · M: mujer. Si eres asociado de la cooperativa Coomeva aplica el Plan Asociado, más barato. Plata Joven recibe nuevos afiliados solo hasta los 35 años.</p>`;
  const rangoPrepagada = (e) => {
    const v = PREPAGADA.flatMap((c) => ['M', 'F'].map((s) => sx(c.mp, e, s).price)).filter((x) => x != null);
    return [Math.min(...v), Math.max(...v)];
  };

  const PLANES = [
    ['sura', 'sup', 'SURA'], ['sura', 'cla', 'SURA'], ['sura', 'liv', 'SURA'],
    ['bolivar', 'sup', 'Bolívar'], ['bolivar', 'cla', 'Bolívar'], ['bolivar', 'liv', 'Bolívar'],
    ['allianz', 'sup', 'Allianz'], ['allianz', 'cla', 'Allianz'], ['allianz', 'liv', 'Allianz'],
    ['axa', 'sup', 'AXA Colpatria'], ['axa', 'cla', 'AXA Colpatria'],
  ];
  const NIVEL = { sup: 'Premium', cla: 'Completo', liv: 'Liviano' };

  const HUB = `${SITE}/seguros/salud/`;
  const cta = (msg, txt) => `<p class="cta-inline"><a class="btn-wa boton-grande btn-wa-guia" data-seguro="Salud" href="${WA(msg)}" target="_blank" rel="noopener">${ICON_WA} ${txt}</a> <a class="btn-tel" href="/seguros/salud/#cotizador">Ver precios para mi edad</a></p>`;
  const faqHtml = (faq) => `<section class="faq" aria-labelledby="h-faq"><h2 id="h-faq">Preguntas frecuentes</h2>${faq.map(([q, a]) => `<details><summary>${esc(q)}</summary>${a}</details>`).join('')}</section>`;
  const plano = (html) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  const fuente = `<p class="fuente"><strong>Fuentes y vigencia.</strong> Reglas de edad y maternidad tomadas de los clausulados y documentos oficiales de cada compañía (SURA, Seguros Bolívar, Allianz, AXA Colpatria, MAPFRE y Seguros Mundial), revisados entre agosto y septiembre de 2026; puedes consultarlos todos en <a href="/seguros/salud/clausulados/">clausulados de seguros de salud</a>. Precios de referencia: tarifario oficial de Seguros Bolívar (Salud a su Medida actualizado el 15 de septiembre de 2026), tablas 2026 de intermediarios autorizados de SURA y Allianz, y tabla 2025 de un intermediario autorizado de AXA Colpatria (AXA no publica tarifa 2026). MAPFRE y Seguros Mundial no publican tarifas. Todos los precios son mensuales y antes de IVA (5 %); las tarifas de Bolívar Salud a su Medida se publican con IVA incluido y aquí se muestran sin él. Son valores aproximados, no una cotización en firme: la tarifa definitiva la fija cada aseguradora según tu perfil. Última revisión: ${HOY}.</p>`;

  const ARTICULO = (slug, titulo, desc) => ({
    '@context': 'https://schema.org', '@type': 'Article', headline: titulo, description: desc,
    url: `${HUB}${slug}/`, mainEntityOfPage: `${HUB}${slug}/`, inLanguage: 'es-CO',
    datePublished: '2026-09-23', dateModified: HOY,
    author: { '@type': 'Organization', '@id': `${SITE}/#organization`, name: 'Vera Seguros' },
    publisher: { '@type': 'Organization', '@id': `${SITE}/#organization`, name: 'Vera Seguros', logo: { '@type': 'ImageObject', url: `${SITE}/assets/logo-vera.jpg` } },
  });
  const MIGAS = (slug, nombre) => ({
    '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Inicio', item: SITE + '/' },
      { '@type': 'ListItem', position: 2, name: 'Seguros', item: `${SITE}/Seguros.dc.html` },
      { '@type': 'ListItem', position: 3, name: 'Seguro de salud', item: HUB },
      { '@type': 'ListItem', position: 4, name: nombre, item: `${HUB}${slug}/` }],
  });
  const FAQLD = (faq) => ({ '@context': 'https://schema.org', '@type': 'FAQPage',
    mainEntity: faq.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: plano(a) } })) });
  const migasHtml = (nombre) => `<nav aria-label="Ruta de navegación"><ol class="crumbs"><li><a href="/">Inicio</a></li><li><a href="/Seguros.dc.html">Seguros</a></li><li><a href="/seguros/salud/">Seguro de salud</a></li><li aria-current="page">${esc(nombre)}</li></ol></nav>`;

  const GUIAS = [
    { slug: 'sura', corto: 'Seguros de salud SURA: planes y precios' },
    { slug: 'adultos-mayores', corto: 'Adultos mayores' },
    { slug: 'embarazo', corto: 'Embarazo y maternidad' },
    { slug: 'precios', corto: 'Precios 2026' },
    { slug: 'comparativo-aseguradoras', corto: 'Comparativo de seguros de salud' },
    { slug: 'medicina-prepagada', corto: 'Medicina prepagada: planes y precios' },
    { slug: 'clausulados', corto: 'Clausulados oficiales (PDF)' },
  ];
  const cluster = (actual) => `<aside class="cluster" aria-labelledby="h-cluster"><h2 id="h-cluster">Más guías de seguros de salud</h2><ul class="relacionados">${
    GUIAS.filter((g) => g.slug !== actual).map((g) => `<li><a href="/seguros/salud/${g.slug}/">${esc(g.corto)}</a></li>`).join('')
  }<li><a href="/blog/mejor-medicina-prepagada-colombia/">¿Cuál es la mejor medicina prepagada en Colombia?</a></li><li><a href="/seguros/salud/">Seguro de salud: comparador</a></li><li><a href="/seguro-de-salud-medellin.html">Seguros de salud en Medellín</a></li></ul></aside>`;

  const paginas = [];
  const add = (slug, nombre, title, description, h1, lead, contenido, faq) => {
    paginas.push({ slug, title, description, canonical: `${HUB}${slug}/`,
      ld: [ARTICULO(slug, h1, description), MIGAS(slug, nombre), FAQLD(faq)],
      body: `
  <section class="hero"><div class="wrap">${migasHtml(nombre)}
    <h1>${esc(h1)}</h1>
    <p class="lead">${lead}</p>${slug === 'precios' || slug === 'sura' ? '\n    ' + SELLO_SURA : ''}
  </div></section>
  <article class="block"><div class="wrap prosa">
${contenido}
${faqHtml(faq)}
${fuente}
${cluster(slug)}
  </div></article>` });
  };

  // ================= SURA =================
  // Dueña de «seguro de salud SURA», «póliza de salud SURA precios/tarifas» y «medicina prepagada SURA» (nov-2026).
  {
    const E = [25, 35, 45, 55, 60, 65];
    const S = [['sup', 'Póliza de salud premium'], ['cla', 'Póliza de salud completa'], ['liv', 'Plan complementario de EPS SURA']];
    const p35 = (k) => fmt(precio('sura', k, 35).price).replace(/^≈\s*/, '');
    const RES = [[0, 'Especialistas'], [2, 'Hospitalización'], [6, 'Maternidad'], [7, 'Cobertura internacional'], [8, 'Copagos'], [10, 'Edad de ingreso']];
    const faq = [
      ['¿Cuánto cuesta un seguro de salud SURA en 2026?', `<p>A los 35 años, Salud Clásico cuesta aproximadamente ${p35('cla')} al mes, Salud Global ${p35('sup')} y el complementario «Salud Para Todos» ${p35('liv')}, antes de IVA (5 %). El precio sube por rangos de edad.</p>`],
      ['¿SURA tiene medicina prepagada?', '<p>Lo que muchos buscan como «medicina prepagada SURA» son sus <strong>pólizas de salud</strong> (Salud Global y Salud Clásico), que vende Seguros SURA, y el <strong>plan complementario</strong> de EPS SURA. La póliza es un seguro vigilado por la Superintendencia Financiera; la medicina prepagada la vigila la Superintendencia Nacional de Salud. En la práctica, las dos te dan acceso directo a especialistas y clínicas privadas.</p>'],
      ['¿Qué diferencia hay entre SURA Salud Global y Salud Clásico?', '<p>Salud Global incluye atención internacional y recibe a menores de 63 años. Salud Clásico no incluye cobertura internacional, cuesta menos y recibe a menores de 70. Las dos dan habitación individual, cirugía y UCI, según el clausulado.</p>'],
      ['¿Necesito estar en EPS SURA?', '<p>Para las pólizas Salud Global y Salud Clásico, no: basta con estar afiliado a una EPS. Para el complementario «Salud Para Todos», sí: exige que tu EPS sea EPS SURA.</p>'],
      ['¿Hasta qué edad recibe SURA?', '<p>Salud Global a menores de 63 años, Salud Clásico a menores de 70 y «Salud Para Todos» de 3 meses a 59 años, según sus clausulados. Una vez adentro, la permanencia en las pólizas es vitalicia.</p>'],
      ['¿La tarifa cambia por ciudad?', '<p>En las tarifas de nuestro comparador, el valor de estos planes SURA es el mismo en Medellín, Bogotá y Cali; lo que cambia es la red de clínicas y médicos de cada ciudad.</p>'],
    ];
    add('sura', 'Seguros de salud SURA',
      'Seguros de salud SURA: planes, precios y tarifas 2026 por edad',
      `Póliza de salud SURA 2026: Salud Clásico desde ${p35('cla')} y Salud Global desde ${p35('sup')} al mes a los 35 años. Compara tarifas por edad y coberturas.`,
      'Seguros de salud SURA: planes, precios y tarifas 2026',
      'Tarifas por edad de las pólizas Salud Global y Salud Clásico y del plan complementario «Salud Para Todos», qué cubre cada uno y a quién le conviene. Para toda Colombia.',
      `<h2>La respuesta corta</h2>
<p>A los 35 años, la póliza de salud SURA cuesta aproximadamente <strong>${p35('cla')}</strong> al mes en Salud Clásico y <strong>${p35('sup')}</strong> en Salud Global, más IVA. Si tu EPS es EPS SURA y quieres gastar menos, el plan complementario «Salud Para Todos» cuesta unos <strong>${p35('liv')}</strong>.</p>
<h2>Precios y tarifas de los planes de salud SURA por edad</h2>
<div class="tabla-wrap"><table class="dato num">
<caption class="vh">Precio mensual aproximado 2026 de los planes de salud SURA por edad, antes de IVA</caption>
<thead><tr><th scope="col">Plan</th>${E.map((e) => `<th scope="col">${e} años</th>`).join('')}</tr></thead>
<tbody>${S.map(([k, t]) => `<tr><th scope="row">${esc(plan('sura', k).plan)}<br><small>${t}</small></th>${E.map((e) => `<td>${celda(precio('sura', k, e))}</td>`).join('')}</tr>`).join('')}</tbody>
</table></div>
<p class="fuente">Referencia mensual antes de IVA (5 %), las mismas tarifas de nuestro <a href="/seguros/salud/#cotizador">comparador</a>. El valor final depende de tu cotización y de la declaración de salud.</p>
<h2>Qué cubre cada plan de salud SURA</h2>
<div class="tabla-wrap"><table class="dato">
<caption class="vh">Coberturas de los planes de salud SURA</caption>
<thead><tr><th scope="col">Cobertura</th>${S.map(([k]) => `<th scope="col">${esc(plan('sura', k).plan)}</th>`).join('')}</tr></thead>
<tbody>${RES.map(([i, l]) => `<tr><th scope="row">${l}</th>${S.map(([k]) => `<td>${esc(plan('sura', k).cob[i].t.replace(/<[^>]+>/g, ''))}</td>`).join('')}</tr>`).join('')}</tbody>
</table></div>
<p>Los documentos oficiales están en <a href="/seguros/salud/clausulados/">clausulados de salud en PDF</a>.</p>
<h2>Salud Clásico, Evoluciona y Global: qué cambia</h2>
<div class="tabla-wrap"><table class="dato">
<caption class="vh">Diferencias entre Salud Clásico, Salud Evoluciona y Salud Global de SURA</caption>
<thead><tr><th scope="col">Qué mirar</th><th scope="col">Salud Clásico</th><th scope="col">Salud Evoluciona</th><th scope="col">Salud Global</th></tr></thead>
<tbody>
<tr><th scope="row">Consulta externa</th><td>Red abierta</td><td>Confírmala con el asesor</td><td>Red abierta</td></tr>
<tr><th scope="row">En el exterior</th><td>Asistencia en viajes de hasta 60 días por urgencia</td><td>Confírmala con el asesor</td><td>Eventos programados y asistencia en viajes de hasta 70 días</td></tr>
<tr><th scope="row">Terapias sin autorización previa</th><td>Hasta 80 sesiones por tipo al año</td><td>Hasta 70 sesiones por tipo al año</td><td>Hasta 90 sesiones por tipo al año</td></tr>
<tr><th scope="row">Cáncer</th><td>Tratamiento ilimitado</td><td>Tratamiento ilimitado en Colombia</td><td>Tratamiento ilimitado</td></tr>
<tr><th scope="row">Precio</th><td>Tabla de arriba</td><td>Se cotiza con el asesor</td><td>Tabla de arriba</td></tr>
</tbody></table></div>
<p class="fuente">Según los documentos de SURA de marzo de 2025: ${['clasico', 'evoluciona', 'global'].map((x) => `<a href="https://www.sura.co/documents/d/somos-sura/seguro-salud-${x}" target="_blank" rel="noopener">Salud ${{ clasico: 'Clásico', evoluciona: 'Evoluciona', global: 'Global' }[x]}</a>`).join(', ')}. Prevalece el clausulado vigente.</p>
<h2>Red de SURA en Colombia</h2>
<p>SURA informa más de 6.000 médicos especialistas, más de 700 clínicas e instituciones y más de 2.900 ayudas diagnósticas, además de sedes propias Salud SURA en ciudades como Bogotá, Medellín, Rionegro, Cali, Pereira, Bucaramanga, Cúcuta, Montería y Tunja (documento de marzo de 2025). Las sedes y los convenios cambian: confirma tu ciudad en el <a href="https://www.segurossura.com.co/paginas/salud/sedes/saludsura.aspx" target="_blank" rel="noopener">directorio de SURA</a> antes de afiliarte.</p>
<h2>Cuál plan SURA te conviene</h2>
<ul>${S.map(([k]) => `<li><strong>${esc(plan('sura', k).plan)}:</strong> ${esc(plan('sura', k).cob[11].t.replace(/<[^>]+>/g, ''))}.</li>`).join('')}</ul>
<h2>Medicina prepagada SURA, póliza y plan complementario: no son lo mismo</h2>
<p>SURA vende <strong>pólizas de salud</strong> a través de Seguros SURA y un <strong>plan complementario</strong> a través de EPS SURA. Si lo que buscas es una medicina prepagada con red propia, compara los programas de Coomeva en <a href="/seguros/salud/medicina-prepagada/">medicina prepagada en Colombia: planes y precios</a>. Si dudas entre compañías, mira el <a href="/seguros/salud/comparativo-aseguradoras/">comparativo de seguros de salud</a> con Allianz, Seguros Bolívar y AXA Colpatria.</p>
<h2>Cómo cotizar tu seguro de salud SURA</h2>
<ol>
<li>Pon tu edad en el <a href="/seguros/salud/#cotizador">comparador</a> y mira el valor de cada plan.</li>
<li>Un asesor de Vera te confirma la red de clínicas de tu ciudad y el plan que te sirve.</li>
<li>Llenas la solicitud y la declaración de salud; SURA la evalúa.</li>
<li>Pagas y queda vigente. La asesoría no tiene costo: somos agencia independiente, aliada de Seguros SURA, y no somos la aseguradora ni la EPS.</li>
</ol>
${cta('Hola Vera Seguros, quiero cotizar un seguro de salud SURA.', 'Cotizar salud SURA')}`, faq);
  }

  // ================= 1. ADULTOS MAYORES =================
  {
    const EDADES = [
      ['SURA', 'Salud Global', 'Menor de 63 años', 'Vitalicia', 'Clausulado Salud Global, sección 2'],
      ['SURA', 'Salud Clásico', 'Menor de 70 años', 'Vitalicia', 'Clausulado Salud Clásico, sección 2'],
      ['SURA', 'PAC «Salud Para Todos»', 'De 3 meses a 59 años', 'Sin expulsión por edad', 'Clausulado, cláusula 2.2'],
      ['Seguros Bolívar', 'Salud Integral', 'Sin haber cumplido 60 años', 'Vitalicia', 'Condiciones PH-028, cláusula 4.5'],
      ['Seguros Bolívar', 'Salud a su Medida (planes S y M)', 'Sin límite de edad', 'Vitalicia', 'Clausulado, cláusula 4.2'],
      ['Seguros Bolívar', 'Salud a su Medida (plan L)', 'Sin límite de edad, con evaluación médica', 'Vitalicia', 'Clausulado, cláusula 4.5'],
      ['Allianz', 'Gold Plus y Care', 'Hasta 69 años y 364 días', 'Ilimitada', 'Guía técnica de suscripción, numeral 2.1.1'],
      ['AXA Colpatria', 'Fesalud y Original', 'Hasta 63 años', 'Sin edad máxima', 'Página oficial de cada plan'],
      ['Seguros Mundial', 'Salud Mundial 360 y Esencial', 'De 0 a 59 años', 'Ilimitada', 'Clausulados, cláusulas 3.11 y 3.10'],
      ['Seguros Mundial', 'Mundial Silver (solo ambulatorio)', 'Desde los 55 años, sin edad máxima', 'Ilimitada', 'Clausulado, cláusula 3.5'],
      ['MAPFRE', 'Excelencia, Preferencial y Vital', 'Hasta 59 años y 364 días', 'Sin límite', 'Clausulados, cláusula 7'],
    ];
    const edades = [60, 65, 70];
    const filasPrecio = PLANES.map(([id, k, co]) => `<tr><th scope="row">${esc(co)} — ${esc(plan(id, k).plan)}</th>${edades.map((e) => `<td>${celda(precio(id, k, e))}</td>`).join('')}</tr>`).join('');
    const faq = [
      ['¿Hasta qué edad puedo afiliarme a un seguro de salud en Colombia?',
        '<p>Depende del plan. Los límites más amplios los tienen Allianz (hasta los 69 años y 364 días) y SURA Salud Clásico (menores de 70). Seguros Bolívar Salud a su Medida no tiene límite de edad de ingreso, y Mundial Silver acepta desde los 55 sin edad máxima (solo servicios ambulatorios). SURA Salud Global acepta menores de 63 años, AXA Colpatria hasta los 63, Bolívar Salud Integral hasta antes de los 60 y MAPFRE hasta los 59 años y 364 días.</p>'],
      ['¿Me pueden sacar del seguro de salud cuando cumpla cierta edad?',
        '<p>No en los planes que comparamos: una vez adentro, la permanencia es vitalicia o ilimitada según sus clausulados. Lo que sí cambia con la edad es la tarifa, que se ajusta en cada renovación por rango de edad.</p>'],
      ['¿Qué exámenes me piden para afiliarme después de los 55?',
        '<p>Varía por compañía. En Allianz, por ejemplo, la guía técnica de suscripción exige valoración médica desde los 55 años; entre los 60 y los 69 pide exámenes aunque vengas con continuidad de otra compañía, y a las mujeres mayores de 55 les solicita mamografía, ecografía pélvica y citología recientes.</p>'],
      ['¿Cuál es la opción más económica para una persona mayor de 70?',
        '<p>Entre los planes que comparamos, los que aceptan nuevos afiliados después de los 70 son Seguros Bolívar Salud a su Medida y Mundial Silver (este último es ambulatorio y no publica tarifa). El plan M tiene tarifa única de ' + fmt(precio('bolivar', 'liv', 75).price) + ' al mes más IVA a cualquier edad, pero es ambulatorio (no cubre hospitalización). El plan L sí incluye hospitalización y exige evaluación médica.</p>'],
    ];
    add('adultos-mayores', 'Adultos mayores',
      'Seguro de salud para mayores de 60 y 70 años: precios 2026',
      'Hasta qué edad te puedes afiliar a un seguro de salud en Colombia: límites de SURA, Bolívar, Allianz y AXA según clausulado y precios a los 60, 65 y 70.',
      'Seguro de salud para adultos mayores: hasta qué edad te puedes afiliar',
      'Después de los 60 las opciones se reducen, pero no desaparecen. Revisamos el clausulado de cada compañía para decirte, con fuente, hasta qué edad acepta nuevos afiliados y cuánto cuesta.',
      `<h2>La respuesta corta</h2>
<p>En Colombia puedes contratar un seguro de salud después de los 60 años con <strong>Allianz</strong> (hasta los 69 años y 364 días), <strong>SURA Salud Clásico</strong> (menores de 70) o <strong>Seguros Bolívar Salud a su Medida</strong>, que no tiene límite de edad de ingreso. En todos los casos la permanencia es vitalicia: una vez adentro, no te retiran por cumplir años.</p>
<h2>Edad máxima de ingreso por aseguradora</h2>
<div class="tabla-wrap"><table class="dato">
<caption class="vh">Edad máxima de ingreso y permanencia de cada plan de salud</caption>
<thead><tr><th scope="col">Compañía</th><th scope="col">Plan</th><th scope="col">Ingreso</th><th scope="col">Permanencia</th><th scope="col">Fuente</th></tr></thead>
<tbody>${EDADES.map((r) => `<tr><th scope="row">${esc(r[0])}</th><td>${esc(r[1])}</td><td><strong>${esc(r[2])}</strong></td><td>${esc(r[3])}</td><td class="src">${esc(r[4])}</td></tr>`).join('')}</tbody>
</table></div>
<h2>Cuánto cuesta a los 60, 65 y 70 años</h2>
<p>Valores mensuales de referencia. Cuando un plan no acepta nuevos afiliados a esa edad, lo indicamos.</p>
<div class="tabla-wrap"><table class="dato num">
<caption class="vh">Precio mensual aproximado por plan y edad</caption>
<thead><tr><th scope="col">Plan</th>${edades.map((e) => `<th scope="col">${e} años</th>`).join('')}</tr></thead>
<tbody>${filasPrecio}</tbody>
</table></div>
<h2>Seguro de salud y medicina prepagada para mayores de 70 años</h2>
<p>Después de los 70 quedan dos opciones entre los planes que comparamos: <strong>Seguros Bolívar Salud a su Medida</strong>, sin límite de edad de ingreso, y <strong>Mundial Silver</strong>, que recibe desde los 55 años sin edad máxima y es solo ambulatorio. La <strong>medicina prepagada de Coomeva</strong> recibe nuevos afiliados hasta los 59 años, así que a esta edad se contrata una póliza de salud.</p>
<ul>
<li><strong>Si necesitas hospitalización:</strong> el plan L de Bolívar Salud a su Medida la incluye y exige evaluación médica.</li>
<li><strong>Si buscas consultas y exámenes sin evaluación de salud:</strong> los planes S y M de Bolívar Salud a su Medida. El plan M cuesta ${fmt(precio('bolivar', 'liv', 75).price)} al mes más IVA a cualquier edad, pero es ambulatorio.</li>
<li><strong>Si ya tienes póliza o prepagada:</strong> antes de retirarte, confirma que el plan nuevo te acepte. En los planes que comparamos la permanencia es vitalicia o ilimitada.</li>
</ul>
<h2>Lo que conviene saber antes de afiliarte</h2>
<ul>
<li><strong>Entre más tarde, menos opciones.</strong> A los 59 tienes las seis compañías disponibles; a los 64, Allianz, SURA Clásico, Bolívar Salud a su Medida y Mundial Silver; después de los 70, solo Bolívar Salud a su Medida y Mundial Silver.</li>
<li><strong>Las preexistencias pesan.</strong> Con la edad aumentan los diagnósticos previos, y cada compañía decide si los acepta, los excluye o les pone condiciones. Declararlos con honestidad es obligatorio (artículo 1058 del Código de Comercio).</li>
<li><strong>Hay planes sin evaluación de salud.</strong> Los planes S y M de Bolívar Salud a su Medida no tienen en cuenta el estado de salud para afiliarse, pero son ambulatorios: cubren consultas y exámenes, no hospitalización.</li>
<li><strong>Asegúrate antes del cumpleaños clave.</strong> Si estás cerca de un límite (60, 63 o 70 años), la fecha de afiliación decide si puedes entrar al plan que quieres.</li>
</ul>
${cta(MSG_60, 'Seguro para mayores de 60')}`, faq);
  }

  // ================= 2. EMBARAZO =================
  {
    const REGLAS = [
      ['SURA', 'Salud Global y Clásico', 'El embarazo debe iniciar después del día 60 del ingreso si eres la única asegurada (en pólizas familiares o colectivas, después del ingreso).', 'No', 'Cláusula 1.4'],
      ['SURA', 'PAC «Salud Para Todos»', 'La fecha probable de parto debe ser posterior a 300 días desde el ingreso.', 'No', 'Cláusula 1.1.2'],
      ['Seguros Bolívar', 'Salud Integral', 'El embarazo debe iniciar después del segundo mes de permanencia (tercer mes si eres la única asegurada).', 'No', 'Cláusula 4.2, PH-028'],
      ['Seguros Bolívar', 'Salud a su Medida plan L', 'Período de carencia de maternidad de 12 meses.', 'No', 'Cláusula 4.1'],
      ['Seguros Bolívar', 'Salud a su Medida planes S y M', 'No incluyen maternidad: son planes ambulatorios.', 'No', 'Clausulado planes S y M'],
      ['Allianz', 'Gold Plus y Care 4', 'El embarazo debe iniciar después de 60 días de la inclusión.', 'Sí, con anexo', 'Condicionado Gold Plus y guía técnica'],
      ['AXA Colpatria', 'Fesalud y Original', 'El embarazo debe iniciar después de 90 días de vigencia.', 'Sí, con anexo', 'Cláusula de maternidad'],
      ['Seguros Mundial', 'Salud Mundial 360', 'El embarazo debe iniciar 60 días después del ingreso (30 días en póliza familiar o colectiva).', 'No', 'Cláusulas 1.1.3 y 3.6'],
      ['Seguros Mundial', 'Mundial Esencial y Silver', 'No incluyen maternidad.', 'No', 'Exclusiones del clausulado'],
      ['MAPFRE', 'Excelencia, Preferencial y Vital', 'El embarazo debe iniciar 30 días después del ingreso si hay 2 o más asegurados, o desde el segundo año si eres la única asegurada.', 'No', 'Cláusulas 5.13 (5.9 en Vital) y 2.1.21'],
    ];
    const faq = [
      ['¿Puedo afiliarme a un seguro de salud si ya estoy embarazada?',
        '<p>Sí, puedes afiliarte, pero en la mayoría de planes ese embarazo y su parto no quedarán cubiertos, porque el clausulado exige que el embarazo inicie después del ingreso o fija un período de carencia. Las excepciones son Allianz y AXA Colpatria, que ofrecen anexos de maternidad con costo adicional.</p>'],
      ['¿Cuánto cuesta el anexo de maternidad en curso de Allianz?',
        '<p>Según la guía técnica de suscripción de Allianz, aproximadamente $10.500.000 más IVA del 5 % entre las semanas 13 y 24 de gestación, y $14.500.000 más IVA entre las semanas 24 y 36. Se paga de contado con la póliza anual, aplica solo para embarazo único y gestantes de 18 a 38 años. Como el documento puede haberse actualizado, confírmalo con un asesor antes de decidir.</p>'],
      ['¿Me cubren al bebé si nace estando yo asegurada?',
        '<p>Sí, si el embarazo estaba cubierto por la póliza y lo incluyes a tiempo: 30 días después del nacimiento en SURA, Seguros Bolívar y AXA Colpatria, y 60 días en Allianz. Ojo: el anexo de maternidad de AXA para embarazos en curso excluye la atención neonatal del recién nacido.</p>'],
      ['¿Con cuánta anticipación debo afiliarme si planeo un embarazo?',
        '<p>Como mínimo, dos a tres meses antes de buscarlo en SURA, Bolívar Salud Integral o Allianz, y tres meses en AXA Colpatria. Para el plan L de Bolívar se necesitan 12 meses y para el complementario de EPS SURA la fecha de parto debe caer después de 300 días del ingreso.</p>'],
    ];
    add('embarazo', 'Embarazo y maternidad',
      'Seguro de salud si estás embarazada: qué cubre cada uno',
      '¿Te cubre el seguro de salud si ya estás embarazada? Reglas de maternidad de SURA, Bolívar, Allianz y AXA y qué anexos cubren el embarazo en curso.',
      '¿Me cubre el seguro de salud si ya estoy embarazada?',
      'Es una de las dudas más frecuentes y la que más sorpresas genera. Revisamos la cláusula de maternidad de cada compañía para que sepas qué esperar antes de firmar.',
      `<h2>La respuesta corta</h2>
<p>Por regla general, <strong>no</strong>. Los seguros de salud exigen que el embarazo inicie después de la fecha de ingreso o fijan un período de carencia de maternidad, así que un embarazo en curso queda sin cobertura de parto. Las dos excepciones son <strong>Allianz</strong> y <strong>AXA Colpatria</strong>, que ofrecen anexos para cubrir el embarazo en curso pagando una prima adicional.</p>
<h2>Regla de maternidad de cada aseguradora</h2>
<div class="tabla-wrap"><table class="dato">
<caption class="vh">Regla de maternidad y cobertura del embarazo en curso por plan</caption>
<thead><tr><th scope="col">Compañía</th><th scope="col">Plan</th><th scope="col">Regla de maternidad</th><th scope="col">¿Cubre un embarazo en curso?</th><th scope="col">Fuente</th></tr></thead>
<tbody>${REGLAS.map((r) => `<tr><th scope="row">${esc(r[0])}</th><td>${esc(r[1])}</td><td>${esc(r[2])}</td><td><strong>${esc(r[3])}</strong></td><td class="src">${esc(r[4])}</td></tr>`).join('')}</tbody>
</table></div>
<h2>Las dos opciones si ya estás embarazada</h2>
<h3>Allianz: anexo de maternidad en curso</h3>
<ul>
<li>Aplica entre las semanas 13 y 36 de gestación, para embarazo único y gestantes de 18 a 38 años.</li>
<li>Costo aproximado según la guía técnica de Allianz: <strong>$10.500.000 + IVA</strong> (semanas 13 a 24) o <strong>$14.500.000 + IVA</strong> (semanas 24 a 36), de contado y con póliza de pago anual.</li>
<li>Debes ingresar acompañada de otra persona asegurada y presentar la historia clínica obstétrica y los exámenes del embarazo.</li>
</ul>
<h3>AXA Colpatria: asistencia opcional de maternidad</h3>
<ul>
<li>Cubre los controles y el parto del embarazo que tengas al ingresar, pagando una prima adicional.</li>
<li>No es automática: AXA se reserva el derecho de otorgarla después de valorar el riesgo.</li>
<li><strong>Excluye la atención neonatal del recién nacido</strong>, algo clave para planear gastos.</li>
</ul>
<h2>Si estás planeando un embarazo</h2>
<p>Afíliate antes de buscarlo. Con el tiempo de espera cumplido, el embarazo, el parto y las coberturas del recién nacido (incluidas enfermedades congénitas) quedan amparadas sin anexos ni recargos. El requisito más corto es de 60 días (SURA y Allianz) y el más largo, 12 meses (Bolívar plan L).</p>
${cta('Hola Vera Seguros, estoy embarazada o planeo un embarazo y quiero asesoría de seguro de salud.', 'Asesoría de maternidad')}`, faq);
  }

  // ================= 3. PRECIOS =================
  {
    const edades = [25, 35, 45, 55, 62];
    const filas = PLANES.map(([id, k, co]) => `<tr><th scope="row">${esc(co)} — ${esc(plan(id, k).plan)}<br><span class="nivel">Plan ${NIVEL[k].toLowerCase()}</span></th>${edades.map((e) => `<td>${celda(precio(id, k, e))}</td>`).join('')}</tr>`).join('');
    const rango = (k, e) => {
      const v = PLANES.filter((x) => x[1] === k).map(([id]) => precio(id, k, e).price).filter((x) => x != null);
      return [Math.min(...v), Math.max(...v)];
    };
    const [c1, c2] = rango('cla', 35), [p1, p2] = rango('sup', 35);
    const bq = precio('bolivar', 'sup', 55, 'barranquilla').price, md = precio('bolivar', 'sup', 55).price;
    const faq = [
      ['¿Cuánto cuesta un seguro de salud en Colombia?',
        `<p>A los 35 años, un seguro de salud completo cuesta aproximadamente entre ${fmt(c1)} y ${fmt(c2)} al mes más IVA, y uno premium entre ${fmt(p1)} y ${fmt(p2)} más IVA. Los planes livianos parten de unos ${fmt(precio('bolivar', 'liv', 35).price)} más IVA; el factor que más mueve el precio es la edad.</p>`],
      ['¿Cuánto cuesta un seguro de salud para una persona de 35 años?',
        `<p>Aproximadamente entre ${fmt(c1)} y ${fmt(c2)} al mes más IVA en un plan completo, y entre ${fmt(p1)} y ${fmt(p2)} más IVA en un plan premium, según la aseguradora.</p>`],
      ['¿Por qué sube tanto el precio con la edad?',
        '<p>Las tarifas se definen por rangos de edad porque el riesgo de uso de servicios médicos crece con los años. El salto suele notarse al pasar de los 40 y de los 50, y se aplica en cada renovación.</p>'],
      ['¿El precio del seguro de salud cambia según la ciudad?',
        `<p>En algunos planes sí. En Seguros Bolívar Salud Integral, Barranquilla tiene una tarifa más alta desde los 45 años: a los 55 cuesta ${fmt(bq)} más IVA frente a ${fmt(md)} en Medellín. SURA también ajusta por ciudad, aunque no publica esa tabla.</p>`],
      ['¿Los precios incluyen IVA?',
        '<p>No. Todos los valores de este sitio se muestran antes de IVA; para las pólizas de salud el IVA es del 5 % (Estatuto Tributario, artículo 468-3). Seguros Bolívar publica las tarifas de Salud a su Medida con IVA incluido: aquí las mostramos sin IVA para que puedas compararlas en igualdad de condiciones.</p>'],
    ];
    // Preguntas 2-4 de Search Console (dic-2026). SURA: tablas 2026 de intermediarios autorizados (las del cotizador).
    const EXTRA = [
      ['¿Cuánto cuesta la póliza de salud de SURA?', `<p>A los 35 años, la póliza ${esc(plan('sura', 'cla').plan)} de SURA cuesta ${fmt(precio('sura', 'cla', 35).price)} al mes y la ${esc(plan('sura', 'sup').plan)} ${fmt(precio('sura', 'sup', 35).price)}, más IVA; a los 45 suben a ${fmt(precio('sura', 'cla', 45).price)} y ${fmt(precio('sura', 'sup', 45).price)}. Son valores de referencia de las tablas 2026 de intermediarios autorizados de SURA, que también ajusta la tarifa por ciudad; ve todos los planes en <a href="/seguros/salud/sura/">seguros de salud SURA</a>.</p>`],
      ['¿Cómo cotizar una póliza de salud?', '<p>En el <a href="/seguros/salud/#cotizador">cotizador de salud</a> pones tu edad y ves el precio aproximado y las coberturas de cada plan lado a lado. Cuando eliges uno, un asesor de Vera Seguros te lo cotiza en firme por WhatsApp sin costo, porque la tarifa definitiva la fija cada aseguradora según tu perfil.</p>'],
      ['¿Cuánto cuesta un seguro complementario de salud?', `<p>El plan complementario ${esc(plan('sura', 'liv').plan)} cuesta ${fmt(precio('sura', 'liv', 35).price)} al mes a los 35 años y ${fmt(precio('sura', 'liv', 45).price)} a los 45, más IVA. Solo lo puedes tomar si estás afiliado a EPS SURA, porque el complementario siempre es de tu propia EPS.</p>`],
      // Preguntas 5-10 (dic-2026).
      ['¿Cuánto vale un seguro médico en Colombia?', `<p>Depende sobre todo de la edad: un plan completo cuesta entre ${fmt(rango('cla', 35)[0])} y ${fmt(rango('cla', 35)[1])} al mes a los 35 años, entre ${fmt(rango('cla', 45)[0])} y ${fmt(rango('cla', 45)[1])} a los 45 y entre ${fmt(rango('cla', 55)[0])} y ${fmt(rango('cla', 55)[1])} a los 55, más IVA. El salto suele notarse al pasar de los 40 y de los 50, y se aplica en cada renovación.</p>`],
      ['¿Cuánto cuestan los seguros médicos privados?', `<p>A los 35 años van de ${fmt(rango('liv', 35)[0])} al mes en el plan más liviano (Bolívar Salud a su Medida plan M, ambulatorio) a ${fmt(rango('sup', 35)[1])} en el premium más caro que comparamos, más IVA. Entre esos extremos, un plan completo cuesta entre ${fmt(c1)} y ${fmt(c2)}.</p>`],
      ['¿Qué incluye un seguro de salud completo?', '<p>Un plan completo, como SURA Salud Clásico, Allianz Gold Plus 1 o AXA Original Amparado, incluye consulta con especialistas, hospitalización, UCI y cirugías, urgencias y maternidad, que suele tener período de carencia. Frente a un premium, normalmente no incluye cobertura internacional ni libre elección de médicos: SURA Salud Clásico no tiene cobertura internacional y Allianz Gold Plus 1 atiende solo dentro de su red.</p>'],
      ['¿Qué tipos de seguros de salud hay en Colombia?', '<p>Hay tres formas de tener salud privada además de tu EPS: la medicina prepagada, que vende una empresa de medicina prepagada con red propia o adscrita; la póliza de salud, que vende una aseguradora y cubre gastos médicos según el clausulado; y el plan complementario, que vende tu propia EPS. Las tres exigen estar afiliado a una EPS, y dentro de las pólizas hay planes premium, completos y livianos.</p>'],
      ['¿Cuánto cuesta el plan Salud Clásico de SURA?', `<p>A los 25 años cuesta ${fmt(precio('sura', 'cla', 25).price)} al mes, a los 35 ${fmt(precio('sura', 'cla', 35).price)}, a los 45 ${fmt(precio('sura', 'cla', 45).price)} y a los 55 ${fmt(precio('sura', 'cla', 55).price)}, más IVA, según las tablas 2026 de intermediarios autorizados de SURA. Recibe a menores de 70 años, con permanencia vitalicia, y SURA ajusta la tarifa por ciudad.</p>`],
      ['¿Qué planes de seguro de salud hay?', `<p>En las cuatro aseguradoras que más cotizamos hay planes de tres niveles: premium (${PLANES.filter((x) => x[1] === 'sup').map(([id, , co]) => `${co} ${plan(id, 'sup').plan}`).join(', ')}), completos (${PLANES.filter((x) => x[1] === 'cla').map(([id, , co]) => `${co} ${plan(id, 'cla').plan}`).join(', ')}) y livianos (${PLANES.filter((x) => x[1] === 'liv').map(([id, , co]) => `${co} ${plan(id, 'liv').plan}`).join(', ')}). Además están MAPFRE (Excelencia, Preferencial y Vital), Seguros Mundial (360, Esencial y Silver) y los programas de medicina prepagada de Coomeva.</p>`],
    ];
    faq.splice(1, 0, ...EXTRA);
    add('precios', 'Precios 2026',
      'Precios de seguros de salud en Colombia 2026 por edad',
      'Cuánto cuesta un seguro de salud en Colombia en 2026: precios mensuales por edad de SURA, Bolívar, Allianz y AXA en planes premium, completos y livianos.',
      '¿Cuánto cuesta un seguro de salud en Colombia en 2026?',
      'Casi nadie publica precios, así que los reunimos: valores mensuales aproximados por edad para los planes de las cuatro aseguradoras que más cotizamos.',
      `<h2>¿Cuánto cuesta un seguro de salud en Colombia?</h2>
<p>A los 35 años, un seguro de salud completo cuesta aproximadamente entre <strong>${fmt(c1)} y ${fmt(c2)} al mes más IVA</strong>, y uno premium entre <strong>${fmt(p1)} y ${fmt(p2)} más IVA</strong>. Los planes livianos parten de unos <strong>${fmt(precio('bolivar', 'liv', 35).price)} más IVA</strong>. El factor que más mueve el precio es la edad.</p>
${EXTRA.map(([q, a]) => `<h2>${esc(q)}</h2>\n${a}`).join('\n')}
<h2>Precio mensual por edad y plan</h2>
<p>Valores de referencia (en Seguros Bolívar, zona I). Si un plan no acepta nuevos afiliados a esa edad, lo indicamos.</p>
<div class="tabla-wrap"><table class="dato num">
<caption class="vh">Precio mensual aproximado de cada plan de salud por edad</caption>
<thead><tr><th scope="col">Plan</th>${edades.map((e) => `<th scope="col">${e} años</th>`).join('')}</tr></thead>
<tbody>${filas}</tbody>
</table></div>
<p>MAPFRE (Excelencia, Preferencial y Vital) y Seguros Mundial (360 y Esencial) no publican tarifas: su valor se cotiza directamente con el asesor.</p>
<h2>Precios de medicina prepagada 2026 (Coomeva)</h2>
${tablaPrepagada(edades.slice(0, 4), PREPAGADA.filter((c) => ['coomeva-oro', 'coomeva-plata', 'coomeva-trad'].includes(c.id)))}
<p>Los 7 programas de Coomeva, con sus diferencias, están en la <a href="/seguros/salud/medicina-prepagada/">guía de medicina prepagada</a>.</p>
<h2>Qué hace variar el precio</h2>
<ul>
<li><strong>La edad</strong>, sobre todo al pasar de los 40 y de los 50 años.</li>
<li><strong>El nivel del plan:</strong> los premium suman habitación individual o suite, libre elección o cobertura internacional.</li>
<li><strong>Los deducibles y copagos:</strong> los planes Salud a su Medida de Bolívar cuestan menos porque cobran un deducible por evento.</li>
<li><strong>La ciudad:</strong> en Bolívar Salud Integral, Barranquilla es más costosa desde los 45 años.</li>
<li><strong>El estado de salud:</strong> las preexistencias pueden generar exclusiones o condiciones especiales.</li>
</ul>
<p>Para ver el valor exacto de tu edad, con coberturas lado a lado, usa el <a href="/seguros/salud/#cotizador">comparador de seguros de salud</a>.</p>
${cta('Hola Vera Seguros, quiero conocer el precio de un seguro de salud para mi edad.', 'Cotizar mi seguro de salud')}`, faq);
  }

  // ================= 4. COMPARATIVO =================
  {
    const FICHAS = [
      ['SURA', 'Salud Global (premium), Salud Clásico (completo) y el complementario «Salud Para Todos» de EPS SURA.',
        ['Red nacional y sedes propias en varias ciudades', 'Salud Clásico acepta afiliados hasta antes de los 70', 'Global incluye cobertura internacional'],
        'Quien quiere la red SURA y, si ya pasó los 63, entrar por Salud Clásico.'],
      ['Seguros Bolívar', 'Salud Integral (premium) y Salud a su Medida, con planes L y M.',
        ['Único tarifario oficial publicado', 'Salud a su Medida sin límite de edad de ingreso', 'Plan M con tarifa única a cualquier edad'],
        'Presupuestos ajustados y personas mayores que no tienen otra opción.'],
      ['Allianz', 'Gold Plus 2 (premium), Gold Plus 1 (completo) y Care 4 (liviano).',
        ['Ingreso hasta los 69 años y 364 días', 'Gold Plus 2 incluye cobertura fuera de red por reembolso', 'Anexo para embarazos en curso'],
        'Quien quiere libre elección de médicos o necesita afiliarse entre los 63 y los 69.'],
      ['AXA Colpatria', 'Fesalud Amparado (premium) y Original Amparado (completo).',
        ['Especialistas sin copago en sus centros médicos', 'Coberturas de cáncer y enfermedad renal sin límite en Fesalud', 'Anexo opcional para embarazos en curso'],
        'Quien usa los centros médicos AXA y busca cero copagos.'],
    ];
    const tabla35 = ['sup', 'cla'].map((k) => `<tr><th scope="row">Plan ${NIVEL[k].toLowerCase()}</th>${['sura', 'bolivar', 'allianz', 'axa'].map((id) => `<td>${esc(plan(id, k).plan)}<br><strong>${celda(precio(id, k, 35))}</strong></td>`).join('')}</tr>`).join('');
    const faq = [
      ['¿Cuál es la mejor aseguradora de salud en Colombia?',
        '<p>No hay una sola respuesta: depende de tu edad, tu presupuesto y qué clínicas quieres usar. Allianz es la más flexible en edad de ingreso, Bolívar la más económica y la única sin límite de edad en Salud a su Medida, SURA tiene sedes propias y red abierta de especialistas para consulta externa y AXA Colpatria la que elimina copagos en sus centros médicos.</p>'],
      ['¿Qué es más barato, SURA o Allianz?',
        `<p>A los 35 años, en plan completo, SURA Salud Clásico cuesta aproximadamente ${fmt(precio('sura', 'cla', 35).price)} al mes y Allianz Gold Plus 1 ${fmt(precio('allianz', 'cla', 35).price)}. En plan premium, SURA Salud Global cuesta ${fmt(precio('sura', 'sup', 35).price)} y Allianz Gold Plus 2 ${fmt(precio('allianz', 'sup', 35).price)}, todos antes de IVA. La diferencia cambia con la edad.</p>`],
      ['¿Todas las aseguradoras piden estar afiliado a una EPS?',
        '<p>Sí. En Colombia los planes voluntarios de salud complementan el sistema obligatorio, así que necesitas estar afiliado a una EPS. El complementario «Salud Para Todos» exige, además, que esa EPS sea EPS SURA.</p>'],
    ];
    add('comparativo-aseguradoras', 'SURA vs. Allianz vs. Bolívar vs. AXA',
      'Comparativo de seguros de salud en Colombia 2026: 4 compañías',
      'Comparativo de seguros de salud en Colombia: SURA, Allianz, Bolívar y AXA Colpatria lado a lado, con precios 2026, edades de ingreso y para quién conviene.',
      'Comparativo de seguros de salud en Colombia: SURA, Allianz, Bolívar y AXA',
      'Las cuatro compañías que más cotizamos, comparadas en lo que de verdad cambia tu decisión: precio, edad de ingreso, red y condiciones.',
      `<h2>¿Cuál es el mejor seguro de salud en Colombia?</h2>
<p>No hay uno mejor para todos. Según los clausulados y las tarifas de referencia de 2026: <strong>Seguros Bolívar Salud a su Medida</strong> es el de menor precio y no tiene límite de edad de ingreso; <strong>Allianz</strong> y <strong>SURA Salud Clásico</strong> reciben afiliados hasta antes de los 70; <strong>SURA Salud Global</strong> incluye cobertura en el exterior; y <strong>AXA Colpatria</strong> atiende con especialistas sin copago en sus centros médicos. El mejor para ti es el que tiene tus clínicas, te acepta a tu edad y puedes pagar con los años.</p>
<h2>Precio del plan completo por edad</h2>
<p>Valores mensuales de referencia, antes de IVA.</p>
<div class="tabla-wrap"><table class="dato num">
<caption class="vh">Precio mensual de referencia del plan completo a los 25, 45 y 55 años</caption>
<thead><tr><th scope="col">Aseguradora y plan</th>${[25, 45, 55].map((e) => `<th scope="col">${e} años</th>`).join('')}</tr></thead>
<tbody>${[['sura', 'SURA'], ['bolivar', 'Seguros Bolívar'], ['allianz', 'Allianz'], ['axa', 'AXA Colpatria']].map(([id, co]) => `<tr><th scope="row">${esc(co)} — ${esc(plan(id, 'cla').plan)}</th>${[25, 45, 55].map((e) => `<td>${celda(precio(id, 'cla', e))}</td>`).join('')}</tr>`).join('')}</tbody>
</table></div>
<h2>Plan premium y plan completo a los 35 años</h2>
<p>Valores mensuales de referencia, antes de IVA.</p>
<div class="tabla-wrap"><table class="dato num">
<caption class="vh">Precio mensual aproximado a los 35 años por aseguradora y nivel de plan</caption>
<thead><tr><th scope="col">Nivel</th><th scope="col">SURA</th><th scope="col">Bolívar</th><th scope="col">Allianz</th><th scope="col">AXA Colpatria</th></tr></thead>
<tbody>${tabla35}</tbody>
</table></div>
<h2>Cada aseguradora, en resumen</h2>
${FICHAS.map(([co, planes, pros, ideal]) => `<h3>${esc(co)}</h3>
<p>${esc(planes)}</p>
<ul>${pros.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
<p><strong>Ideal para:</strong> ${esc(ideal)}</p>`).join('\n')}
<h3>¿Y Seguros Mundial?</h3>
<p>Tiene tres planes individuales: Salud Mundial 360 (premium, con hospitalización sin límite de días en su red), Mundial Esencial (liviano, ambulatorio y sin períodos de carencia) y Mundial Silver (desde los 55 años, solo ambulatorio y sin edad máxima de ingreso). No publica tarifas, así que su valor se cotiza con el asesor.</p>
<h3>¿Y MAPFRE?</h3>
<p>Tiene tres planes individuales en pesos: Salud Excelencia (premium, con libre elección de médicos por reembolso, habitación suite y asistencia en viajes), Salud Preferencial (completo, solo en su red) y Salud Vital (liviano, de base hospitalaria: consultas y urgencias se contratan aparte). Acepta nuevos afiliados hasta los 59 años y 364 días y no publica tarifas, así que su valor se cotiza con el asesor.</p>
<h2>Cómo decidir</h2>
<ol>
<li><strong>Define tu presupuesto mensual</strong> y descarta lo que no cabe.</li>
<li><strong>Revisa tu edad frente a los límites de ingreso</strong> (consulta la <a href="/seguros/salud/adultos-mayores/">guía de adultos mayores</a>).</li>
<li><strong>Mira las clínicas de cada red</strong> en tu ciudad: de nada sirve un plan si tus médicos no están en él.</li>
<li><strong>Compara copagos y deducibles</strong>, no solo la prima mensual.</li>
</ol>
${cta('Hola Vera Seguros, quiero comparar SURA, Allianz, Bolívar y AXA para mi seguro de salud.', 'Comparar para mi caso')}`, faq);
  }

  // ================= 5. MEDICINA PREPAGADA =================
  {
    const rango = (k, e) => {
      const v = PLANES.filter((x) => x[1] === k).map(([id]) => precio(id, k, e).price).filter((x) => x != null);
      return [Math.min(...v), Math.max(...v)];
    };
    const [c1, c2] = rango('cla', 35), [p1, p2] = rango('sup', 35);
    const pac = precio('sura', 'liv', 35).price, planM = precio('bolivar', 'liv', 35).price;
    const [mp1, mp2] = rangoPrepagada(35);
    const TABLA = [
      ['Quién la vende', 'Empresas de medicina prepagada', 'Aseguradoras', 'Tu propia EPS'],
      ['Quién la vigila', 'Superintendencia Nacional de Salud', 'Superintendencia Financiera', 'Superintendencia Nacional de Salud'],
      ['Cómo funciona', 'Red propia o adscrita de médicos y clínicas, con bonos o copagos por servicio', 'Cubre gastos médicos según el clausulado; algunos planes permiten libre elección o reembolso', 'Mejora el plan básico de la EPS: cita directa con especialistas y habitación individual'],
      ['Cobertura internacional', 'Según el plan', 'Disponible en planes premium (p. ej. SURA Salud Global o AXA Fesalud)', 'Normalmente no'],
      ['Necesitas EPS', 'Sí', 'Sí', 'Sí, y debe ser la misma EPS'],
    ];
    // Coberturas de cada programa Coomeva, leídas del cotizador (filas de COB_ROWS: 2 hospitalización, 6 maternidad, 8 copagos, 11 ideal para).
    const filasProgramas = PREPAGADA.map((c) => `<tr><th scope="row">${esc(c.mp.plan)}</th>${[2, 6, 8, 11].map((i) => `<td>${esc(c.mp.cob[i].t)}</td>`).join('')}</tr>`).join('');
    // Compañías que cotizamos: tipo de plan y edad de ingreso según clausulados (mismas reglas de la guía de adultos mayores).
    const COMPANIAS = [
      ['Coomeva Medicina Prepagada', 'Medicina prepagada: 7 programas, del ambulatorio a Oro Plus', 'Hasta 59 años (Plata Joven, hasta 35)', 'Tarifa oficial publicada por edad y sexo; Oro Plus y Plata Joven incluyen clínicas VIP'],
      ['Seguros SURA', 'Pólizas Salud Global y Salud Clásico; complementario «Salud Para Todos» de EPS SURA', 'Global: menor de 63 · Clásico: menor de 70', 'Red nacional y sedes propias; Salud Global incluye atención internacional'],
      ['Seguros Bolívar', 'Pólizas Salud Integral y Salud a su Medida (planes L y M)', 'Integral: antes de 60 · Salud a su Medida: sin límite', 'Único tarifario oficial publicado; plan M con tarifa única a cualquier edad'],
      ['Allianz', 'Pólizas Gold Plus 2, Gold Plus 1 y Care 4', 'Hasta 69 años y 364 días', 'Gold Plus 2 reembolsa atenciones fuera de su red'],
      ['AXA Colpatria', 'Pólizas Fesalud Amparado y Original Amparado', 'Hasta 63 años', 'Especialistas sin copago en sus centros médicos'],
      ['MAPFRE', 'Pólizas Salud Excelencia, Preferencial y Vital', 'Hasta 59 años y 364 días', 'Excelencia con libre elección de médicos por reembolso y habitación suite'],
      ['Seguros Mundial', 'Pólizas Salud Mundial 360, Esencial y Silver', '360 y Esencial: hasta 59 · Silver: desde 55, sin edad máxima', 'Esencial sin períodos de carencia; Silver es solo ambulatorio'],
    ];
    const faq = [
      ['¿Cuánto cuesta un plan de medicina prepagada en Colombia?',
        `<p>En 2026 la medicina prepagada de Coomeva cuesta desde ${fmt(rangoPrepagada(25)[0])} al mes a los 25 años, y a los 35 va de ${fmt(mp1)} a ${fmt(mp2)} según el programa y el sexo, antes de IVA.</p>`],
      ['¿Cuánto cuesta la medicina prepagada en Colombia en 2026?',
        `<p>Depende de la edad, el sexo y el programa. En Coomeva Medicina Prepagada, a los 35 años va de ${fmt(mp1)} (programa ambulatorio) a ${fmt(mp2)} (Oro Plus, mujer) al mes antes de IVA, según su tarifa oficial 2026.</p>`],
      ['¿La medicina prepagada paga IVA?',
        '<p>Sí. Los precios de esta página están antes de IVA, que en salud es del 5 %.</p>'],
      ['¿Qué diferencia hay entre medicina prepagada y póliza de salud?',
        '<p>La medicina prepagada funciona con una red de prestadores y bonos o copagos por servicio. La póliza de salud es un seguro de una aseguradora vigilada por la Superintendencia Financiera: cubre gastos médicos según el clausulado y, en los planes más completos, permite libre elección de médicos, reembolso o cobertura internacional. Para el usuario, ambas dan acceso privado a especialistas y hospitalización, complementario a la EPS.</p>'],
      ['¿Puedo tener medicina prepagada o póliza de salud sin EPS?',
        '<p>No. La medicina prepagada, las pólizas de salud y los planes complementarios son planes adicionales de salud (Decreto 806 de 1998) y exigen estar afiliado al sistema de salud a través de una EPS.</p>'],
      ['¿Cuánto cuesta la medicina prepagada o una póliza de salud en 2026?',
        `<p>Depende sobre todo de la edad y del plan. Como referencia, las pólizas de salud que comparamos cuestan a los 35 años entre ${fmt(c1)} y ${fmt(c2)} al mes en un plan completo, y entre ${fmt(p1)} y ${fmt(p2)} en un plan premium. Las opciones más económicas parten de unos ${fmt(planM)} (Bolívar Salud a su Medida plan M, ambulatorio) y el complementario de EPS SURA de ${fmt(pac)}. Son valores mensuales antes de IVA (5 %).</p>`],
      ['¿La medicina prepagada o la póliza cubren enfermedades preexistentes?',
        '<p>Depende del contrato. Al ingresar debes declarar tu estado de salud, y las enfermedades que ya tienes pueden quedar excluidas o sujetas a condiciones especiales. Por eso conviene comparar varias compañías antes de firmar.</p>'],
      ['¿Hay medicina prepagada para mayores de 60 o 65 años?',
        '<p>Coomeva Medicina Prepagada recibe nuevos afiliados hasta los 59 años. Después de esa edad las opciones son pólizas de salud: Allianz recibe hasta los 69 años y 364 días, SURA Salud Clásico a menores de 70 y Seguros Bolívar Salud a su Medida no tiene límite de edad de ingreso. Lo detallamos en la <a href="/seguros/salud/adultos-mayores/">guía para adultos mayores</a>.</p>'],
      ['¿Qué son los cupones de la medicina prepagada?',
        '<p>Son el pago que haces cada vez que usas un servicio, además de la cuota mensual. En Coomeva van de $17.300 a $83.400 según el servicio en Oro Plus y Plata Joven, y son de $36.600 por servicio en Plata Prime y Preferente (valores 2026). Los servicios hospitalarios no llevan cupón en esos programas.</p>'],
      ['¿La medicina prepagada cubre embarazo y parto?',
        '<p>Depende del programa. En Coomeva, Oro Plus, Plata Prime, Plata Joven, Preferente y Tradicional Especial incluyen maternidad; los dos programas ambulatorios no. Si ya estás embarazada o planeas estarlo, revisa las carencias en la <a href="/seguros/salud/embarazo/">guía de embarazo</a> antes de afiliarte.</p>'],
    ];
    const desde25 = rangoPrepagada(25)[0];
    // Preguntas 2-4 de Search Console (dic-2026), con precios del cotizador.
    const rangoMp = (e) => { const v = PREPAGADA.flatMap((c) => ['M', 'F'].map((x) => sx(c.mp, e, x).price)).filter(Number.isFinite); return [Math.min(...v), Math.max(...v)]; };
    const desde35 = (c) => Math.min(...['M', 'F'].map((s) => sx(c.mp, 35, s).price));
    const EXTRA = [
      ['¿Cuánto cuesta un seguro médico prepagado?', `<p>A los 35 años, un plan de medicina prepagada de Coomeva cuesta entre ${fmt(mp1)} y ${fmt(mp2)} al mes, y una póliza de salud completa entre ${fmt(c1)} y ${fmt(c2)}, antes de IVA. El precio depende sobre todo de la edad, el programa y, en Coomeva, el sexo.</p>`],
      ['¿Cuáles son los precios de la medicina prepagada en 2026?', `<p>En 2026, a los 35 años, los programas de Coomeva Medicina Prepagada cuestan desde: ${PREPAGADA.map((c) => `${esc(c.mp.plan)} ${fmt(desde35(c))}`).join(', ')}, al mes antes de IVA. Más abajo tienes cada programa por edad y sexo.</p>`],
      ['¿Cuánto cuesta la medicina prepagada de SURA?', `<p>SURA no vende medicina prepagada: vende pólizas de salud (Seguros SURA) y un plan complementario (EPS SURA). A los 35 años, la póliza ${esc(plan('sura', 'cla').plan)} cuesta ${fmt(precio('sura', 'cla', 35).price)} al mes, la ${esc(plan('sura', 'sup').plan)} ${fmt(precio('sura', 'sup', 35).price)} y el complementario ${esc(plan('sura', 'liv').plan)} ${fmt(pac)}, más IVA; los detalles están en <a href="/seguros/salud/sura/">seguros de salud SURA</a>.</p>`],
      // Preguntas 5-10 (dic-2026). «Salud prepagada» se omite: es la misma pregunta que «cuánto vale».
      ['¿Cuánto vale la medicina prepagada en Colombia?', `<p>En Coomeva, la medicina prepagada vale entre ${fmt(rangoMp(25)[0])} y ${fmt(rangoMp(25)[1])} al mes a los 25 años, entre ${fmt(rangoMp(45)[0])} y ${fmt(rangoMp(45)[1])} a los 45 y entre ${fmt(rangoMp(55)[0])} y ${fmt(rangoMp(55)[1])} a los 55, antes de IVA. El rango depende del programa, de ambulatorio a Oro Plus, y del sexo.</p>`],
      ['¿Qué son los planes de medicina prepagada?', '<p>Son planes voluntarios de salud que se pagan con una cuota periódica y dan acceso a una red privada de médicos, especialistas y clínicas, además de lo que te cubre tu EPS. Los ofrecen empresas de medicina prepagada vigiladas por la Superintendencia Nacional de Salud, con bonos o copagos por servicio.</p>'],
      ['¿Cuánto cuesta la medicina prepagada para mayores de 60 años?', `<p>Coomeva no recibe nuevos afiliados después de los 59 años, así que a los 60 las opciones son pólizas de salud. A esa edad, ${esc(plan('bolivar', 'cla').plan)} de Seguros Bolívar cuesta ${fmt(precio('bolivar', 'cla', 60).price)} al mes, ${esc(plan('sura', 'cla').plan)} de SURA ${fmt(precio('sura', 'cla', 60).price)} y ${esc(plan('allianz', 'cla').plan)} de Allianz ${fmt(precio('allianz', 'cla', 60).price)}, más IVA; más edades en la <a href="/seguros/salud/adultos-mayores/">guía para adultos mayores</a>.</p>`],
      ['¿Cuál es la mejor medicina prepagada en Colombia?',
        '<p>No hay una mejor para todos: la mejor es la que tiene tus clínicas en la red, te acepta a tu edad y cuyo precio puedes sostener con los años. En Coomeva, Oro Plus es el programa más completo y Plata Joven da cobertura amplia a menor precio a menores de 35; lo explicamos en detalle en <a href="/blog/mejor-medicina-prepagada-colombia/">¿cuál es la mejor medicina prepagada en Colombia?</a></p>'],
      ['¿Qué planes de medicina prepagada de Coomeva hay?', `<p>Coomeva tiene ${PREPAGADA.length} programas: ${PREPAGADA.map((c) => esc(c.mp.plan)).join(', ')}. Van del más completo, Oro Plus (${esc(PREPAGADA[0].mp.cob[11].t.replace(/^Quien quiere lo más completo de Coomeva: /, ''))}), al de menor precio, Ambulatorio Esencial, que no incluye hospitalización.</p>`],
    ];
    faq.splice(1, 0, ...EXTRA);
    // Plan de nivel «Completo» de cada compañía a la misma edad (Medellín), del mismo cotizador.
    // Esta página es la dueña de «precios» y «cuánto cuesta» (incluye los factores que antes vivían en /blog/cuanto-cuesta-medicina-prepagada-colombia/, hoy redirigido aquí); «cuál es la mejor» vive en el blog.
    const EDADES_CIA = [25, 35, 45, 55, 65];
    const filasCia = DATA.filter((c) => c.cla).sort((a, b) => !!b.prepagada - !!a.prepagada).map((c) => `<tr><th scope="row">${esc(c.nombre)}<br><small>${esc(c.cla.plan)} · ${c.prepagada ? 'medicina prepagada' : 'póliza de salud'}</small></th>${EDADES_CIA.map((e) => `<td>${c.prepagada ? celdaSx(c.cla, e) : celda(precio(c.id, 'cla', e))}</td>`).join('')}<td><small>${esc(c.cla.vig)}</small></td></tr>`).join('');
    add('medicina-prepagada', 'Precios de medicina prepagada',
      'Medicina prepagada en Colombia: planes y precios 2026 por edad',
      `¿Cuánto vale la medicina prepagada? Desde ${fmt(desde25)} al mes a los 25 años. Precios 2026 por edad de Coomeva, SURA, Allianz, Bolívar y AXA, lado a lado.`,
      'Medicina prepagada en Colombia: planes, precios 2026 y cuánto cuesta por edad',
      'Precios mensuales por edad y sexo de los programas de Coomeva Medicina Prepagada y de las pólizas de salud de SURA, Allianz, Seguros Bolívar y AXA Colpatria, qué hace subir la cuota, cómo pagar menos y cómo cotizar el tuyo.',
      `<h2>¿Cuánto cuesta un plan de medicina prepagada en Colombia?</h2>
<p>En 2026 la medicina prepagada de Coomeva cuesta desde <strong>${fmt(desde25)} al mes</strong> a los 25 años, y a los 35 va de <strong>${fmt(mp1)} a ${fmt(mp2)}</strong> según el programa y el sexo, antes de IVA. Abajo tienes los precios por edad de cada compañía y de cada programa.</p>
<p class="puente">¿Todavía no sabes qué compañía elegir? Lee <a href="/blog/mejor-medicina-prepagada-colombia/">¿cuál es la mejor medicina prepagada?</a>: comparamos las 7 compañías y te decimos cuál conviene según tu edad y tu caso.</p>
<p>En Colombia hay tres formas de tener salud privada además de tu EPS: la <strong>medicina prepagada</strong>, la <strong>póliza de salud</strong> y el <strong>plan complementario</strong>. Las tres exigen estar afiliado a una EPS. La diferencia está en quién te atiende, cómo se pagan los servicios y qué tan amplia es la cobertura. A los 35 años, una póliza de salud completa cuesta aproximadamente entre <strong>${fmt(c1)} y ${fmt(c2)} al mes</strong>.</p>
${EXTRA.map(([q, a]) => `<h2>${esc(q)}</h2>\n${a}`).join('\n')}
<h2>Precios 2026 por compañía: prepagada y pólizas a la misma edad</h2>
<p>El plan de nivel completo de cada compañía, por mes y antes de IVA, como referencia. En Coomeva la tarifa cambia por sexo (H/M).</p>
<div class="tabla-wrap"><table class="dato num">
<caption class="vh">Precio mensual 2026 del plan completo de cada compañía por edad: medicina prepagada y pólizas de salud</caption>
<thead><tr><th scope="col">Compañía y plan</th>${EDADES_CIA.map((e) => `<th scope="col">${e} años</th>`).join('')}<th scope="col">Fuente de la tarifa</th></tr></thead>
<tbody>${filasCia}</tbody>
</table></div>
<p class="fuente">Tarifas del mismo cotizador de Vera Seguros; la columna de fuente indica si es tarifa oficial, de intermediario o referencia de mercado y su fecha. Seguros Mundial no publica tarifa: se cotiza con el asesor. El precio final depende de tu cotización y de la declaración de salud.</p>
<h2>Precios de medicina prepagada 2026: los programas de Coomeva</h2>
${tablaPrepagada([25, 35, 45, 55], PREPAGADA)}
<p>Compara estos programas con las pólizas de salud en el <a href="/seguros/salud/?tipo=prepagada#cotizador">comparador de medicina prepagada</a>: allí ves las coberturas de cada uno y lo cotizas por WhatsApp.</p>
<h2>Qué hace subir el precio de la medicina prepagada</h2>
<ul>
<li><strong>La edad.</strong> Es lo que más pesa: la tarifa se fija por rangos de edad y sube a medida que cumples años.</li>
<li><strong>El programa.</strong> Un programa ambulatorio cuesta mucho menos que uno con hospitalización, cirugía y clínicas VIP.</li>
<li><strong>El sexo.</strong> En Coomeva la tarifa de hombre y mujer es distinta en varias edades; en el programa Preferente, la tarifa de mujer incluye maternidad.</li>
<li><strong>Los cupones.</strong> Además de la cuota, pagas un cupón cada vez que usas un servicio; su valor cambia según el programa.</li>
<li><strong>El tipo de plan.</strong> Si eres asociado de la cooperativa Coomeva, el Plan Asociado es más barato que el Plan Familiar.</li>
<li><strong>Cuántas personas afilias.</strong> Cada miembro del grupo familiar paga su propia tarifa según su edad.</li>
<li><strong>Tu estado de salud.</strong> Las enfermedades preexistentes pueden quedar excluidas o con condiciones especiales.</li>
<li><strong>El IVA.</strong> Los precios de esta página están antes de IVA, que en salud es del 5 %.</li>
</ul>
<h2>Cómo pagar menos por la medicina prepagada</h2>
<ul>
<li>Afíliate joven: la tarifa de ingreso es más baja y la permanencia suele ser vitalicia.</li>
<li>Si eres asociado de la cooperativa Coomeva, pide el Plan Asociado: es más barato.</li>
<li>Compara con una póliza de salud: a veces da más cobertura por el mismo valor (mira la tabla por compañía de arriba).</li>
<li>No compares solo la cuota: suma los cupones que pagarías en un año según cuánto usas el servicio.</li>
</ul>
<p>El valor exacto para tu edad lo ves en el <a href="/seguros/salud/?tipo=prepagada#cotizador">cotizador de salud</a>.</p>
<h2>Qué cubre cada programa de Coomeva</h2>
<div class="tabla-wrap"><table class="dato">
<caption class="vh">Coberturas de los programas de Coomeva Medicina Prepagada 2026</caption>
<thead><tr><th scope="col">Programa</th><th scope="col">Hospitalización</th><th scope="col">Maternidad</th><th scope="col">Cupones</th><th scope="col">Ideal para</th></tr></thead>
<tbody>${filasProgramas}</tbody>
</table></div>
<p class="fuente">Coberturas según los programas Coomeva Medicina Prepagada 2026, las mismas de nuestro comparador. Todos los programas reciben nuevos afiliados hasta los 59 años, salvo Plata Joven (hasta los 35).</p>
<h2>¿Para quién es la medicina prepagada?</h2>
<p>Te conviene si ya estás afiliado a una EPS del régimen contributivo o de excepción (es requisito) y quieres <strong>ir directo al especialista</strong>, atenderte en una red privada de clínicas y no depender de los tiempos de la EPS. Es una buena opción para familias jóvenes que planean hijos, porque varios programas incluyen maternidad, y para quien quiere un precio de entrada con programas ambulatorios. Si tienes más de 59 años, quieres libre elección de médicos o cobertura en el exterior, una póliza de salud suele encajar mejor.</p>
<h2>Compañías que comparamos</h2>
<div class="tabla-wrap"><table class="dato">
<caption class="vh">Compañías de medicina prepagada y pólizas de salud que compara Vera Seguros</caption>
<thead><tr><th scope="col">Compañía</th><th scope="col">Qué ofrece</th><th scope="col">Edad máxima de ingreso</th><th scope="col">Lo que la distingue</th></tr></thead>
<tbody>${COMPANIAS.map((r) => `<tr><th scope="row">${esc(r[0])}</th><td>${esc(r[1])}</td><td>${esc(r[2])}</td><td>${esc(r[3])}</td></tr>`).join('')}</tbody>
</table></div>
<p>Las edades salen de los clausulados oficiales de cada compañía. Ve las cuatro aseguradoras que más cotizamos lado a lado en <a href="/seguros/salud/comparativo-aseguradoras/">SURA vs. Allianz vs. Bolívar vs. AXA</a> y, si buscas una recomendación según tu perfil, en <a href="/blog/mejor-medicina-prepagada-colombia/">¿cuál es la mejor medicina prepagada en Colombia?</a></p>
<h2>Prepagada, póliza o complementario: las diferencias</h2>
<div class="tabla-wrap"><table class="dato">
<caption class="vh">Diferencias entre medicina prepagada, póliza de salud y plan complementario</caption>
<thead><tr><th scope="col"></th><th scope="col">Medicina prepagada</th><th scope="col">Póliza de salud</th><th scope="col">Plan complementario</th></tr></thead>
<tbody>${TABLA.map((r) => `<tr><th scope="row">${esc(r[0])}</th><td>${esc(r[1])}</td><td>${esc(r[2])}</td><td>${esc(r[3])}</td></tr>`).join('')}</tbody>
</table></div>
<h2>Qué plan cotizar según tu perfil</h2>
<p>Un resumen por perfil; la comparación completa con criterios está en <a href="/blog/mejor-medicina-prepagada-colombia/">¿cuál es la mejor medicina prepagada en Colombia?</a></p>
<ul>
<li><strong>Si quieres libre elección de médicos o cobertura fuera de la red</strong>, una póliza premium como Allianz Gold Plus 2, que reembolsa atenciones fuera de su red.</li>
<li><strong>Si viajas o quieres respaldo internacional</strong>, planes como SURA Salud Global o AXA Colpatria Fesalud, que incluyen cobertura o asistencia en el exterior.</li>
<li><strong>Si tu prioridad es el precio</strong>, los planes con deducible de Seguros Bolívar Salud a su Medida o, si estás en EPS SURA, su complementario «Salud Para Todos».</li>
<li><strong>Si quieres medicina prepagada con clínicas VIP</strong>, Coomeva Oro Plus o Plata Joven (menores de 35); con presupuesto ajustado, Preferente o Tradicional Especial.</li>
<li><strong>Si tienes más de 60 años</strong>, revisa primero las edades de ingreso en la <a href="/seguros/salud/adultos-mayores/">guía para adultos mayores</a>.</li>
<li><strong>Si estás embarazada o planeas estarlo</strong>, revisa las carencias de maternidad en la <a href="/seguros/salud/embarazo/">guía de embarazo</a> antes de elegir.</li>
</ul>
<h2>Qué cotizamos en Vera Seguros</h2>
<p>Como asesores de seguros, comparamos medicina prepagada de Coomeva y pólizas de salud y planes complementarios de SURA, Seguros Bolívar, Allianz, AXA Colpatria, MAPFRE y Seguros Mundial. En el <a href="/seguros/salud/#cotizador">comparador de seguros de salud</a> ves precios aproximados para tu edad y las coberturas de cada plan lado a lado; cuando eliges uno, un asesor te lo cotiza por WhatsApp sin costo.</p>
${cta('Hola Vera Seguros, busco medicina prepagada o un seguro de salud y quiero asesoría.', 'Quiero asesoría de salud')}`, faq);
  }

  // ================= 6. CLAUSULADOS =================
  {
    const NIV = { sup: 'Premium', cla: 'Completo', liv: 'Liviano' };
    const fila = (planTxt, nivel, [l, u, d]) => `<tr><th scope="row">${esc(planTxt)}${l.startsWith('Nivel') ? ` — ${esc(l)}` : ''}</th><td>${esc(nivel)}</td><td>${esc(d)}</td><td><a href="${u}" target="_blank" rel="noopener">${/\.pdf($|[?#])/i.test(u) ? 'Ver PDF' : 'Ver anexo'}</a></td></tr>`;
    // Solo compañías con clausulado publicado (Coomeva entra cuando tengamos el PDF de su contrato).
    const tablas = DATA.map((c) => {
      const filas = ['sup', 'cla', 'liv'].filter((k) => c[k]).flatMap((k) => (c[k].claus || []).map((x) => fila(c[k].plan, NIV[k], x)))
        .concat(Object.values(c.programas || {}).flatMap((t) => (t.claus || []).map((x) => fila(t.plan, 'Medicina prepagada', x))))
        .concat((c.clausOtros || []).map(([pl, u, d]) => fila(pl, 'Fuera del comparador', ['', u, d])));
      if (!filas.length) return '';
      return `<h2>${esc(c.nombre)}</h2>
<div class="tabla-wrap"><table class="dato"><thead><tr><th scope="col">Plan</th><th scope="col">Nivel</th><th scope="col">Código y vigencia</th><th scope="col">Clausulado</th></tr></thead><tbody>${filas.join('')}</tbody></table></div>`;
    }).join('\n');
    const total = DATA.reduce((n, c) => n + ['sup', 'cla', 'liv'].filter((k) => c[k] && (c[k].claus || []).length).length
      + Object.values(c.programas || {}).filter((t) => (t.claus || []).length).length, 0);
    const clasico = plan('sura', 'cla').claus[0];
    const faq = [
      ['¿Qué es el clausulado de un seguro de salud?',
        '<p>Es el documento de condiciones generales de la póliza: define qué cubre, las exclusiones, los períodos de carencia, las edades de ingreso y permanencia, y cómo se hacen las reclamaciones. Cada aseguradora lo identifica con un código y una fecha a partir de la cual se utiliza, y te lo debe entregar junto con la carátula de tu póliza.</p>'],
      ['¿Dónde encuentro el clausulado de SURA Salud Clásico?',
        `<p>En esta página, en la tabla de Seguros SURA: enlazamos el <a href="${clasico[1]}" target="_blank" rel="noopener">PDF oficial del Plan Salud Clásico</a> (${esc(clasico[2])}), publicado por SURA en su sitio web.</p>`],
      ['¿Qué pasa si la aseguradora cambia el clausulado?',
        '<p>Las compañías actualizan sus clausulados periódicamente. A tu póliza la rige el clausulado que aparece en tu carátula, el vigente cuando la contrataste o renovaste. Si tienes dudas sobre cuál aplica, pídeselo a tu asesor o a la aseguradora: la Ley 1328 de 2009 te da derecho a recibir información cierta, suficiente y oportuna antes de contratar.</p>'],
    ];
    add('clausulados', 'Clausulados',
      'Clausulados de seguros de salud en Colombia 2026 (PDF)',
      'Clausulados oficiales 2026 de los seguros de salud de SURA (Global y Clásico), Bolívar, Allianz, AXA Colpatria, MAPFRE y Seguros Mundial, en PDF.',
      'Clausulados de seguros de salud 2026: todos los PDF oficiales',
      `Los clausulados (condiciones generales) de los ${total} planes de nuestro <a href="/seguros/salud/#cotizador">comparador de seguros de salud</a>, enlazados al documento que publica cada aseguradora en su sitio oficial, con su código y fecha de vigencia.`,
      `<p>Antes de contratar un seguro de salud vale la pena leer su clausulado: ahí están las exclusiones, los períodos de carencia, las reglas de maternidad y las edades de ingreso que resumimos en el comparador. Los enlaces llevan directamente al PDF publicado por cada compañía; los verificamos el ${new Date(HOY + 'T12:00:00').toLocaleDateString('es-CO', { day: 'numeric', month: 'long', year: 'numeric' })}.</p>
${tablas}
<p>Si una aseguradora publica una versión nueva, el enlace puede cambiar. El clausulado que rige tu póliza es el que te entregan con la carátula; si quieres que te ayudemos a leerlo, escríbenos.</p>
${cta('Hola Vera Seguros, quiero asesoría para entender el clausulado de un seguro de salud.', 'Te ayudamos a leer el clausulado')}`,
      faq);
  }

  return paginas;
}
