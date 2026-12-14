// Páginas en inglés (/en/): Inicio y Seguro de salud, con el comparador en inglés (?lang=en).
// Los productos en inglés salen de tools/seo-productos-en.mjs cuando existan.
// Mismo tono que el sitio en español: poco texto, sin cifras inventadas.

import fs from 'node:fs';
import path from 'node:path';
import { GUIAS_EN, preciosHubEn } from './guias-salud-en.mjs';

export function paginasEn({ ROOT, SITE, ORG, esc, WA, ICON_WA, VERSION_COTIZADOR, IFRAME_JS, SEO_EN, PRODUCTOS }) {
  const SELLO = '<p class="sello-sura"><img src="/assets/lg/sura.png" alt="Seguros SURA" width="111" height="37"><span>Official partners of <strong>Seguros SURA</strong></span></p>';
  const faqSec = (titulo, pares) => `
  <section class="block faq" aria-labelledby="h-faq"><div class="wrap" style="max-width:860px">
    <h2 id="h-faq">${esc(titulo)}</h2>
    ${pares.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${a}</p></details>`).join('\n    ')}
  </div></section>`;
  const faqLd = (pares) => ({ '@context': 'https://schema.org', '@type': 'FAQPage', inLanguage: 'en',
    mainEntity: pares.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() } })) });
  const cta = (titulo, msg, boton, clase) => `
  <section class="cta-final"><div class="wrap">
    <h2>${esc(titulo)}</h2>
    <a class="btn-wa boton-grande ${clase}" href="${WA(msg)}" target="_blank" rel="noopener">${ICON_WA} ${esc(boton)}</a>
    <p class="legal-mini">Coverage, premiums, deductibles and conditions depend on each insurer’s review and underwriting rules. This information is for guidance only and does not replace the policy terms.</p>
  </div></section>`;
  const productos = PRODUCTOS.filter((p) => SEO_EN[p.slug] && p.slug !== 'salud');
  const org = ORG;

  // ================= INICIO =================
  // El inicio en inglés es el MISMO del inicio en español (index.html), traducido: mismas secciones, clases y orden.
  // El CSS, el logo de Google y el número de reseñas se leen de index.html para que no se desfasen.
  const ES = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const cssInicio = (ES.match(/<helmet>[\s\S]*?(<style>[\s\S]*?<\/style>)/) || [])[1] || '';
  const svgG = (ES.match(/class="v-rating">[\s\S]*?(<svg[\s\S]*?<\/svg>)/) || [])[1] || '';
  const nResenas = (ES.match(/(\d+) reseñas <b>/) || [])[1] || '';
  const CHECK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7"/></svg>';
  const LG = (...k) => k.map((x) => `<img src="/assets/lg/${x}.png" alt="Partner insurer logo" loading="lazy">`).join('');
  const tarjeta = (t, para, ico, bg, href, logos) => `<a class="v-card" href="${href}">
            <span class="v-card-ico" style="background:${bg}"><img src="/assets/icons/${ico}.svg" alt="Insurance icon: ${t}" loading="lazy"></span>
            <h4>${t}</h4><p>${para}</p>
            <span class="v-card-logos">${logos}</span>
            <span class="v-card-go">Get a quote</span>
          </a>`;
  const faqInicio = [
    ['Is Vera Seguros an insurance company?',
      'No. We are an insurance agency / intermediary: we help you find, compare, buy and manage policies with different insurers in the Colombian market.'],
    ['Does your advice cost anything?',
      'Guiding you and quoting options is free. We look for alternatives that fit your needs, profile and budget.'],
    ['Which insurers do you work with?',
      'We work with recognized, authorized insurers in the Colombian market. Options vary by type of insurance and current commercial conditions.'],
    ['Will you help me if I have a claim?',
      'Yes. We stay with you for the whole life of your policy: renewals, changes, payments and claims.'],
  ];
  const WA_COT = WA('Hi Vera Seguros! (English, please) I would like an insurance quote.');
  const inicio = {
    ruta: '/en/', alt: '/', activo: 'inicio',
    title: 'Insurance agency in Colombia: compare and get a quote | Vera Seguros',
    description: 'Insurance agency in Colombia: we compare health insurance, prepaid health plans, car, life and business insurance from the leading insurers. Free advice.',
    ld: [{ '@context': 'https://schema.org', '@type': 'WebPage', name: 'Vera Seguros — Insurance agency in Colombia', url: `${SITE}/en/`, inLanguage: 'en', about: { ...org, '@type': ['Organization', 'InsuranceAgency'], logo: `${SITE}/assets/logo-vera.jpg` } }, faqLd(faqInicio)],
    body: `
  ${cssInicio}
  <div class="v-page">
  <div class="v-rating"><a href="https://maps.google.com/?cid=8693140535604075894" target="_blank" rel="noopener" aria-label="Rated 4.9 out of 5 on Google, ${nResenas} reviews. See reviews on Google Maps">
    ${svgG}
    <strong>4.9</strong><span class="stars" aria-hidden="true">★★★★★</span><span class="n">${nResenas} reviews <b>on Google</b></span>
  </a></div>
  <section class="v-hero">
    <div class="v-wrap">
      <img class="v-hero-mark" src="/assets/favicon-vera.jpg" alt="Vera Seguros logo, insurance agency in Colombia" width="500" height="500">
      <h1>Insurance agency in Colombia</h1>
      <p class="v-tagline">Clear insurance, real support.</p>
      <p class="v-lead">We compare your health, car, life, home and business insurance with the country’s leading insurers.</p>
      <div class="v-ctas">
        <a class="v-btn btn-wa btn-wa-hero" id="btn-wa-hero" href="${WA_COT}" target="_blank" rel="noopener">${ICON_WA}Get a quote on WhatsApp</a>
        <a class="v-link" href="#insurance">See insurance</a>
      </div>
      <ul class="v-facts">
        <li>${CHECK}More than 20 years of experience</li>
        <li>${CHECK}Service all over Colombia</li>
        <li>${CHECK}Free advice</li>
      </ul>
    </div>
  </section>
  <section class="v-tile alt">
    <div class="v-wrap">
      <div class="v-head"><h2 class="v-h2">We work with recognized insurers</h2></div>
      <ul class="v-logos">
        ${[['SURA', 'sura'], ['Seguros Bolívar', 'bolivar'], ['Allianz', 'allianz'], ['AXA Colpatria', 'axa-colpatria'], ['HDI Seguros', 'hdi'], ['SBS Seguros', 'sbs'], ['Aseguradora Solidaria', 'solidaria'], ['ARL SURA', 'arl-sura'], ['EMI', 'emi'], ['Assist Card', 'assist-card'], ['Mapfre', 'mapfre'], ['Chubb', 'chubb'], ['Zurich', 'zurich'], ['Seguros del Estado', 'estado'], ['Seguros Qualitas', 'qualitas-v2'], ['Colmena Seguros', 'colmena']]
          .map(([n, f]) => `<li><img src="/assets/lg/${f}.png" alt="${n}" loading="lazy"></li>`).join('')}
      </ul>
      <div class="v-more"><a class="v-link" href="/en/insurers/">See all insurers</a></div>
    </div>
  </section>
  <section class="v-tile dark">
    <div class="v-wrap v-why">
      <div class="v-why-head">
        <h2 class="v-h2">Why choose Vera</h2>
        <p class="v-sub">We don’t leave you alone with a policy.</p>
      </div>
      <ul class="v-cols dos">
        <li><h3>Real support</h3><p>We are with you before, during and after your policy.</p></li>
        <li><h3>We compare for you</h3><p>We review options from several insurers based on your profile.</p></li>
        <li><h3>Total clarity</h3><p>We explain coverage and differences with no fine print.</p></li>
        <li><h3>Close and fast</h3><p>Human, quick service on WhatsApp when you need it.</p></li>
      </ul>
    </div>
  </section>
  <section class="v-tile alt">
    <div class="v-wrap">
      <div class="v-head"><h2 class="v-h2">Featured insurance</h2></div>
      <div class="v-cat">
        <div class="v-cat-head">
          <div><h3>For individuals</h3><p>Protect your day to day: your health, your vehicle and your family.</p></div>
          <a class="v-link" href="#insurance">See all</a>
        </div>
        <div class="v-cards">
          ${tarjeta('Health', 'Individuals and families', 'salud', '#E7ECF8', '/en/health-insurance/', LG('sura', 'bolivar', 'allianz', 'axa-colpatria'))}
          ${tarjeta('Car', 'Drivers', 'auto', '#d2eae8', '/en/insurance/car-insurance/', LG('sura', 'bolivar', 'allianz', 'axa-colpatria'))}
          ${tarjeta('Life', 'Individuals', 'vida', '#E7ECF8', '/en/insurance/life-insurance/', LG('sura', 'bolivar', 'allianz', 'axa-colpatria'))}
        </div>
      </div>
      <div class="v-cat">
        <div class="v-cat-head">
          <div><h3>For businesses</h3><p>Look after your company’s assets, operations and people.</p></div>
          <a class="v-link" href="#insurance">See all</a>
        </div>
        <div class="v-cards">
          ${tarjeta('All-risk business', 'Companies', 'empresa', '#E7ECF8', '/en/insurance/business-insurance/', LG('sura', 'bolivar', 'allianz', 'axa-colpatria'))}
          ${tarjeta('Surety bonds', 'Contractors', 'cumplimiento', '#d2eae8', '/en/insurance/surety-bonds/', LG('bolivar', 'axa-colpatria', 'hdi', 'mapfre'))}
          ${tarjeta('Liability', 'Companies and individuals', 'rc', '#E7ECF8', '/en/insurance/liability-insurance/', LG('sura', 'bolivar', 'allianz', 'axa-colpatria'))}
        </div>
      </div>
    </div>
  </section>
  <section class="v-tile" aria-labelledby="h-servicios">
    <div class="v-wrap">
      <div class="v-head">
        <h2 class="v-h2" id="h-servicios">Our insurance, explained in short</h2>
        <p class="v-sub">We advise individuals, families and companies all over Colombia. We compare several insurers, explain coverage with no fine print and stay with you after you buy, at no advisory cost.</p>
      </div>
      <ul class="v-cols" style="margin-top:56px">
        <li>
          <h3><a href="/en/health-insurance/">Health insurance</a> and <a href="/en/health-insurance/prepaid-medicine/">prepaid medicine</a></h3>
          <p>We compare plans from SURA, Coomeva, Seguros Bolívar, Allianz, AXA Colpatria, MAPFRE and Seguros Mundial with prices by age. We help you choose between a health insurance policy and a prepaid health plan based on your age, your city and the clinics you want nearby. If you are looking for a plan for your parents, see also <a href="/en/health-insurance/seniors/">health insurance for people over 60</a>.</p>
        </li>
        <li>
          <h3><a href="/en/insurance/car-insurance/">Car and motorcycle insurance</a></h3>
          <p>Compare all-risk insurance from several insurers. It protects your vehicle against damage and theft, and covers the damage you cause to other people or their property, depending on the plan. If you have a claim, we support you through the whole process.</p>
        </li>
        <li>
          <h3><a href="/en/insurance/soat/">SOAT</a></h3>
          <p>SOAT is mandatory to drive in Colombia (Law 769 of 2002) and covers people injured in a traffic accident: driver, passengers and pedestrians. You get the digital policy with your car or motorcycle plate.</p>
        </li>
        <li>
          <h3><a href="/en/insurance/life-insurance/">Life insurance</a></h3>
          <p>With life insurance, your family receives financial support if you pass away, to keep their stability and their plans. We explain how much to insure, which additional coverages each insurer offers and how to choose your beneficiaries.</p>
        </li>
        <li>
          <h3><a href="/en/insurance/home-insurance/">Home insurance</a></h3>
          <p>Protect your house or apartment, and what is inside, against fire, earthquake, water damage or theft, depending on the policy. It works whether you own or rent, and we compare options from SURA, Seguros Bolívar, Allianz and MAPFRE.</p>
        </li>
        <li>
          <h3><a href="/en/insurance/business-insurance/">Business insurance</a></h3>
          <p>For your business we handle surety bonds, all-risk business insurance, liability and group health insurance for your team. Tell us what your company does and we tell you which policies you really need.</p>
        </li>
      </ul>
    </div>
  </section>
  <section class="v-tile">
    <div class="v-wrap">
      <div class="v-head"><h2 class="v-h2">A simple process, from start to finish</h2></div>
      <ol class="v-steps">
        <li><span class="v-step-n">1</span><h3>Tell us</h3><p>You tell us what you need to protect.</p></li>
        <li><span class="v-step-n">2</span><h3>We review</h3><p>We find and compare options.</p></li>
        <li><span class="v-step-n">3</span><h3>We explain</h3><p>Clear coverage and differences.</p></li>
        <li><span class="v-step-n">4</span><h3>We issue</h3><p>We support you when the policy is issued.</p></li>
        <li><span class="v-step-n">5</span><h3>We stay</h3><p>With you after the policy.</p></li>
      </ol>
    </div>
  </section>
  <section class="v-tile alt">
    <div class="v-wrap">
      <div class="v-head">
        <h2 class="v-h2">Insurance agency in Colombia: what we do for you</h2>
        <p class="v-sub">Vera Asesores Ltda. (NIT 901.039.892-0) is an insurance agency with more than 20 years, based in Medellín and with clients all over the country: we compare insurers for you and support you at no extra cost.</p>
      </div>
      <div class="v-sub" style="max-width:760px;margin:32px auto 0;text-align:left">
        <p>An insurance agency works with <strong>several insurers at once</strong>. Instead of calling each company, you tell an advisor what you need and see the options side by side. The insurer takes the risk and pays the claims; the agency advises you, compares and supports you with the paperwork.</p>
        <ul>
          <li><strong>We compare</strong> SURA, Seguros Bolívar, Allianz, AXA Colpatria, MAPFRE, Seguros Mundial and Coomeva Medicina Prepagada, among others, depending on the type of insurance.</li>
          <li><strong>We explain the policy terms</strong>: exclusions, waiting periods and entry ages, in plain words.</li>
          <li><strong>We support you in a claim</strong>: claims and paperwork with the insurer.</li>
          <li><strong>We review your policy at every renewal</strong> so you don’t overpay.</li>
        </ul>
        <p>If you are comparing options, read our guide to <a href="/en/blog/insurance-agency-medellin/">choosing an insurance agency in Colombia</a>, the <a href="/en/health-insurance/compare-insurers/">health insurance comparison</a> or the <a href="/en/health-insurance/prepaid-medicine/">prepaid medicine plans</a>: how to verify them in the official registry and what to ask.</p>
        <p><strong>How much does it cost?</strong> Advice and quotes are free for you. <strong>Where are we?</strong> Edificio Platinum Superior, Cra 25 # 1A Sur 155, office 1540, Medellín; we serve all of Colombia on WhatsApp and by phone (<a href="tel:+573156705627">+57 315 670 5627</a>). Our clients rate us <a href="https://maps.google.com/?cid=8693140535604075894" target="_blank" rel="noopener">4.9 on Google with ${nResenas} reviews</a>.</p>
      </div>
      <ul class="v-chips">
        <li><a href="/en/health-insurance/">Health insurance</a></li>
        <li><a href="/en/health-insurance/prepaid-medicine/">Prepaid medicine</a></li>
        <li><a href="/en/health-insurance/seniors/">Health for people over 60</a></li>
        <li><a href="/en/insurance/car-insurance/">Car insurance</a></li>
        <li><a href="/en/insurance/soat/">SOAT</a></li>
        <li><a href="/en/insurance/life-insurance/">Life insurance</a></li>
        <li><a href="/en/insurance/home-insurance/">Home insurance</a></li>
        <li><a href="/en/insurance/surety-bonds/">Surety bonds</a></li>
        <li><a href="/en/insurance/business-insurance/">Business insurance</a></li>
      </ul>
    </div>
  </section>
  ${productos.length ? `<section class="v-tile" id="insurance" aria-labelledby="h-ins"><div class="v-wrap">
    <div class="v-head"><h2 class="v-h2" id="h-ins">All our insurance</h2></div>
    <ul class="relacionados">${productos.map((p) => `<li><a href="/en/insurance/${SEO_EN[p.slug].slug_en}/">${esc(SEO_EN[p.slug].nombre_en)}</a></li>`).join('')}</ul>
  </div></section>` : ''}
  <section class="v-tile">
    <div class="v-wrap">
      <div class="v-head"><h2 class="v-h2">Frequently asked questions</h2></div>
      <div class="v-faq">
        ${faqInicio.map(([q, a], k) => `<div class="v-faq-item">
          <button type="button" class="v-faq-q" aria-expanded="false" aria-controls="faq-${k}"><span>${esc(q)}</span><span class="v-faq-ico" aria-hidden="true"></span></button>
          <p class="v-faq-a" id="faq-${k}" hidden>${a}</p>
        </div>`).join('\n        ')}
      </div>
    </div>
  </section>
  <section class="v-tile dark v-cta">
    <div class="v-wrap">
      <h2 class="v-h2">Not sure which insurance you need?</h2>
      <p class="v-sub">Write to us and we guide you with no commitment.</p>
      <a class="v-btn btn-wa btn-wa-asesor" id="btn-wa-asesor" href="${WA('Hi Vera Seguros! (English, please) I would like advice.')}" target="_blank" rel="noopener">${ICON_WA}Talk to an advisor</a>
    </div>
  </section>
  </div>
  <script>document.addEventListener('click',function(e){var b=e.target.closest&&e.target.closest('.v-faq-q');if(!b)return;var a=document.getElementById(b.getAttribute('aria-controls')),si=a.hidden;a.hidden=!si;b.setAttribute('aria-expanded',si);});</script>
