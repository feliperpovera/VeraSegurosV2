-- Semana 3 del plan de atención 2027 (prueba): cotización empresarial por enlace y Solicitudes en el portal de clientes.
-- 1) El enlace de cotización empresarial recibe archivos (la carátula de la póliza actual) y guarda lo que el CRM leyó de ella.
-- 2) En el portal, el cliente pide una modificación, una cancelación o un documento: nace el ticket (canal «portal») y la tarea
--    de quien lleva ese seguro (responsable_poliza / reparto). El estado que ve el cliente sale de esa tarea; nadie lo mueve a mano.
-- Nada le escribe al cliente. El tipo nuevo del enlace y la limpieza de la prueba automática van en 20261230f (quita y repone una regla).

-- ───────── 1. Cotización empresarial por enlace ─────────
create table if not exists public.enlace_archivo (
  id bigint generated always as identity primary key,
  enlace_id uuid not null references public.enlace(id) on delete cascade,
  nombre text not null,
  ruta text not null unique,          -- en el cubo «siniestros», carpeta cotizacion/<enlace>/
  tamano bigint,
  creado timestamptz not null default now()
);
comment on table public.enlace_archivo is 'Archivos que el cliente subió en un enlace de cotización (la carátula de su póliza actual).';
create index if not exists enlace_archivo_enlace_idx on public.enlace_archivo (enlace_id);
alter table public.enlace_archivo enable row level security;
revoke all on public.enlace_archivo from anon, authenticated;
grant select on public.enlace_archivo to authenticated;
create policy leer on public.enlace_archivo for select to authenticated using ((select public.es_empleado()));
alter table public.enlace add column if not exists lectura jsonb;   -- lo que se leyó de la carátula actual (función atencion-lectura)

