// Lineamientos de nombres de los archivos de clientes en OneDrive (_Comercial/Clientes/<Carpeta del cliente>/<Subcarpeta>/).
// Salen de cómo el equipo ya nombra: 14.226 archivos de 2025 en adelante empiezan por el mes y siguen este orden:
//   AAAAMM-Tipo[-Movimiento][-Detalle]-Quien.ext   →   202701-Caratula-Renovacion-QIF47F-CamiloZapata.pdf · 202611-ReciboCobro-CuotaNro4-CamiloZapata.pdf
// Cada tramo va pegado y con mayúscula inicial en cada palabra, sin espacios ni tildes (la ñ se conserva). Sin red: se prueba con tools/prueba-nombres.mjs.

// Los tipos y movimientos más usados, escritos como el equipo los escribe. Se puede escribir otro.
export const TIPOS = ["Caratula", "Certificado", "Cotizacion", "Comparativo", "ReciboCobro", "ReciboPago", "CertificadoPago", "CobroMensual", "Factura", "Endoso", "Carta", "CartaCancelacion",
  "Cedula", "Rut", "CamaraComercio", "Matricula", "Sarlaft", "Formulario", "Formato", "Contrato", "DeclaracionAsegurabilidad", "RelacionAsegurados", "CarnetDigital", "CertificacionBancaria", "HistoriaClinica", "RegistroFotografico"];
export const MOVIMIENTOS = ["NuevoSeguro", "Renovacion", "Modificacion", "Endoso", "Cancelacion", "Rehabilitacion", "Reclamacion", "Firmada", "CambioAsesor"];
export const EXTENSIONES = ["pdf", "jpg", "jpeg", "png", "xlsx", "xls", "docx", "doc", "csv", "msg", "eml"];

// "nuevo seguro" → NuevoSeguro · "placa qif47f" → PlacaQif47f · "QIF47F" → QIF47F (lo que ya viene en mayúscula se respeta).
// Con nombre = true es un nombre de persona o empresa: "JUAN RAÚL VÉLEZ" → JuanRaulVelez.
export function pascal(t: unknown, nombre = false): string {
  return String(t ?? "").replace(/ñ/g, "\u0001").replace(/Ñ/g, "\u0002").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\u0001/g, "ñ").replace(/\u0002/g, "Ñ")
    .replace(/[^A-Za-z0-9ñÑ]+/g, " ").trim().split(" ").filter(Boolean).map((w) => w[0].toUpperCase() + (nombre ? w.slice(1).toLowerCase() : w.slice(1))).join("");
}
export function nombreArchivo(c: { periodo: unknown; tipo: unknown; movimiento?: unknown; detalle?: unknown; quien: unknown; ext: unknown }): string {
  const periodo = String(c.periodo ?? "").replace(/\D/g, "").slice(0, 6);
  if (!/^20\d{2}(0[1-9]|1[0-2])$/.test(periodo)) throw new Error("Falta el mes del documento");
  const tipo = pascal(c.tipo), quien = pascal(c.quien, /\s/.test(String(c.quien ?? "").trim())), ext = String(c.ext ?? "").toLowerCase().replace(/[^a-z0-9]/g, ""); // quien con varias palabras es un nombre: "JUAN VÉLEZ" → JuanVelez; "CamiloZapata" se respeta
  if (!tipo) throw new Error("Falta el tipo de documento");
  if (!quien) throw new Error("Falta el nombre corto del cliente o del asegurado");
  if (!EXTENSIONES.includes(ext)) throw new Error("Ese tipo de archivo no se guarda aquí");
  const detalle = String(c.detalle ?? "").split("-").map((x) => pascal(x)).filter(Boolean); // el detalle puede traer varios tramos: "QIF47F - Sura"
  return `${[periodo, tipo, pascal(c.movimiento), ...detalle, quien].filter(Boolean).join("-").slice(0, 150)}.${ext}`;
}
// Nombre de carpeta o subcarpeta tal como se escribió, sin lo que SharePoint no acepta ni saltos de ruta.
export const carpetaSegura = (t: unknown) => String(t ?? "").normalize("NFC").replace(/[\\/:*?"<>|#%~&{}]+/g, " ").replace(/\.{2,}/g, ".").replace(/\s+/g, " ").trim().replace(/^[.\s]+|[.\s]+$/g, "").slice(0, 80);
// Si el nombre ya existe en la carpeta: -2, -3… antes de la extensión. Nunca se reemplaza un archivo.
export const conSufijo = (nombre: string, n: number) => n < 2 ? nombre : nombre.replace(/(\.[a-z0-9]+)$/, `-${n}$1`);
