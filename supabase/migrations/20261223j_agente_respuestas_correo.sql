-- El redactor recibe también el correo del cliente que hay en el CRM, para cuando el pendiente lo reenvió alguien de Vera.
drop function public.agente_por_redactar(integer);
create function public.agente_por_redactar(n integer) returns table (clave text, mid text, de text, de_nombre text, para text[], asunto text, texto text, titulo text, cliente text, cliente_correo text, poliza text, responsable text)
language sql stable security definer set search_path to '' as $$
  select p.clave, c.mid, c.de, c.de_nombre, c.para, c.asunto, c.texto, p.titulo, r.nombre, nullif(lower(trim(r.email)), ''),
    q.aseguradora || ' ' || q.ramo || ' N.º ' || q.numero || ', ' || q.estado || coalesce(', vence ' || to_char(q.vigencia_hasta, 'DD/MM/YYYY'), ''), e.nombre
  from public.agente_plan() p join public.agente_correo c on c.mid = p.correo join public.empleado e on e.id = p.asignada_a
    left join public.persona r on r.id = p.persona_id left join public.poliza q on q.id = c.poliza_id
  where p.tarea_id is not null and c.tipo <> 'oferta' and c.texto is not null and not exists (select 1 from public.agente_respuesta a where a.clave = p.clave)
  order by p.puntos desc limit n $$;
revoke execute on function public.agente_por_redactar(integer) from public, anon, authenticated;
