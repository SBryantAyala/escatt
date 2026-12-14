import { Router } from "express";

import { enTransaccion, pool } from "../db/index.js";
import { requiereRol } from "../lib/auth.js";
import { idPositivo, texto } from "../lib/acceso-documentos-tt.js";
import { ROLES_STAFF } from "../lib/roles.js";
import { ruta } from "../lib/ruta.js";
import {
  ESTADOS_TT_ACTIVOS,
  ESTADO_INCUMPLIMIENTO,
  ESTADO_INSCRITO,
  SELECT_FICHA_TT,
  obtenerTT,
  serializarTT,
} from "../lib/trabajos-terminales.js";
import { MAX_MOTIVO_RESOLUCION, vencerSinFallar } from "../lib/vencimiento-tt.js";
import { registrarBitacora } from "../lib/usuarios.js";

// Módulo 3: TT reprobados por incumplimiento de la fecha límite (HU-M3-10) y
// su resolución como caso no previsto (art. 59).
const router = Router();

// GET /api/trabajos-terminales/incumplimientos -> TT reprobados por
// incumplimiento, el más reciente primero. Personal de la CATT.
router.get(
  "/incumplimientos",
  requiereRol(...ROLES_STAFF),
  ruta(async (req, res) => {
    await vencerSinFallar();
    const { rows } = await pool.query(
      `${SELECT_FICHA_TT}
        WHERE t.estado = $1
        ORDER BY t.incumplimiento_en DESC, t.id DESC`,
      [ESTADO_INCUMPLIMIENTO],
    );
    res.json(rows.map((r) => serializarTT(r)));
  }),
);

// POST /api/trabajos-terminales/:id/resolver-incumplimiento { motivo }
//   Caso no previsto (art. 59): el Secretario Ejecutivo reabre el TT con un
//   motivo. Vuelve a "inscrito" con el plazo extendido, de modo que el
//   vencimiento automático ya no lo toca, y el alumno puede entregar. Si el
//   equipo ya inscribió otro TT en esa etapa o tiene uno activo, no procede.
router.post(
  "/:id/resolver-incumplimiento",
  requiereRol("catt_ejecutivo"),
  ruta(async (req, res) => {
    const id = idPositivo(req.params.id);
    if (!id) return res.status(400).json({ error: "id debe ser un número entero positivo" });
    const motivo = texto((req.body ?? {}).motivo);
    if (!motivo) return res.status(400).json({ error: "El motivo de la resolución es obligatorio" });
    if (motivo.length > MAX_MOTIVO_RESOLUCION) {
      return res.status(400).json({ error: `El motivo admite como máximo ${MAX_MOTIVO_RESOLUCION} caracteres` });
    }

    const resultado = await enTransaccion(async (client) => {
      const { rows } = await client.query(
        "SELECT id, protocolo_id, etapa, estado FROM trabajos_terminales WHERE id = $1 FOR UPDATE",
        [id],
      );
      const tt = rows[0];
      if (!tt) return { status: 404, error: "El TT no existe" };
      if (tt.estado !== ESTADO_INCUMPLIMIENTO) {
        return { status: 409, error: "Solo se resuelve un TT reprobado por incumplimiento" };
      }
      // Se bloquea el protocolo, igual que el alta, para serializar con una
      // alta simultánea del mismo equipo.
      await client.query("SELECT id FROM protocolos WHERE id = $1 FOR UPDATE", [tt.protocolo_id]);
      const { rows: activos } = await client.query(
        `SELECT 1
           FROM trabajos_terminales o
           JOIN protocolo_integrantes oi ON oi.protocolo_id = o.protocolo_id
          WHERE o.estado = ANY($2) AND o.id <> $3
            AND oi.alumno_id IN (SELECT alumno_id FROM protocolo_integrantes WHERE protocolo_id = $1)
          LIMIT 1`,
        [tt.protocolo_id, ESTADOS_TT_ACTIVOS, id],
      );
      if (activos[0]) return { status: 409, error: "El equipo ya tiene otro TT activo" };
      const { rows: misma } = await client.query(
        `SELECT 1 FROM trabajos_terminales
          WHERE protocolo_id = $1 AND etapa = $2 AND id <> $3 AND estado <> ALL($4)`,
        [tt.protocolo_id, tt.etapa, id, ["baja", ESTADO_INCUMPLIMIENTO]],
      );
      if (misma[0]) return { status: 409, error: `Este protocolo ya tiene otro TT en la etapa ${tt.etapa}` };

      await client.query(
        `UPDATE trabajos_terminales
            SET estado = $2, exento_vencimiento = true,
                resolucion_motivo = $3, resolucion_por = $4, resolucion_en = now()
          WHERE id = $1`,
        [id, ESTADO_INSCRITO, motivo, req.usuario.id],
      );
      await registrarBitacora(client, req.usuario.id, "resolver_incumplimiento_tt", "trabajos_terminales", id, {
        protocolo_id: tt.protocolo_id,
        etapa: tt.etapa,
        estado_anterior: ESTADO_INCUMPLIMIENTO,
        motivo,
        fundamento: "art. 59",
      });
      return { status: 200, ficha: await obtenerTT(client, id) };
    });
    if (resultado.error) return res.status(resultado.status).json({ error: resultado.error });
    return res.json(resultado.ficha);
  }),
);

export default router;
