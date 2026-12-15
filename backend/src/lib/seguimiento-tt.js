import { ESTADOS_TT_ACTIVOS, MAX_MOTIVO_BAJA, obtenerTT } from "./trabajos-terminales.js";
import { registrarBitacora } from "./usuarios.js";

// Seguimiento del TT (Módulo 3, parte 5): grupo y profesor de seguimiento
// (HU-M3-03) y los permisos de lectura que comparten avances (HU-M3-04),
// calificación de seguimiento (HU-M3-05) y la consulta de los docentes
// (HU-M3-11).

// Tope del motivo de una reasignación y de las observaciones de una reunión.
export const MAX_MOTIVO_SEGUIMIENTO = MAX_MOTIVO_BAJA;
export const MAX_OBSERVACIONES_AVANCE = 2000;

// El grupo se guarda en mayúsculas (5CM1, 6CV2…). Se acepta cualquier clave
// corta de letras y números para no rechazar un grupo real que no se conoce.
export const FORMATO_GRUPO = /^[A-Z0-9]{2,10}$/;

export function normalizarGrupo(valor) {
  return typeof valor === "string" ? valor.trim().toUpperCase() : "";
}

// ¿El docente puede ser profesor de seguimiento? Cualquier docente con la
// cuenta activa: puede ser el director del equipo, un sinodal u otro docente.
export async function docenteAsignable(client, docenteId) {
  const { rows } = await client.query(
    `SELECT u.id, concat_ws(' ', u.nombre, u.apellido_paterno, u.apellido_materno) AS nombre
       FROM docentes d
       JOIN usuarios u ON u.id = d.usuario_id
      WHERE d.usuario_id = $1 AND u.estado = 'activa'`,
    [docenteId],
  );
  return rows[0] ?? null;
}

// Asigna (o reasigna) grupo y profesor de seguimiento a un TT, dentro de la
// transacción de quien llama (la individual y cada TT del lote). No lanza por
// reglas de negocio: devuelve { status, error } o { status: 200|201, ficha }.
// La primera asignación no pide motivo; cambiar una ya hecha sí.
export async function asignarSeguimiento(client, { ttId, grupo, profesorId, motivo, usuarioId, lote = false }) {
  const { rows } = await client.query(
    `SELECT id, protocolo_id, etapa, estado, grupo, profesor_seguimiento_id
       FROM trabajos_terminales WHERE id = $1 FOR UPDATE`,
    [ttId],
  );
  const tt = rows[0];
  if (!tt) return { status: 404, error: "El TT no existe" };
  if (!ESTADOS_TT_ACTIVOS.includes(tt.estado)) {
    return { status: 409, error: "Solo se asigna el seguimiento de un TT en curso" };
  }

  const reasignacion = tt.grupo !== null;
  if (reasignacion && tt.grupo === grupo && tt.profesor_seguimiento_id === profesorId) {
    return { status: 409, error: "El TT ya tiene ese grupo y ese profesor de seguimiento" };
  }
  if (reasignacion && !motivo) {
    return { status: 400, error: "El motivo de la reasignación es obligatorio" };
  }

  await client.query(
    `UPDATE trabajos_terminales
        SET grupo = $2, profesor_seguimiento_id = $3,
            seguimiento_asignado_por = $4, seguimiento_asignado_en = now()
      WHERE id = $1`,
    [ttId, grupo, profesorId, usuarioId],
  );
  await registrarBitacora(
    client,
    usuarioId,
    reasignacion ? "reasignar_seguimiento_tt" : "asignar_seguimiento_tt",
    "trabajos_terminales",
    ttId,
    {
      protocolo_id: tt.protocolo_id,
      etapa: tt.etapa,
      grupo,
      profesor_id: profesorId,
      ...(reasignacion ? { grupo_anterior: tt.grupo, profesor_anterior_id: tt.profesor_seguimiento_id } : {}),
      ...(motivo ? { motivo } : {}),
      ...(lote ? { lote: true } : {}),
    },
  );
  return { status: reasignacion ? 200 : 201, ficha: await obtenerTT(client, ttId) };
}

// Lectura de un TT por la persona que consulta: qué papel tiene en él. Sirve
// para decidir quién ve avances y calificaciones. `null` = no lo ve.
export async function papelesEnTT(client, usuario, tt) {
  const { rows } = await client.query(
    `SELECT
       EXISTS (SELECT 1 FROM protocolo_integrantes WHERE protocolo_id = $1 AND alumno_id = $2) AS integrante,
       EXISTS (SELECT 1 FROM protocolo_directores WHERE protocolo_id = $1 AND docente_id = $2) AS director,
       EXISTS (SELECT 1 FROM protocolo_sinodales WHERE protocolo_id = $1 AND docente_id = $2) AS sinodal,
       EXISTS (SELECT 1 FROM trabajos_terminales WHERE id = $3 AND profesor_seguimiento_id = $2) AS profesor`,
    [tt.protocolo_id, usuario.id, tt.id],
  );
  return rows[0];
}
