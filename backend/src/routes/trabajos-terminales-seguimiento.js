import { Router } from "express";
import { enTransaccion, pool } from "../db/index.js";
import { idPositivo, texto } from "../lib/acceso-documentos-tt.js";
import { requiereRol } from "../lib/auth.js";
import { ROLES_STAFF } from "../lib/roles.js";
import { ruta } from "../lib/ruta.js";
import { ESTADOS_TT_ACTIVOS, MAX_LOTE, obtenerTT } from "../lib/trabajos-terminales.js";
import { registrarBitacora } from "../lib/usuarios.js";

const router = Router();
const MAX_MOTIVO = 500;

function leerAsignacion(cuerpo) {
  const grupo = texto(cuerpo.grupo);
  const docenteId = idPositivo(cuerpo.docente_id);
  const motivo = texto(cuerpo.motivo);
  if (!grupo || grupo.length > 50) return { error: "grupo debe tener de 1 a 50 caracteres" };
  if (!docenteId) return { error: "docente_id debe ser un entero positivo" };
  if ((cuerpo.motivo != null && typeof cuerpo.motivo !== "string") || motivo.length > MAX_MOTIVO) {
    return { error: `motivo debe ser texto de hasta ${MAX_MOTIVO} caracteres` };
  }
  return { grupo, docenteId, motivo };
}

async function asignar(client, ttId, datos, actorId) {
  const { rows: [tt] } = await client.query(
    "SELECT estado FROM trabajos_terminales WHERE id = $1 FOR UPDATE", [ttId],
  );
  if (!tt) return { status: 404, error: "El TT no existe" };
  if (!ESTADOS_TT_ACTIVOS.includes(tt.estado)) return { status: 409, error: "El TT no está activo" };

  const { grupo, docenteId, motivo } = datos;
  const { rows: [anterior] } = await client.query(
    "SELECT grupo, docente_id FROM trabajos_terminales_seguimiento WHERE tt_id = $1 ORDER BY id DESC LIMIT 1",
    [ttId],
  );
  if (anterior?.grupo === grupo && anterior.docente_id === docenteId) {
    return { ficha: await obtenerTT(client, ttId) };
  }
  if (anterior && !motivo) return { status: 400, error: "Indica el motivo de la reasignación" };
  const { rows: [docente] } = await client.query(
    "SELECT usuario_id FROM docentes WHERE usuario_id = $1 FOR KEY SHARE", [docenteId],
  );
  if (!docente) return { status: 400, error: "El profesor de seguimiento debe ser docente" };

  await client.query(
    `INSERT INTO trabajos_terminales_seguimiento (tt_id, grupo, docente_id, motivo, creado_por)
     VALUES ($1, $2, $3, $4, $5)`,
    [ttId, grupo, docenteId, motivo || null, actorId],
  );
  await registrarBitacora(client, actorId, "asignar_seguimiento_tt", "trabajos_terminales", ttId, {
    anterior: anterior ?? null,
    nuevo: { grupo, docente_id: docenteId },
    motivo: motivo || null,
  });
  return { ficha: await obtenerTT(client, ttId) };
}

router.put("/:id/seguimiento", requiereRol("catt_ejecutivo"), ruta(async (req, res) => {
  const id = idPositivo(req.params.id);
  if (!id) return res.status(400).json({ error: "id debe ser un entero positivo" });
  const datos = leerAsignacion(req.body ?? {});
  if (datos.error) return res.status(400).json({ error: datos.error });
  const r = await enTransaccion((client) => asignar(client, id, datos, req.usuario.id));
  if (r.error) return res.status(r.status).json({ error: r.error });
  return res.json(r.ficha);
}));

router.post("/seguimiento/lote", requiereRol("catt_ejecutivo"), ruta(async (req, res) => {
  const cuerpo = req.body ?? {};
  const { tt_ids: lista } = cuerpo;
  if (!Array.isArray(lista) || lista.length < 1 || lista.length > MAX_LOTE) {
    return res.status(400).json({ error: `tt_ids debe contener de 1 a ${MAX_LOTE} identificadores` });
  }
  const ids = lista.map(idPositivo);
  if (ids.includes(null)) return res.status(400).json({ error: "tt_ids solo admite enteros positivos" });
  const datos = leerAsignacion(cuerpo);
  if (datos.error) return res.status(400).json({ error: datos.error });

  const asignados = [];
  const fallidos = [];
  const unicos = [...new Set(ids)];
  for (const id of unicos) {
    try {
      const r = await enTransaccion((client) => asignar(client, id, datos, req.usuario.id));
      if (r.error) fallidos.push({ tt_id: id, status: r.status, error: r.error });
      else asignados.push(r.ficha);
    } catch (err) {
      console.error(`[seguimiento-tt] lote: TT ${id}`, err);
      fallidos.push({ tt_id: id, status: 500, error: "No se pudo procesar este TT" });
    }
  }
  return res.json({ solicitados: unicos.length, asignados, fallidos });
}));

router.get("/:id/seguimiento/historial", requiereRol(...ROLES_STAFF), ruta(async (req, res) => {
  const id = idPositivo(req.params.id);
  if (!id) return res.status(400).json({ error: "id debe ser un entero positivo" });
  const { rows: [tt] } = await pool.query("SELECT id FROM trabajos_terminales WHERE id = $1", [id]);
  if (!tt) return res.status(404).json({ error: "El TT no existe" });
  const { rows } = await pool.query(
    `SELECT s.id, s.grupo, s.docente_id, s.motivo, s.creado_por, s.creado_en
       FROM trabajos_terminales_seguimiento s WHERE s.tt_id = $1 ORDER BY s.id DESC`,
    [id],
  );
  return res.json(rows);
}));

export default router;
