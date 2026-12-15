-- Un taxi solo puede tener ofertas de planes de taxi (caso TEK392, 2026-12-15). La regla vive en la base para que aplique a todo lo que lee
-- auto_oferta: cotizador, correos, WhatsApp, renovaciones y CRM. Lo que no sirve queda como evento 'error' (se ve el motivo, nunca el precio como oferta).
-- Si una aseguradora saca un plan de taxi con otro nombre, agregarlo en plan_sirve_taxi.
create or replace function public.es_taxi(p_datos jsonb, p_respuesta jsonb) returns boolean language sql immutable set search_path = '' as $$
  select coalesce(p_respuesta #>> '{data,insurable_objects,0,vehicle,vehicle_risk,use_type}', p_datos ->> 'uso', '') ~* '^taxi'
      or coalesce(p_respuesta #>> '{data,insurable_objects,0,vehicle,line}', '') ~* '\mtaxi\M';
$$;
create or replace function public.plan_sirve_taxi(p_oferta jsonb) returns boolean language sql immutable set search_path = '' as $$
  select coalesce(p_oferta ->> 'plan', '') ~* 'taxi' or coalesce(p_oferta ->> 'renovacion', '') = 'true';
$$;
create or replace function public.oferta_taxi_error(p_oferta jsonb) returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_object('aseguradora', p_oferta ->> 'aseguradora', 'estado', 'Sin plan para taxi', 'tecnico', false,
    'mensaje', left(format('Cotizó «%s» por %s, que no es plan de taxi', p_oferta ->> 'plan', p_oferta ->> 'precio'), 200), 'oferta_descartada', p_oferta);
$$;
create or replace function public.auto_oferta_taxi() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.evento = 'oferta' and not public.plan_sirve_taxi(new.data)
     and exists (select 1 from public.auto_cotizacion c where c.id = new.cotizacion_id and public.es_taxi(c.datos, c.respuesta)) then
    new.evento := 'error'; new.data := public.oferta_taxi_error(new.data);
  end if;
  return new;
end $$;
drop trigger if exists auto_oferta_taxi on public.auto_oferta;
create trigger auto_oferta_taxi before insert or update on public.auto_oferta for each row execute function public.auto_oferta_taxi();
-- La oferta puede llegar antes que la ficha del vehículo: al guardarse la respuesta se revisan las que ya estaban.
create or replace function public.auto_cotizacion_taxi() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if public.es_taxi(new.datos, new.respuesta) then
    update public.auto_oferta o set evento = 'error', data = public.oferta_taxi_error(o.data)
     where o.cotizacion_id = new.id and o.evento = 'oferta' and not public.plan_sirve_taxi(o.data);
  end if;
  return null;
end $$;
drop trigger if exists auto_cotizacion_taxi on public.auto_cotizacion;
create trigger auto_cotizacion_taxi after update of respuesta on public.auto_cotizacion for each row execute function public.auto_cotizacion_taxi();
revoke execute on function public.auto_oferta_taxi(), public.auto_cotizacion_taxi() from public, anon, authenticated;
-- Las que ya estaban guardadas.
update public.auto_oferta o set evento = 'error', data = public.oferta_taxi_error(o.data) from public.auto_cotizacion c
 where c.id = o.cotizacion_id and o.evento = 'oferta' and public.es_taxi(c.datos, c.respuesta) and not public.plan_sirve_taxi(o.data);
