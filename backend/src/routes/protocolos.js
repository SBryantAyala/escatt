import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Router } from "express";
import multer from "multer";

import { enTransaccion, pool } from "../db/index.js";
import { autenticar, exigeCambioResuelto, requiereRol } from "../lib/auth.js";
import { aplicarDictamen, archivarEvaluaciones, guardarVersionInicial } from "../lib/dictamen.js";
import { sqlCarreraVisible } from "../lib/alumnos.js";
import {
  ESTADOS_VIGENTES,
  MAX_INTEGRANTES,
  esIntegrante,
  listaDeCorreos,
  parsearLista,
  periodoElegibleDe,
  protocoloPorCorregirDe,
  protocoloVigenteDe,
  sqlIntegrantes,
  validarEquipo,
  validarReingreso,
} from "../lib/equipo.js";
import { ROLES_STAFF, tieneRol } from "../lib/roles.js";
import { ruta } from "../lib/ruta.js";
import { exigirEtapaAbierta } from "../lib/calendario.js";
import { registrarBitacora } from "../lib/usuarios.js";

// Módulo 2: protocolos de TT.
//   HU-18  el alumno registra su protocolo (POST /, GET /mio)
//   HU-19  el Secretario Ejecutivo lo turna a una Academia (PATCH /:id/academia)
//   HU-20  el Presidente de esa Academia asigna 3 sinodales (PUT /:id/sinodales)
//   HU-21  cada sinodal entrega su evaluación (GET /por-evaluar, POST /:id/evaluacion)
//   HU-23  el responsable corrige y reenvía uno no aprobado (POST /:id/reenvio)
//   HU-25  el director consulta los protocolos que dirige (GET /dirigidos)
// El contrato completo (formas de request/response) está en docs/api-protocolos.md.
const router = Router();
router.use(autenticar, exigeCambioResuelto);

// Personal que consulta cualquier protocolo (HU-20: "el Secretario Ejecutivo
// y el administrador consultan la asignación de cualquier Academia").
const ROLES_CONSULTA = ["admin_sistema", ...ROLES_STAFF];

// Un alumno con un protocolo vigente (ESTADOS_VIGENTES, de lib/equipo.js) no
// puede registrar otro ni sumarse a uno. Uno "no_aprobado" en la ronda 1 se
// corrige y reenvía una sola vez (HU-23, POST /:id/reenvio): vuelve a
// evaluación en la ronda 2 y, si sale otra vez no aprobado, causa "baja".

// HU-23: con un protocolo no aprobado que aún se puede corregir y reenviar no
// se registra otro (ni como responsable ni como integrante de ese equipo).
const MSG_POR_CORREGIR =
  "Tu protocolo no aprobado todavía se puede corregir y reenviar; no puedes registrar otro mientras tanto";

const SINODALES_POR_PROTOCOLO = 3;
const MAX_DIRECTORES = 2;
const MAX_TITULO = 300;
const MAX_RESUMEN = 5000;

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIR_VISTOS_BUENOS = path.join(__dirname, "..", "..", "uploads", "protocolos");
fs.mkdirSync(DIR_VISTOS_BUENOS, { recursive: true });

const TAMANO_MAXIMO = 10 * 1024 * 1024; // 10 MB
const EXT_PERMITIDA = { "application/pdf": ".pdf", "image/jpeg": ".jpg", "image/png": ".png" };

const upload = multer({
  storage: multer.diskStorage({
    destination: DIR_VISTOS_BUENOS,
    filename: (_req, file, cb) => cb(null, `${crypto.randomUUID()}${EXT_PERMITIDA[file.mimetype]}`),
  }),
  limits: { fileSize: TAMANO_MAXIMO },
  fileFilter: (_req, file, cb) => {
    if (!EXT_PERMITIDA[file.mimetype]) {
      const err = new Error("Formato no permitido; solo PDF, JPG o PNG");
      err.status = 400;
      return cb(err);
    }
    cb(null, true);
  },
});

const texto = (v) => (typeof v === "string" ? v.trim() : "");

function idDeParams(req) {
  const id = Number(req.params.id);
  return Number.isInteger(id) && id > 0 ? id : null;
}

function borrarArchivo(nombreArchivo) {
  if (!nombreArchivo) return;
  fs.unlink(path.join(DIR_VISTOS_BUENOS, nombreArchivo), () => {});
}

// Lista de ids enteros positivos sin repetir. Acepta un arreglo JSON (body
// JSON) o, en multipart, el campo repetido, "[1,2]" o "1,2". null si algún
// valor no es un id válido.
const listaDeIds = (valor) =>
  parsearLista(valor, (v) => {
    const n = Number(v);
    return Number.isInteger(n) && n > 0 ? n : null;
  });

// Ficha de protocolo: lo mismo para la lista y para el detalle, así el
// frontend puede reemplazar una fila con la respuesta de cualquier escritura.
// Directores del protocolo: los docentes primero (por apellido) y el externo,
// si hay, al final. Así el externo nunca aparece como primer director.
export const SQL_DIRECTORES = `(SELECT json_agg(
            CASE WHEN d.externo_id IS NULL
              THEN json_build_object(
                     'id', d.docente_id, 'externo_id', NULL::int, 'externo', false,
                     'nombre', concat_ws(' ', du.nombre, du.apellido_paterno, du.apellido_materno),
                     'academia', CASE WHEN da.id IS NOT NULL
                       THEN json_build_object('id', da.id, 'nombre', da.nombre)
                     END)
              ELSE json_build_object(
                     'id', NULL::int, 'externo_id', e.id, 'externo', true,
                     'nombre', e.nombre, 'institucion', e.institucion, 'academia', NULL)
            END
            ORDER BY d.externo_id IS NOT NULL, COALESCE(du.apellido_paterno, e.nombre), COALESCE(du.nombre, e.nombre))
     FROM protocolo_directores d
     LEFT JOIN usuarios du ON du.id = d.docente_id
     LEFT JOIN docentes dd ON dd.usuario_id = d.docente_id
     LEFT JOIN academias da ON da.id = dd.academia_id
     LEFT JOIN directores_externos e ON e.id = d.externo_id
    WHERE d.protocolo_id = p.id)`;

