// Acceso a datos de usuarios con sus perfiles y roles.
//
// La API devuelve cada usuario "aplanado" para que el frontend no tenga que
// armar joins: datos comunes + campos del perfil que tenga + arreglo de roles.
//
//   {
//     id, nombre, apellido_paterno, apellido_materno, correo, telefono,
//     estado, activo, debe_cambiar_password, creado_por, creado_en,
//     roles:    ["docente", "catt_ejecutivo", ...],
//     perfiles: ["docente", "personal_catt", ...],
//     boleta, carrera, plan_estudios, procedencia, escuela_origen, // perfil alumno
//     numero_empleado,                                   // empleados
//     academia_id, academia, academia_color, cedula_profesional, extension, // perfil docente
//     cargo                                              // perfil personal_catt
//   }

import crypto from "node:crypto";
import { pool } from "../db/index.js";

const SELECT_USUARIO = `
  SELECT u.id, u.nombre, u.apellido_paterno, u.apellido_materno, u.correo, u.telefono,
         u.estado, u.debe_cambiar_password, u.creado_por, u.creado_en,
         a.boleta, a.carrera, a.plan_estudios, a.procedencia, a.escuela_origen,
         e.numero_empleado,
         d.academia_id, ac.nombre AS academia, ac.color AS academia_color,
         d.cedula_profesional, d.extension,
         p.cargo,
         (a.usuario_id IS NOT NULL) AS es_alumno,
         (d.usuario_id IS NOT NULL) AS es_docente,
         (p.usuario_id IS NOT NULL) AS es_personal,
         COALESCE(
           array_agg(r.clave ORDER BY r.id) FILTER (WHERE r.clave IS NOT NULL),
           '{}'
         ) AS roles
  FROM usuarios u
  LEFT JOIN alumnos a        ON a.usuario_id = u.id
  LEFT JOIN empleados e      ON e.usuario_id = u.id
  LEFT JOIN docentes d       ON d.usuario_id = u.id
  LEFT JOIN academias ac     ON ac.id = d.academia_id
  LEFT JOIN personal_catt p  ON p.usuario_id = u.id
  LEFT JOIN usuario_roles ur ON ur.usuario_id = u.id
  LEFT JOIN roles r          ON r.id = ur.rol_id
`;

const GROUP_BY = `
  GROUP BY u.id, a.usuario_id, e.usuario_id, d.usuario_id, ac.id, p.usuario_id
`;

function serializar(fila) {
  if (!fila) return null;
  const { es_alumno, es_docente, es_personal, ...resto } = fila;
  const perfiles = [];
  if (es_alumno) perfiles.push("alumno");
  if (es_docente) perfiles.push("docente");
  if (es_personal) perfiles.push("personal_catt");
  return { ...resto, activo: fila.estado === "activa", perfiles };
}

// "Nombre ApellidoP ApellidoM" sin huecos si falta algún apellido.
export function nombreCompletoDe(u) {
  return [u.nombre, u.apellido_paterno, u.apellido_materno].filter(Boolean).join(" ");
}

export async function obtenerUsuario(id, client = pool) {
  const { rows } = await client.query(`${SELECT_USUARIO} WHERE u.id = $1 ${GROUP_BY}`, [id]);
  return serializar(rows[0]);
}

export async function obtenerUsuarioPorCorreo(correo, client = pool) {
  const { rows } = await client.query(
    `${SELECT_USUARIO} WHERE lower(u.correo) = lower($1) ${GROUP_BY}`,
    [correo],
  );
  return serializar(rows[0]);
}

export async function listarUsuarios(client = pool) {
  const { rows } = await client.query(`${SELECT_USUARIO} ${GROUP_BY} ORDER BY u.id`);
  return rows.map(serializar);
}

export async function asignarRol(client, usuarioId, clave, asignadoPor = null) {
  await client.query(
    `INSERT INTO usuario_roles (usuario_id, rol_id, asignado_por)
     SELECT $1, id, $3 FROM roles WHERE clave = $2
     ON CONFLICT DO NOTHING`,
    [usuarioId, clave, asignadoPor],
  );
}

