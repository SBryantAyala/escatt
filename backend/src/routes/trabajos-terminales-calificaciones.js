import { Router } from "express";

import { enTransaccion, pool } from "../db/index.js";
import { requiereRol } from "../lib/auth.js";
import { idPositivo } from "../lib/acceso-documentos-tt.js";
import { ETAPA_CALIFICACIONES_SEGUIMIENTO, hoyCatt } from "../lib/calendario.js";
import { ROLES_STAFF, tieneRol } from "../lib/roles.js";
import { ruta } from "../lib/ruta.js";
import { ESTADOS_TT_ACTIVOS } from "../lib/trabajos-terminales.js";
import { registrarBitacora } from "../lib/usuarios.js";

// Módulo 3: calificación de seguimiento (0,0 a 10,0) y asistencia (0 a 100) por
// alumno (HU-M3-05). Solo la captura el profesor de seguimiento asignado al TT,
// hasta el cierre. Aquí no se calcula la calificación semestral (otra historia).
//
// Cierre: la captura está abierta mientras el TT sigue en curso y no haya pasado
// el último día (`fin`, inclusive) de la etapa «calificaciones de seguimiento»
// del Calendario publicado del periodo del TT. Sin fecha publicada no se
// bloquea, igual que la entrega de documentos.
const router = Router();

const SELECT_TT = `
  SELECT t.id, t.protocolo_id, t.etapa, t.periodo, t.estado, t.profesor_seguimiento_id,
         (SELECT to_char(a.fin, 'YYYY-MM-DD')
            FROM calendario_actividades a
            JOIN calendario_periodo c ON c.periodo = a.periodo
           WHERE a.periodo = t.periodo AND a.etapa = '${ETAPA_CALIFICACIONES_SEGUIMIENTO}'
             AND c.publicado_en IS NOT NULL) AS fecha_cierre
    FROM trabajos_terminales t WHERE t.id = $1`;

const motivoCierre = (tt) => {
  if (!ESTADOS_TT_ACTIVOS.includes(tt.estado)) return "Solo se capturan calificaciones de un TT en curso";
  if (tt.fecha_cierre && hoyCatt() > tt.fecha_cierre) {
    return `La captura de calificaciones de seguimiento cerró el ${tt.fecha_cierre}`;
  }
  return null;
};

async function leerEquipo(client, ttId) {
  const { rows } = await client.query(
    `SELECT a.usuario_id AS alumno_id, a.boleta,
            concat_ws(' ', u.nombre, u.apellido_paterno, u.apellido_materno) AS nombre,
            s.calificacion, s.asistencia, s.actualizada_en
       FROM trabajos_terminales t
       JOIN protocolo_integrantes pi ON pi.protocolo_id = t.protocolo_id
       JOIN alumnos a ON a.usuario_id = pi.alumno_id
       JOIN usuarios u ON u.id = a.usuario_id
       LEFT JOIN trabajos_terminales_seguimiento s ON s.tt_id = t.id AND s.alumno_id = a.usuario_id
      WHERE t.id = $1
      ORDER BY u.apellido_paterno, u.apellido_materno, u.nombre`,
    [ttId],
  );
  return rows.map((r) => ({
    alumno_id: r.alumno_id,
    nombre: r.nombre,
    boleta: r.boleta,
    calificacion: r.calificacion === null ? null : Number(r.calificacion),
    asistencia: r.asistencia,
    actualizada_en: r.actualizada_en,
  }));
}

async function respuesta(client, tt) {
  const cierre = motivoCierre(tt);
  return {
    tt_id: tt.id,
    etapa: tt.etapa,
    periodo: tt.periodo,
    fecha_cierre: tt.fecha_cierre ?? null,
    captura_abierta: cierre === null,
    alumnos: await leerEquipo(client, tt.id),
  };
}

// Número decimal con coma o punto ("8,5"). Devuelve NaN si no es un número.
function leerNumero(valor) {
  if (typeof valor === "number") return valor;
  if (typeof valor === "string" && /^\d+([.,]\d+)?$/.test(valor.trim())) return Number(valor.trim().replace(",", "."));
  return Number.NaN;
}

