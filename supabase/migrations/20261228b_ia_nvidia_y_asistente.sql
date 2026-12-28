-- IA con modelos abiertos de NVIDIA y asistentes de chat (pedido de Felipe, 2026-12-28).
-- El conector vive en supabase/functions/_shared/ia.ts. Aquí queda lo de la base: el interruptor de proveedor, el contador de uso,
-- la consulta de solo lectura que usa el chat del equipo y el registro de las conversaciones.

-- 1. Interruptores (config_interna): ia_proveedor = anthropic | nvidia; asistente_cliente = off | on (chat del portal para los clientes).
insert into public.config_interna (k, v) values ('ia_proveedor', 'anthropic'), ('asistente_cliente', 'off') on conflict (k) do nothing;

-- 2. Uso por día, trabajo y modelo.
create table if not exists public.ia_uso (
  dia date not null, trabajo text not null, modelo text not null,
  llamadas integer not null default 0, fallas integer not null default 0, entra bigint not null default 0, sale bigint not null default 0,
  primary key (dia, trabajo, modelo));
alter table public.ia_uso enable row level security;
drop policy if exists leer on public.ia_uso;
create policy leer on public.ia_uso for select to authenticated using ((select public.es_gerente()));
create or replace function public.ia_anotar(p_trabajo text, p_modelo text, p_entra integer, p_sale integer, p_ok boolean) returns void
language sql security definer set search_path to '' as $$
  insert into public.ia_uso (dia, trabajo, modelo, llamadas, fallas, entra, sale)
  values ((now() at time zone 'America/Bogota')::date, p_trabajo, p_modelo, 1, (not coalesce(p_ok, false))::int, coalesce(p_entra, 0), coalesce(p_sale, 0))
  on conflict (dia, trabajo, modelo) do update set llamadas = public.ia_uso.llamadas + 1, fallas = public.ia_uso.fallas + excluded.fallas,
    entra = public.ia_uso.entra + excluded.entra, sale = public.ia_uso.sale + excluded.sale $$;
revoke execute on function public.ia_anotar(text, text, integer, integer, boolean) from public, anon, authenticated;

-- 3. Conversaciones de los asistentes (equipo y clientes): las ve la gerencia.
create table if not exists public.asistente_chat (
  id bigint generated always as identity primary key, quien text not null check (quien in ('equipo', 'cliente')), ref text not null,
  pregunta text not null, respuesta text, consultas jsonb, modelo text, entra integer, sale integer, ms integer, creado timestamptz not null default now());
create index if not exists asistente_chat_ref on public.asistente_chat (ref, creado desc);
alter table public.asistente_chat enable row level security;
drop policy if exists leer on public.asistente_chat;
create policy leer on public.asistente_chat for select to authenticated using ((select public.es_gerente()));

-- 4. Consulta de solo lectura para el chat del equipo. Corre con los permisos de quien pregunta (security invoker): ve lo mismo que ve en el CRM.
--    Una sola consulta SELECT, dentro de una transacción de solo lectura, máximo 200 filas.
create or replace function public.asistente_consulta(q text) returns jsonb language plpgsql security invoker set search_path to public as $$
declare r jsonb;
begin
  if coalesce(auth.role(), '') <> 'service_role' and (select (public.mi_empleado()).id) is null then raise exception 'Sin acceso'; end if;
  if q is null or q !~* '^\s*(select|with)\s' or position(';' in q) > 0 then raise exception 'Solo se permite un SELECT, sin punto y coma'; end if;
  if q ~* '\m(pg_sleep|dblink|pg_read_file|pg_read_binary_file|pg_ls_dir|lo_import|lo_export|pg_terminate_backend|pg_cancel_backend|set_config|pg_notify|nextval|setval)\M'
     or q ~* '\m(net|vault|cron|auth|storage|pgsodium|supabase_functions|extensions)\s*\.' then raise exception 'Esa consulta no está permitida'; end if;
  perform set_config('transaction_read_only', 'on', true);
  execute format('select coalesce(jsonb_agg(to_jsonb(t)), ''[]''::jsonb) from (select * from (%s) x limit 200) t', q) into r;
  return r;
