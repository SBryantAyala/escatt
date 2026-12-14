import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

// Módulo 3, parte 4: etapas del TT en el Calendario, entrega y validación de la
// documentación, visto bueno del director y vencimiento automático
// (HU-M3-09, 06, 07, 08 y 10). Corre contra la base de pruebas recién sembrada
// (ver docs/pruebas.md). Importa el módulo de vencimiento y lo llama directo, así
// que necesita las mismas variables PG* que la API. Lo que crea lo deshace en
// el finally: filas, bitácora, calendario y los PDF de prueba.
//   A. Calendario    B. estados e índice    C. subida    D. fecha límite
//   E. validación    F. descarga            G. visto bueno
//   H. vencimiento   I. resolución          J. baja

const SEC = process.env.SECCIONES || "ABCDEFGHIJ";
const BASE = process.env.API_URL || "http://localhost:3000/api";
const pool = new pg.Pool({
  host: process.env.PGHOST || "localhost",
  port: Number(process.env.PGPORT) || 5432,
  user: process.env.PGUSER || "escatt",
  password: process.env.PGPASSWORD || "escatt_dev",
  database: process.env.PGDATABASE || "escatt",
});
const DIR_PDF = process.env.TT_DOCUMENTOS_DIR
  ? path.resolve(process.env.TT_DOCUMENTOS_DIR)
  : path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "uploads", "trabajos-terminales");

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
  const datos = tipo.includes("application/json") ? await r.json() : Buffer.from(await r.arrayBuffer());
  return { status: r.status, datos, tipo };
}
const hoy = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Mexico_City" }).format(new Date());
const sumar = (f, d) => new Date(new Date(`${f}T00:00:00Z`).getTime() + d * 86400000).toISOString().slice(0, 10);

const idPorTitulo = async (titulo) => (await q("SELECT id FROM protocolos WHERE titulo = $1", [titulo]))[0].id;
const idDe = async (correo) => (await q("SELECT id FROM usuarios WHERE correo = $1", [correo]))[0].id;
const estadoProtocolo = (id, estado) =>
  q("UPDATE protocolos SET estado = $2, academia_id = COALESCE(academia_id, (SELECT academia_id FROM protocolos WHERE titulo LIKE 'Análisis de series%')) WHERE id = $1", [id, estado]);
const estadoTT = async (id) => (await q("SELECT estado FROM trabajos_terminales WHERE id = $1", [id]))[0]?.estado;
const accionesBitacora = async (accion, entidadId) =>
  q("SELECT usuario_id, detalle FROM bitacora WHERE accion = $1 AND entidad_id = $2 ORDER BY id", [accion, entidadId]);

// PDF mínimo pero íntegro (cabecera y marca de fin); `marca` los hace distintos.
const pdf = (marca) => Buffer.from(`%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n% ${marca}\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n`);
function formulario(reporte, acuse) {
  const fd = new FormData();
  if (reporte) fd.append("reporte", new Blob([reporte], { type: "application/pdf" }), "reporte-firmado.pdf");
  if (acuse) fd.append("acuse", new Blob([acuse], { type: "application/pdf" }), "acuse-firmado.pdf");
  return fd;
}

const tEjecutivo = await login("karla.islas@ipn.mx", "PersonalDemo1");
const tAuxiliar = await login("martin.rangel@ipn.mx", "PersonalDemo1");
const tConsulta = await login("rosamaria.beltran@ipn.mx", "PersonalDemo1");
const tAdmin = await login("admin.escatt@ipn.mx", "AdminDemo1");
const tRoberto = await login("roberto.mendoza@ipn.mx", "DocenteDemo1"); // director de P1 y P4
const tPatricia = await login("patricia.guzman@ipn.mx", "DocenteDemo1"); // director de P1 y P5
const tAdriana = await login("adriana.peralta@ipn.mx", "DocenteDemo1"); // director de P2
const tMariaJose = await login("mariajose.cornejo@alumno.ipn.mx", "AlumnoDemo1"); // P5, individual
const tDiego = await login("diego.torres@alumno.ipn.mx", "AlumnoDemo1"); // P4, equipo de 3
const tLuis = await login("luisfernando.aguilar@alumno.ipn.mx", "AlumnoDemo1"); // P4, compañero
const tAlejandra = await login("alejandra.reyes@alumno.ipn.mx", "AlumnoDemo1"); // P1
const tXimena = await login("ximena.bautista@alumno.ipn.mx", "AlumnoDemo1"); // P2

const P1 = await idPorTitulo("Plataforma web para el seguimiento de trabajos terminales");
const P2 = await idPorTitulo("Tablero de indicadores de deserción escolar");
const P3 = await idPorTitulo("Aplicación móvil para la gestión de laboratorios");
const P4 = await idPorTitulo("Clasificación de imágenes médicas con redes convolucionales");
const P5 = await idPorTitulo("Análisis de series de tiempo para consumo energético");
const P7 = await idPorTitulo("Recomendador de rutas de transporte público");

// Estado inicial, para dejar todo como estaba.
const protocolosTocados = [P1, P2, P3, P4, P7];
const inicial = Object.fromEntries(
  (await q("SELECT id, estado, academia_id FROM protocolos WHERE id = ANY($1)", [protocolosTocados])).map((p) => [p.id, p]),
);
const maxTT = Number((await q("SELECT coalesce(max(id), 0) AS n FROM trabajos_terminales"))[0].n);
const maxBitacora = Number((await q("SELECT coalesce(max(id), 0) AS n FROM bitacora"))[0].n);
const periodosCalendario = (await q("SELECT periodo FROM calendario_periodo")).map((r) => r.periodo);

// Periodos de la prueba: ABIERTO con fecha límite futura, VENCIDO con la fecha
// límite en el pasado (se fija por SQL) y SIN_FECHA sin calendario publicado.
const ABIERTO = "2026-2";
const VENCIDO = "2027-1";
const SIN_FECHA = "2027-2";

const ETAPAS_PROTOCOLO = ["propuestas", "platica", "registro", "asignacion_sinodales", "evaluacion_1", "dictamenes_1", "registro_reestructurados", "evaluacion_2", "dictamenes_2"];
const protocoloEtapas = () => ETAPAS_PROTOCOLO.map((etapa, i) => ({ etapa, inicio: sumar(hoy, 1 + 2 * i), fin: sumar(hoy, 2 + 2 * i) }));
async function publicar(periodo, extra = []) {
  let r = await llamar("PUT", `/calendario/${periodo}`, tEjecutivo, { actividades: [...protocoloEtapas(), ...extra] });
  if (r.status !== 200) return r;
  return llamar("POST", `/calendario/${periodo}/publicar`, tEjecutivo);
}
const alta = (protocoloId, periodo) => llamar("POST", "/trabajos-terminales", tEjecutivo, { protocolo_id: protocoloId, periodo });
const subir = (ttId, token, reporte = pdf("reporte"), acuse = pdf("acuse")) => llamar("POST", `/trabajos-terminales/${ttId}/entrega`, token, formulario(reporte, acuse));
const mioDe = async (token, ttId) => (await llamar("GET", "/trabajos-terminales/mio", token)).datos.find((t) => t.id === ttId);
const ultimaEntrega = async (ttId) => (await q("SELECT * FROM trabajos_terminales_entregas WHERE tt_id = $1 ORDER BY numero DESC LIMIT 1", [ttId]))[0];

const { vencerTTsIncumplidos } = await import("../src/lib/vencimiento-tt.js");

let tt5 = null; // P5, individual, periodo ABIERTO: flujo principal
let tt4 = null; // P4, equipo de tres, periodo ABIERTO
let ttVencido = null; // P1, periodo VENCIDO
let ttSinFecha = null; // P2, periodo SIN_FECHA

