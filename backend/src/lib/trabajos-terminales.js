import { SQL_DIRECTORES } from "../routes/protocolos.js";
import { sqlIntegrantes } from "./equipo.js";

// Módulo 3: TT inscrito (trabajos_terminales). Un protocolo aprobado se vuelve
// un TT por etapa; equipo, directores y sinodales se leen del protocolo.

export const ETAPAS_TT = ["TT-I", "TT-II", "TTR"];

// Por ahora una etapa solo puede estar "inscrito". Los demás estados llegan
// con los módulos 3 (listo para presentar) y 4 (evaluación, cierre).
export const ESTADOS_TT = ["inscrito"];

// Estados en los que el equipo todavía tiene un TT en curso: mientras haya
// uno no se puede dar de alta otro. Cuando existan estados terminales
// (aprobado, reprobado definitivo, concluido) no van aquí.
export const ESTADOS_TT_ACTIVOS = ["inscrito"];

// Mismo formato de periodo que valida routes/calendario.js y que usa el
// protocolo (p. ej. 2026-2 o 26-2); se guarda tal cual, sin normalizar.
export const FORMATO_PERIODO = /^[0-9]{2}([0-9]{2})?[-/][12]$/;

export const SELECT_FICHA_TT = `
  SELECT t.id, t.protocolo_id, t.etapa, t.periodo, t.estado, t.alta_en,
         p.titulo,
         ${SQL_DIRECTORES} AS directores,
         (SELECT json_agg(
                   json_build_object(
                     'id', s.docente_id,
                     'nombre', concat_ws(' ', su.nombre, su.apellido_paterno, su.apellido_materno))
                   ORDER BY su.apellido_paterno, su.nombre)
            FROM protocolo_sinodales s
            JOIN usuarios su ON su.id = s.docente_id
           WHERE s.protocolo_id = p.id) AS sinodales,
         ${sqlIntegrantes("p")}
    FROM trabajos_terminales t
    JOIN protocolos p ON p.id = t.protocolo_id
`;

export function serializarTT(r) {
  return {
    id: r.id,
    protocolo_id: r.protocolo_id,
    titulo: r.titulo,
    etapa: r.etapa,
    periodo: r.periodo,
    estado: r.estado,
    alta_en: r.alta_en,
    integrantes: r.integrantes ?? [],
    directores: r.directores ?? [],
    sinodales: r.sinodales ?? [],
  };
}

export async function obtenerTT(client, id) {
  const { rows } = await client.query(`${SELECT_FICHA_TT} WHERE t.id = $1`, [id]);
  return rows[0] ? serializarTT(rows[0]) : null;
}
