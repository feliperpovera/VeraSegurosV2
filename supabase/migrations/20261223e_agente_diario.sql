-- Agente diario (Felipe, 2026-12-23): lee el correo de Vera, arma las tareas y siniestros y manda a cada quien su día a las 6:30.
-- Nace apagado: lee y propone. agente_tareas = 1 crea tareas y siniestros; agente_envio = 1 manda el correo. Los correos nunca se marcan como leídos.
alter table public.tarea add column clave text;
create unique index tarea_clave on public.tarea (clave);

create table public.agente_correo (
  mid text primary key, ids jsonb not null default '{}', de text not null, de_nombre text, para text[] not null default '{}', asunto text not null default '', base text not null default '',
  recibido timestamptz not null, vista text, texto text, tipo text not null, urgente boolean not null default false, siniestro text, siniestro_estado text, numeros text[] not null default '{}',
  persona_id uuid references public.persona(id) on delete set null, poliza_id uuid references public.poliza(id) on delete set null, responsable_id uuid references public.empleado(id),
  vinculado boolean not null default false, creado timestamptz not null default now());
create index on public.agente_correo (base, recibido); create index on public.agente_correo (recibido); create index on public.agente_correo (siniestro) where siniestro is not null;
create index on public.agente_correo (persona_id); create index on public.agente_correo (poliza_id); create index on public.agente_correo (responsable_id);
alter table public.agente_correo enable row level security;
create policy leer on public.agente_correo for select using ((select public.es_gerente()) or responsable_id = (select (public.mi_empleado()).id));

create table public.agente_envio (fecha date not null, empleado_id uuid not null references public.empleado(id), asunto text, items jsonb, enviado timestamptz, error text, primary key (fecha, empleado_id));
create index on public.agente_envio (empleado_id);
alter table public.agente_envio enable row level security;
create policy leer on public.agente_envio for select using ((select public.es_gerente()));

alter table public.parametro drop constraint parametro_unidad_check;
alter table public.parametro add constraint parametro_unidad_check check (unidad = any (array['días', '%', '$', 'horas', 'mensajes', 'puntos', 'veces', 'pólizas', 'interruptor']));
insert into public.parametro (clave, valor, unidad, nombre, descripcion, minimo, maximo, area) values
  ('agente_tareas', 0, 'interruptor', 'Agente: crear tareas y siniestros', '1 crea en el CRM las tareas y siniestros que el agente encuentra en el correo y la cartera. 0 solo los propone.', 0, 1, 'Agente diario'),
  ('agente_envio', 0, 'interruptor', 'Agente: enviar el correo de las 6:30', '1 envía a cada persona su día, de lunes a viernes sin festivos. 0 no envía nada.', 0, 1, 'Agente diario'),
  ('agente_dias', 10, 'días', 'Agente: días de correo pendientes', 'Un correo sin respuesta deja de aparecer después de estos días.', 2, 60, 'Agente diario');

