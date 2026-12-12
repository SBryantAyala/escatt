import pg from "pg";

// Módulo 3, parte 3: baja de TT, aprobados sin TT y alta por lote (HU-M3-12 y
// ajuste de HU-M3-01). Corre contra la base de pruebas recién sembrada (ver
// docs/pruebas.md); modifica los datos. Es independiente de
// trabajos-terminales.mjs: no la corras sobre una base en la que ya corrió.
//   A. permisos     B. aprobados sin TT    C. baja     D. alta tras la baja
//   E. alta por lote    F. validaciones del lote    G. altas simultáneas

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
  return { status: r.status, datos: await r.json() };
}
const idPorTitulo = async (titulo) => (await q("SELECT id FROM protocolos WHERE titulo = $1", [titulo]))[0].id;
const idDe = async (correo) => (await q("SELECT id FROM usuarios WHERE correo = $1", [correo]))[0].id;
const totalTT = async () => Number((await q("SELECT count(*) AS n FROM trabajos_terminales"))[0].n);
const filasTT = async (protocoloId) => Number((await q("SELECT count(*) AS n FROM trabajos_terminales WHERE protocolo_id = $1", [protocoloId]))[0].n);
// Un protocolo que ya pasó por evaluación tiene academia (la base lo exige);
// los registrados de la base sembrada no, así que se les asigna la del aprobado.
const estadoProtocolo = (id, estado) =>
  q("UPDATE protocolos SET estado = $2, academia_id = COALESCE(academia_id, (SELECT academia_id FROM protocolos WHERE titulo LIKE 'Análisis de series%')) WHERE id = $1", [id, estado]);
const idsDe = (lista) => lista.map((x) => x.protocolo_id).sort((a, b) => a - b);

const tEjecutivo = await login("karla.islas@ipn.mx", "PersonalDemo1");
const tAuxiliar = await login("martin.rangel@ipn.mx", "PersonalDemo1");
const tConsulta = await login("rosamaria.beltran@ipn.mx", "PersonalDemo1");
const tAdmin = await login("admin.escatt@ipn.mx", "AdminDemo1");
const tDocente = await login("roberto.mendoza@ipn.mx", "DocenteDemo1");
const tMariaJose = await login("mariajose.cornejo@alumno.ipn.mx", "AlumnoDemo1");
const idMartin = await idDe("martin.rangel@ipn.mx");
const idKarla = await idDe("karla.islas@ipn.mx");

const P1 = await idPorTitulo("Plataforma web para el seguimiento de trabajos terminales"); // registrado
const P2 = await idPorTitulo("Tablero de indicadores de deserción escolar"); // registrado
const P3 = await idPorTitulo("Aplicación móvil para la gestión de laboratorios"); // registrado
const P4 = await idPorTitulo("Clasificación de imágenes médicas con redes convolucionales"); // equipo de 3
const P5 = await idPorTitulo("Análisis de series de tiempo para consumo energético"); // aprobado
const P6 = await idPorTitulo("Sistema distribuido de monitoreo de sensores"); // no aprobado, equipo de 2
const P7 = await idPorTitulo("Recomendador de rutas de transporte público");
const P8 = await idPorTitulo("Asistente conversacional para trámites escolares"); // dado de baja como protocolo

let tt5 = null;

