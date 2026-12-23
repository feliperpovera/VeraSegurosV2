-- Pólizas de autos emitidas a personas que llegaron por Google Ads (gclid) y aceptaron cookies de publicidad.
-- La lee la función ads-ventas (CSV para Google Ads → Data manager → HTTPS). Sin datos personales. No incluye pruebas ni empleados.
insert into public.config_interna (k, v) values ('ads_ventas_key', encode(extensions.gen_random_bytes(24), 'hex')) on conflict (k) do nothing;
create or replace function public.ads_ventas() returns table (gclid text, hora text, valor numeric, orden uuid)
language sql stable security definer set search_path = public as $$
  select distinct on (po.id) c.datos->'utm'->>'gclid', to_char(po.creado at time zone 'America/Bogota', 'YYYY-MM-DD HH24:MI:SS') || '-0500', po.prima_neta, po.id
  from poliza po join persona pe on pe.id = po.persona_id
  join auto_cotizacion c on c.creado < po.creado and c.creado > po.creado - interval '90 days' and (
       (length(coalesce(c.datos->>'placa', '')) >= 5 and upper(c.datos->>'placa') = upper(po.datos->>'placa'))
    or (coalesce(c.datos->>'doc', '') ~ '^\d{5,12}$' and c.datos->>'doc' = pe.cedula)
    or (length(coalesce(c.datos->>'tel', '')) = 10 and c.datos->>'tel' = right(regexp_replace(coalesce(pe.telefono, ''), '\D', '', 'g'), 10)))
  where po.ramo = 'Autos' and po.tipo in ('nueva', 'traslado') and po.estado = 'vigente' and po.prima_neta > 0 and po.creado > now() - interval '90 days'
    and coalesce(c.datos->'utm'->>'gclid', '') <> '' and c.datos->'utm'->>'ads' = 'true'
    and not (c.datos ? 'prueba') and not (c.datos ? 'empleado') and coalesce(c.datos->>'email', '') <> 'pruebas@veraseguros.com'
  order by po.id, c.creado desc
$$;
revoke all on function public.ads_ventas() from public, anon, authenticated;
grant execute on function public.ads_ventas() to service_role;
