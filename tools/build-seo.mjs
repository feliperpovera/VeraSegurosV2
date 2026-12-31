// Genera las páginas estáticas de producto (/seguros/<slug>/) y el sitemap.
// Uso: node tools/build-seo.mjs
//
// Por qué existe: Producto.dc.html pinta los 31 productos en el navegador, así
// que el HTML que Google recibe es idéntico para todos (mismo título, mismo
// canonical, H1 "Seguro de {{ titulo }}"). Estas páginas llevan el contenido
// ya renderizado y metadatos propios. Fuente única de datos: productos.js.

import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { PRODUCTOS } from '../productos.js';
import { guiasSalud, cargarCotizador } from './guias-salud.mjs';
import { escribirTarifasSalud } from './tarifas-salud.mjs';
import { guiasAuto, GUIAS_AUTO, estudioCSV } from './guias-auto.mjs';
import { blog, blogEn } from './blog.mjs';
import { datosMercados, paginasMercados } from './mercados.mjs';
import { SEO } from './seo-productos.mjs';
import { GOOGLE_RESENAS, GOOGLE_CALIFICACION } from './resenas-google.mjs';
import { comparadorAutosHTML, comparadorAutosHTMLEn, nivelesAutosHTML, tablaValorHTML, metodoAutos, pesoA, PRECIOS_AUTOS } from './precios-autos.mjs';
import { SEO_EN } from './seo-productos-en.mjs';
import { paginasEn } from './paginas-en.mjs';
import { guiasSaludEn, GUIAS_EN } from './guias-salud-en.mjs';

const ROOT = path.resolve(path.dirname(decodeURIComponent(new URL(import.meta.url).pathname)), '..');
const SITE = 'https://veraseguros.com';
// Referencia a la agencia para provider/about: Google exige address en todo InsuranceAgency (LocalBusiness). Igual al nodo #organization de index.html.
const ORG = { '@type': 'InsuranceAgency', '@id': `${SITE}/#organization`, name: 'Vera Seguros', url: SITE + '/',
  address: { '@type': 'PostalAddress', streetAddress: 'Cra 25 # 1A Sur 155, Oficina 1540', addressLocality: 'Medellín', addressRegion: 'Antioquia', addressCountry: 'CO' },
  sameAs: ['https://www.facebook.com/Vera.seguros.Ltda', 'https://www.instagram.com/vera.seguros', 'https://www.linkedin.com/company/veraseguros/', 'https://issuu.com/veraseguros', 'https://maps.google.com/?cid=8693140535604075894', 'https://veraseguroscolombia.blogspot.com/'] };
