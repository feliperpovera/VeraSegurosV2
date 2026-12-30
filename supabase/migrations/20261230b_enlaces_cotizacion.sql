-- Enlaces de atención, semana 2 del plan 2027 (prueba): cotizaciones de salud y de vida por enlace.
-- El equipo crea el enlace desde la ficha de la persona; el cliente abre veraseguros.com/atencion/cotizacion/#<token>, contesta
-- pocas preguntas (sin datos médicos) y al enviarlo nacen la oportunidad, el ticket y la tarea de quien lleva ese ramo en `reparto`.
-- Las etapas salen solas: la tarea «en curso» dice a quién se espera, y al marcarla hecha la oportunidad pasa a Cotización (presentada).
-- El final ya era automático: marcar_ventas() la pasa a Expedido cuando llega la póliza y cerrar_prospectos_quietos() la cierra a los 10 días quieta.
-- Nada le escribe al cliente. Los tipos nuevos del enlace y la limpieza de la prueba automática van en 20261230c (quita y repone una regla).

-- 1. El enlace recuerda la oportunidad que abrió.
alter table public.enlace add column if not exists oportunidad_id uuid references public.oportunidad(id) on delete set null;
create index if not exists enlace_oportunidad_idx on public.enlace (oportunidad_id) where oportunidad_id is not null;

update public.parametro set descripcion = '0 solo gerencia puede enviar enlaces de atención a un cliente (siniestro, cotización de salud o de vida). 1 los puede enviar todo el equipo.'
where clave = 'enlaces_equipo';

-- 2. Lo que la página puede mostrar. Para una cotización ya enviada: en qué va, calculado con la oportunidad y su tarea.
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
    if e.tipo <> 'siniestro' then return jsonb_build_object('estado', 'nuevo', 'tipo', e.tipo, 'nombre', nom); end if;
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
        'ref', case when e.tipo = 'cotizacion_salud' then jsonb_build_object('personas', e.respuestas -> 'personas', 'ciudad', e.respuestas ->> 'ciudad', 'busca', e.respuestas ->> 'busca') end));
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

-- 3. El cliente envía la solicitud de cotización: oportunidad + ticket + tarea para quien lleva el ramo. Una sola vez por enlace.
--    p_d lo arma la función «atencion»: clase, resumen (una línea), reporte (texto para leer), personas/ciudad/busca en salud, autoriza.
create or replace function public.atencion_cotizar(p_token text, p_d jsonb) returns jsonb language plpgsql security definer set search_path to '' as $$
declare e public.enlace; p public.persona; o uuid; n bigint; resp uuid; prueba boolean; prod text;
  hoy date := (now() at time zone 'America/Bogota')::date;
  resumen text := left(btrim(coalesce(p_d ->> 'resumen', '')), 160);
begin
  select * into e from public.enlace where token = p_token for update;
  if not found or e.anulado is not null or e.tipo not in ('cotizacion_salud', 'cotizacion_vida') then return jsonb_build_object('error', 'no'); end if;
  if e.enviado is not null then return jsonb_build_object('ok', true, 'repetido', true, 'numero', e.ticket); end if;
  if now() > e.vence then return jsonb_build_object('error', 'vencido'); end if;
  if (p_d ->> 'clase') is distinct from e.tipo then return jsonb_build_object('error', 'clase'); end if;
  if (p_d ->> 'autoriza') is distinct from 'true' then return jsonb_build_object('error', 'autoriza'); end if;
  if resumen = '' or length(coalesce(p_d ->> 'reporte', '')) < 10 then return jsonb_build_object('error', 'datos'); end if;
  prod := case e.tipo when 'cotizacion_salud' then 'Salud' else 'Vida' end;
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
  insert into public.evento (persona_id, oportunidad_id, canal, texto) values (e.persona_id, o, 'web', left('Pidió cotización de ' || lower(prod) || ' por el enlace: ' || resumen, 400));

  if coalesce((select valor from public.parametro where clave = 'tickets_beta'), 0) >= 1 then
    insert into public.ticket (hilo, canal, tipo, asunto, solicitante_nombre, area, persona_id)
    values ('enlace:' || e.id, 'enlace', 'expedicion', left('Cotización de ' || lower(prod) || ': ' || resumen, 200), p.nombre, prod, e.persona_id) returning numero into n;
  end if;
  insert into public.tarea (persona_id, oportunidad_id, asignada_a, titulo, vence, clave, puntos, motivo, ticket)
  values (e.persona_id, o, resp, left('Cotización de ' || lower(prod) || ' para ' || p.nombre || ': pedir tarifas y presentarla', 300), hoy, 'enlace:' || e.id, 80, 'la pidió el cliente por el enlace', n);
  if not prueba then
    insert into public.notificacion (para, tablero, texto, persona_id) values (resp, 'ventas', left(p.nombre || ' pidió cotización de ' || lower(prod) || ' por el enlace: ' || resumen, 300), e.persona_id);
  end if;
  update public.enlace set enviado = now(), respuestas = p_d, oportunidad_id = o, ticket = n where id = e.id;
  return jsonb_build_object('ok', true, 'numero', n, 'atiende', (select em.nombre from public.empleado em where em.id = resp));
end $$;

-- 4. atencion_enviar reparte según el tipo del enlace; el aviso de siniestro queda igual (y el canal del ticket ya es «enlace» fijo).
create or replace function public.atencion_enviar(p_token text, p_d jsonb) returns jsonb language plpgsql security definer set search_path to '' as $$
declare e public.enlace; p public.persona; pol uuid; s uuid; n bigint; resp uuid; prueba boolean; f date; placa text; ramo text;
  hoy date := (now() at time zone 'America/Bogota')::date;
  que text := left(btrim(coalesce(p_d ->> 'tipo_nombre', '')), 80); relato text := left(btrim(coalesce(p_d ->> 'relato', '')), 4000);
