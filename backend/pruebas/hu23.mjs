import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

// HU-23: corregir y reenviar un protocolo no aprobado. Corre contra la base
// de pruebas recién sembrada (ver docs/pruebas.md); modifica los datos.
//   A. errores del reenvío      B. reenvío feliz        C. ronda 2 aprobada
//   D. ronda 2 con rechazo: baja y solicitudes cerradas; registrar otro
//   E. interacción con el cambio de título y la sustitución de sinodales
//   F. datos y privacidad del listado de protocolos dirigidos

const SEC = process.env.SECCIONES || "ABCDEF";
const BASE = process.env.API_URL || "http://localhost:3000/api";
const pool = new pg.Pool({
  host: process.env.PGHOST || "localhost",
  port: Number(process.env.PGPORT) || 5432,
  user: process.env.PGUSER || "escatt",
  password: process.env.PGPASSWORD || "escatt_dev",
  database: process.env.PGDATABASE || "escatt",
});
const DIR_UPLOADS = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "uploads");
const DIR_PROTOCOLOS = path.join(DIR_UPLOADS, "protocolos");
const DIR_CAMBIOS_TITULO = path.join(DIR_UPLOADS, "cambios-titulo");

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
  if (cuerpo instanceof FormData) o.body = cuerpo;
  else if (cuerpo !== undefined) {
    o.headers["Content-Type"] = "application/json";
    o.body = JSON.stringify(cuerpo);
  }
  const r = await fetch(`${BASE}${ruta}`, o);
  const tipo = r.headers.get("content-type") || "";
  const datos = tipo.includes("json") ? await r.json() : Buffer.from(await r.arrayBuffer());
  return { status: r.status, datos };
}
const idDe = async (correo) => (await q("SELECT id FROM usuarios WHERE correo = $1", [correo]))[0].id;
const pdf = (nombre = "protocolo.pdf") => new File([Buffer.from("%PDF-1.4 corregido")], nombre, { type: "application/pdf" });
const formulario = (campos) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(campos)) f.append(k, v);
  return f;
};
const archivosSubidos = () => fs.readdirSync(DIR_PROTOCOLOS).length;
const archivosCambiosTitulo = () => (fs.existsSync(DIR_CAMBIOS_TITULO) ? fs.readdirSync(DIR_CAMBIOS_TITULO).length : 0);
const protocolo = async (id) => (await q("SELECT estado, ronda, titulo, resumen FROM protocolos WHERE id = $1", [id]))[0];
const sinodalesDe = async (id) =>
  Object.fromEntries((await q("SELECT docente_id, dictamen FROM protocolo_sinodales WHERE protocolo_id = $1", [id])).map((s) => [s.docente_id, s.dictamen]));
const MSG_POR_CORREGIR = "Tu protocolo no aprobado todavía se puede corregir y reenviar; no puedes registrar otro mientras tanto";
const MSG_REINGRESO =
  "Tu protocolo no puede volver a evaluación: todo el equipo debe tener la cuenta activa, la elegibilidad del periodo y ningún otro protocolo vigente";

const idPorTitulo = async (titulo) => (await q("SELECT id FROM protocolos WHERE titulo = $1", [titulo]))[0].id;
const P6 = await idPorTitulo("Sistema distribuido de monitoreo de sensores"); // no_aprobado, ronda 1
const P7 = await idPorTitulo("Recomendador de rutas de transporte público"); // ronda 2 en evaluación
const P8 = await idPorTitulo("Asistente conversacional para trámites escolares"); // baja
const P4 = await idPorTitulo("Clasificación de imágenes médicas con redes convolucionales"); // en evaluación, ronda 1

const tSeb = await login("sebastian.dominguez@alumno.ipn.mx", "AlumnoDemo1");
const tRenata = await login("renata.ochoa@alumno.ipn.mx", "AlumnoDemo1");
const tJon = await login("jonathan.salazar@alumno.ipn.mx", "AlumnoDemo1");
const tEmm = await login("emmanuel.barrera@alumno.ipn.mx", "AlumnoDemo1");
const tAndres = await login("andres.villalobos@alumno.ipn.mx", "AlumnoDemo1");
const tDiego = await login("diego.torres@alumno.ipn.mx", "AlumnoDemo1");
const tHector = await login("hector.zuniga@ipn.mx", "DocenteDemo1");
const tArturo = await login("arturo.delgado@ipn.mx", "DocenteDemo1");
const tGabriela = await login("gabriela.rincon@ipn.mx", "DocenteDemo1");
const tAdriana = await login("adriana.peralta@ipn.mx", "DocenteDemo1");
const tSandra = await login("sandra.diaz@ipn.mx", "DocenteDemo1");
const tEjec = await login("karla.islas@ipn.mx", "PersonalDemo1");
const hector = await idDe("hector.zuniga@ipn.mx");
const arturo = await idDe("arturo.delgado@ipn.mx");
const miguel = await idDe("miguel.casarrubias@ipn.mx");
const renata = await idDe("renata.ochoa@alumno.ipn.mx");
const subidosAlInicio = archivosSubidos();
const cambiosTituloAlInicio = archivosCambiosTitulo();
const creados = []; // archivos que deja la suite, para borrarlos al final
const solicitudesCreadas = []; // solicitudes de cambio de título, para borrar sus constancias

