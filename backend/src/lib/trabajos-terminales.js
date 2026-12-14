import { SQL_DIRECTORES } from "../routes/protocolos.js";
import { ETAPA_CALIFICACIONES_SEGUIMIENTO, ETAPA_ENTREGA_TT, hoyCatt } from "./calendario.js";
import { sqlIntegrantes } from "./equipo.js";
import { registrarBitacora } from "./usuarios.js";

// Módulo 3: TT inscrito (trabajos_terminales). Un protocolo aprobado se vuelve
// un TT por etapa; equipo, directores y sinodales se leen del protocolo.

export const ETAPAS_TT = ["TT-I", "TT-II", "TTR"];

// Estados del TT. La restricción de la base declara el conjunto completo del
// modelo (incluidos los del Módulo 4) y esta lista es su espejo; en el
// Módulo 3 solo se mueve entre inscrito, documentación entregada, listo para
// presentar, reprobado por incumplimiento y baja.
export const ESTADO_INSCRITO = "inscrito";
export const ESTADO_DOCUMENTACION = "documentacion_entregada";
export const ESTADO_LISTO = "listo_para_presentar";
export const ESTADO_INCUMPLIMIENTO = "reprobado_incumplimiento";
export const ESTADO_BAJA = "baja";

export const ESTADOS_TT = [
  ESTADO_INSCRITO,
  ESTADO_DOCUMENTACION,
  ESTADO_LISTO,
  "programado",
  "en_evaluacion",
  "calificacion_registrada",
  "aprobado",
  "no_acreditado_ordinario",
  "solicita_extraordinario",
  "evaluacion_extraordinaria",
  "reprobado_definitivo",
  "pendiente_documentos",
  "concluido",
  ESTADO_INCUMPLIMIENTO,
  "requiere_nuevo_protocolo",
  "requiere_ttr",
  ESTADO_BAJA,
];

// Estados en los que el equipo todavía tiene un TT en curso: mientras haya
// uno no se puede dar de alta otro. "baja" y "reprobado_incumplimiento" no van
// aquí porque dejan libre la etapa (ver ESTADOS_LIBERAN_ETAPA).
export const ESTADOS_TT_ACTIVOS = [ESTADO_INSCRITO, ESTADO_DOCUMENTACION, ESTADO_LISTO];

// Estados que liberan la etapa: el equipo puede volver a inscribirla. Es el
// mismo conjunto que excluye el índice único parcial de la base.
export const ESTADOS_LIBERAN_ETAPA = [ESTADO_BAJA, ESTADO_INCUMPLIMIENTO];

// Estados desde los que la CATT puede dar de baja un TT: los que siguen en
// curso. Uno reprobado por incumplimiento ya liberó la etapa y se resuelve con
// la resolución de casos no previstos, no con una baja.
export const ESTADOS_BAJA_PERMITIDA = ESTADOS_TT_ACTIVOS;

export const MAX_MOTIVO_BAJA = 500;

// Tope de protocolos por alta por lote.
export const MAX_LOTE = 50;

// Mismo formato de periodo que valida routes/calendario.js y que usa el
// protocolo (p. ej. 2026-2 o 26-2); se guarda tal cual, sin normalizar.
export const FORMATO_PERIODO = /^[0-9]{2}([0-9]{2})?[-/][12]$/;