const SELECT_FICHA = `
  SELECT p.id, p.titulo, p.resumen, p.periodo, p.estado, p.ronda, p.creado_en,
         (p.visto_bueno_archivo IS NOT NULL) AS tiene_visto_bueno,
         p.academia_asignada_en,
         p.alumno_id, a.boleta, ${sqlCarreraVisible("a")} AS carrera,
         au.nombre, au.apellido_paterno, au.apellido_materno,
         ac.id AS academia_id, ac.nombre AS academia_nombre,
         ac.color AS academia_color, ac.icono AS academia_icono,
         ac.presidente_id AS academia_presidente_id,
         -- Solicitud de cambio de título aprobada más reciente que trae el
         -- protocolo corregido: es el documento que se vuelve a evaluar.
         (SELECT ct.id FROM solicitudes_cambio_titulo ct
           WHERE ct.protocolo_id = p.id AND ct.estado = 'aprobada' AND ct.protocolo_archivo IS NOT NULL
           ORDER BY ct.resuelta_en DESC, ct.id DESC LIMIT 1) AS protocolo_corregido_solicitud_id,
         ${SQL_DIRECTORES} AS directores,
         (SELECT json_agg(
                   json_build_object(
                     'id', s.docente_id,
                     'nombre', concat_ws(' ', su.nombre, su.apellido_paterno, su.apellido_materno),
                     'evaluo', s.dictamen IS NOT NULL,
                     'activo', su.estado = 'activa')
                   ORDER BY su.apellido_paterno, su.nombre)
            FROM protocolo_sinodales s
            JOIN usuarios su ON su.id = s.docente_id
           WHERE s.protocolo_id = p.id) AS sinodales,
         ${sqlIntegrantes("p")}
  FROM protocolos p
  JOIN alumnos a   ON a.usuario_id = p.alumno_id
  JOIN usuarios au ON au.id = p.alumno_id
  LEFT JOIN academias ac ON ac.id = p.academia_id
`;

function serializarFicha(r) {
  return {
    id: r.id,
    titulo: r.titulo,
    resumen: r.resumen,
    periodo: r.periodo,
    estado: r.estado,
    ronda: r.ronda,
    creado_en: r.creado_en,
    tiene_visto_bueno: r.tiene_visto_bueno,
    // id de la solicitud de cambio de título con el protocolo corregido
    // (GET /api/cambios-titulo/:id/protocolo), o null.
    protocolo_corregido_solicitud_id: r.protocolo_corregido_solicitud_id ?? null,
    integrantes: r.integrantes ?? [],
    alumno: {
      id: r.alumno_id,
      nombre: [r.nombre, r.apellido_paterno, r.apellido_materno].filter(Boolean).join(" "),
      boleta: r.boleta,
      carrera: r.carrera,
    },
    directores: r.directores ?? [],
    academia: r.academia_id
      ? { id: r.academia_id, nombre: r.academia_nombre, color: r.academia_color, icono: r.academia_icono }
      : null,
    academia_asignada_en: r.academia_asignada_en,
    sinodales: r.sinodales ?? [],
  };
}

async function obtenerFila(id, client = pool) {
  const { rows } = await client.query(`${SELECT_FICHA} WHERE p.id = $1`, [id]);
  return rows[0] ?? null;
}

// HU-23: versiones de cada ronda y observaciones archivadas de rondas
// anteriores, por protocolo. Las archivadas de la ronda en curso (p. ej. de
// un sinodal sustituido en la ronda 2) se ocultan mientras no hay dictamen,
// igual que las evaluaciones vigentes.
async function versionesYAnteriores(client, protocolos) {
  const versiones = new Map();
  const anteriores = new Map();
  const ids = protocolos.map((p) => p.id);
  if (ids.length === 0) return { versiones, anteriores };

  const { rows: vers } = await client.query(
    `SELECT protocolo_id, ronda, titulo, resumen, (archivo IS NOT NULL) AS tiene_archivo, enviado_en
       FROM protocolo_versiones WHERE protocolo_id = ANY($1)
      ORDER BY protocolo_id, ronda`,
    [ids],
  );
  for (const v of vers) {
    if (!versiones.has(v.protocolo_id)) versiones.set(v.protocolo_id, []);
    versiones.get(v.protocolo_id).push({
      ronda: v.ronda,
      titulo: v.titulo,
      resumen: v.resumen,
      tiene_archivo: v.tiene_archivo,
      enviado_en: v.enviado_en,
    });
  }

  const { rows: hist } = await client.query(
    `SELECT h.protocolo_id, h.ronda, h.dictamen, h.observaciones, h.evaluado_en,
            concat_ws(' ', u.nombre, u.apellido_paterno, u.apellido_materno) AS sinodal
       FROM protocolo_evaluaciones_historial h
       JOIN protocolos p ON p.id = h.protocolo_id
       JOIN usuarios u   ON u.id = h.docente_id
      WHERE h.protocolo_id = ANY($1)
        AND NOT (p.estado IN ('registrado', 'en_evaluacion') AND h.ronda = p.ronda)
      ORDER BY h.protocolo_id, h.ronda, h.evaluado_en, h.id`,
    [ids],
  );
  for (const h of hist) {
    if (!anteriores.has(h.protocolo_id)) anteriores.set(h.protocolo_id, []);
    anteriores.get(h.protocolo_id).push({
      sinodal: h.sinodal,
      dictamen: h.dictamen,
      observaciones: h.observaciones,
      evaluado_en: h.evaluado_en,
      ronda: h.ronda,
    });
  }
  return { versiones, anteriores };
}

// Agrega versiones y observaciones_anteriores a fichas ya serializadas.
async function conHistorial(fichas, client = pool) {
  const { versiones, anteriores } = await versionesYAnteriores(client, fichas);
  return fichas.map((f) => ({
    ...f,
    versiones: versiones.get(f.id) ?? [],
    observaciones_anteriores: anteriores.get(f.id) ?? [],
  }));
}

async function fichaCompleta(id) {
  const [ficha] = await conHistorial([serializarFicha(await obtenerFila(id))]);
  return ficha;
}

// ¿Quién puede ver un protocolo? Personal CATT/admin, los alumnos del equipo, sus
// directores, sus sinodales y el Presidente de la Academia a la que se turnó.
function puedeVerProtocolo(usuario, fila) {
  if (tieneRol(usuario, ...ROLES_CONSULTA)) return true;
  if (usuario.id === fila.alumno_id || esIntegrante(usuario.id, fila.integrantes)) return true;
  if (fila.academia_presidente_id === usuario.id) return true;
  return [...(fila.directores ?? []), ...(fila.sinodales ?? [])].some((p) => p.id === usuario.id);
}

// Academia que preside el usuario (o null). academias.presidente_id es la
// fuente de verdad; el rol presidente_academia se mantiene en sincronía.
async function academiaPresidida(usuarioId, client = pool) {
  const { rows } = await client.query("SELECT id FROM academias WHERE presidente_id = $1", [usuarioId]);
  return rows[0]?.id ?? null;
}

// ---------------------------------------------------------------------------
// HU-25: protocolos que dirijo
// ---------------------------------------------------------------------------