if (SEC.includes("A")) {
  console.log("A. permisos");
  verificar("la base empieza sin TT", (await totalTT()) === 0, "corre esta suite sobre una base recién sembrada");
  let r = await llamar("POST", "/trabajos-terminales/1/baja", null, { motivo: "x" });
  verificar("baja sin sesión (401)", r.status === 401);
  r = await llamar("POST", "/trabajos-terminales/lote", null, { protocolo_ids: [P5] });
  verificar("lote sin sesión (401)", r.status === 401);
  r = await llamar("GET", "/trabajos-terminales/aprobados-sin-tt", null);
  verificar("aprobados sin TT sin sesión (401)", r.status === 401);
  for (const [rol, token] of [["alumno", tMariaJose], ["docente", tDocente], ["catt_consulta", tConsulta], ["admin_sistema", tAdmin]]) {
    r = await llamar("POST", "/trabajos-terminales/1/baja", token, { motivo: "x" });
    verificar(`baja con rol ${rol} (403)`, r.status === 403, JSON.stringify(r.datos));
    r = await llamar("POST", "/trabajos-terminales/lote", token, { protocolo_ids: [P5] });
    verificar(`lote con rol ${rol} (403)`, r.status === 403, JSON.stringify(r.datos));
  }
  verificar("ningún lote rechazado por rol deja filas", (await totalTT()) === 0);
  for (const [rol, token] of [["alumno", tMariaJose], ["docente", tDocente], ["admin_sistema", tAdmin]]) {
    r = await llamar("GET", "/trabajos-terminales/aprobados-sin-tt", token);
    verificar(`aprobados sin TT con rol ${rol} (403)`, r.status === 403);
  }
  for (const [rol, token] of [["catt_ejecutivo", tEjecutivo], ["catt_auxiliar", tAuxiliar], ["catt_consulta", tConsulta]]) {
    r = await llamar("GET", "/trabajos-terminales/aprobados-sin-tt", token);
    verificar(`aprobados sin TT con rol ${rol} (200)`, r.status === 200 && Array.isArray(r.datos));
  }
}

if (SEC.includes("B")) {
  console.log("B. aprobados sin TT");
  let r = await llamar("GET", "/trabajos-terminales/aprobados-sin-tt", tEjecutivo);
  verificar("al inicio solo el protocolo aprobado de la base sembrada", r.status === 200 && r.datos.length === 1 && r.datos[0].protocolo_id === P5, JSON.stringify(r.datos));
  verificar("trae título, periodo, equipo y directores",
    r.datos[0]?.titulo.startsWith("Análisis de series") && r.datos[0].periodo === "2026-2" && r.datos[0].integrantes.length === 1 && r.datos[0].directores.length === 1);
  await estadoProtocolo(P4, "aprobado");
  await estadoProtocolo(P7, "aprobado");
  r = await llamar("GET", "/trabajos-terminales/aprobados-sin-tt", tConsulta);
  verificar("solo aparecen los aprobados, ordenados por título", r.datos.length === 3 && JSON.stringify(idsDe(r.datos)) === JSON.stringify([P4, P5, P7].sort((a, b) => a - b)) &&
    r.datos.map((p) => p.protocolo_id).join() === [P5, P4, P7].join(), r.datos.map?.((p) => p.titulo).join(" | "));
  verificar("el equipo de tres llega completo", r.datos.find((p) => p.protocolo_id === P4)?.integrantes.length === 3);
  verificar("no aparecen registrados, no aprobados ni protocolos dados de baja",
    ![P1, P2, P3, P6, P8].some((id) => r.datos.some((p) => p.protocolo_id === id)));
  await estadoProtocolo(P4, "en_evaluacion");
  await estadoProtocolo(P7, "en_evaluacion");
}

