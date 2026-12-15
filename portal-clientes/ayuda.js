"use strict";
/* Líneas de las aseguradoras e instructivos para reclamar.
   Números tomados de la página oficial de cada compañía (campo "fuente"), revisados el 15-dic-2026.
   Si una compañía cambia un número, se corrige aquí y sube AYUDA_REVISADO. */
const AYUDA_REVISADO = "15 de diciembre de 2026";
// salud / arl: línea propia de ese ramo, si la compañía la tiene
// marca: código corto desde celular · linea: gratuita nacional · ciudad: [ciudad, número] · wa: WhatsApp · nota · fuente: página para reclamar
const LINEAS = {
  sura: { marca: "#888", linea: "01 8000 518 888", ciudad: [["Medellín", "604 437 8888"], ["Bogotá", "601 437 8888"], ["Cali", "602 437 8888"]], wa: "315 275 7888", fuente: "https://www.sura.co/seguros/centro-de-ayuda",
    arl: { linea: "01 8000 511 414", ciudad: [["Medellín", "604 444 4578"], ["Bogotá", "601 405 5911"], ["Cali", "602 380 8938"]], fuente: "https://www.sura.co/arl/accidente-de-trabajo/reporte" } },
  bolivar: { marca: "#322", linea: "01 8000 123 322", ciudad: [["Bogotá", "601 312 2122"]], wa: "322 332 2322", fuente: "https://www.segurosbolivar.com/canales-de-atencion" },
  allianz: { marca: "#265", linea: "01 8000 513 500", ciudad: [["Bogotá", "601 594 1133"]], fuente: "https://www.allianz.co/contacto/lineas-de-atencion.html" },
  axa: { marca: "#247", linea: "01 8000 512 620", ciudad: [["Bogotá", "601 423 5757"]], salud: { linea: "01 8000 515 750", ciudad: [["Bogotá", "601 423 5750"]] }, fuente: "https://www.axacolpatria.co/en/sac/contactanos" },
  hdi: { marca: "#224", linea: "01 8000 113 390", ciudad: [["Bogotá", "601 307 7050"]], wa: "316 482 1802", fuente: "https://www.hdiseguros.com.co/siniestros/informacion-de-siniestros" },
  sbs: { marca: "#360", linea: "01 8000 911 360", wa: "322 886 1010", fuente: "https://www.sbseguros.co/indemnizaciones/documentos" },
  mapfre: { marca: "#624", linea: "01 8000 519 991", ciudad: [["Bogotá", "601 307 7024"]], fuente: "https://www.mapfre.com.co/contacto/canales-aviso-de-siniestros/" },
  zurich: { marca: "#723", linea: "01 8000 112 723", ciudad: [["Bogotá", "601 518 8482"]], wa: "315 768 6083", fuente: "https://www.zurichseguros.com.co/atencion-de-siniestros" },
  mundial: { marca: "#935", linea: "01 8000 111 935", ciudad: [["Bogotá", "601 327 4712"]], fuente: "https://www.segurosmundial.com.co/portal-de-reclamaciones/" },
  estado: { marca: "#388", linea: "01 8000 123 010", ciudad: [["Bogotá", "601 744 3900"]], fuente: "https://www.segurosdelestado.com/pages/RadicaciondeSiniestros-" },
  solidaria: { marca: "#789", linea: "01 8000 512 021", ciudad: [["Bogotá", "601 291 6868"]], fuente: "https://aseguradorasolidaria.com.co/contactanos/preguntas-frecuentes.aspx" },
  qualitas: { marca: "#963", linea: "01 8000 189 873", ciudad: [["Bogotá", "601 657 9650"]], nota: "Marca la opción 1 para reportar un siniestro.", fuente: "https://www.qualitascolombia.com.co/que-hacer-en-caso-de-accidente" },
  assist: { linea: "01 800 011 2773", ciudad: [["Bogotá", "601 638 2120"]], nota: "Si estás fuera de Colombia, busca el teléfono del país en assistcard.com/listadotelefonico.", fuente: "https://www.assistcard.com/co/contactanos-colombia" },
};

