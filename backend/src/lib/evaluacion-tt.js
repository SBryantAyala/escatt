import { hoyCatt, obtenerEtapa } from "./calendario.js";
import { obtenerTT } from "./trabajos-terminales.js";
import { registrarBitacora } from "./usuarios.js";

export const MAX_MOTIVO_SUSTITUCION = 500;
export const MAX_ESPACIO = 120;
export const MAX_SOLICITUD_EXT = 500;

function redondear2(n) {
  return Math.round(Number(n) * 100) / 100;
}

function sumarDiasHabiles(fechaIso, diasHabiles) {
  const fecha = new Date(`${fechaIso}T12:00:00Z`);
  let agregados = 0;
  while (agregados < diasHabiles) {
    fecha.setUTCDate(fecha.getUTCDate() + 1);
    const dia = fecha.getUTCDay();
    if (dia !== 0 && dia !== 6) agregados += 1;
  }
  return fecha.toISOString().slice(0, 10);
}

export async function obtenerDetalleEvaluacion(client, ttId) {
  const tt = await obtenerTT(client, ttId);
  if (!tt) return null;

  const { rows: evals } = await client.query(
    `SELECT e.id, e.tt_id, e.tipo,
            to_char(e.fecha, 'YYYY-MM-DD') AS fecha,
            to_char(e.hora, 'HH24:MI') AS hora,
            e.espacio, e.moderador_id, e.quorum_confirmado,
            e.iniciada_en, e.cerrada_en, e.programado_en, e.publicado_en,
            e.solicitud_motivo,
            concat_ws(' ', u.nombre, u.apellido_paterno, u.apellido_materno) AS moderador_nombre
       FROM tt_evaluaciones e
       JOIN usuarios u ON u.id = e.moderador_id
      WHERE e.tt_id = $1
      ORDER BY CASE e.tipo WHEN 'ordinaria' THEN 1 ELSE 2 END`,
    [ttId],
  );

  for (const ev of evals) {
    const { rows: asist } = await client.query(
      `SELECT a.usuario_id, a.rol_jurado, a.presente, a.registrado_en,
              concat_ws(' ', u.nombre, u.apellido_paterno, u.apellido_materno) AS nombre
         FROM tt_evaluacion_asistencia a
         JOIN usuarios u ON u.id = a.usuario_id
        WHERE a.evaluacion_id = $1
        ORDER BY a.rol_jurado, nombre`,
      [ev.id],
    );
    ev.asistencia = asist;

    const { rows: resInt } = await client.query(
      `SELECT r.id, r.alumno_id,
              r.seguimiento_nota::float AS seguimiento_nota,
              r.asistencia_porcentaje::float AS asistencia_porcentaje,
              r.por_consenso,
              r.jurado_nota_directores::float AS jurado_nota_directores,
              r.jurado_nota_sinodales::float AS jurado_nota_sinodales,
              r.jurado_nota_final::float AS jurado_nota_final,
              r.calificacion_semestral::float AS calificacion_semestral,
              r.estado_resultado,
              r.ingles_b2_validado,
              r.plan_anterior_2009,
              r.elegible_titulacion_curr,
              r.actualizado_en,
              concat_ws(' ', u.nombre, u.apellido_paterno, u.apellido_materno) AS alumno_nombre,
              al.boleta,
              al.plan_estudios
         FROM tt_resultados_integrante r
         JOIN usuarios u ON u.id = r.alumno_id
         LEFT JOIN alumnos al ON al.usuario_id = r.alumno_id
        WHERE r.evaluacion_id = $1
        ORDER BY alumno_nombre`,
      [ev.id],
    );
    ev.resultados = resInt;
  }

  const { rows: sustituciones } = await client.query(
    `SELECT s.id, s.sinodal_anterior_id, s.sinodal_nuevo_id, s.motivo, s.sustituido_en,
            concat_ws(' ', ua.nombre, ua.apellido_paterno, ua.apellido_materno) AS sinodal_anterior_nombre,
            concat_ws(' ', un.nombre, un.apellido_paterno, un.apellido_materno) AS sinodal_nuevo_nombre
       FROM tt_sustituciones_sinodal s
       JOIN usuarios ua ON ua.id = s.sinodal_anterior_id
       JOIN usuarios un ON un.id = s.sinodal_nuevo_id
      WHERE s.tt_id = $1
      ORDER BY s.sustituido_en DESC, s.id DESC`,
    [ttId],
  );

  const { rows: docCierre } = await client.query(
    `SELECT to_char(fecha_limite, 'YYYY-MM-DD') AS fecha_limite,
            discos_entregados, carta_responsiva_entregada, validado_en
       FROM tt_documentos_cierre
      WHERE tt_id = $1`,
    [ttId],
  );

  const evaluacionActual = evals[evals.length - 1] ?? null;

  return {
    ...tt,
    evaluacion_actual: evaluacionActual,
    evaluaciones: evals,
    sustituciones,
    documentos_cierre: docCierre[0] ?? null,
  };
}

