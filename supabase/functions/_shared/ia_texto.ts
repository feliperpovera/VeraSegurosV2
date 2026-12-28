// Piezas sin red del conector de IA (ia.ts), para poder probarlas con node: tools/prueba-ia.mjs.

// La respuesta de un modelo abierto puede traer el JSON envuelto en razonamiento, en un bloque de código o con texto alrededor.
export function aJson(t: unknown): any {
  const s = String(t ?? "").replace(/<think>[\s\S]*?<\/think>/g, "").replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, "").trim();
  try { return JSON.parse(s); } catch { /* sigue: busca el objeto dentro del texto */ }
  const a = s.indexOf("{"), b = s.lastIndexOf("}");
  if (a >= 0 && b > a) try { return JSON.parse(s.slice(a, b + 1)); } catch { /* no es JSON */ }
  return null;
}

// ¿Trae todos los campos obligatorios del esquema? (los modelos abiertos no siempre lo garantizan)
export const cumple = (d: any, esquema: any) => !!d && typeof d === "object" && (esquema?.required ?? []).every((k: string) => k in d);

// Páginas de un PDF escaneado: el escáner guarda cada página como una foto JPEG dentro del archivo. Se sacan tal cual,
// porque el servidor no puede dibujar un PDF. Devuelve cada foto en base64. Un PDF con clave o con otro tipo de imagen no entrega nada.
// ponytail: solo JPEG (DCTDecode); si aparecen muchos escaneados en otro formato, pasar las páginas a imagen en un servicio aparte.
export function fotos(b: Uint8Array, max = 6, tope = 6e6): string[] {
  const sal: string[] = [], fin = [101, 110, 100, 115, 116, 114, 101, 97, 109]; let suma = 0; // "endstream"
  for (let i = 0; i + 3 < b.length && sal.length < max; i++) {
    if (b[i] !== 0xff || b[i + 1] !== 0xd8 || b[i + 2] !== 0xff) continue;
    let j = i + 3, hasta = -1;
    while ((j = b.indexOf(0xd9, j)) > 0) { // el JPEG termina en FF D9 justo antes de "endstream"
      if (b[j - 1] === 0xff) { let k = j + 1; while (b[k] === 10 || b[k] === 13 || b[k] === 32) k++; if (fin.every((c, n) => b[k + n] === c)) { hasta = j + 1; break; } }
      j++;
    }
    if (hasta < 0) break;
    if (hasta - i > 30_000 && suma + hasta - i <= tope) { sal.push(base64(b.subarray(i, hasta))); suma += hasta - i; } // menos de 30 KB es un logo o una miniatura
    i = hasta;
  }
  return sal;
}
function base64(b: Uint8Array) { let s = ""; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); }
