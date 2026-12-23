-- Orquestador (Felipe, 2026-12-23): lo que se aplicó directo en la base durante la sesión del 23-dic, versionado aquí tal como quedó.
-- Tablas: cliente_estado (estado de cada cliente), recomendacion (venta cruzada desde las lecturas), clausulado (catálogo y fichas), correo_ejemplo y agente_saber (aprender del correo enviado),
-- lectura_propuesta (cruce lector–CRM, con el valor anterior de cada cambio) y poliza_respaldo_20261223 (copia de poliza antes del cruce).
-- Vistas: lectura_periodo, lectura_hallazgo, biblioteca_vigencia, cliente_estado_resumen; cliente_resumen ganó estado_cliente y estado_motivo.
-- Crons: lectura-historia, lectura-vigente, lectura-otros, lectura-relectura, lectura-clausulados, lectura-correos, lectura-saber, lectura-recoger, lectura-cruce y recomendaciones.
-- Este archivo deja el código de las funciones; no vuelve a crear las tablas (ya existen) y se puede correr de nuevo sin daño.

create table if not exists public.cliente_estado (persona_id uuid primary key references public.persona (id), estado text not null check (estado in ('Vigente', 'Asegurado', 'Por vincular', 'Histórico')), motivo text, actualizado timestamptz not null default now());
create table if not exists public.recomendacion (id bigint generated always as identity primary key, persona_id uuid not null references public.persona (id), regla text not null, producto text not null, motivo text not null, evidencia text,
  estado text not null default 'nueva' check (estado in ('nueva', 'oportunidad', 'descartada', 'cerrada')), oportunidad_id uuid references public.oportunidad (id), nota text, por uuid references public.empleado (id),
  creado timestamptz not null default now(), actualizado timestamptz not null default now(), unique (persona_id, regla));
create table if not exists public.clausulado (id bigint generated always as identity primary key, aseguradora text not null, ramo text, producto text, titulo text not null, pagina text, pdf text, codigo text, fecha text,
  verificado boolean not null default false, nota text, archivo text, texto text, estado text not null default 'catalogo' check (estado in ('catalogo', 'texto', 'enviado', 'leido', 'error')),
  lote text, ficha jsonb, error text, leido timestamptz, creado timestamptz not null default now(), unique (aseguradora, titulo));
create table if not exists public.correo_ejemplo (mid text primary key, buzon text not null, para text[] not null default '{}', asunto text, enviado timestamptz, texto text,
  estado text not null default 'texto' check (estado in ('texto', 'enviado', 'leido', 'error')), lote text, ficha jsonb, error text, creado timestamptz not null default now(), id bigint generated always as identity unique);
create table if not exists public.agente_saber (id bigint generated always as identity primary key, tema text not null, destinatario text not null default 'cliente', pregunta text not null, cuando text, plantilla text not null,
  adjuntos text[] not null default '{}', de_donde text, ejemplos integer not null default 0, fuente text not null default 'correo', estado text not null default 'propuesta' check (estado in ('propuesta', 'aprobada', 'descartada')),
  por uuid references public.empleado (id), actualizado timestamptz not null default now(), creado timestamptz not null default now());