if (SEC.includes("C")) {
  console.log("C. baja de un TT");
  let r = await llamar("POST", "/trabajos-terminales", tEjecutivo, { protocolo_id: P5 });
  verificar("alta de partida (201)", r.status === 201, JSON.stringify(r.datos));
  tt5 = r.datos.id;
  verificar("el TT nuevo no tiene baja", r.datos.baja === null && r.datos.estado === "inscrito");
  r = await llamar("GET", "/trabajos-terminales/aprobados-sin-tt", tEjecutivo);
  verificar("con TT inscrito el protocolo sale de la lista", r.datos.length === 0, JSON.stringify(idsDe(r.datos)));

  const ruta = `/trabajos-terminales/${tt5}/baja`;
  r = await llamar("POST", "/trabajos-terminales/abc/baja", tEjecutivo, { motivo: "x" });
  verificar("id no numérico (400)", r.status === 400);
  r = await llamar("POST", "/trabajos-terminales/0/baja", tEjecutivo, { motivo: "x" });
  verificar("id cero (400)", r.status === 400);
  r = await llamar("POST", ruta, tEjecutivo, {});
  verificar("baja sin motivo (400)", r.status === 400 && /motivo/i.test(r.datos.error ?? ""), JSON.stringify(r.datos));
  r = await llamar("POST", ruta, tEjecutivo, { motivo: "   " });
  verificar("motivo solo con espacios (400)", r.status === 400);
  r = await llamar("POST", ruta, tEjecutivo, { motivo: 123 });
  verificar("motivo que no es texto (400)", r.status === 400);
  r = await llamar("POST", ruta, tEjecutivo, { motivo: "a".repeat(501) });
  verificar("motivo de más de 500 caracteres (400)", r.status === 400);
  r = await llamar("POST", "/trabajos-terminales/999999/baja", tEjecutivo, { motivo: "x" });
  verificar("TT inexistente (404)", r.status === 404, JSON.stringify(r.datos));
  verificar("las bajas inválidas no cambian el TT", (await q("SELECT estado, baja_motivo FROM trabajos_terminales WHERE id = $1", [tt5]))[0].estado === "inscrito");
  verificar("ninguna baja inválida llega a la bitácora", (await q("SELECT count(*)::int AS n FROM bitacora WHERE accion = 'baja_trabajo_terminal'"))[0].n === 0);

  r = await llamar("POST", ruta, tAuxiliar, { motivo: "  El alumno no se inscribió a TT-I  " });
  verificar("baja del auxiliar (200)", r.status === 200, JSON.stringify(r.datos));
  verificar("el TT queda en baja con motivo recortado, quién y cuándo",
    r.datos.estado === "baja" && r.datos.baja?.motivo === "El alumno no se inscribió a TT-I" && Boolean(r.datos.baja?.en) && /Martín|Martin/.test(r.datos.baja?.por ?? ""), JSON.stringify(r.datos.baja));
  const fila = (await q("SELECT estado, baja_motivo, baja_por, baja_en FROM trabajos_terminales WHERE id = $1", [tt5]))[0];
  verificar("la base guarda estado, motivo, actor y fecha", fila.estado === "baja" && fila.baja_motivo === "El alumno no se inscribió a TT-I" && fila.baja_por === idMartin && fila.baja_en !== null);
  const bit = await q("SELECT usuario_id, entidad, detalle FROM bitacora WHERE accion = 'baja_trabajo_terminal' AND entidad_id = $1", [tt5]);
  verificar("la bitácora registra actor, TT y motivo", bit.length === 1 && bit[0].usuario_id === idMartin && bit[0].entidad === "trabajos_terminales" &&
    bit[0].detalle.motivo === "El alumno no se inscribió a TT-I" && bit[0].detalle.protocolo_id === P5 && bit[0].detalle.etapa === "TT-I" && bit[0].detalle.estado_anterior === "inscrito", JSON.stringify(bit));

  r = await llamar("POST", ruta, tEjecutivo, { motivo: "otro motivo" });
  verificar("baja repetida (409)", r.status === 409 && /baja/.test(r.datos.error ?? ""), JSON.stringify(r.datos));
  const despues = (await q("SELECT baja_motivo, baja_por FROM trabajos_terminales WHERE id = $1", [tt5]))[0];
  verificar("la baja repetida no cambia motivo ni actor", despues.baja_motivo === "El alumno no se inscribió a TT-I" && despues.baja_por === idMartin);
  verificar("la baja repetida no agrega bitácora", (await q("SELECT count(*)::int AS n FROM bitacora WHERE accion = 'baja_trabajo_terminal'"))[0].n === 1);
  verificar("la baja no borra la fila", (await filasTT(P5)) === 1);

  r = await llamar("GET", "/trabajos-terminales", tConsulta);
  const enLista = r.datos.find((t) => t.id === tt5);
  verificar("el listado de la CATT incluye el TT en baja, con su motivo", r.status === 200 && enLista?.estado === "baja" && enLista.baja.motivo === "El alumno no se inscribió a TT-I");
  r = await llamar("GET", "/trabajos-terminales/mio", tMariaJose);
  verificar("el alumno ve su TT en baja pero no el motivo ni quién la dio",
    r.status === 200 && r.datos.length === 1 && r.datos[0].estado === "baja" && Boolean(r.datos[0].baja?.en) && r.datos[0].baja.motivo === undefined && r.datos[0].baja.por === undefined, JSON.stringify(r.datos));
  r = await llamar("GET", "/trabajos-terminales/aprobados-sin-tt", tEjecutivo);
  verificar("tras la baja el protocolo vuelve a la lista de aprobados sin TT", r.datos.length === 1 && r.datos[0].protocolo_id === P5, JSON.stringify(idsDe(r.datos)));
}