-- Lo que la página puede mostrar. Cotizaciones: si es una empresa (para no volver a pedir el nombre) y, ya enviada, sus archivos.
create or replace function public.atencion_ver(p_token text) returns jsonb language plpgsql security definer set search_path to '' as $$
declare e public.enlace; s public.siniestro; p public.persona; o public.oportunidad; t public.tarea; nom text; est text;
begin
  select * into e from public.enlace where token = p_token;
  if not found then return jsonb_build_object('estado', 'no'); end if;
  if e.anulado is not null then return jsonb_build_object('estado', 'anulado'); end if;
  select * into p from public.persona where id = e.persona_id;
  nom := case when p.tipo_doc = 'NIT' then p.nombre when p.nombre ilike 'sin nombre%' then null else initcap(split_part(btrim(p.nombre), ' ', 1)) end;
  if e.enviado is null then
    if now() > e.vence then return jsonb_build_object('estado', 'vencido', 'tipo', e.tipo); end if;
    if e.abierto is null then update public.enlace set abierto = now() where id = e.id; end if;
    if e.tipo <> 'siniestro' then return jsonb_build_object('estado', 'nuevo', 'tipo', e.tipo, 'nombre', nom, 'empresa', coalesce(p.tipo_doc = 'NIT', false)); end if;
    return jsonb_build_object('estado', 'nuevo', 'tipo', e.tipo, 'nombre', nom,
      'poliza', (select jsonb_build_object('id', x.id, 'ramo', x.ramo, 'texto', public.atencion_etiqueta(x.ramo, x.aseguradora, x.datos, x.numero)) from public.poliza x where x.id = e.poliza_id),
      'polizas', case when e.poliza_id is not null then '[]'::jsonb else coalesce((select jsonb_agg(jsonb_build_object('id', v.id, 'ramo', v.ramo, 'texto', public.atencion_etiqueta(v.ramo, v.aseguradora, v.datos, v.numero)) order by v.ramo, v.aseguradora)
        from (select x.id, x.ramo, x.aseguradora, x.datos, x.numero from public.poliza_vigente x
              where x.persona_id = e.persona_id and x.datos ->> 'cotizacion' is null and x.datos ->> 'duplicado_de' is null order by x.ramo, x.aseguradora limit 40) v), '[]'::jsonb) end);
  end if;

  if e.tipo <> 'siniestro' then
    select * into o from public.oportunidad where id = e.oportunidad_id;
    if not found then return jsonb_build_object('estado', 'anulado', 'tipo', e.tipo); end if;
    if o.etapa in ('emitido', 'perdido') and o.actualizado < now() - interval '30 days' then return jsonb_build_object('estado', 'vencido', 'tipo', e.tipo); end if;
    select * into t from public.tarea where clave = 'enlace:' || e.id order by creado desc limit 1;
    est := case
      when o.etapa = 'perdido' or exists (select 1 from public.ticket k where k.numero = e.ticket and k.anulado is not null) then 'cerrada'
      when o.etapa = 'emitido' then 'expedida'
      when o.etapa = 'expedicion' then 'expedicion'
      when o.etapa = 'cotizado' then 'presentada'
      when t.id is not null and t.cerrada_at is null and t.estado = 'parcial' then case t.espera when 'cliente' then 'faltan_datos' when 'compania' then 'aseguradoras' else 'preparando' end
      else 'revision' end;
    return jsonb_build_object('estado', 'enviado', 'tipo', e.tipo, 'nombre', nom, 'numero', e.ticket, 'recibido', e.enviado,
      'atiende', (select em.nombre from public.empleado em where em.id = coalesce(t.asignada_a, o.asesor_id) and em.activo),
      'caso', jsonb_build_object('estado', est, 'abierto', est not in ('expedida', 'cerrada'), 'que', e.respuestas ->> 'resumen',
        -- lo mínimo para volver a mostrarle los precios de referencia de salud: edades, sexo, ciudad y qué busca (lo que él mismo escribió)
        'ref', case when e.tipo = 'cotizacion_salud' then jsonb_build_object('personas', e.respuestas -> 'personas', 'ciudad', e.respuestas ->> 'ciudad', 'busca', e.respuestas ->> 'busca') end,
        -- la cotización empresarial recibe archivos mientras siga abierta
        'sube', e.tipo = 'cotizacion_empresarial' and est not in ('expedida', 'cerrada'),
        'archivos', coalesce((select jsonb_agg(jsonb_build_object('nombre', a.nombre, 'cuando', a.creado) order by a.creado) from public.enlace_archivo a where a.enlace_id = e.id), '[]'::jsonb)));
  end if;

  select * into s from public.siniestro where id = e.siniestro_id;
  if not found then return jsonb_build_object('estado', 'anulado', 'tipo', e.tipo); end if;
  if s.estado in ('pagado', 'objetado') and s.actualizado < now() - interval '30 days' then return jsonb_build_object('estado', 'vencido', 'tipo', e.tipo); end if;
  return jsonb_build_object('estado', 'enviado', 'tipo', e.tipo, 'nombre', nom, 'numero', e.ticket, 'recibido', e.enviado,
    'atiende', (select em.nombre from public.empleado em where em.id = s.responsable_id and em.activo),
    'caso', jsonb_build_object('estado', s.estado, 'abierto', s.estado not in ('pagado', 'objetado'), 'que', e.respuestas ->> 'tipo_nombre',
      'radicado', nullif(btrim(s.numero), ''), 'fecha_radicado', s.fecha_radicado, 'fecha_pago', s.fecha_pago,
      'poliza', (select concat_ws(' · ', x.ramo, x.aseguradora, nullif(upper(btrim(x.datos ->> 'placa')), '')) from public.poliza x where x.id = s.poliza_id),
      'ajustador', case when nullif(btrim(s.ajustador_nombre), '') is not null then jsonb_build_object('nombre', btrim(s.ajustador_nombre), 'telefono', nullif(btrim(s.ajustador_telefono), '')) end,
      'etapas', coalesce((select jsonb_agg(jsonb_build_object('estado', ev.estado, 'cuando', ev.creado) order by ev.creado) from public.siniestro_evento ev where ev.siniestro_id = s.id and ev.estado is not null), '[]'::jsonb),
      'archivos', coalesce((select jsonb_agg(jsonb_build_object('nombre', a.nombre, 'cuando', a.creado) order by a.creado) from public.siniestro_archivo a where a.siniestro_id = s.id and a.subido_por is null), '[]'::jsonb)));
end $$;

-- La solicitud de cotización, ahora también empresarial (la lleva quien tenga «Empresarial» en reparto).
create or replace function public.atencion_cotizar(p_token text, p_d jsonb) returns jsonb language plpgsql security definer set search_path to '' as $$
declare e public.enlace; p public.persona; o uuid; n bigint; resp uuid; prueba boolean; prod text; de text;
  hoy date := (now() at time zone 'America/Bogota')::date;
  resumen text := left(btrim(coalesce(p_d ->> 'resumen', '')), 160);