end $$;
revoke execute on function public.asistente_consulta(text) from public, anon;
grant execute on function public.asistente_consulta(text) to authenticated, service_role;

-- Las fichas de clausulados (sin el texto completo) quedan a la vista del equipo; la regla de fila ya exige ser empleado.
grant select (id, aseguradora, ramo, producto, titulo, codigo, fecha, verificado, ficha, estado) on public.clausulado to authenticated;

-- 5. Guía de tablas y columnas que el chat del equipo puede consultar (solo las que el equipo puede leer).
create or replace function public.asistente_guia() returns text language sql stable security definer set search_path to '' as $$
  select string_agg(t.rel || '(' || t.cols || ')', E'\n' order by t.orden)
  from (select c.table_name::text rel, array_position(l.lista, c.table_name::text) orden,
          string_agg(c.column_name || ' ' || case c.data_type when 'timestamp with time zone' then 'timestamptz' when 'character varying' then 'text' when 'ARRAY' then 'array' else c.data_type end, ', ' order by c.ordinal_position) cols
        from information_schema.columns c,
          (select array['cliente_resumen','persona','produccion','poliza','poliza_asegurado','tarea','evento','oportunidad','empleado','cancelacion','comision_al_dia','clausulado','siniestro','recomendacion','venta_cruzada','vigia_hallazgo','reparto','agente_correo','cliente_estado'] lista) l
        where c.table_schema = 'public' and c.table_name::text = any(l.lista)
          and has_column_privilege('authenticated', format('public.%I', c.table_name)::regclass, c.column_name::text, 'select')
        group by c.table_name, l.lista) t $$;
revoke execute on function public.asistente_guia() from public, anon, authenticated;

-- 6. Tarjeta de Gerencia: estado, uso de los últimos 7 días e interruptores.
create or replace function public.ia_estado() returns jsonb language sql stable security definer set search_path to '' as $$
  select case when public.es_gerente() then jsonb_build_object(
    'proveedor', coalesce((select v from public.config_interna where k = 'ia_proveedor'), 'anthropic'),
    'asistente_cliente', coalesce((select v from public.config_interna where k = 'asistente_cliente'), 'off'),
    'uso', coalesce((select jsonb_agg(u order by u.dia desc, u.trabajo, u.modelo) from (select dia, trabajo, modelo, llamadas, fallas, entra, sale from public.ia_uso
      where dia >= (now() at time zone 'America/Bogota')::date - 6) u), '[]'::jsonb),
    'chats', (select jsonb_build_object('equipo', count(*) filter (where quien = 'equipo'), 'cliente', count(*) filter (where quien = 'cliente')) from public.asistente_chat where creado >= now() - interval '7 days')) end $$;
revoke execute on function public.ia_estado() from public, anon;
create or replace function public.ia_cambiar(p_k text, p_v text) returns void language plpgsql security definer set search_path to '' as $$
begin
  if not public.es_gerente() then raise exception 'Solo la gerencia puede cambiarlo'; end if;
  if not ((p_k = 'ia_proveedor' and p_v in ('nvidia', 'anthropic')) or (p_k = 'asistente_cliente' and p_v in ('on', 'off'))) then raise exception 'Valor no permitido'; end if;
  insert into public.config_interna (k, v) values (p_k, p_v) on conflict (k) do update set v = excluded.v;
end $$;
revoke execute on function public.ia_cambiar(text, text) from public, anon;

