import pg from "pg";

// Módulo 3: alta del TT inscrito y consulta (HU-M3-01 y HU-M3-02). Corre
// contra la base de pruebas recién sembrada (ver docs/pruebas.md); modifica
// los datos.
//   A. permisos          B. validaciones           C. protocolo no aprobado
//   D. alta feliz y bitácora    E. duplicados      F. periodo y equipo
//   G. mi TT (alumno)    H. listado de la CATT     I. altas simultáneas

const SEC = process.env.SECCIONES || "ABCDEFGHI";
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
  return { status: r.status, datos: await r.json() };
}
const idPorTitulo = async (titulo) => (await q("SELECT id FROM protocolos WHERE titulo = $1", [titulo]))[0].id;
const idDe = async (correo) => (await q("SELECT id FROM usuarios WHERE correo = $1", [correo]))[0].id;
const filasTT = async (protocoloId) => Number((await q("SELECT count(*) AS n FROM trabajos_terminales WHERE protocolo_id = $1", [protocoloId]))[0].n);
const totalTT = async () => Number((await q("SELECT count(*) AS n FROM trabajos_terminales"))[0].n);

const tEjecutivo = await login("karla.islas@ipn.mx", "PersonalDemo1");
const tAuxiliar = await login("martin.rangel@ipn.mx", "PersonalDemo1");
const tConsulta = await login("rosamaria.beltran@ipn.mx", "PersonalDemo1");
const tAdmin = await login("admin.escatt@ipn.mx", "AdminDemo1");
const tDocente = await login("roberto.mendoza@ipn.mx", "DocenteDemo1");
const tMariaJose = await login("mariajose.cornejo@alumno.ipn.mx", "AlumnoDemo1");
const tDiego = await login("diego.torres@alumno.ipn.mx", "AlumnoDemo1");
const tLuis = await login("luisfernando.aguilar@alumno.ipn.mx", "AlumnoDemo1");
const tSeb = await login("sebastian.dominguez@alumno.ipn.mx", "AlumnoDemo1");

const P_APROBADO = await idPorTitulo("Análisis de series de tiempo para consumo energético"); // aprobado, equipo de 1
const P_REGISTRADO = await idPorTitulo("Plataforma web para el seguimiento de trabajos terminales");
const P_EVALUACION_EQUIPO = await idPorTitulo("Clasificación de imágenes médicas con redes convolucionales"); // equipo de 3
const P_NO_APROBADO = await idPorTitulo("Sistema distribuido de monitoreo de sensores");
const P_BAJA = await idPorTitulo("Asistente conversacional para trámites escolares");
const P_RONDA_2 = await idPorTitulo("Recomendador de rutas de transporte público");

if (SEC.includes("A")) {
  console.log("A. permisos");
  const cuerpo = { protocolo_id: P_APROBADO };
  let r = await llamar("POST", "/trabajos-terminales", null, cuerpo);
  verificar("alta sin sesión (401)", r.status === 401);
  for (const [rol, token] of [["alumno", tMariaJose], ["docente", tDocente], ["catt_consulta", tConsulta], ["admin_sistema", tAdmin]]) {
    r = await llamar("POST", "/trabajos-terminales", token, cuerpo);
    verificar(`alta con rol ${rol} (403)`, r.status === 403, JSON.stringify(r.datos));
  }
  verificar("ninguna alta rechazada por rol deja filas", (await totalTT()) === 0);
  r = await llamar("GET", "/trabajos-terminales", null);
  verificar("listado sin sesión (401)", r.status === 401);
  r = await llamar("GET", "/trabajos-terminales/mio", null);
  verificar("mi TT sin sesión (401)", r.status === 401);
}