begin
  select * into e from public.enlace where token = p_token for update;
  if not found or e.anulado is not null or e.tipo not in ('cotizacion_salud', 'cotizacion_vida', 'cotizacion_empresarial') then return jsonb_build_object('error', 'no'); end if;
  if e.enviado is not null then return jsonb_build_object('ok', true, 'repetido', true, 'numero', e.ticket); end if;
  if now() > e.vence then return jsonb_build_object('error', 'vencido'); end if;
  if (p_d ->> 'clase') is distinct from e.tipo then return jsonb_build_object('error', 'clase'); end if;
  if (p_d ->> 'autoriza') is distinct from 'true' then return jsonb_build_object('error', 'autoriza'); end if;
  if resumen = '' or length(coalesce(p_d ->> 'reporte', '')) < 10 then return jsonb_build_object('error', 'datos'); end if;
  prod := case e.tipo when 'cotizacion_salud' then 'Salud' when 'cotizacion_vida' then 'Vida' else 'Empresarial' end;
  de := case e.tipo when 'cotizacion_salud' then 'de salud' when 'cotizacion_vida' then 'de vida' else 'empresarial' end;
  select * into p from public.persona where id = e.persona_id;
  prueba := public.es_prueba(e.persona_id);
  resp := (select r.empleado_id from public.reparto r join public.empleado em on em.id = r.empleado_id and em.activo where r.area = prod);
  -- La identidad de prueba no le llega a quien cotiza: la atiende quien creó el enlace.
  if prueba then resp := coalesce(e.creado_por, (select r.empleado_id from public.reparto r where r.area = 'sistema'), resp); end if;
  resp := coalesce(resp, e.creado_por, (select em.id from public.empleado em where em.rol = 'gerente' and em.activo order by em.nombre limit 1));

  -- Si ya había una oportunidad abierta de ese seguro (sin expedir), es esa misma y vuelve al inicio; la de prueba siempre es propia.
  if not prueba then
    select x.id into o from public.oportunidad x where x.persona_id = e.persona_id and x.producto = prod and x.etapa in ('nuevo', 'contactado', 'cotizado') order by x.creado desc limit 1;
  end if;
  if o is null then
    insert into public.oportunidad (persona_id, producto, origen, etapa, asesor_id) values (e.persona_id, prod, case when prueba then 'prueba' else 'enlace' end, 'nuevo', resp) returning id into o;
  else
    update public.oportunidad set etapa = 'nuevo', actualizado = now() where id = o;
  end if;
  insert into public.evento (persona_id, oportunidad_id, canal, texto) values (e.persona_id, o, 'web', left('Pidió cotización ' || de || ' por el enlace: ' || resumen, 400));

  if coalesce((select valor from public.parametro where clave = 'tickets_beta'), 0) >= 1 then
    insert into public.ticket (hilo, canal, tipo, asunto, solicitante_nombre, area, persona_id)
    values ('enlace:' || e.id, 'enlace', 'expedicion', left('Cotización ' || de || ': ' || resumen, 200), p.nombre, prod, e.persona_id) returning numero into n;
  end if;
  insert into public.tarea (persona_id, oportunidad_id, asignada_a, titulo, vence, clave, puntos, motivo, ticket)
  values (e.persona_id, o, resp, left('Cotización ' || de || ' para ' || p.nombre || ': pedir ' || case when e.tipo = 'cotizacion_empresarial' then 'propuestas' else 'tarifas' end || ' y presentarla', 300), hoy, 'enlace:' || e.id, 80, 'la pidió el cliente por el enlace', n);
  if not prueba then
    insert into public.notificacion (para, tablero, texto, persona_id) values (resp, 'ventas', left(p.nombre || ' pidió cotización ' || de || ' por el enlace: ' || resumen, 300), e.persona_id);
  end if;
  update public.enlace set enviado = now(), respuestas = p_d, oportunidad_id = o, ticket = n where id = e.id;
  return jsonb_build_object('ok', true, 'numero', n, 'atiende', (select em.nombre from public.empleado em where em.id = resp));
