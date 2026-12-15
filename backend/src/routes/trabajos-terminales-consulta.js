import { Router } from "express";

import { pool } from "../db/index.js";
import { requiereRol } from "../lib/auth.js";
import { ruta } from "../lib/ruta.js";
import { vencerSinFallar } from "../lib/vencimiento-tt.js";
import { ESTADOS_LIBERAN_ETAPA, SELECT_FICHA_TT, serializarTT } from "../lib/trabajos-terminales.js";

// Módulo 3: consulta de los TT en curso para docentes (HU-M3-11). Solo lectura.
// El director y el sinodal ven los suyos; el presidente de academia ve además
// los protocolos turnados a su academia. La CATT ya tiene su listado.
const router = Router();

// GET /api/trabajos-terminales/consulta -> los TT en curso en los que la
// persona es director, sinodal o presidente de la academia del protocolo.
//   Cada elemento trae `roles` (director, sinodal, presidente_academia), etapa,
//   estado, periodo, equipo, directores, sinodales, grupo y profesor de
//   seguimiento, y `fecha_presentacion`.
//   fecha_presentacion es siempre null por ahora: la programación de las
//   presentaciones es del Módulo 4 y aún no existe un dato que leer.
//   No incluye baja ni reprobado por incumplimiento (ya no están en curso) ni
//   documentos: esos los ve quien participa en la entrega.
router.get(
  "/consulta",
  requiereRol("docente", "presidente_academia"),
  ruta(async (req, res) => {
    await vencerSinFallar();
    const { rows } = await pool.query(
      `SELECT * FROM (
         ${SELECT_FICHA_TT.replace(
           "SELECT t.id,",
           `SELECT
             EXISTS (SELECT 1 FROM protocolo_directores d WHERE d.protocolo_id = t.protocolo_id AND d.docente_id = $1) AS soy_director,
             EXISTS (SELECT 1 FROM protocolo_sinodales s WHERE s.protocolo_id = t.protocolo_id AND s.docente_id = $1) AS soy_sinodal,
             EXISTS (SELECT 1 FROM academias ac WHERE ac.presidente_id = $1 AND ac.id = p.academia_id) AS soy_presidente,
             t.id,`,
         )}
       ) x
       WHERE (x.soy_director OR x.soy_sinodal OR x.soy_presidente) AND NOT (x.estado = ANY($2))
       ORDER BY x.periodo DESC, x.titulo, x.id`,
      [req.usuario.id, ESTADOS_LIBERAN_ETAPA],
    );
    res.json(
      rows.map((r) => {
        const ficha = serializarTT(r);
        return {
          id: ficha.id,
          protocolo_id: ficha.protocolo_id,
          titulo: ficha.titulo,
          etapa: ficha.etapa,
          periodo: ficha.periodo,
          estado: ficha.estado,
          integrantes: ficha.integrantes,
          directores: ficha.directores,
          sinodales: ficha.sinodales,
          grupo: ficha.seguimiento.grupo,
          profesor_seguimiento: ficha.seguimiento.profesor,
          avances_total: ficha.avances_total,
          fecha_presentacion: null,
          roles: [
            r.soy_director && "director",
            r.soy_sinodal && "sinodal",
            r.soy_presidente && "presidente_academia",
          ].filter(Boolean),
        };
      }),
    );
  }),
);

export default router;