const HOY = new Date().toISOString().slice(0, 10);
// Escribe una página sin mover sus fechas (dateModified, «Última revisión», lastmod) si su contenido no cambió.
const FECHAS = /20\d\d-\d\d-\d\d|\d{1,2} de (?:enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre) de 20\d\d|(?:January|February|March|April|May|June|July|August|September|October|November|December) \d{1,2}, 20\d\d/g;
const contenidoDe = (h) => h.replace(/<style>[\s\S]*?<\/style>/g, '').replace(/<meta name="geo[^>]*>/g, '').replace(/<(header|footer)\b[\s\S]*?<\/\1>/g, '').replace(FECHAS, '#').replace(/\s+/g, ' ');
const CAMBIADAS = new Set();
function escribir(archivo, html) {
  const ruta = '/' + path.relative(ROOT, archivo).replace(/index\.html$/, '');
  if (fs.existsSync(archivo)) {
    const viejo = fs.readFileSync(archivo, 'utf8');
    const a = viejo.match(FECHAS) || [], b = html.match(FECHAS) || [];
    if (contenidoDe(viejo) === contenidoDe(html)) {
      let i = 0;
      if (a.length === b.length) html = html.replace(FECHAS, () => a[i++]);
    } else CAMBIADAS.add(ruta);
  } else CAMBIADAS.add(ruta);
  fs.writeFileSync(archivo, html);
}
const WA = (msg) => 'https://wa.me/573156705627?text=' + encodeURIComponent(msg);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Nombre natural para buscar en Colombia; "Seguro de {t}" no funciona para todos.
const NOMBRE = {
  auto: 'Seguro todo riesgo para carro y moto', moto: 'Seguro de moto', soat: 'SOAT', hogar: 'Seguro de hogar',
  arrendamiento: 'Seguro de arrendamiento', salud: 'Seguro de salud', 'vida-individual': 'Seguro de vida',
  'accidentes-personales': 'Seguro de accidentes personales', exequias: 'Seguro exequial',
  'viajes-y-asistencia': 'Seguro de viaje y asistencia', mascotas: 'Seguro para mascotas',
  bicicletas: 'Seguro para bicicletas', 'plan-credito-protegido': 'Seguro de crédito protegido',
  'enfermedades-graves': 'Seguro de enfermedades graves', pension: 'Pensión voluntaria y ahorro',
  educacion: 'Seguro educativo', 'todo-riesgo-empresarial': 'Seguro todo riesgo empresarial',
  pyme: 'Seguro para pymes', 'seguros-colectivos-de-salud': 'Seguro colectivo de salud para empresas',
  'transporte-de-mercancias': 'Seguro de transporte de mercancías', fraude: 'Seguro contra fraude empresarial',
  'clinicas-hospitales-y-profesionales-de-la-salud': 'Responsabilidad civil médica',
  cumplimiento: 'Póliza de cumplimiento', 'directivos-y-administradores': 'Seguro D&O para directivos y administradores',
  'proteccion-legal': 'Seguro de protección legal', 'proteccion-digital': 'Seguro de protección digital',
  'responsabilidad-civil': 'Seguro de responsabilidad civil', cyber: 'Seguro cyber (ciberriesgos)',
  transporte: 'Seguro de transporte', 'todo-riesgo-construccion': 'Seguro todo riesgo construcción',
  'cauciones-y-garantias': 'Pólizas de cauciones y garantías',
};
const CAT = { personas: 'Seguros para personas', empresas: 'Seguros para empresas', patrimoniales: 'Seguros patrimoniales' };

// Títulos a mano para las páginas de mayor intención comercial.
const TITULO = {
  salud: 'Seguros de Salud en Colombia 2026: Compara Precios por Edad',
  auto: 'Seguro de Auto en Colombia: compara aseguradoras y cotiza',
  soat: 'SOAT 2026 en Colombia: compra y renueva con asesoría',
  'vida-individual': 'Seguro de Vida en Colombia: compara y cotiza gratis',
  hogar: 'Seguro de Hogar en Colombia: compara coberturas y cotiza',
  'seguros-colectivos-de-salud': 'Seguro Colectivo de Salud para Empresas en Colombia',
  cumplimiento: 'Póliza de Cumplimiento en Colombia: cotiza en minutos',
};
const DESCRIPCION = {
  salud: 'Compara seguros de salud en Colombia: precios 2026 por edad de SURA, Bolívar, Allianz, AXA Colpatria, MAPFRE y Seguros Mundial, con asesoría gratis.',
};

// WhatsApp del botón de mayores de 60: llega al asesor ya calificado.
export const MSG_60 = 'Hola Vera Seguros, busco un *seguro de salud para una persona mayor de 60 años*.\n\n'
  + '• Edad: \n• Ciudad: \n• ¿Tiene EPS? (sí/no): \n• ¿Alguna enfermedad diagnosticada?: \n\n'
  + 'Quiero conocer los planes que tienen para esta edad.\n\nOrigen: página de salud — botón 60+';

const recortar = (s, n) => (s.length <= n ? s : s.slice(0, n - 1).replace(/\s+\S*$/, '') + '…');
const titulo = (p) => SEO[p.slug]?.title || TITULO[p.slug] || (() => {
  const t = `${NOMBRE[p.slug] || 'Seguro de ' + p.t} en Colombia | Vera Seguros`;
  return t.length <= 62 ? t : `${NOMBRE[p.slug] || p.t} | Vera Seguros`;
})();
const descripcion = (p) => SEO[p.slug]?.description || DESCRIPCION[p.slug] || recortar(`${p.intro} Comparamos aseguradoras en Colombia y te acompañamos en la cotización.`, 158);

// Versión del cotizador para la dirección del iframe: cambia cuando cambia el archivo,
// así GitHub Pages (max-age=600) no muestra una versión vieja del comparador.
const VERSION_COTIZADOR = crypto.createHash('sha1').update(fs.readFileSync(path.join(ROOT, 'cotizador-de-salud/index.html'))).digest('hex').slice(0, 8);

// ---------- piezas compartidas ----------
// SURA es el principal aliado de Vera en salud: sello visible en la página de salud y en la de precios.
export const SELLO_SURA = '<p class="sello-sura"><img src="/assets/lg/sura.png" alt="Seguros SURA" width="111" height="37"><span>Aliados oficiales de <strong>Seguros SURA</strong></span></p>';
const ICON_WA = '<svg width="20" height="20" viewBox="0 0 24 24" fill="#fff" aria-hidden="true"><path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2 22l5.25-1.38c1.45.79 3.08 1.21 4.79 1.21h.01c5.46 0 9.91-4.45 9.91-9.91C21.96 6.45 17.5 2 12.04 2zm5.8 14.03c-.24.68-1.42 1.31-1.96 1.36-.5.05-.96.24-3.23-.67-2.73-1.08-4.45-3.86-4.58-4.04-.13-.18-1.1-1.46-1.1-2.79 0-1.33.7-1.98.94-2.25.24-.27.53-.34.71-.34.18 0 .35.002.51.01.16.007.38-.06.6.46.24.56.79 1.94.86 2.08.07.14.12.31.02.49-.09.18-.14.29-.28.45-.14.16-.29.36-.42.48-.14.14-.28.28-.12.55.16.27.71 1.17 1.53 1.9 1.05.94 1.94 1.23 2.21 1.36.27.14.43.12.59-.07.16-.18.68-.79.86-1.07.18-.27.36-.22.6-.13.25.09 1.58.75 1.85.88.27.14.45.21.51.32.07.11.07.63-.17 1.31z"/></svg>';

// El mismo rastreo de WhatsApp que el resto del sitio, con ruta absoluta a /gracias.html
// (una ruta relativa daría 404 desde /seguros/<slug>/).
const GTM = `<script>(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src='https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);})(window,document,'script','dataLayer','GTM-TV8VZGC');</script>
<script src="/conversion.js"></script>`;

const CSS = `
.noticias{list-style:none;padding:0;margin:0;display:grid;gap:14px}.noticias li{display:flex;align-items:flex-start;gap:14px;padding-bottom:12px;border-bottom:1px solid var(--hairline)}.noticias li>div{display:flex;flex-direction:column;gap:2px;min-width:0}.noticias img,.noticias .sin-img{flex:none;width:96px;height:64px;border-radius:8px;object-fit:cover;background:var(--parchment)}@media (max-width:600px){.noticias img,.noticias .sin-img{width:72px;height:48px}}.noticias a{font-weight:600;color:var(--ink);text-decoration:none}.noticias a:hover{text-decoration:underline}.noticias small{color:var(--ink-3)}.var{font-size:.85em;color:var(--ink-3);white-space:nowrap}
.grid-3{display:grid;grid-template-columns:repeat(3,1fr);gap:20px}.grid-3 .card p{margin:6px 0}@media (max-width:820px){.grid-3{grid-template-columns:1fr}}
.en-badge{display:inline-block;margin:0 0 14px;padding:6px 12px;border-radius:980px;background:#e8f7ee;color:#1d6b45;font-size:14px;font-weight:600}
*{box-sizing:border-box}html,body{margin:0}
body{font-family:var(--font);font-size:17px;line-height:1.47;letter-spacing:-.01em;color:var(--ink);background:#fff;-webkit-font-smoothing:antialiased;overflow-x:hidden}
h1,h2,h3{font-family:var(--font-display);text-wrap:balance}
a{color:inherit}
.wrap{max-width:1120px;margin:0 auto;padding:0 22px}
.hero{background:#fff}
.hero .wrap{padding-top:26px;padding-bottom:76px;max-width:980px}
.crumbs{font-size:13px;margin:0 0 44px;padding:0;list-style:none;display:flex;flex-wrap:wrap;align-items:center;gap:4px;color:var(--ink-3)}
.crumbs a{color:var(--ink-2);text-decoration:none}
.crumbs a:hover{text-decoration:underline;text-underline-offset:3px}
.crumbs li+li::before{content:"";display:inline-block;width:5px;height:5px;border-top:1.3px solid currentColor;border-right:1.3px solid currentColor;transform:rotate(45deg);margin:0 9px 1px 4px}
.hero h1{font-size:clamp(34px,5.6vw,64px);font-weight:600;line-height:1.05;letter-spacing:-.028em;margin:0 0 20px}
.hero p.lead{font-size:clamp(18px,1.7vw,21px);line-height:1.45;color:var(--ink-2);max-width:680px;margin:0 0 32px}
.ctas,.cta-inline{display:flex;flex-wrap:wrap;gap:14px 28px;align-items:center}
.cta-inline{margin:36px 0}
.boton-grande,.boton-pill{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:44px;padding:12px 24px;border-radius:980px;background:var(--cta);color:var(--cta-ink);font-size:17px;font-weight:600;letter-spacing:-.01em;text-decoration:none;box-shadow:0 10px 26px -12px rgba(37,211,102,.95);transition:background-color .2s ease,transform .12s ease-out}
.boton-grande:hover,.boton-pill:hover{background:var(--cta-hover);transform:translateY(-1px)}
.boton-grande:active,.boton-pill:active{transform:scale(.97)}
.boton-grande svg,.boton-pill svg{width:20px;height:20px;fill:currentColor;flex:none}
.btn-tel{display:inline-flex;align-items:center;min-height:44px;color:var(--link);font-size:17px;text-decoration:none}
.btn-tel:hover{text-decoration:underline;text-underline-offset:3px}
section.block{padding:84px 0}
section.block.alt{background:var(--parchment)}
h2{font-size:clamp(28px,3.6vw,40px);font-weight:600;line-height:1.1;letter-spacing:-.022em;margin:0 0 14px}
p.sub{font-size:19px;line-height:1.45;color:var(--ink-2);margin:0 0 30px;max-width:68ch}
.leyenda{display:flex;flex-wrap:wrap;gap:18px;margin-bottom:18px;font-size:14px;color:var(--ink-2)}
.leyenda span{display:inline-flex;align-items:center;gap:8px}
.mk{width:26px;height:26px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;font-weight:600;font-size:14px;flex:none}
.mk.S{background:#dcefe8;color:#17604b}.mk.P{background:#f7ecd2;color:#7a5700}.mk.N{background:#f6e3e6;color:#a3354a}
.tabla-wrap{overflow-x:auto;border:1px solid var(--hairline);border-radius:18px;background:#fff}
table.comp{border-collapse:collapse;width:100%;font-size:14px}
table.comp th,table.comp td{border-left:1px solid var(--hairline);padding:14px 10px;text-align:center}
table.comp thead th{background:var(--parchment);color:var(--ink);font-weight:600;font-size:13px;vertical-align:top}
table.comp thead th:first-child{text-align:left;padding:16px 18px;color:var(--ink-3)}
table.comp thead img{display:block;margin:4px auto 8px;width:96px;height:32px;object-fit:contain}
table.comp tbody th{text-align:left;font-weight:400;color:var(--ink);padding:14px 18px;border-left:none}
table.comp tbody tr{border-top:1px solid var(--hairline)}
.recom{display:block;margin-top:4px;font-size:12px;font-weight:600;color:var(--accent);white-space:nowrap}
.nota{font-size:14px;line-height:1.55;color:var(--ink-3);margin:18px 0 0}
.grid-2{display:grid;grid-template-columns:1.4fr .8fr;gap:56px;align-items:start}
.lista{list-style:none;margin:0;padding:0;border-top:1px solid var(--hairline)}
.lista li{display:flex;gap:14px;align-items:flex-start;padding:16px 2px;border-bottom:1px solid var(--hairline);font-size:17px;line-height:1.45}
.lista li::before{content:"";flex:none;width:20px;height:20px;margin-top:2px;background:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23218166' stroke-width='2.4' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M5 12.5l4.5 4.5L19 7'/%3E%3C/svg%3E") center/20px no-repeat}
.card{background:#fff;border:1px solid var(--hairline);border-radius:18px;padding:24px}
.alt .card{border-color:transparent}
.card h3{font-size:17px;font-weight:600;letter-spacing:-.01em;margin:0 0 12px}
.card ul{margin:0;padding-left:18px;font-size:15px;line-height:1.55;color:var(--ink-2)}
.logos{display:flex;flex-wrap:wrap;gap:12px 18px;align-items:center}
.logos img{width:90px;height:30px;object-fit:contain}
.guia{display:flex;flex-direction:column;gap:6px;background:var(--parchment);border-radius:18px;padding:24px 26px;text-decoration:none;color:var(--ink);transition:transform .35s cubic-bezier(.2,.8,.2,1)}
.guia:hover{transform:scale(1.01)}
.guia strong{font-family:var(--font-display);font-size:21px;font-weight:600;letter-spacing:-.012em}
.guia span{color:var(--link)}
.faq details{border-bottom:1px solid var(--hairline)}
.faq h2+details,.faq details:first-of-type{border-top:1px solid var(--hairline)}
.faq summary{cursor:pointer;list-style:none;display:flex;justify-content:space-between;align-items:center;gap:20px;padding:22px 2px;font-family:var(--font-display);font-weight:600;font-size:19px;letter-spacing:-.01em}
.faq summary::-webkit-details-marker{display:none}
.faq summary::after{content:"";flex:none;width:14px;height:14px;background:linear-gradient(var(--ink-2),var(--ink-2)) center/14px 1.6px no-repeat,linear-gradient(var(--ink-2),var(--ink-2)) center/1.6px 14px no-repeat}
.faq details[open] summary::after{background:linear-gradient(var(--ink-2),var(--ink-2)) center/14px 1.6px no-repeat}
.faq details p,.faq details ul{font-size:17px;line-height:1.55;color:var(--ink-2);margin:0 0 22px;padding-right:34px}
.relacionados{display:grid;grid-template-columns:repeat(3,1fr);column-gap:32px;padding:0;margin:0;list-style:none}
.relacionados li{border-bottom:1px solid var(--hairline)}
.relacionados a{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:56px;padding:12px 2px;text-decoration:none;font-size:17px;color:var(--ink)}
.relacionados a::after{content:"";flex:none;width:7px;height:7px;border-top:1.6px solid var(--ink-3);border-right:1.6px solid var(--ink-3);transform:rotate(45deg)}
.relacionados a:hover{color:var(--link)}
.cta-final{background:var(--tile-dark);color:#fff;text-align:center}
.cta-final .wrap{max-width:780px;padding-top:92px;padding-bottom:92px}
.cta-final h2{color:#fff;margin-bottom:28px}
.cta-final p.sub{color:var(--on-dark-2);margin:0 auto 32px}
.legal-mini{font-size:12px;line-height:1.6;color:#aeb8ca;margin:36px auto 0;max-width:600px}
.cotizador-sec{background:var(--parchment)}
.calif-google{margin:12px 0 0;font-size:.95rem}.calif-google a{color:inherit;font-weight:600;text-decoration:none}.calif-google span{color:#f5a623}
.no-eps{margin:14px 0 0;padding:10px 14px;border-radius:12px;background:#fff4e5;color:#7a4b00;font-size:.92rem;max-width:640px}
.sello-sura{display:inline-flex;align-items:center;gap:12px;margin:30px 0 0;padding:6px 20px 6px 8px;border:1px solid var(--hairline);border-radius:980px;background:#fff;font-size:15px;color:var(--ink-2)}
.sello-sura img{width:111px;height:37px;display:block}
.sello-sura strong{color:var(--ink);font-weight:600}
.cotizador-sec .wrap>h2,.cotizador-sec .wrap>p.sub{text-align:center;margin-left:auto;margin-right:auto}
.cotizador-sec .wrap>p.sub{max-width:720px}
.legal-box{margin-top:24px;background:#fff;border-radius:18px;padding:16px 22px}
.legal-box summary{cursor:pointer;font-size:14px;font-weight:600;color:var(--ink-2)}
.legal-box[open] summary{margin-bottom:12px}
.legal-box p{font-size:12px;line-height:1.6;color:var(--ink-3);margin:0 0 10px}
.legal-box strong{color:var(--ink-2)}
.legal-box a{color:var(--link)}
.vh{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.prosa{max-width:760px}
.prosa h2{margin-top:60px}.prosa h3{font-size:21px;font-weight:600;letter-spacing:-.012em;margin:34px 0 8px}
.prosa p,.prosa li{font-size:17px;line-height:1.6}
.prosa ul,.prosa ol{padding-left:22px}.prosa li{margin-bottom:8px}
.prosa a{color:var(--link)}
table.dato{border-collapse:collapse;width:100%;font-size:15px}
table.dato th,table.dato td{padding:13px 14px;border-bottom:1px solid var(--hairline);text-align:left;vertical-align:top}
table.dato thead th{background:var(--parchment);color:var(--ink);font-weight:600;font-size:13px}
table.dato tbody th{font-weight:600}
table.dato.num td{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
table.dato .src{font-size:13px;color:var(--ink-3)}
table.dato a{color:var(--link)}
.na-txt{font-size:13px;color:#a3354a;font-weight:600;white-space:normal}
.iva{font-size:12px;font-weight:400;color:var(--ink-3)}
.nivel{font-size:12px;color:var(--ink-3)}
.fuente{font-size:14px !important;color:var(--ink-3) !important;border-top:1px solid var(--hairline);padding-top:20px;margin-top:44px}
.cluster{margin-top:52px}
.banda60{background:var(--tile-dark);color:#fff}
.banda60 .wrap{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:24px 48px;padding-top:60px;padding-bottom:60px}
.banda60 .wrap>div:first-child{flex:1 1 440px}
.banda60 h2{color:#fff;font-size:clamp(24px,2.8vw,32px);margin:0}
.banda60 p{color:var(--on-dark-2);font-size:17px;line-height:1.5;margin:0}
.banda60-ctas{display:flex;flex-direction:column;align-items:flex-start;gap:12px}
.banda60-link{color:var(--link-dark);text-decoration:none}
.banda60-link::after,.guia span::after{content:"";display:inline-block;width:6px;height:6px;border-top:1.5px solid currentColor;border-right:1.5px solid currentColor;transform:rotate(45deg);margin:0 0 1px 7px}
.banda60-link:hover{text-decoration:underline;text-underline-offset:3px}
.guias-hub{display:grid;grid-template-columns:repeat(3,1fr);gap:16px;list-style:none;padding:0;margin:0}
.guias-hub a{display:flex;flex-direction:column;height:100%;padding:24px;border-radius:18px;text-decoration:none;background:var(--parchment);color:var(--ink);transition:transform .35s cubic-bezier(.2,.8,.2,1)}
.guias-hub a:hover{transform:scale(1.015)}
.guias-hub strong{display:block;font-family:var(--font-display);font-size:19px;font-weight:600;letter-spacing:-.01em;margin-bottom:6px}
.guias-hub span{font-size:15px;color:var(--ink-2);line-height:1.45}
@media (max-width:1068px){.guias-hub{grid-template-columns:repeat(2,1fr)}}
@media (max-width:833px){
  .grid-2{grid-template-columns:1fr;gap:40px}
  .relacionados{grid-template-columns:1fr 1fr}
  section.block{padding:64px 0}
  .hero .wrap{padding-bottom:56px}
  .crumbs{margin-bottom:28px}
}
@media (max-width:560px){
  .guias-hub,.relacionados{grid-template-columns:1fr}
  section.block{padding:52px 0}
  .faq summary{font-size:17px}
}
`;

const header = (activo, alt) => `<header class="v-nav">
  <div class="v-nav-bar">
    <a class="v-nav-logo" href="/" aria-label="Vera Seguros, ir al inicio"><img src="/assets/logo-vera-wordmark.png" alt="Vera Seguros" width="153" height="96"></a>
    <nav class="v-nav-links" aria-label="Principal">
      <a href="/">Inicio</a>
      <a href="/Seguros.dc.html"${activo === 'seguros' ? ' aria-current="page"' : ''}>Seguros</a>
      <a href="/seguros/salud/"${activo === 'salud' ? ' aria-current="page"' : ''}>Salud</a>
      <div class="v-sub"><a href="/seguros/auto/"${activo === 'auto' ? ' aria-current="page"' : ''}>Autos y motos</a><div class="v-sub-m"><a href="/seguros/auto/">Autos y motos particulares</a><a href="/seguros/utilitarios-y-servicio-publico/">Camiones y vehículos utilitarios</a></div></div>
      <a href="/Companias.dc.html">Compañías</a>
      <a href="/Nosotros.dc.html">Nosotros</a>
      <a href="/mercados/"${activo === 'mercados' ? ' aria-current="page"' : ''}>Noticias</a>
    </nav>
    <a class="v-lang" href="${alt || '/en/'}" hreflang="en" lang="en" aria-label="English version">EN</a>
    <a class="v-btn btn-wa btn-wa-header" id="btn-wa-header" href="${WA('Hola Vera Seguros, quiero cotizar un seguro.')}" target="_blank" rel="noopener">${ICON_WA} Cotizar</a>
    <button class="v-nav-menu" type="button" aria-expanded="false" aria-controls="m-menu" aria-label="Abrir menú"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h16M4 16h16"/></svg></button>
  </div>
  <nav class="v-nav-panel" id="m-menu" aria-label="Menú">
    <a href="/">Inicio</a><a href="/Seguros.dc.html">Seguros</a><a href="/seguros/salud/">Seguros de salud</a><a href="/seguros/auto/">Autos y motos particulares</a><a href="/seguros/utilitarios-y-servicio-publico/">Camiones y vehículos utilitarios</a><a href="/Companias.dc.html">Compañías</a><a href="/Nosotros.dc.html">Nosotros</a><a href="/mercados/">Noticias y dólar hoy</a><a href="${alt || '/en/'}" hreflang="en" lang="en">English</a>
    <a class="v-btn btn-wa btn-wa-menu-movil" id="btn-wa-menu-movil" href="${WA('Hola Vera Seguros, quiero cotizar un seguro.')}" target="_blank" rel="noopener">${ICON_WA} Cotizar por WhatsApp</a>
  </nav>
</header>`;

const headerEn = (activo, alt) => `<header class="v-nav">
  <div class="v-nav-bar">
    <a class="v-nav-logo" href="/en/" aria-label="Vera Seguros, go to home"><img src="/assets/logo-vera-wordmark.png" alt="Vera Seguros" width="153" height="96"></a>
    <nav class="v-nav-links" aria-label="Main">
      <a href="/en/"${activo === 'inicio' ? ' aria-current="page"' : ''}>Home</a>
      <a href="/en/insurance/"${activo === 'seguros' ? ' aria-current="page"' : ''}>Insurance</a>
      <a href="/en/health-insurance/"${activo === 'salud' ? ' aria-current="page"' : ''}>Health</a>
      <a href="/en/insurance/car-insurance/"${activo === 'auto' ? ' aria-current="page"' : ''}>Cars and motorcycles</a>
      <a href="/en/insurers/"${activo === 'companias' ? ' aria-current="page"' : ''}>Insurers</a>
      <a href="/en/about/"${activo === 'nosotros' ? ' aria-current="page"' : ''}>About</a>
    </nav>
    <a class="v-lang" href="${alt || '/'}" hreflang="es" lang="es" aria-label="Ver en español">ES</a>
    <a class="v-btn btn-wa btn-wa-header" id="btn-wa-header" href="${WA('Hi Vera Seguros! (English, please) I would like an insurance quote.')}" target="_blank" rel="noopener">${ICON_WA} Get a quote</a>
    <button class="v-nav-menu" type="button" aria-expanded="false" aria-controls="m-menu" aria-label="Open menu"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h16M4 16h16"/></svg></button>
  </div>
  <nav class="v-nav-panel" id="m-menu" aria-label="Menu">
    <a href="/en/">Home</a><a href="/en/health-insurance/">Health insurance</a><a href="/en/insurance/">Insurance</a><a href="/en/insurers/">Insurers</a><a href="/en/about/">About</a><a href="${alt || '/'}" hreflang="es" lang="es">Español</a>
    <a class="v-btn btn-wa btn-wa-menu-movil" id="btn-wa-menu-movil" href="${WA('Hi Vera Seguros! (English, please) I would like an insurance quote.')}" target="_blank" rel="noopener">${ICON_WA} Get a quote on WhatsApp</a>
  </nav>
</header>`;

const footerEn = () => `<footer class="v-foot">
  <div class="v-foot-in">
    <div class="v-foot-cols">
      <div class="v-foot-brand">
        <img src="/assets/logo-vera-wordmark.png" alt="Vera Seguros" width="153" height="96" loading="lazy">
        <p>Over 20 years helping you quote, compare, buy and manage your insurance with leading insurers in Colombia.</p>
        <p class="v-foot-legal">Vera Seguros is an insurance agency (intermediary), not an insurer. Published information is for guidance only.</p>
      </div>
      <nav aria-labelledby="pie-nav">
        <h2 id="pie-nav">Navigation</h2>
        <div class="v-foot-links">
          <a href="/en/">Home</a><a href="/en/health-insurance/">Health insurance in Colombia</a><a href="/en/insurers/">Insurers</a><a href="/en/about/">About us</a><a href="/en/blog/">Blog</a><a href="/" hreflang="es" lang="es">Versión en español</a>
        </div>
      </nav>
      <div>
        <h2>Contact</h2>
        <div class="v-foot-links">
          <span><strong style="color:var(--ink);font-weight:600">Vera Asesores Ltda.</strong><br>NIT 901039892-0</span>
          <span>Edificio Platinum Superior<br>Cra 25 # 1A Sur 155, Office 1540<br>Medellín, Colombia</span>
          <a href="tel:+573156705627">+57 315 670 5627</a>
          <a href="mailto:Info@veraseguros.com">Info@veraseguros.com</a>
          <a href="/portal-clientes/">Client portal</a>
          <a href="${WA('Hi Vera Seguros! (English, please) I would like advice.')}" target="_blank" rel="noopener">WhatsApp: +57 315 670 5627</a>
        </div>
      </div>
    </div>
    <div class="v-foot-base">
      <span>© ${new Date().getFullYear()} Vera Seguros — Vera Asesores Ltda. All rights reserved.</span>
      <nav aria-label="Legal"><a href="/politica-tratamiento-datos.html">Privacy policy (Spanish)</a><a href="/politica-tratamiento-datos.html#r14" data-vera-cookies>Cookie settings</a></nav>
    </div>
  </div>
</footer>`;

const footer = () => `<footer class="v-foot">
  <div class="v-foot-in">
    <div class="v-foot-cols">
      <div class="v-foot-brand">
        <img src="/assets/logo-vera-wordmark.png" alt="Vera Seguros" width="153" height="96" loading="lazy">
        <p>Más de 20 años acompañándote en la cotización, comparación, contratación y gestión de tus seguros con compañías reconocidas en Colombia.</p>
        <div class="v-foot-social">
          <a href="https://www.facebook.com/Vera.seguros.Ltda" target="_blank" rel="noopener" aria-label="Facebook de Vera Seguros"><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M22 12a10 10 0 10-11.56 9.88v-6.99H7.9V12h2.54V9.8c0-2.5 1.49-3.89 3.78-3.89 1.09 0 2.24.2 2.24.2v2.46h-1.26c-1.24 0-1.63.77-1.63 1.56V12h2.78l-.44 2.89h-2.34v6.99A10 10 0 0022 12z"/></svg></a>
          <a href="https://www.instagram.com/vera.seguros" target="_blank" rel="noopener" aria-label="Instagram de Vera Seguros"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none"/></svg></a>
          <a href="https://www.linkedin.com/company/veraseguros/" target="_blank" rel="noopener" aria-label="LinkedIn de Vera Seguros"><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M4.98 3.5a2.5 2.5 0 11-.02 5 2.5 2.5 0 01.02-5zM3 9.75h4V21H3zM9.5 9.75h3.8v1.54h.05c.53-.95 1.83-1.95 3.77-1.95 4.03 0 4.78 2.5 4.78 5.76V21h-4v-5.23c0-1.25-.02-2.85-1.8-2.85-1.8 0-2.08 1.36-2.08 2.76V21H9.5z"/></svg></a>
        </div>
        <p class="v-foot-legal">Vera Seguros actúa como agencia / intermediario de seguros, no como aseguradora. La información publicada es orientativa.</p>
      </div>
      <nav aria-labelledby="pie-nav">
        <h2 id="pie-nav">Navegación</h2>
        <div class="v-foot-links">
          <a href="/">Inicio</a><a href="/Seguros.dc.html">Seguros</a><a href="/Companias.dc.html">Compañías</a><a href="/Nosotros.dc.html">Nosotros</a><a href="/blog/">Blog</a><a href="/mercados/dolar-hoy/">Dólar hoy</a><a href="/mercados/">Monedas y noticias</a>
          <a href="/seguros/salud/">Seguros de salud en Colombia</a><a href="/seguros/salud/sura/">Seguros de salud SURA</a><a href="/seguros/salud/medicina-prepagada/">Medicina prepagada</a><a href="/seguros/salud/comparativo-aseguradoras/">Comparativo de seguros de salud</a><a href="/blog/agencias-de-seguros-colombia/">Agencias de seguros en Colombia</a><a href="/seguros/salud/clausulados/">Clausulados de salud</a><a href="/seguro-de-salud-medellin.html">Salud en Medellín</a>
        </div>
      </nav>
      <div>
        <h2>Contacto</h2>
        <div class="v-foot-links">
          <span><strong style="color:var(--ink);font-weight:600">Vera Asesores Ltda.</strong><br>NIT 901039892-0</span>
          <span>Edificio Platinum Superior<br>Cra 25 # 1A Sur 155, Oficina 1540<br>Medellín, Colombia</span>
          <a href="tel:+573156705627">315 670 5627</a>
          <a href="mailto:Info@veraseguros.com">Info@veraseguros.com</a>
          <a href="/portal-clientes/">Portal de clientes</a>
          <a href="${WA('Hola Vera Seguros, quiero asesoría.')}" target="_blank" rel="noopener">WhatsApp: 315 670 5627</a>
        </div>
      </div>
    </div>
    <div class="v-foot-base">
      <span>© ${new Date().getFullYear()} Vera Seguros — Vera Asesores Ltda. Todos los derechos reservados.</span>
      <nav aria-label="Legal"><a href="/politica-tratamiento-datos.html">Política de privacidad</a><a href="/politica-tratamiento-datos.html">Tratamiento de datos</a><a href="/politica-tratamiento-datos.html#r14" data-vera-cookies>Configurar cookies</a></nav>
    </div>
  </div>
</footer>`;

// ---------- contenido exclusivo de salud (datos verificados en clausulados) ----------
const SALUD_FAQ = [
  ['¿Qué diferencia hay entre plan complementario, medicina prepagada y póliza de salud?',
    '<p>El <strong>plan complementario</strong> se contrata con tu propia EPS y agiliza la atención (cita directa con especialistas, habitación individual). La <strong>medicina prepagada</strong> es un contrato independiente con una red propia de clínicas y médicos. La <strong>póliza de salud</strong> es un seguro de una aseguradora vigilada por la Superintendencia Financiera, con sumas aseguradas y, según el plan, libre elección de clínica o cobertura internacional. Las tres requieren estar afiliado a una EPS.</p>'],
  ['¿Hasta qué edad puedo contratar un seguro de salud?',
    '<p>Depende de la compañía y del plan. Según sus clausulados y documentos oficiales vigentes:</p><ul><li>SURA Salud Global: menores de 63 años. SURA Salud Clásico: menores de 70 años.</li><li>Seguros Bolívar Salud Integral: sin haber cumplido 60 años. Salud a su Medida (planes L y M): sin límite de edad de ingreso.</li><li>Allianz (Gold Plus y Care): desde el nacimiento hasta los 69 años y 364 días.</li><li>AXA Colpatria (Fesalud y Original): hasta los 63 años.</li><li>MAPFRE (Excelencia, Preferencial y Vital): hasta los 59 años y 364 días.</li><li>Seguros Mundial: 360 y Esencial hasta los 59 años; Silver desde los 55 sin edad máxima (solo ambulatorio).</li></ul><p>En todos estos planes la permanencia es vitalicia: una vez adentro, no te retiran por edad.</p>'],
  ['¿Me cubren el parto si contrato el seguro estando embarazada?',
    '<p>Por regla general, no: los clausulados exigen que el embarazo inicie después del ingreso o fijan un período de carencia de maternidad. Las excepciones que encontramos son Allianz, con un anexo de maternidad en curso de costo adicional, y AXA Colpatria, con un anexo opcional sujeto a valoración del riesgo. Si estás planeando un embarazo, lo recomendable es afiliarte antes.</p>'],
  ['¿Cuánto cuesta un seguro de salud en Colombia en 2026?',
    // ponytail: cifras a mano (comparador a los 35 años, sep-2026); si cambian las tarifas del cotizador, actualizarlas aquí.
    '<p>El valor depende principalmente de la edad y del plan. Como referencia, para una persona de 35 años los planes completos van aproximadamente de $361.000 a $510.000 mensuales más IVA y los planes premium de $514.000 a $746.000 más IVA. Los planes livianos parten de unos $97.000 más IVA (Bolívar Salud a su Medida Plan M, tarifa única a cualquier edad) y el de SURA «Salud para Todos» de unos $142.000 más IVA. En el comparador de esta página ves el valor aproximado para tu edad exacta; el IVA de las pólizas de salud es del 5 %.</p>'],
  ['¿Cuánto cuesta la medicina prepagada?',
    '<p>Depende de la edad, el sexo y el programa. En el comparador de esta página ves los 7 programas de Coomeva Medicina Prepagada con su precio para tu edad, y en la <a href="/seguros/salud/medicina-prepagada/">guía de medicina prepagada</a> los tienes por edad, de hombre y de mujer.</p>'],
  ['¿Vera Seguros es una aseguradora?',
    '<p>No. Vera Asesores Ltda. (NIT 901.039.892-0) es una agencia intermediaria de seguros con atención en toda Colombia: comparamos las opciones de varias aseguradoras, te asesoramos y acompañamos todo el proceso, sin costo adicional para ti.</p>'],
];

// Bloque SURA: las palabras clave de Google Ads (plan complementario SURA, medicina prepagada SURA,
// póliza SURA) apuntan a esta página; mejora la relevancia de la página de destino (Quality Score).
const saludSura = () => {
  const { DATA, cotizar, fmt } = cargarCotizador(ROOT);
  const s = DATA.find((c) => c.id === 'sura');
  const card = (k, tipo, txt) => {
    const q = cotizar(s[k], 35, 'medellin', 'sura');
    return `<div class="card"><h3>${esc(s[k].plan)}</h3><p class="nivel">${tipo}</p><p><strong>${q.price != null ? fmt(q.price) + ' /mes + IVA' : esc(q.na)}</strong> <small>a los 35 años</small></p><p>${txt}</p></div>`;
  };
  return `
  <section class="block" aria-labelledby="h-sura"><div class="wrap">
    <h2 id="h-sura">Planes de salud SURA: pólizas y plan complementario, con precios</h2>
    <div class="grid-3">
      ${card('sup', 'Póliza de salud premium', 'Cobertura internacional y libre elección en la red SURA.')}
      ${card('cla', 'Póliza de salud completa', 'Hospitalización, especialistas y urgencias en Colombia.')}
      ${card('liv', 'Plan complementario (EPS SURA)', 'Mejora tu EPS SURA a menor precio.')}
    </div>
    <p class="fuente">Somos aliados oficiales de Seguros SURA. ¿Buscas medicina prepagada? En el comparador ves también Coomeva y las demás aseguradoras; cotiza sin costo por WhatsApp.</p>
  </div></section>`;
};

const banda60 = () => `
  <section class="banda60" aria-labelledby="h-60"><div class="wrap">
    <div>
      <h2 id="h-60">¿Buscas seguro de salud para una persona mayor de 60 años?</h2>
    </div>
    <div class="banda60-ctas">
      <a class="btn-wa boton-grande btn-wa-mayores" data-seguro="Salud 60+" href="${WA(MSG_60)}" target="_blank" rel="noopener">${ICON_WA} Seguro para mayores de 60</a>
      <a class="banda60-link" href="/seguros/salud/adultos-mayores/">Ver edades de ingreso por aseguradora</a>
    </div>
  </div></section>`;

// Resumen del comparativo en HTML (el comparador vive en un iframe que Google no lee como parte de esta página).
const saludResumen = () => {
  const { DATA, cotizar, fmt } = cargarCotizador(ROOT);
  const NIV = { sup: 'Premium', cla: 'Completo', liv: 'Liviano' };
  const RES = [[2, 'Hospitalización'], [0, 'Especialistas'], [4, 'Urgencias'], [6, 'Maternidad'], [7, 'Internacional']];
  const MK = { si: '✓', pa: '~', no: '✕' };
  const filas = DATA.flatMap((c) => ['sup', 'cla', 'liv'].filter((k) => c[k]).map((k) => {
    const t = c[k], q = cotizar(t, 35, 'medellin', c.id, 'F');
    const precio = q.price != null ? `${fmt(q.price)} <small class="iva">+ IVA</small>` : esc(q.na);
    return `<tr><th scope="row">${esc(c.nombre)} — ${esc(t.plan)}<br><span class="nivel">${c.prepagada ? 'Medicina prepagada' : 'Plan ' + NIV[k].toLowerCase()}</span></th><td>${precio}</td>${RES.map(([i, l]) => `<td title="${esc(l)}: ${esc(t.cob[i].t.replace(/<[^>]+>/g, ''))}">${MK[t.cob[i].m] || '·'}</td>`).join('')}</tr>`;
  })).join('');
  return `
  <section class="block" aria-labelledby="h-resumen"><div class="wrap">
    <h2 id="h-resumen">Pólizas de salud y medicina prepagada: precios y coberturas 2026</h2>
    <div class="tabla-wrap"><table class="dato num">
      <caption class="vh">Precio mensual de referencia a los 35 años (mujer) y coberturas de cada plan de salud</caption>
      <thead><tr><th scope="col">Aseguradora y plan</th><th scope="col">35 años</th>${RES.map(([, l]) => `<th scope="col">${l}</th>`).join('')}</tr></thead>
      <tbody>${filas}</tbody>
    </table></div>
    <p class="fuente">Referencia mensual antes de IVA (5 %). ✓ incluido · ~ con condiciones · ✕ no incluido. Tu precio exacto, en el comparador de arriba.</p>
  </div></section>`;
};

// Respuestas a las preguntas de Google (PAA) para "seguro de salud": precio al mes por edad, cuál es el mejor,
// preexistencias, cómo contratar y deducción en renta. Precios calculados con las tarifas del comparador.
const UVT_2026 = 52374; // Resolución DIAN 000238 del 15-dic-2025; actualizar cada año
const saludGuia = () => {
  const { DATA, cotizar, fmt } = cargarCotizador(ROOT);
  const seguros = DATA.filter((c) => !c.prepagada);
  const desde = (k, edad) => {
    const v = seguros.filter((c) => c[k]).map((c) => cotizar(c[k], edad, 'medellin', c.id, 'F').price).filter((x) => x != null);
    return v.length ? fmt(Math.min(...v)) : '—';
  };
  const filas = [25, 35, 45, 55, 65].map((e) => `<tr><th scope="row">${e} años</th><td>${desde('liv', e)}</td><td>${desde('cla', e)}</td><td>${desde('sup', e)}</td></tr>`).join('');
  const tope = (16 * UVT_2026).toLocaleString('es-CO');
  return `
  <section class="block alt" aria-labelledby="h-mes"><div class="wrap">
    <h2 id="h-mes">¿Cuánto cuesta un seguro de salud al mes?</h2>
    <p>El precio sube con la edad y con el nivel del plan. Este es el valor mensual más bajo que encontramos en cada nivel, entre las pólizas de salud del comparador:</p>
    <div class="tabla-wrap"><table class="dato num">
      <caption class="vh">Precio mensual desde, por edad y nivel de plan (mujer, antes de IVA)</caption>
      <thead><tr><th scope="col">Edad</th><th scope="col">Plan liviano desde</th><th scope="col">Plan completo desde</th><th scope="col">Plan premium desde</th></tr></thead>
      <tbody>${filas}</tbody>
    </table></div>
    <p class="fuente">Referencia mensual antes de IVA (5 %), mujer, tarifas 2026 (Seguros Bolívar: zona I) de cada aseguradora. No incluye medicina prepagada. Los planes liviano y completo más baratos son Bolívar Salud a su Medida: el Plan M tiene tarifa única a cualquier edad y el Plan L cambia solo por rangos amplios de edad. Más edades y planes en <a href="/seguros/salud/precios/">precios de seguros de salud por edad</a>.</p>

    <h2 style="margin-top:36px">¿Cuál es el mejor seguro de salud en Colombia?</h2>
    <p>No hay uno mejor para todos: el mejor es el que cubre lo que necesitas, en tu ciudad, a un precio que puedas sostener con los años. Mira <a href="/seguros/salud/comparativo-aseguradoras/">cuál es el mejor seguro de salud en Colombia según precio y edad</a>. Cuando comparamos para un cliente miramos cinco cosas:</p>
    <ol class="lista">
      <li><strong>Red de clínicas en tu ciudad</strong>: que incluya las clínicas y médicos donde de verdad te vas a atender.</li>
      <li><strong>Edad de ingreso y permanencia</strong>: cada plan tiene una edad máxima para entrar; revisa también cómo sube el precio después.</li>
      <li><strong>Preexistencias y carencias</strong>: qué no te cubren al inicio y cuánto tiempo debes esperar para maternidad o cirugías programadas.</li>
      <li><strong>Copagos o bonos</strong>: lo que pagas en cada consulta o examen, además de la cuota mensual.</li>
      <li><strong>Coberturas que pesan</strong>: hospitalización, urgencias, maternidad y, si viajas, cobertura internacional.</li>
    </ol>
    <p>Como guía: si eres joven y sano, un plan liviano o el complementario de tu EPS suele bastar. Si planeas familia, busca un plan completo con maternidad y afíliate antes del embarazo. Si quieres libre elección de clínica y cobertura en el exterior, mira los planes premium como SURA Salud Global o AXA Colpatria Fesalud Amparado. Si tienes más de 60 años, revisa la <a href="/seguros/salud/adultos-mayores/">guía para adultos mayores</a>.</p>

    <h2 style="margin-top:36px">Preexistencias: ¿me cubren una enfermedad que ya tengo?</h2>
    <p>Por lo general, las enfermedades que ya tenías antes de contratar se excluyen o quedan sujetas a la evaluación de la aseguradora. Al afiliarte llenas una declaración de salud: debes contar todo lo que sabes, porque ocultar o dar información inexacta puede anular la póliza o reducir lo que te pagan (artículo 1058 del Código de Comercio). Si tienes una condición médica, te ayudamos a encontrar el plan que la evalúa mejor antes de que firmes.</p>

    <h2 style="margin-top:36px">Cómo contratar un seguro de salud con Vera</h2>
    <ol class="lista">
      <li>Compara los planes para tu edad en el comparador de esta página.</li>
      <li>Un asesor te llama o te escribe por WhatsApp para confirmar el plan que te conviene.</li>
      <li>Llenas la solicitud y la declaración de salud de la aseguradora; te acompañamos en cada campo.</li>
      <li>La aseguradora evalúa tu solicitud y, según la edad o el plan, puede pedir exámenes.</li>
      <li>Pagas la primera cuota y la póliza queda vigente. La asesoría de Vera no tiene costo para ti.</li>
    </ol>

    <h2 style="margin-top:36px">¿El seguro de salud se descuenta en la declaración de renta?</h2>
    <p>Sí, si tienes ingresos laborales. Lo que pagas por seguro de salud o medicina prepagada se puede restar hasta 16 UVT al mes: $${tope} mensuales en 2026 (UVT de $${UVT_2026.toLocaleString('es-CO')}). Aplica también a la retención en la fuente sobre tu salario y entra en el límite general de deducciones. Fuente: artículo 387 del Estatuto Tributario y <a href="https://normograma.dian.gov.co/dian/compilacion/docs/oficio_dian_0359_2020.htm" target="_blank" rel="noopener">Oficio DIAN 359 de 2020</a>. Confírmalo con tu contador para tu caso.</p>
  </div></section>`;
};

const saludExtras = () => `
  <section class="block"><div class="wrap">
    <a class="guia" href="/seguros/salud/comparativo-aseguradoras/"><strong>Comparativo de seguros de salud en Colombia 2026</strong><span>Ver comparativo</span></a>
    <h2 style="margin-top:36px">Guías para decidir</h2>
    <ul class="guias-hub">
      <li><a href="/seguros/salud/sura/"><strong>Seguros de salud SURA: planes y precios</strong></a></li>
      <li><a href="/seguros/salud/medicina-prepagada/"><strong>Medicina prepagada: planes y precios</strong></a></li>
      <li><a href="/blog/mejor-medicina-prepagada-colombia/"><strong>La mejor medicina prepagada</strong></a></li>
      <li><a href="/seguros/salud/precios/"><strong>Precios 2026 por edad</strong></a></li>
      <li><a href="/seguros/salud/adultos-mayores/"><strong>Adultos mayores</strong></a></li>
      <li><a href="/seguros/salud/embarazo/"><strong>Embarazo y maternidad</strong></a></li>
      <li><a href="/seguros/salud/comparativo-aseguradoras/"><strong>Comparativo de seguros de salud</strong></a></li>
      <li><a href="/seguros/salud/clausulados/"><strong>Clausulados oficiales</strong></a></li>
    </ul>
  </div></section>`;

const autoGuias = () => `
  <section class="block"><div class="wrap">
    <h2>Guías</h2>
    <ul class="guias-hub">${GUIAS_AUTO.map((g) => `<li><a href="/seguros/auto/${g.slug}/"><strong>${esc(g.corto)}</strong></a></li>`).join('')}</ul>
    <p>¿Solo necesitas el seguro obligatorio? Puedes <a href="/comprar-soat/">comprar SOAT en línea</a> con tu placa y recibir la póliza al instante.</p>
  </div></section>`;

const saludCotizador = () => `
  <section class="cotizador-sec" id="cotizador" aria-labelledby="h-cotizador">
    <div class="wrap" style="padding-top:56px;padding-bottom:56px">
      <h2 id="h-cotizador">Comparativo de seguros de salud y medicina prepagada</h2>
      <iframe id="cotizadorFrame" loading="lazy" src="/cotizador-de-salud/?embed=1&amp;v=${VERSION_COTIZADOR}" title="Comparativo de seguros de salud y medicina prepagada" style="width:100%;height:1400px;border:0;display:block;background:transparent"></iframe>
      <details class="legal-box">
        <summary>Información legal</summary>
        <p><strong>Naturaleza de la información.</strong> Los valores mostrados son aproximados y de carácter meramente informativo e ilustrativo. Corresponden a tarifas de referencia recopiladas de tarifarios de las compañías aseguradoras y de tablas de intermediarios autorizados, cada una con la vigencia indicada. No constituyen una cotización en firme, oferta mercantil en los términos de los artículos 845 y siguientes del Código de Comercio, propuesta de seguro ni promesa de contratación, y no generan obligación ni vínculo contractual alguno para Vera Asesores Ltda.</p>
        <p><strong>Nuestra calidad.</strong> Vera Asesores Ltda., NIT 901.039.892-0, actúa exclusivamente como intermediario de seguros. Las tarifas, coberturas, exclusiones, deducibles, períodos de carencia y requisitos de asegurabilidad son fijados y modificados de forma autónoma por cada compañía aseguradora.</p>
        <p><strong>Coberturas y clausulado.</strong> Las coberturas descritas son un resumen general; su alcance se rige por el clausulado y las condiciones de cada póliza. La contratación está sujeta a la declaración veraz del estado del riesgo (artículo 1058 del Código de Comercio) y a la aceptación de la compañía.</p>
        <p><strong>Derechos del consumidor financiero.</strong> Conforme a la Ley 1328 de 2009, tienes derecho a recibir información cierta, suficiente y oportuna de la aseguradora antes de contratar. Las aseguradoras están vigiladas por la Superintendencia Financiera de Colombia.</p>
        <p style="margin:0"><strong>Tratamiento de datos personales.</strong> Los datos que suministres se tratan conforme a la Ley 1581 de 2012 y el Decreto 1377 de 2013. Puedes conocer, actualizar, rectificar, suprimir tus datos o revocar la autorización escribiendo a <a href="mailto:info@veraseguros.com">info@veraseguros.com</a>. Consulta la <a href="/politica-tratamiento-datos.html">Política de Tratamiento de Datos Personales</a>.</p>
      </details>
    </div>
  </section>`;

// Encender cuando Twilio apruebe el perfil (sin SMS no se puede cotizar).
const AUTOS_ACTIVO = true;
// Portal de clientes de la agencia en Agentemotor (SOAT incrustado en /comprar-soat/). Vacío = WhatsApp.
const SOAT_PORTAL = 'https://veraasesores.co.agentemotor.com';
// Carga el formulario de SOAT de Agentemotor en un iframe. return_url vuelve a esta página con ?soat=1#soat (confirmación de pago).
const SOAT_CARGA = `function veraSoat(f){var P=${JSON.stringify(SOAT_PORTAL)},q=new URLSearchParams(location.search),r=new URL(location.href);r.searchParams.set('soat','1');r.hash='soat';q.delete('soat');q.set('return_url',r.toString());f.src=P+'/portalclientes/formulario/soat/embed/?'+q.toString();f.style.height=(innerWidth<600?1500:1000)+'px';addEventListener('message',function(e){if(e.origin!==new URL(P).origin)return;var d=e.data;if(typeof d==='string')try{d=JSON.parse(d)}catch(x){return}d=d||{};var h=+(d.height||(d.data&&d.data.height)||d.alto);if(/RESIZE/i.test(d.type||'')&&h)f.style.height=Math.min(Math.max(h,500),6000)+'px';});}`;
const TABS_VEH_JS = SOAT_PORTAL ? `<script>${SOAT_CARGA}(function(){var t={seguro:document.getElementById('tab-seguro'),soat:document.getElementById('tab-soat')};function abrir(k){for(var n in t){t[n].setAttribute('aria-selected',n===k);document.getElementById('panel-'+n).hidden=n!==k;}var f=document.getElementById('soatFrame');if(k==='soat'&&!f.src)veraSoat(f);}if(t.soat){t.seguro.onclick=function(){abrir('seguro')};t.soat.onclick=function(){abrir('soat')};if(/[?&]soat=1/.test(location.search)||location.hash==='#soat'){abrir('soat');document.getElementById('cotizador').scrollIntoView();}}var q=new URLSearchParams(location.search),cf=document.getElementById('cotizadorFrame'),n=0;if(cf){['ver','p','c'].forEach(function(k){var v=q.get(k);if(v&&/^[\\w-]+\\.\\w+$/.test(v)){cf.src+='&'+k+'='+encodeURIComponent(v);n++;}});if(/^\\w{1,20}$/.test(q.get('exp')||''))cf.src+='&exp='+q.get('exp');if(/^(1|todas)$/.test(q.get('pdf')||''))cf.src+='&pdf='+q.get('pdf');if(/^\\w{1,20}$/.test(q.get('det')||''))cf.src+='&det='+q.get('det');}if(cf&&/^(taxi|carga|trabajo|pasajeros)$/.test(q.get('veh')||''))cf.src+='&veh='+q.get('veh');var z=new URLSearchParams(location.search);['ver','p','c','exp','pdf','det','soat','veh'].forEach(function(k){z.delete(k)});if(String(z))[].forEach.call(document.querySelectorAll('.veh-otro a,.lado a'),function(a){var u=new URL(a.href);z.forEach(function(v,k){u.searchParams.set(k,v)});a.href=u});if(n){cf.loading='eager';document.getElementById('cotizador').scrollIntoView();}})();</script>` : '';
// El botón flotante de WhatsApp se oculta mientras el cotizador ocupa la franja inferior de la pantalla (tapaba "Ver precios" y "Quiero esta").
const WA_OCULTO_JS = `<style>#btn-wa-flotante.wa-oculto{opacity:0;visibility:hidden;pointer-events:none}</style><script>(function(){var b=document.getElementById('btn-wa-flotante'),v=new Set();if(!b||!window.IntersectionObserver)return;var o=new IntersectionObserver(function(es){es.forEach(function(e){v[e.isIntersecting?'add':'delete'](e.target)});b.classList.toggle('wa-oculto',v.size>0)},{rootMargin:'-88% 0px 0px 0px'});['panel-seguro','panel-soat'].forEach(function(i){var p=document.getElementById(i);if(p)o.observe(p)})})();</script>`;
const VERSION_AUTOS = crypto.createHash('sha1').update(fs.readFileSync(path.join(ROOT, 'cotizador-de-autos/index.html'))).digest('hex').slice(0, 8);
const autoValor = () => `
  <section class="block" aria-labelledby="h-acomp"><div class="wrap">
    <h2 id="h-acomp">Expide tu seguro online. Te acompañamos siempre.</h2>
    <div class="grid-3">
      <div class="card"><h3>¿Tienes un siniestro?</h3><p>Te acompañamos en todo el proceso.</p></div>
      <div class="card"><h3>¿Tienes una pregunta?</h3><p>Te acompañamos. Respondemos por WhatsApp.</p></div>
      <div class="card"><h3>Asistencia personalizada</h3><p>Un asesor de Vera conoce tu caso.</p></div>
      <div class="card"><h3>Expedición digital rápida</h3><p>Cotiza con tu placa y expide en minutos.</p></div>
      <div class="card"><h3>Los mejores precios del mercado</h3><p>Comparamos varias aseguradoras para ti.</p></div>
    </div>
  </div></section>`;

// Autos: el cotizador es lo primero de la página (placa → datos → comparar). Al ver ofertas ocupa todo el ancho (clase abierto).
const AUTO_CSS = `<style>
.cot{background:var(--tile-dark);color:#fff}.cot .wrap{padding-top:40px;padding-bottom:28px}
.cot-g{display:grid;grid-template-columns:minmax(0,1fr) 548px;grid-template-areas:"t t" "c q";gap:0 28px;align-items:stretch}
.cot-t{grid-area:t}.cot-q{grid-area:q;display:flex;flex-direction:column}.cot-q>[role=tabpanel]:not([hidden]){margin:auto 0}.cot-c{grid-area:c;align-self:start}
.cot h1{font-size:clamp(28px,4.2vw,46px);font-weight:600;line-height:1.06;letter-spacing:-.026em;margin:0 0 10px}
.cot-l{font-size:clamp(17px,1.6vw,20px);line-height:1.4;color:var(--on-dark-2);margin:0 0 24px}
.cot-q{background:#fff;color:var(--ink);border-radius:24px;padding:16px 18px 12px;box-shadow:0 30px 60px -30px rgba(0,0,0,.55)}
.veh-tabs{display:flex;gap:4px;margin:0 0 14px;background:#e8e8ed;border-radius:980px;padding:4px}.veh-tabs button{flex:1;min-height:44px;border:0;border-radius:980px;background:transparent;font:600 16px/1.2 var(--font);color:var(--ink-2);cursor:pointer;transition:background .2s ease,color .2s ease}.veh-otro{text-align:center;font-size:14.5px;color:var(--ink-2);margin:4px 0 8px}.veh-otro a{display:inline-flex;align-items:center;min-height:44px;font-weight:600;color:var(--link)}.cot.abierto .veh-otro{display:none}.lado{list-style:none;margin:12px 0 0;padding:0}.lado a{display:flex;justify-content:space-between;gap:12px;align-items:center;min-height:56px;padding:8px 0;border-top:1px solid var(--hairline);color:var(--ink);text-decoration:none;font-weight:600}.lado small{display:block;font-weight:400;color:var(--ink-3);font-size:13.5px}.lado span:last-child{color:var(--link)}.veh-tabs button[aria-selected=true]{background:#fff;color:var(--ink);box-shadow:0 1px 4px rgba(0,0,0,.1)}
.cot-q iframe{scroll-margin-top:76px;width:100%;border:0;display:block;background:transparent}#cotizadorFrame{height:370px}
.cot-a{display:flex;justify-content:center;margin:0}.cot-a a{display:inline-flex;align-items:center;gap:8px;min-height:44px;font-size:15px;font-weight:600;color:var(--link);text-decoration:none}.cot-a svg{width:18px;height:18px;fill:#1fa855}
.cot-c{background:#fff;color:var(--ink);border-radius:24px;padding:20px 22px 16px}.cot-c h2{font-size:24px;margin:0 0 2px}.cmp-s{font-size:16px;color:var(--ink-2);margin:0 0 10px}
.cmp{width:100%;border-collapse:collapse}.cmp caption{text-align:left;font-size:14px;color:var(--ink-3);padding-bottom:8px}.cmp th{width:92px;padding:5px 12px 5px 0;text-align:left}.cmp img{width:76px;height:28px;object-fit:contain;object-position:left;display:block}.cmp td{padding:5px 0;display:flex;align-items:center;gap:12px;min-height:38px}.cmp tr+tr th,.cmp tr+tr td{border-top:1px solid var(--hairline)}
.cmp-b{flex:1;height:10px;border-radius:9px;background:var(--parchment);overflow:hidden}.cmp-b i{display:block;height:100%;border-radius:9px;background:#b9c3d6}.cmp .min .cmp-b i{background:var(--accent)}.cmp b{font-size:15.5px;font-variant-numeric:tabular-nums;min-width:88px;text-align:right}.cmp .min b{color:var(--accent)}
.cmp-f{font-size:12.5px;line-height:1.45;color:var(--ink-3);margin:10px 0 0}.cot .crumbs{margin:22px 0 0;color:var(--on-dark-2)}.cot .crumbs a{color:inherit}
.cot .legal-box{margin-top:18px;background:rgba(255,255,255,.08)}.cot .legal-box summary,.cot .legal-box p,.cot .legal-box strong,.cot .legal-box a{color:var(--on-dark-2)}
.h-val{font-size:21px;margin:34px 0 12px}.niv3 .card p{margin:0 0 10px;color:var(--ink-2)}.niv3 .card b{display:block;font-size:24px;letter-spacing:-.02em;font-variant-numeric:tabular-nums}.niv3 .card small{color:var(--ink-3)}
.cot.abierto{background:var(--parchment);color:var(--ink)}.cot.abierto .cot-g{display:block}.cot.abierto .cot-c,.cot.abierto .cot-l,.cot.abierto .veh-tabs,.cot.abierto h1{display:none}.cot.abierto .cot-q{background:none;box-shadow:none;padding:0}.cot.abierto .crumbs,.cot.abierto .legal-box summary,.cot.abierto .legal-box p,.cot.abierto .legal-box strong{color:var(--ink-3)}.cot.abierto .legal-box{background:#fff}
@media (max-width:1060px){.cot .wrap{padding-top:22px}.cot-g{display:flex;flex-direction:column;align-items:stretch;gap:0}.cot-l{margin-bottom:16px}.cot-q,.cot-c{order:initial}.cot-c{margin-top:18px}.cot-q,.cot-c,.cot-t{width:100%;max-width:640px;margin-left:auto;margin-right:auto}}
@media (max-width:600px){.niv3{gap:8px!important}.niv3 .card{display:grid;grid-template-columns:1fr auto;gap:0 12px;align-items:center;padding:12px 16px}.niv3 .card h3,.niv3 .card p{margin:0;grid-column:1}.niv3 .card b{grid-column:2;grid-row:1;font-size:20px}.niv3 .card small{grid-column:2;grid-row:2;text-align:right}.cot .wrap{padding:18px 14px 22px}.cot-t{padding:0 4px}.cot-q{padding:12px 12px 8px;border-radius:20px}.cot-c{padding:16px}.cot.abierto .wrap{padding-left:8px;padding-right:8px}}
</style>`;
const AUTO_VISTA_JS = `<script>(function(){var s=document.getElementById('cotizador');function abre(){s.classList.add('abierto')}if(/[?&]ver=/.test(location.search))abre();addEventListener('message',function(e){if(e.origin===location.origin&&e.data&&e.data.veraCotizador==='vista'&&e.data.vista==='res')abre()})})();</script>
<script src="/ayuda-vera.js?v=1" defer></script>`; // + la ayuda en línea (chat), solo en las páginas del cotizador de autos
// Dos páginas, un cotizador cada una: particulares (con SOAT) y camiones y utilitarios. El enlace a la otra conserva la pauta (gclid, utm).
const RUTA_TRABAJO = '/seguros/utilitarios-y-servicio-publico/';
const tabsVeh = (trabajo) => trabajo ? '' : `<div class="veh-tabs" role="tablist" aria-label="Qué quieres cotizar">
          <button type="button" role="tab" id="tab-seguro" aria-selected="true" aria-controls="panel-seguro">Todo riesgo</button>
          <button type="button" role="tab" id="tab-soat" aria-selected="false" aria-controls="panel-soat">SOAT</button>
        </div>`;
const otroVeh = (trabajo) => trabajo ? '<p class="veh-otro">¿Carro o moto particular? <a href="/seguros/auto/">Cotízalo aquí</a></p>' : `<p class="veh-otro">¿Camión, taxi o utilitario? <a href="${RUTA_TRABAJO}">Cotízalo aquí</a></p>`;
const autoCotizador = (wa, nombre, trabajo = null) => `${AUTO_CSS}
  <section class="cot" id="cotizador" aria-labelledby="h-cotizador"><div class="wrap">
    <div class="cot-g">
      <div class="cot-t">
        <h1 id="h-cotizador">${trabajo ? trabajo.h1 : 'Compara tu seguro de autos en Colombia'}</h1>
        <p class="cot-l">${trabajo ? trabajo.lead : 'Todo riesgo para carro y moto. Escribe tu placa y compara 10 aseguradoras.'}</p>
      </div>
      <div class="cot-q">
        ${tabsVeh(trabajo)}
        <div id="panel-seguro" ${trabajo ? '' : 'role="tabpanel" aria-labelledby="tab-seguro"'}>
          <iframe id="cotizadorFrame" src="/cotizador-de-autos/?v=${VERSION_AUTOS}${trabajo ? '&tipo=trabajo' : ''}" title="${trabajo ? 'Cotizador de seguro todo riesgo para taxi, camión y vehículo de trabajo' : 'Comparador de seguro todo riesgo para carro y moto'}"></iframe>
        </div>
        ${trabajo ? '' : `<div id="panel-soat" role="tabpanel" aria-labelledby="tab-soat" hidden>
          <iframe id="soatFrame" title="Compra de SOAT" style="height:1000px" allow="payment"></iframe>
        </div>`}
        ${otroVeh(trabajo)}
        <p class="cot-a"><a class="btn-wa-producto" data-seguro="Auto" href="${wa}" target="_blank" rel="noopener">${ICON_WA} Prefiero WhatsApp</a></p>
      </div>
      <section class="cot-c" aria-labelledby="h-precios">
      ${trabajo ? trabajo.lado : comparadorAutosHTML()}
      </section>
    </div>
    <details class="legal-box">
      <summary>Información legal</summary>
      <p><strong>Naturaleza de la información.</strong> Los precios los entregan las aseguradoras para los datos que ingresas y están sujetos a inspección, verificación y aceptación de la compañía. No constituyen una póliza expedida.</p>
      <p><strong>Nuestra calidad.</strong> Vera Asesores Ltda., NIT 901.039.892-0, actúa exclusivamente como intermediario de seguros. La cotización se procesa con la plataforma Agentemotor.</p>
      <p style="margin:0"><strong>Tratamiento de datos personales.</strong> Ley 1581 de 2012 y Decreto 1377 de 2013. Escribe a <a href="mailto:info@veraseguros.com">info@veraseguros.com</a> para conocer, actualizar o suprimir tus datos. Consulta la <a href="/politica-tratamiento-datos.html">Política de Tratamiento de Datos Personales</a>.</p>
    </details>
    <nav aria-label="Ruta de navegación"><ol class="crumbs"><li><a href="/">Inicio</a></li><li><a href="/Seguros.dc.html">Seguros</a></li><li aria-current="page">${esc(nombre)}</li></ol></nav>
  </div></section>`;

// El mismo cotizador de autos, en inglés (/en/insurance/car-insurance/): mismo marcado y clases; el iframe con ?lang=en.
const autoCotizadorEn = () => autoCotizador(WA('Hi Vera Seguros! (English, please) I would like a car insurance quote.'), 'Car insurance')
  .replace(comparadorAutosHTML(), comparadorAutosHTMLEn())
  .replace(`/cotizador-de-autos/?v=${VERSION_AUTOS}`, `/cotizador-de-autos/?v=${VERSION_AUTOS}&lang=en`)
  .replace('Compara tu seguro de autos en Colombia', 'Compare your car insurance in Colombia')
  .replace('Todo riesgo para carro y moto. Escribe tu placa y compara 10 aseguradoras.', 'All-risk insurance for cars and motorcycles. Enter your plate and compare 10 insurers.')
  .replace('aria-label="Qué quieres cotizar"', 'aria-label="What do you want to quote"')
  .replace('>Todo riesgo</button>', '>All-risk</button>')
  .replace(/<p class="veh-otro">.*?<\/p>/, `<p class="veh-otro">Truck, taxi or work vehicle? <a href="${RUTA_TRABAJO}">Quote it here (in Spanish)</a></p>`)
  .replace('title="Comparador de seguro todo riesgo para carro y moto"', 'title="All-risk car and motorcycle insurance comparison"')
  .replace('title="Compra de SOAT"', 'title="Buy SOAT (in Spanish)"')
  .replace(' Prefiero WhatsApp</a>', ' I prefer WhatsApp</a>')
  .replace('</a></p>\n      </div>\n      <section class="cot-c"', '</a></p>\n        <p class="cmp-f" style="text-align:center;margin:4px 0 0">Coverage details are shown as each insurer provides them, some in Spanish. An advisor explains them in English.</p>\n      </div>\n      <section class="cot-c"')
  .replace(/<details class="legal-box">[\s\S]*?<\/details>/, `<details class="legal-box">
      <summary>Legal information</summary>
      <p><strong>Nature of the information.</strong> Prices are provided by the insurers for the details you enter and are subject to the insurer’s inspection, verification and acceptance. They are not an issued policy.</p>
      <p><strong>Our role.</strong> Vera Asesores Ltda., NIT 901.039.892-0, acts solely as an insurance intermediary. Quotes are processed with the Agentemotor platform.</p>
      <p style="margin:0"><strong>Personal data.</strong> Law 1581 of 2012 and Decree 1377 of 2013. Write to <a href="mailto:info@veraseguros.com">info@veraseguros.com</a> to access, update or delete your data. See the <a href="/politica-tratamiento-datos.html">data processing policy</a> (in Spanish).</p>
    </details>`)
  .replace(/<nav aria-label="Ruta de navegación">[\s\S]*?<\/nav>/, '<nav aria-label="Breadcrumb"><ol class="crumbs"><li><a href="/en/">Home</a></li><li><a href="/en/insurance/">Insurance</a></li><li aria-current="page">Car insurance</li></ol></nav>');
const AUTO_JS = () => IFRAME_JS.replace('Math.max(d.alto,500)', 'Math.max(d.alto,300)') + TABS_VEH_JS + WA_OCULTO_JS + AUTO_VISTA_JS;

// Preguntas frecuentes plegadas (se indexan sin llenar la página de texto) + marcado FAQPage.
const faqSec = (pares, titulo) => `
  <section class="block faq" aria-labelledby="h-faq"><div class="wrap" style="max-width:860px">
    <h2 id="h-faq">${esc(titulo)}</h2>
    ${pares.map(([q, a]) => `<details><summary>${esc(q)}</summary>${a}</details>`).join('\n    ')}
  </div></section>`;

const IFRAME_JS = `<script>(function(){var t=new URLSearchParams(location.search).get('tipo'),f=document.getElementById('cotizadorFrame');if(t&&f&&/^(todos|seguros|prepagada)$/.test(t))f.src=f.src+'&tipo='+t;})();window.addEventListener('message',function(ev){if(ev.origin!==location.origin)return;var d=ev.data;if(!d)return;if(typeof d.veraPdf==='string'&&/^<!doctype html>/i.test(d.veraPdf)){document.open();document.write(d.veraPdf);document.close();return}if(d.veraCotizador==='alto'&&typeof d.alto==='number'){var f=document.getElementById('cotizadorFrame');if(f)f.style.height=Math.min(Math.max(d.alto,500),8000)+'px';}else if(d.veraCotizador==='lead'){window.dataLayer=window.dataLayer||[];window.dataLayer.push({event:'cotizador_lead',aseguradora:String(d.aseguradora||'').slice(0,60),plan:String(d.plan||'').slice(0,80),nivel:String(d.nivel||''),edad:+d.edad||null});}else if(d.veraCotizador==='autos_form'){window.dataLayer=window.dataLayer||[];window.dataLayer.push({event:'autos_formulario',modo:String(d.modo||'').slice(0,10)});}else if(d.veraCotizador==='paso'&&/^\\w{1,30}$/.test(d.paso)){window.dataLayer=window.dataLayer||[];window.dataLayer.push({event:'autos_'+d.paso,aseguradora:String(d.aseguradora||'').slice(0,60),plan:String(d.plan||'').slice(0,80),motivo:String(d.motivo||'').slice(0,30),ofertas:+d.ofertas||null,user_data:d.paso==='cotizacion'&&d.correo&&window.VeraCookies&&VeraCookies.get().marketing?{email:String(d.correo).trim().toLowerCase(),phone_number:String(d.cel||'')}:undefined});}else if(d.veraCotizador==='expedir'){window.dataLayer=window.dataLayer||[];window.dataLayer.push({event:'autos_expedir',aseguradora:String(d.aseguradora||'').slice(0,60),plan:String(d.plan||'').slice(0,80),valor:+d.valor||null});}});</script>`;
const MENU_JS = `<script>(function(){var b=document.querySelector('.v-nav-menu'),m=document.getElementById('m-menu');if(!b||!m)return;b.addEventListener('click',function(){var o=m.classList.toggle('open');b.setAttribute('aria-expanded',o);var en=/^en/.test(document.documentElement.lang);b.setAttribute('aria-label',o?(en?'Close menu':'Cerrar menú'):(en?'Open menu':'Abrir menú'));});})();</script>`;

// ---------- armazón común de página ----------
function shell({ title, description, canonical, ld, body, extraJs = '', ogType = 'website', lang = 'es', alt = null, activo = null }) {
  const en = lang === 'en';
  // hreflang: cada página enlaza su par en el otro idioma (x-default = español)
  const esUrl = en ? (alt ? SITE + alt : null) : canonical, enUrl = en ? canonical : (alt ? SITE + alt : null);
  const hreflang = esUrl && enUrl ? `<link rel="alternate" hreflang="es-CO" href="${esUrl}">\n<link rel="alternate" hreflang="en" href="${enUrl}">\n<link rel="alternate" hreflang="x-default" href="${esUrl}">\n` : '';
  return `<!DOCTYPE html>
<html lang="${en ? 'en' : 'es-CO'}">
<head>
<meta charset="utf-8">
<script>if(location.protocol==='http:'&&/(^|\\.)veraseguros\\.com$/.test(location.hostname))location.replace('https://'+location.host+location.pathname+location.search+location.hash);</script>
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<meta name="robots" content="index, follow, max-image-preview:large">
<link rel="canonical" href="${canonical}">
${hreflang}<link rel="icon" type="image/jpeg" href="/assets/favicon-vera.jpg">
<meta name="theme-color" content="#203152">
<meta name="geo.region" content="CO"><meta name="geo.placename" content="Colombia">
<meta property="og:type" content="${ogType}"><meta property="og:site_name" content="Vera Seguros"><meta property="og:locale" content="${en ? 'en_US' : 'es_CO'}">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${canonical}"><meta property="og:image" content="${SITE}/assets/logo-vera.jpg">
<meta name="twitter:card" content="summary">
${ld ? `<script type="application/ld+json">${JSON.stringify(ld)}</script>` : ''}
<script src="/cookies.js"></script>
${GTM}
<link rel="stylesheet" href="/diseno.css">
<link rel="stylesheet" href="/a11y.css">
<style>${CSS}</style>
</head>
<body>
<noscript><iframe src="https://www.googletagmanager.com/ns.html?id=GTM-TV8VZGC" height="0" width="0" style="display:none;visibility:hidden"></iframe></noscript>
<a class="skip-link" href="#contenido">${en ? 'Skip to content' : 'Saltar al contenido'}</a>
${en ? headerEn(activo, alt) : header(canonical.includes('/mercados/') ? 'mercados' : canonical.includes('/blog/') ? 'blog' : canonical.includes('/seguros/salud/') ? 'salud' : /\/seguros\/(auto|utilitarios-y-servicio-publico)\//.test(canonical) ? 'auto' : 'seguros', alt)}
<main id="contenido" tabindex="-1">${body}</main>
${en ? footerEn() : footer()}
<a class="v-float btn-wa btn-wa-flotante" id="btn-wa-flotante" href="${WA(en ? 'Hi Vera Seguros! (English, please) I would like an insurance quote.' : 'Hola Vera Seguros, quiero cotizar un seguro.')}" target="_blank" rel="noopener" aria-label="${en ? 'Message us on WhatsApp' : 'Escríbenos por WhatsApp'}">${ICON_WA}</a>
${MENU_JS}
${extraJs}
</body>
</html>
`;
}

// ---------- página de producto ----------
function pagina(p) {
  const nombre = NOMBRE[p.slug] || 'Seguro de ' + p.t;
  const url = `${SITE}/seguros/${p.slug}/`;
  const comp = p.comparativo;
  const hermanos = PRODUCTOS.filter((x) => x.cat === p.cat && x.slug !== p.slug && x.slug !== MOTO_EN_AUTO).slice(0, 6);
  const wa = WA(`Hola Vera Seguros, quiero cotizar: ${nombre}.`);
  const esSalud = p.slug === 'salud';
  // El SOAT solo se vende en la página (Felipe, 30-dic-2026): su página no ofrece cotizarlo por WhatsApp.
  const soatEnLinea = p.slug === 'soat' && !!SOAT_PORTAL;
  const seo = SEO[p.slug] || {};
  const faq = esSalud ? SALUD_FAQ : (seo.faq || []).map((f) => [f.q, `<p>${esc(f.a)}</p>`]);

  const ld = [
    { '@context': 'https://schema.org', '@type': 'Service', '@id': url + '#servicio', name: `${nombre} en Colombia`,
      serviceType: nombre, description: seo.intro || p.intro, url, areaServed: { '@type': 'Country', name: 'Colombia' },
      provider: ORG,
      ...(comp ? { brand: comp.companias.map((c) => ({ '@type': 'Brand', name: c.name })) } : {}) },
    { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Inicio', item: SITE + '/' },
      { '@type': 'ListItem', position: 2, name: 'Seguros', item: `${SITE}/Seguros.dc.html` },
      { '@type': 'ListItem', position: 3, name: nombre, item: url } ] },
  ];
  if (AUTOS_ACTIVO && p.slug === 'auto') ld.push({ '@context': 'https://schema.org', '@type': 'WebApplication', name: 'Comparador de seguros de autos de Vera Seguros', url: url + '#cotizador', applicationCategory: 'FinanceApplication', operatingSystem: 'Web', inLanguage: 'es-CO', description: 'Compara con la placa el precio y las coberturas del seguro todo riesgo de carro y moto en varias aseguradoras de Colombia.', offers: { '@type': 'Offer', price: '0', priceCurrency: 'COP' }, provider: ORG });
  if (faq.length) ld.push({ '@context': 'https://schema.org', '@type': 'FAQPage',
    mainEntity: faq.map(([q, a]) => ({ '@type': 'Question', name: q,
      acceptedAnswer: { '@type': 'Answer', text: a.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() } })) });

  const tabla = comp ? `
  <section class="block" aria-labelledby="h-comp"><div class="wrap">
    <h2 id="h-comp">Comparativo de compañías: ${esc(nombre.toLowerCase())}</h2>
    <p class="leyenda"><span><span class="mk S" aria-hidden="true">✓</span>Incluida en el plan base</span><span><span class="mk P" aria-hidden="true">–</span>Opcional o parcial</span><span><span class="mk N" aria-hidden="true">✕</span>No disponible</span></p>
    <div class="tabla-wrap"><table class="comp">
      <caption class="vh">Coberturas de ${esc(nombre)} por aseguradora</caption>
      <thead><tr><th scope="col">Cobertura</th>${comp.companias.map((c) => `<th scope="col"><img src="/${c.logo}" alt="" loading="lazy" width="80" height="28">${esc(c.name)}${c.recom ? '<br><span class="recom">★ Recomendada</span>' : ''}</th>`).join('')}</tr></thead>
      <tbody>${comp.rows.map((r) => `<tr><th scope="row">${esc(r.label)}</th>${r.cells.map((c) => `<td><span class="mk ${c.status}" role="img" aria-label="${c.status === 'S' ? 'Incluida' : c.status === 'P' ? 'Opcional o parcial' : 'No disponible'}">${c.glyph}</span></td>`).join('')}</tr>`).join('')}</tbody>
    </table></div>
    <p class="nota">Orientativo: las coberturas se rigen por el clausulado de cada póliza.</p>
  </div></section>` : '';

  const esAuto = AUTOS_ACTIVO && p.slug === 'auto';
  const heroGen = `  <section class="hero"><div class="wrap">
    <nav aria-label="Ruta de navegación"><ol class="crumbs"><li><a href="/">Inicio</a></li><li><a href="/Seguros.dc.html">Seguros</a></li><li aria-current="page">${esc(nombre)}</li></ol></nav>
    <h1>${esc(seo.h1 || (esSalud ? 'Seguros de salud en Colombia: compara planes y precios' : nombre))}</h1>
    <p class="lead">${esc(seo.intro || (esSalud ? 'Compara SURA, Seguros Bolívar, Allianz, AXA Colpatria, MAPFRE y Seguros Mundial, con precios por edad y asesoría gratis.' : p.intro))}</p>
    <div class="ctas">
      ${p.slug === 'soat' && SOAT_PORTAL ? '<a class="btn-wa boton-grande" href="/seguros/auto/?soat=1#soat">Comprar SOAT en línea</a>' : ''}
      ${soatEnLinea ? '' : `<a class="btn-wa boton-grande btn-wa-producto" data-seguro="${esc(p.t)}" href="${wa}" target="_blank" rel="noopener">${ICON_WA} Cotizar por WhatsApp</a>`}
      <a class="btn-tel" href="tel:+573156705627">Llamar: 315 670 5627</a>
    </div>
    ${esSalud ? '<p class="calif-google"><a href="https://maps.google.com/?cid=8693140535604075894" target="_blank" rel="noopener"><span aria-hidden="true">★</span> ' + GOOGLE_CALIFICACION + ' en Google · ' + GOOGLE_RESENAS + ' reseñas</a></p>' : ''}
    ${esSalud ? SELLO_SURA + '<p class="no-eps"><strong>No somos una EPS.</strong> No damos citas, autorizaciones, afiliaciones ni certificados: para eso, comunícate con tu EPS.</p>' : ''}
  </div></section>`;
  const alt = esSalud ? '/en/health-insurance/' : SEO_EN[p.slug] ? `/en/insurance/${SEO_EN[p.slug].slug_en}/` : null;
  return shell({ title: titulo(p), description: descripcion(p), canonical: url, ld, alt, extraJs: esSalud ? IFRAME_JS : AUTOS_ACTIVO && p.slug === 'auto' ? IFRAME_JS.replace('Math.max(d.alto,500)', 'Math.max(d.alto,300)') + TABS_VEH_JS + WA_OCULTO_JS + AUTO_VISTA_JS : '', body: `
${esAuto ? autoCotizador(wa, nombre) : heroGen}
${esSalud ? saludSura() + banda60() : ''}
${esSalud ? saludCotizador() : esAuto ? `<section class="block" aria-labelledby="h-niv"><div class="wrap"><h2 id="h-niv">¿Cuánto cuesta un seguro de autos en Colombia?</h2><p class="sub">En 2026, entre <strong>${pesoA(PRECIOS_AUTOS.niveles[2][1])}</strong> (Básica) y <strong>${pesoA(PRECIOS_AUTOS.niveles[0][1])}</strong> (Premium) al año. Mediana de ${PRECIOS_AUTOS.n} cotizaciones reales.</p>${nivelesAutosHTML()}<h3 class="h-val">Según el valor de tu carro</h3>${tablaValorHTML()}<p class="nota">${metodoAutos()} <a href="/seguros/auto/mejor-seguro-todo-riesgo-carro-colombia/">Ver cuál es el mejor</a>.</p><div class="cta-inline" style="margin-bottom:0"><a class="boton-grande" href="#cotizador">Comparar con mi placa</a></div></div></section>` + autoValor() : tabla}
${esSalud ? saludResumen() + saludGuia() + saludExtras() : p.slug === 'auto' ? autoGuias() : ''}
  <section class="block alt"><div class="wrap grid-2">
    <div>
      <h2>¿Qué cubre?</h2>
      <ul class="lista">${p.coberturas.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>
      ${p.nota ? `<p class="nota">${esc(p.nota)}</p>` : ''}
    </div>
    <aside style="display:flex;flex-direction:column;gap:20px">
      <div class="card"><h3>¿Para quién es?</h3><ul>${p.ideal.map((i) => `<li>${esc(i)}</li>`).join('')}</ul></div>
      <div class="card"><h3>Compañías que lo manejan</h3>
        <div class="logos">${p.logos.map((l) => `<img src="/${l}" alt="${esc(path.basename(l, '.png').replace(/-/g, ' '))}" loading="lazy" width="64" height="22">`).join('')}</div></div>
    </aside>
  </div></section>
${faq.length ? faqSec(faq, esSalud ? 'Preguntas frecuentes sobre seguros de salud' : `Preguntas frecuentes sobre ${nombre.toLowerCase()}`) : ''}
  ${hermanos.length ? `<section class="block${faq.length ? ' alt' : ''}" aria-labelledby="h-rel"><div class="wrap">
    <h2 id="h-rel">Otros ${esc((CAT[p.cat] || 'seguros').toLowerCase())}</h2>
    <ul class="relacionados">${hermanos.map((h) => `<li><a href="/seguros/${h.slug}/">${esc(NOMBRE[h.slug] || h.t)}</a></li>`).join('')}</ul>
  </div></section>` : ''}
  <section class="cta-final"><div class="wrap">
    <h2>¿Te interesa ${esSalud ? 'un seguro de salud' : 'este seguro'}?</h2>
    ${soatEnLinea ? '<a class="btn-wa boton-grande" href="/seguros/auto/?soat=1#soat">Comprar SOAT en línea</a>' : `<a class="btn-wa boton-grande btn-wa-producto-cta" data-seguro="${esc(p.t)}" href="${wa}" target="_blank" rel="noopener">${ICON_WA} Cotizar ${esc(nombre.toLowerCase())}</a>`}
    <p class="legal-mini">Las coberturas, primas, deducibles y condiciones están sujetas al análisis de cada aseguradora y a sus políticas de suscripción. La información es orientativa y no reemplaza las condiciones generales ni particulares de cada póliza.</p>
  </div></section>
` });
}

