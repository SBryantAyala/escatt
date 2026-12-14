import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const require = createRequire(`${process.cwd()}/`);
const { chromium } = require("playwright");

// Módulo 3, parte 3B: alta por lote desde «Aprobados sin TT» y baja de un TT
// con motivo (HU-M3-01 ajustada y HU-M3-12). Corre contra la base de pruebas
// recién sembrada (ver docs/pruebas.md). Los TT, la bitácora y los estados de
// protocolo que toca la corrida se deshacen en finally.

const BASE = process.env.BASE_URL || "http://localhost:5173";
const API = process.env.API_ORIGIN || "http://localhost:3000";
const DIR = process.env.CAPTURAS || path.join(os.tmpdir(), "escatt-e2e-trabajo-terminal-baja-lote");
fs.mkdirSync(path.join(DIR, "shots"), { recursive: true });

const sql = (q) =>
  execFileSync("psql", ["-At", "-v", "ON_ERROR_STOP=1"], {
    input: q,
    env: { ...process.env, PGCLIENTENCODING: "UTF8" },
  })
    .toString()
    .replace(/\r\n/g, "\n")
    .trim();

let ok = 0;
let fail = 0;
let erroresConsola = 0;
let erroresPagina = 0;

const check = (cond, msg) => {
  if (cond) {
    ok++;
    console.log("  ok  ", msg);
  } else {
    fail++;
    console.log("  FALLA", msg);
  }
};

