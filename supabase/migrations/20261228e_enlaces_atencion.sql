-- Enlaces de atención (prueba, semana 1 del plan de atención 2027).
-- Un empleado crea desde el CRM un enlace para un cliente; el cliente abre veraseguros.com/atencion/#<token>, cuenta su siniestro
-- y sube fotos. Al enviarlo nace el siniestro (estado reportado, con la fecha del hecho), su ticket y la tarea de quien lleva siniestros.
-- El mismo enlace muestra después en qué va el caso. Nada le escribe al cliente: el enlace lo manda una persona del equipo.
-- La página habla con la función "atencion", que entra con service_role a las funciones atencion_* de aquí. El token es la llave.

-- 1. Quién puede crear enlaces: gerencia mientras es prueba; todo el equipo cuando se encienda el interruptor.
insert into public.parametro (clave, valor, unidad, nombre, descripcion, minimo, maximo, area) values
  ('enlaces_equipo', 0, 'interruptor', 'Enlaces de atención (prueba): todo el equipo', '0 solo gerencia puede enviar el enlace de siniestro a un cliente. 1 lo puede enviar todo el equipo.', 0, 1, 'Tickets (prueba)')
on conflict (clave) do nothing;

create or replace function public.enlaces_visibles() returns boolean language sql stable security definer set search_path to '' as $$
  select case when coalesce((select valor from public.parametro where clave = 'enlaces_equipo'), 0) >= 1 then coalesce((select public.es_empleado()), false)
              else coalesce((select public.es_gerente()), false) end
$$;
revoke execute on function public.enlaces_visibles() from public, anon;
grant execute on function public.enlaces_visibles() to authenticated;

-- 2. Identidad de prueba (cédula 1000000000, pruebas@veraseguros.com): sus casos no le llegan a quien lleva siniestros.
insert into public.persona (nombre, cedula, tipo_doc, email, origen, notas, no_contactar)
values ('Cliente de Prueba Vera', '1000000000', 'CC', 'pruebas@veraseguros.com', 'prueba', 'Identidad de prueba del sistema. No es un cliente real: sirve para probar enlaces y formularios sin tocar clientes.', true)
on conflict (cedula) do nothing;

create or replace function public.es_prueba(p_persona uuid) returns boolean language sql stable set search_path to '' as $$
  select exists (select 1 from public.persona where id = p_persona and cedula = '1000000000')
$$;
revoke execute on function public.es_prueba(uuid) from public, anon;
grant execute on function public.es_prueba(uuid) to authenticated, service_role;

-- 3. El enlace
create table public.enlace (
  id uuid primary key default gen_random_uuid(),
  token text not null unique default replace(gen_random_uuid()::text, '-', ''),
  tipo text not null default 'siniestro' check (tipo in ('siniestro')),
  persona_id uuid not null references public.persona(id) on delete cascade,
  poliza_id uuid references public.poliza(id) on delete set null,
  creado_por uuid references public.empleado(id) on delete set null,
  creado timestamptz not null default now(),
  abierto timestamptz,                                         -- primera vez que el cliente lo abrió
  enviado timestamptz,                                         -- cuando el cliente envió el aviso
  vence timestamptz not null default now() + interval '7 days', -- plazo para llenarlo; ya enviado sigue mostrando el estado
  anulado timestamptz,
  respuestas jsonb,                                            -- lo que contestó, tal cual
  siniestro_id uuid references public.siniestro(id) on delete set null,
  ticket bigint references public.ticket(numero) on delete set null
);
comment on table public.enlace is 'Enlaces de atención: página que el equipo le manda a un cliente para que monte su caso. El token es la llave de veraseguros.com/atencion/.';
create index enlace_persona_idx on public.enlace (persona_id);
create index enlace_siniestro_idx on public.enlace (siniestro_id) where siniestro_id is not null;
create index enlace_ticket_idx on public.enlace (ticket) where ticket is not null;

alter table public.enlace enable row level security;
revoke all on public.enlace from anon, authenticated;
grant select on public.enlace to authenticated;
grant insert (tipo, persona_id, poliza_id, creado_por) on public.enlace to authenticated;
grant update (anulado) on public.enlace to authenticated;
create policy leer on public.enlace for select to authenticated using ((select public.es_empleado()));
create policy crear on public.enlace for insert to authenticated with check (
  (select public.enlaces_visibles()) and creado_por = (select (public.mi_empleado()).id)
  and (poliza_id is null or exists (select 1 from public.poliza p where p.id = poliza_id and p.persona_id = enlace.persona_id)));