CREATE OR REPLACE FUNCTION public.cliente_estado_refrescar()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  insert into public.cliente_estado (persona_id, estado, motivo)
  with cli as (select c.id, c.cedula, lower(c.nombre) nom from public.cliente_resumen c where c.es_cliente and c.archivado is null),
  vig as (select distinct v.persona_id id from public.poliza_vigente v where v.persona_id is not null),
  -- Asegurado dentro de una póliza vigente de otra persona o empresa (por cédula; por nombre solo si el nombre es largo)
  aseg as (select distinct on (c.id) c.id, 'Asegurado en ' || v.ramo || ' de ' || t.nombre motivo
    from cli c join public.poliza_asegurado a on a.persona_id <> c.id and ((c.cedula is not null and a.cedula = c.cedula) or (length(c.nom) >= 12 and lower(a.nombre) = c.nom))
      join public.poliza_vigente v on v.persona_id = a.persona_id and (a.numero is null or ltrim(regexp_replace(a.numero, '\D', '', 'g'), '0') = ltrim(regexp_replace(v.numero, '\D', '', 'g'), '0'))
      join public.persona t on t.id = a.persona_id
    order by c.id, (a.cedula = c.cedula) desc nulls last),
  -- Por vincular: hay evidencia de un seguro vigente que el CRM no muestra
  pv as (select distinct on (x.id) x.id, x.motivo from (
      select coalesce(p.persona_id, q.persona_id) id, case p.accion when 'revisar_no_vigente' then 'OneDrive lo muestra vigente y el CRM no' when 'releer' then 'Documento vigente en OneDrive, en segunda lectura' else 'Carátula vigente en OneDrive sin póliza en el CRM' end motivo, 1 o
      from public.lectura_propuesta p left join public.poliza q on q.id = p.poliza_id
      where p.aplicado is null and p.accion in ('revisar_numero', 'revisar_no_vigente', 'releer', 'crear', 'renovar') and coalesce(p.vigencia_hasta, current_date) >= current_date
      union all
      select q.persona_id, 'Tiene una póliza sin fecha de fin', 2 from public.poliza q
      where q.estado = 'vigente' and q.tipo <> 'modificacion' and q.vigencia_hasta is null and q.vigencia_desde >= current_date - 366 and not coalesce(q.datos, '{}') ?| array['duplicado_de', 'cotizacion', 'anulada', 'madre_certificados']) x
    where x.id is not null order by x.id, x.o),
  ult as (select q.persona_id id, max(q.vigencia_hasta) f from public.poliza q where q.persona_id is not null group by 1),
  doc as (select d.persona_id id, max(d.anio) a from public.documento_cliente d where d.anio between 2000 and 2100 group by 1)
  select c.id, case when v.id is not null then 'Vigente' when p.id is not null then 'Por vincular' when a.id is not null then 'Asegurado' else 'Histórico' end,
    case when v.id is not null then null when p.id is not null then p.motivo when a.id is not null then a.motivo
      when u.f is not null then 'Su último seguro terminó en ' || to_char(u.f, 'YYYY') when d.a is not null then 'Su último documento es de ' || d.a else 'Sin seguros ni documentos recientes' end
  from cli c left join vig v on v.id = c.id left join pv p on p.id = c.id left join aseg a on a.id = c.id left join ult u on u.id = c.id left join doc d on d.id = c.id
  on conflict (persona_id) do update set estado = excluded.estado, motivo = excluded.motivo, actualizado = now() where (public.cliente_estado.estado, public.cliente_estado.motivo) is distinct from (excluded.estado, excluded.motivo);
  return (select jsonb_object_agg(estado_cliente, n) from (select estado_cliente, count(*) n from public.cliente_resumen where es_cliente and archivado is null group by 1) z);
end $function$
;

