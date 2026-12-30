-- Asistente del CRM: entender de quién se habla con menos contexto (pedido de Felipe, 2026-12-30).
-- Caso real: preguntaron por el deducible de un cliente escribiendo solo una parte de su nombre. El asistente tomó ese nombre por una aseguradora,
-- no lo buscó entre los clientes y, cuando por fin lo halló, no pudo leer la carátula. Dos piezas:
--   1. cliente_parecido / buscar_cliente: ubican al cliente aunque el nombre venga incompleto, pegado, separado o con errores.
--   2. documento_texto: el texto de los documentos ya leídos de OneDrive, para responder con lo que dice la carátula.
create extension if not exists pg_trgm with schema extensions;

-- Cómo suena un nombre en español: sin tildes, b = v, s = z = ce, y = i, la h muda, ge = je, qu = k y sin letras repetidas
-- (Isabella = Isabela, Wellnes = Welnes). La ch se guarda aparte porque la h suelta no suena; gue y gui conservan la g fuerte.
-- En plpgsql a propósito: como función SQL con search_path fijo costaba ~0,1 ms por persona y la búsqueda tardaba segundos.
create or replace function public.suena(t text) returns text language plpgsql immutable parallel safe set search_path = '' as $$
declare s text := regexp_replace(translate(lower(coalesce(t, '')), 'áéíóúüàèìòùâêîôûäëïöñ', 'aeiouuaeiouaeiouaeion'), '[^a-z0-9]+', ' ', 'g');  -- igual que sin_tildes()
begin
  s := replace(replace(replace(s, 'ph', 'f'), 'ch', '#'), 'h', '');
  s := regexp_replace(regexp_replace(regexp_replace(regexp_replace(s, 'gu([ei])', '@\1', 'g'), 'g([ei])', 'j\1', 'g'), 'c([ei])', 's\1', 'g'), 'qu([ei])', 'k\1', 'g');
  s := regexp_replace(translate(replace(s, '@', 'g'), 'cqvzy', 'kkbsi'), '([a-z])\1+', '\1', 'g');
  return trim(replace(s, '#', 'ch'));
end $$;

-- Texto en el que se busca a una persona: su nombre y su carpeta de OneDrive (así le dice el equipo: «ClinicaDelLago»).
create or replace function public.persona_suena(nombre text, carpeta text) returns text language plpgsql immutable parallel safe set search_path = '' as $$
begin
  return public.suena(concat_ws(' ', nombre, regexp_replace(coalesce(carpeta, ''), '([a-z])([A-Z])', '\1 \2', 'g')));
end $$;
create index if not exists persona_suena_trgm on public.persona using gin (public.persona_suena(nombre, carpeta) extensions.gin_trgm_ops);