// HU-M4-01: Programar la presentación y designar moderador.
export async function programarPresentacion(client, { ttId, fecha, hora, espacio, moderadorId, usuarioId }) {
  const { rows } = await client.query(
    "SELECT id, protocolo_id, etapa, periodo, estado FROM trabajos_terminales WHERE id = $1 FOR UPDATE",
    [ttId],
  );
  const tt = rows[0];
  if (!tt) return { status: 404, error: "El Trabajo Terminal no existe" };

  if (!["listo_para_presentar", "programado"].includes(tt.estado)) {
    return {
      status: 409,
      error: "Solo se puede programar un TT en estado Listo para presentar o Programado",
    };
  }

  const { rows: sinodalValido } = await client.query(
    "SELECT 1 FROM protocolo_sinodales WHERE protocolo_id = $1 AND docente_id = $2",
    [tt.protocolo_id, moderadorId],
  );
  if (!sinodalValido[0]) {
    return { status: 409, error: "El moderador debe ser uno de los tres sinodales asignados al TT" };
  }

  const { rows: empalme } = await client.query(
    `SELECT e.tt_id
       FROM tt_evaluaciones e
       JOIN trabajos_terminales t ON t.id = e.tt_id
      WHERE e.fecha = $1::date
        AND e.hora = $2::time
        AND lower(trim(e.espacio)) = lower(trim($3))
        AND e.tt_id <> $4
        AND t.estado <> 'baja'
      LIMIT 1`,
    [fecha, hora, espacio, ttId],
  );
  if (empalme[0]) {
    return { status: 409, error: "Ya existe otra presentación programada en ese espacio, fecha y horario" };
  }

  let advertenciaAnticipacion = null;
  const etapaCalendario = tt.etapa === "TT-I" ? "evaluacion_1" : "evaluacion_2";
  const actividad = await obtenerEtapa(tt.periodo, etapaCalendario, client);
  const fechaReferencia = actividad?.inicio ?? fecha;
  const msPorDia = 24 * 60 * 60 * 1000;
  const diasAnticipacion = Math.floor(
    (Date.parse(`${fechaReferencia}T00:00:00Z`) - Date.parse(`${hoyCatt()}T00:00:00Z`)) / msPorDia,
  );
  if (diasAnticipacion < 7) {
    advertenciaAnticipacion =
      "Aviso (RN-TT-09): la publicación se realiza con menos de 7 días naturales de anticipación respecto al inicio del periodo de evaluación.";
  }

  await client.query(
    `INSERT INTO tt_evaluaciones (tt_id, tipo, fecha, hora, espacio, moderador_id, programado_por, programado_en, publicado_en)
     VALUES ($1, 'ordinaria', $2::date, $3::time, $4, $5, $6, now(), now())
     ON CONFLICT (tt_id, tipo) DO UPDATE
       SET fecha = EXCLUDED.fecha,
           hora = EXCLUDED.hora,
           espacio = EXCLUDED.espacio,
           moderador_id = EXCLUDED.moderador_id,
           programado_por = EXCLUDED.programado_por,
           programado_en = now(),
           publicado_en = now()`,
    [ttId, fecha, hora, espacio.trim(), moderadorId, usuarioId],
  );

  await client.query("UPDATE trabajos_terminales SET estado = 'programado' WHERE id = $1", [ttId]);

  await registrarBitacora(client, usuarioId, "programar_evaluacion_tt", "trabajos_terminales", ttId, {
    protocolo_id: tt.protocolo_id,
    etapa: tt.etapa,
    tipo: "ordinaria",
    fecha,
    hora,
    espacio: espacio.trim(),
    moderador_id: moderadorId,
  });

  const detalle = await obtenerDetalleEvaluacion(client, ttId);
  return { status: 200, ficha: detalle, advertencia: advertenciaAnticipacion };
}