CREATE OR REPLACE FUNCTION public.equipo_tiempos()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with e as (select id, nombre, lower(email) email from public.empleado where activo and rol <> 'comercial'),
  t as (select asignada_a, count(*) filter (where cerrada_at is null) abiertas, count(*) filter (where cerrada_at is null and estado = 'parcial') en_curso,
      count(*) filter (where cerrada_at >= now() - interval '7 days') hechas7, count(*) filter (where cerrada_at >= now() - interval '30 days') hechas30 from public.tarea group by 1),
  r as (select c.responsable_id, percentile_cont(0.5) within group (order by extract(epoch from (x.t - c.recibido)) / 3600) mediana, count(*) n, count(*) filter (where x.t is null) sin_responder
    from public.agente_correo c left join lateral (select min(s.recibido) t from public.agente_correo s where s.base = c.base and s.recibido > c.recibido and s.de like '%@veraseguros.com') x on true
    where c.tipo in ('cliente', 'compania', 'siniestro', 'cobro', 'renovacion', 'retiro') and c.de not like '%@veraseguros.com' and c.responsable_id is not null group by 1),
  m as (select buzon, count(*) enviados, count(*) filter (where ficha ->> 'util' = 'true') utiles, count(distinct (enviado at time zone 'America/Bogota')::date) dias from public.correo_ejemplo group by 1),
  tm as (select buzon, ficha ->> 'tema' tema, count(*) n from public.correo_ejemplo where estado = 'leido' and ficha ->> 'util' = 'true' group by 1, 2),
  sab as (select tema, count(*) filter (where estado <> 'descartada') plantillas, count(*) filter (where estado = 'aprobada') aprobadas from public.agente_saber group by 1)
  select case when (public.mi_empleado()).rol = 'gerente' then jsonb_build_object(
    'personas', (select jsonb_agg(jsonb_build_object('id', e.id, 'nombre', e.nombre, 'abiertas', coalesce(t.abiertas, 0), 'en_curso', coalesce(t.en_curso, 0), 'hechas7', coalesce(t.hechas7, 0), 'hechas30', coalesce(t.hechas30, 0),
        'respuesta_horas', round(r.mediana::numeric, 1), 'entrantes', coalesce(r.n, 0), 'sin_responder', coalesce(r.sin_responder, 0), 'enviados', coalesce(m.enviados, 0), 'dias', coalesce(m.dias, 0), 'utiles', coalesce(m.utiles, 0),
        'temas', (select jsonb_agg(jsonb_build_array(tm.tema, tm.n) order by tm.n desc) from tm where tm.buzon = e.email)) order by e.nombre)
      from e left join t on t.asignada_a = e.id left join r on r.responsable_id = e.id left join m on m.buzon = e.email),
    'temas', (select jsonb_agg(jsonb_build_array(x.tema, x.n, coalesce(s.plantillas, 0), coalesce(s.aprobadas, 0)) order by x.n desc) from (select tema, sum(n) n from tm group by 1) x left join sab s on s.tema = x.tema),
    'clasificados', (select count(*) from public.correo_ejemplo where estado = 'leido'), 'por_clasificar', (select count(*) from public.correo_ejemplo where estado in ('texto', 'enviado')),
    'correo_desde', (select min(recibido) from public.agente_correo), 'enviados_desde', (select min(enviado) from public.correo_ejemplo))
  else jsonb_build_object('error', 'Sin acceso') end $function$
;

CREATE OR REPLACE FUNCTION public.financiero_esencial()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with h as (select (now() at time zone 'America/Bogota')::date d),
  m as (select extract(year from d)::int a, extract(month from d)::int m, date_trunc('month', d)::date ini, (date_trunc('month', d) + interval '1 month')::date fin, extract(day from d)::int dia,
      extract(day from (date_trunc('month', d) + interval '1 month - 1 day'))::int dias from h),
  cm as (select c.anio, c.mes, sum(c.prima) filter (where c.linea not in ('ARL', 'financiacion')) prima, sum(c.comision) comision, bool_or(c.nota ~* '^parcial') parcial from public.comision_mes c group by 1, 2),
  base as (select p.*, coalesce(nullif(ltrim(p.numero, '0'), ''), p.id::text) k from public.poliza p
    where p.tipo <> 'modificacion' and not coalesce(p.datos, '{}') ?| array['duplicado_de', 'cotizacion', 'anulada', 'madre_certificados', 'otro_intermediario', 'cambio_asesor']),
  en as (select f.d, x.ramo, x.prima_neta from (select d from h union all select d - 365 from h) f cross join lateral (
      select distinct on (b.persona_id, b.k) b.ramo, b.prima_neta from base b
      where b.vigencia_desde <= f.d and b.vigencia_hasta >= f.d and (b.estado <> 'cancelada' or b.cancelada_el > f.d) and (f.d < (select d from h) or b.estado = 'vigente')
      order by b.persona_id, b.k, b.vigencia_hasta desc, b.prima_neta desc nulls last) x),
  nv as (select q.vigencia_desde, q.prima_neta from public.produccion q where q.tipo = 'nueva' and not q.fuera_produccion and q.estado not in ('no_vigente', 'cancelada'))
  select case when (public.mi_empleado()).rol in ('gerente', 'junta') then jsonb_build_object(
    'hoy', (select d from h), 'anio', (select a from m), 'mes', (select m from m), 'dia', (select dia from m), 'dias_mes', (select dias from m),
    'nuevo', (select jsonb_build_object('polizas', count(*), 'prima', coalesce(round(sum(n.prima_neta)), 0)) from nv n, m where n.vigencia_desde >= m.ini and n.vigencia_desde < m.fin),
    'nuevo_anterior', (select jsonb_build_object('polizas', count(*), 'prima', coalesce(round(sum(n.prima_neta)), 0)) from nv n, m where n.vigencia_desde >= m.ini - interval '1 year' and n.vigencia_desde < m.fin - interval '1 year'),
    'meta_polizas', (select valor from public.parametro where clave = 'meta_ventas_mes'), 'meta_prima', (select valor from public.parametro where clave = 'meta_prima_mes'),
    'meses', (select jsonb_agg(jsonb_build_array(c.anio, c.mes, round(c.prima), round(c.comision), c.parcial) order by c.anio, c.mes) from cm c, m where c.anio >= m.a - 1),
    'cartera', (select jsonb_agg(jsonb_build_array(z.ramo, z.hoy, z.antes, z.n) order by z.hoy desc nulls last)
      from (select e.ramo, round(sum(e.prima_neta) filter (where e.d = (select d from h))) hoy, round(sum(e.prima_neta) filter (where e.d < (select d from h))) antes, count(*) filter (where e.d = (select d from h)) n from en e group by 1) z))
  else jsonb_build_object('error', 'Sin acceso') end $function$
