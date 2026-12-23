-- Cruce de lo que leyó el lector de documentos (lectura_doc) contra las pólizas del CRM (Felipe, 2026-12-23): propone y aplica correcciones.
-- Nada se borra: cada cambio queda en lectura_propuesta con el valor anterior. Lo dudoso va a "Por revisar" (vigia). Jerarquía: Maestro, luego OneDrive, luego correo.
-- (Las funciones base fecha_segura, cia_llana, cia_igual, lectura_linaje y la tabla lectura_propuesta se crearon en la migración lectura_cruce del 23-dic.)
alter table public.lectura_doc add column if not exists relectura boolean not null default false;

drop view if exists public.lectura_hallazgo;
drop view if exists public.lectura_periodo;
-- Un periodo de póliza por documento leído (carátulas y renovaciones con número y fechas válidas).
-- cancelada: el documento está dentro de una carpeta marcada como cancelada en OneDrive; no sirve para crear ni renovar.
create view public.lectura_periodo with (security_invoker = true) as
  select distinct on (x.m1, x.desde) x.* from (
    select l.ruta, l.modificado, l.datos, l.datos ->> 'clase' clase, coalesce(l.modelo, '') modelo,
      ltrim(regexp_replace(coalesce(l.datos ->> 'numero', ''), '\D', '', 'g'), '0') m1,
      coalesce(ltrim(substring(coalesce(l.datos ->> 'numero', '') from '\d{5,}'), '0'), '') m3,
      public.cia_llana(l.datos ->> 'aseguradora') cia, coalesce(l.datos ->> 'ramo', '') ramo,
      public.fecha_segura(l.datos ->> 'vigencia_desde') desde, public.fecha_segura(l.datos ->> 'vigencia_hasta') hasta,
      (l.datos ->> 'prima_neta')::numeric neta, (l.datos ->> 'prima_total')::numeric total,
      upper(regexp_replace(coalesce(l.datos ->> 'placa', ''), '[^A-Za-z0-9]', '', 'g')) placa,
      coalesce(l.datos ->> 'intermediario', '') = '' or l.datos ->> 'intermediario' ~* 'vera' vera,
      l.ruta ~* 'cancelad[^/]*/' cancelada,
      coalesce(dc.persona_id, pe.id) persona_id
    from public.lectura_doc l left join public.documento_cliente dc on dc.ruta = l.ruta
      left join lateral (select p.id from public.persona p where p.carpeta = split_part(l.ruta, '/', 1) and p.archivado is null limit 1) pe on dc.persona_id is null
    where l.datos is not null and l.datos ->> 'clase' in ('poliza', 'renovacion')) x
  where length(x.m1) >= 5 and x.desde is not null and x.hasta is not null and x.hasta - x.desde between 25 and 2200
  order by x.m1, x.desde, (x.clase = 'renovacion') desc, x.modificado desc nulls last;
revoke all on public.lectura_periodo from anon, authenticated;

-- Lo que se guarda en poliza.datos de una póliza creada desde una lectura (mismas llaves que usa el lector de carátulas).
create or replace function public.lectura_datos(d jsonb, ruta text) returns jsonb language sql immutable set search_path to '' as $$
  select jsonb_strip_nulls(jsonb_build_object('fuente', 'lectura', 'ruta_onedrive', ruta, 'tomador', nullif(d ->> 'tomador_nombre', ''), 'documento', nullif(d ->> 'tomador_documento', ''),
    'placa', nullif(d ->> 'placa', ''), 'producto', nullif(d ->> 'producto', ''), 'subramo', nullif(nullif(d ->> 'subramo', ''), 'ninguno'), 'beneficiario_oneroso', nullif(d ->> 'beneficiario_oneroso', ''),
    'cuota_valor', d -> 'cuota_valor', 'cuota_periodicidad', nullif(d ->> 'cuota_periodicidad', ''), 'iva', d -> 'iva', 'notas', case when jsonb_array_length(coalesce(d -> 'dudas', '[]')) > 0 then d -> 'dudas' end)) $$;