-- Palabras de un mensaje que no son nombres de clientes: las de conversar, las del oficio y las aseguradoras.
-- ponytail: lista fija. Si una palabra del oficio empieza a salir como cliente falso en <referencias>, se agrega aquí.
create or replace function public.ruido_del_oficio() returns text[] language sql immutable parallel safe set search_path = '' as $$
  select string_to_array(
    'de la el los las un una unos unas y o u a al del en con sin por para que como cual cuales cuanto cuanta cuantos cuantas cuando donde quien quienes porque pues sobre entre desde hasta hacia segun '
    'este esta esto estos estas ese esa eso esos esas mi mis tu tus su sus me te se le les lo nos yo ella ellos usted ustedes es son era eran fue fueron ser sera seria sean sido estar estan estoy estamos estaba '
    'hay habia hubo haber ha han he hemos tiene tienen tengo tenemos tenia tener hace hacen hacer hizo haga hagas puede pueden puedo puedes podemos podria quiero quiere queremos quisiera necesito necesita '
    'debe deben debo deberia sabe sabes saber dice dijo decir dime dame deme dale muestra muestrame mostrar muestre busca buscar buscame busque cuentame cuenta cuentas cuente contar revisa revisar revise mira mirar mire '
    'ver veo trae traer traeme pon poner ponle ponme crea crear creale creame cambia cambiar cambiale cierra cerrar elimina eliminar borra borrar quita quitar marca marcar anota anotar guarda guardar sube subir '
    'abre abrir envia enviar manda mandar llama llamar pasa pasar pasale asigna asignar agrega agregar actualiza actualizar corrige corregir explica explicar explicame resume resumir lista listar listado '
    'compara comparar calcula calcular suma sumar ayuda ayudame favor porfa gracias hola buenos buenas dias tardes noches si no ya mas menos muy mucho mucha muchos muchas poco pocos todo toda todos todas cada '
    'otro otra otros otras mismo misma solo sola tambien ademas pero aunque entonces ahora luego despues antes ayer hoy manana semana semanas mes meses ano anos dia fecha fechas '
    'nuevo nueva nuevos nuevas ultimo ultima ultimos ultimas primer primero primera mejor peor mayor menor bien mal algun alguna alguno algunos algunas ningun ninguna ninguno nada algo alguien nadie aqui alla asi '
    'dos tres cuatro cinco seis siete ocho nueve diez cien mil millon millones '
    'cliente clientes persona personas empresa empresas compania companias aseguradora aseguradoras poliza polizas seguro seguros ramo ramos producto productos plan planes cobertura coberturas deducible deducibles '
    'exclusion exclusiones asistencia asistencias valor valores precio precios costo costos pago pagos paga pagan cuota cuotas cartera mora saldo factura facturas recibo recibos comision comisiones '
    'renovacion renovaciones renueva renuevan vencimiento vencimientos vence vencen vencida vencidas vigencia vigencias vigente vigentes cancelada canceladas cancelacion cancelaciones siniestro siniestros '
    'reclamo reclamos reclamacion reclamaciones cotizacion cotizaciones cotizar oportunidad oportunidades tarea tareas pendiente pendientes abierta abiertas cerrada cerradas nota notas historial '
    'documento documentos archivo archivos caratula caratulas certificado certificados endoso endosos anexo anexos carta cartas correo correos mensaje mensajes whatsapp telefono celular direccion ciudad cedula '
    'placa placas numero numeros dato datos informacion detalle detalles resumen tabla total equipo equipos electronico electronicos electrico electricos fijo fijos movil moviles portatil portatiles '
    'maquinaria contenido contenidos edificio mercancia incendio terremoto hurto robo dano danos responsabilidad civil extracontractual riesgo riesgos vehiculo vehiculos carro carros moto motos auto autos '
    'salud vida hogar empresarial cumplimiento arrendamiento soat mascotas viajes transporte bicicletas ciber colectiva colectivas asegurado asegurados tomador beneficiario beneficiarios asesor asesores '
    'operativo gerente empleado empleados pdf excel prima primas apoyo asistente nombre color colores verde rojo roja azul amarillo naranja gris negro negra blanco blanca morado rosado '
    'pantalla boton filtro columna informe reporte alianza '
    'sura suramericana mundial zurich allianz mapfre qualitas colpatria solidaria assistcard liberty previsora equidad chubb berkley colmena positiva estado', ' ')
$$;

-- Clientes que se parecen a un texto. libre = false: el texto es un nombre («san pedro clinca»).
-- libre = true: el texto es un mensaje cualquiera; solo salen los nombres que señalan a pocos clientes (una palabra que tienen 900 personas no señala a nadie).
-- Cada palabra pesa según lo rara que es; con parecidos cercanos va primero quien tiene seguros o documentos con Vera.
create or replace function public.cliente_parecido(texto text, libre boolean default false, tope int default 6)
returns table (grupo int, fragmento text, id uuid, nombre text, documento text, vigentes bigint, polizas bigint, ramos text, documentos bigint, parecido numeric)
language sql stable set search_path = public, extensions as $$  -- <<% compara con el umbral de pg_trgm por defecto (0,5)
with pal as (
  select ord::int ord, t from regexp_split_to_table(left(public.sin_tildes(texto), 500), '[^a-z0-9]+') with ordinality x(t, ord) where t <> ''),