export async function quitarRol(client, usuarioId, clave) {
  await client.query(
    `DELETE FROM usuario_roles
     WHERE usuario_id = $1 AND rol_id = (SELECT id FROM roles WHERE clave = $2)`,
    [usuarioId, clave],
  );
}

export async function registrarBitacora(client, actorId, accion, entidad, entidadId, detalle) {
  await client.query(
    `INSERT INTO bitacora (usuario_id, accion, entidad, entidad_id, detalle)
     VALUES ($1, $2, $3, $4, $5)`,
    [actorId ?? null, accion, entidad, entidadId ?? null, detalle ? JSON.stringify(detalle) : null],
  );
}

export async function asignacionesVigentes(client, usuarioId) {
  const { rows } = await client.query(
    `SELECT 'director' AS rol, p.id AS protocolo_id, p.titulo, p.estado, NULL::boolean AS pendiente
       FROM protocolo_directores d JOIN protocolos p ON p.id = d.protocolo_id
      WHERE d.docente_id = $1 AND p.estado IN ('registrado', 'en_evaluacion', 'aprobado')
     UNION ALL
     SELECT 'sinodal', p.id, p.titulo, p.estado, (s.dictamen IS NULL)
       FROM protocolo_sinodales s JOIN protocolos p ON p.id = s.protocolo_id
      WHERE s.docente_id = $1 AND p.estado IN ('registrado', 'en_evaluacion')
      ORDER BY 3, 1`,
    [usuarioId],
  );
  return rows.map((r) => ({
    rol: r.rol,
    protocolo_id: r.protocolo_id,
    titulo: r.titulo,
    estado: r.estado,
    pendiente: r.pendiente,
    descripcion:
      r.rol === "director"
        ? `Director de «${r.titulo}»`
        : `Sinodal de «${r.titulo}» (${r.pendiente ? "evaluación pendiente" : "ya evaluó"})`,
  }));
}

