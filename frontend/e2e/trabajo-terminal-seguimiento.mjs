import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const require = createRequire(`${process.cwd()}/`);
const { chromium } = require("playwright");

// Módulo 3, parte 5: grupo y profesor de seguimiento (individual y por lote),
// avances, calificación de seguimiento y asistencia, y consulta de los TT para
// docentes (HU-M3-03, 04, 05 y 11). Corre contra la base de pruebas recién
// sembrada (ver docs/pruebas.md). Lo que crea la corrida (calendario, TT,
// avances, calificaciones y bitácora) se deshace en finally.

const BASE = process.env.BASE_URL || "http://localhost:5173";
const API = process.env.API_ORIGIN || "http://localhost:3000";
const DIR = process.env.CAPTURAS || path.join(os.tmpdir(), "escatt-e2e-trabajo-terminal-seguimiento");
fs.mkdirSync(path.join(DIR, "shots"), { recursive: true });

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
const idP = (like) => Number(sql(`SELECT id FROM protocolos WHERE titulo LIKE '${like}'`));
const P4 = idP("Clasificación de imágenes%"); // equipo de 3, director Roberto, sinodales Patricia, Adriana y Gabriela
const P5 = idP("Análisis de series%"); // individual, director Patricia
const P7 = idP("Recomendador de rutas%"); // individual, director Francisco
const T4 = "Clasificación de imágenes";
const T5 = "Análisis de series";
const T7 = "Recomendador de rutas";
const protocolos = [P4, P5, P7];
const inicial = Object.fromEntries(
  sql(`SELECT id || '|' || estado || '|' || coalesce(academia_id::text, '') FROM protocolos WHERE id IN (${protocolos.join(",")})`)
    .split("\n")
    .map((f) => f.split("|"))
    .map(([id, estado, academia]) => [id, { estado, academia }]),
);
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
const fila = (page, titulo) => page.getByRole("row").filter({ hasText: titulo });
const tarjeta = (page, titulo) => page.getByRole("article").filter({ hasText: titulo });

