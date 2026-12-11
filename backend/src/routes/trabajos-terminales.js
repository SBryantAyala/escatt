import { Router } from "express";

import { enTransaccion, pool } from "../db/index.js";
import { autenticar, exigeCambioResuelto, requiereRol } from "../lib/auth.js";
import { ROLES_GESTION, ROLES_STAFF } from "../lib/roles.js";
import { ruta } from "../lib/ruta.js";
import {
  ESTADOS_TT_ACTIVOS,
  ETAPAS_TT,
  FORMATO_PERIODO,
  SELECT_FICHA_TT,
  obtenerTT,
  serializarTT,
} from "../lib/trabajos-terminales.js";
import { registrarBitacora } from "../lib/usuarios.js";

// Módulo 3 (Cursado de TT): alta del TT inscrito y consulta (HU-M3-01 y
// HU-M3-02). El TT nace de un protocolo aprobado y hereda su equipo, sus
// directores y sus sinodales.
const router = Router();
router.use(autenticar, exigeCambioResuelto);

const texto = (v) => (typeof v === "string" ? v.trim() : "");

function idPositivo(valor) {
  const n = Number(valor);
  return Number.isInteger(n) && n > 0 ? n : null;
}

// POST /api/trabajos-terminales { protocolo_id, etapa?, periodo? }
//   Da de alta el TT inscrito de un protocolo aprobado. Solo el Secretario
//   Ejecutivo y el personal auxiliar de la CATT.
//   - etapa: "TT-I" (por defecto), "TT-II" o "TTR".
//   - periodo: por defecto el del protocolo; se puede indicar otro (el TT-I se
//     inscribe el semestre siguiente a la aprobación del protocolo).
//   404 si el protocolo no existe; 409 si no está aprobado, si algún
//   integrante del equipo ya tiene un TT activo o si ya hay uno en esa etapa.
router.post(
  "/",
  requiereRol(...ROLES_GESTION),
  ruta(async (req, res) => {
    const cuerpo = req.body ?? {};
    const protocoloId = idPositivo(cuerpo.protocolo_id);
    if (!protocoloId) return res.status(400).json({ error: "protocolo_id debe ser un número entero positivo" });

    const etapa = cuerpo.etapa === undefined || cuerpo.etapa === null ? "TT-I" : cuerpo.etapa;
    if (!ETAPAS_TT.includes(etapa)) {
      return res.status(400).json({ error: `etapa debe ser una de: ${ETAPAS_TT.join(", ")}` });
    }

    const periodoIndicado = texto(cuerpo.periodo);
    if (cuerpo.periodo != null && cuerpo.periodo !== "" && !FORMATO_PERIODO.test(periodoIndicado)) {
      return res
        .status(400)
        .json({ error: "Periodo inválido: usa año de 2 o 4 dígitos y semestre 1 o 2, por ejemplo 2026-2 o 26-2" });
    }

    const resultado = await enTransaccion(async (client) => {
      // El bloqueo del protocolo serializa dos altas simultáneas del mismo equipo.
      const { rows } = await client.query("SELECT id, estado, periodo FROM protocolos WHERE id = $1 FOR UPDATE", [
        protocoloId,
      ]);
      const protocolo = rows[0];
      if (!protocolo) return { status: 404, error: "El protocolo no existe" };
      if (protocolo.estado !== "aprobado") {
        return { status: 409, error: "Solo se puede dar de alta el TT de un protocolo aprobado" };
      }

      const { rows: activos } = await client.query(
        `SELECT 1
           FROM trabajos_terminales t
           JOIN protocolo_integrantes ti ON ti.protocolo_id = t.protocolo_id
          WHERE t.estado = ANY($2)
            AND ti.alumno_id IN (SELECT alumno_id FROM protocolo_integrantes WHERE protocolo_id = $1)
          LIMIT 1`,
        [protocoloId, ESTADOS_TT_ACTIVOS],
      );
      if (activos[0]) return { status: 409, error: "El equipo ya tiene un TT activo" };

      const { rows: repetido } = await client.query(
        "SELECT 1 FROM trabajos_terminales WHERE protocolo_id = $1 AND etapa = $2",
        [protocoloId, etapa],
      );
      if (repetido[0]) return { status: 409, error: `Este protocolo ya tiene un TT en la etapa ${etapa}` };

      const periodo = periodoIndicado || protocolo.periodo;
      const { rows: nuevo } = await client.query(
        `INSERT INTO trabajos_terminales (protocolo_id, etapa, periodo, alta_por)
         VALUES ($1, $2, $3, $4)
         RETURNING id`,
        [protocoloId, etapa, periodo, req.usuario.id],
      );
      await registrarBitacora(client, req.usuario.id, "alta_trabajo_terminal", "trabajos_terminales", nuevo[0].id, {
        protocolo_id: protocoloId,
        etapa,
        periodo,
      });
      return { status: 201, ficha: await obtenerTT(client, nuevo[0].id) };
    });

    if (resultado.error) return res.status(resultado.status).json({ error: resultado.error });
    return res.status(resultado.status).json(resultado.ficha);
  }),
);

// GET /api/trabajos-terminales/mio -> TT de los que la persona es integrante
// (responsable o compañero), el más reciente primero. Solo alumnos; el filtro
// sale de la sesión, así que nadie puede pedir el TT de otra persona.
router.get(
  "/mio",
  requiereRol("alumno"),
  ruta(async (req, res) => {
    const { rows } = await pool.query(
      `${SELECT_FICHA_TT}
        WHERE EXISTS (SELECT 1 FROM protocolo_integrantes mi WHERE mi.protocolo_id = t.protocolo_id AND mi.alumno_id = $1)
        ORDER BY t.alta_en DESC, t.id DESC`,
      [req.usuario.id],
    );
    res.json(rows.map(serializarTT));
  }),
);

// GET /api/trabajos-terminales?periodo=&etapa= -> todos los TT, el más
// reciente primero, para la CATT. El personal de consulta solo lee.
router.get(
  "/",
  requiereRol(...ROLES_STAFF),
  ruta(async (req, res) => {
    const condiciones = [];
    const valores = [];

    const periodo = texto(req.query.periodo);
    if (periodo) {
      valores.push(periodo);
      condiciones.push(`t.periodo = $${valores.length}`);
    }

    const etapa = texto(req.query.etapa);
    if (etapa) {
      if (!ETAPAS_TT.includes(etapa)) {
        return res.status(400).json({ error: `etapa debe ser una de: ${ETAPAS_TT.join(", ")}` });
      }
      valores.push(etapa);
      condiciones.push(`t.etapa = $${valores.length}`);
    }

    const { rows } = await pool.query(
      `${SELECT_FICHA_TT}
        ${condiciones.length ? `WHERE ${condiciones.join(" AND ")}` : ""}
        ORDER BY t.alta_en DESC, t.id DESC`,
      valores,
    );
    res.json(rows.map(serializarTT));
  }),
);

export default router;