end $$;

-- Antes de recibir un archivo: el enlace sirve, sigue abierto y no pasa del tope. Devuelve la carpeta donde se guarda.
-- Siniestro: 30 archivos y 80 MB por caso. Cotización empresarial: 10 archivos y 40 MB.
create or replace function public.atencion_cupo(p_token text, p_bytes bigint default 0) returns jsonb language plpgsql security definer set search_path to '' as $$
declare e public.enlace; s public.siniestro; o public.oportunidad; c int; b bigint;
begin
  select * into e from public.enlace where token = p_token;
  if not found or e.anulado is not null or e.enviado is null then return jsonb_build_object('error', 'no'); end if;
  if e.tipo = 'cotizacion_empresarial' then
    select * into o from public.oportunidad where id = e.oportunidad_id;
    if not found then return jsonb_build_object('error', 'no'); end if;
    if o.etapa in ('emitido', 'perdido') then return jsonb_build_object('error', 'cerrado'); end if;
    select count(*), coalesce(sum(a.tamano), 0) into c, b from public.enlace_archivo a where a.enlace_id = e.id;
    if c >= 10 or b + coalesce(p_bytes, 0) > 40 * 1024 * 1024 then return jsonb_build_object('error', 'tope'); end if;
    return jsonb_build_object('carpeta', 'cotizacion/' || e.id);
  end if;
  if e.siniestro_id is null then return jsonb_build_object('error', 'no'); end if;
  select * into s from public.siniestro where id = e.siniestro_id;
  if not found then return jsonb_build_object('error', 'no'); end if;
  if s.estado in ('pagado', 'objetado') then return jsonb_build_object('error', 'cerrado'); end if;
  select count(*), coalesce(sum(a.tamano), 0) into c, b from public.siniestro_archivo a where a.siniestro_id = s.id and a.subido_por is null;
  if c >= 30 or b + coalesce(p_bytes, 0) > 80 * 1024 * 1024 then return jsonb_build_object('error', 'tope'); end if;
  return jsonb_build_object('siniestro', s.id, 'carpeta', 'enlace/' || s.id);
end $$;

create or replace function public.atencion_archivo(p_token text, p_nombre text, p_ruta text, p_tamano bigint) returns jsonb language plpgsql security definer set search_path to '' as $$
declare e public.enlace;
begin
  select * into e from public.enlace where token = p_token;
  if not found or e.anulado is not null or e.enviado is null then return jsonb_build_object('error', 'no'); end if;
  if e.tipo = 'cotizacion_empresarial' then
    if p_ruta not like 'cotizacion/' || e.id || '/%' then return jsonb_build_object('error', 'ruta'); end if;
    insert into public.enlace_archivo (enlace_id, nombre, ruta, tamano) values (e.id, left(btrim(p_nombre), 160), p_ruta, p_tamano);
    return jsonb_build_object('ok', true);
  end if;
  if e.siniestro_id is null then return jsonb_build_object('error', 'no'); end if;
  if p_ruta not like 'enlace/' || e.siniestro_id || '/%' then return jsonb_build_object('error', 'ruta'); end if;
  insert into public.siniestro_archivo (siniestro_id, nombre, ruta, tamano) values (e.siniestro_id, left(btrim(p_nombre), 160), p_ruta, p_tamano);
  return jsonb_build_object('ok', true);
end $$;

