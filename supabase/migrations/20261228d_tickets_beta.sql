-- Tickets (PRUEBA beta). Pedido de Felipe, 2026-12-28: "Construye la fase 1, pero vamos poniéndolo como una prueba… No hagamos ninguna decisión todavía".
-- Todo es aditivo y tiene interruptor: parametro.tickets_beta = 0 apaga la prueba (no se crean tickets y el CRM no los muestra); tickets_equipo = 1 los muestra a todo el equipo (si no, solo gerencia).
--
-- Qué es un ticket: una solicitud con número. Agrupa las tareas sucesivas de un mismo hilo de correo (el agente crea una tarea nueva cada vez que
-- el cliente vuelve a escribir) o una solicitud creada a mano en el CRM. Solo los correos que llegan a un buzón general (config_interna.ticket_buzones,
-- hoy info@veraseguros.com) generan ticket; los buzones personales no. Nada de esto le escribe al cliente.
-- El estado NO se guarda: se calcula del hilo y de las tareas (nadie mueve estados a mano). Ver tickets_tablero().

create sequence if not exists public.ticket_numero_seq start with 100001;

create table if not exists public.ticket (
  numero bigint primary key default nextval('public.ticket_numero_seq'),
  hilo text not null unique,                       -- md5 del hilo de correo (el mismo de tarea.clave 'correo:<md5>:<fecha>') o 'crm:<id de la tarea>'
  canal text not null default 'correo' check (canal in ('correo', 'portal', 'crm')),
  tipo text not null check (tipo in ('expedicion', 'modificacion', 'cancelacion', 'renovacion', 'siniestro', 'pago', 'documento', 'queja', 'asesoria', 'aseguradora')),
  asunto text,
  solicitante text,
  solicitante_nombre text,
  area text,
  persona_id uuid references public.persona (id) on delete set null,
  abierto timestamptz not null default now(),      -- cuándo se pidió (el primer correo que llegó al buzón general)
  anulado timestamptz,                             -- "no era una solicitud": sale del tablero sin borrarse
  anulado_por uuid references public.empleado (id),
  creado timestamptz not null default now()
);
comment on table public.ticket is 'Tickets (prueba beta, 2026-12-28): solicitudes con número. El estado se calcula en tickets_tablero(); no se guarda.';
alter sequence public.ticket_numero_seq owned by public.ticket.numero;
alter table public.ticket enable row level security;

alter table public.tarea add column if not exists ticket bigint references public.ticket (numero) on delete set null;
create index if not exists tarea_ticket_idx on public.tarea (ticket) where ticket is not null;
create index if not exists ticket_persona_idx on public.ticket (persona_id) where persona_id is not null;
create index if not exists ticket_anulado_por_idx on public.ticket (anulado_por) where anulado_por is not null;
create index if not exists agente_correo_hilo_idx on public.agente_correo (md5(coalesce('sin:' || siniestro, base)));

insert into public.parametro (clave, valor, unidad, nombre, descripcion, minimo, maximo, area) values
  ('tickets_beta', 1, 'interruptor', 'Tickets (prueba): crear tickets', '1 crea un ticket con número por cada solicitud que llega a info@ y los muestra a gerencia. 0 apaga la prueba: no se crean ni se muestran.', 0, 1, 'Tickets (prueba)'),
  ('tickets_equipo', 0, 'interruptor', 'Tickets (prueba): mostrarlos a todo el equipo', '0 solo gerencia ve los tickets. 1 los ve todo el equipo.', 0, 1, 'Tickets (prueba)'),
  ('ticket_cierre_dias', 3, 'días', 'Tickets: días para darlo por resuelto', 'Después de responder, si nadie contesta en estos días el ticket queda resuelto. Si contestan, se reabre solo.', 1, 15, 'Tickets (prueba)')
on conflict do nothing;
insert into public.config_interna (k, v) values ('ticket_buzones', 'info@veraseguros.com') on conflict do nothing;

-- Quién ve los tickets mientras dure la prueba.
create or replace function public.tickets_visibles() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select valor from public.parametro where clave = 'tickets_beta'), 0) >= 1
    and case when coalesce((select valor from public.parametro where clave = 'tickets_equipo'), 0) >= 1 then coalesce((select public.es_empleado()), false)
             else coalesce((select public.es_gerente()), false) end
$$;
drop policy if exists leer on public.ticket;
create policy leer on public.ticket for select to authenticated using ((select public.tickets_visibles()));