-- Cliente, póliza y responsable de cada correo nuevo.
create function public.agente_vincular() returns integer language plpgsql security definer set search_path to '' as $$
declare n int; vera uuid := (select id from public.empleado where codigo = 'VERA');
begin
  update public.agente_correo c set poliza_id = x.poliza, persona_id = x.persona, vinculado = true,
    responsable_id = coalesce(
      case when c.tipo = 'oferta' then (select empleado_id from public.reparto where area = 'ventas') end,
      -- Quien ya lo recibió: primero el responsable de la póliza si está entre los destinatarios, luego el primero en "Para".
      (select e.id from public.empleado e where e.id = x.operativo and e.activo and lower(e.email) = any(c.para)),
      (select e.id from public.empleado e where e.activo and e.rol <> 'comercial' and lower(e.email) = any(c.para) and lower(e.email) <> 'feliperestrepo@veraseguros.com' order by array_position(c.para, lower(e.email)) limit 1),
      (select e.id from public.empleado e where e.activo and c.ids ? lower(e.email) and lower(e.email) <> 'feliperestrepo@veraseguros.com' and c.tipo <> 'siniestro' order by (e.rol = 'gerente') limit 1), -- llegó a su buzón por un alias o copia oculta
      case when c.tipo = 'siniestro' then (select empleado_id from public.reparto where area = 'siniestros') end,
      case when c.tipo = 'cobro' and x.poliza is not null then (select empleado_id from public.reparto where area = 'cartera') end,
      (select e.id from public.empleado e where e.id = x.operativo and e.activo and e.id <> vera),
      (select e.id from public.empleado e where lower(e.email) = 'feliperestrepo@veraseguros.com'))
  from (
    select a.mid, p.id as poliza, p.operativo_id as operativo, coalesce(p.persona_id, pe.id) as persona
    from public.agente_correo a
    left join lateral (select q.id, q.persona_id, q.operativo_id from public.poliza q where cardinality(a.numeros) > 0 and (q.clave_m1 = any(a.numeros) or q.clave_m3 = any(a.numeros)) and length(q.clave_m1) >= 7
      order by (q.estado = 'vigente') desc, array_position(a.numeros, q.clave_m1) nulls last, q.vigencia_hasta desc nulls last limit 1) p on true
    left join lateral (select r.id from public.persona r where r.cedula = any(a.numeros) or (a.de not like '%@veraseguros.com' and lower(r.email) = a.de)
      order by (r.cedula = any(a.numeros)) desc nulls last limit 1) pe on p.id is null
    where not a.vinculado and a.tipo not in ('ruido', 'enviado')
  ) x where x.mid = c.mid;
  get diagnostics n = row_count;
  return n;
end $$;

