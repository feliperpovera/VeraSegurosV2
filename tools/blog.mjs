// Blog (/blog/ y /blog/<slug>/). Cada artículo apunta a una búsqueda que ya está
// en posición 10-30 en Search Console. Los precios salen del cotizador (misma tabla
// que el comparador), así el blog nunca contradice las guías.

import fs from 'node:fs';
import path from 'node:path';
import { cargarCotizador } from './guias-salud.mjs';
import { GOOGLE_RESENAS, GOOGLE_CALIFICACION } from './resenas-google.mjs';

export function blog({ ROOT, SITE, HOY, esc, WA, ICON_WA, PRODUCTOS, NOMBRE }) {
  const { DATA, cotizar, fmt, PREPAGADA } = cargarCotizador(ROOT);
  const BASE = `${SITE}/blog/`;
  const plan = (id, k) => DATA.find((c) => c.id === id)[k];
  const precio = (id, k, e) => cotizar(plan(id, k), e, 'medellin', id).price;
  const prepagada = (e) => PREPAGADA.flatMap((c) => ['M', 'F'].map((s) => cotizar(c.mp, e, 'medellin', 'coomeva', s).price)).filter((x) => x != null);
  const rango = (v) => `${fmt(Math.min(...v))} y ${fmt(Math.max(...v))}`;
  // Solo Bolívar: es la única póliza con tarifario oficial publicado por la propia aseguradora.
  const bolivar = (e, k) => fmt(precio('bolivar', k, e));

  const plano = (html) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  const fecha = (d) => new Date(d + 'T12:00:00').toLocaleDateString('es-CO', { day: 'numeric', month: 'long', year: 'numeric' });
  const cta = (msg, txt) => `<p class="cta-inline"><a class="btn-wa boton-grande btn-wa-guia" data-seguro="Salud" href="${WA(msg)}" target="_blank" rel="noopener">${ICON_WA} ${txt}</a> <a class="btn-tel" href="/seguros/salud/#cotizador">Ver precios para mi edad</a></p>`;
  const fuente = `<p class="fuente">Precios mensuales de referencia antes de IVA (5 %), tomados de los tarifarios oficiales 2026 de Coomeva Medicina Prepagada y Seguros Bolívar, los mismos de nuestro <a href="/seguros/salud/#cotizador">comparador</a>; no son una cotización en firme. Última revisión: ${fecha(HOY)}.</p>`;

  const FUENTES = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools/blog-fuentes.json'), 'utf8'));
  const FUENTES_EXT = () => extranjeros(FUENTES, esc);
  const posts = [];
  const add = (p) => posts.push({ cat: 'salud', ...p });

  // «Cuánto cuesta la medicina prepagada» se fusionó con /seguros/salud/medicina-prepagada/ (9-nov-2026):
  // las dos competían por la misma búsqueda. La URL vieja redirige (ver REDIRIGIDOS en build-seo.mjs).

  // ---------- 2. Mejor medicina prepagada ----------
  {
    const comparador = '<a href="/seguros/salud/?tipo=prepagada#cotizador">en el comparador</a>';
    // Tipo de plan y edad de ingreso según clausulados (mismas reglas de /seguros/salud/adultos-mayores/).
    // Precios: solo Coomeva y Bolívar publican tarifario oficial; el resto se ve en el comparador o con el asesor.
    const COMPANIAS = [
      ['Coomeva Medicina Prepagada', 'Medicina prepagada (7 programas)', 'Hasta 59 años (Plata Joven, hasta 35)', `Entre ${rango(prepagada(35))}`, 'Oro Plus y Plata Joven con clínicas VIP; programas ambulatorios de entrada'],
      ['Seguros SURA', 'Póliza de salud y complementario de EPS SURA', 'Global: menor de 63 · Clásico: menor de 70', `Ver ${comparador}`, 'Red nacional y sedes propias; Salud Global con atención internacional'],
      ['Seguros Bolívar', 'Póliza de salud', 'Integral: antes de 60 · Salud a su Medida: sin límite', `${bolivar(35, 'liv')} (plan M) y ${bolivar(35, 'cla')} (plan L)`, 'Único tarifario oficial publicado; plan M con tarifa única a cualquier edad'],
      ['Allianz', 'Póliza de salud', 'Hasta 69 años y 364 días', `Ver ${comparador}`, 'Gold Plus 2 reembolsa atenciones fuera de su red'],
      ['AXA Colpatria', 'Póliza de salud', 'Hasta 63 años', `Ver ${comparador}`, 'Especialistas sin copago en sus centros médicos'],
      ['MAPFRE', 'Póliza de salud', 'Hasta 59 años y 364 días', 'Se cotiza con el asesor', 'Excelencia con libre elección de médicos por reembolso y habitación suite'],
      ['Seguros Mundial', 'Póliza de salud', '360 y Esencial: hasta 59 · Silver: desde 55, sin máximo', 'Se cotiza con el asesor', 'Esencial sin períodos de carencia; Silver solo ambulatorio'],
    ];
    // Preguntas 2-4 de Search Console (dic-2026): H2 visibles y también en el FAQPage.
    const EXTRA = [
      ['¿Cuáles son las mejores medicinas prepagadas en Colombia?', '<p>Las opciones que comparamos son 7: la medicina prepagada de Coomeva y las pólizas de salud de SURA, Seguros Bolívar, Allianz, AXA Colpatria, MAPFRE y Seguros Mundial. No hay un orden único, porque cada una destaca en algo distinto: Coomeva por sus programas con clínicas VIP, SURA por su red nacional, Bolívar por su plan M con tarifa única a cualquier edad, Allianz por el reembolso fuera de red de Gold Plus 2, AXA Colpatria por los especialistas sin copago en sus centros médicos, MAPFRE por la libre elección de médicos de Excelencia y Mundial por su plan Esencial sin períodos de carencia.</p>'],
      ['¿Cuál es la mejor EPS prepagada en Colombia?', '<p>La EPS y la medicina prepagada son cosas distintas: la EPS es tu afiliación obligatoria al sistema de salud y la prepagada es un plan voluntario adicional. Para tener medicina prepagada o una póliza de salud necesitas estar afiliado a una EPS; si estás en EPS SURA, también puedes tomar su plan complementario «Salud Para Todos».</p>'],
      ['¿Cuál es el mejor plan de medicina prepagada en Colombia?', '<p>En Coomeva, el programa más completo es Oro Plus, con clínicas VIP, ambulancia aérea y asistencia en viajes, y Plata Joven da cobertura amplia, también con clínicas VIP, a menor precio para menores de 35 años. Si tu prioridad es el precio, los programas ambulatorios o Tradicional Especial de Coomeva y Seguros Bolívar Salud a su Medida son los de cuota más baja.</p>'],
      // Preguntas 5-10 (dic-2026).
      ['¿Cuál es la mejor medicina prepagada en Colombia en 2026?', `<p>En 2026 la respuesta sigue dependiendo de tu edad: antes de los 60 años la referencia en medicina prepagada es Coomeva, y después de los 59 son las pólizas de salud de Allianz, SURA o Seguros Bolívar. Con las tarifas oficiales 2026, a los 35 años Coomeva cuesta entre ${rango(prepagada(35))} al mes según el programa y el sexo, y la póliza ${esc(plan('bolivar', 'cla').plan)} de Seguros Bolívar ${bolivar(35, 'cla')}, antes de IVA.</p>`],
      ['¿Cuál es el ranking de medicina prepagada en Colombia?', '<p>No publicamos un ranking, porque ninguna compañía es la mejor en todo: una gana en red de clínicas, otra en edad de ingreso y otra en precio. En la tabla de abajo comparamos las 7 compañías por tipo de plan, edad máxima de ingreso, precio a los 35 años y lo que distingue a cada una, para que las ordenes según lo que más te importa.</p>'],
      ['¿Cuál es la mejor póliza de salud en Colombia?', '<p>Depende de lo que busques: para libre elección de médicos, las pólizas con reembolso como Allianz Gold Plus 2 o MAPFRE Salud Excelencia; si viajas seguido, SURA Salud Global o AXA Colpatria Fesalud, que incluyen cobertura o asistencia en el exterior. Si tu prioridad es el precio o tienes más de 70 años, Seguros Bolívar Salud a su Medida, que no tiene límite de edad de ingreso y cuyo plan M tiene tarifa única a cualquier edad.</p>'],
      ['¿Cuál es el mejor seguro de salud en Colombia?', '<p>El mejor es el que tiene tus clínicas en la red, te acepta a tu edad y cuyo precio puedes sostener con los años, y puede ser de tres tipos: medicina prepagada (como Coomeva), póliza de salud (SURA, Seguros Bolívar, Allianz, AXA Colpatria, MAPFRE o Seguros Mundial) o plan complementario de tu EPS. En el <a href="/seguros/salud/?tipo=prepagada#cotizador">cotizador de salud</a> ves el precio para tu edad y las coberturas de cada plan lado a lado.</p>'],
      ['¿Cuánto cuesta la medicina prepagada en Colombia?', `<p>En 2026, en Coomeva, entre ${rango(prepagada(35))} al mes a los 35 años, antes de IVA, según el programa y el sexo. Ve los precios por edad de cada compañía y programa en <a href="/seguros/salud/medicina-prepagada/">cuánto cuesta la medicina prepagada</a>.</p>`],
      ['¿Qué es mejor, medicina prepagada o póliza de salud?', '<p>La medicina prepagada funciona con una red cerrada de médicos y clínicas y un cupón por servicio, y en algunas edades tiene precio más bajo; la póliza de salud suele dar más libertad de elegir médico y reembolso. Conviene la prepagada si tienes menos de 60 años y quieres una red privada, y la póliza si pasaste los 59, quieres libre elección o cobertura en el exterior; las dos exigen EPS.</p>'],
    ];
    add({
      slug: 'mejor-medicina-prepagada-colombia',
      title: '¿Cuál es la mejor medicina prepagada en Colombia en 2026?',
      description: 'Comparamos Coomeva, SURA, Bolívar, Allianz, AXA, MAPFRE y Mundial: tipo de plan, edad de ingreso y precio 2026. Cuál te conviene según tu caso.',
      h1: '¿Cuál es la mejor medicina prepagada en Colombia?',
      lead: 'No hay una mejor para todos. Hay una mejor para tu edad, tu ciudad y tu bolsillo. Comparamos las 7 compañías y te decimos cuál elegir según tu caso.',
      publicado: '2026-10-13',
      contenido: `<h2>¿Cuál es la mejor medicina prepagada en Colombia?</h2>
<p>No hay una sola mejor: depende de tu edad. Si tienes menos de 60 años y quieres una red privada, la referencia es la medicina prepagada de <strong>Coomeva</strong>, con Oro Plus como su programa más completo y Plata Joven como el de cobertura amplia a menor precio para menores de 35. Si pasaste los 59 años, quieres libre elección de médicos o cobertura en el exterior, la alternativa son las <strong>pólizas de salud</strong> de Allianz, SURA o Seguros Bolívar, porque Coomeva ya no recibe nuevos afiliados a esa edad.</p>
<p>En cualquier caso, la mejor es la que tiene <strong>tus clínicas y médicos en la red</strong>, te acepta <strong>a tu edad</strong> y cuyo precio puedes sostener <strong>toda la vida</strong>. Por eso conviene comparar medicina prepagada y pólizas de salud juntas: Coomeva, SURA, Seguros Bolívar, Allianz, AXA Colpatria, MAPFRE y Seguros Mundial.</p>
<p class="puente">¿Ya sabes qué quieres y solo buscas el precio? Mira los <a href="/seguros/salud/medicina-prepagada/">precios de medicina prepagada por edad</a> de cada compañía y programa, y cotiza el tuyo.</p>
${EXTRA.map(([q, a]) => `<h2>${esc(q)}</h2>\n${a}`).join('\n')}
<h2>Comparativo: las compañías de medicina prepagada en 2026</h2>
<div class="tabla-wrap"><table class="dato">
<caption class="vh">Comparativo de medicina prepagada y pólizas de salud en Colombia, 2026</caption>
<thead><tr><th scope="col">Compañía</th><th scope="col">Tipo de plan</th><th scope="col">Edad máxima de ingreso</th><th scope="col">Precio mensual a los 35 años</th><th scope="col">Lo que la distingue</th></tr></thead>
<tbody>${COMPANIAS.map((r) => `<tr><th scope="row">${esc(r[0])}</th><td>${esc(r[1])}</td><td>${esc(r[2])}</td><td>${r[3]}</td><td>${esc(r[4])}</td></tr>`).join('')}</tbody>
</table></div>
<p class="fuente">Edades según los clausulados oficiales de cada compañía. Precios antes de IVA (5 %), de los tarifarios oficiales 2026 de Coomeva (Plan Familiar, según programa y sexo) y Seguros Bolívar (zona I). MAPFRE y Seguros Mundial no publican tarifas.</p>
<p>Ve la tabla de precios por edad de los 7 programas de Coomeva y qué cubre cada uno en la guía de <a href="/seguros/salud/medicina-prepagada/">medicina prepagada en Colombia: precios 2026</a>.</p>
<h2>5 criterios para elegir</h2>
<ol>
<li><strong>Red de clínicas.</strong> Revisa que tu clínica de confianza esté incluida en tu ciudad.</li>
<li><strong>Edad de ingreso y permanencia.</strong> Coomeva recibe hasta los 59 años y varias pólizas hasta los 59, 60 o 63; solo algunas reciben después de los 65.</li>
<li><strong>Precio a futuro.</strong> La tarifa sube con la edad; mira el precio a los 60, no solo el de hoy.</li>
<li><strong>Cupones, copagos y deducibles.</strong> Lo que pagas cada vez que usas un servicio cambia mucho entre planes; no compares solo la cuota mensual.</li>
<li><strong>Preexistencias y maternidad.</strong> Lo que ya tienes diagnosticado puede quedar excluido, y si planeas hijos revisa los períodos de espera.</li>
</ol>
<h2>Cuál te conviene según tu caso</h2>
<ul>
<li><strong>Tienes menos de 35 años:</strong> Coomeva Plata Joven da cobertura amplia, con clínicas VIP, a menor precio.</li>
<li><strong>Quieres lo más completo en medicina prepagada:</strong> Coomeva Oro Plus, con clínicas VIP, ambulancia aérea y asistencia en viajes.</li>
<li><strong>Tu prioridad es el precio:</strong> los programas ambulatorios o Tradicional Especial de Coomeva, o Seguros Bolívar Salud a su Medida.</li>
<li><strong>Quieres libre elección de médicos:</strong> pólizas con reembolso como Allianz Gold Plus 2 o MAPFRE Salud Excelencia.</li>
<li><strong>Viajas seguido:</strong> SURA Salud Global o AXA Colpatria Fesalud, que incluyen cobertura o asistencia en el exterior.</li>
<li><strong>Tienes más de 60 años:</strong> Allianz (hasta los 69 años y 364 días), SURA Salud Clásico (menores de 70) o Seguros Bolívar Salud a su Medida (sin límite). Lo explicamos en <a href="/blog/medicina-prepagada-adultos-mayores/">medicina prepagada para adultos mayores</a>.</li>
<li><strong>Estás embarazada o planeas estarlo:</strong> revisa las carencias de maternidad en la <a href="/seguros/salud/embarazo/">guía de embarazo</a> antes de elegir.</li>
</ul>
<h2>Prepagada o póliza de salud</h2>
<p>La prepagada funciona con una red cerrada de médicos y clínicas y un cupón por servicio. La póliza de salud suele dar más libertad y reembolso. Como referencia, la póliza ${esc(plan('bolivar', 'cla').plan)} de Seguros Bolívar cuesta ${bolivar(35, 'cla')} al mes a los 35 años.</p>
<p>Ve las diferencias completas y los precios lado a lado en la <a href="/seguros/salud/medicina-prepagada/">tabla de precios de prepagada y pólizas de salud</a> y la tabla lado a lado en <a href="/seguros/salud/comparativo-aseguradoras/">SURA vs. Allianz vs. Bolívar vs. AXA</a>.</p>
<h2>Veredicto: cómo saber cuál es la mejor para ti</h2>
<p>El precio exacto depende de tu edad, tu sexo, tu ciudad y tu estado de salud, así que la forma más rápida de decidir es comparar con tus datos. En el <a href="/seguros/salud/?tipo=prepagada#cotizador">cotizador de salud</a> ves el precio aproximado para tu edad y las coberturas de cada plan lado a lado; cuando eliges uno, un asesor te lo cotiza por WhatsApp sin costo.</p>
${cta('Hola Vera Seguros, quiero saber cuál es la mejor medicina prepagada para mí.', 'Te decimos cuál te conviene')}`,
      faq: [
        ['¿Cuál es la mejor medicina prepagada en Colombia?', '<p>No hay una sola mejor: depende de tu edad. Si tienes menos de 60 años y quieres una red privada, la referencia es la medicina prepagada de Coomeva, con Oro Plus como su programa más completo y Plata Joven como el de cobertura amplia a menor precio para menores de 35. Si pasaste los 59 años, quieres libre elección de médicos o cobertura en el exterior, la alternativa son las pólizas de salud de Allianz, SURA o Seguros Bolívar. Compara red, edad de permanencia, cupones y precio a futuro antes de decidir.</p>'],
        ...EXTRA,
        ['¿Cuál es la mejor prepagada de Colombia?', '<p>Depende de tu edad, tu ciudad y las clínicas que quieres usar. En Coomeva, Oro Plus es el programa más completo y Plata Joven da cobertura amplia a menor precio a menores de 35. Si pasaste los 59 años, las opciones son pólizas de salud.</p>'],
        ['¿Hay medicina prepagada para mayores de 65 años?', '<p>Coomeva recibe nuevos afiliados hasta los 59 años. Después de los 65 las opciones son pólizas de salud: Allianz hasta los 69 años y 364 días, SURA Salud Clásico a menores de 70 y Seguros Bolívar Salud a su Medida sin límite de edad de ingreso.</p>'],
        ['¿Cuesta algo la asesoría?', '<p>No. La asesoría de Vera Seguros es gratis para ti.</p>'],
      ],
    });
  }

  // ---------- 3. Adultos mayores ----------
  {
  // Preguntas 2-4 de Search Console (dic-2026): H2 visibles y también en el FAQPage.
  const EXTRA = [
    ['¿Hay medicina prepagada para mayores de 70 años en Colombia?', `<p>No para nuevos afiliados: Coomeva recibe hasta los 59 años, Allianz hasta los 69 años y 364 días y SURA Salud Clásico solo a menores de 70. Después de los 70 las opciones son pólizas de salud sin edad máxima de ingreso, como Seguros Bolívar Salud a su Medida (planes S, M y L) y Mundial Silver, que es solo ambulatorio; el plan M de Bolívar cuesta ${bolivar(70, 'liv')} al mes antes de IVA a cualquier edad.</p>`],
    ['¿Hay medicina prepagada para mayores de 80 años?', `<p>Medicina prepagada no, pero sí pólizas de salud: Seguros Bolívar Salud a su Medida no tiene límite de edad de ingreso y Mundial Silver recibe desde los 55 años sin edad máxima. En Bolívar, el plan M cuesta ${bolivar(80, 'liv')} al mes a cualquier edad y el plan L, que incluye hospitalización y exige evaluación médica, ${bolivar(80, 'cla')} a los 80 años, antes de IVA.</p>`],
    ['¿Hasta qué edad se puede afiliar a medicina prepagada?', '<p>A la medicina prepagada de Coomeva, hasta los 59 años (a Plata Joven, hasta los 35). En pólizas de salud el límite cambia por plan: MAPFRE hasta los 59 años y 364 días, Seguros Bolívar Salud Integral antes de los 60, AXA Colpatria hasta los 63, SURA Salud Global a menores de 63 y Salud Clásico a menores de 70, Allianz hasta los 69 años y 364 días, y Seguros Bolívar Salud a su Medida y Mundial Silver sin edad máxima.</p>'],
    // Preguntas 5-9 (dic-2026). Seguros de vida para mayores de 70: sin dato en el repo, no se publica.
    ['¿Hay medicina prepagada para mayores de 65 años?', `<p>Medicina prepagada no, porque Coomeva recibe nuevos afiliados solo hasta los 59 años; después de los 65 las opciones son pólizas de salud: Allianz recibe hasta los 69 años y 364 días, SURA Salud Clásico a menores de 70 y Seguros Bolívar Salud a su Medida sin límite de edad. A los 65 años, la póliza ${esc(plan('bolivar', 'cla').plan)} de Bolívar cuesta ${bolivar(65, 'cla')} al mes, ${esc(plan('sura', 'cla').plan)} de SURA ${fmt(precio('sura', 'cla', 65))} y ${esc(plan('allianz', 'cla').plan)} de Allianz ${fmt(precio('allianz', 'cla', 65))}, antes de IVA.</p>`],
    ['¿Qué póliza de salud hay para mayores de 70 años?', `<p>Entre los planes que comparamos, Seguros Bolívar Salud a su Medida (planes S, M y L), sin límite de edad de ingreso, y Mundial Silver, que recibe desde los 55 años sin edad máxima y es solo ambulatorio. El plan M de Bolívar cuesta ${bolivar(70, 'liv')} al mes a cualquier edad y es ambulatorio; el plan L incluye hospitalización, exige evaluación médica y cuesta ${bolivar(70, 'cla')} a los 70 años, antes de IVA.</p>`],
    ['¿Qué seguro de salud hay para mayores de 75 años?', `<p>Seguros Bolívar Salud a su Medida, que no tiene límite de edad de ingreso, y Mundial Silver, sin edad máxima y solo ambulatorio. A los 75 años, el plan L de Bolívar, con hospitalización y evaluación médica, cuesta ${bolivar(75, 'cla')} al mes, y el plan M, ambulatorio, ${bolivar(75, 'liv')}, antes de IVA.</p>`],
    ['¿Qué seguros de salud hay para adultos mayores?', '<p>Hasta los 59 años todavía se puede entrar a la medicina prepagada de Coomeva; después, las opciones son pólizas de salud con edad máxima de ingreso más alta: AXA Colpatria hasta los 63, Allianz hasta los 69 años y 364 días, SURA Salud Clásico a menores de 70, y Seguros Bolívar Salud a su Medida y Mundial Silver sin límite. Ve los precios de cada plan a los 60, 65 y 70 años en la guía de <a href="/seguros/salud/adultos-mayores/">seguros de salud para adultos mayores</a>.</p>'],
    ['¿Qué seguros de salud hay para jubilados?', '<p>Los mismos que para cualquier persona de su edad: lo que define a qué plan puede entrar un jubilado es la edad de ingreso, y todos exigen estar afiliado a una EPS. Antes de los 60 puede tomar medicina prepagada o cualquier póliza; después, Allianz (hasta 69 años y 364 días), SURA Salud Clásico (menores de 70) o, sin límite de edad, Seguros Bolívar Salud a su Medida y Mundial Silver.</p>'],
  ];
  add({
    slug: 'medicina-prepagada-adultos-mayores',
    title: 'Medicina prepagada para mayores de 60, 70 y 80 años en Colombia',
    description: `Después de los 70 sí hay opciones: Seguros Bolívar no tiene límite de edad de ingreso. Hasta qué edad recibe cada plan y precios 2026 a los 60, 65 y 70 años.`,
    h1: 'Medicina prepagada para adultos mayores: qué opciones hay después de los 60',
    lead: 'Hasta qué edad recibe cada plan y cuánto cuesta. Sin letra pequeña.',
    publicado: '2026-10-13',
    contenido: `<h2>¿Qué medicina prepagada hay para mayores de 60 años en Colombia?</h2>
<p>Para mayores de 60 años la opción son las <strong><a href="/seguros/salud/">pólizas de salud</a></strong>, porque la medicina prepagada de Coomeva recibe nuevos afiliados <strong>solo hasta los 59 años</strong>. Allianz recibe hasta los 69 años y 364 días, SURA Salud Clásico a menores de 70 y Seguros Bolívar Salud a su Medida no tiene límite de edad de ingreso.</p>
<div class="tabla-wrap"><table class="dato">
<caption class="vh">Edad máxima de ingreso a planes de salud para adultos mayores</caption>
<thead><tr><th scope="col">Plan</th><th scope="col">Edad máxima de ingreso</th></tr></thead>
<tbody>
<tr><th scope="row">Seguros Bolívar Salud a su Medida (S y M)</th><td>Sin límite</td></tr>
<tr><th scope="row">SURA Salud Clásico</th><td>Menor de 70 años</td></tr>
<tr><th scope="row">Allianz Gold Plus y Care</th><td>69 años y 364 días</td></tr>
<tr><th scope="row">AXA Colpatria</th><td>63 años</td></tr>
<tr><th scope="row">SURA Salud Global</th><td>Menor de 63 años</td></tr>
<tr><th scope="row">Coomeva Medicina Prepagada</th><td>59 años</td></tr>
</tbody></table></div>
<p>Si la persona aún no cumple 60 años, todavía puede entrar a la medicina prepagada: compara los 7 programas de Coomeva, con precios por edad y coberturas, en la guía de <a href="/seguros/salud/medicina-prepagada/">medicina prepagada en Colombia</a>.</p>
${EXTRA.map(([q, a]) => `<h2>${esc(q)}</h2>\n${a}`).join('\n')}
<h2>Cuánto cuesta a los 60, 65 y 70</h2>
<p>Como referencia, en Seguros Bolívar la póliza ${esc(plan('bolivar', 'cla').plan)} cuesta <strong>${bolivar(60, 'cla')}</strong> al mes a los 60 años y <strong>${bolivar(65, 'cla')}</strong> a los 65. Ve el precio de cada plan a los 60, 65 y 70 en la guía <a href="/seguros/salud/adultos-mayores/">seguros de salud para adultos mayores</a>.</p>
<h2>Medicina prepagada para mayores de 70 años</h2>
<p>A partir de los 70 ya no hay medicina prepagada que reciba nuevos afiliados: Coomeva recibe hasta los 59 años, Allianz hasta los 69 años y 364 días y SURA Salud Clásico solo a menores de 70. Eso no significa quedarse sin opciones. Entre los planes que comparamos, dos siguen aceptando personas de 70, 75 u 80 años:</p>
<ul>
<li><strong>Seguros Bolívar Salud a su Medida.</strong> No tiene límite de edad de ingreso. Los planes S y M no tienen en cuenta el estado de salud para afiliarse, pero son ambulatorios: cubren consultas y exámenes, no hospitalización. El plan M tiene tarifa única de <strong>${bolivar(70, 'liv')}</strong> al mes a cualquier edad. El plan L sí incluye hospitalización, exige evaluación médica y cuesta unos <strong>${bolivar(70, 'cla')}</strong> a los 70 y <strong>${bolivar(75, 'cla')}</strong> a los 75.</li>
<li><strong>Mundial Silver.</strong> Recibe desde los 55 años sin edad máxima. Es solo ambulatorio y Seguros Mundial no publica su tarifa, así que se cotiza con el asesor.<!-- TODO-DATO: precio de Mundial Silver a los 70 y 75 años --></li>
</ul>
<p>Si la persona está por cumplir 70, vale la pena afiliarla antes del cumpleaños: todavía puede entrar a Allianz o a SURA Salud Clásico, que incluyen hospitalización, y una vez adentro la permanencia es vitalicia. Ten en cuenta que a esta edad las preexistencias pesan más: hay que declararlas con honestidad (artículo 1058 del Código de Comercio) y la compañía puede excluirlas o ponerles condiciones. Revisa también si el plan ambulatorio se complementa bien con la EPS para urgencias y hospitalización.<!-- TODO-DATO: exámenes o requisitos de ingreso de Bolívar plan L para mayores de 70 --></p>
<h2>Antes de afiliar a tus papás</h2>
<ul>
<li>Ten a mano los diagnósticos actuales: pueden quedar como preexistencias.</li>
<li>Pregunta si la permanencia es vitalicia (en la mayoría de estos planes lo es).</li>
<li>Compara el precio a 5 años, no solo el primer mes.</li>
</ul>
<h2>Compara antes de decidir</h2>
<ul>
<li>Precios por edad de las 7 aseguradoras en <a href="/seguros/salud/">seguro de salud en Colombia</a>.</li>
<li>Si aún no cumple 60, mira <a href="/blog/mejor-medicina-prepagada-colombia/">cuál es la mejor medicina prepagada</a> según su caso.</li>
<li>Calcula el precio con la edad exacta en el <a href="/cotizador-de-salud/">cotizador de seguros de salud</a>.</li>
</ul>
${cta('Hola Vera Seguros, busco medicina prepagada o seguro de salud para un adulto mayor.', 'Cotiza para tus papás')}`,
    faq: [
      ['¿Qué medicina prepagada hay para mayores de 60 años en Colombia?', '<p>Para mayores de 60 años la opción son las pólizas de salud, porque la medicina prepagada de Coomeva recibe nuevos afiliados solo hasta los 59 años. Allianz recibe hasta los 69 años y 364 días, SURA Salud Clásico a menores de 70 y Seguros Bolívar Salud a su Medida no tiene límite de edad de ingreso.</p>'],
      ...EXTRA,
      ['¿Hasta qué edad recibe la medicina prepagada?', '<p>La medicina prepagada de Coomeva recibe nuevos afiliados hasta los 59 años. Después de esa edad las opciones son pólizas de salud.</p>'],
      ['¿Qué plan de salud cubre hospitalización después de los 70?', `<p>Entre los planes que comparamos, Seguros Bolívar Salud a su Medida plan L, que incluye hospitalización y exige evaluación médica para entrar. Cuesta unos ${bolivar(70, 'cla')} al mes a los 70 años antes de IVA. Los planes S y M y Mundial Silver son ambulatorios.</p>`],
      ['¿Me sacan del plan cuando cumplo años?', '<p>En la mayoría de planes la permanencia es vitalicia una vez entras. Revisa el clausulado de cada plan.</p>'],
    ],
  });
  }

  // ---------- 4. Agencias de seguros en Medellín ----------
  // Método Top 2 (18-nov-2026): la SERP del plural premia guías y listados. Normas verificadas: EOSF arts. 40 y 41, SUCIS (Circular Externa 050 de 2015 de la SFC).
  add({
    slug: 'agencias-de-seguros-colombia',
    title: 'Agencias de seguros en Colombia: cómo elegir y verificar (2026)',
    description: 'Guía para elegir entre las agencias de seguros en Colombia: cómo verificar que estén autorizadas, qué preguntar, y en qué se diferencia de un corredor.',
    h1: 'Agencias de seguros en Colombia: guía para elegir bien',
    lead: 'Cómo verificar una agencia, qué preguntarle y en qué se diferencia de un corredor o de ir directo a la aseguradora.',
    publicado: '2026-10-13',
    contenido: `<h2>La respuesta corta</h2>
<p>Una agencia de seguros representa a <strong>una o varias aseguradoras</strong> y te asesora para elegir póliza. No le pagas a la agencia: su comisión la paga la aseguradora y el precio de la póliza es el mismo. Antes de contratar con cualquier agencia de seguros en Colombia, verifica dos cosas: que aparezca en el registro público de intermediarios (SUCIS) y con qué aseguradoras trabaja.</p>
<h2>Cómo verificar una agencia de seguros</h2>
<ol>
<li>Entra a la <a href="https://www.superfinanciera.gov.co/SUCISWeb/faces/reporte/consultaSUCIS.xhtml" target="_blank" rel="noopener">consulta SUCIS de la Superintendencia Financiera</a>, el Sistema Unificado de Consulta de Intermediarios de Seguros.</li>
<li>Busca la agencia por nombre o NIT. Ahí ves con qué aseguradoras está vinculada y en qué ramos acreditó su idoneidad.</li>
<li>Confirma que la póliza que te ofrecen sea de una de esas aseguradoras.</li>
</ol>
<p>Ten presente que quien verifica y responde por la idoneidad de una agencia es cada aseguradora que la vincula; la Superintendencia publica el registro, pero no vigila directamente a las agencias.</p>
<h2>Agencia, corredor o aseguradora: en qué se diferencian</h2>
<div class="tabla-wrap"><table class="dato">
<caption class="vh">Diferencias entre agencia de seguros, corredor de seguros y aseguradora</caption>
<thead><tr><th scope="col">Figura</th><th scope="col">Qué es</th><th scope="col">Cuándo te conviene</th></tr></thead>
<tbody>
<tr><th scope="row">Agente</th><td>Persona natural que representa a una o varias aseguradoras.</td><td>Si prefieres tratar con una sola persona.</td></tr>
<tr><th scope="row">Agencia de seguros</th><td>Empresa que representa a una o varias aseguradoras en un territorio (art. 41 del Estatuto Orgánico del Sistema Financiero).</td><td>Personas, familias y pymes que quieren comparar y tener un asesor cercano.</td></tr>
<tr><th scope="row">Corredor de seguros</th><td>Sociedad anónima vigilada por la Superintendencia Financiera (art. 40 del mismo estatuto).</td><td>Empresas grandes con programas de seguros complejos.</td></tr>
<tr><th scope="row">Aseguradora</th><td>La compañía que asume el riesgo y paga los siniestros.</td><td>Si ya sabes exactamente qué póliza quieres y no necesitas comparar.</td></tr>
</tbody></table></div>
<h2>¿Agencia de tu ciudad o agencia nacional?</h2>
<p>Una póliza de una aseguradora autorizada vale igual si la contratas con una agencia de tu ciudad o de otra. Lo que sí cambia según dónde vives es la red de clínicas o talleres y, en algunos planes, la tarifa. Pide que te muestren las dos cosas para tu ciudad antes de firmar.</p>
<h2>7 preguntas para hacerle a una agencia antes de contratar</h2>
<ol>
<li>¿Con cuáles aseguradoras trabajan? Si es una sola, no hay comparación.</li>
<li>¿Me muestran al menos dos o tres opciones con sus diferencias?</li>
<li>¿Qué no cubre esta póliza? Pide las exclusiones y los deducibles por escrito.</li>
<li>Si tengo un siniestro, ¿quién me acompaña en la reclamación?</li>
<li>¿Revisan mi póliza cada año antes de renovarla?</li>
<li>¿Tienen oficina y canales de atención claros (teléfono, WhatsApp, correo)?</li>
<li>¿Qué dicen sus clientes? Mira las reseñas en Google, no solo la calificación.</li>
</ol>
<h2>Dónde encontrar agencias de seguros en tu ciudad</h2>
<p>Muchas agencias atienden en todo el país por WhatsApp y videollamada, así que no tienes que limitarte a las de Medellín, Bogotá, Cali o Barranquilla. Estas son las tres formas de encontrarlas:</p>
<ul>
<li><strong>En el SUCIS</strong>: es el listado oficial de intermediarios; sirve para confirmar cualquier nombre que te recomienden.</li>
<li><strong>En Google Maps</strong>: busca «agencia de seguros» y compara reseñas, antigüedad y si responden a sus clientes.</li>
<li><strong>En la página de cada aseguradora</strong>: varias publican su red de oficinas y asesores autorizados.</li>
</ul>
<h2>Vera Seguros: agencia con atención en toda Colombia</h2>
<p>Somos Vera Asesores Ltda. (NIT 901.039.892-0). Nuestra oficina queda en la Carrera 25 # 1 A Sur 155, oficina 1540, Edificio Platinum Superior, y atendemos en toda Colombia por WhatsApp. Tenemos <a href="https://maps.google.com/?cid=8693140535604075894" target="_blank" rel="noopener">${GOOGLE_CALIFICACION} en Google con ${GOOGLE_RESENAS} reseñas</a>.</p>
<ul>
<li><strong>Comparamos</strong> SURA, Seguros Bolívar, Allianz, AXA Colpatria, MAPFRE, Seguros Mundial y Coomeva.</li>
<li><strong>Explicamos el clausulado</strong>: exclusiones, carencias y edades, en palabras simples.</li>
<li><strong>Te acompañamos en un siniestro</strong>: reclamaciones y trámites con la aseguradora.</li>
<li><strong>Revisamos tu póliza cada año</strong> para que no pagues de más en la renovación.</li>
</ul>
<p>Cotizamos salud y medicina prepagada, vida, auto, SOAT, hogar, mascotas y seguros para empresas. Mira todos en <a href="/Seguros.dc.html">nuestros seguros</a>, empieza por el <a href="/seguros/salud/">comparador de seguros de salud</a> o cotiza tu <a href="/seguros/auto/">seguro de carro con la placa</a>.</p>
${cta('Hola Vera Seguros, quiero asesoría de una agencia de seguros.', 'Habla con un asesor')}
<p class="fuente">Fuentes: Estatuto Orgánico del Sistema Financiero, artículos 40 y 41; Superintendencia Financiera de Colombia, Circular Externa 050 de 2015 (SUCIS). Última revisión: ${fecha('2026-11-24')}.</p>`,
    faq: [
      ['¿Cuánto cobra una agencia de seguros?', '<p>Nada al cliente. La comisión de la agencia la paga la aseguradora y el precio de la póliza es el mismo que si la compras directo. En Vera Seguros la asesoría no tiene costo para ti.</p>'],
      ['¿Cómo sé si una agencia de seguros está autorizada?', '<p>Búscala por nombre o NIT en el SUCIS, el registro público de intermediarios de seguros de la Superintendencia Financiera. Ahí aparecen las aseguradoras que la vinculan y los ramos en los que acreditó idoneidad.</p>'],
      ['¿Qué diferencia hay entre agencia y aseguradora?', '<p>La aseguradora asume el riesgo y paga los siniestros. La agencia te asesora, compara entre varias aseguradoras y te acompaña en los trámites.</p>'],
      ['¿Qué diferencia hay entre una agencia y un corredor de seguros?', '<p>La agencia representa a una o varias aseguradoras. El corredor es una sociedad anónima vigilada por la Superintendencia Financiera y suele atender programas de seguros de empresas grandes.</p>'],
      ['¿Puedo contratar con una agencia de otra ciudad?', '<p>Sí. La póliza la emite la aseguradora y aplica según sus condiciones. Vera Seguros atiende en toda Colombia por WhatsApp.</p>'],
    ],
  });

  // ---------- Seguro de vida e impuestos ----------
  // Cada cifra verificada contra el texto oficial (secretariasenado, DIAN, Corte) el 2026-10-19.
  // Si cambia la UVT, actualiza UVT y los valores calculados.
  {
    const SS = 'http://www.secretariasenado.gov.co/senado/basedoc/';
    const F = [
      ['Estatuto Tributario, art. 387 (pagos por salud)', `${SS}estatuto_tributario_pr015.html#387`],
      ['Estatuto Tributario, art. 303-1 (indemnizaciones de seguros de vida)', `${SS}estatuto_tributario_pr012.html#303-1`],
      ['Ley 2277 de 2022, art. 29', `${SS}ley_2277_2022.html#29`],
      ['DIAN, Resolución 000238 de 2025 (UVT 2026)', 'https://normograma.dian.gov.co/dian/compilacion/docs/resolucion_dian_0238_2025.htm'],
      ['Estatuto Tributario, art. 314 (tarifa de ganancia ocasional)', `${SS}estatuto_tributario_pr013.html#314`],
      ['Corte Constitucional, Sentencia C-317 de 2025', 'https://www.corteconstitucional.gov.co/relatoria/2025/C-317-25.htm'],
      ['Estatuto Tributario, art. 427 (pólizas excluidas de IVA)', `${SS}estatuto_tributario_pr017.html#427`],
      ['Código de Comercio, art. 1142 (designación de beneficiarios)', `${SS}codigo_comercio_pr035.html#1142`],
      ['Estatuto Tributario, art. 126-1 (pensiones voluntarias)', `${SS}estatuto_tributario_pr005.html#126-1`],
      ['Estatuto Tributario, art. 126-4 (cuentas AFC)', `${SS}estatuto_tributario_pr005.html#126-4`],
      ['Estatuto Tributario, art. 336 (límite de rentas exentas)', `${SS}estatuto_tributario_pr014.html#336`],
    ];
    const r = (...n) => n.map((i) => `<sup><a href="#f${i}">[${i}]</a></sup>`).join('');
    add({
      slug: 'seguro-de-vida-impuestos-colombia', cat: 'personas',
      title: 'Seguro de vida e impuestos en Colombia: qué paga y qué no',
      description: 'Primas, indemnización, IVA y el tope de 3.250 UVT: cómo trata el Estatuto Tributario el seguro de vida en Colombia. Con normas oficiales.',
      h1: 'Seguro de vida e impuestos en Colombia',
      lead: 'Qué es deducible, qué está exento y cuánto pagan tus beneficiarios. Con las normas oficiales.',
      publicado: '2026-10-19',
      contenido: `<h2>La respuesta corta</h2>
<p>El seguro de vida no te baja la renta mientras lo pagas. Lo que sí protege es lo que reciben tus beneficiarios. Da igual si es de SURA o de Allianz: las reglas las pone el Estatuto Tributario, no la aseguradora.</p>
<h2>1. Las primas no son deducibles</h2>
<p>El Estatuto Tributario no trae una deducción por primas de seguro de vida para personas naturales. Para seguros, la deducción que sí existe es la de <strong>salud</strong>: medicina prepagada y seguros de salud, hasta 16 UVT al mes. ${r(1)}</p>
<h2>2. La indemnización está exenta hasta 3.250 UVT</h2>
<p>Lo que pague un seguro de vida es ganancia ocasional. Los primeros <strong>3.250 UVT</strong> están exentos; solo se grava lo que pase de ahí. ${r(2, 3)}</p>
<ul>
<li>UVT 2026: <strong>$52.374</strong>. ${r(4)}</li>
<li>Tope exento 2026: 3.250 × $52.374 = <strong>$170.215.500</strong>.</li>
<li>Tarifa sobre el excedente: <strong>15 %</strong>. ${r(5)}</li>
</ul>
<p><strong>Ejemplo:</strong> una póliza de $500 millones pagada a una sola persona en 2026. Exento: $170.215.500. Gravado: $329.784.500. Impuesto: unos <strong>$49,5 millones</strong>.</p>
<p>Con varios beneficiarios, la norma no dice expresamente cómo se aplica el tope. Revísalo con tu contador antes de declarar.</p>
<p>¿Te hablan de 12.500 UVT? Ese límite cambió: la Ley 2277 de 2022 lo dejó en 3.250 UVT. ${r(3)} La Corte Constitucional declaró exequible esa norma en la Sentencia C-317 de 2025, por el cargo de equidad tributaria. ${r(6)}</p>
<h2>3. Las pólizas de vida no pagan IVA</h2>
<p>No son objeto de IVA las pólizas de vida individual, colectivo, grupo y accidentes personales. ${r(7)}</p>
<h2>4. Quién recibe el dinero</h2>
<p>La indemnización se paga a los beneficiarios que tú designas. Si no designas a nadie, o designas “a mis herederos”, la mitad va al cónyuge y la otra mitad a los herederos. ${r(8)}</p>
<h2>5. Lo que sí baja impuestos</h2>
<p>Los aportes voluntarios a <strong>seguros privados de pensiones, fondos de pensiones voluntarias</strong> y cuentas <strong>AFC</strong> son renta exenta. El tope es conjunto: 30 % del ingreso laboral o tributario del año y máximo <strong>3.800 UVT</strong> al año. ${r(9, 10)}</p>
<p>Ojo: además, todas tus rentas exentas y deducciones juntas no pueden pasar del 40 % del ingreso ni de 1.340 UVT al año. ${r(11)}</p>
<p>¿Te ofrecen un “seguro de vida con ahorro”? Pregunta si ese ahorro es un seguro privado de pensiones o un fondo de pensiones voluntarias. Si no, no tiene este beneficio.</p>
<p>Compara pólizas en <a href="/seguros/vida-individual/">seguro de vida</a> o mira las opciones de <a href="/seguros/pension/">pensión voluntaria</a>.</p>
<p class="cta-inline"><a class="btn-wa boton-grande btn-wa-guia" data-seguro="Vida" href="${WA('Hola Vera Seguros, quiero cotizar un seguro de vida.')}" target="_blank" rel="noopener">${ICON_WA} Cotiza tu seguro de vida</a></p>
<p class="fuente">Esto es información general, no asesoría tributaria. Las normas cambian con cada reforma: confirma tu caso con un contador. Última revisión: ${fecha('2026-10-19')}.</p>
<section aria-labelledby="h-fuentes"><h2 id="h-fuentes">Fuentes</h2><ol class="fuente">${F.map(([t, u], i) => `<li id="f${i + 1}">${esc(t)}: <a href="${esc(u)}" target="_blank" rel="noopener">${esc(u.replace(/^https?:\/\/(www\.)?/, '').slice(0, 70))}</a></li>`).join('')}</ol></section>`,
      faq: [
        ['¿Puedo deducir el seguro de vida en la declaración de renta?', '<p>No. Como persona natural, la deducción por seguros que trae el Estatuto Tributario es la de salud (art. 387).</p>'],
        ['¿Cuánto de un seguro de vida está exento de impuestos en 2026?', '<p>Hasta 3.250 UVT, es decir $170.215.500 con la UVT de 2026 ($52.374). Lo que pase de ahí paga ganancia ocasional del 15 %.</p>'],
        ['¿El seguro de vida paga IVA?', '<p>No. Las pólizas de vida individual, colectivo, grupo y accidentes personales no son objeto de IVA (art. 427 del Estatuto Tributario).</p>'],
        ['¿Quién recibe el seguro si no hay beneficiario designado?', '<p>La mitad el cónyuge y la otra mitad los herederos del asegurado (art. 1142 del Código de Comercio).</p>'],
      ],
    });
  }

  // ---------- Autos y motos: cifras de Fasecolda ----------
  // Cada cifra sale del comunicado o del artículo de la Revista Fasecolda citado (leídos el 2026-10-22).
  // Precios: nunca aquí; siempre el cotizador /seguros/auto/.
  {
    const RV = 'https://revista.fasecolda.com/index.php/revfasecolda/article/view/';
    const S = {
      via: ['Fasecolda, comunicado Premios Vía 2026 (28 abr. 2026)', 'https://www.fasecolda.com/wp-content/uploads/Comunicado-Ganadores-Premios-Via-2026.pdf'],
      movilidad: ['Revista Fasecolda 203: Cuando cambia la movilidad, evoluciona el seguro voluntario de automóviles', `${RV}1191`],
      soat203: ['Revista Fasecolda 203: SOAT, su legado y retos para el país', `${RV}1199`],
      renov: ['Revista Fasecolda 202: Factores clave detrás de la renovación de pólizas de automóviles', `${RV}1168`],
      brecha: ['Revista Fasecolda 201: ¿Cómo cerrar la brecha de aseguramiento en el seguro voluntario de automóviles?', `${RV}1148`],
      soat201: ['Revista Fasecolda 201: El aporte del SOAT a la comprensión del riesgo vial', `${RV}1144`],
      autocrash: ['Fasecolda: Vehículos híbridos y eléctricos, protagonistas de AutoCrash (16 oct. 2026)', 'https://www.fasecolda.com/vehiculos-hibridos-y-electricos-protagonistas-de-la-nueva-edicion-de-autocrash/'],
    };
    const ctaAuto = (msg) => `<p class="cta-inline"><a class="btn-wa boton-grande" href="/seguros/auto/#cotizador">Cotizar con mi placa</a> <a class="btn-tel btn-wa-guia" data-seguro="Autos" href="${WA(msg)}" target="_blank" rel="noopener">${ICON_WA} WhatsApp</a></p>`;
    const post = (p, keys, html) => {
      const r = (k) => `<sup><a href="#f${keys.indexOf(k) + 1}">[${keys.indexOf(k) + 1}]</a></sup>`;
      add({ ...p, cat: 'autos', contenido: html(r) + `
<p class="fuente">Cifras tomadas de publicaciones de Fasecolda; no son una cotización. El precio de tu póliza sale del <a href="/seguros/auto/#cotizador">cotizador</a>. Última revisión: ${fecha('2026-10-22')}.</p>
<section aria-labelledby="h-fuentes"><h2 id="h-fuentes">Fuentes</h2><ol class="fuente">${keys.map((k, i) => `<li id="f${i + 1}">${esc(S[k][0])}: <a href="${esc(S[k][1])}" target="_blank" rel="noopener">${esc(S[k][1].replace(/^https?:\/\/(www\.)?/, '').slice(0, 70))}</a></li>`).join('')}</ol></section>` });
    };

    post({
      slug: 'seguro-de-carro-colombia-cifras-fasecolda',
      faq: [["¿Cuántos carros tienen seguro en Colombia?", "<p>Según Fasecolda, apenas el 12 % de los más de 21 millones de vehículos matriculados tiene seguro voluntario.</p>"], ["¿El SOAT reemplaza el seguro de carro?", "<p>No. El SOAT atiende a las personas heridas. El seguro voluntario cubre tu carro y los daños que causes a otros.</p>"], ["¿Cuánto cuesta un seguro de carro en Colombia?", "<p>Depende del carro, su valor, el uso y el conductor. Cotiza con tu placa en <a href=\"/seguros/auto/\">/seguros/auto/</a>.</p>"]],
      title: 'Seguro de carro en Colombia: solo 12 % está asegurado',
      description: 'Fasecolda: de más de 21 millones de vehículos, solo el 12 % tiene seguro voluntario. Qué significa para ti y cómo cotizar tu seguro de carro.',
      h1: 'Seguro de carro en Colombia: casi 9 de cada 10 vehículos andan sin póliza',
      lead: 'Las cifras de Fasecolda en 2026 y qué hacer con ellas si tienes carro.',
      publicado: '2026-10-22',
    }, ['via', 'movilidad', 'brecha'], (r) => `<h2>La respuesta corta</h2>
<p>En Colombia hay más de 21 millones de vehículos matriculados y apenas el <strong>12 %</strong> tiene seguro voluntario. ${r('via')} El SOAT es obligatorio (puedes <a href="/comprar-soat/">comprar SOAT en línea</a> en minutos); el todo riesgo no. Por eso la mayoría de carros no tiene cómo pagar sus propios daños ni los que causan a otros.</p>
<h2>Las cifras</h2>
<ul>
<li>La penetración bajó de cerca del 14,6 % en 2019 al 12 % en 2026. ${r('movilidad')}</li>
<li>Sin contar motos, el seguro llega al 27 % de los vehículos; hace seis años era el 31 %. ${r('brecha')}</li>
<li>En 2025 hubo más de 8.600 fallecidos en las vías y 9.143 vehículos hurtados. ${r('via')}</li>
<li>El 78 % de las pólizas vigentes están en Bogotá, Antioquia y Valle del Cauca. ${r('brecha')}</li>
</ul>
<h2>Por qué importa</h2>
<p>Fasecolda señala que muchos conductores piensan «a mí no me va a pasar». ${r('brecha')} El problema no es solo el carro: si hieres a alguien o dañas otro vehículo, respondes con tu patrimonio.</p>
<h2>Qué hacer</h2>
<ul>
<li>Revisa si tu carro tiene <strong>responsabilidad civil</strong>, no solo daños propios.</li>
<li>Si vives en una ciudad con mucho hurto, confirma que la póliza cubra hurto total y parcial.</li>
<li>Elige el deducible que puedes pagar el día del choque. Lee <a href="/seguros/auto/deducible-seguro-de-carro/">cómo funciona el deducible</a>.</li>
<li>No confundas SOAT y todo riesgo: <a href="/seguros/auto/soat-vs-todo-riesgo/">aquí la diferencia</a>.</li>
</ul>
<p>¿Cuánto cuesta? Depende de tu carro y tu perfil. Mira <a href="/seguros/auto/cuanto-cuesta-seguro-todo-riesgo-carro/">qué mueve el precio</a> o cotiza en el <a href="/seguros/auto/">cotizador de seguro de carro</a>.</p>
${ctaAuto('Hola Vera Seguros, quiero cotizar el seguro de mi carro.')}`);

    post({
      slug: 'renovar-seguro-todo-riesgo-carro',
      faq: [["¿Cuántas personas renuevan el seguro de carro?", "<p>En el estudio de Fasecolda la tasa promedio de renovación fue del 71,1 %.</p>"], ["¿Me puedo cambiar de aseguradora al renovar?", "<p>Sí. Compara antes de que venza y haz que la nueva póliza empiece el mismo día. En carros de 6 años o más suelen pedir peritaje.</p>"], ["¿Por qué sube el seguro al renovar?", "<p>Cambian el valor del carro, la siniestralidad y la tarifa de la compañía. Por eso conviene comparar cada año.</p>"]],
      title: 'Renovar el seguro todo riesgo del carro: guía 2026',
      description: 'Fasecolda estudió por qué la gente renueva o no su seguro todo riesgo de carro. Qué aprender de eso antes de tu próxima renovación.',
      h1: 'Renovar el seguro todo riesgo del carro: lo que muestra Fasecolda',
      lead: 'Casi 3 de cada 10 asegurados no renuevan cada año. Cómo renovar sin perder cobertura ni pagar de más.',
      publicado: '2026-10-22',
    }, ['renov', 'via'], (r) => `<h2>La respuesta corta</h2>
<p>Fasecolda hizo su primer modelo de retención del seguro voluntario de autos. La tasa promedio de renovación fue del <strong>71,1 %</strong>: el mercado pierde cerca del 28,9 % de sus clientes al año. ${r('renov')} En abril de 2026, Fasecolda la ubicó cerca del 63 %. ${r('via')}</p>
<h2>Quién renueva y quién no</h2>
<ul>
<li>Con más de cuatro años en la misma aseguradora, la probabilidad de renovar supera el 70 %; con uno o dos años, ronda el 60 %. ${r('renov')}</li>
<li>Los conductores de 17 a 35 años renuevan un 58 %, 10 puntos menos que los mayores de 55. ${r('renov')}</li>
<li>Camperos y pick-ups renuevan cerca del 68 %; motos y pesados, menos del 60 %. ${r('renov')}</li>
<li>Antioquia, Valle y Atlántico tienen las tasas de renovación más altas del país. ${r('renov')}</li>
</ul>
<h2>El precio manda</h2>
<p>Según el estudio, cerca del 80 % de las pólizas reacciona al precio en la misma proporción: si sube un 10 %, la demanda cae un 10 %. ${r('renov')} El mercado es competitivo: en 2024 había 15 compañías. ${r('renov')}</p>
<p>Ojo con los carros de 6 años o más: las aseguradoras suelen exigir peritaje para cambiarse, y por eso muchos se quedan. ${r('renov')}</p>
<h2>Antes de renovar</h2>
<ol>
<li>Compara la renovación con otras aseguradoras, no solo con la del año pasado.</li>
<li>Revisa el valor asegurado: debe seguir la guía de valores de tu carro.</li>
<li>Mira el deducible y las coberturas, no solo la prima. Ve <a href="/seguros/auto/deducible-seguro-de-carro/">deducible del seguro de carro</a>.</li>
<li>No dejes vencer la póliza: si te cambias, que la nueva empiece el día que vence la anterior.</li>
</ol>
<p>Compara precios en el <a href="/seguros/auto/">cotizador de seguro todo riesgo</a>. Si estás en Antioquia, mira <a href="/seguros/auto/seguro-de-carro-medellin/">seguro de carro en Medellín</a>.</p>
${ctaAuto('Hola Vera Seguros, se me vence el seguro todo riesgo del carro y quiero comparar.')}`);

    post({
      slug: 'seguro-de-moto-colombia',
      faq: [["¿Cuántas motos tienen seguro voluntario?", "<p>Según Fasecolda, apenas el 2,8 % de las motocicletas tiene póliza voluntaria.</p>"], ["¿El SOAT cubre el robo de la moto?", "<p>No. El SOAT atiende a las personas heridas. El hurto y los daños a la moto se cubren con un seguro voluntario.</p>"], ["¿Cómo cotizo el seguro de mi moto?", "<p>Con la placa en el <a href=\"/seguros/auto/\">cotizador de carro y moto</a> o por WhatsApp con un asesor.</p>"]],
      title: 'Seguro de moto en Colombia: por qué el SOAT no basta',
      description: 'Solo el 2,8 % de las motos tiene seguro voluntario y concentran el 89 % de las víctimas atendidas por el SOAT. Cifras de Fasecolda y qué hacer.',
      h1: 'Seguro de moto en Colombia: por qué el SOAT no basta',
      lead: 'Las motos ponen la mayoría de víctimas en las vías y casi ninguna tiene póliza voluntaria.',
      publicado: '2026-10-22',
    }, ['renov', 'soat201', 'soat203', 'brecha'], (r) => `<h2>La respuesta corta</h2>
<p>Apenas el <strong>2,8 %</strong> de las motos tiene póliza voluntaria; en los demás vehículos es el 26,7 %. ${r('renov')} Y en 2025 el 89,3 % de las víctimas atendidas fueron de motos. ${r('soat201')}</p>
<h2>Las cifras</h2>
<ul>
<li>Cada año el SOAT cubre a 1,18 millones de lesionados; el 89 % son usuarios de moto. ${r('soat203')}</li>
<li>Los siniestros dejan cerca de 18.000 personas al año con incapacidad total y permanente; las motos son el 90 % de esos casos. ${r('soat203')}</li>
<li>Solo en el primer semestre de 2026 se atendieron más de 663.000 personas por accidentes de tránsito. ${r('soat203')}</li>
<li>Las motos son de los vehículos que menos renuevan su póliza: menos del 60 %. ${r('renov')}</li>
</ul>
<h2>Qué cubre el SOAT y qué no</h2>
<p>El SOAT atiende a las personas heridas sin esperar a saber quién tuvo la culpa. ${r('soat203')} No paga el arreglo de tu moto, ni su hurto, ni los daños que le hagas a otro vehículo. Eso lo cubre un seguro voluntario. Si se te vence, puedes <a href="/comprar-soat/">comprar el SOAT de tu moto en línea</a> con la placa. Lee <a href="/seguros/auto/soat-vs-todo-riesgo/">SOAT vs. todo riesgo</a>.</p>
<h2>Qué hacer</h2>
<ul>
<li>Fasecolda anota que una moto de trabajo y una recreativa necesitan coberturas distintas. ${r('brecha')} Dile al asesor para qué la usas.</li>
<li>Prioriza responsabilidad civil y hurto si la moto es tu herramienta de trabajo.</li>
<li>Revisa el deducible: en motos pesa mucho frente al valor del vehículo.</li>
</ul>
<p>Mira la guía <a href="/seguros/auto/seguro-de-moto-todo-riesgo/">seguro de moto todo riesgo</a> o cotiza en el <a href="/seguros/auto/">cotizador de carro y moto</a>.</p>
${ctaAuto('Hola Vera Seguros, quiero cotizar un seguro para mi moto.')}`);

    post({
      slug: 'soat-cifras-fasecolda-2026',
      faq: [["¿Cuánto pagó el SOAT en 2025?", "<p>$2,8 billones en servicios médicos, según cifras preliminares de Fasecolda, para más de 851.000 personas.</p>"], ["¿El SOAT paga los daños de mi carro?", "<p>No. El SOAT cubre la atención de las personas. Los daños al vehículo se cubren con un seguro voluntario.</p>"], ["¿Quién paga si el carro no tiene SOAT?", "<p>La atención la asume la Adres con la subcuenta ECAT, financiada con recursos del SOAT.</p>"]],
      title: 'SOAT en 2026: qué cubre y qué dicen las cifras',
      description: 'En 2025 el SOAT pagó $2,8 billones y atendió a más de 851.000 personas. Qué cubre, qué no y por qué no reemplaza el seguro de carro.',
      h1: 'SOAT en 2026: qué cubre y qué dicen las cifras de Fasecolda',
      lead: 'Lo que pagó el SOAT en 2025, a quién atendió y por qué necesitas algo más.',
      publicado: '2026-10-22',
    }, ['soat201', 'soat203'], (r) => `<h2>La respuesta corta</h2>
<p>El SOAT existe para que cualquier herido en un accidente de tránsito sea atendido sin esperar a saber quién tuvo la culpa. ${r('soat203')} Cubre a las personas, no a los carros.</p>
<h2>Las cifras de 2025</h2>
<ul>
<li>Las aseguradoras pagaron <strong>$2,8 billones</strong> en servicios médicos, 9 % más que el año anterior, y atendieron a más de 851.000 personas (preliminar). ${r('soat201')}</li>
<li>El 86 % de ese dinero, unos $2,4 billones, fue a clínicas y hospitales. ${r('soat201')}</li>
<li>Hubo 8.697 muertes en las vías, 5,15 % más que en 2024. ${r('soat201')}</li>
<li>Más del 75 % de los casos atendidos fueron lesiones moderadas o graves. ${r('soat201')}</li>
</ul>
<h2>¿Y si el carro no tiene SOAT?</h2>
<p>Si el vehículo no está asegurado o no se identifica, la atención la asume la Adres con la subcuenta ECAT, que se financia con recursos del propio SOAT. ${r('soat201')}</p>
<h2>Lo que el SOAT no paga</h2>
<ul>
<li>El arreglo de tu carro o tu moto.</li>
<li>El hurto del vehículo.</li>
<li>Los daños al carro o la casa de otra persona.</li>
</ul>
<p>Para eso está el seguro voluntario. Si lo que necesitas es el obligatorio, puedes <a href="/comprar-soat/">comprar SOAT en línea</a> con tu placa. Ve <a href="/seguros/auto/soat-vs-todo-riesgo/">SOAT vs. todo riesgo</a> y <a href="/seguros/auto/que-hacer-en-un-accidente-de-transito/">qué hacer en un accidente de tránsito</a>.</p>
<p>Fasecolda insiste en que el SOAT solo actúa después del accidente; bajar las víctimas depende de la prevención. ${r('soat201')}</p>
${ctaAuto('Hola Vera Seguros, quiero cotizar el todo riesgo.')}`);

    post({
      slug: 'seguro-carro-electrico-hibrido',
      faq: [["¿Hay seguro todo riesgo para carros eléctricos?", "<p>Sí. Las aseguradoras han desarrollado productos que consideran baterías, cargadores, reparación especializada y repuestos.</p>"], ["¿El seguro cubre la batería?", "<p>Depende de la póliza. Pregunta por cuánto y en qué casos, y revisa el clausulado.</p>"], ["¿Es más caro asegurar un eléctrico?", "<p>Depende del carro y la aseguradora. Compara precios reales en el <a href=\"/seguros/auto/\">cotizador</a>.</p>"]],
      title: 'Seguro para carro eléctrico o híbrido en Colombia',
      description: 'Los eléctricos crecieron 141,2 % y los híbridos 59,2 % en un año. Qué cambia en el seguro todo riesgo de autos, según Fasecolda y Cesvi.',
      h1: 'Seguro todo riesgo para carro eléctrico o híbrido',
      lead: 'Más carros electrificados, reparaciones más técnicas. Qué revisar en tu póliza.',
      publicado: '2026-10-22',
    }, ['via', 'movilidad', 'autocrash'], (r) => `<h2>La respuesta corta</h2>
<p>En el último año los vehículos eléctricos crecieron <strong>141,2 %</strong> y los híbridos <strong>59,2 %</strong>, aunque todavía son una parte pequeña del total. ${r('via')} El seguro tuvo que adaptarse: baterías, cargadores, talleres y repuestos. ${r('movilidad')}</p>
<h2>Qué cambia</h2>
<ul>
<li><strong>Baterías y cargadores.</strong> Las pólizas para estos carros consideran su protección y manipulación. ${r('movilidad')}</li>
<li><strong>Reparación.</strong> Carrocería, pintura y baterías exigen procesos y talleres preparados. ${r('autocrash')}</li>
<li><strong>Remolque y asistencia.</strong> Cesvi analiza los riesgos de remolcar un eléctrico. ${r('autocrash')}</li>
<li><strong>Tecnología de asistencia (ADAS).</strong> El frenado autónomo puede reducir cerca de un 50 % los choques traseros, según estudios del IIHS citados por Fasecolda. Pero sensores, cámaras y radares encarecen la reparación. ${r('movilidad')}</li>
</ul>
<h2>Qué revisar en tu póliza</h2>
<ol>
<li>Que la batería esté cubierta y por cuánto.</li>
<li>Que el cargador de la casa entre como accesorio.</li>
<li>Qué talleres atienden tu marca y si hay repuestos.</li>
<li>Que la grúa sea apta para eléctricos.</li>
</ol>
<p>Esto varía por aseguradora y está en el clausulado. Compara en el <a href="/seguros/auto/">cotizador de seguro todo riesgo autos</a> y lee <a href="/seguros/auto/cuanto-cuesta-seguro-todo-riesgo-carro/">qué mueve el precio</a>.</p>
${ctaAuto('Hola Vera Seguros, quiero cotizar el seguro de mi carro eléctrico o híbrido.')}`);
  }

  // ---------- extranjeros en Colombia ----------
  {
    const x = FUENTES_EXT();
    if (x) add({
      slug: 'seguros-para-extranjeros-colombia', cat: 'extranjeros',
      title: 'Seguro de salud para extranjeros en Colombia: visas, EPS y pólizas',
      description: 'Qué visas exigen póliza de salud, cómo se afilia un extranjero a la EPS y qué aseguradoras reciben residentes. Fuentes oficiales. Asesoría en toda Colombia.',
      h1: 'Seguro de salud para extranjeros en Colombia',
      lead: 'Qué exige tu visa, cómo entrar a la EPS y qué póliza puedes tomar. Con fuentes oficiales.',
      publicado: '2026-10-22',
      contenido: x.html('es') + `\n<p>¿Vives en Colombia o vas a mudarte? Te ayudamos a elegir la póliza que pide tu visa. También en inglés.</p>
<p class="cta-inline"><a class="btn-wa boton-grande btn-wa-guia" data-seguro="Salud" href="${WA('Hola Vera Seguros, soy extranjero y busco un seguro de salud en Colombia.')}" target="_blank" rel="noopener">${ICON_WA} Cotiza tu seguro</a> <a class="btn-tel" href="/seguros/salud/#cotizador">Ver precios por edad</a></p>
` + x.fuentes('es'),
      faq: [],
    });
  }

  // ---------- un artículo por producto ----------
  // Datos de tools/blog-fuentes.json: cada frase trae la cita literal y la URL oficial
  // (aseguradora o Estado) donde aparece; tools/verificar-fuentes.py descarta las que no.
  // Títulos ajustados a lo que buscan en Google (Search Console, Colombia, oct. 2026).
  const TITULO_BLOG = { pyme: 'Seguro para pymes y micronegocios en Colombia: qué cubre (2026)', 'directivos-y-administradores': 'Seguro D&O para directivos: qué cubre (2026)' };
  const DESC_BLOG = { 'directivos-y-administradores': 'Seguro D&O para directivos y administradores: qué es, qué cubre y qué ofrece cada aseguradora en Colombia, con fuentes oficiales.', pyme: 'Qué cubre un seguro para pymes y micronegocios en Colombia: robo, incendio, terremoto y responsabilidad civil, según cada aseguradora. Asesoría gratis.' };
  // Pregunta exacta de Search Console como primer H2 (dic-2026), respondida solo con datos de blog-fuentes.json (y la FAQ de /seguros/hogar/).
  const PREGUNTA = {
    pyme: [['¿Qué cubre un seguro para micronegocios en Colombia?', 'Un seguro para micronegocios cubre los daños materiales a los bienes del negocio, como mercancía y equipos, por incendio, rayo, explosión, vientos fuertes, granizo o terremoto, además del robo, la pérdida de utilidad cuando un daño frena las ventas y los daños a terceros causados por la actividad del negocio. Según la aseguradora suma rotura de maquinaria y eventos eléctricos (Allianz MiPyme, AXA Colpatria Pyme Segura) o asistencia Ciberlínea 24/7 (Seguros Bolívar). MiPyme de Allianz está pensado para emprendedores y microempresarios, personas naturales o jurídicas, y el precio depende de los valores asegurados, que se ajustan a la actividad económica y la ubicación del negocio: en el Plan Pyme Protegido de SURA con Bancolombia, el capital asegurado va de $30 millones a $1.000 millones.'],
      ['¿El seguro para micronegocios cubre el robo en el negocio?', 'Sí, en los planes que comparamos el robo o hurto está incluido: lo traen el Plan Pyme Protegido de SURA, Todo Riesgo Pymes de Seguros Bolívar y MiPyme de Allianz. En Pyme Segura de AXA Colpatria el robo es una cobertura adicional, que se suma a las básicas de incendio, terremoto, AMIT y rotura de vidrios.'],
      ['¿Qué seguro necesita una pequeña empresa?', 'Lo usual es un seguro pyme: una póliza empaquetada para pequeñas y medianas empresas que reúne en un solo seguro daños a los bienes, hurto y responsabilidad civil frente a terceros. Si es un micronegocio o un emprendimiento, MiPyme de Allianz es un todo riesgo pensado para emprendedores y microempresarios, personas naturales o jurídicas; si la operación es más grande o tiene procesos industriales, se mira un todo riesgo empresarial, que se adapta a empresas de cualquier tamaño.'],
      ['¿Cuánto cuesta un seguro para pymes?', 'Las aseguradoras no publican una tarifa fija: el precio depende de la actividad del negocio, la ubicación, el valor de la mercancía, los muebles y los equipos, las medidas de seguridad y las coberturas que elijas. Como referencia de tamaño, en el Plan Pyme Protegido de SURA con Bancolombia el capital asegurado va de $30 millones a $1.000 millones y la prima se descuenta mensualmente de una cuenta o tarjeta Bancolombia.'],
      // Preguntas 5-10 (dic-2026).
      ['¿Qué seguro necesita un emprendimiento recién creado?', 'Un seguro pyme o un todo riesgo para micronegocios, que reúne en una sola póliza los daños a los bienes, el robo y la responsabilidad civil frente a terceros. MiPyme de Allianz está diseñado específicamente para emprendedores y microempresarios, sean personas naturales o jurídicas, y los valores asegurados se ajustan a la actividad económica y la ubicación del negocio.'],
      ['¿El seguro para micronegocios cubre la interrupción del negocio por un siniestro?', 'Sí, en varios planes: Todo Riesgo Pymes de Seguros Bolívar cubre la pérdida de utilidad cuando un daño a los bienes afecta las ventas. El Plan Pyme Protegido de SURA con Bancolombia da un auxilio por interrupción del negocio del 10 % de la pérdida indemnizada, que no aplica en caso de robo.'],
      ['¿El seguro para micronegocios cubre equipos y herramientas?', 'Sí: los equipos están entre los bienes del negocio que se aseguran contra incendio, terremoto y otros daños materiales. Además, MiPyme de Allianz cubre eventos eléctricos y rotura de maquinaria, y Pyme Segura de AXA Colpatria ofrece como adicionales los daños en equipos eléctricos o electrónicos y la rotura de maquinaria.'],
      ['¿El seguro para micronegocios cubre daños al inventario?', 'Sí, la mercancía es parte de lo que puedes asegurar, incluso si el local es alquilado, y su valor es uno de los factores del precio. MiPyme de Allianz cubre cualquier daño material no excluido, y los planes de SURA, Seguros Bolívar y Allianz incluyen el robo o hurto de los bienes del negocio.'],
      ['¿Qué seguro de responsabilidad civil necesita una pyme?', 'La responsabilidad civil cubre los daños a terceros causados por la actividad del negocio, y en un seguro pyme ya viene incluida junto con los daños a los bienes y el hurto. Además existe la póliza de responsabilidad civil extracontractual, que te respalda, según sus condiciones, si tu actividad causa daños a terceros.'],
      ['¿Qué seguro necesita un negocio con punto de venta físico?', 'Un seguro para local comercial, que reúne en un solo plan los daños a los bienes e instalaciones, el hurto de contenidos, la responsabilidad civil frente a terceros y asistencias para el negocio. Si el local es alquilado, puedes asegurar lo que es tuyo, como mercancía, muebles y equipos, y tu responsabilidad civil.']],
    hogar: [['¿Qué seguro de hogar en Colombia cubre electrodomésticos y daños al contenido?', 'Los cubre el seguro de hogar con amparo de contenidos, es decir, de los objetos que hay dentro de la casa: protege electrodomésticos y muebles frente a incendio, explosión, eventos de la naturaleza, terremoto y hurto. Para daños eléctricos en electrodomésticos, Allianz cubre eventos eléctricos hasta el 40 % del valor asegurado de contenidos; en otras pólizas, los daños a equipos eléctricos y electrónicos vienen como cobertura adicional, así que revisa su valor asegurado y su deducible antes de contratar.'],
      ['¿Qué cubre un seguro de hogar en Colombia?', 'Cubre la casa (el edificio) y los objetos que hay dentro (los contenidos) frente a incendio, explosión, eventos de la naturaleza, terremoto, temblor y hurto. Según la póliza también incluye responsabilidad civil por daños que tú, tu familia o tus mascotas causen a otros, asistencia domiciliaria de plomería, electricidad y cerrajería, y gastos de hotel si la vivienda queda inhabitable.'],
      ['¿Qué diferencia hay entre una póliza de hogar y la responsabilidad civil familiar?', 'La póliza de hogar protege tu vivienda y tus contenidos, mientras que la responsabilidad civil familiar cubre los daños que tú, tu familia o tus mascotas causen a otras personas. No es un seguro aparte: según la póliza, la responsabilidad civil familiar viene como una de las coberturas del seguro de hogar, junto con incendio, terremoto y hurto.'],
      // Preguntas 5-10 (dic-2026). «Casa antigua»: sin dato en el repo, no se publica.
      ['¿Qué cubre la póliza de hogar de SURA?', 'El Plan Hogar SURA protege la vivienda y los bienes de la casa en caso de eventos de la naturaleza, incendios y explosiones, y cubre la responsabilidad civil cuando tú, tu grupo familiar o tus mascotas causan daños a terceros. La protección empieza a la hora 24 del día en que lo contratas y la vigencia es anual o mensual, con renovación automática.'],
      ['¿Se puede pagar el seguro de hogar por meses?', 'Sí, en algunas aseguradoras: el Plan Hogar SURA tiene vigencia anual o mensual y se renueva automáticamente al terminar. Las condiciones de pago cambian entre compañías, así que conviene preguntarlo al cotizar.'],
      ['¿Qué seguro de hogar cubre daños eléctricos y equipos electrónicos?', 'El seguro de hogar de Allianz cubre los eventos eléctricos hasta el 40 % del valor asegurado de los contenidos. En otras pólizas, los daños a equipos eléctricos y electrónicos vienen como cobertura adicional, con su propio valor asegurado y deducible, que conviene revisar antes de contratar.'],
      ['¿Qué seguro de hogar conviene para un apartamento?', 'El mismo seguro de hogar sirve para casa o apartamento: para cotizarlo se necesita la dirección, el tipo de inmueble y el valor de la construcción y de los contenidos. Si vives en arriendo, puedes asegurar solo tus contenidos y tu responsabilidad civil, según la póliza.'],
      ['¿Qué exclusiones tiene un seguro de hogar en Colombia?', 'Cada póliza tiene las suyas en el clausulado: por ejemplo, MAPFRE Hogar Plus excluye bienes como los espacios de parqueo a la intemperie, los jardines y las carreteras. También hay límites: en Allianz varias asistencias del hogar tienen un tope de $900.000 por vigencia, y en MAPFRE debes avisar el siniestro dentro de los tres días hábiles siguientes.']],
  };
  for (const p of PRODUCTOS) {
    const d = FUENTES[p.slug];
    if (!d) continue;
    const nombre = NOMBRE[p.slug] || 'Seguro de ' + p.t;
    const urls = [];
    const ref = (x) => { let i = urls.findIndex((u) => u.url === x.url); if (i < 0) { urls.push({ url: x.url, fuente: x.fuente || x.aseguradora }); i = urls.length - 1; } return `<sup><a href="#f${i + 1}">[${i + 1}]</a></sup>`; };
    const items = (arr, conNombre) => `<ul>${arr.map((x) => `<li>${conNombre ? `<strong>${esc(x.aseguradora)}:</strong> ` : ''}${esc(x.texto)} ${ref(x)}</li>`).join('')}</ul>`;
    const sec = (h, arr, conNombre) => (arr && arr.length ? `<h2>${h}</h2>\n${items(arr, conNombre)}` : '');
    const intro = (d.que_es || []).map((x) => `<p>${esc(x.texto)} ${ref(x)}</p>`).join('');
    const empresa = p.cat === 'empresas';
    add({
      slug: p.slug,
      // Título informativo: no compite con /seguros/<slug>/, que es la página para cotizar.
      title: TITULO_BLOG[p.slug] || `${nombre}: qué cubre (2026)`,
      description: DESC_BLOG[p.slug] || `${nombre}: qué es, qué cubre y qué ofrece cada aseguradora en Colombia, con fuentes oficiales. Asesoría gratis de Vera Seguros.`,
      h1: `${nombre}: qué cubre, según las aseguradoras`,
      lead: `Lo esencial, con fuentes oficiales de cada aseguradora. Te asesoramos en toda Colombia.`,
      publicado: p.slug === 'pyme' ? '2026-10-26' : '2026-10-22', cat: p.cat,
      contenido: `${(PREGUNTA[p.slug] || []).map(([q, a]) => `<h2>${esc(q)}</h2>\n<p>${esc(a)}</p>\n`).join('')}${intro ? `<h2>Qué es</h2>\n${intro}` : ''}
${sec('Qué cubre', d.coberturas)}
${sec('Requisitos y normas', d.requisitos_o_normas)}
${sec('Qué ofrece cada aseguradora', d.por_aseguradora, true)}
<p>Las condiciones exactas dependen de la póliza y del clausulado de cada compañía. ${empresa ? 'Para tu empresa' : 'Para tu caso'}, compara opciones en <a href="/seguros/${p.slug === 'moto' ? 'auto' : p.slug}/">${esc(nombre)}</a>.</p>
<p class="cta-inline">${p.slug === 'soat' ? '<a class="btn-wa boton-grande" href="/comprar-soat/">Comprar SOAT en línea</a>' : `<a class="btn-wa boton-grande btn-wa-guia" data-seguro="${esc(p.t)}" href="${WA(`Hola Vera Seguros, quiero cotizar: ${nombre}.`)}" target="_blank" rel="noopener">${ICON_WA} Cotiza con un asesor</a>`}</p>
<section aria-labelledby="h-fuentes"><h2 id="h-fuentes">Fuentes</h2><ol class="fuente">${urls.map((u, i) => `<li id="f${i + 1}">${esc(u.fuente)}: <a href="${esc(u.url)}" target="_blank" rel="noopener">${esc(u.url.replace(/^https?:\/\/(www\.)?/, ''))}</a></li>`).join('')}</ol></section>`,
      faq: [],
      sinFuentePrecios: true,
    });
  }

  // ---------- páginas ----------
  const migas = (nombre) => `<nav aria-label="Ruta de navegación"><ol class="crumbs"><li><a href="/">Inicio</a></li>${nombre ? `<li><a href="/blog/">Blog</a></li><li aria-current="page">${esc(nombre)}</li>` : '<li aria-current="page">Blog</li>'}</ol></nav>`;
  const org = { '@type': 'Organization', '@id': `${SITE}/#organization`, name: 'Vera Seguros', logo: { '@type': 'ImageObject', url: `${SITE}/assets/logo-vera.jpg` } };
  const lista = (excluir, cat) => `<ul class="guias-hub">${posts.filter((p) => p.slug !== excluir && (!cat || p.cat === cat)).slice(0, excluir ? 6 : 99).map((p) => `<li><a href="/blog/${p.slug}/"><strong>${esc(p.h1)}</strong><span>${esc(p.lead)}</span></a></li>`).join('')}</ul>`;

  const paginas = posts.map((p) => ({
    slug: p.slug, alt: PAR_EN[p.slug] ? `/en/blog/${PAR_EN[p.slug]}/` : null, title: p.title, description: p.description, canonical: `${BASE}${p.slug}/`,
    ld: [
      { '@context': 'https://schema.org', '@type': 'BlogPosting', headline: p.h1, description: p.description, url: `${BASE}${p.slug}/`, mainEntityOfPage: `${BASE}${p.slug}/`, inLanguage: 'es-CO', datePublished: p.publicado, dateModified: HOY, author: org, publisher: org },
      { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Inicio', item: SITE + '/' },
        { '@type': 'ListItem', position: 2, name: 'Blog', item: BASE },
        { '@type': 'ListItem', position: 3, name: p.h1, item: `${BASE}${p.slug}/` }] },
      ...(p.faq.length ? [{ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: p.faq.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: plano(a) } })) }] : []),
    ],
    body: `
  <section class="hero"><div class="wrap">${migas(p.h1)}
    <h1>${esc(p.h1)}</h1>
    <p class="lead">${p.lead}</p>
    <p class="fuente">Publicado el ${fecha(p.publicado)} · Vera Seguros</p>
  </div></section>
  <article class="block"><div class="wrap prosa">
${p.contenido}
${p.faq.length ? `<section class="faq" aria-labelledby="h-faq"><h2 id="h-faq">Preguntas frecuentes</h2>${p.faq.map(([q, a]) => `<details><summary>${esc(q)}</summary>${a}</details>`).join('')}</section>` : ''}
${p.cat === 'salud' || p.cat === 'extranjeros' ? '<p>Compara los <a href="/seguros/salud/">seguros de salud en Colombia</a> por edad, mira los <a href="/seguros/salud/sura/">seguros de salud SURA</a> o pide asesoría gratis desde cualquier ciudad.</p>' : ''}
${p.cat === 'salud' ? fuente : ''}
<aside aria-labelledby="h-mas"><h2 id="h-mas">Más del blog</h2>${lista(p.slug, p.cat)}</aside>
  </div></article>`,
  }));

  paginas.unshift({
    slug: '', alt: '/en/blog/', title: 'Blog de seguros en Colombia | Vera Seguros',
    description: 'Precios, comparativos y guías claras sobre seguros de salud, medicina prepagada y más en Colombia. Escrito por asesores de Vera Seguros.',
    canonical: BASE,
    ld: [{ '@context': 'https://schema.org', '@type': 'Blog', name: 'Blog de Vera Seguros', url: BASE, inLanguage: 'es-CO', publisher: org,
      blogPost: posts.map((p) => ({ '@type': 'BlogPosting', headline: p.h1, url: `${BASE}${p.slug}/`, datePublished: p.publicado })) }],
    body: `
  <section class="hero"><div class="wrap">${migas()}
    <h1>Blog de seguros</h1>
    <p class="lead">Respuestas claras, con fuentes oficiales, para elegir bien tu seguro en Colombia.</p>
  </div></section>
${[['salud', 'Salud y medicina prepagada'], ['extranjeros', 'Extranjeros en Colombia'], ['autos', 'Autos y motos'], ['personas', 'Seguros para personas'], ['patrimoniales', 'Seguros patrimoniales'], ['empresas', 'Seguros para empresas']]
    .filter(([c]) => posts.some((p) => p.cat === c))
    .map(([c, t]) => `  <section class="block"><div class="wrap"><h2>${t}</h2>${lista(null, c)}</div></section>`).join('\n')}`,
  });

  return paginas;
}

