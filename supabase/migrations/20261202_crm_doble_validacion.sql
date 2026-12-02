-- Validación de pólizas con tres fuentes: correo (carátula que llegó a un buzón), OneDrive/SharePoint (archivo en la
-- carpeta del cliente) y el Reporte Maestro de Comisiones (comision_detalle; hoy solo SURA). Los duplicados nunca se borran:
-- quedan en duplicado_revision y la póliza recibe una marca en datos.

create table if not exists public.validacion_poliza (
  poliza_id uuid primary key references public.poliza(id) on delete cascade,
  en_correo boolean not null default false,
  en_onedrive boolean not null default false,
  ref_correo uuid,
  ref_onedrive text,
  aplica_maestro boolean not null default false,
  en_maestro boolean not null default false,
  ref_maestro text,
  prima_maestro numeric,
  fuentes smallint generated always as (en_correo::int + en_onedrive::int + en_maestro::int) stored,
  posibles smallint generated always as (2 + aplica_maestro::int) stored,
  nivel text generated always as (case
     when (en_correo::int + en_onedrive::int + en_maestro::int) = 3 then 'triple'
     when (en_correo::int + en_onedrive::int + en_maestro::int) = 2 then 'doble'
     when (en_correo::int + en_onedrive::int + en_maestro::int) = 1 then 'simple' else 'sin_soporte' end) stored,
  diferencias jsonb,
  actualizado timestamptz not null default now()
);

create table if not exists public.duplicado_revision (
  id bigserial primary key,
  tipo text not null check (tipo in ('poliza_madre', 'poliza', 'persona')),
  clave text,
  conservar uuid,
  quitar uuid not null,
  motivo text,
  evidencia jsonb,
  decision text not null default 'pendiente' check (decision in ('pendiente', 'auto', 'aplicado', 'distintos')),
  creado timestamptz not null default now(),
  resuelto timestamptz,
  unique (tipo, quitar)
);

alter table public.validacion_poliza enable row level security;
alter table public.duplicado_revision enable row level security;
create policy gerente on public.validacion_poliza for select to authenticated using ((select public.es_gerente()));
create policy gerente on public.duplicado_revision for all to authenticated using ((select public.es_gerente()));

create index if not exists documento_cliente_persona_tipo on public.documento_cliente (persona_id, tipo);

-- La póliza madre que repite la prima de sus certificados sale de Producción.
do $$
declare v text := pg_get_viewdef('public.produccion'::regclass);
        a text := '(p.datos ? ''otro_intermediario''::text)), false) AS fuera_produccion';
begin
  if position(a in v) = 0 then raise exception 'produccion: no encontré fuera_produccion'; end if;
  v := replace(v, a, '(p.datos ? ''otro_intermediario''::text) OR (p.datos ? ''madre_certificados''::text)), false) AS fuera_produccion');
  execute 'create or replace view public.produccion with (security_invoker = true) as ' || v;
end $$;

create or replace function public.num_seguro(t text) returns numeric language sql immutable as $$
  select case when t ~ '^-?[0-9]+(\.[0-9]+)?$' then t::numeric end $$;

-- Clave del Maestro: el CRM guarda SURA con el código de ramo adelante (090 + 001475516 = 1475516).
alter table public.comision_detalle add column if not exists clave text generated always as (ltrim(regexp_replace(poliza, '\D', '', 'g'), '0')) stored;
create index if not exists comision_detalle_clave on public.comision_detalle (compania, clave);
create or replace function public.claves_maestro(numero text) returns text[] language sql immutable set search_path = '' as $$
  select array_remove(array[ltrim(d, '0'), case when length(d) = 12 then ltrim(substr(d, 4), '0') end], null)
  from (select regexp_replace(coalesce(numero, ''), '\D', '', 'g') d) x $$;

create or replace view public.maestro_poliza with (security_invoker = true) as
select compania, clave, min(poliza) poliza, min(ramo_cod) ramo_cod, max(asegurado) asegurado,
       min(make_date(anio, mes, 1)) primer_pago, max(make_date(anio, mes, 1)) ultimo_pago, sum(prima) prima, sum(comision) comision, count(*) pagos
from public.comision_detalle where clave <> '' group by 1, 2;

