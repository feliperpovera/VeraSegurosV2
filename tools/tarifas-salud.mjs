// Precios de referencia de salud para el enlace de cotización (atencion/tarifas-salud.js).
// Salen del propio cotizador de la web (la misma tabla y la misma función de cálculo), igual que las guías de salud:
// así lo que ve el cliente en su enlace nunca contradice al comparador. Solo se llevan los campos que hacen falta para el precio.
//   node tools/tarifas-salud.mjs            → escribe atencion/tarifas-salud.js
//   node tools/tarifas-salud.mjs --revisar  → falla (salida 1) si ese archivo quedó viejo frente al cotizador
// tools/build-seo.mjs lo vuelve a escribir cada vez que se regenera el sitio.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { cargarCotizador } from './guias-salud.mjs';

const CAMPOS = ['brackets', 'bracketsF', 'ivaIncluido', 'maxIngreso', 'zonaI', 'zonaII', 'ref51', 'extraFijo'];
const ORDEN = ['liv', 'cla', 'sup', 'mp']; // de menor a mayor precio; la prepagada al final

export function tarifasSalud(ROOT) {
  const html = fs.readFileSync(path.join(ROOT, 'cotizador-de-salud/index.html'), 'utf8');
  const { DATA, PREPAGADA, cotizar, lookup, fmt } = cargarCotizador(ROOT);
  const iva = Number((html.match(/const IVA = ([\d.]+);/) ?? [])[1]);
  const titulos = Object.fromEntries([...html.matchAll(/\{ key:'(\w+)',\s*titulo:'([^']+)'/g)].map((m) => [m[1], m[2]]));
  if (!(iva > 0) || ORDEN.some((k) => !titulos[k])) throw new Error('tarifas-salud: el cotizador cambió de forma (IVA o niveles)');
  const solo = (t) => Object.fromEntries(CAMPOS.filter((c) => t[c] != null).map((c) => [c, t[c]]));
  const NIVELES = ORDEN.map((k) => ({ k, t: titulos[k],
    planes: (k === 'mp' ? PREPAGADA.map((c) => [c, c.mp]) : DATA.filter((c) => c[k] && !c.prepagada).map((c) => [c, c[k]])).map(([c, t]) => ({ c: c.id, n: c.nombre, plan: t.plan, t: solo(t) })) }));
  const cuerpo = `const IVA = ${iva};\n  const fmt = ${fmt};\n  const lookup = ${lookup};\n  ${cotizar}\n  const NIVELES = ${JSON.stringify(NIVELES)};`;
  const fuente = crypto.createHash('sha1').update(cuerpo).digest('hex').slice(0, 8);
  return `/* GENERADO por tools/tarifas-salud.mjs desde cotizador-de-salud/index.html. No editar a mano: node tools/tarifas-salud.mjs lo vuelve a escribir.\n   Precios de referencia mensuales antes de IVA (los mismos del comparador de la web). */\nwindow.VERA_SALUD = (() => {\n  ${cuerpo}\n  return { fuente: '${fuente}', NIVELES, cotizar };\n})();\n`;
}
export function escribirTarifasSalud(ROOT) {
  const destino = path.join(ROOT, 'atencion/tarifas-salud.js'), nuevo = tarifasSalud(ROOT);
  const igual = fs.existsSync(destino) && fs.readFileSync(destino, 'utf8') === nuevo;
  if (!igual) fs.writeFileSync(destino, nuevo);
  return !igual;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), destino = path.join(ROOT, 'atencion/tarifas-salud.js');
  if (process.argv.includes('--revisar')) {
    const alDia = fs.existsSync(destino) && fs.readFileSync(destino, 'utf8') === tarifasSalud(ROOT);
    console.log(alDia ? 'TARIFAS_SALUD_AL_DIA' : 'TARIFAS_SALUD_VIEJAS: corre node tools/tarifas-salud.mjs'); process.exit(alDia ? 0 : 1);
  }
  console.log(escribirTarifasSalud(ROOT) ? 'atencion/tarifas-salud.js escrito' : 'atencion/tarifas-salud.js ya estaba al día');
}
