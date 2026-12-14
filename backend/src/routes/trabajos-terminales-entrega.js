import { Router } from "express";
import multer from "multer";

import { enTransaccion, pool } from "../db/index.js";
import { requiereRol } from "../lib/auth.js";
import { hoyCatt } from "../lib/calendario.js";
import {
  MENSAJE_ESTADO_ENTREGA,
  SELECT_TT_BASICO,
  esIntegrante,
  idPositivo,
  puedeVerEntregas,
} from "../lib/acceso-documentos-tt.js";
import {
  ARCHIVOS_ENTREGA,
  MAX_PDF_BYTES,
  NOMBRE_ARCHIVO,
  borrarDocumentos,
  errorDePdf,
  guardarPdf,
  nombreVisible,
  rutaDocumentoTT,
} from "../lib/entrega-documentos-tt.js";
import { ESTADO_DOCUMENTACION, ESTADO_INSCRITO, obtenerTT } from "../lib/trabajos-terminales.js";
import { registrarBitacora } from "../lib/usuarios.js";
import { ruta } from "../lib/ruta.js";

// Módulo 3: entrega del reporte final y el acuse por el alumno (HU-M3-06),
// historial de entregas y descarga de los PDF. Se monta dentro del router de
// trabajos-terminales, que ya autentica.
const router = Router();

// ---------------------------------------------------------------------------
// Subida del alumno
// ---------------------------------------------------------------------------

const subida = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_PDF_BYTES, files: ARCHIVOS_ENTREGA.length, fields: 0 },
}).fields(ARCHIVOS_ENTREGA.map((name) => ({ name, maxCount: 1 })));

const MENSAJE_SIN_FECHA =
  "La CATT todavía no publica la fecha límite de entrega de este periodo; tu entrega se guardó sin fecha de cierre.";

// Antes de leer los archivos (hasta 20 MB en memoria) se comprueba que la
// persona pertenezca al equipo y que el TT pueda recibir una entrega.
const prechequeoDeSubida = ruta(async (req, res, next) => {
  const id = idPositivo(req.params.id);
  if (!id) return res.status(400).json({ error: "id debe ser un número entero positivo" });
  const { rows } = await pool.query(`${SELECT_TT_BASICO} WHERE t.id = $1`, [id]);
  const tt = rows[0];
  // Un TT ajeno se responde igual que uno inexistente.
  if (!tt || !(await esIntegrante(pool, tt.protocolo_id, req.usuario.id))) {
    return res.status(404).json({ error: "El TT no existe" });
  }
  const error = errorDeEntrega(tt);
  if (error) return res.status(409).json({ error });
  req.tt = tt;
  return next();
});

function errorDeEntrega(tt, hoy = hoyCatt()) {
  if (tt.estado !== ESTADO_INSCRITO) {
    return MENSAJE_ESTADO_ENTREGA[tt.estado] ?? "En este estado el TT ya no recibe entregas";
  }
  if (tt.fecha_limite && hoy > tt.fecha_limite && !tt.exento_vencimiento) {
    return `La fecha límite de entrega (${tt.fecha_limite}) ya pasó: la carga está cerrada. Consulta con la CATT.`;
  }
  return null;
}

// POST /api/trabajos-terminales/:id/entrega (multipart: reporte, acuse)
//   Solo un integrante del equipo, con el TT en "inscrito" y antes de la fecha
//   límite del Calendario. Ambos archivos son PDF de verdad. Al guardar, el TT
//   pasa a "documentacion_entregada". Una carga nueva (tras un rechazo) es otra
//   entrega: las anteriores se conservan como historial.
router.post(
  "/:id/entrega",
  requiereRol("alumno"),
  prechequeoDeSubida,
  subida,
  ruta(async (req, res) => {
    const archivos = req.files ?? {};
    for (const clave of ARCHIVOS_ENTREGA) {
      if (!archivos[clave]?.[0]) {
        return res.status(400).json({ error: `Falta el archivo del ${NOMBRE_ARCHIVO[clave]} firmado` });
      }
    }
    for (const clave of ARCHIVOS_ENTREGA) {
      const error = errorDePdf(archivos[clave][0].buffer, NOMBRE_ARCHIVO[clave]);
      if (error) return res.status(400).json({ error });
    }

    const ttId = req.tt.id;
    const escritos = [];
    try {
      const resultado = await enTransaccion(async (client) => {
        // Se vuelve a comprobar con el TT bloqueado: otra carga, una validación
        // o el vencimiento pudieron adelantarse.
        const { rows } = await client.query(`${SELECT_TT_BASICO} WHERE t.id = $1 FOR UPDATE OF t`, [ttId]);
        const tt = rows[0];
        const error = errorDeEntrega(tt);
        if (error) return { status: 409, error };

        const { rows: [{ siguiente }] } = await client.query(
          "SELECT coalesce(max(numero), 0) + 1 AS siguiente FROM trabajos_terminales_entregas WHERE tt_id = $1",
          [ttId],
        );
        const guardados = {};
        for (const clave of ARCHIVOS_ENTREGA) {
          const archivo = archivos[clave][0];
          const nombre = guardarPdf(ttId, archivo.buffer);
          escritos.push(nombre);
          guardados[clave] = {
            archivo: nombre,
            nombre: nombreVisible(archivo.originalname, `${NOMBRE_ARCHIVO[clave]}.pdf`),
            bytes: archivo.buffer.length,
          };
        }
        const { rows: [entrega] } = await client.query(
          `INSERT INTO trabajos_terminales_entregas
             (tt_id, numero, reporte_archivo, reporte_nombre, reporte_bytes,
              acuse_archivo, acuse_nombre, acuse_bytes, subida_por)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
           RETURNING id`,
          [
            ttId,
            siguiente,
            guardados.reporte.archivo,
            guardados.reporte.nombre,
            guardados.reporte.bytes,
            guardados.acuse.archivo,
            guardados.acuse.nombre,
            guardados.acuse.bytes,
            req.usuario.id,
          ],
        );
        await client.query("UPDATE trabajos_terminales SET estado = $2 WHERE id = $1", [ttId, ESTADO_DOCUMENTACION]);
        await registrarBitacora(client, req.usuario.id, "entregar_documentacion_tt", "trabajos_terminales", ttId, {
          protocolo_id: tt.protocolo_id,
          etapa: tt.etapa,
          entrega_id: entrega.id,
          numero: siguiente,
          fecha_limite: tt.fecha_limite,
          reporte_bytes: guardados.reporte.bytes,
          acuse_bytes: guardados.acuse.bytes,
        });
        return { status: 201, ficha: await obtenerTT(client, ttId), sinFecha: !tt.fecha_limite };
      });

      if (resultado.error) {
        borrarDocumentos(escritos);
        return res.status(resultado.status).json({ error: resultado.error });
      }
      return res
        .status(resultado.status)
        .json(resultado.sinFecha ? { ...resultado.ficha, aviso: MENSAJE_SIN_FECHA } : resultado.ficha);
    } catch (err) {
      borrarDocumentos(escritos);
      throw err;
    }
  }),
);

