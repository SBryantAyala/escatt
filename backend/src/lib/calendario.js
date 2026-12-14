import { pool } from "../db/index.js";

export const ETAPAS = Object.freeze([
  "propuestas",
  "platica",
  "registro",
  "asignacion_sinodales",
  "evaluacion_1",
  "dictamenes_1",
  "registro_reestructurados",
  "evaluacion_2",
  "dictamenes_2",
]);

// Etapas del Trabajo Terminal (Módulo 3). Son opcionales: el calendario del
// periodo se publica con las nueve de arriba y estas se capturan cuando la CATT
// tiene las fechas, antes o después de publicar. Entre ellas no se impone
// ningún orden: las fechas las decide el Secretario Ejecutivo.
export const ETAPAS_TT_CAL = Object.freeze([
  "publicacion_grupos",
  "entrega_reporte_acuse",
  "calificaciones_seguimiento",
  "presentaciones_ordinarias",
  "presentaciones_extraordinarias",
  "calificaciones_finales",
]);

// Fecha límite de la entrega del reporte final y el acuse: se lee siempre de
// la actividad con esta etapa en el calendario publicado del periodo del TT.
export const ETAPA_ENTREGA_TT = "entrega_reporte_acuse";

// Cierre de la captura de calificación de seguimiento y asistencia (HU-M3-05):
// el último día (`fin`, inclusive) de la actividad con esta etapa en el
// calendario publicado del periodo del TT.
export const ETAPA_CALIFICACIONES_SEGUIMIENTO = "calificaciones_seguimiento";

// Todas las etapas que acepta el calendario, en el orden en que se muestran.
export const TODAS_LAS_ETAPAS = Object.freeze([...ETAPAS, ...ETAPAS_TT_CAL]);

const fechaCatt = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City" });

export function hoyCatt() {
  return fechaCatt.format(new Date());
}

export async function obtenerEtapa(periodo, etapa, client = pool) {
  const { rows } = await client.query(
    `SELECT a.id, a.periodo, a.etapa, to_char(a.inicio, 'YYYY-MM-DD') AS inicio,
            to_char(a.fin, 'YYYY-MM-DD') AS fin, a.nota
       FROM calendario_actividades a JOIN calendario_periodo c USING (periodo)
      WHERE a.periodo = $1 AND a.etapa = $2 AND c.publicado_en IS NOT NULL`,
    [periodo, etapa],
  );
  return rows[0] ?? null;
}

export async function etapaAbierta(periodo, etapa, fecha = hoyCatt(), client = pool) {
  const actividad = await obtenerEtapa(periodo, etapa, client);
  return !actividad || (actividad.inicio <= fecha && fecha <= actividad.fin);
}

export class EtapaCerradaError extends Error {
  constructor(periodo, etapa) {
    super(`La etapa ${etapa} del periodo ${periodo} está fuera de su ventana en el calendario de la CATT`);
    this.status = 409;
  }
}

export async function exigirEtapaAbierta(periodo, etapa, fecha, client = pool) {
  if (process.env.CALENDARIO_ESTRICTO !== "true") return;
  if (!(await etapaAbierta(periodo, etapa, fecha, client))) {
    throw new EtapaCerradaError(periodo, etapa);
  }
}
