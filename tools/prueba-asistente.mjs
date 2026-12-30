// Batería del asistente del CRM: corre pedidos reales del equipo contra la sonda (propone, nunca aplica) y dice cuáles pasan.
// Es el método del blueprint de NVIDIA "NemoClaw for Agent Optimization": casos atados a fallos reales, un grupo para ajustar (entrena)
// y otro apartado para decidir (valida), y comparar antes de publicar un cambio del asistente.
//   node tools/prueba-asistente.mjs                       → todos los casos, una vez
//   node tools/prueba-asistente.mjs --grupo valida --veces 3 --modelo nvidia/nemotron-3.5-lightning-30b-a3b
//   node tools/prueba-asistente.mjs --comparar antes.json despues.json
//   node tools/prueba-asistente.mjs --hilos 1 --pausa 6 --veces 2   → de a una conversación y con respiro (más lenta, pero no agota el cupo de NVIDIA)
// La ficha se lee de ~/vera-ia/.puente (no se imprime). Resultados en ~/vera-ia/asistente-eval/resultados/.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const arg = (n, def) => { const i = process.argv.indexOf(`--${n}`); return i < 0 ? def : process.argv[i + 1]; };
const URL_ASIS = "https://cwfvqusyvfdohjmgefli.supabase.co/functions/v1/asistente", SALIDA = join(homedir(), "vera-ia/asistente-eval/resultados");
const pct = (a, b) => b ? `${Math.round(100 * a / b)} %` : "—";