async function observacionesPorProtocolo(client, protocoloIds) {
  const mapa = new Map();
  if (protocoloIds.length === 0) return mapa;
  const { rows } = await client.query(
    `SELECT s.protocolo_id, s.dictamen, s.observaciones, s.evaluado_en,
            concat_ws(' ', u.nombre, u.apellido_paterno, u.apellido_materno) AS sinodal
       FROM protocolo_sinodales s
       JOIN protocolos p ON p.id = s.protocolo_id
       JOIN usuarios u ON u.id = s.docente_id
      WHERE s.protocolo_id = ANY($1)
        AND p.estado IN ('aprobado', 'no_aprobado', 'baja')
        AND s.dictamen IS NOT NULL
        AND nullif(btrim(s.observaciones), '') IS NOT NULL
      ORDER BY s.evaluado_en, s.docente_id`,
    [protocoloIds],
  );
  for (const r of rows) {
    if (!mapa.has(r.protocolo_id)) mapa.set(r.protocolo_id, []);
    mapa.get(r.protocolo_id).push({
      sinodal: r.sinodal,
      dictamen: r.dictamen,
      observaciones: r.observaciones,
      evaluado_en: r.evaluado_en,
    });
  }
  return mapa;
}

// GET /api/protocolos/dirigidos -> protocolos donde la persona autenticada
// es director (uno de los dos), con la Academia, el avance de la evaluación
// y, si aplica, las observaciones. Solo cuentas con perfil de docente (HU-25).
//
// No recibe parámetros: el filtro sale siempre de la sesión, así que nadie
// puede pedir los protocolos de otro director.
router.get(
  "/dirigidos",
  ruta(async (req, res) => {
    if (!req.usuario.perfiles?.includes("docente")) {
      return res.status(403).json({ error: "Solo el personal docente puede consultar protocolos que dirige" });
    }

    const { rows } = await pool.query(
      `SELECT p.id, p.titulo, p.resumen, p.periodo, p.estado, p.ronda, p.creado_en,
              a.boleta, ${sqlCarreraVisible("a")} AS carrera,
              u.nombre, u.apellido_paterno, u.apellido_materno,
              ac.id AS academia_id, ac.nombre AS academia_nombre,
              -- Ordenar por entrega evita asociar posiciones con los sinodales.
              (SELECT json_agg(json_build_object('entrego', s.dictamen IS NOT NULL)
                               ORDER BY (s.dictamen IS NOT NULL))
                 FROM protocolo_sinodales s
                WHERE s.protocolo_id = p.id) AS sinodales,
              ${SQL_DIRECTORES} AS directores,
              ${sqlIntegrantes("p")}
         FROM protocolo_directores pd
         JOIN protocolos p ON p.id = pd.protocolo_id
         JOIN alumnos a    ON a.usuario_id = p.alumno_id
         JOIN usuarios u   ON u.id = p.alumno_id
         LEFT JOIN academias ac ON ac.id = p.academia_id
        WHERE pd.docente_id = $1
        ORDER BY p.creado_en DESC, p.id DESC`,
      [req.usuario.id],
    );

    const observaciones = await observacionesPorProtocolo(
      pool,
      rows.map((r) => r.id),
    );

    res.json(
      await conHistorial(
        rows.map((r) => ({
          id: r.id,
          titulo: r.titulo,
          periodo: r.periodo,
          estado: r.estado,
          ronda: r.ronda,
          creado_en: r.creado_en,
          alumno: {
            nombre: [r.nombre, r.apellido_paterno, r.apellido_materno].filter(Boolean).join(" "),
            boleta: r.boleta,
            carrera: r.carrera,
          },
          integrantes: r.integrantes ?? [],
          directores: r.directores ?? [],
          observaciones: observaciones.get(r.id) ?? [],
          resumen: r.resumen,
          academia: r.academia_id ? { id: r.academia_id, nombre: r.academia_nombre } : null,
          sinodales: r.sinodales ?? [],
        })),
      ),
    );
  }),
);

// ---------------------------------------------------------------------------
// HU-21: el sinodal evalúa
// ---------------------------------------------------------------------------

const DICTAMENES = ["aprobado", "no_aprobado"];
const MAX_OBSERVACIONES = 5000;

async function alRegistrarEvaluacion(client, protocoloId) {
  await aplicarDictamen(client, protocoloId);
}

// Para el sinodal (HU-23): las versiones del protocolo y, en la ronda 2, SU
// evaluación de la ronda anterior que se archivó al reenviar (null si su
// aprobación se conservó o si no había evaluado). No incluye las de los otros
// sinodales.
async function paraSinodal(fichas, docenteId, client = pool) {
  const { versiones } = await versionesYAnteriores(client, fichas);
  const ids = fichas.map((f) => f.id);
  const { rows } = ids.length
    ? await client.query(
        `SELECT DISTINCT ON (h.protocolo_id) h.protocolo_id, h.dictamen, h.observaciones, h.evaluado_en, h.ronda
           FROM protocolo_evaluaciones_historial h
           JOIN protocolos p ON p.id = h.protocolo_id
          WHERE h.docente_id = $1 AND h.protocolo_id = ANY($2) AND h.ronda < p.ronda
          ORDER BY h.protocolo_id, h.archivada_en DESC, h.id DESC`,
        [docenteId, ids],
      )
    : { rows: [] };
  const anterior = new Map(rows.map((r) => [r.protocolo_id, r]));
  return fichas.map((f) => {
    const a = anterior.get(f.id);
    return {
      ...f,
      versiones: versiones.get(f.id) ?? [],
      mi_evaluacion_anterior: a
        ? { dictamen: a.dictamen, observaciones: a.observaciones, evaluado_en: a.evaluado_en, ronda: a.ronda }
        : null,
    };
  });
}

// GET /api/protocolos/por-evaluar -> protocolos donde la persona es sinodal,
// con SU evaluación (null si no la ha entregado). Primero los pendientes.
// Solo cuentas con perfil de docente; el filtro sale de la sesión.
router.get(
  "/por-evaluar",
  ruta(async (req, res) => {
    if (!req.usuario.perfiles?.includes("docente")) {
      return res.status(403).json({ error: "Solo el personal docente puede evaluar protocolos" });
    }
    const { rows } = await pool.query(
      `${SELECT_FICHA}
         JOIN protocolo_sinodales ms ON ms.protocolo_id = p.id AND ms.docente_id = $1
        ORDER BY (ms.dictamen IS NOT NULL), p.creado_en ASC, p.id ASC`,
      [req.usuario.id],
    );
    // SELECT_FICHA no trae la evaluación propia; se consulta aparte para no
    // exponer la de los otros sinodales en la ficha común.
    const { rows: propias } = await pool.query(
      `SELECT protocolo_id, dictamen, observaciones, evaluado_en
         FROM protocolo_sinodales WHERE docente_id = $1`,
      [req.usuario.id],
    );
    const porProtocolo = new Map(propias.map((e) => [e.protocolo_id, e]));
    res.json(
      await paraSinodal(
        rows.map((r) => {
          const e = porProtocolo.get(r.id);
          return {
            ...serializarFicha(r),
            mi_evaluacion: e?.dictamen
              ? { dictamen: e.dictamen, observaciones: e.observaciones, evaluado_en: e.evaluado_en }
              : null,
          };
        }),
        req.usuario.id,
      ),
    );
  }),
);

