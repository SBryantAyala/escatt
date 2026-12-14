import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const require = createRequire(`${process.cwd()}/`);
const { chromium } = require("playwright");

// Módulo 3, parte 4: entrega y validación de la documentación del TT, visto
// bueno del director, incumplimiento por fecha límite y etapas del TT en el
// Calendario (HU-M3-06, 07, 08, 09 y 10). Corre contra la base de pruebas
// recién sembrada (ver docs/pruebas.md). Lo que crea la corrida (calendarios,
// TT, entregas, bitácora y los PDF) se deshace en finally.

const BASE = process.env.BASE_URL || "http://localhost:5173";
const API = process.env.API_ORIGIN || "http://localhost:3000";
const DIR = process.env.CAPTURAS || path.join(os.tmpdir(), "escatt-e2e-trabajo-terminal-entrega");
fs.mkdirSync(path.join(DIR, "shots"), { recursive: true });
const DIR_PDF = process.env.TT_DOCUMENTOS_DIR
  ? path.resolve(process.env.TT_DOCUMENTOS_DIR)
  : path.resolve(process.cwd(), "..", "backend", "uploads", "trabajos-terminales");

const sql = (q) =>
  execFileSync("psql", ["-At", "-v", "ON_ERROR_STOP=1"], { input: q, env: { ...process.env, PGCLIENTENCODING: "UTF8" } })
    .toString()
    .replace(/\r\n/g, "\n")
    .trim();

let ok = 0;
let fail = 0;
const check = (cond, msg) => {
  if (cond) {
    ok++;
    console.log("  ok  ", msg);
  } else {
    fail++;
    console.log("  FALLA", msg);
  }
};

const dia = (d) => new Date(Date.now() + d * 86400000).toLocaleDateString("sv-SE", { timeZone: "America/Mexico_City" });
const PERIODO = "2026-2";
const PERIODO_VENCIDO = "2027-1";
const P_INDIVIDUAL = sql("SELECT id FROM protocolos WHERE titulo LIKE 'Análisis de series%'"); // aprobado, director Patricia
const P_UNO = 1; // Plataforma web: directores Roberto y Patricia
const ID_ACADEMIA = sql(`SELECT academia_id FROM protocolos WHERE id = ${P_INDIVIDUAL}`);
const inicialP1 = sql(`SELECT estado || '|' || coalesce(academia_id::text, '') FROM protocolos WHERE id = ${P_UNO}`);
const maxTT = Number(sql("SELECT coalesce(max(id), 0) FROM trabajos_terminales"));
const maxBitacora = Number(sql("SELECT coalesce(max(id), 0) FROM bitacora"));
const periodosPrevios = sql("SELECT periodo FROM calendario_periodo").split("\n");

