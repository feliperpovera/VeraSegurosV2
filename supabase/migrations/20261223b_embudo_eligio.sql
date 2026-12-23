-- Paso "Eligió seguro" del embudo: tocó «Quiero esta», escribió «quiero expedir» o empezó la expedición en la página.
alter table public.embudo_caso add column if not exists eligio_en timestamptz;
do $do$
declare f text := pg_get_functiondef('public.embudo_calcular'::regproc);
  a text := 'cotizado_en, interes_en, expide_en, ganado_en, perdido_en, ultima, estado, motivo, precio, cotizacion_id)';
  b text := 'x.cotizado, x.interes, x.expide, x.ganado, x.perdido, x.ultima,';
begin
  if f like '%eligio_en%' then return; end if;
  if array_length(string_to_array(f, a), 1) <> 2 or array_length(string_to_array(f, b), 1) <> 2 then raise exception 'embudo_calcular cambió: revisar a mano'; end if;
  f := replace(f, a, 'cotizado_en, interes_en, eligio_en, expide_en, ganado_en, perdido_en, ultima, estado, motivo, precio, cotizacion_id)');
  f := replace(f, b, 'x.cotizado, x.interes, least(x.eligio, x.expedir, x.expide), x.expide, x.ganado, x.perdido, x.ultima,');
  execute f;
end $do$;
select public.embudo_calcular();
