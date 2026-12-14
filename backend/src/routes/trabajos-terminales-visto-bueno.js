import { Router } from "express";

import { enTransaccion, pool } from "../db/index.js";
import { requiereRol } from "../lib/auth.js";
import { esDirector, idPositivo } from "../lib/acceso-documentos-tt.js";
import { vencerSinFallar } from "../lib/vencimiento-tt.js";
import { ruta } from "../lib/ruta.js";
import {
  ESTADO_DOCUMENTACION,
  ESTADO_LISTO,
  SELECT_FICHA_TT,
  obtenerTT,
  serializarTT,
} from "../lib/trabajos-terminales.js";
import { registrarBitacora } from "../lib/usuarios.js";

// Módulo 3: visto bueno del director sobre la documentación entregada
// (HU-M3-08) y su lista de TT dirigidos.
const router = Router();

// GET /api/trabajos-terminales/dirigidos -> los TT que dirige la persona, con la
// documentación al frente: primero los que esperan su visto bueno. Solo docentes.
router.get(
  "/dirigidos",
  requiereRol("docente"),
  ruta(async (req, res) => {
    await vencerSinFallar();
    const { rows } = await pool.query(
      `${SELECT_FICHA_TT}
        WHERE EXISTS (SELECT 1 FROM protocolo_directores d WHERE d.protocolo_id = t.protocolo_id AND d.docente_id = $1)
          AND t.estado <> 'baja'
        ORDER BY (t.estado = $2) DESC, t.alta_en DESC, t.id DESC`,
      [req.usuario.id, ESTADO_DOCUMENTACION],
    );
    res.json(rows.map((r) => serializarTT(r)));
  }),
);

// POST /api/trabajos-terminales/:id/visto-bueno
//   El director marca «Revisé y firmé el reporte» sobre la entrega vigente
//   (pendiente o ya validada). ESCATT solo guarda quién y cuándo: no tiene
//   validez legal y no condiciona la validación de la CATT.
router.post(
  "/:id/visto-bueno",
  requiereRol("docente"),
  ruta(async (req, res) => {
    const id = idPositivo(req.params.id);
    if (!id) return res.status(400).json({ error: "id debe ser un número entero positivo" });

    const resultado = await enTransaccion(async (client) => {
      const { rows } = await client.query(
        "SELECT id, protocolo_id, etapa, estado FROM trabajos_terminales WHERE id = $1 FOR UPDATE",
        [id],
      );
      const tt = rows[0];
      // Quien no dirige el TT recibe lo mismo que si no existiera.
      if (!tt || !(await esDirector(client, tt.protocolo_id, req.usuario.id))) {
        return { status: 404, error: "El TT no existe" };
      }
      const { rows: entregas } = await client.query(
        "SELECT id, numero, estado FROM trabajos_terminales_entregas WHERE tt_id = $1 ORDER BY numero DESC LIMIT 1",
        [id],
      );
      const entrega = entregas[0];
      if (!entrega || ![ESTADO_DOCUMENTACION, ESTADO_LISTO].includes(tt.estado) || entrega.estado === "rechazada") {
        return { status: 409, error: "Este TT no tiene documentación entregada para revisar" };
      }
      const { rowCount } = await client.query(
        `INSERT INTO trabajos_terminales_vistos_buenos (entrega_id, docente_id) VALUES ($1, $2)
         ON CONFLICT (entrega_id, docente_id) DO NOTHING`,
        [entrega.id, req.usuario.id],
      );
      if (rowCount === 0) return { status: 409, error: "Ya registraste tu visto bueno de esta entrega" };
      await registrarBitacora(client, req.usuario.id, "visto_bueno_director_tt", "trabajos_terminales", id, {
        protocolo_id: tt.protocolo_id,
        etapa: tt.etapa,
        entrega_id: entrega.id,
        numero: entrega.numero,
      });
      return { status: 201, ficha: await obtenerTT(client, id) };
    });
    if (resultado.error) return res.status(resultado.status).json({ error: resultado.error });
    return res.status(resultado.status).json(resultado.ficha);
  }),
);

export default router;