-- Al terminar de subir: deja la nota (en el seguimiento del siniestro o en el historial del cliente) y, si fue después del envío,
-- le avisa dentro del CRM a quien lo lleva.
create or replace function public.atencion_documentos(p_token text) returns jsonb language plpgsql security definer set search_path to '' as $$
declare e public.enlace; s public.siniestro; c int; desde timestamptz; cuantos text; quien uuid;
begin
  select * into e from public.enlace where token = p_token;
  if not found or e.anulado is not null or e.enviado is null then return jsonb_build_object('error', 'no'); end if;
  if e.tipo = 'cotizacion_empresarial' then
    desde := coalesce((select max(ev.creado) from public.evento ev where ev.persona_id = e.persona_id and ev.oportunidad_id = e.oportunidad_id and ev.texto like 'El cliente subió %'), e.enviado - interval '1 minute');
    select count(*) into c from public.enlace_archivo a where a.enlace_id = e.id and a.creado > desde;
    if c = 0 then return jsonb_build_object('ok', true, 'archivos', 0); end if;
    cuantos := c || case when c = 1 then ' archivo' else ' archivos' end;
    insert into public.evento (persona_id, oportunidad_id, canal, texto) values (e.persona_id, e.oportunidad_id, 'web', 'El cliente subió ' || cuantos || ' a su cotización empresarial');
    quien := coalesce((select ta.asignada_a from public.tarea ta where ta.clave = 'enlace:' || e.id and ta.cerrada_at is null), (select x.asesor_id from public.oportunidad x where x.id = e.oportunidad_id));
    if e.enviado < now() - interval '15 minutes' and quien is not null and not public.es_prueba(e.persona_id) then
      insert into public.notificacion (para, tablero, texto, persona_id)
      values (quien, 'ventas', (select nombre from public.persona where id = e.persona_id) || ' agregó ' || cuantos || ' a su cotización empresarial', e.persona_id);
    end if;
    return jsonb_build_object('ok', true, 'archivos', c);
  end if;
  if e.siniestro_id is null then return jsonb_build_object('error', 'no'); end if;
  select * into s from public.siniestro where id = e.siniestro_id;
  if not found then return jsonb_build_object('error', 'no'); end if;
  desde := coalesce((select max(ev.creado) from public.siniestro_evento ev where ev.siniestro_id = s.id and ev.nota like 'El cliente subió %'), e.enviado - interval '1 minute');
  select count(*) into c from public.siniestro_archivo a where a.siniestro_id = s.id and a.subido_por is null and a.creado > desde;
  if c = 0 then return jsonb_build_object('ok', true, 'archivos', 0); end if;
  cuantos := c || case when c = 1 then ' archivo' else ' archivos' end;
  insert into public.siniestro_evento (siniestro_id, nota) values (s.id, 'El cliente subió ' || cuantos || ' por el enlace');
  if e.enviado < now() - interval '15 minutes' and s.responsable_id is not null and not public.es_prueba(e.persona_id) then
    insert into public.notificacion (para, tablero, texto, persona_id)
    values (s.responsable_id, 'siniestros', (select nombre from public.persona where id = e.persona_id) || ' agregó ' || cuantos || ' a su siniestro', e.persona_id);
  end if;
  return jsonb_build_object('ok', true, 'archivos', c);
end $$;

-- ───────── 2. Solicitudes en el portal de clientes ─────────
insert into public.parametro (clave, valor, unidad, nombre, descripcion, minimo, maximo, area) values
  ('portal_solicitudes', 0, 'interruptor', 'Solicitudes en el portal (prueba): todos los clientes', '0 solo la identidad de prueba puede pedir modificaciones, cancelaciones y documentos desde el portal de clientes. 1 lo pueden hacer todos los clientes.', 0, 1, 'Tickets (prueba)')
on conflict (clave) do nothing;

-- Una sesión abierta por el usuario maestro mira el portal, pero no pide nada a nombre del cliente.
alter table public.portal_sesion add column if not exists maestro uuid references public.empleado(id) on delete set null;

create table if not exists public.portal_solicitud (
  id uuid primary key default gen_random_uuid(),
  doc text not null,
  persona_id uuid references public.persona(id) on delete set null,
  poliza_id uuid references public.poliza(id) on delete set null,
  tipo text not null check (tipo in ('modificacion', 'cancelacion', 'documento')),
  que text not null,                 -- una línea: qué pidió
  detalle text,                      -- lo que contestó, en texto para leer
  respuestas jsonb,
  ticket bigint references public.ticket(numero) on delete set null,
  creado timestamptz not null default now(),
  ip text
);
comment on table public.portal_solicitud is 'Lo que un cliente pidió desde el portal: modificación, cancelación o documento. El trabajo va en su ticket y su tarea (clave portal:<id>).';
create index if not exists portal_solicitud_doc_idx on public.portal_solicitud (doc, creado desc);
create index if not exists portal_solicitud_ticket_idx on public.portal_solicitud (ticket) where ticket is not null;
alter table public.portal_solicitud enable row level security;
revoke all on public.portal_solicitud from anon, authenticated;
grant select on public.portal_solicitud to authenticated;
create policy leer on public.portal_solicitud for select to authenticated using ((select public.es_empleado()));

