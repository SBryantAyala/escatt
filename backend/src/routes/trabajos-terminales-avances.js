import { Router } from "express";

import { enTransaccion, pool } from "../db/index.js";
import { requiereRol } from "../lib/auth.js";
import { idPositivo, texto } from "../lib/acceso-documentos-tt.js";
import { hoyCatt } from "../lib/calendario.js";
import { ROLES_STAFF, tieneRol } from "../lib/roles.js";
import { ruta } from "../lib/ruta.js";
import { MAX_OBSERVACIONES_AVANCE, papelesEnTT } from "../lib/seguimiento-tt.js";
import { ESTADOS_TT_ACTIVOS } from "../lib/trabajos-terminales.js";
import { registrarBitacora } from "../lib/usuarios.js";

// Módulo 3: reuniones de avance del TT (HU-M3-04). El director o un sinodal
// registra la fecha y las observaciones; el equipo, los docentes del TT, el
// profesor de seguimiento y la CATT ven el historial. Cada reunión es de quien
// la registró: nadie edita la de otro docente. Los avances no bloquean nada.
const router = Router();

const FORMATO_FECHA = /^\d{4}-\d{2}-\d{2}$/;

function fechaValida(valor) {
  if (!FORMATO_FECHA.test(valor)) return false;
  const d = new Date(`${valor}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === valor;
}

// Fecha y observaciones de una reunión. La fecha no puede ser futura: se
// registra una reunión que ya ocurrió.
function leerAvance(cuerpo) {
  const fecha = texto(cuerpo.fecha);
  if (!fechaValida(fecha)) return { error: "La fecha de la reunión debe tener el formato AAAA-MM-DD" };
  if (fecha > hoyCatt()) return { error: "La fecha de la reunión no puede ser futura" };
  const observaciones = texto(cuerpo.observaciones);
  if (!observaciones) return { error: "Las observaciones de la reunión son obligatorias" };
  if (observaciones.length > MAX_OBSERVACIONES_AVANCE) {
    return { error: `Las observaciones admiten como máximo ${MAX_OBSERVACIONES_AVANCE} caracteres` };
  }
  return { fecha, observaciones };
}

async function leerTT(client, id) {
  const { rows } = await client.query(
    "SELECT id, protocolo_id, etapa, estado FROM trabajos_terminales WHERE id = $1",
    [id],
  );
  return rows[0] ?? null;
}

// Quién ve el historial: la CATT, el equipo, los directores, los sinodales y el
// profesor de seguimiento del TT. Cualquier otra persona recibe lo mismo que
// si el TT no existiera.
async function puedeVerAvances(client, usuario, tt) {
  if (tieneRol(usuario, ...ROLES_STAFF)) return true;
  const p = await papelesEnTT(client, usuario, tt);
  return p.integrante || p.director || p.sinodal || p.profesor;
}

const SELECT_AVANCES = `
  SELECT av.id, av.fecha::text AS fecha, av.observaciones, av.creado_en, av.editado_en, av.docente_id,
         concat_ws(' ', u.nombre, u.apellido_paterno, u.apellido_materno) AS docente,
         CASE WHEN EXISTS (SELECT 1 FROM protocolo_directores d
                            WHERE d.protocolo_id = t.protocolo_id AND d.docente_id = av.docente_id)
              THEN 'director'
              WHEN EXISTS (SELECT 1 FROM protocolo_sinodales s
                            WHERE s.protocolo_id = t.protocolo_id AND s.docente_id = av.docente_id)
              THEN 'sinodal' END AS rol
    FROM trabajos_terminales_avances av
    JOIN trabajos_terminales t ON t.id = av.tt_id
    JOIN usuarios u ON u.id = av.docente_id
`;

const serializarAvance = (r, usuarioId) => ({
  id: r.id,
  fecha: r.fecha,
  observaciones: r.observaciones,
  docente: { id: r.docente_id, nombre: r.docente, rol: r.rol },
  creado_en: r.creado_en,
  editado_en: r.editado_en,
  editable: r.docente_id === usuarioId,
});

// GET /api/trabajos-terminales/:id/avances -> historial de reuniones, la más
// reciente primero. `editable` marca las que registró quien consulta.
router.get(
  "/:id/avances",
  ruta(async (req, res) => {
    const id = idPositivo(req.params.id);
    if (!id) return res.status(400).json({ error: "id debe ser un número entero positivo" });
    const tt = await leerTT(pool, id);
    if (!tt || !(await puedeVerAvances(pool, req.usuario, tt))) {
      return res.status(404).json({ error: "El TT no existe" });
    }
    const { rows } = await pool.query(`${SELECT_AVANCES} WHERE av.tt_id = $1 ORDER BY av.fecha DESC, av.id DESC`, [id]);
    res.json(rows.map((r) => serializarAvance(r, req.usuario.id)));
  }),
);

// POST /api/trabajos-terminales/:id/avances { fecha, observaciones }
//   El director o un sinodal registra una reunión de avance de un TT en curso.
router.post(
  "/:id/avances",
  requiereRol("docente"),
  ruta(async (req, res) => {
    const id = idPositivo(req.params.id);
    if (!id) return res.status(400).json({ error: "id debe ser un número entero positivo" });
    const a = leerAvance(req.body ?? {});
    if (a.error) return res.status(400).json({ error: a.error });

    const r = await enTransaccion(async (client) => {
      const tt = await leerTT(client, id);
      const papeles = tt ? await papelesEnTT(client, req.usuario, tt) : null;
      if (!tt || !(papeles.director || papeles.sinodal)) return { status: 404, error: "El TT no existe" };
      if (!ESTADOS_TT_ACTIVOS.includes(tt.estado)) {
        return { status: 409, error: "Solo se registran avances de un TT en curso" };
      }
      const { rows } = await client.query(
        `INSERT INTO trabajos_terminales_avances (tt_id, docente_id, fecha, observaciones)
         VALUES ($1, $2, $3, $4) RETURNING id`,
        [id, req.usuario.id, a.fecha, a.observaciones],
      );
      await registrarBitacora(client, req.usuario.id, "registrar_avance_tt", "trabajos_terminales", id, {
        protocolo_id: tt.protocolo_id,
        etapa: tt.etapa,
        avance_id: rows[0].id,
        fecha: a.fecha,
      });
      const { rows: fila } = await client.query(`${SELECT_AVANCES} WHERE av.id = $1`, [rows[0].id]);
      return { status: 201, avance: serializarAvance(fila[0], req.usuario.id) };
    });
    if (r.error) return res.status(r.status).json({ error: r.error });
    return res.status(r.status).json(r.avance);
  }),
);

// PUT /api/trabajos-terminales/:id/avances/:avanceId { fecha, observaciones }
//   Corrige una reunión propia mientras el TT sigue en curso. La de otro
//   docente responde 403 aunque quien intenta también sea su director o sinodal.
router.put(
  "/:id/avances/:avanceId",
  requiereRol("docente"),
  ruta(async (req, res) => {
    const id = idPositivo(req.params.id);
    const avanceId = idPositivo(req.params.avanceId);
    if (!id || !avanceId) return res.status(400).json({ error: "Los identificadores deben ser números enteros positivos" });
    const a = leerAvance(req.body ?? {});
    if (a.error) return res.status(400).json({ error: a.error });

    const r = await enTransaccion(async (client) => {
      const tt = await leerTT(client, id);
      const papeles = tt ? await papelesEnTT(client, req.usuario, tt) : null;
      if (!tt || !(papeles.director || papeles.sinodal)) return { status: 404, error: "El TT no existe" };
      const { rows } = await client.query(
        "SELECT id, docente_id, fecha::text AS fecha, observaciones FROM trabajos_terminales_avances WHERE id = $1 AND tt_id = $2 FOR UPDATE",
        [avanceId, id],
      );
      const previo = rows[0];
      if (!previo) return { status: 404, error: "La reunión no existe" };
      if (previo.docente_id !== req.usuario.id) {
        return { status: 403, error: "Solo puedes editar las reuniones que registraste tú" };
      }
      if (!ESTADOS_TT_ACTIVOS.includes(tt.estado)) {
        return { status: 409, error: "Solo se editan avances de un TT en curso" };
      }
      await client.query(
        "UPDATE trabajos_terminales_avances SET fecha = $2, observaciones = $3, editado_en = now() WHERE id = $1",
        [avanceId, a.fecha, a.observaciones],
      );
      await registrarBitacora(client, req.usuario.id, "editar_avance_tt", "trabajos_terminales", id, {
        protocolo_id: tt.protocolo_id,
        etapa: tt.etapa,
        avance_id: avanceId,
        fecha_anterior: previo.fecha,
        fecha: a.fecha,
      });
      const { rows: fila } = await client.query(`${SELECT_AVANCES} WHERE av.id = $1`, [avanceId]);
      return { status: 200, avance: serializarAvance(fila[0], req.usuario.id) };
    });
    if (r.error) return res.status(r.status).json({ error: r.error });
    return res.json(r.avance);
  }),
);

export default router;