-- Todo lo que hay que hacer hoy, en orden de importancia: correo sin gestionar, cartera vencida, siniestros quietos y tareas abiertas.
create function public.agente_plan() returns table (clave text, tipo text, asignada_a uuid, titulo text, motivo text, puntos int, vence date, persona_id uuid, correo text, tarea_id uuid)
language sql stable security definer set search_path to '' as $$
  with hoy as (select (now() at time zone 'America/Bogota')::date d),
  hilos as ( -- último correo de fuera (o reenviado) por asunto, si nadie de Vera respondió después
    select distinct on (coalesce('sin:' || c.siniestro, c.base)) c.* from public.agente_correo c
    where c.tipo not in ('ruido', 'informativo', 'enviado') and c.vinculado
      and c.recibido > now() - make_interval(days => (select valor::int from public.parametro where parametro.clave = 'agente_dias'))
    order by coalesce('sin:' || c.siniestro, c.base), c.recibido desc),
  pend as (select h.*, greatest(0, (select d from hoy) - (h.recibido at time zone 'America/Bogota')::date) dias from hilos h
    where not (h.tipo = 'oferta' and exists (select 1 from public.oportunidad o where o.persona_id = h.persona_id) and not exists (select 1 from public.oportunidad o where o.persona_id = h.persona_id and o.etapa not in ('emitido', 'perdido')))
      -- En el buzón general, un remitente que no es cliente suele ser publicidad: no es un pendiente (se cuenta aparte).
      and not (h.tipo = 'cliente' and h.persona_id is null and h.responsable_id = (select id from public.empleado where lower(email) = 'feliperestrepo@veraseguros.com'))
      and not exists (select 1 from public.agente_correo r where r.recibido > h.recibido and r.tipo <> 'ruido' and r.de like '%@veraseguros.com' and r.tipo <> 'interno'
      and (r.base = h.base or (h.siniestro is not null and r.siniestro = h.siniestro)))),
  correos as (
    select 'correo:' || md5(coalesce('sin:' || p.siniestro, p.base)) || ':' || to_char(p.recibido, 'YYMMDD') clave, 'correo' tipo, p.responsable_id asignada_a,
      left(case p.tipo when 'retiro' then 'Frenar o tramitar retiro: ' when 'siniestro' then 'Siniestro: ' when 'oferta' then 'Cerrar venta: ' when 'cobro' then 'Resolver cobro: ' when 'renovacion' then 'Renovación: '
        when 'cliente' then 'Responder: ' when 'compania' then 'Responder a la compañía: ' else 'Gestionar: ' end
        || regexp_replace(regexp_replace(p.asunto, '^\s*((re|rv|fw|fwd)\s*:\s*|\[[^\]]{1,20}\]\s*)+|^.*ELIGI[ÓO] OFERTA[^:]*:\s*', '', 'i'), '\s+', ' ', 'g'), 150) titulo,
      case when p.tipo = 'oferta' then 'eligió su seguro en la página' else coalesce(p.de_nombre, p.de) end || case p.dias when 0 then ', llegó hoy' when 1 then ', espera desde ayer' else ', espera hace ' || p.dias || ' días' end motivo,
      least(94, case p.tipo when 'retiro' then 88 when 'oferta' then greatest(66, 86 - 4 * p.dias) when 'siniestro' then 82 when 'cliente' then 70 when 'interno' then 66 when 'renovacion' then 66 when 'cobro' then 64
        else case when p.asunto ~* '^\s*re\s*:' or p.persona_id is not null then 58 else 44 end end + case when p.urgente then 6 else 0 end + case when p.tipo = 'oferta' then 0 else least(p.dias, 4) end) puntos,
      (select d from hoy) vence, p.persona_id, p.mid correo
    from pend p),
  cobros as (
    select distinct on (p.numero) 'cobro:' || p.numero || ':' || p.mora_desde clave, 'cobro' tipo, coalesce((select empleado_id from public.reparto where area = 'cartera'), p.operativo_id) asignada_a,
      'Cobrar ' || p.aseguradora || ' ' || p.ramo || ' N.º ' || p.numero || ' · $' || replace(to_char(p.saldo, 'FM999,999,999,990'), ',', '.') titulo,
      case when p.cancela_por_mora is not null then 'cancelación por no pago con fecha ' || to_char(p.cancela_por_mora, 'DD/MM') || ', ' else '' end || ((select d from hoy) - p.mora_desde) || ' días en mora' motivo,
      case when p.cancela_por_mora is not null then 95 when (select d from hoy) - p.mora_desde <= 45 then 68 + least(6, (p.saldo / 500000)::int) else 60 end puntos, (select d from hoy) vence, p.persona_id, null::text correo
    from public.produccion p where p.estado = 'vigente' and p.tipo <> 'modificacion' and p.cartera = 'vencida' and p.mora_desde is not null and coalesce(p.saldo, 0) > 0 order by p.numero, p.mora_desde),
  quietos as (
    select 'siniestro:' || s.id || ':' || to_char(s.actualizado, 'YYMMDD') clave, 'siniestro' tipo, s.responsable_id asignada_a, 'Seguimiento al siniestro ' || coalesce('N.º ' || s.numero, left(regexp_replace(s.descripcion, '\s+', ' ', 'g'), 60)) titulo,
      'sin movimiento hace ' || ((select d from hoy) - s.actualizado::date) || ' días' motivo, 62 puntos, (select d from hoy) vence, s.persona_id, null::text correo
    from public.siniestro s where s.estado not in ('pagado', 'objetado') and s.actualizado < now() - interval '7 days'),
  nuevos as (select * from correos union all select * from cobros union all select * from quietos),
  abiertas as (
    select t.clave, 'tarea' tipo, t.asignada_a, t.titulo, case when v.f is not null then 'la póliza vence ' || case when v.f - (select d from hoy) <= 0 then 'hoy' else 'en ' || (v.f - (select d from hoy)) || ' días' end
        when t.vence < (select d from hoy) then 'atrasada desde el ' || to_char(t.vence, 'DD/MM') when t.vence = (select d from hoy) then 'para hoy' else 'para el ' || to_char(t.vence, 'DD/MM') end motivo,
      case when v.f is not null then case when v.f - (select d from hoy) <= 7 then 80 when v.f - (select d from hoy) <= 15 then 67 when t.vence <= (select d from hoy) then 54 else 30 end
        when t.vence < (select d from hoy) then 69 when t.vence = (select d from hoy) then 60 else 35 end puntos, t.vence, t.persona_id, null::text correo, t.id tarea_id
    from public.tarea t left join lateral (select to_date(substring(t.titulo from 'vence (\d{2}/\d{2}/\d{4})'), 'DD/MM/YYYY') f) v on t.titulo like 'Renovar %'
    where t.cerrada_at is null)
  select n.*, t.id from nuevos n left join public.tarea t on t.clave = n.clave where t.id is null or t.cerrada_at is null
  union all
  select a.* from abiertas a where (a.clave is null or not exists (select 1 from nuevos n where n.clave = a.clave))
    and not (a.titulo like 'Llamar%' and exists (select 1 from correos c where c.titulo like 'Cerrar venta%' and c.persona_id = a.persona_id)) $$;

