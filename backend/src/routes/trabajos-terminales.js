import { Router } from "express";

import { enTransaccion, pool } from "../db/index.js";
import { autenticar, exigeCambioResuelto, requiereRol } from "../lib/auth.js";
import { ROLES_GESTION, ROLES_STAFF } from "../lib/roles.js";
import { ruta } from "../lib/ruta.js";
import { SQL_DIRECTORES } from "./protocolos.js";
import { sqlIntegrantes } from "../lib/equipo.js";
import { vencerSinFallar } from "../lib/vencimiento-tt.js";
import {
  ESTADOS_BAJA_PERMITIDA,
  ESTADOS_LIBERAN_ETAPA,
  ESTADO_BAJA,
  ETAPAS_TT,
  FORMATO_PERIODO,
  MAX_LOTE,
  MAX_MOTIVO_BAJA,
  SELECT_FICHA_TT,
  darAltaTT,
  obtenerTT,
  serializarTT,
} from "../lib/trabajos-terminales.js";
import { registrarBitacora } from "../lib/usuarios.js";
import entregaRouter from "./trabajos-terminales-entrega.js";
import seguimientoRouter from "./trabajos-terminales-seguimiento.js";
import avancesRouter from "./trabajos-terminales-avances.js";
import calificacionesRouter from "./trabajos-terminales-calificaciones.js";
import consultasRouter from "./trabajos-terminales-consultas.js";
import incumplimientosRouter from "./trabajos-terminales-incumplimientos.js";
import validacionRouter from "./trabajos-terminales-validacion.js";
import vistoBuenoRouter from "./trabajos-terminales-visto-bueno.js";

// Módulo 3 (Cursado de TT): alta del TT inscrito, alta por lote, baja y consulta
// (HU-M3-01, HU-M3-02 y HU-M3-12). El TT nace de un protocolo aprobado y hereda
// su equipo, sus directores y sus sinodales.
const router = Router();
router.use(autenticar, exigeCambioResuelto);
// Entrega, validación, visto bueno e incumplimientos (rutas propias).
router.use(
  entregaRouter, validacionRouter, vistoBuenoRouter, incumplimientosRouter,
  seguimientoRouter, avancesRouter, calificacionesRouter, consultasRouter,
);

const texto = (v) => (typeof v === "string" ? v.trim() : "");

function idPositivo(valor) {
  const n = Number(valor);
  return Number.isInteger(n) && n > 0 ? n : null;
}

// Etapa (TT-I por defecto) y periodo opcional de un alta, individual o por lote.
function leerEtapaYPeriodo(cuerpo) {
  const etapa = cuerpo.etapa === undefined || cuerpo.etapa === null ? "TT-I" : cuerpo.etapa;
  if (!ETAPAS_TT.includes(etapa)) return { error: `etapa debe ser una de: ${ETAPAS_TT.join(", ")}` };

  const periodoIndicado = texto(cuerpo.periodo);
  if (cuerpo.periodo != null && cuerpo.periodo !== "" && !FORMATO_PERIODO.test(periodoIndicado)) {
    return { error: "Periodo inválido: usa año de 2 o 4 dígitos y semestre 1 o 2, por ejemplo 2026-2 o 26-2" };
  }
  return { etapa, periodoIndicado };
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

    const { etapa, periodoIndicado, error } = leerEtapaYPeriodo(cuerpo);
    if (error) return res.status(400).json({ error });

    const resultado = await enTransaccion((client) =>
      darAltaTT(client, { protocoloId, etapa, periodoIndicado, usuarioId: req.usuario.id }),
    );

    if (resultado.error) return res.status(resultado.status).json({ error: resultado.error });
    return res.status(resultado.status).json(resultado.ficha);
  }),
);

// POST /api/trabajos-terminales/lote { protocolo_ids, etapa?, periodo? }
//   Da de alta varios protocolos aprobados con la misma etapa y el mismo
//   periodo (HU-M3-01, alta por lote). Cada protocolo va en su propia
//   transacción y con las mismas reglas del alta individual: uno que falle no
//   detiene a los demás. Responde 200 con
//     { solicitados, creados: [ficha...], fallidos: [{ protocolo_id, status, error }] }
//   Un protocolo repetido en la lista se procesa una sola vez. Máximo MAX_LOTE.
router.post(
  "/lote",
  requiereRol(...ROLES_GESTION),
  ruta(async (req, res) => {
    const cuerpo = req.body ?? {};
    const lista = cuerpo.protocolo_ids;
    if (!Array.isArray(lista) || lista.length === 0) {
      return res.status(400).json({ error: "protocolo_ids debe ser una lista con al menos un protocolo" });
    }
    if (lista.length > MAX_LOTE) {
      return res.status(400).json({ error: `Un lote admite como máximo ${MAX_LOTE} protocolos` });
    }
    const ids = lista.map(idPositivo);
    if (ids.some((id) => id === null)) {
      return res.status(400).json({ error: "protocolo_ids solo admite números enteros positivos" });
    }
    const { etapa, periodoIndicado, error } = leerEtapaYPeriodo(cuerpo);
    if (error) return res.status(400).json({ error });

    const unicos = [...new Set(ids)];
    const creados = [];
    const fallidos = [];
    for (const protocoloId of unicos) {
      try {
        const r = await enTransaccion((client) =>
          darAltaTT(client, {
            protocoloId,
            etapa,
            periodoIndicado,
            usuarioId: req.usuario.id,
            detalle: { lote: true },
          }),
        );
        if (r.error) fallidos.push({ protocolo_id: protocoloId, status: r.status, error: r.error });
        else creados.push(r.ficha);
      } catch (err) {
        // Un fallo inesperado en un protocolo no tira el lote; la transacción
        // de ese protocolo ya se deshizo.
        console.error(`[trabajos-terminales] lote: protocolo ${protocoloId}:`, err);
        fallidos.push({ protocolo_id: protocoloId, status: 500, error: "No se pudo procesar este protocolo" });
      }
    }
    res.json({ solicitados: unicos.length, creados, fallidos });
  }),
);