create or replace function public.lectura_proponer() returns jsonb language plpgsql security definer set search_path to '' as $$
begin
  delete from public.lectura_propuesta where aplicado is null;
  insert into public.lectura_propuesta (ruta, accion, poliza_id, persona_id, aseguradora, ramo, numero, vigencia_desde, vigencia_hasta, prima_neta, prima_total, motivo)
  with u as (select distinct on (p.m1) p.* from public.lectura_periodo p order by p.m1, p.hasta desc),
  x as (select u.*, s.id s_id, s.estado s_estado, s.vigencia_hasta s_hasta, s.prima_neta s_neta, s.cancelada_el s_cancel,
      m.id m_id, m.estado m_estado, m.vigencia_desde m_desde, m.vigencia_hasta m_hasta, m.renovacion m_renov,
      (select v.prima_maestro from public.validacion_poliza v where v.poliza_id = s.id) maestro
    from u
      left join lateral (select q.* from public.lectura_linaje(u.m1, u.m3, u.cia, u.placa, u.ramo) q where abs(q.vigencia_desde - u.desde) <= 10 order by (q.estado = 'vigente') desc, q.vigencia_hasta desc nulls last limit 1) s on true
      left join lateral (select q.* from public.lectura_linaje(u.m1, u.m3, u.cia, u.placa, u.ramo) q order by coalesce(q.vigencia_hasta, q.vigencia_desde + 365) desc nulls last limit 1) m on true),
  a as (
    select x.*, case
        when x.cancelada then case when x.m_id is not null and x.m_estado = 'vigente' and coalesce(x.m_hasta, current_date) >= current_date and x.hasta >= coalesce(x.m_hasta, x.hasta) - 10 then 'revisar_cancelacion' end
        when x.s_id is not null and x.s_hasta is null then 'fechas'
        when x.s_id is not null and x.s_estado <> 'vigente' and x.hasta >= current_date and x.vera and not (x.s_estado = 'cancelada' and x.s_cancel is not null and x.s_cancel >= x.desde) then 'revisar_no_vigente'
        when x.s_id is null and x.m_id is not null and x.desde > coalesce(x.m_desde, date '1900-01-01') and x.hasta >= current_date and x.vera then case
            when x.m_estado <> 'vigente' or x.m_renov in ('no_renueva', 'trasladada') then 'revisar_no_vigente'
            when x.m_hasta is not null and x.m_hasta >= current_date and x.desde < x.m_hasta - 45 then 'revisar_numero' -- dos periodos vigentes que se pisan: no es una renovación normal
            else 'renovar' end
        when x.m_id is null and x.hasta >= current_date and x.vera then
          case when coalesce(x.neta, 0) <= 0 or exists (select 1 from public.poliza q where q.persona_id = x.persona_id and q.ramo = x.ramo and q.tipo <> 'modificacion' and q.vigencia_hasta between x.hasta - 5 and x.hasta + 5 and public.cia_igual(public.cia_llana(q.aseguradora), x.cia)) then 'revisar_numero' else 'crear' end
        when not x.vera and x.m_id is not null and x.m_estado = 'vigente' and coalesce(x.m_hasta, current_date) >= current_date and x.desde >= coalesce(x.m_desde, x.desde) then 'revisar_intermediario'
      end accion
    from x),
  b as (
    select a.ruta, a.modelo, a.accion, coalesce(a.s_id, a.m_id) pid, a.persona_id, a.datos ->> 'aseguradora' cia, a.ramo, a.datos ->> 'numero' numero, a.desde, a.hasta, a.neta, a.total,
      case a.accion when 'fechas' then 'La póliza no tenía fecha de fin; el documento la trae.' when 'renovar' then 'El documento es de un periodo más nuevo que el del CRM.' when 'crear' then 'Póliza vigente en OneDrive que no estaba en el CRM.'
        when 'revisar_no_vigente' then 'OneDrive la muestra vigente y el CRM no.' when 'revisar_numero' then case when coalesce(a.neta, 0) <= 0 then 'No se pudo leer la prima.' when a.m_id is not null then 'Hay dos periodos vigentes que se pisan.' else 'Puede ser una póliza que ya está en el CRM con otro número.' end
        when 'revisar_intermediario' then 'En el documento figura otro intermediario.' when 'revisar_cancelacion' then 'El documento está en una carpeta de canceladas de OneDrive y el CRM la muestra vigente.' end motivo
    from a where a.accion is not null
    union all
    -- Prima: se corrige si no hay cifra del Maestro y la diferencia es grande, o si el documento queda más cerca del Maestro que el CRM.
    select x.ruta, x.modelo, 'prima', x.s_id, x.persona_id, x.datos ->> 'aseguradora', x.ramo, x.datos ->> 'numero', x.desde, x.hasta, x.neta, x.total, 'La prima del CRM no coincide con la del documento.'
    from x where x.s_id is not null and not x.cancelada and x.neta > 0 and x.vera and x.s_estado = 'vigente' and (coalesce(x.s_neta, 0) = 0
      or (x.maestro is null and abs(x.s_neta - x.neta) > 0.3 * x.neta)
      or (x.maestro is not null and abs(x.neta - x.maestro) <= 0.2 * x.maestro and abs(x.s_neta - x.maestro) > abs(x.neta - x.maestro) and abs(x.s_neta - x.neta) > greatest(0.02 * x.neta, 1000))))
  -- Lo que leyó el modelo económico no cambia pólizas: primero lo relee el modelo fuerte.
  select b.ruta, case when b.modelo like '%haiku%' and b.accion in ('renovar', 'crear', 'prima', 'fechas') then 'releer' else b.accion end, b.pid, b.persona_id, b.cia, b.ramo, b.numero, b.desde, b.hasta, b.neta, b.total, b.motivo
  from b on conflict (ruta, accion) do nothing;
  -- Documentos de cancelación de pólizas que el CRM sigue mostrando vigentes
  insert into public.lectura_propuesta (ruta, accion, poliza_id, persona_id, aseguradora, ramo, numero, motivo)
  select distinct on (q.id) l.ruta, 'revisar_cancelacion', q.id, q.persona_id, q.aseguradora, q.ramo, q.numero, 'Hay un documento de cancelación en OneDrive y el CRM la muestra vigente.'
  from public.lectura_doc l cross join lateral public.lectura_linaje(ltrim(regexp_replace(coalesce(l.datos ->> 'numero', ''), '\D', '', 'g'), '0'), '', public.cia_llana(l.datos ->> 'aseguradora'), '', '') q
  where l.datos ->> 'clase' = 'cancelacion' and length(regexp_replace(coalesce(l.datos ->> 'numero', ''), '\D', '', 'g')) >= 5
    and q.estado = 'vigente' and q.vigencia_hasta >= current_date and coalesce(l.periodo, '000000') >= to_char(q.vigencia_desde, 'YYYYMM')
    and not exists (select 1 from public.lectura_propuesta z where z.poliza_id = q.id and z.accion = 'revisar_cancelacion')
  order by q.id, l.periodo desc
  on conflict (ruta, accion) do nothing;
  update public.lectura_doc d set relectura = true, estado = 'texto' from public.lectura_propuesta p where p.accion = 'releer' and p.aplicado is null and d.ruta = p.ruta and d.estado = 'leido' and d.modelo like '%haiku%' and d.texto is not null;
  return (select jsonb_object_agg(accion, n) from (select accion, count(*) n from public.lectura_propuesta where aplicado is null group by 1) z);