if (SEC.includes("D")) {
  console.log("D. alta tras la baja");
  let r = await llamar("POST", "/trabajos-terminales", tEjecutivo, { protocolo_id: P5, etapa: "TT-I" });
  verificar("el equipo puede inscribir otra vez la misma etapa (201)", r.status === 201 && r.datos.estado === "inscrito" && r.datos.id !== tt5, JSON.stringify(r.datos));
  const ttNuevo = r.datos.id;
  verificar("el protocolo conserva el TT en baja y el nuevo", (await filasTT(P5)) === 2);
  r = await llamar("POST", "/trabajos-terminales", tEjecutivo, { protocolo_id: P5, etapa: "TT-I" });
  verificar("con el TT nuevo activo, otra alta se rechaza (409)", r.status === 409, JSON.stringify(r.datos));

  let error = null;
  try {
    await pool.query("INSERT INTO trabajos_terminales (protocolo_id, etapa, periodo) VALUES ($1, 'TT-I', '2026-2')", [P5]);
  } catch (e) {
    error = e;
  }
  verificar("el índice único parcial impide dos TT vigentes de la misma etapa", error?.code === "23505", error?.message ?? "no falló");
  error = null;
  try {
    await pool.query("INSERT INTO trabajos_terminales (protocolo_id, etapa, periodo, estado) VALUES ($1, 'TT-II', '2026-2', 'baja')", [P5]);
  } catch (e) {
    error = e;
  }
  verificar("una baja sin motivo ni fecha no cabe en la tabla", error?.code === "23514", error?.message ?? "no falló");
  const cliente = await pool.connect();
  try {
    await cliente.query("BEGIN");
    await cliente.query("INSERT INTO trabajos_terminales (protocolo_id, etapa, periodo, estado, baja_motivo, baja_en) VALUES ($1, 'TT-I', '2026-2', 'baja', 'prueba', now())", [P5]);
    verificar("puede haber varios TT en baja de la misma etapa", true);
  } catch (e) {
    verificar("puede haber varios TT en baja de la misma etapa", false, e.message);
  } finally {
    await cliente.query("ROLLBACK");
    cliente.release();
  }

  r = await llamar("POST", `/trabajos-terminales/${ttNuevo}/baja`, tEjecutivo, { motivo: "Segunda baja" });
  verificar("el TT nuevo también se puede dar de baja", r.status === 200 && r.datos.baja?.por.includes("Karla"), JSON.stringify(r.datos.baja));
  r = await llamar("POST", "/trabajos-terminales", tEjecutivo, { protocolo_id: P5, etapa: "TT-I" });
  verificar("y se vuelve a inscribir una tercera vez (201)", r.status === 201, JSON.stringify(r.datos));
  verificar("quedan dos TT en baja y uno vigente", Number((await q("SELECT count(*) AS n FROM trabajos_terminales WHERE protocolo_id = $1 AND estado = 'baja'", [P5]))[0].n) === 2 && (await filasTT(P5)) === 3);
}

