import assert from "node:assert/strict";
import pg from "pg";

const database = process.env.PGDATABASE;
assert.ok(database?.includes("pruebas"), 'PGDATABASE debe contener "pruebas"');
const pool = new pg.Pool({ database, user: process.env.PGUSER || "escatt", password: process.env.PGPASSWORD || "escatt_dev" });
const base = process.env.API_URL || "http://localhost:3000/api";
const ttBase = "/trabajos-terminales";
const ids = [];
const sesiones = [];
let verificaciones = 0;
let periodoCreado = false;
const periodo = "2098-1";

async function llamar(metodo, ruta, token, cuerpo) {
  const headers = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(base + ruta, { method: metodo, headers, body: JSON.stringify(cuerpo) });
  return { status: res.status, datos: await res.json() };
}

function revisar(condicion, nombre) {
  assert.ok(condicion, nombre);
  verificaciones += 1;
}

async function comprobar(status, metodo, ruta, token, cuerpo) {
  const r = await llamar(metodo, ruta, token, cuerpo);
  assert.equal(r.status, status, `${metodo} ${ruta}: ${JSON.stringify(r.datos)}`);
  verificaciones += 1;
  return r.datos;
}

async function login(correo, password) {
  const { token } = await comprobar(200, "POST", "/auth/login", null, { correo, password });
  sesiones.push(token);
  return token;
}

const consulta = async (sql, params) => (await pool.query(sql, params)).rows;
const idDe = async (correo) => (await consulta("SELECT id FROM usuarios WHERE correo = $1", [correo]))[0].id;
async function crearTT(titulo) {
  const [tt] = await consulta(
    `INSERT INTO trabajos_terminales (protocolo_id, etapa, periodo)
     SELECT id, 'TT-I', $2 FROM protocolos WHERE titulo = $1 RETURNING id`,
    [titulo, periodo],
  );
  ids.push(tt.id);
  return tt.id;
}
function dia(offset) {
  const hoy = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Mexico_City" }).format(new Date());
  const fecha = new Date(hoy);
  fecha.setUTCDate(fecha.getUTCDate() + offset);
  return fecha.toISOString().slice(0, 10);
}

