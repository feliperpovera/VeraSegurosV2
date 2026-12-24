// Prueba del paso de OneDrive al índice (supabase/functions/lectura/index.ts, función fila): debe clasificar igual que indexar_onedrive.py.
// Uso: node tools/prueba-lectura-nube.mjs   → imprime NUBE_OK
import { readFileSync } from "node:fs";
import { execSync } from "node:child_process";
import assert from "node:assert/strict";
const ts = readFileSync(new URL("../supabase/functions/lectura/index.ts", import.meta.url), "utf8");
const bloque = ts.slice(ts.indexOf("const BIBLIOTECA"), ts.indexOf("async function sp(")).replace("export function fila", "function fila");
const js = execSync("npx -y esbuild@0.24 --loader=ts", { input: bloque + "\nglobalThis.fila = fila;" }).toString();
const db = { from: () => ({}) }; new Function("db", js)(db);
const C = "/sites/VeraSeguros/Documentos compartidos/_Comercial/Clientes/", f = (ruta, mas = {}) => fila({ FileRef: C + ruta, FSObjType: 0, Modified: "2026-12-23T15:04:05Z", File: { Length: "1234" }, ...mas });
const a = f("ClinicaVida/Salud-Sura/202612-Caratula-NuevoSeguro-GloriaDeLosRios.pdf");
assert.deepEqual(a, { carpeta: "ClinicaVida", ruta: "ClinicaVida/Salud-Sura/202612-Caratula-NuevoSeguro-GloriaDeLosRios.pdf", nombre: "202612-Caratula-NuevoSeguro-GloriaDeLosRios.pdf", producto: "Salud-Sura", tipo: "Carátula", anio: 2026, mes: 12, ext: "pdf", tamano: 1234, modificado: "2026-12-23T15:04:05Z" });
assert.equal(f("X/202601-Recibo-Renovacion.pdf").tipo, "Recibo");            // gana el primero de la lista
assert.equal(f("X/202603-Renovación-Hogar.pdf").tipo, "Renovación");
assert.equal(f("X/202603-Cotizacion-Poliza.pdf").tipo, "Cotización");
assert.equal(f("X/" + "202604-Carátula-NuevoSeguro.pdf".normalize("NFD")).tipo, "Carátula");   // tildes descompuestas
assert.equal(f("X/" + "202604-Carátula.pdf".normalize("NFD")).ruta, "X/202604-Carátula.pdf");    // la ruta queda en NFC
assert.equal(f("X/RUT 2026.pdf").tipo, "RUT"); assert.equal(f("X/Brutal.pdf").tipo, "Otro");
assert.equal(f("X/202613-Poliza.pdf").mes, null); assert.equal(f("X/Poliza.pdf").anio, null);
assert.equal(f("X/202612-Poliza.pdf").producto, null);                          // directo en la carpeta del cliente: sin producto
assert.equal(f("X/Sin extension").ext, null);
assert.equal(f("X/.DS_Store"), null); assert.equal(f("X/~$borrador.docx"), null);
assert.equal(f("X/Carpeta", { FSObjType: 1 }), null);                           // carpetas fuera
assert.equal(fila({ FileRef: "/sites/VeraSeguros/Documentos compartidos/Finanzas/202612-Poliza.pdf", FSObjType: 0 }), null);   // fuera de Clientes
assert.equal(f("X/202612-Poliza.pdf", { File: null }).tamano, null);
console.log("NUBE_OK");