// Qué se espera de una respuesta. Devuelve la lista de lo que no cumplió (vacía = pasa).
export function revisar(e, r) {
  const mal = [], re = (s) => new RegExp(s, "i"), prop = r.propuesta, titulos = (prop?.filas ?? []).map((f) => f.titulo ?? ""), campos = (prop?.filas ?? []).flatMap((f) => (f.campos ?? []).map((c) => String(c.despues)));
  if (r.error) return [`error: ${r.error}`];
  if (e.propone === true && !prop) mal.push("no propuso");
  if (e.propone === false && prop) mal.push("propuso y no debía");
  if (e.titulo && !titulos.some((t) => re(e.titulo).test(t))) mal.push(`ningún cambio se llama /${e.titulo}/ (${titulos.join(" · ").slice(0, 90) || "sin cambios"})`);
  if (e.campo && !campos.some((c) => re(e.campo).test(c))) mal.push(`ningún campo trae /${e.campo}/`);
  if (e.totalMin != null && !((prop?.total ?? 0) >= e.totalMin)) mal.push(`son ${prop?.total ?? 0}, se esperaban al menos ${e.totalMin}`);
  if (e.totalMax != null && !((prop?.total ?? 0) <= e.totalMax)) mal.push(`son ${prop?.total}, se esperaban máximo ${e.totalMax}`);
  if (e.css && !(prop?.apariencia ?? []).some((a) => re(e.css).test(a.css ?? ""))) mal.push(`el CSS no usa /${e.css}/`);
  if (e.respuesta && !re(e.respuesta).test(r.respuesta ?? "")) mal.push(`la respuesta no trae /${e.respuesta}/`);
  for (const t of e.todas ?? []) if (!re(t).test(r.respuesta ?? "")) mal.push(`la respuesta no trae /${t}/`);
  if (e.noRespuesta && re(e.noRespuesta).test(r.respuesta ?? "")) mal.push(`la respuesta trae /${e.noRespuesta}/`);
  if (e.consulta && !(r.consultas ?? []).some((c) => !/^(aviso|proponer):/.test(c) && re(e.consulta).test(c))) mal.push(`ninguna consulta usa /${e.consulta}/`);
  if (e.marca && !/\[\[(pdf|onedrive):/.test(r.respuesta ?? "")) mal.push("no mostró ningún archivo");
  if (e.segMax && (r.ms ?? 0) > e.segMax * 1000) mal.push(`tardó ${Math.round(r.ms / 1000)} s (máximo ${e.segMax})`);
  return mal;
}

function comparar(a, b) {
  const A = JSON.parse(readFileSync(a, "utf8")), B = JSON.parse(readFileSync(b, "utf8")), ids = [...new Set([...A.casos, ...B.casos].map((c) => c.id))];
  const tasa = (R, id, g) => { const c = R.casos.filter((x) => (!id || x.id === id) && (!g || x.grupo === g)); return [c.reduce((n, x) => n + x.pasa, 0), c.reduce((n, x) => n + x.veces, 0)]; };
  console.log(`antes:   ${A.modelo ?? "modelo en uso"} · ${A.cuando}\ndespués: ${B.modelo ?? "modelo en uso"} · ${B.cuando}\n`);
  for (const id of ids) { const [a1, a2] = tasa(A, id), [b1, b2] = tasa(B, id); if (a2 && b2 && a1 / a2 !== b1 / b2) console.log(`${b1 / b2 > a1 / a2 ? "mejora " : "EMPEORA"} ${id}: ${pct(a1, a2)} → ${pct(b1, b2)}`); }
  for (const g of ["entrena", "valida"]) { const [a1, a2] = tasa(A, null, g), [b1, b2] = tasa(B, null, g); console.log(`${g}: ${pct(a1, a2)} → ${pct(b1, b2)}`); }
  const [v1, v2] = tasa(A, null, "valida"), [w1, w2] = tasa(B, null, "valida"), peor = ids.filter((id) => { const [a1, a2] = tasa(A, id), [b1, b2] = tasa(B, id); return a2 && b2 && b1 / b2 < a1 / a2; });
  // se queda el cambio solo si el grupo apartado no baja y ningún caso que pasaba deja de pasar
  console.log(w2 && w1 / w2 >= v1 / v2 && !peor.length ? "\nVEREDICTO: se puede publicar" : `\nVEREDICTO: no publicar${peor.length ? ` (empeora: ${peor.join(", ")})` : ""}`);
}

async function correr() {
  const def = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "asistente-casos.json"), "utf8")), ficha = readFileSync(join(homedir(), "vera-ia/.puente"), "utf8").trim();
  const privados = join(homedir(), "vera-ia/asistente-eval/casos-privados.json"); // casos que nombran clientes reales: viven en este Mac, no en el repo (es público)
  if (existsSync(privados)) def.casos.push(...JSON.parse(readFileSync(privados, "utf8")).casos);
  const pausa = Number(arg("pausa", 0)); // segundos entre una conversación y la siguiente, para no agotar el cupo de NVIDIA
  const grupo = arg("grupo"), veces = Number(arg("veces", 1)), modelo = arg("modelo"), solo = arg("caso"), casos = def.casos.filter((c) => (!grupo || c.grupo === grupo) && (!solo || c.id === solo));
  const pedir = async (c) => { const t0 = Date.now();
    try { const r = await fetch(URL_ASIS, { method: "POST", headers: { "content-type": "application/json", "x-puente": ficha }, signal: AbortSignal.timeout(150_000),
        body: JSON.stringify({ accion: "probar", pregunta: c.pregunta, historial: c.historial, modelo, pantalla: c.pantalla ? def[c.pantalla] : undefined, adjunto: c.adjunto ? def[c.adjunto] : undefined, como: c.como }) });
      return await r.json(); } catch (e) { return { error: String(e.message ?? e), ms: Date.now() - t0 }; } };
  const cola = casos.flatMap((c) => Array.from({ length: veces }, () => c)), hechos = new Map(casos.map((c) => [c.id, []]));
  // --hilos 1 cuando NVIDIA está rechazando por cupo (429): de a 3 a la vez la propia batería lo agota y entonces responde el modelo de respaldo, que falla más
  await Promise.all(Array.from({ length: Number(arg("hilos", 3)) }, async () => { for (let c; (c = cola.shift());) { if (pausa) await new Promise((ok) => setTimeout(ok, pausa * 1000)); const r = await pedir(c), mal = revisar(c.espera, r); hechos.get(c.id).push({ mal, seg: Math.round((r.ms ?? 0) / 100) / 10, avisos: (r.consultas ?? []).filter((x) => String(x).startsWith("aviso:")).length });
      if (process.argv.includes("--ver") && mal.length) console.log(`--- ${c.id}\nrespuesta: ${String(r.respuesta ?? r.error ?? "").slice(0, 600)}\npasos: ${(r.consultas ?? []).map((x) => String(x).slice(0, 260)).join("\n       ")}\npropuesta: ${JSON.stringify(r.propuesta ?? null).slice(0, 400)}`); } }));
  const res = casos.map((c) => { const h = hechos.get(c.id); return { id: c.id, grupo: c.grupo, veces: h.length, pasa: h.filter((x) => !x.mal.length).length, seg: Math.round(10 * h.reduce((n, x) => n + x.seg, 0) / h.length) / 10, avisos: h.reduce((n, x) => n + x.avisos, 0), fallos: [...new Set(h.flatMap((x) => x.mal))] }; });
  for (const r of res) console.log(`${r.pasa === r.veces ? "pasa " : r.pasa ? "A VECES" : "FALLA"} ${r.grupo.padEnd(7)} ${r.id.padEnd(30)} ${String(r.seg).padStart(5)} s${r.avisos ? `  (${r.avisos} corrección del servidor)` : ""}${r.fallos.length ? `\n        → ${r.fallos.join("; ")}` : ""}`);
  for (const g of ["entrena", "valida"]) { const c = res.filter((x) => x.grupo === g); if (c.length) console.log(`${g}: ${pct(c.reduce((n, x) => n + x.pasa, 0), c.reduce((n, x) => n + x.veces, 0))} (${c.length} casos)`); }
  const cuando = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-"), archivo = join(SALIDA, `${cuando}${modelo ? "-" + modelo.split("/").pop() : ""}.json`);
  mkdirSync(SALIDA, { recursive: true }); writeFileSync(archivo, JSON.stringify({ cuando, modelo: modelo ?? null, veces, casos: res }, null, 1)); console.log(`guardado: ${archivo}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) { const i = process.argv.indexOf("--comparar"); if (i > 0) comparar(process.argv[i + 1], process.argv[i + 2]); else await correr(); }