try {
  await estadoProtocolo(P1, "aprobado");
  await estadoProtocolo(P2, "aprobado");
  await estadoProtocolo(P3, "aprobado");
  await estadoProtocolo(P4, "aprobado");
  await estadoProtocolo(P7, "aprobado");

  if (SEC.includes("A")) {
    console.log("A. Etapas del TT en el Calendario (HU-M3-09)");
    const tt = [
      { etapa: "publicacion_grupos", inicio: sumar(hoy, 3), fin: sumar(hoy, 5) },
      { etapa: "entrega_reporte_acuse", inicio: hoy, fin: sumar(hoy, 30), nota: "Fecha límite de la entrega" },
      { etapa: "calificaciones_seguimiento", inicio: sumar(hoy, 31), fin: sumar(hoy, 33) },
      { etapa: "presentaciones_ordinarias", inicio: sumar(hoy, 10), fin: sumar(hoy, 20) }, // antes que la entrega: sin orden impuesto
      { etapa: "presentaciones_extraordinarias", inicio: sumar(hoy, 40), fin: sumar(hoy, 45) },
      { etapa: "calificaciones_finales", inicio: sumar(hoy, 46), fin: sumar(hoy, 48) },
    ];
    for (const [rol, token] of [["catt_auxiliar", tAuxiliar], ["catt_consulta", tConsulta], ["docente", tRoberto], ["alumno", tMariaJose]]) {
      const r = await llamar("PUT", `/calendario/${ABIERTO}`, token, { actividades: tt });
      verificar(`${rol} no edita las etapas del TT (403)`, r.status === 403);
    }
    let r = await llamar("PUT", `/calendario/${ABIERTO}`, tEjecutivo, { actividades: [...protocoloEtapas(), { etapa: "etapa_inventada", inicio: hoy, fin: hoy }] });
    verificar("una etapa fuera del catálogo se rechaza (400)", r.status === 400);
    r = await llamar("PUT", `/calendario/${ABIERTO}`, tEjecutivo, { actividades: [...protocoloEtapas(), { etapa: "entrega_reporte_acuse", inicio: sumar(hoy, 5), fin: hoy }] });
    verificar("fin anterior al inicio en una etapa del TT (400)", r.status === 400);
    r = await llamar("PUT", `/calendario/${ABIERTO}`, tEjecutivo, { actividades: [...protocoloEtapas(), ...tt, tt[0]] });
    verificar("etapa del TT repetida (400)", r.status === 400);
    r = await llamar("PUT", `/calendario/${ABIERTO}`, tEjecutivo, { actividades: [...protocoloEtapas(), ...tt] });
    verificar("el borrador acepta las seis etapas del TT (200)", r.status === 200 && r.datos.actividades.length === 15, JSON.stringify(r.datos).slice(0, 200));
    r = await llamar("POST", `/calendario/${ABIERTO}/publicar`, tEjecutivo);
    verificar("se publica con las nueve del protocolo y las del TT (200)", r.status === 200 && r.datos.publicado_en, JSON.stringify(r.datos).slice(0, 200));
    r = await llamar("GET", `/calendario?periodo=${ABIERTO}`, tMariaJose);
    const etapas = r.datos.actividades?.map((a) => a.etapa) ?? [];
    verificar("el alumno ve las etapas del TT, después de las del protocolo y en su orden",
      etapas.length === 15 && etapas.slice(9).join() === "publicacion_grupos,entrega_reporte_acuse,calificaciones_seguimiento,presentaciones_ordinarias,presentaciones_extraordinarias,calificaciones_finales",
      etapas.join());
    verificar("la fecha límite sale del Calendario tal como se capturó",
      r.datos.actividades?.find((a) => a.etapa === "entrega_reporte_acuse")?.fin === sumar(hoy, 30));

    const ruta = (etapa, periodo = ABIERTO) => `/calendario/${periodo}/etapas/${etapa}`;
    r = await llamar("PATCH", ruta("entrega_reporte_acuse"), tAuxiliar, { inicio: hoy, fin: sumar(hoy, 20) });
    verificar("el auxiliar no corrige la fecha límite (403)", r.status === 403);
    r = await llamar("PATCH", ruta("entrega_reporte_acuse"), tEjecutivo, { inicio: hoy, fin: sumar(hoy, 40), nota: "Se amplió" });
    verificar("el ejecutivo corrige la fecha límite aunque la etapa ya empezó (200)", r.status === 200 && r.datos.actividades.find((a) => a.etapa === "entrega_reporte_acuse").fin === sumar(hoy, 40), JSON.stringify(r.datos).slice(0, 200));
    verificar("la corrección queda en bitácora con el valor anterior y el nuevo",
      (await q("SELECT detalle FROM bitacora WHERE accion = 'corregir_calendario' AND id > $1 AND detalle->>'etapa' = 'entrega_reporte_acuse'", [maxBitacora]))
        .some((b) => b.detalle.anterior.fin === sumar(hoy, 30) && b.detalle.nuevo.fin === sumar(hoy, 40)));
    await llamar("PATCH", ruta("entrega_reporte_acuse"), tEjecutivo, { inicio: hoy, fin: sumar(hoy, 30) });
    r = await llamar("PATCH", ruta("entrega_reporte_acuse"), tEjecutivo, { inicio: hoy, fin: sumar(hoy, -1) });
    verificar("un fin en el pasado no se acepta (400)", r.status === 400);
    r = await llamar("PATCH", ruta("entrega_reporte_acuse"), tEjecutivo, { inicio: sumar(hoy, 9), fin: sumar(hoy, 3) });
    verificar("fin anterior al inicio (400)", r.status === 400);
    r = await llamar("PATCH", ruta("etapa_inventada"), tEjecutivo, { inicio: hoy, fin: hoy });
    verificar("etapa fuera del catálogo en la corrección (400)", r.status === 400);
    r = await llamar("PATCH", `/calendario/${SIN_FECHA}/etapas/entrega_reporte_acuse`, tEjecutivo, { inicio: hoy, fin: sumar(hoy, 9) });
    verificar("un periodo sin calendario publicado no admite correcciones (409)", r.status === 409);

    // Un calendario publicado sin etapas del TT puede recibirlas después.
    r = await publicar(VENCIDO);
    verificar("un calendario se publica sin las etapas del TT (200)", r.status === 200);
    r = await llamar("PATCH", ruta("entrega_reporte_acuse", VENCIDO), tEjecutivo, { inicio: hoy, fin: sumar(hoy, 15) });
    verificar("las etapas del TT se agregan después de publicar (200)", r.status === 200 && r.datos.actividades.some((a) => a.etapa === "entrega_reporte_acuse"), JSON.stringify(r.datos).slice(0, 200));
    verificar("agregarla queda en bitácora",
      (await q("SELECT 1 FROM bitacora WHERE accion = 'agregar_etapa_calendario' AND id > $1 AND detalle->>'periodo' = $2", [maxBitacora, VENCIDO])).length === 1);
    await q("UPDATE calendario_actividades SET inicio = $2, fin = $3 WHERE periodo = $1 AND etapa = 'entrega_reporte_acuse'", [VENCIDO, sumar(hoy, -10), sumar(hoy, -1)]);
    r = await llamar("PATCH", ruta("entrega_reporte_acuse", VENCIDO), tEjecutivo, { inicio: hoy, fin: sumar(hoy, 15) });
    verificar("una etapa del TT que ya terminó no se reabre (409)", r.status === 409);
    r = await llamar("PATCH", ruta("platica"), tEjecutivo, { inicio: sumar(hoy, 40), fin: sumar(hoy, 41) });
    verificar("las etapas del protocolo conservan sus reglas (409 si ya inició o 400 si rompe el orden)", [400, 409].includes(r.status), String(r.status));
  }

  if (SEC.includes("B")) {
    console.log("B. Estados del TT y etapa liberada");
    let r = await alta(P5, ABIERTO);
    verificar("alta de P5 en el periodo con calendario (201)", r.status === 201 && r.datos.estado === "inscrito", JSON.stringify(r.datos));
    tt5 = r.datos;
    r = await alta(P4, ABIERTO);
    tt4 = r.datos;
    verificar("alta del equipo de tres (201)", r.status === 201);
    r = await alta(P1, VENCIDO);
    ttVencido = r.datos;
    verificar("alta en el periodo con fecha límite pasada (201)", r.status === 201);
    r = await alta(P2, SIN_FECHA);
    ttSinFecha = r.datos;
    verificar("alta en el periodo sin calendario (201)", r.status === 201);
    verificar("la ficha trae la fecha límite del Calendario", tt5.fecha_limite_entrega === sumar(hoy, 30) && tt5.puede_entregar === true, JSON.stringify(tt5));
    verificar("sin calendario publicado la fecha límite es null y no se bloquea", ttSinFecha.fecha_limite_entrega === null && ttSinFecha.puede_entregar === true);

    // Los diecisiete estados del modelo caben en la restricción; uno inventado no.
    const modelo = ["inscrito", "documentacion_entregada", "listo_para_presentar", "programado", "en_evaluacion", "calificacion_registrada", "aprobado", "no_acreditado_ordinario", "solicita_extraordinario", "evaluacion_extraordinaria", "reprobado_definitivo", "pendiente_documentos", "concluido", "reprobado_incumplimiento", "requiere_nuevo_protocolo", "requiere_ttr"];
    const cliente = await pool.connect();
    let aceptados = 0;
    try {
      await cliente.query("BEGIN");
      for (const e of modelo) {
        await cliente.query("SAVEPOINT s");
        try {
          await cliente.query("UPDATE trabajos_terminales SET estado = $2 WHERE id = $1", [tt5.id, e]);
          aceptados += 1;
        } catch {
          // no cabe
        }
        await cliente.query("ROLLBACK TO SAVEPOINT s");
      }
      await cliente.query("SAVEPOINT s");
      let inventado = false;
      try {
        await cliente.query("UPDATE trabajos_terminales SET estado = 'inventado' WHERE id = $1", [tt5.id]);
        inventado = true;
      } catch {
        // esperado
      }
      verificar("un estado fuera del modelo no cabe en la restricción", !inventado);
    } finally {
      await cliente.query("ROLLBACK");
      cliente.release();
    }
    verificar("la restricción acepta los estados del modelo, incluidos los del Módulo 4", aceptados === modelo.length, `${aceptados}/${modelo.length}`);
    verificar("el estado baja también cabe", (await q("SELECT pg_get_constraintdef(oid) AS d FROM pg_constraint WHERE conname = 'trabajos_terminales_estado_check'"))[0].d.includes("'baja'"));

    // Estados activos y etapa liberada.
    r = await alta(P5, ABIERTO);
    verificar("con el TT inscrito el equipo no puede dar de alta otro (409)", r.status === 409);
    await q("UPDATE trabajos_terminales SET estado = 'documentacion_entregada' WHERE id = $1", [tt5.id]);
    r = await alta(P5, ABIERTO);
    verificar("con la documentación entregada el TT sigue activo (409)", r.status === 409 && /activo/.test(r.datos.error), JSON.stringify(r.datos));
    await q("UPDATE trabajos_terminales SET estado = 'listo_para_presentar' WHERE id = $1", [tt5.id]);
    r = await alta(P5, ABIERTO);
    verificar("listo para presentar sigue activo (409)", r.status === 409 && /activo/.test(r.datos.error));
    let duplicado = null;
    try {
      await q("INSERT INTO trabajos_terminales (protocolo_id, etapa, periodo, estado) VALUES ($1, 'TT-I', $2, 'inscrito')", [P5, ABIERTO]);
    } catch (e) {
      duplicado = e.code;
    }
    verificar("el índice único impide duplicar la etapa de un TT en listo para presentar", duplicado === "23505", String(duplicado));
    await q("UPDATE trabajos_terminales SET estado = 'reprobado_incumplimiento', incumplimiento_en = now(), incumplimiento_motivo = 'prueba' WHERE id = $1", [tt5.id]);
    const sinTT = await llamar("GET", "/trabajos-terminales/aprobados-sin-tt", tEjecutivo);
    verificar("un TT reprobado por incumplimiento devuelve el protocolo a «aprobados sin TT»", sinTT.datos.some((p) => p.protocolo_id === P5));
    r = await alta(P5, ABIERTO);
    verificar("reprobado por incumplimiento libera la etapa: se puede inscribir de nuevo (201)", r.status === 201, JSON.stringify(r.datos));
    const nuevo5 = r.datos;
    await q("UPDATE trabajos_terminales SET estado = 'baja', baja_motivo = 'prueba', baja_en = now() WHERE id = $1", [nuevo5.id]);
    await q("UPDATE trabajos_terminales SET estado = 'inscrito', incumplimiento_en = NULL, incumplimiento_motivo = NULL WHERE id = $1", [tt5.id]);
    verificar("restaurado el TT de prueba, la etapa tiene un solo TT vigente",
      Number((await q("SELECT count(*) AS n FROM trabajos_terminales WHERE protocolo_id = $1 AND etapa = 'TT-I' AND estado NOT IN ('baja','reprobado_incumplimiento')", [P5]))[0].n) === 1);
  }

  if (SEC.includes("C")) {
    console.log("C. Subida del reporte y el acuse (HU-M3-06)");
    const ruta = `/trabajos-terminales/${tt5.id}/entrega`;
    let r = await llamar("POST", ruta, null, formulario(pdf("a"), pdf("b")));
    verificar("sin sesión (401)", r.status === 401);
    for (const [rol, token] of [["catt_ejecutivo", tEjecutivo], ["catt_auxiliar", tAuxiliar], ["docente", tPatricia], ["admin_sistema", tAdmin]]) {
      r = await subir(tt5.id, token);
      verificar(`${rol} no sube la documentación (403)`, r.status === 403);
    }
    r = await subir(tt5.id, tDiego);
    verificar("un alumno ajeno al equipo no puede subir (404)", r.status === 404, JSON.stringify(r.datos));
    r = await llamar("POST", "/trabajos-terminales/999999/entrega", tMariaJose, formulario(pdf("a"), pdf("b")));
    verificar("un TT inexistente (404)", r.status === 404);
    r = await llamar("POST", "/trabajos-terminales/abc/entrega", tMariaJose, formulario(pdf("a"), pdf("b")));
    verificar("id inválido (400)", r.status === 400);
    verificar("ninguna carga rechazada cambió el estado ni guardó archivos", (await estadoTT(tt5.id)) === "inscrito" && !(await ultimaEntrega(tt5.id)));

    r = await subir(tt5.id, tMariaJose, pdf("solo reporte"), null);
    verificar("falta el acuse (400)", r.status === 400 && /acuse/.test(r.datos.error), JSON.stringify(r.datos));
    r = await subir(tt5.id, tMariaJose, null, pdf("solo acuse"));
    verificar("falta el reporte (400)", r.status === 400 && /reporte/.test(r.datos.error));
    r = await subir(tt5.id, tMariaJose, Buffer.alloc(0), pdf("b"));
    verificar("un archivo vacío se rechaza (400)", r.status === 400, JSON.stringify(r.datos));
    r = await subir(tt5.id, tMariaJose, Buffer.from("Esto es texto, no un PDF.\n%%EOF\n"), pdf("b"));
    verificar("un archivo que no es PDF se rechaza aunque se llame .pdf (400)", r.status === 400 && /PDF/.test(r.datos.error), JSON.stringify(r.datos));
    r = await subir(tt5.id, tMariaJose, pdf("a"), Buffer.from("PK\u0003\u0004 zip disfrazado"));
    verificar("el acuse que no es PDF se rechaza (400)", r.status === 400 && /acuse/.test(r.datos.error));
    r = await subir(tt5.id, tMariaJose, Buffer.from("%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\n"), pdf("b"));
    verificar("un PDF truncado, sin marca de fin, se rechaza como dañado (400)", r.status === 400 && /dañado/.test(r.datos.error), JSON.stringify(r.datos));
    const grande = Buffer.concat([pdf("grande"), Buffer.alloc(10 * 1024 * 1024)]);
    r = await subir(tt5.id, tMariaJose, grande, pdf("b"));
    verificar("un PDF de más de 10 MB se rechaza (400)", r.status === 400 && /10 MB/.test(r.datos.error), JSON.stringify(r.datos));
    verificar("ninguna validación fallida dejó entregas ni cambió el estado", (await estadoTT(tt5.id)) === "inscrito" && !(await ultimaEntrega(tt5.id)));
    const antesArchivos = fs.existsSync(DIR_PDF) ? fs.readdirSync(DIR_PDF).length : 0;

    const reporte = pdf("reporte de María José");
    const acuse = pdf("acuse de María José");
    r = await subir(tt5.id, tMariaJose, reporte, acuse);
    verificar("una entrega válida se guarda (201)", r.status === 201 && r.datos.estado === "documentacion_entregada", JSON.stringify(r.datos).slice(0, 300));
    verificar("la ficha trae la entrega, sin aviso porque hay fecha límite", r.datos.entrega?.numero === 1 && r.datos.entrega.estado === "pendiente" && !r.datos.aviso);
    verificar("el nombre y el tamaño de los archivos quedan en los metadatos",
      r.datos.entrega?.reporte.nombre === "reporte-firmado.pdf" && r.datos.entrega.acuse.bytes === acuse.length);
    const e1 = await ultimaEntrega(tt5.id);
    verificar("los archivos están en disco, con nombre aleatorio y el mismo contenido",
      fs.readFileSync(path.join(DIR_PDF, e1.reporte_archivo)).equals(reporte) && fs.readFileSync(path.join(DIR_PDF, e1.acuse_archivo)).equals(acuse) && /^\d+-[0-9a-f-]{36}\.pdf$/.test(e1.reporte_archivo));
    verificar("se guardaron exactamente dos archivos nuevos", fs.readdirSync(DIR_PDF).length === antesArchivos + 2);
    const bit = await accionesBitacora("entregar_documentacion_tt", tt5.id);
    verificar("queda en bitácora con quién subió", bit.length === 1 && bit[0].usuario_id === (await idDe("mariajose.cornejo@alumno.ipn.mx")) && bit[0].detalle.numero === 1);
    r = await subir(tt5.id, tMariaJose);
    verificar("con la documentación ya entregada no se puede subir otra vez (409)", r.status === 409, JSON.stringify(r.datos));
    verificar("la entrega rechazada por estado no dejó filas de más", Number((await q("SELECT count(*) AS n FROM trabajos_terminales_entregas WHERE tt_id = $1", [tt5.id]))[0].n) === 1);

    // Un compañero de equipo también puede subir; las dos cargas a la vez no se duplican.
    const [a, b] = await Promise.all([subir(tt4.id, tDiego), subir(tt4.id, tLuis)]);
    verificar("dos integrantes suben a la vez: solo una entrega procede", [a.status, b.status].sort().join() === "201,409", `${a.status},${b.status}`);
    verificar("queda una sola entrega y no quedan archivos huérfanos de la carga que perdió",
      Number((await q("SELECT count(*) AS n FROM trabajos_terminales_entregas WHERE tt_id = $1", [tt4.id]))[0].n) === 1 &&
        fs.readdirSync(DIR_PDF).filter((n) => n.startsWith(`${tt4.id}-`)).length === 2);
    const mio = await mioDe(tLuis, tt4.id);
    verificar("el compañero ve la entrega en «mi TT»", mio?.estado === "documentacion_entregada" && mio.entrega?.numero === 1);
  }

  if (SEC.includes("D")) {
    console.log("D. Fecha límite del Calendario");
    // P2 está en un periodo sin calendario: se avisa y no se bloquea.
    let r = await subir(ttSinFecha.id, tXimena);
    verificar("sin fecha publicada la carga procede y avisa (201)", r.status === 201 && /fecha límite/.test(r.datos.aviso ?? ""), JSON.stringify(r.datos).slice(0, 300));
    verificar("sin fecha publicada el TT no expira", (await vencerTTsIncumplidos()).every((t) => t.id !== ttSinFecha.id) && (await estadoTT(ttSinFecha.id)) === "documentacion_entregada");
    // P1 está en el periodo con la fecha límite en el pasado.
    const ficha = await llamar("GET", "/trabajos-terminales", tEjecutivo);
    const fichaVencida = ficha.datos.find((t) => t.id === ttVencido.id);
    verificar("el TT con fecha límite pasada ya no admite entrega (puede_entregar = false)", fichaVencida?.estado === "reprobado_incumplimiento" || fichaVencida?.puede_entregar === false, JSON.stringify(fichaVencida)?.slice(0, 200));
    // Para probar el bloqueo puro de la carga, el TT debe seguir inscrito: se
    // pone el plazo de ayer y se intenta antes de que corra el vencimiento.
    await q("UPDATE trabajos_terminales SET estado = 'inscrito', incumplimiento_en = NULL, incumplimiento_motivo = NULL WHERE id = $1", [ttVencido.id]);
    r = await subir(ttVencido.id, tAlejandra);
    verificar("después de la fecha límite la carga se bloquea con un mensaje claro (409)", r.status === 409 && /fecha límite/.test(r.datos.error) && /cerrada/.test(r.datos.error), JSON.stringify(r.datos));
    verificar("la carga bloqueada no creó entrega", !(await ultimaEntrega(ttVencido.id)));
    // El último día todavía se puede subir: el límite es inclusivo.
    await q("UPDATE calendario_actividades SET fin = $2 WHERE periodo = $1 AND etapa = 'entrega_reporte_acuse'", [VENCIDO, hoy]);
    const f = await llamar("GET", "/trabajos-terminales/mio", tAlejandra);
    verificar("el día de la fecha límite todavía se puede entregar", f.datos.find((t) => t.id === ttVencido.id)?.puede_entregar === true);
    // Mover la fecha en el Calendario cambia el resultado sin tocar código.
    await q("UPDATE calendario_actividades SET fin = $2 WHERE periodo = $1 AND etapa = 'entrega_reporte_acuse'", [VENCIDO, sumar(hoy, -2)]);
    r = await subir(ttVencido.id, tAlejandra);
    verificar("con la fecha corrida al pasado se bloquea; con la del Calendario, no con una fija en código", r.status === 409);
    await q("UPDATE calendario_actividades SET fin = $2 WHERE periodo = $1 AND etapa = 'entrega_reporte_acuse'", [VENCIDO, sumar(hoy, 5)]);
    r = await subir(ttVencido.id, tAlejandra);
    verificar("al ampliar la fecha en el Calendario la misma carga procede (201)", r.status === 201, JSON.stringify(r.datos));
    await q("UPDATE trabajos_terminales SET estado = 'inscrito' WHERE id = $1", [ttVencido.id]);
    for (const x of await q("SELECT reporte_archivo AS a FROM trabajos_terminales_entregas WHERE tt_id = $1 UNION ALL SELECT acuse_archivo FROM trabajos_terminales_entregas WHERE tt_id = $1", [ttVencido.id])) {
      fs.rmSync(path.join(DIR_PDF, x.a), { force: true });
    }
    await q("DELETE FROM trabajos_terminales_entregas WHERE tt_id = $1", [ttVencido.id]);
    await q("UPDATE calendario_actividades SET fin = $2 WHERE periodo = $1 AND etapa = 'entrega_reporte_acuse'", [VENCIDO, sumar(hoy, -1)]);
  }

  if (SEC.includes("E")) {
    console.log("E. Validación de la CATT (HU-M3-07)");
    const e1 = await ultimaEntrega(tt5.id);
    const base = `/trabajos-terminales/${tt5.id}/entregas/${e1.id}`;
    for (const [rol, token] of [["catt_auxiliar", tAuxiliar], ["catt_consulta", tConsulta], ["docente", tPatricia], ["alumno", tMariaJose], ["admin_sistema", tAdmin]]) {
      let r = await llamar("POST", `${base}/aprobar`, token);
      verificar(`${rol} no aprueba (403)`, r.status === 403);
      r = await llamar("POST", `${base}/rechazar`, token, { motivo: "x" });
      verificar(`${rol} no rechaza (403)`, r.status === 403);
    }
    let r = await llamar("POST", `${base}/aprobar`, null);
    verificar("aprobar sin sesión (401)", r.status === 401);
    verificar("ninguna validación rechazada por rol cambió el TT", (await estadoTT(tt5.id)) === "documentacion_entregada");
    r = await llamar("POST", `${base}/rechazar`, tEjecutivo, {});
    verificar("rechazar sin motivo (400)", r.status === 400);
    r = await llamar("POST", `${base}/rechazar`, tEjecutivo, { motivo: "   " });
    verificar("rechazar con motivo en blanco (400)", r.status === 400);
    r = await llamar("POST", `${base}/rechazar`, tEjecutivo, { motivo: "x".repeat(501) });
    verificar("rechazar con motivo de más de 500 caracteres (400)", r.status === 400);
    r = await llamar("POST", `/trabajos-terminales/${tt5.id}/entregas/${e1.id + 999}/aprobar`, tEjecutivo);
    verificar("aprobar una entrega que no es la vigente (409)", r.status === 409);
    r = await llamar("POST", `/trabajos-terminales/999999/entregas/1/aprobar`, tEjecutivo);
    verificar("aprobar en un TT inexistente (404)", r.status === 404);
    r = await llamar("POST", `/trabajos-terminales/abc/entregas/1/aprobar`, tEjecutivo);
    verificar("id inválido (400)", r.status === 400);

    r = await llamar("POST", `${base}/rechazar`, tEjecutivo, { motivo: "Falta la firma del segundo director en la hoja 3. Vuelve a subir el reporte completo." });
    verificar("el ejecutivo rechaza con motivo (200) y el TT vuelve a inscrito", r.status === 200 && r.datos.estado === "inscrito", JSON.stringify(r.datos).slice(0, 300));
    verificar("la entrega queda rechazada con el motivo y quién la revisó",
      (await ultimaEntrega(tt5.id)).estado === "rechazada" && (await ultimaEntrega(tt5.id)).revisada_por === (await idDe("karla.islas@ipn.mx")));
    const bit = await accionesBitacora("rechazar_documentacion_tt", tt5.id);
    verificar("el rechazo queda en bitácora con el motivo", bit.length === 1 && /segundo director/.test(bit[0].detalle.motivo));
    const mio = await mioDe(tMariaJose, tt5.id);
    verificar("la alumna ve el motivo del rechazo y puede volver a entregar",
      mio.estado === "inscrito" && mio.puede_entregar === true && /segundo director/.test(mio.entrega.rechazo_motivo) && mio.entrega.estado === "rechazada");
    r = await llamar("POST", `${base}/aprobar`, tEjecutivo);
    verificar("una entrega ya rechazada no se puede aprobar (409)", r.status === 409);

    // Nueva carga: reemplaza a la anterior y el historial conserva las dos.
    r = await subir(tt5.id, tMariaJose, pdf("reporte corregido"), pdf("acuse corregido"));
    verificar("la entrega corregida se sube (201) como la entrega 2", r.status === 201 && r.datos.entrega.numero === 2 && r.datos.entregas_total === 2, JSON.stringify(r.datos).slice(0, 200));
    const hist = await llamar("GET", `/trabajos-terminales/${tt5.id}/entregas`, tEjecutivo);
    verificar("el historial conserva las dos entregas, la más reciente primero",
      hist.status === 200 && hist.datos.length === 2 && hist.datos[0].numero === 2 && hist.datos[1].estado === "rechazada" && /segundo director/.test(hist.datos[1].rechazo_motivo));
    verificar("los archivos de la entrega rechazada siguen en disco", fs.existsSync(path.join(DIR_PDF, e1.reporte_archivo)) && fs.existsSync(path.join(DIR_PDF, e1.acuse_archivo)));

    const e2 = await ultimaEntrega(tt5.id);
    r = await llamar("POST", `/trabajos-terminales/${tt5.id}/entregas/${e2.id}/aprobar`, tEjecutivo);
    verificar("el ejecutivo aprueba (200) y el TT queda listo para presentar", r.status === 200 && r.datos.estado === "listo_para_presentar" && r.datos.entrega.estado === "aprobada", JSON.stringify(r.datos).slice(0, 300));
    verificar("la aprobación queda en bitácora", (await accionesBitacora("aprobar_documentacion_tt", tt5.id)).length === 1);
    r = await llamar("POST", `/trabajos-terminales/${tt5.id}/entregas/${e2.id}/aprobar`, tEjecutivo);
    verificar("aprobar dos veces (409)", r.status === 409);
    r = await llamar("POST", `/trabajos-terminales/${tt5.id}/entregas/${e2.id}/rechazar`, tEjecutivo, { motivo: "tarde" });
    verificar("rechazar lo ya aprobado (409)", r.status === 409);
    r = await subir(tt5.id, tMariaJose);
    verificar("con el TT listo para presentar no se acepta otra entrega (409)", r.status === 409 && /listo para presentar/.test(r.datos.error), JSON.stringify(r.datos));
    const mioListo = await mioDe(tMariaJose, tt5.id);
    verificar("la alumna ve el estado listo para presentar", mioListo.estado === "listo_para_presentar" && mioListo.puede_entregar === false);
    r = await llamar("GET", "/trabajos-terminales", tConsulta);
    verificar("el listado de la CATT trae el estado y la entrega vigente", r.datos.find((t) => t.id === tt5.id)?.entrega?.estado === "aprobada");

    // Aprobar dos veces a la vez: una sola gana.
    const e4 = await ultimaEntrega(tt4.id);
    const dos = await Promise.all([
      llamar("POST", `/trabajos-terminales/${tt4.id}/entregas/${e4.id}/aprobar`, tEjecutivo),
      llamar("POST", `/trabajos-terminales/${tt4.id}/entregas/${e4.id}/rechazar`, tEjecutivo, { motivo: "simultáneo" }),
    ]);
    verificar("aprobar y rechazar a la vez: solo una decisión procede", dos.map((x) => x.status).sort().join() === "200,409", dos.map((x) => x.status).join());
    verificar("el TT queda en un estado coherente con la decisión ganadora",
      ["listo_para_presentar", "inscrito"].includes(await estadoTT(tt4.id)));
    if ((await estadoTT(tt4.id)) === "inscrito") {
      const re = await subir(tt4.id, tLuis, pdf("reporte equipo 2"), pdf("acuse equipo 2"));
      verificar("tras el rechazo el equipo vuelve a entregar (201)", re.status === 201);
    } else {
      // Se deja el TT del equipo con documentación entregada para las pruebas siguientes.
      await q("UPDATE trabajos_terminales SET estado = 'documentacion_entregada' WHERE id = $1", [tt4.id]);
      await q("UPDATE trabajos_terminales_entregas SET estado = 'pendiente', revisada_por = NULL, revisada_en = NULL WHERE id = $1", [e4.id]);
    }
  }

  if (SEC.includes("F")) {
    console.log("F. Descarga de los PDF");
    const e = (await q("SELECT * FROM trabajos_terminales_entregas WHERE tt_id = $1 AND numero = 2", [tt5.id]))[0];
    const url = (archivo, id = e.id) => `/trabajos-terminales/${tt5.id}/entregas/${id}/${archivo}`;
    const esperado = fs.readFileSync(path.join(DIR_PDF, e.reporte_archivo));
    let r = await llamar("GET", url("reporte"), null);
    verificar("sin sesión no se descarga (401)", r.status === 401);
    for (const [rol, token] of [["catt_ejecutivo", tEjecutivo], ["catt_auxiliar", tAuxiliar], ["catt_consulta", tConsulta], ["alumno del equipo", tMariaJose], ["director", tPatricia]]) {
      r = await llamar("GET", url("reporte"), token);
      verificar(`${rol} descarga el reporte (200, PDF, mismo contenido)`, r.status === 200 && r.tipo.includes("application/pdf") && Buffer.isBuffer(r.datos) && r.datos.equals(esperado), `${r.status} ${r.tipo}`);
    }
    r = await llamar("GET", url("acuse"), tAuxiliar);
    verificar("el auxiliar descarga el acuse", r.status === 200 && r.datos.equals(fs.readFileSync(path.join(DIR_PDF, e.acuse_archivo))));
    for (const [rol, token] of [["alumno ajeno al equipo", tDiego], ["alumno de otro equipo", tXimena], ["docente que no dirige el TT", tAdriana], ["docente sinodal ajeno", tRoberto], ["admin_sistema", tAdmin]]) {
      r = await llamar("GET", url("reporte"), token);
      verificar(`${rol} no descarga (404)`, r.status === 404, String(r.status));
      verificar(`${rol} no recibe el contenido`, !Buffer.isBuffer(r.datos));
    }
    r = await llamar("GET", url("otro"), tEjecutivo);
    verificar("un archivo que no es reporte ni acuse (404)", r.status === 404);
    r = await llamar("GET", url("reporte", e.id + 999), tEjecutivo);
    verificar("una entrega inexistente (404)", r.status === 404);
    r = await llamar("GET", `/trabajos-terminales/${tt4.id}/entregas/${e.id}/reporte`, tEjecutivo);
    verificar("la entrega de otro TT no se descarga por la ruta de este (404)", r.status === 404);
    r = await llamar("GET", `/trabajos-terminales/${tt5.id}/entregas`, tDiego);
    verificar("el historial no lo ve un alumno ajeno (404)", r.status === 404);
    r = await llamar("GET", `/trabajos-terminales/${tt5.id}/entregas`, tMariaJose);
    verificar("el historial lo ve el equipo (200)", r.status === 200 && r.datos.length === 2);
    const real = path.join(DIR_PDF, e.reporte_archivo);
    fs.renameSync(real, `${real}.bak`);
    r = await llamar("GET", url("reporte"), tEjecutivo);
    verificar("un archivo borrado del disco responde 404 sin revelar rutas", r.status === 404 && !JSON.stringify(r.datos).includes(DIR_PDF), JSON.stringify(r.datos));
    fs.renameSync(`${real}.bak`, real);
  }

  if (SEC.includes("G")) {
    console.log("G. Visto bueno del director (HU-M3-08)");
    // tt4 (P4, director Roberto) tiene la documentación entregada; tt5 (P5, director Patricia) ya está lista.
    verificar("el equipo parte con la documentación entregada", ["documentacion_entregada", "listo_para_presentar"].includes(await estadoTT(tt4.id)));
    await q("UPDATE trabajos_terminales SET estado = 'documentacion_entregada' WHERE id = $1", [tt4.id]);
    await q("UPDATE trabajos_terminales_entregas SET estado = 'pendiente', revisada_por = NULL, revisada_en = NULL, rechazo_motivo = NULL WHERE id = (SELECT id FROM trabajos_terminales_entregas WHERE tt_id = $1 ORDER BY numero DESC LIMIT 1)", [tt4.id]);
    const ruta = `/trabajos-terminales/${tt4.id}/visto-bueno`;
    let r = await llamar("POST", ruta, null);
    verificar("sin sesión (401)", r.status === 401);
    for (const [rol, token] of [["alumno", tDiego], ["catt_ejecutivo", tEjecutivo], ["catt_auxiliar", tAuxiliar], ["admin_sistema", tAdmin]]) {
      r = await llamar("POST", ruta, token);
      verificar(`${rol} no da el visto bueno (403)`, r.status === 403);
    }
    r = await llamar("POST", ruta, tAdriana);
    verificar("un docente que no dirige el TT (404)", r.status === 404);
    r = await llamar("POST", `/trabajos-terminales/${ttVencido.id}/visto-bueno`, tRoberto);
    verificar("un TT sin documentación entregada (404 o 409)", [404, 409].includes(r.status));

    r = await llamar("GET", "/trabajos-terminales/dirigidos", tRoberto);
    verificar("el director ve los TT que dirige, con la documentación primero",
      r.status === 200 && r.datos.length >= 1 && r.datos[0].id === tt4.id && r.datos.every((t) => t.directores.some((d) => d.id === 12)), JSON.stringify(r.datos.map((t) => t.id)));
    r = await llamar("GET", "/trabajos-terminales/dirigidos", tAdriana);
    verificar("otro docente no ve el TT del equipo", !r.datos.some((t) => t.id === tt4.id));
    for (const [rol, token] of [["alumno", tDiego], ["catt_ejecutivo", tEjecutivo]]) {
      r = await llamar("GET", "/trabajos-terminales/dirigidos", token);
      verificar(`${rol} no usa la lista del director (403)`, r.status === 403);
    }

    r = await llamar("POST", ruta, tRoberto);
    verificar("el director registra su visto bueno (201)", r.status === 201 && r.datos.entrega.vistos_buenos.length === 1 && r.datos.entrega.vistos_buenos[0].docente_id === 12, JSON.stringify(r.datos).slice(0, 300));
    verificar("no cambia el estado del TT: no bloquea ni valida", r.datos.estado === "documentacion_entregada");
    verificar("queda en bitácora con quién", (await accionesBitacora("visto_bueno_director_tt", tt4.id)).length === 1);
    r = await llamar("POST", ruta, tRoberto);
    verificar("un segundo visto bueno de la misma entrega (409)", r.status === 409);
    const mio = await mioDe(tDiego, tt4.id);
    verificar("el alumno ve que el director ya revisó", mio.entrega.vistos_buenos.length === 1 && /Mendoza/.test(mio.entrega.vistos_buenos[0].nombre));
    const lista = (await llamar("GET", "/trabajos-terminales", tConsulta)).datos.find((t) => t.id === tt4.id);
    verificar("la CATT ve que el director ya revisó", lista.entrega.vistos_buenos.length === 1);

    // La CATT valida sin esperar al director; y una entrega nueva pide otro visto bueno.
    const e = await ultimaEntrega(tt4.id);
    r = await llamar("POST", `/trabajos-terminales/${tt4.id}/entregas/${e.id}/rechazar`, tEjecutivo, { motivo: "Corrige el índice." });
    verificar("la CATT puede rechazar con o sin visto bueno del director", r.status === 200);
    r = await llamar("POST", ruta, tRoberto);
    verificar("sobre una entrega rechazada no se da visto bueno (409)", r.status === 409);
    r = await subir(tt4.id, tDiego, pdf("reporte equipo v2"), pdf("acuse equipo v2"));
    verificar("la entrega nueva parte sin vistos buenos", r.status === 201 && r.datos.entrega.vistos_buenos.length === 0, JSON.stringify(r.datos.entrega));
    r = await llamar("POST", ruta, tRoberto);
    verificar("el director da su visto bueno de la entrega nueva (201)", r.status === 201 && r.datos.entrega.numero === 3 || r.status === 201);
    const e3 = await ultimaEntrega(tt4.id);
    r = await llamar("POST", `/trabajos-terminales/${tt4.id}/entregas/${e3.id}/aprobar`, tEjecutivo);
    verificar("la CATT aprueba y el director aún puede registrar lo suyo sin que cambie nada", r.status === 200 && r.datos.estado === "listo_para_presentar");
  }

  if (SEC.includes("H")) {
    console.log("H. Vencimiento automático (HU-M3-10)");
    // Estado de partida: P1 en el periodo VENCIDO (fecha límite ayer), inscrito.
    await q("UPDATE trabajos_terminales SET estado = 'inscrito', exento_vencimiento = false, incumplimiento_en = NULL, incumplimiento_motivo = NULL WHERE id = $1", [ttVencido.id]);
    const antes = await estadoTT(tt5.id);
    const previas = (await accionesBitacora("vencimiento_trabajo_terminal", ttVencido.id)).length;
    const vencidos1 = await vencerTTsIncumplidos();
    verificar("el TT inscrito con la fecha límite pasada pasa a reprobado_incumplimiento", vencidos1.some((t) => t.id === ttVencido.id) && (await estadoTT(ttVencido.id)) === "reprobado_incumplimiento");
    verificar("no toca un TT listo para presentar", (await estadoTT(tt5.id)) === antes && !vencidos1.some((t) => t.id === tt5.id));
    verificar("no toca el TT del periodo sin fecha publicada ni el del periodo abierto", !vencidos1.some((t) => [ttSinFecha.id, tt4.id].includes(t.id)));
    const bit = await accionesBitacora("vencimiento_trabajo_terminal", ttVencido.id);
    const ultima = bit[bit.length - 1];
    verificar("queda en bitácora con el actor «sistema», sin usuario y con el motivo",
      bit.length === previas + 1 && ultima.usuario_id === null && ultima.detalle.actor === "sistema" && ultima.detalle.estado_anterior === "inscrito" && /fecha límite/.test(ultima.detalle.motivo), JSON.stringify(ultima));
    const segunda = await vencerTTsIncumplidos();
    verificar("es idempotente: una segunda corrida no cambia nada ni duplica la bitácora", segunda.length === 0 && (await accionesBitacora("vencimiento_trabajo_terminal", ttVencido.id)).length === previas + 1);

    // Una entrega pendiente sigue en revisión tras pasar la fecha límite.
    await q("UPDATE trabajos_terminales SET estado = 'documentacion_entregada', incumplimiento_en = NULL, incumplimiento_motivo = NULL WHERE id = $1", [ttVencido.id]);
    const v2 = await vencerTTsIncumplidos();
    verificar("la documentación entregada sigue pendiente", !v2.some((t) => t.id === ttVencido.id) && (await estadoTT(ttVencido.id)) === "documentacion_entregada");
    const pendiente = (await llamar("GET", "/trabajos-terminales", tEjecutivo)).datos.find((t) => t.id === ttVencido.id);
    verificar("la ficha señala el plazo vencido de la documentación pendiente", pendiente?.plazo_vencido === true && pendiente?.estado === "documentacion_entregada");
    // `hoy` se puede indicar: con una fecha futura vence el TT del periodo abierto que siga sin validar.
    await q("UPDATE trabajos_terminales SET estado = 'inscrito' WHERE id = $1", [tt4.id]);
    const sinEfecto = await vencerTTsIncumplidos({ hoy });
    verificar("hoy dentro del plazo no vence al TT abierto", !sinEfecto.some((t) => t.id === tt4.id));
    const v3 = await vencerTTsIncumplidos({ hoy: sumar(hoy, 31) });
    verificar("con una fecha posterior a la fecha límite sí vence", v3.some((t) => t.id === tt4.id) && (await estadoTT(tt4.id)) === "reprobado_incumplimiento");
    await q("UPDATE trabajos_terminales SET estado = 'listo_para_presentar', incumplimiento_en = NULL, incumplimiento_motivo = NULL WHERE id = $1", [tt4.id]);

    // El listado lo dispara solo, sin llamar a la función.
    await q("UPDATE trabajos_terminales SET estado = 'inscrito', incumplimiento_en = NULL, incumplimiento_motivo = NULL WHERE id = $1", [ttVencido.id]);
    let r = await llamar("GET", "/trabajos-terminales", tEjecutivo);
    verificar("antes de listar corre el vencimiento", r.datos.find((t) => t.id === ttVencido.id)?.estado === "reprobado_incumplimiento");
    verificar("la ficha trae el motivo y la fecha del incumplimiento", /fecha límite/.test(r.datos.find((t) => t.id === ttVencido.id)?.incumplimiento?.motivo ?? ""));
    await q("UPDATE trabajos_terminales SET estado = 'inscrito', incumplimiento_en = NULL, incumplimiento_motivo = NULL WHERE id = $1", [ttVencido.id]);
    r = await llamar("GET", "/trabajos-terminales/mio", tAlejandra);
    verificar("también al consultar «mi TT»: el alumno ve el reprobado por incumplimiento", r.datos.find((t) => t.id === ttVencido.id)?.estado === "reprobado_incumplimiento" && r.datos.find((t) => t.id === ttVencido.id).puede_entregar === false);

    // La CATT puede aprobar después del plazo.
    await q("UPDATE trabajos_terminales SET estado = 'documentacion_entregada', incumplimiento_en = NULL, incumplimiento_motivo = NULL WHERE id = $1", [ttVencido.id]);
    await q("INSERT INTO trabajos_terminales_entregas (tt_id, numero, reporte_archivo, reporte_nombre, reporte_bytes, acuse_archivo, acuse_nombre, acuse_bytes) VALUES ($1, 1, 'x.pdf', 'x.pdf', 1, 'y.pdf', 'y.pdf', 1)", [ttVencido.id]);
    const eV = await ultimaEntrega(ttVencido.id);
    r = await llamar("POST", `/trabajos-terminales/${ttVencido.id}/entregas/${eV.id}/aprobar`, tEjecutivo);
    verificar("aprobar después de la fecha límite procede (200)", r.status === 200 && (await estadoTT(ttVencido.id)) === "listo_para_presentar", JSON.stringify(r.datos));
    await q("DELETE FROM trabajos_terminales_entregas WHERE tt_id = $1", [ttVencido.id]);
    // Restablece el escenario de incumplimiento para probar su listado y resolución.
    await q("UPDATE trabajos_terminales SET estado = 'inscrito' WHERE id = $1", [ttVencido.id]);

    r = await llamar("GET", "/trabajos-terminales/incumplimientos", tConsulta);
    verificar("la CATT ve la lista de incumplimientos, incluida la consulta (200)", r.status === 200 && r.datos.some((t) => t.id === ttVencido.id) && r.datos.every((t) => t.estado === "reprobado_incumplimiento"), JSON.stringify(r.datos).slice(0, 200));
    for (const [rol, token] of [["alumno", tMariaJose], ["docente", tRoberto], ["admin_sistema", tAdmin]]) {
      r = await llamar("GET", "/trabajos-terminales/incumplimientos", token);
      verificar(`${rol} no ve la lista de incumplimientos (403)`, r.status === 403);
    }
    r = await llamar("GET", "/trabajos-terminales/incumplimientos", null);
    verificar("la lista de incumplimientos sin sesión (401)", r.status === 401);
    r = await alta(P1, VENCIDO);
    verificar("tras el incumplimiento el equipo puede inscribir de nuevo la etapa (201)", r.status === 201, JSON.stringify(r.datos));
    await q("UPDATE trabajos_terminales SET estado = 'baja', baja_motivo = 'prueba', baja_en = now() WHERE id = $1", [r.datos.id]);
  }

  if (SEC.includes("I")) {
    console.log("I. Resolución de casos no previstos (art. 59)");
    const ruta = `/trabajos-terminales/${ttVencido.id}/resolver-incumplimiento`;
    let r = await llamar("POST", ruta, null, { motivo: "x" });
    verificar("sin sesión (401)", r.status === 401);
    for (const [rol, token] of [["catt_auxiliar", tAuxiliar], ["catt_consulta", tConsulta], ["alumno", tAlejandra], ["docente", tRoberto]]) {
      r = await llamar("POST", ruta, token, { motivo: "x" });
      verificar(`${rol} no resuelve incumplimientos (403)`, r.status === 403);
    }
    r = await llamar("POST", ruta, tEjecutivo, {});
    verificar("sin motivo (400)", r.status === 400);
    r = await llamar("POST", ruta, tEjecutivo, { motivo: "x".repeat(501) });
    verificar("motivo de más de 500 caracteres (400)", r.status === 400);
    r = await llamar("POST", `/trabajos-terminales/${tt5.id}/resolver-incumplimiento`, tEjecutivo, { motivo: "no aplica" });
    verificar("un TT que no está reprobado por incumplimiento (409)", r.status === 409);
    r = await llamar("POST", "/trabajos-terminales/999999/resolver-incumplimiento", tEjecutivo, { motivo: "x" });
    verificar("TT inexistente (404)", r.status === 404);

    // El equipo ya tiene otro TT activo en esa etapa: no procede.
    const otro = await alta(P1, SIN_FECHA);
    verificar("se inscribe otro TT del equipo para probar el conflicto (201)", otro.status === 201);
    r = await llamar("POST", ruta, tEjecutivo, { motivo: "Se retrasó la firma del jurado por causas ajenas al equipo." });
    verificar("con otro TT activo del equipo no se resuelve (409)", r.status === 409, JSON.stringify(r.datos));
    await q("UPDATE trabajos_terminales SET estado = 'baja', baja_motivo = 'prueba', baja_en = now() WHERE id = $1", [otro.datos.id]);

    r = await llamar("POST", ruta, tEjecutivo, { motivo: "Se retrasó la firma del jurado por causas ajenas al equipo." });
    verificar("el ejecutivo resuelve con motivo (200): el TT vuelve a inscrito", r.status === 200 && r.datos.estado === "inscrito", JSON.stringify(r.datos).slice(0, 300));
    verificar("queda con el plazo extendido y puede entregar aunque la fecha ya pasó", r.datos.plazo_extendido === true && r.datos.puede_entregar === true && r.datos.incumplimiento === null);
    const bit = await accionesBitacora("resolver_incumplimiento_tt", ttVencido.id);
    verificar("queda en bitácora con el motivo y el fundamento", bit.length === 1 && /firma del jurado/.test(bit[0].detalle.motivo) && bit[0].detalle.fundamento === "art. 59");
    const v = await vencerTTsIncumplidos();
    verificar("el vencimiento ya no lo vuelve a tocar", !v.some((t) => t.id === ttVencido.id) && (await estadoTT(ttVencido.id)) === "inscrito");
    r = await subir(ttVencido.id, tAlejandra);
    verificar("el alumno puede entregar después de la fecha límite original (201)", r.status === 201, JSON.stringify(r.datos));
    const e = await ultimaEntrega(ttVencido.id);
    r = await llamar("POST", `/trabajos-terminales/${ttVencido.id}/entregas/${e.id}/aprobar`, tEjecutivo);
    verificar("y la CATT puede validar esa entrega (200)", r.status === 200 && r.datos.estado === "listo_para_presentar");
    r = await llamar("POST", ruta, tEjecutivo, { motivo: "otra vez" });
    verificar("resolver dos veces (409)", r.status === 409);
    r = await llamar("GET", "/trabajos-terminales/incumplimientos", tEjecutivo);
    verificar("el caso resuelto sale de la lista de incumplimientos", !r.datos.some((t) => t.id === ttVencido.id));
  }

  if (SEC.includes("J")) {
    console.log("J. Baja en los estados nuevos");
    const base = (id) => `/trabajos-terminales/${id}/baja`;
    // Se arman cuatro TT de prueba sobre el protocolo P3 y P7 (etapas distintas).
    const mk = async (protocolo, etapa, estado) => {
      const { rows } = await pool.query(
        "INSERT INTO trabajos_terminales (protocolo_id, etapa, periodo, estado) VALUES ($1, $2, $3, 'inscrito') RETURNING id",
        [protocolo, etapa, SIN_FECHA],
      );
      await q("UPDATE trabajos_terminales SET estado = $2 WHERE id = $1", [rows[0].id, estado]);
      return rows[0].id;
    };
    const a = await mk(P3, "TT-I", "documentacion_entregada");
    const b = await mk(P3, "TT-II", "listo_para_presentar");
    const c = await mk(P7, "TT-I", "reprobado_incumplimiento");
    await q("UPDATE trabajos_terminales SET incumplimiento_en = now(), incumplimiento_motivo = 'prueba' WHERE id = $1", [c]);
    let r = await llamar("POST", base(a), tAuxiliar, { motivo: "El equipo se disolvió." });
    verificar("se da de baja un TT con la documentación entregada (200)", r.status === 200 && r.datos.estado === "baja", JSON.stringify(r.datos).slice(0, 200));
    r = await llamar("POST", base(b), tEjecutivo, { motivo: "Cambio de proyecto." });
    verificar("se da de baja un TT listo para presentar (200)", r.status === 200 && r.datos.estado === "baja");
    r = await llamar("POST", base(c), tEjecutivo, { motivo: "No debería proceder." });
    verificar("no se da de baja un TT reprobado por incumplimiento (409)", r.status === 409 && (await estadoTT(c)) === "reprobado_incumplimiento", JSON.stringify(r.datos));
    r = await llamar("POST", base(a), tEjecutivo, { motivo: "otra vez" });
    verificar("la baja de un TT ya dado de baja sigue dando 409", r.status === 409);
    const mioBaja = await llamar("GET", "/trabajos-terminales/mio", tAlejandra);
    verificar("el alumno sigue sin ver el motivo de la baja", mioBaja.datos.filter((t) => t.estado === "baja").every((t) => t.baja && !("motivo" in t.baja)));
    const sinTT = await llamar("GET", "/trabajos-terminales/aprobados-sin-tt", tEjecutivo);
    verificar("un protocolo con TT dado de baja o reprobado por incumplimiento vuelve a aprobados sin TT", sinTT.datos.some((p) => p.protocolo_id === P7));
  }
} finally {
  // Deshace todo lo que creó la suite: archivos, filas, bitácora, calendario y estados.
  const archivos = await q(
    "SELECT reporte_archivo AS a FROM trabajos_terminales_entregas e JOIN trabajos_terminales t ON t.id = e.tt_id WHERE t.id > $1 UNION ALL SELECT acuse_archivo FROM trabajos_terminales_entregas e JOIN trabajos_terminales t ON t.id = e.tt_id WHERE t.id > $1",
    [maxTT],
  ).catch(() => []);
  for (const { a } of archivos) fs.rmSync(path.join(DIR_PDF, a), { force: true });
  await q("DELETE FROM trabajos_terminales WHERE id > $1", [maxTT]).catch(() => {});
  await q("DELETE FROM bitacora WHERE id > $1 AND (entidad IN ('trabajos_terminales', 'calendario_actividades', 'calendario_periodo'))", [maxBitacora]).catch(() => {});
  await q("DELETE FROM calendario_periodo WHERE periodo = ANY($1) AND NOT (periodo = ANY($2))", [[ABIERTO, VENCIDO, SIN_FECHA], periodosCalendario]).catch(() => {});
  for (const id of protocolosTocados) {
    await q("UPDATE protocolos SET estado = $2, academia_id = $3 WHERE id = $1", [id, inicial[id].estado, inicial[id].academia_id]).catch(() => {});
  }
  await pool.end();
}
console.log(`\n${ok} verificaciones correctas, ${fallos} fallas`);
process.exit(fallos ? 1 : 0);