// Valida todas las filas antes de guardar nada: fuera de rango no se guarda.
function leerCalificaciones(lista, integrantes) {
  if (!Array.isArray(lista) || lista.length === 0) {
    return { error: "calificaciones debe ser una lista con al menos un alumno" };
  }
  const porId = new Map(integrantes.map((i) => [i.alumno_id, i]));
  const vistos = new Set();
  const filas = [];
  for (const fila of lista) {
    const alumnoId = idPositivo(fila?.alumno_id);
    const alumno = alumnoId ? porId.get(alumnoId) : null;
    if (!alumno) return { error: "Cada fila debe ser de un alumno del equipo del TT" };
    if (vistos.has(alumnoId)) return { error: `El alumno ${alumno.nombre} aparece más de una vez` };
    vistos.add(alumnoId);

    const tieneCal = fila.calificacion !== undefined;
    const tieneAsis = fila.asistencia !== undefined;
    if (!tieneCal && !tieneAsis) return { error: `Indica la calificación o la asistencia de ${alumno.nombre}` };

    let calificacion;
    if (tieneCal) {
      const n = leerNumero(fila.calificacion);
      if (!Number.isFinite(n) || n < 0 || n > 10) {
        return { error: `La calificación de ${alumno.nombre} debe estar entre 0,0 y 10,0` };
      }
      if (Math.abs(n * 10 - Math.round(n * 10)) > 1e-9) {
        return { error: `La calificación de ${alumno.nombre} admite un solo decimal` };
      }
      calificacion = Math.round(n * 10) / 10;
    }
    let asistencia;
    if (tieneAsis) {
      const n = leerNumero(fila.asistencia);
      if (!Number.isInteger(n) || n < 0 || n > 100) {
        return { error: `La asistencia de ${alumno.nombre} debe ser un número entero entre 0 y 100` };
      }
      asistencia = n;
    }
    filas.push({ alumno, calificacion, asistencia });
  }
  return { filas };
}

// GET /api/trabajos-terminales/:id/calificaciones-seguimiento
//   Calificación y asistencia de cada alumno del equipo, y si la captura sigue
//   abierta. Lo ven el profesor de seguimiento del TT y el personal de la CATT;
//   los alumnos no (las calificaciones se publican por otra vía).
router.get(
  "/:id/calificaciones-seguimiento",
  ruta(async (req, res) => {
    const id = idPositivo(req.params.id);
    if (!id) return res.status(400).json({ error: "id debe ser un número entero positivo" });
    const { rows } = await pool.query(SELECT_TT, [id]);
    const tt = rows[0];
    const esProfesor = tt && tt.profesor_seguimiento_id === req.usuario.id;
    if (!tt || !(esProfesor || tieneRol(req.usuario, ...ROLES_STAFF))) {
      return res.status(404).json({ error: "El TT no existe" });
    }
    res.json(await respuesta(pool, tt));
  }),
);

// PUT /api/trabajos-terminales/:id/calificaciones-seguimiento
//   { calificaciones: [{ alumno_id, calificacion?, asistencia? }] }
//   Captura o corrige (solo el profesor de seguimiento asignado, antes del
//   cierre). Lo que no se manda no se toca. Todo o nada: una fila inválida
//   rechaza la petición completa. Los cambios quedan en la bitácora.
router.put(
  "/:id/calificaciones-seguimiento",
  requiereRol("docente"),
  ruta(async (req, res) => {
    const id = idPositivo(req.params.id);
    if (!id) return res.status(400).json({ error: "id debe ser un número entero positivo" });

    const r = await enTransaccion(async (client) => {
      const { rows } = await client.query(`${SELECT_TT} FOR UPDATE OF t`, [id]);
      const tt = rows[0];
      if (!tt) return { status: 404, error: "El TT no existe" };
      if (tt.profesor_seguimiento_id !== req.usuario.id) {
        return { status: 403, error: "Solo el profesor de seguimiento asignado puede capturar la calificación" };
      }
      const cerrada = motivoCierre(tt);
      if (cerrada) return { status: 409, error: cerrada };

      const actuales = await leerEquipo(client, id);
      const leidas = leerCalificaciones((req.body ?? {}).calificaciones, actuales);
      if (leidas.error) return { status: 400, error: leidas.error };

      const cambios = [];
      for (const { alumno, calificacion, asistencia } of leidas.filas) {
        const nuevaCal = calificacion === undefined ? alumno.calificacion : calificacion;
        const nuevaAsis = asistencia === undefined ? alumno.asistencia : asistencia;
        if (nuevaCal === alumno.calificacion && nuevaAsis === alumno.asistencia) continue;
        await client.query(
          `INSERT INTO trabajos_terminales_seguimiento (tt_id, alumno_id, calificacion, asistencia, capturada_por)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (tt_id, alumno_id) DO UPDATE
             SET calificacion = EXCLUDED.calificacion, asistencia = EXCLUDED.asistencia,
                 capturada_por = EXCLUDED.capturada_por, actualizada_en = now()`,
          [id, alumno.alumno_id, nuevaCal, nuevaAsis, req.usuario.id],
        );
        cambios.push({
          alumno_id: alumno.alumno_id,
          calificacion_anterior: alumno.calificacion,
          calificacion: nuevaCal,
          asistencia_anterior: alumno.asistencia,
          asistencia: nuevaAsis,
        });
      }
      if (cambios.length > 0) {
        await registrarBitacora(client, req.usuario.id, "capturar_seguimiento_tt", "trabajos_terminales", id, {
          protocolo_id: tt.protocolo_id,
          etapa: tt.etapa,
          cambios,
        });
      }
      return { status: 200, datos: await respuesta(client, tt) };
    });
    if (r.error) return res.status(r.status).json({ error: r.error });
    return res.json(r.datos);
  }),
);

export default router;
