-- Portal de asesores de SURA como fuente del CRM (Felipe, 2026-12-30: «esta es la fuente de información más poderosa»).
-- Los informes que se bajan del portal (cartera, clientes, pólizas vigentes, canceladas, no renovadas, renovaciones) se suben tal cual
-- con tools/sura_portal.py a sura_carga / sura_fila, y sura_cerrar los pasa al CRM:
--   · sura_tomadores_crear        tomadores con póliza vigente que el CRM no conocía
--   · sura_clientes_aplicar       datos de la ficha (nombre, documento, nacimiento, correo, celular, dirección, ciudad); SURA manda, con salvedades
--   · sura_cartera_aplicar        cartera por póliza: por cobrar, vencida con su tramo, fecha en que SURA cancela, débito rechazado, al día
--   · sura_confirmar_renovaciones renovación confirmada cuando SURA la tiene vigente con fecha de fin posterior
-- Todo cambio queda en sura_cambio (qué había y qué quedó). Volver a correr la misma carga no cambia nada.
-- Este archivo es el estado final de las migraciones sura_portal_* aplicadas el 30 y 31 de diciembre de 2026.
create table if not exists public.sura_carga (
  id bigint generated always as identity primary key,
  tipo text not null,            -- clientes | polizas_vigentes | polizas_canceladas | polizas_no_renovadas | cartera | renovaciones
  informe date not null,         -- día en que SURA generó el informe
  archivo text,
  filas int not null default 0,
  creado timestamptz not null default now());
create table if not exists public.sura_fila (
  carga bigint not null references public.sura_carga(id),
  n int not null,
  d jsonb not null,              -- la fila con los nombres de columna del informe
  primary key (carga, n));
create table if not exists public.sura_cambio (
  id bigint generated always as identity primary key,
  cuando timestamptz not null default now(),
  carga bigint references public.sura_carga(id),
  tabla text not null, registro uuid not null, campo text not null,
  antes text, despues text, nota text);
create index if not exists sura_cambio_registro on public.sura_cambio (registro);
alter table public.sura_carga enable row level security;
alter table public.sura_fila enable row level security;
alter table public.sura_cambio enable row level security;
create policy leer on public.sura_carga for select to authenticated using ((select public.es_gerente()));
create policy leer on public.sura_fila for select to authenticated using ((select public.es_gerente()));
create policy leer on public.sura_cambio for select to authenticated using ((select public.es_gerente()));
revoke all on public.sura_carga, public.sura_fila, public.sura_cambio from anon;
grant select on public.sura_carga, public.sura_fila, public.sura_cambio to authenticated;
create or replace view public.sura_ultima with (security_invoker = true) as
  select distinct on (tipo) id as carga, tipo, informe, archivo, filas, creado from public.sura_carga where filas > 0 order by tipo, id desc;
grant select on public.sura_ultima to authenticated;

CREATE OR REPLACE FUNCTION public.sura_cargar(p_ficha text, p_tipo text, p_informe date, p_archivo text, p_filas jsonb, p_carga bigint DEFAULT NULL::bigint)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare c bigint := p_carga; base int;
begin
  if encode(sha256(convert_to(coalesce(p_ficha, ''), 'UTF8')), 'hex') is distinct from (select v from public.config_interna where k = 'ia_puente_hash') then raise exception 'No autorizado'; end if;
  if p_tipo not in ('clientes', 'polizas_vigentes', 'polizas_canceladas', 'polizas_no_renovadas', 'cartera', 'renovaciones') then raise exception 'Tipo de informe desconocido'; end if;
  if jsonb_typeof(p_filas) <> 'array' or jsonb_array_length(p_filas) > 1000 then raise exception 'Las filas van en una lista de máximo 1000'; end if;
  if c is null then insert into public.sura_carga (tipo, informe, archivo) values (p_tipo, p_informe, left(p_archivo, 200)) returning id into c;
  elsif not exists (select 1 from public.sura_carga where id = c and tipo = p_tipo and creado > now() - interval '1 hour') then raise exception 'Esa carga no existe o ya se cerró'; end if;
  select coalesce(max(n), 0) into base from public.sura_fila where carga = c;
  insert into public.sura_fila (carga, n, d) select c, base + o, f from jsonb_array_elements(p_filas) with ordinality x(f, o);
  update public.sura_carga set filas = (select count(*) from public.sura_fila where carga = c) where id = c;
  return c;
end $function$
;