tok as (
  select ord, ord ord2, public.suena(t) q, 1.0 peso from pal
   where t !~ '^[0-9]+$' and case when libre then length(t) >= 4 and t <> all(public.ruido_del_oficio()) else length(t) >= 3 end
  union all  -- dos palabras seguidas que pueden ser una sola: «san pedro» = «sanpedro»
  select a.ord, b.ord, public.suena(a.t || b.t), 0.5 from pal a join pal b on b.ord = a.ord + 1
   where least(length(a.t), length(b.t)) <= 3 and length(a.t || b.t) >= 5 and (a.t || b.t) !~ '[0-9]'
     and (not libre or (a.t <> all(public.ruido_del_oficio()) and b.t <> all(public.ruido_del_oficio())))),
hit as (  -- una subconsulta por palabra: así cada una usa el índice (en un cruce normal el planificador recorría las 21.000 personas por palabra)
  select k.ord, k.ord2, k.peso, k.q, (e ->> 0)::uuid id, (e ->> 1)::numeric sim
  from (select t.*, (select jsonb_agg(jsonb_build_array(p.id, strict_word_similarity(t.q, public.persona_suena(p.nombre, p.carpeta))))
                     from public.persona p where t.q <<% public.persona_suena(p.nombre, p.carpeta) and p.archivado is null) js
        from tok t where length(t.q) >= 3 limit 40) k
  cross join lateral jsonb_array_elements(k.js) e),
df as (select q, count(distinct id)::numeric n from hit group by q),
tot as (select greatest(count(*), 13)::numeric n from public.persona where archivado is null),
por_ord as (  -- por persona y por palabra del mensaje, su mejor coincidencia
  select distinct on (h.id, o.ord) h.id, o.ord, h.q, h.peso * ln(greatest(tot.n / d.n, 1.0001)) w, h.sim
  from hit h join df d using (q) cross join tot cross join lateral (select h.ord union select h.ord2) o(ord)
  order by h.id, o.ord, h.peso * ln(greatest(tot.n / d.n, 1.0001)) * h.sim desc),
cand as (select c.id, sum(c.w) puntaje, sum(c.w * c.sim) calidad, max(c.sim) ancla, count(distinct c.q) palabras, array_agg(c.ord order by c.ord) ords from por_ord c group by c.id),
dueno as (  -- cada palabra del mensaje es de quien mejor coincide; grupo = primera palabra de ese dueño
  select x.ord, x.id, x.calidad, min(x.ord) over (partition by x.id) grupo
  from (select distinct on (o.ord) o.ord, c.id, c.calidad from por_ord o join cand c using (id) order by o.ord, c.calidad desc, c.id) x),
grp as (  -- cada candidato va con la mención más fuerte que toca sus palabras
  select c.id, max(d.calidad) mejor, (array_agg(d.grupo order by d.calidad desc, d.grupo))[1] grupo from cand c join dueno d on d.ord = any(c.ords) group by c.id),
sel as (
  select c.id, c.calidad, c.ords, c.palabras, g.mejor, g.grupo from cand c join grp g using (id) cross join tot
  where c.calidad >= 0.6 * g.mejor
    and (not libre or (c.puntaje >= ln(tot.n / 12.0) and c.ancla >= 0.7))  -- en un mensaje suelto, al menos una palabra debe sonar casi igual (una palabra corriente no es la empresa que empieza parecido)
  order by c.calidad desc limit 80),
dato as (
  select s.*, p.nombre, nullif(concat_ws(' ', nullif(p.tipo_doc, ''), p.cedula), '') documento, z.vigentes, z.polizas, z.ramos,
    (select count(*) from public.documento_cliente d where d.persona_id = s.id and not d.falta) documentos
  from sel s join public.persona p using (id)
  cross join lateral (select count(*) filter (where x.estado = 'vigente') vigentes, count(*) polizas, string_agg(distinct x.ramo, ', ') ramos from public.produccion x where x.persona_id = s.id and not coalesce(x.duplicado, false)) z),