`,
  };

  // ================= SEGURO DE SALUD =================
  const faqSalud = [
    ['How much does health insurance cost in Colombia?',
      'It depends mainly on age and plan. Use the comparison above to see reference prices for your exact age, before VAT (5%).'],
    ['Can foreigners get health insurance or prepaid medicine in Colombia?',
      'These plans require affiliation with an EPS, Colombia’s mandatory health system (Decree 806 of 1998). Other requirements depend on each company; we check your case for free.'],
    ['What is the difference between prepaid medicine and a health insurance policy?',
      'Prepaid health plans (medicina prepagada) work with a network of doctors and clinics and a fee per service, and are supervised by the Superintendencia Nacional de Salud. Health insurance policies cover medical expenses under their policy terms and are supervised by the Superintendencia Financiera.'],
    ['Do these plans cover pre-existing conditions?',
      'It depends on the contract. You must declare your health status when you join, and existing conditions may be excluded or have special conditions.'],
    ['Do the plans cover pregnancy?',
      'Usually only pregnancies that start after joining, with waiting periods set by each plan. Turn on “Are you pregnant?” in the comparison to see each plan’s rule.'],
  ];
  // Expats: precios del cotizador y frases verificadas contra normas oficiales (tools/blog-fuentes.json, mismas del blog en inglés).
  const HUB = preciosHubEn(ROOT, esc);
  const EXT = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools/blog-fuentes.json'), 'utf8')).extranjeros || {};
  const hechos = [...(EXT.eps || []).slice(0, 3), ...(EXT.visas || []).filter((x) => /^(Digital nomad|Retiree)/.test(x.texto_en || '')), ...(EXT.aseguradoras || []).slice(0, 3)]
    .filter((x) => x.texto_en);
  const hechosHtml = `<ul>${hechos.map((x) => `<li>${esc(x.texto_en)} <small>(<a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.fuente)}</a>)</small></li>`).join('')}</ul>`;
  const MSG_60_EN = 'Hi Vera Seguros! (English, please) I am looking for *health insurance for someone over 60*.\n\n'
    + '• Age: \n• City: \n• EPS (yes/no): \n• Any diagnosed illness?: \n\nI would like to know the plans available for this age.';
  const salud = {
    ruta: '/en/health-insurance/', alt: '/seguros/salud/', activo: 'salud', codigo: 'V2ED',
    title: 'Health Insurance in Colombia for Expats: 2026 Prices by Age',
    description: 'Expat health insurance in Colombia: 2026 monthly prices by age from SURA, Coomeva, Allianz, Bolívar and AXA, plus EPS and visa rules. Advice in English.',
    ld: [{ '@context': 'https://schema.org', '@type': 'Service', name: 'Health insurance in Colombia', serviceType: 'Health insurance', url: `${SITE}/en/health-insurance/`,
      areaServed: { '@type': 'Country', name: 'Colombia' }, provider: org },
      { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: `${SITE}/en/` },
        { '@type': 'ListItem', position: 2, name: 'Health insurance', item: `${SITE}/en/health-insurance/` }] },
      { '@context': 'https://schema.org', '@type': 'Article', headline: 'Health insurance in Colombia for expats and residents', description: 'Expat health insurance in Colombia: 2026 monthly prices by age from SURA, Coomeva, Allianz, Bolívar and AXA, plus EPS and visa rules. Advice in English.',
        url: `${SITE}/en/health-insurance/`, mainEntityOfPage: `${SITE}/en/health-insurance/`, inLanguage: 'en',
        datePublished: '2026-09-24', dateModified: '2026-12-08', // fechas reales de git log del archivo; súbelas a mano cuando cambie el contenido
        author: { '@type': 'Organization', '@id': `${SITE}/#organization`, name: 'Vera Seguros' },
        publisher: { '@type': 'Organization', '@id': `${SITE}/#organization`, name: 'Vera Seguros', logo: { '@type': 'ImageObject', url: `${SITE}/assets/logo-vera.jpg` } } },
      faqLd(faqSalud)],
    extraJs: IFRAME_JS,
    body: `
  <section class="hero"><div class="wrap">
    <nav aria-label="Breadcrumb"><ol class="crumbs"><li><a href="/en/">Home</a></li><li aria-current="page">Health insurance</li></ol></nav>
    <h1>Health insurance in Colombia for expats and residents</h1>
    <p class="lead">Compare SURA, Coomeva, Seguros Bolívar, Allianz, AXA Colpatria, MAPFRE and Seguros Mundial with prices by age, and get free advice in English on WhatsApp, wherever you are in Colombia.</p>
    <div class="ctas">
      <a class="btn-wa boton-grande btn-wa-producto" data-seguro="Health" href="${WA('Hi Vera Seguros! (English, please) I would like a health insurance quote.')}" target="_blank" rel="noopener">${ICON_WA} Get a quote on WhatsApp</a>
      <a class="btn-tel" href="tel:+573156705627">Call: +57 315 670 5627</a>
    </div>
    ${SELLO}
  </div></section>
  <section class="block" aria-labelledby="h-short"><div class="wrap prosa">
    <h2 id="h-short">The short answer for expats</h2>
    <p>If you live in Colombia, you must be enrolled in an <strong>EPS</strong> (the public health system), and private plans are bought <strong>on top of it</strong>: health insurance policies and prepaid medicine plans require EPS affiliation (Decree 806 of 1998). At 35, a comprehensive health insurance policy costs <strong>${HUB.min35} to ${HUB.max35} a month plus VAT (5%)</strong>; the price depends mostly on your age.</p>
    <h2 id="h-precios">2026 prices by age: one plan per company</h2>
    <p>The comprehensive plan of each company, per month, before VAT, for one person in Medellín. Coomeva rates differ by sex (M/F).</p>
    ${HUB.tabla}
    <p class="fuente">Rates from our own comparison tool, with the source and date of each rate: official rate lists (Coomeva 2026, Seguros Bolívar September 2026), authorized intermediaries’ tables (Allianz 2026, AXA Colpatria 2025) and a market reference for SURA. MAPFRE and Seguros Mundial do not publish rates. Approximate values, not a binding quote. All plans and ages are in the <a href="/en/health-insurance/health-insurance-prices/">2026 health insurance price guide</a>.</p>
    <h2 id="h-expats">What expats need to know before buying</h2>
    ${hechosHtml}
    <p>Visa by visa, with every official source, in <a href="/en/blog/health-insurance-foreigners-colombia/">health insurance for foreigners in Colombia</a>. Over 60? Age limits for new members are in the <a href="/en/health-insurance/seniors/">seniors guide</a>.</p>
  </div></section>
  <section class="banda60" aria-labelledby="h-60"><div class="wrap">
    <div><h2 id="h-60">Looking for health insurance for someone over 60?</h2></div>
    <div class="banda60-ctas">
      <a class="btn-wa boton-grande btn-wa-mayores" data-seguro="Health 60+" href="${WA(MSG_60_EN)}" target="_blank" rel="noopener">${ICON_WA} Insurance for over 60s</a>
    </div>
  </div></section>
  <section class="cotizador-sec" id="cotizador" aria-labelledby="h-cotizador">
    <div class="wrap" style="padding-top:56px;padding-bottom:56px">
      <h2 id="h-cotizador">Health insurance and prepaid health plans comparison</h2>
      <iframe id="cotizadorFrame" loading="lazy" src="/cotizador-de-salud/?embed=1&amp;lang=en&amp;v=${VERSION_COTIZADOR}" title="Health insurance and prepaid health plans comparison" style="width:100%;height:1400px;border:0;display:block;background:transparent"></iframe>
      <details class="legal-box">
        <summary>Legal information</summary>
        <p><strong>Nature of the information.</strong> Prices shown are approximate and for information only. They are reference rates collected from insurers’ price lists and authorized intermediaries’ tables, each with the stated validity. They are not a firm quote, a commercial offer under articles 845 and following of the Colombian Commercial Code, an insurance proposal or a promise to contract, and they create no obligation for Vera Asesores Ltda.</p>
        <p><strong>Our role.</strong> Vera Asesores Ltda., NIT 901.039.892-0, acts only as an insurance intermediary. Rates, coverage, exclusions, deductibles, waiting periods and eligibility rules are set and changed by each insurer.</p>
        <p><strong>Coverage and policy terms.</strong> Coverage descriptions are a general summary; their scope is governed by each policy’s terms. Buying is subject to a truthful health declaration (article 1058 of the Commercial Code) and to the insurer’s acceptance.</p>
        <p><strong>Consumer rights.</strong> Under Law 1328 of 2009 you are entitled to accurate, sufficient and timely information from the insurer before buying. Insurers are supervised by the Superintendencia Financiera de Colombia; prepaid health companies by the Superintendencia Nacional de Salud.</p>
        <p style="margin:0"><strong>Personal data.</strong> Data you provide is processed under Law 1581 of 2012 and Decree 1377 of 2013. You can access, update, correct or delete your data, or revoke your authorization, by writing to <a href="mailto:info@veraseguros.com">info@veraseguros.com</a>. See the <a href="/politica-tratamiento-datos.html">Personal Data Policy</a> (in Spanish).</p>
      </details>
    </div>
  </section>
  <section class="block alt" aria-labelledby="h-guides"><div class="wrap">
    <h2 id="h-guides">Guides</h2>
    <ul class="relacionados">${GUIAS_EN.map((g) => `<li><a href="/en/health-insurance/${g.slug}/">${esc(g.corto)}</a></li>`).join('')}</ul>
  </div></section>
${faqSec('Health insurance FAQ', faqSalud)}
${cta('Want help choosing a health plan?', 'Hi Vera Seguros! (English, please) I would like a health insurance quote.', 'Get a health insurance quote', 'btn-wa-producto-cta')}
`,
  };

  // ================= PRODUCTOS (fase 2) =================
  const CAT_EN = { personas: 'Personal insurance', empresas: 'Business insurance', patrimoniales: 'Property and liability insurance' };
  const productosEn = productos.map((p) => {
    const e = SEO_EN[p.slug], ruta = `/en/insurance/${e.slug_en}/`, url = SITE + ruta;
    const comp = p.comparativo, filas = e.filas_comparativo || [];
    const hermanos = productos.filter((x) => x.cat === p.cat && x.slug !== p.slug).slice(0, 6);
    const faq = (e.faq || []).map((f) => [f.q, esc(f.a)]);
    const tabla = comp ? `
  <section class="block" aria-labelledby="h-comp"><div class="wrap">
    <h2 id="h-comp">Companies compared: ${esc(e.nombre_en.toLowerCase())}</h2>
    <p class="leyenda"><span><span class="mk S" aria-hidden="true">✓</span>Included in the base plan</span><span><span class="mk P" aria-hidden="true">–</span>Optional or partial</span><span><span class="mk N" aria-hidden="true">✕</span>Not available</span></p>
    <div class="tabla-wrap"><table class="comp">
      <caption class="vh">${esc(e.nombre_en)} coverage by insurer</caption>
      <thead><tr><th scope="col">Coverage</th>${comp.companias.map((c) => `<th scope="col"><img src="/${c.logo}" alt="${esc(c.name)} logo" loading="lazy" width="80" height="28">${esc(c.name)}${c.recom ? '<br><span class="recom">★ Recommended</span>' : ''}</th>`).join('')}</tr></thead>
      <tbody>${comp.rows.map((r, i) => `<tr><th scope="row">${esc(filas[i] || r.label)}</th>${r.cells.map((c) => `<td><span class="mk ${c.status}" role="img" aria-label="${c.status === 'S' ? 'Included' : c.status === 'P' ? 'Optional or partial' : 'Not available'}">${c.glyph}</span></td>`).join('')}</tr>`).join('')}</tbody>
    </table></div>
    <p class="nota">For guidance only: coverage is governed by each policy’s terms.</p>
  </div></section>` : '';
    return {
      ruta, alt: p.slug === 'moto' ? null : `/seguros/${p.slug}/`, activo: 'seguros', slug: p.slug,
      title: e.title, description: e.description,
      ld: [{ '@context': 'https://schema.org', '@type': 'Service', '@id': url + '#service', name: `${e.nombre_en} in Colombia`, serviceType: e.nombre_en,
        description: e.intro, url, areaServed: { '@type': 'Country', name: 'Colombia' }, provider: org,
        ...(comp ? { brand: comp.companias.map((c) => ({ '@type': 'Brand', name: c.name })) } : {}) },
        { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Home', item: `${SITE}/en/` },
          { '@type': 'ListItem', position: 2, name: 'Insurance', item: `${SITE}/en/#insurance` },
          { '@type': 'ListItem', position: 3, name: e.nombre_en, item: url }] },
        ...(faq.length ? [faqLd(faq)] : [])],
      body: `
  <section class="hero"><div class="wrap">
    <nav aria-label="Breadcrumb"><ol class="crumbs"><li><a href="/en/">Home</a></li><li><a href="/en/#insurance">Insurance</a></li><li aria-current="page">${esc(e.nombre_en)}</li></ol></nav>
    <h1>${esc(e.h1)}</h1>
    <p class="lead">${esc(e.intro)}</p>
    <div class="ctas">${e.slug_en === 'soat' ? `
      <a class="btn-wa boton-grande" href="/seguros/auto/?soat=1#soat" hreflang="es">Buy SOAT online (form in Spanish)</a>` : ''}
      <a class="btn-wa boton-grande btn-wa-producto" data-seguro="${esc(p.t)}" href="${WA(`Hi Vera Seguros! (English, please) I would like a quote: ${e.nombre_en}.`)}" target="_blank" rel="noopener">${ICON_WA} Get a quote on WhatsApp</a>
      <a class="btn-tel" href="tel:+573156705627">Call: +57 315 670 5627</a>
    </div>
  </div></section>
${tabla}
  <section class="block alt"><div class="wrap grid-2">
    <div>
      <h2>What does it cover?</h2>
      <ul class="lista">${(e.coberturas || []).map((c) => `<li>${esc(c)}</li>`).join('')}</ul>
      ${e.nota ? `<p class="nota">${esc(e.nota)}</p>` : ''}
    </div>
    <aside style="display:flex;flex-direction:column;gap:20px">
      <div class="card"><h3>Who is it for?</h3><ul>${(e.ideal || []).map((i) => `<li>${esc(i)}</li>`).join('')}</ul></div>
      <div class="card"><h3>Companies that offer it</h3>
        <div class="logos">${p.logos.map((l) => `<img src="/${l}" alt="${esc(l.split('/').pop().replace('.png', '').replace(/-/g, ' '))}" loading="lazy" width="64" height="22">`).join('')}</div></div>
    </aside>
  </div></section>
${faq.length ? faqSec(`${e.nombre_en}: frequently asked questions`, faq) : ''}
  ${hermanos.length ? `<section class="block${faq.length ? ' alt' : ''}" aria-labelledby="h-rel"><div class="wrap">
    <h2 id="h-rel">More ${esc((CAT_EN[p.cat] || 'insurance').toLowerCase())}</h2>
    <ul class="relacionados">${hermanos.map((h) => `<li><a href="/en/insurance/${SEO_EN[h.slug].slug_en}/">${esc(SEO_EN[h.slug].nombre_en)}</a></li>`).join('')}</ul>
  </div></section>` : ''}
${cta(`Interested in ${e.nombre_en.toLowerCase()}?`, `Hi Vera Seguros! (English, please) I would like a quote: ${e.nombre_en}.`, `Get a ${e.nombre_en.toLowerCase()} quote`, 'btn-wa-producto-cta')}
`,
    };
  });

  // ================= COMPAÑÍAS y NOSOTROS =================
  // Mismas aseguradoras y portales de pago que /Companias.dc.html.
  const CIAS = [
    ['SURA', 'sura', 'https://pagos.segurossura.com.co/'],
    ['Seguros Bolívar', 'bolivar', 'https://www.segurosbolivar.com/medios-de-pago/pago-en-linea'],
    ['Allianz', 'allianz', 'https://www.allianz.co/clientes/todos-los-clientes/pagos.html'],
    ['AXA Colpatria', 'axa-colpatria', 'https://www.axacolpatria.co/pagosenlinea/opcionespago'],
    ['Coomeva Medicina Prepagada', 'coomeva', null],
    ['Mapfre', 'mapfre', 'https://cotiza.mapfre.com.co/pagosWeb/'],
    ['Seguros Mundial', 'mundial', 'https://www.segurosmundial.com.co/pagos/'],
    ['HDI Seguros', 'hdi', 'https://portal.cliente.hdiseguros.com.co/'],
    ['SBS Seguros', 'sbs', 'https://www.sbseguros.co/servicio-al-cliente/alternativas-pagos'],
    ['Aseguradora Solidaria', 'solidaria', 'https://aseguradorasolidaria.com.co/realiza-tus-pagos'],
    ['Seguros del Estado', 'estado', 'https://portaldepago.segurosdelestado.com/seleccionar-recibo'],
    ['Chubb', 'chubb', 'https://www.chubb.com/co-es/servicios-en-linea/pagos-en-linea.html'],
    ['Zurich', 'zurich', 'https://web.zurichseguros.com.co/zcc-pp-web-app/'],
    ['EMI', 'emi', 'https://pagosenlinea.grupoemi.com/pago/colombia'],
    ['Assist Card', 'assist-card', 'https://www.assistcard.com/co'],
    ['Seguros Qualitas', 'qualitas', 'https://www.qualitascolombia.com.co/pago-de-poliza'],
  ];
  const companias = {
    ruta: '/en/insurers/', alt: '/Companias.dc.html', activo: 'companias',
    title: 'Insurance companies in Colombia we work with',
    description: 'SURA, Bolívar, Allianz, AXA Colpatria, Coomeva, Mapfre and more: the Colombian insurers Vera Seguros compares for you, with links to pay your policy online.',
    ld: [{ '@context': 'https://schema.org', '@type': 'WebPage', name: 'Insurance companies we work with', url: `${SITE}/en/insurers/`, inLanguage: 'en', about: org }],
    body: `
  <section class="hero"><div class="wrap">
    <h1>Insurance companies we work with</h1>
    <p class="lead">We compare options from Colombia’s leading insurers to find the right one for your needs and budget.</p>
  </div></section>
  <section class="block alt"><div class="wrap">
    <h2>Insurers and online payment</h2>
    <ul class="relacionados">${CIAS.map(([n, logo, pay]) => `<li>${pay ? `<a href="${pay}" target="_blank" rel="noopener">` : '<span>'}<img src="/assets/lg/${logo}.png" alt="" width="64" height="22" loading="lazy"> ${esc(n)}${pay ? ' — pay online</a>' : '</span>'}</li>`).join('')}</ul>
    <p class="nota">Available insurers depend on the type of insurance and each company’s underwriting. Vera Seguros is an insurance agency (intermediary), not an insurer. Logos belong to their owners.</p>
  </div></section>
${cta('Not sure which insurer to choose?', 'Hi Vera Seguros! (English, please) I would like to compare insurance options.', 'Compare options on WhatsApp', 'btn-wa-companias')}
`,
  };
  const nosotros = {
    ruta: '/en/about/', alt: '/Nosotros.dc.html', activo: 'nosotros',
    title: 'About Vera Seguros: 20+ years of insurance advice',
    description: 'Vera Seguros is an independent insurance agency serving all of Colombia: 20+ years, 7,000+ policies managed and 100+ companies that trust us.',
    ld: [{ '@context': 'https://schema.org', '@type': 'AboutPage', name: 'About Vera Seguros', url: `${SITE}/en/about/`, inLanguage: 'en', about: org }],
    body: `
  <section class="hero"><div class="wrap">
    <h1>About Vera Seguros</h1>
    <p class="lead">An independent insurance agency, based in Medellín and serving all of Colombia, that helps people, families and businesses protect what they value most.</p>
  </div></section>
  <section class="block alt"><div class="wrap grid-2">
    <div>
      <h2>Our story</h2>
      <ul class="lista">
        <li><strong>2004 —</strong> Olga starts as an insurance advisor, building trust one conversation at a time.</li>
        <li><strong>2016 —</strong> The agency is formally founded, now led by her children.</li>
        <li><strong>Today —</strong> An established agency with the same purpose: honest, close advice.</li>
      </ul>
    </div>
    <aside class="card"><h3>In numbers</h3><ul>
      <li>20+ years of experience</li><li>100+ companies trust us</li><li>7,000+ policies managed</li><li>50+ insurance options</li>
    </ul></aside>
  </div></section>
${cta('Let’s talk about your insurance', 'Hi Vera Seguros! (English, please) I would like advice.', 'Talk to us on WhatsApp', 'btn-wa-nosotros')}
`,
  };

  return [inicio, salud, ...productosEn, companias, nosotros];
}
