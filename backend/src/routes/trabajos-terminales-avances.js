import { Router } from "express";
import { enTransaccion, pool } from "../db/index.js";
import { idPositivo, texto } from "../lib/acceso-documentos-tt.js";
import { ERROR_TT_NO_VISIBLE, contextoSeguimientoTT, permisosSeguimientoTT } from "../lib/acceso-seguimiento-tt.js";
import { ruta } from "../lib/ruta.js";
import { ESTADOS_TT_ACTIVOS } from "../lib/trabajos-terminales.js";

const router = Router();
const CAMPOS = "id, docente_id, to_char(fecha, 'YYYY-MM-DD') AS fecha, observaciones, creado_en, actualizado_en";

function puedeLeer(permisos) {
  return permisos.catt || permisos.alumno || permisos.participaEnEvaluacion;
}

function fechaValida(fecha) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || fecha.startsWith("0000")) return false;
  const fechaUTC = new Date(fecha);
  return Number.isFinite(fechaUTC.getTime()) && fechaUTC.toISOString().slice(0, 10) === fecha;
}

router.get("/:id/avances", ruta(async (req, res) => {
  const id = idPositivo(req.params.id);
  if (!id) return res.status(400).json({ error: "id debe ser un entero positivo" });
  const tt = await contextoSeguimientoTT(pool, id, req.usuario.id);
  if (!tt || !puedeLeer(permisosSeguimientoTT(req.usuario, tt))) return res.status(404).json({ error: ERROR_TT_NO_VISIBLE.error });
  const { rows } = await pool.query(
    `SELECT ${CAMPOS} FROM trabajos_terminales_avances WHERE tt_id = $1 ORDER BY fecha DESC, id DESC`, [id],
  );
  return res.json(rows);
}));

async function guardarAvance(req, res, editar) {
  const id = idPositivo(req.params.id);
  const avanceId = editar ? idPositivo(req.params.avanceId) : null;
  if (!id || (editar && !avanceId)) return res.status(400).json({ error: "Los identificadores deben ser enteros positivos" });

  const resultado = await enTransaccion(async (client) => {
    const tt = await contextoSeguimientoTT(client, id, req.usuario.id, { bloquear: true });
    const permisos = permisosSeguimientoTT(req.usuario, tt);
    if (!tt || !puedeLeer(permisos)) return ERROR_TT_NO_VISIBLE;
    if (!permisos.participaEnEvaluacion) return { status: 403, error: "Solo directores y sinodales pueden registrar avances" };
    if (!ESTADOS_TT_ACTIVOS.includes(tt.estado)) return { status: 409, error: "El TT no está activo" };

    const fecha = texto(req.body?.fecha);
    const observaciones = texto(req.body?.observaciones);
    if (!fechaValida(fecha)) return { status: 400, error: "fecha debe ser una fecha válida con formato YYYY-MM-DD" };
    if (!observaciones || observaciones.length > 2000) {
      return { status: 400, error: "observaciones debe tener de 1 a 2000 caracteres" };
    }
    if (editar) {
      const { rows: [avance] } = await client.query(
        "SELECT docente_id FROM trabajos_terminales_avances WHERE tt_id = $1 AND id = $2", [id, avanceId],
      );
      if (!avance) return { status: 404, error: "El avance no existe" };
      if (avance.docente_id !== req.usuario.id) return { status: 403, error: "Solo puedes editar tus avances" };
    }

    const { rows: [avance] } = editar
      ? await client.query(
        `UPDATE trabajos_terminales_avances SET fecha = $3, observaciones = $4, actualizado_en = now()
          WHERE tt_id = $1 AND id = $2 RETURNING ${CAMPOS}`, [id, avanceId, fecha, observaciones],
      )
      : await client.query(
        `INSERT INTO trabajos_terminales_avances (tt_id, docente_id, fecha, observaciones)
         VALUES ($1, $2, $3, $4) RETURNING ${CAMPOS}`, [id, req.usuario.id, fecha, observaciones],
      );
    return { status: editar ? 200 : 201, avance };
  });
  if (resultado.error) return res.status(resultado.status).json({ error: resultado.error });
  return res.status(resultado.status).json(resultado.avance);
}

router.post("/:id/avances", ruta((req, res) => guardarAvance(req, res, false)));
router.patch("/:id/avances/:avanceId", ruta((req, res) => guardarAvance(req, res, true)));

export default router;