orden as (
  select d.*, row_number() over (partition by d.grupo order by (d.vigentes > 0) desc, (d.polizas > 0 or d.documentos > 0) desc, d.calidad desc, d.polizas desc, d.documentos desc, d.nombre) pos from dato d
  -- en un mensaje suelto, alguien sin pólizas ni documentos solo sale si coinciden dos palabras distintas o más: «verde» no es el prospecto «Jardines Verdes»
  where not libre or d.polizas > 0 or d.documentos > 0 or d.palabras >= 2)
select o.grupo, (select string_agg(p.t, ' ' order by p.ord) from pal p where p.ord = any(o.ords)), o.id, o.nombre, o.documento, o.vigentes, o.polizas, o.ramos, o.documentos, round(o.calidad / o.mejor, 2)
from orden o where o.pos <= case when libre then 3 else tope end
order by o.grupo, o.pos limit case when libre then 9 else tope end
$$;

-- La que usa el asistente en sus consultas: select * from buscar_cliente('san pedro')
create or replace function public.buscar_cliente(texto text)
returns table (id uuid, nombre text, documento text, seguros_vigentes bigint, polizas bigint, ramos text, documentos bigint, parecido numeric)
language sql stable set search_path = public as $$
  select c.id, c.nombre, c.documento, c.vigentes, c.polizas, c.ramos, c.documentos, c.parecido from public.cliente_parecido($1, false, 8) c
$$;

revoke execute on function public.cliente_parecido(text, boolean, int), public.buscar_cliente(text) from public, anon;
grant execute on function public.cliente_parecido(text, boolean, int), public.buscar_cliente(text) to authenticated, service_role;

-- El texto de los documentos leídos de OneDrive (carátulas, certificados, endosos, ofertas de renovación), por cliente.
-- lectura_doc ya tenía la política «leer» para el equipo; le faltaba el permiso sobre las columnas.
grant select (ruta, texto, datos) on public.lectura_doc to authenticated;
create or replace view public.documento_texto with (security_invoker = true) as
  select d.id, d.persona_id, d.producto, d.tipo, d.anio, d.mes, d.nombre, l.datos ->> 'numero' as numero,
    length(l.texto) as letras, left(l.texto, 36000) as texto, '[[doc:' || d.id || ']]' as marca
  from public.documento_cliente d join public.lectura_doc l on l.ruta = d.ruta
  where not d.falta and length(l.texto) > 200;
revoke all on public.documento_texto from anon;
grant select on public.documento_texto to authenticated, service_role;

-- La guía de tablas que recibe el asistente ahora incluye documento_texto.
create or replace function public.asistente_guia() returns text language sql stable security definer set search_path = '' as $function$
  select string_agg(t.rel || '(' || t.cols || ')', E'\n' order by t.orden)
  from (select c.table_name::text rel, array_position(l.lista, c.table_name::text) orden,
          string_agg(c.column_name || ' ' || case c.data_type when 'timestamp with time zone' then 'timestamptz' when 'character varying' then 'text' when 'ARRAY' then 'array' else c.data_type end, ', ' order by c.ordinal_position) cols
        from information_schema.columns c,
          (select array['cliente_resumen','persona','produccion','poliza','poliza_asegurado','archivo_crm','documento_cliente','documento_texto','tarea','tarea_eliminada','evento','oportunidad','empleado','cancelacion','comision_al_dia','clausulado','siniestro','recomendacion','venta_cruzada','vigia_hallazgo','reparto','agente_correo','cliente_estado','crm_estilo','crm_pedido'] lista) l
        where c.table_schema = 'public' and c.table_name::text = any(l.lista)
          and has_column_privilege('authenticated', format('public.%I', c.table_name)::regclass, c.column_name::text, 'select')
        group by c.table_name, l.lista) t $function$;
