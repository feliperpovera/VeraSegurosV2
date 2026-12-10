-- Meta puede bloquear un WhatsApp que Woztell ya aceptó (evento FAILED del webhook wa-conv). Se guarda cuándo y se avisa una vez al equipo.
alter table public.auto_cotizacion add column if not exists wa_fallo timestamptz, add column if not exists wa_fallo_aviso timestamptz;
