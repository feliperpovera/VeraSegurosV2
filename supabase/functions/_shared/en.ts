// Correos al cliente en inglés cuando cotizó en inglés (datos.idioma = "en", Felipe 2026-12-23).
// El correo se arma en español y aquí se traduce: primero las frases propias de los correos, luego el mismo diccionario del cotizador.
// Si cambias un texto de un correo al cliente, cambia aquí su traducción: tools/prueba-correos-en.mjs falla si queda español.
// deno-lint-ignore-file
import "../../../cotizador-de-autos/i18n-en.js";
const LEGAL = " Vera Asesores Ltda., NIT 901.039.892-0, Medellín.";
const SIGLAS = " SMMLV or SMLMV: current legal monthly minimum wage in Colombia. SMDLV or SMLDV: current legal daily minimum wage.";
const veh = (v: string) => v.replace(/^(?:tu |la )?(?:vehículo de )?placa (.*)$/, "plate $1").replace(/^(?:tu )?vehículo 0 km$/, "your new vehicle");
const F: [RegExp, any][] = [
  // Código
  [/^(\d+) es tu código para ver tus precios · Vera Seguros$/, "$1 is your code to see your prices · Vera Seguros"],
  [/^Tu código para ver los precios de tu seguro todo riesgo:$/, "Your code to see your all-risk insurance prices:"],
  [/^Vence en (\d+) minutos y sirve una sola vez\. Si no lo pediste, ignora este correo\. .*$/, "It expires in $1 minutes and works only once. If you didn’t request it, ignore this email. Vera Seguros will never ask you for this code by phone or WhatsApp."],
  // Propuesta y cierre de 24 h
  [/^(.*), tus ofertas de seguro todo riesgo para (.*)$/, (_: string, n: string, v: string) => `${n}, your all-risk insurance offers for ${veh(v)}`],
  [/^(.*), no pierdas la oferta de tu seguro todo riesgo$/, "$1, don’t miss your all-risk insurance offer"],
  [/^Tus mejores precios de seguro todo riesgo, listos para comparar\.$/, "Your best all-risk insurance prices, ready to compare."],
  [/^Tus precios siguen disponibles\. Te ayudamos a elegir sin costo\.$/, "Your prices are still available. We help you choose at no cost."],
  [/^(.*), tus ofertas están listas$/, "$1, your offers are ready"],
  [/^(.*), no pierdas esta oportunidad$/, "$1, don’t miss this opportunity"],
  [/^Seguro todo riesgo · (.*)$/, (_: string, v: string) => `All-risk insurance · ${veh(v)}`],
  [/^Comparamos las aseguradoras por ti\. Estas son las mejores opciones:$/, "We compared the insurers for you. These are the best options:"],
  [/^Tus precios todavía están disponibles\. Un asesor te ayuda a elegir, sin costo:$/, "Your prices are still available. An advisor helps you choose, at no cost:"],
  [/^★ PROPUESTA ESTRELLA · el mejor precio en Premium$/, "★ TOP PICK · the best Premium price"],
  [/^Mejor precio · Básica$/, "Best price · Basic"], [/^Mejor precio · Esencial$/, "Best price · Essential"],
  [/^Asegura un valor por confirmar$/, "Insured value to be confirmed"], [/^un valor por confirmar$/, "a value to be confirmed"],
  [/^\+ Ver detalle de la póliza$/, "+ See policy details"],
  [/^Hablar por WhatsApp$/, "Chat on WhatsApp"], [/^Llamar a un asesor$/, "Call an advisor"], [/^Ver mi propuesta en PDF$/, "See my proposal as PDF"],
  [/^Te acompañamos en la expedición, sin costo\.$/, "We help you get the policy issued, at no cost."],
  [/^Recibes este correo porque cotizaste en veraseguros\.com y autorizaste el contacto sobre tu cotización\..*$/, "You receive this email because you requested a quote at veraseguros.com and agreed to be contacted about it. Prices are subject to inspection and acceptance by each insurer. Covers are translated from Spanish; the Spanish policy wording prevails." + SIGLAS + LEGAL + " To stop receiving emails, reply “no más”."],
  // Valor por debajo de Fasecolda
  [/^, (\d+)% por debajo del valor Fasecolda \($/, ", $1% below the Fasecolda value ("],
  [/^\)\. En pérdida total o hurto recibirías como máximo el valor que asegura cada oferta, menos el deducible\. .*$/, "). In a total loss or theft you would receive at most each offer’s insured value, minus the deductible. Some insurers pay partial damage proportionally and others don’t accept a lower value."],
  // Placa no encontrada
  [/^(.*), te falta un paso para ver los precios de tu seguro$/, "$1, one step left to see your insurance prices"],
  [/^(.*), te falta un paso$/, "$1, one step left"], [/^Te falta un paso$/, "One step left"],
  [/^No encontramos los datos de la placa ?(\S*) en el sistema de las aseguradoras\. .*$/, "We couldn’t find plate $1 in the insurers’ system. We already have all your details: just choose your vehicle’s make, year and version and you’ll see the prices right away, with no new code."],
  [/^Ver mis precios$/, "See my prices"],
  [/^Comparamos SURA, Bolívar, HDI, Allianz, Mapfre y más aseguradoras, y expides en línea sin salir de la página\.$/, "We compare SURA, Bolívar, HDI, Allianz, Mapfre and more insurers, and you get your policy online without leaving the page."],
  [/^Recibes este correo porque empezaste una cotización con Vera Seguros y autorizaste el contacto\..*$/, "You receive this email because you started a quote with Vera Seguros and agreed to be contacted." + LEGAL + " To stop receiving emails, reply “no más”."],
  // Eligió una oferta: faltan documentos
  [/^(.*), completa tus documentos para expedir (.*)$/, "$1, complete your documents to get your $2 policy"],
  [/^(.*), falta un paso para expedir tu póliza$/, "$1, one step left to get your policy"],
  [/^Elegiste$/, "You chose"], [/^por$/, "for"],
  [/^al año para tu (.*)\. Para expedirla, la aseguradora pide:$/, (_: string, v: string) => `per year for ${veh(v)}. To issue it, the insurer asks for:`],
  [/^El formulario SARLAFT \(lo llenas en línea\)$/, "The SARLAFT form (you fill it in online)"], [/^Foto de tu cédula, frente y reverso$/, "Photo of your ID, front and back"],
  [/^Foto de la tarjeta de propiedad$/, "Photo of the vehicle registration card"], [/^Foto de la factura de compra del vehículo$/, "Photo of the vehicle’s purchase invoice"],
  [/^Ten en cuenta:$/, "Please note:"],
  [/^pediste asegurar tu vehículo por (\S+), por debajo del valor Fasecolda \((.*)\)\. Esta oferta asegura$/, "you asked to insure your vehicle for $1, below the Fasecolda value ($2). This offer insures"],
  [/^: en pérdida total o hurto recibirías como máximo ese valor, menos el deducible\. .*$/, ": in a total loss or theft you would receive at most that value, minus the deductible. Some insurers pay partial damage proportionally."],
  [/^Completar mis documentos \(4 min\)$/, "Complete my documents (4 min)"],
  [/^¿Prefieres que te ayudemos\? Responde este correo o escríbenos por$/, "Would you like our help? Reply to this email or write to us on"],
  [/^La expedición está sujeta a la aceptación de la aseguradora, .*$/, "The policy is subject to the insurer’s acceptance, the vehicle inspection where applicable, and payment." + LEGAL],
  // Documentos recibidos
  [/^(.*), tu póliza (.*) quedó en proceso de expedición$/, "$1, your $2 policy is being issued"], [/^(.*), tu póliza quedó en proceso de expedición$/, "$1, your policy is being issued"],
  [/^Recibimos tus datos y documentos para el seguro todo riesgo de tu (.*):$/, (_: string, v: string) => `We received your details and documents for the all-risk insurance for ${veh(v)}:`],
  [/^Esta oferta asegura$/, "This offer insures"],
  [/^\. Valor Fasecolda: (.*)\. En pérdida total o hurto recibirías como máximo el valor asegurado, menos el deducible\.$/, ". Fasecolda value: $1. In a total loss or theft you would receive at most the insured value, minus the deductible."],
  [/^Un asesor de Vera Seguros te contacta para confirmar la inspección .*$/, "A Vera Seguros advisor will contact you to confirm the inspection (if the insurer requires it) and the payment, and to send you the policy."],
  [/^Hablar con mi asesor$/, "Talk to my advisor"],
  // Día 16
  [/^(.*), hoy podemos mejorar el precio de tu seguro todo riesgo$/, "$1, today we may improve the price of your all-risk insurance"],
  [/^Las tarifas cambian: en 2 minutos ves los precios de nuevo, gratis\.$/, "Rates change: see the prices again in 2 minutes, free."],
  [/^Hola (.*),$/, "Hello $1,"],
  [/^Soy Felipe Restrepo, de Vera Seguros\. Hace unos días cotizaste el seguro todo riesgo para (.*)\.$/, (_: string, v: string) => `I’m Felipe Restrepo, from Vera Seguros. A few days ago you requested an all-risk insurance quote for ${veh(v)}.`],
  [/^Las tarifas de las aseguradoras se están moviendo y hoy podemos encontrar una mejor alternativa para ti\.$/, "Insurers’ rates are changing and today we may find a better option for you."],
  [/^Vuelve a cotizar: en 2 minutos ves los precios de 9 aseguradoras, gratis\.$/, "Get a new quote: see prices from 9 insurers in 2 minutes, free."],
  [/^Cotizar de nuevo$/, "Get a new quote"], [/^¿Prefieres que lo haga por ti\?$/, "Would you like me to do it for you?"],
  [/^Escríbeme por WhatsApp$/, "Write to me on WhatsApp"], [/^o responde este correo\.$/, "or reply to this email."], [/^Un abrazo,$/, "Best regards,"],
  [/^Recibes este correo porque cotizaste en veraseguros\.com y autorizaste el contacto\..*$/, "You receive this email because you requested a quote at veraseguros.com and agreed to be contacted. Prices are subject to inspection and acceptance by each insurer." + LEGAL],
  [/^No recibir más correos$/, "Unsubscribe"],
];
export function trCorreo(x: string): string {
  const k = x.replace(/\s+/g, " ").trim(); if (!k) return x;
  for (const [r, v] of F) if (r.test(k)) return x.match(/^\s*/)![0] + k.replace(r, v) + x.match(/\s*$/)![0];
  return (globalThis as any).veraEN(x);
}
// [asunto, html] en el idioma del cliente. Los enlaces abren la página en inglés; el mensaje de WhatsApp sigue en español porque lo lee el equipo.
export function enIdioma(d: any, asunto: string, html: string): [string, string] {
  if (d?.idioma !== "en") return [asunto, html];
  return [trCorreo(asunto), html.replace('lang="es"', 'lang="en"').replaceAll("https://veraseguros.com/seguros/auto/", "https://veraseguros.com/en/insurance/car-insurance/")
    .replace(/>([^<]+)</g, (_, t) => ">" + trCorreo(t) + "<")];
}