// HU-M4-02: Sustituir a un sinodal ausente sin justificación (RN-TT-12).
export async function sustituirSinodalTT(
  client,
  { ttId, sinodalAnteriorId, sinodalNuevoId, nuevoModeradorId, motivo, usuarioId },
) {
  if (sinodalAnteriorId === sinodalNuevoId) {
    return { status: 400, error: "El sinodal sustituto debe ser distinto al sinodal que se da de baja" };
  }

  const { rows } = await client.query(
    "SELECT id, protocolo_id, etapa, estado FROM trabajos_terminales WHERE id = $1 FOR UPDATE",
    [ttId],
  );
  const tt = rows[0];
  if (!tt) return { status: 404, error: "El Trabajo Terminal no existe" };

  if (
    [
      "baja",
      "concluido",
      "reprobado_definitivo",
      "reprobado_incumplimiento",
      "requiere_nuevo_protocolo",
      "requiere_ttr",
    ].includes(tt.estado)
  ) {
    return { status: 409, error: "No se puede modificar el jurado de un TT cerrado o en baja" };
  }

  const { rows: actual } = await client.query(
    "SELECT 1 FROM protocolo_sinodales WHERE protocolo_id = $1 AND docente_id = $2",
    [tt.protocolo_id, sinodalAnteriorId],
  );
  if (!actual[0]) {
    return { status: 409, error: "El docente indicado no forma parte de los sinodales actuales de este TT" };
  }

  const { rows: docenteValido } = await client.query(
    `SELECT u.id
       FROM usuarios u
       JOIN usuario_roles ur ON ur.usuario_id = u.id
       JOIN roles r ON r.id = ur.rol_id
      WHERE u.id = $1 AND r.clave = 'docente' AND u.estado = 'activa'
      LIMIT 1`,
    [sinodalNuevoId],
  );
  if (!docenteValido[0]) {
    return { status: 404, error: "El sinodal sustituto debe ser un docente con cuenta activa" };
  }

  const { rows: yaParticipa } = await client.query(
    `SELECT 1 FROM protocolo_sinodales WHERE protocolo_id = $1 AND docente_id = $2
     UNION ALL
     SELECT 1 FROM protocolo_directores WHERE protocolo_id = $1 AND docente_id = $2`,
    [tt.protocolo_id, sinodalNuevoId],
  );
  if (yaParticipa[0]) {
    return { status: 409, error: "El sustituto no puede ser uno de los directores o sinodales actuales del TT" };
  }

  const { rows: evals } = await client.query(
    "SELECT id, moderador_id, tipo FROM tt_evaluaciones WHERE tt_id = $1 AND cerrada_en IS NULL ORDER BY id DESC LIMIT 1",
    [ttId],
  );
  const evalActiva = evals[0] ?? null;

  if (evalActiva && evalActiva.moderador_id === sinodalAnteriorId) {
    const { rows: otrosSinodales } = await client.query(
      "SELECT docente_id FROM protocolo_sinodales WHERE protocolo_id = $1 AND docente_id <> $2",
      [tt.protocolo_id, sinodalAnteriorId],
    );
    const permitidos = [...otrosSinodales.map((r) => r.docente_id), sinodalNuevoId];
    if (!nuevoModeradorId || !permitidos.includes(nuevoModeradorId)) {
      return {
        status: 400,
        error:
          "El sinodal dado de baja era el moderador; debes indicar un nuevo_moderador_id entre los sinodales vigentes",
      };
    }
    await client.query("UPDATE tt_evaluaciones SET moderador_id = $2 WHERE id = $1", [
      evalActiva.id,
      nuevoModeradorId,
    ]);
  }

  await client.query(
    "UPDATE protocolo_sinodales SET docente_id = $3 WHERE protocolo_id = $1 AND docente_id = $2",
    [tt.protocolo_id, sinodalAnteriorId, sinodalNuevoId],
  );

  await client.query(
    `INSERT INTO tt_sustituciones_sinodal (tt_id, sinodal_anterior_id, sinodal_nuevo_id, motivo, sustituido_por)
     VALUES ($1, $2, $3, $4, $5)`,
    [ttId, sinodalAnteriorId, sinodalNuevoId, motivo.trim(), usuarioId],
  );

  await registrarBitacora(client, usuarioId, "sustituir_sinodal_tt", "trabajos_terminales", ttId, {
    protocolo_id: tt.protocolo_id,
    sinodal_anterior_id: sinodalAnteriorId,
    sinodal_nuevo_id: sinodalNuevoId,
    nuevo_moderador_id: nuevoModeradorId ?? null,
    motivo: motivo.trim(),
  });

  return { status: 200, ficha: await obtenerDetalleEvaluacion(client, ttId) };
}

// HU-M4-03: Verificar quórum (>= 1 director y >= 2 sinodales) e iniciar sesión.
export async function iniciarSesionEvaluacion(client, { ttId, presentesIds, usuarioId, esEjecutivo }) {
  const { rows } = await client.query(
    "SELECT id, protocolo_id, etapa, estado FROM trabajos_terminales WHERE id = $1 FOR UPDATE",
    [ttId],
  );
  const tt = rows[0];
  if (!tt) return { status: 404, error: "El Trabajo Terminal no existe" };

  if (!["programado", "solicita_extraordinario"].includes(tt.estado)) {
    return { status: 409, error: "El TT debe estar en estado Programado o Solicita extraordinario para iniciar" };
  }

  const tipoEsperado = tt.estado === "solicita_extraordinario" ? "extraordinaria" : "ordinaria";
  const { rows: evalRows } = await client.query(
    "SELECT id, moderador_id, tipo, cerrada_en FROM tt_evaluaciones WHERE tt_id = $1 AND tipo = $2",
    [ttId, tipoEsperado],
  );
  const evaluacion = evalRows[0];
  if (!evaluacion) {
    return { status: 409, error: `No existe una sesión ${tipoEsperado} programada para este TT` };
  }

  if (!esEjecutivo && evaluacion.moderador_id !== usuarioId) {
    return { status: 403, error: "Solo el moderador designado para este TT puede iniciar la evaluación" };
  }

  const { rows: directores } = await client.query(
    "SELECT docente_id AS id FROM protocolo_directores WHERE protocolo_id = $1 AND docente_id IS NOT NULL",
    [tt.protocolo_id],
  );
  const { rows: sinodales } = await client.query(
    "SELECT docente_id AS id FROM protocolo_sinodales WHERE protocolo_id = $1",
    [tt.protocolo_id],
  );

  const setPresentes = new Set(presentesIds);
  const directoresPresentes = directores.filter((d) => setPresentes.has(d.id)).length;
  const sinodalesPresentes = sinodales.filter((s) => setPresentes.has(s.id)).length;

  if (directoresPresentes < 1 || sinodalesPresentes < 2) {
    return {
      status: 409,
      error: `Falta quórum reglamentario (RN-TT-11): se requiere al menos 1 director y 2 sinodales presentes (registrados: ${directoresPresentes} director(es) y ${sinodalesPresentes} sinodal(es))`,
    };
  }

  await client.query("DELETE FROM tt_evaluacion_asistencia WHERE evaluacion_id = $1", [evaluacion.id]);

  for (const d of directores) {
    await client.query(
      `INSERT INTO tt_evaluacion_asistencia (evaluacion_id, usuario_id, rol_jurado, presente)
       VALUES ($1, $2, 'director', $3)`,
      [evaluacion.id, d.id, setPresentes.has(d.id)],
    );
  }
  for (const s of sinodales) {
    await client.query(
      `INSERT INTO tt_evaluacion_asistencia (evaluacion_id, usuario_id, rol_jurado, presente)
       VALUES ($1, $2, 'sinodal', $3)`,
      [evaluacion.id, s.id, setPresentes.has(s.id)],
    );
  }

  await client.query(
    "UPDATE tt_evaluaciones SET quorum_confirmado = true, iniciada_en = COALESCE(iniciada_en, now()) WHERE id = $1",
    [evaluacion.id],
  );

  const nuevoEstado = tipoEsperado === "extraordinaria" ? "evaluacion_extraordinaria" : "en_evaluacion";
  await client.query("UPDATE trabajos_terminales SET estado = $2 WHERE id = $1", [ttId, nuevoEstado]);

  await registrarBitacora(client, usuarioId, "iniciar_evaluacion_tt", "trabajos_terminales", ttId, {
    evaluacion_id: evaluacion.id,
    tipo: tipoEsperado,
    directores_presentes: directoresPresentes,
    sinodales_presentes: sinodalesPresentes,
  });

  return { status: 200, ficha: await obtenerDetalleEvaluacion(client, ttId) };
}