-- Tipo de solicitud: sale de la clase que ya puso el agente y, si no alcanza, de palabras del asunto y del resumen.
create or replace function public.ticket_tipo(p_tipo text, p_texto text) returns text
language sql immutable set search_path = '' as $$
  select case
    when p_tipo = 'oferta' then 'expedicion'
    when p_tipo = 'retiro' then 'cancelacion'
    when p_tipo = 'siniestro' then 'siniestro'
    when p_tipo = 'cobro' then 'pago'
    when p_tipo = 'renovacion' then 'renovacion'
    when t ~ '\m(queja|inconformidad|reclamo formal|derecho de petici[oó]n)' then 'queja'
    when t ~ '\m(cancelar|cancelaci[oó]n|revocar|revocaci[oó]n|retiro de|retirar)' then 'cancelacion'
    when t ~ '\m(siniestro|reclamaci[oó]n|indemnizaci[oó]n)' then 'siniestro'
    when t ~ '\m(modificar|modificaci[oó]n|endoso|inclusi[oó]n|exclusi[oó]n|incluir|excluir|cambio de|cambiar (la|el|los|las)|actualizar|actualizaci[oó]n de datos)' then 'modificacion'
    when t ~ '\m(certificado|certificaci[oó]n|car[aá]tula|copia de (la|mi|su) p[oó]liza|paz y salvo|constancia|carn[eé])' then 'documento'
    when t ~ '\m(renovaci[oó]n|renovar)' then 'renovacion'
    when t ~ '\m(pago|pagar|cuota|financiaci[oó]n|d[eé]bito|mora|cartera|recibo de pago)' then 'pago'
    when t ~ '\m(expedir|expedici[oó]n|emitir|emisi[oó]n)' then 'expedicion'
    when p_tipo = 'compania' then 'aseguradora'
    else 'asesoria' end
  from (select lower(coalesce(p_texto, '')) t) x
$$;

-- Asunto limpio: sin "RE:", "RV:" ni el encabezado "ELIGIÓ OFERTA…:" de los avisos del cotizador (la misma limpieza de agente_plan).
create or replace function public.ticket_asunto(p text) returns text
language sql immutable set search_path = '' as $$
  select btrim(regexp_replace(regexp_replace(coalesce(p, ''), '^\s*((re|rv|fw|fwd)\s*:\s*|\[[^\]]{1,20}\]\s*)+|^.*ELIGI[ÓO] OFERTA[^:]*:\s*', '', 'i'), '\s+', ' ', 'g'))
$$;

