import { Router } from "express";

import { enTransaccion, pool } from "../db/index.js";
import { autenticar, exigeCambioResuelto, requiereRol } from "../lib/auth.js";
import { ROLES_GESTION, ROLES_STAFF } from "../lib/roles.js";
import { ruta } from "../lib/ruta.js";
import { ETAPAS_TT, FORMATO_PERIODO, SELECT_FICHA_TT, darAltaTT, serializarTT } from "../lib/trabajos-terminales.js";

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

    const resultado = await enTransaccion((client) =>
      darAltaTT(client, { protocoloId, etapa, periodoIndicado, usuarioId: req.usuario.id }),
    );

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
    // El alumno ve que su TT está en baja pero no el motivo.
    res.json(rows.map((r) => serializarTT(r, { publico: true })));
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
    res.json(rows.map((r) => serializarTT(r)));
  }),
);

export default router;
