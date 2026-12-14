import { Router } from "express";
import { enTransaccion, pool } from "../db/index.js";
import { autenticar, exigeCambioResuelto, requiereRol } from "../lib/auth.js";
import { ETAPAS, ETAPAS_TT_CAL, TODAS_LAS_ETAPAS, hoyCatt } from "../lib/calendario.js";
import { ROLES_CATT, tieneRol } from "../lib/roles.js";
import { ruta } from "../lib/ruta.js";
import { registrarBitacora } from "../lib/usuarios.js";

const router = Router();
router.use(autenticar, exigeCambioResuelto);

const FORMATO_PERIODO = /^[0-9]{2}([0-9]{2})?[-/][12]$/;
const ERROR_PERIODO = "Periodo inválido: usa año de 2 o 4 dígitos y semestre 1 o 2, por ejemplo 2026-2 o 26-2";

function fechaValida(fecha) {
  if (typeof fecha !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(fecha) || fecha.startsWith("0000")) return false;
  const date = new Date(fecha);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === fecha;
}

function validarActividades(actividades) {
  if (!Array.isArray(actividades) || !actividades.length) return "Envía al menos una actividad";
  const porEtapa = new Map();
  for (const actividad of actividades) {
    const { etapa, inicio, fin, nota } = actividad ?? {};
    if (!TODAS_LAS_ETAPAS.includes(etapa)) return "Hay una etapa fuera del catálogo";
    if (porEtapa.has(etapa)) return `La etapa ${etapa} está repetida`;
    if (!fechaValida(inicio) || !fechaValida(fin) || inicio > fin) {
      return `Fechas inválidas en ${etapa}: usa YYYY-MM-DD y un fin igual o posterior al inicio`;
    }
    if (nota != null && typeof nota !== "string") return `La nota de ${etapa} debe ser texto`;
    porEtapa.set(etapa, actividad);
  }

  // El orden cronológico solo se exige entre las etapas del protocolo; las del
  // Trabajo Terminal son independientes entre sí.
  let finAnterior = "";
  for (const etapa of ETAPAS) {
    const actividad = porEtapa.get(etapa);
    if (!actividad) continue;
    if (etapa === "platica") {
      if (actividad.inicio < (porEtapa.get("propuestas")?.inicio ?? "")) {
        return "La plática no puede empezar antes de las propuestas";
      }
    } else if (actividad.inicio < finAnterior) {
      return `La etapa ${etapa} no puede empezar antes de que termine la etapa anterior`;
    }
    if (actividad.fin > finAnterior) finAnterior = actividad.fin;
  }
  return null;
}

async function obtenerCalendario(client, periodo, verBorrador) {
  const { rows } = await client.query(
    `WITH periodos AS (
       SELECT periodo FROM elegibilidad
       UNION SELECT periodo FROM protocolos
       UNION SELECT periodo FROM calendario_periodo WHERE publicado_en IS NOT NULL
     ), vigente AS (
       SELECT p.periodo FROM periodos p
       LEFT JOIN calendario_periodo c ON c.periodo = p.periodo AND c.publicado_en IS NOT NULL
        WHERE p.periodo ~ $4
        ORDER BY replace(CASE WHEN length(p.periodo) = 4 THEN '20' || p.periodo ELSE p.periodo END, '/', '-') DESC,
                 (c.publicado_en IS NOT NULL) DESC, length(p.periodo) DESC, p.periodo
        LIMIT 1
     )
     SELECT c.periodo, c.publicado_en, c.publicado_por,
            COALESCE(json_agg(json_build_object(
              'id', a.id, 'etapa', a.etapa, 'inicio', to_char(a.inicio, 'YYYY-MM-DD'),
              'fin', to_char(a.fin, 'YYYY-MM-DD'), 'nota', a.nota
            ) ORDER BY array_position($3::text[], a.etapa))
              FILTER (WHERE a.id IS NOT NULL), '[]'::json) AS actividades
       FROM calendario_periodo c LEFT JOIN calendario_actividades a USING (periodo)
      WHERE c.periodo = COALESCE($1, (SELECT periodo FROM vigente))
        AND ($2 OR c.publicado_en IS NOT NULL)
      GROUP BY c.periodo`,
    [periodo, verBorrador, TODAS_LAS_ETAPAS, FORMATO_PERIODO.source],
  );
  return rows[0];
}