// POST /api/protocolos/:id/evaluacion { dictamen, observaciones? } -> el
// sinodal entrega su evaluación (HU-21). Observaciones obligatorias si es
// "no_aprobado". Una vez entregada no se puede modificar.
//
// En modo estricto se valida la etapa de evaluación de la ronda en curso.
router.post(
  "/:id/evaluacion",
  ruta(async (req, res) => {
    const id = idDeParams(req);
    if (!id) return res.status(400).json({ error: "El id debe ser un número entero positivo" });
    const dictamen = texto(req.body?.dictamen);
    const observaciones = texto(req.body?.observaciones) || null;
    if (!DICTAMENES.includes(dictamen)) {
      return res.status(400).json({ error: "dictamen debe ser aprobado o no_aprobado" });
    }
    if (dictamen === "no_aprobado" && !observaciones) {
      return res.status(400).json({ error: "Escribe tus observaciones para marcar el protocolo como no aprobado" });
    }
    if (observaciones && observaciones.length > MAX_OBSERVACIONES) {
      return res.status(400).json({ error: `Las observaciones no pueden pasar de ${MAX_OBSERVACIONES} caracteres` });
    }

    const resultado = await enTransaccion(async (client) => {
      const { rows: prot } = await client.query("SELECT estado, periodo, ronda FROM protocolos WHERE id = $1 FOR UPDATE", [id]);
      if (!prot[0]) return { status: 404, error: "No existe ese protocolo" };

      const { rows: asignado } = await client.query(
        "SELECT dictamen FROM protocolo_sinodales WHERE protocolo_id = $1 AND docente_id = $2",
        [id, req.usuario.id],
      );
      if (!asignado[0]) return { status: 403, error: "Solo puedes evaluar protocolos donde eres sinodal" };
      if (asignado[0].dictamen) {
        return { status: 409, error: "Ya entregaste tu evaluación de este protocolo; no se puede modificar" };
      }
      if (prot[0].estado !== "en_evaluacion") {
        return { status: 409, error: "Este protocolo ya no está en evaluación" };
      }

      const etapa = prot[0].ronda === 2 ? "evaluacion_2" : "evaluacion_1";
      await exigirEtapaAbierta(prot[0].periodo, etapa, undefined, client);

      await client.query(
        `UPDATE protocolo_sinodales
            SET dictamen = $1, observaciones = $2, evaluado_en = now()
          WHERE protocolo_id = $3 AND docente_id = $4`,
        [dictamen, observaciones, id, req.usuario.id],
      );
      await registrarBitacora(client, req.usuario.id, "evaluar_protocolo", "protocolos", id, { dictamen });
      await alRegistrarEvaluacion(client, id);
      return null;
    });
    if (resultado) return res.status(resultado.status).json({ error: resultado.error });

    const [ficha] = await paraSinodal([serializarFicha(await obtenerFila(id))], req.usuario.id);
    const { rows } = await pool.query(
      "SELECT dictamen, observaciones, evaluado_en FROM protocolo_sinodales WHERE protocolo_id = $1 AND docente_id = $2",
      [id, req.usuario.id],
    );
    res.status(201).json({ ...ficha, mi_evaluacion: rows[0] });
  }),
);

// ---------------------------------------------------------------------------
// HU-18: registrar protocolo
// ---------------------------------------------------------------------------

// GET /api/protocolos/mio -> protocolos de los que el alumno es integrante
// (responsable o compañero), el más reciente primero, para que vea su estado (HU-18, criterio 4).
router.get(
  "/mio",
  requiereRol("alumno"),
  ruta(async (req, res) => {
    const { rows } = await pool.query(
      `${SELECT_FICHA}
        WHERE EXISTS (SELECT 1 FROM protocolo_integrantes mi WHERE mi.protocolo_id = p.id AND mi.alumno_id = $1)
        ORDER BY p.creado_en DESC, p.id DESC`,
      [req.usuario.id],
    );
    const observaciones = await observacionesPorProtocolo(
      pool,
      rows.map((r) => r.id),
    );
    res.json(
      await conHistorial(rows.map((r) => ({ ...serializarFicha(r), observaciones: observaciones.get(r.id) ?? [] }))),
    );
  }),
);

// GET /api/protocolos/candidatos-director -> docentes activos que el alumno
// puede elegir como director en el formulario de registro. El alumno no
// tiene acceso a /api/usuarios, por eso este catálogo reducido.
router.get(
  "/candidatos-director",
  requiereRol("alumno"),
  ruta(async (_req, res) => {
    const { rows } = await pool.query(
      `SELECT u.id, concat_ws(' ', u.nombre, u.apellido_paterno, u.apellido_materno) AS nombre,
              ac.id AS academia_id, ac.nombre AS academia
         FROM docentes d
         JOIN usuarios u ON u.id = d.usuario_id
         JOIN academias ac ON ac.id = d.academia_id
        WHERE u.estado = 'activa'
        ORDER BY u.apellido_paterno, u.nombre`,
    );
    res.json(rows);
  }),
);

// POST /api/protocolos/companeros/validar { correo } -> comprueba, antes de
// registrar, que un compañero puede entrar al equipo (alumno activo, elegible
// en el periodo de quien registra y sin otro protocolo vigente) y devuelve
// solo su nombre y carrera para confirmarlo en pantalla. Si no puede, un 409
// con el mismo mensaje para cualquier motivo (no revela la elegibilidad ni
// los protocolos de otro alumno). Solo lo usa quien puede registrar.
router.post(
  "/companeros/validar",
  requiereRol("alumno"),
  ruta(async (req, res) => {
    const correos = listaDeCorreos([texto(req.body?.correo)]);
    if (!correos || correos.length !== 1) {
      return res.status(400).json({ error: "Escribe el correo institucional de tu compañero" });
    }
    if (correos[0] === req.usuario.correo.toLowerCase()) {
      return res.status(400).json({ error: "Ese correo es el tuyo; ya eres parte del equipo" });
    }
    const periodo = await periodoElegibleDe(pool, req.usuario.id);
    if (!periodo || (await protocoloVigenteDe(pool, req.usuario.id)) || (await protocoloPorCorregirDe(pool, req.usuario.id))) {
      return res.status(409).json({ error: "Solo puedes armar un equipo si puedes registrar un protocolo" });
    }
    const v = await validarEquipo(pool, correos, { periodo });
    if (v.error) return res.status(v.status).json({ error: v.error });
    const [c] = v.companeros;
    res.json({ correo: c.correo, nombre: c.nombre, carrera: c.carrera });
  }),
);

