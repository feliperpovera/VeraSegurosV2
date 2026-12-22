// Precios reales de todo riesgo para carro: cotizaciones hechas en veraseguros.com (Agentemotor).
// Sin motos, sin planes por kilómetro, sin renovaciones ni cotizaciones por debajo de Fasecolda. De cada cotización se toma
// el plan más barato de cada aseguradora en cada nivel; luego la mediana. Consulta para actualizar: tools/precios-autos.sql.
// brecha: para el mismo carro, cuánto MENOS cuesta el Premium más barato que el más caro (mediana de nBrecha cotizaciones con 3+ aseguradoras).
export const PRECIOS_AUTOS = {
  desde: '21 de octubre', hasta: '22 de diciembre de 2026', isoDesde: '2026-10-21', isoHasta: '2026-12-22', n: 204,
  brecha: 56, veces: '2,3', brechaPesos: 2903510, nBrecha: 186,
  niveles: [['Premium', 3363416], ['Esencial', 2193112], ['Básica', 1200935]],
  // Solo aseguradoras con 30 o más carros. HDI incluye Liberty (así llega de Agentemotor).
  premium: [['Seguros del Estado', 2435629, 39], ['Qualitas', 2679958, 173], ['HDI', 2933582, 154], ['Zurich', 2982762, 71], ['Bolívar', 3335357, 140],
    ['MAPFRE', 3513093, 147], ['Allianz', 3549771, 160], ['AXA Colpatria', 3581380, 137], ['SBS', 3858008, 128], ['SURA', 4258690, 176]],
  // [valor Fasecolda del carro, carros, Básica, Esencial, Premium]
  valor: [['Menos de $40 millones', 41, 1022648, 1735409, 2451223], ['$40 a $70 millones', 58, 1107787, 2035750, 3069543],
    ['$70 a $120 millones', 65, 1249379, 2192502, 3312720], ['$120 millones o más', 40, 2009141, 3785471, 6335429]],
  // Estudio: precio Premium típico de cada carro (mediana de sus ofertas) y luego mediana del grupo. [grupo, carros, precio]
  ciudad: [['Bogotá', 84, 2702801], ['Medellín', 52, 4431645]],
  edad: [['Menos de 30 años', 34, 4276229], ['30 a 44 años', 93, 3813146], ['45 a 59 años', 50, 2946162], ['60 años o más', 26, 2376918]],
  // Misma aseguradora, plan Premium: [aseguradora, Bogotá, Medellín]
  ciudadAseg: [['SURA', 3250672, 5455330], ['MAPFRE', 2594212, 5464970], ['Allianz', 2595544, 4706628], ['Qualitas', 2298839, 3736392], ['HDI', 2815356, 3020489]],
  // Coberturas más frecuentes del plan Premium en esas cotizaciones: [aseguradora, responsabilidad civil, deducible daños parciales, carro de reemplazo]
  cob: [['Allianz', '$5.000 millones', '1 SMMLV', 'Hasta 20 días'], ['Zurich', '$5.000 millones', '1 SMMLV', '20 días (pérdida total por daños)'], ['HDI', '$4.400 millones', '1 SMMLV', 'Hasta 21 días'],
    ['SURA', '$4.100 millones', '1 SMMLV', 'Hasta 20 días'], ['Bolívar', '$4.000 millones', '0,8 SMMLV', 'Hasta 30 días'], ['MAPFRE', '$4.000 millones', '$1.200.000', '15 días (pérdida total)'],
    ['Qualitas', '$4.000 millones', '$1.400.000', 'Hasta 20 días'], ['AXA Colpatria', '$4.000 millones', '1 SMMLV', 'Hasta 20 días'], ['SBS', '$3.000 millones', '1 SMMLV', '15 días (pérdida total)'], ['Seguros del Estado', '$4.000 millones', '1 SMMLV', 'Hasta 20 días']],
  motos: { n: 31, premium: 1048741 },
};

const peso = (n) => '$' + n.toLocaleString('es-CO');

