import assert from "node:assert/strict";
import pg from "pg";

// Usa una base de pruebas recién sembrada y dos instancias de la API
// sobre esa misma base. API_URL usa CALENDARIO_ESTRICTO=false y
// API_URL_ESTRICTA usa CALENDARIO_ESTRICTO=true. La suite modifica la base.
const BASE = process.env.API_URL || "http://localhost:3000/api";
const ESTRICTA = process.env.API_URL_ESTRICTA || "http://localhost:3001/api";
const pool = new pg.Pool({
  host: process.env.PGHOST || "localhost",
  port: Number(process.env.PGPORT) || 5432,
  user: process.env.PGUSER || "escatt",
  password: process.env.PGPASSWORD || "escatt_dev",
  database: process.env.PGDATABASE || "escatt",
});

let verificaciones = 0;
async function llamar(metodo, ruta, token, cuerpo, base = BASE) {
  const opciones = { method: metodo, headers: {} };
  if (token) opciones.headers.Authorization = `Bearer ${token}`;
  if (cuerpo instanceof FormData) opciones.body = cuerpo;
  else if (cuerpo !== undefined) {
    opciones.headers["Content-Type"] = "application/json";
    opciones.body = JSON.stringify(cuerpo);
  }
  const res = await fetch(`${base}${ruta}`, opciones);
  return { status: res.status, datos: await res.json() };
}

function verificar(resultado, status, descripcion, mensaje) {
  assert.equal(resultado.status, status, `${descripcion}: ${JSON.stringify(resultado.datos)}`);
  if (mensaje) assert.match(resultado.datos.error, mensaje, descripcion);
  verificaciones += 1;
  return resultado.datos;
}

async function login(correo, password) {
  const { datos } = await llamar("POST", "/auth/login", null, { correo, password });
  assert.ok(datos.token, `No se inició sesión con ${correo}`);
  return datos.token;
}
const fila = async (sql, params) => (await pool.query(sql, params)).rows[0];
const idDe = async (correo) => (await fila("SELECT id FROM usuarios WHERE correo = $1", [correo])).id;

const etapas = [
  "propuestas", "platica", "registro", "asignacion_sinodales", "evaluacion_1",
  "dictamenes_1", "registro_reestructurados", "evaluacion_2", "dictamenes_2",
];
const hoy = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Mexico_City" }).format(new Date());
function actividades(anticipacion) {
  const offsets = [-10, -9, -8, -1, anticipacion, 8, 9, 10, 11];
  return etapas.map((etapa, i) => {
    const dia = new Date(hoy);
    dia.setUTCDate(dia.getUTCDate() + offsets[i]);
    const fecha = dia.toISOString().slice(0, 10);
    return { etapa, inicio: fecha, fin: fecha };
  });
}