async function login(correo, password) {
  const r = await fetch(`${API}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ correo, password }),
  });
  return (await r.json()).token;
}
const llamar = async (metodo, ruta, tk, cuerpo) => {
  const r = await fetch(`${API}/api${ruta}`, {
    method: metodo,
    headers: { Authorization: `Bearer ${tk}`, "Content-Type": "application/json" },
    body: cuerpo ? JSON.stringify(cuerpo) : undefined,
  });
  return { status: r.status, datos: await r.json().catch(() => null) };
};

async function abrir(browser, correo, password, ancho = 1280, alto = 900) {
  const ctx = await browser.newContext({ viewport: { width: ancho, height: alto } });
  await ctx.addInitScript((t) => localStorage.setItem("escatt_token", t), await login(correo, password));
  const page = await ctx.newPage();
  page.on("pageerror", (e) => {
    fail++;
    console.log("  FALLA pageerror", e.message);
  });
  page.on("console", (m) => {
    if (m.type() === "error" && !/status of (40[0346]|409)/.test(m.text())) {
      fail++;
      console.log("  FALLA console.error:", m.text());
    }
  });
  return { ctx, page };
}
const sinDesborde = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
const foto = (page, nombre, opciones = {}) => page.screenshot({ path: `${DIR}/shots/${nombre}.png`, ...opciones });

// PDF de prueba escritos en un directorio temporal.
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "escatt-tt-"));
const pdf = (nombre, marca) => {
  const ruta = path.join(TMP, nombre);
  fs.writeFileSync(ruta, `%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n% ${marca}\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n`);
  return ruta;
};
const REPORTE = pdf("reporte-final.pdf", "reporte");
const ACUSE = pdf("acuse-firmado.pdf", "acuse");
const FALSO = path.join(TMP, "notas.pdf");
fs.writeFileSync(FALSO, "Esto es texto, no un PDF.");
const REPORTE_2 = pdf("reporte-corregido.pdf", "reporte 2");
const ACUSE_2 = pdf("acuse-corregido.pdf", "acuse 2");

const browser = await chromium.launch();
let tkEjecutivo;
try {
  sql(`UPDATE protocolos SET estado = 'aprobado', academia_id = coalesce(academia_id, ${ID_ACADEMIA}) WHERE id = ${P_UNO}`);
  tkEjecutivo = await login("karla.islas@ipn.mx", "PersonalDemo1");

  // Calendario publicado con tres de las seis etapas del TT: la fecha límite de
  // entrega es dentro de 10 días. Las otras tres quedan para agregarlas después.
  const protocolo = ["propuestas", "platica", "registro", "asignacion_sinodales", "evaluacion_1", "dictamenes_1", "registro_reestructurados", "evaluacion_2", "dictamenes_2"].map(
    (etapa, i) => ({ etapa, inicio: dia(1 + 2 * i), fin: dia(2 + 2 * i) }),
  );
  const tt = [
    { etapa: "publicacion_grupos", inicio: dia(1), fin: dia(3) },
    { etapa: "entrega_reporte_acuse", inicio: dia(-2), fin: dia(10), nota: "Sube tus dos PDF" },
    { etapa: "calificaciones_seguimiento", inicio: dia(11), fin: dia(13) },
  ];
  for (const periodo of [PERIODO, PERIODO_VENCIDO]) {
    let r = await llamar("PUT", `/calendario/${periodo}`, tkEjecutivo, { actividades: [...protocolo, ...tt] });
    check(r.status === 200, `se guarda el borrador de ${periodo} con etapas del TT`);
    r = await llamar("POST", `/calendario/${periodo}/publicar`, tkEjecutivo);
    check(r.status === 200, `se publica el calendario ${periodo}`);
  }
  const alta = await llamar("POST", "/trabajos-terminales", tkEjecutivo, { protocolo_id: Number(P_INDIVIDUAL), periodo: PERIODO });
  const altaVencido = await llamar("POST", "/trabajos-terminales", tkEjecutivo, { protocolo_id: P_UNO, periodo: PERIODO_VENCIDO });
  check(alta.status === 201 && altaVencido.status === 201, "se inscriben los dos TT de la corrida");
  const TT = alta.datos.id;
  const TT_VENCIDO = altaVencido.datos.id;

  console.log("A. Calendario: etapas del TT (HU-M3-09)");
  let { ctx, page } = await abrir(browser, "karla.islas@ipn.mx", "PersonalDemo1");
  await page.goto(`${BASE}/panel/calendario?periodo=${PERIODO}`);
  await page.getByRole("heading", { name: "Trabajo Terminal", exact: true }).waitFor();
  check(await page.getByRole("heading", { name: "Entrega del reporte y el acuse" }).isVisible(), "se ve la etapa «Entrega del reporte y el acuse» con su fecha");
  check(await page.getByText("Sube tus dos PDF").isVisible(), "la nota de la etapa se muestra");
  await page.getByRole("heading", { name: "Etapas del Trabajo Terminal sin fechas" }).waitFor();
  check(true, "las tres etapas sin fechas se ofrecen aparte, con calendario ya publicado");
  await foto(page, "01-calendario-etapas-tt", { fullPage: true });
  const bloqueFaltantes = page.getByRole("region", { name: "Etapas del Trabajo Terminal sin fechas" });
  await bloqueFaltantes.getByRole("button", { name: "Agregar fechas" }).first().click();
  await page.locator("[id^=corregir-presentaciones_ordinarias-inicio]").fill(dia(20));
  await page.locator("[id^=corregir-presentaciones_ordinarias-fin]").fill(dia(25));
  await page.getByRole("button", { name: "Guardar corrección" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Guardar corrección" }).click();
  await page.getByRole("heading", { name: "Presentaciones ordinarias" }).waitFor();
  check(true, "se agrega «Presentaciones ordinarias» después de publicar");
  check(
    sql(`SELECT count(*) FROM calendario_actividades WHERE periodo = '${PERIODO}' AND etapa = 'presentaciones_ordinarias'`) === "1",
    "en la base: la etapa quedó guardada",
  );
  await ctx.close();

  console.log("B. Alumna: entrega de la documentación (HU-M3-06)");
  ({ ctx, page } = await abrir(browser, "mariajose.cornejo@alumno.ipn.mx", "AlumnoDemo1"));
  await page.goto(`${BASE}/panel/trabajo-terminal`);
  await page.getByRole("heading", { name: "Entrega tu documentación" }).waitFor();
  const limiteTexto = await page.getByText(/a más tardar el/).innerText();
  check(limiteTexto.includes(dia(10).slice(8).replace(/^0/, "")), "la fecha límite que se muestra sale del Calendario");
  await foto(page, "02-alumna-entrega", { fullPage: true });
  await page.getByRole("button", { name: "Enviar documentación" }).click();
  check((await page.getByRole("alert").count()) >= 2, "sin archivos se marcan los dos campos con error");
  await page.getByLabel("Reporte final firmado por los directores").setInputFiles(FALSO);
  await page.getByLabel("Acuse firmado por el jurado y el profesor de seguimiento").setInputFiles(ACUSE);
  await page.getByRole("button", { name: "Enviar documentación" }).click();
  await page.getByRole("alert").filter({ hasText: "El archivo debe ser un PDF." }).waitFor().catch(() => {});
  // El archivo se llama .pdf pero no lo es: el navegador lo deja pasar y la API lo rechaza.
  await page.getByRole("alert").first().waitFor();
  check((await page.getByRole("alert").allInnerTexts()).some((t) => /PDF/.test(t)), "un archivo que no es PDF se rechaza con un mensaje claro");
  await foto(page, "03-alumna-error-pdf", { fullPage: true });
  check(sql(`SELECT count(*) FROM trabajos_terminales_entregas WHERE tt_id = ${TT}`) === "0", "el rechazo no guardó nada");
  await page.getByLabel("Reporte final firmado por los directores").setInputFiles(REPORTE);
  await page.getByRole("button", { name: "Enviar documentación" }).click();
  await page.getByRole("heading", { name: "Tu documentación está en revisión" }).waitFor();
  check(sql(`SELECT estado FROM trabajos_terminales WHERE id = ${TT}`) === "documentacion_entregada", "el TT pasa a documentación entregada");
  check(sql(`SELECT count(*) FROM bitacora WHERE id > ${maxBitacora} AND accion = 'entregar_documentacion_tt'`) === "1", "la bitácora registra la entrega");
  check(fs.readdirSync(DIR_PDF).filter((n) => n.startsWith(`${TT}-`)).length === 2, "los dos PDF quedaron en la carpeta de documentos");
  await foto(page, "04-alumna-en-revision", { fullPage: true });
  await ctx.close();

  console.log("C. Director: visto bueno (HU-M3-08)");
  ({ ctx, page } = await abrir(browser, "patricia.guzman@ipn.mx", "DocenteDemo1"));
  await page.goto(`${BASE}/panel/inicio`);
  await page.getByRole("link", { name: "Ver mis TT dirigidos" }).click();
  await page.getByRole("heading", { name: "TT que diriges" }).waitFor();
  check(page.url().endsWith("/panel/tt-dirigidos"), "el docente llega a «TT que diriges» desde su Inicio");
  check((await page.getByRole("navigation", { name: "Navegación" }).getByRole("link", { name: "TT que diriges" }).count()) === 0, "la barra de navegación no crece: no hay sección nueva");
  const articulo = page.getByRole("article", { name: /Análisis de series/ });
  await articulo.getByRole("button", { name: "Revisé y firmé el reporte" }).waitFor();
  await foto(page, "05-director-visto-bueno", { fullPage: true });
  await articulo.getByRole("button", { name: "Revisé y firmé el reporte" }).click();
  await articulo.getByText("Registraste que revisaste y firmaste el reporte.").waitFor();
  check(sql(`SELECT count(*) FROM trabajos_terminales_vistos_buenos`) === "1", "el visto bueno queda registrado (quién y cuándo)");
  check(sql(`SELECT estado FROM trabajos_terminales WHERE id = ${TT}`) === "documentacion_entregada", "el visto bueno no cambia el estado del TT");
  check((await articulo.getByRole("button", { name: "Revisé y firmé el reporte" }).count()) === 0, "ya no se ofrece marcarlo otra vez");
  await foto(page, "06-director-registrado", { fullPage: true });
  await ctx.close();

  console.log("D. Auxiliar y consulta: solo ven la documentación (HU-M3-07)");
  for (const [correo, clave] of [["martin.rangel@ipn.mx", "auxiliar"], ["rosamaria.beltran@ipn.mx", "consulta"]]) {
    ({ ctx, page } = await abrir(browser, correo, "PersonalDemo1"));
    await page.goto(`${BASE}/panel/trabajo-terminal`);
    await page.getByRole("table", { name: "Trabajos terminales inscritos" }).waitFor();
    await page.getByRole("button", { name: /Ver la documentación del TT «Análisis de series/ }).click();
    const panel = page.getByRole("region", { name: /Documentación de Análisis de series/ });
    await panel.waitFor();
    check((await panel.getByRole("button", { name: "Aprobar documentación" }).count()) === 0, `${clave}: no ve el botón de aprobar`);
    check((await panel.getByRole("button", { name: "Rechazar" }).count()) === 0, `${clave}: no ve el botón de rechazar`);
    check(await panel.getByText("Solo el Secretario Ejecutivo aprueba o rechaza la documentación.").isVisible(), `${clave}: se le explica quién valida`);
    check((await panel.getByRole("button", { name: /Descargar/ }).count()) === 2, `${clave}: puede descargar los dos PDF`);
    if (clave === "auxiliar") await foto(page, "07-auxiliar-solo-ver", { fullPage: true });
    await ctx.close();
  }

  console.log("E. Secretario Ejecutivo: rechaza y aprueba (HU-M3-07)");
  ({ ctx, page } = await abrir(browser, "karla.islas@ipn.mx", "PersonalDemo1"));
  await page.goto(`${BASE}/panel/trabajo-terminal`);
  await page.getByRole("table", { name: "Trabajos terminales inscritos" }).waitFor();
  await page.getByRole("button", { name: /Revisar la documentación del TT «Análisis de series/ }).click();
  const panelEj = page.getByRole("region", { name: /Documentación de Análisis de series/ });
  await panelEj.getByRole("button", { name: "Aprobar documentación" }).waitFor();
  check(await panelEj.getByText(/Patricia/).first().isVisible(), "se ve que el director marcó su visto bueno");
  await foto(page, "08-ejecutivo-revision", { fullPage: true });
  const [descarga] = await Promise.all([page.waitForEvent("download"), panelEj.getByRole("button", { name: /Descargar reporte final/ }).click()]);
  check(descarga.suggestedFilename() === "reporte-final.pdf", "el reporte se descarga con su nombre original");
  await panelEj.getByRole("button", { name: "Rechazar" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Rechazar" }).click();
  await page.getByRole("dialog").getByRole("alert").waitFor();
  check(true, "rechazar sin motivo se bloquea con un mensaje");
  await foto(page, "09-ejecutivo-rechazo-sin-motivo");
  await page.getByRole("dialog").getByRole("textbox").fill("Falta la firma del segundo director en la hoja 3.");
  await page.getByRole("dialog").getByRole("button", { name: "Rechazar" }).click();
  await page.getByRole("dialog").waitFor({ state: "detached" });
  check(sql(`SELECT estado FROM trabajos_terminales WHERE id = ${TT}`) === "inscrito", "el TT regresa a inscrito");
  check(sql(`SELECT estado FROM trabajos_terminales_entregas WHERE tt_id = ${TT}`) === "rechazada", "la entrega queda rechazada");
  await ctx.close();

  ({ ctx, page } = await abrir(browser, "mariajose.cornejo@alumno.ipn.mx", "AlumnoDemo1", 390, 800));
  await page.goto(`${BASE}/panel/trabajo-terminal`);
  await page.getByText("La CATT rechazó tu entrega 1.").waitFor();
  check(await page.getByText("Falta la firma del segundo director en la hoja 3.").isVisible(), "la alumna ve el motivo del rechazo y qué hacer");
  check(await sinDesborde(page), "390 px: sin desborde horizontal con el rechazo");
  await foto(page, "10-alumna-rechazo-390", { fullPage: true });
  await page.getByLabel("Reporte final firmado por los directores").setInputFiles(REPORTE_2);
  await page.getByLabel("Acuse firmado por el jurado y el profesor de seguimiento").setInputFiles(ACUSE_2);
  await page.getByRole("button", { name: "Enviar documentación" }).click();
  await page.getByRole("heading", { name: "Tu documentación está en revisión" }).waitFor();
  check(sql(`SELECT count(*) FROM trabajos_terminales_entregas WHERE tt_id = ${TT}`) === "2", "la nueva entrega no borra la rechazada: quedan dos en el historial");
  await page.getByText(/Historial de entregas \(2\)/).click();
  await page.getByRole("heading", { name: "Entrega 1" }).waitFor();
  check(true, "el historial muestra las dos entregas");
  check(await sinDesborde(page), "390 px: sin desborde horizontal con el historial");
  await foto(page, "11-alumna-historial-390", { fullPage: true });
  await ctx.close();

  ({ ctx, page } = await abrir(browser, "karla.islas@ipn.mx", "PersonalDemo1"));
  await page.goto(`${BASE}/panel/trabajo-terminal`);
  await page.getByRole("button", { name: /Revisar la documentación del TT «Análisis de series/ }).click();
  await page.getByRole("region", { name: /Documentación de Análisis de series/ }).getByRole("button", { name: "Aprobar documentación" }).click();
  await foto(page, "12-ejecutivo-confirma-aprobar");
  await page.getByRole("dialog").getByRole("button", { name: "Aprobar", exact: true }).click();
  await page.getByRole("dialog").waitFor({ state: "detached" });
  await page.waitForTimeout(400);
  check(sql(`SELECT estado FROM trabajos_terminales WHERE id = ${TT}`) === "listo_para_presentar", "el TT queda listo para presentar");
  check(sql(`SELECT count(*) FROM bitacora WHERE id > ${maxBitacora} AND accion = 'aprobar_documentacion_tt'`) === "1", "la bitácora registra la aprobación");
  await foto(page, "13-ejecutivo-listo", { fullPage: true });
  await ctx.close();

  ({ ctx, page } = await abrir(browser, "mariajose.cornejo@alumno.ipn.mx", "AlumnoDemo1"));
  await page.goto(`${BASE}/panel/trabajo-terminal`);
  await page.getByRole("heading", { name: "Tu documentación fue validada" }).waitFor();
  check(await page.getByText("Listo para presentar").first().isVisible(), "la alumna ve «Listo para presentar»");
  await foto(page, "14-alumna-listo", { fullPage: true });
  await ctx.close();

  console.log("F. Fecha límite vencida: reprobado por incumplimiento y resolución (HU-M3-10)");
  sql(`UPDATE calendario_actividades SET inicio = '${dia(-12)}', fin = '${dia(-2)}' WHERE periodo = '${PERIODO_VENCIDO}' AND etapa = 'entrega_reporte_acuse'`);
  ({ ctx, page } = await abrir(browser, "alejandra.reyes@alumno.ipn.mx", "AlumnoDemo1", 390, 800));
  await page.goto(`${BASE}/panel/trabajo-terminal`);
  await page.getByRole("heading", { name: "No se validó la documentación a tiempo" }).waitFor();
  check(sql(`SELECT estado FROM trabajos_terminales WHERE id = ${TT_VENCIDO}`) === "reprobado_incumplimiento", "al consultar «mi TT» corre el vencimiento");
  check(sql(`SELECT count(*) FROM bitacora WHERE id > ${maxBitacora} AND accion = 'vencimiento_trabajo_terminal' AND usuario_id IS NULL`) === "1", "bitácora: motivo del vencimiento con actor sistema");
  check(await sinDesborde(page), "390 px: sin desborde con el incumplimiento");
  await foto(page, "15-alumna-incumplimiento-390", { fullPage: true });
  await ctx.close();

  ({ ctx, page } = await abrir(browser, "karla.islas@ipn.mx", "PersonalDemo1"));
  await page.goto(`${BASE}/panel/trabajo-terminal`);
  await page.getByText("Reprobados por incumplimiento (1)").click();
  await page.getByRole("button", { name: /Resolver el caso de/ }).waitFor();
  await foto(page, "16-ejecutivo-incumplimientos", { fullPage: true });
  const fila = page.getByRole("row").filter({ hasText: "Plataforma web" });
  check((await fila.getByRole("button", { name: /Dar de baja/ }).count()) === 0, "un TT reprobado por incumplimiento no ofrece «Dar de baja»");
  await page.getByRole("button", { name: /Resolver el caso de/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Resolver caso" }).click();
  await page.getByRole("dialog").getByRole("alert").waitFor();
  check(true, "resolver sin motivo se bloquea");
  await page.getByRole("dialog").getByRole("textbox").fill("La firma del jurado se retrasó por causas ajenas al equipo.");
  await page.getByRole("dialog").getByRole("button", { name: "Resolver caso" }).click();
  await page.getByRole("dialog").waitFor({ state: "detached" });
  await page.waitForTimeout(400);
  check(sql(`SELECT estado FROM trabajos_terminales WHERE id = ${TT_VENCIDO}`) === "inscrito", "el TT vuelve a inscrito");
  check(sql(`SELECT count(*) FROM bitacora WHERE id > ${maxBitacora} AND accion = 'resolver_incumplimiento_tt'`) === "1", "la bitácora registra la resolución");
  await ctx.close();

  ({ ctx, page } = await abrir(browser, "alejandra.reyes@alumno.ipn.mx", "AlumnoDemo1"));
  await page.goto(`${BASE}/panel/trabajo-terminal`);
  await page.getByRole("heading", { name: "Entrega tu documentación" }).waitFor();
  check(await page.getByText("La CATT extendió el plazo de tu equipo.").isVisible(), "la alumna puede entregar y ve que la CATT extendió el plazo");
  await ctx.close();

  console.log("G. Móvil: CATT y director sin desborde");
  for (const [correo, pw, ruta] of [["karla.islas@ipn.mx", "PersonalDemo1", "/panel/trabajo-terminal"], ["patricia.guzman@ipn.mx", "DocenteDemo1", "/panel/tt-dirigidos"], ["karla.islas@ipn.mx", "PersonalDemo1", `/panel/calendario?periodo=${PERIODO}`]]) {
    ({ ctx, page } = await abrir(browser, correo, pw, 390, 800));
    await page.goto(`${BASE}${ruta}`);
    await page.waitForLoadState("networkidle");
    check(await sinDesborde(page), `390 px sin desborde en ${ruta} (${correo.split("@")[0]})`);
    if (correo.startsWith("patricia")) await foto(page, "17-director-390", { fullPage: true });
    if (ruta.includes("calendario")) await foto(page, "18-calendario-390", { fullPage: true });
    await ctx.close();
  }
} finally {
  const archivos = sql(
    `SELECT reporte_archivo FROM trabajos_terminales_entregas WHERE tt_id > ${maxTT} UNION ALL SELECT acuse_archivo FROM trabajos_terminales_entregas WHERE tt_id > ${maxTT}`,
  )
    .split("\n")
    .filter(Boolean);
  for (const a of archivos) fs.rmSync(path.join(DIR_PDF, a), { force: true });
  sql(`DELETE FROM trabajos_terminales WHERE id > ${maxTT}`);
  sql(`DELETE FROM bitacora WHERE id > ${maxBitacora} AND entidad IN ('trabajos_terminales', 'calendario_periodo', 'calendario_actividades')`);
  const previos = periodosPrevios.filter(Boolean).map((p) => `'${p}'`).join(",") || "''";
  sql(`DELETE FROM calendario_periodo WHERE periodo IN ('${PERIODO}', '${PERIODO_VENCIDO}') AND periodo NOT IN (${previos})`);
  const [estado, academia] = inicialP1.split("|");
  sql(`UPDATE protocolos SET estado = '${estado}', academia_id = ${academia ? academia : "NULL"} WHERE id = ${P_UNO}`);
  fs.rmSync(TMP, { recursive: true, force: true });
  await browser.close();
}
console.log(`\n${ok} correctas, ${fail} fallas`);
console.log(`Capturas guardadas en: ${DIR}/shots`);
process.exit(fail ? 1 : 0);