export const SELECT_FICHA_TT = `
  SELECT t.id, t.protocolo_id, t.etapa, t.periodo, t.estado, t.alta_en,
         t.baja_motivo, t.baja_en,
         t.exento_vencimiento, t.incumplimiento_motivo, t.incumplimiento_en,
         t.grupo, t.profesor_seguimiento_id, t.seguimiento_asignado_en,
         (SELECT concat_ws(' ', up.nombre, up.apellido_paterno, up.apellido_materno)
            FROM usuarios up WHERE up.id = t.profesor_seguimiento_id) AS profesor_seguimiento_nombre,
         (SELECT to_char(a.fin, 'YYYY-MM-DD')
            FROM calendario_actividades a
            JOIN calendario_periodo c ON c.periodo = a.periodo
           WHERE a.periodo = t.periodo AND a.etapa = '${ETAPA_CALIFICACIONES_SEGUIMIENTO}'
             AND c.publicado_en IS NOT NULL) AS fecha_cierre_seguimiento,
         (SELECT count(*)::int FROM trabajos_terminales_avances av WHERE av.tt_id = t.id) AS avances_total,
         (SELECT to_char(a.fin, 'YYYY-MM-DD')
            FROM calendario_actividades a
            JOIN calendario_periodo c ON c.periodo = a.periodo
           WHERE a.periodo = t.periodo AND a.etapa = '${ETAPA_ENTREGA_TT}'
             AND c.publicado_en IS NOT NULL) AS fecha_limite_entrega,
         (SELECT count(*)::int FROM trabajos_terminales_entregas e WHERE e.tt_id = t.id) AS entregas_total,
         (SELECT json_build_object(
                   'id', e.id, 'numero', e.numero, 'estado', e.estado,
                   'subida_en', e.subida_en, 'revisada_en', e.revisada_en,
                   'rechazo_motivo', e.rechazo_motivo,
                   'reporte', json_build_object('nombre', e.reporte_nombre, 'bytes', e.reporte_bytes),
                   'acuse', json_build_object('nombre', e.acuse_nombre, 'bytes', e.acuse_bytes),
                   'vistos_buenos', COALESCE((
                     SELECT json_agg(
                              json_build_object(
                                'docente_id', vb.docente_id,
                                'nombre', concat_ws(' ', vu.nombre, vu.apellido_paterno, vu.apellido_materno),
                                'en', vb.creado_en)
                              ORDER BY vb.creado_en)
                       FROM trabajos_terminales_vistos_buenos vb
                       JOIN usuarios vu ON vu.id = vb.docente_id
                      WHERE vb.entrega_id = e.id), '[]'::json))
            FROM trabajos_terminales_entregas e
           WHERE e.tt_id = t.id
           ORDER BY e.numero DESC LIMIT 1) AS entrega,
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
  // El alumno puede subir mientras el TT sigue en inscrito y no pase la fecha
  // límite del Calendario; sin fecha publicada no se bloquea. Una resolución de
  // la CATT (art. 59) deja la entrega abierta aunque la fecha ya haya pasado.
  const fechaLimite = r.fecha_limite_entrega ?? null;
  const puedeEntregar =
    r.estado === ESTADO_INSCRITO && (!fechaLimite || hoyCatt() <= fechaLimite || r.exento_vencimiento === true);
  const cierre = r.fecha_cierre_seguimiento ?? null;
  return {
    id: r.id,
    protocolo_id: r.protocolo_id,
    titulo: r.titulo,
    etapa: r.etapa,
    periodo: r.periodo,
    estado: r.estado,
    alta_en: r.alta_en,
    baja,
    fecha_limite_entrega: fechaLimite,
    puede_entregar: puedeEntregar,
    plazo_extendido: r.exento_vencimiento === true,
    entregas_total: r.entregas_total ?? 0,
    entrega: r.entrega ?? null,
    // Grupo y profesor de seguimiento (HU-M3-03). `captura_abierta` dice si
    // todavía se puede capturar la calificación de seguimiento (HU-M3-05): el TT
    // sigue en curso y no ha pasado el cierre del Calendario; sin fecha
    // publicada no se bloquea.
    seguimiento: {
      grupo: r.grupo ?? null,
      profesor: r.profesor_seguimiento_id
        ? { id: r.profesor_seguimiento_id, nombre: r.profesor_seguimiento_nombre }
        : null,
      asignado_en: r.seguimiento_asignado_en ?? null,
      fecha_cierre: cierre,
      captura_abierta: ESTADOS_TT_ACTIVOS.includes(r.estado) && (!cierre || hoyCatt() <= cierre),
    },
    avances_total: r.avances_total ?? 0,
    incumplimiento:
      r.estado === ESTADO_INCUMPLIMIENTO ? { motivo: r.incumplimiento_motivo, en: r.incumplimiento_en } : null,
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

  // Un TT en baja o reprobado por incumplimiento no cuenta: el equipo puede
  // volver a inscribir esa etapa.
  const { rows: repetido } = await client.query(
    "SELECT 1 FROM trabajos_terminales WHERE protocolo_id = $1 AND etapa = $2 AND NOT (estado = ANY($3))",
    [protocoloId, etapa, ESTADOS_LIBERAN_ETAPA],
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
