-- Avisos automáticos por WhatsApp (Woztell) además de correo, con frecuencia por canal.
-- Estado de cada plantilla de WhatsApp en Meta (lo llena la función woztell, acción sincronizar).
alter table public.plantilla
  add column if not exists meta_estado text,        -- aprobada | pendiente | rechazada | no_existe | (otro estado de Meta en minúsculas)
  add column if not exists meta_categoria text,
  add column if not exists meta_variables int,      -- cuántas variables {{n}} tiene el cuerpo aprobado
  add column if not exists meta_revisado timestamptz;

-- Cada etapa elige su plantilla de WhatsApp (por nombre, igual que la de correo). Vacía = la del mismo nombre que la de correo.
alter table public.cobro_etapa add column if not exists plantilla_whatsapp text;
alter table public.cobro_etapa add constraint cobro_etapa_canales check (cardinality(canales) >= 1 and canales <@ array['correo', 'whatsapp']);
alter table public.cobro_aviso add column if not exists mensaje_id text; -- id del mensaje en Woztell, para consultar la entrega

-- Configuración no secreta de los avisos. Solo gerencia.
create table if not exists public.aviso_config (
  clave text primary key,
  valor text not null,
  actualizado timestamptz not null default now(),
  constraint aviso_config_celular check (clave <> 'celular_pruebas' or valor ~ '^3[0-9]{9}$')
);
alter table public.aviso_config enable row level security;
revoke all on public.aviso_config from anon;
create policy gerente on public.aviso_config for all to authenticated using ((select public.es_gerente())) with check ((select public.es_gerente()));

-- Tope de WhatsApp por corrida (editable en Automatizaciones → Reglas).
alter table public.parametro drop constraint parametro_unidad_check,
  add constraint parametro_unidad_check check (unidad = any (array['días', '%', '$', 'horas', 'mensajes'])),
  add constraint parametro_mensajes_enteros check (unidad <> 'mensajes' or valor = trunc(valor));
insert into public.parametro (clave, valor, unidad, nombre, descripcion, minimo, maximo, area)
values ('aviso_tope_whatsapp', 100, 'mensajes', 'Tope de WhatsApp por corrida', 'Máximo de avisos automáticos por WhatsApp que se envían en cada corrida diaria. 0 = no enviar ninguno.', 0, 1000, 'Avisos')
on conflict (clave) do nothing;

-- Colas: una fila por canal de la etapa. "No repetir" cuenta por canal y por días calendario
-- (antes comparaba contra la hora exacta: un aviso diario enviado a las 9:00:05 bloqueaba el de las 9:00:00 del día siguiente).
create or replace view public.cobro_cola with (security_invoker = true) as
 select e.clave as etapa, e.orden, e.nombre as etapa_nombre, e.estilo, e.plantilla, e.activa, p.id as poliza_id, p.persona_id, pe.nombre, pe.email, pe.telefono,
    p.aseguradora, p.ramo, p.numero, p.saldo, p.pago_limite, current_date - p.pago_limite as dias, c.canal, e.plantilla_whatsapp
   from public.poliza p
     join public.persona pe on pe.id = p.persona_id and pe.archivado is null and not pe.no_contactar
     join public.cobro_etapa e on e.tipo = 'cartera' and (current_date - p.pago_limite) >= e.dias_desde and (current_date - p.pago_limite) <= e.dias_hasta
     cross join lateral (select distinct x from unnest(e.canales) x) c(canal)
  where p.estado = 'vigente' and p.tipo <> 'modificacion' and p.cartera = any (array['pendiente', 'vencida']) and coalesce(p.saldo, 0) > 0 and p.pago_limite is not null
    and not exists (select 1 from public.cobro_aviso a where a.poliza_id = p.id and a.etapa = e.clave and a.canal = c.canal and a.creado >= current_date - e.repetir_dias + 1);

create or replace view public.aviso_cola with (security_invoker = true) as
 select 'cartera'::text as tipo, etapa, plantilla, activa, poliza_id, persona_id, nombre, email, aseguradora, ramo, numero, saldo, pago_limite, dias,
    null::date as vence, null::numeric as prima, null::text as placa, null::text as asesor, null::numeric as alza, false as retenido, canal, telefono, plantilla_whatsapp
   from public.cobro_cola
