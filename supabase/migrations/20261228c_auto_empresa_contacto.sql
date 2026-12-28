-- Empresas: la ficha se busca por NIT (con o sin dígito de verificación), no por el celular, que puede ser de la persona de contacto.
-- El contacto queda como segundo teléfono/correo, en el historial y en la tarea de llamar.
create or replace function public.crm_desde_auto(c auto_cotizacion)
 returns void language plpgsql security definer set search_path to ''
as $function$
declare
  d jsonb := c.datos;
  tel text := right(regexp_replace(coalesce(d->>'tel', ''), '\D', '', 'g'), 10);
  emp jsonb := d->'empresa';
  con text := concat_ws(' · ', nullif(emp->'contacto'->>'nombre', ''), nullif(emp->'contacto'->>'tel', ''), nullif(emp->'contacto'->>'email', ''));
  asesor uuid;
  p uuid;
  o uuid;
begin
  if tel !~ '^3\d{9}$' then return; end if;
  select id into asesor from public.empleado where email = coalesce(d->>'empleado', 'comercial@veraseguros.com') and activo;

  if emp is not null then
    select id into p from public.persona where cedula in (d->>'doc', (d->>'doc') || coalesce(emp->>'dv', '')) order by (cedula = d->>'doc') desc limit 1;
    if p is null then select id into p from public.persona where telefono = tel and cedula is null; end if;
  else
    select id into p from public.persona where telefono = tel or (d->>'doc' <> '' and cedula = d->>'doc') order by (telefono = tel) desc limit 1;
  end if;
  if p is null then
    -- telefono es único: si ya es de otra ficha (el contacto también es cliente), va como segundo teléfono
    insert into public.persona (nombre, cedula, telefono, telefono2, email, asesor_id)
    values (initcap(trim(concat_ws(' ', d->>'nombre', d->>'apellido'))), nullif(d->>'doc', ''),
      case when not exists (select 1 from public.persona where telefono = tel) then tel end,
      case when exists (select 1 from public.persona where telefono = tel) then tel end, nullif(d->>'email', ''), asesor)
    returning id into p;
  else
    update public.persona set cedula = coalesce(cedula, nullif(d->>'doc', '')), email = coalesce(email, nullif(d->>'email', '')),
      telefono2 = case when emp is not null and telefono is distinct from tel then coalesce(telefono2, tel) else telefono2 end,
      email2 = case when emp is not null and email is not null and lower(email) is distinct from lower(d->>'email') then coalesce(email2, nullif(d->>'email', '')) else email2 end,
      asesor_id = coalesce(asesor_id, asesor) where id = p;
  end if;

  select id into o from public.oportunidad where persona_id = p and producto = 'Autos' and etapa not in ('emitido', 'perdido') limit 1;
  if o is null then
    insert into public.oportunidad (persona_id, producto, origen, etapa, asesor_id, creado)
    values (p, 'Autos', case when d ? 'empleado' then 'crm' else 'cotizador web' end, case when c.estado = 'aceptada' then 'cotizado' else 'nuevo' end, asesor, c.creado)
    returning id into o;
  elsif c.estado = 'aceptada' then
    update public.oportunidad set etapa = 'cotizado', actualizado = now() where id = o and etapa in ('nuevo', 'contactado');
  end if;

  insert into public.evento (persona_id, oportunidad_id, canal, texto, enlace, creado)
  values (p, o, case when d ? 'empleado' then 'crm' else 'web' end,
    'Cotizó auto ' || coalesce(nullif(d->>'placa', ''), '0 km') || case when c.estado = 'aceptada' then '' else ' (no se pudo cotizar en línea)' end
      || case when con <> '' then '. Contacto: ' || con else '' end,
    'https://veraseguros.com/seguros/auto/?ver=' || c.id || '.' || c.token || '#cotizador', c.creado);

  if asesor is not null and not exists (select 1 from public.tarea where oportunidad_id = o and cerrada_at is null) then
    insert into public.tarea (persona_id, oportunidad_id, asignada_a, titulo, vence)
    values (p, o, asesor, 'Llamar: cotizó auto ' || coalesce(nullif(d->>'placa', ''), '0 km')
      || case when con <> '' then ' · contacto ' || concat_ws(' ', nullif(emp->'contacto'->>'nombre', ''), tel) else '' end, (c.creado at time zone 'America/Bogota')::date);
  end if;
exception when others then
  raise warning 'crm_desde_auto %: %', c.id, sqlerrm;
end $function$;