// Pares ES → EN (hreflang). Solo salud y extranjeros tienen versión en inglés.
const PAR_EN = {
  'mejor-medicina-prepagada-colombia': 'best-prepaid-medicine-colombia',
  'medicina-prepagada-adultos-mayores': 'prepaid-medicine-seniors-colombia',
  'agencias-de-seguros-colombia': 'insurance-agency-medellin',
  'seguros-para-extranjeros-colombia': 'health-insurance-foreigners-colombia',
};

// Artículo de extranjeros (ES y EN) a partir de las frases verificadas.
function extranjeros(FUENTES, esc) {
  const d = FUENTES.extranjeros;
  if (!d) return null;
  const T = {
    es: { visas: 'Qué visas exigen póliza de salud', eps: 'Cómo se afilia un extranjero a la EPS', aseguradoras: 'Qué piden las aseguradoras colombianas', turistas: 'Turistas: ¿necesitan seguro?', f: 'Fuentes',
      corta: 'La mayoría de visas de visitante (V) exigen una <strong>póliza de salud con cobertura en Colombia</strong>. Si vas a residir, la ley te pide estar en una <strong>EPS</strong>, y las pólizas privadas casi siempre piden EPS activa. Lo que sigue sale solo de normas oficiales y documentos de cada aseguradora.' },
    en: { visas: 'Which visas require health insurance', eps: 'How foreigners join an EPS', aseguradoras: 'What Colombian insurers require', turistas: 'Tourists: is insurance required?', f: 'Sources',
      corta: 'Most visitor (V) visas require a <strong>health insurance policy with coverage in Colombia</strong>. If you live here, the law requires you to join an <strong>EPS</strong> (public health system), and private policies almost always require an active EPS. Everything below comes only from official regulations and each insurer\'s own documents.' },
  };
  const make = (lang) => {
    const urls = [];
    const ref = (x) => { let i = urls.findIndex((u) => u.url === x.url); if (i < 0) { urls.push(x); i = urls.length - 1; } return `<sup><a href="#f${i + 1}">[${i + 1}]</a></sup>`; };
    const t = T[lang];
    const html = `<h2>${lang === 'es' ? 'La respuesta corta' : 'The short answer'}</h2>\n<p>${t.corta}</p>\n` +
      ['visas', 'eps', 'aseguradoras', 'turistas'].filter((k) => d[k] && d[k].length)
        .map((k) => `<h2>${t[k]}</h2>\n<ul>${d[k].map((x) => `<li>${esc(lang === 'en' && x.texto_en ? x.texto_en : x.texto)} ${ref(x)}</li>`).join('')}</ul>`).join('\n');
    const fuentes = `<section aria-labelledby="h-fuentes"><h2 id="h-fuentes">${t.f}</h2><ol class="fuente">${urls.map((u, i) => `<li id="f${i + 1}">${esc(u.fuente)}: <a href="${esc(u.url)}" target="_blank" rel="noopener">${esc(u.url.replace(/^https?:\/\/(www\.)?/, '').slice(0, 70))}</a></li>`).join('')}</ol></section>`;
    return { html, fuentes };
  };
  const cache = {};
  return { html: (l) => (cache[l] ||= make(l)).html, fuentes: (l) => (cache[l] ||= make(l)).fuentes };
}