// POST /api/protocolos (multipart: titulo, resumen, directores, visto_bueno,
// integrantes?) -> registra el protocolo en estado "registrado" (HU-18). Quien
// lo registra es el responsable del equipo; `integrantes` son los correos de
// sus compañeros (opcional, máx. MAX_INTEGRANTES alumnos contándolo a él).
//
// Pendiente (HU-27): la ventana de registro (semana hábil posterior a la
// primera evaluación ordinaria) depende del Calendario de Actividades de la
// CATT, que todavía no existe. Cuando exista, se valida aquí.
router.post(
  "/",
  requiereRol("alumno"),
  upload.single("visto_bueno"),
  ruta(async (req, res) => {
    const rechazar = (status, error) => {
      if (req.file) borrarArchivo(req.file.filename);
      return res.status(status).json({ error });
    };

    const titulo = texto(req.body.titulo);
    const resumen = texto(req.body.resumen);
    if (!titulo || titulo.length > MAX_TITULO) {
      return rechazar(400, `El título es obligatorio (máx. ${MAX_TITULO} caracteres)`);
    }
    if (!resumen || resumen.length > MAX_RESUMEN) {
      return rechazar(400, `El resumen/objetivo es obligatorio (máx. ${MAX_RESUMEN} caracteres)`);
    }
    const directores = listaDeIds(req.body.directores);
    if (!directores) {
      return rechazar(400, "Elige uno o dos directores distintos");
    }
    const externos = listaDeIds(req.body.directores_externos);
    if (!externos) {
      return rechazar(400, "directores_externos debe ser una lista de ids válidos");
    }
    if (directores.length < 1) {
      return rechazar(400, "Elige al menos un director docente de ESCOM");
    }
    if (externos.length > 1 || directores.length + externos.length > MAX_DIRECTORES) {
      return rechazar(400, "Elige uno o dos directores distintos; solo uno puede ser externo");
    }
    const correos = listaDeCorreos(req.body.integrantes);
    if (!correos) {
      return rechazar(400, "integrantes debe ser una lista de correos de tus compañeros de equipo");
    }
    if (correos.includes(req.usuario.correo.toLowerCase())) {
      return rechazar(400, "Tú ya eres parte del equipo; no te agregues otra vez");
    }
    if (1 + correos.length > MAX_INTEGRANTES) {
      return rechazar(400, `El equipo puede tener hasta ${MAX_INTEGRANTES} alumnos, contándote a ti`);
    }
    if (!req.file) {
      return rechazar(400, "Adjunta la constancia del visto bueno de tu director (PDF, JPG o PNG)");
    }

    // El protocolo es del periodo de la elegibilidad más reciente de quien lo
    // registra; sus compañeros deben ser elegibles en ese mismo periodo.
    const periodo = await periodoElegibleDe(pool, req.usuario.id);
    if (!periodo) {
      return rechazar(
        409,
        "Para registrar tu protocolo, la CATT debe haber validado tu elegibilidad para TT en el periodo actual",
      );
    }

    if (await protocoloVigenteDe(pool, req.usuario.id)) {
      return rechazar(409, "Ya tienes un protocolo registrado o formas parte de uno; no puedes registrar otro");
    }
    if (await protocoloPorCorregirDe(pool, req.usuario.id)) {
      return rechazar(409, MSG_POR_CORREGIR);
    }

    const { rows: docentes } = await pool.query(
      `SELECT u.id FROM docentes d JOIN usuarios u ON u.id = d.usuario_id
        WHERE d.usuario_id = ANY($1) AND u.estado = 'activa'`,
      [directores],
    );
    if (docentes.length !== directores.length) {
      return rechazar(400, "Cada director debe ser un docente con cuenta activa");
    }

    if (externos.length > 0) {
      const { rows: encontrados } = await pool.query(
        "SELECT id FROM directores_externos WHERE id = ANY($1)",
        [externos],
      );
      if (encontrados.length !== externos.length) {
        return rechazar(400, "El director externo elegido no existe");
      }
    }

    let id;
    try {
      const resultado = await enTransaccion(async (client) => {
        // Se bloquea a todo el equipo (en orden de id, para no trabarse con
        // otro registro) y se valida ya bloqueado: así nadie lo suma a otro
        // protocolo ni cambia su cuenta o elegibilidad antes del commit.
        await client.query(
          `SELECT 1 FROM alumnos a JOIN usuarios u ON u.id = a.usuario_id
            WHERE a.usuario_id = $1 OR lower(u.correo) = ANY($2)
            ORDER BY a.usuario_id FOR UPDATE OF a`,
          [req.usuario.id, correos],
        );
        if (await protocoloVigenteDe(client, req.usuario.id)) {
          return { status: 409, error: "Ya tienes un protocolo registrado o formas parte de uno; no puedes registrar otro" };
        }
        if (await protocoloPorCorregirDe(client, req.usuario.id)) return { status: 409, error: MSG_POR_CORREGIR };
        const v = await validarEquipo(client, correos, { periodo, bloquear: true });
        if (v.error) return v;
        const { companeros } = v;
        await exigirEtapaAbierta(periodo, "registro", undefined, client);

        const { rows } = await client.query(
          `INSERT INTO protocolos (alumno_id, titulo, resumen, periodo, visto_bueno_archivo)
           VALUES ($1, $2, $3, $4, $5) RETURNING id`,
          [req.usuario.id, titulo, resumen, periodo, req.file.filename],
        );
        const nuevoId = rows[0].id;
        await client.query(
          "INSERT INTO protocolo_integrantes (protocolo_id, alumno_id) SELECT $1, unnest($2::int[])",
          [nuevoId, [req.usuario.id, ...companeros.map((c) => c.id)]],
        );
        for (const docenteId of directores) {
          await client.query(
            "INSERT INTO protocolo_directores (protocolo_id, docente_id) VALUES ($1, $2)",
            [nuevoId, docenteId],
          );
        }
        for (const externoId of externos) {
          await client.query(
            "INSERT INTO protocolo_directores (protocolo_id, externo_id) VALUES ($1, $2)",
            [nuevoId, externoId],
          );
        }
        await registrarBitacora(client, req.usuario.id, "registrar_protocolo", "protocolos", nuevoId, {
          periodo,
          directores,
          integrantes: companeros.map((c) => c.id),
          directores_externos: externos,
        });
        return { id: nuevoId };
      });
      if (resultado.error) return rechazar(resultado.status, resultado.error);
      id = resultado.id;
    } catch (err) {
      borrarArchivo(req.file.filename);
      throw err;
    }

    res.status(201).json(await fichaCompleta(id));
  }),
);

