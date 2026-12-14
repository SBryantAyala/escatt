import pg from "pg";

const BASE = process.env.API_URL || "http://localhost:3000/api";
const pool = new pg.Pool(process.env.DATABASE_URL ? { connectionString: process.env.DATABASE_URL } : {
  host: process.env.PGHOST || "localhost",
  port: Number(process.env.PGPORT) || 5432,
  user: process.env.PGUSER || "escatt",
  password: process.env.PGPASSWORD || "escatt_dev",
  database: process.env.PGDATABASE || "escatt",
});

let ok = 0;
let fallos = 0;
function verificar(desc, cond, det = "") {
  if (cond) ok += 1;
  else {
    fallos += 1;
    console.log(`  FALLA: ${desc} ${det}`);
  }
}

const q = async (sql, p) => (await pool.query(sql, p)).rows;

async function login(correo, password) {
  const r = await fetch(`${BASE}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ correo, password }),
  });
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
  const tipo = r.headers.get("content-type") || "";
  const datos = tipo.includes("application/json") ? await r.json() : await r.arrayBuffer();
  return { status: r.status, datos, headers: r.headers };
}

const tEjecutivo = await login("karla.islas@ipn.mx", "PersonalDemo1");
const tAuxiliar = await login("martin.rangel@ipn.mx", "PersonalDemo1");
const tMariaJose = await login("mariajose.cornejo@alumno.ipn.mx", "AlumnoDemo1");

// Preparar un protocolo aprobado y dar de alta su TT-I en estado listo_para_presentar
const prot = (await q(`
    SELECT p.id FROM protocolos p
    JOIN protocolo_integrantes pi ON pi.protocolo_id = p.id
    JOIN usuarios u ON u.id = pi.alumno_id
    WHERE u.correo = $1 AND p.estado = 'aprobado'
      AND EXISTS (SELECT 1 FROM protocolo_directores pd WHERE pd.protocolo_id = p.id AND pd.docente_id IS NOT NULL)
      AND (SELECT count(*) FROM protocolo_sinodales ps WHERE ps.protocolo_id = p.id) >= 2
    LIMIT 1
  `, ["mariajose.cornejo@alumno.ipn.mx"]))[0];
if (!prot) throw new Error("No hay protocolo aprobado de mariajose.cornejo@alumno.ipn.mx; corre primero el seed de la BD.");
await q("DELETE FROM trabajos_terminales WHERE protocolo_id = $1", [prot.id]);

const alta = await llamar("POST", "/trabajos-terminales", tEjecutivo, { protocolo_id: prot.id, etapa: "TT-I" });
verificar("alta inicial de TT-I (201)", alta.status === 201);
const ttId = alta.datos.id;
await q("UPDATE trabajos_terminales SET estado = 'listo_para_presentar' WHERE id = $1", [ttId]);

const hoy = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City" }).format(new Date());
const sinodales = alta.datos.sinodales;
const directores = alta.datos.directores.filter((d) => d.id);
const alumnoId = alta.datos.integrantes[0].id;

console.log("1. HU-M4-01 Programación y moderador");
let r = await llamar("POST", `/evaluacion-tt/${ttId}/programar`, tAuxiliar, {
  fecha: hoy,
  hora: "10:00",
  espacio: "Sala 1",
  moderador_id: sinodales[0].id,
});
verificar("auxiliar no puede programar presentación (403)", r.status === 403);

r = await llamar("POST", `/evaluacion-tt/${ttId}/programar`, tEjecutivo, {
  fecha: hoy,
  hora: "10:00",
  espacio: "Sala 1",
  moderador_id: directores[0].id,
});
verificar("director no puede ser moderador (409)", r.status === 409);

r = await llamar("POST", `/evaluacion-tt/${ttId}/programar`, tEjecutivo, {
  fecha: hoy,
  hora: "10:00",
  espacio: "Sala 1",
  moderador_id: sinodales[0].id,
});
verificar("ejecutivo programa presentación y moderador (200)", r.status === 200 && r.datos.estado === "programado");

console.log("2. HU-M4-03 Quórum y HU-M4-04 Acta PDF");
const modCorreo = (await q("SELECT correo FROM usuarios WHERE id = $1", [sinodales[0].id]))[0].correo;
const tModerador = await login(modCorreo, "DocenteDemo1");

r = await llamar("POST", `/evaluacion-tt/${ttId}/iniciar`, tModerador, {
  presentes_ids: [directores[0].id, sinodales[0].id],
});
verificar("rechaza inicio sin quórum de 2 sinodales (409)", r.status === 409);

r = await llamar("POST", `/evaluacion-tt/${ttId}/iniciar`, tModerador, {
  presentes_ids: [directores[0].id, sinodales[0].id, sinodales[1].id],
});
verificar("inicia sesión con quórum válido (200)", r.status === 200 && r.datos.estado === "en_evaluacion");

r = await llamar("GET", `/evaluacion-tt/${ttId}/acta.pdf`, tModerador);
const pdfBytes = new Uint8Array(r.datos);
const cabeceraPdf = String.fromCharCode(...pdfBytes.slice(0, 8));
verificar("descarga acta PDF válida (200)", r.status === 200 && cabeceraPdf.startsWith("%PDF-1.4"), cabeceraPdf);

console.log("3. HU-M4-05/06/07/08/09 Calificaciones, extraordinario y rutas");
await llamar("POST", `/evaluacion-tt/${ttId}/seguimiento`, tModerador, {
  registros: [{ alumno_id: alumnoId, seguimiento_nota: 5.0, asistencia_porcentaje: 95 }],
});
r = await llamar("POST", `/evaluacion-tt/${ttId}/calificar`, tModerador, {
  calificaciones: [{ alumno_id: alumnoId, por_consenso: false, nota_directores: 6.0, nota_sinodales: 5.0 }],
  cerrar_acta: true,
});
// 0.2*5 + 0.8*(0.3*6 + 0.7*5) = 1.0 + 0.8*5.3 = 5.24 -> no_acreditado_ordinario
verificar("calcula 5.24 y pasa a no_acreditado_ordinario", r.status === 200 && r.datos.estado === "no_acreditado_ordinario");

r = await llamar("POST", `/evaluacion-tt/${ttId}/solicitar-extraordinario`, tMariaJose, {
  fecha: hoy,
  hora: "14:00",
  espacio: "Sala 2",
});
verificar("alumno solicita extraordinario el mismo día (200)", r.status === 200 && r.datos.estado === "solicita_extraordinario");

await llamar("POST", `/evaluacion-tt/${ttId}/iniciar`, tModerador, {
  presentes_ids: [directores[0].id, sinodales[0].id, sinodales[1].id],
});
r = await llamar("POST", `/evaluacion-tt/${ttId}/calificar`, tModerador, {
  calificaciones: [{ alumno_id: alumnoId, por_consenso: true, nota_consenso: 5.0 }],
  cerrar_acta: true,
});
verificar("reprobar extraordinario en TT-I pasa a requiere_nuevo_protocolo (HU-M4-09)", r.status === 200 && r.datos.estado === "requiere_nuevo_protocolo");

console.log("4. HU-M4-10 Cierre documental y HU-M4-11 Titulación curricular");
const alta2 = await llamar("POST", "/trabajos-terminales", tEjecutivo, { protocolo_id: prot.id, etapa: "TT-II" });
const tt2Id = alta2.datos.id;
await q("UPDATE trabajos_terminales SET estado = 'listo_para_presentar' WHERE id = $1", [tt2Id]);
await llamar("POST", `/evaluacion-tt/${tt2Id}/programar`, tEjecutivo, {
  fecha: hoy,
  hora: "12:00",
  espacio: "Sala 3",
  moderador_id: sinodales[0].id,
});
await llamar("POST", `/evaluacion-tt/${tt2Id}/iniciar`, tModerador, {
  presentes_ids: [directores[0].id, sinodales[0].id, sinodales[1].id],
});
await llamar("POST", `/evaluacion-tt/${tt2Id}/seguimiento`, tModerador, {
  registros: [{ alumno_id: alumnoId, seguimiento_nota: 9.0, asistencia_porcentaje: 95 }],
});
r = await llamar("POST", `/evaluacion-tt/${tt2Id}/calificar`, tModerador, {
  calificaciones: [{ alumno_id: alumnoId, por_consenso: true, nota_consenso: 9.0 }],
  cerrar_acta: true,
});
verificar("aprobar TT-II pasa a pendiente_documentos (HU-M4-10)", r.status === 200 && r.datos.estado === "pendiente_documentos");

r = await llamar("POST", `/evaluacion-tt/${tt2Id}/documentos-cierre`, tAuxiliar, {
  discos_entregados: true,
  carta_responsiva_entregada: true,
});
verificar("entrega de discos y carta concluye el TT (200)", r.status === 200 && r.datos.estado === "concluido");

r = await llamar("POST", `/evaluacion-tt/${tt2Id}/titulacion-curricular`, tEjecutivo, {
  alumno_id: alumnoId,
  ingles_b2_validado: true,
});
const resAlumno = r.datos.evaluacion_actual.resultados.find((x) => x.alumno_id === alumnoId);
verificar("calcula elegibilidad curricular (HU-M4-11)", r.status === 200 && resAlumno?.elegible_titulacion_curr === true);

await pool.end();
console.log(`\n${ok} verificaciones correctas, ${fallos} fallas`);
process.exit(fallos ? 1 : 0);