try {
  const ejecutivo = await login("karla.islas@ipn.mx", "PersonalDemo1");
  const auxiliar = await login("martin.rangel@ipn.mx", "PersonalDemo1");
  const cattConsulta = await login("rosamaria.beltran@ipn.mx", "PersonalDemo1");
  const director = await login("roberto.mendoza@ipn.mx", "DocenteDemo1");
  const sinodal = await login("gabriela.rincon@ipn.mx", "DocenteDemo1");
  const profesor = await login("arturo.delgado@ipn.mx", "DocenteDemo1");
  const presidenta = await login("sandra.diaz@ipn.mx", "DocenteDemo1");
  const alumno = await login("diego.torres@alumno.ipn.mx", "AlumnoDemo1");
  const companero = await login("valeria.escamilla@alumno.ipn.mx", "AlumnoDemo1");
  const ajena = await login("jonathan.salazar@alumno.ipn.mx", "AlumnoDemo1");
  const directorId = await idDe("roberto.mendoza@ipn.mx");
  const profesorId = await idDe("arturo.delgado@ipn.mx");
  const alumnoId = await idDe("diego.torres@alumno.ipn.mx");
  const companeroId = await idDe("valeria.escamilla@alumno.ipn.mx");
  const ajenoId = await idDe("jonathan.salazar@alumno.ipn.mx");

  const principal = await crearTT("Clasificación de imágenes médicas con redes convolucionales");
  const otro = await crearTT("Análisis de series de tiempo para consumo energético");
  const tt = `${ttBase}/${principal}`;
  const asignacion = { grupo: "5CM1", docente_id: directorId };
  const participaciones = `${ttBase}/participaciones`;

  console.log("Asignación individual, reasignación y lote");
  await comprobar(403, "PUT", `${tt}/seguimiento`, auxiliar, asignacion);
  await comprobar(403, "PUT", `${tt}/seguimiento`, cattConsulta, asignacion);
  await comprobar(400, "PUT", `${tt}/seguimiento`, ejecutivo, { ...asignacion, docente_id: alumnoId });
  const inicial = await comprobar(200, "PUT", `${tt}/seguimiento`, ejecutivo, asignacion);
  revisar(inicial.grupo === "5CM1" && inicial.profesor_seguimiento.id === directorId, "asignación al director");
  const combinado = (await comprobar(200, "GET", participaciones, director)).find((p) => p.id === principal);
  assert.deepEqual(combinado.roles, ["director", "profesor_seguimiento"]);
  verificaciones += 1;
  await comprobar(400, "PUT", `${tt}/seguimiento`, ejecutivo, { ...asignacion, docente_id: profesorId });
  await comprobar(400, "PUT", `${tt}/seguimiento`, ejecutivo, { ...asignacion, docente_id: profesorId, motivo: "x".repeat(501) });
  const loteRuta = `${ttBase}/seguimiento/lote`;
  await comprobar(400, "POST", loteRuta, ejecutivo, { ...asignacion, tt_ids: Array(51).fill(principal) });
  const lote = await comprobar(200, "POST", loteRuta, ejecutivo, {
    grupo: "5CM2", docente_id: profesorId, motivo: "Cambio de grupo", tt_ids: [principal, principal, 2147483647],
  });
  revisar(lote.solicitados === 2 && lote.asignados[0]?.id === principal && lote.fallidos[0]?.status === 404, "el lote procesa éxitos y fallos por separado");
  const historial = await comprobar(200, "GET", `${tt}/seguimiento/historial`, cattConsulta);
  revisar(historial.length === 2 && historial[0].docente_id === profesorId && historial[1].docente_id === directorId &&
    historial[0].motivo === "Cambio de grupo" && historial[0].creado_por && historial[0].creado_en, "historial conserva actor, fecha y asignaciones");
  const asignacionesAudit = await consulta(
    "SELECT detalle FROM bitacora WHERE entidad = 'trabajos_terminales' AND entidad_id = $1 AND accion = 'asignar_seguimiento_tt' ORDER BY id",
    [principal],
  );
  revisar(asignacionesAudit.length === 2 && asignacionesAudit[1].detalle.anterior.docente_id === directorId, "bitácora conserva asignación anterior");

  console.log("Avances y acceso al historial");
  const avances = `${tt}/avances`;
  const datosAvance = { fecha: dia(0), observaciones: "Revisión del prototipo" };
  await comprobar(404, "GET", avances, ajena);
  await comprobar(404, "GET", avances, profesor);
  await comprobar(403, "POST", avances, alumno, datosAvance);
  await comprobar(400, "POST", avances, director, { ...datosAvance, fecha: "2026-02-29" });
  await comprobar(400, "POST", avances, director, { ...datosAvance, observaciones: "x".repeat(2001) });
  const avance = await comprobar(201, "POST", avances, director, datosAvance);
  const avanceSinodal = await comprobar(201, "POST", avances, sinodal, { ...datosAvance, fecha: dia(-1) });
  await comprobar(403, "PATCH", `${avances}/${avance.id}`, sinodal, datosAvance);
  const corregido = await comprobar(200, "PATCH", `${avances}/${avance.id}`, director, { ...datosAvance, observaciones: "Prototipo corregido" });
  revisar(corregido.observaciones === "Prototipo corregido", "el autor puede editar el avance");
  for (const token of [alumno, companero, cattConsulta, sinodal]) {
    const lista = await comprobar(200, "GET", avances, token);
    revisar(lista.map((v) => v.id).join(",") === `${avance.id},${avanceSinodal.id}`, "historial completo en orden de fecha");
  }

  console.log("Calificación, asistencia y cierre");
  const calificaciones = `${tt}/calificaciones-seguimiento`;
  const nota = { calificacion: 8.5, asistencia: 90 };
  await comprobar(404, "GET", calificaciones, director);
  await comprobar(404, "GET", calificaciones, sinodal);
  await comprobar(404, "GET", calificaciones, ajena);
  await comprobar(403, "PUT", `${calificaciones}/${alumnoId}`, alumno, nota);
  await comprobar(403, "PUT", `${calificaciones}/${alumnoId}`, ejecutivo, nota);
  await comprobar(403, "PUT", `${calificaciones}/${alumnoId}`, cattConsulta, nota);
  await comprobar(404, "PUT", `${calificaciones}/${ajenoId}`, profesor, nota);
  for (const valores of [{ ...nota, calificacion: -0.1 }, { ...nota, calificacion: 10.1 },
    { ...nota, asistencia: -1 }, { ...nota, asistencia: 101 }, { ...nota, calificacion: "8.5" }]) {
    await comprobar(400, "PUT", `${calificaciones}/${alumnoId}`, profesor, valores);
  }
  const anterior = await comprobar(200, "GET", calificaciones, profesor);
  revisar(!anterior.cerrada && anterior.fecha_limite === null && anterior.calificaciones.length === 0, "sin fecha publicada e inválidos sin guardar");
  await comprobar(200, "PUT", `${calificaciones}/${alumnoId}`, profesor, nota);
  await comprobar(200, "PUT", `${calificaciones}/${companeroId}`, profesor, { calificacion: 0, asistencia: 0 });
  const personal = await comprobar(200, "GET", calificaciones, alumno);
  revisar(personal.calificaciones.length === 1 && personal.calificaciones[0].alumno_id === alumnoId &&
    personal.calificaciones[0].calificacion === 8.5, "el estudiante solo lee su calificación");
  const cattNotas = await comprobar(200, "GET", calificaciones, cattConsulta);
  revisar(cattNotas.calificaciones.length === 2, "CATT ve las calificaciones del equipo");

  const [creado] = await consulta("INSERT INTO calendario_periodo (periodo) VALUES ($1) RETURNING periodo", [periodo]);
  periodoCreado = Boolean(creado);
  await consulta(
    `INSERT INTO calendario_actividades (periodo, etapa, inicio, fin)
     VALUES ($1, 'calificaciones_seguimiento', $2, $3)`, [periodo, dia(-2), dia(-1)],
  );
  await comprobar(200, "PUT", `${calificaciones}/${alumnoId}`, profesor, nota);
  await consulta("UPDATE calendario_periodo SET publicado_en = now() WHERE periodo = $1", [periodo]);
  await consulta("UPDATE calendario_actividades SET fin = $2 WHERE periodo = $1", [periodo, dia(0)]);
  await comprobar(200, "PUT", `${calificaciones}/${alumnoId}`, profesor, { calificacion: 10, asistencia: 100 });
  await consulta("UPDATE calendario_actividades SET fin = $2 WHERE periodo = $1", [periodo, dia(-1)]);
  await comprobar(409, "PUT", `${calificaciones}/${alumnoId}`, profesor, nota);
  const cerrado = await comprobar(200, "GET", calificaciones, profesor);
  revisar(cerrado.cerrada && cerrado.fecha_limite === dia(-1), "el cierre usa el fin publicado");
  await comprobar(400, "PUT", `${calificaciones}/${alumnoId}`, ejecutivo, nota);
  const motivo = "Corrección de captura verificada";
  await comprobar(200, "PUT", `${calificaciones}/${alumnoId}`, ejecutivo, { ...nota, motivo });
  const [bitacora] = await consulta(
    `SELECT detalle FROM bitacora
      WHERE entidad = 'trabajos_terminales' AND entidad_id = $1 AND accion = 'guardar_calificacion_seguimiento_tt'
      ORDER BY id DESC LIMIT 1`, [principal],
  );
  revisar(bitacora.detalle.motivo === motivo && bitacora.detalle.despues_del_cierre &&
    bitacora.detalle.anterior.calificacion === 10 && bitacora.detalle.nuevo.calificacion === 8.5, "bitácora de corrección posterior al cierre");

  console.log("Consultas por rol y baja");
  const propias = await comprobar(200, "GET", participaciones, profesor);
  revisar(propias.some((p) => p.id === principal && p.roles.join() === "profesor_seguimiento" &&
    p.grupo === "5CM2" && p.profesor_seguimiento.id === profesorId && p.fecha_presentacion === null) &&
    propias.some((p) => p.id === otro && p.roles.join() === "sinodal"), "participaciones por asignación actual y por sinodalía");
  const exclusivamenteDirector = (await comprobar(200, "GET", participaciones, director)).find((p) => p.id === principal);
  revisar(exclusivamenteDirector.roles.join() === "director", "el profesor anterior conserva solo su rol de director");
  await comprobar(200, "GET", "/protocolos/dirigidos", director);
  await comprobar(403, "GET", participaciones, alumno);
  const academiaRuta = `${ttBase}/mi-academia`;
  await comprobar(403, "GET", academiaRuta, sinodal);
  const academia = await comprobar(200, "GET", academiaRuta, presidenta);
  revisar(academia.some((p) => p.id === principal) && academia.every((p) => p.id !== otro), "la academia se determina por la sesión");
  const porGrupo = await comprobar(200, "GET", `${ttBase}?grupo=5CM2`, cattConsulta);
  revisar(porGrupo.some((p) => p.id === principal) && porGrupo.every((p) => p.grupo === "5CM2"), "filtro por grupo");
  const sinProfesor = await comprobar(200, "GET", `${ttBase}?sin_profesor=true`, cattConsulta);
  revisar(sinProfesor.some((p) => p.id === otro) && sinProfesor.every((p) => p.profesor_seguimiento === null), "filtro sin profesor");
  await comprobar(400, "GET", `${ttBase}?sin_profesor=1`, cattConsulta);
  await comprobar(200, "POST", `${tt}/baja`, ejecutivo, { motivo: "Cierre de la prueba" });
  await comprobar(409, "PUT", `${tt}/seguimiento`, ejecutivo, asignacion);
  await comprobar(404, "PATCH", `${avances}/${avance.id}`, director, datosAvance);
  revisar(!(await comprobar(200, "GET", participaciones, profesor)).some((p) => p.id === principal), "los TT en baja se omiten para docentes");
  revisar(!(await comprobar(200, "GET", academiaRuta, presidenta)).some((p) => p.id === principal), "los TT en baja se omiten para presidentes");
  console.log(`OK=${verificaciones}, FALLAS=0`);
} finally {
  try {
    await consulta("DELETE FROM bitacora WHERE entidad = 'trabajos_terminales' AND entidad_id = ANY($1::integer[])", [ids]);
    await consulta("DELETE FROM trabajos_terminales WHERE id = ANY($1::integer[])", [ids]);
    if (periodoCreado) await consulta("DELETE FROM calendario_periodo WHERE periodo = $1", [periodo]);
    await consulta("DELETE FROM sesiones WHERE token = ANY($1::text[])", [sesiones]);
  } finally {
    await pool.end();
  }
}