function normalizarTextoPdf(texto) {
  return String(texto ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\x20-\x7E]/g, " ")
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)");
}

// HU-M4-04: Genera un buffer PDF válido con el formato oficial de Acta de Evaluación.
export function generarPdfActaEvaluacion(detalle, resultados = []) {
  const ev = detalle.evaluacion_actual;
  const lineas = [
    "INSTITUTO POLITECNICO NACIONAL - ESCUELA SUPERIOR DE COMPUTO",
    "COMISION ACADEMICA DE TRABAJOS TERMINALES (CATT)",
    `ACTA DE EVALUACION DE TRABAJO TERMINAL (${ev?.tipo?.toUpperCase() || "ORDINARIA"})`,
    "--------------------------------------------------------------------------------",
    `Folio TT: ${detalle.id}   |   Etapa: ${detalle.etapa}   |   Periodo: ${detalle.periodo}`,
    `Titulo: ${detalle.titulo}`,
    `Fecha: ${ev?.fecha || "Por definir"}   |   Hora: ${ev?.hora || "--:--"}   |   Espacio: ${ev?.espacio || "Por definir"}`,
    `Moderador designado: ${ev?.moderador_nombre || "No asignado"}`,
    "--------------------------------------------------------------------------------",
    "INTEGRANTES DEL EQUIPO Y RESULTADOS:",
  ];

  for (const al of detalle.integrantes) {
    const res = resultados.find((r) => r.alumno_id === al.id);
    const calif = res?.calificacion_semestral != null ? `${res.calificacion_semestral}` : "________";
    const jurado = res?.jurado_nota_final != null ? `${res.jurado_nota_final}` : "____";
    const seg = res?.seguimiento_nota != null ? `${res.seguimiento_nota}` : "____";
    lineas.push(
      ` - [${al.boleta || "S/B"}] ${al.nombre} | Seg(20%): ${seg} | Jurado(80%): ${jurado} | Final: ${calif}`,
    );
  }

  lineas.push("--------------------------------------------------------------------------------");
  lineas.push("JURADO EVALUADOR Y FIRMAS:");
  for (const d of detalle.directores) {
    lineas.push(` Director(a): ${d.nombre}   Firma: ___________________________`);
  }
  for (const s of detalle.sinodales) {
    const marcaMod = s.id === ev?.moderador_id ? " [MODERADOR]" : "";
    lineas.push(` Sinodal:     ${s.nombre}${marcaMod}   Firma: ___________________________`);
  }
  lineas.push("--------------------------------------------------------------------------------");
  lineas.push("Sello y validacion del Secretario Ejecutivo de la CATT: ________________________");

  const contenidoStream = [
    "BT",
    "/F1 10 Tf",
    "45 750 Td",
    "15 TL",
    ...lineas.map((l) => `(${normalizarTextoPdf(l)}) Tj T*`),
    "ET",
  ].join("\n");

  const objetos = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj",
    "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj",
    "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj",
    `4 0 obj\n<< /Length ${Buffer.byteLength(contenidoStream, "utf8")} >>\nstream\n${contenidoStream}\nendstream\nendobj`,
    "5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>\nendobj",
  ];

  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  for (const obj of objetos) {
    offsets.push(Buffer.byteLength(pdf, "utf8"));
    pdf += `${obj}\n`;
  }
  const xrefPos = Buffer.byteLength(pdf, "utf8");
  pdf += `xref\n0 ${objetos.length + 1}\n`;
  pdf += "0000000000 65535 f \n";
  for (let i = 1; i < offsets.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objetos.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF`;

  return Buffer.from(pdf, "utf8");
}

// Captura de nota de seguimiento (20%) y asistencia (%) por integrante.
export async function registrarSeguimientoIntegrantes(client, { ttId, registros, usuarioId }) {
  const { rows } = await client.query(
    "SELECT id, protocolo_id, estado FROM trabajos_terminales WHERE id = $1 FOR UPDATE",
    [ttId],
  );
  const tt = rows[0];
  if (!tt) return { status: 404, error: "El Trabajo Terminal no existe" };

  const { rows: evals } = await client.query(
    "SELECT id, cerrada_en FROM tt_evaluaciones WHERE tt_id = $1 ORDER BY CASE tipo WHEN 'ordinaria' THEN 1 ELSE 2 END DESC LIMIT 1",
    [ttId],
  );
  const ev = evals[0];
  if (!ev) {
    return { status: 409, error: "El TT debe tener una evaluación programada antes de integrar el seguimiento" };
  }
  if (ev.cerrada_en) {
    return { status: 409, error: "La evaluación ya está cerrada y no admite cambios en seguimiento" };
  }

  const { rows: integrantes } = await client.query(
    "SELECT alumno_id FROM protocolo_integrantes WHERE protocolo_id = $1",
    [tt.protocolo_id],
  );
  const idsEquipo = new Set(integrantes.map((i) => i.alumno_id));

  for (const reg of registros) {
    if (!idsEquipo.has(reg.alumno_id)) {
      return { status: 400, error: `El alumno ${reg.alumno_id} no pertenece a este equipo` };
    }

    const { rows: prevRows } = await client.query(
      "SELECT jurado_nota_final FROM tt_resultados_integrante WHERE evaluacion_id = $1 AND alumno_id = $2",
      [ev.id, reg.alumno_id],
    );
    const juradoFinal = prevRows[0]?.jurado_nota_final != null ? Number(prevRows[0].jurado_nota_final) : null;
    const semestral =
      juradoFinal != null ? redondear2(0.2 * Number(reg.seguimiento_nota) + 0.8 * juradoFinal) : null;

    await client.query(
      `INSERT INTO tt_resultados_integrante (
         tt_id, evaluacion_id, alumno_id, seguimiento_nota, asistencia_porcentaje,
         calificacion_semestral, registrado_por, actualizado_en
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, now())
       ON CONFLICT (evaluacion_id, alumno_id) DO UPDATE
         SET seguimiento_nota = EXCLUDED.seguimiento_nota,
             asistencia_porcentaje = EXCLUDED.asistencia_porcentaje,
             calificacion_semestral = COALESCE(EXCLUDED.calificacion_semestral, tt_resultados_integrante.calificacion_semestral),
             registrado_por = EXCLUDED.registrado_por,
             actualizado_en = now()`,
      [ttId, ev.id, reg.alumno_id, reg.seguimiento_nota, reg.asistencia_porcentaje, semestral, usuarioId],
    );
  }

  await registrarBitacora(client, usuarioId, "registrar_seguimiento_tt", "trabajos_terminales", ttId, {
    evaluacion_id: ev.id,
    integrantes: registros.length,
  });

  return { status: 200, ficha: await obtenerDetalleEvaluacion(client, ttId) };
}

// HU-M4-05, HU-M4-06, HU-M4-08 y HU-M4-09:
export async function registrarCalificacionJurado(
  client,
  { ttId, calificaciones, cerrarActa, usuarioId, esEjecutivo },
) {
  const { rows } = await client.query(
    "SELECT id, protocolo_id, etapa, periodo, estado FROM trabajos_terminales WHERE id = $1 FOR UPDATE",
    [ttId],
  );
  const tt = rows[0];
  if (!tt) return { status: 404, error: "El Trabajo Terminal no existe" };

  if (!["en_evaluacion", "evaluacion_extraordinaria"].includes(tt.estado)) {
    return {
      status: 409,
      error: "El TT debe estar En evaluación o En evaluación extraordinaria para registrar calificaciones",
    };
  }

  const tipoActual = tt.estado === "evaluacion_extraordinaria" ? "extraordinaria" : "ordinaria";
  const { rows: evalRows } = await client.query(
    "SELECT id, moderador_id, quorum_confirmado, cerrada_en FROM tt_evaluaciones WHERE tt_id = $1 AND tipo = $2",
    [ttId, tipoActual],
  );
  const ev = evalRows[0];
  if (!ev) return { status: 409, error: "No se encontró la sesión de evaluación activa" };

  if (!esEjecutivo && ev.moderador_id !== usuarioId) {
    return { status: 403, error: "Solo el moderador designado puede registrar la calificación del jurado" };
  }
  if (!ev.quorum_confirmado) {
    return { status: 409, error: "No se puede registrar calificación sin haber confirmado el quórum" };
  }
  if (ev.cerrada_en) {
    return { status: 409, error: "El acta ya fue cerrada y no admite modificaciones" };
  }

  const { rows: integrantes } = await client.query(
    `SELECT pi.alumno_id, al.plan_estudios
       FROM protocolo_integrantes pi
       LEFT JOIN alumnos al ON al.usuario_id = pi.alumno_id
      WHERE pi.protocolo_id = $1`,
    [tt.protocolo_id],
  );

  if (calificaciones.length !== integrantes.length) {
    return { status: 400, error: "Debes capturar la calificación de todos los integrantes del equipo" };
  }

  const mapaIntegrantes = new Map(integrantes.map((i) => [i.alumno_id, i]));
  const vistos = new Set();

  let mapSegOrdinaria = new Map();
  if (tipoActual === "extraordinaria") {
    const { rows: ordRows } = await client.query(
      `SELECT r.alumno_id, r.seguimiento_nota, r.asistencia_porcentaje, r.ingles_b2_validado
         FROM tt_resultados_integrante r
         JOIN tt_evaluaciones e ON e.id = r.evaluacion_id
        WHERE e.tt_id = $1 AND e.tipo = 'ordinaria'`,
      [ttId],
    );
    mapSegOrdinaria = new Map(ordRows.map((r) => [r.alumno_id, r]));
  }

  for (const item of calificaciones) {
    if (!mapaIntegrantes.has(item.alumno_id) || vistos.has(item.alumno_id)) {
      return { status: 400, error: `Integrante inválido o duplicado: ${item.alumno_id}` };
    }
    vistos.add(item.alumno_id);

    let juradoFinal;
    let notaDir = null;
    let notaSin = null;

    if (item.por_consenso) {
      juradoFinal = redondear2(item.nota_consenso);
    } else {
      notaDir = redondear2(item.nota_directores);
      notaSin = redondear2(item.nota_sinodales);
      juradoFinal = redondear2(0.3 * notaDir + 0.7 * notaSin);
    }

    const { rows: actualRows } = await client.query(
      "SELECT seguimiento_nota, asistencia_porcentaje, ingles_b2_validado FROM tt_resultados_integrante WHERE evaluacion_id = $1 AND alumno_id = $2",
      [ev.id, item.alumno_id],
    );
    const heredado = mapSegOrdinaria.get(item.alumno_id);
    const segNota =
      actualRows[0]?.seguimiento_nota != null
        ? Number(actualRows[0].seguimiento_nota)
        : heredado?.seguimiento_nota != null
          ? Number(heredado.seguimiento_nota)
          : null;
    const asistPorc =
      actualRows[0]?.asistencia_porcentaje != null
        ? Number(actualRows[0].asistencia_porcentaje)
        : heredado?.asistencia_porcentaje != null
          ? Number(heredado.asistencia_porcentaje)
          : null;
    const inglesOk = Boolean(actualRows[0]?.ingles_b2_validado || heredado?.ingles_b2_validado);

    const califSemestral = segNota != null ? redondear2(0.2 * segNota + 0.8 * juradoFinal) : null;

    if (cerrarActa && califSemestral == null) {
      return {
        status: 409,
        error: "No se puede cerrar el acta mientras falte la calificación de seguimiento (20%) de algún integrante",
      };
    }

    let estadoResultado = "pendiente";
    if (cerrarActa && califSemestral != null) {
      if (califSemestral >= 6) {
        estadoResultado = "aprobado";
      } else {
        estadoResultado = tipoActual === "ordinaria" ? "no_acreditado_ordinario" : "reprobado_definitivo";
      }
    }

    const planAnterior2009 = String(mapaIntegrantes.get(item.alumno_id)?.plan_estudios ?? "") === "2009";

    await client.query(
      `INSERT INTO tt_resultados_integrante (
         tt_id, evaluacion_id, alumno_id, seguimiento_nota, asistencia_porcentaje,
         por_consenso, jurado_nota_directores, jurado_nota_sinodales, jurado_nota_final,
         calificacion_semestral, estado_resultado, ingles_b2_validado, plan_anterior_2009,
         registrado_por, actualizado_en
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, now())
       ON CONFLICT (evaluacion_id, alumno_id) DO UPDATE
         SET seguimiento_nota = COALESCE(EXCLUDED.seguimiento_nota, tt_resultados_integrante.seguimiento_nota),
             asistencia_porcentaje = COALESCE(EXCLUDED.asistencia_porcentaje, tt_resultados_integrante.asistencia_porcentaje),
             por_consenso = EXCLUDED.por_consenso,
             jurado_nota_directores = EXCLUDED.jurado_nota_directores,
             jurado_nota_sinodales = EXCLUDED.jurado_nota_sinodales,
             jurado_nota_final = EXCLUDED.jurado_nota_final,
             calificacion_semestral = EXCLUDED.calificacion_semestral,
             estado_resultado = EXCLUDED.estado_resultado,
             plan_anterior_2009 = EXCLUDED.plan_anterior_2009,
             registrado_por = EXCLUDED.registrado_por,
             actualizado_en = now()`,
      [
        ttId,
        ev.id,
        item.alumno_id,
        segNota,
        asistPorc,
        item.por_consenso,
        notaDir,
        notaSin,
        juradoFinal,
        califSemestral,
        estadoResultado,
        inglesOk,
        planAnterior2009,
        usuarioId,
      ],
    );
  }

  if (cerrarActa) {
    await client.query("UPDATE tt_evaluaciones SET cerrada_en = now() WHERE id = $1", [ev.id]);

    const { rows: finales } = await client.query(
      "SELECT alumno_id, calificacion_semestral::float AS calif, estado_resultado FROM tt_resultados_integrante WHERE evaluacion_id = $1",
      [ev.id],
    );
    const hayNoAcreditado = finales.some((f) => f.estado_resultado !== "aprobado");

    let nuevoEstadoTT;
    if (hayNoAcreditado) {
      if (tipoActual === "ordinaria") {
        nuevoEstadoTT = "no_acreditado_ordinario";
      } else {
        nuevoEstadoTT = tt.etapa === "TT-I" ? "requiere_nuevo_protocolo" : "requiere_ttr";
      }
    } else if (tt.etapa === "TT-II" || tt.etapa === "TTR") {
      nuevoEstadoTT = "pendiente_documentos";
      const limite = sumarDiasHabiles(hoyCatt(), 5);
      await client.query(
        `INSERT INTO tt_documentos_cierre (tt_id, fecha_limite)
         VALUES ($1, $2::date)
         ON CONFLICT (tt_id) DO UPDATE SET fecha_limite = EXCLUDED.fecha_limite`,
        [ttId, limite],
      );
    } else {
      nuevoEstadoTT = "aprobado";
      for (const f of finales) {
        await calcularElegibilidadCurricularAlumno(client, ttId, ev.id, f.alumno_id);
      }
    }

    await client.query("UPDATE trabajos_terminales SET estado = $2 WHERE id = $1", [ttId, nuevoEstadoTT]);
  }

  await registrarBitacora(
    client,
    usuarioId,
    cerrarActa ? "cerrar_acta_tt" : "guardar_calificacion_jurado",
    "trabajos_terminales",
    ttId,
    {
      evaluacion_id: ev.id,
      tipo: tipoActual,
      cerrada: Boolean(cerrarActa),
    },
  );

  return { status: 200, ficha: await obtenerDetalleEvaluacion(client, ttId) };
}

// HU-M4-07: Solicitar evaluación extraordinaria el mismo día natural de la ordinaria no acreditada.
export async function solicitarExtraordinarioTT(client, { ttId, fecha, hora, espacio, motivo, usuarioId }) {
  const { rows } = await client.query(
    "SELECT id, protocolo_id, etapa, periodo, estado FROM trabajos_terminales WHERE id = $1 FOR UPDATE",
    [ttId],
  );
  const tt = rows[0];
  if (!tt) return { status: 404, error: "El Trabajo Terminal no existe" };

  if (tt.estado !== "no_acreditado_ordinario") {
    return { status: 409, error: "Solo se puede solicitar extraordinario cuando el TT está en No acreditado ordinario" };
  }

  const { rows: miembro } = await client.query(
    "SELECT 1 FROM protocolo_integrantes WHERE protocolo_id = $1 AND alumno_id = $2",
    [tt.protocolo_id, usuarioId],
  );
  if (!miembro[0]) {
    return { status: 403, error: "Solo un integrante del equipo puede solicitar la evaluación extraordinaria" };
  }

  const { rows: ordRows } = await client.query(
    `SELECT id, moderador_id, espacio, to_char(fecha, 'YYYY-MM-DD') AS fecha,
            to_char(cerrada_en AT TIME ZONE 'America/Mexico_City', 'YYYY-MM-DD') AS dia_cierre
       FROM tt_evaluaciones
      WHERE tt_id = $1 AND tipo = 'ordinaria'`,
    [ttId],
  );
  const ordinaria = ordRows[0];
  if (!ordinaria) return { status: 409, error: "No existe evaluación ordinaria previa" };

  const hoy = hoyCatt();
  const diaOrdinaria = ordinaria.dia_cierre || ordinaria.fecha;
  if (hoy !== diaOrdinaria) {
    return {
      status: 409,
      error: `La solicitud de extraordinario debe realizarse el mismo día de la presentación ordinaria (${diaOrdinaria})`,
    };
  }

  const espacioFinal = espacio?.trim() || ordinaria.espacio;

  await client.query(
    `INSERT INTO tt_evaluaciones (
       tt_id, tipo, fecha, hora, espacio, moderador_id, programado_por, solicitud_motivo
     )
     VALUES ($1, 'extraordinaria', $2::date, $3::time, $4, $5, $6, $7)
     ON CONFLICT (tt_id, tipo) DO NOTHING`,
    [ttId, fecha, hora, espacioFinal, ordinaria.moderador_id, usuarioId, motivo.trim()],
  );

  await client.query("UPDATE trabajos_terminales SET estado = 'solicita_extraordinario' WHERE id = $1", [ttId]);

  await registrarBitacora(client, usuarioId, "solicitar_extraordinario_tt", "trabajos_terminales", ttId, {
    fecha_propuesta: fecha,
    hora_propuesta: hora,
    espacio: espacioFinal,
  });

  return { status: 200, ficha: await obtenerDetalleEvaluacion(client, ttId) };
}

// HU-M4-10: Registrar entrega de discos y carta responsiva (5 días hábiles tras aprobar TT-II o TTR).
export async function registrarDocumentosCierreTT(
  client,
  { ttId, discosEntregados, cartaResponsivaEntregada, usuarioId },
) {
  const { rows } = await client.query(
    "SELECT id, protocolo_id, etapa, estado FROM trabajos_terminales WHERE id = $1 FOR UPDATE",
    [ttId],
  );
  const tt = rows[0];
  if (!tt) return { status: 404, error: "El Trabajo Terminal no existe" };

  if (tt.estado !== "pendiente_documentos") {
    return { status: 409, error: "El TT no está en estado Pendiente de documentos" };
  }

  const { rows: docRows } = await client.query(
    "SELECT to_char(fecha_limite, 'YYYY-MM-DD') AS fecha_limite FROM tt_documentos_cierre WHERE tt_id = $1",
    [ttId],
  );
  const doc = docRows[0];
  if (!doc) return { status: 409, error: "No existe registro de plazo documental para este TT" };

  const hoy = hoyCatt();
  if (hoy > doc.fecha_limite) {
    const nuevoEstado = tt.etapa === "TT-I" ? "requiere_nuevo_protocolo" : "requiere_ttr";
    await client.query("UPDATE trabajos_terminales SET estado = $2 WHERE id = $1", [ttId, nuevoEstado]);
    await registrarBitacora(client, usuarioId, "vencimiento_documentos_cierre_tt", "trabajos_terminales", ttId, {
      fecha_limite: doc.fecha_limite,
      nuevo_estado: nuevoEstado,
    });
    return {
      status: 409,
      error: `El plazo de 5 días hábiles venció el ${doc.fecha_limite}; el TT pasó a ${nuevoEstado}`,
    };
  }

  const completo = Boolean(discosEntregados) && Boolean(cartaResponsivaEntregada);

  await client.query(
    `UPDATE tt_documentos_cierre
        SET discos_entregados = $2,
            carta_responsiva_entregada = $3,
            validado_por = CASE WHEN $4 THEN $5 ELSE validado_por END,
            validado_en = CASE WHEN $4 THEN now() ELSE validado_en END
      WHERE tt_id = $1`,
    [ttId, Boolean(discosEntregados), Boolean(cartaResponsivaEntregada), completo, usuarioId],
  );

  if (completo) {
    await client.query("UPDATE trabajos_terminales SET estado = 'concluido' WHERE id = $1", [ttId]);

    const { rows: evalUlt } = await client.query(
      "SELECT id FROM tt_evaluaciones WHERE tt_id = $1 AND cerrada_en IS NOT NULL ORDER BY id DESC LIMIT 1",
      [ttId],
    );
    if (evalUlt[0]) {
      const { rows: ints } = await client.query(
        "SELECT alumno_id FROM tt_resultados_integrante WHERE evaluacion_id = $1",
        [evalUlt[0].id],
      );
      for (const i of ints) {
        await calcularElegibilidadCurricularAlumno(client, ttId, evalUlt[0].id, i.alumno_id);
      }
    }
  }

  await registrarBitacora(client, usuarioId, "registrar_documentos_cierre_tt", "trabajos_terminales", ttId, {
    discos_entregados: Boolean(discosEntregados),
    carta_responsiva_entregada: Boolean(cartaResponsivaEntregada),
    concluido: completo,
  });

  return { status: 200, ficha: await obtenerDetalleEvaluacion(client, ttId) };
}

// HU-M4-11: Calcula elegibilidad de titulación curricular por alumno (RN-TT-17 y RN-TT-21).
export async function calcularElegibilidadCurricularAlumno(client, ttId, evaluacionId, alumnoId) {
  const { rows: resRows } = await client.query(
    `SELECT r.calificacion_semestral::float AS calif,
            r.asistencia_porcentaje::float AS asistencia,
            r.ingles_b2_validado,
            r.plan_anterior_2009,
            t.protocolo_id,
            t.etapa
       FROM tt_resultados_integrante r
       JOIN trabajos_terminales t ON t.id = r.tt_id
      WHERE r.evaluacion_id = $1 AND r.alumno_id = $2`,
    [evaluacionId, alumnoId],
  );
  const actual = resRows[0];
  if (!actual || actual.calif == null) return null;

  let notaTT1 = actual.etapa === "TT-I" ? actual.calif : null;
  if (notaTT1 == null) {
    const { rows: tt1Rows } = await client.query(
      `SELECT r.calificacion_semestral::float AS calif
         FROM tt_resultados_integrante r
         JOIN trabajos_terminales t ON t.id = r.tt_id
        WHERE t.protocolo_id = $1
          AND t.etapa = 'TT-I'
          AND r.alumno_id = $2
          AND r.estado_resultado = 'aprobado'
        ORDER BY r.id DESC
        LIMIT 1`,
      [actual.protocolo_id, alumnoId],
    );
    notaTT1 = tt1Rows[0]?.calif ?? null;
  }

  const cumpleNotas = actual.calif >= 8 && (notaTT1 == null || notaTT1 >= 8);
  const cumpleAsistencia = actual.asistencia != null && actual.asistencia >= 90;
  const cumpleIngles = actual.plan_anterior_2009 || actual.ingles_b2_validado;

  const elegible = Boolean(cumpleNotas && cumpleAsistencia && cumpleIngles);

  await client.query(
    "UPDATE tt_resultados_integrante SET elegible_titulacion_curr = $3 WHERE evaluacion_id = $1 AND alumno_id = $2",
    [evaluacionId, alumnoId, elegible],
  );

  return elegible;
}

// HU-M4-11: Validar inglés B-2 (o plan anterior a 2009) por alumno y recalcular elegibilidad.
export async function validarInglesCurricularAlumno(
  client,
  { ttId, alumnoId, inglesB2Validado, planAnterior2009, usuarioId },
) {
  const { rows: evalRows } = await client.query(
    "SELECT id FROM tt_evaluaciones WHERE tt_id = $1 ORDER BY id DESC LIMIT 1",
    [ttId],
  );
  const ev = evalRows[0];
  if (!ev) return { status: 404, error: "No existe evaluación registrada para este TT" };

  const { rowCount } = await client.query(
    `UPDATE tt_resultados_integrante
        SET ingles_b2_validado = $3,
            plan_anterior_2009 = COALESCE($4, plan_anterior_2009),
            actualizado_en = now()
      WHERE evaluacion_id = $1 AND alumno_id = $2`,
    [ev.id, alumnoId, Boolean(inglesB2Validado), planAnterior2009 ?? null],
  );
  if (!rowCount) return { status: 404, error: "El alumno no tiene resultado registrado en este TT" };

  await calcularElegibilidadCurricularAlumno(client, ttId, ev.id, alumnoId);

  await registrarBitacora(client, usuarioId, "validar_ingles_curricular_tt", "trabajos_terminales", ttId, {
    alumno_id: alumnoId,
    ingles_b2_validado: Boolean(inglesB2Validado),
  });

  return { status: 200, ficha: await obtenerDetalleEvaluacion(client, ttId) };
}
