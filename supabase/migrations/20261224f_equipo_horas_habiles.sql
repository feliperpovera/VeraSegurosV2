-- Equipo y tiempos, segunda versión (Felipe, 2026-12-23): la respuesta se mide en horas del horario del equipo (lunes a viernes, 7:30 a. m. a 4:30 p. m.),
-- no en horas corridas, y "esperando" cuenta solo correos de clientes sin respuesta hace más de 4 horas hábiles.
-- El código de equipo_tiempos() quedó aplicado en la base con la migración equipo_tiempos_horas_habiles; aquí queda la función de horas con su autocomprobación.
create or replace function public.horas_habiles(a timestamptz, b timestamptz) returns numeric language sql stable set search_path to '' as $$
  -- ponytail: no descuenta festivos; un correo que llega en festivo cuenta hasta 9 horas de más. Si llega a importar, restarlos aquí.
  select coalesce(sum(extract(epoch from (least(b, x.f) - greatest(a, x.i))) / 3600) filter (where least(b, x.f) > greatest(a, x.i)), 0)::numeric
  from (select (d::date + time '07:30') at time zone 'America/Bogota' i, (d::date + time '16:30') at time zone 'America/Bogota' f
        from generate_series((a at time zone 'America/Bogota')::date::timestamp, (b at time zone 'America/Bogota')::date::timestamp, interval '1 day') d
        where extract(isodow from d) < 6) x $$;
revoke execute on function public.horas_habiles(timestamptz, timestamptz) from public, anon;
grant execute on function public.horas_habiles(timestamptz, timestamptz) to authenticated;
do $$ begin
  assert public.horas_habiles('2026-12-22 17:00-05', '2026-12-23 08:00-05') = 0.5, 'noche';
  assert public.horas_habiles('2026-12-18 16:00-05', '2026-12-21 08:00-05') = 1, 'fin de semana';
  assert public.horas_habiles('2026-12-21 06:00-05', '2026-12-21 20:00-05') = 9, 'día completo';
  assert public.horas_habiles('2026-12-21 10:00-05', '2026-12-21 10:30-05') = 0.5, 'mismo día';
end $$;
