import pg from "pg";

// Módulo 3, parte 5: grupo y profesor de seguimiento, avances, calificación de
// seguimiento y asistencia, y consulta de los TT para docentes (HU-M3-03, 04, 05
// y 11). Corre contra la base de pruebas recién sembrada (ver docs/pruebas.md).
// Lo que crea lo deshace en el finally: filas, bitácora, calendario y estados.
//   A. migración y ficha        B. asignación (HU-M3-03)    C. lote
//   D. avances (HU-M3-04)       E. calificaciones (HU-M3-05) F. cierre
//   G. consulta docente (HU-M3-11)

const SEC = process.env.SECCIONES || "ABCDEFG";
const BASE = process.env.API_URL || "http://localhost:3000/api";
const pool = new pg.Pool({
  host: process.env.PGHOST || "localhost",
  port: Number(process.env.PGPORT) || 5432,
  user: process.env.PGUSER || "escatt",
  password: process.env.PGPASSWORD || "escatt_dev",
  database: process.env.PGDATABASE || "escatt",
});

let ok = 0;
let fallos = 0;
function verificar(d, c, det = "") {
  if (c) ok += 1;
  else {
    fallos += 1;
    console.log(`  FALLA: ${d} ${det}`);
  }
}
const q = async (sql, p) => (await pool.query(sql, p)).rows;
async function login(correo, password) {
  const r = await fetch(`${BASE}/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ correo, password }) });
  const j = await r.json();
  if (!j.token) throw new Error(`login ${correo}: ${JSON.stringify(j)}`);
  return j.token;
}
async function llamar(metodo, ruta, token, cuerpo) {
  const o = { method: metodo, headers: {} };
  if (token) o.headers.Authorization = `Bearer ${token}`;
  if (cuerpo !== undefined) {
    o.headers["Content-Type"] = "application/json";
    o.body = JSON.stringify(cuerpo);
  }
  const r = await fetch(`${BASE}${ruta}`, o);
  const datos = await r.json().catch(() => null);
  return { status: r.status, datos };
}
const hoy = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Mexico_City" }).format(new Date());
const sumar = (f, d) => new Date(new Date(`${f}T00:00:00Z`).getTime() + d * 86400000).toISOString().slice(0, 10);

const idPorTitulo = async (titulo) => (await q("SELECT id FROM protocolos WHERE titulo = $1", [titulo]))[0].id;
const idDe = async (correo) => (await q("SELECT id FROM usuarios WHERE correo = $1", [correo]))[0].id;
const bitacora = (accion, entidadId, desde) =>
  q("SELECT usuario_id, detalle FROM bitacora WHERE accion = $1 AND entidad_id = $2 AND id > $3 ORDER BY id", [accion, entidadId, desde]);

// Cambia el estado de un TT cumpliendo la restricción de la baja.
const ponerEstado = (id, estado) =>
  q(
    `UPDATE trabajos_terminales
        SET estado = $2::text,
            baja_motivo = CASE WHEN $2::text = 'baja' THEN 'prueba' END,
            baja_en = CASE WHEN $2::text = 'baja' THEN now() END
      WHERE id = $1`,
    [id, estado],
  );

const tEjecutivo = await login("karla.islas@ipn.mx", "PersonalDemo1");
const tAuxiliar = await login("martin.rangel@ipn.mx", "PersonalDemo1");
const tConsulta = await login("rosamaria.beltran@ipn.mx", "PersonalDemo1");
const tAdmin = await login("admin.escatt@ipn.mx", "AdminDemo1");
const tRoberto = await login("roberto.mendoza@ipn.mx", "DocenteDemo1"); // director de P1 y P4
const tPatricia = await login("patricia.guzman@ipn.mx", "DocenteDemo1"); // director de P1 y P5; sinodal de P4
const tAdriana = await login("adriana.peralta@ipn.mx", "DocenteDemo1"); // director de P2; sinodal de P4
const tGabriela = await login("gabriela.rincon@ipn.mx", "DocenteDemo1"); // sinodal de P4
const tHector = await login("hector.zuniga@ipn.mx", "DocenteDemo1"); // sinodal de P5 y P7
const tFrancisco = await login("francisco.cabanas@ipn.mx", "DocenteDemo1"); // director de P7
const tNorma = await login("norma.guerrero@ipn.mx", "DocenteDemo1"); // docente sin relación
const tSandra = await login("sandra.diaz@ipn.mx", "DocenteDemo1"); // presidente de la academia 2 (P4)
const tBcruz = await login("bcruzt@ipn.mx", "DocenteDemo1"); // presidente de la academia 8 (P5, P7)
const tMariaJose = await login("mariajose.cornejo@alumno.ipn.mx", "AlumnoDemo1"); // P5
const tDiego = await login("diego.torres@alumno.ipn.mx", "AlumnoDemo1"); // P4, equipo de 3
const tEmmanuel = await login("emmanuel.barrera@alumno.ipn.mx", "AlumnoDemo1"); // P7

const idRoberto = await idDe("roberto.mendoza@ipn.mx");
const idPatricia = await idDe("patricia.guzman@ipn.mx");
const idAdriana = await idDe("adriana.peralta@ipn.mx");
const idGabriela = await idDe("gabriela.rincon@ipn.mx");
const idHector = await idDe("hector.zuniga@ipn.mx");
const idFrancisco = await idDe("francisco.cabanas@ipn.mx");
const idNorma = await idDe("norma.guerrero@ipn.mx");
const idDiego = await idDe("diego.torres@alumno.ipn.mx");
const idLuis = await idDe("luisfernando.aguilar@alumno.ipn.mx");
const idValeria = await idDe("valeria.escamilla@alumno.ipn.mx");
const idMariaJose = await idDe("mariajose.cornejo@alumno.ipn.mx");

const P4 = await idPorTitulo("Clasificación de imágenes médicas con redes convolucionales");
const P5 = await idPorTitulo("Análisis de series de tiempo para consumo energético");
const P7 = await idPorTitulo("Recomendador de rutas de transporte público");
const P8 = await idPorTitulo("Asistente conversacional para trámites escolares");

const protocolosTocados = [P4, P5, P7];
const inicial = Object.fromEntries(
  (await q("SELECT id, estado, academia_id FROM protocolos WHERE id = ANY($1)", [protocolosTocados])).map((p) => [p.id, p]),
);
const maxTT = Number((await q("SELECT coalesce(max(id), 0) AS n FROM trabajos_terminales"))[0].n);
const maxBitacora = Number((await q("SELECT coalesce(max(id), 0) AS n FROM bitacora"))[0].n);
const periodosCalendario = (await q("SELECT periodo FROM calendario_periodo")).map((r) => r.periodo);

// Periodos: ABIERTO con el cierre de seguimiento a futuro, CERRADO con el cierre
// en el pasado y SIN_FECHA sin calendario publicado.
const ABIERTO = "2028-1";
const CERRADO = "2028-2";
const SIN_FECHA = "2029-1";
const ETAPAS_PROTOCOLO = ["propuestas", "platica", "registro", "asignacion_sinodales", "evaluacion_1", "dictamenes_1", "registro_reestructurados", "evaluacion_2", "dictamenes_2"];
const protocoloEtapas = () => ETAPAS_PROTOCOLO.map((etapa, i) => ({ etapa, inicio: sumar(hoy, 1 + 2 * i), fin: sumar(hoy, 2 + 2 * i) }));
async function publicar(periodo, extra) {
  let r = await llamar("PUT", `/calendario/${periodo}`, tEjecutivo, { actividades: [...protocoloEtapas(), ...extra] });
  if (r.status !== 200) return r;
  return llamar("POST", `/calendario/${periodo}/publicar`, tEjecutivo);
}
const alta = (protocoloId, periodo) => llamar("POST", "/trabajos-terminales", tEjecutivo, { protocolo_id: protocoloId, periodo });
const ficha = async (id) => (await llamar("GET", "/trabajos-terminales", tEjecutivo)).datos.find((t) => t.id === id);
const asignar = (ttId, token, cuerpo) => llamar("PUT", `/trabajos-terminales/${ttId}/seguimiento`, token, cuerpo);

let tt4 = null; // P4, equipo de tres, periodo ABIERTO
let tt5 = null; // P5, individual, periodo CERRADO
let tt7 = null; // P7, individual, periodo SIN_FECHA

try {
  for (const id of protocolosTocados) await q("UPDATE protocolos SET estado = 'aprobado' WHERE id = $1", [id]);
  let r = await publicar(ABIERTO, [{ etapa: "calificaciones_seguimiento", inicio: sumar(hoy, -5), fin: sumar(hoy, 10) }]);
  if (r.status !== 200) throw new Error(`calendario ${ABIERTO}: ${JSON.stringify(r.datos)}`);
  r = await publicar(CERRADO, [{ etapa: "calificaciones_seguimiento", inicio: sumar(hoy, -20), fin: sumar(hoy, 10) }]);
  if (r.status !== 200) throw new Error(`calendario ${CERRADO}: ${JSON.stringify(r.datos)}`);
  tt4 = (await alta(P4, ABIERTO)).datos;
  tt5 = (await alta(P5, CERRADO)).datos;
  tt7 = (await alta(P7, SIN_FECHA)).datos;
  if (!tt4?.id || !tt5?.id || !tt7?.id) throw new Error("no se pudieron dar de alta los TT de la prueba");

  if (SEC.includes("A")) {
    console.log("A. Migración y ficha del TT");
    const cols = (await q("SELECT column_name FROM information_schema.columns WHERE table_name = 'trabajos_terminales'")).map((c) => c.column_name);
    for (const c of ["grupo", "profesor_seguimiento_id", "seguimiento_asignado_por", "seguimiento_asignado_en"]) {
      verificar(`trabajos_terminales tiene la columna ${c}`, cols.includes(c));
    }
    for (const t of ["trabajos_terminales_avances", "trabajos_terminales_seguimiento"]) {
      verificar(`existe la tabla ${t}`, (await q("SELECT 1 FROM information_schema.tables WHERE table_name = $1", [t])).length === 1);
    }
    let rechazo = null;
    try {
      await q("UPDATE trabajos_terminales SET grupo = '5CM1' WHERE id = $1", [tt7.id]);
    } catch (e) {
      rechazo = e.code;
    }
    verificar("la base no admite un grupo sin profesor de seguimiento (23514)", rechazo === "23514", String(rechazo));
    let rangos = 0;
    for (const [col, val] of [["calificacion", 10.5], ["calificacion", -0.1], ["asistencia", 101], ["asistencia", -1]]) {
      try {
        await q(`INSERT INTO trabajos_terminales_seguimiento (tt_id, alumno_id, ${col}) VALUES ($1, $2, $3)`, [tt7.id, await idDe("emmanuel.barrera@alumno.ipn.mx"), val]);
      } catch (e) {
        if (e.code === "23514") rangos += 1;
      }
    }
    verificar("la base rechaza calificación y asistencia fuera de rango", rangos === 4, String(rangos));
    const f = await ficha(tt4.id);
    verificar("la ficha trae el bloque seguimiento sin asignar", f.seguimiento && f.seguimiento.grupo === null && f.seguimiento.profesor === null && f.avances_total === 0, JSON.stringify(f.seguimiento));
    verificar("con cierre futuro la captura está abierta", f.seguimiento.captura_abierta === true && f.seguimiento.fecha_cierre === sumar(hoy, 10), JSON.stringify(f.seguimiento));
    verificar("el TT de otro periodo con cierre a futuro también está abierto", (await ficha(tt5.id)).seguimiento.captura_abierta === true);
    verificar("sin fecha publicada no se bloquea (fecha_cierre null)", (await ficha(tt7.id)).seguimiento.fecha_cierre === null && (await ficha(tt7.id)).seguimiento.captura_abierta === true);
  }

  if (SEC.includes("B")) {
    console.log("B. Grupo y profesor de seguimiento (HU-M3-03)");
    const ruta = `/trabajos-terminales/${tt4.id}/seguimiento`;
    r = await asignar(tt4.id, null, { grupo: "5CM1", profesor_id: idRoberto });
    verificar("sin sesión (401)", r.status === 401);
    for (const [rol, token] of [["catt_auxiliar", tAuxiliar], ["catt_consulta", tConsulta], ["docente", tRoberto], ["admin_sistema", tAdmin], ["alumno", tDiego]]) {
      r = await asignar(tt4.id, token, { grupo: "5CM1", profesor_id: idRoberto });
      verificar(`${rol} no asigna (403)`, r.status === 403);
    }
    r = await asignar(tt4.id, tEjecutivo, { grupo: "", profesor_id: idRoberto });
    verificar("sin grupo (400)", r.status === 400);
    r = await asignar(tt4.id, tEjecutivo, { grupo: "5 CM-1!", profesor_id: idRoberto });
    verificar("grupo con caracteres inválidos (400)", r.status === 400);
    r = await asignar(tt4.id, tEjecutivo, { grupo: "5CM1" });
    verificar("sin profesor (400)", r.status === 400);
    r = await asignar(tt4.id, tEjecutivo, { grupo: "5CM1", profesor_id: 999999 });
    verificar("un profesor que no existe (400)", r.status === 400);
    r = await asignar(tt4.id, tEjecutivo, { grupo: "5CM1", profesor_id: idDiego });
    verificar("un alumno no puede ser profesor de seguimiento (400)", r.status === 400);
    r = await asignar(999999, tEjecutivo, { grupo: "5CM1", profesor_id: idRoberto });
    verificar("TT que no existe (404)", r.status === 404);
    r = await asignar("abc", tEjecutivo, { grupo: "5CM1", profesor_id: idRoberto });
    verificar("id inválido (400)", r.status === 400);

    // Primera asignación: el profesor es el director del equipo.
    r = await asignar(tt4.id, tEjecutivo, { grupo: " 5cm1 ", profesor_id: idRoberto });
    verificar("primera asignación (201) sin motivo; el director puede ser el profesor", r.status === 201, JSON.stringify(r.datos));
    verificar("el grupo se guarda en mayúsculas y sin espacios", r.datos.seguimiento?.grupo === "5CM1");
    verificar("la ficha trae el profesor con id y nombre", r.datos.seguimiento?.profesor?.id === idRoberto && /Roberto/.test(r.datos.seguimiento.profesor.nombre));
    let b = await bitacora("asignar_seguimiento_tt", tt4.id, maxBitacora);
    verificar("la bitácora registra la asignación con grupo y profesor", b.length === 1 && b[0].detalle.grupo === "5CM1" && b[0].detalle.profesor_id === idRoberto);

    r = await asignar(tt4.id, tEjecutivo, { grupo: "5CM1", profesor_id: idRoberto });
    verificar("repetir lo mismo no hace nada (409)", r.status === 409);

    // Reasignación: otro docente, con motivo.
    r = await asignar(tt4.id, tEjecutivo, { grupo: "5CM2", profesor_id: idNorma });
    verificar("reasignar sin motivo (400)", r.status === 400 && /motivo/i.test(r.datos.error), JSON.stringify(r.datos));
    r = await asignar(tt4.id, tEjecutivo, { grupo: "5CM2", profesor_id: idNorma, motivo: "x".repeat(501) });
    verificar("motivo de más de 500 caracteres (400)", r.status === 400);
    verificar("lo rechazado no cambió el grupo", (await q("SELECT grupo FROM trabajos_terminales WHERE id = $1", [tt4.id]))[0].grupo === "5CM1");
    r = await asignar(tt4.id, tEjecutivo, { grupo: "5CM2", profesor_id: idNorma, motivo: "Cambio de horario del grupo" });
    verificar("reasignar con motivo a un docente que no es director ni sinodal (200)", r.status === 200 && r.datos.seguimiento.profesor.id === idNorma && r.datos.seguimiento.grupo === "5CM2", JSON.stringify(r.datos));
    b = await bitacora("reasignar_seguimiento_tt", tt4.id, maxBitacora);
    verificar("la bitácora guarda anterior, nuevo y motivo", b.length === 1 && b[0].detalle.grupo_anterior === "5CM1" && b[0].detalle.profesor_anterior_id === idRoberto && b[0].detalle.profesor_id === idNorma && b[0].detalle.motivo === "Cambio de horario del grupo");
    r = await asignar(tt4.id, tEjecutivo, { grupo: "5CM2", profesor_id: idPatricia, motivo: "Un sinodal da el seguimiento" });
    verificar("también puede ser un sinodal (200)", r.status === 200 && r.datos.seguimiento.profesor.id === idPatricia);
    r = await asignar(tt4.id, tEjecutivo, { grupo: "5CM3", profesor_id: idPatricia, motivo: "Solo cambia el grupo" });
    verificar("cambiar solo el grupo también es una reasignación (200)", r.status === 200 && r.datos.seguimiento.grupo === "5CM3");

    // Historial.
    r = await llamar("GET", `/trabajos-terminales/${tt4.id}/seguimiento/historial`, tConsulta);
    verificar("la CATT ve el historial de asignaciones, la más reciente primero", r.status === 200 && r.datos.length === 4 && r.datos[0].grupo === "5CM3" && r.datos[3].reasignacion === false, JSON.stringify(r.datos));
    verificar("el historial trae quién, el profesor anterior y el motivo", r.datos[1].profesor_anterior && r.datos[2].motivo === "Cambio de horario del grupo" && r.datos[0].por);
    r = await llamar("GET", `/trabajos-terminales/${tt4.id}/seguimiento/historial`, tRoberto);
    verificar("un docente no ve el historial (403)", r.status === 403);
    r = await llamar("GET", "/trabajos-terminales/999999/seguimiento/historial", tEjecutivo);
    verificar("historial de un TT que no existe (404)", r.status === 404);

    // Docentes elegibles.
    r = await llamar("GET", "/trabajos-terminales/seguimiento/docentes", tEjecutivo);
    verificar("el Secretario Ejecutivo lista los docentes elegibles", r.status === 200 && r.datos.length >= 10 && r.datos.every((d) => d.id && d.nombre && d.academia));
    r = await llamar("GET", "/trabajos-terminales/seguimiento/docentes", tAuxiliar);
    verificar("el auxiliar no lista docentes para asignar (403)", r.status === 403);
    await q("UPDATE usuarios SET estado = 'revocada' WHERE id = $1", [idGabriela]);
    r = await llamar("GET", "/trabajos-terminales/seguimiento/docentes", tEjecutivo);
    verificar("un docente con la cuenta revocada no aparece", !r.datos.some((d) => d.id === idGabriela));
    r = await asignar(tt4.id, tEjecutivo, { grupo: "5CM3", profesor_id: idGabriela, motivo: "prueba" });
    verificar("ni se le puede asignar (400)", r.status === 400);
    await q("UPDATE usuarios SET estado = 'activa' WHERE id = $1", [idGabriela]);

    // Estados.
    for (const estado of ["baja", "reprobado_incumplimiento"]) {
      await ponerEstado(tt7.id, estado);
      r = await asignar(tt7.id, tEjecutivo, { grupo: "6CM1", profesor_id: idRoberto });
      verificar(`un TT en ${estado} no admite asignación (409)`, r.status === 409);
    }
    for (const [i, estado] of ["documentacion_entregada", "listo_para_presentar", "inscrito"].entries()) {
      await ponerEstado(tt7.id, estado);
      r = await asignar(tt7.id, tEjecutivo, { grupo: `6CM${i + 1}`, profesor_id: idRoberto, motivo: "prueba" });
      verificar(`un TT en ${estado} sí admite asignación`, r.status === 201 || r.status === 200, String(r.status));
    }
    await q("UPDATE trabajos_terminales SET grupo = NULL, profesor_seguimiento_id = NULL WHERE id = $1", [tt7.id]);

    // El docente solo ve los TT de su grupo.
    r = await llamar("GET", "/trabajos-terminales/seguimiento/mios", tPatricia);
    verificar("el profesor asignado ve los TT de su grupo", r.status === 200 && r.datos.length === 1 && r.datos[0].id === tt4.id && r.datos[0].seguimiento.grupo === "5CM3", JSON.stringify(r.datos.map((t) => t.id)));
    r = await llamar("GET", "/trabajos-terminales/seguimiento/mios", tRoberto);
    verificar("quien dejó de ser profesor ya no lo ve", r.status === 200 && r.datos.length === 0);
    r = await llamar("GET", "/trabajos-terminales/seguimiento/mios", tDiego);
    verificar("un alumno no usa esta lista (403)", r.status === 403);
    r = await llamar("GET", "/trabajos-terminales/seguimiento/mios", tEjecutivo);
    verificar("la CATT tampoco (403): su listado es el general", r.status === 403);
    r = await llamar("GET", "/trabajos-terminales/mio", tDiego);
    verificar("el alumno ve su grupo y profesor en su ficha", r.datos[0].seguimiento.grupo === "5CM3" && r.datos[0].seguimiento.profesor.id === idPatricia);
  }

  if (SEC.includes("C")) {
    console.log("C. Asignación por lote (HU-M3-03)");
    const lote = (token, cuerpo) => llamar("POST", "/trabajos-terminales/seguimiento/lote", token, cuerpo);
    r = await lote(null, { tt_ids: [tt5.id], grupo: "7CM1", profesor_id: idHector });
    verificar("sin sesión (401)", r.status === 401);
    for (const [rol, token] of [["catt_auxiliar", tAuxiliar], ["docente", tHector], ["alumno", tDiego]]) {
      r = await lote(token, { tt_ids: [tt5.id], grupo: "7CM1", profesor_id: idHector });
      verificar(`${rol} no asigna por lote (403)`, r.status === 403);
    }
    r = await lote(tEjecutivo, { tt_ids: [], grupo: "7CM1", profesor_id: idHector });
    verificar("lista vacía (400)", r.status === 400);
    r = await lote(tEjecutivo, { tt_ids: [tt5.id, "x"], grupo: "7CM1", profesor_id: idHector });
    verificar("un id inválido en la lista (400)", r.status === 400);
    r = await lote(tEjecutivo, { tt_ids: Array.from({ length: 51 }, (_, i) => i + 1), grupo: "7CM1", profesor_id: idHector });
    verificar("más de 50 TT (400)", r.status === 400);
    r = await lote(tEjecutivo, { tt_ids: [tt5.id], grupo: "", profesor_id: idHector });
    verificar("sin grupo (400)", r.status === 400);

    // tt5 y tt7 sin asignar, tt4 ya asignada (5CM3 / Patricia), 999999 no existe.
    r = await lote(tEjecutivo, { tt_ids: [tt5.id, tt7.id, tt4.id, 999999, tt5.id], grupo: "7cm1", profesor_id: idHector });
    verificar("el lote responde 200 con un solo resultado", r.status === 200 && r.datos.solicitados === 4, JSON.stringify(r.datos).slice(0, 300));
    verificar("asigna los TT sin asignación", r.datos.asignados.length === 2 && r.datos.asignados.every((t) => t.seguimiento.grupo === "7CM1" && t.seguimiento.profesor.id === idHector));
    const falla = (id) => r.datos.fallidos.find((f) => f.tt_id === id);
    verificar("el ya asignado falla pidiendo motivo, sin detener a los demás", falla(tt4.id)?.status === 400 && /motivo/i.test(falla(tt4.id).error), JSON.stringify(r.datos.fallidos));
    verificar("el TT que no existe se informa como 404", falla(999999)?.status === 404);
    verificar("un id repetido se procesa una sola vez", r.datos.asignados.filter((t) => t.id === tt5.id).length === 1);
    verificar("lo fallido no cambió", (await q("SELECT grupo FROM trabajos_terminales WHERE id = $1", [tt4.id]))[0].grupo === "5CM3");
    verificar("la bitácora marca que vino de un lote", (await bitacora("asignar_seguimiento_tt", tt5.id, maxBitacora))[0]?.detalle.lote === true);

    r = await lote(tEjecutivo, { tt_ids: [tt4.id, tt5.id], grupo: "7CM2", profesor_id: idHector, motivo: "Se unifican los grupos" });
    verificar("con motivo, el lote reasigna a los que ya tenían", r.datos.asignados.length === 2 && r.datos.fallidos.length === 0, JSON.stringify(r.datos.fallidos));
    r = await lote(tEjecutivo, { tt_ids: [tt4.id, tt5.id], grupo: "7CM2", profesor_id: idHector, motivo: "otra vez" });
    verificar("repetir el lote informa «sin cambios» por cada TT (409)", r.datos.asignados.length === 0 && r.datos.fallidos.length === 2 && r.datos.fallidos.every((f) => f.status === 409));
    r = await llamar("GET", "/trabajos-terminales/seguimiento/mios", tHector);
    verificar("el profesor ve todos los TT asignados a él, de cualquier grupo", r.datos.map((t) => t.id).sort().join() === [tt4.id, tt5.id, tt7.id].sort().join(), JSON.stringify(r.datos.map((t) => t.id)));
    // Se deja tt4 con Patricia para el resto de la suite.
    r = await asignar(tt4.id, tEjecutivo, { grupo: "5CM3", profesor_id: idPatricia, motivo: "Regresa a su profesor" });
    verificar("se restablece la asignación de tt4", r.status === 200);
  }

  if (SEC.includes("D")) {
    console.log("D. Avances (HU-M3-04)");
    const ruta = (id = tt4.id, extra = "") => `/trabajos-terminales/${id}/avances${extra}`;
    const nuevo = { fecha: sumar(hoy, -3), observaciones: "Se revisó el marco teórico y se definió el corpus." };
    r = await llamar("POST", ruta(), null, nuevo);
    verificar("sin sesión (401)", r.status === 401);
    for (const [rol, token] of [["catt_ejecutivo", tEjecutivo], ["catt_auxiliar", tAuxiliar], ["alumno", tDiego], ["admin_sistema", tAdmin]]) {
      r = await llamar("POST", ruta(), token, nuevo);
      verificar(`${rol} no registra avances (403)`, r.status === 403);
    }
    r = await llamar("POST", ruta(), tNorma, nuevo);
    verificar("un docente sin relación con el TT no ve que exista (404)", r.status === 404);
    r = await llamar("POST", ruta(), tSandra, nuevo);
    verificar("el presidente de la academia tampoco registra (404)", r.status === 404);
    r = await llamar("POST", ruta(), tRoberto, { ...nuevo, fecha: "2026-13-40" });
    verificar("fecha inválida (400)", r.status === 400);
    r = await llamar("POST", ruta(), tRoberto, { ...nuevo, fecha: sumar(hoy, 1) });
    verificar("fecha futura (400)", r.status === 400 && /futura/.test(r.datos.error));
    r = await llamar("POST", ruta(), tRoberto, { ...nuevo, observaciones: "   " });
    verificar("sin observaciones (400)", r.status === 400);
    r = await llamar("POST", ruta(), tRoberto, { ...nuevo, observaciones: "x".repeat(2001) });
    verificar("observaciones de más de 2000 caracteres (400)", r.status === 400);
    r = await llamar("POST", ruta(999999), tRoberto, nuevo);
    verificar("TT que no existe (404)", r.status === 404);

    r = await llamar("POST", ruta(), tRoberto, nuevo);
    verificar("el director registra una reunión (201)", r.status === 201 && r.datos.docente.rol === "director" && r.datos.editable === true, JSON.stringify(r.datos));
    const avanceRoberto = r.datos;
    r = await llamar("POST", ruta(), tPatricia, { fecha: sumar(hoy, -1), observaciones: "Avance del prototipo, falta la evaluación." });
    verificar("un sinodal registra una reunión (201)", r.status === 201 && r.datos.docente.rol === "sinodal");
    const avancePatricia = r.datos;
    r = await llamar("POST", ruta(), tPatricia, { fecha: hoy, observaciones: "Reunión de hoy." });
    verificar("se puede registrar una reunión de hoy (201)", r.status === 201);
    verificar("la bitácora registra cada reunión", (await bitacora("registrar_avance_tt", tt4.id, maxBitacora)).length === 3);

    // Lectura.
    for (const [rol, token] of [["director", tRoberto], ["sinodal", tAdriana], ["alumno del equipo", tDiego], ["catt_ejecutivo", tEjecutivo], ["catt_consulta", tConsulta], ["profesor de seguimiento", tPatricia]]) {
      r = await llamar("GET", ruta(), token);
      verificar(`${rol} ve el historial`, r.status === 200 && r.datos.length === 3, JSON.stringify(r.datos).slice(0, 200));
    }
    r = await llamar("GET", ruta(), tDiego);
    verificar("el historial va de la más reciente a la más antigua", r.datos[0].fecha === hoy && r.datos[2].fecha === nuevo.fecha);
    verificar("el equipo ve las observaciones y quién las escribió", r.datos[2].observaciones === nuevo.observaciones && /Roberto/.test(r.datos[2].docente.nombre));
    verificar("el alumno no puede editar ninguna", r.datos.every((a) => a.editable === false));
    r = await llamar("GET", ruta(), tPatricia);
    verificar("cada docente solo ve como editables las suyas", r.datos.filter((a) => a.editable).length === 2);
    r = await llamar("GET", ruta(), tNorma);
    verificar("un docente sin relación no ve el historial (404)", r.status === 404);
    r = await llamar("GET", ruta(), tSandra);
    verificar("el presidente de academia no ve los avances (404)", r.status === 404);
    r = await llamar("GET", ruta(), tEmmanuel);
    verificar("un alumno de otro equipo no ve el historial (404)", r.status === 404);
    r = await llamar("GET", ruta(), null);
    verificar("sin sesión (401)", r.status === 401);
    verificar("la ficha cuenta los avances", (await ficha(tt4.id)).avances_total === 3);

    // Edición.
    const edicion = { fecha: sumar(hoy, -4), observaciones: "Se corrigió la fecha y se amplió la nota." };
    r = await llamar("PUT", ruta(tt4.id, `/${avanceRoberto.id}`), tPatricia, edicion);
    verificar("nadie edita la reunión de otro docente (403)", r.status === 403, JSON.stringify(r.datos));
    r = await llamar("PUT", ruta(tt4.id, `/${avanceRoberto.id}`), tAdriana, edicion);
    verificar("ni otro sinodal (403)", r.status === 403);
    r = await llamar("PUT", ruta(tt4.id, `/${avanceRoberto.id}`), tNorma, edicion);
    verificar("un docente sin relación (404)", r.status === 404);
    r = await llamar("PUT", ruta(tt4.id, `/${avanceRoberto.id}`), tDiego, edicion);
    verificar("un alumno no edita (403)", r.status === 403);
    r = await llamar("PUT", ruta(tt4.id, `/${avanceRoberto.id}`), tRoberto, { ...edicion, fecha: sumar(hoy, 2) });
    verificar("la edición también valida (400)", r.status === 400);
    r = await llamar("PUT", ruta(tt4.id, "/999999"), tRoberto, edicion);
    verificar("una reunión que no existe (404)", r.status === 404);
    r = await llamar("PUT", ruta(tt5.id, `/${avanceRoberto.id}`), tRoberto, edicion);
    verificar("la reunión no se edita desde otro TT (404)", r.status === 404);
    r = await llamar("PUT", ruta(tt4.id, `/${avanceRoberto.id}`), tRoberto, edicion);
    verificar("el autor edita su reunión (200)", r.status === 200 && r.datos.fecha === edicion.fecha && r.datos.observaciones === edicion.observaciones && r.datos.editado_en, JSON.stringify(r.datos));
    verificar("la bitácora registra la edición con la fecha anterior", (await bitacora("editar_avance_tt", tt4.id, maxBitacora))[0]?.detalle.fecha_anterior === nuevo.fecha);
    verificar("la reunión de otro docente quedó intacta", (await q("SELECT observaciones FROM trabajos_terminales_avances WHERE id = $1", [avancePatricia.id]))[0].observaciones === "Avance del prototipo, falta la evaluación.");

    // No bloquean nada.
    verificar("los avances no cambian el estado del TT", (await q("SELECT estado FROM trabajos_terminales WHERE id = $1", [tt4.id]))[0].estado === "inscrito");
    r = await llamar("POST", ruta(tt7.id), tHector, nuevo);
    verificar("un TT sin ningún avance no bloquea su entrega ni su estado (sinodal registra el primero, 201)", r.status === 201);
    await ponerEstado(tt7.id, "baja");
    r = await llamar("POST", ruta(tt7.id), tHector, nuevo);
    verificar("un TT en baja no admite avances nuevos (409)", r.status === 409);
    r = await llamar("GET", ruta(tt7.id), tHector);
    verificar("pero su historial se sigue viendo", r.status === 200 && r.datos.length === 1);
    r = await llamar("PUT", ruta(tt7.id, `/${r.datos[0].id}`), tHector, edicion);
    verificar("y no se edita (409)", r.status === 409);
    await ponerEstado(tt7.id, "inscrito");
  }

  if (SEC.includes("E")) {
    console.log("E. Calificación de seguimiento y asistencia (HU-M3-05)");
    const ruta = (id = tt4.id) => `/trabajos-terminales/${id}/calificaciones-seguimiento`;
    const guardar = (token, filas, id = tt4.id) => llamar("PUT", ruta(id), token, { calificaciones: filas });

    r = await llamar("GET", ruta(), tPatricia);
    verificar("el profesor ve a los tres alumnos del equipo, aún sin captura", r.status === 200 && r.datos.alumnos.length === 3 && r.datos.alumnos.every((a) => a.calificacion === null && a.asistencia === null) && r.datos.captura_abierta === true, JSON.stringify(r.datos));
    verificar("trae el cierre del Calendario", r.datos.fecha_cierre === sumar(hoy, 10));
    r = await llamar("GET", ruta(), tEjecutivo);
    verificar("el personal de la CATT la ve", r.status === 200);
    r = await llamar("GET", ruta(), tConsulta);
    verificar("también catt_consulta, solo lectura", r.status === 200);
    for (const [rol, token] of [["alumno del equipo", tDiego], ["director del TT", tRoberto], ["sinodal que no da el seguimiento", tAdriana], ["docente sin relación", tNorma], ["presidente de academia", tSandra]]) {
      r = await llamar("GET", ruta(), token);
      verificar(`${rol} no ve las calificaciones (404)`, r.status === 404 || r.status === 403);
    }

    const ids = [idDiego, idLuis, idValeria];
    // Quién captura.
    for (const [rol, token] of [["catt_ejecutivo", tEjecutivo], ["catt_auxiliar", tAuxiliar], ["alumno", tDiego], ["admin_sistema", tAdmin]]) {
      r = await guardar(token, [{ alumno_id: idDiego, calificacion: 8 }]);
      verificar(`${rol} no captura (403)`, r.status === 403);
    }
    r = await guardar(tRoberto, [{ alumno_id: idDiego, calificacion: 8 }]);
    verificar("el director, si no es el profesor asignado, no captura (403)", r.status === 403, JSON.stringify(r.datos));
    r = await guardar(tAdriana, [{ alumno_id: idDiego, calificacion: 8 }]);
    verificar("un sinodal que no es el profesor no captura (403)", r.status === 403);
    r = await guardar(tPatricia, [{ alumno_id: idDiego, calificacion: 8 }], 999999);
    verificar("TT que no existe (404)", r.status === 404);
    r = await guardar(null, [{ alumno_id: idDiego, calificacion: 8 }]);
    verificar("sin sesión (401)", r.status === 401);

    // Validación: fuera de rango no se guarda, y nada se guarda a medias.
    const invalidos = [
      ["calificación mayor a 10", { alumno_id: idDiego, calificacion: 10.1 }],
      ["calificación negativa", { alumno_id: idDiego, calificacion: -1 }],
      ["calificación con dos decimales", { alumno_id: idDiego, calificacion: 8.55 }],
      ["calificación no numérica", { alumno_id: idDiego, calificacion: "ocho" }],
      ["calificación nula", { alumno_id: idDiego, calificacion: null }],
      ["asistencia mayor a 100", { alumno_id: idDiego, asistencia: 101 }],
      ["asistencia negativa", { alumno_id: idDiego, asistencia: -5 }],
      ["asistencia con decimales", { alumno_id: idDiego, asistencia: 90.5 }],
      ["fila sin calificación ni asistencia", { alumno_id: idDiego }],
      ["alumno que no es del equipo", { alumno_id: idMariaJose, calificacion: 8 }],
      ["sin alumno", { calificacion: 8 }],
    ];
    for (const [descripcion, fila] of invalidos) {
      r = await guardar(tPatricia, [fila]);
      verificar(`${descripcion} (400)`, r.status === 400, JSON.stringify(r.datos));
    }
    r = await guardar(tPatricia, []);
    verificar("lista vacía (400)", r.status === 400);
    r = await guardar(tPatricia, [{ alumno_id: idDiego, calificacion: 8 }, { alumno_id: idDiego, calificacion: 9 }]);
    verificar("un alumno repetido (400)", r.status === 400);
    r = await guardar(tPatricia, [{ alumno_id: idDiego, calificacion: 9 }, { alumno_id: idLuis, calificacion: 11 }]);
    verificar("una fila inválida rechaza todo el envío (400)", r.status === 400);
    verificar("y no se guardó ninguna fila", Number((await q("SELECT count(*) AS n FROM trabajos_terminales_seguimiento WHERE tt_id = $1", [tt4.id]))[0].n) === 0);

    // Captura válida.
    r = await guardar(tPatricia, [
      { alumno_id: idDiego, calificacion: 8.5, asistencia: 95 },
      { alumno_id: idLuis, calificacion: "9,5", asistencia: "100" },
      { alumno_id: idValeria, calificacion: 0, asistencia: 0 },
    ]);
    verificar("el profesor captura a todo el equipo (200)", r.status === 200, JSON.stringify(r.datos));
    const por = (id) => r.datos.alumnos.find((a) => a.alumno_id === id);
    verificar("guarda 8,5 y 95", por(idDiego).calificacion === 8.5 && por(idDiego).asistencia === 95);
    verificar("acepta coma decimal y números como texto", por(idLuis).calificacion === 9.5 && por(idLuis).asistencia === 100);
    verificar("acepta los extremos 0,0 y 0", por(idValeria).calificacion === 0 && por(idValeria).asistencia === 0);
    let b = await bitacora("capturar_seguimiento_tt", tt4.id, maxBitacora);
    verificar("la bitácora guarda cada cambio con el valor anterior", b.length === 1 && b[0].detalle.cambios.length === 3 && b[0].detalle.cambios[0].calificacion_anterior === null);
    r = await guardar(tPatricia, [{ alumno_id: idDiego, calificacion: 10, asistencia: 95 }, { alumno_id: idLuis, calificacion: 9.5, asistencia: 100 }]);
    verificar("edita antes del cierre; el máximo 10,0 se acepta", r.status === 200 && r.datos.alumnos.find((a) => a.alumno_id === idDiego).calificacion === 10);
    b = await bitacora("capturar_seguimiento_tt", tt4.id, maxBitacora);
    verificar("solo se registra lo que cambió (la fila sin cambios no entra)", b.length === 2 && b[1].detalle.cambios.length === 1 && b[1].detalle.cambios[0].calificacion_anterior === 8.5);
    r = await guardar(tPatricia, [{ alumno_id: idDiego, asistencia: 80 }]);
    verificar("mandar solo la asistencia no borra la calificación", r.datos.alumnos.find((a) => a.alumno_id === idDiego).calificacion === 10 && r.datos.alumnos.find((a) => a.alumno_id === idDiego).asistencia === 80);
    r = await guardar(tPatricia, [{ alumno_id: idDiego, asistencia: 80 }]);
    verificar("repetir lo mismo no genera bitácora", (await bitacora("capturar_seguimiento_tt", tt4.id, maxBitacora)).length === 3);
    r = await llamar("GET", ruta(), tPatricia);
    verificar("la lectura devuelve lo guardado", r.datos.alumnos.find((a) => a.alumno_id === idLuis).calificacion === 9.5);
    verificar("no se calcula ninguna calificación semestral", r.datos.promedio === undefined && r.datos.semestral === undefined && r.datos.alumnos.every((a) => a.semestral === undefined));

    // Un cambio de profesor deja la captura al nuevo profesor.
    r = await asignar(tt4.id, tEjecutivo, { grupo: "5CM3", profesor_id: idRoberto, motivo: "Cambia de profesor" });
    r = await guardar(tPatricia, [{ alumno_id: idDiego, calificacion: 7 }]);
    verificar("tras reasignar, el profesor anterior ya no captura (403)", r.status === 403);
    r = await guardar(tRoberto, [{ alumno_id: idDiego, calificacion: 7 }]);
    verificar("el nuevo profesor sí (200), aunque el director sea él", r.status === 200 && r.datos.alumnos.find((a) => a.alumno_id === idDiego).calificacion === 7);
    r = await asignar(tt4.id, tEjecutivo, { grupo: "5CM3", profesor_id: idPatricia, motivo: "Regresa" });
  }

  if (SEC.includes("F")) {
    console.log("F. Cierre de la captura");
    const guardar = (token, filas, id) => llamar("PUT", `/trabajos-terminales/${id}/calificaciones-seguimiento`, token, { calificaciones: filas });
    r = await llamar("GET", `/trabajos-terminales/${tt5.id}/calificaciones-seguimiento`, tHector);
    verificar("el profesor de tt5 la ve abierta mientras el cierre es futuro", r.status === 200 && r.datos.captura_abierta === true);
    r = await guardar(tHector, [{ alumno_id: idMariaJose, calificacion: 9, asistencia: 100 }], tt5.id);
    verificar("captura el último día en que el cierre aún no pasa (200)", r.status === 200);

    await q("UPDATE calendario_actividades SET fin = $2 WHERE periodo = $1 AND etapa = 'calificaciones_seguimiento'", [CERRADO, hoy]);
    r = await guardar(tHector, [{ alumno_id: idMariaJose, calificacion: 9.5 }], tt5.id);
    verificar("el día del cierre todavía se captura (el último día cuenta, 200)", r.status === 200);

    await q("UPDATE calendario_actividades SET fin = $2 WHERE periodo = $1 AND etapa = 'calificaciones_seguimiento'", [CERRADO, sumar(hoy, -1)]);
    r = await guardar(tHector, [{ alumno_id: idMariaJose, calificacion: 10 }], tt5.id);
    verificar("pasado el cierre no se captura ni se edita (409)", r.status === 409 && /cerró/.test(r.datos.error), JSON.stringify(r.datos));
    r = await llamar("GET", `/trabajos-terminales/${tt5.id}/calificaciones-seguimiento`, tHector);
    verificar("la lectura dice que la captura está cerrada y conserva lo capturado", r.datos.captura_abierta === false && r.datos.alumnos[0].calificacion === 9.5);
    verificar("la ficha del TT también lo dice", (await ficha(tt5.id)).seguimiento.captura_abierta === false);
    r = await llamar("GET", "/trabajos-terminales/seguimiento/mios", tHector);
    verificar("el TT cerrado sigue en la lista del profesor, marcado como cerrado", r.datos.find((t) => t.id === tt5.id)?.seguimiento.captura_abierta === false);

    // Sin calendario publicado no se bloquea.
    r = await asignar(tt7.id, tEjecutivo, { grupo: "8CM1", profesor_id: idFrancisco, motivo: "prueba" });
    verificar("asignación de tt7 (sin cierre publicado)", r.status === 201 || r.status === 200);
    r = await guardar(tFrancisco, [{ alumno_id: await idDe("emmanuel.barrera@alumno.ipn.mx"), calificacion: 8, asistencia: 90 }], tt7.id);
    verificar("sin fecha de cierre publicada se puede capturar (200)", r.status === 200, JSON.stringify(r.datos));
    // Cierre fuera de ventana del TT y estados.
    for (const estado of ["baja", "reprobado_incumplimiento"]) {
      await ponerEstado(tt7.id, estado);
      r = await guardar(tFrancisco, [{ alumno_id: await idDe("emmanuel.barrera@alumno.ipn.mx"), calificacion: 7 }], tt7.id);
      verificar(`un TT en ${estado} no admite captura (409)`, r.status === 409);
    }
    await ponerEstado(tt7.id, "inscrito");
    // Una nota de calendario despublicada (otro periodo) no afecta.
    r = await llamar("GET", `/trabajos-terminales/${tt7.id}/calificaciones-seguimiento`, tFrancisco);
    verificar("sin calendario, fecha_cierre es null", r.datos.fecha_cierre === null && r.datos.captura_abierta === true);
  }

  if (SEC.includes("G")) {
    console.log("G. Consulta de los TT en curso para docentes (HU-M3-11)");
    const consulta = (token) => llamar("GET", "/trabajos-terminales/consulta", token);
    r = await consulta(null);
    verificar("sin sesión (401)", r.status === 401);
    for (const [rol, token] of [["catt_ejecutivo", tEjecutivo], ["catt_consulta", tConsulta], ["alumno", tDiego], ["admin_sistema", tAdmin]]) {
      r = await consulta(token);
      verificar(`${rol} no usa la consulta docente (403)`, r.status === 403);
    }
    r = await consulta(tRoberto);
    verificar("el director ve el TT que dirige", r.status === 200 && r.datos.length === 1 && r.datos[0].id === tt4.id && r.datos[0].roles.join() === "director", JSON.stringify(r.datos.map((t) => [t.id, t.roles])));
    const fila = r.datos[0];
    verificar("trae etapa, estado, periodo y título", fila.etapa === "TT-I" && fila.estado === "inscrito" && fila.periodo === ABIERTO && fila.titulo);
    verificar("trae equipo, directores y sinodales", fila.integrantes.length === 3 && fila.directores.length === 1 && fila.sinodales.length === 3);
    verificar("trae grupo y profesor de seguimiento", fila.grupo === "5CM3" && fila.profesor_seguimiento.id === idPatricia);
    verificar("fecha_presentacion existe y es null (aún no hay programación)", "fecha_presentacion" in fila && fila.fecha_presentacion === null);
    verificar("no trae documentos ni motivos internos", fila.entrega === undefined && fila.baja === undefined && fila.incumplimiento === undefined);
    r = await consulta(tPatricia);
    verificar("un docente que es sinodal de un TT y director de otro ve los dos, cada uno con su papel",
      r.datos.length === 2 && r.datos.find((t) => t.id === tt4.id)?.roles.join() === "sinodal" && r.datos.find((t) => t.id === tt5.id)?.roles.join() === "director",
      JSON.stringify(r.datos.map((t) => [t.id, t.roles])));
    r = await consulta(tAdriana);
    verificar("un sinodal ve el TT de su protocolo y solo ese", r.datos.length === 1 && r.datos[0].id === tt4.id && r.datos[0].roles.join() === "sinodal");
    r = await consulta(tHector);
    verificar("un sinodal de varios TT los ve todos", r.datos.map((t) => t.id).sort().join() === [tt5.id, tt7.id].sort().join(), JSON.stringify(r.datos.map((t) => t.id)));
    r = await consulta(tNorma);
    verificar("un docente sin relación no ve nada", r.status === 200 && r.datos.length === 0);
    r = await consulta(tFrancisco);
    verificar("el director de otro TT solo ve el suyo", r.datos.length === 1 && r.datos[0].id === tt7.id);

    // Presidente de academia: los protocolos turnados a su academia.
    r = await consulta(tSandra);
    verificar("el presidente de la academia 2 ve el TT de su academia", r.datos.length === 1 && r.datos[0].id === tt4.id && r.datos[0].roles.join() === "presidente_academia", JSON.stringify(r.datos.map((t) => [t.id, t.roles])));
    r = await consulta(tBcruz);
    verificar("el presidente de la academia 8 ve los de la suya", r.datos.map((t) => t.id).sort().join() === [tt5.id, tt7.id].sort().join(), JSON.stringify(r.datos.map((t) => t.id)));
    r = await consulta(tSandra);
    verificar("no ve los de otra academia", !r.datos.some((t) => t.id === tt5.id));
    await q("UPDATE protocolos SET academia_id = 2 WHERE id = $1", [P7]);
    r = await consulta(tBcruz);
    verificar("un protocolo turnado a otra academia deja de verlo el presidente de la primera", !r.datos.some((t) => t.id === tt7.id));
    r = await consulta(tSandra);
    verificar("y lo ve el de la nueva academia", r.datos.some((t) => t.id === tt7.id));
    await q("UPDATE protocolos SET academia_id = 8 WHERE id = $1", [P7]);
    // Quien es sinodal y presidente suma los dos papeles.
    await q("UPDATE protocolos SET academia_id = 8 WHERE id = $1", [P5]);
    await q("INSERT INTO protocolo_sinodales (protocolo_id, docente_id) VALUES ($1, $2) ON CONFLICT DO NOTHING", [P5, await idDe("bcruzt@ipn.mx")]);
    r = await consulta(tBcruz);
    verificar("sinodal y presidente a la vez: aparece una sola vez con los dos papeles", r.datos.filter((t) => t.id === tt5.id).length === 1 && r.datos.find((t) => t.id === tt5.id).roles.join() === "sinodal,presidente_academia");
    await q("DELETE FROM protocolo_sinodales WHERE protocolo_id = $1 AND docente_id = $2", [P5, await idDe("bcruzt@ipn.mx")]);

    // Qué se oculta.
    await ponerEstado(tt7.id, "baja");
    r = await consulta(tFrancisco);
    verificar("un TT en baja ya no está en curso y no aparece", r.datos.length === 0);
    await ponerEstado(tt7.id, "reprobado_incumplimiento");
    r = await consulta(tFrancisco);
    verificar("tampoco uno reprobado por incumplimiento", r.datos.length === 0);
    await ponerEstado(tt7.id, "listo_para_presentar");
    r = await consulta(tFrancisco);
    verificar("uno listo para presentar sí", r.datos.length === 1 && r.datos[0].estado === "listo_para_presentar");
    await ponerEstado(tt7.id, "inscrito");
    // Solo lectura: no hay rutas de escritura en la consulta.
    r = await llamar("POST", "/trabajos-terminales/consulta", tRoberto, {});
    verificar("la consulta es de solo lectura: no acepta POST", r.status === 404 || r.status === 403 || r.status === 405);
    r = await llamar("GET", "/trabajos-terminales/consulta", tRoberto);
    verificar("el director de P4 sigue viendo solo su TT tras los cambios", r.datos.length === 1);
    // P8 (baja) no genera TT: nunca está en la consulta.
    verificar("el TT de un protocolo sin TT no aparece (P8)", !(await consulta(tRoberto)).datos.some((t) => t.protocolo_id === P8));
  }
} finally {
  // Deshace todo lo que creó la suite: filas, bitácora, calendario y estados.
  await q("DELETE FROM trabajos_terminales WHERE id > $1", [maxTT]).catch(() => {});
  await q("DELETE FROM bitacora WHERE id > $1 AND (entidad IN ('trabajos_terminales', 'calendario_actividades', 'calendario_periodo'))", [maxBitacora]).catch(() => {});
  await q("DELETE FROM calendario_periodo WHERE periodo = ANY($1) AND NOT (periodo = ANY($2))", [[ABIERTO, CERRADO, SIN_FECHA], periodosCalendario]).catch(() => {});
  await q("UPDATE usuarios SET estado = 'activa' WHERE id = $1", [idGabriela]).catch(() => {});
  await q("DELETE FROM protocolo_sinodales WHERE protocolo_id = $1 AND docente_id = (SELECT id FROM usuarios WHERE correo = 'bcruzt@ipn.mx')", [P5]).catch(() => {});
  for (const id of protocolosTocados) {
    await q("UPDATE protocolos SET estado = $2, academia_id = $3 WHERE id = $1", [id, inicial[id].estado, inicial[id].academia_id]).catch(() => {});
  }
  await pool.end();
}
console.log(`\n${ok} verificaciones correctas, ${fallos} fallas`);
process.exit(fallos ? 1 : 0);