if (SEC.includes("E")) {
  console.log("E. alta por lote");
  await estadoProtocolo(P1, "aprobado");
  await estadoProtocolo(P2, "aprobado");
  const antes = await totalTT();
  let r = await llamar("POST", "/trabajos-terminales/lote", tEjecutivo, { protocolo_ids: [P1, P2, 999999, P6, P5, P1], etapa: "TT-I", periodo: "2027-1" });
  verificar("lote con mezcla de válidos y no válidos (200)", r.status === 200, JSON.stringify(r.datos));
  verificar("un protocolo repetido se procesa una sola vez", r.datos.solicitados === 5);
  verificar("se crean los dos válidos", JSON.stringify(idsDe(r.datos.creados)) === JSON.stringify([P1, P2].sort((a, b) => a - b)) &&
    r.datos.creados.every((t) => t.etapa === "TT-I" && t.periodo === "2027-1" && t.estado === "inscrito"), JSON.stringify(r.datos.creados));
  const motivo = (id) => r.datos.fallidos.find((f) => f.protocolo_id === id);
  verificar("cada fallido trae su estado y su motivo", r.datos.fallidos.length === 3 &&
    motivo(999999)?.status === 404 && /no existe/.test(motivo(999999).error) &&
    motivo(P6)?.status === 409 && /aprobado/.test(motivo(P6).error) &&
    motivo(P5)?.status === 409 && /activo/.test(motivo(P5).error), JSON.stringify(r.datos.fallidos));
  verificar("solo quedan en la base los dos creados", (await totalTT()) === antes + 2 && (await filasTT(P6)) === 0);
  const bit = await q("SELECT usuario_id, detalle FROM bitacora WHERE accion = 'alta_trabajo_terminal' AND entidad_id = ANY($1)", [r.datos.creados.map((t) => t.id)]);
  verificar("bitácora por cada alta del lote, con el actor y la marca de lote", bit.length === 2 && bit.every((b) => b.usuario_id === idKarla && b.detalle.lote === true && b.detalle.periodo === "2027-1"), JSON.stringify(bit));
  r = await llamar("GET", "/trabajos-terminales/aprobados-sin-tt", tEjecutivo);
  verificar("los protocolos dados de alta salen de la lista", !r.datos.some((p) => [P1, P2].includes(p.protocolo_id)));

  await estadoProtocolo(P3, "aprobado");
  r = await llamar("POST", "/trabajos-terminales/lote", tAuxiliar, { protocolo_ids: [P3], etapa: "TT-II" });
  verificar("sin periodo cada protocolo usa el suyo; el auxiliar puede dar el lote", r.status === 200 && r.datos.creados.length === 1 && r.datos.creados[0].periodo === "2026-2" && r.datos.creados[0].etapa === "TT-II", JSON.stringify(r.datos));
  const bitAux = await q("SELECT usuario_id FROM bitacora WHERE accion = 'alta_trabajo_terminal' AND entidad_id = $1", [r.datos.creados[0].id]);
  verificar("la bitácora del lote del auxiliar lleva su nombre", bitAux[0]?.usuario_id === idMartin);

  // Un alumno compartido entre dos protocolos del mismo lote: el segundo falla, el primero no.
  const luis = await idDe("luisfernando.aguilar@alumno.ipn.mx");
  await estadoProtocolo(P4, "aprobado");
  await estadoProtocolo(P6, "aprobado");
  await q("INSERT INTO protocolo_integrantes (protocolo_id, alumno_id) VALUES ($1, $2)", [P6, luis]);
  r = await llamar("POST", "/trabajos-terminales/lote", tEjecutivo, { protocolo_ids: [P4, P6] });
  verificar("un integrante con TT activo en otro protocolo del lote hace fallar solo a ese protocolo",
    r.status === 200 && JSON.stringify(idsDe(r.datos.creados)) === JSON.stringify([P4]) && r.datos.fallidos.length === 1 && r.datos.fallidos[0].protocolo_id === P6 && /activo/.test(r.datos.fallidos[0].error), JSON.stringify(r.datos));
  await q("DELETE FROM protocolo_integrantes WHERE protocolo_id = $1 AND alumno_id = $2", [P6, luis]);
  await estadoProtocolo(P6, "no_aprobado");
  await estadoProtocolo(P7, "aprobado");
  r = await llamar("POST", "/trabajos-terminales/lote", tEjecutivo, { protocolo_ids: [P7], periodo: "26/2" });
  verificar("el periodo se guarda tal como llega", r.status === 200 && r.datos.creados[0]?.periodo === "26/2");
}