const browser = await chromium.launch();
let tkEjecutivo;
try {
  for (const id of protocolos) sql(`UPDATE protocolos SET estado = 'aprobado' WHERE id = ${id}`);
  tkEjecutivo = await login("karla.islas@ipn.mx", "PersonalDemo1");

  const protocolo = ["propuestas", "platica", "registro", "asignacion_sinodales", "evaluacion_1", "dictamenes_1", "registro_reestructurados", "evaluacion_2", "dictamenes_2"].map(
    (etapa, i) => ({ etapa, inicio: dia(1 + 2 * i), fin: dia(2 + 2 * i) }),
  );
  let r = await llamar("PUT", `/calendario/${PERIODO}`, tkEjecutivo, {
    actividades: [...protocolo, { etapa: "calificaciones_seguimiento", inicio: dia(-2), fin: dia(10), nota: "Captura la calificación de seguimiento" }],
  });
  check(r.status === 200, "se guarda el borrador con la etapa «calificaciones de seguimiento»");
  r = await llamar("POST", `/calendario/${PERIODO}/publicar`, tkEjecutivo);
  check(r.status === 200, "se publica el calendario");
  const ids = {};
  for (const [clave, protocoloId] of [["t4", P4], ["t5", P5], ["t7", P7]]) {
    r = await llamar("POST", "/trabajos-terminales", tkEjecutivo, { protocolo_id: protocoloId, periodo: PERIODO });
    ids[clave] = r.datos?.id;
  }
  check(ids.t4 && ids.t5 && ids.t7, "se inscriben los tres TT de la corrida");

  console.log("A. CATT: asignación por lote (HU-M3-03)");
  {
    const { ctx, page } = await abrir(browser, "karla.islas@ipn.mx", "PersonalDemo1");
    await page.goto(`${BASE}/panel/trabajo-terminal`);
    await fila(page, T4).first().waitFor();
    check((await page.getByRole("columnheader", { name: "Seguimiento" }).count()) === 1, "el listado trae la columna Seguimiento");
    check((await fila(page, T4).getByText("Sin asignar", { exact: true }).count()) >= 1, "los TT nuevos aparecen «Sin asignar»");
    await page.getByLabel("Seguimiento", { exact: true }).selectOption("sin_asignar");
    await fila(page, T4).first().waitFor();
    const conteos = [await fila(page, T4).count(), await fila(page, T5).count(), await fila(page, T7).count()];
    check(conteos.every((n) => n === 1), `el filtro «Sin asignar» muestra los tres TT (${conteos.join(",")})`);
    await page.getByLabel("Seguimiento", { exact: true }).selectOption("");
    await fila(page, T4).first().waitFor();

    await page.getByRole("checkbox", { name: new RegExp(`Elegir «.*${T4}`) }).check();
    await page.getByRole("checkbox", { name: new RegExp(`Elegir «.*${T5}`) }).check();
    await page.getByRole("checkbox", { name: new RegExp(`Elegir «.*${T7}`) }).check();
    await page.getByRole("button", { name: "Asignar grupo y profesor (3)" }).waitFor();
    await foto(page, "01-catt-seleccion-lote", { fullPage: true });
    await page.getByRole("button", { name: "Asignar grupo y profesor (3)" }).click();
    const form = page.getByRole("form", { name: "Asignar grupo y profesor de seguimiento" });
    await form.waitFor();
    check((await form.getByLabel(/Motivo de la reasignación/).count()) === 0, "una primera asignación no pide motivo");
    await form.getByRole("button", { name: "Asignar" }).click();
    check(await page.getByText("Escribe el grupo con 2 a 10 letras o números").isVisible(), "sin grupo no se envía");
    await form.getByLabel("Grupo").fill("5cm1");
    await form.getByRole("button", { name: "Asignar" }).click();
    check(await page.getByText("Elige al profesor de seguimiento").isVisible(), "sin profesor no se envía");
    await form.getByLabel("Profesor de seguimiento").selectOption({ label: /Norma/ }).catch(async () => {
      const opciones = await form.getByLabel("Profesor de seguimiento").locator("option").allTextContents();
      await form.getByLabel("Profesor de seguimiento").selectOption({ label: opciones.find((o) => /Norma/.test(o)) });
    });
    await foto(page, "02-catt-formulario-lote");
    await form.getByRole("button", { name: "Asignar" }).click();
    await page.getByText("1 TT con el seguimiento asignado", { exact: false }).or(page.getByText("3 TT con el seguimiento asignado")).first().waitFor();
    check(true, "un solo aviso de resultado del lote");
    await fila(page, T4).getByText("5CM1").first().waitFor();
    check((await page.getByText("5CM1", { exact: true }).count()) >= 3, "los tres TT quedan en el grupo 5CM1 (en mayúsculas)");
    check((await fila(page, T4).getByText(/Norma/).count()) >= 1, "con el profesor elegido");
    check(r && sql(`SELECT count(*) FROM trabajos_terminales WHERE id IN (${ids.t4},${ids.t5},${ids.t7}) AND grupo = '5CM1'`) === "3", "la base guarda los tres");
    check(sql(`SELECT count(*) FROM bitacora WHERE accion = 'asignar_seguimiento_tt' AND id > ${maxBitacora}`) === "3", "la bitácora registra las tres asignaciones");
    check(await sinDesborde(page), "1280 px sin desborde horizontal");

    console.log("A2. CATT: reasignación individual con motivo");
    await fila(page, T5).getByRole("button", { name: /Reasignar el seguimiento del TT/ }).click();
    const form2 = page.getByRole("form", { name: "Asignar grupo y profesor de seguimiento" });
    await form2.waitFor();
    check((await form2.getByLabel("Grupo").inputValue()) === "5CM1", "el formulario individual parte de lo asignado");
    await form2.getByLabel("Grupo").fill("6CV2");
    await form2.getByRole("button", { name: "Asignar" }).click();
    check(await page.getByText("Escribe el motivo de la reasignación").isVisible(), "reasignar exige el motivo");
    await form2.getByLabel(/Motivo de la reasignación/).fill("Cambio de horario del grupo");
    await foto(page, "03-catt-reasignacion");
    await form2.getByRole("button", { name: "Asignar" }).click();
    await page.getByText("Seguimiento asignado.").waitFor();
    await fila(page, T5).getByText("6CV2").first().waitFor();
    check(true, "el TT individual pasa al grupo 6CV2");
    await fila(page, T5).getByText("Historial de asignaciones").click();
    await fila(page, T5).getByText(/Reasignado el/).waitFor();
    check((await fila(page, T5).getByText(/Antes: 5CM1/).count()) === 1 && (await fila(page, T5).getByText(/Motivo: Cambio de horario/).count()) === 1, "el historial muestra el antes y el motivo");
    await foto(page, "04-catt-historial", { fullPage: true });
    await ctx.close();
  }

  console.log("A3. Auxiliar y consulta no asignan");
  for (const correo of ["martin.rangel@ipn.mx", "rosamaria.beltran@ipn.mx"]) {
    const { ctx, page } = await abrir(browser, correo, "PersonalDemo1");
    await page.goto(`${BASE}/panel/trabajo-terminal`);
    await fila(page, T4).first().waitFor();
    check((await page.getByRole("checkbox", { name: /Elegir/ }).count()) === 0, `${correo.split("@")[0]}: sin casillas de selección`);
    check((await page.getByRole("button", { name: /seguimiento del TT/ }).count()) === 0, `${correo.split("@")[0]}: sin botón para asignar`);
    check((await fila(page, T4).getByText("5CM1").count()) >= 1, `${correo.split("@")[0]}: ve el grupo asignado`);
    await ctx.close();
  }

  // Patricia es la profesora de seguimiento del TT de Roberto (P4).
  r = await llamar("PUT", `/trabajos-terminales/${ids.t4}/seguimiento`, tkEjecutivo, {
    grupo: "5CM3",
    profesor_id: Number(sql("SELECT id FROM usuarios WHERE correo = 'patricia.guzman@ipn.mx'")),
    motivo: "La profesora de seguimiento es sinodal del equipo",
  });
  check(r.status === 200, "se asigna a Patricia como profesora de seguimiento de P4");

  console.log("B. Docentes: consulta y avances (HU-M3-04 y HU-M3-11)");
  {
    const { ctx, page } = await abrir(browser, "roberto.mendoza@ipn.mx", "DocenteDemo1");
    await page.goto(`${BASE}/panel`);
    await page.getByRole("link", { name: "Ver mis TT en curso" }).waitFor();
    await page.waitForLoadState("networkidle");
    check((await page.getByText("Próximamente podrás consultar").count()) === 0, "el Inicio docente ya no dice «próximamente»");
    check((await page.getByRole("link", { name: "Ver mis TT en curso" }).count()) === 1, "el Inicio docente enlaza a la consulta de TT");
    check((await page.getByRole("link", { name: "Seguimiento de mis grupos" }).count()) === 0, "sin grupo asignado no se ofrece el seguimiento");
    await foto(page, "05-inicio-docente");
    await page.getByRole("link", { name: "Ver mis TT en curso" }).click();
    await page.getByRole("heading", { name: "Trabajos terminales en curso" }).waitFor();
    await tarjeta(page, T4).waitFor();
    check((await page.getByRole("article").count()) === 1, "el director ve solo el TT que dirige");
    check((await page.getByText("Solo lectura", { exact: true }).count()) === 1, "la pantalla se anuncia de solo lectura");
    check((await tarjeta(page, T4).getByText("Director", { exact: true }).count()) === 1 && (await tarjeta(page, T4).getByText("Inscrito").count()) === 1, "muestra su papel, la etapa y el estado");
    check((await tarjeta(page, T4).getByText(/5CM3/).count()) === 1, "muestra el grupo de seguimiento");
    await tarjeta(page, T4).getByText(/^Avances/).click();
    await tarjeta(page, T4).getByText("Todavía no hay reuniones registradas.").waitFor();
    await tarjeta(page, T4).getByRole("button", { name: "Registrar reunión" }).click();
    await tarjeta(page, T4).getByRole("button", { name: "Guardar reunión" }).click();
    check(await page.getByText("Escribe las observaciones de la reunión.").isVisible(), "no se guarda una reunión sin observaciones");
    const fecha = tarjeta(page, T4).getByLabel("Fecha de la reunión");
    check((await fecha.getAttribute("max")) === dia(0), "el calendario no deja elegir una fecha futura");
    await fecha.fill(dia(-3));
    await tarjeta(page, T4).getByLabel("Observaciones").fill("Se revisó el marco teórico y se definió el corpus.");
    await foto(page, "06-director-registra-avance");
    await tarjeta(page, T4).getByRole("button", { name: "Guardar reunión" }).click();
    await page.getByText("Reunión registrada.").waitFor();
    await tarjeta(page, T4).getByText("Se revisó el marco teórico y se definió el corpus.").waitFor();
    check((await tarjeta(page, T4).getByText(/^Avances \(1\)/).count()) === 1, "el contador de avances sube a 1");
    await tarjeta(page, T4).getByRole("button", { name: /Editar la reunión/ }).click();
    await tarjeta(page, T4).getByLabel("Observaciones").fill("Se revisó el marco teórico, el corpus y la métrica.");
    await tarjeta(page, T4).getByRole("button", { name: "Guardar reunión" }).click();
    await page.getByText("Reunión actualizada.").waitFor();
    check((await tarjeta(page, T4).getByText(/la métrica/).count()) === 1 && (await tarjeta(page, T4).getByText(/editada/).count()) === 1, "el autor corrige su reunión y queda marcada como editada");
    check(await sinDesborde(page), "consulta del director: 1280 px sin desborde");
    await ctx.close();
  }
  {
    const { ctx, page } = await abrir(browser, "patricia.guzman@ipn.mx", "DocenteDemo1");
    await page.goto(`${BASE}/panel/tt-consulta`);
    await tarjeta(page, T4).waitFor();
    check((await page.getByRole("article").count()) === 2, "Patricia ve el TT donde es sinodal y el que dirige");
    check((await tarjeta(page, T4).getByText("Sinodal", { exact: true }).count()) === 1 && (await tarjeta(page, T5).getByText("Director", { exact: true }).count()) === 1, "cada TT con su papel");
    check((await page.getByLabel("Mostrar").count()) === 1, "con dos papeles se ofrece el filtro");
    await page.getByLabel("Mostrar").selectOption("sinodal");
    check((await page.getByRole("article").count()) === 1, "el filtro deja solo donde es sinodal");
    await page.getByLabel("Mostrar").selectOption("");
    await tarjeta(page, T4).getByText(/^Avances/).click();
    await tarjeta(page, T4).getByText(/la métrica/).waitFor();
    check((await tarjeta(page, T4).getByRole("button", { name: /Editar la reunión/ }).count()) === 0, "nadie edita la reunión de otro docente: no hay botón Editar");
    await tarjeta(page, T4).getByRole("button", { name: "Registrar reunión" }).click();
    await tarjeta(page, T4).getByLabel("Observaciones").fill("Avance del prototipo; falta la evaluación.");
    await tarjeta(page, T4).getByRole("button", { name: "Guardar reunión" }).click();
    await page.getByText("Reunión registrada.").waitFor();
    check((await tarjeta(page, T4).getByRole("button", { name: /Editar la reunión/ }).count()) === 1, "solo puede editar la suya");
    await foto(page, "07-sinodal-historial", { fullPage: true });
    await ctx.close();
  }
  {
    const { ctx, page } = await abrir(browser, "sandra.diaz@ipn.mx", "DocenteDemo1");
    await page.goto(`${BASE}/panel/tt-consulta`);
    await tarjeta(page, T4).waitFor();
    check((await page.getByRole("article").count()) === 1, "la presidenta de la academia ve el TT turnado a su academia");
    check((await tarjeta(page, T4).getByText("Presidente de academia", { exact: true }).count()) === 1, "con su papel");
    check((await tarjeta(page, T4).getByText(/^Avances/).count()) === 0 && (await tarjeta(page, T4).getByRole("button").count()) === 0, "solo lectura: sin avances ni acciones");
    await foto(page, "08-presidente-academia");
    await ctx.close();
  }
  {
    const { ctx, page } = await abrir(browser, "norma.guerrero@ipn.mx", "DocenteDemo1");
    await page.goto(`${BASE}/panel/tt-consulta`);
    await page.getByText("Todavía no tienes trabajos terminales en curso.").waitFor();
    check(true, "un docente sin TT ve el mensaje vacío");
    await ctx.close();
  }

  console.log("C. Profesor de seguimiento: calificación y asistencia (HU-M3-05)");
  {
    const { ctx, page } = await abrir(browser, "patricia.guzman@ipn.mx", "DocenteDemo1");
    await page.goto(`${BASE}/panel`);
    await page.getByRole("link", { name: "Seguimiento de mis grupos" }).click();
    await page.getByRole("heading", { name: "Seguimiento de mis grupos" }).waitFor();
    await page.getByRole("heading", { name: "Grupo 5CM3" }).waitFor();
    check((await page.getByRole("article").count()) === 1, "solo ve los TT de su grupo");
    const form = page.getByRole("form", { name: "Calificación de seguimiento y asistencia" });
    await form.getByLabel(/Calificación de Diego/).waitFor();
    check((await form.getByRole("row").count()) === 4, "una fila por alumno del equipo (3) más el encabezado");
    check(await page.getByText(/Puedes capturar y corregir hasta el/).isVisible(), "dice hasta cuándo se puede capturar");
    await form.getByLabel(/Calificación de Diego/).fill("11");
    await form.getByRole("button", { name: "Guardar" }).click();
    check(await page.getByText("La calificación va de 0,0 a 10,0.").isVisible(), "fuera de rango no se guarda");
    await form.getByLabel(/Calificación de Diego/).fill("8,55");
    await form.getByRole("button", { name: "Guardar" }).click();
    check(await page.getByText("admite un solo decimal").isVisible(), "dos decimales no se aceptan");
    await form.getByLabel(/Calificación de Diego/).fill("8,5");
    await form.getByLabel(/Asistencia de Diego/).fill("101");
    await form.getByRole("button", { name: "Guardar" }).click();
    check(await page.getByText("La asistencia es un entero de 0 a 100.").isVisible(), "asistencia mayor a 100 no se acepta");
    check(sql(`SELECT count(*) FROM trabajos_terminales_seguimiento WHERE tt_id = ${ids.t4}`) === "0", "no se guardó nada con datos inválidos");
    await form.getByLabel(/Asistencia de Diego/).fill("95");
    await form.getByLabel(/Calificación de Luis/).fill("9.5");
    await form.getByLabel(/Asistencia de Luis/).fill("100");
    await form.getByLabel(/Calificación de Valeria/).fill("10");
    await foto(page, "09-profesor-captura");
    await form.getByRole("button", { name: "Guardar" }).click();
    await page.getByText("Calificación y asistencia guardadas.").waitFor();
    check(sql(`SELECT calificacion::text || '/' || asistencia FROM trabajos_terminales_seguimiento WHERE tt_id = ${ids.t4} AND alumno_id = (SELECT id FROM usuarios WHERE correo = 'diego.torres@alumno.ipn.mx')`) === "8.5/95", "Diego queda con 8,5 y 95");
    check((await form.getByLabel(/Calificación de Luis/).inputValue()) === "9,5", "se vuelve a mostrar con coma decimal");
    check(sql(`SELECT count(*) FROM bitacora WHERE accion = 'capturar_seguimiento_tt' AND id > ${maxBitacora}`) === "1", "la bitácora registra la captura");
    await page.reload();
    await page.getByRole("form", { name: "Calificación de seguimiento y asistencia" }).getByLabel(/Calificación de Valeria/).waitFor();
    check((await page.getByLabel(/Calificación de Valeria/).inputValue()) === "10,0", "lo capturado persiste");
    check(await sinDesborde(page), "seguimiento: 1280 px sin desborde");

    // Cierre: el último día del Calendario ya pasó.
    sql(`UPDATE calendario_actividades SET fin = '${dia(-1)}' WHERE periodo = '${PERIODO}' AND etapa = 'calificaciones_seguimiento'`);
    await page.reload();
    await page.getByText(/La captura cerró el/).waitFor();
    check((await page.getByLabel(/Calificación de Diego/).count()) === 0 && (await page.getByRole("button", { name: "Guardar" }).count()) === 0, "pasado el cierre ya no hay campos ni botón Guardar");
    check((await page.getByRole("cell", { name: "8,5" }).count()) === 1, "las calificaciones capturadas se siguen viendo");
    await foto(page, "10-profesor-captura-cerrada");
    sql(`UPDATE calendario_actividades SET fin = '${dia(10)}' WHERE periodo = '${PERIODO}' AND etapa = 'calificaciones_seguimiento'`);
    await ctx.close();
  }
  {
    // El director del TT, si no es el profesor, no tiene la captura.
    const { ctx, page } = await abrir(browser, "roberto.mendoza@ipn.mx", "DocenteDemo1");
    await page.goto(`${BASE}/panel/tt-seguimiento`);
    await page.getByText("La CATT todavía no te asigna ningún grupo de seguimiento.").waitFor();
    check(true, "quien no es profesor de seguimiento no ve ningún grupo");
    await ctx.close();
  }

  console.log("D. Alumno: seguimiento de su TT");
  {
    const { ctx, page } = await abrir(browser, "diego.torres@alumno.ipn.mx", "AlumnoDemo1");
    await page.goto(`${BASE}/panel/trabajo-terminal`);
    await page.getByRole("region", { name: "Seguimiento" }).waitFor();
    check(await page.getByText(/Grupo 5CM3 · profesor de seguimiento: Patricia/).isVisible(), "el alumno ve su grupo y su profesor de seguimiento");
    await page.getByText(/^Reuniones de avance/).click();
    await page.getByText("Avance del prototipo; falta la evaluación.").waitFor();
    check((await page.getByRole("button", { name: /Editar la reunión|Registrar reunión/ }).count()) === 0, "el alumno solo lee el historial");
    check((await page.getByText(/8,5|Calificación de seguimiento/).count()) === 0, "el alumno no ve la calificación de seguimiento");
    await foto(page, "11-alumno-seguimiento", { fullPage: true });
    await ctx.close();
  }

  console.log("E. 390 px sin desborde");
  for (const [correo, clave, ruta] of [
    ["karla.islas@ipn.mx", "PersonalDemo1", "/panel/trabajo-terminal"],
    ["roberto.mendoza@ipn.mx", "DocenteDemo1", "/panel/tt-consulta"],
    ["patricia.guzman@ipn.mx", "DocenteDemo1", "/panel/tt-seguimiento"],
    ["diego.torres@alumno.ipn.mx", "AlumnoDemo1", "/panel/trabajo-terminal"],
    ["patricia.guzman@ipn.mx", "DocenteDemo1", "/panel"],
  ]) {
    const { ctx, page } = await abrir(browser, correo, clave, 390, 800);
    await page.goto(`${BASE}${ruta}`);
    await page.waitForLoadState("networkidle");
    check(await sinDesborde(page), `${correo.split("@")[0]} ${ruta}: sin desborde a 390 px`);
    if (ruta === "/panel/tt-seguimiento") await foto(page, "12-movil-seguimiento", { fullPage: true });
    if (ruta === "/panel/trabajo-terminal" && correo.startsWith("karla")) await foto(page, "13-movil-catt", { fullPage: true });
    await ctx.close();
  }
} finally {
  sql(`DELETE FROM trabajos_terminales WHERE id > ${maxTT}`);
  sql(`DELETE FROM bitacora WHERE id > ${maxBitacora} AND entidad IN ('trabajos_terminales', 'calendario_actividades', 'calendario_periodo')`);
  const previos = periodosPrevios.filter(Boolean).map((p) => `'${p}'`).join(",");
  sql(`DELETE FROM calendario_periodo WHERE periodo = '${PERIODO}'${previos ? ` AND periodo NOT IN (${previos})` : ""}`);
  for (const id of protocolos) {
    sql(`UPDATE protocolos SET estado = '${inicial[id].estado}', academia_id = ${inicial[id].academia || "NULL"} WHERE id = ${id}`);
  }
  await browser.close();
}
console.log(`\n${ok} comprobaciones correctas, ${fail} fallas`);
process.exit(fail ? 1 : 0);
