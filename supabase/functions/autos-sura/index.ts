// Seguro de autos SURA directo con la API de SURA (API Center, "Cotización y Expedición movilidad").
// La usa solo la landing de pauta /seguros-autos-sura/. Ciudades, marcas, versiones y SMS siguen en la función autos.
// Secretos: SURA_APIKEY, SURA_ASESOR, SURA_OFICINA, SURA_DNI, SURA_ORG, SURA_CANAL,
//           SURA_COTIZA_URL y SURA_EXPIDE_URL (por defecto el laboratorio api.labsura.com).
// Sin SURA_APIKEY u oficina la página sigue funcionando: guarda el lead, avisa al equipo y responde "pendiente".
// Acciones (POST JSON): cotizar (individual o colectiva), expedir (guarda la solicitud y pide cobrar), pagado (asesor: comprobante → SURA expide), estado.
import { createClient } from "jsr:@supabase/supabase-js@2";
import { credenciales } from "../_shared/credenciales.ts";
import { codigoOk, codigoWaOk } from "../_shared/codigo_wa.ts";

const ORIGENES = ["https://veraseguros.com", "https://www.veraseguros.com", "http://localhost:4173"];
// Primero lo guardado en CRM → APIs propias → API SURA (se relee en cada solicitud), luego los secretos.
let crm: Record<string, string> = {};
const env = (k: string, d = "") => (crm[k] || Deno.env.get(k) || d).trim();
const COTIZA = () => env("SURA_COTIZA_URL", "https://api.labsura.com/apicotizacionmovilidad/v1");
const EXPIDE = () => env("SURA_EXPIDE_URL", "https://api.labsura.com/apiexpedicionmovilidad/v1");
const POR_IP_DIA = 5, TOPE_DIA = 80; // ponytail: límite anti-abuso fijo; ajustar si SURA define cupos
const db = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"));

