import { Router } from "express";

import { enTransaccion, pool } from "../db/index.js";
import { autenticar, exigeCambioResuelto, requiereRol } from "../lib/auth.js";
import {
  MAX_ESPACIO,
  MAX_MOTIVO_SUSTITUCION,
  MAX_SOLICITUD_EXT,
  generarPdfActaEvaluacion,
  iniciarSesionEvaluacion,
  obtenerDetalleEvaluacion,
  programarPresentacion,
  registrarCalificacionJurado,
  registrarDocumentosCierreTT,
  registrarSeguimientoIntegrantes,
  solicitarExtraordinarioTT,
  sustituirSinodalTT,
  validarInglesCurricularAlumno,
} from "../lib/evaluacion-tt.js";
import { ROLES_GESTION, ROLES_STAFF, tieneRol } from "../lib/roles.js";
import { ruta } from "../lib/ruta.js";
import { SELECT_FICHA_TT, serializarTT } from "../lib/trabajos-terminales.js";

const router = Router();
router.use(autenticar, exigeCambioResuelto);

const texto = (v) => (typeof v === "string" ? v.trim() : "");

function idPositivo(valor) {
  const n = Number(valor);
  return Number.isInteger(n) && n > 0 ? n : null;
}

const FECHA_ISO = /^\d{4}-\d{2}-\d{2}$/;
const HORA_HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

// GET /api/evaluacion-tt/mis-asignaciones
router.get(
  "/mis-asignaciones",
  requiereRol("docente"),
  ruta(async (req, res) => {
    const docenteId = req.usuario.id;
    const { rows } = await pool.query(
      `${SELECT_FICHA_TT}
        WHERE EXISTS (
                SELECT 1 FROM protocolo_directores pd
                 WHERE pd.protocolo_id = p.id AND pd.docente_id = $1
              )
           OR EXISTS (
                SELECT 1 FROM protocolo_sinodales ps
                 WHERE ps.protocolo_id = p.id AND ps.docente_id = $1
              )
        ORDER BY t.alta_en DESC, t.id DESC`,
      [docenteId],
    );

    const salida = [];
    for (const r of rows) {
      const base = serializarTT(r);
      const { rows: evals } = await pool.query(
        `SELECT e.id, e.tipo, to_char(e.fecha, 'YYYY-MM-DD') AS fecha,
                to_char(e.hora, 'HH24:MI') AS hora, e.espacio,
                e.moderador_id, e.quorum_confirmado, e.iniciada_en, e.cerrada_en,
                concat_ws(' ', u.nombre, u.apellido_paterno, u.apellido_materno) AS moderador_nombre
           FROM tt_evaluaciones e
           JOIN usuarios u ON u.id = e.moderador_id
          WHERE e.tt_id = $1
          ORDER BY CASE e.tipo WHEN 'ordinaria' THEN 1 ELSE 2 END DESC
          LIMIT 1`,
        [base.id],
      );
      const ev = evals[0] ?? null;
      salida.push({
        ...base,
        evaluacion_actual: ev,
        mi_funcion: {
          es_director: base.directores.some((d) => d.id === docenteId),
          es_sinodal: base.sinodales.some((s) => s.id === docenteId),
          es_moderador: ev?.moderador_id === docenteId,
        },
      });
    }
    res.json(salida);
  }),
);

// GET /api/evaluacion-tt/:ttId
router.get(
  "/:ttId",
  ruta(async (req, res) => {
    const ttId = idPositivo(req.params.ttId);
    if (!ttId) return res.status(400).json({ error: "ttId debe ser un entero positivo" });

    const detalle = await obtenerDetalleEvaluacion(pool, ttId);
    if (!detalle) return res.status(404).json({ error: "El Trabajo Terminal no existe" });

    const uid = req.usuario.id;
    const esStaff = tieneRol(req.usuario, ...ROLES_STAFF);
    const esIntegrante = detalle.integrantes.some((i) => i.id === uid);
    const esJurado =
      detalle.directores.some((d) => d.id === uid) || detalle.sinodales.some((s) => s.id === uid);

    if (!esStaff && !esIntegrante && !esJurado) {
      return res.status(403).json({ error: "No tienes permiso para consultar este Trabajo Terminal" });
    }

    res.json(detalle);
  }),
);