try {
  const ejecutivo = await login("karla.islas@ipn.mx", "PersonalDemo1");
  const auxiliar = await login("martin.rangel@ipn.mx", "PersonalDemo1");
  const consulta = await login("rosamaria.beltran@ipn.mx", "PersonalDemo1");
  const alumno = await login("jonathan.salazar@alumno.ipn.mx", "AlumnoDemo1");
  const docente = await login("gabriela.rincon@ipn.mx", "DocenteDemo1");
  const patricia = await login("patricia.guzman@ipn.mx", "DocenteDemo1");
  const arturo = await login("arturo.delgado@ipn.mx", "DocenteDemo1");
  const presidente = await login("mriverad@ipn.mx", "DocenteDemo1");
  const protocoloDe = (correo) => fila(
    "SELECT p.id, p.periodo FROM protocolos p JOIN usuarios u ON u.id = p.alumno_id WHERE u.correo = $1", [correo],
  );
  const primera = await protocoloDe("diego.torres@alumno.ipn.mx");
  const segunda = await protocoloDe("emmanuel.barrera@alumno.ipn.mx");
  const turnado = await protocoloDe("camila.rosales@alumno.ipn.mx");
  const periodo = primera.periodo;
  const consultaPeriodo = `/calendario?periodo=${encodeURIComponent(periodo)}`;
  const calendario = `/calendario/${encodeURIComponent(periodo)}`;
  const publicar = `${calendario}/publicar`;
  const guardar = (lista, token = ejecutivo) => llamar("PUT", calendario, token, { actividades: lista });
  const evaluar = (protocolo, token, base) =>
    llamar("POST", `/protocolos/${protocolo.id}/evaluacion`, token, { dictamen: "aprobado" }, base);

  console.log("A. Permisos, fechas y reemplazo del borrador");
  verificar(await llamar("GET", consultaPeriodo), 401, "requiere sesión");
  verificar(await llamar("PUT", "/calendario/2026-3", ejecutivo, { actividades: actividades(7) }), 400, "semestre inválido", /Periodo inválido/);
  verificar(await llamar("POST", "/calendario/202-1/publicar", ejecutivo), 400, "año inválido", /Periodo inválido/);
  for (const [rol, token] of Object.entries({ auxiliar, consulta, docente, alumno })) {
    verificar(await guardar(actividades(7), token), 403, `${rol} no guarda`);
    verificar(await llamar("POST", publicar, token), 403, `${rol} no publica`);
  }
  verificar(await guardar([{ etapa: "otra", inicio: hoy, fin: hoy }]), 400, "etapa desconocida");
  verificar(await guardar([{ etapa: "registro", inicio: "2026-02-30", fin: hoy }]), 400, "fecha inexistente");
  verificar(await guardar([{ ...actividades(7)[2], fin: "2000-01-01" }]), 400, "fin previo");
  verificar(await guardar([actividades(7)[2], actividades(7)[2]]), 400, "etapa repetida");
  const desordenadas = actividades(7);
  desordenadas[2].inicio = desordenadas[2].fin = "2000-01-01";
  verificar(await guardar(desordenadas), 400, "orden entre etapas");

  const borrador = actividades(6);
  borrador[0].fin = borrador[2].inicio;
  borrador[1].nota = "Actividad informativa";
  verificar(await guardar(borrador), 200, "guardar borrador con traslape permitido");
  for (const token of [ejecutivo, auxiliar, consulta]) {
    const datos = verificar(await llamar("GET", consultaPeriodo, token), 200, "CATT ve borrador");
    assert.equal(datos.publicado_en, null);
  }
  for (const token of [alumno, docente]) {
    verificar(await llamar("GET", consultaPeriodo, token), 404, "el borrador es privado");
  }
  verificar(await evaluar(primera, patricia, ESTRICTA), 201, "estricto permite evaluar con borrador");
  const parcial = verificar(await guardar(borrador.slice(0, 2)), 200, "reemplazar borrador completo");
  assert.equal(parcial.actividades.length, 2);
  verificar(await llamar("POST", publicar, ejecutivo), 422, "faltan etapas", /Faltan etapas/);
  verificar(await guardar(borrador), 200, "guardar calendario a seis días");
  verificar(await llamar("POST", publicar, ejecutivo), 422, "anticipación insuficiente", /7 días naturales/);

  console.log("B. Publicación, consulta y bitácora");
  verificar(await guardar(actividades(7)), 200, "guardar calendario a siete días");
  const publicaciones = await Promise.all([
    llamar("POST", publicar, ejecutivo),
    llamar("POST", publicar, ejecutivo),
  ]);
  assert.deepEqual(publicaciones.map((r) => r.status).sort(), [200, 409]);
  const publicado = verificar(publicaciones.find((r) => r.status === 200), 200, "publicar en el límite de siete días");
  assert.ok(publicado.publicado_en);
  assert.equal(publicado.publicado_por, await idDe("karla.islas@ipn.mx"));
  assert.deepEqual(publicado.actividades.map((a) => a.etapa), etapas);
  assert.equal(publicado.actividades[4].inicio, actividades(7)[4].inicio);
  const audit = await fila(
    "SELECT count(*)::int AS total FROM bitacora WHERE accion = 'publicar_calendario' AND detalle->>'periodo' = $1",
    [periodo],
  );
  assert.equal(audit.total, 1);
  verificar(await guardar(actividades(7)), 409, "el calendario publicado es inmutable");
  verificar(await llamar("GET", consultaPeriodo, alumno), 200, "alumno ve calendario publicado");
  verificar(await llamar("GET", consultaPeriodo, docente), 200, "docente ve calendario publicado");
  const vigente = verificar(await llamar("GET", "/calendario", alumno), 200, "lectura del periodo vigente");
  assert.equal(vigente.periodo, periodo);
  assert.equal(vigente.periodo, "2026-2");

  for (const [otroPeriodo, esperado] of [["26-1", periodo], ["2027/1", "2027/1"], ["28-1", "28-1"]]) {
    const ruta = `/calendario/${encodeURIComponent(otroPeriodo)}`;
    verificar(await llamar("PUT", ruta, ejecutivo, { actividades: actividades(7) }), 200, `guardar ${otroPeriodo}`);
    verificar(await llamar("POST", `${ruta}/publicar`, ejecutivo), 200, `publicar ${otroPeriodo}`);
    const actual = verificar(await llamar("GET", "/calendario", alumno), 200, `vigente con ${otroPeriodo}`);
    assert.equal(actual.periodo, esperado);
  }

  console.log("C. Ventanas de registro, asignación y evaluación");
  const director = await idDe("roberto.mendoza@ipn.mx");
  function registrar(base) {
    const form = new FormData();
    form.set("titulo", "Protocolo de prueba HU-27");
    form.set("resumen", "Prueba de la ventana del calendario.");
    form.set("directores", String(director));
    form.set("visto_bueno", new File(["%PDF-1.4"], "visto-bueno.pdf", { type: "application/pdf" }));
    return llamar("POST", "/protocolos", alumno, form, base);
  }
  const sinodales = await Promise.all(
    ["claudia.espinoza@ipn.mx", "norma.guerrero@ipn.mx", "mriverad@ipn.mx"].map(idDe),
  );
  const asignar = (base) =>
    llamar("PUT", `/protocolos/${turnado.id}/sinodales`, presidente, { sinodales }, base);
  verificar(await registrar(ESTRICTA), 409, "registro cerrado", /etapa registro /);
  verificar(await asignar(ESTRICTA), 409, "asignación cerrada", /etapa asignacion_sinodales /);
  verificar(await evaluar(primera, docente, ESTRICTA), 409, "ronda 1 cerrada", /etapa evaluacion_1 /);
  verificar(await evaluar(segunda, arturo, ESTRICTA), 409, "ronda 2 cerrada", /etapa evaluacion_2 /);
  verificar(await registrar(BASE), 201, "registro sin calendario estricto");
  verificar(await asignar(BASE), 200, "asignación sin calendario estricto");
  verificar(await evaluar(primera, docente, BASE), 201, "ronda 1 sin calendario estricto");
  verificar(await evaluar(segunda, arturo, BASE), 201, "ronda 2 sin calendario estricto");
  console.log(`OK=${verificaciones}, FALLAS=0`);
} finally {
  await pool.end();
}
