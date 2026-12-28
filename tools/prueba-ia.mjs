// Prueba de las piezas sin red del conector de IA (supabase/functions/_shared/ia_texto.ts): node tools/prueba-ia.mjs
import assert from "node:assert/strict";
import { aJson, cumple, fotos } from "../supabase/functions/_shared/ia_texto.ts";

assert.deepEqual(aJson('{"a":1}'), { a: 1 });
assert.deepEqual(aJson('```json\n{"a":1}\n```'), { a: 1 });
assert.deepEqual(aJson('<think>pienso {x}</think>\nAquí va: {"a":{"b":[1,2]}} listo'), { a: { b: [1, 2] } });
assert.equal(aJson("no hay nada"), null);
assert.equal(aJson(null), null);
assert.ok(cumple({ a: 1, b: null }, { required: ["a", "b"] }));
assert.ok(!cumple({ a: 1 }, { required: ["a", "b"] }));
assert.ok(!cumple(null, { required: [] }));

// Un PDF de mentira con dos páginas escaneadas (JPEG de 40 KB) y un logo pequeño que no cuenta.
const txt = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0));
const jpeg = (n, relleno) => { const b = new Uint8Array(n).fill(relleno); b.set([0xff, 0xd8, 0xff, 0xe0]); b.set([0xff, 0xd9, 0x41, 0xff, 0xd9], n - 5); return b; }; // trae un FF D9 falso antes del final
const une = (...xs) => { const o = new Uint8Array(xs.reduce((a, x) => a + x.length, 0)); let i = 0; for (const x of xs) { o.set(x, i); i += x.length; } return o; };
const pdf = une(txt("%PDF-1.4\n1 0 obj<</Filter/DCTDecode>>stream\n"), jpeg(40_000, 7), txt("\nendstream endobj\n2 0 obj stream\n"), jpeg(500, 9), txt("\r\nendstream\n3 0 obj stream\n"), jpeg(45_000, 5), txt("endstream\n%%EOF"));
const fs = fotos(pdf);
assert.equal(fs.length, 2, "dos páginas, sin el logo");
assert.equal(Buffer.from(fs[0], "base64").length, 40_000);
assert.equal(Buffer.from(fs[1], "base64").length, 45_000);
assert.deepEqual([...Buffer.from(fs[0], "base64").subarray(0, 3)], [0xff, 0xd8, 0xff]);
assert.equal(fotos(pdf, 1).length, 1, "respeta el máximo de páginas");
assert.equal(fotos(pdf, 6, 50_000).length, 1, "respeta el tope de peso");
assert.equal(fotos(txt("%PDF-1.4 sin fotos")).length, 0);
console.log("IA_OK");
