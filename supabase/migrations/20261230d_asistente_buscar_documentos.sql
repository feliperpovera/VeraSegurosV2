-- Asistente del CRM: buscar en TODOS los documentos leídos a la vez (pedido de Felipe, 2026-12-30: "Sí, constrúyela").
-- Para preguntas como «¿qué clientes tienen cobertura de rotura de maquinaria?» o «¿en qué documento se habla de lucro cesante?».
-- Es búsqueda por palabras con el motor de texto de Postgres (raíces en español, sin tildes ni plurales), no por significado:
-- los modelos de búsqueda por significado de NVIDIA estaban fuera de servicio ese día.

-- 1. Las palabras de cada texto, guardadas junto al documento. Columna calculada, como `clave`: quien inserta o actualiza no la toca
--    y nunca queda desfasada del texto. Calcularla en cada consulta costaba ~3 ms por documento (40 s para los 12.000).
alter table public.lectura_doc add column if not exists busca tsvector generated always as (to_tsvector('spanish'::regconfig, coalesce(texto, ''))) stored;
create index if not exists lectura_doc_busca on public.lectura_doc using gin (busca);
grant select (busca) on public.lectura_doc to authenticated;  -- la política «leer» ya lo limita al equipo

-- 2. Cómo se entiende lo que escriben. Varias palabras son una frase («equipo electrónico» junto y en ese orden: 42 clientes; sueltas en
--    cualquier parte del documento: 105). Si la frase no aparece en ningún documento, se buscan las palabras sueltas. Con comillas, un guion
--    o «or» manda quien escribe, como en un buscador: "frase exacta", -palabra para excluir, a or b.
create or replace function public.consulta_documentos(q text) returns tsquery language sql stable set search_path = public as $$
  select case when q ~* '"|(^|\s)-\S|\sor\s' then websearch_to_tsquery('spanish'::regconfig, q)
    when exists (select 1 from public.lectura_doc l where l.busca @@ phraseto_tsquery('spanish'::regconfig, q)) then phraseto_tsquery('spanish'::regconfig, q)
    else plainto_tsquery('spanish'::regconfig, q) end
$$;

-- 3. En qué documentos aparece algo, del más reciente al más antiguo. Con de_persona, solo los de ese cliente.
create or replace function public.buscar_en_documentos(q text, de_persona uuid default null, tope int default 10)
returns table (cliente text, persona_id uuid, documento text, tipo text, anio int, mes int, numero text, marca text, fragmento text, total bigint)
language sql stable set search_path = public as $$
  with c as (select public.consulta_documentos(q) tq),
  hallados as (
    select d.id, d.persona_id, d.nombre, d.tipo, d.anio, d.mes, l.ruta, count(*) over () total
    from c cross join public.lectura_doc l join public.documento_cliente d on d.ruta = l.ruta
    where l.busca @@ c.tq and not d.falta and (de_persona is null or d.persona_id = de_persona)
    order by d.anio desc nulls last, d.mes desc nulls last, d.id desc
    limit least(greatest(coalesce(tope, 10), 1), 30))
  select p.nombre, h.persona_id, h.nombre, h.tipo, h.anio, h.mes, l.datos ->> 'numero', '[[doc:' || h.id || ']]',  -- el número solo de las filas que se devuelven: leer `datos` de miles de hallados era lo lento
    ts_headline('spanish'::regconfig, l.texto, c.tq, 'MaxFragments=2, MaxWords=28, MinWords=10, StartSel=«, StopSel=», FragmentDelimiter=" … "'), h.total
  from hallados h join public.lectura_doc l on l.ruta = h.ruta left join public.persona p on p.id = h.persona_id cross join c
  order by h.anio desc nulls last, h.mes desc nulls last, h.id desc
$$;

-- 4. Qué clientes lo tienen en sus pólizas: una fila por cliente, con cuántos documentos lo mencionan y el más reciente.
--    Solo cuentan los documentos que sí son la póliza (una oferta de renovación o una cotización no lo es) y los de los últimos
--    `meses` (15: la vigencia de hoy y un margen), para que una vigencia vieja no cuente como «tiene».
create or replace function public.clientes_con(q text, meses int default 15, tope int default 15)
returns table (cliente text, persona_id uuid, documentos bigint, documento text, tipo text, anio int, mes int, numero text, marca text, fragmento text, clientes bigint)
language sql stable set search_path = public as $$
  with c as (select public.consulta_documentos(q) tq, (date_trunc('month', now()) - make_interval(months => least(greatest(coalesce(meses, 15), 1), 240)))::date desde),
  hallados as (
    select d.persona_id, d.id, d.nombre, d.tipo, d.anio, d.mes, l.ruta,
      row_number() over (partition by d.persona_id order by d.anio desc, d.mes desc nulls last, d.id desc) pos, count(*) over (partition by d.persona_id) documentos
    from c cross join public.lectura_doc l join public.documento_cliente d on d.ruta = l.ruta
    where l.busca @@ c.tq and not d.falta and d.persona_id is not null and d.anio is not null
      and d.tipo in ('Carátula', 'Certificado', 'Póliza', 'Endoso') and make_date(d.anio, coalesce(d.mes, 1), 1) >= c.desde),
  uno as (
    select h.*, count(*) over () clientes from hallados h where h.pos = 1
    order by h.anio desc, h.mes desc nulls last, h.documentos desc, h.id desc limit least(greatest(coalesce(tope, 15), 1), 40))
  select p.nombre, u.persona_id, u.documentos, u.nombre, u.tipo, u.anio, u.mes, l.datos ->> 'numero', '[[doc:' || u.id || ']]',
    ts_headline('spanish'::regconfig, l.texto, c.tq, 'MaxFragments=1, MaxWords=26, MinWords=10, StartSel=«, StopSel=»'), u.clientes
  from uno u join public.lectura_doc l on l.ruta = u.ruta join public.persona p on p.id = u.persona_id cross join c
  order by u.anio desc, u.mes desc nulls last, u.documentos desc, u.id desc
$$;

revoke execute on function public.consulta_documentos(text), public.buscar_en_documentos(text, uuid, int), public.clientes_con(text, int, int) from public, anon;
grant execute on function public.consulta_documentos(text), public.buscar_en_documentos(text, uuid, int), public.clientes_con(text, int, int) to authenticated, service_role;