if (SEC.includes("F")) {
  console.log("F. datos y privacidad de protocolos dirigidos");
  const tRoberto = await login("roberto.mendoza@ipn.mx", "DocenteDemo1");
  const tPatricia = await login("patricia.guzman@ipn.mx", "DocenteDemo1");
  const tFrancisco = await login("francisco.cabanas@ipn.mx", "DocenteDemo1");
  const tMonica = await login("mriverad@ipn.mx", "DocenteDemo1");
  const sinTurnarId = await idPorTitulo("Plataforma web para el seguimiento de trabajos terminales");
  const turnadoId = await idPorTitulo("Aplicación móvil para la gestión de laboratorios");
  const aprobadoId = await idPorTitulo("Análisis de series de tiempo para consumo energético");

  async function dirigidos(token, query = "") {
    const r = await llamar("GET", `/protocolos/dirigidos${query}`, token);
    if (r.status !== 200) throw new Error(`dirigidos: ${r.status} ${JSON.stringify(r.datos)}`);
    return new Map(r.datos.map((p) => [p.id, p]));
  }
  function entregas(p, valores, descripcion) {
    verificar(descripcion, JSON.stringify(p?.sinodales) === JSON.stringify(valores.map((entrego) => ({ entrego }))), JSON.stringify(p?.sinodales));
  }

  const roberto = await dirigidos(tRoberto, `?docente_id=${await idDe("francisco.cabanas@ipn.mx")}&id=${P7}`);
  const sinTurnar = roberto.get(sinTurnarId);
  verificar("Academia nula antes de turnar", sinTurnar?.academia === null);
  entregas(sinTurnar, [], "sin Academia ni sinodales");
  verificar("los parámetros no permiten consultar protocolos de otro director", roberto.has(P4) && !roberto.has(P7) && !roberto.has(turnadoId));
  const porEvaluar = await llamar("GET", "/protocolos/por-evaluar", tGabriela);
  const fichaSinodal = porEvaluar.datos.find((p) => p.id === P4);
  const rondaUno = roberto.get(P4);
  const academia = rondaUno?.academia;
  const periodoBase = (await q("SELECT periodo FROM protocolos WHERE id = $1", [P4]))[0].periodo;
  verificar("el protocolo dirigido trae su periodo, igual al de la base", Boolean(periodoBase) && rondaUno?.periodo === periodoBase, String(rondaUno?.periodo));
  verificar("resumen vigente igual al de por-evaluar", Boolean(rondaUno?.resumen) && rondaUno.resumen === fichaSinodal?.resumen);
  verificar("Academia asignada con id y nombre", academia?.id === fichaSinodal?.academia?.id &&
    academia?.nombre === "Academia de Ciencias de la Computación" && Object.keys(academia).length === 2);
  entregas(rondaUno, [false, false, true], "una entrega en ronda 1 con indicadores anónimos");
  verificar("observaciones ocultas durante evaluación", JSON.stringify(rondaUno?.observaciones) === "[]");

  const patricia = await dirigidos(tPatricia);
  entregas(patricia.get(aprobadoId), [true, true, true], "tres entregas al completar la evaluación");
  const francisco = await dirigidos(tFrancisco);
  entregas(francisco.get(turnadoId), [], "Academia asignada antes de nombrar sinodales");
  verificar("protocolo de ronda 2 visible a su director", francisco.get(P7)?.ronda === 2);
  entregas(francisco.get(P7), [false, false, true], "ronda 2 cuenta la aprobación conservada y omite los dictámenes archivados");

  const sinodales = await Promise.all(
    ["claudia.espinoza@ipn.mx", "norma.guerrero@ipn.mx", "mriverad@ipn.mx"].map(idDe),
  );
  const asignacion = await llamar("PUT", `/protocolos/${turnadoId}/sinodales`, tMonica, { sinodales });
  verificar("se asignan los tres sinodales de la Academia", asignacion.status === 200, JSON.stringify(asignacion.datos));
  entregas((await dirigidos(tFrancisco)).get(turnadoId), [false, false, false], "tres sinodales con cero entregas");
}