create policy anular on public.enlace for update to authenticated using ((select public.es_empleado())) with check ((select public.es_empleado()));

-- El canal «enlace» del ticket se agrega en 20261228f (cambia una regla de la tabla ticket y pide aprobación). Mientras tanto estos tickets entran como «crm».

-- 4. El estado del siniestro sigue a los datos: al escribir el radicado o el número de la aseguradora pasa a «Radicado»;
--    al escribir la fecha de pago, a «Pagado». Nadie tiene que mover el estado aparte. (Lo de endosos queda igual.)
create or replace function public.fechas_caso() returns trigger language plpgsql set search_path to '' as $$
declare hoy date := (now() at time zone 'America/Bogota')::date; -- el día de Colombia: después de las 7 p. m. current_date ya es mañana
begin
  new.actualizado := now();
  if tg_table_name = 'endoso' then
    if new.estado in ('enviado', 'en_compania') and new.enviado is null then new.enviado := hoy; end if;
    if new.estado in ('expedido', 'rechazado') and new.cerrado is null then new.cerrado := hoy; end if;
  else
    if new.estado in ('reportado', 'documentos') and (new.fecha_radicado is not null or nullif(btrim(new.numero), '') is not null)
       and (tg_op = 'INSERT' or new.fecha_radicado is distinct from old.fecha_radicado or new.numero is distinct from old.numero) then new.estado := 'compania'; end if;
    if new.fecha_pago is not null and new.estado not in ('pagado', 'objetado') and (tg_op = 'INSERT' or new.fecha_pago is distinct from old.fecha_pago) then new.estado := 'pagado'; end if;
    if new.estado in ('compania', 'ajuste', 'aprobado', 'pagado', 'objetado') and new.fecha_radicado is null then new.fecha_radicado := hoy; end if;
    if new.estado = 'pagado' and new.fecha_pago is null then new.fecha_pago := hoy; end if;
  end if;
  return new;
end $$;
-- Como el estado ya puede cambiar sin que la orden toque la columna estado, el historial y el aviso al responsable miran cualquier cambio
-- (antes eran «update of estado»; las funciones ya revisan si el estado cambió).
create or replace trigger historial after insert or update on public.siniestro for each row execute function public.historial_siniestro();
create or replace trigger avisar after insert or update on public.siniestro for each row execute function public.avisar_caso();

-- 5. Lo que usa la función "atencion" (solo service_role)
create or replace function public.atencion_etiqueta(p_ramo text, p_aseg text, p_datos jsonb, p_numero text) returns text language sql immutable set search_path to '' as $$
  select concat_ws(' · ', p_ramo, p_aseg, coalesce(nullif(upper(btrim(p_datos ->> 'placa')), ''), 'póliza terminada en ' || right(p_numero, 4)))
$$;

