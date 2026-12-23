-- IA del agente (Felipe, 2026-12-23): Haiku 5.5 titula, resume y clasifica cada correo una sola vez, con la llave de RevUp mientras abre la de Vera. Tope mensual en USD.
alter table public.agente_correo add column ia jsonb;
insert into public.parametro (clave, valor, unidad, nombre, descripcion, minimo, maximo, area) values
  ('agente_ia_tope', 5, '$', 'Agente: tope de IA al mes (USD)', 'Al llegar a este gasto en dólares el agente sigue solo con reglas hasta el otro mes. 0 apaga la IA.', 0, 50, 'Agente diario');

create function public.agente_ia(filas jsonb) returns integer language plpgsql security definer set search_path to '' as $$
declare n int;
begin
  update public.agente_correo c set ia = x.f - 'mid', urgente = (x.f ->> 'urgente')::boolean, vinculado = false,
    -- Un retiro o un siniestro sin número nunca se descarta solo por la IA.
    tipo = case when (x.f ->> 'accion')::boolean then case when x.f ->> 'tipo' = 'informativo' then c.tipo else x.f ->> 'tipo' end when c.tipo = 'retiro' then c.tipo else 'informativo' end
  from (select f from jsonb_array_elements(filas) f) x where c.mid = x.f ->> 'mid' and c.ia is null;
  get diagnostics n = row_count; return n;
end $$;
revoke execute on function public.agente_ia(jsonb) from public, anon, authenticated;

create or replace function public.agente_vincular() returns integer language plpgsql security definer set search_path to '' as $$
declare n int; vera uuid := (select id from public.empleado where codigo = 'VERA');
begin
  update public.agente_correo c set poliza_id = x.poliza, persona_id = x.persona, vinculado = true,
    responsable_id = coalesce(
      case when c.tipo = 'oferta' then (select empleado_id from public.reparto where area = 'ventas') end,
      case when c.tipo = 'siniestro' then (select empleado_id from public.reparto where area = 'siniestros') end, -- todo siniestro es de quien lleva siniestros
      -- Quien ya lo recibió: primero el responsable de la póliza si está entre los destinatarios, luego el primero en "Para".
      (select e.id from public.empleado e where e.id = x.operativo and e.activo and lower(e.email) = any(c.para)),
      (select e.id from public.empleado e where e.activo and e.rol <> 'comercial' and lower(e.email) = any(c.para) and lower(e.email) <> 'feliperestrepo@veraseguros.com' order by array_position(c.para, lower(e.email)) limit 1),
      (select r.empleado_id from public.reparto r where r.area = c.ia ->> 'area'), -- llegó al buzón general: decide el ramo que leyó la IA
      (select e.id from public.empleado e where e.activo and c.ids ? lower(e.email) and lower(e.email) <> 'feliperestrepo@veraseguros.com' order by (e.rol = 'gerente') limit 1), -- llegó a su buzón por un alias o copia oculta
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

create or replace function public.agente_plan() returns table (clave text, tipo text, asignada_a uuid, titulo text, motivo text, puntos int, vence date, persona_id uuid, correo text, tarea_id uuid)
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
      left(coalesce(p.ia ->> 'titulo', case p.tipo when 'retiro' then 'Frenar o tramitar retiro: ' when 'siniestro' then 'Siniestro: ' when 'oferta' then 'Cerrar venta: ' when 'cobro' then 'Resolver cobro: ' when 'renovacion' then 'Renovación: '
        when 'cliente' then 'Responder: ' when 'compania' then 'Responder a la compañía: ' else 'Gestionar: ' end
        || regexp_replace(regexp_replace(p.asunto, '^\s*((re|rv|fw|fwd)\s*:\s*|\[[^\]]{1,20}\]\s*)+|^.*ELIGI[ÓO] OFERTA[^:]*:\s*', '', 'i'), '\s+', ' ', 'g')), 150) titulo,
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

create or replace function public.agente_guardar(filas jsonb) returns integer language plpgsql security definer set search_path to '' as $$
declare n int;
begin
  insert into public.agente_correo as a (mid, ids, de, de_nombre, para, asunto, base, recibido, vista, texto, tipo, urgente, siniestro, siniestro_estado, numeros)
    select distinct on (x.mid) x.mid, x.ids, x.de, x.de_nombre, x.para, x.asunto, x.base, x.recibido, x.vista, x.texto, x.tipo, x.urgente, x.siniestro, x.siniestro_estado, x.numeros
    from jsonb_populate_recordset(null::public.agente_correo, filas) x order by x.mid, (x.tipo = 'enviado')
  on conflict (mid) do update set ids = a.ids || excluded.ids, tipo = case when excluded.tipo = 'enviado' or a.ia is not null then a.tipo else excluded.tipo end, urgente = case when a.ia is not null then a.urgente else a.urgente or excluded.urgente end,
    siniestro = coalesce(excluded.siniestro, a.siniestro), siniestro_estado = coalesce(excluded.siniestro_estado, a.siniestro_estado), texto = coalesce(excluded.texto, a.texto),
    numeros = case when excluded.tipo = 'enviado' then a.numeros else excluded.numeros end, vinculado = a.vinculado and (a.ia is not null or excluded.tipo in ('enviado', a.tipo));
  get diagnostics n = row_count;
  return n;
end $$;
