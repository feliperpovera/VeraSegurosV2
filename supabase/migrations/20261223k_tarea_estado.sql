-- Tareas (Felipe, 2026-12-23): orden por importancia y estado "en curso". puntos y motivo los pone el agente en cada lectura; el estado lo pone la persona.
alter table public.tarea add column puntos integer, add column motivo text,
  add column estado text not null default 'pendiente' check (estado in ('pendiente', 'parcial')),
  add column nota text, add column espera text check (espera in ('cliente', 'compania', 'companero')), add column parcial_desde timestamptz;

create or replace function public.agente_aplicar(para date default null) returns jsonb language plpgsql security definer set search_path to '' as $$
declare s int := 0; e int := 0; t int := 0; c int := 0;
begin
  if coalesce((select valor from public.parametro where clave = 'agente_tareas'), 0) <> 1 then return '{"apagado":true}'; end if;
  with n as (insert into public.siniestro (numero, estado, persona_id, poliza_id, descripcion, fecha_radicado)
    select numero, estado, persona_id, poliza_id, descripcion || ' (creado por el agente desde el correo)', (recibido at time zone 'America/Bogota')::date from public.agente_siniestros() returning numero, responsable_id, persona_id),
    av as (insert into public.notificacion (para, tablero, texto, persona_id) select responsable_id, 'siniestros', 'Siniestro nuevo desde el correo: N.º ' || numero, persona_id from n where responsable_id is not null)
    select count(*) into s from n;
  -- La compañía ya decidió: el estado avanza solo, nunca retrocede.
  with n as (update public.siniestro x set estado = y.est, actualizado = now() from (select siniestro, (array_agg(siniestro_estado order by recibido desc))[1] est from public.agente_correo where siniestro_estado in ('aprobado', 'objetado') group by 1) y
    where upper(ltrim(x.numero, '0')) = ltrim(y.siniestro, '0') and x.estado in ('reportado', 'documentos', 'compania', 'ajuste') returning x.numero, x.estado, x.responsable_id, x.persona_id),
    av as (insert into public.notificacion (para, tablero, texto, persona_id) select responsable_id, 'siniestros', 'La compañía dejó ' || estado || ' el siniestro N.º ' || numero, persona_id from n where responsable_id is not null)
    select count(*) into e from n;
  -- Respondido o pagado: la tarea se cierra sola.
  update public.tarea x set cerrada_at = now(), resultado = 'hecho' where x.cerrada_at is null and x.estado <> 'parcial' and (x.clave like 'correo:%' or x.clave like 'cobro:%' or x.clave like 'siniestro:%')
    and (x.clave not like 'correo:%' or x.creado > now() - make_interval(days => (select valor::int - 1 from public.parametro where clave = 'agente_dias'))) -- un correo viejo sin respuesta no se da por hecho
    and not exists (select 1 from public.agente_plan() p where p.clave = x.clave and p.tipo <> 'tarea');
  get diagnostics c = row_count;
  -- Un solo aviso por persona en cada lectura, no uno por tarea.
  with n as (insert into public.tarea (clave, asignada_a, titulo, vence, persona_id) select p.clave, p.asignada_a, p.titulo, greatest(p.vence, agente_aplicar.para), p.persona_id from public.agente_plan() p where p.tarea_id is null and p.tipo <> 'tarea' and p.asignada_a is not null on conflict (clave) do nothing returning asignada_a, titulo, persona_id),
    av as (insert into public.notificacion (para, tablero, texto, persona_id) select asignada_a, 'tareas', case when count(*) = 1 then 'Tarea nueva: ' || min(titulo) else 'Tienes ' || count(*) || ' tareas nuevas: ' || left(string_agg(titulo, ' · '), 160) || '…' end, case when count(*) = 1 then (array_agg(persona_id))[1] end from n group by asignada_a)
    select count(*) into t from n;
  -- Una tarea en curso se cierra sola cuando llega un correo nuevo del mismo hilo: la tarea nueva la reemplaza.
  update public.tarea x set cerrada_at = now(), resultado = 'respondieron' where x.cerrada_at is null and x.estado = 'parcial' and x.clave like 'correo:%'
    and exists (select 1 from public.tarea y where y.cerrada_at is null and y.id <> x.id and y.clave like 'correo:%' and split_part(y.clave, ':', 2) = split_part(x.clave, ':', 2) and y.creado > x.creado);
  -- El orden y el porqué de cada tarea abierta, para que Tareas muestre lo mismo que el correo de la mañana.
  update public.tarea x set puntos = p.puntos, motivo = p.motivo from public.agente_plan() p where p.tarea_id = x.id and x.cerrada_at is null and (x.puntos, x.motivo) is distinct from (p.puntos, p.motivo);
  return jsonb_build_object('siniestros', s, 'estados', e, 'tareas', t, 'cerradas', c);
end $$;
revoke execute on function public.agente_aplicar(date) from public, anon, authenticated;
