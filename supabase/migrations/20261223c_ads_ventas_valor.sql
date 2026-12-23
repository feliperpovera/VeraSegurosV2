-- Valor de la póliza en Google Ads = comisión estimada (12,94 % promedio de Autos), misma escala que cotización ($17.000) y eligió seguro ($29.000).
do $do$
declare f text := pg_get_functiondef('public.ads_ventas'::regproc);
begin
  if f like '%0.1294%' then return; end if;
  if array_length(string_to_array(f, 'po.prima_neta, po.id'), 1) <> 2 then raise exception 'ads_ventas cambió: revisar a mano'; end if;
  execute replace(f, 'po.prima_neta, po.id', 'round(po.prima_neta * 0.1294), po.id');
end $do$;