// ---------- blog en inglés: salud + extranjeros ----------
export function blogEn({ ROOT, SITE, HOY, esc, WA, ICON_WA }) {
  const { DATA, cotizar, fmt, PREPAGADA } = cargarCotizador(ROOT);
  const FUENTES = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools/blog-fuentes.json'), 'utf8'));
  const plan = (id, k) => DATA.find((c) => c.id === id)[k];
  const usd = (s) => s.replace('≈ $', '≈ COP ').replace(/\./g, ',');
  const bolivar = (e, k) => usd(fmt(cotizar(plan('bolivar', k), e, 'medellin', 'bolivar').price));
  const prepagada = (e) => PREPAGADA.flatMap((c) => ['M', 'F'].map((s) => cotizar(c.mp, e, 'medellin', 'coomeva', s).price)).filter((x) => x != null);
  const rango = (v) => `${usd(fmt(Math.min(...v)))} and ${usd(fmt(Math.max(...v)))}`;
  const BASE = `${SITE}/en/blog/`;
  const ES = Object.fromEntries(Object.entries(PAR_EN).map(([a, b]) => [b, a]));
  const cta = (msg, txt) => `<p class="cta-inline"><a class="btn-wa boton-grande btn-wa-guia" data-seguro="Salud" href="${WA(msg)}" target="_blank" rel="noopener">${ICON_WA} ${txt}</a> <a class="btn-tel" href="/en/health-insurance/#cotizador">See prices for my age</a></p>`;
  const nota = `<p class="fuente">Monthly reference prices before VAT (5%), from the official 2026 rate tables of Coomeva Medicina Prepagada and Seguros Bolívar, the same ones used in our <a href="/en/health-insurance/">comparison tool</a>. Not a binding quote. Last reviewed: ${HOY}.</p>`;
  const posts = [];
  const add = (p) => posts.push(p);

  add({ slug: 'prepaid-medicine-cost-colombia',
    title: 'How much does prepaid medicine cost in Colombia in 2026?',
    description: `Prepaid medicine (medicina prepagada) in Colombia 2026: from ${usd(fmt(Math.min(...prepagada(25))))} a month at age 25. Prices by age. Advice in English.`,
    h1: 'How much does prepaid medicine cost in Colombia in 2026?',
    lead: 'Real prices by age, what drives the rate up and how to pay less.',
    contenido: `<h2>The short answer</h2>
<p>In 2026 a Coomeva prepaid medicine plan costs between <strong>${rango(prepagada(25))}</strong> a month at age 25, and between <strong>${rango(prepagada(45))}</strong> at 45. For reference, Seguros Bolívar's ${esc(plan('bolivar', 'cla').plan)} health policy costs <strong>${bolivar(35, 'cla')}</strong> a month at 35.</p>
<div class="tabla-wrap"><table class="dato num"><caption class="vh">Monthly price range of Coomeva prepaid medicine by age, 2026</caption>
<thead><tr><th scope="col">Age</th><th scope="col">Lowest</th><th scope="col">Most complete</th></tr></thead>
<tbody>${[25, 35, 45, 55].map((e) => { const v = prepagada(e); return `<tr><th scope="row">${e}</th><td>${usd(fmt(Math.min(...v)))}</td><td>${usd(fmt(Math.max(...v)))}</td></tr>`; }).join('')}</tbody></table></div>
<h2>What drives the price</h2>
<ul><li><strong>Age</strong>: rates go up by age band.</li><li><strong>The program</strong>: plans with a wider network cost more.</li><li><strong>Sex</strong>: at Coomeva the rate differs between men and women at some ages.</li></ul>
<p>Both prepaid medicine and health policies require you to be enrolled in an EPS. See the full tables in <a href="/en/health-insurance/prepaid-medicine/">prepaid medicine in Colombia</a>.</p>
${cta('Hi Vera Seguros! (English, please) I want to know how much prepaid medicine costs for me.', 'Get a quote in English')}${nota}` });

  add({ slug: 'best-prepaid-medicine-colombia',
    title: 'Best prepaid medicine in Colombia (2026): how to choose',
    description: 'How to choose the best prepaid medicine or health insurance in Colombia in 2026: 5 criteria, insurers compared and prices by age. Advice in English.',
    h1: 'What is the best prepaid medicine in Colombia?',
    lead: 'There is no single best plan. There is a best plan for your age, city and budget.',
    contenido: `<h2>The short answer</h2>
<p>The best plan is the one that has <strong>your clinics and doctors in its network</strong>, accepts you <strong>at your age</strong>, and whose price you can afford <strong>for life</strong>. That's why it pays to compare prepaid medicine and health policies side by side.</p>
<h2>5 criteria</h2>
<ol><li><strong>Clinic network.</strong> Check that your preferred clinic is included.</li><li><strong>Entry and renewal age.</strong> Some plans don't accept new members after 59 or 60.</li><li><strong>Future price.</strong> Rates rise with age; look at the price at 60, not just today.</li><li><strong>Pre-existing conditions and waiting periods.</strong></li><li><strong>Maternity</strong> waiting periods, if you plan children.</li></ol>
<p>For reference, Seguros Bolívar's ${esc(plan('bolivar', 'cla').plan)} costs ${bolivar(35, 'cla')} a month at 35. Compare insurers in <a href="/en/health-insurance/compare-insurers/">SURA vs. Allianz vs. Bolívar vs. AXA</a>.</p>
${cta('Hi Vera Seguros! (English, please) Which prepaid medicine is best for me?', 'Ask an advisor in English')}${nota}` });

  add({ slug: 'prepaid-medicine-seniors-colombia',
    title: 'Prepaid medicine and health insurance for seniors in Colombia',
    description: 'Health insurance for people over 60 in Colombia: entry age limits per insurer and 2026 reference prices. Advice in English across Colombia.',
    h1: 'Prepaid medicine for seniors: options after 60',
    lead: 'Entry age by plan and what it costs.',
    contenido: `<h2>The short answer</h2>
<p>Coomeva prepaid medicine accepts new members <strong>only up to age 59</strong>. After 60, the options are <strong>health insurance policies</strong>: Allianz accepts up to 69 years and 364 days, SURA Salud Clásico under 70, and Seguros Bolívar Salud a su Medida has no entry age limit.</p>
<div class="tabla-wrap"><table class="dato"><caption class="vh">Maximum entry age</caption><thead><tr><th scope="col">Plan</th><th scope="col">Maximum entry age</th></tr></thead><tbody>
<tr><th scope="row">Seguros Bolívar Salud a su Medida (S and M)</th><td>No limit</td></tr><tr><th scope="row">SURA Salud Clásico</th><td>Under 70</td></tr><tr><th scope="row">Allianz Gold Plus and Care</th><td>69 years and 364 days</td></tr><tr><th scope="row">AXA Colpatria</th><td>63</td></tr><tr><th scope="row">SURA Salud Global</th><td>Under 63</td></tr><tr><th scope="row">Coomeva Prepaid Medicine</th><td>59</td></tr></tbody></table></div>
<p>For reference, Seguros Bolívar's ${esc(plan('bolivar', 'cla').plan)} costs <strong>${bolivar(60, 'cla')}</strong> a month at 60. More in <a href="/en/health-insurance/seniors/">health insurance for seniors</a>.</p>
${cta('Hi Vera Seguros! (English, please) I am looking for health insurance for someone over 60.', 'Get a quote in English')}${nota}` });

  add({ slug: 'insurance-agency-medellin',
    title: 'Insurance agency in Colombia with advice in English',
    description: 'Vera Seguros, insurance agency in Colombia: we compare SURA, Bolívar, Allianz, AXA Colpatria, MAPFRE and more for you. Free advice in English.',
    h1: 'Insurance agency in Colombia, in English',
    lead: 'Compare several insurers in one conversation. Free advice.',
    contenido: `<h2>The short answer</h2>
<p>An insurance agency works with <strong>several insurers at once</strong>. Tell an advisor what you need and you get the options side by side. Advice from Vera Seguros is free for you.</p>
<h2>What we do</h2>
<ul><li><strong>Compare</strong> SURA, Seguros Bolívar, Allianz, AXA Colpatria, MAPFRE, Seguros Mundial and Coomeva.</li><li><strong>Explain the policy terms</strong> in plain English.</li><li><strong>Help with claims</strong> with the insurer.</li></ul>
<p>We are based in Medellín and serve all of Colombia on WhatsApp. Start with <a href="/en/health-insurance/">health insurance in Colombia</a>.</p>
${cta('Hi Vera Seguros! (English, please) I would like advice from an insurance agency in Colombia.', 'Talk to an advisor')}` });

  const x = extranjeros(FUENTES, esc);
  if (x) add({ slug: 'health-insurance-foreigners-colombia',
    title: 'Health insurance for foreigners in Colombia: visas, EPS, policies',
    description: 'Which Colombian visas require health insurance, how foreigners join an EPS and which insurers accept residents. Official sources. Free advice in English.',
    h1: 'Health insurance for foreigners and expats in Colombia',
    lead: 'What your visa requires, how to join the EPS and which policy you can buy. Official sources only.',
    contenido: x.html('en') + `\n<p>Living in Colombia or moving here? We help you pick the policy your visa requires, in English.</p>
${cta('Hi Vera Seguros! (English, please) I am a foreigner looking for health insurance in Colombia.', 'Get a quote in English')}` + x.fuentes('en') });

  const org = { '@type': 'Organization', '@id': `${SITE}/#organization`, name: 'Vera Seguros' };
  const lista = (excluir) => `<ul class="guias-hub">${posts.filter((p) => p.slug !== excluir).map((p) => `<li><a href="/en/blog/${p.slug}/"><strong>${esc(p.h1)}</strong><span>${esc(p.lead)}</span></a></li>`).join('')}</ul>`;
  const migas = (n) => `<nav aria-label="Breadcrumb"><ol class="crumbs"><li><a href="/en/">Home</a></li>${n ? `<li><a href="/en/blog/">Blog</a></li><li aria-current="page">${esc(n)}</li>` : '<li aria-current="page">Blog</li>'}</ol></nav>`;
  const out = posts.map((p) => ({
    ruta: `/en/blog/${p.slug}/`, alt: ES[p.slug] ? `/blog/${ES[p.slug]}/` : null, activo: 'salud', ogType: 'article',
    title: p.title, description: p.description,
    ld: [{ '@context': 'https://schema.org', '@type': 'BlogPosting', headline: p.h1, description: p.description, url: `${BASE}${p.slug}/`, inLanguage: 'en', datePublished: HOY, dateModified: HOY, author: org, publisher: org }],
    body: `
  <section class="hero"><div class="wrap">${migas(p.h1)}
    <h1>${esc(p.h1)}</h1>
    <p class="lead">${p.lead}</p>
  </div></section>
  <article class="block"><div class="wrap prosa">
${p.contenido}
<aside aria-labelledby="h-more"><h2 id="h-more">More from the blog</h2>${lista(p.slug)}</aside>
  </div></article>`,
  }));
  out.unshift({ ruta: '/en/blog/', alt: '/blog/', activo: 'salud', title: 'Insurance blog for Colombia, in English | Vera Seguros',
    description: 'Health insurance, prepaid medicine and insurance for foreigners in Colombia, explained in English with official sources by Vera Seguros.',
    ld: [{ '@context': 'https://schema.org', '@type': 'Blog', name: 'Vera Seguros Blog', url: BASE, inLanguage: 'en', publisher: org }],
    body: `
  <section class="hero"><div class="wrap">${migas()}
    <h1>Insurance blog</h1>
    <p class="lead">Clear answers about health insurance in Colombia, in English, for all of Colombia.</p>
  </div></section>
  <section class="block"><div class="wrap">${lista()}</div></section>` });
  return out;
}
