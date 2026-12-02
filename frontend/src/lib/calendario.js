// Utilidades compartidas del calendario de actividades CATT (HU-27).
// Se reutilizan en la consulta, la edición y las fechas límite en tarjetas.

export const ETAPAS = [
  "propuestas",
  "platica",
  "registro",
  "asignacion_sinodales",
  "evaluacion_1",
  "dictamenes_1",
  "registro_reestructurados",
  "evaluacion_2",
  "dictamenes_2",
];

export const ETIQUETAS_ETAPA = {
  propuestas: "Propuestas de protocolo",
  platica: "Plática informativa",
  registro: "Registro de protocolos",
  asignacion_sinodales: "Asignación de sinodales",
  evaluacion_1: "Primera evaluación",
  dictamenes_1: "Dictámenes de la primera evaluación",
  registro_reestructurados: "Registro de protocolos reestructurados",
  evaluacion_2: "Segunda evaluación",
  dictamenes_2: "Dictámenes de la segunda evaluación",
};

const MESES_CORTOS = [
  "ene",
  "feb",
  "mar",
  "abr",
  "may",
  "jun",
  "jul",
  "ago",
  "sep",
  "oct",
  "nov",
  "dic",
];

const FORMATO_DIA_CATT = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Mexico_City",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

// Fecha de hoy en formato "YYYY-MM-DD" en la zona horaria de la CATT (CDMX).
export function hoyCatt(ahora = new Date()) {
  return FORMATO_DIA_CATT.format(ahora);
}

// Descompone "YYYY-MM-DD" sin usar new Date("YYYY-MM-DD"), que JS interpreta
// como UTC y en México desplaza la fecha al día anterior.
function descomponerFecha(fecha) {
  if (typeof fecha !== "string") return null;
  const coincidencia = /^(\d{4})-(\d{2})-(\d{2})$/.exec(fecha.trim());
  if (!coincidencia) return null;
  const anio = Number(coincidencia[1]);
  const mes = Number(coincidencia[2]);
  const dia = Number(coincidencia[3]);
  if (mes < 1 || mes > 12 || dia < 1 || dia > 31) return null;
  return { anio, mes, dia };
}

// Muestra "YYYY-MM-DD" en español corto, p. ej. "2 dic 2026".
export function formatearDia(fecha) {
  const partes = descomponerFecha(fecha);
  if (!partes) return fecha ?? "";
  return `${partes.dia} ${MESES_CORTOS[partes.mes - 1]} ${partes.anio}`;
}

// Muestra "YYYY-MM-DD" sin año, p. ej. "9 dic".
export function formatearDiaCorto(fecha) {
  const partes = descomponerFecha(fecha);
  if (!partes) return fecha ?? "";
  return `${partes.dia} ${MESES_CORTOS[partes.mes - 1]}`;
}

// Muestra un timestamp ISO (como publicado_en) como fecha en zona de CDMX.
export function formatearFechaPublicacion(iso) {
  if (!iso) return "";
  const fecha = new Date(iso);
  if (Number.isNaN(fecha.getTime())) return "";
  return formatearDia(hoyCatt(fecha));
}

// Estado de una etapa respecto a una fecha "YYYY-MM-DD" (por defecto hoy en CDMX).
export function estadoEtapa(actividad, hoy = hoyCatt()) {
  if (actividad.inicio > hoy) return "proxima";
  if (actividad.fin < hoy) return "cerrada";
  return "en_curso";
}

// Rango legible en español:
// - mismo día: "2 dic 2026"
// - mismo mes y año: "2 al 9 dic 2026"
// - mismo año, distinto mes: "28 nov al 9 dic 2026"
// - distinto año: "28 dic 2026 al 5 ene 2027"
export function formatearRango(inicio, fin) {
  const a = descomponerFecha(inicio);
  const b = descomponerFecha(fin);
  if (!a && !b) return "";
  if (!a) return formatearDia(fin);
  if (!b) return formatearDia(inicio);

  const mesA = MESES_CORTOS[a.mes - 1];
  const mesB = MESES_CORTOS[b.mes - 1];

  if (a.anio === b.anio && a.mes === b.mes && a.dia === b.dia) {
    return `${a.dia} ${mesA} ${a.anio}`;
  }
  if (a.anio === b.anio && a.mes === b.mes) {
    return `${a.dia} al ${b.dia} ${mesB} ${b.anio}`;
  }
  if (a.anio === b.anio) {
    return `${a.dia} ${mesA} al ${b.dia} ${mesB} ${b.anio}`;
  }
  return `${a.dia} ${mesA} ${a.anio} al ${b.dia} ${mesB} ${b.anio}`;
}