create or replace function public.portal_puede_pedir(p_doc text) returns boolean language sql stable security definer set search_path to '' as $$
  select p_doc = '1000000000' or coalesce((select valor from public.parametro where clave = 'portal_solicitudes'), 0) >= 1
$$;

-- El cliente pide algo: queda la solicitud, su ticket y la tarea de quien lleva ese seguro. Máximo 5 al día por documento.
-- p_numero: la póliza a la que se refiere (opcional salvo en la cancelación). Modificar o cancelar solo lo pide el tomador.
create or replace function public.portal_solicitar(p_doc text, p_tipo text, p_numero text, p_d jsonb, p_ip text default null) returns jsonb language plpgsql security definer set search_path to '' as $$
declare yo public.persona; pol public.poliza; s public.portal_solicitud; n bigint; resp uuid; prueba boolean; etq text; frase text; titulo text;
  hoy date := (now() at time zone 'America/Bogota')::date;
  v_que text := left(btrim(coalesce(p_d ->> 'que', '')), 160); v_detalle text := left(btrim(coalesce(p_d ->> 'detalle', '')), 3000);
begin
  if not public.portal_puede_pedir(p_doc) then return jsonb_build_object('error', 'apagado'); end if;
  if p_tipo is null or p_tipo not in ('modificacion', 'cancelacion', 'documento') then return jsonb_build_object('error', 'tipo'); end if;
  if v_que = '' then return jsonb_build_object('error', 'que'); end if;
  select * into yo from public.portal_personas(p_doc) order by actualizado desc nulls last limit 1;
  if not found then return jsonb_build_object('error', 'no'); end if;
  if nullif(btrim(coalesce(p_numero, '')), '') is not null then
    select x.* into pol from public.poliza x where x.id = (
      select p.id from public.poliza_activa p
      where p.numero = btrim(p_numero) and (p.persona_id in (select y.id from public.portal_personas(p_doc) y)
        or exists (select 1 from public.poliza_asegurado a where a.cedula = p_doc and a.numero = p.numero and a.persona_id = p.persona_id))
      order by (p.estado = 'vigente') desc, p.vigencia_desde desc nulls last limit 1);
    if not found then return jsonb_build_object('error', 'poliza'); end if;
    if p_tipo in ('modificacion', 'cancelacion') and pol.persona_id not in (select y.id from public.portal_personas(p_doc) y) then return jsonb_build_object('error', 'tomador'); end if;
  elsif p_tipo = 'cancelacion' then return jsonb_build_object('error', 'poliza');
  end if;
  -- El mismo pedido dos veces seguidas (doble toque) es uno solo.
  select * into s from public.portal_solicitud x where x.doc = p_doc and x.tipo = p_tipo and x.que = v_que and x.poliza_id is not distinct from pol.id and x.creado > now() - interval '2 minutes' order by x.creado desc limit 1;
  if found then return jsonb_build_object('ok', true, 'repetido', true, 'numero', s.ticket); end if;
  if (select count(*) from public.portal_solicitud x where x.doc = p_doc and x.creado > now() - interval '24 hours') >= 5 then return jsonb_build_object('error', 'tope'); end if;

  prueba := public.es_prueba(yo.id);
  if pol.id is not null then resp := public.responsable_poliza(pol); end if;
  if resp is null then resp := (select em.id from public.empleado em where em.id in (yo.operativo_id, yo.asesor_id) and em.activo and em.rol in ('gerente', 'asesor') order by (em.id = yo.operativo_id) desc limit 1); end if;
  if resp is null then resp := (select r.empleado_id from public.reparto r join public.empleado em on em.id = r.empleado_id and em.activo where r.area = 'ventas'); end if;
  -- La identidad de prueba no le llega al equipo: va a quien atiende el sistema.
  if prueba then resp := coalesce((select r.empleado_id from public.reparto r where r.area = 'sistema'), resp); end if;
  resp := coalesce(resp, (select em.id from public.empleado em where em.rol = 'gerente' and em.activo order by em.nombre limit 1));

  etq := case when pol.id is not null then concat_ws(' ', pol.ramo, pol.aseguradora, 'N.º ' || pol.numero) end;
  frase := case p_tipo when 'modificacion' then 'una modificación' when 'cancelacion' then 'cancelar un seguro' else 'un documento' end;
  insert into public.portal_solicitud (doc, persona_id, poliza_id, tipo, que, detalle, respuestas, ip)
  values (p_doc, yo.id, pol.id, p_tipo, v_que, nullif(v_detalle, ''), p_d - 'detalle', p_ip) returning * into s;
  if coalesce((select valor from public.parametro where clave = 'tickets_beta'), 0) >= 1 then
    insert into public.ticket (hilo, canal, tipo, asunto, solicitante_nombre, area, persona_id)
    values ('portal:' || s.id, 'portal', p_tipo, left(concat_ws(' · ', initcap(left(frase, 1)) || substr(frase, 2) || ': ' || v_que, etq), 200), yo.nombre, pol.ramo, yo.id) returning numero into n;
    update public.portal_solicitud set ticket = n where id = s.id;
  end if;
  titulo := case p_tipo
    when 'cancelacion' then 'Llamar a ' || yo.nombre || ': pidió en el portal cancelar ' || coalesce(etq, 'un seguro') || ' (' || v_que || ')'
    when 'modificacion' then 'Modificación pedida en el portal por ' || yo.nombre || ': ' || v_que || coalesce(' · ' || etq, '')
    else 'Enviar a ' || yo.nombre || ' lo que pidió en el portal: ' || v_que || coalesce(' · ' || etq, '') end;
  insert into public.tarea (persona_id, asignada_a, titulo, vence, clave, puntos, motivo, ticket)
  values (yo.id, resp, left(titulo, 300), hoy, 'portal:' || s.id, case p_tipo when 'cancelacion' then 92 when 'modificacion' then 82 else 76 end, 'lo pidió el cliente en el portal', n);
  insert into public.evento (persona_id, canal, texto)
  values (yo.id, 'portal', left('Pidió en el portal ' || frase || ': ' || v_que || coalesce(' · ' || etq, '') || case when v_detalle <> '' then E'\n' || v_detalle else '' end, 1500));
  if not prueba then
    insert into public.notificacion (para, tablero, texto, persona_id) values (resp, 'tareas', left(yo.nombre || ' pidió en el portal ' || frase || ': ' || v_que, 300), yo.id);
  end if;
  return jsonb_build_object('ok', true, 'numero', n, 'atiende', (select em.nombre from public.empleado em where em.id = resp));