-- Lo que la página puede mostrar: nombre de pila y seguros vigentes (sin cédula, dirección ni valores) o, ya enviado, en qué va el caso.
create or replace function public.atencion_ver(p_token text) returns jsonb language plpgsql security definer set search_path to '' as $$
declare e public.enlace; s public.siniestro; p public.persona; nom text;
begin
  select * into e from public.enlace where token = p_token;
  if not found then return jsonb_build_object('estado', 'no'); end if;
  if e.anulado is not null then return jsonb_build_object('estado', 'anulado'); end if;
  select * into p from public.persona where id = e.persona_id;
  nom := case when p.tipo_doc = 'NIT' then p.nombre when p.nombre ilike 'sin nombre%' then null else initcap(split_part(btrim(p.nombre), ' ', 1)) end;
  if e.enviado is null then
    if now() > e.vence then return jsonb_build_object('estado', 'vencido'); end if;
    if e.abierto is null then update public.enlace set abierto = now() where id = e.id; end if;
    return jsonb_build_object('estado', 'nuevo', 'tipo', e.tipo, 'nombre', nom,
      'poliza', (select jsonb_build_object('id', x.id, 'ramo', x.ramo, 'texto', public.atencion_etiqueta(x.ramo, x.aseguradora, x.datos, x.numero)) from public.poliza x where x.id = e.poliza_id),
      'polizas', case when e.poliza_id is not null then '[]'::jsonb else coalesce((select jsonb_agg(jsonb_build_object('id', v.id, 'ramo', v.ramo, 'texto', public.atencion_etiqueta(v.ramo, v.aseguradora, v.datos, v.numero)) order by v.ramo, v.aseguradora)
        from (select x.id, x.ramo, x.aseguradora, x.datos, x.numero from public.poliza_vigente x
              where x.persona_id = e.persona_id and x.datos ->> 'cotizacion' is null and x.datos ->> 'duplicado_de' is null order by x.ramo, x.aseguradora limit 40) v), '[]'::jsonb) end);
  end if;
  select * into s from public.siniestro where id = e.siniestro_id;
  if not found then return jsonb_build_object('estado', 'anulado'); end if;
  if s.estado in ('pagado', 'objetado') and s.actualizado < now() - interval '30 days' then return jsonb_build_object('estado', 'vencido'); end if;
  return jsonb_build_object('estado', 'enviado', 'tipo', e.tipo, 'nombre', nom, 'numero', e.ticket, 'recibido', e.enviado,
    'atiende', (select em.nombre from public.empleado em where em.id = s.responsable_id and em.activo),
    'caso', jsonb_build_object('estado', s.estado, 'abierto', s.estado not in ('pagado', 'objetado'), 'que', e.respuestas ->> 'tipo_nombre',
      'radicado', nullif(btrim(s.numero), ''), 'fecha_radicado', s.fecha_radicado, 'fecha_pago', s.fecha_pago,
      'poliza', (select concat_ws(' · ', x.ramo, x.aseguradora, nullif(upper(btrim(x.datos ->> 'placa')), '')) from public.poliza x where x.id = s.poliza_id),
      'ajustador', case when nullif(btrim(s.ajustador_nombre), '') is not null then jsonb_build_object('nombre', btrim(s.ajustador_nombre), 'telefono', nullif(btrim(s.ajustador_telefono), '')) end,
      'etapas', coalesce((select jsonb_agg(jsonb_build_object('estado', ev.estado, 'cuando', ev.creado) order by ev.creado) from public.siniestro_evento ev where ev.siniestro_id = s.id and ev.estado is not null), '[]'::jsonb),
      'archivos', coalesce((select jsonb_agg(jsonb_build_object('nombre', a.nombre, 'cuando', a.creado) order by a.creado) from public.siniestro_archivo a where a.siniestro_id = s.id and a.subido_por is null), '[]'::jsonb)));
end $$;

-- El cliente envía el aviso: siniestro + línea de tiempo + ticket + tarea para quien lleva siniestros. Una sola vez por enlace.
create or replace function public.atencion_enviar(p_token text, p_d jsonb) returns jsonb language plpgsql security definer set search_path to '' as $$
declare e public.enlace; p public.persona; pol uuid; s uuid; n bigint; resp uuid; prueba boolean; f date; placa text; ramo text;
  hoy date := (now() at time zone 'America/Bogota')::date;
  que text := left(btrim(coalesce(p_d ->> 'tipo_nombre', '')), 80); relato text := left(btrim(coalesce(p_d ->> 'relato', '')), 4000);
  -- ponytail: mira si la regla del ticket ya acepta «enlace» (migración f); cuando esté aplicada, dejar 'enlace' fijo.
  canal text := case when exists (select 1 from pg_catalog.pg_constraint c where c.conname = 'ticket_canal_check' and pg_catalog.pg_get_constraintdef(c.oid) like '%''enlace''%') then 'enlace' else 'crm' end;