async function token(correo, password) {
  const r = await fetch(`${API}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ correo, password }),
  });
  return (await r.json()).token;
}

async function abrir(browser, correo, password, ancho = 1280, alto = 900) {
  const ctx = await browser.newContext({ viewport: { width: ancho, height: alto } });
  await ctx.addInitScript((t) => localStorage.setItem("escatt_token", t), await token(correo, password));
  const page = await ctx.newPage();
  page.on("pageerror", (e) => {
    erroresPagina++;
    fail++;
    console.log("  FALLA pageerror", e.message);
  });
  page.on("console", (m) => {
    // Los 409 de las pruebas de borde dejan un console.error del navegador.
    if (m.type() === "error" && !/status of (40[34]|409)/.test(m.text())) {
      erroresConsola++;
      fail++;
      console.log("  FALLA console.error:", m.text());
    }
  });
  return { ctx, page };
}

const listado = (p) => p.getByRole("table", { name: "Trabajos terminales inscritos" });
const bloque = (p) => p.getByRole("form", { name: "Dar de alta varios TT" });
const aviso = (p) => p.getByRole("status");
const idProtocolo = (titulo) => sql(`SELECT id FROM protocolos WHERE titulo = '${titulo}'`);

const T_INDIVIDUAL = "Análisis de series de tiempo para consumo energético"; // aprobado en la base sembrada
const T_EQUIPO = "Clasificación de imágenes médicas con redes convolucionales"; // en evaluación, equipo de 3
const T_UNO = sql("SELECT titulo FROM protocolos WHERE id = 1");
const T_DOS = sql("SELECT titulo FROM protocolos WHERE id = 2");
const ID_INDIVIDUAL = idProtocolo(T_INDIVIDUAL);
const ID_EQUIPO = idProtocolo(T_EQUIPO);
const ID_ACADEMIA = sql(`SELECT academia_id FROM protocolos WHERE id = ${ID_EQUIPO}`);

// Estado inicial de los protocolos que la corrida mueve, para dejarlos igual.
const tocados = [1, 2, ID_EQUIPO];
const inicial = Object.fromEntries(
  tocados.map((id) => [id, sql(`SELECT estado || '|' || coalesce(academia_id::text, '') FROM protocolos WHERE id = ${id}`)]),
);
const maxTTInicial = Number(sql("SELECT coalesce(max(id), 0) FROM trabajos_terminales"));
const maxBitacoraInicial = Number(sql("SELECT coalesce(max(id), 0) FROM bitacora"));

const aprobar = (id) =>
  sql(`UPDATE protocolos SET estado = 'aprobado', academia_id = coalesce(academia_id, ${ID_ACADEMIA}) WHERE id = ${id}`);
const sinTTApi = async (tk) => {
  const r = await fetch(`${API}/api/trabajos-terminales/aprobados-sin-tt`, { headers: { Authorization: `Bearer ${tk}` } });
  return r.json();
};

const browser = await chromium.launch();

try {
  // Cuatro aprobados sin TT: el sembrado, los protocolos 1 y 2 y el equipo de tres.
  aprobar(1);
  aprobar(2);
  aprobar(ID_EQUIPO);

  console.log("A. El bloque «Aprobados sin TT» aparece antes del listado (catt_ejecutivo)");
  let { ctx, page } = await abrir(browser, "karla.islas@ipn.mx", "PersonalDemo1");
  await page.goto(`${BASE}/panel/trabajo-terminal`);
  await bloque(page).waitFor();
  await page.getByRole("heading", { name: "Aprobados sin TT (4)" }).waitFor();
  check(true, "el encabezado lleva el contador de pendientes: «Aprobados sin TT (4)»");
  const filasBloque = await bloque(page).getByRole("row").count();
  check(filasBloque === 1 + 4, "la tabla muestra los 4 protocolos (más el encabezado)");
  const yBloque = (await bloque(page).boundingBox()).y;
  const yListado = (await page.getByText("Todavía no hay TT inscritos.").boundingBox()).y;
  check(yBloque < yListado, "el bloque va antes del listado de TT");
  const botonLote = page.getByRole("button", { name: /^Dar de alta seleccionados/ });
  check(await botonLote.isDisabled(), "con 0 elegidos el botón «Dar de alta seleccionados (0)» está deshabilitado");
  check(
    (await page.getByRole("button", { name: "Dar de alta un TT" }).count()) === 1,
    "el formulario individual sigue disponible como respaldo",
  );
  const opcionesPeriodo = await page.locator("#lote-tt-periodo option").allTextContents();
  check(
    opcionesPeriodo[0] === "El de cada protocolo" && opcionesPeriodo.length > 1,
    "el periodo es una lista cerrada, con «El de cada protocolo» como primera opción",
  );
  check((await page.locator("#lote-tt-etapa").inputValue()) === "TT-I", "la etapa empieza en TT-I");
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${DIR}/shots/01-lote-bloque.png`, fullPage: true });

  console.log("B. Alta de dos protocolos por lote, con periodo elegido");
  await page.getByRole("checkbox", { name: `Elegir «${T_UNO}»` }).check();
  await page.getByRole("checkbox", { name: `Elegir «${T_DOS}»` }).check();
  await page.getByRole("button", { name: "Dar de alta seleccionados (2)" }).waitFor();
  const periodoElegido = opcionesPeriodo[opcionesPeriodo.length - 1];
  await page.locator("#lote-tt-periodo").selectOption(periodoElegido);
  await page.getByRole("button", { name: "Dar de alta seleccionados (2)" }).click();
  await aviso(page).filter({ hasText: "2 TT dados de alta." }).waitFor();
  check(true, "un solo aviso informa «2 TT dados de alta.»");
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${DIR}/shots/02-lote-exito.png`, fullPage: true });
  await listado(page).getByRole("row").filter({ hasText: T_UNO }).waitFor();
  await listado(page).getByRole("row").filter({ hasText: T_DOS }).waitFor();
  check(true, "los dos TT aparecen en el listado sin recargar la página");
  await page.getByRole("heading", { name: "Aprobados sin TT (2)" }).waitFor();
  check(true, "el contador baja a «Aprobados sin TT (2)»");
  check(
    sql(`SELECT count(*) FROM trabajos_terminales WHERE id > ${maxTTInicial} AND periodo = '${periodoElegido}' AND etapa = 'TT-I'`) === "2",
    "en la base: 2 TT en TT-I con el periodo elegido",
  );
  check(
    sql(`SELECT count(*) FROM bitacora WHERE id > ${maxBitacoraInicial} AND accion = 'alta_trabajo_terminal' AND detalle::text LIKE '%lote%'`) === "2",
    "la bitácora registra las 2 altas marcadas como lote",
  );

  console.log("C. Lote con una falla: un aviso con el resultado y el motivo");
  await page.getByRole("checkbox", { name: `Elegir «${T_INDIVIDUAL}»` }).check();
  await page.getByRole("checkbox", { name: `Elegir «${T_EQUIPO}»` }).check();
  // Mientras la pantalla sigue mostrándolo, el equipo deja de estar aprobado.
  sql(`UPDATE protocolos SET estado = 'en_evaluacion' WHERE id = ${ID_EQUIPO}`);
  await page.getByRole("button", { name: "Dar de alta seleccionados (2)" }).click();
  const avisoParcial = aviso(page).filter({ hasText: "Se dieron de alta 1 de 2." });
  await avisoParcial.waitFor();
  const textoParcial = await avisoParcial.innerText();
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${DIR}/shots/03-lote-con-falla.png`, fullPage: true });
  check(textoParcial.includes(`«${T_EQUIPO}»`), "el aviso nombra el protocolo que falló");
  check(!textoParcial.includes(T_INDIVIDUAL), "el aviso no lista como fallido el que sí se creó");
  await listado(page).getByRole("row").filter({ hasText: T_INDIVIDUAL }).waitFor();
  check(
    (await bloque(page).getByRole("checkbox", { name: `Elegir «${T_EQUIPO}»` }).count()) === 0,
    "tras refrescar, el protocolo que dejó de estar aprobado ya no aparece para elegir",
  );
  aprobar(ID_EQUIPO);
  await page.reload();
  await page.getByRole("heading", { name: "Aprobados sin TT (1)" }).waitFor();
  check(true, "al volver a aprobarse, el equipo reaparece y el contador es 1");

  console.log("D. Con 0 pendientes solo se muestra el mensaje");
  await page.getByRole("checkbox", { name: `Elegir «${T_EQUIPO}»` }).check();
  await page.getByRole("button", { name: "Dar de alta seleccionados (1)" }).click();
  await aviso(page).filter({ hasText: "1 TT dado de alta." }).waitFor();
  await page.getByText("No hay protocolos aprobados pendientes de dar de alta.").waitFor();
  check((await bloque(page).count()) === 0, "con N = 0 desaparece el bloque y queda el mensaje");
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${DIR}/shots/04-sin-pendientes.png`, fullPage: true });
  check(
    (await page.getByRole("button", { name: "Dar de alta un TT" }).count()) === 1,
    "el botón del formulario individual sigue ahí",
  );
  const filasListado = await listado(page).getByRole("row").count();
  check(filasListado === 1 + 4, "el listado muestra los 4 TT dados de alta (más el encabezado)");

  console.log("E. Baja de un TT con motivo");
  const botonBaja = page.getByRole("button", { name: `Dar de baja el TT «${T_UNO}» (TT-I)` });
  await botonBaja.click();
  const dialogo = page.getByRole("dialog");
  await dialogo.waitFor();
  check(
    (await dialogo.getByRole("button", { name: "Volver" }).count()) === 1 &&
      (await dialogo.getByRole("button", { name: "Dar de baja" }).count()) === 1,
    "el diálogo ofrece «Volver» y «Dar de baja»",
  );
  await dialogo.getByRole("button", { name: "Dar de baja" }).click();
  await dialogo.getByText("Escribe el motivo de la baja.").waitFor();
  await page.screenshot({ path: `${DIR}/shots/05a-baja-sin-motivo.png` });
  check(
    sql(`SELECT estado FROM trabajos_terminales WHERE id > ${maxTTInicial} AND protocolo_id = 1`) === "inscrito",
    "sin motivo no se llama a la API: el TT sigue inscrito y el diálogo abierto",
  );
  await dialogo.getByRole("button", { name: "Volver" }).click();
  await dialogo.waitFor({ state: "hidden" });
  check(
    sql(`SELECT estado FROM trabajos_terminales WHERE id > ${maxTTInicial} AND protocolo_id = 1`) === "inscrito",
    "«Volver» cierra sin dar de baja",
  );
  await botonBaja.click();
  await dialogo.waitFor();
  check((await dialogo.locator("#baja-tt-motivo").inputValue()) === "", "al reabrir, el motivo y el error empiezan limpios");
  await dialogo.locator("#baja-tt-motivo").fill("El equipo se inscribió con otro protocolo.");
  await page.screenshot({ path: `${DIR}/shots/05b-baja-dialogo.png` });
  await dialogo.getByRole("button", { name: "Dar de baja" }).click();
  await aviso(page).filter({ hasText: "TT dado de baja." }).waitFor();
  const filaBaja = listado(page).getByRole("row").filter({ hasText: T_UNO });
  await filaBaja.getByText("Baja", { exact: true }).waitFor();
  check(true, "la fila queda en el listado con la etiqueta «Baja»");
  check(
    (await filaBaja.getByRole("button", { name: /Dar de baja/ }).count()) === 0,
    "un TT en baja ya no ofrece «Dar de baja»",
  );
  const detalleMotivo = filaBaja.locator("details").filter({ hasText: "Ver motivo" });
  check(!(await detalleMotivo.evaluate((d) => d.open)), "el motivo va plegado en «Ver motivo»");
  await filaBaja.getByText("Ver motivo").click();
  await page.waitForTimeout(500);
  await listado(page).screenshot({ path: `${DIR}/shots/06-baja-motivo.png` });
  check(
    (await filaBaja.getByText("El equipo se inscribió con otro protocolo.").isVisible()),
    "al desplegarlo se ve el motivo de la baja",
  );
  check(
    sql(`SELECT estado || '|' || baja_motivo FROM trabajos_terminales WHERE id > ${maxTTInicial} AND protocolo_id = 1`) ===
      "baja|El equipo se inscribió con otro protocolo.",
    "en la base: estado baja y motivo guardado",
  );
  check(
    sql(`SELECT count(*) FROM bitacora WHERE id > ${maxBitacoraInicial} AND accion = 'baja_trabajo_terminal'`) === "1",
    "la bitácora registra la baja",
  );
  await page.getByRole("heading", { name: "Aprobados sin TT (1)" }).waitFor();
  check(true, "el protocolo dado de baja vuelve a «Aprobados sin TT» y puede tener un TT nuevo");
  await page.getByRole("heading", { name: "Trabajos Terminales" }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${DIR}/shots/07-baja-listado.png` });
  await ctx.close();

  console.log("F. Permisos: auxiliar da de baja; consulta solo lee");
  ({ ctx, page } = await abrir(browser, "martin.rangel@ipn.mx", "PersonalDemo1"));
  await page.goto(`${BASE}/panel/trabajo-terminal`);
  await listado(page).waitFor();
  check(
    (await page.getByRole("button", { name: /^Dar de baja el TT/ }).count()) === 3,
    "catt_auxiliar ve «Dar de baja» en los 3 TT que siguen inscritos (no en el que está en baja)",
  );
  check((await bloque(page).count()) === 1, "catt_auxiliar ve el bloque de alta por lote");
  await ctx.close();

  ({ ctx, page } = await abrir(browser, "rosamaria.beltran@ipn.mx", "PersonalDemo1"));
  await page.goto(`${BASE}/panel/trabajo-terminal`);
  await listado(page).waitFor();
  check(
    (await page.getByRole("button", { name: /Dar de baja|Dar de alta/ }).count()) === 0 && (await bloque(page).count()) === 0,
    "catt_consulta no ve botones de baja ni de alta ni el bloque de lote",
  );
  check(
    (await page.getByRole("columnheader", { name: "Acciones" }).count()) === 0,
    "catt_consulta no ve la columna «Acciones»",
  );
  await ctx.close();

  console.log("G. El alumno ve su TT en baja sin el motivo");
  const idTTIndividual = sql(`SELECT id FROM trabajos_terminales WHERE protocolo_id = ${ID_INDIVIDUAL} AND id > ${maxTTInicial}`);
  const baja = await fetch(`${API}/api/trabajos-terminales/${idTTIndividual}/baja`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${await token("karla.islas@ipn.mx", "PersonalDemo1")}` },
    body: JSON.stringify({ motivo: "Motivo interno de la CATT." }),
  });
  check(baja.status === 200, "se da de baja el TT de la alumna por la API (preparación)");
  ({ ctx, page } = await abrir(browser, "mariajose.cornejo@alumno.ipn.mx", "AlumnoDemo1"));
  await page.goto(`${BASE}/panel/trabajo-terminal`);
  const ficha = page.getByRole("article");
  await ficha.waitFor();
  check((await ficha.getByText(/Baja el/).count()) >= 1, "la ficha de la alumna indica «Baja el …»");
  check(
    (await ficha.getByText("Baja", { exact: true }).count()) >= 1,
    "la ficha muestra el estado «Baja»",
  );
  check((await page.getByText("Motivo interno de la CATT.").count()) === 0, "la alumna no ve el motivo interno de la baja");
  await page.screenshot({ path: `${DIR}/shots/08-baja-alumno.png`, fullPage: true });
  await ctx.close();

  console.log("H. Móvil 390 px sin desborde horizontal");
  ({ ctx, page } = await abrir(browser, "karla.islas@ipn.mx", "PersonalDemo1", 390, 844));
  await page.goto(`${BASE}/panel/trabajo-terminal`);
  await bloque(page).waitFor();
  await page.waitForTimeout(300);
  const desborde = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  check(desborde, "listado con bloque de lote sin desborde horizontal a 390 px");
  await page.screenshot({ path: `${DIR}/shots/09-lote-390.png`, fullPage: true });
  await ctx.close();

  check(erroresConsola === 0 && erroresPagina === 0, "sin errores de consola ni pageerror durante todo el flujo");
} finally {
  sql(`DELETE FROM trabajos_terminales WHERE id > ${maxTTInicial}`);
  sql(`DELETE FROM bitacora WHERE id > ${maxBitacoraInicial} AND accion IN ('alta_trabajo_terminal', 'baja_trabajo_terminal')`);
  for (const id of tocados) {
    const [estado, academia] = inicial[id].split("|");
    sql(`UPDATE protocolos SET estado = '${estado}', academia_id = ${academia ? academia : "NULL"} WHERE id = ${id}`);
  }
  await browser.close();
}
console.log(`\n${ok} correctas, ${fail} fallas`);
console.log(`Capturas guardadas en: ${DIR}/shots`);
process.exit(fail ? 1 : 0);
