import { Router } from "express";
import { enTransaccion, pool } from "../db/index.js";
import { esIntegrante, idPositivo, texto } from "../lib/acceso-documentos-tt.js";
import { ERROR_TT_NO_VISIBLE, contextoSeguimientoTT, permisosSeguimientoTT } from "../lib/acceso-seguimiento-tt.js";
import { hoyCatt, obtenerEtapa } from "../lib/calendario.js";
import { tieneRol } from "../lib/roles.js";
import { ruta } from "../lib/ruta.js";
import { ESTADO_BAJA } from "../lib/trabajos-terminales.js";
import { registrarBitacora } from "../lib/usuarios.js";

const router = Router();
const TABLA = "trabajos_terminales_calificaciones_seguimiento";
const CAMPOS = "alumno_id, calificacion::float8, asistencia::float8, actualizado_en";

async function plazo(client, periodo) {
  const actividad = await obtenerEtapa(periodo, "calificaciones_seguimiento", client);
  const fecha_limite = actividad?.fin ?? null;
  return { fecha_limite, cerrada: Boolean(fecha_limite && hoyCatt() > fecha_limite) };
}

function puedeLeer(p) {
  return p.catt || p.alumno || p.profesorSeguimiento;
}

router.get("/:id/calificaciones-seguimiento", ruta(async (req, res) => {
  const id = idPositivo(req.params.id);
  if (!id) return res.status(400).json({ error: "id debe ser un entero positivo" });
  const tt = await contextoSeguimientoTT(pool, id, req.usuario.id);
  const permisos = permisosSeguimientoTT(req.usuario, tt);
  if (!tt || !puedeLeer(permisos)) return res.status(404).json({ error: ERROR_TT_NO_VISIBLE.error });

  const filtroAlumno = permisos.catt || permisos.profesorSeguimiento ? null : req.usuario.id;
  const { rows } = await pool.query(
    `SELECT ${CAMPOS} FROM ${TABLA} c
      WHERE c.tt_id = $1 AND ($2::integer IS NULL OR c.alumno_id = $2)
        AND EXISTS (
          SELECT 1 FROM protocolo_integrantes i WHERE i.protocolo_id = $3 AND i.alumno_id = c.alumno_id
        )
      ORDER BY c.alumno_id`,
    [id, filtroAlumno, tt.protocolo_id],
  );
  return res.json({ ...await plazo(pool, tt.periodo), calificaciones: rows });
}));

router.put("/:id/calificaciones-seguimiento/:alumnoId", ruta(async (req, res) => {
  const id = idPositivo(req.params.id);
  const alumnoId = idPositivo(req.params.alumnoId);
  if (!id || !alumnoId) return res.status(400).json({ error: "Los identificadores deben ser enteros positivos" });

  const resultado = await enTransaccion(async (client) => {
    const tt = await contextoSeguimientoTT(client, id, req.usuario.id, { bloquear: true });
    const permisos = permisosSeguimientoTT(req.usuario, tt);
    if (!tt || !puedeLeer(permisos)) return ERROR_TT_NO_VISIBLE;
    const ejecutivo = tieneRol(req.usuario, "catt_ejecutivo");
    if (!permisos.profesorSeguimiento && !ejecutivo) {
      return { status: 403, error: "Solo el profesor de seguimiento puede capturar" };
    }
    if (tt.estado === ESTADO_BAJA) return { status: 409, error: "El TT está en baja" };

    const { cerrada } = await plazo(client, tt.periodo);
    if (cerrada && !ejecutivo) return { status: 409, error: "La captura de seguimiento ya cerró" };
    if (!cerrada && !permisos.profesorSeguimiento) {
      return { status: 403, error: "Mientras la captura está abierta solo puede guardar el profesor de seguimiento" };
    }

    const { calificacion, asistencia, motivo } = req.body ?? {};
    if (!Number.isFinite(calificacion) || calificacion < 0 || calificacion > 10) {
      return { status: 400, error: "calificacion debe ser un número de 0 a 10" };
    }
    if (!Number.isFinite(asistencia) || asistencia < 0 || asistencia > 100) {
      return { status: 400, error: "asistencia debe ser un número de 0 a 100" };
    }
    const justificacion = texto(motivo);
    if (cerrada && (!justificacion || justificacion.length > 500)) {
      return { status: 400, error: "La captura después del cierre requiere un motivo de 1 a 500 caracteres" };
    }
    if (!(await esIntegrante(client, tt.protocolo_id, alumnoId))) {
      return { status: 404, error: "El alumno no pertenece al equipo del TT" };
    }

    const { rows: [anterior] } = await client.query(
      `SELECT calificacion::float8, asistencia::float8 FROM ${TABLA} WHERE tt_id = $1 AND alumno_id = $2`,
      [id, alumnoId],
    );
    const { rows: [registro] } = await client.query(
      `INSERT INTO ${TABLA} (tt_id, alumno_id, calificacion, asistencia)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (tt_id, alumno_id) DO UPDATE
          SET calificacion = EXCLUDED.calificacion, asistencia = EXCLUDED.asistencia, actualizado_en = now()
       RETURNING ${CAMPOS}`,
      [id, alumnoId, calificacion, asistencia],
    );
    await registrarBitacora(client, req.usuario.id, "guardar_calificacion_seguimiento_tt", "trabajos_terminales", id, {
      alumno_id: alumnoId,
      anterior: anterior ?? null,
      nuevo: { calificacion, asistencia },
      despues_del_cierre: cerrada,
      motivo: cerrada ? justificacion : null,
    });
    return { registro };
  });
  if (resultado.error) return res.status(resultado.status).json({ error: resultado.error });
  return res.json(resultado.registro);
}));

export default router;
