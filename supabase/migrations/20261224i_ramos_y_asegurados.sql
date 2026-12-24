-- Ramos completos y asegurados en la ficha (Felipe, 2026-12-23). Aplicado en la base con las migraciones poliza_asegurados, ramos_finos y ramos_finos_casos; aquí queda el resumen versionado.
-- 1. poliza_asegurados(p_persona): asegurados de cada póliza de un cliente (poliza_asegurado + lo leído en el documento más reciente). La ficha los muestra y busca por ellos.
-- 2. ramo_fino(ramo, aseguradora, numero, datos, producto, ruta): afina el ramo con el producto del documento, la carpeta de OneDrive o la serie del número, sin IA.
--    Ramos nuevos: Transporte, Maquinaria, Mascotas, Viajes, Arrendamiento, Bicicletas, Embarcaciones, Manejo y Ciber. "RC Mascotas" sigue siendo Responsabilidad civil.
-- 3. normalizar_poliza() (disparador de poliza) aplica ramo_fino en toda póliza nueva y cuando una edición la deja en "Otro"; lo que una persona elige a mano se respeta.
-- 4. ramos_afinar() repasa lo existente con las lecturas y corre con el cron lectura-cruce. Marca datos.ramo_afinado, ramo_antes y ramo_regla; lo ya afinado no se vuelve a tocar.
-- 5. ramo_de_texto() y grupo_seguro() conocen los mismos ramos. reparto tiene fila para cada ramo nuevo (el responsable de "Otro"; Transporte confirmado por Felipe, los demás por confirmar).
-- 6. lectura_hallazgo suma la regla ramo_otro: toda póliza que quede en "Otro" aparece en Por revisar.
-- Resultado del 23-dic: 103 pólizas reclasificadas (29 de Cumplimiento a Arrendamiento, 22 de Otro a Mascotas, 13 a Transporte...). Quedan 2 en "Otro", no vigentes y sin evidencia: HDI 93049777 y AXA Colpatria 3074373.
select 1;
