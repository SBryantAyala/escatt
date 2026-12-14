import { pool } from "../db/index.js";
import { ROLES_STAFF, tieneRol } from "./roles.js";
import { ESTADO_DOCUMENTACION, ESTADO_INCUMPLIMIENTO, ESTADO_LISTO } from "./trabajos-terminales.js";

// Utilidades compartidas por las rutas de entrega y validación de la
// documentación del TT (Módulo 3).

export const texto = (v) => (typeof v === "string" ? v.trim() : "");

export function idPositivo(valor) {
  const n = Number(valor);
  return Number.isInteger(n) && n > 0 ? n : null;
}

export const SELECT_TT_BASICO = `
  SELECT t.id, t.protocolo_id, t.etapa, t.periodo, t.estado, t.exento_vencimiento,
         to_char(a.fin, 'YYYY-MM-DD') AS fecha_limite
    FROM trabajos_terminales t
    LEFT JOIN calendario_periodo c ON c.periodo = t.periodo AND c.publicado_en IS NOT NULL
    LEFT JOIN calendario_actividades a ON a.periodo = c.periodo AND a.etapa = 'entrega_reporte_acuse'`;

export const esIntegrante = (client, protocoloId, usuarioId) =>
  client
    .query("SELECT 1 FROM protocolo_integrantes WHERE protocolo_id = $1 AND alumno_id = $2", [protocoloId, usuarioId])
    .then((r) => r.rows.length > 0);

export const esDirector = (client, protocoloId, usuarioId) =>
  client
    .query("SELECT 1 FROM protocolo_directores WHERE protocolo_id = $1 AND docente_id = $2", [protocoloId, usuarioId])
    .then((r) => r.rows.length > 0);

// ¿Puede esta persona ver las entregas y descargar los PDF de este TT? El
// personal de la CATT, los integrantes del equipo y los directores del
// protocolo. Cualquier otra persona, no.
export async function puedeVerEntregas(client, usuario, tt) {
  if (tieneRol(usuario, ...ROLES_STAFF)) return true;
  if (tieneRol(usuario, "alumno") && (await esIntegrante(client, tt.protocolo_id, usuario.id))) return true;
  if (tieneRol(usuario, "docente") && (await esDirector(client, tt.protocolo_id, usuario.id))) return true;
  return false;
}

export const MENSAJE_ESTADO_ENTREGA = {
  [ESTADO_DOCUMENTACION]: "La documentación ya está entregada y en revisión de la CATT",
  [ESTADO_LISTO]: "La documentación ya fue validada: el TT está listo para presentar",
  [ESTADO_INCUMPLIMIENTO]: "El plazo de entrega venció y el TT reprobó por incumplimiento",
};