const txt = (v: unknown, n = 80) => (typeof v === "string" ? v.trim().slice(0, n) : "");
const dig = (v: unknown, n: number) => txt(String(v ?? ""), n * 2).replace(/\D/g, "").slice(0, n);
const sha = async (s: string) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))), (b) => b.toString(16).padStart(2, "0")).join("");
const peso = (n: number) => "$" + Math.round(n).toLocaleString("es-CO");
const esc = (v: unknown) => String(v ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
// DANE municipio (5 dígitos, el que usa el cotizador) → centro poblado de SURA (8) y departamento ("CO05").
const ciudad8 = (c: string) => c.padStart(5, "0") + "000";
const depto = (c: string) => "CO" + c.padStart(5, "0").slice(0, 2);
const lista = () => !!env("SURA_APIKEY") && !!env("SURA_OFICINA");
// Laboratorio = precios de prueba. Al público nunca se le muestran: la página cotiza SURA por Agentemotor (precios reales).
// Para producción basta con poner SURA_COTIZA_URL y SURA_EXPIDE_URL de producción en los secretos.
const PRODUCCION = () => !/labsura/i.test(COTIZA()) && !/labsura/i.test(EXPIDE());

async function sura(url: string, init: RequestInit = {}) {
  const r = await fetch(url, { ...init, signal: AbortSignal.timeout(60_000),
    headers: { "x-apikey": env("SURA_APIKEY"), "content-type": "application/json", accept: "application/json" } });
  const body = await r.json().catch(() => null);
  if (r.status >= 400) console.error(`sura ${url.replace(/^https:\/\/[^/]+/, "")} ${r.status} ${JSON.stringify(body).slice(0, 400)}`);
  return { status: r.status, body };
}

// Reserva (2026-12-16): la página usa WhatsApp o correo. Twilio Verify: el mismo servicio que el cotizador general (el SMS lo envía la función autos).
async function smsOk(tel: string, code: string) {
  if (!code) return false;
  const r = await fetch(`https://verify.twilio.com/v2/Services/${env("TWILIO_VERIFY_SID")}/VerificationCheck`, { method: "POST",
    headers: { authorization: "Basic " + btoa(`${env("TWILIO_SID")}:${env("TWILIO_TOKEN")}`), "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ To: "+57" + tel, Code: code }) });
  return r.ok && (await r.json()).status === "approved";
}

// Empleado activo del CRM (sesión de Supabase Auth): cotiza sin SMS y sin límite por IP, igual que la función autos.
async function empleado(req: Request) {
  const jwt = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!jwt) return null;
  const { data } = await db.auth.getUser(jwt);
  const email = data?.user?.email?.toLowerCase();
  if (!email) return null;
  const { data: e } = await db.from("empleado").select("email,nombre").eq("email", email).eq("activo", true).maybeSingle();
  return e ?? null;
}

// Nombres de los grupos de coberturas que devuelve SURA (cdGrupoCoberturasResultadoTarifa).
const GRUPOS: Record<string, string> = {
  PADanosAlCarroGrp: "Daños al carro", PAHurtoAlCarroGrp: "Hurto", PADanosATerceros: "Responsabilidad civil",
  PACarroDeReemplazo: "Carro de reemplazo", PAAsistencia: "Asistencia", PAAccidentes: "Accidentes personales",
  PAPequenosEventos: "Pequeños eventos", PALlaves: "Llaves", PAViajes: "Viajes",
};
// Solo lo que la página necesita de cada plan.
function plan(x: any) {
  const base = { codigo: txt(x?.plan?.codigoPlan, 10), nombre: txt(x?.plan?.nombrePlan, 80) || "Plan SURA" };
  if (x?.codigoResultado !== "Exitoso" || !Array.isArray(x?.tarifa) || !x.tarifa.length)
    return { ...base, ok: false, tecnico: /ErrorTecnico|ErrorDesconocido/.test(String(x?.codigoResultado ?? "")), motivo: String(x?.mensaje ?? x?.error ?? "No disponible").split("|")[0].replace(/^\d+-ERR-/, "").slice(0, 200) };
  const t0 = x.tarifa[0];
  return { ...base, ok: true, idCotizacion: String(t0.idCotizacion ?? ""), idSolicitud: String(x.idSolicitud ?? ""),
    vigencia: { desde: txt(x.feInicioVigencia, 10), hasta: txt(x.feFinVigencia, 10) },
    valorAsegurado: Number(x.vehiculo?.valorTotalAsegurado ?? x.vehiculo?.valorAsegurado) || 0,
    pagos: x.tarifa.map((t: any) => ({ forma: txt(t.formaDePago?.descripcion, 40).replace(/^\w\s+/, ""), cuotas: Number(t.formaDePago?.numeroCuotas) || 1,
      primaAnual: Number(t.primaAnual) || 0, iva: Number(t.totalImpuesto) || 0, primaTotal: Number(t.primaTotal) || 0, cuota: Number(t.primaFraccionada) || 0 }))
      .filter((g: any, _i: number, a: any[]) => g.cuotas <= 1 || !a.some((h: any) => h.cuotas <= 1)), // póliza digital: solo contado
    coberturas: (t0.coberturasTarifadas ?? []).map((g: any) => ({ grupo: GRUPOS[g.cdGrupoCoberturasResultadoTarifa] ?? String(g.cdGrupoCoberturasResultadoTarifa ?? "").replace(/^PA|Grp$/g, ""),
      items: (g.coberturasResultadoTarifa ?? []).flatMap((c: any) => (c.gruposOpcionesResultadoTarifa ?? []).map((o: any) => ({
        nombre: txt(o.dsGrupoOpcionesResultadoTarifa ?? o.cdGrupoOpcionesResultadoTarifa, 80), valor: txt(o.dsOpcionTarifada ?? o.cdOpcionTarifada, 80) }))) })) };
}
function vehiculoDe(arr: any[]) {
  const v = arr.find((x) => x?.vehiculo)?.vehiculo;
  return v ? { marca: txt(v.dsMarca, 40), linea: txt(v.dsLinea, 60), version: txt(v.dsLineaEspecifica, 80), modelo: txt(String(v.modelo ?? ""), 4), placa: v.placa === "NOPLACA" ? "" : txt(v.placa, 7),
    fasecolda: txt(v.cdFasecolda, 10), valor: Number(v.valorTotalAsegurado ?? v.valorAsegurado) || 0 } : null;
}

async function cotizar(b: any, ip: string, emp: any) {
  const placa = txt(b.placa, 7).toUpperCase().replace(/[^A-Z0-9]/g, "");
  const fasecolda = dig(b.fasecolda, 10), modelo = dig(b.modelo, 4), ceroKm = !!b.ceroKm, colectiva = dig(b.colectiva, 20);
  const tipoDoc = b.tipoDoc === "E" ? "E" : "C", doc = dig(b.doc, 12), ciudad = dig(b.ciudad, 5);
  const nombres = txt(b.nombres, 60).replace(/\s+/g, " "), apellidos = txt(b.apellidos, 60).replace(/\s+/g, " ");
  const nac = /^\d{4}-\d{2}-\d{2}$/.test(b.nacimiento) ? b.nacimiento : "", tel = dig(b.telefono, 10), email = txt(b.email, 120);
  if ((!placa && !(fasecolda && modelo)) || (placa && !/^[A-Z0-9]{5,7}$/.test(placa)) || doc.length < 5 || ciudad.length < 4 || !nombres || !apellidos || !nac
    || !/^3\d{9}$/.test(tel) || !/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(email) || b.acepta !== true) return { status: 400, body: { ok: false, error: "datos" } };
  const cod = dig(b.codigo, 8);
  // Identidad de prueba: código fijo, sin guardar, sin correos y sin llamar a SURA.
  if (!emp && email.toLowerCase() === "pruebas@veraseguros.com" && tel === "3000000000") {
    const { data: k } = await db.from("config_interna").select("v").eq("k", "prueba_codigo").maybeSingle();
    return { status: 200, body: cod && cod === k?.v ? { ok: false, error: "agentemotor", prueba: true } : { ok: false, error: "codigo" } };
  }
  if (!emp && !(b.via === "whatsapp" ? await codigoWaOk(db, tel, cod) : b.via === "correo" ? await codigoOk(db, email.toLowerCase(), cod) : await smsOk(tel, cod))) return { status: 200, body: { ok: false, error: "codigo" } };

  const ip_hash = await sha(ip + new Date().toISOString().slice(0, 10)), desde = new Date(Date.now() - 86_400_000).toISOString();
  const [{ count: mias }, { count: total }] = await Promise.all([
    db.from("sura_cotizacion").select("id", { count: "exact", head: true }).eq("ip_hash", ip_hash).gte("creado", desde),
    db.from("sura_cotizacion").select("id", { count: "exact", head: true }).gte("creado", desde)]);
  if ((!emp && (mias ?? 0) >= POR_IP_DIA) || (total ?? 0) >= TOPE_DIA) return { status: 429, body: { ok: false, error: "limite" } };

  const [n1, ...n2] = nombres.split(" "), [a1, ...a2] = apellidos.split(" ");
  const datos = { placa, fasecolda, modelo, ceroKm, ...(colectiva ? { colectiva } : {}), tipoDoc, doc, ciudad, nombres, apellidos, nac, tel, email, utm: emp ? { source: "crm", medium: "asesor" } : b.utm ?? null, ...(emp ? {} : { codigo_via: b.via === "correo" || b.via === "whatsapp" ? b.via : "sms" }), ...(emp ? { empleado: emp.email, empleado_nombre: emp.nombre } : {}),
    consentimiento: { fecha: new Date().toISOString(), version: "2026-11-27" } };
  const t = crypto.randomUUID().replace(/-/g, "");
  const { data: c, error } = await db.from("sura_cotizacion").insert({ token: t, ip_hash, datos }).select("id").single();
  if (error) { console.error(error); return { status: 500, body: { ok: false } }; }

  if (!emp && (!PRODUCCION() || !lista())) { // público sin API de producción: la página cotiza por Agentemotor (ese flujo avisa al equipo)
    await db.from("sura_cotizacion").update({ estado: "agentemotor" }).eq("id", c.id);
    return { status: 200, body: { ok: false, id: c.id, t, error: "agentemotor" } };
  }
  if (!lista()) { // API aún sin credenciales: lead para el equipo
    await db.from("sura_cotizacion").update({ estado: "pendiente_api" }).eq("id", c.id);
    await correo(`Autos SURA (pauta) SIN API: ${nombres} ${apellidos} · ${placa || "0 km"}`, htmlInterno(datos, [], "La API de SURA aún no está activa: cotízalo manualmente."));
    return { status: 200, body: { ok: false, id: c.id, t, error: "pendiente" } };
  }

  // Colectiva: misma petición más la póliza master vigente (obligatoria en /cotizacion/colectiva).
  const hoy = new Date(Date.now() - 5 * 3_600_000).toISOString().slice(0, 10) + "T00:00:00"; // Bogotá
  const pedir = () => sura(`${COTIZA()}/cotizacion/${colectiva ? "colectiva" : "individual"}`, { method: "POST", body: JSON.stringify({
    ...(colectiva ? { poliza: { numeroPoliza: colectiva, fechaInicioVigencia: hoy } } : {}),
    vehiculo: { placa: placa || null, cdFasecolda: placa ? null : fasecolda, modelo: placa ? null : modelo, cdCiudadCirculacion: ciudad8(ciudad),
      esCeroKm: ceroKm, esBlindado: false, tieneThermoKing: false, tieneGasVehicular: false, valorAccesorios: 0, valorAccesoriosEspeciales: 0 },
    asegurado: { tipoIdentificacion: tipoDoc, numeroIdentificacion: doc, primerNombre: n1, segundoNombre: n2.join(" ") || null, primerApellido: a1,
      segundoApellido: a2.join(" ") || null, fechaNacimiento: nac + "T00:00:00", celular: tel, correoElectronico: email },
    asesor: { cdAsesor: env("SURA_ASESOR", "10146"), cdOficina: env("SURA_OFICINA"), cdOrganizacion: env("SURA_ORG") || null, cdCanal: env("SURA_CANAL") || null, dni: env("SURA_DNI").replace(/^A/i, "") || null }, // SURA responde 500 con la "A" del NIT
  }) });
  const tecnico = (b: any) => (Array.isArray(b) ? b : [b]).some((x: any) => /ErrorTecnico|ErrorDesconocido/.test(String(x?.codigoResultado ?? "")));
  let r = await pedir();
  if (r.status >= 500 || tecnico(r.body)) { await new Promise((ok) => setTimeout(ok, 1500)); const r2 = await pedir(); if (r2.status < 500 && !tecnico(r2.body)) r = r2;
    else if (Array.isArray(r.body) && Array.isArray(r2.body)) { // se queda con lo mejor de cada plan
      const buenos = new Map(r2.body.filter((x: any) => x?.codigoResultado === "Exitoso").map((x: any) => [x.plan?.codigoPlan, x]));
      r = { ...r, body: r.body.map((x: any) => x?.codigoResultado === "Exitoso" ? x : buenos.get(x?.plan?.codigoPlan) ?? x) }; } }
  const arr = Array.isArray(r.body) ? r.body : r.body ? [r.body] : [];
  const clase = String(arr.find((x: any) => x?.vehiculo)?.vehiculo?.dsClase ?? "").toUpperCase();
  const utilitario = /PICK|CAMION(?!ETA)|FURG|CARGA|VOLQ|TRACTO|BUS|UTILIT/.test(clase);
  // Utilitarios y de carga: solo el Plan Utilitarios y Pesados. Particulares: Clásico y Global (y Eléctricos e Híbridos si lo es).
  const v0 = arr.find((x: any) => x?.vehiculo)?.vehiculo ?? {};
  const electrico = /ELE|HIB/i.test(`${v0.cdTipoCombustible ?? ""} ${v0.tipoCombustible ?? ""}`);
  const permitido = (n: string) => utilitario ? /utilitario|pesado/i.test(n) : /cl[aá]sico|global/i.test(n) || (electrico && /el[eé]ctric|h[ií]brid/i.test(n));
  const planes = arr.filter((x: any) => x?.plan && permitido(String(x.plan.nombrePlan ?? ""))).map(plan), vehiculo = vehiculoDe(arr);
  const buenos = planes.filter((p: any) => p.ok);
  // Solo 200 y 400 son respuestas de negocio; 401/403 (llave), 429 (cupo) y 5xx son fallas nuestras o de SURA.
  const estado = buenos.length ? "cotizada" : (r.status === 200 || r.status === 400) && !(planes.length && planes.every((p: any) => p.tecnico)) ? "sin_planes" : "error";
  await db.from("sura_cotizacion").update({ estado, planes, respuesta: r.body }).eq("id", c.id);
  await correo(`Autos SURA (${emp ? "CRM" : "pauta"}) ${buenos.length ? "cotizada" : estado === "error" ? `ERROR SURA ${r.status}` : "SIN PLANES"}: ${nombres} ${apellidos} · ${placa || "0 km"}`,
    htmlInterno(datos, planes, buenos.length ? "" : esc(r.body?.mensaje ?? r.body?.errors?.[0]?.message ?? `HTTP ${r.status}`).slice(0, 300)));
  if (buenos.length) await correo(`${nombres}, tus precios del seguro de autos SURA`, htmlCliente(datos, buenos, vehiculo), email);
  if (!buenos.length) return { status: 200, body: { ok: false, id: c.id, t, error: estado === "error" ? "servicio" : "rechazo",
    motivo: String(r.body?.mensaje ?? planes.find((p: any) => p.motivo)?.motivo ?? "").split("|")[0].replace(/^\d+-ERR-/, "").slice(0, 200) } };
  return { status: 200, body: { ok: true, id: c.id, t, planes, vehiculo, laboratorio: !PRODUCCION() } };
}

async function fila(b: any) {
  const { data: c } = await db.from("sura_cotizacion").select("id,token,estado,datos,planes,expedicion").eq("id", txt(b.id, 40)).maybeSingle();
  return c && c.token === b.t ? c : null;
}

async function expedir(b: any) {
  const c = await fila(b);
  if (!c) return { status: 403, body: { ok: false } };
  const p = (c.planes ?? []).find((x: any) => x.ok && x.idCotizacion === txt(b.idCotizacion, 50));
  if (!p) return { status: 400, body: { ok: false, error: "plan" } };
  if (c.expedicion?.respuesta?.codigoResultado === "Exitoso") return { status: 200, body: { ok: true, ya: true } };
  if (c.datos?.colectiva) return { status: 400, body: { ok: false, error: "colectiva" } }; // la inclusión la hace un asesor
  if (c.expedicion?.comprobante) return { status: 200, body: { ok: true, pendientePago: true } }; // ya pagó: no se cambian los datos
  const d = c.datos, x = b.expedicion ?? {};
  const placa = (d.placa || txt(x.placa, 7)).toUpperCase().replace(/[^A-Z0-9]/g, "");
  const chasis = txt(x.chasis, 50).toUpperCase().replace(/[^A-Z0-9]/g, ""), motor = txt(x.motor, 50).toUpperCase().replace(/[^A-Z0-9]/g, "");
  const fexp = /^\d{4}-\d{2}-\d{2}$/.test(x.fechaExpedicion) ? x.fechaExpedicion : "", dir = txt(x.direccion, 200), cres = dig(x.ciudad, 5);
  if (!/^[A-Z0-9]{5,7}$/.test(placa) || chasis.length < 5 || motor.length < 3 || !fexp || dir.length < 5 || cres.length < 4 || x.declara !== true)
    return { status: 400, body: { ok: false, error: "datos" } };

  const [n1, ...n2] = d.nombres.split(" "), [a1, ...a2] = d.apellidos.split(" ");
  const persona = { tipoIdentificacion: d.tipoDoc, numeroIdentificacion: d.doc, primerNombre: n1, ...(n2.length ? { segundoNombre: n2.join(" ") } : {}), primerApellido: a1,
    ...(a2.length ? { segundoApellido: a2.join(" ") } : {}), fechaNacimiento: d.nac + "T00:00:00", celular: d.tel, correoElectronico: d.email,
    direccion: { detalleDireccion: dir, departamento: depto(cres), ciudad: ciudad8(cres) } };
  const solicitud = { numeroCotizacion: p.idCotizacion,
    infoVehiculo: { placa, chasis, motor, tieneRemolque: x.remolque === true, transportaCombustible: x.combustible === true },
    tomadores: [{ ...persona, esTomadorPrincipal: true, fechaExpedicionDocumento: fexp + "T00:00:00", codigoNacionalidad: env("SURA_NACIONALIDAD", "CO") }],
    asegurados: [persona] };
  // Términos de API Center (9.1.2, recaudo del aliado): cotizar → cobrar → guardar comprobante → expedir.
  // Aquí solo se guarda la solicitud; SURA expide cuando el asesor registra el pago en /seguros-autos-sura/pago.html.
  const pago = (p.pagos ?? []).find((g: any) => g.forma === txt(b.forma, 40)) ?? p.pagos?.[0];
  const clave = crypto.randomUUID().replace(/-/g, "");
  await db.from("sura_cotizacion").update({ estado: "pendiente_pago",
    expedicion: { plan: p.nombre, idCotizacion: p.idCotizacion, pago, clave, fecha: new Date().toISOString(), solicitud } }).eq("id", c.id);
  const link = `https://veraseguros.com/seguros-autos-sura/pago.html#${c.id}.${clave}`;
  await correo(`Autos SURA (pauta) COBRAR Y EXPEDIR: ${d.nombres} ${d.apellidos} · ${placa} · ${p.nombre} · ${pago ? peso(pago.primaTotal) : ""}`,
    htmlInterno({ ...d, placa }, [p], `El cliente pidió expedir. <b>Cóbrale ${esc(pago?.forma ?? "")} ${pago ? (pago.cuotas > 1 ? `${pago.cuotas} cuotas de ${peso(pago.cuota)}` : peso(pago.primaTotal)) : ""}</b>. Cuando el pago esté confirmado, registra el comprobante aquí y SURA expide: <a href="${link}">Registrar pago y expedir</a>.<br>Chasis ${esc(chasis)} · Motor ${esc(motor)} · Dirección ${esc(dir)}.`));
  const cobro = pago ? (pago.cuotas > 1 ? `${pago.cuotas} cuotas de ${peso(pago.cuota)}` : `${peso(pago.primaTotal)} al año`) : "";
  await correo(`${d.nombres}, recibimos tu solicitud del seguro SURA`, htmlAvance(d, "Recibimos tu solicitud",
    `Pediste expedir el <b>${esc(p.nombre)}</b> para la placa <b>${esc(placa)}</b>${cobro ? `, pagando <b>${esc(cobro)}</b>` : ""}. Un asesor de Vera te envía por WhatsApp el enlace de pago. Cuando el pago esté confirmado, SURA expide tu póliza y te avisamos.`), d.email);
  return { status: 200, body: { ok: true, pendientePago: true } };
}

// Paso del asesor: con el comprobante del pago, se envía la expedición a SURA (una sola vez).
async function pagado(b: any, emp: unknown) {
  if (!emp) return { status: 401, body: { ok: false, error: "sesion" } }; // solo empleados activos con sesión del CRM
  const { data: c } = await db.from("sura_cotizacion").select("id,estado,datos,expedicion").eq("id", txt(b.id, 40)).maybeSingle();
  const e = c?.expedicion;
  if (!e?.clave || e.clave !== txt(b.clave, 40)) return { status: 403, body: { ok: false } };
  if (b.ver) return { status: 200, body: { ok: true, estado: c!.estado, cliente: `${c!.datos.nombres} ${c!.datos.apellidos}`, placa: e.solicitud.infoVehiculo.placa,
    plan: e.plan, pago: e.pago, comprobante: e.comprobante ?? null, respuesta: e.respuesta ?? null } };
  if (e.respuesta?.codigoResultado === "Exitoso") return { status: 200, body: { ok: true, ya: true } };
  const ref = txt(b.referencia, 80), medio = txt(b.medio, 40), quien = txt(b.asesor, 60);
  if (ref.length < 4 || !medio || !quien) return { status: 400, body: { ok: false, error: "datos" } };
  const comprobante = { referencia: ref, medio, asesor: quien, fecha: new Date().toISOString() };
  // Candado: dos clics o dos asesores a la vez no expiden dos veces.
  const { data: toma } = await db.from("sura_cotizacion").update({ estado: "expidiendo", expedicion: { ...e, comprobante } }).eq("id", c!.id)
    .in("estado", ["pendiente_pago", "expedicion_error"]).select("id");
  if (!toma?.length) return { status: 409, body: { ok: false, motivo: "Otra persona está expidiendo esta póliza en este momento." } };
  const r = await sura(`${EXPIDE()}/expedir`, { method: "POST", body: JSON.stringify(e.solicitud) });
  const ok = r.status === 200 && r.body?.codigoResultado === "Exitoso";
  await db.from("sura_cotizacion").update({ estado: ok ? "expedicion_enviada" : "expedicion_error",
    expedicion: { ...e, comprobante, respuesta: r.body, http: r.status, enviada: new Date().toISOString() } }).eq("id", c!.id);
  const d = c!.datos;
  await correo(`Autos SURA (pauta) EXPEDICIÓN ${ok ? "enviada" : "con ERROR"}: ${d.nombres} ${d.apellidos} · ${e.solicitud.infoVehiculo.placa} · ${e.plan}`,
    htmlInterno(d, [], `${ok ? "SURA recibió la solicitud de expedición. Avísale a SURA del recaudo para la legalización." : "SURA rechazó la expedición: " + esc(r.body?.mensaje ?? r.status)}<br>Pago: ${esc(medio)} · ref. ${esc(ref)} · registró ${esc(quien)}.`));
  if (ok) await correo(`${d.nombres}, SURA está expidiendo tu póliza`, htmlAvance(d, "Recibimos tu pago",
    `Registramos tu pago (${esc(medio)}, ref. ${esc(ref)}) y enviamos la expedición del <b>${esc(e.plan)}</b> para la placa <b>${esc(e.solicitud.infoVehiculo.placa)}</b> a SURA. Si SURA pide inspección, tu asesor te avisa. La póliza te llega a este correo.`), d.email);
  return { status: 200, body: { ok, motivo: ok ? undefined : String(r.body?.mensaje ?? r.body?.errors?.[0]?.message ?? `HTTP ${r.status}`).split("|")[0].slice(0, 200) } };
}

async function estado(b: any) {
  const c = await fila(b);
  if (!c?.expedicion?.idCotizacion) return { status: 403, body: { ok: false } };
  if (!c.expedicion.respuesta) return { status: 200, body: { ok: true, estado: "Pendiente de pago", impedimentos: [] } };
  const r = await sura(`${EXPIDE()}/expedicion/consulta/${encodeURIComponent(c.expedicion.idCotizacion)}`);
  return { status: 200, body: { ok: r.status === 200, estado: txt(r.body?.estado, 60), mensaje: txt(r.body?.mensaje, 300),
    impedimentos: (r.body?.impedimentos ?? []).map((i: any) => txt(i?.descripcion, 300)).filter(Boolean) } };
}

// Aviso al equipo (mismos destinatarios que la función autos).
const EQUIPO = env("CORREO_INTERNO", "info@veraseguros.com,comercial@veraseguros.com,feliperestrepo@veraseguros.com").split(",");
async function correo(asunto: string, html: string, para?: string) {
  const llave = env("RESEND_API_KEY");
  if (!llave) return false;
  const r = await fetch("https://api.resend.com/emails", { method: "POST", headers: { authorization: `Bearer ${llave}`, "content-type": "application/json" },
    body: JSON.stringify({ from: env("CORREO_DE", "Vera Seguros <cotizaciones@veraseguros.com>"), reply_to: "info@veraseguros.com", to: para ? [para] : EQUIPO, ...(para ? { bcc: EQUIPO } : {}), subject: asunto, html }) }).catch(() => null);
  if (r && !r.ok) console.error(`correo ${r.status} ${(await r.text()).slice(0, 200)}`);
  return !!r?.ok;
}
// Correo al cliente con los planes que SURA aprobó (el equipo recibe copia oculta).
function htmlCliente(d: any, planes: any[], v: any) {
  const veh = v?.marca ? `${v.marca} ${v.linea ?? ""} ${v.modelo ?? ""}`.trim() : d.placa ? "placa " + d.placa : "tu vehículo 0 km";
  const wa = "https://wa.me/573156705627?text=" + encodeURIComponent(`Hola Vera Seguros, soy ${d.nombres} ${d.apellidos}. Quiero expedir el seguro de autos SURA${d.placa ? " para la placa " + d.placa : ""}.`);
  const filas = planes.map((p) => { const a = p.pagos.find((g: any) => g.cuotas <= 1) ?? p.pagos[0], m = p.pagos.find((g: any) => g.cuotas > 1);
    return `<tr><td style="padding:12px 0;border-bottom:1px solid #e2e3e8"><b>${esc(p.nombre)}</b>${m ? `<br><span style="font-size:13px;color:#646a78">o ${m.cuotas} cuotas de ${peso(m.cuota)}</span>` : ""}</td><td style="padding:12px 0;border-bottom:1px solid #e2e3e8;text-align:right;font-weight:700;color:#0033a0">${peso(a.primaTotal)}<br><span style="font-size:12px;font-weight:400;color:#646a78">al año, IVA incluido</span></td></tr>`; }).join("");
  return `<div style="font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;max-width:560px;margin:0 auto;color:#1d2433">
  <p style="margin:16px 0"><img src="https://veraseguros.com/assets/lg/sura-recorte.png" alt="SURA" height="32"> &nbsp; <img src="https://veraseguros.com/assets/logo-vera-wordmark.png" alt="Vera Seguros" height="28"></p>
  <h1 style="font-size:22px;color:#0033a0;margin:0 0 8px">${esc(d.nombres)}, estos son tus precios SURA</h1>
  <p style="font-size:15px;line-height:1.5;color:#4b5263">Seguro de autos SURA para ${esc(veh)}${v?.valor ? `, asegurado por ${peso(v.valor)}` : ""}:</p>
  <table style="width:100%;border-collapse:collapse;font-size:15px">${filas}</table>
  <p style="margin:24px 0 10px"><a href="${wa}" style="background:#0033a0;color:#fff;padding:14px 24px;border-radius:980px;text-decoration:none;font-weight:700;display:inline-block">Quiero expedir mi póliza</a></p>
  <p style="font-size:14px;color:#4b5263">Un asesor de Vera te acompaña en la compra y en cada siniestro, sin costo adicional.</p>
  <p style="font-size:12px;color:#646a78;line-height:1.5;margin-top:28px">Recibes este correo porque cotizaste en veraseguros.com y autorizaste el contacto. Precios calculados por Seguros Generales Suramericana S.A., sujetos a inspección y aceptación; no constituyen una póliza expedida. Vera Asesores Ltda., NIT 901.039.892-0, intermediario de seguros. Para no recibir más correos responde "no más".</p></div>`;
}
// Avances al cliente (solicitud y pago), con el mismo diseño del correo de precios.
function htmlAvance(d: any, titulo: string, texto: string) {
  const wa = "https://wa.me/573156705627?text=" + encodeURIComponent(`Hola Vera Seguros, soy ${d.nombres} ${d.apellidos}, tengo una pregunta sobre mi seguro de autos SURA.`);
  return `<div style="font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;max-width:560px;margin:0 auto;color:#1d2433">
  <p style="margin:16px 0"><img src="https://veraseguros.com/assets/lg/sura-recorte.png" alt="SURA" height="32"> &nbsp; <img src="https://veraseguros.com/assets/logo-vera-wordmark.png" alt="Vera Seguros" height="28"></p>
  <h1 style="font-size:22px;color:#0033a0;margin:0 0 8px">${esc(d.nombres)}, ${esc(titulo.charAt(0).toLowerCase() + titulo.slice(1))}</h1>
  <p style="font-size:15px;line-height:1.6;color:#4b5263">${texto}</p>
  <p style="margin:24px 0"><a href="${wa}" style="background:#25D366;color:#0b2217;padding:12px 22px;border-radius:980px;text-decoration:none;font-weight:700;display:inline-block">Hablar con mi asesor</a></p>
  <p style="font-size:12px;color:#646a78;line-height:1.5;margin-top:28px">Seguros Generales Suramericana S.A. expide la póliza. Vera Asesores Ltda., NIT 901.039.892-0, intermediario de seguros.</p></div>`;
}
function htmlInterno(d: any, planes: any[], nota: string) {
  const f = (k: string, v: unknown) => `<tr><td style="padding:4px 12px 4px 0;color:#646a78">${k}</td><td>${esc(v || "—")}</td></tr>`;
  const wa = `https://wa.me/57${d.tel}?text=` + encodeURIComponent(`Hola ${d.nombres}, te escribo de Vera Seguros por tu seguro de autos SURA${d.placa ? " para la placa " + d.placa : ""}.`);
  return `<div style="font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;max-width:620px;color:#1d2433">
  <h2 style="color:#0033a0;margin:0 0 12px">Autos SURA (${d.empleado ? "CRM · " + esc(d.empleado_nombre || d.empleado) : "landing de pauta"}): ${esc(d.nombres)} ${esc(d.apellidos)}</h2>
  ${nota ? `<p style="background:#fff8e1;padding:10px 12px;border-radius:8px">${nota}</p>` : ""}
  <table style="font-size:14px;border-collapse:collapse">${f("Celular", d.tel + (d.codigo_via === "correo" ? " (sin confirmar)" : ""))}${f("Correo", d.email)}${f("Documento", `${d.tipoDoc} ${d.doc}`)}${f("Nacimiento", d.nac)}${f("Ciudad (DANE)", d.ciudad)}${f("Vehículo", d.placa ? "Placa " + d.placa : `0 km · Fasecolda ${d.fasecolda} · ${d.modelo}`)}${d.colectiva ? f("Póliza colectiva", d.colectiva) : ""}${f("Origen", d.utm ? [d.utm.source, d.utm.medium, d.utm.campaign].filter(Boolean).join(" / ") : "")}</table>
  ${planes.length ? `<h3 style="color:#0033a0">Planes</h3><table style="width:100%;font-size:14px;border-collapse:collapse">${planes.map((p) => `<tr><td style="padding:6px 0;border-bottom:1px solid #e2e3e8">${esc(p.nombre)}</td><td style="padding:6px 0;border-bottom:1px solid #e2e3e8;text-align:right">${p.ok ? `<b>${peso(p.pagos?.[0]?.primaTotal ?? 0)}</b> · cot. ${esc(p.idCotizacion)}` : esc(p.motivo)}</td></tr>`).join("")}</table>` : ""}
  <p style="margin:20px 0"><a href="${wa}" style="background:#25D366;color:#0b2217;padding:10px 18px;border-radius:980px;text-decoration:none;font-weight:600">Escribirle por WhatsApp</a></p></div>`;
}

Deno.serve(async (req) => {
  const origin = req.headers.get("origin") ?? "";
  const cors = { "Access-Control-Allow-Origin": ORIGENES.includes(origin) ? origin : ORIGENES[0], "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "content-type, authorization", "Content-Type": "application/json" };
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST" || !ORIGENES.includes(origin)) return new Response('{"ok":false}', { status: 403, headers: cors });
  const b = await req.json().catch(() => ({}));
  crm = await credenciales("sura", "SURA");
  try {
    const r = b.accion === "cotizar" ? await cotizar(b, req.headers.get("x-forwarded-for")?.split(",")[0] ?? "", await empleado(req))
      : b.accion === "expedir" ? await expedir(b) : b.accion === "estado" ? await estado(b) : b.accion === "pagado" ? await pagado(b, await empleado(req)) : { status: 400, body: { ok: false } };
    return new Response(JSON.stringify(r.body), { status: r.status, headers: cors });
  } catch (e) {
    console.error(e);
    return new Response('{"ok":false,"error":"servicio"}', { status: 502, headers: cors });
  }
});
