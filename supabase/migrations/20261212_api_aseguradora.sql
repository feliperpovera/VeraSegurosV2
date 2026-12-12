-- Página APIs del CRM: con qué compañías tenemos API directa, sus credenciales y el último chequeo.
-- Las contraseñas viven cifradas en Supabase Vault; la tabla solo guarda el id del secreto. Solo el service role (función apis) lee y escribe.
create table if not exists public.api_aseguradora (
  cia text primary key,                 -- clave corta: qualitas, sura, agentemotor…
  nombre text not null,
  via text not null default 'agentemotor' check (via in ('directa', 'agentemotor', 'sin_api')),
  url text,                             -- endpoint base de la API (vacío = el que trae el código)
  usuario text,
  clave_id uuid,                        -- vault.secrets.id
  extra jsonb not null default '{}',    -- datos no secretos: NoNegocio, Agente, tenant…
  nota text,
  actualizado timestamptz,
  actualizado_por text,
  chequeo timestamptz,
  chequeo_ok boolean,
  chequeo_msg text
);
alter table public.api_aseguradora enable row level security; -- sin políticas: nadie con la llave pública la ve

insert into public.api_aseguradora (cia, nombre, via, nota) values
  ('agentemotor', 'Agentemotor (comparador)', 'directa', 'Cotiza todas las compañías marcadas "vía Agentemotor".'),
  ('qualitas', 'Quálitas', 'directa', 'WS REST Basic Auth. Credenciales pedidas a Sistemas Quálitas el 2026-12-12.'),
  ('sura', 'SURA', 'directa', 'API Center SURA (cotización y expedición movilidad). Llave = contraseña; datos: oficina, asesor, dni, org, canal, expide_url.'), ('bolivar', 'Seguros Bolívar', 'agentemotor', null), ('hdi', 'HDI (Liberty)', 'agentemotor', null),
  ('allianz', 'Allianz', 'agentemotor', null), ('axa', 'AXA Colpatria', 'agentemotor', null), ('mapfre', 'Mapfre', 'agentemotor', null),
  ('sbs', 'SBS', 'agentemotor', null), ('zurich', 'Zurich', 'agentemotor', null), ('solidaria', 'Solidaria', 'agentemotor', null)
on conflict (cia) do nothing;

-- Guarda o cambia la contraseña de una compañía (crea el secreto la primera vez).
create or replace function public.api_guardar_clave(p_cia text, p_clave text) returns void
language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  select clave_id into v from public.api_aseguradora where cia = p_cia;
  if v is null then
    v := vault.create_secret(p_clave, 'api_' || p_cia, 'Credencial API ' || p_cia);
    update public.api_aseguradora set clave_id = v where cia = p_cia;
  else
    perform vault.update_secret(v, p_clave);
  end if;
end $$;

-- Credencial completa para las funciones (usuario, clave descifrada, url, extra).
create or replace function public.api_credencial(p_cia text) returns table (usuario text, clave text, url text, extra jsonb)
language sql security definer set search_path = '' stable as $$
  select a.usuario, s.decrypted_secret, a.url, a.extra
  from public.api_aseguradora a left join vault.decrypted_secrets s on s.id = a.clave_id
  where a.cia = p_cia;
$$;

revoke all on function public.api_guardar_clave(text, text), public.api_credencial(text) from public, anon, authenticated;
grant execute on function public.api_guardar_clave(text, text), public.api_credencial(text) to service_role;