console.log("A. errores del reenvío");
if (SEC.includes("A")) {
  let r = await llamar("POST", `/protocolos/${P6}/reenvio`, tSeb, formulario({}));
  verificar("sin resumen ni archivo (400)", r.status === 400, JSON.stringify(r.datos));
  r = await llamar("POST", `/protocolos/${P6}/reenvio`, tSeb, formulario({ titulo: "Otro título", resumen: "Nuevo resumen" }));
  verificar("con título (400)", r.status === 400, JSON.stringify(r.datos));
  verificar("el mensaje remite a la solicitud de cambio de título", /solicitud de cambio de título/.test(r.datos.error ?? ""), r.datos.error);
  const actual = await protocolo(P6);
  r = await llamar("POST", `/protocolos/${P6}/reenvio`, tSeb, formulario({ resumen: actual.resumen }));
  verificar("resumen igual al actual y sin archivo (400)", r.status === 400, JSON.stringify(r.datos));
  r = await llamar("POST", `/protocolos/${P6}/reenvio`, tSeb, formulario({ resumen: "x".repeat(5001) }));
  verificar("resumen de más de 5000 (400)", r.status === 400, JSON.stringify(r.datos));

  r = await llamar("POST", `/protocolos/${P6}/reenvio`, tRenata, formulario({ resumen: "Corregido por la compañera" }));
  verificar("la compañera del equipo no puede (403)", r.status === 403, JSON.stringify(r.datos));
  r = await llamar("POST", `/protocolos/${P6}/reenvio`, tJon, formulario({ resumen: "Corregido por otro alumno" }));
  verificar("otro alumno no puede (403)", r.status === 403, JSON.stringify(r.datos));

  r = await llamar("POST", `/protocolos/${P7}/reenvio`, tEmm, formulario({ resumen: "Otra corrección" }));
  verificar("en evaluación no se reenvía (409)", r.status === 409, JSON.stringify(r.datos));
  await q("UPDATE protocolos SET estado = 'no_aprobado' WHERE id = $1", [P8]);
  r = await llamar("POST", `/protocolos/${P8}/reenvio`, tAndres, formulario({ resumen: "Tercera oportunidad" }));
  verificar("en la ronda 2 no se reenvía otra vez (409)", r.status === 409, JSON.stringify(r.datos));
  verificar("el mensaje dice que ya se reenvió una vez", /una vez/.test(r.datos.error ?? ""), r.datos.error);
  await q("UPDATE protocolos SET estado = 'baja' WHERE id = $1", [P8]);

  // validarReingreso: la compañera pierde la elegibilidad del periodo.
  await q("UPDATE elegibilidad SET estado = 'no_elegible' WHERE alumno_id = $1", [renata]);
  const antes = archivosSubidos();
  r = await llamar("POST", `/protocolos/${P6}/reenvio`, tSeb, formulario({ resumen: "Corregido", archivo: pdf() }));
  verificar("equipo sin elegibilidad (409)", r.status === 409, JSON.stringify(r.datos));
  verificar("mismo mensaje que el cambio de título", r.datos.error === MSG_REINGRESO, r.datos.error);
  verificar("no se guarda el archivo subido", archivosSubidos() === antes, `${antes} -> ${archivosSubidos()}`);
  const sinCambio = await protocolo(P6);
  verificar("el protocolo no cambia", sinCambio.estado === "no_aprobado" && sinCambio.ronda === 1 && sinCambio.resumen === actual.resumen);
  verificar("no se crean versiones", (await q("SELECT 1 FROM protocolo_versiones WHERE protocolo_id = $1", [P6])).length === 0);
  await q("UPDATE elegibilidad SET estado = 'elegible' WHERE alumno_id = $1", [renata]);

  // Con otro protocolo vigente de la compañera, tampoco.
  // En una sola sentencia: la llave del responsable al equipo es diferida.
  const [otro] = await q(
    `WITH p AS (
       INSERT INTO protocolos (alumno_id, titulo, resumen, periodo)
       VALUES ($1, 'Protocolo temporal de prueba', 'x', '2026-2') RETURNING id, alumno_id
     ), i AS (INSERT INTO protocolo_integrantes (protocolo_id, alumno_id) SELECT id, alumno_id FROM p)
     SELECT id FROM p`,
    [renata],
  );
  r = await llamar("POST", `/protocolos/${P6}/reenvio`, tSeb, formulario({ resumen: "Corregido" }));
  verificar("integrante con otro protocolo vigente (409)", r.status === 409 && r.datos.error === MSG_REINGRESO, JSON.stringify(r.datos));
  await q("DELETE FROM protocolos WHERE id = $1", [otro.id]);

  // Con un protocolo no aprobado en la ronda 1 no se registra otro: ni el
  // responsable, ni un integrante, ni sumándolo como compañero.
  const roberto = await idDe("roberto.mendoza@ipn.mx");
  const registro = (campos = {}) =>
    formulario({ titulo: "Otro protocolo", resumen: "Objetivo.", directores: String(roberto), visto_bueno: pdf("visto-bueno.pdf"), ...campos });
  const protocolosAntes = (await q("SELECT count(*)::int AS n FROM protocolos"))[0].n;
  const subidos = archivosSubidos();
  r = await llamar("POST", "/protocolos", tSeb, registro());
  verificar("el responsable no registra otro (409)", r.status === 409 && r.datos.error === MSG_POR_CORREGIR, JSON.stringify(r.datos));
  r = await llamar("POST", "/protocolos", tRenata, registro());
  verificar("la compañera tampoco (409)", r.status === 409 && r.datos.error === MSG_POR_CORREGIR, JSON.stringify(r.datos));
  r = await llamar("POST", "/protocolos/companeros/validar", tJon, { correo: "renata.ochoa@alumno.ipn.mx" });
  verificar("no se valida como compañera de otro equipo (409)", r.status === 409 && /por corregir/.test(r.datos.error ?? ""), JSON.stringify(r.datos));
  r = await llamar("POST", "/protocolos", tJon, registro({ integrantes: "renata.ochoa@alumno.ipn.mx" }));
  verificar("ni se registra otro equipo con ella (409)", r.status === 409 && /por corregir/.test(r.datos.error ?? ""), JSON.stringify(r.datos));
  verificar(
    "no se crea ningún protocolo ni queda el archivo",
    (await q("SELECT count(*)::int AS n FROM protocolos"))[0].n === protocolosAntes && archivosSubidos() === subidos,
  );
}