// ---------------------------------------------------------------------------
// Consulta del historial y descarga
// ---------------------------------------------------------------------------

const SELECT_ENTREGAS = `
  SELECT e.id, e.numero, e.estado, e.subida_en, e.revisada_en, e.rechazo_motivo,
         e.reporte_nombre, e.reporte_bytes, e.acuse_nombre, e.acuse_bytes,
         concat_ws(' ', us.nombre, us.apellido_paterno, us.apellido_materno) AS subida_por,
         concat_ws(' ', ur.nombre, ur.apellido_paterno, ur.apellido_materno) AS revisada_por,
         COALESCE((SELECT json_agg(json_build_object(
                     'docente_id', vb.docente_id,
                     'nombre', concat_ws(' ', vu.nombre, vu.apellido_paterno, vu.apellido_materno),
                     'en', vb.creado_en) ORDER BY vb.creado_en)
                     FROM trabajos_terminales_vistos_buenos vb
                     JOIN usuarios vu ON vu.id = vb.docente_id
                    WHERE vb.entrega_id = e.id), '[]'::json) AS vistos_buenos
    FROM trabajos_terminales_entregas e
    LEFT JOIN usuarios us ON us.id = e.subida_por
    LEFT JOIN usuarios ur ON ur.id = e.revisada_por`;

// GET /api/trabajos-terminales/:id/entregas -> historial de entregas del TT, la
// más reciente primero, con el estado de cada una, el motivo del rechazo y los
// vistos buenos de los directores. Equipo, directores y personal de la CATT.
router.get(
  "/:id/entregas",
  ruta(async (req, res) => {
    const id = idPositivo(req.params.id);
    if (!id) return res.status(400).json({ error: "id debe ser un número entero positivo" });
    const { rows: tts } = await pool.query("SELECT id, protocolo_id FROM trabajos_terminales WHERE id = $1", [id]);
    if (!tts[0] || !(await puedeVerEntregas(pool, req.usuario, tts[0]))) {
      return res.status(404).json({ error: "El TT no existe" });
    }
    const { rows } = await pool.query(`${SELECT_ENTREGAS} WHERE e.tt_id = $1 ORDER BY e.numero DESC`, [id]);
    res.json(
      rows.map((e) => ({
        id: e.id,
        numero: e.numero,
        estado: e.estado,
        subida_en: e.subida_en,
        subida_por: e.subida_por,
        revisada_en: e.revisada_en,
        revisada_por: e.revisada_por,
        rechazo_motivo: e.rechazo_motivo,
        reporte: { nombre: e.reporte_nombre, bytes: e.reporte_bytes },
        acuse: { nombre: e.acuse_nombre, bytes: e.acuse_bytes },
        vistos_buenos: e.vistos_buenos,
      })),
    );
  }),
);

// GET /api/trabajos-terminales/:id/entregas/:entregaId/:archivo (reporte|acuse)
//   Descarga el PDF. Mismo alcance que el historial: un alumno ajeno al equipo
//   recibe 404, igual que si el archivo no existiera.
router.get(
  "/:id/entregas/:entregaId/:archivo",
  ruta(async (req, res, next) => {
    const id = idPositivo(req.params.id);
    const entregaId = idPositivo(req.params.entregaId);
    const { archivo } = req.params;
    if (!id || !entregaId || !ARCHIVOS_ENTREGA.includes(archivo)) {
      return res.status(404).json({ error: "El archivo no existe" });
    }
    const { rows } = await pool.query(
      `SELECT t.protocolo_id, e.reporte_archivo, e.reporte_nombre, e.acuse_archivo, e.acuse_nombre
         FROM trabajos_terminales_entregas e
         JOIN trabajos_terminales t ON t.id = e.tt_id
        WHERE e.id = $1 AND t.id = $2`,
      [entregaId, id],
    );
    const fila = rows[0];
    if (!fila || !(await puedeVerEntregas(pool, req.usuario, fila))) {
      return res.status(404).json({ error: "El archivo no existe" });
    }
    res.type("application/pdf");
    res.set("X-Content-Type-Options", "nosniff");
    res.download(rutaDocumentoTT(fila[`${archivo}_archivo`]), fila[`${archivo}_nombre`], (err) => {
      if (err && !res.headersSent) {
        err.status = err.code === "ENOENT" ? 404 : 500;
        next(err);
      }
    });
  }),
);

export default router;
