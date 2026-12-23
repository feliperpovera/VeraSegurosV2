-- Respuestas escritas por el agente para aprobar en Tareas (Felipe, 2026-12-23). Solo la función agente escribe; se guarda lo propuesto y lo enviado para medir cuánto se corrige.
create table public.agente_respuesta (
  clave text primary key, mid text not null references public.agente_correo (mid) on delete cascade,
  para text not null, asunto text not null, cuerpo text not null default '', falta text,
  estado text not null default 'lista' check (estado in ('lista', 'enviando', 'enviada', 'borrador', 'descartada', 'sin_correo')),
  final text, para_final text, por uuid references public.empleado (id), cuando timestamptz, error text, creado timestamptz not null default now());
create index on public.agente_respuesta (mid);
alter table public.agente_respuesta enable row level security;
revoke all on public.agente_respuesta from anon, authenticated;
grant select on public.agente_respuesta to authenticated;
create policy leer on public.agente_respuesta for select to authenticated using ((select public.es_gerente()) or exists (select 1 from public.tarea t where t.clave = agente_respuesta.clave and t.asignada_a = (select (public.mi_empleado()).id)));

insert into public.parametro (clave, valor, unidad, nombre, descripcion, minimo, maximo, area) values
  ('agente_respuestas', 1, (select unidad from public.parametro where clave = 'agente_envio'), 'Agente: escribir respuestas', '1 deja escrita la respuesta de cada correo para aprobarla en Tareas. 0 lo apaga.', 0, 1, 'Agente diario');

create function public.agente_por_redactar(n integer) returns table (clave text, mid text, de text, de_nombre text, para text[], asunto text, texto text, titulo text, cliente text, poliza text, responsable text)
language sql stable security definer set search_path to '' as $$
  select p.clave, c.mid, c.de, c.de_nombre, c.para, c.asunto, c.texto, p.titulo, r.nombre,
    q.aseguradora || ' ' || q.ramo || ' N.º ' || q.numero || ', ' || q.estado || coalesce(', vence ' || to_char(q.vigencia_hasta, 'DD/MM/YYYY'), ''), e.nombre
  from public.agente_plan() p join public.agente_correo c on c.mid = p.correo join public.empleado e on e.id = p.asignada_a
    left join public.persona r on r.id = p.persona_id left join public.poliza q on q.id = c.poliza_id
  where p.tarea_id is not null and c.tipo <> 'oferta' and c.texto is not null and not exists (select 1 from public.agente_respuesta a where a.clave = p.clave)
  order by p.puntos desc limit n $$;
revoke execute on function public.agente_por_redactar(integer) from public, anon, authenticated;
