-- Gran lectura (Felipe, 2026-12-23): el texto de los documentos de póliza de OneDrive y lo que Claude lee de cada uno. El PDF se queda en OneDrive. Solo la función lectura escribe.
create table public.lectura_doc (
  ruta text primary key, clave text generated always as (md5(ruta)) stored unique, hash text, tipo text, periodo text, tamano bigint, modificado timestamptz, texto text,
  estado text not null default 'texto' check (estado in ('texto', 'imagen', 'clave', 'enviado', 'leido', 'error')),
  lote text, modelo text, datos jsonb, entra integer, sale integer, error text, creado timestamptz not null default now(), leido timestamptz);
create index on public.lectura_doc (estado, periodo);
create index on public.lectura_doc (lote);
create index on public.lectura_doc (hash);
create table public.lectura_lote (id text primary key, modelo text not null, docs integer not null, estimado numeric not null, usd numeric,
  estado text not null default 'en_proceso' check (estado in ('en_proceso', 'terminado')), cuenta jsonb, creado timestamptz not null default now(), terminado timestamptz);
alter table public.lectura_doc enable row level security;
alter table public.lectura_lote enable row level security;
revoke all on public.lectura_doc, public.lectura_lote from anon, authenticated;
grant select on public.lectura_lote to authenticated;
create policy leer on public.lectura_lote for select to authenticated using ((select public.es_gerente()));
-- Tope de gasto de la gran lectura, en USD. La función no envía un lote que lo pase.
insert into public.config_interna (k, v) values ('lectura_tope', '50') on conflict do nothing;

-- Lo que manda el Mac. Un documento ya enviado o leído solo se reinicia si el archivo cambió.
create function public.lectura_cargar(filas jsonb) returns integer language plpgsql security definer set search_path to '' as $$
declare n int;
begin
  insert into public.lectura_doc as d (ruta, hash, tipo, periodo, tamano, modificado, texto, estado, error)
    select x.ruta, x.hash, x.tipo, x.periodo, x.tamano, x.modificado, x.texto,
      case when x.error = 'clave' then 'clave' when x.error is not null then 'error' when length(coalesce(x.texto, '')) >= 200 then 'texto' else 'imagen' end, x.error
    from jsonb_to_recordset(filas) as x(ruta text, hash text, tipo text, periodo text, tamano bigint, modificado timestamptz, texto text, error text) where x.ruta is not null
  on conflict (ruta) do update set hash = excluded.hash, tipo = excluded.tipo, periodo = excluded.periodo, tamano = excluded.tamano, modificado = excluded.modificado, texto = excluded.texto,
      estado = excluded.estado, error = excluded.error, datos = null, lote = null, modelo = null
    where d.hash is distinct from excluded.hash or d.estado in ('clave', 'error', 'imagen');
  get diagnostics n = row_count; return n;
end $$;

-- Aparta los documentos de un lote en el mismo paso (así dos envíos no toman los mismos). El mismo PDF guardado en dos carpetas se envía una sola vez.
create function public.lectura_tomar(p_n integer, p_desde text, p_hasta text, p_marca text, p_modelo text) returns table (clave text, ruta text, texto text) language sql security definer set search_path to '' as $$
  with c as (select distinct on (coalesce(d.hash, d.ruta)) d.ruta from public.lectura_doc d
      where d.estado = 'texto' and d.periodo between p_desde and p_hasta
        and not exists (select 1 from public.lectura_doc o where o.hash = d.hash and o.ruta <> d.ruta and o.estado in ('enviado', 'leido'))
      order by coalesce(d.hash, d.ruta), d.ruta),
    t as (select c.ruta from c order by c.ruta limit p_n)
  update public.lectura_doc d set estado = 'enviado', lote = p_marca, modelo = p_modelo from t where d.ruta = t.ruta returning d.clave, d.ruta, d.texto $$;

create function public.lectura_guardar(filas jsonb) returns integer language plpgsql security definer set search_path to '' as $$
declare n int;
begin
  update public.lectura_doc d set datos = x.datos, entra = x.entra, sale = x.sale, error = x.error, estado = case when x.error is null then 'leido' else 'error' end, leido = now()
    from jsonb_to_recordset(filas) as x(clave text, datos jsonb, entra int, sale int, error text) where d.clave = x.clave and d.estado = 'enviado';
  get diagnostics n = row_count; return n;
end $$;

create function public.lectura_cerrar(p_lote text, p_usd numeric, p_cuenta jsonb) returns integer language plpgsql security definer set search_path to '' as $$
declare n int;
begin
  update public.lectura_lote l set estado = 'terminado', usd = p_usd, cuenta = p_cuenta, terminado = now() where l.id = p_lote;
  update public.lectura_doc d set datos = s.datos, modelo = s.modelo, lote = s.lote, estado = 'leido', leido = now() from public.lectura_doc s
    where s.lote = p_lote and s.estado = 'leido' and d.hash = s.hash and d.ruta <> s.ruta and d.estado = 'texto';
  get diagnostics n = row_count; return n;
end $$;
revoke execute on function public.lectura_cargar(jsonb), public.lectura_tomar(integer, text, text, text, text), public.lectura_guardar(jsonb), public.lectura_cerrar(text, numeric, jsonb) from public, anon, authenticated;
