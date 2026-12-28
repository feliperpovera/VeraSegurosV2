// Prueba de los lineamientos de nombres de archivos (supabase/functions/_shared/nombre_archivo.ts): node tools/prueba-nombres.mjs
import assert from "node:assert/strict";
import { carpetaSegura, conSufijo, nombreArchivo, pascal } from "../supabase/functions/_shared/nombre_archivo.ts";

// Casos tomados de nombres reales que ya están en OneDrive
assert.equal(nombreArchivo({ periodo: "2027-01", tipo: "Caratula", movimiento: "Renovacion", detalle: "QIF47F", quien: "CamiloZapata", ext: "pdf" }), "202701-Caratula-Renovacion-QIF47F-CamiloZapata.pdf");
assert.equal(nombreArchivo({ periodo: "202611", tipo: "ReciboCobro", detalle: "cuota nro 4", quien: "Camilo Zapata", ext: "PDF" }), "202611-ReciboCobro-CuotaNro4-CamiloZapata.pdf");
assert.equal(nombreArchivo({ periodo: "202612", tipo: "carátula", movimiento: "nuevo seguro", quien: "Belly Díaz", ext: ".pdf" }), "202612-Caratula-NuevoSeguro-BellyDiaz.pdf");
assert.equal(nombreArchivo({ periodo: "202612", tipo: "Caratula", movimiento: "Renovacion", detalle: "Transporte de Mercancías - Sura", quien: "MVH", ext: "pdf" }), "202612-Caratula-Renovacion-TransporteDeMercancias-Sura-MVH.pdf");
assert.equal(nombreArchivo({ periodo: "202612", tipo: "Cedula", movimiento: "", detalle: " ", quien: "Pablo Castañeda", ext: "jpg" }), "202612-Cedula-PabloCastañeda.jpg");
assert.equal(pascal("JUAN RAÚL VÉLEZ GONZÁLEZ", true), "JuanRaulVelezGonzalez");
assert.equal(pascal("../../etc/passwd"), "EtcPasswd");
// Lo que no se puede nombrar se rechaza
assert.throws(() => nombreArchivo({ periodo: "202613", tipo: "Caratula", quien: "Ana", ext: "pdf" }), /mes/);
assert.throws(() => nombreArchivo({ periodo: "202612", tipo: "", quien: "Ana", ext: "pdf" }), /tipo/);
assert.throws(() => nombreArchivo({ periodo: "202612", tipo: "Caratula", quien: "  ", ext: "pdf" }), /nombre corto/);
assert.throws(() => nombreArchivo({ periodo: "202612", tipo: "Caratula", quien: "Ana", ext: "exe" }), /tipo de archivo/);
// Carpetas: tal como se escriben, sin saltos de ruta
assert.equal(carpetaSegura("  Autos-Colectivo  "), "Autos-Colectivo");
assert.equal(carpetaSegura("../../Otro/Cliente"), "Otro Cliente");
assert.equal(carpetaSegura("Hotel Hausen · MULTIRIESGO"), "Hotel Hausen · MULTIRIESGO");
assert.equal(carpetaSegura(".."), "");
assert.equal(conSufijo("202612-Cedula-Ana.pdf", 1), "202612-Cedula-Ana.pdf");
assert.equal(conSufijo("202612-Cedula-Ana.pdf", 3), "202612-Cedula-Ana-3.pdf");
console.log("NOMBRES_OK");
// quien con varias palabras es un nombre (se baja de mayúsculas); pegado y ya escrito se respeta
{ const { nombreArchivo } = await import("../supabase/functions/_shared/nombre_archivo.ts");
  const a = nombreArchivo({ periodo: "202612", tipo: "Cedula", quien: "CLIENTE DE PRUEBA", ext: "pdf" }), b = nombreArchivo({ periodo: "202612", tipo: "Cedula", quien: "CamiloZapata", ext: "pdf" });
  if (a !== "202612-Cedula-ClienteDePrueba.pdf" || b !== "202612-Cedula-CamiloZapata.pdf") { console.error("quien", a, b); process.exit(1); } }