begin
  select * into e from public.enlace where token = p_token for update;
  if not found or e.anulado is not null then return jsonb_build_object('error', 'no'); end if;
  if e.enviado is not null then return jsonb_build_object('ok', true, 'repetido', true, 'numero', e.ticket, 'siniestro', e.siniestro_id); end if;
  if now() > e.vence then return jsonb_build_object('error', 'vencido'); end if;
  if (p_d ->> 'autoriza') is distinct from 'true' then return jsonb_build_object('error', 'autoriza'); end if;
  if que = '' then return jsonb_build_object('error', 'tipo'); end if;
  if length(relato) < 10 then return jsonb_build_object('error', 'relato'); end if;
  begin f := (p_d ->> 'cuando')::timestamp::date; exception when others then f := null; end;
  if f is null or f > hoy + 1 or f < hoy - 730 then return jsonb_build_object('error', 'cuando'); end if;
  select * into p from public.persona where id = e.persona_id;
  pol := coalesce(e.poliza_id, (select x.id from public.poliza x where x.persona_id = e.persona_id and x.id::text = p_d ->> 'poliza_id'));
  select nullif(upper(btrim(x.datos ->> 'placa')), ''), x.ramo into placa, ramo from public.poliza x where x.id = pol;
  prueba := public.es_prueba(e.persona_id);

  insert into public.siniestro (persona_id, poliza_id, fecha_siniestro, descripcion, reporte_cliente)
  values (e.persona_id, pol, least(f, hoy), left(que || '. ' || relato, 400), left(p_d ->> 'reporte', 9000)) returning id, responsable_id into s, resp;
  -- La identidad de prueba no le llega a quien lleva siniestros: la atiende quien creó el enlace.
  if prueba then resp := coalesce(e.creado_por, (select r.empleado_id from public.reparto r where r.area = 'sistema'), resp); end if;
  resp := coalesce(resp, e.creado_por, (select em.id from public.empleado em where em.rol = 'gerente' and em.activo order by em.nombre limit 1));
  update public.siniestro set responsable_id = resp where id = s and responsable_id is distinct from resp;
  insert into public.siniestro_evento (siniestro_id, nota, empleado_id, creado) values
    (s, 'Enlace de siniestro creado para el cliente', e.creado_por, e.creado),
    (s, 'El cliente abrió el enlace', null, least(coalesce(e.abierto, now()), now() - interval '1 second'));

  if coalesce((select valor from public.parametro where clave = 'tickets_beta'), 0) >= 1 then
    insert into public.ticket (hilo, canal, tipo, asunto, solicitante_nombre, area, persona_id)
    values ('enlace:' || e.id, canal, 'siniestro', left(concat_ws(' · ', 'Siniestro: ' || que, placa), 200), p.nombre, ramo, e.persona_id) returning numero into n;
  end if;
  insert into public.tarea (persona_id, asignada_a, titulo, vence, clave, puntos, motivo, ticket)
  values (e.persona_id, resp, left('Siniestro nuevo de ' || p.nombre || ': revisar el aviso y radicar', 300), hoy, 'enlace:' || e.id, 90, 'lo reportó el cliente por el enlace', n);
  if not prueba then
    insert into public.notificacion (para, tablero, texto, persona_id) values (resp, 'siniestros', p.nombre || ' reportó un siniestro por el enlace: ' || que, e.persona_id);
  end if;
  update public.enlace set enviado = now(), respuestas = p_d - 'reporte', siniestro_id = s, ticket = n, poliza_id = pol where id = e.id;
  return jsonb_build_object('ok', true, 'numero', n, 'siniestro', s, 'atiende', (select em.nombre from public.empleado em where em.id = resp));
end $$;

-- Antes de recibir un archivo: el enlace sirve, el caso sigue abierto y no pasa del tope (30 archivos, 80 MB por caso).
create or replace function public.atencion_cupo(p_token text, p_bytes bigint default 0) returns jsonb language plpgsql security definer set search_path to '' as $$
declare e public.enlace; s public.siniestro; c int; b bigint;
begin
  select * into e from public.enlace where token = p_token;
  if not found or e.anulado is not null or e.siniestro_id is null then return jsonb_build_object('error', 'no'); end if;
  select * into s from public.siniestro where id = e.siniestro_id;
  if not found then return jsonb_build_object('error', 'no'); end if;
  if s.estado in ('pagado', 'objetado') then return jsonb_build_object('error', 'cerrado'); end if;
  select count(*), coalesce(sum(a.tamano), 0) into c, b from public.siniestro_archivo a where a.siniestro_id = s.id and a.subido_por is null;
  if c >= 30 or b + coalesce(p_bytes, 0) > 80 * 1024 * 1024 then return jsonb_build_object('error', 'tope'); end if;
  return jsonb_build_object('siniestro', s.id);
end $$;

create or replace function public.atencion_archivo(p_token text, p_nombre text, p_ruta text, p_tamano bigint) returns jsonb language plpgsql security definer set search_path to '' as $$
declare e public.enlace;
begin
  select * into e from public.enlace where token = p_token;
  if not found or e.anulado is not null or e.siniestro_id is null then return jsonb_build_object('error', 'no'); end if;
  if p_ruta not like 'enlace/' || e.siniestro_id || '/%' then return jsonb_build_object('error', 'ruta'); end if;
  insert into public.siniestro_archivo (siniestro_id, nombre, ruta, tamano) values (e.siniestro_id, left(btrim(p_nombre), 160), p_ruta, p_tamano);
  return jsonb_build_object('ok', true);