const AVISO_LEY = "La ley te da 3 días desde que conoces el hecho para avisarle a la aseguradora (Código de Comercio, art. 1075). Tu póliza puede dar más plazo, nunca menos.";
// Orden: gana el primer patrón que coincida con el ramo.
const INSTRUCTIVOS = [
  { ramo: /soat/i, titulo: "Cómo usar tu SOAT", pasos: [
      "Si hay heridos, llama al 123 y pide ambulancia.",
      "Lleva al herido a la clínica u hospital más cercano: están obligados a atenderlo y no necesita autorización.",
      "Muestra el SOAT o la placa del vehículo. La clínica le cobra directamente a la aseguradora, no a ti.",
      "Por incapacidad permanente, muerte o gastos funerarios, la reclamación la presentas tú o tu familia ante la aseguradora."],
    docs: ["Cédula del lesionado", "Placa o número del SOAT", "Historia clínica", "Registro civil de defunción, si hubo fallecimiento"], sinPlazo: true,
    ojo: "El SOAT solo cubre a las personas. No paga daños de vehículos." },
  { ramo: /auto|moto/i, titulo: "Cómo reclamar por tu vehículo", pasos: [
      "Revisa que todos estén bien. Si hay heridos, llama al 123 y no muevas los vehículos.",
      "Llama a tu aseguradora desde el lugar: te orientan y te envían grúa o abogado si tu plan los incluye.",
      "Toma fotos de lejos, de cerca, de las placas y de los daños. Si solo hubo latas, mueve el carro después de las fotos.",
      "Anota nombre, cédula, celular, placa y aseguradora del otro conductor.",
      "Radica la reclamación y espera la autorización antes de reparar."],
    docs: ["Cédula y licencia de conducción", "Tarjeta de propiedad", "Fotos del accidente", "Informe de tránsito, si lo hubo", "Denuncia ante la Fiscalía, si fue hurto"],
    ojo: "No aceptes la culpa ni firmes acuerdos de pago sin hablar antes con la aseguradora. Si fue hurto, llama al 123 y a la aseguradora de inmediato." },
  { ramo: /salud/i, titulo: "Cómo usar tu seguro de salud", pasos: [
      "En una emergencia vital, ve a la clínica más cercana o llama al 123.",
      "Llama a la línea de tu aseguradora para autorizar la urgencia. Si no pudiste antes, avisa dentro de las 24 horas siguientes.",
      "Para citas, exámenes y cirugías programadas, usa el directorio médico y pide la autorización antes.",
      "Si pagaste de tu bolsillo, pide el reembolso en la app o la página de la aseguradora."],
    docs: ["Factura original a tu nombre", "Orden médica", "Resultados e historia clínica", "Certificación de tu cuenta bancaria"], sinPlazo: true,
    ojo: "El reembolso depende de tu plan. En los planes de red cerrada normalmente solo aplica para urgencias." },
  { ramo: /vida|renta/i, titulo: "Cómo reclamar el seguro de vida", pasos: [
      "Confirma qué pasó y si está cubierto: fallecimiento, invalidez, enfermedad grave, hospitalización o incapacidad.",
      "Avisa a la aseguradora por la línea o por su página.",
      "Reúne los documentos según el caso y radica la reclamación. Guarda el número de radicado.",
      "La aseguradora paga a los beneficiarios o a ti, según la cobertura."],
    docs: ["Cédula del asegurado y de los beneficiarios", "Registro civil de defunción, si hubo fallecimiento", "Historia clínica", "Calificación de invalidez o incapacidad médica, según el caso", "Certificación bancaria"],
    ojo: "Cuéntale a tu familia que tienes este seguro y dónde está la póliza: son ellos quienes reclaman." },
  { ramo: /arrend/i, titulo: "Cómo reclamar el seguro de arrendamiento", pasos: [
      "Reporta la mora del inquilino apenas deje de pagar. La póliza fija un plazo corto para hacerlo.",
      "Entrega el contrato y el detalle de lo que debe.",
      "No recibas pagos ni hagas acuerdos con el inquilino sin avisarle a la aseguradora.",
      "Si hay daños o servicios sin pagar, repórtalos al recibir el inmueble, con fotos."],
    docs: ["Contrato de arrendamiento", "Detalle de los cánones en mora", "Facturas de servicios públicos", "Inventario y fotos del inmueble"] },
  { ramo: /hogar/i, titulo: "Cómo reclamar por tu hogar", pasos: [
      "Ponte a salvo. Si hay fuego, gas o ladrones, llama al 123.",
      "Evita que el daño crezca: cierra el agua, la luz o el gas si es seguro.",
      "Toma fotos y videos antes de limpiar. No botes lo dañado hasta que la aseguradora lo vea.",
      "Llama a tu aseguradora. Para plomero, cerrajero o electricista, pide la asistencia del hogar.",
      "Pide cotizaciones de la reparación y espera la autorización."],
    docs: ["Cédula", "Fotos y videos del daño", "Lista de lo perdido o dañado con su valor", "Facturas o cotizaciones", "Denuncia, si fue hurto"] },
  { ramo: /cumplim|cauci|garant/i, titulo: "Cómo funciona la reclamación de cumplimiento", pasos: [
      "La reclama quien contrató (el beneficiario), no quien compró la póliza.",
      "Si eres el contratante, avisa del incumplimiento a la aseguradora con las pruebas y el valor del perjuicio.",
      "Si eres el contratista y recibes un requerimiento, escríbele a tu asesor el mismo día. Aún puedes evitar la reclamación.",
      "Responde dentro de los plazos del contrato y guarda copia de todo."],
    docs: ["Contrato y otrosíes", "Póliza y anexos", "Requerimientos y respuestas", "Actas, informes y pruebas del incumplimiento", "Cálculo del perjuicio"] },
  { ramo: /responsab|\brc\b/i, titulo: "Cómo reclamar por responsabilidad civil", pasos: [
      "Atiende primero a las personas afectadas. Si hay heridos, llama al 123.",
      "Avisa a la aseguradora apenas alguien te reclame o te llegue una carta, citación o demanda.",
      "No aceptes la culpa ni ofrezcas pagos sin autorización de la aseguradora.",
      "Entrega los documentos y las pruebas de lo ocurrido."],
    docs: ["Relato de los hechos", "Reclamación, citación o demanda recibida", "Datos de los afectados y testigos", "Fotos y soportes del valor del daño"],
    ojo: "Las citaciones y demandas tienen plazos cortos. Envíalas el mismo día que lleguen." },
  { ramo: /viaje/i, titulo: "Cómo usar tu asistencia en viaje", pasos: [
      "Llama a la central de asistencia antes de ir al médico. Ellos coordinan la atención.",
      "Ten a la mano tu pasaporte y el número de voucher o póliza.",
      "Si era una urgencia y no pudiste llamar, atiéndete y avisa apenas puedas.",
      "Al volver, pide el reembolso de lo que pagaste con sus soportes."],
    docs: ["Pasaporte con sellos o tiquetes", "Voucher o póliza", "Historia clínica", "Facturas originales", "Reporte de la aerolínea, si fue equipaje o vuelo"], sinPlazo: true },
  { ramo: /\barl\b|riesgos? laboral/i, titulo: "Qué hacer en un accidente de trabajo", pasos: [
      "Atiende al trabajador. Si es grave, llama al 123.",
      "Llama a la ARL para que indique a qué clínica ir.",
      "El empleador reporta el accidente a la ARL y a la EPS dentro de los 2 días hábiles siguientes.",
      "Guarda las incapacidades y los soportes de la atención."],
    docs: ["Reporte de accidente de trabajo (FURAT)", "Cédula del trabajador", "Historia clínica", "Incapacidades"], sinPlazo: true },
  { ramo: /empres|pyme|todo riesgo|incend|transp|maquin|cyber/i, titulo: "Cómo reclamar por tu empresa", pasos: [
      "Protege a las personas y evita que el daño crezca. En emergencias, llama al 123.",
      "Toma fotos y videos. No muevas ni botes lo dañado hasta que la aseguradora lo autorice.",
      "Avisa a la aseguradora y a tu asesor el mismo día. Puede enviar un ajustador.",
      "Entrega el valor de lo perdido con sus soportes contables."],
    docs: ["Relato de los hechos", "Cámara de comercio y RUT", "Fotos y videos", "Facturas, inventarios y cotizaciones", "Denuncia, si fue hurto"] },
  { ramo: /./, titulo: "Cómo reclamar", pasos: [
      "Ponte a salvo. En emergencias, llama al 123.",
      "Avisa a tu aseguradora lo antes posible.",
      "Guarda fotos, facturas y todo lo que demuestre lo que pasó y cuánto vale.",
      "Radica la reclamación y guarda el número de radicado."],
    docs: ["Cédula", "Número de póliza", "Relato de los hechos", "Fotos, facturas y soportes"] },
];
const instructivoDe = (ramo) => INSTRUCTIVOS.find((x) => x.ramo.test(ramo || "Seguro"));
