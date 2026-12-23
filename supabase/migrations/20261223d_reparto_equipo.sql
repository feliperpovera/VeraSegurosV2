-- Quién responde por cada área (Felipe, 23-dic-2026). Cambiar un responsable = cambiar una fila de reparto.
create table public.reparto (area text primary key, empleado_id uuid not null references public.empleado(id), nota text);
alter table public.reparto enable row level security;
create policy leer on public.reparto for select using ((select public.es_empleado()));
create policy editar on public.reparto for update using ((select public.es_gerente())) with check ((select public.es_gerente()));
insert into public.reparto (area, empleado_id, nota)
select v.area, e.id, v.nota from (values
  ('siniestros', 'María Isabel', null), ('cartera', 'Julián', null), ('ventas', 'Julián', null),
  ('colectiva', 'Alejandro', 'Todas las compañías; manda sobre el ramo'), ('Autos', 'Alejandro', 'Livianos y pesados'), ('SOAT', 'Alejandro', null),
  ('Empresarial', 'Nicolás', null), ('Cumplimiento', 'Nicolás', null), ('Hogar', 'Nicolás', null),
  ('Responsabilidad civil', 'Nicolás', 'Por confirmar'), ('ARL', 'Nicolás', 'Por confirmar'), ('Arrendamiento', 'Nicolás', null), ('Otro', 'Nicolás', 'Transporte y arrendamiento'), ('Mascotas', 'Julián', 'Vienen dentro del ramo Otro'),
  ('Vida', 'Julián', 'Individual; Alejandro apoya'), ('Salud', 'Julián', 'Individual'), ('Renta', 'Julián', 'Por confirmar'),
  ('Accidentes personales', 'Julián', 'Por confirmar'), ('Viajes', 'Julián', 'Por confirmar')) v(area, quien, nota)
join public.empleado e on e.nombre = v.quien and e.activo;

-- Lista ligera de colectivas: colectiva_cobro_mes es una vista pesada para consultarla en cada póliza. Se refresca a diario (cron colectivas-clave).
create materialized view public.colectiva_clave as select distinct compania, clave from public.colectiva_cobro_mes where clave is not null;
create unique index on public.colectiva_clave (compania, clave);
revoke all on public.colectiva_clave from anon, authenticated;
select cron.schedule('colectivas-clave', '50 10 * * *', 'refresh materialized view concurrently public.colectiva_clave');

-- Colectiva: cobra por mes (colectiva_cobro_mes) o lleva numeración colectiva de SURA (091 salud, 083 vida, 800 autos).
create function public.responsable_poliza(p public.poliza) returns uuid language sql stable security definer set search_path to '' as $$
  select r.empleado_id from public.reparto r join public.empleado e on e.id = r.empleado_id and e.activo
  where r.area = p.ramo or (r.area = 'colectiva' and ((p.aseguradora = 'SURA' and (p.ramo, left(p.numero, 3)) in (('Salud', '091'), ('Vida', '083'), ('Autos', '800')))
    or exists (select 1 from public.colectiva_clave c where c.compania = p.aseguradora and c.clave in (p.clave_m1, p.clave_m2, p.clave_m3))))
    or (r.area = 'Mascotas' and p.ramo = 'Otro' and (p.datos::text ~* 'mascota' or (p.aseguradora = 'SURA' and p.numero like '190%')))
  order by (r.area = 'colectiva') desc, (r.area = 'Mascotas') desc limit 1 $$;
revoke execute on function public.responsable_poliza(public.poliza) from public, anon, authenticated;

-- Póliza nueva sin operativo elegido (queda en VERA): pasa sola a su responsable.
create function public.repartir_poliza() returns trigger language plpgsql security definer set search_path to '' as $$
begin
  if new.operativo_id = (select id from public.empleado where codigo = 'VERA') then
    update public.poliza set operativo_id = coalesce(public.responsable_poliza(new), operativo_id) where id = new.id;
  end if;
  return null;
end $$;
revoke execute on function public.repartir_poliza() from public, anon, authenticated;
create trigger repartir after insert on public.poliza for each row execute function public.repartir_poliza();