if (SEC.includes("B")) {
  console.log("B. validaciones");
  let r = await llamar("POST", "/trabajos-terminales", tEjecutivo, {});
  verificar("sin protocolo_id (400)", r.status === 400, JSON.stringify(r.datos));
  r = await llamar("POST", "/trabajos-terminales", tEjecutivo, { protocolo_id: "abc" });
  verificar("protocolo_id no numérico (400)", r.status === 400);
  r = await llamar("POST", "/trabajos-terminales", tEjecutivo, { protocolo_id: -3 });
  verificar("protocolo_id negativo (400)", r.status === 400);
  r = await llamar("POST", "/trabajos-terminales", tEjecutivo, { protocolo_id: P_APROBADO, etapa: "TT-III" });
  verificar("etapa fuera del catálogo (400)", r.status === 400, JSON.stringify(r.datos));
  r = await llamar("POST", "/trabajos-terminales", tEjecutivo, { protocolo_id: P_APROBADO, periodo: "2026-3" });
  verificar("periodo con semestre 3 (400)", r.status === 400, JSON.stringify(r.datos));
  r = await llamar("POST", "/trabajos-terminales", tEjecutivo, { protocolo_id: P_APROBADO, periodo: 20262 });
  verificar("periodo que no es texto (400)", r.status === 400);
  r = await llamar("POST", "/trabajos-terminales", tEjecutivo, { protocolo_id: 999999 });
  verificar("protocolo inexistente (404)", r.status === 404, JSON.stringify(r.datos));
  verificar("las validaciones no crean filas", (await totalTT()) === 0);
  r = await llamar("GET", "/trabajos-terminales?etapa=TT-III", tEjecutivo);
  verificar("listado con etapa inválida (400)", r.status === 400);
}

if (SEC.includes("C")) {
  console.log("C. protocolo no aprobado");
  for (const [nombre, id] of [["registrado", P_REGISTRADO], ["en evaluación", P_EVALUACION_EQUIPO], ["no aprobado", P_NO_APROBADO], ["baja", P_BAJA], ["ronda 2 en evaluación", P_RONDA_2]]) {
    const r = await llamar("POST", "/trabajos-terminales", tEjecutivo, { protocolo_id: id });
    verificar(`protocolo ${nombre} (409)`, r.status === 409 && /aprobado/.test(r.datos.error ?? ""), JSON.stringify(r.datos));
    verificar(`protocolo ${nombre} no deja TT`, (await filasTT(id)) === 0);
  }
}

let ttId;
if (SEC.includes("D")) {
  console.log("D. alta feliz y bitácora");
  const protocolo = (await q("SELECT periodo FROM protocolos WHERE id = $1", [P_APROBADO]))[0];
  const r = await llamar("POST", "/trabajos-terminales", tAuxiliar, { protocolo_id: P_APROBADO });
  verificar("alta del auxiliar (201)", r.status === 201, JSON.stringify(r.datos));
  const tt = r.datos;
  ttId = tt.id;
  verificar("etapa TT-I por defecto", tt.etapa === "TT-I", tt.etapa);
  verificar("estado inscrito", tt.estado === "inscrito", tt.estado);
  verificar("periodo igual al del protocolo, literal", tt.periodo === protocolo.periodo, tt.periodo);
  verificar("trae el protocolo de origen y su título", tt.protocolo_id === P_APROBADO && tt.titulo === "Análisis de series de tiempo para consumo energético");
  verificar("hereda al equipo, con el responsable primero", tt.integrantes.length === 1 && tt.integrantes[0].es_responsable === true && tt.integrantes[0].boleta);
  verificar("hereda al director", tt.directores.length === 1 && tt.directores[0].nombre);
  verificar("hereda a los tres sinodales", tt.sinodales.length === 3 && tt.sinodales.every((s) => s.id && s.nombre));
  verificar("trae la fecha de alta", Boolean(tt.alta_en) && !Number.isNaN(Date.parse(tt.alta_en)));
  const fila = (await q("SELECT etapa, periodo, estado, alta_por FROM trabajos_terminales WHERE id = $1", [ttId]))[0];
  verificar("fila guardada con quién dio el alta", fila?.estado === "inscrito" && fila.alta_por === (await idDe("martin.rangel@ipn.mx")), JSON.stringify(fila));
  const bit = await q("SELECT usuario_id, entidad, detalle FROM bitacora WHERE accion = 'alta_trabajo_terminal' AND entidad_id = $1", [ttId]);
  const detalle = typeof bit[0]?.detalle === "string" ? JSON.parse(bit[0].detalle) : bit[0]?.detalle;
  verificar("el alta queda en bitácora con quién, protocolo, etapa y periodo",
    bit.length === 1 && bit[0].entidad === "trabajos_terminales" && bit[0].usuario_id === (await idDe("martin.rangel@ipn.mx")) &&
      detalle?.protocolo_id === P_APROBADO && detalle?.etapa === "TT-I" && detalle?.periodo === protocolo.periodo, JSON.stringify(bit));
  const protocoloDespues = (await q("SELECT estado, ronda FROM protocolos WHERE id = $1", [P_APROBADO]))[0];
  verificar("el protocolo no cambia", protocoloDespues.estado === "aprobado" && protocoloDespues.ronda === 1);
}