end $$;

create or replace function public.lectura_aplicar() returns jsonb language plpgsql security definer set search_path to '' as $$
declare p record; m public.poliza; nid uuid; per uuid; num text; anx text; cia text; d jsonb; doc text; m1 text; n_ren int := 0; n_cre int := 0; n_pri int := 0; n_fec int := 0; n_per int := 0; n_no int := 0;
begin
  for p in select * from public.lectura_propuesta where aplicado is null and accion in ('renovar', 'crear', 'prima', 'fechas') order by id loop
    select l.datos into d from public.lectura_doc l where l.ruta = p.ruta;
    m1 := ltrim(regexp_replace(coalesce(p.numero, ''), '\D', '', 'g'), '0'); nid := null;
    if p.accion in ('fechas', 'prima', 'renovar') then select * into m from public.poliza where id = p.poliza_id; end if;
    if p.accion = 'fechas' then
      if m.vigencia_hasta is null then update public.poliza set vigencia_hasta = p.vigencia_hasta where id = m.id; n_fec := n_fec + 1; else n_no := n_no + 1; end if;
      update public.lectura_propuesta set aplicado = now(), antes = jsonb_build_object('vigencia_hasta', m.vigencia_hasta) where id = p.id;
    elsif p.accion = 'prima' then
      update public.poliza set prima_neta = p.prima_neta, prima_total = coalesce(p.prima_total, prima_total),
        datos = coalesce(datos, '{}') || jsonb_build_object('prima_corregida', jsonb_build_object('antes', m.prima_neta, 'fuente', 'lectura', 'ruta', p.ruta, 'fecha', current_date)) where id = m.id;
      update public.lectura_propuesta set aplicado = now(), antes = jsonb_build_object('prima_neta', m.prima_neta, 'prima_total', m.prima_total) where id = p.id; n_pri := n_pri + 1;
    elsif p.accion = 'renovar' then
      if exists (select 1 from public.poliza q where q.tipo <> 'modificacion' and q.aseguradora = m.aseguradora and q.clave_m1 in (m.clave_m1, m1) and abs(q.vigencia_desde - p.vigencia_desde) <= 10) then
        update public.lectura_propuesta set aplicado = now(), motivo = motivo || ' (ya estaba el periodo)' where id = p.id; n_no := n_no + 1; continue;
      end if;
      num := case when m1 = m.clave_m1 then m.numero else p.numero end;
      anx := case when num = m.numero then to_char(p.vigencia_desde, 'YYYY') else '0' end;
      if exists (select 1 from public.poliza q where q.aseguradora = m.aseguradora and q.numero = num and q.anexo = anx) then anx := to_char(p.vigencia_desde, 'YYYYMM'); end if;
      if exists (select 1 from public.poliza q where q.aseguradora = m.aseguradora and q.numero = num and q.anexo = anx) then anx := to_char(p.vigencia_desde, 'YYYYMMDD'); end if;
      insert into public.poliza (persona_id, aseguradora, ramo, numero, anexo, tipo, vigencia_desde, vigencia_hasta, prima_neta, prima_total, asesor_id, operativo_id, revision, origen, estado, renovacion, datos)
        values (m.persona_id, m.aseguradora, m.ramo, num, anx, 'renovacion', p.vigencia_desde, p.vigencia_hasta, p.prima_neta, p.prima_total, m.asesor_id, m.operativo_id,
          case when p.prima_neta > 0 then 'ok' else 'pendiente' end, 'onedrive', 'vigente', 'pendiente', public.lectura_datos(d, p.ruta)) returning id into nid;
      -- El disparador marca la anterior como renovada cuando el número es el mismo; aquí se cubre el cambio de número y la que ya decía renovada sin periodo.
      update public.poliza set renovacion = 'renovada', renovada_por = nid where id = m.id and renovacion in ('pendiente', 'en_gestion', 'sin_confirmar', 'renovada') and renovada_por is distinct from nid;
      update public.lectura_propuesta set aplicado = now(), nueva_id = nid, antes = jsonb_build_object('anterior', m.id, 'renovacion', m.renovacion, 'renovada_por', m.renovada_por) where id = p.id; n_ren := n_ren + 1;
    else -- crear
      if exists (select 1 from public.poliza q where q.tipo <> 'modificacion' and q.clave_m1 = m1 and (length(m1) >= 9 or public.cia_igual(public.cia_llana(q.aseguradora), public.cia_llana(p.aseguradora)))) then
        update public.lectura_propuesta set aplicado = now(), motivo = motivo || ' (ya estaba)' where id = p.id; n_no := n_no + 1; continue;
      end if;
      per := p.persona_id; doc := regexp_replace(coalesce(d ->> 'tomador_documento', ''), '\D', '', 'g');
      if per is null and length(doc) >= 6 then select id into per from public.persona where cedula = doc limit 1; end if;
      if per is null and length(doc) >= 6 and length(coalesce(d ->> 'tomador_nombre', '')) >= 5 then
        insert into public.persona (nombre, cedula, origen, carpeta) values (d ->> 'tomador_nombre', doc, 'onedrive',
          case when not exists (select 1 from public.persona z where z.carpeta = split_part(p.ruta, '/', 1)) then split_part(p.ruta, '/', 1) end) returning id into per;
        n_per := n_per + 1;
      end if;
      cia := coalesce((select q.aseguradora from public.poliza q where public.cia_igual(public.cia_llana(q.aseguradora), public.cia_llana(p.aseguradora)) group by 1 order by count(*) desc limit 1), nullif(p.aseguradora, ''), 'Sin leer');
      insert into public.poliza (persona_id, aseguradora, ramo, numero, anexo, tipo, vigencia_desde, vigencia_hasta, prima_neta, prima_total, asesor_id, revision, origen, estado, renovacion, datos)
        values (per, cia, coalesce(nullif(p.ramo, ''), 'Otro'), p.numero, '0', case when d ->> 'clase' = 'renovacion' then 'renovacion' else 'nueva' end, p.vigencia_desde, p.vigencia_hasta, p.prima_neta, p.prima_total,
          (select asesor_id from public.persona where id = per), 'ok', 'onedrive', 'vigente', 'pendiente', public.lectura_datos(d, p.ruta))
        on conflict (aseguradora, numero, anexo) do nothing returning id into nid;
      update public.lectura_propuesta set aplicado = now(), nueva_id = nid, persona_id = per where id = p.id;
      if nid is null then n_no := n_no + 1; else n_cre := n_cre + 1; end if;
    end if;
  end loop;
  return jsonb_build_object('renovadas', n_ren, 'creadas', n_cre, 'primas', n_pri, 'fechas', n_fec, 'personas_nuevas', n_per, 'sin_cambio', n_no);