// GET /api/trabajos-terminales/aprobados-sin-tt -> protocolos aprobados que no
// tienen un TT vigente (uno en baja o reprobado por incumplimiento no cuenta), para la lista y el
// contador del alta por lote. El contador es la longitud de la lista.
router.get(
  "/aprobados-sin-tt",
  requiereRol(...ROLES_STAFF),
  ruta(async (req, res) => {
    const { rows } = await pool.query(
      `SELECT p.id AS protocolo_id, p.titulo, p.periodo,
              ${SQL_DIRECTORES} AS directores,
              ${sqlIntegrantes("p")}
         FROM protocolos p
        WHERE p.estado = 'aprobado'
          AND NOT EXISTS (
            SELECT 1 FROM trabajos_terminales t WHERE t.protocolo_id = p.id AND NOT (t.estado = ANY($1)))
        ORDER BY p.titulo, p.id`,
      [ESTADOS_LIBERAN_ETAPA],
    );
    res.json(
      rows.map((r) => ({
        protocolo_id: r.protocolo_id,
        titulo: r.titulo,
        periodo: r.periodo,
        integrantes: r.integrantes ?? [],
        directores: r.directores ?? [],
      })),
    );
  }),
);

// POST /api/trabajos-terminales/:id/baja { motivo }
//   Da de baja un TT: cambia su estado a "baja" con el motivo (obligatorio,
//   hasta MAX_MOTIVO_BAJA caracteres), quién y cuándo; la fila no se borra. Solo
//   el Secretario Ejecutivo y el personal auxiliar. Tras la baja el equipo puede
//   inscribir de nuevo esa etapa.
//   400 sin motivo; 404 si el TT no existe; 409 si ya está en baja.
router.post(
  "/:id/baja",
  requiereRol(...ROLES_GESTION),
  ruta(async (req, res) => {
    const id = idPositivo(req.params.id);
    if (!id) return res.status(400).json({ error: "id debe ser un número entero positivo" });

    const motivo = texto((req.body ?? {}).motivo);
    if (!motivo) return res.status(400).json({ error: "El motivo de la baja es obligatorio" });
    if (motivo.length > MAX_MOTIVO_BAJA) {
      return res.status(400).json({ error: `El motivo admite como máximo ${MAX_MOTIVO_BAJA} caracteres` });
    }

    const resultado = await enTransaccion(async (client) => {
      const { rows } = await client.query(
        "SELECT id, protocolo_id, etapa, estado FROM trabajos_terminales WHERE id = $1 FOR UPDATE",
        [id],
      );
      const tt = rows[0];
      if (!tt) return { status: 404, error: "El TT no existe" };
      if (tt.estado === ESTADO_BAJA) return { status: 409, error: "El TT ya está dado de baja" };
      if (!ESTADOS_BAJA_PERMITIDA.includes(tt.estado)) {
        return { status: 409, error: "Este TT ya no admite baja en su estado actual" };
      }

      await client.query(
        `UPDATE trabajos_terminales
            SET estado = $2, baja_motivo = $3, baja_por = $4, baja_en = now()
          WHERE id = $1`,
        [id, ESTADO_BAJA, motivo, req.usuario.id],
      );
      await registrarBitacora(client, req.usuario.id, "baja_trabajo_terminal", "trabajos_terminales", id, {
        protocolo_id: tt.protocolo_id,
        etapa: tt.etapa,
        estado_anterior: tt.estado,
        motivo,
      });
      return { status: 200, ficha: await obtenerTT(client, id) };
    });

    if (resultado.error) return res.status(resultado.status).json({ error: resultado.error });
    return res.json(resultado.ficha);
  }),
);

// GET /api/trabajos-terminales/mio -> TT de los que la persona es integrante
// (responsable o compañero), el más reciente primero. Solo alumnos; el filtro
// sale de la sesión, así que nadie puede pedir el TT de otra persona.
router.get(
  "/mio",
  requiereRol("alumno"),
  ruta(async (req, res) => {
    await vencerSinFallar();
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
    await vencerSinFallar();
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

    const grupo = texto(req.query.grupo);
    if (req.query.grupo !== undefined && (!grupo || grupo.length > 50)) {
      return res.status(400).json({ error: "grupo debe tener de 1 a 50 caracteres" });
    }
    if (grupo) {
      valores.push(grupo);
      condiciones.push(`seg.grupo = $${valores.length}`);
    }

    const sinProfesor = req.query.sin_profesor;
    if (sinProfesor !== undefined) {
      if (sinProfesor !== "true" && sinProfesor !== "false") {
        return res.status(400).json({ error: "sin_profesor debe ser true o false" });
      }
      valores.push(sinProfesor === "true");
      condiciones.push(`(seg.docente_id IS NULL) = $${valores.length}`);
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