if (SEC.includes("E")) {
  console.log("E. duplicados");
  const antes = await totalTT();
  let r = await llamar("POST", "/trabajos-terminales", tEjecutivo, { protocolo_id: P_APROBADO });
  verificar("segundo alta del mismo equipo (409)", r.status === 409 && /activo/.test(r.datos.error ?? ""), JSON.stringify(r.datos));
  r = await llamar("POST", "/trabajos-terminales", tEjecutivo, { protocolo_id: P_APROBADO, etapa: "TT-II" });
  verificar("otra etapa mientras el equipo tiene un TT activo (409)", r.status === 409, JSON.stringify(r.datos));
  r = await llamar("POST", "/trabajos-terminales", tAuxiliar, { protocolo_id: P_APROBADO, etapa: "TTR" });
  verificar("TTR mientras el equipo tiene un TT activo (409)", r.status === 409);
  verificar("los duplicados no crean filas", (await totalTT()) === antes);
}

if (SEC.includes("F")) {
  console.log("F. periodo y equipo");
  // El protocolo del equipo de 3 pasa a aprobado para probar el alta de un equipo.
  await q("UPDATE protocolos SET estado = 'aprobado' WHERE id = $1", [P_EVALUACION_EQUIPO]);
  let r = await llamar("POST", "/trabajos-terminales", tEjecutivo, { protocolo_id: P_EVALUACION_EQUIPO, periodo: "27-1" });
  verificar("alta con periodo indicado (201)", r.status === 201, JSON.stringify(r.datos));
  verificar("el periodo se guarda literal, sin normalizar", r.datos.periodo === "27-1", r.datos.periodo);
  verificar("hereda a los tres integrantes, el responsable primero",
    r.datos.integrantes?.length === 3 && r.datos.integrantes[0].es_responsable === true && r.datos.integrantes.filter((i) => i.es_responsable).length === 1);
  const ttEquipo = r.datos.id;

  // Un integrante de un equipo con TT activo no puede ser dado de alta en otro protocolo.
  await q("UPDATE protocolos SET estado = 'aprobado' WHERE id = $1", [P_RONDA_2]);
  const compa = await idDe("luisfernando.aguilar@alumno.ipn.mx");
  await q("INSERT INTO protocolo_integrantes (protocolo_id, alumno_id) VALUES ($1, $2)", [P_RONDA_2, compa]);
  r = await llamar("POST", "/trabajos-terminales", tEjecutivo, { protocolo_id: P_RONDA_2 });
  verificar("un integrante con TT activo en otro protocolo bloquea el alta (409)", r.status === 409 && /activo/.test(r.datos.error ?? ""), JSON.stringify(r.datos));
  await q("DELETE FROM protocolo_integrantes WHERE protocolo_id = $1 AND alumno_id = $2", [P_RONDA_2, compa]);
  r = await llamar("POST", "/trabajos-terminales", tEjecutivo, { protocolo_id: P_RONDA_2, periodo: "2027/1" });
  verificar("sin el integrante compartido el alta procede (201)", r.status === 201 && r.datos.periodo === "2027/1", JSON.stringify(r.datos));
  verificar("el equipo distinto no depende del anterior", r.datos.id !== ttEquipo);
}

if (SEC.includes("G")) {
  console.log("G. mi TT (alumno)");
  let r = await llamar("GET", "/trabajos-terminales/mio", tMariaJose);
  verificar("el responsable ve su TT", r.status === 200 && r.datos.length === 1 && r.datos[0].protocolo_id === P_APROBADO, JSON.stringify(r.datos));
  verificar("mi TT trae etapa, estado, equipo y directores", r.datos[0]?.etapa === "TT-I" && r.datos[0].estado === "inscrito" && r.datos[0].integrantes.length === 1 && r.datos[0].directores.length === 1);
  r = await llamar("GET", "/trabajos-terminales/mio", tLuis);
  verificar("un compañero del equipo ve el TT del equipo", r.status === 200 && r.datos.length === 1 && r.datos[0].protocolo_id === P_EVALUACION_EQUIPO && r.datos[0].integrantes.length === 3, JSON.stringify(r.datos));
  r = await llamar("GET", "/trabajos-terminales/mio", tDiego);
  verificar("el responsable del equipo ve el mismo TT", r.status === 200 && r.datos.length === 1 && r.datos[0].protocolo_id === P_EVALUACION_EQUIPO);
  r = await llamar("GET", `/trabajos-terminales/mio?alumno_id=${await idDe("mariajose.cornejo@alumno.ipn.mx")}`, tSeb);
  verificar("un alumno sin TT recibe lista vacía y no puede pedir el de otro", r.status === 200 && Array.isArray(r.datos) && r.datos.length === 0, JSON.stringify(r.datos));
  for (const [rol, token] of [["docente", tDocente], ["catt_ejecutivo", tEjecutivo], ["catt_consulta", tConsulta], ["admin_sistema", tAdmin]]) {
    r = await llamar("GET", "/trabajos-terminales/mio", token);
    verificar(`mi TT con rol ${rol} (403)`, r.status === 403);
  }
}