end $$;
revoke execute on function public.lectura_proponer(), public.lectura_aplicar(), public.lectura_datos(jsonb, text) from public, anon, authenticated;

-- Lo dudoso, para "Por revisar". Cada fila desaparece sola cuando la póliza queda corregida.
create view public.lectura_hallazgo with (security_invoker = true) as
  select distinct on (k) * from (
    select 'doc_no_vigente:' || q.id k, 'doc_no_vigente' r, q.id pid, q.persona_id per, false urg,
      q.aseguradora || ' ' || q.ramo || ' ' || q.numero || ' de ' || coalesce(n.nombre, 'sin cliente') || ': OneDrive tiene la carátula vigente hasta el ' || to_char(p.vigencia_hasta, 'DD-MM-YYYY') || ' y el CRM la muestra '
        || case when q.estado <> 'vigente' then replace(q.estado, '_', ' ') else replace(q.renovacion, '_', ' ') end || '.' t
    from public.lectura_propuesta p join public.poliza q on q.id = p.poliza_id left join public.persona n on n.id = q.persona_id
    where p.accion = 'revisar_no_vigente' and p.vigencia_hasta >= current_date and (q.estado <> 'vigente' or q.renovacion in ('no_renueva', 'trasladada'))
    union all
    select 'doc_cancelacion:' || q.id, 'doc_cancelacion', q.id, q.persona_id, false, q.aseguradora || ' ' || q.ramo || ' ' || q.numero || ' de ' || coalesce(n.nombre, 'sin cliente') || ': ' || p.motivo
    from public.lectura_propuesta p join public.poliza q on q.id = p.poliza_id left join public.persona n on n.id = q.persona_id
    where p.accion = 'revisar_cancelacion' and q.estado = 'vigente' and coalesce(q.vigencia_hasta, current_date) >= current_date
    union all
    select 'doc_intermediario:' || q.id, 'doc_intermediario', q.id, q.persona_id, false, q.aseguradora || ' ' || q.ramo || ' ' || q.numero || ' de ' || coalesce(n.nombre, 'sin cliente') || ': en la carátula más reciente figura otro intermediario.'
    from public.lectura_propuesta p join public.poliza q on q.id = p.poliza_id left join public.persona n on n.id = q.persona_id
    where p.accion = 'revisar_intermediario' and q.estado = 'vigente' and not coalesce(q.datos, '{}') ?| array['otro_intermediario', 'cambio_asesor']
    union all
    select 'doc_sin_poliza:' || md5(p.ruta), 'doc_sin_poliza', null, p.persona_id, false, coalesce(p.aseguradora, '') || ' ' || coalesce(p.ramo, '') || ' ' || coalesce(p.numero, '') || ' (carpeta ' || split_part(p.ruta, '/', 1) || ', vigente hasta el '
      || to_char(p.vigencia_hasta, 'DD-MM-YYYY') || '): ' || p.motivo
    from public.lectura_propuesta p
    where p.accion = 'revisar_numero' and p.vigencia_hasta >= current_date
      and not exists (select 1 from public.poliza q where q.clave_m1 = ltrim(regexp_replace(coalesce(p.numero, ''), '\D', '', 'g'), '0') and q.estado = 'vigente' and q.vigencia_hasta >= current_date)) z
  order by k;
