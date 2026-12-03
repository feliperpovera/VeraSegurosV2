-- Límite de SMS del cotizador de autos (función autos, acción sms): 5 por IP cada hora, 300 al día.
create table if not exists public.auto_sms (
  id bigint generated always as identity primary key,
  ip_hash text not null,
  creado timestamptz not null default now()
);
create index if not exists auto_sms_creado on public.auto_sms (creado);
alter table public.auto_sms enable row level security; -- solo service role