console.log("B. reenvío feliz");
if (SEC.includes("B")) {
  // Miguel aprobó en la ronda 1: debe conservar su aprobación.
  await q("UPDATE protocolo_sinodales SET dictamen = 'aprobado', evaluado_en = now() WHERE protocolo_id = $1 AND docente_id = $2", [P6, miguel]);
  const antes = await protocolo(P6);
  const resumenNuevo = "Se acota a 20 sensores y se justifica MQTT frente a Kafka por el volumen esperado.";
  let r = await llamar("POST", `/protocolos/${P6}/reenvio`, tSeb, formulario({ resumen: resumenNuevo, archivo: pdf() }));
  verificar("reenvía (200)", r.status === 200, JSON.stringify(r.datos));
  verificar("vuelve a en evaluación en la ronda 2", r.datos.estado === "en_evaluacion" && r.datos.ronda === 2, JSON.stringify([r.datos.estado, r.datos.ronda]));
  const sin = await sinodalesDe(P6);
  verificar("se reinicia solo a quien rechazó", sin[hector] === null, JSON.stringify(sin));
  verificar("la aprobación se conserva", sin[miguel] === "aprobado", JSON.stringify(sin));
  verificar("quien no había evaluado sigue pendiente", sin[arturo] === null, JSON.stringify(sin));
  const hist = await q("SELECT docente_id, dictamen, ronda, observaciones FROM protocolo_evaluaciones_historial WHERE protocolo_id = $1", [P6]);
  verificar("el historial guarda el rechazo con ronda 1", hist.length === 1 && hist[0].docente_id === hector && hist[0].dictamen === "no_aprobado" && hist[0].ronda === 1, JSON.stringify(hist));
  const vers = await q("SELECT ronda, titulo, resumen, archivo FROM protocolo_versiones WHERE protocolo_id = $1 ORDER BY ronda", [P6]);
  verificar("versiones 1 y 2", vers.map((v) => v.ronda).join() === "1,2", JSON.stringify(vers));
  verificar("la versión 1 es lo que se evaluó, sin archivo", vers[0]?.resumen === antes.resumen && vers[0]?.archivo === null);
  verificar("la versión 2 trae el resumen nuevo y el archivo", vers[1]?.resumen === resumenNuevo && Boolean(vers[1]?.archivo));
  if (vers[1]?.archivo) creados.push(vers[1].archivo);
  verificar("el protocolo toma el resumen nuevo y conserva el título", (await protocolo(P6)).resumen === resumenNuevo && (await protocolo(P6)).titulo === antes.titulo);
  const [bit] = await q("SELECT detalle FROM bitacora WHERE accion = 'reenviar_protocolo' AND entidad_id = $1 ORDER BY id DESC LIMIT 1", [P6]);
  verificar("bitácora reenviar_protocolo", bit?.detalle?.ronda === 2 && JSON.stringify(bit.detalle.sinodales_reiniciados) === JSON.stringify([hector]), JSON.stringify(bit));

  r = await llamar("POST", `/protocolos/${P6}/reenvio`, tSeb, formulario({ resumen: "Otra vez" }));
  verificar("no se puede reenviar dos veces (409)", r.status === 409, JSON.stringify(r.datos));

  // Observaciones: las de la ronda en curso siguen ocultas.
  r = await llamar("POST", `/protocolos/${P6}/evaluacion`, tArturo, { dictamen: "aprobado", observaciones: "Bien acotado." });
  verificar("un sinodal evalúa en la ronda 2 (201)", r.status === 201, JSON.stringify(r.datos));
  r = await llamar("GET", "/protocolos/mio", tSeb);
  const mio = r.datos.find((p) => p.id === P6);
  verificar("la ficha trae ronda 2", mio?.ronda === 2);
  verificar("las observaciones de la ronda en curso siguen ocultas", mio?.observaciones.length === 0, JSON.stringify(mio?.observaciones));
  verificar(
    "trae las observaciones de la ronda 1",
    mio?.observaciones_anteriores.length === 1 && mio.observaciones_anteriores[0].ronda === 1 && mio.observaciones_anteriores[0].dictamen === "no_aprobado",
    JSON.stringify(mio?.observaciones_anteriores),
  );
  verificar("trae las versiones sin la ruta del archivo", mio?.versiones.length === 2 && mio.versiones[1].tiene_archivo === true && !("archivo" in mio.versiones[1]), JSON.stringify(mio?.versiones));
  r = await llamar("GET", "/protocolos/mio", tRenata);
  verificar("la compañera ve lo mismo", r.datos.find((p) => p.id === P6)?.observaciones_anteriores.length === 1);

  // Descarga de versiones.
  r = await llamar("GET", `/protocolos/${P6}/versiones/2/archivo`, tSeb);
  verificar("descarga el documento de la ronda 2", r.status === 200 && Buffer.isBuffer(r.datos) && r.datos.toString().startsWith("%PDF"), String(r.status));
  r = await llamar("GET", `/protocolos/${P6}/versiones/2/archivo`, tHector);
  verificar("el sinodal también puede descargarlo", r.status === 200);
  r = await llamar("GET", `/protocolos/${P6}/versiones/1/archivo`, tSeb);
  verificar("la ronda 1 no tiene documento (404)", r.status === 404, JSON.stringify(r.datos));
  r = await llamar("GET", `/protocolos/${P6}/versiones/2/archivo`, tJon);
  verificar("otro alumno no lo descarga (403)", r.status === 403, String(r.status));

  // El sinodal que rechazó ve su evaluación anterior.
  r = await llamar("GET", "/protocolos/por-evaluar", tHector);
  const paraHector = r.datos.find((p) => p.id === P6);
  verificar("el sinodal está pendiente otra vez", paraHector?.mi_evaluacion === null);
  verificar("ve su evaluación anterior", paraHector?.mi_evaluacion_anterior?.dictamen === "no_aprobado" && paraHector.mi_evaluacion_anterior.ronda === 1, JSON.stringify(paraHector?.mi_evaluacion_anterior));
  verificar("ve las versiones", paraHector?.versiones.length === 2);
  verificar("no ve las observaciones de otros sinodales", !("observaciones_anteriores" in (paraHector ?? {})));
}

