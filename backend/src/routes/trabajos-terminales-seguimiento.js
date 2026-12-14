import { Router } from "express";

import { enTransaccion, pool } from "../db/index.js";
import { requiereRol } from "../lib/auth.js";
import { idPositivo, texto } from "../lib/acceso-documentos-tt.js";
import { ROLES_STAFF } from "../lib/roles.js";
import { ruta } from "../lib/ruta.js";
import {
  FORMATO_GRUPO,
  MAX_MOTIVO_SEGUIMIENTO,
  asignarSeguimiento,
  docenteAsignable,
  normalizarGrupo,
} from "../lib/seguimiento-tt.js";
import { vencerSinFallar } from "../lib/vencimiento-tt.js";
import { ESTADOS_TT_ACTIVOS, MAX_LOTE, SELECT_FICHA_TT, serializarTT } from "../lib/trabajos-terminales.js";

// Módulo 3: grupo y profesor de seguimiento de cada TT activo (HU-M3-03). Solo
// el Secretario Ejecutivo asigna; el docente asignado ve los TT de su grupo.
const router = Router();

// Valida grupo, profesor y motivo de una asignación (individual o por lote).
async function leerAsignacion(cuerpo) {
  const grupo = normalizarGrupo(cuerpo.grupo);
  if (!FORMATO_GRUPO.test(grupo)) {
    return { error: "El grupo debe tener de 2 a 10 letras o números, por ejemplo 5CM1" };
  }
  const profesorId = idPositivo(cuerpo.profesor_id);
  if (!profesorId) return { error: "profesor_id debe ser un número entero positivo" };
  const motivo = texto(cuerpo.motivo);
  if (motivo.length > MAX_MOTIVO_SEGUIMIENTO) {
    return { error: `El motivo admite como máximo ${MAX_MOTIVO_SEGUIMIENTO} caracteres` };
  }
  const profesor = await docenteAsignable(pool, profesorId);
  if (!profesor) return { error: "El profesor de seguimiento debe ser un docente con cuenta activa" };
  return { grupo, profesorId, motivo };
}

// GET /api/trabajos-terminales/seguimiento/docentes -> docentes que se pueden
// elegir como profesor de seguimiento (cuenta activa), para el formulario del
// Secretario Ejecutivo.
router.get(
  "/seguimiento/docentes",
  requiereRol("catt_ejecutivo"),
  ruta(async (_req, res) => {
    const { rows } = await pool.query(
      `SELECT u.id, concat_ws(' ', u.nombre, u.apellido_paterno, u.apellido_materno) AS nombre,
              ac.nombre AS academia
         FROM docentes d
         JOIN usuarios u ON u.id = d.usuario_id
         JOIN academias ac ON ac.id = d.academia_id
        WHERE u.estado = 'activa'
        ORDER BY u.apellido_paterno, u.apellido_materno, u.nombre`,
    );
    res.json(rows);
  }),
);

// GET /api/trabajos-terminales/seguimiento/mios -> los TT en curso de los que la
// persona es profesor de seguimiento, por grupo. Solo ve los de su grupo.
router.get(
  "/seguimiento/mios",
  requiereRol("docente"),
  ruta(async (req, res) => {
    await vencerSinFallar();
    const { rows } = await pool.query(
      `${SELECT_FICHA_TT}
        WHERE t.profesor_seguimiento_id = $1 AND t.estado = ANY($2)
        ORDER BY t.grupo, p.titulo, t.id`,
      [req.usuario.id, ESTADOS_TT_ACTIVOS],
    );
    res.json(rows.map((r) => serializarTT(r)));
  }),
);