// DELETE /api/protocolos/:id/integrantes/yo -> un compañero se sale del
// equipo. Al registrar, el responsable agrega a sus compañeros sin que ellos
// confirmen; así quien no quería estar puede salirse y registrar el suyo.
// Solo mientras el protocolo siga "registrado" (antes de la evaluación). El
// responsable no puede salirse: es quien registró el protocolo.
router.delete(
  "/:id/integrantes/yo",
  requiereRol("alumno"),
  ruta(async (req, res) => {
    const id = idDeParams(req);
    if (!id) return res.status(400).json({ error: "El id debe ser un número entero positivo" });

    const resultado = await enTransaccion(async (client) => {
      const { rows: prot } = await client.query("SELECT alumno_id, estado FROM protocolos WHERE id = $1 FOR UPDATE", [
        id,
      ]);
      if (!prot[0]) return { status: 404, error: "No existe ese protocolo" };
      if (prot[0].alumno_id === req.usuario.id) {
        return { status: 409, error: "Eres el responsable del equipo; no puedes salirte del protocolo" };
      }
      const { rows: miembro } = await client.query(
        "SELECT 1 FROM protocolo_integrantes WHERE protocolo_id = $1 AND alumno_id = $2",
        [id, req.usuario.id],
      );
      if (!miembro[0]) return { status: 404, error: "No formas parte del equipo de ese protocolo" };
      if (prot[0].estado !== "registrado") {
        return { status: 409, error: "El protocolo ya está en evaluación; ya no puedes salirte del equipo" };
      }
      await client.query("DELETE FROM protocolo_integrantes WHERE protocolo_id = $1 AND alumno_id = $2", [
        id,
        req.usuario.id,
      ]);
      await registrarBitacora(client, req.usuario.id, "salir_equipo_protocolo", "protocolos", id, {});
      return null;
    });
    if (resultado) return res.status(resultado.status).json({ error: resultado.error });
    res.status(204).end();
  }),
);

// ---------------------------------------------------------------------------
// HU-23: corregir y reenviar un protocolo no aprobado
// ---------------------------------------------------------------------------

// POST /api/protocolos/:id/reenvio (multipart: resumen?, archivo?) -> el
// responsable reenvía su protocolo no aprobado con el resumen corregido y/o
// el documento corregido (mismo formato y tamaño que el visto bueno). Al
// menos uno de los dos. El título no se cambia aquí: va por la solicitud de
// cambio de título (formato firmado y aprobación de la CATT).
//
// Solo una vez (ronda 1 -> 2). Vuelve a "en_evaluacion" con los mismos
// sinodales: se archivan y reinician solo las evaluaciones "no_aprobado"; quien
// aprobó conserva su aprobación y quien no había evaluado sigue pendiente.
//
// En modo estricto se valida la etapa registro_reestructurados del periodo.
router.post(
  "/:id/reenvio",
  requiereRol("alumno"),
  upload.single("archivo"),
  ruta(async (req, res) => {
    const rechazar = (status, error) => {
      if (req.file) borrarArchivo(req.file.filename);
      return res.status(status).json({ error });
    };

    const id = idDeParams(req);
    if (!id) return rechazar(400, "El id debe ser un número entero positivo");
    if (req.body?.titulo !== undefined) {
      return rechazar(
        400,
        "El título no se cambia al reenviar: para cambiarlo haz una solicitud de cambio de título",
      );
    }
    const resumen = texto(req.body?.resumen);
    if (resumen.length > MAX_RESUMEN) {
      return rechazar(400, `El resumen/objetivo no puede pasar de ${MAX_RESUMEN} caracteres`);
    }
    if (!resumen && !req.file) {
      return rechazar(400, "Corrige el resumen o adjunta el protocolo corregido para reenviarlo");
    }

    let resultado;
    try {
      resultado = await enTransaccion(async (client) => {
        const { rows: prot } = await client.query(
          "SELECT alumno_id, titulo, resumen, estado, ronda, periodo FROM protocolos WHERE id = $1 FOR UPDATE",
          [id],
        );
        const p = prot[0];
        if (!p) return { status: 404, error: "No existe ese protocolo" };
        if (p.alumno_id !== req.usuario.id) {
          return { status: 403, error: "Solo el responsable del equipo puede corregir y reenviar el protocolo" };
        }
        if (p.estado !== "no_aprobado") {
          return { status: 409, error: "Solo se puede reenviar un protocolo con dictamen no aprobado" };
        }
        if (p.ronda !== 1) {
          return { status: 409, error: "Este protocolo ya se corrigió y reenvió una vez; no se puede reenviar otra vez" };
        }
        if (!req.file && resumen === p.resumen) {
          return { status: 400, error: "El resumen es igual al actual; corrígelo o adjunta el protocolo corregido" };
        }
        // Una solicitud de cambio de título pendiente, al aprobarse, reiniciaría
        // todas las evaluaciones (también las que el reenvío conserva).
        const { rows: pendiente } = await client.query(
          "SELECT 1 FROM solicitudes_cambio_titulo WHERE protocolo_id = $1 AND estado = 'pendiente'",
          [id],
        );
        if (pendiente[0]) {
          return {
            status: 409,
            error: "Tienes una solicitud de cambio de título pendiente; la CATT debe resolverla antes de reenviar",
          };
        }
        // Vuelve a evaluación: el equipo debe cumplir lo mismo que al
        // registrarse (mismo criterio y mensaje que el cambio de título).
        if (await validarReingreso(client, id, { bloquear: true })) {
          return {
            status: 409,
            error:
              "Tu protocolo no puede volver a evaluación: todo el equipo debe tener la cuenta activa, la elegibilidad del periodo y ningún otro protocolo vigente",
          };
        }

        await exigirEtapaAbierta(p.periodo, "registro_reestructurados", undefined, client);
        await guardarVersionInicial(client, id);
        const resumenNuevo = resumen || p.resumen;
        await client.query("UPDATE protocolos SET resumen = $1 WHERE id = $2", [resumenNuevo, id]);
        const reiniciados = await archivarEvaluaciones(client, id, { modo: "no_aprobado", titulo: p.titulo });
        await client.query(
          `INSERT INTO protocolo_versiones (protocolo_id, ronda, titulo, resumen, archivo, enviado_por)
           VALUES ($1, 2, $2, $3, $4, $5)`,
          [id, p.titulo, resumenNuevo, req.file?.filename ?? null, req.usuario.id],
        );
        await client.query("UPDATE protocolos SET ronda = 2, estado = 'en_evaluacion' WHERE id = $1", [id]);
        await registrarBitacora(client, req.usuario.id, "reenviar_protocolo", "protocolos", id, {
          ronda: 2,
          sinodales_reiniciados: reiniciados,
        });
        return null;
      });
    } catch (err) {
      if (req.file) borrarArchivo(req.file.filename);
      throw err;
    }
    if (resultado) return rechazar(resultado.status, resultado.error);

    res.json(await fichaCompleta(id));
  }),
);