// POST /api/evaluacion-tt/:ttId/programar (HU-M4-01)
router.post(
  "/:ttId/programar",
  requiereRol("catt_ejecutivo"),
  ruta(async (req, res) => {
    const ttId = idPositivo(req.params.ttId);
    if (!ttId) return res.status(400).json({ error: "ttId debe ser un entero positivo" });

    const cuerpo = req.body ?? {};
    const fecha = texto(cuerpo.fecha);
    const hora = texto(cuerpo.hora);
    const espacio = texto(cuerpo.espacio);
    const moderadorId = idPositivo(cuerpo.moderador_id);

    if (!FECHA_ISO.test(fecha) || Number.isNaN(Date.parse(`${fecha}T00:00:00Z`))) {
      return res.status(400).json({ error: "La fecha debe tener formato YYYY-MM-DD válido" });
    }
    if (!HORA_HHMM.test(hora)) {
      return res.status(400).json({ error: "La hora debe tener formato HH:MM (24 horas)" });
    }
    if (!espacio || espacio.length > MAX_ESPACIO) {
      return res.status(400).json({ error: `El espacio es obligatorio (máximo ${MAX_ESPACIO} caracteres)` });
    }
    if (!moderadorId) {
      return res.status(400).json({ error: "moderador_id debe ser un entero positivo" });
    }

    const r = await enTransaccion((client) =>
      programarPresentacion(client, {
        ttId,
        fecha,
        hora,
        espacio,
        moderadorId,
        usuarioId: req.usuario.id,
      }),
    );

    if (r.error) return res.status(r.status).json({ error: r.error });
    return res.json({ ...r.ficha, advertencia: r.advertencia });
  }),
);

// POST /api/evaluacion-tt/:ttId/sustituir-sinodal (HU-M4-02)
router.post(
  "/:ttId/sustituir-sinodal",
  requiereRol("catt_ejecutivo"),
  ruta(async (req, res) => {
    const ttId = idPositivo(req.params.ttId);
    if (!ttId) return res.status(400).json({ error: "ttId debe ser un entero positivo" });

    const cuerpo = req.body ?? {};
    const sinodalAnteriorId = idPositivo(cuerpo.sinodal_anterior_id);
    const sinodalNuevoId = idPositivo(cuerpo.sinodal_nuevo_id);
    const nuevoModeradorId =
      cuerpo.nuevo_moderador_id == null ? null : idPositivo(cuerpo.nuevo_moderador_id);
    const motivo = texto(cuerpo.motivo);

    if (!sinodalAnteriorId || !sinodalNuevoId) {
      return res.status(400).json({ error: "sinodal_anterior_id y sinodal_nuevo_id deben ser enteros positivos" });
    }
    if (!motivo || motivo.length > MAX_MOTIVO_SUSTITUCION) {
      return res
        .status(400)
        .json({ error: `El motivo de sustitución es obligatorio (máximo ${MAX_MOTIVO_SUSTITUCION} caracteres)` });
    }

    const r = await enTransaccion((client) =>
      sustituirSinodalTT(client, {
        ttId,
        sinodalAnteriorId,
        sinodalNuevoId,
        nuevoModeradorId,
        motivo,
        usuarioId: req.usuario.id,
      }),
    );

    if (r.error) return res.status(r.status).json({ error: r.error });
    return res.json(r.ficha);
  }),
);

// POST /api/evaluacion-tt/:ttId/iniciar (HU-M4-03)
router.post(
  "/:ttId/iniciar",
  requiereRol("docente", "catt_ejecutivo"),
  ruta(async (req, res) => {
    const ttId = idPositivo(req.params.ttId);
    if (!ttId) return res.status(400).json({ error: "ttId debe ser un entero positivo" });

    const lista = (req.body ?? {}).presentes_ids;
    if (!Array.isArray(lista) || lista.length === 0) {
      return res.status(400).json({ error: "presentes_ids debe ser una lista con los IDs del jurado presente" });
    }
    const presentesIds = lista.map(idPositivo);
    if (presentesIds.some((id) => id === null)) {
      return res.status(400).json({ error: "presentes_ids solo admite enteros positivos" });
    }

    const r = await enTransaccion((client) =>
      iniciarSesionEvaluacion(client, {
        ttId,
        presentesIds: [...new Set(presentesIds)],
        usuarioId: req.usuario.id,
        esEjecutivo: tieneRol(req.usuario, "catt_ejecutivo"),
      }),
    );

    if (r.error) return res.status(r.status).json({ error: r.error });
    return res.json(r.ficha);
  }),
);

