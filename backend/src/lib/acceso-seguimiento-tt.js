import { ROLES_STAFF, tieneRol } from "./roles.js";
import { ESTADO_BAJA, SQL_SEGUIMIENTO_TT } from "./trabajos-terminales.js";

// Las escrituras toman primero el bloqueo del TT. Así leen la asignación
// vigente después de cualquier reasignación que ya tenga el bloqueo.
export async function contextoSeguimientoTT(client, id, usuarioId, { bloquear = false } = {}) {
  if (bloquear) {
    const { rowCount } = await client.query("SELECT id FROM trabajos_terminales WHERE id = $1 FOR UPDATE", [id]);
    if (!rowCount) return null;
  }
  const { rows: [tt] } = await client.query(
    `SELECT t.id, t.periodo, t.estado, t.protocolo_id, seg.docente_id,
            EXISTS (SELECT 1 FROM protocolo_integrantes i WHERE i.protocolo_id = t.protocolo_id AND i.alumno_id = $2) AS integrante,
            EXISTS (SELECT 1 FROM protocolo_directores d WHERE d.protocolo_id = t.protocolo_id AND d.docente_id = $2) AS director,
            EXISTS (SELECT 1 FROM protocolo_sinodales s WHERE s.protocolo_id = t.protocolo_id AND s.docente_id = $2) AS sinodal
       FROM trabajos_terminales t
       ${SQL_SEGUIMIENTO_TT}
      WHERE t.id = $1`,
    [id, usuarioId],
  );
  return tt ?? null;
}

export function permisosSeguimientoTT(usuario, tt) {
  const docente = tt?.estado !== ESTADO_BAJA && tieneRol(usuario, "docente");
  return {
    catt: tieneRol(usuario, ...ROLES_STAFF),
    alumno: Boolean(tt?.integrante && tieneRol(usuario, "alumno")),
    participaEnEvaluacion: Boolean(docente && (tt?.director || tt?.sinodal)),
    profesorSeguimiento: Boolean(docente && tt?.docente_id === usuario.id),
  };
}

export const ERROR_TT_NO_VISIBLE = { status: 404, error: "El TT no existe" };