CREATE OR REPLACE FUNCTION public.sura_cartera_aplicar()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare cc bigint; fi date; f text; plan jsonb; n_viejas int := 0; n_ya int := 0;
begin
  if auth.uid() is not null and not public.es_gerente() then raise exception 'Solo gerencia'; end if;
  -- Carga masiva: sin un aviso por póliza ni bitácora por empleado; lo que cambia queda en sura_cambio.
  perform set_config('request.jwt.claims', '', true); perform set_config('request.jwt.claim.sub', '', true);
  select carga, informe into cc, fi from public.sura_ultima where tipo = 'cartera';
  select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) into plan from public.sura_cartera_plan() x;
  f := 'SURA archivo ' || to_char(fi, 'YYYY-MM-DD');

  insert into public.sura_cambio (carga, tabla, registro, campo, antes, despues, nota)
  select cc, 'poliza', p.id, 'cartera',
    jsonb_build_object('cartera', p.cartera, 'saldo', p.saldo, 'pago_limite', p.pago_limite, 'mora_desde', p.mora_desde, 'fuente', p.cartera_fuente, 'cancela', p.datos->>'cancelacion_por_mora')::text,
    jsonb_build_object('cartera', o.queda, 'saldo', o.debe, 'pago_limite', o.limite, 'mora_desde', o.desde, 'cancela', o.cancela)::text, f
  from jsonb_to_recordset(plan) o(poliza_id uuid, queda text, debe numeric, limite date, desde date, cancela date, cambia boolean) join public.poliza p on p.id = o.poliza_id where o.cambia;

  update public.poliza p set cartera = o.queda, saldo = o.debe, pago_limite = o.limite, mora_desde = o.desde,
    datos = case when o.cancela is not null then coalesce(p.datos, '{}'::jsonb) || jsonb_build_object('cancelacion_por_mora', o.cancela) else p.datos - 'cancelacion_por_mora' end,
    cartera_fuente = o.fuente,
    cartera_actualizado = case when o.queda = 'al_dia' and p.cartera not in ('pendiente', 'vencida', 'compromiso') then p.cartera_actualizado else now() end
  from jsonb_to_recordset(plan) o(poliza_id uuid, queda text, debe numeric, limite date, desde date, cancela date, fuente text, cambia boolean) where p.id = o.poliza_id and o.cambia;

  -- La misma póliza en una vigencia anterior no puede seguir debiendo: lo que se deba está en la vigencia de hoy.
  with viejas as (
    select p.id, p.cartera, p.saldo from public.poliza p
    where p.aseguradora = 'SURA' and p.tipo <> 'modificacion' and p.cartera in ('pendiente', 'vencida')
      and ltrim(regexp_replace(p.numero, '[^0-9A-Za-z]', '', 'g'), '0') in (select o.numero from jsonb_to_recordset(plan) o(numero text))
      and p.id not in (select o.poliza_id from jsonb_to_recordset(plan) o(poliza_id uuid))),
  nota as (insert into public.sura_cambio (carga, tabla, registro, campo, antes, despues, nota)
           select cc, 'poliza', v.id, 'cartera', jsonb_build_object('cartera', v.cartera, 'saldo', v.saldo)::text, '{"cartera":"al_dia","saldo":0}', f || ' (vigencia anterior)' from viejas v returning 1)
  update public.poliza p set cartera = 'al_dia', saldo = 0, cartera_fuente = left(f || ' (vigencia anterior)', 120) from viejas v where p.id = v.id;
  get diagnostics n_viejas = row_count;

  -- Lo que venía de un archivo anterior y ya no aparece se pagó (misma regla de cargar_cartera_sura).
  update public.poliza p set cartera = 'al_dia', saldo = 0, cartera_actualizado = now(), cartera_fuente = left(f || ' (ya no aparece)', 120)
  where p.cartera_fuente like 'SURA archivo %' and p.cartera_fuente not like f || '%' and p.cartera in ('pendiente', 'vencida');
  get diagnostics n_ya = row_count;

  return jsonb_build_object('informe', fi, 'fuente', f, 'polizas', jsonb_array_length(plan),
    'cambiadas', (select count(*) from jsonb_to_recordset(plan) o(cambia boolean) where o.cambia),
    'quedan', (select jsonb_object_agg(k, n) from (select o.queda k, count(*) n from jsonb_to_recordset(plan) o(queda text) group by 1) z),
    'por_cobrar', (select coalesce(sum(o.debe), 0) from jsonb_to_recordset(plan) o(queda text, debe numeric) where o.queda <> 'al_dia'),
    'vencido', (select coalesce(sum(o.debe), 0) from jsonb_to_recordset(plan) o(queda text, debe numeric) where o.queda = 'vencida'),
    'vigencias_anteriores_cerradas', n_viejas, 'ya_no_aparecen', n_ya,
    'recibos_sin_poliza', (select coalesce(jsonb_agg(jsonb_build_object('numero', r.num, 'producto', r.sol, 'saldo', r.debe)), '[]'::jsonb) from (
        select ltrim(regexp_replace(x.d->>'Póliza', '[^0-9A-Za-z]', '', 'g'), '0') num, min(x.d->>'Solución') sol, sum((x.d->>'Saldo a pagar')::numeric) debe
        from public.sura_fila x where x.carga = cc and (x.d->>'Saldo a pagar')::numeric > 0 group by 1) r
      where not exists (select 1 from public.poliza p where p.aseguradora = 'SURA' and p.tipo <> 'modificacion' and ltrim(regexp_replace(p.numero, '[^0-9A-Za-z]', '', 'g'), '0') = r.num)));
end $function$
;

