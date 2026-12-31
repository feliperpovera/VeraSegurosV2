-- Tablero de tiempos de atención (plan de atención 2027, en prueba). Mide cada ticket contra una meta por tipo de solicitud,
-- en horas del horario del equipo (horas_habiles: lunes a viernes, 7:30 a. m. a 4:30 p. m.; 9 horas = 1 día hábil; no descuenta festivos).
-- Las metas son la propuesta del plan y las decide gerencia: se cambian en Automatizaciones, Reglas, sin programar.
-- Los tipos sin meta en el plan (renovación, pagos, queja, asesoría, aseguradora) se muestran sin meta: no se inventa una.
-- ponytail: el tiempo de solución incluye lo que se esperó al cliente o a la aseguradora; para separarlo hay que guardar el historial de «espera» de la tarea.
insert into public.parametro (clave, valor, unidad, nombre, descripcion, minimo, maximo, area) values
  ('meta_respuesta_siniestro', 2, 'horas hábiles', 'Siniestros: primera respuesta', 'Tiempo máximo para que una persona le responda al cliente que avisó un siniestro.', 0.5, 90, 'Metas de atención (prueba)'),
  ('meta_solucion_siniestro', 9, 'horas hábiles', 'Siniestros: radicado', 'Tiempo máximo para dejar el siniestro radicado. 9 horas son un día hábil.', 1, 900, 'Metas de atención (prueba)'),
  ('meta_respuesta_cotizacion', 2, 'horas hábiles', 'Cotización y expedición: primera respuesta', 'Salud, vida y demás solicitudes de expedición.', 0.5, 90, 'Metas de atención (prueba)'),
  ('meta_solucion_cotizacion', 9, 'horas hábiles', 'Cotización y expedición: cotización presentada', '9 horas son un día hábil.', 1, 900, 'Metas de atención (prueba)'),
  ('meta_respuesta_empresarial', 4, 'horas hábiles', 'Empresarial: primera respuesta', 'Cotizaciones empresariales.', 0.5, 90, 'Metas de atención (prueba)'),
  ('meta_solucion_empresarial', 27, 'horas hábiles', 'Empresarial: propuesta presentada', '27 horas son tres días hábiles.', 1, 900, 'Metas de atención (prueba)'),
  ('meta_respuesta_modificacion', 4, 'horas hábiles', 'Modificaciones: primera respuesta', 'Cambios en una póliza.', 0.5, 90, 'Metas de atención (prueba)'),
  ('meta_solucion_modificacion', 18, 'horas hábiles', 'Modificaciones: resuelta', '18 horas son dos días hábiles.', 1, 900, 'Metas de atención (prueba)'),
  ('meta_respuesta_cancelacion', 2, 'horas hábiles', 'Cancelaciones: primera respuesta', 'Con llamada al cliente.', 0.5, 90, 'Metas de atención (prueba)'),
  ('meta_solucion_cancelacion', 18, 'horas hábiles', 'Cancelaciones: resuelta', '18 horas son dos días hábiles.', 1, 900, 'Metas de atención (prueba)'),
  ('meta_respuesta_documento', 2, 'horas hábiles', 'Documentos: primera respuesta', 'Certificados, carátulas y constancias.', 0.5, 90, 'Metas de atención (prueba)'),
  ('meta_solucion_documento', 9, 'horas hábiles', 'Documentos: enviado', 'El mismo día: 9 horas son un día hábil.', 1, 900, 'Metas de atención (prueba)')
on conflict (clave) do nothing;

-- Los tickets del tablero (los mismos que ve cada quien en tickets_tablero) con su grupo, sus horas hábiles y su meta.
-- h_respuesta: hasta la primera respuesta o, si no la hay y sigue abierto, hasta ahora. h_solucion: hasta que se resolvió o hasta ahora.
create or replace function public.tickets_tiempos(p_dias int default 30) returns jsonb language sql stable security definer set search_path to '' as $$
  select coalesce(jsonb_agg(to_jsonb(x) order by x.abierto desc), '[]'::jsonb) from (
    select t.*, g.grupo, coalesce(public.es_prueba(t.persona_id), false) prueba,
      case when t.primera_respuesta is not null then round(public.horas_habiles(t.abierto, t.primera_respuesta), 2)
           when t.estado not in ('resuelto', 'anulado') then round(public.horas_habiles(t.abierto, now()), 2) end h_respuesta,
      case when t.estado <> 'anulado' then round(public.horas_habiles(t.abierto, coalesce(t.resuelto, now())), 2) end h_solucion,
      (select p.valor from public.parametro p where p.clave = 'meta_respuesta_' || g.grupo) meta_respuesta,
      (select p.valor from public.parametro p where p.clave = 'meta_solucion_' || g.grupo) meta_solucion
    from public.tickets_tablero(p_dias) t
      cross join lateral (select case when t.tipo = 'siniestro' then 'siniestro' when t.tipo = 'expedicion' and t.area = 'Empresarial' then 'empresarial' when t.tipo = 'expedicion' then 'cotizacion'
                                      when t.tipo in ('modificacion', 'cancelacion', 'documento') then t.tipo else 'otros' end grupo) g) x
$$;
revoke execute on function public.tickets_tiempos(int) from public, anon;
grant execute on function public.tickets_tiempos(int) to authenticated, service_role;
