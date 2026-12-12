import { SQL_DIRECTORES } from "../routes/protocolos.js";
import { sqlIntegrantes } from "./equipo.js";
import { registrarBitacora } from "./usuarios.js";

// Módulo 3: TT inscrito (trabajos_terminales). Un protocolo aprobado se vuelve
// un TT por etapa; equipo, directores y sinodales se leen del protocolo.

export const ETAPAS_TT = ["TT-I", "TT-II", "TTR"];

// "baja" es un estado terminal que pone la CATT con un motivo; la fila se
// conserva. Los demás estados llegan con los módulos 3 (listo para presentar)
// y 4 (evaluación, cierre).
export const ESTADO_BAJA = "baja";
export const ESTADOS_TT = ["inscrito", ESTADO_BAJA];

// Estados en los que el equipo todavía tiene un TT en curso: mientras haya
// uno no se puede dar de alta otro. Cuando existan estados terminales
// (aprobado, reprobado definitivo, concluido) no van aquí; "baja" tampoco.
export const ESTADOS_TT_ACTIVOS = ["inscrito"];

export const MAX_MOTIVO_BAJA = 500;

// Tope de protocolos por alta por lote.
export const MAX_LOTE = 50;

// Mismo formato de periodo que valida routes/calendario.js y que usa el
// protocolo (p. ej. 2026-2 o 26-2); se guarda tal cual, sin normalizar.
export const FORMATO_PERIODO = /^[0-9]{2}([0-9]{2})?[-/][12]$/;

export const SELECT_FICHA_TT = `
  SELECT t.id, t.protocolo_id, t.etapa, t.periodo, t.estado, t.alta_en,
         t.baja_motivo, t.baja_en,
         (SELECT concat_ws(' ', ub.nombre, ub.apellido_paterno, ub.apellido_materno)
            FROM usuarios ub WHERE ub.id = t.baja_por) AS baja_por_nombre,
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

// Con publico = true (lo que ve el alumno) la baja trae solo la fecha: el
// motivo y quién la dio son del personal de la CATT.
export function serializarTT(r, { publico = false } = {}) {
  const baja =
    r.estado === ESTADO_BAJA
      ? publico
        ? { en: r.baja_en }
        : { motivo: r.baja_motivo, en: r.baja_en, por: r.baja_por_nombre ?? null }
      : null;
  return {
    id: r.id,
    protocolo_id: r.protocolo_id,
    titulo: r.titulo,
    etapa: r.etapa,
    periodo: r.periodo,
    estado: r.estado,
    alta_en: r.alta_en,
    baja,
    integrantes: r.integrantes ?? [],
    directores: r.directores ?? [],
    sinodales: r.sinodales ?? [],
  };
}

export async function obtenerTT(client, id) {
  const { rows } = await client.query(`${SELECT_FICHA_TT} WHERE t.id = $1`, [id]);
  return rows[0] ? serializarTT(rows[0]) : null;
}

// Alta del TT inscrito de un protocolo aprobado, dentro de la transacción de
// quien llama (el alta individual y cada protocolo del lote). Devuelve
// { status: 201, ficha } o { status, error } sin lanzar por reglas de negocio.
export async function darAltaTT(client, { protocoloId, etapa, periodoIndicado, usuarioId, detalle = {} }) {
  // El bloqueo del protocolo serializa dos altas simultáneas del mismo equipo.
  const { rows } = await client.query("SELECT id, estado, periodo FROM protocolos WHERE id = $1 FOR UPDATE", [
    protocoloId,
  ]);
  const protocolo = rows[0];
  if (!protocolo) return { status: 404, error: "El protocolo no existe" };
  if (protocolo.estado !== "aprobado") {
    return { status: 409, error: "Solo se puede dar de alta el TT de un protocolo aprobado" };
  }

  const { rows: activos } = await client.query(
    `SELECT 1
       FROM trabajos_terminales t
       JOIN protocolo_integrantes ti ON ti.protocolo_id = t.protocolo_id
      WHERE t.estado = ANY($2)
        AND ti.alumno_id IN (SELECT alumno_id FROM protocolo_integrantes WHERE protocolo_id = $1)
      LIMIT 1`,
    [protocoloId, ESTADOS_TT_ACTIVOS],
  );
  if (activos[0]) return { status: 409, error: "El equipo ya tiene un TT activo" };

  // Un TT en baja no cuenta: el equipo puede volver a inscribir esa etapa.
  const { rows: repetido } = await client.query(
    "SELECT 1 FROM trabajos_terminales WHERE protocolo_id = $1 AND etapa = $2 AND estado <> $3",
    [protocoloId, etapa, ESTADO_BAJA],
  );
  if (repetido[0]) return { status: 409, error: `Este protocolo ya tiene un TT en la etapa ${etapa}` };

  const periodo = periodoIndicado || protocolo.periodo;
  const { rows: nuevo } = await client.query(
    `INSERT INTO trabajos_terminales (protocolo_id, etapa, periodo, alta_por)
     VALUES ($1, $2, $3, $4)
     RETURNING id`,
    [protocoloId, etapa, periodo, usuarioId],
  );
  await registrarBitacora(client, usuarioId, "alta_trabajo_terminal", "trabajos_terminales", nuevo[0].id, {
    protocolo_id: protocoloId,
    etapa,
    periodo,
    ...detalle,
  });
  return { status: 201, ficha: await obtenerTT(client, nuevo[0].id) };
}
