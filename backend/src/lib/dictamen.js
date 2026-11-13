import { registrarBitacora } from "./usuarios.js";

export const SINODALES_REQUERIDOS = 3;

export function dictamenFinal(dictamenes) {
  if (dictamenes.some((d) => d === "no_aprobado")) return "no_aprobado";
  if (dictamenes.length === SINODALES_REQUERIDOS && dictamenes.every((d) => d === "aprobado")) {
    return "aprobado";
  }
  return null;
}

// Filtro de cada modo de archivado sobre protocolo_sinodales (alias s).
const MODOS_ARCHIVO = {
  todas: "s.dictamen IS NOT NULL",
  no_aprobado: "s.dictamen = 'no_aprobado'",
};

// Archiva en protocolo_evaluaciones_historial las evaluaciones entregadas de
// un protocolo, con la ronda vigente (protocolos.ronda), y deja a esos
// sinodales sin dictamen para que vuelvan a evaluar.
//   modo "todas"        todas las evaluadas (cambio de título aprobado)
//   modo "no_aprobado"  solo las que rechazaron (reenvío, HU-23)
// `titulo` es el título que se evaluó; `solicitudId`, la solicitud de cambio
// de título que provocó el reinicio (o null). Con `docentes` solo archiva a
// esos sinodales (sustitución, PUT /:id/sinodales). Llamar antes de cambiar
// la ronda. Devuelve los docente_id archivados.
export async function archivarEvaluaciones(client, protocoloId, { modo, titulo, solicitudId = null, docentes = null }) {
  const filtro = MODOS_ARCHIVO[modo];
  if (!filtro) throw new Error(`modo de archivado desconocido: ${modo}`);
  const { rows } = await client.query(
    `INSERT INTO protocolo_evaluaciones_historial
       (protocolo_id, docente_id, dictamen, observaciones, evaluado_en, titulo, solicitud_id, ronda)
     SELECT s.protocolo_id, s.docente_id, s.dictamen, s.observaciones, s.evaluado_en, $2, $3, p.ronda
       FROM protocolo_sinodales s JOIN protocolos p ON p.id = s.protocolo_id
      WHERE s.protocolo_id = $1 AND ${filtro} AND ($4::int[] IS NULL OR s.docente_id = ANY($4))
      ORDER BY s.docente_id
     RETURNING docente_id`,
    [protocoloId, titulo, solicitudId, docentes],
  );
  const ids = rows.map((r) => r.docente_id);
  if (ids.length > 0) {
    await client.query(
      `UPDATE protocolo_sinodales
          SET dictamen = NULL, observaciones = NULL, evaluado_en = NULL
        WHERE protocolo_id = $1 AND docente_id = ANY($2)`,
      [protocoloId, ids],
    );
  }
  return ids;
}

// Guarda, si falta, la versión de la ronda 1: lo que se evaluó en la primera
// ronda (título y resumen actuales, sin archivo: el registro solo pide el
// visto bueno). Llamar antes de cambiar título o resumen al pasar a ronda 2.
export async function guardarVersionInicial(client, protocoloId) {
  await client.query(
    `INSERT INTO protocolo_versiones (protocolo_id, ronda, titulo, resumen, archivo, enviado_por, enviado_en)
     SELECT id, 1, titulo, resumen, NULL, alumno_id, creado_en FROM protocolos WHERE id = $1
     ON CONFLICT (protocolo_id, ronda) DO NOTHING`,
    [protocoloId],
  );
}

// Cierra como rechazadas las solicitudes pendientes de un protocolo que ya no
// las admite (aprobado o baja), con el motivo dado, y lo deja en la bitácora
// como rechazo automático.
async function cerrarSolicitudesPendientes(client, protocoloId, tabla, accion, motivo) {
  const { rows } = await client.query(
    `UPDATE ${tabla}
        SET estado = 'rechazada', resuelta_en = now(), observaciones_resolucion = $2
      WHERE protocolo_id = $1 AND estado = 'pendiente'
      RETURNING id`,
    [protocoloId, motivo],
  );
  for (const c of rows) {
    await registrarBitacora(client, null, accion, tabla, c.id, { protocolo_id: protocoloId, automatica: true });
  }
}

// Calcula el dictamen final con las evaluaciones vigentes y, si ya lo hay,
// cambia el estado. En la ronda 2 (tras corregir y reenviar, HU-23) un
// "no aprobado" es baja: no hay otra oportunidad.
export async function aplicarDictamen(client, protocoloId) {
  const { rows: prot } = await client.query(
    "SELECT estado, ronda FROM protocolos WHERE id = $1 FOR UPDATE",
    [protocoloId],
  );
  if (!prot[0]) return { estado: null, cambio: false };
  if (prot[0].estado !== "en_evaluacion") return { estado: prot[0].estado, cambio: false };
  const { ronda } = prot[0];

  const { rows } = await client.query(
    `SELECT docente_id, dictamen FROM protocolo_sinodales
      WHERE protocolo_id = $1 ORDER BY docente_id`,
    [protocoloId],
  );
  const final = dictamenFinal(rows.map((r) => r.dictamen));
  if (!final) return { estado: prot[0].estado, cambio: false };
  const estado = final === "no_aprobado" && ronda === 2 ? "baja" : final;

  await client.query("UPDATE protocolos SET estado = $1 WHERE id = $2", [estado, protocoloId]);
  await registrarBitacora(client, null, "dictamen_protocolo", "protocolos", protocoloId, {
    dictamen: final,
    ronda,
    estado,
    sinodales: rows.map((r) => ({ docente_id: r.docente_id, dictamen: r.dictamen })),
  });

  // Con el protocolo aprobado el título ya no puede cambiar (Art. 44): una
  // solicitud de cambio de título que siguiera pendiente se cierra sola, así
  // no queda "en revisión" sin que la CATT pueda aprobarla.
  if (estado === "aprobado") {
    await cerrarSolicitudesPendientes(
      client,
      protocoloId,
      "solicitudes_cambio_titulo",
      "rechazar_cambio_titulo",
      "Se cerró sola: el protocolo fue aprobado antes de resolverla y después de la aprobación el título ya no se puede cambiar (Art. 44).",
    );
  }
  // Con la baja el protocolo deja de existir para el proceso: ni el título ni
  // los directores pueden cambiar, así que lo pendiente se cierra igual.
  if (estado === "baja") {
    const motivo = "Se cerró sola: el protocolo causó baja (segundo dictamen no aprobado) antes de resolverla.";
    await cerrarSolicitudesPendientes(
      client,
      protocoloId,
      "solicitudes_cambio_titulo",
      "rechazar_cambio_titulo",
      motivo,
    );
    await cerrarSolicitudesPendientes(
      client,
      protocoloId,
      "solicitudes_cambio_director",
      "rechazar_cambio_director",
      motivo,
    );
  }
  return { estado, cambio: true };
}
