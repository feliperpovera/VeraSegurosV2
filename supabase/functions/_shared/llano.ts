// Coberturas en palabras sencillas para los correos. Copia de LLANO/llano()/cubre() de cotizador-de-autos/index.html:
// si se cambia allá, se cambia aquí. tools/prueba-llano.mjs falla si dejan de decir lo mismo.
// deno-lint-ignore-file
export const LLANO: Record<string, string> = { RESEXT:'Si chocas a otro carro o persona', DEBPTD:'Si tu carro queda destruido', DEBPTH:'Si te roban el carro', DEBPPD:'Si se daña una parte (choque, rayón)', VEHRPT:'Carro mientras arreglan el tuyo', SERGRU:'Grúa si te varas' };
// Revisado contra todos los valores que han mandado las aseguradoras (2026-12-21). Si la regla no es clara, se deja el texto de la aseguradora: nunca se adivina.
export function llano(tag: string, v: any): string {
  v = String(v == null ? '' : v).replace(/deducible\s*(u|ú)nico:?\s*/i, '').replace(/deducible\s*franquicia:?\s*/i, '').replace(/SML?MV|SMLMV/gi, 'SMMLV').replace(/SML?DV|SMLDV/gi, 'SMDLV').replace(/\s+/g, ' ').trim();
  if (!cubre(v)) return 'No te cubre';
  if (/^(si|sí|incluid[oa])$/i.test(v)) return 'Incluido';
  var sal = function(x: any){ x = String(+String(x).replace(',', '.')).replace('.', ','); return x === '1' ? '1 salario mínimo' : x + ' salarios mínimos'; };
  if (tag === 'RESEXT') return /^\$?[\d.]+$/.test(v) ? 'Te cubre hasta ' + v.replace(/^\$?/, '$') : v;
  if (tag === 'SERGRU' || tag === 'VEHRPT') {
    v = v.replace(/(\d+(?:[.,]\d+)?)\s*SMDLV/gi, function(_: string, n: string){ return n + ' salarios mínimos diarios'; }).replace(/\bd[ií]as\b/gi, 'días').replace(/\bpor vigencia\b/gi, 'al año').replace(/(\d+ días)\s*m[aá]ximo\b/i, '$1');
    var pp = v.match(/^PP (\d+) días y PT (\d+) días$/i); if (pp) return 'Hasta ' + pp[1] + ' días si es un daño parcial y ' + pp[2] + ' días si es pérdida total';
    v = v.replace(/\s*(p\.\s*totales|p[eé]rdida total( por daños)?)\.?$/i, ' (solo si es pérdida total)');
    return (/^\d+ (días|salarios)/.test(v) ? 'Hasta ' : '') + v.charAt(0).toUpperCase() + v.slice(1); }
  if (/^sin deducible$/i.test(v)) return 'Te cubre el 100%';
  var f = v.match(/^si el arreglo cuesta menos de (\d+(?:[.,]\d+)?) SMMLV.*superior, todo lo paga (\w+)/i);
  if (f) return 'Si el arreglo cuesta menos de ' + sal(f[1]) + ', lo pagas tú; si cuesta más, ' + f[2].toUpperCase() + ' paga todo';
  var fq = v.match(/^(\d+(?:[.,]\d+)?)\s*SMMLV\s*\(100\s*%\)$/i); // franquicia (SURA Eléctricos e Híbridos, confirmado por Felipe 2026-12-21)
  if (fq) return 'Si el arreglo cuesta menos de ' + sal(fq[1]) + ', lo pagas tú; si cuesta más, el seguro paga todo';
  var m = v.match(/^(\d+(?:[.,]\d+)?)\s*%\s*(?:[-,]\s*m[ií]nimo\s*(\d+(?:[.,]\d+)?)\s*SMMLV)?$/i);
  if (m) { var p = +m[1].replace(',', '.'), mn = m[2] ? +m[2].replace(',', '.') : 0; // mínimo 0: manda el porcentaje
    if (!p && !mn) return 'Te cubre el 100%';
    if (!p) return 'Tú pagas ' + sal(m[2]) + '; el resto lo paga el seguro';
    return 'Te cubre el ' + (100 - p) + '%. Tú pagas el ' + p + '%' + (mn ? ' (mínimo ' + sal(m[2]) + ')' : ''); }
  var s2 = v.match(/^(\d+(?:[.,]\d+)?)\s*SMMLV$/i); if (s2) return +s2[1].replace(',', '.') ? 'Tú pagas ' + sal(s2[1]) + '; el resto lo paga el seguro' : 'Te cubre el 100%';
  if (/^\$?\d{1,3}(\.\d{3})+$/.test(v)) return 'Tú pagas ' + v.replace(/^\$?/, '$') + '; el resto lo paga el seguro';
  v = v.replace(/(\d+(?:[.,]\d+)?)\s*SMMLV/gi, function(_: string, n: string){ return 'deducible de ' + sal(n); }); return v.charAt(0).toUpperCase() + v.slice(1);
}
export function cubre(v: any): boolean { return v != null && !/^\s*(no\b|n\/a\s*$|$)/i.test(String(v)); } // "No", "No cubre", "No Cubre perdidas parciales"