-- Siniestros con número en el correo que todavía no están en el CRM.
create function public.agente_siniestros() returns table (numero text, estado text, persona_id uuid, poliza_id uuid, descripcion text, recibido timestamptz) language sql stable security definer set search_path to '' as $$
  select distinct on (c.siniestro) c.siniestro, (array['compania', 'ajuste', 'aprobado', 'objetado'])[max(array_position(array['compania', 'ajuste', 'aprobado', 'objetado'], c.siniestro_estado)) over (partition by c.siniestro)],
    first_value(c.persona_id) over (partition by c.siniestro order by (c.persona_id is null), (strpos(c.asunto, c.siniestro) = 0), c.recibido), first_value(c.poliza_id) over (partition by c.siniestro order by (c.poliza_id is null), (strpos(c.asunto, c.siniestro) = 0), c.recibido),
    regexp_replace(c.asunto, '^\s*((re|rv|fw|fwd)\s*:\s*)+', '', 'i'), min(c.recibido) over (partition by c.siniestro)
  from public.agente_correo c where c.siniestro is not null and c.tipo in ('siniestro', 'informativo')
    and not exists (select 1 from public.siniestro s where upper(ltrim(s.numero, '0')) = ltrim(c.siniestro, '0'))
  order by c.siniestro, c.recibido desc $$;

create function public.agente_aplicar() returns jsonb language plpgsql security definer set search_path to '' as $$
declare s int := 0; e int := 0; t int := 0; c int := 0;
begin
  if coalesce((select valor from public.parametro where clave = 'agente_tareas'), 0) <> 1 then return '{"apagado":true}'; end if;
  insert into public.siniestro (numero, estado, persona_id, poliza_id, descripcion, fecha_radicado)
    select numero, estado, persona_id, poliza_id, descripcion || ' (creado por el agente desde el correo)', (recibido at time zone 'America/Bogota')::date from public.agente_siniestros();
  get diagnostics s = row_count;
  -- La compañía ya decidió: el estado avanza solo, nunca retrocede.
  update public.siniestro x set estado = y.est, actualizado = now() from (select siniestro, (array_agg(siniestro_estado order by recibido desc))[1] est from public.agente_correo where siniestro_estado in ('aprobado', 'objetado') group by 1) y
    where upper(ltrim(x.numero, '0')) = ltrim(y.siniestro, '0') and x.estado in ('reportado', 'documentos', 'compania', 'ajuste');
  get diagnostics e = row_count;
  -- Respondido o pagado: la tarea se cierra sola.
  update public.tarea x set cerrada_at = now(), resultado = 'hecho' where x.cerrada_at is null and (x.clave like 'correo:%' or x.clave like 'cobro:%' or x.clave like 'siniestro:%')
    and (x.clave not like 'correo:%' or x.creado > now() - make_interval(days => (select valor::int - 1 from public.parametro where clave = 'agente_dias'))) -- un correo viejo sin respuesta no se da por hecho
    and not exists (select 1 from public.agente_plan() p where p.clave = x.clave and p.tipo <> 'tarea');
  get diagnostics c = row_count;
  insert into public.tarea (clave, asignada_a, titulo, vence, persona_id) select p.clave, p.asignada_a, p.titulo, p.vence, p.persona_id from public.agente_plan() p where p.tarea_id is null and p.tipo <> 'tarea' and p.asignada_a is not null on conflict (clave) do nothing;
  get diagnostics t = row_count;
  return jsonb_build_object('siniestros', s, 'estados', e, 'tareas', t, 'cerradas', c);