router.get("/", ruta(async (req, res) => {
  const { periodo } = req.query;
  if (periodo !== undefined && !(typeof periodo === "string" && periodo.trim() && periodo.trim().length <= 20)) {
    return res.status(400).json({ error: "periodo debe ser texto (máx. 20 caracteres)" });
  }
  const calendario = await obtenerCalendario(pool, periodo?.trim(), tieneRol(req.usuario, ...ROLES_CATT));
  if (!calendario) return res.status(404).json({ error: "No hay calendario disponible para ese periodo" });
  return res.json(calendario);
}));

// El encabezado serializa la edición y la publicación del mismo periodo.
async function bloquearCalendario(client, periodo) {
  const { rows } = await client.query(
    "SELECT publicado_en FROM calendario_periodo WHERE periodo = $1 FOR UPDATE",
    [periodo],
  );
  return rows[0];
}

router.put("/:periodo", requiereRol("catt_ejecutivo"), ruta(async (req, res) => {
  const periodo = req.params.periodo.trim();
  if (!FORMATO_PERIODO.test(periodo)) return res.status(400).json({ error: ERROR_PERIODO });
  const actividades = req.body?.actividades;
  const error = validarActividades(actividades);
  if (error) return res.status(400).json({ error });

  const calendario = await enTransaccion(async (client) => {
    await client.query("INSERT INTO calendario_periodo (periodo) VALUES ($1) ON CONFLICT DO NOTHING", [periodo]);
    if ((await bloquearCalendario(client, periodo)).publicado_en) return null;

    await client.query("DELETE FROM calendario_actividades WHERE periodo = $1", [periodo]);
    for (const { etapa, inicio, fin, nota } of actividades) {
      await client.query(
        "INSERT INTO calendario_actividades (periodo, etapa, inicio, fin, nota) VALUES ($1, $2, $3, $4, $5)",
        [periodo, etapa, inicio, fin, nota?.trim() || null],
      );
    }
    return obtenerCalendario(client, periodo, true);
  });
  if (!calendario) return res.status(409).json({ error: "El calendario ya está publicado" });
  return res.json(calendario);
}));

router.post("/:periodo/publicar", requiereRol("catt_ejecutivo"), ruta(async (req, res) => {
  const periodo = req.params.periodo.trim();
  if (!FORMATO_PERIODO.test(periodo)) return res.status(400).json({ error: ERROR_PERIODO });

  const resultado = await enTransaccion(async (client) => {
    const encabezado = await bloquearCalendario(client, periodo);
    if (encabezado?.publicado_en) return { status: 409, error: "El calendario ya está publicado" };

    const calendario = encabezado && await obtenerCalendario(client, periodo, true);
    const faltantes = ETAPAS.filter((etapa) => !calendario?.actividades.some((actividad) => actividad.etapa === etapa));
    if (faltantes.length) return { status: 422, error: `Faltan etapas: ${faltantes.join(", ")}` };

    const evaluacion = calendario.actividades.find((actividad) => actividad.etapa === "evaluacion_1");
    const { rows: [plazo] } = await client.query(
      "SELECT $1::date >= $2::date + 7 AS valido",
      [evaluacion.inicio, hoyCatt()],
    );
    if (!plazo.valido) {
      return { status: 422, error: "La primera evaluación debe iniciar al menos 7 días naturales después de hoy" };
    }

    await client.query(
      "UPDATE calendario_periodo SET publicado_en = now(), publicado_por = $2 WHERE periodo = $1",
      [periodo, req.usuario.id],
    );
    await registrarBitacora(client, req.usuario.id, "publicar_calendario", "calendario_periodo", null, { periodo });
    return obtenerCalendario(client, periodo, true);
  });
  if (resultado.error) return res.status(resultado.status).json({ error: resultado.error });
  return res.json(resultado);
}));