revoke all on public.lectura_hallazgo from anon, authenticated;

-- El vigía incluye esos hallazgos (se inserta una línea en su función, una sola vez).
do $x$ declare d text; ancla text := 'insert into public.vigia_hallazgo (clave, regla';
begin
  select pg_get_functiondef(p.oid) into d from pg_proc p where p.proname = 'vigia_revisar' and p.pronamespace = 'public'::regnamespace;
  if d like '%lectura_hallazgo%' then return; end if;
  if (length(d) - length(replace(d, ancla, ''))) / length(ancla) <> 1 then raise exception 'vigia_revisar: no encuentro el punto donde agregar los hallazgos del lector'; end if;
  execute replace(d, ancla, E'-- Lo que el lector de documentos encontró distinto al CRM.\n  insert into h select k, r, pid, per, urg, t from public.lectura_hallazgo;\n  ' || ancla);
end $x$;

-- Un envío normal toma por periodo; uno de relectura toma solo lo marcado para releer (aunque haya otra copia ya leída).
drop function public.lectura_tomar(integer, text, text, text, text);
create function public.lectura_tomar(p_n integer, p_desde text, p_hasta text, p_marca text, p_modelo text, p_relectura boolean default false) returns table (clave text, ruta text, texto text) language plpgsql security definer set search_path to '' as $$
#variable_conflict use_column
begin
  perform pg_advisory_xact_lock(7231223);
  return query
    with c as (select distinct on (coalesce(d.hash, d.ruta)) d.ruta from public.lectura_doc d
        where d.estado = 'texto' and ((p_relectura and d.relectura) or (not p_relectura and not d.relectura and d.periodo between p_desde and p_hasta
          and not exists (select 1 from public.lectura_doc o where o.hash = d.hash and o.ruta <> d.ruta and o.estado in ('enviado', 'leido'))))
        order by coalesce(d.hash, d.ruta), d.ruta),
      t as (select c.ruta from c order by c.ruta limit p_n)
    update public.lectura_doc d set estado = 'enviado', lote = p_marca, modelo = p_modelo from t where d.ruta = t.ruta and d.estado = 'texto' returning d.clave, d.ruta, d.texto;
end $$;
revoke execute on function public.lectura_tomar(integer, text, text, text, text, boolean) from public, anon, authenticated;