// Motivos por los que una cuenta NO se puede eliminar (solo revocar).
// Devuelve textos legibles; un arreglo vacío significa "sin historial"
// (alta duplicada o hecha por error).
//
// Pendiente (Módulo 4): agregar aquí el historial de actas.
// Ya cuentan los protocolos propios (alumno), como
// director y como sinodal, y el historial de seguimiento del TT.
export async function motivosHistorial(client, usuarioId) {
  const { rows } = await client.query(
    `SELECT
       (SELECT count(*)::int FROM protocolo_integrantes WHERE alumno_id = $1) AS protocolos_propios,
       (SELECT count(*)::int FROM protocolo_directores WHERE docente_id = $1) AS protocolos_dirigidos,
       (SELECT count(*)::int FROM protocolo_sinodales WHERE docente_id = $1) AS protocolos_sinodal,
       (SELECT count(*)::int FROM trabajos_terminales_seguimiento WHERE docente_id = $1) AS seguimientos_tt,
       (SELECT count(*)::int FROM trabajos_terminales_avances WHERE docente_id = $1) AS avances_tt,
       (SELECT count(*)::int FROM trabajos_terminales_calificaciones_seguimiento WHERE alumno_id = $1) AS calificaciones_tt,
       (SELECT count(*)::int FROM solicitudes_cambio_director
         WHERE director_saliente_id = $1 OR director_propuesto_id = $1) AS solicitudes_cambio,
       (SELECT count(*)::int FROM solicitudes_cambio_titulo WHERE solicitante_id = $1) AS solicitudes_titulo,
       (SELECT count(*)::int FROM protocolo_evaluaciones_historial WHERE docente_id = $1) AS evaluaciones_archivadas,
       (SELECT count(*)::int FROM usuarios WHERE creado_por = $1) AS cuentas_creadas,
       (SELECT count(*)::int FROM usuario_roles
         WHERE asignado_por = $1 AND usuario_id <> $1) AS roles_asignados,
       (SELECT count(*)::int FROM elegibilidad WHERE alumno_id = $1) AS elegibilidad_propia,
       (SELECT count(*)::int FROM elegibilidad WHERE validado_por = $1) AS elegibilidad_validada,
       (SELECT count(*)::int FROM directores_externos WHERE registrado_por = $1) AS externos_registrados,
       (SELECT count(*)::int FROM bitacora
         WHERE usuario_id = $1
           AND NOT (entidad = 'usuarios' AND entidad_id IS NOT DISTINCT FROM $1)) AS acciones`,
    [usuarioId],
  );
  const n = rows[0];
  const motivos = [];
  if (n.protocolos_propios > 0) motivos.push(`tiene ${n.protocolos_propios} protocolo(s) como alumno`);
  if (n.protocolos_dirigidos > 0) motivos.push(`dirige ${n.protocolos_dirigidos} protocolo(s)`);
  if (n.protocolos_sinodal > 0) motivos.push(`es sinodal de ${n.protocolos_sinodal} protocolo(s)`);
  if (n.seguimientos_tt > 0) motivos.push("tiene asignaciones de seguimiento de TT");
  if (n.avances_tt > 0) motivos.push("registró avances de TT");
  if (n.calificaciones_tt > 0) motivos.push("tiene calificaciones de seguimiento de TT");
  if (n.solicitudes_cambio > 0) {
    motivos.push(`aparece en ${n.solicitudes_cambio} solicitud(es) de cambio de director`);
  }
  if (n.solicitudes_titulo > 0) {
    motivos.push(`envió ${n.solicitudes_titulo} solicitud(es) de cambio de título`);
  }
  if (n.evaluaciones_archivadas > 0) {
    motivos.push(`tiene ${n.evaluaciones_archivadas} evaluación(es) archivada(s) de protocolos`);
  }
  if (n.cuentas_creadas > 0) motivos.push(`dio de alta ${n.cuentas_creadas} cuenta(s)`);
  if (n.roles_asignados > 0) motivos.push(`asignó ${n.roles_asignados} rol(es) a otras cuentas`);
  if (n.elegibilidad_propia > 0) {
    motivos.push(`tiene ${n.elegibilidad_propia} registro(s) de elegibilidad como alumno`);
  }
  if (n.elegibilidad_validada > 0) {
    motivos.push(`validó ${n.elegibilidad_validada} registro(s) de elegibilidad`);
  }
  if (n.externos_registrados > 0) {
    motivos.push(`registró ${n.externos_registrados} director(es) externo(s)`);
  }
  if (n.acciones > 0) motivos.push(`tiene ${n.acciones} acción(es) registradas en la bitácora`);
  return motivos;
}

// --- Contraseñas (scrypt + comparación en tiempo constante) ----------------

export function derivar(password, salt) {
  return crypto.scryptSync(password, salt, 64);
}

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = derivar(password, salt).toString("hex");
  return { salt, hash };
}

export function passwordCoincide(password, saltHex, hashHexGuardado) {
  const calculado = derivar(password, saltHex);
  const guardado = Buffer.from(hashHexGuardado, "hex");
  if (calculado.length !== guardado.length) return false;
  return crypto.timingSafeEqual(calculado, guardado);
}

export function passwordValido(p) {
  return typeof p === "string" && p.length >= 9 && /[a-zA-Z]/.test(p) && /[0-9]/.test(p);
}

// Contraseña temporal legible que cumple las reglas (≥9, letras y números).
export function generarPasswordTemporal() {
  const letras = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz";
  const digitos = "23456789";
  let parte = "";
  for (let i = 0; i < 6; i += 1) parte += letras[crypto.randomInt(letras.length)];
  let numeros = "";
  for (let i = 0; i < 4; i += 1) numeros += digitos[crypto.randomInt(digitos.length)];
  return `${parte}${numeros}`;
}

export async function guardarPassword(client, usuarioId, password) {
  const { salt, hash } = hashPassword(password);
  await client.query(
    `INSERT INTO credenciales (usuario_id, password_hash, password_salt)
     VALUES ($1, $2, $3)
     ON CONFLICT (usuario_id) DO UPDATE SET
       password_hash = EXCLUDED.password_hash,
       password_salt = EXCLUDED.password_salt`,
    [usuarioId, hash, salt],
  );
}
