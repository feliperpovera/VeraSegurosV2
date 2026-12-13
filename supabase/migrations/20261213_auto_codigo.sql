-- Código de verificación por correo del cotizador de autos (alternativa gratuita al SMS de Twilio). Misma receta que portal_codigo:
-- solo se guarda el HMAC del código, vence en 10 min, máximo 5 intentos. Solo la usa el service role.
create table if not exists public.auto_codigo (
  id bigint generated always as identity primary key,
  correo text not null,
  hash text not null,
  ip_hash text,
  vence timestamptz not null,
  intentos int not null default 0,
  usado boolean not null default false,
  creado timestamptz not null default now()
);
create index if not exists auto_codigo_correo on public.auto_codigo (correo, creado desc);
create index if not exists auto_codigo_ip on public.auto_codigo (ip_hash, creado desc);
alter table public.auto_codigo enable row level security;