;

CREATE OR REPLACE FUNCTION public.lectura_dificiles()
 RETURNS TABLE(ruta text, estado text, cedulas text[])
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select l.ruta, l.estado, case when l.estado = 'clave' then array(select distinct z.c from (
      select p.cedula c from public.persona p where p.id = coalesce(dc.persona_id, pe.id)
      union select a.cedula from public.poliza_asegurado a where a.persona_id = coalesce(dc.persona_id, pe.id)
      union select q.datos ->> 'documento' from public.poliza q where q.persona_id = coalesce(dc.persona_id, pe.id)) z where z.c ~ '^\d{5,}$') end
  from public.lectura_doc l left join public.documento_cliente dc on dc.ruta = l.ruta
    left join lateral (select p.id from public.persona p where p.carpeta = split_part(l.ruta, '/', 1) limit 1) pe on dc.persona_id is null
  where l.estado in ('imagen', 'clave') order by l.periodo desc nulls last limit 3000 $function$
;

CREATE OR REPLACE FUNCTION public.lectura_tomar(p_n integer, p_desde text, p_hasta text, p_marca text, p_modelo text, p_relectura boolean DEFAULT false, p_clave boolean DEFAULT NULL::boolean)
 RETURNS TABLE(clave text, ruta text, texto text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
begin
  perform pg_advisory_xact_lock(7231223);
  return query
    with c as (select distinct on (coalesce(d.hash, d.ruta)) d.ruta from public.lectura_doc d
        where d.estado = 'texto' and ((p_relectura and d.relectura) or (not p_relectura and not d.relectura and d.periodo between p_desde and p_hasta
          and (p_clave is null or p_clave = (coalesce(d.tipo, 'Otro') in ('Carátula', 'Renovación', 'Póliza', 'Certificado', 'Endoso')))
          and not exists (select 1 from public.lectura_doc o where o.hash = d.hash and o.ruta <> d.ruta and o.estado in ('enviado', 'leido'))))
        order by coalesce(d.hash, d.ruta), d.ruta),
      t as (select c.ruta from c order by c.ruta limit p_n)
    update public.lectura_doc d set estado = 'enviado', lote = p_marca, modelo = p_modelo from t where d.ruta = t.ruta and d.estado = 'texto' returning d.clave, d.ruta, d.texto;
end $function$
;

CREATE OR REPLACE FUNCTION public.recomendaciones_abrir()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r record; oid uuid; quien uuid; n int := 0; tope int := coalesce((select valor::int from public.parametro where clave = 'recomendacion_dia'), 0);
begin
  if tope <= 0 then return 0; end if;
  for r in select x.*, pe.nombre, pe.asesor_id from public.recomendacion x join public.persona pe on pe.id = x.persona_id left join public.cliente_resumen c on c.id = x.persona_id
    where x.estado = 'nueva' and not exists (select 1 from public.oportunidad o where o.persona_id = x.persona_id and o.producto = x.producto and (o.etapa not in ('emitido', 'perdido') or o.actualizado > now() - interval '180 days'))
    order by c.prima_vigente desc nulls last, x.id limit tope loop
    quien := coalesce(r.asesor_id, (select empleado_id from public.reparto where area = 'ventas'));
    insert into public.oportunidad (persona_id, producto, origen, etapa, asesor_id) values (r.persona_id, r.producto, 'recomendación', 'nuevo', quien) returning id into oid;
    update public.recomendacion set estado = 'oportunidad', oportunidad_id = oid, actualizado = now() where id = r.id;
    insert into public.evento (persona_id, canal, texto) values (r.persona_id, 'crm', 'Recomendación del agente: ' || r.producto || '. ' || r.motivo);
    if quien is not null then insert into public.notificacion (para, tablero, texto, persona_id) values (quien, 'ventas', 'Oportunidad nueva: ' || r.producto || ' para ' || r.nombre || '. ' || r.motivo, r.persona_id); end if;
    n := n + 1;
  end loop;
  return n;
end $function$
;

CREATE OR REPLACE FUNCTION public.recomendaciones_refrescar()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  create temp table rr on commit drop as
  with vida as (select distinct v.persona_id from public.poliza_vigente v where v.ramo ilike '%vida%'),
  gente as (select p.id from public.persona p where p.archivado is null and not p.no_contactar and coalesce(p.tipo_doc, 'CC') <> 'NIT' and coalesce(p.cedula, '') !~ '^[89]\d{8}$'),
  -- 1. Carro con prenda y sin vida deudores
  r1 as (select distinct on (b.persona_id) b.persona_id, 'prenda_sin_vida_deudores' regla, 'Vida' producto,
      'Su vehículo' || coalesce(' ' || b.placa, '') || ' está asegurado a favor de ' || initcap(lower(b.beneficiario)) || ' y no tiene seguro de vida deudores con Vera.' motivo, b.ruta evidencia
    from public.biblioteca_vigencia b
    where b.ramo = 'Autos' and b.clase in ('poliza', 'renovacion') and b.beneficiario is not null and b.hasta >= current_date and not b.cancelada and b.persona_id in (select id from gente)
      and exists (select 1 from public.poliza_vigente v where v.persona_id = b.persona_id and v.ramo = 'Autos') and b.persona_id not in (select persona_id from vida)
    order by b.persona_id, b.hasta desc),
  -- 2. Salud con hijos asegurados y sin vida
  r2 as (select distinct on (x.persona_id) x.persona_id, 'salud_con_hijos_sin_vida' regla, 'Vida' producto,
      'Tiene salud con ' || x.n || case when x.n = 1 then ' hijo asegurado' else ' hijos asegurados' end || ' y no tiene seguro de vida con Vera.' motivo, x.ruta evidencia
    from (select b.persona_id, b.ruta, b.hasta, (select count(*) from public.lectura_doc d, jsonb_array_elements(d.datos -> 'asegurados') a where d.ruta = b.ruta and a ->> 'parentesco' ~* '^hij') n
        from public.biblioteca_vigencia b where b.ramo = 'Salud' and b.clase in ('poliza', 'renovacion') and b.hasta >= current_date and not b.cancelada and b.persona_id in (select id from gente)) x
    where x.n > 0 and exists (select 1 from public.poliza_vigente v where v.persona_id = x.persona_id and v.ramo = 'Salud') and x.persona_id not in (select persona_id from vida)
    order by x.persona_id, x.hasta desc)
  select * from r1 union all select * from r2;
  insert into public.recomendacion (persona_id, regla, producto, motivo, evidencia) select persona_id, regla, producto, motivo, evidencia from rr
    on conflict (persona_id, regla) do update set motivo = excluded.motivo, evidencia = excluded.evidencia, actualizado = now()
    where public.recomendacion.estado = 'nueva' and (public.recomendacion.motivo, public.recomendacion.evidencia) is distinct from (excluded.motivo, excluded.evidencia);
  -- Lo que ya no aplica (compró el seguro o cambió su situación) se cierra solo.
  update public.recomendacion r set estado = 'cerrada', actualizado = now() where r.estado = 'nueva' and not exists (select 1 from rr where rr.persona_id = r.persona_id and rr.regla = r.regla);
  return (select jsonb_object_agg(k, n) from (select regla || ' · ' || estado k, count(*) n from public.recomendacion group by 1) z);
end $function$
;

CREATE OR REPLACE FUNCTION public.vigia_revisar()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare n_nuevos int; n_cerrados int;
begin
  create temp table h on commit drop as
  with p as (select * from public.poliza where tipo <> 'modificacion' and estado = 'vigente'
               and not coalesce(datos, '{}') ?| array['duplicado_de', 'cotizacion', 'anulada', 'madre_certificados']),
       cur as (select * from p where coalesce(vigencia_hasta, current_date) >= current_date),
       nom as (select id, nombre from public.persona)
  -- Pólizas
  select 'vence_sin_renovar:' || c.id k, 'vence_sin_renovar' r, c.id pid, c.persona_id per, true urg,
         c.aseguradora || ' ' || c.ramo || ' ' || c.numero || ' de ' || coalesce(n.nombre, 'sin cliente') || ' vence el ' || to_char(c.vigencia_hasta, 'DD-MM') || ' y la renovación sigue ' || replace(c.renovacion, '_', ' ') || '.' t
    from cur c left join nom n on n.id = c.persona_id
    where c.vigencia_hasta between current_date and current_date + (select public.param('vigia_vence_dias', 3))::int and c.renovacion in ('pendiente', 'en_gestion', 'sin_confirmar')
  union all
  select 'sin_cliente:' || c.id, 'sin_cliente', c.id, null, false, c.aseguradora || ' ' || c.ramo || ' ' || c.numero || ' no tiene cliente asociado.'
    from cur c where c.persona_id is null
  union all
  select 'sin_vigencia:' || c.id, 'sin_vigencia', c.id, c.persona_id, false, c.aseguradora || ' ' || c.ramo || ' ' || c.numero || ' de ' || coalesce(n.nombre, '?') || ' no tiene fecha de fin.'
    from p c left join nom n on n.id = c.persona_id where c.vigencia_hasta is null
  union all
  select 'prima_cero:' || c.id, 'prima_cero', c.id, c.persona_id, false,
         coalesce(n.nombre, 'Sin cliente') || ' · ' || c.ramo || ' ' || c.aseguradora || case when c.numero like 'sin-numero%' then '' else ' ' || c.numero end || ': ' || e.explica || coalesce((select ' El periodo anterior fue de $' || to_char(q.prima_neta, 'FM999G999G999') || '.' from public.poliza q where e.causa in ('no_leida', 'informe', 'oneroso_sola', 'colectiva') and q.aseguradora = c.aseguradora and q.clave_m1 = c.clave_m1 and q.prima_neta > 0 and q.tipo <> 'modificacion' and q.vigencia_hasta between c.vigencia_desde - 45 and c.vigencia_desde + 45 order by q.vigencia_hasta desc limit 1), '')
    from public.prima_cero_explicada e join public.poliza c on c.id = e.id left join nom n on n.id = c.persona_id where not e.normal
  union all
  select 'renovada_sin_periodo:' || c.id, 'renovada_sin_periodo', c.id, c.persona_id, false, c.aseguradora || ' ' || c.ramo || ' ' || c.numero || ' de ' || coalesce(n.nombre, '?') || ' dice renovada pero no tiene periodo nuevo.'
    from p c left join nom n on n.id = c.persona_id
    where c.vigencia_hasta < current_date and c.renovacion = 'renovada' and c.renovada_por is null
      and not exists (select 1 from public.poliza s where s.id <> c.id and s.aseguradora = c.aseguradora and s.clave_m1 = c.clave_m1 and s.vigencia_hasta > c.vigencia_hasta and s.estado <> 'no_vigente')
  union all
  select 'sin_contacto:' || pe.id, 'sin_contacto', null, pe.id, false, pe.nombre || ' tiene seguros vigentes y no tiene celular ni correo.'
    from public.persona pe where pe.archivado is null and coalesce(pe.telefono, '') = '' and coalesce(pe.email, '') = ''
      and exists (select 1 from cur c where c.persona_id = pe.id)
  union all
  select 'renovada_sin_pago:' || c.id, 'renovada_sin_pago', c.id, c.persona_id, false,
         c.aseguradora || ' ' || c.ramo || ' ' || c.numero || ' de ' || coalesce(n.nombre, '?') || ' figura renovada, pero la aseguradora no ha pagado comisión desde que venció el ' || to_char(c.vigencia_hasta, 'DD-MM-YYYY') || '.'
    from p c join public.renovacion_confirmacion rc on rc.poliza_id = c.id left join nom n on n.id = c.persona_id
    where rc.resultado = 'sin_pago' and c.renovacion = 'renovada' and c.vigencia_hasta < current_date - (select public.param('vigia_sin_pago_dias', 60))::int
  -- Cifras
  union all
  select 'prima_caratula:' || c.id, 'prima_caratula', c.id, c.persona_id, false,
         c.aseguradora || ' ' || c.numero || ': la prima del CRM ($' || coalesce(to_char(c.prima_neta, 'FM999G999G999'), '?') || ') no coincide con la de la carátula ($' || coalesce(v.diferencias -> 'prima' ->> 1, '?') || ').'
    from cur c join public.validacion_poliza v on v.poliza_id = c.id where v.diferencias ? 'prima'
  union all
  select 'prima_maestro:' || c.id, 'prima_maestro', c.id, c.persona_id, false,
         c.aseguradora || ' ' || c.numero || ': la aseguradora reporta $' || to_char(v.prima_maestro, 'FM999G999G999') || ' de prima y el CRM tiene $' || to_char(c.prima_neta, 'FM999G999G999') || '.'
    from p c join public.validacion_poliza v on v.poliza_id = c.id
    where v.prima_maestro is not null and c.prima_neta > 0 and v.prima_maestro > c.prima_neta * (1 + (select public.param('vigia_prima_pct', 20)) / 100) + (select public.param('vigia_prima_margen', 200000))
  union all
  select 'comision_pct:' || d.archivo || ':' || d.fila, 'comision_pct', null, null, false,
         d.compania || ' póliza ' || d.poliza || ' (' || d.anio || '-' || lpad(d.mes::text, 2, '0') || '): comisión $' || to_char(d.comision, 'FM999G999G999') || ' no es ' || round(case when d.pct > 1 then d.pct else d.pct * 100 end, 2) || ' % de la prima $' || to_char(d.prima, 'FM999G999G999') || '.'
    from public.comision_detalle d
    where d.pct is not null and d.pct <> 0 and d.prima <> 0 and abs(d.comision - d.prima * d.pct / case when d.pct > 1 then 100 else 1 end) > greatest(1000, abs(d.comision) * (select public.param('vigia_comision_tolerancia_pct', 2)) / 100)
  union all
  select 'pagada_sin_poliza:' || x.compania || ':' || x.clave, 'pagada_sin_poliza', null, null, false,
         x.compania || ' pagó comisión de la póliza ' || x.poliza || ' (' || x.asegurado || ') en ' || x.anio || ' y no está en el CRM.'
    from (select distinct on (d.compania, d.clave) d.compania, d.clave, d.poliza, d.asegurado, d.anio from public.comision_detalle d
          where d.anio >= extract(year from current_date) and d.linea <> 'produccion'
            and not exists (select 1 from public.poliza q where d.clave in (q.clave_m1, q.clave_m2, q.clave_m3))
          order by d.compania, d.clave, d.anio desc, d.mes desc) x;

  -- Lo que el lector de documentos encontró distinto al CRM.
  insert into h select k, r, pid, per, urg, t from public.lectura_hallazgo;
  insert into public.vigia_hallazgo (clave, regla, poliza_id, persona_id, texto, urgente)
  select k, r, pid, per, regexp_replace(coalesce(t, r || ' (faltan datos para describirlo)'), '(\d),(?=\d{3})', '\1.', 'g'), urg from h
  on conflict (clave) do update set texto = excluded.texto, urgente = excluded.urgente, visto = now(),
    cerrado = null, abierto = case when public.vigia_hallazgo.cerrado is not null then now() else public.vigia_hallazgo.abierto end;
  get diagnostics n_nuevos = row_count;
  update public.vigia_hallazgo set cerrado = now() where cerrado is null and clave not in (select k from h);
  get diagnostics n_cerrados = row_count;
  return jsonb_build_object('abiertos', (select count(*) from public.vigia_hallazgo where cerrado is null), 'cerrados_ahora', n_cerrados);
end $function$
;