// ---------- escritura ----------
// Código del chatbot: todo botón de WhatsApp de /seguros/salud/ termina en «V2ED» (igual que el comparador).
const conCodigo = (html, codigo) => html.replace(/https:\/\/wa\.me\/573156705627\?text=[^"]*/g, (u) => u + encodeURIComponent('\n\n' + codigo));
let n = 0;
const MOTO_EN_AUTO = 'moto';
const redireccion = (a, titulo = 'Seguro todo riesgo para moto', texto = 'Seguro todo riesgo para carro y moto') => `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>${esc(titulo)} | Vera Seguros</title><link rel="canonical" href="${SITE}${a}"><meta name="robots" content="noindex, follow"><meta http-equiv="refresh" content="0; url=${a}"><script>location.replace(${JSON.stringify(a)}+location.search+location.hash)</script></head><body><a href="${a}">${esc(texto)}</a></body></html>\n`;
for (const p of PRODUCTOS) {
  const dir = path.join(ROOT, 'seguros', p.slug);
  fs.mkdirSync(dir, { recursive: true });
  // Moto se cotiza en la misma página que auto (Agentemotor cotiza ambos por placa).
  escribir(path.join(dir, 'index.html'), p.slug === MOTO_EN_AUTO ? redireccion('/seguros/auto/') : p.slug === 'salud' ? conCodigo(pagina(p), 'V2ED') : pagina(p));
  n++;
}

const GUIAS = guiasSalud({ ROOT, SITE, HOY, esc, WA, ICON_WA, MSG_60, SELLO_SURA });
// Precios de referencia del enlace de cotización de salud (atencion/): salen del mismo cotizador que las guías.
try { escribirTarifasSalud(ROOT); } catch (e) { console.warn('tarifas de salud del enlace de atención: ' + e.message); }
for (const g of GUIAS) {
  const dir = path.join(ROOT, 'seguros', 'salud', g.slug);
  fs.mkdirSync(dir, { recursive: true });
  escribir(path.join(dir, 'index.html'), shell({ ...g, ogType: 'article', alt: ((e) => (e ? `/en/health-insurance/${e.slug}/` : undefined))(GUIAS_EN.find((e) => e.es === g.slug)) }));
}

const GUIAS_A = guiasAuto({ SITE, HOY, esc, WA, ICON_WA });
for (const g of GUIAS_A) {
  const dir = path.join(ROOT, 'seguros', 'auto', g.slug);
  fs.mkdirSync(dir, { recursive: true });
  escribir(path.join(dir, 'index.html'), shell({ ...g, ogType: 'article' }));
}
fs.writeFileSync(path.join(ROOT, 'seguros', 'auto', 'estudio-precios-todo-riesgo-2026', 'datos.csv'), estudioCSV());

// ---------- blog (/blog/ y /blog/<slug>/) ----------
const BLOG = blog({ ROOT, SITE, HOY, esc, WA, ICON_WA, PRODUCTOS, NOMBRE });
for (const b of BLOG) {
  const dir = path.join(ROOT, 'blog', b.slug);
  fs.mkdirSync(dir, { recursive: true });
  escribir(path.join(dir, 'index.html'), shell({ ...b, ogType: b.slug ? 'article' : 'website' }));
}
// Artículos fusionados con otra URL (canibalizaban la misma búsqueda): la URL vieja redirige y sale del sitemap.
const REDIRIGIDOS = [
  ['/blog/cuanto-cuesta-medicina-prepagada-colombia/', '/seguros/salud/medicina-prepagada/', 'Cuánto cuesta la medicina prepagada', 'Precios de medicina prepagada 2026 por edad y compañía'],
  ['/blog/agencia-de-seguros-medellin/', '/blog/agencias-de-seguros-colombia/', 'Agencias de seguros en Colombia', 'Agencias de seguros en Colombia: cómo elegir y verificar'],
];
for (const [de, a, t, x] of REDIRIGIDOS) escribir(path.join(ROOT, de, 'index.html'), redireccion(a, t, x));

// ---------- mercados (/mercados/): dólar, monedas y noticias ----------
const MERCADOS = paginasMercados({ d: await datosMercados(ROOT), SITE, esc, WA, ICON_WA });
for (const m of MERCADOS) {
  const dir = path.join(ROOT, m.ruta);
  fs.mkdirSync(dir, { recursive: true });
  escribir(path.join(dir, 'index.html'), shell({ ...m, canonical: SITE + m.ruta }));
}

// ---------- /comprar-soat/: SOAT de Agente Motor incrustado ----------
// Topes de cobertura y multa: los mismos de tools/guias-auto.mjs (Ley 769 de 2002 y Función Pública). Sin tarifas 2026: se remite a Fasecolda.
const SOAT_FAQ = [
  ['¿Qué cubre el SOAT?', '<p>Cubre a todas las personas lesionadas en un accidente de tránsito (conductor, pasajeros y peatones): gastos médicos, incapacidad permanente, muerte y gastos funerarios, y transporte de la víctima. No cubre daños a vehículos ni a otros bienes.</p>'],
  ['¿Qué necesito para comprar el SOAT en línea?', '<p>La placa del vehículo y el número de documento y los datos de quien lo compra. Ten a mano la licencia de tránsito (tarjeta de propiedad) para revisar el tipo, el cilindraje, el modelo y la capacidad del vehículo.</p>'],
  ['¿Cuánto cuesta el SOAT en 2026?', '<p>Depende de la categoría del vehículo, que se define por su tipo, cilindraje, antigüedad y capacidad de pasajeros. Las tarifas máximas se fijan cada año y las publica <a href="https://www.fasecolda.com/wp-content/uploads/Tarifas-SOAT-2026-referencia.pdf" target="_blank" rel="noopener">Fasecolda</a>. Escribe tu placa en el formulario y ves el valor exacto antes de pagar.</p>'],
  ['¿El SOAT cubre los daños de mi carro o moto?', '<p>No. El SOAT protege a las personas, no a los vehículos ni a los objetos. Para cubrir daños y hurto de tu vehículo necesitas un <a href="/seguros/auto/">seguro todo riesgo</a>.</p>'],
  ['¿Cuál es la multa por no tener SOAT?', '<p>30 salarios mínimos legales diarios vigentes, más la inmovilización del vehículo (Ley 769 de 2002, art. 131, literal D.2).</p>'],
  ['¿Qué aseguradora es mejor para el SOAT?', '<p>Las coberturas del SOAT las fija la ley y son iguales en todas las aseguradoras autorizadas. Por eso conviene elegir por servicio: que te lo expidan rápido y te recuerden renovarlo a tiempo.</p>'],
];
const SOAT_JS = SOAT_PORTAL ? `<script>${SOAT_CARGA}veraSoat(document.getElementById('soatFrame'));</script>` : '';
fs.mkdirSync(path.join(ROOT, 'comprar-soat'), { recursive: true });
escribir(path.join(ROOT, 'comprar-soat', 'index.html'), shell({
  title: 'Compra tu SOAT en línea | Vera Seguros',
  description: 'Compra el SOAT de tu carro o moto en línea con la placa. Pago seguro y póliza digital al instante, en toda Colombia.',
  canonical: SITE + '/comprar-soat/', activo: 'seguros', extraJs: SOAT_JS,
  ld: [{ '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
    { '@type': 'ListItem', position: 1, name: 'Inicio', item: SITE + '/' },
    { '@type': 'ListItem', position: 2, name: 'SOAT', item: SITE + '/seguros/soat/' },
    { '@type': 'ListItem', position: 3, name: 'Comprar SOAT en línea', item: SITE + '/comprar-soat/' } ] },
    { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: SOAT_FAQ.map(([q, a]) => ({ '@type': 'Question', name: q,
      acceptedAnswer: { '@type': 'Answer', text: a.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').replace(/ ([.,)])/g, '$1').trim() } })) }],
  body: `
  <section class="hero"><div class="wrap">
    <h1>Compra tu SOAT en línea</h1>
    <p class="lead">Escribe la placa, paga y recibe tu póliza al instante.</p>
  </div></section>
  <section class="cotizador-sec"><div class="wrap" style="padding-top:32px;padding-bottom:56px">
    ${SOAT_PORTAL ? '<iframe id="soatFrame" title="Compra de SOAT" style="width:100%;height:900px;border:0;display:block;background:transparent" allow="payment"></iframe>'
      : `<p style="text-align:center"><a class="btn-wa boton-grande" data-seguro="SOAT" href="${WA('Hola Vera Seguros, quiero comprar el SOAT.')}" target="_blank" rel="noopener">${ICON_WA} Comprar SOAT por WhatsApp</a></p>`}
  </div></section>
  <section class="block alt" aria-labelledby="h-cubre"><div class="wrap" style="max-width:860px">
    <h2 id="h-cubre">Qué cubre el SOAT</h2>
    <p>El SOAT es el seguro obligatorio para circular en Colombia (Ley 769 de 2002, art. 42). Cubre a todas las víctimas de un accidente de tránsito, incluido el conductor, sin importar quién tuvo la culpa:</p>
    <ul>
      <li>Gastos médicos, quirúrgicos y hospitalarios: hasta 800 salarios mínimos diarios (SMDLV) por víctima.</li>
      <li>Incapacidad permanente: hasta 180 SMDLV.</li>
      <li>Muerte y gastos funerarios: 750 SMDLV.</li>
      <li>Transporte de la víctima hasta el centro de salud: 10 SMDLV.</li>
    </ul>
    <p>No cubre daños a vehículos ni a otros bienes. Mira las diferencias en <a href="/seguros/auto/soat-vs-todo-riesgo/">SOAT vs. todo riesgo</a>.</p>
  </div></section>
  <section class="block" aria-labelledby="h-pasos"><div class="wrap" style="max-width:860px">
    <h2 id="h-pasos">Cómo comprar el SOAT en línea, paso a paso</h2>
    <ol>
      <li>Escribe la placa de tu carro o moto en el formulario de arriba.</li>
      <li>Revisa los datos del vehículo (tipo, cilindraje y modelo) y el valor del SOAT.</li>
      <li>Escribe los datos de quien compra el SOAT (tomador), con su documento de identidad.</li>
      <li>Paga en línea con pago seguro.</li>
      <li>Recibe tu póliza digital al instante.</li>
    </ol>
    <h3>Qué necesitas</h3>
    <ul>
      <li>La placa del vehículo.</li>
      <li>Tu documento de identidad (o el de la persona o empresa que compra el SOAT).</li>
      <li>La licencia de tránsito a mano, para confirmar el tipo, el cilindraje y el modelo.</li>
    </ul>
    <p>¿Tienes dudas? Escríbenos y te ayudamos. La compra se hace aquí, en la página. Más información sobre el <a href="/seguros/soat/">SOAT para carro y moto en Colombia</a>.</p>
    <p style="text-align:center"><a class="btn-wa boton-grande" data-seguro="SOAT" href="${WA('Hola Vera Seguros, necesito ayuda con una compra en la página.')}" target="_blank" rel="noopener">${ICON_WA} Escríbenos por WhatsApp</a></p>
  </div></section>
${faqSec(SOAT_FAQ, 'Preguntas frecuentes sobre el SOAT')}` }));

// ---------- utilitarios y servicio público (taxi, carga, trabajo, pasajeros) ----------
const PAGINA_TRABAJO = (() => {
  const nombre = 'Seguro todo riesgo para camiones y vehículos utilitarios', url = SITE + RUTA_TRABAJO;
  const wa = WA('Hola Vera Seguros, quiero cotizar un seguro todo riesgo para un vehículo de trabajo o servicio público.');
  const tipos = [['carga', 'Camiones y tractomulas', 'Volquetas, remolques y carga pesada'],
    ['trabajo', 'Furgones y camionetas de trabajo', 'Reparto, acarreos y herramienta'], ['taxi', 'Taxis', 'Urbano, hotelero o especial'], ['pasajeros', 'Buses, vans y escolar', 'Escolar, empresarial e intermunicipal']];
  const faq = [
    ['¿Puedo asegurar todo riesgo un taxi?', 'Sí, pero pocas aseguradoras lo hacen y varias limitan el año del vehículo. Escribe la placa: solo te mostramos planes hechos para taxi. Si ninguna responde en línea, un asesor busca por otros canales.'],
    ['¿Aseguran tractomulas y camiones viejos?', 'Depende del año, el uso y la carga. Las aseguradoras revisan esos tres datos antes de aceptar. Cotiza con la placa y, si el sistema no da precio, un asesor revisa tu caso.'],
    ['¿Qué pasa si uso mi carro particular para trabajar?', 'Debes declararlo. Si aseguras como particular un vehículo que usas para domicilios, acarreos o pasajeros, la aseguradora puede objetar el siniestro.'],
    ['¿El todo riesgo reemplaza las pólizas obligatorias?', 'No. El SOAT sigue siendo obligatorio, y el transporte público tiene además pólizas de responsabilidad civil exigidas por ley. El todo riesgo protege tu vehículo.'],
    ['¿Qué necesito para cotizar?', 'La placa, la cédula o el NIT del dueño, la ciudad donde circula y el uso del vehículo. Con la tarjeta de propiedad a la mano tardas unos 2 minutos.']];
  const lado = `<h2 id="h-precios">Elige tu vehículo</h2>
      <p class="cmp-s">Cada uso tiene su propio plan.</p>
      <ul class="lado">${tipos.map(([k, t, d]) => `<li><a href="${RUTA_TRABAJO}?veh=${k}#cotizador"><span>${t}<small>${d}</small></span><span aria-hidden="true">→</span></a></li>`).join('')}</ul>`;
  const ld = [{ '@context': 'https://schema.org', '@type': 'Service', '@id': url + '#servicio', name: `${nombre} en Colombia`, serviceType: nombre, url, areaServed: { '@type': 'Country', name: 'Colombia' }, provider: ORG,
      description: 'Cotización de seguro todo riesgo para taxis, camiones, tractomulas, furgones, camionetas de trabajo, buses, vans y transporte escolar en Colombia.' },
    { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: 'Inicio', item: SITE + '/' }, { '@type': 'ListItem', position: 2, name: 'Seguros', item: `${SITE}/Seguros.dc.html` }, { '@type': 'ListItem', position: 3, name: nombre, item: url }] },
    { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faq.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) }];
  return { title: 'Seguro para camiones, tractomulas y utilitarios | Vera', canonical: url, ld, extraJs: AUTO_JS(),
    description: 'Cotiza el seguro todo riesgo de tu taxi, tractomula, camión, furgón, camioneta de trabajo o van escolar con la placa. Un asesor te acompaña. Gratis.',
    body: `
${autoCotizador(wa, 'Camiones y vehículos utilitarios', { h1: 'Seguro todo riesgo para camiones y vehículos utilitarios', lead: 'Tractomulas, volquetas, furgones, camionetas, taxis y buses. Escribe tu placa y cotiza en 2 minutos.', lado })}
  <section class="block alt"><div class="wrap grid-2">
    <div>
      <h2>¿Qué puede cubrir?</h2>
      <ul class="lista">${['Daños totales y parciales del vehículo', 'Hurto total y parcial', 'Responsabilidad civil por daños a terceros', 'Grúa y asistencia en carretera', 'Asistencia jurídica en accidentes'].map((c) => `<li>${c}</li>`).join('')}</ul>
      <p class="nota">Las coberturas y los deducibles cambian según la aseguradora, el uso y el año del vehículo. La carga que transportas se asegura aparte: <a href="/seguros/transporte-de-mercancias/">seguro de transporte de mercancías</a>.</p>
    </div>
    <aside><div class="card"><h3>Ten a la mano</h3><ul><li>La tarjeta de propiedad</li><li>Cédula o NIT del dueño</li><li>Ciudad donde circula</li><li>Para qué usas el vehículo</li></ul></div></aside>
  </div></section>
${faqSec(faq.map(([q, a]) => [q, `<p>${esc(a)}</p>`]), 'Preguntas frecuentes')}
  <section class="cta-final"><div class="wrap">
    <h2>¿Tienes varios vehículos?</h2>
    <a class="btn-wa boton-grande btn-wa-producto-cta" data-seguro="Utilitarios" href="${WA('Hola Vera Seguros, quiero asegurar una flota de vehículos.')}" target="_blank" rel="noopener">${ICON_WA} Cotizar mi flota</a>
    <p class="legal-mini">Las coberturas, primas, deducibles y condiciones están sujetas al análisis de cada aseguradora y a sus políticas de suscripción.</p>
  </div></section>
` };
})();
fs.mkdirSync(path.join(ROOT, RUTA_TRABAJO), { recursive: true });
escribir(path.join(ROOT, RUTA_TRABAJO, 'index.html'), shell(PAGINA_TRABAJO));

// ---------- páginas en inglés ----------
const EN = [...paginasEn({ ROOT, SITE, ORG, esc, WA, ICON_WA, VERSION_COTIZADOR, IFRAME_JS, SEO_EN, PRODUCTOS, AUTO_EN: AUTOS_ACTIVO ? { html: autoCotizadorEn(), js: AUTO_JS() } : null }),
  ...guiasSaludEn({ ROOT, SITE, HOY, esc, WA, ICON_WA }),
  ...blogEn({ ROOT, SITE, HOY, esc, WA, ICON_WA })];
for (const pg of EN) {
  const dir = path.join(ROOT, pg.ruta);
  fs.mkdirSync(dir, { recursive: true });
  // Asesoría en inglés: etiqueta visible en el primer bloque de cada página en inglés.
  const html = shell({ ...pg, canonical: SITE + pg.ruta, lang: 'en' })
    .replace('<h1>', '<p class="en-badge">We speak English · Free advice</p>\n    <h1>');
  escribir(path.join(dir, 'index.html'), pg.codigo ? conCodigo(html, pg.codigo) : html);
}

// Sitemap: solo URLs canónicas e indexables.
const urls = [
  ...EN.map((pg) => [pg.ruta, pg.activo === 'inicio' ? '0.8' : '0.85']),
  ['/', '1.0'], ['/Seguros.dc.html', '0.9'], ['/Companias.dc.html', '0.7'], ['/Nosotros.dc.html', '0.6'],
  ['/seguro-de-salud-medellin.html', '0.9'],
  ...PRODUCTOS.filter((p) => p.slug !== MOTO_EN_AUTO).map((p) => [`/seguros/${p.slug}/`, p.slug === 'salud' ? '0.95' : p.slug === 'auto' ? '0.9' : p.cat === 'personas' ? '0.8' : '0.7']),
  ...GUIAS.map((g) => [`/seguros/salud/${g.slug}/`, '0.85']),
  ...GUIAS_A.map((g) => [`/seguros/auto/${g.slug}/`, '0.8']),
  ...BLOG.map((b) => [`/blog/${b.slug ? b.slug + '/' : ''}`, b.slug ? '0.8' : '0.7']),
  ...MERCADOS.map((m) => [m.ruta, m.ruta === '/mercados/' || m.ruta === '/mercados/dolar-hoy/' ? '0.8' : '0.5']),
  ['/comprar-soat/', '0.8'], [RUTA_TRABAJO, '0.9'],
  ['/novena/', '0.6'],
  ['/politica-tratamiento-datos.html', '0.2'],
];
const LASTMOD = Object.fromEntries([...fs.readFileSync(path.join(ROOT, 'sitemap.xml'), 'utf8').matchAll(/<loc>[^<]*?\.com([^<]*)<\/loc><lastmod>([^<]*)/g)].map((m) => [m[1], m[2]]));
const A_MANO = process.argv.slice(2).filter((x) => x.startsWith('/')); // páginas editadas a mano: node tools/build-seo.mjs / /Nosotros.dc.html
const lastmod = (u) => (CAMBIADAS.has(u) || A_MANO.includes(u) || !LASTMOD[u] ? HOY : LASTMOD[u]);
fs.writeFileSync(path.join(ROOT, 'sitemap.xml'),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
  urls.map(([u, pr]) => `  <url><loc>${SITE}${u}</loc><lastmod>${lastmod(u)}</lastmod><priority>${pr}</priority></url>`).join('\n') +
  `\n</urlset>\n`);

console.log(`${n} páginas de producto + ${GUIAS.length + GUIAS_A.length} guías + ${BLOG.length - 1} artículos de blog + ${MERCADOS.length} de mercados + ${EN.length} en inglés + sitemap (${urls.length} URLs)`);