// ---------------------------------------------------------------------------
// Consulta (HU-19 lista para turnar, HU-20 lista del Presidente)
// ---------------------------------------------------------------------------

// GET /api/protocolos?academia=sin_asignar|<id>&estado=<estado>
//   - Personal CATT y admin: todos; filtran por academia y estado.
//     HU-19 usa ?academia=sin_asignar.
//   - Presidente de Academia: solo los turnados a SU academia (el filtro
//     academia se ignora).
//   - Cualquier otro: 403.
router.get(
  "/",
  ruta(async (req, res) => {
    const condiciones = [];
    const valores = [];

    if (tieneRol(req.usuario, ...ROLES_CONSULTA)) {
      const academia = texto(req.query.academia);
      if (academia === "sin_asignar") {
        condiciones.push("p.academia_id IS NULL");
      } else if (academia) {
        const academiaId = Number(academia);
        if (!Number.isInteger(academiaId) || academiaId <= 0) {
          return res.status(400).json({ error: "academia debe ser un id o sin_asignar" });
        }
        valores.push(academiaId);
        condiciones.push(`p.academia_id = $${valores.length}`);
      }
    } else {
      const academiaId = tieneRol(req.usuario, "presidente_academia")
        ? await academiaPresidida(req.usuario.id)
        : null;
      if (!academiaId) {
        return res.status(403).json({ error: "No tienes permiso para consultar protocolos" });
      }
      valores.push(academiaId);
      condiciones.push(`p.academia_id = $${valores.length}`);
    }

    const estado = texto(req.query.estado);
    if (estado) {
      const validos = ["registrado", "en_evaluacion", "aprobado", "no_aprobado", "baja"];
      if (!validos.includes(estado)) {
        return res.status(400).json({ error: `estado inválido: usa ${validos.join(", ")}` });
      }
      valores.push(estado);
      condiciones.push(`p.estado = $${valores.length}`);
    }

    const where = condiciones.length ? `WHERE ${condiciones.join(" AND ")}` : "";
    const { rows } = await pool.query(`${SELECT_FICHA} ${where} ORDER BY p.creado_en ASC, p.id ASC`, valores);
    res.json(await conHistorial(rows.map(serializarFicha)));
  }),
);

// GET /api/protocolos/:id -> ficha (ver puedeVerProtocolo).
router.get(
  "/:id",
  ruta(async (req, res) => {
    const id = idDeParams(req);
    if (!id) return res.status(400).json({ error: "El id debe ser un número entero positivo" });
    const fila = await obtenerFila(id);
    if (!fila) return res.status(404).json({ error: "No existe ese protocolo" });
    if (!puedeVerProtocolo(req.usuario, fila)) {
      return res.status(403).json({ error: "No tienes permiso para ver este protocolo" });
    }
    res.json((await conHistorial([serializarFicha(fila)]))[0]);
  }),
);

// GET /api/protocolos/:id/visto-bueno -> descarga protegida de la constancia.
router.get(
  "/:id/visto-bueno",
  ruta(async (req, res) => {
    const id = idDeParams(req);
    if (!id) return res.status(400).json({ error: "El id debe ser un número entero positivo" });
    const fila = await obtenerFila(id);
    if (!fila) return res.status(404).json({ error: "No existe ese protocolo" });
    if (!puedeVerProtocolo(req.usuario, fila)) {
      return res.status(403).json({ error: "No tienes permiso para ver este protocolo" });
    }
    const { rows } = await pool.query("SELECT visto_bueno_archivo FROM protocolos WHERE id = $1", [id]);
    const archivo = rows[0]?.visto_bueno_archivo;
    if (!archivo) return res.status(404).json({ error: "Este protocolo no tiene constancia de visto bueno" });
    res.download(path.join(DIR_VISTOS_BUENOS, archivo), `visto-bueno-protocolo-${id}${path.extname(archivo)}`);
  }),
);

// GET /api/protocolos/:id/versiones/:ronda/archivo -> descarga protegida del
// protocolo corregido que se envió en esa ronda (HU-23). Mismos permisos que
// ver el protocolo; 404 si esa versión no existe o no trae archivo.
router.get(
  "/:id/versiones/:ronda/archivo",
  ruta(async (req, res) => {
    const id = idDeParams(req);
    const ronda = Number(req.params.ronda);
    if (!id || !Number.isInteger(ronda) || ronda < 1) {
      return res.status(400).json({ error: "El id y la ronda deben ser números enteros positivos" });
    }
    const fila = await obtenerFila(id);
    if (!fila) return res.status(404).json({ error: "No existe ese protocolo" });
    if (!puedeVerProtocolo(req.usuario, fila)) {
      return res.status(403).json({ error: "No tienes permiso para ver este protocolo" });
    }
    const { rows } = await pool.query(
      "SELECT archivo FROM protocolo_versiones WHERE protocolo_id = $1 AND ronda = $2",
      [id, ronda],
    );
    const archivo = rows[0]?.archivo;
    if (!archivo) return res.status(404).json({ error: "Esa versión del protocolo no tiene documento" });
    res.download(path.join(DIR_VISTOS_BUENOS, archivo), `protocolo-${id}-ronda-${ronda}${path.extname(archivo)}`);
  }),
);

// ---------------------------------------------------------------------------
// HU-19: turnar a Academia
// ---------------------------------------------------------------------------