-- El ticket de un hilo de correo: lo devuelve o lo crea si el hilo llegó a un buzón general. null = ese hilo no es ticket.
create or replace function public.ticket_de_hilo(p_hilo text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare n bigint; c public.agente_correo; buz text[];
begin
  select numero into n from public.ticket where hilo = p_hilo;
  if n is not null then return n; end if;
  if coalesce((select valor from public.parametro where clave = 'tickets_beta'), 0) < 1 then return null; end if;
  buz := string_to_array(replace(lower(coalesce((select v from public.config_interna where k = 'ticket_buzones'), 'info@veraseguros.com')), ' ', ''), ',');
  -- Mismas exclusiones del agente (agente_plan): ruido, copias informativas y remitentes desconocidos del buzón general, que casi siempre son publicidad.
  select x.* into c from public.agente_correo x
  where md5(coalesce('sin:' || x.siniestro, x.base)) = p_hilo and x.vinculado and x.tipo not in ('ruido', 'enviado', 'informativo') and x.para && buz
    and not (x.tipo = 'cliente' and x.persona_id is null)
  order by x.recibido limit 1;
  if not found then return null; end if;
  insert into public.ticket (hilo, canal, tipo, asunto, solicitante, solicitante_nombre, area, persona_id, abierto)
  values (p_hilo, 'correo',
    public.ticket_tipo(c.tipo, concat_ws(' ', c.asunto, c.ia ->> 'titulo', c.ia ->> 'resumen', case when c.ia is null then c.vista end)),
    left(coalesce(c.ia ->> 'titulo', public.ticket_asunto(c.asunto)), 200), c.de, c.de_nombre, nullif(c.ia ->> 'area', 'ninguna'),
    coalesce(c.persona_id, (select y.persona_id from public.agente_correo y where md5(coalesce('sin:' || y.siniestro, y.base)) = p_hilo and y.persona_id is not null order by y.recibido limit 1)),
    c.recibido)
  on conflict (hilo) do nothing returning numero into n;
  if n is null then select numero into n from public.ticket where hilo = p_hilo; end if;
  return n;
end $$;

-- Cada tarea que nace de un correo queda enlazada al ticket de su hilo (si lo hay). La prueba nunca debe impedir crear una tarea.
create or replace function public.tarea_ticket() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.ticket is null and new.clave like 'correo:%' then
    begin new.ticket := public.ticket_de_hilo(split_part(new.clave, ':', 2));
    exception when others then raise warning 'tarea_ticket: %', sqlerrm; end;
  end if;
  return new;
end $$;
drop trigger if exists tarea_ticket on public.tarea;
create trigger tarea_ticket before insert on public.tarea for each row execute function public.tarea_ticket();

-- Tras cada lectura del correo: crea los tickets de los hilos que llegaron a un buzón general (aunque no hayan generado tarea) y enlaza las tareas viejas.
create or replace function public.tickets_de_correo() returns int
language plpgsql security definer set search_path = '' as $$
declare n int := 0; r record; buz text[];
begin
  if coalesce((select valor from public.parametro where clave = 'tickets_beta'), 0) < 1 then return 0; end if;
  buz := string_to_array(replace(lower(coalesce((select v from public.config_interna where k = 'ticket_buzones'), 'info@veraseguros.com')), ' ', ''), ',');
  for r in select md5(coalesce('sin:' || c.siniestro, c.base)) hilo, min(c.recibido) desde from public.agente_correo c
    where c.vinculado and c.tipo not in ('ruido', 'enviado', 'informativo') and c.para && buz and c.recibido > now() - interval '30 days'
      and not exists (select 1 from public.ticket k where k.hilo = md5(coalesce('sin:' || c.siniestro, c.base)))
    group by 1 order by 2
  loop
    if public.ticket_de_hilo(r.hilo) is not null then n := n + 1; end if;
  end loop;
  update public.tarea t set ticket = k.numero from public.ticket k where t.ticket is null and t.clave like 'correo:%' and k.hilo = split_part(t.clave, ':', 2);
  return n;
exception when others then raise warning 'tickets_de_correo: %', sqlerrm; return 0; -- un fallo de la prueba no debe tumbar la lectura del correo
end $$;

-- El tablero. El estado se calcula aquí:
--   nuevo      llegó y nadie de Vera ha respondido
--   en_curso   hay tarea abierta y ya hubo respuesta, o la tarea está "En curso"
--   esperando  ya se respondió y se espera al cliente o a la aseguradora (o la tarea en curso dice a quién espera)
--   resuelto   no hay tarea abierta y pasaron ticket_cierre_dias sin que contesten (o se cerró sin correo). Si escriben de nuevo, vuelve a en_curso.
-- La respuesta cuenta por correo (alguien de Vera escribió en el hilo) o por WhatsApp (un asesor le escribió al celular del cliente después de la solicitud):
-- las expediciones del cotizador casi nunca se responden por correo. Un ticket sin tarea toma como dueño al responsable del correo.
drop function if exists public.tickets_tablero(int, bigint);
create function public.tickets_tablero(p_dias int default 30, p_numero bigint default null)
returns table (numero bigint, canal text, tipo text, estado text, espera text, asunto text, solicitante text, solicitante_nombre text, area text,
  persona_id uuid, cliente text, asignada_a uuid, abierto timestamptz, primera_respuesta timestamptz, respuesta_por text, ultimo_movimiento timestamptz, resuelto timestamptz,
  anulado timestamptz, tarea_id uuid, tarea_clave text, nota text, correos int, tareas int)
language sql stable security definer set search_path = '' as $$
  with k as (
    select t.* from public.ticket t
    where (select public.tickets_visibles())
      and case when p_numero is not null then t.numero = p_numero
               else t.abierto > now() - make_interval(days => p_dias) or exists (select 1 from public.tarea x where x.ticket = t.numero and x.cerrada_at is null) end),
  m as (
    select k.numero, count(c.mid)::int correos,
      min(c.recibido) filter (where c.de like '%@veraseguros.com' and c.tipo not in ('interno', 'oferta') and c.recibido > k.abierto) primera,
      max(c.recibido) filter (where c.de like '%@veraseguros.com' and c.tipo not in ('interno', 'oferta')) ult_vera,
      max(c.recibido) filter (where not (c.de like '%@veraseguros.com' and c.tipo not in ('interno', 'oferta'))) ult_entra,
      (array_agg(c.responsable_id order by c.recibido desc) filter (where c.responsable_id is not null))[1] responsable
    from k left join public.agente_correo c on k.canal = 'correo' and c.tipo <> 'ruido' and md5(coalesce('sin:' || c.siniestro, c.base)) = k.hilo
    group by k.numero),
  w as ( -- un asesor le escribió por WhatsApp al celular del cliente después de la solicitud
    select k.numero, min(x.creado) primera, max(x.creado) ultima
    from k join public.persona p on p.id = k.persona_id and length(p.telefono) = 10
      join public.wa_mensaje x on x.tel = p.telefono and x.de = 'asesor' and x.creado > k.abierto
    group by k.numero),
  ta as (
    select x.ticket numero, count(*)::int tareas, max(x.cerrada_at) ult_cierre, (array_agg(x.id order by (x.cerrada_at is null) desc, x.creado desc))[1] tarea_id
    from public.tarea x where x.ticket in (select numero from k) group by x.ticket),
  j as (
    select k.*, m.correos, least(m.primera, w.primera) primera, case when w.primera is not null and (m.primera is null or w.primera < m.primera) then 'whatsapp' when m.primera is not null then 'correo' end por,
      greatest(m.ult_vera, w.ultima) ult_vera, m.ult_entra, coalesce(ta.tareas, 0) tareas, ta.ult_cierre, a.id tarea_id, a.clave tarea_clave, coalesce(a.asignada_a, m.responsable) asignada_a,
      (a.id is not null and a.cerrada_at is null) pend, a.estado tarea_estado, a.espera tarea_espera, a.nota,
      coalesce((select valor::int from public.parametro where clave = 'ticket_cierre_dias'), 3) dias
    from k join m using (numero) left join w using (numero) left join ta using (numero) left join public.tarea a on a.id = ta.tarea_id),
  e as (
    select j.*, case
      when j.anulado is not null then 'anulado'
      when j.pend then case when j.tarea_estado = 'parcial' and j.tarea_espera in ('cliente', 'compania') then 'esperando'
                            when j.tarea_estado = 'parcial' or j.primera is not null then 'en_curso' else 'nuevo' end
      when j.ult_entra is not null and j.ult_entra > greatest(coalesce(j.ult_vera, '-infinity'), coalesce(j.ult_cierre, '-infinity')) and j.ult_entra > now() - interval '10 days'
        then case when j.primera is null then 'nuevo' else 'en_curso' end
      when j.ult_vera is not null and (j.ult_entra is null or j.ult_vera >= j.ult_entra) and j.ult_vera > now() - make_interval(days => j.dias) then 'esperando'
      else 'resuelto' end estado
    from j)
  select e.numero, e.canal, e.tipo, e.estado,
    case when e.estado = 'esperando' then case when e.pend then e.tarea_espera else 'respuesta' end end,
    e.asunto, e.solicitante, e.solicitante_nombre, e.area, e.persona_id, (select p.nombre from public.persona p where p.id = e.persona_id),
    e.asignada_a, e.abierto, e.primera, e.por, greatest(e.abierto, e.ult_vera, e.ult_entra, e.ult_cierre),
    case when e.estado = 'resuelto' then greatest(e.ult_cierre, e.ult_vera, e.abierto) end,
    e.anulado, e.tarea_id, e.tarea_clave, e.nota, e.correos, e.tareas
  from e order by e.abierto desc
$$;

-- Los correos del ticket. El texto solo lo ve gerencia o quien tenga (o haya tenido) una tarea de ese ticket.
create or replace function public.ticket_hilo(p_numero bigint)
returns table (recibido timestamptz, de text, de_nombre text, para text[], asunto text, texto text, propio boolean)
language sql stable security definer set search_path = '' as $$
  select c.recibido, c.de, c.de_nombre, c.para, c.asunto, coalesce(c.texto, c.vista), (c.de like '%@veraseguros.com' and c.tipo not in ('interno', 'oferta'))
  from public.ticket k join public.agente_correo c on md5(coalesce('sin:' || c.siniestro, c.base)) = k.hilo
  where k.numero = p_numero and k.canal = 'correo' and c.tipo <> 'ruido' and (select public.tickets_visibles())
    and ((select public.es_gerente()) or exists (select 1 from public.tarea x where x.ticket = k.numero and x.asignada_a = (select (public.mi_empleado()).id)))
  order by c.recibido
$$;

-- Ticket creado a mano en el CRM (llamada, WhatsApp, visita): nace con su tarea.
create or replace function public.ticket_crear(p_tipo text, p_titulo text, p_persona uuid default null, p_asignada uuid default null, p_vence date default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare n bigint; t uuid; yo uuid := (public.mi_empleado()).id; titulo text := left(btrim(coalesce(p_titulo, '')), 300);
begin
  if yo is null or not (select public.tickets_visibles()) then raise exception 'Sin acceso a los tickets'; end if;
  if titulo = '' then raise exception 'Falta qué pide el cliente'; end if;
  if p_asignada is not null and not exists (select 1 from public.empleado e where e.id = p_asignada and e.activo) then raise exception 'Responsable desconocido'; end if;
  insert into public.tarea (titulo, asignada_a, vence, persona_id) values (titulo, coalesce(p_asignada, yo), coalesce(p_vence, (now() at time zone 'America/Bogota')::date), p_persona) returning id into t;
  insert into public.ticket (hilo, canal, tipo, asunto, persona_id, solicitante_nombre)
  values ('crm:' || t, 'crm', p_tipo, titulo, p_persona, (select nombre from public.persona where id = p_persona)) returning numero into n;
  update public.tarea set ticket = n where id = t;
  return n;
end $$;

-- "No era una solicitud": el ticket sale del tablero (no se borra) y su tarea abierta se cierra. Con p_si = false se recupera el ticket.
create or replace function public.ticket_anular(p_numero bigint, p_si boolean default true) returns boolean
language plpgsql security definer set search_path = '' as $$
declare yo uuid := (public.mi_empleado()).id;
begin
  if yo is null or not (select public.tickets_visibles()) then raise exception 'Sin acceso a los tickets'; end if;
  update public.ticket set anulado = case when p_si then now() end, anulado_por = case when p_si then yo end where numero = p_numero;
  if not found then return false; end if;
  if p_si then update public.tarea set cerrada_at = now(), resultado = 'hecho' where ticket = p_numero and cerrada_at is null; end if; -- el resultado de una tarea solo admite los valores de su regla
  return true;
end $$;

revoke execute on function public.ticket_de_hilo(text), public.tickets_de_correo(), public.tarea_ticket() from public, anon, authenticated;
revoke execute on function public.tickets_visibles(), public.tickets_tablero(int, bigint), public.ticket_hilo(bigint), public.ticket_crear(text, text, uuid, uuid, date), public.ticket_anular(bigint, boolean) from public, anon;
grant execute on function public.tickets_visibles(), public.tickets_tablero(int, bigint), public.ticket_hilo(bigint), public.ticket_crear(text, text, uuid, uuid, date), public.ticket_anular(bigint, boolean) to authenticated, service_role;
grant execute on function public.ticket_de_hilo(text), public.tickets_de_correo() to service_role;

-- El agente llama a tickets_de_correo() al final de cada lectura. Se agrega esa línea a la función viva sin tocar el resto.
do $$ declare d text; ancla text := 'return jsonb_build_object(''siniestros'', s, ''estados'', e, ''tareas'', t, ''cerradas'', c);';
begin
  select pg_get_functiondef('public.agente_aplicar(date)'::regprocedure) into d;
  if position('tickets_de_correo' in d) = 0 then
    if (length(d) - length(replace(d, ancla, ''))) / length(ancla) <> 1 then raise exception 'agente_aplicar cambió: no se encontró el final esperado'; end if;
    execute replace(d, ancla, 'perform public.tickets_de_correo(); -- prueba de tickets (2026-12-28)' || chr(10) || '  ' || ancla);
  end if;
end $$;

-- Primera carga: los hilos que ya llegaron a info@ (el agente guarda correo desde el 13-dic-2026).
select public.tickets_de_correo();

-- Falla que estaba dormida y apareció probando los tickets: agente_aplicar cierra con resultado 'respondieron' la tarea "En curso" cuando llega correo nuevo
-- del mismo hilo (migración 20261223k), pero la regla de la tabla solo aceptaba vendido, sigue, perdido y hecho. La primera vez que pasara, la lectura del
-- correo habría fallado completa cada 15 minutos. No había pasado porque nadie había dejado todavía una tarea de correo "En curso".
alter table public.tarea drop constraint tarea_resultado_check;
alter table public.tarea add constraint tarea_resultado_check check (resultado = any (array['vendido', 'sigue', 'perdido', 'hecho', 'respondieron']));

-- (Aplicado en tres migraciones el 2026-12-28: tickets_beta, tickets_beta_respuesta_whatsapp y tickets_beta_ajustes. Este archivo trae la versión final.)
-- Probado con permisos simulados y todo deshecho al final: un asesor no ve ni crea nada con tickets_equipo = 0; con 1 ve el tablero pero el texto de los correos
-- solo de sus tickets; gerencia crea, deja en espera, cierra, anula y recupera; una tarea nueva de un hilo hereda el número; con tickets_beta = 0 no se crea nada.