-- 7. Cola de carátulas del correo con modelos abiertos (aplicado el 2026-12-28 con cron.alter_job y cron.schedule):
--    la tarea de cada minuto también se dispara con documentos sin leer que traen texto, y los escaneados van aparte, una vez por hora.
-- select cron.alter_job(<id de caratulas-cola>, command := $c$select net.http_post(url:='https://cwfvqusyvfdohjmgefli.supabase.co/functions/v1/caratulas', headers:=jsonb_build_object('content-type','application/json','x-clave',(select v from config_interna where k='caratulas_key')), body:='{"accion":"cola","n":20}'::jsonb, timeout_milliseconds:=120000) where exists (select 1 from caratula where estado='en_cola' and (datos is not null or ((select v from config_interna where k='ia_proveedor') = 'nvidia' and length(btrim(texto)) >= 200)))$c$);
-- select cron.schedule('caratulas-escaneados', '20 * * * *', $c$select net.http_post(url:='https://cwfvqusyvfdohjmgefli.supabase.co/functions/v1/caratulas', headers:=jsonb_build_object('content-type','application/json','x-clave',(select v from config_interna where k='caratulas_key')), body:='{"accion":"cola","escaneados":true}'::jsonb, timeout_milliseconds:=140000) where (select v from config_interna where k='ia_proveedor') = 'nvidia' and exists (select 1 from caratula where estado='en_cola' and datos is null and texto is not null and length(btrim(texto)) < 200)$c$);

-- 8. Escaneados con Claude mientras NVIDIA no sirva imágenes (decisión de Felipe, 2026-12-28): config_interna.ia_imagenes = claude | nvidia,
--    con su interruptor en ia_estado / ia_cambiar (migración ia_imagenes_con_claude).

-- 9. Guardar archivos en OneDrive desde el CRM (2026-12-28): subcarpetas que ya tiene la carpeta de un cliente, para ofrecerlas al guardar.
--    La dirección del flujo de Azure verabot-guardar queda en config_interna.guardar_nube (la guarda tools/azure-guardar.py, sin mostrarla).
create or replace function public.carpeta_subcarpetas(p_carpetas text[]) returns table(carpeta text, subcarpeta text, archivos bigint)
language sql stable security definer set search_path to '' as $$
  select d.carpeta, d.producto, count(*) from public.documento_cliente d
  where d.carpeta = any(p_carpetas) and d.producto is not null and not coalesce(d.falta, false)
  group by 1, 2 order by 1, 3 desc $$;
revoke execute on function public.carpeta_subcarpetas(text[]) from public, anon, authenticated;

-- 10. Cambios conversando con el asistente (2026-12-28): tabla asistente_accion (propuestas y lo aplicado), asistente_campos() (qué puede proponer)
--     y asistente_ejecutar(cambios, resumen, simular), que corre con los permisos de quien confirma. Aplicado con la migración asistente_cambios.

-- 11. El asistente muestra documentos (2026-12-28): asistente_guia() incluye documento_cliente (migración asistente_guia_documentos).

-- 12. Tareas (2026-12-28, migración asistente_tareas_eliminar_y_masivo): tabla tarea_eliminada y disparadores (lo que elimina una persona queda guardado, se puede reponer
--     y la tarea automática con esa clave no vuelve a nacer); cualquier empleado puede eliminar tareas; asistente_ejecutar acepta eliminar y reponer y hasta 500 cambios.
-- 13. Apariencia (migración asistente_apariencia): tabla crm_estilo (reglas CSS para todos, solo gerentes, o solo para quien las pidió).
-- 14. Migraciones asistente_archivos_y_nombres y archivo_crm_con_cliente: vista archivo_crm (todo lo que se puede abrir, con la marca lista), función sin_tildes y hasta 1000 cambios por propuesta.
-- 15. Pedidos de desarrollo (migración crm_pedido_desarrollo): tabla crm_pedido con sus reglas (los de Felipe entran aprobados, los demás esperan su aprobación),
--     es_maestro(), avisos como tareas y el asistente los registra con la misma tarjeta. Una tarea programada de Claude Code (vera-crm-pedidos) programa y publica los aprobados.
-- 16. asistente_chat.pasos (migración asistente_chat_pasos): cada paso del asistente con su resultado recortado, para verificar las respuestas con NeMo Compass.
-- 17. asistente_chat.quien admite 'publico' (migración asistente_chat_publico): conversaciones de la ayuda pública del sitio (chat del cotizador).
