-- Aplicado el 23-dic-2026 con las migraciones rutas_en_nfc y documento_indice_completo. Aquí queda el resumen versionado; el código completo de las funciones está en la base.
-- 1. Rutas en una sola forma de escritura (NFC). El Mac entrega los nombres de OneDrive con las tildes descompuestas (NFD) y unas 2.000 rutas del lector
--    no casaban con el índice ni con la carpeta del cliente. lectura_cargar() normaliza en la entrada y lectura_normalizar() (dentro del cron lectura-cruce)
--    corrige lo ya guardado; un documento dentro de un lote abierto se normaliza cuando el lote cierra, porque su clave md5(ruta) identifica la respuesta.
-- 2. Índice completo. documento_cliente.falta marca el archivo que ya no está en esa ruta (se movió, se renombró o se quitó); nunca se borra la fila.
--    El Mac manda el listado entero a documento_indice y documento_indexar(filas, vuelta, fin) compara: agrega lo nuevo, marca lo que falta,
--    y lo que cambió de carpeta conserva asegurado, motivo y cliente (se reconoce por nombre, tamaño y fecha). Con menos del 90 % del listado anterior no toca nada.
alter table public.documento_cliente add column if not exists falta boolean not null default false;
create table if not exists public.documento_indice (ruta text primary key, carpeta text not null, nombre text not null, producto text, tipo text, anio integer, mes integer, ext text, tamano bigint, modificado timestamptz, vuelta text not null);
alter table public.documento_indice enable row level security;
create index if not exists documento_indice_vuelta on public.documento_indice (vuelta);
