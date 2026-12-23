// Coberturas en los correos: nombre y texto exactos de la aseguradora, sin traducir ni interpretar (Felipe, 2026-12-23).
// Copia de COBERTURA/textual()/cubre() de cotizador-de-autos/index.html; tools/prueba-coberturas.mjs falla si dejan de decir lo mismo.
// deno-lint-ignore-file
export const COBERTURA: Record<string, string> = { RESEXT:'Responsabilidad Civil Extracontractual (Límite global)', DEBPTD:'Deducible Pérdida Total Daños', DEBPTH:'Deducible Pérdida Total Hurto', DEBPPD:'Deducible Pérdida Parcial Daños', VEHRPT:'Vehículo de reemplazo ante Pérdidas Totales', SERGRU:'Servicio de grúa en caso de accidente o varada' };
export function textual(v: any): string { return String(v == null ? '' : v).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(); }
export function cubre(v: any): boolean { return v != null && !/^\s*(no\b|n\/a\s*$|$)/i.test(String(v)); } // "No", "No cubre", "No Cubre perdidas parciales"
