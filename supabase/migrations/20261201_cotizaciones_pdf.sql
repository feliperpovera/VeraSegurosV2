-- PDF de cada aseguradora (vienen en una carpeta temporal de Agentemotor): copia propia, privada, para no perderlos.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('cotizaciones-pdf', 'cotizaciones-pdf', false, 15728640, array['application/pdf'])
on conflict (id) do nothing;