end $$;

-- Al terminar de subir: deja la nota en el seguimiento y, si fue después del aviso, le avisa dentro del CRM a quien lleva el caso.
create or replace function public.atencion_documentos(p_token text) returns jsonb language plpgsql security definer set search_path to '' as $$
declare e public.enlace; s public.siniestro; c int; desde timestamptz; cuantos text;
begin
  select * into e from public.enlace where token = p_token;
  if not found or e.anulado is not null or e.siniestro_id is null then return jsonb_build_object('error', 'no'); end if;
  select * into s from public.siniestro where id = e.siniestro_id;
  if not found then return jsonb_build_object('error', 'no'); end if;
  desde := coalesce((select max(ev.creado) from public.siniestro_evento ev where ev.siniestro_id = s.id and ev.nota like 'El cliente subió %'), e.enviado - interval '1 minute');
  select count(*) into c from public.siniestro_archivo a where a.siniestro_id = s.id and a.subido_por is null and a.creado > desde;
  if c = 0 then return jsonb_build_object('ok', true, 'archivos', 0); end if;
  cuantos := c || case when c = 1 then ' archivo' else ' archivos' end;
  insert into public.siniestro_evento (siniestro_id, nota) values (s.id, 'El cliente subió ' || cuantos || ' por el enlace');
  if e.enviado < now() - interval '15 minutes' and s.responsable_id is not null and not public.es_prueba(e.persona_id) then
    insert into public.notificacion (para, tablero, texto, persona_id)
    values (s.responsable_id, 'siniestros', (select nombre from public.persona where id = e.persona_id) || ' agregó ' || cuantos || ' a su siniestro', e.persona_id);
  end if;
  return jsonb_build_object('ok', true, 'archivos', c);
end $$;

-- Para la prueba automática (tools/prueba-atencion.mjs): solo toca la identidad de prueba. La acción «limpiar» (borra lo que la prueba creó) va en 20261228f.
create or replace function public.atencion_prueba(p_accion text, p_token text default null) returns jsonb language plpgsql security definer set search_path to '' as $$
declare per uuid := (select id from public.persona where cedula = '1000000000'); e public.enlace;
begin
  if per is null then return jsonb_build_object('error', 'falta la identidad de prueba'); end if;
  if p_accion = 'crear' then
    insert into public.enlace (persona_id) values (per) returning * into e;
    return jsonb_build_object('token', e.token);
  end if;
  select * into e from public.enlace where token = p_token and persona_id = per;
  if not found then return jsonb_build_object('error', 'no'); end if;
  if p_accion = 'vencer' then
    update public.enlace set vence = now() - interval '1 minute' where id = e.id;
    return jsonb_build_object('ok', true);
  end if;
  return jsonb_build_object('error', 'accion');
end $$;

revoke execute on function public.atencion_etiqueta(text, text, jsonb, text), public.atencion_ver(text), public.atencion_enviar(text, jsonb), public.atencion_cupo(text, bigint),
  public.atencion_archivo(text, text, text, bigint), public.atencion_documentos(text), public.atencion_prueba(text, text) from public, anon, authenticated;
grant execute on function public.atencion_ver(text), public.atencion_enviar(text, jsonb), public.atencion_cupo(text, bigint),
  public.atencion_archivo(text, text, text, bigint), public.atencion_documentos(text), public.atencion_prueba(text, text) to service_role;

-- 6. El agente diario no genera «Seguimiento al siniestro» para los casos de la identidad de prueba.
do $$
declare d text := (select pg_get_functiondef(p.oid) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'agente_plan');
  viejo text := $v$where s.estado not in ('pagado', 'objetado') and s.actualizado < now() - interval '7 days')$v$;
begin
  if position('es_prueba' in d) > 0 then return; end if;
  if (length(d) - length(replace(d, viejo, ''))) / length(viejo) <> 1 then raise exception 'agente_plan: no encuentro el filtro de siniestros quietos'; end if;
  execute replace(d, viejo, $n$where s.estado not in ('pagado', 'objetado') and s.actualizado < now() - interval '7 days' and not public.es_prueba(s.persona_id))$n$);
end $$;
