-- Gran lectura: dos envíos a la vez tomaban los mismos documentos (pasó el 2026-12-23; el lote repetido se canceló sin costo). Ahora los envíos van de uno en uno y un lote solo escribe sobre sus documentos.
create or replace function public.lectura_tomar(p_n integer, p_desde text, p_hasta text, p_marca text, p_modelo text) returns table (clave text, ruta text, texto text) language plpgsql security definer set search_path to '' as $$
#variable_conflict use_column
begin
  perform pg_advisory_xact_lock(7231223);
  return query
    with c as (select distinct on (coalesce(d.hash, d.ruta)) d.ruta from public.lectura_doc d
        where d.estado = 'texto' and d.periodo between p_desde and p_hasta
          and not exists (select 1 from public.lectura_doc o where o.hash = d.hash and o.ruta <> d.ruta and o.estado in ('enviado', 'leido'))
        order by coalesce(d.hash, d.ruta), d.ruta),
      t as (select c.ruta from c order by c.ruta limit p_n)
    update public.lectura_doc d set estado = 'enviado', lote = p_marca, modelo = p_modelo from t where d.ruta = t.ruta and d.estado = 'texto' returning d.clave, d.ruta, d.texto;
end $$;

drop function public.lectura_guardar(jsonb);
create function public.lectura_guardar(p_lote text, filas jsonb) returns integer language plpgsql security definer set search_path to '' as $$
declare n int;
begin
  update public.lectura_doc d set datos = x.datos, entra = x.entra, sale = x.sale, error = x.error, estado = case when x.error is null then 'leido' else 'error' end, leido = now()
    from jsonb_to_recordset(filas) as x(clave text, datos jsonb, entra int, sale int, error text) where d.clave = x.clave and d.estado = 'enviado' and d.lote = p_lote;
  get diagnostics n = row_count; return n;
end $$;
revoke execute on function public.lectura_tomar(integer, text, text, text, text), public.lectura_guardar(text, jsonb) from public, anon, authenticated;