begin
  select * into e from public.enlace where token = p_token for update;
  if not found or e.anulado is not null then return jsonb_build_object('error', 'no'); end if;
  if e.tipo <> 'siniestro' then return public.atencion_cotizar(p_token, p_d); end if;
  if p_d ? 'clase' then return jsonb_build_object('error', 'clase'); end if;
  if e.enviado is not null then return jsonb_build_object('ok', true, 'repetido', true, 'numero', e.ticket, 'siniestro', e.siniestro_id); end if;
  if now() > e.vence then return jsonb_build_object('error', 'vencido'); end if;
  if (p_d ->> 'autoriza') is distinct from 'true' then return jsonb_build_object('error', 'autoriza'); end if;
  if que = '' then return jsonb_build_object('error', 'tipo'); end if;
  if length(relato) < 10 then return jsonb_build_object('error', 'relato'); end if;
  begin f := (p_d ->> 'cuando')::timestamp::date; exception when others then f := null; end;
  if f is null or f > hoy + 1 or f < hoy - 730 then return jsonb_build_object('error', 'cuando'); end if;
  select * into p from public.persona where id = e.persona_id;
  pol := coalesce(e.poliza_id, (select x.id from public.poliza x where x.persona_id = e.persona_id and x.id::text = p_d ->> 'poliza_id'));
  select nullif(upper(btrim(x.datos ->> 'placa')), ''), x.ramo into placa, ramo from public.poliza x where x.id = pol;
  prueba := public.es_prueba(e.persona_id);

  insert into public.siniestro (persona_id, poliza_id, fecha_siniestro, descripcion, reporte_cliente)
  values (e.persona_id, pol, least(f, hoy), left(que || '. ' || relato, 400), left(p_d ->> 'reporte', 9000)) returning id, responsable_id into s, resp;
  -- La identidad de prueba no le llega a quien lleva siniestros: la atiende quien creó el enlace.
  if prueba then resp := coalesce(e.creado_por, (select r.empleado_id from public.reparto r where r.area = 'sistema'), resp); end if;
  resp := coalesce(resp, e.creado_por, (select em.id from public.empleado em where em.rol = 'gerente' and em.activo order by em.nombre limit 1));
  update public.siniestro set responsable_id = resp where id = s and responsable_id is distinct from resp;
  insert into public.siniestro_evento (siniestro_id, nota, empleado_id, creado) values
    (s, 'Enlace de siniestro creado para el cliente', e.creado_por, e.creado),
    (s, 'El cliente abrió el enlace', null, least(coalesce(e.abierto, now()), now() - interval '1 second'));

  if coalesce((select valor from public.parametro where clave = 'tickets_beta'), 0) >= 1 then
    insert into public.ticket (hilo, canal, tipo, asunto, solicitante_nombre, area, persona_id)
    values ('enlace:' || e.id, 'enlace', 'siniestro', left(concat_ws(' · ', 'Siniestro: ' || que, placa), 200), p.nombre, ramo, e.persona_id) returning numero into n;
  end if;
  insert into public.tarea (persona_id, asignada_a, titulo, vence, clave, puntos, motivo, ticket)
  values (e.persona_id, resp, left('Siniestro nuevo de ' || p.nombre || ': revisar el aviso y radicar', 300), hoy, 'enlace:' || e.id, 90, 'lo reportó el cliente por el enlace', n);
  if not prueba then
    insert into public.notificacion (para, tablero, texto, persona_id) values (resp, 'siniestros', p.nombre || ' reportó un siniestro por el enlace: ' || que, e.persona_id);
  end if;
  update public.enlace set enviado = now(), respuestas = p_d - 'reporte', siniestro_id = s, ticket = n, poliza_id = pol where id = e.id;
  return jsonb_build_object('ok', true, 'numero', n, 'siniestro', s, 'atiende', (select em.nombre from public.empleado em where em.id = resp));
end $$;

-- 5. Al marcar hecha la tarea de una cotización por enlace, la oportunidad pasa sola a «Cotización» (presentada al cliente);
--    si la tarea se reabre, vuelve. No aplica si el ticket se anuló («no era una solicitud»). Nunca frena el cierre de la tarea.
create or replace function public.cotizacion_presentada() returns trigger language plpgsql security definer set search_path to '' as $$
declare o public.oportunidad;
begin
  begin
    if new.cerrada_at is not null then
      if exists (select 1 from public.ticket k where k.numero = new.ticket and k.anulado is not null) then return null; end if;
      update public.oportunidad set etapa = 'cotizado', actualizado = now() where id = new.oportunidad_id and etapa in ('nuevo', 'contactado') returning * into o;
      if found then
        insert into public.evento (persona_id, oportunidad_id, canal, texto, empleado_id)
        values (o.persona_id, o.id, 'crm', o.producto || ' → Cotización (presentada al cliente)', (select (public.mi_empleado()).id));
      end if;
    else
      update public.oportunidad set etapa = 'nuevo', actualizado = now() where id = new.oportunidad_id and etapa = 'cotizado';
    end if;
  exception when others then raise warning 'cotizacion_presentada: %', sqlerrm;
  end;
  return null;
end $$;
create or replace trigger cotizacion_presentada after update of cerrada_at on public.tarea for each row
  when (new.clave like 'enlace:%' and new.oportunidad_id is not null and (new.cerrada_at is null) <> (old.cerrada_at is null))
  execute function public.cotizacion_presentada();

revoke execute on function public.atencion_cotizar(text, jsonb), public.cotizacion_presentada() from public, anon, authenticated;
grant execute on function public.atencion_cotizar(text, jsonb) to service_role;