union all
 select pol.tipo, pol.clave, pol.plantilla, pol.activa, pol.id, pol.persona_id, pol.nombre, pol.email, pol.aseguradora, pol.ramo, pol.numero, null::numeric, null::date, pol.dias,
    pol.vigencia_hasta, pol.prima_neta, pol.placa, pol.asesor, pol.alza, pol.retenido, pol.canal, pol.telefono, pol.plantilla_whatsapp
   from ( select distinct on (e.clave, c.canal, p.persona_id, (coalesce(nullif(ltrim(p.numero, '0'), ''), p.id::text))) e.tipo, e.clave, e.plantilla, e.activa, p.id, p.persona_id, pe.nombre, pe.email,
            p.aseguradora, p.ramo, p.numero, current_date - p.vigencia_hasta as dias, p.vigencia_hasta, p.prima_neta, nullif(p.datos ->> 'placa', '') as placa, em.nombre as asesor, s.alza,
            coalesce(e.tipo = 'renovacion' and s.alza > t.tope_pct, false) as retenido, c.canal, pe.telefono, e.plantilla_whatsapp
           from public.poliza_activa p
             join public.persona pe on pe.id = p.persona_id and pe.archivado is null and not pe.no_contactar
             join public.cobro_etapa e on e.tipo = case when p.ramo = 'SOAT' then 'soat' else 'renovacion' end
               and (current_date - p.vigencia_hasta) >= e.dias_desde and (current_date - p.vigencia_hasta) <= e.dias_hasta
             cross join lateral (select distinct x from unnest(e.canales) x) c(canal)
             left join public.empleado em on em.id = pe.asesor_id
             left join public.aviso_tope t on lower(t.ramo) = lower(p.ramo)
             left join lateral ( select round((n.prima_neta - p.prima_neta) / p.prima_neta * 100, 1) as alza
                   from public.poliza_activa n
                  where p.prima_neta > 0 and n.prima_neta > 0 and n.id <> p.id and n.estado <> 'cancelada'
                    and (n.id = p.renovada_por or n.persona_id = p.persona_id and n.aseguradora = p.aseguradora and n.ramo = p.ramo and n.vigencia_hasta > p.vigencia_hasta
                      and n.vigencia_desde >= (p.vigencia_hasta - 45) and n.vigencia_desde <= (p.vigencia_hasta + 45)
                      and (nullif(n.datos ->> 'placa', '') is null or nullif(p.datos ->> 'placa', '') is null or (n.datos ->> 'placa') = (p.datos ->> 'placa')))
                  order by (n.id = p.renovada_por) desc nulls last, (n.numero = p.numero) desc, (abs(n.vigencia_desde - p.vigencia_hasta))
                 limit 1) s on true
          where p.estado = 'vigente' and p.renovacion <> all (array['no_renueva', 'trasladada', 'renovada'])
            and not exists (select 1 from public.cobro_aviso a where a.poliza_id = p.id and a.etapa = e.clave and a.canal = c.canal and a.creado >= current_date - e.repetir_dias + 1)
          order by e.clave, c.canal, p.persona_id, (coalesce(nullif(ltrim(p.numero, '0'), ''), p.id::text)), p.vigencia_hasta desc, p.prima_neta desc nulls last) pol
union all
 select 'cumpleanos'::text, e.clave, e.plantilla, e.activa, null::uuid, pe.id, pe.nombre, pe.email, null::text, null::text, null::text, null::numeric, null::date, current_date - c.cumple,
    null::date, null::numeric, null::text, em.nombre, null::numeric, false, k.canal, pe.telefono, e.plantilla_whatsapp
   from public.persona pe
     cross join lateral ( select (pe.nacimiento + make_interval(years => extract(year from current_date)::integer - extract(year from pe.nacimiento)::integer))::date as cumple) c
     join public.cobro_etapa e on e.tipo = 'cumpleanos' and (current_date - c.cumple) >= e.dias_desde and (current_date - c.cumple) <= e.dias_hasta
     cross join lateral (select distinct x from unnest(e.canales) x) k(canal)
     left join public.empleado em on em.id = pe.asesor_id
  where pe.archivado is null and not pe.no_contactar and pe.tipo_doc is distinct from 'NIT'
    and exists (select 1 from public.poliza_activa v where v.persona_id = pe.id and v.estado = 'vigente' and v.vigencia_hasta >= current_date)
    and not exists (select 1 from public.cobro_aviso a where a.persona_id = pe.id and a.etapa = e.clave and a.canal = k.canal and a.creado >= current_date - e.repetir_dias + 1);