export function preciosAutosHTML(h = 'h2') {
  const P = PRECIOS_AUTOS;
  const fila = ([a, v]) => `<tr><th scope="row">${a}</th><td>${peso(v)}</td></tr>`;
  return `<${h} id="h-precios">Precios reales del seguro todo riesgo para carro en 2026</${h}>
    <p>Para el mismo carro, el plan Premium más barato cuesta normalmente <strong>${P.brecha}% menos</strong> que el más caro: unos <strong>${peso(P.brechaPesos)} al año</strong> de diferencia (mediana de ${P.nBrecha} cotizaciones).</p>
    <div class="tabla-wrap"><table class="dato num">
      <caption class="vh">Precio anual mediano del seguro todo riesgo para carro por nivel de plan</caption>
      <thead><tr><th scope="col">Nivel de plan</th><th scope="col">Precio anual (mediana)</th></tr></thead>
      <tbody>${P.niveles.map(fila).join('')}</tbody>
    </table></div>
    <div class="tabla-wrap"><table class="dato num">
      <caption class="vh">Precio anual mediano del plan Premium por aseguradora</caption>
      <thead><tr><th scope="col">Aseguradora (plan Premium)</th><th scope="col">Precio anual (mediana)</th></tr></thead>
      <tbody>${P.premium.map(fila).join('')}</tbody>
    </table></div>
    <p class="fuente">Fuente: ${P.n} carros distintos cotizados en veraseguros.com entre el ${P.desde} y el ${P.hasta}, sobre todo en Bogotá y Medellín. Precio anual total que entregó cada aseguradora; mediana por nivel y por aseguradora. Sin planes por kilómetro. Es una muestra de dos meses: tu precio depende de tu carro, tu ciudad y tu perfil. Para saberlo, cotiza con tu placa.</p>`;
}

// Versión comparador para /seguros/auto/: logos y barras, texto mínimo. Sigue siendo una tabla (accesible e indexable).
const LG = { HDI: 'hdi', Qualitas: 'qualitas', SBS: 'sbs', 'Bolívar': 'bolivar', Zurich: 'zurich', Allianz: 'allianz', 'AXA Colpatria': 'axa-colpatria', SURA: 'sura', MAPFRE: 'mapfre', 'Seguros del Estado': 'estado' };
const logo = (a) => `<img src="/assets/lg/s/${LG[a]}.png" alt="${a}" width="76" height="28">`;
export function comparadorAutosHTML() {
  const P = PRECIOS_AUTOS, max = Math.max(...P.premium.map((x) => x[1]));
  return `<h2 id="h-precios">${P.brecha}% menos, para el mismo carro</h2>
      <p class="cmp-s">De la aseguradora más cara a la más económica.</p>
      <table class="cmp"><caption>Precio anual mediano, plan Premium</caption><thead class="vh"><tr><th scope="col">Aseguradora</th><th scope="col">Precio anual</th></tr></thead>
      <tbody>${P.premium.map(([a, v], i) => `<tr${i ? '' : ' class="min"'}><th scope="row">${logo(a)}</th><td><span class="cmp-b"><i style="width:${Math.round(v / max * 100)}%"></i></span><b>${peso(v)}</b></td></tr>`).join('')}</tbody></table>
      <p class="cmp-f">${P.n} cotizaciones reales, ${P.desde} a ${P.hasta}. El ${P.brecha}% compara las ofertas Premium de un mismo carro (mediana de ${P.nBrecha}); la tabla, la mediana de cada aseguradora. Los planes no son idénticos y tu precio depende de tu perfil.</p>`;
}
// Igual que comparadorAutosHTML, en inglés (página /en/insurance/car-insurance/).
export function comparadorAutosHTMLEn() {
  const P = PRECIOS_AUTOS, max = Math.max(...P.premium.map((x) => x[1]));
  const cop = (n) => 'COP ' + n.toLocaleString('en-US');
  return `<h2 id="h-precios">${P.brecha}% less, for the same car</h2>
      <p class="cmp-s">From the most expensive insurer to the cheapest.</p>
      <table class="cmp"><caption>Median annual price, Premium plan</caption><thead class="vh"><tr><th scope="col">Insurer</th><th scope="col">Annual price</th></tr></thead>
      <tbody>${P.premium.map(([a, v], i) => `<tr${i ? '' : ' class="min"'}><th scope="row">${logo(a)}</th><td><span class="cmp-b"><i style="width:${Math.round(v / max * 100)}%"></i></span><b>${cop(v)}</b></td></tr>`).join('')}</tbody></table>
      <p class="cmp-f">${P.n} real quotes, ${P.isoDesde} to ${P.isoHasta}. The ${P.brecha}% compares Premium offers for the same car (median of ${P.nBrecha}); the table shows each insurer’s median. Plans are not identical and your price depends on your profile.</p>`;
}
export const nivelesAutosHTML = () => `<div class="grid-3 niv3">${[['Premium', 'El plan más completo'], ['Esencial', 'El plan intermedio'], ['Básica', 'El plan de entrada']].map(([n, d]) => `<div class="card"><h3>${n}</h3><p>${d}</p><b>${peso(PRECIOS_AUTOS.niveles.find((x) => x[0] === n)[1])}</b><small>al año, mediana</small></div>`).join('')}</div>`;
export const tablaValorHTML = () => `<div class="tabla-wrap"><table class="dato num"><caption class="vh">Precio anual mediano del seguro todo riesgo según el valor del carro</caption>
      <thead><tr><th scope="col">Valor del carro (Fasecolda)</th><th scope="col">Básica</th><th scope="col">Esencial</th><th scope="col">Premium</th></tr></thead>
      <tbody>${PRECIOS_AUTOS.valor.map(([g, n, b, e, p]) => `<tr><th scope="row">${g} <small>(${n} carros)</small></th><td>${peso(b)}</td><td>${peso(e)}</td><td>${peso(p)}</td></tr>`).join('')}</tbody></table></div>`;
