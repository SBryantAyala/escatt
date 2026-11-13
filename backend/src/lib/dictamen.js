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

export async function aplicarDictamen(client, protocoloId) {
  const { rows: prot } = await client.query(
    "SELECT estado FROM protocolos WHERE id = $1 FOR UPDATE",
    [protocoloId],
  );
  if (!prot[0]) return { estado: null, cambio: false };
  if (prot[0].estado !== "en_evaluacion") return { estado: prot[0].estado, cambio: false };

  const { rows } = await client.query(
    `SELECT docente_id, dictamen FROM protocolo_sinodales
      WHERE protocolo_id = $1 ORDER BY docente_id`,
    [protocoloId],
  );
  const final = dictamenFinal(rows.map((r) => r.dictamen));
  if (!final) return { estado: prot[0].estado, cambio: false };

  await client.query("UPDATE protocolos SET estado = $1 WHERE id = $2", [final, protocoloId]);
  await registrarBitacora(client, null, "dictamen_protocolo", "protocolos", protocoloId, {
    dictamen: final,
    sinodales: rows.map((r) => ({ docente_id: r.docente_id, dictamen: r.dictamen })),
  });

  // Con el protocolo aprobado el título ya no puede cambiar (Art. 44): una
  // solicitud de cambio de título que siguiera pendiente se cierra sola, así
  // no queda "en revisión" sin que la CATT pueda aprobarla.
  if (final === "aprobado") {
    const { rows: cerradas } = await client.query(
      `UPDATE solicitudes_cambio_titulo
          SET estado = 'rechazada', resuelta_en = now(), observaciones_resolucion = $2
        WHERE protocolo_id = $1 AND estado = 'pendiente'
        RETURNING id`,
      [
        protocoloId,
        "Se cerró sola: el protocolo fue aprobado antes de resolverla y después de la aprobación el título ya no se puede cambiar (Art. 44).",
      ],
    );
    for (const c of cerradas) {
      await registrarBitacora(client, null, "rechazar_cambio_titulo", "solicitudes_cambio_titulo", c.id, {
        protocolo_id: protocoloId,
        automatica: true,
      });
    }
  }
  return { estado: final, cambio: true };
}