// PATCH /api/protocolos/:id/academia { academia_id } -> el Secretario
// Ejecutivo turna (o corrige) la Academia. Solo mientras el protocolo siga
// "registrado" y sin sinodales: después ya la está evaluando esa Academia.
router.patch(
  "/:id/academia",
  requiereRol("catt_ejecutivo"),
  ruta(async (req, res) => {
    const id = idDeParams(req);
    if (!id) return res.status(400).json({ error: "El id debe ser un número entero positivo" });
    const academiaId = Number(req.body?.academia_id);
    if (!Number.isInteger(academiaId) || academiaId <= 0) {
      return res.status(400).json({ error: "academia_id es obligatorio" });
    }

    const resultado = await enTransaccion(async (client) => {
      const { rows: prot } = await client.query(
        `SELECT p.estado, p.academia_id,
                (SELECT count(*)::int FROM protocolo_sinodales s WHERE s.protocolo_id = p.id) AS sinodales
           FROM protocolos p WHERE p.id = $1 FOR UPDATE`,
        [id],
      );
      if (!prot[0]) return { status: 404, error: "No existe ese protocolo" };
      if (prot[0].estado !== "registrado" || prot[0].sinodales > 0) {
        return { status: 409, error: "La Academia ya no se puede cambiar: el protocolo ya tiene sinodales asignados" };
      }

      const { rows: acad } = await client.query("SELECT activa FROM academias WHERE id = $1", [academiaId]);
      if (!acad[0]) return { status: 404, error: "No existe esa academia" };
      if (!acad[0].activa) return { status: 409, error: "Esa academia está inactiva" };

      await client.query(
        `UPDATE protocolos
            SET academia_id = $1, academia_asignada_por = $2, academia_asignada_en = now()
          WHERE id = $3`,
        [academiaId, req.usuario.id, id],
      );
      await registrarBitacora(client, req.usuario.id, "turnar_protocolo_academia", "protocolos", id, {
        academia_id: academiaId,
        academia_anterior: prot[0].academia_id,
      });
      return null;
    });
    if (resultado) return res.status(resultado.status).json({ error: resultado.error });

    res.json(await fichaCompleta(id));
  }),
);

// ---------------------------------------------------------------------------
// HU-20: asignar sinodales
// ---------------------------------------------------------------------------

// PUT /api/protocolos/:id/sinodales { sinodales: [id, id, id] } -> el
// Presidente de la Academia a la que se turnó asigna (o reemplaza) los 3
// sinodales y el protocolo pasa a "en_evaluacion". Se puede reemplazar a
// un sinodal que no haya evaluado o cuya cuenta ya no esté activa (renuncia);
// los demás conservan su evaluación. Los candidatos son los integrantes de
// GET /api/academias/:id.
router.put(
  "/:id/sinodales",
  ruta(async (req, res) => {
    const id = idDeParams(req);
    if (!id) return res.status(400).json({ error: "El id debe ser un número entero positivo" });
    const sinodales = listaDeIds(req.body?.sinodales);
    if (!sinodales || sinodales.length !== SINODALES_POR_PROTOCOLO) {
      return res.status(400).json({ error: `Elige exactamente ${SINODALES_POR_PROTOCOLO} sinodales distintos` });
    }

    const resultado = await enTransaccion(async (client) => {
      const { rows: prot } = await client.query(
        `SELECT p.estado, p.titulo, p.periodo, p.academia_id, ac.presidente_id
           FROM protocolos p LEFT JOIN academias ac ON ac.id = p.academia_id
          WHERE p.id = $1 FOR UPDATE OF p`,
        [id],
      );
      const p = prot[0];
      if (!p) return { status: 404, error: "No existe ese protocolo" };
      if (p.presidente_id !== req.usuario.id || !tieneRol(req.usuario, "presidente_academia")) {
        return { status: 403, error: "Solo el Presidente de la Academia a la que se turnó puede asignar sinodales" };
      }
      if (!["registrado", "en_evaluacion"].includes(p.estado)) {
        return { status: 409, error: "El protocolo ya tiene dictamen; no se pueden cambiar los sinodales" };
      }

      const { rows: actuales } = await client.query(
        `SELECT s.docente_id, s.dictamen, s.observaciones, s.evaluado_en, u.estado,
                concat_ws(' ', u.nombre, u.apellido_paterno, u.apellido_materno) AS nombre
           FROM protocolo_sinodales s JOIN usuarios u ON u.id = s.docente_id
          WHERE s.protocolo_id = $1`,
        [id],
      );
      const salen = actuales.filter((a) => !sinodales.includes(a.docente_id));
      const bloqueado = salen.find((a) => a.dictamen !== null && a.estado === "activa");
      if (bloqueado) {
        return {
          status: 409,
          error: `${bloqueado.nombre} ya entregó su evaluación; solo se puede sustituir a un sinodal que no ha evaluado o que ya no está activo`,
        };
      }

      const { rows: miembros } = await client.query(
        `SELECT d.usuario_id FROM docentes d JOIN usuarios u ON u.id = d.usuario_id
          WHERE d.usuario_id = ANY($1) AND d.academia_id = $2 AND u.estado = 'activa'`,
        [sinodales, p.academia_id],
      );
      if (miembros.length !== sinodales.length) {
        return { status: 400, error: "Cada sinodal debe ser un docente activo de esta Academia" };
      }

      const { rows: directores } = await client.query(
        "SELECT 1 FROM protocolo_directores WHERE protocolo_id = $1 AND docente_id = ANY($2) LIMIT 1",
        [id, sinodales],
      );
      if (directores.length > 0) {
        return { status: 400, error: "Un director del protocolo no puede ser su sinodal" };
      }

      await exigirEtapaAbierta(p.periodo, "asignacion_sinodales", undefined, client);

      // Se archiva la evaluación de quien sale (si la entregó), con la ronda vigente.
      if (salen.length > 0) {
        await archivarEvaluaciones(client, id, {
          modo: "todas",
          titulo: p.titulo,
          docentes: salen.map((a) => a.docente_id),
        });
      }
      await client.query("DELETE FROM protocolo_sinodales WHERE protocolo_id = $1 AND docente_id <> ALL($2)", [
        id,
        sinodales,
      ]);
      const vigentes = new Set(actuales.filter((a) => sinodales.includes(a.docente_id)).map((a) => a.docente_id));
      const entran = sinodales.filter((d) => !vigentes.has(d));
      for (const docenteId of entran) {
        await client.query(
          "INSERT INTO protocolo_sinodales (protocolo_id, docente_id, asignado_por) VALUES ($1, $2, $3)",
          [id, docenteId, req.usuario.id],
        );
      }
      await client.query("UPDATE protocolos SET estado = 'en_evaluacion' WHERE id = $1", [id]);
      const reemplazo = actuales.length > 0;
      await registrarBitacora(
        client,
        req.usuario.id,
        reemplazo ? "reemplazar_sinodales" : "asignar_sinodales",
        "protocolos",
        id,
        reemplazo
          ? { sinodales, salen: salen.map((a) => a.docente_id), entran, evaluaciones_archivadas: salen.filter((a) => a.dictamen !== null).length }
          : { sinodales },
      );
      return null;
    });
    if (resultado) return res.status(resultado.status).json({ error: resultado.error });

    res.json(await fichaCompleta(id));
  }),
);

export default router;