console.log("C. ronda 2 aprobada");
if (SEC.includes("C")) {
  const r = await llamar("POST", `/protocolos/${P6}/evaluacion`, tHector, { dictamen: "aprobado" });
  verificar("el último sinodal aprueba (201)", r.status === 201, JSON.stringify(r.datos));
  verificar("con los tres aprobando queda aprobado", (await protocolo(P6)).estado === "aprobado");
  const [bit] = await q("SELECT detalle FROM bitacora WHERE accion = 'dictamen_protocolo' AND entidad_id = $1 ORDER BY id DESC LIMIT 1", [P6]);
  verificar("la bitácora registra dictamen y ronda", bit?.detalle?.dictamen === "aprobado" && bit.detalle.ronda === 2, JSON.stringify(bit));
}

console.log("D. ronda 2 con rechazo: baja");
if (SEC.includes("D")) {
  const emm = await idDe("emmanuel.barrera@alumno.ipn.mx");
  const francisco = await idDe("francisco.cabanas@ipn.mx");
  const claudia = await idDe("claudia.espinoza@ipn.mx");
  const [solT] = await q(
    `INSERT INTO solicitudes_cambio_titulo (protocolo_id, solicitante_id, titulo_anterior, titulo_propuesto, motivo, constancia_archivo)
     SELECT id, alumno_id, titulo, 'Título pendiente de prueba', 'motivo', 'no-existe.pdf' FROM protocolos WHERE id = $1 RETURNING id`,
    [P7],
  );
  const [solD] = await q(
    `INSERT INTO solicitudes_cambio_director (protocolo_id, solicitante_id, director_saliente_id, director_propuesto_id, motivo, constancia_archivo)
     VALUES ($1, $2, $3, $4, 'motivo', 'no-existe.pdf') RETURNING id`,
    [P7, emm, francisco, claudia],
  );
  let r = await llamar("POST", `/protocolos/${P7}/evaluacion`, tArturo, { dictamen: "no_aprobado", observaciones: "Sigue sin definirse la evaluación." });
  verificar("un sinodal rechaza en la ronda 2 (201)", r.status === 201, JSON.stringify(r.datos));
  verificar("el protocolo pasa a baja", (await protocolo(P7)).estado === "baja");
  const [bit] = await q("SELECT detalle FROM bitacora WHERE accion = 'dictamen_protocolo' AND entidad_id = $1 ORDER BY id DESC LIMIT 1", [P7]);
  verificar("la bitácora registra no aprobado, ronda 2 y baja", bit?.detalle?.dictamen === "no_aprobado" && bit.detalle.ronda === 2 && bit.detalle.estado === "baja", JSON.stringify(bit));
  const [t] = await q("SELECT estado, observaciones_resolucion FROM solicitudes_cambio_titulo WHERE id = $1", [solT.id]);
  verificar("se cierra la solicitud de cambio de título", t.estado === "rechazada" && /baja/.test(t.observaciones_resolucion ?? ""), JSON.stringify(t));
  const [d] = await q("SELECT estado, observaciones_resolucion FROM solicitudes_cambio_director WHERE id = $1", [solD.id]);
  verificar("se cierra la solicitud de cambio de director", d.estado === "rechazada" && /baja/.test(d.observaciones_resolucion ?? ""), JSON.stringify(d));
  const autom = await q(
    `SELECT accion FROM bitacora WHERE (accion, entidad_id) IN (('rechazar_cambio_titulo', $1), ('rechazar_cambio_director', $2))
        AND usuario_id IS NULL AND (detalle->>'automatica')::boolean`,
    [solT.id, solD.id],
  );
  verificar("ambos cierres quedan en la bitácora como automáticos", autom.length === 2, JSON.stringify(autom));
  r = await llamar("GET", "/protocolos/mio", tEmm);
  const mio = r.datos.find((p) => p.id === P7);
  verificar("el alumno ve la baja y las observaciones", mio?.estado === "baja" && mio.observaciones.some((o) => o.dictamen === "no_aprobado"), JSON.stringify(mio?.observaciones));
  r = await llamar("POST", `/protocolos/${P7}/reenvio`, tEmm, formulario({ resumen: "Otra oportunidad" }));
  verificar("tras la baja no se reenvía (409)", r.status === 409, JSON.stringify(r.datos));
  const f = formulario({ titulo_propuesto: "Título tras la baja", motivo: "prueba", constancia: pdf("constancia.pdf") });
  r = await llamar("POST", "/cambios-titulo", tEmm, f);
  verificar("tras la baja no se pide cambio de título (409)", r.status === 409, JSON.stringify(r.datos));

  // Tras la baja el alumno puede registrar otro protocolo.
  const roberto = await idDe("roberto.mendoza@ipn.mx");
  r = await llamar(
    "POST",
    "/protocolos",
    tAndres,
    formulario({ titulo: "Nuevo protocolo tras la baja", resumen: "Objetivo nuevo.", directores: String(roberto), visto_bueno: pdf("visto-bueno.pdf") }),
  );
  verificar("el alumno con baja registra uno nuevo (201)", r.status === 201, JSON.stringify(r.datos));
  if (r.status === 201) {
    const [nuevo] = await q("SELECT visto_bueno_archivo FROM protocolos WHERE id = $1", [r.datos.id]);
    creados.push(nuevo.visto_bueno_archivo);
    await q("DELETE FROM protocolos WHERE id = $1", [r.datos.id]);
  }
}