-- Todo siniestro nuevo entra a la responsable de siniestros, lo registre quien lo registre.
create function public.repartir_siniestro() returns trigger language plpgsql security definer set search_path to '' as $$
begin
  new.responsable_id := coalesce((select r.empleado_id from public.reparto r join public.empleado e on e.id = r.empleado_id and e.activo where r.area = 'siniestros'), new.responsable_id);
  return new;
end $$;
revoke execute on function public.repartir_siniestro() from public, anon, authenticated;
create trigger repartir before insert on public.siniestro for each row execute function public.repartir_siniestro();

-- Renovaciones: tarea para el responsable del ramo y con plazo real (antes nacía vencida: la fecha era siempre hoy).
create or replace function public.tareas_renovacion() returns integer language plpgsql security definer set search_path to '' as $$
declare n int; vera uuid := (select id from public.empleado where codigo = 'VERA');
begin
  update public.tarea t set cerrada_at = now(), resultado = coalesce(t.resultado, case when r.pierde then 'perdido' else 'hecho' end)
  from (
    select x.id, bool_and(p.renovacion = 'no_renueva') as pierde
    from public.tarea x join public.poliza p on p.persona_id is not distinct from x.persona_id
      and strpos(x.titulo, ' N.º ' || p.numero || ' (vence ' || to_char(p.vigencia_hasta, 'DD/MM/YYYY') || ')') > 0
    where x.cerrada_at is null and x.titulo like 'Renovar %'
    group by x.id
    having bool_and(p.renovacion in ('renovada','trasladada','no_renueva') or p.estado <> 'vigente' or coalesce(p.datos ?| array['duplicado_de','cotizacion','cambio_asesor'], false))
  ) r where r.id = t.id;
  update public.tarea t set cerrada_at = now(), resultado = coalesce(t.resultado, case o.etapa when 'emitido' then 'vendido' else 'perdido' end)
  from public.oportunidad o where o.id = t.oportunidad_id and t.cerrada_at is null and o.etapa in ('emitido', 'perdido');

  with polizas as (
    select p.*, case when p.ramo = 'Empresarial' or per.tipo_doc = 'NIT' then 90 else 30 end as dias
    from public.poliza p left join public.persona per on per.id = p.persona_id
    where p.renovacion in ('pendiente', 'en_gestion') and p.tipo <> 'modificacion' and p.estado = 'vigente' and p.vigencia_hasta >= current_date
      and not coalesce(p.datos ?| array['duplicado_de','cotizacion','cambio_asesor'], false)
  ), toca as (select distinct on (numero, vigencia_hasta) * from polizas where vigencia_hasta <= current_date + dias order by numero, vigencia_hasta, creado desc)
  insert into public.tarea (persona_id, asignada_a, titulo, vence)
  select t.persona_id,
    coalesce((select id from public.empleado where id = t.operativo_id and id <> vera and activo),
             (select empleado_id from public.reparto where area = t.ramo),
             (select id from public.empleado where rol = 'gerente' and activo order by nombre limit 1)),
    'Renovar ' || t.aseguradora || ' ' || t.ramo || ' N.º ' || t.numero || ' (vence ' || to_char(t.vigencia_hasta, 'DD/MM/YYYY') || ')',
    greatest(current_date, t.vigencia_hasta - t.dias / 2) -- a la mitad del plazo: 45 días antes en empresas, 15 en personas
  from toca t
  where not exists (select 1 from public.tarea x where x.titulo like 'Renovar % N.º ' || t.numero || ' %' and x.creado > now() - interval '120 days');
  get diagnostics n = row_count;
  update public.poliza p set renovacion = 'en_gestion'
  from public.persona per
  where per.id = p.persona_id and p.renovacion = 'pendiente' and p.estado = 'vigente' and p.vigencia_hasta >= current_date
    and p.vigencia_hasta <= current_date + case when p.ramo = 'Empresarial' or per.tipo_doc = 'NIT' then 90 else 30 end;
  update public.poliza set renovacion = 'en_gestion'
  where persona_id is null and renovacion = 'pendiente' and estado = 'vigente' and vigencia_hasta between current_date and current_date + case when ramo = 'Empresarial' then 90 else 30 end;
  return n;
end $$;