// Etapas del Trabajo Terminal en un calendario ya publicado. A diferencia de las
// del protocolo, se pueden capturar después de publicar (la CATT suele tener
// estas fechas más tarde) y se pueden mover mientras no hayan terminado, también
// si ya empezaron: así, cambiar la fecha límite de la entrega es cambiar un dato,
// no código. No se acepta un fin en el pasado ni se reabre una etapa terminada.
async function corregirEtapaTT(client, usuarioId, periodo, etapa, { inicio, fin, nota }) {
  if (nota != null && typeof nota !== "string") return { status: 400, error: "La nota debe ser texto" };
  if (!fechaValida(inicio) || !fechaValida(fin) || inicio > fin) {
    return { status: 400, error: "Fechas inválidas: usa YYYY-MM-DD y un fin igual o posterior al inicio" };
  }
  const hoy = hoyCatt();
  const { rows: [actual] } = await client.query(
    `SELECT id, to_char(inicio, 'YYYY-MM-DD') AS inicio, to_char(fin, 'YYYY-MM-DD') AS fin, nota
       FROM calendario_actividades WHERE periodo = $1 AND etapa = $2 FOR UPDATE`,
    [periodo, etapa],
  );
  if (actual && actual.fin < hoy) return { status: 409, error: "La etapa ya terminó y no se puede corregir" };
  if (fin < hoy) return { status: 400, error: "La fecha de fin no puede estar en el pasado" };

  const notaNueva = (nota === undefined ? actual?.nota : nota)?.trim() || null;
  if (actual) {
    await client.query("UPDATE calendario_actividades SET inicio = $1, fin = $2, nota = $3 WHERE id = $4", [
      inicio,
      fin,
      notaNueva,
      actual.id,
    ]);
    await registrarBitacora(client, usuarioId, "corregir_calendario", "calendario_actividades", actual.id, {
      periodo,
      etapa,
      anterior: { inicio: actual.inicio, fin: actual.fin, nota: actual.nota },
      nuevo: { inicio, fin, nota: notaNueva },
    });
  } else {
    const { rows: [nueva] } = await client.query(
      `INSERT INTO calendario_actividades (periodo, etapa, inicio, fin, nota)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [periodo, etapa, inicio, fin, notaNueva],
    );
    await registrarBitacora(client, usuarioId, "agregar_etapa_calendario", "calendario_actividades", nueva.id, {
      periodo,
      etapa,
      nuevo: { inicio, fin, nota: notaNueva },
    });
  }
  return obtenerCalendario(client, periodo, true);
}

router.patch("/:periodo/etapas/:etapa", requiereRol("catt_ejecutivo"), ruta(async (req, res) => {
  const periodo = req.params.periodo.trim();
  const { etapa } = req.params;
  if (!FORMATO_PERIODO.test(periodo)) return res.status(400).json({ error: ERROR_PERIODO });
  if (!TODAS_LAS_ETAPAS.includes(etapa)) return res.status(400).json({ error: "La etapa está fuera del catálogo" });
  const { inicio, fin, nota } = req.body ?? {};

  const resultado = await enTransaccion(async (client) => {
    const encabezado = await bloquearCalendario(client, periodo);
    if (!encabezado?.publicado_en) {
      return { status: 409, error: "El calendario no está publicado. Usa PUT para guardar el borrador" };
    }
    if (ETAPAS_TT_CAL.includes(etapa)) return corregirEtapaTT(client, req.usuario.id, periodo, etapa, { inicio, fin, nota });

    const { rows: [actividad] } = await client.query(
      "SELECT id FROM calendario_actividades WHERE periodo = $1 AND etapa = $2 FOR UPDATE",
      [periodo, etapa],
    );
    if (!actividad) return { status: 404, error: "La etapa no existe en este calendario" };

    const calendario = await obtenerCalendario(client, periodo, true);
    const hoy = hoyCatt();
    const actual = calendario.actividades.find(({ id }) => id === actividad.id);
    if (actual.inicio <= hoy) return { status: 409, error: "La etapa ya inició y no se puede corregir" };

    const nueva = { etapa, inicio, fin, nota: nota === undefined ? actual.nota : nota };
    const actividades = calendario.actividades.map((item) => item.id === actual.id ? nueva : item);
    const error = validarActividades(actividades);
    if (error) return { status: 400, error };
    if (inicio <= hoy) return { status: 400, error: "El nuevo inicio debe ser posterior a hoy" };

    nueva.nota = nueva.nota?.trim() || null;
    await client.query(
      "UPDATE calendario_actividades SET inicio = $1, fin = $2, nota = $3 WHERE id = $4",
      [inicio, fin, nueva.nota, actual.id],
    );
    await registrarBitacora(client, req.usuario.id, "corregir_calendario", "calendario_actividades", actual.id, {
      periodo,
      etapa,
      anterior: { inicio: actual.inicio, fin: actual.fin, nota: actual.nota },
      nuevo: { inicio, fin, nota: nueva.nota },
    });
    return obtenerCalendario(client, periodo, true);
  });
  if (resultado.error) return res.status(resultado.status).json({ error: resultado.error });
  return res.json(resultado);
}));

export default router;