// GET /api/evaluacion-tt/:ttId/acta.pdf (HU-M4-04)
router.get(
  "/:ttId/acta.pdf",
  requiereRol("docente", "catt_ejecutivo"),
  ruta(async (req, res) => {
    const ttId = idPositivo(req.params.ttId);
    if (!ttId) return res.status(400).json({ error: "ttId debe ser un entero positivo" });

    const detalle = await obtenerDetalleEvaluacion(pool, ttId);
    if (!detalle) return res.status(404).json({ error: "El Trabajo Terminal no existe" });

    const ev = detalle.evaluacion_actual;
    if (!ev) {
      return res.status(409).json({ error: "El TT aún no tiene una evaluación programada" });
    }

    const esEjecutivo = tieneRol(req.usuario, "catt_ejecutivo");
    const esModerador = ev.moderador_id === req.usuario.id;
    if (!esEjecutivo && !esModerador) {
      return res.status(403).json({ error: "Solo el Secretario Ejecutivo o el moderador pueden descargar el acta" });
    }

    if (!ev.quorum_confirmado) {
      return res.status(409).json({ error: "No se puede emitir el acta sin haber confirmado el quórum reglamentario" });
    }

    const { rows: resultados } = await pool.query(
      "SELECT * FROM tt_resultados_integrante WHERE evaluacion_id = $1",
      [ev.id],
    );

    const pdf = generarPdfActaEvaluacion(detalle, resultados);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="acta-tt-${detalle.id}-${ev.tipo}.pdf"`);
    res.send(pdf);
  }),
);

// POST /api/evaluacion-tt/:ttId/seguimiento
router.post(
  "/:ttId/seguimiento",
  requiereRol("docente", "catt_ejecutivo"),
  ruta(async (req, res) => {
    const ttId = idPositivo(req.params.ttId);
    if (!ttId) return res.status(400).json({ error: "ttId debe ser un entero positivo" });

    const lista = (req.body ?? {}).registros;
    if (!Array.isArray(lista) || lista.length === 0) {
      return res.status(400).json({ error: "registros debe ser un arreglo con las notas por integrante" });
    }

    const registros = [];
    for (const item of lista) {
      const alumnoId = idPositivo(item?.alumno_id);
      const nota = Number(item?.seguimiento_nota);
      const asist = Number(item?.asistencia_porcentaje);
      if (!alumnoId || !Number.isFinite(nota) || nota < 0 || nota > 10) {
        return res
          .status(400)
          .json({ error: "Cada registro requiere alumno_id válido y seguimiento_nota entre 0 y 10" });
      }
      if (!Number.isFinite(asist) || asist < 0 || asist > 100) {
        return res.status(400).json({ error: "asistencia_porcentaje debe estar entre 0 y 100" });
      }
      registros.push({ alumno_id: alumnoId, seguimiento_nota: nota, asistencia_porcentaje: asist });
    }

    const r = await enTransaccion((client) =>
      registrarSeguimientoIntegrantes(client, { ttId, registros, usuarioId: req.usuario.id }),
    );
    if (r.error) return res.status(r.status).json({ error: r.error });
    return res.json(r.ficha);
  }),
);

// POST /api/evaluacion-tt/:ttId/calificar (HU-M4-05, HU-M4-06, HU-M4-08, HU-M4-09)
router.post(
  "/:ttId/calificar",
  requiereRol("docente", "catt_ejecutivo"),
  ruta(async (req, res) => {
    const ttId = idPositivo(req.params.ttId);
    if (!ttId) return res.status(400).json({ error: "ttId debe ser un entero positivo" });

    const cuerpo = req.body ?? {};
    const lista = cuerpo.calificaciones;
    const cerrarActa = Boolean(cuerpo.cerrar_acta);

    if (!Array.isArray(lista) || lista.length === 0) {
      return res.status(400).json({ error: "calificaciones debe ser un arreglo con la nota de cada integrante" });
    }

    const calificaciones = [];
    for (const item of lista) {
      const alumnoId = idPositivo(item?.alumno_id);
      if (!alumnoId) return res.status(400).json({ error: "alumno_id inválido en calificaciones" });

      const porConsenso = item?.por_consenso !== false;
      if (porConsenso) {
        const nota = Number(item?.nota_consenso);
        if (!Number.isFinite(nota) || nota < 0 || nota > 10) {
          return res.status(400).json({ error: "nota_consenso debe ser un número entre 0 y 10" });
        }
        calificaciones.push({ alumno_id: alumnoId, por_consenso: true, nota_consenso: nota });
      } else {
        const dir = Number(item?.nota_directores);
        const sin = Number(item?.nota_sinodales);
        if (!Number.isFinite(dir) || dir < 0 || dir > 10 || !Number.isFinite(sin) || sin < 0 || sin > 10) {
          return res
            .status(400)
            .json({ error: "nota_directores y nota_sinodales deben ser números entre 0 y 10" });
        }
        calificaciones.push({
          alumno_id: alumnoId,
          por_consenso: false,
          nota_directores: dir,
          nota_sinodales: sin,
        });
      }
    }

    const r = await enTransaccion((client) =>
      registrarCalificacionJurado(client, {
        ttId,
        calificaciones,
        cerrarActa,
        usuarioId: req.usuario.id,
        esEjecutivo: tieneRol(req.usuario, "catt_ejecutivo"),
      }),
    );

    if (r.error) return res.status(r.status).json({ error: r.error });
    return res.json(r.ficha);
  }),
);

// POST /api/evaluacion-tt/:ttId/solicitar-extraordinario (HU-M4-07)
router.post(
  "/:ttId/solicitar-extraordinario",
  requiereRol("alumno"),
  ruta(async (req, res) => {
    const ttId = idPositivo(req.params.ttId);
    if (!ttId) return res.status(400).json({ error: "ttId debe ser un entero positivo" });

    const cuerpo = req.body ?? {};
    const fecha = texto(cuerpo.fecha);
    const hora = texto(cuerpo.hora);
    const espacio = texto(cuerpo.espacio);
    const motivo = texto(cuerpo.motivo) || "Solicitud de evaluación extraordinaria acordada con el jurado";

    if (!FECHA_ISO.test(fecha) || Number.isNaN(Date.parse(`${fecha}T00:00:00Z`))) {
      return res.status(400).json({ error: "La fecha propuesta debe tener formato YYYY-MM-DD válido" });
    }
    if (!HORA_HHMM.test(hora)) {
      return res.status(400).json({ error: "La hora propuesta debe tener formato HH:MM" });
    }
    if (motivo.length > MAX_SOLICITUD_EXT) {
      return res.status(400).json({ error: `El motivo admite máximo ${MAX_SOLICITUD_EXT} caracteres` });
    }

    const r = await enTransaccion((client) =>
      solicitarExtraordinarioTT(client, {
        ttId,
        fecha,
        hora,
        espacio,
        motivo,
        usuarioId: req.usuario.id,
      }),
    );

    if (r.error) return res.status(r.status).json({ error: r.error });
    return res.json(r.ficha);
  }),
);

// POST /api/evaluacion-tt/:ttId/documentos-cierre (HU-M4-10)
router.post(
  "/:ttId/documentos-cierre",
  requiereRol(...ROLES_GESTION),
  ruta(async (req, res) => {
    const ttId = idPositivo(req.params.ttId);
    if (!ttId) return res.status(400).json({ error: "ttId debe ser un entero positivo" });

    const cuerpo = req.body ?? {};
    const r = await enTransaccion((client) =>
      registrarDocumentosCierreTT(client, {
        ttId,
        discosEntregados: Boolean(cuerpo.discos_entregados),
        cartaResponsivaEntregada: Boolean(cuerpo.carta_responsiva_entregada),
        usuarioId: req.usuario.id,
      }),
    );

    if (r.error) return res.status(r.status).json({ error: r.error });
    return res.json(r.ficha);
  }),
);

// POST /api/evaluacion-tt/:ttId/titulacion-curricular (HU-M4-11)
router.post(
  "/:ttId/titulacion-curricular",
  requiereRol("catt_ejecutivo"),
  ruta(async (req, res) => {
    const ttId = idPositivo(req.params.ttId);
    if (!ttId) return res.status(400).json({ error: "ttId debe ser un entero positivo" });

    const cuerpo = req.body ?? {};
    const alumnoId = idPositivo(cuerpo.alumno_id);
    if (!alumnoId) return res.status(400).json({ error: "alumno_id debe ser un entero positivo" });

    const r = await enTransaccion((client) =>
      validarInglesCurricularAlumno(client, {
        ttId,
        alumnoId,
        inglesB2Validado: Boolean(cuerpo.ingles_b2_validado),
        planAnterior2009: cuerpo.plan_anterior_2009 == null ? null : Boolean(cuerpo.plan_anterior_2009),
        usuarioId: req.usuario.id,
      }),
    );

    if (r.error) return res.status(r.status).json({ error: r.error });
    return res.json(r.ficha);
  }),
);

export default router;