console.log("E. cambio de título y sustitución de sinodales");
if (SEC.includes("E")) {
  const adriana = await idDe("adriana.peralta@ipn.mx");
  const gabriela = await idDe("gabriela.rincon@ipn.mx");
  const patricia = await idDe("patricia.guzman@ipn.mx");
  const sandra = await idDe("sandra.diaz@ipn.mx");
  const pedirYAprobar = async (titulo) => {
    const s = await llamar("POST", "/cambios-titulo", tDiego, formulario({ titulo_propuesto: titulo, motivo: "prueba", constancia: pdf("constancia.pdf") }));
    if (s.status !== 201) return { solicitud: s };
    solicitudesCreadas.push(s.datos.id);
    const a = await llamar("PATCH", `/cambios-titulo/${s.datos.id}`, tEjec, { decision: "aprobada" });
    return { solicitud: s, aprobacion: a };
  };

  // Ronda 1 en evaluación: el cambio de título reinicia todo y no cambia la ronda.
  let { solicitud, aprobacion } = await pedirYAprobar("Detección de neumonía con redes convolucionales");
  verificar("aprueba un cambio de título en evaluación (200)", aprobacion?.status === 200, JSON.stringify(solicitud.datos));
  let p = await protocolo(P4);
  verificar("en evaluación conserva estado y ronda 1", p.estado === "en_evaluacion" && p.ronda === 1, JSON.stringify(p));
  let sin = await sinodalesDe(P4);
  verificar("cambios-titulo sigue reiniciando todo (también la aprobación)", Object.values(sin).every((d) => d === null), JSON.stringify(sin));
  let hist = await q("SELECT docente_id, ronda, solicitud_id FROM protocolo_evaluaciones_historial WHERE protocolo_id = $1", [P4]);
  verificar("la aprobación se archiva con ronda 1 y su solicitud", hist.length === 1 && hist[0].docente_id === adriana && hist[0].ronda === 1 && hist[0].solicitud_id === solicitud.datos.id, JSON.stringify(hist));
  verificar("sin pasar a ronda 2 no se crean versiones", (await q("SELECT 1 FROM protocolo_versiones WHERE protocolo_id = $1", [P4])).length === 0);

  // No aprobado: el cambio de título aprobado cuenta como el reenvío.
  let r = await llamar("POST", `/protocolos/${P4}/evaluacion`, tGabriela, { dictamen: "no_aprobado", observaciones: "El título no refleja el alcance." });
  verificar("queda no aprobado", r.status === 201 && (await protocolo(P4)).estado === "no_aprobado", JSON.stringify(r.datos));
  const tituloRonda1 = (await protocolo(P4)).titulo;
  const s = await llamar("POST", "/cambios-titulo", tDiego, formulario({ titulo_propuesto: "Detección de neumonía en radiografías de tórax", motivo: "prueba", constancia: pdf("constancia.pdf") }));
  verificar("solicita el cambio de título (201)", s.status === 201, JSON.stringify(s.datos));
  if (s.status === 201) solicitudesCreadas.push(s.datos.id);
  r = await llamar("POST", `/protocolos/${P4}/reenvio`, tDiego, formulario({ resumen: "Resumen corregido" }));
  verificar(
    "con una solicitud de título pendiente no se reenvía (409) y lo explica",
    r.status === 409 && r.datos.error === "Tienes una solicitud de cambio de título pendiente; la CATT debe resolverla antes de reenviar",
    JSON.stringify(r.datos),
  );
  aprobacion = await llamar("PATCH", `/cambios-titulo/${s.datos.id}`, tEjec, { decision: "aprobada" });
  verificar("aprueba el cambio sobre el no aprobado (200)", aprobacion.status === 200, JSON.stringify(aprobacion.datos));
  p = await protocolo(P4);
  verificar("pasa a la ronda 2 en evaluación", p.estado === "en_evaluacion" && p.ronda === 2, JSON.stringify(p));
  sin = await sinodalesDe(P4);
  verificar("se reinician todas las evaluaciones", Object.values(sin).every((d) => d === null), JSON.stringify(sin));
  const vers = await q("SELECT ronda, titulo, archivo FROM protocolo_versiones WHERE protocolo_id = $1 ORDER BY ronda", [P4]);
  verificar(
    "versión 1 con el título evaluado y versión 2 con el nuevo, sin archivo",
    vers.length === 2 && vers[0].titulo === tituloRonda1 && vers[1].titulo === p.titulo && vers.every((v) => v.archivo === null),
    JSON.stringify(vers),
  );
  hist = await q("SELECT docente_id, ronda FROM protocolo_evaluaciones_historial WHERE protocolo_id = $1 AND docente_id = $2", [P4, gabriela]);
  verificar("el rechazo se archiva con ronda 1", hist.length === 1 && hist[0].ronda === 1, JSON.stringify(hist));
  r = await llamar("POST", `/protocolos/${P4}/reenvio`, tDiego, formulario({ resumen: "Otra corrección" }));
  verificar("después ya no se puede reenviar (409)", r.status === 409, JSON.stringify(r.datos));

  // PUT /:id/sinodales en la ronda 2: lo archivado guarda la ronda 2 y no se
  // muestra al alumno mientras no haya dictamen.
  r = await llamar("POST", `/protocolos/${P4}/evaluacion`, tGabriela, { dictamen: "aprobado", observaciones: "Corregido." });
  verificar("evalúa en la ronda 2 (201)", r.status === 201, JSON.stringify(r.datos));
  await q("UPDATE usuarios SET estado = 'revocada' WHERE id = $1", [gabriela]);
  r = await llamar("PUT", `/protocolos/${P4}/sinodales`, tSandra, { sinodales: [patricia, adriana, sandra] });
  verificar("sustituye a un sinodal en la ronda 2 (200)", r.status === 200, JSON.stringify(r.datos));
  const [h2] = await q("SELECT ronda, dictamen FROM protocolo_evaluaciones_historial WHERE protocolo_id = $1 AND docente_id = $2 AND ronda = 2", [P4, gabriela]);
  verificar("su evaluación se archiva con ronda 2", h2?.dictamen === "aprobado", JSON.stringify(h2));
  r = await llamar("GET", "/protocolos/mio", tDiego);
  const mio = r.datos.find((x) => x.id === P4);
  verificar(
    "el alumno ve solo lo archivado de la ronda 1",
    mio?.observaciones_anteriores.length > 0 && mio.observaciones_anteriores.every((o) => o.ronda === 1),
    JSON.stringify(mio?.observaciones_anteriores),
  );
  await q("UPDATE usuarios SET estado = 'activa' WHERE id = $1", [gabriela]);

  // Cambio de título en la ronda 2 en evaluación: reinicia todo, la ronda se queda en 2.
  r = await llamar("POST", `/protocolos/${P4}/evaluacion`, tAdriana, { dictamen: "aprobado" });
  verificar("otro sinodal aprueba en la ronda 2 (201)", r.status === 201, JSON.stringify(r.datos));
  ({ aprobacion } = await pedirYAprobar("Detección de neumonía en radiografías de tórax con CNN"));
  verificar("aprueba otro cambio de título (200)", aprobacion?.status === 200, JSON.stringify(aprobacion?.datos));
  p = await protocolo(P4);
  verificar("sigue en la ronda 2 en evaluación", p.estado === "en_evaluacion" && p.ronda === 2, JSON.stringify(p));
  sin = await sinodalesDe(P4);
  verificar("y vuelve a reiniciar todo", Object.values(sin).every((d) => d === null), JSON.stringify(sin));
  verificar("no agrega versiones", (await q("SELECT 1 FROM protocolo_versiones WHERE protocolo_id = $1", [P4])).length === 2);
}

for (const archivo of creados) fs.rmSync(path.join(DIR_PROTOCOLOS, archivo), { force: true });
verificar("la suite no deja archivos de protocolo", archivosSubidos() === subidosAlInicio, `${subidosAlInicio} -> ${archivosSubidos()}`);
if (solicitudesCreadas.length) {
  const docs = await q("SELECT constancia_archivo, protocolo_archivo FROM solicitudes_cambio_titulo WHERE id = ANY($1)", [solicitudesCreadas]);
  for (const d of docs) {
    for (const archivo of [d.constancia_archivo, d.protocolo_archivo].filter(Boolean)) {
      fs.rmSync(path.join(DIR_CAMBIOS_TITULO, archivo), { force: true });
    }
  }
}
verificar("ni constancias de cambio de título", archivosCambiosTitulo() === cambiosTituloAlInicio, `${cambiosTituloAlInicio} -> ${archivosCambiosTitulo()}`);

console.log(`\n${ok} verificaciones correctas, ${fallos} fallas`);
await pool.end();
process.exit(fallos ? 1 : 0);