export const tablaCobHTML = () => `<div class="tabla-wrap"><table class="dato num"><caption class="vh">Comparativo de aseguradoras de autos en Colombia, plan Premium</caption>
      <thead><tr><th scope="col">Aseguradora</th><th scope="col">Precio anual (mediana)</th><th scope="col">Responsabilidad civil</th><th scope="col">Deducible daños parciales</th><th scope="col">Carro de reemplazo</th></tr></thead>
      <tbody>${PRECIOS_AUTOS.premium.map(([a, v]) => { const c = PRECIOS_AUTOS.cob.find((x) => x[0] === a); return `<tr><th scope="row">${a}</th><td>${peso(v)}</td><td>${c[1]}</td><td>${c[2]}</td><td>${c[3]}</td></tr>`; }).join('')}</tbody></table></div>`;
export const metodoAutos = () => { const P = PRECIOS_AUTOS; return `${P.n} carros distintos cotizados en veraseguros.com, del ${P.desde} al ${P.hasta}, sobre todo en Bogotá y Medellín. Precio anual total que entregó cada aseguradora; mediana. Sin motos ni planes por kilómetro. Es una muestra de quienes cotizaron con nosotros: sirve como referencia, no reemplaza tu cotización.`; };
export const pesoA = peso;
export const datasetAutos = (url, SITE) => ({ '@context': 'https://schema.org', '@type': 'Dataset', name: 'Precios del seguro todo riesgo para carro en Colombia 2026', description: `Medianas de precio anual por nivel de plan, aseguradora y valor del carro. ${metodoAutos()}`, url, inLanguage: 'es-CO', isAccessibleForFree: true, license: 'https://creativecommons.org/licenses/by/4.0/',
  temporalCoverage: `${PRECIOS_AUTOS.isoDesde}/${PRECIOS_AUTOS.isoHasta}`, dateModified: PRECIOS_AUTOS.isoHasta, spatialCoverage: { '@type': 'Place', name: 'Colombia' }, creator: { '@type': 'Organization', '@id': `${SITE}/#organization`, name: 'Vera Seguros' }, variableMeasured: ['Precio anual en pesos colombianos', 'Nivel de plan', 'Aseguradora', 'Valor Fasecolda del vehículo'], measurementTechnique: 'Mediana de cotizaciones reales' });
