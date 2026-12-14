import { Router } from "express";
import { pool } from "../db/index.js";
import { requiereRol } from "../lib/auth.js";
import { ruta } from "../lib/ruta.js";
import { ESTADO_BAJA, SQL_SEGUIMIENTO_TT, serializarSeguimientoTT } from "../lib/trabajos-terminales.js";

const router = Router();
const CAMPOS_TT = `t.id, t.protocolo_id, p.titulo, t.periodo, t.etapa, t.estado, t.alta_en,
                   seg.grupo, seg.docente_id, seg.docente_nombre`;

function fichaConsulta(r) {
  return {
    id: r.id,
    protocolo_id: r.protocolo_id,
    titulo: r.titulo,
    periodo: r.periodo,
    etapa: r.etapa,
    estado: r.estado,
    ...serializarSeguimientoTT(r),
    fecha_presentacion: null,
  };
}

router.get("/participaciones", requiereRol("docente"), ruta(async (req, res) => {
  const { rows } = await pool.query(
    `WITH participaciones AS (
       SELECT ${CAMPOS_TT},
              array_remove(ARRAY[
                CASE WHEN EXISTS (
                  SELECT 1 FROM protocolo_directores d WHERE d.protocolo_id = p.id AND d.docente_id = $1
                ) THEN 'director' END,
                CASE WHEN EXISTS (
                  SELECT 1 FROM protocolo_sinodales s WHERE s.protocolo_id = p.id AND s.docente_id = $1
                ) THEN 'sinodal' END,
                CASE WHEN seg.docente_id = $1 THEN 'profesor_seguimiento' END
              ], NULL) AS roles
         FROM trabajos_terminales t
         JOIN protocolos p ON p.id = t.protocolo_id
         ${SQL_SEGUIMIENTO_TT}
        WHERE t.estado <> $2
     )
     SELECT * FROM participaciones WHERE cardinality(roles) > 0 ORDER BY alta_en DESC, id DESC`,
    [req.usuario.id, ESTADO_BAJA],
  );
  return res.json(rows.map((r) => ({ ...fichaConsulta(r), roles: r.roles })));
}));

router.get("/mi-academia", requiereRol("presidente_academia"), ruta(async (req, res) => {
  const { rows } = await pool.query(
    `SELECT ${CAMPOS_TT}
       FROM trabajos_terminales t
       JOIN protocolos p ON p.id = t.protocolo_id
       JOIN academias a ON a.id = p.academia_id AND a.presidente_id = $1
       ${SQL_SEGUIMIENTO_TT}
      WHERE t.estado <> $2
      ORDER BY t.alta_en DESC, t.id DESC`,
    [req.usuario.id, ESTADO_BAJA],
  );
  return res.json(rows.map(fichaConsulta));
}));

export default router;