-- Pólizas que el Maestro paga y el CRM no tiene: candidatas a cargar.
create or replace view public.maestro_sin_poliza with (security_invoker = true) as
select m.* from public.maestro_poliza m
where m.ultimo_pago >= date '2025-01-01' and m.prima > 0
  and not exists (select 1 from public.poliza p where p.aseguradora = m.compania and m.clave = any(public.claves_maestro(p.numero)));

create or replace function public.validar_polizas() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare n_val int; n_madre int; n_per int;
begin
  -- 1. Evidencia por fuente.
  insert into public.validacion_poliza (poliza_id, en_correo, ref_correo, en_onedrive, ref_onedrive, diferencias, actualizado)
  select p.id, c.id is not null, c.id,
    (p.datos ? 'ruta_onedrive') or co.ruta is not null or d.ruta is not null,
    coalesce(p.datos->>'ruta_onedrive', co.ruta, d.ruta),
    nullif(jsonb_strip_nulls(jsonb_build_object(
      'prima', case when c.id is not null and abs(coalesce(public.num_seguro(c.datos->>'prima_neta'), 0) - coalesce(p.prima_neta, 0)) > 1000
                    then jsonb_build_array(p.prima_neta, c.datos->>'prima_neta') end,
      'inicio', case when c.id is not null and c.datos->>'vigencia_desde' is distinct from p.vigencia_desde::text
                     then jsonb_build_array(p.vigencia_desde, c.datos->>'vigencia_desde') end)), '{}'::jsonb),
    now()
  from public.poliza p
  left join lateral (select c.id, c.datos from public.caratula c
      where c.poliza_id = p.id and c.mensaje is not null and c.mensaje not like 'onedrive%'
      order by c.recibido desc nulls last limit 1) c on true
  left join lateral (select coalesce(c.datos->>'ruta_onedrive', substr(c.mensaje, 10)) ruta from public.caratula c
      where c.poliza_id = p.id and c.mensaje like 'onedrive%' limit 1) co on true
  left join lateral (select d.ruta from public.documento_cliente d
      where d.persona_id = p.persona_id and d.tipo in ('Carátula', 'Póliza', 'Renovación', 'Certificado')
        and length(ltrim(regexp_replace(p.numero, '\D', '', 'g'), '0')) >= 6
        and regexp_replace(d.nombre, '\D', '', 'g') like '%' || ltrim(regexp_replace(p.numero, '\D', '', 'g'), '0') || '%'
      limit 1) d on true
  where not (coalesce(p.datos, '{}') ? 'duplicado_de') and not (coalesce(p.datos, '{}') ? 'cotizacion')
  on conflict (poliza_id) do update set en_correo = excluded.en_correo, ref_correo = excluded.ref_correo,
    en_onedrive = excluded.en_onedrive, ref_onedrive = excluded.ref_onedrive, diferencias = excluded.diferencias, actualizado = now();
  get diagnostics n_val = row_count;

  -- Tercera fuente: Maestro (prima pagada por la compañía en los 12 meses desde el inicio de vigencia).
  update public.validacion_poliza v set aplica_maestro = (p.aseguradora in (select distinct compania from public.comision_detalle)),
    en_maestro = mm.clave is not null, ref_maestro = mm.clave, prima_maestro = mm.prima
  from public.poliza p
  left join lateral (select d.clave, sum(d.prima) prima from (select c.clave, c.prima, make_date(c.anio, c.mes, 1) f
        from public.comision_detalle c where c.compania = p.aseguradora and c.clave = any(public.claves_maestro(p.numero))) d
      where true
        and (p.vigencia_desde is null or d.f between date_trunc('month', p.vigencia_desde) and p.vigencia_desde + 365)
      group by d.clave limit 1) mm on true
  where p.id = v.poliza_id;
  delete from public.validacion_poliza v using public.poliza p where p.id = v.poliza_id and (p.datos ? 'duplicado_de' or p.datos ? 'cotizacion');

  -- 2. Póliza madre que repite la prima de sus certificados (flotas, colectivos de salud).
  --    Diferencia <= 3 %: se marca sola. Entre 3 % y 10 %: queda pendiente para revisar.
  insert into public.duplicado_revision (tipo, clave, conservar, quitar, motivo, evidencia, decision)
  select 'poliza_madre', aseguradora || ' ' || vigencia_desde, ids[2], ids[1], 'Póliza madre con la prima de sus certificados',
    jsonb_build_object('numero_madre', nums[1], 'prima_madre', mx, 'suma_certificados', resto, 'certificados', n - 1),
    case when abs(mx - resto) <= 0.03 * mx then 'auto' else 'pendiente' end
  from (select persona_id, aseguradora, vigencia_desde, count(*) n, max(prima_neta) mx, sum(prima_neta) - max(prima_neta) resto,
          array_agg(id order by prima_neta desc) ids, array_agg(numero order by prima_neta desc) nums
        from public.poliza
        where tipo <> 'modificacion' and vigencia_desde is not null and persona_id is not null and prima_neta > 0
          and not (coalesce(datos, '{}') ?| array['duplicado_de', 'cotizacion', 'madre_certificados'])
        group by 1, 2, 3 having count(*) >= 3) g
  where resto > 0 and abs(mx - resto) <= 0.10 * mx
  on conflict (tipo, quitar) do nothing;

  update public.poliza p set datos = coalesce(p.datos, '{}') || jsonb_build_object('madre_certificados', true, 'madre_por', 'validar_polizas')
  from public.duplicado_revision r
  where r.tipo = 'poliza_madre' and r.decision in ('auto', 'aplicado') and r.quitar = p.id and not (coalesce(p.datos, '{}') ? 'madre_certificados');
  get diagnostics n_madre = row_count;

  -- 3. Clientes repetidos: mismo nombre (de 2 palabras o más) y sin cédulas distintas. Solo candidatos: se unen con aprobación.
  insert into public.duplicado_revision (tipo, clave, conservar, quitar, motivo, evidencia)
  select 'persona', k, conservar, id, case when ced_iguales then 'Mismo nombre y cédula' else 'Mismo nombre, sin cédula que los distinga' end,
    jsonb_build_object('nombre', nombre, 'cedula', cedula, 'origen', origen, 'polizas', np, 'telefono', telefono)
  from (select x.*, first_value(id) over w conservar, row_number() over w rn,
               coalesce(min(ced) over (partition by k) = max(ced) over (partition by k), true) sin_conflicto,
               count(ced) over (partition by k) = count(*) over (partition by k) ced_iguales
        from (select pe.id, pe.nombre, pe.cedula, pe.origen, pe.telefono, public.nom_norm(pe.nombre) k,
                     nullif(regexp_replace(coalesce(pe.cedula, ''), '\D', '', 'g'), '') ced,
                     (select count(*) from public.poliza q where q.persona_id = pe.id) np, pe.creado
              from public.persona pe where public.nom_norm(pe.nombre) like '% %') x
        window w as (partition by k order by np desc, (ced is null), (origen = 'woztell'), creado, id)) y
  where rn > 1 and sin_conflicto and k in (select public.nom_norm(nombre) from public.persona group by 1 having count(*) > 1)
  on conflict (tipo, quitar) do nothing;
  get diagnostics n_per = row_count;

  return jsonb_build_object('validadas', n_val, 'madres_marcadas', n_madre, 'clientes_candidatos_nuevos', n_per,
    'niveles', (select jsonb_object_agg(nivel, c) from (select nivel, count(*) c from public.validacion_poliza group by 1) z));
end $$;

-- Cuadre mensual: CRM contra los informes de comisiones de OneDrive (sin ARL).
create or replace view public.cuadre_produccion with (security_invoker = true) as
with crm as (select extract(year from vigencia_desde)::int anio, extract(month from vigencia_desde)::int mes, aseguradora compania,
                    sum(prima_neta) prima, count(*) polizas
             from public.produccion where not fuera_produccion and vigencia_desde is not null group by 1, 2, 3),
     inf as (select anio, mes, compania, sum(prima) prima from public.comision_mes where linea not ilike '%arl%' group by 1, 2, 3)
select coalesce(c.anio, i.anio) anio, coalesce(c.mes, i.mes) mes, coalesce(c.compania, i.compania) compania,
       c.polizas, c.prima prima_crm, i.prima prima_informe, round(100 * c.prima / nullif(i.prima, 0)) pct
from crm c full join inf i on c.anio = i.anio and c.mes = i.mes and c.compania = i.compania;

select cron.schedule('crm-doble-validacion', '35 11 * * *', 'select public.validar_polizas()');