if (SEC.includes("H")) {
  console.log("H. listado de la CATT");
  const total = await totalTT();
  for (const [rol, token] of [["catt_ejecutivo", tEjecutivo], ["catt_auxiliar", tAuxiliar], ["catt_consulta", tConsulta]]) {
    const r = await llamar("GET", "/trabajos-terminales", token);
    verificar(`listado con rol ${rol}`, r.status === 200 && r.datos.length === total && total === 3, JSON.stringify(r.datos.map?.((t) => t.id)));
  }
  let r = await llamar("GET", "/trabajos-terminales", tEjecutivo);
  verificar("el más reciente primero", r.datos[0].alta_en >= r.datos[2].alta_en && r.datos[0].id > r.datos[2].id);
  const periodoDelAprobado = (await q("SELECT periodo FROM protocolos WHERE id = $1", [P_APROBADO]))[0].periodo;
  r = await llamar("GET", `/trabajos-terminales?periodo=${encodeURIComponent(periodoDelAprobado)}`, tConsulta);
  verificar("filtro por periodo", r.status === 200 && r.datos.length === 1 && r.datos[0].protocolo_id === P_APROBADO, JSON.stringify(r.datos.map?.((t) => t.periodo)));
  r = await llamar("GET", "/trabajos-terminales?periodo=27-1", tConsulta);
  verificar("el periodo se compara literal", r.status === 200 && r.datos.length === 1 && r.datos[0].periodo === "27-1");
  r = await llamar("GET", "/trabajos-terminales?etapa=TT-I", tConsulta);
  verificar("filtro por etapa", r.status === 200 && r.datos.length === 3 && r.datos.every((t) => t.etapa === "TT-I"));
  r = await llamar("GET", "/trabajos-terminales?etapa=TTR", tConsulta);
  verificar("filtro por etapa sin resultados", r.status === 200 && r.datos.length === 0);
  r = await llamar("GET", `/trabajos-terminales?periodo=2027/1&etapa=TT-I`, tConsulta);
  verificar("filtros combinados", r.status === 200 && r.datos.length === 1 && r.datos[0].periodo === "2027/1");
  for (const [rol, token] of [["alumno", tMariaJose], ["docente", tDocente], ["admin_sistema", tAdmin]]) {
    r = await llamar("GET", "/trabajos-terminales", token);
    verificar(`listado con rol ${rol} (403)`, r.status === 403);
  }
}

if (SEC.includes("I")) {
  console.log("I. altas simultáneas");
  // El protocolo de equipo de 1 que quedó sin TT: P_RONDA_2 ya tiene; se usa uno nuevo.
  await q("UPDATE protocolos SET estado = 'aprobado' WHERE id = $1", [P_NO_APROBADO]);
  const antes = await totalTT();
  const respuestas = await Promise.all([
    llamar("POST", "/trabajos-terminales", tEjecutivo, { protocolo_id: P_NO_APROBADO, etapa: "TT-I" }),
    llamar("POST", "/trabajos-terminales", tAuxiliar, { protocolo_id: P_NO_APROBADO, etapa: "TTR" }),
    llamar("POST", "/trabajos-terminales", tEjecutivo, { protocolo_id: P_NO_APROBADO, etapa: "TT-I" }),
  ]);
  const estados = respuestas.map((r) => r.status).sort();
  verificar("de tres altas simultáneas solo una procede", JSON.stringify(estados) === JSON.stringify([201, 409, 409]), JSON.stringify(estados));
  verificar("queda una sola fila nueva", (await totalTT()) === antes + 1);
  const bit = await q("SELECT count(*)::int AS n FROM bitacora WHERE accion = 'alta_trabajo_terminal'");
  verificar("la bitácora tiene una entrada por alta exitosa", bit[0].n === 4, String(bit[0].n));
  void tSeb;
}

await pool.end();
console.log(`\n${ok} verificaciones correctas, ${fallos} fallas`);
process.exit(fallos ? 1 : 0);