if (SEC.includes("F")) {
  console.log("F. validaciones del lote");
  const antes = await totalTT();
  const lote = (cuerpo) => llamar("POST", "/trabajos-terminales/lote", tEjecutivo, cuerpo);
  let r = await lote({ protocolo_ids: [] });
  verificar("lista vacía (400)", r.status === 400 && /al menos/.test(r.datos.error ?? ""), JSON.stringify(r.datos));
  r = await lote({});
  verificar("sin protocolo_ids (400)", r.status === 400);
  r = await lote({ protocolo_ids: String(P8) });
  verificar("protocolo_ids que no es lista (400)", r.status === 400);
  r = await lote({ protocolo_ids: [P8, "abc"] });
  verificar("un id no numérico invalida el lote (400)", r.status === 400);
  r = await lote({ protocolo_ids: [P8, 0] });
  verificar("un id cero invalida el lote (400)", r.status === 400);
  r = await lote({ protocolo_ids: [P8, 1.5] });
  verificar("un id decimal invalida el lote (400)", r.status === 400);
  r = await lote({ protocolo_ids: [P8], etapa: "TT-III" });
  verificar("etapa fuera del catálogo (400)", r.status === 400);
  r = await lote({ protocolo_ids: [P8], periodo: "2026-3" });
  verificar("periodo con semestre 3 (400)", r.status === 400);
  r = await lote({ protocolo_ids: [P8], periodo: 20262 });
  verificar("periodo que no es texto (400)", r.status === 400);
  r = await lote({ protocolo_ids: Array.from({ length: 51 }, (_, i) => 900000 + i) });
  verificar("más de 50 protocolos (400)", r.status === 400 && /50/.test(r.datos.error ?? ""), JSON.stringify(r.datos));
  verificar("las validaciones no crean filas", (await totalTT()) === antes);
  r = await lote({ protocolo_ids: Array.from({ length: 50 }, (_, i) => 900000 + i) });
  verificar("exactamente 50 protocolos se procesan (200)", r.status === 200 && r.datos.solicitados === 50 && r.datos.creados.length === 0 && r.datos.fallidos.length === 50 && r.datos.fallidos.every((f) => f.status === 404), JSON.stringify(r.datos).slice(0, 200));
  verificar("un lote solo de fallidos no crea nada", (await totalTT()) === antes);
}

if (SEC.includes("G")) {
  console.log("G. altas simultáneas");
  await estadoProtocolo(P8, "aprobado");
  const antes = await filasTT(P8);
  const respuestas = await Promise.all([
    llamar("POST", "/trabajos-terminales/lote", tEjecutivo, { protocolo_ids: [P8] }),
    llamar("POST", "/trabajos-terminales", tAuxiliar, { protocolo_id: P8 }),
    llamar("POST", "/trabajos-terminales/lote", tEjecutivo, { protocolo_ids: [P8] }),
  ]);
  const creados = respuestas.reduce((n, r) => n + (r.status === 201 ? 1 : 0) + (r.datos.creados?.length ?? 0), 0);
  verificar("de tres altas simultáneas del mismo protocolo solo una procede", creados === 1, JSON.stringify(respuestas.map((r) => r.status)));
  verificar("queda una sola fila nueva", (await filasTT(P8)) === antes + 1);
  const r = await llamar("GET", "/trabajos-terminales/aprobados-sin-tt", tEjecutivo);
  verificar("al final no quedan aprobados sin TT", r.status === 200 && r.datos.length === 0, JSON.stringify(idsDe(r.datos)));
}

await pool.end();
console.log(`\n${ok} verificaciones correctas, ${fallos} fallas`);