CREATE OR REPLACE FUNCTION public.sura_cartera_plan()
 RETURNS TABLE(poliza_id uuid, numero text, era text, queda text, debe numeric, limite date, desde date, cancela date, fuente text, cambia boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
declare cc bigint; cv bigint; fi date; fv date; hoy date := (now() at time zone 'America/Bogota')::date; f text;
begin
  select u.carga, u.informe into cc, fi from public.sura_ultima u where u.tipo = 'cartera';
  if cc is null then raise exception 'No hay informe de cartera de SURA cargado'; end if;
  if fi < hoy - public.param('cartera_archivo_max_dias', 10)::int then raise exception 'El informe de cartera es del %: muy viejo para tomarlo como la cartera de hoy', fi; end if;
  select u.carga, u.informe into cv, fv from public.sura_ultima u where u.tipo = 'polizas_vigentes';
  if cv is null or abs(fv - fi) > 1 then cv := null; end if;  -- la lista de vigentes solo vale si es del mismo corte
  f := 'SURA archivo ' || to_char(fi, 'YYYY-MM-DD');
  return query
  with cobros as (
    select ltrim(regexp_replace(x.d->>'Póliza', '[^0-9A-Za-z]', '', 'g'), '0') num, (x.d->>'Saldo a pagar')::numeric s,
           to_date(x.d->>'Fe. Pago Max', 'DD/MM/YYYY') lim, (x.d->>'Días para cancelación')::int dpc, nullif(trim(x.d->>'Resp. Cobro'), '') resp
    from public.sura_fila x where x.carga = cc),
  rec as (
    select c.num, sum(c.s) filter (where c.s > 0) debe, min(c.lim) filter (where c.s > 0) limite,
           coalesce(bool_or(c.s > 0 and c.lim < hoy), false) vencida, fi + min(c.dpc) filter (where c.s > 0 and c.lim < hoy) cancela,
           (array_agg(c.resp order by c.lim desc) filter (where c.s > 0 and c.resp is not null))[1] resp
    from cobros c where c.num <> '' group by c.num),
  vig as (
    select distinct ltrim(case when length(x.d->>'Póliza') <= 9 and x.d->>'Ramo' ~ '^\d{3}$' then (x.d->>'Ramo') || lpad(x.d->>'Póliza', 9, '0') else x.d->>'Póliza' end, '0') largo,
           ltrim(x.d->>'Póliza', '0') corto, regexp_replace(coalesce(x.d->>'N° Dni Tomador', ''), '\D', '', 'g') doc
    from public.sura_fila x where x.carga = cv),
  crm as (
    select p.id, ltrim(regexp_replace(p.numero, '[^0-9A-Za-z]', '', 'g'), '0') num, p.estado, p.vigencia_hasta, regexp_replace(coalesce(pe.cedula, ''), '\D', '', 'g') doc
    from public.poliza p left join public.persona pe on pe.id = p.persona_id
    where p.aseguradora = 'SURA' and p.tipo <> 'modificacion' and not coalesce(p.datos, '{}'::jsonb) ?| array['duplicado_de', 'cotizacion', 'anulada']),
  mejor as (select distinct on (c.num) c.num, c.id, c.doc from crm c where c.num <> '' order by c.num, (c.estado = 'vigente') desc, c.vigencia_hasta desc nulls last, c.id),
  de_cartera as (
    select m.id, m.num, case when r.debe is null then 'al_dia' when r.vencida then 'vencida' else 'pendiente' end estado, coalesce(r.debe, 0) debe,
           case when r.debe is not null then r.limite end limite, case when r.debe is not null then r.limite - 30 end desde,
           case when r.vencida then r.cancela end cancela, case when r.debe is not null then r.resp end resp
    from rec r join mejor m on m.num = r.num),
  de_vigentes as (
    select coalesce(ml.id, mc.id) id, coalesce(ml.num, mc.num) num
    from vig v left join mejor ml on ml.num = v.largo
    left join mejor mc on ml.id is null and mc.num = v.corto and (mc.doc = '' or v.doc = '' or left(mc.doc, 9) = left(v.doc, 9))
    where coalesce(ml.id, mc.id) is not null),
  todo as (
    select dc.id, dc.num, dc.estado, dc.debe, dc.limite, dc.desde, dc.cancela, dc.resp from de_cartera dc
    union all
    select dv.id, dv.num, 'al_dia', 0, null::date, null::date, null::date, null::text from de_vigentes dv where dv.id not in (select dc.id from de_cartera dc)),
  uno as (select distinct on (t.id) t.* from todo t order by t.id, (t.estado <> 'al_dia') desc, t.debe desc),
  fin as (
    select p.id, o.num, p.cartera era,
      case when o.estado <> 'al_dia' and p.cartera = 'compromiso' and p.compromiso_fecha >= hoy then 'compromiso' else o.estado end queda,
      o.debe, case when o.estado = 'al_dia' then p.pago_limite else o.limite end limite, o.desde, o.cancela,
      left(f || coalesce(' · débito rechazado: ' || lower(o.resp), ''), 120) fuente,
      p.saldo saldo_era, p.pago_limite limite_era, p.mora_desde desde_era, p.datos->>'cancelacion_por_mora' cancela_era, p.cartera_fuente fuente_era
    from uno o join public.poliza p on p.id = o.id
    where p.cartera <> 'cancelada'
      and not (o.estado = 'al_dia' and p.estado <> 'vigente')
      and not (o.estado = 'al_dia' and p.cartera = 'vencida' and (p.cartera_fuente like 'SURA cartera vencida%' or p.cartera_fuente like 'SURA candidatos%')))
  select z.id, z.num, z.era, z.queda, z.debe, z.limite, z.desde, z.cancela, z.fuente,
    (z.era is distinct from z.queda or coalesce(z.saldo_era, 0) <> z.debe or z.cancela_era is distinct from z.cancela::text
     or (z.queda <> 'al_dia' and (z.limite_era is distinct from z.limite or z.desde_era is distinct from z.desde or z.fuente_era is distinct from z.fuente)))
  from fin z;
end $function$
;

CREATE OR REPLACE FUNCTION public.sura_cerrar(p_ficha text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r jsonb := '{}'::jsonb; paso text; x jsonb;
begin
  if encode(sha256(convert_to(coalesce(p_ficha, ''), 'UTF8')), 'hex') is distinct from (select v from public.config_interna where k = 'ia_puente_hash') then raise exception 'No autorizado'; end if;
  foreach paso in array array['tomadores', 'clientes', 'cartera', 'renovaciones'] loop
    begin
      x := case paso when 'tomadores' then public.sura_tomadores_crear() when 'clientes' then public.sura_clientes_aplicar()
                     when 'cartera' then public.sura_cartera_aplicar() else public.sura_confirmar_renovaciones() end;
    exception when others then x := jsonb_build_object('no_se_hizo', sqlerrm);
    end;
    r := r || jsonb_build_object(paso, x);
  end loop;
  return r || jsonb_build_object('informes', (select jsonb_object_agg(tipo, informe) from public.sura_ultima));
end $function$
;

CREATE OR REPLACE FUNCTION public.sura_clientes_aplicar()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare cc bigint; plan jsonb; c text; n int; hechos jsonb := '{}'::jsonb;
begin
  if auth.uid() is not null and not public.es_gerente() then raise exception 'Solo gerencia'; end if;
  perform set_config('request.jwt.claims', '', true); perform set_config('request.jwt.claim.sub', '', true);
  select carga into cc from public.sura_ultima where tipo = 'clientes';
  select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) into plan from public.sura_clientes_plan() x;
  insert into public.sura_cambio (carga, tabla, registro, campo, antes, despues, nota)
  select cc, 'persona', o.persona_id, o.campo, o.antes, o.despues, o.nota
  from jsonb_to_recordset(plan) o(persona_id uuid, campo text, antes text, despues text, nota text)
  where o.campo <> 'revisar' or not exists (select 1 from public.sura_cambio h where h.registro = o.persona_id and h.campo = 'revisar' and h.despues is not distinct from o.despues);
  -- primero los segundos (reciben lo que estaba de principal), después los principales
  foreach c in array array['telefono2', 'email2', 'telefono', 'email', 'nombre', 'tipo_doc', 'direccion', 'ciudad'] loop
    execute format('update public.persona p set %I = o.despues from jsonb_to_recordset($1) o(persona_id uuid, campo text, despues text) where o.campo = %L and p.id = o.persona_id', c, c) using plan;
    get diagnostics n = row_count; hechos := hechos || jsonb_build_object(c, n);
  end loop;
  update public.persona p set nacimiento = o.despues::date from jsonb_to_recordset(plan) o(persona_id uuid, campo text, despues text) where o.campo = 'nacimiento' and p.id = o.persona_id;
  get diagnostics n = row_count; hechos := hechos || jsonb_build_object('nacimiento', n);
  return jsonb_build_object('clientes_corregidos', (select count(distinct o.persona_id) from jsonb_to_recordset(plan) o(persona_id uuid, campo text) where o.campo <> 'revisar'),
    'campos', hechos, 'para_revisar', (select count(*) from jsonb_to_recordset(plan) o(campo text) where o.campo = 'revisar'));
end $function$
;

CREATE OR REPLACE FUNCTION public.sura_clientes_plan()
 RETURNS TABLE(persona_id uuid, campo text, antes text, despues text, nota text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
declare cc bigint;
begin
  select u.carga into cc from public.sura_ultima u where u.tipo = 'clientes';
  if cc is null then raise exception 'No hay informe de clientes de SURA cargado'; end if;
  return query
  with s0 as (
    select regexp_replace(x.d->>'Número Documento', '\D', '', 'g') doc, x.d->>'Tipo Documento' tipo,
      trim(regexp_replace(x.d->>'Nombre', '\s+', ' ', 'g')) nombre, lower(nullif(trim(x.d->>'Correo Electrónico'), '')) correo,
      nullif(regexp_replace(coalesce(x.d->>'Teléfono Celular', ''), '\D', '', 'g'), '') cel,
      nullif(trim(regexp_replace(x.d->>'Dirección', '\s+', ' ', 'g')), '') dir, nullif(trim(x.d->>'Ciudad'), '') ciu,
      case when x.d->>'Fecha Nacimiento' ~ '^\d{4}-\d{2}-\d{2}$' then (x.d->>'Fecha Nacimiento')::date end nac, x.d->>'Tipo Vinculación' vinc
    from public.sura_fila x where x.carga = cc),
  s as materialized (select distinct on (doc) * from s0 where doc <> '' order by doc, (vinc like 'Tomador%') desc),
  comp_cor as materialized (select correo from s where correo is not null group by 1 having count(*) >= 3),
  comp_cel as materialized (select cel from s where cel is not null group by 1 having count(*) >= 3),
  pe as materialized (select p.id, p.tipo_doc, regexp_replace(p.cedula, '\D', '', 'g') doc from public.persona p where coalesce(p.cedula, '') <> ''),
  par0 as (
    select s.doc, pe.id, 0 orden from s join pe on pe.doc = s.doc
    union all
    select s.doc, pe.id, 1 from s join pe on left(pe.doc, 9) = left(s.doc, 9)
      where s.tipo = 'NIT' and length(s.doc) in (9, 10) and length(pe.doc) in (9, 10) and coalesce(pe.tipo_doc, 'NIT') = 'NIT' and pe.doc <> s.doc),
  par1 as (select distinct on (doc) doc, id from par0 order by doc, orden, id),
  par as materialized (select distinct on (id) doc, id from par1 order by id, doc),
  correos as materialized (select lower(p.email) e, count(*) n, min(p.id::text) uno from public.persona p where p.email is not null group by 1),
  cmap as materialized (select distinct on (k) k, ciudad from (select public.sin_tildes(lower(p.ciudad)) k, p.ciudad, count(*) n from public.persona p where p.ciudad ~ '[áéíóúüñ]' group by 1, 2) z order by k, n desc),
  m as materialized (
    select s.*, a.id, trim(regexp_replace(a.nombre, '\s+', ' ', 'g')) pnombre, a.tipo_doc, a.nacimiento, lower(a.email) email, lower(a.email2) email2, a.telefono, a.telefono2, a.direccion, a.ciudad, a.woztell_id,
      (a.actualizado is not null and a.actualizado > a.creado + interval '1 day') editado,
      string_to_array(regexp_replace(public.sin_tildes(lower(s.nombre)), '[^a-z0-9ñ ]', '', 'g'), ' ') sw,
      string_to_array(trim(regexp_replace(regexp_replace(public.sin_tildes(lower(a.nombre)), '[^a-z0-9ñ ]', '', 'g'), '\s+', ' ', 'g')), ' ') pw,
      row_number() over (partition by s.cel order by (s.vinc like 'Tomador%') desc, s.doc) turno_cel,
      case s.tipo when 'CEDULA' then 'CC' when 'NIT' then 'NIT' when 'REGISTRO CIVIL' then 'RC' when 'TARJ.IDENTIDAD' then 'TI' when 'CED.EXTRANJERIA' then 'CE' when 'PASAPORTE' then 'P' end tipo_s,
      regexp_replace(public.sin_tildes(lower(s.ciu)), '\s+d\.?\s?c\.?$', '') ciu_k
    from s join par on par.doc = s.doc join public.persona a on a.id = par.id),
  n as materialized (
    select m.*, coalesce(cm.ciudad, initcap(m.ciu_k)) ciu_s,
      (select array_agg(x order by x) from unnest(m.sw) x) ss, (select array_agg(x order by x) from unnest(m.pw) x) ps,
      (select count(*) from unnest(m.sw) x where length(x) > 2 and x = any(m.pw)) comunes,
      (m.pnombre ~ '[-/&()]' or m.pnombre ~* '\s(y|e)\s') conjunto,
      exists (select 1 from public.persona o where o.telefono = m.cel and o.id <> m.id) cel_ajeno,
      coalesce(co.n > 1 or co.uno <> m.id::text, false) cor_ajeno,
      exists (select 1 from public.portal_cambio pc where pc.persona_id = m.id and pc.campo = 'email') cambio_cor,
      exists (select 1 from public.portal_cambio pc where pc.persona_id = m.id and pc.campo in ('telefono', 'celular')) cambio_cel,
      coalesce(m.correo ~ '^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$' and m.correo not like '%@veraseguros.com', false) cor_ok, coalesce(m.cel ~ '^3\d{9}$', false) cel_ok,
      regexp_replace(regexp_replace(regexp_replace(regexp_replace(public.sin_tildes(lower(coalesce(m.dir, ''))), '\m(calle|cll|cl)\M', 'cl', 'g'), '\m(carrera|cra|kra|kr|cr)\M', 'cr', 'g'), '\m(numero|nro|no)\M', '', 'g'), '[^a-z0-9]', '', 'g') ds,
      regexp_replace(regexp_replace(regexp_replace(regexp_replace(public.sin_tildes(lower(coalesce(m.direccion, ''))), '\m(calle|cll|cl)\M', 'cl', 'g'), '\m(carrera|cra|kra|kr|cr)\M', 'cr', 'g'), '\m(numero|nro|no)\M', '', 'g'), '[^a-z0-9]', '', 'g') dp
    from m left join cmap cm on cm.k = m.ciu_k left join correos co on co.e = m.correo),
  t as materialized (
    select n.*,
      case when n.sw = n.pw or n.ss = n.ps or n.sw <@ n.pw then null
           when n.conjunto then case when n.comunes = 0 then 'revisar' end
           when n.pw <@ n.sw then 'SURA lo trae más completo'
           when n.tipo <> 'NIT' and cardinality(n.sw) >= cardinality(n.pw) and (n.comunes >= 2 or extensions.similarity(array_to_string(n.ss, ' '), array_to_string(n.ps, ' ')) >= 0.5) then 'misma persona, escrito distinto'
           when n.comunes >= 2 then null
           else 'revisar' end nom_nota,
      regexp_replace(regexp_replace(
        (select string_agg(coalesce((select c from unnest(string_to_array(n.pnombre, ' ')) c where c ~ '[áéíóúüÁÉÍÓÚÜ]' and public.sin_tildes(lower(c)) = public.sin_tildes(lower(w)) limit 1), initcap(lower(w))), ' ' order by o)
           from unnest(string_to_array(n.nombre, ' ')) with ordinality q(w, o)),
        '\mS\.a\.s\M', 'S.A.S', 'g'), '\mS\.a\M', 'S.A', 'g') nom_s,
      case when not n.cor_ok or n.correo = n.email or n.correo is not distinct from n.email2 then null
           when n.email is null then 'p'
           when n.cambio_cor then null
           when n.editado or n.cor_ajeno or n.correo in (select c.correo from comp_cor c) then '2' else 'p' end cor_va,
      case when not n.cel_ok or n.cel = n.telefono or n.cel is not distinct from n.telefono2 then null
           when n.cel_ajeno or n.turno_cel > 1 then '2'
           when n.telefono is null then 'p'
           when n.cambio_cel then null
           when n.woztell_id is not null or n.editado or n.cel in (select c.cel from comp_cel c) then '2' else 'p' end cel_va
    from n)
  select z.id, z.campo, z.antes, z.despues, z.nota from (
    select t.id, 'nombre' campo, t.pnombre antes, t.nom_s despues, t.nom_nota nota from t where t.nom_nota is not null and t.nom_nota <> 'revisar'
    union all select t.id, 'revisar', t.pnombre, t.nom_s, 'en SURA este documento tiene otro nombre: confirmar de quién es' from t where t.nom_nota = 'revisar'
    union all select t.id, 'tipo_doc', t.tipo_doc, t.tipo_s, 'tipo de documento según SURA' from t
      where t.tipo_s is not null and (t.tipo_doc is null or t.tipo_doc = 'CEDULA' or (t.tipo_doc = 'RC' and t.tipo_s in ('TI', 'CC')) or (t.tipo_doc = 'TI' and t.tipo_s = 'CC'))
    union all select t.id, 'nacimiento', t.nacimiento::text, t.nac::text, case when t.nacimiento is null then 'faltaba' else 'SURA manda' end from t
      where t.tipo <> 'NIT' and t.nac between date '1920-01-01' and current_date and t.nacimiento is distinct from t.nac
    union all select t.id, 'email', t.email, t.correo, case when t.email is null then 'faltaba' else 'SURA manda' end from t where t.cor_va = 'p'
    union all select t.id, 'email2', t.email2, case when t.cor_va = 'p' then t.email else t.correo end,
        case when t.cor_va = 'p' then 'el que estaba pasa a segundo' when t.editado then 'el del CRM fue editado a mano: SURA entra como segundo' else 'correo compartido o de otro contacto: entra como segundo' end
      from t where t.email2 is null and ((t.cor_va = 'p' and t.email is not null) or t.cor_va = '2')
    union all select t.id, 'telefono', t.telefono, t.cel, case when t.telefono is null then 'faltaba' else 'SURA manda' end from t where t.cel_va = 'p'
    union all select t.id, 'telefono2', t.telefono2, case when t.cel_va = 'p' then t.telefono else t.cel end,
        case when t.cel_va = 'p' then 'el que estaba pasa a segundo' when t.cel_ajeno then 'ese celular es el principal de otro contacto: entra como segundo'
             when t.woztell_id is not null then 'el del CRM tiene chat de WhatsApp: SURA entra como segundo' else 'editado a mano o compartido: SURA entra como segundo' end
      from t where t.telefono2 is null and ((t.cel_va = 'p' and t.telefono is not null) or t.cel_va = '2')
    union all select t.id, 'direccion', t.direccion, t.dir, case when t.dp = '' then 'faltaba' else 'SURA manda' end from t where t.ds <> '' and t.ds <> t.dp
    union all select t.id, 'ciudad', t.ciudad, t.ciu_s, case when coalesce(t.ciudad, '') = '' then 'faltaba' else 'SURA manda' end from t
      where t.ciu is not null and regexp_replace(public.sin_tildes(lower(coalesce(t.ciudad, ''))), '(\s+d\.?\s?c\.?$)|[^a-z]', '', 'g') <> regexp_replace(public.sin_tildes(lower(t.ciu_s)), '[^a-z]', '', 'g')
  ) z where z.antes is distinct from z.despues;
end $function$
;

CREATE OR REPLACE FUNCTION public.sura_confirmar_renovaciones()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare cv bigint; fi date; n int; n_fechas int;
begin
  if auth.uid() is not null and not public.es_gerente() then raise exception 'Solo gerencia'; end if;
  perform set_config('request.jwt.claims', '', true); perform set_config('request.jwt.claim.sub', '', true);
  select carga, informe into cv, fi from public.sura_ultima where tipo = 'polizas_vigentes';
  if cv is null then return jsonb_build_object('renovadas', 0); end if;
  create temporary table _sura_cand on commit drop as
  with vig as materialized (
    select ltrim(case when length(x.d->>'Póliza') <= 9 and x.d->>'Ramo' ~ '^\d{3}$' then (x.d->>'Ramo') || lpad(x.d->>'Póliza', 9, '0') else x.d->>'Póliza' end, '0') largo,
           ltrim(x.d->>'Póliza', '0') corto, left(regexp_replace(coalesce(x.d->>'N° Dni Tomador', ''), '\D', '', 'g'), 9) doc, (x.d->>'Fecha Fin Vigencia')::date fin
    from public.sura_fila x where x.carga = cv),
  pp as materialized (
    select p.id, ltrim(regexp_replace(p.numero, '[^0-9A-Za-z]', '', 'g'), '0') num, left(regexp_replace(coalesce(pe.cedula, ''), '\D', '', 'g'), 9) doc, p.vigencia_hasta, p.estado, p.datos, p.renovacion
    from public.poliza p left join public.persona pe on pe.id = p.persona_id where p.aseguradora = 'SURA' and p.tipo <> 'modificacion'),
  ultima as materialized (select distinct on (num) * from pp where num <> '' and vigencia_hasta is not null order by num, vigencia_hasta desc, id)
  select u.id, u.renovacion, max(v.fin) fin from ultima u
  join (select v.largo num, v.fin, null::text doc from vig v union all select v.corto, v.fin, v.doc from vig v where v.doc <> '') v on v.num = u.num and (v.doc is null or v.doc = u.doc)
  where coalesce(u.estado, '') <> 'cancelada' and not (coalesce(u.datos, '{}'::jsonb) ?| array['duplicado_de', 'cotizacion', 'madre_certificados', 'otro_intermediario', 'cambio_asesor'])
    and u.vigencia_hasta <= current_date + 30 and v.fin > u.vigencia_hasta + 20
  group by u.id, u.renovacion;

  -- una sola vigencia: se corrige la fecha de fin
  insert into public.sura_cambio (carga, tabla, registro, campo, antes, despues, nota)
  select cv, 'poliza', p.id, 'vigencia_hasta', p.vigencia_hasta::text, c.fin::text, 'fecha de fin según SURA (póliza de una sola vigencia)'
  from pg_temp._sura_cand c join public.poliza p on p.id = c.id where c.renovacion = 'una_vigencia';
  update public.poliza p set vigencia_hasta = c.fin from pg_temp._sura_cand c where c.id = p.id and c.renovacion = 'una_vigencia';
  get diagnostics n_fechas = row_count;

  -- las demás: renovación confirmada por SURA
  insert into public.renovacion_confirmacion as h (poliza_id, resultado, fuente, evidencia, actualizado)
  select c.id, 'renovada', 'sura_portal', jsonb_build_object('vigente_en_sura_hasta', c.fin, 'informe_sura', fi), now() from pg_temp._sura_cand c where c.renovacion is distinct from 'una_vigencia'
  on conflict (poliza_id) do update set resultado = 'renovada', fuente = case when h.resultado = 'renovada' and h.fuente is not null then h.fuente else 'sura_portal' end,
    evidencia = coalesce(h.evidencia, '{}'::jsonb) || excluded.evidencia, actualizado = now();
  insert into public.sura_cambio (carga, tabla, registro, campo, antes, despues, nota)
  select cv, 'poliza', p.id, 'renovacion', p.renovacion, 'renovada', 'SURA la tiene vigente hasta ' || c.fin
  from pg_temp._sura_cand c join public.poliza p on p.id = c.id where c.renovacion is distinct from 'una_vigencia' and coalesce(p.renovacion, 'pendiente') not in ('renovada', 'trasladada');
  update public.poliza p set renovacion = 'renovada',
    datos = coalesce(p.datos, '{}'::jsonb) || jsonb_build_object('renovacion_por', 'sura_portal', 'renovacion_antes', p.renovacion)
  from pg_temp._sura_cand c where c.id = p.id and c.renovacion is distinct from 'una_vigencia' and coalesce(p.renovacion, 'pendiente') not in ('renovada', 'trasladada');
  get diagnostics n = row_count;
  return jsonb_build_object('informe', fi, 'renovadas', n, 'fechas_de_fin_corregidas', n_fechas);
end $function$
;

CREATE OR REPLACE FUNCTION public.sura_tomadores_crear()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare cc bigint; cv bigint; r record; o public.persona; nuevo uuid; completados int := 0; creados int := 0; nom text; tip text; ciu text; tel text;
begin
  if auth.uid() is not null and not public.es_gerente() then raise exception 'Solo gerencia'; end if;
  perform set_config('request.jwt.claims', '', true); perform set_config('request.jwt.claim.sub', '', true);
  select carga into cc from public.sura_ultima where tipo = 'clientes';
  select carga into cv from public.sura_ultima where tipo = 'polizas_vigentes';
  if cc is null or cv is null then raise exception 'Faltan los informes de clientes y de pólizas vigentes de SURA'; end if;
  for r in
    with s as (
      select distinct on (doc) regexp_replace(x.d->>'Número Documento', '\D', '', 'g') doc, x.d->>'Tipo Documento' tipo, trim(regexp_replace(x.d->>'Nombre', '\s+', ' ', 'g')) nombre,
        lower(nullif(trim(x.d->>'Correo Electrónico'), '')) correo, nullif(regexp_replace(coalesce(x.d->>'Teléfono Celular', ''), '\D', '', 'g'), '') cel,
        nullif(trim(regexp_replace(x.d->>'Dirección', '\s+', ' ', 'g')), '') dir, nullif(trim(x.d->>'Ciudad'), '') ciu,
        case when x.d->>'Fecha Nacimiento' ~ '^\d{4}-\d{2}-\d{2}$' then (x.d->>'Fecha Nacimiento')::date end nac
      from public.sura_fila x where x.carga = cc and x.d->>'Tipo Vinculación' like 'Tomador%' and regexp_replace(x.d->>'Número Documento', '\D', '', 'g') <> '' order by doc)
    select s.* from s
    where exists (select 1 from public.sura_fila v where v.carga = cv and regexp_replace(v.d->>'N° Dni Tomador', '\D', '', 'g') = s.doc)
      and not exists (select 1 from public.persona p where coalesce(p.cedula, '') <> '' and (regexp_replace(p.cedula, '\D', '', 'g') = s.doc
            or (s.tipo = 'NIT' and length(s.doc) in (9, 10) and left(regexp_replace(p.cedula, '\D', '', 'g'), 9) = left(s.doc, 9))))
  loop
    nom := initcap(lower(r.nombre));
    tip := case r.tipo when 'CEDULA' then 'CC' when 'NIT' then 'NIT' when 'REGISTRO CIVIL' then 'RC' when 'TARJ.IDENTIDAD' then 'TI' when 'CED.EXTRANJERIA' then 'CE' when 'PASAPORTE' then 'P' end;
    ciu := coalesce((select p.ciudad from public.persona p where p.ciudad ~ '[áéíóúüñ]' and public.sin_tildes(lower(p.ciudad)) = regexp_replace(public.sin_tildes(lower(r.ciu)), '\s+d\.?\s?c\.?$', '') group by 1 order by count(*) desc limit 1),
                    initcap(regexp_replace(lower(r.ciu), '\s+d\.?\s?c\.?$', '')));
    tel := case when r.cel ~ '^3\d{9}$' then r.cel end;
    o := null;
    if tel is not null then select * into o from public.persona p where p.telefono = tel; end if;
    if o.id is not null and coalesce(o.cedula, '') = '' and exists (
         select 1 from unnest(string_to_array(regexp_replace(public.sin_tildes(lower(r.nombre)), '[^a-z0-9ñ ]', '', 'g'), ' ')) w
         where length(w) > 2 and w = any(string_to_array(regexp_replace(public.sin_tildes(lower(coalesce(o.nombre, ''))), '[^a-z0-9ñ ]', '', 'g'), ' '))) then
      insert into public.sura_cambio (carga, tabla, registro, campo, antes, despues, nota)
      values (cc, 'persona', o.id, 'cedula', o.cedula, r.doc, 'contacto sin documento con el celular que SURA tiene de este tomador'),
             (cc, 'persona', o.id, 'nombre', o.nombre, nom, 'contacto sin documento con el celular que SURA tiene de este tomador');
      update public.persona p set cedula = r.doc, tipo_doc = coalesce(p.tipo_doc, tip), nombre = nom, email = coalesce(p.email, r.correo), nacimiento = coalesce(p.nacimiento, r.nac),
        direccion = coalesce(nullif(p.direccion, ''), r.dir), ciudad = coalesce(nullif(p.ciudad, ''), ciu) where p.id = o.id;
      completados := completados + 1;
    else
      insert into public.persona (nombre, cedula, tipo_doc, telefono, telefono2, email, nacimiento, direccion, ciudad, origen)
      values (nom, r.doc, tip, case when o.id is null then tel end, case when o.id is not null then tel end, r.correo, case when r.tipo <> 'NIT' then r.nac end, r.dir, ciu, 'base compañía')
      returning id into nuevo;
      insert into public.sura_cambio (carga, tabla, registro, campo, antes, despues, nota) values (cc, 'persona', nuevo, 'creada', null, r.doc, 'tomador con póliza vigente en SURA que no estaba en el CRM');
      creados := creados + 1;
    end if;
  end loop;
  return jsonb_build_object('creados', creados, 'contactos_que_recibieron_documento', completados);
end $function$
;

-- Texto de las funciones sura_* tal como están en la base (con él se armó este archivo). Misma ficha de sura_cargar.
create or replace function public.sura_definiciones(p_ficha text) returns text
language plpgsql security definer set search_path = '' as $$
begin
  if encode(sha256(convert_to(coalesce(p_ficha, ''), 'UTF8')), 'hex') is distinct from (select v from public.config_interna where k = 'ia_puente_hash') then raise exception 'No autorizado'; end if;
  return (select string_agg(pg_get_functiondef(p.oid) || ';', E'\n\n' order by p.proname) from pg_catalog.pg_proc p
          where p.pronamespace = 'public'::regnamespace and p.proname like 'sura\_%' and p.proname <> 'sura_definiciones');
end $$;

-- Quién puede llamar cada una. Las que entran con ficha (sura_cargar, sura_cerrar, sura_definiciones) son las del guion; las demás, solo gerencia.
revoke execute on function public.sura_cargar(text, text, date, text, jsonb, bigint), public.sura_cerrar(text), public.sura_definiciones(text) from public;
grant execute on function public.sura_cargar(text, text, date, text, jsonb, bigint), public.sura_cerrar(text) to anon, authenticated, service_role;
grant execute on function public.sura_definiciones(text) to anon, service_role;
revoke execute on function public.sura_cartera_plan(), public.sura_clientes_plan() from public, anon, authenticated;
grant execute on function public.sura_cartera_plan(), public.sura_clientes_plan() to service_role;
revoke execute on function public.sura_cartera_aplicar(), public.sura_clientes_aplicar(), public.sura_tomadores_crear(), public.sura_confirmar_renovaciones() from public, anon;
grant execute on function public.sura_cartera_aplicar(), public.sura_clientes_aplicar(), public.sura_tomadores_crear(), public.sura_confirmar_renovaciones() to authenticated, service_role;