end $$;

-- Lo que el cliente ve de sus solicitudes: qué pidió y en qué va. El estado sale de la tarea (pendiente, en curso con a quién se espera, hecha).
create or replace function public.portal_solicitudes(p_doc text) returns jsonb language sql stable security definer set search_path to '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('numero', s.ticket, 'tipo', s.tipo, 'que', s.que, 'creado', s.creado,
      'seguro', (select concat_ws(' · ', case when coalesce(p.ramo, 'Otro') = 'Otro' then 'Seguro' else p.ramo end, 'Póliza ' || p.numero) from public.poliza p where p.id = s.poliza_id),
      'estado', case when exists (select 1 from public.ticket k where k.numero = s.ticket and k.anulado is not null) then 'cerrada'
                     when t.id is null then 'recibida'
                     when t.cerrada_at is not null then 'resuelta'
                     when t.estado = 'parcial' then case t.espera when 'cliente' then 'falta_dato' when 'compania' then 'aseguradora' else 'en_curso' end
                     else 'recibida' end,
      'resuelta', t.cerrada_at, 'atiende', (select em.nombre from public.empleado em where em.id = t.asignada_a and em.activo)) order by s.creado desc, s.ticket desc nulls last), '[]'::jsonb)
  from (select * from public.portal_solicitud x where x.doc = p_doc and x.creado > now() - interval '180 days' order by x.creado desc, x.ticket desc nulls last limit 20) s
  left join lateral (select * from public.tarea ta where ta.clave = 'portal:' || s.id limit 1) t on true
$$;

revoke execute on function public.portal_puede_pedir(text), public.portal_solicitar(text, text, text, jsonb, text), public.portal_solicitudes(text) from public, anon, authenticated;
grant execute on function public.portal_puede_pedir(text), public.portal_solicitar(text, text, text, jsonb, text), public.portal_solicitudes(text) to service_role;