// POST /api/trabajos-terminales/seguimiento/lote { tt_ids, grupo, profesor_id, motivo? }
//   Asigna el mismo grupo y profesor a varios TT. Cada TT va en su propia
//   transacción y con las reglas de la asignación individual: uno que falle
//   (p. ej. una reasignación sin motivo) no detiene a los demás. Responde 200
//   con { solicitados, asignados: [ficha...], fallidos: [{ tt_id, status, error }] }.
router.post(
  "/seguimiento/lote",
  requiereRol("catt_ejecutivo"),
  ruta(async (req, res) => {
    const cuerpo = req.body ?? {};
    const lista = cuerpo.tt_ids;
    if (!Array.isArray(lista) || lista.length === 0) {
      return res.status(400).json({ error: "tt_ids debe ser una lista con al menos un TT" });
    }
    if (lista.length > MAX_LOTE) {
      return res.status(400).json({ error: `Un lote admite como máximo ${MAX_LOTE} TT` });
    }
    const ids = lista.map(idPositivo);
    if (ids.some((id) => id === null)) {
      return res.status(400).json({ error: "tt_ids solo admite números enteros positivos" });
    }
    const a = await leerAsignacion(cuerpo);
    if (a.error) return res.status(400).json({ error: a.error });

    const unicos = [...new Set(ids)];
    const asignados = [];
    const fallidos = [];
    for (const ttId of unicos) {
      try {
        const r = await enTransaccion((client) =>
          asignarSeguimiento(client, {
            ttId,
            grupo: a.grupo,
            profesorId: a.profesorId,
            motivo: a.motivo,
            usuarioId: req.usuario.id,
            lote: true,
          }),
        );
        if (r.error) fallidos.push({ tt_id: ttId, status: r.status, error: r.error });
        else asignados.push(r.ficha);
      } catch (err) {
        console.error(`[trabajos-terminales] seguimiento por lote: TT ${ttId}:`, err);
        fallidos.push({ tt_id: ttId, status: 500, error: "No se pudo procesar este TT" });
      }
    }
    res.json({ solicitados: unicos.length, asignados, fallidos });
  }),
);

// PUT /api/trabajos-terminales/:id/seguimiento { grupo, profesor_id, motivo? }
//   Asigna o reasigna el grupo y el profesor de seguimiento de un TT en curso.
//   Cambiar una asignación ya hecha exige motivo. Todo queda en la bitácora.
//   201 si es la primera asignación; 200 si es una reasignación.
//   400 datos inválidos; 404 el TT no existe; 409 TT que no está en curso o sin cambios.
router.put(
  "/:id/seguimiento",
  requiereRol("catt_ejecutivo"),
  ruta(async (req, res) => {
    const id = idPositivo(req.params.id);
    if (!id) return res.status(400).json({ error: "id debe ser un número entero positivo" });
    const a = await leerAsignacion(req.body ?? {});
    if (a.error) return res.status(400).json({ error: a.error });

    const r = await enTransaccion((client) =>
      asignarSeguimiento(client, {
        ttId: id,
        grupo: a.grupo,
        profesorId: a.profesorId,
        motivo: a.motivo,
        usuarioId: req.usuario.id,
      }),
    );
    if (r.error) return res.status(r.status).json({ error: r.error });
    return res.status(r.status).json(r.ficha);
  }),
);

// GET /api/trabajos-terminales/:id/seguimiento/historial -> asignaciones y
// reasignaciones del TT, la más reciente primero. Solo el personal de la CATT.
router.get(
  "/:id/seguimiento/historial",
  requiereRol(...ROLES_STAFF),
  ruta(async (req, res) => {
    const id = idPositivo(req.params.id);
    if (!id) return res.status(400).json({ error: "id debe ser un número entero positivo" });
    const { rows: tt } = await pool.query("SELECT 1 FROM trabajos_terminales WHERE id = $1", [id]);
    if (!tt[0]) return res.status(404).json({ error: "El TT no existe" });
    const { rows } = await pool.query(
      `SELECT b.id, b.accion, b.creado_en AS en, b.detalle,
              concat_ws(' ', ua.nombre, ua.apellido_paterno, ua.apellido_materno) AS por,
              concat_ws(' ', up.nombre, up.apellido_paterno, up.apellido_materno) AS profesor,
              concat_ws(' ', upa.nombre, upa.apellido_paterno, upa.apellido_materno) AS profesor_anterior
         FROM bitacora b
         LEFT JOIN usuarios ua ON ua.id = b.usuario_id
         LEFT JOIN usuarios up ON up.id = (b.detalle->>'profesor_id')::int
         LEFT JOIN usuarios upa ON upa.id = (b.detalle->>'profesor_anterior_id')::int
        WHERE b.entidad = 'trabajos_terminales' AND b.entidad_id = $1
          AND b.accion IN ('asignar_seguimiento_tt', 'reasignar_seguimiento_tt')
        ORDER BY b.id DESC`,
      [id],
    );
    res.json(
      rows.map((r) => ({
        id: r.id,
        reasignacion: r.accion === "reasignar_seguimiento_tt",
        en: r.en,
        por: r.por || null,
        grupo: r.detalle.grupo,
        profesor: r.profesor || null,
        grupo_anterior: r.detalle.grupo_anterior ?? null,
        profesor_anterior: r.profesor_anterior || null,
        motivo: r.detalle.motivo ?? null,
      })),
    );
  }),
);

export default router;