end $$;
-- Guarda lo leído. El mismo correo puede llegar a varios buzones (o estar en Enviados de uno y en la bandeja de otro): una sola fila.
create function public.agente_guardar(filas jsonb) returns integer language plpgsql security definer set search_path to '' as $$
declare n int;
begin
  insert into public.agente_correo as a (mid, ids, de, de_nombre, para, asunto, base, recibido, vista, texto, tipo, urgente, siniestro, siniestro_estado, numeros)
    select distinct on (x.mid) x.mid, x.ids, x.de, x.de_nombre, x.para, x.asunto, x.base, x.recibido, x.vista, x.texto, x.tipo, x.urgente, x.siniestro, x.siniestro_estado, x.numeros
    from jsonb_populate_recordset(null::public.agente_correo, filas) x order by x.mid, (x.tipo = 'enviado')
  on conflict (mid) do update set ids = a.ids || excluded.ids, tipo = case when excluded.tipo = 'enviado' then a.tipo else excluded.tipo end, urgente = a.urgente or excluded.urgente,
    siniestro = coalesce(excluded.siniestro, a.siniestro), siniestro_estado = coalesce(excluded.siniestro_estado, a.siniestro_estado), texto = coalesce(excluded.texto, a.texto),
    numeros = case when excluded.tipo = 'enviado' then a.numeros else excluded.numeros end, vinculado = a.vinculado and excluded.tipo in ('enviado', a.tipo);
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function public.agente_guardar(jsonb), public.agente_vincular(), public.agente_plan(), public.agente_siniestros(), public.agente_aplicar() from public, anon, authenticated;

insert into public.automatizacion (jobname, nombre, descripcion, area) values
  ('agente-leer', 'Agente: leer el correo', 'Lee los buzones de Vera sin marcarlos como leídos, clasifica cada correo y le pone responsable.', 'Agente diario'),
  ('agente-dia', 'Agente: correo de las 6:30', 'Manda a cada persona sus prioridades del día. No sale fines de semana ni festivos, ni mientras esté apagado en Agente diario.', 'Agente diario');

-- Dirección del flujo de Azure (verabot-leer): se guarda una sola vez desde la terminal y esta puerta se borra enseguida (drop al final).
create function public.agente_guardar_url(u text) returns boolean language plpgsql security definer set search_path to '' as $$
begin
  if u !~ '^https://prod-[0-9]+\.[a-z]+\.logic\.azure\.com(:443)?/workflows/[0-9a-f]{32}/triggers/Pedido/paths/invoke\?' or exists (select 1 from public.config_interna where k = 'correo_leer') then return false; end if;
  insert into public.config_interna (k, v) values ('correo_leer', u); return true;
end $$;
-- >>> después de guardar la dirección
drop function public.agente_guardar_url(text);

-- Cada 15 min lee el correo; a las 6:30 de Colombia sale el correo del día (la función salta fines de semana y festivos).
select cron.schedule('agente-leer', '*/15 * * * *', $c$select net.http_post(url:='https://cwfvqusyvfdohjmgefli.supabase.co/functions/v1/agente', headers:=jsonb_build_object('x-tarea',(select v from public.config_interna where k='tareas_token'),'content-type','application/json'), body:='{"accion":"leer"}'::jsonb, timeout_milliseconds:=140000)$c$);
select cron.schedule('agente-dia', '30 11 * * 1-5', $c$select net.http_post(url:='https://cwfvqusyvfdohjmgefli.supabase.co/functions/v1/agente', headers:=jsonb_build_object('x-tarea',(select v from public.config_interna where k='tareas_token'),'content-type','application/json'), body:='{"accion":"dia"}'::jsonb, timeout_milliseconds:=140000)$c$);
