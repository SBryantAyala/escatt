import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";


// Módulo 3: entrega del reporte final y el acuse (HU-M3-06) y su validación
// (HU-M3-07): tope, validación de PDF y almacenamiento en disco.

// Tope de cada PDF. Se valida en el servidor, no solo en el formulario.
export const MAX_PDF_BYTES = 10 * 1024 * 1024;
export const MAX_MOTIVO_RECHAZO = 500;
export const ARCHIVOS_ENTREGA = ["reporte", "acuse"];
// Cómo se nombra cada archivo en los mensajes.
export const NOMBRE_ARCHIVO = { reporte: "reporte final", acuse: "acuse de recibo" };

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Carpeta de los PDF entregados. Por defecto backend/uploads/trabajos-terminales,
// que git ignora; en producción conviene apuntarla fuera del repositorio con
// TT_DOCUMENTOS_DIR (ruta absoluta). Se lee en cada uso para poder cambiarla en
// las pruebas.
export function dirDocumentosTT() {
  const dir = process.env.TT_DOCUMENTOS_DIR
    ? path.resolve(process.env.TT_DOCUMENTOS_DIR)
    : path.join(__dirname, "..", "..", "uploads", "trabajos-terminales");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function rutaDocumentoTT(nombreArchivo) {
  // El nombre sale de la base, pero se vuelve a acotar a la carpeta.
  return path.join(dirDocumentosTT(), path.basename(nombreArchivo));
}

// Comprueba que el contenido sea un PDF de verdad y no solo que lo diga la
// extensión: cabecera %PDF-1.x o %PDF-2.x al inicio y marca %%EOF al final
// (un archivo truncado no la tiene). Devuelve el mensaje de error o null.
export function errorDePdf(buffer, etiqueta) {
  if (!buffer || buffer.length === 0) return `El archivo del ${etiqueta} está vacío`;
  if (buffer.length > MAX_PDF_BYTES) return `El archivo del ${etiqueta} supera ${MAX_PDF_BYTES / 1024 / 1024} MB`;
  if (!/^%PDF-[12]\.\d/.test(buffer.subarray(0, 8).toString("latin1"))) {
    return `El archivo del ${etiqueta} no es un PDF válido`;
  }
  if (!buffer.subarray(Math.max(0, buffer.length - 1024)).toString("latin1").includes("%%EOF")) {
    return `El archivo del ${etiqueta} está dañado o incompleto`;
  }
  return null;
}

// Nombre original del archivo, solo para mostrarlo: sin carpetas ni caracteres
// de control y de longitud acotada.
export function nombreVisible(nombre, respaldo) {
  const base = path
    .basename(String(nombre ?? "").replace(/\\/g, "/"))
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f"]/g, "")
    .trim();
  return (base || respaldo).slice(0, 120);
}

// Guarda un PDF ya validado con un nombre aleatorio; devuelve ese nombre.
export function guardarPdf(ttId, buffer) {
  const nombre = `${ttId}-${crypto.randomUUID()}.pdf`;
  fs.writeFileSync(path.join(dirDocumentosTT(), nombre), buffer, { flag: "wx", mode: 0o640 });
  return nombre;
}

export function borrarDocumentos(nombres) {
  for (const n of nombres) {
    if (n) fs.unlink(rutaDocumentoTT(n), () => {});
  }
}
