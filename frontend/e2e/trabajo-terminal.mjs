import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const require = createRequire(`${process.cwd()}/`);
const { chromium } = require("playwright");

// Módulo 3, parte 2: sección «Trabajo Terminal» (HU-M3-01 y HU-M3-02): vista
// del alumno, y listado con filtros y alta para la CATT. Corre contra la base
// de pruebas recién sembrada (ver docs/pruebas.md). Los TT que crea la corrida
// y el cambio de estado de un protocolo se deshacen en finally.

const BASE = process.env.BASE_URL || "http://localhost:5173";
const API = process.env.API_ORIGIN || "http://localhost:3000";
const DIR = process.env.CAPTURAS || path.join(os.tmpdir(), "escatt-e2e-trabajo-terminal");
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
let esperar409 = false; // el 409 simulado en C deja un console.error del navegador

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
    if (m.type() === "error" && !/status of 40[34]/.test(m.text()) && !(esperar409 && /status of 409/.test(m.text()))) {
      erroresConsola++;
      fail++;
      console.log("  FALLA console.error:", m.text());
    }
  });
  return { ctx, page };
}

// Si hay desborde, imprime qué elementos sobresalen y quién es su ancestro con scroll propio.
const sinDesborde = async (p) => {
  const r = await p.evaluate(() => {
    const doc = document.documentElement;
    const culpables = [];
    for (const el of document.querySelectorAll("body *")) {
      const rc = el.getBoundingClientRect();
      if (rc.right <= window.innerWidth + 1) continue;
      let a = el.parentElement;
      let propio = "";
      while (a && a !== document.body) {
        if (/auto|hidden|scroll/.test(getComputedStyle(a).overflowX)) { propio = `${a.tagName}.${String(a.className).slice(0, 30)}`; break; }
        a = a.parentElement;
      }
      culpables.push(`${el.tagName}.${String(el.className).slice(0, 50)} derecha=${Math.round(rc.right)} scroll-propio=[${propio}]`);
    }
    return { ok: doc.scrollWidth <= window.innerWidth, ancho: `${doc.scrollWidth}/${window.innerWidth}`, culpables: culpables.slice(0, 10) };
  });
  if (!r.ok) console.log(`  desborde ${r.ancho}:\n    ${r.culpables.join("\n    ")}`);
  return r.ok;
};
const listado = (p) => p.getByRole("table", { name: "Trabajos terminales inscritos" });
const idProtocolo = (titulo) => sql(`SELECT id FROM protocolos WHERE titulo = '${titulo}'`);
const nombreDe = (correo) => sql(`SELECT nombre || ' ' || apellido_paterno FROM usuarios WHERE correo = '${correo}'`);

const TITULO_INDIVIDUAL = "Análisis de series de tiempo para consumo energético"; // aprobado, equipo de 1
const TITULO_EQUIPO = "Clasificación de imágenes médicas con redes convolucionales"; // en evaluación, equipo de 3
const ID_INDIVIDUAL = idProtocolo(TITULO_INDIVIDUAL);
const ID_EQUIPO = idProtocolo(TITULO_EQUIPO);
const estadoEquipoInicial = sql(`SELECT estado FROM protocolos WHERE id = ${ID_EQUIPO}`);
const maxTTInicial = Number(sql("SELECT coalesce(max(id), 0) FROM trabajos_terminales"));
const maxBitacoraInicial = Number(sql("SELECT coalesce(max(id), 0) FROM bitacora"));

const browser = await chromium.launch();

try {
  console.log("A. CATT: sección conectada y listado vacío (catt_ejecutivo)");
  let { ctx, page } = await abrir(browser, "karla.islas@ipn.mx", "PersonalDemo1");
  await page.goto(`${BASE}/panel/trabajo-terminal`);
  await page.getByRole("heading", { name: "Trabajos Terminales" }).waitFor();
  await page.getByText("Todavía no hay TT inscritos.").waitFor();
  const enlaceTT = page.getByRole("link", { name: /Trabajo Terminal/ });
  const diagA = {
    enlaces: await enlaceTT.count(),
    textoEnlace: (await enlaceTT.allTextContents()).join(" | "),
    proximamenteEnPagina: await page.getByText("Próximamente", { exact: true }).count(),
    botonAlta: await page.getByRole("button", { name: "Dar de alta un TT" }).count(),
  };
  check(
    diagA.enlaces >= 1 && !/Próximamente/.test(diagA.textoEnlace) && diagA.botonAlta === 1,
    "la sección ya no es «próximamente» (su enlace del menú no lo dice) y ofrece «Dar de alta un TT»",
  );

  console.log("B. Alta de un TT individual");
  await page.getByRole("button", { name: "Dar de alta un TT" }).click();
  await page.getByRole("form", { name: "Dar de alta un TT" }).waitFor();
  const opciones = await page.locator("#alta-tt-protocolo option").allTextContents();
  check(
    opciones.length === 2 && opciones[1].includes(TITULO_INDIVIDUAL),
    "el selector ofrece solo los protocolos aprobados (uno en la base sembrada)",
  );
  await page.getByRole("button", { name: "Dar de alta", exact: true }).click();
  await page.getByText("Elige el protocolo aprobado que se va a inscribir.").waitFor();
  check(
    (await page.locator("#alta-tt-protocolo").getAttribute("aria-invalid")) === "true" &&
      Number(sql("SELECT count(*) FROM trabajos_terminales")) === 0,
    "sin protocolo elegido muestra el error junto al campo y no da de alta nada",
  );
  await page.locator("#alta-tt-protocolo").selectOption(ID_INDIVIDUAL);
  check(
    (await page.locator("#alta-tt-periodo").evaluate((el) => el.tagName)) === "SELECT" &&
      JSON.stringify(await page.locator("#alta-tt-periodo option").allTextContents()) ===
        JSON.stringify(["2026-2", "2027-1", "2027-2"]) &&
      (await page.locator("#alta-tt-periodo").inputValue()) === "2026-2" &&
      (await page.locator("#alta-tt-etapa").inputValue()) === "TT-I",
    "al elegir el protocolo ofrece su periodo y los dos siguientes como lista, con el del protocolo elegido, y la etapa TT-I",
  );
  await page.getByRole("button", { name: "Dar de alta", exact: true }).click();
  await page.getByText("TT dado de alta.").waitFor();
  const fila = listado(page).getByRole("row").filter({ hasText: TITULO_INDIVIDUAL });
  await fila.waitFor();
  check(
    (await fila.getByText("TT-I", { exact: true }).count()) === 1 &&
      (await fila.getByText("2026-2", { exact: true }).count()) === 1 &&
      (await fila.getByText("Inscrito", { exact: true }).count()) === 1 &&
      (await fila.getByText(nombreDe("mariajose.cornejo@alumno.ipn.mx")).count()) === 1,
    "el TT aparece en el listado con etapa, periodo, estado y equipo",
  );
  check(
    sql(`SELECT etapa || '|' || periodo || '|' || estado FROM trabajos_terminales WHERE protocolo_id = ${ID_INDIVIDUAL}`) === "TT-I|2026-2|inscrito" &&
      Number(sql(`SELECT count(*) FROM bitacora WHERE accion = 'alta_trabajo_terminal' AND id > ${maxBitacoraInicial}`)) === 1,
    "queda en la base y en la bitácora",
  );
  check(
    (await page.getByRole("form", { name: "Dar de alta un TT" }).count()) === 0,
    "al dar de alta se cierra el formulario",
  );

  console.log("C. Alta de un equipo, con error del servidor y periodo propio");
  sql(`UPDATE protocolos SET estado = 'aprobado' WHERE id = ${ID_EQUIPO}`);
  await page.reload();
  await page.getByRole("heading", { name: "Trabajos Terminales" }).waitFor();
  await page.getByRole("button", { name: "Dar de alta un TT" }).click();
  await page.getByRole("form", { name: "Dar de alta un TT" }).waitFor();
  check(
    (await page.locator("#alta-tt-protocolo option").count()) === 2 &&
      (await page.locator("#alta-tt-protocolo option").nth(1).textContent()).includes(TITULO_EQUIPO),
    "el protocolo que ya tiene TT no se vuelve a ofrecer",
  );
  await page.locator("#alta-tt-protocolo").selectOption(ID_EQUIPO);
  await page.locator("#alta-tt-periodo").selectOption("2027-1");
  await page.route("**/api/trabajos-terminales", (ruta) =>
    ruta.request().method() === "POST"
      ? ruta.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ error: "El equipo ya tiene un TT activo" }) })
      : ruta.fallback(),
  );
  esperar409 = true;
  await page.getByRole("button", { name: "Dar de alta", exact: true }).click();
  await page.getByText("El equipo ya tiene un TT activo").waitFor();
  esperar409 = false;
  check(
    (await page.getByRole("form", { name: "Dar de alta un TT" }).count()) === 1 &&
      Number(sql(`SELECT count(*) FROM trabajos_terminales WHERE protocolo_id = ${ID_EQUIPO}`)) === 0,
    "un error de la API se muestra y el formulario queda abierto con lo escrito",
  );
  await page.unroute("**/api/trabajos-terminales");
  await page.getByRole("button", { name: "Dar de alta", exact: true }).click();
  await page.getByText("TT dado de alta.").waitFor();
  const filaEquipo = listado(page).getByRole("row").filter({ hasText: TITULO_EQUIPO });
  await filaEquipo.waitFor();
  check(
    (await filaEquipo.getByText("2027-1", { exact: true }).count()) === 1 &&
      (await filaEquipo.getByText(nombreDe("luisfernando.aguilar@alumno.ipn.mx")).count()) === 1 &&
      sql(`SELECT periodo FROM trabajos_terminales WHERE protocolo_id = ${ID_EQUIPO}`) === "2027-1",
    "el periodo elegido de la lista se guarda y el equipo completo aparece en la fila",
  );

  console.log("D. Filtros por periodo y etapa");
  const filas = () => page.locator("tbody tr");
  check((await filas().count()) === 2, "sin filtros hay dos TT");
  await page.locator("#filtro-tt-periodo").selectOption("2027-1");
  // Al filtrar, la lista pasa por un esqueleto antes de mostrar el resultado.
  await listado(page).getByRole("row").filter({ hasText: TITULO_EQUIPO }).waitFor();
  await listado(page).getByRole("row").filter({ hasText: TITULO_INDIVIDUAL }).waitFor({ state: "detached" });
  const diagD = { filas: await filas().count(), textos: await filas().allTextContents() };
  check(diagD.filas === 1 && diagD.textos[0].includes(TITULO_EQUIPO), "filtrar por periodo 2027-1 deja solo ese TT");
  const periodosOfrecidos = await page.locator("#filtro-tt-periodo option").allTextContents();
  check(
    JSON.stringify(periodosOfrecidos) === JSON.stringify(["Todos", "2026-2", "2027-1"]),
    "las opciones de periodo son los periodos existentes y no se pierden al filtrar",
  );
  await page.locator("#filtro-tt-etapa").selectOption("TTR");
  await page.getByText("Ningún TT coincide con esos filtros.").waitFor();
  check((await filas().count()) === 0, "una combinación sin resultados muestra el mensaje de filtros");
  await page.locator("#filtro-tt-periodo").selectOption("");
  await page.locator("#filtro-tt-etapa").selectOption("TT-I");
  await filas().nth(1).waitFor();
  check((await filas().count()) === 2, "quitar el periodo y filtrar por TT-I devuelve los dos");
  await ctx.close();

  console.log("E. catt_auxiliar da de alta; catt_consulta solo lee");
  ({ ctx, page } = await abrir(browser, "martin.rangel@ipn.mx", "PersonalDemo1"));
  await page.goto(`${BASE}/panel/trabajo-terminal`);
  await page.getByRole("heading", { name: "Trabajos Terminales" }).waitFor();
  check(
    (await page.getByRole("button", { name: "Dar de alta un TT" }).count()) === 1,
    "catt_auxiliar ve el botón de alta",
  );
  await ctx.close();
  ({ ctx, page } = await abrir(browser, "rosamaria.beltran@ipn.mx", "PersonalDemo1"));
  await page.goto(`${BASE}/panel/trabajo-terminal`);
  await page.getByRole("heading", { name: "Trabajos Terminales" }).waitFor();
  await listado(page).getByRole("row").filter({ hasText: TITULO_INDIVIDUAL }).waitFor();
  check(
    (await page.getByText("Solo lectura", { exact: true }).count()) === 1 &&
      (await page.getByRole("button", { name: "Dar de alta un TT" }).count()) === 0 &&
      (await page.locator("tbody tr").count()) === 2,
    "catt_consulta ve el listado en solo lectura, sin botón de alta",
  );
  await ctx.close();

  console.log("F. Alumno: su TT");
  ({ ctx, page } = await abrir(browser, "mariajose.cornejo@alumno.ipn.mx", "AlumnoDemo1"));
  await page.goto(`${BASE}/panel/trabajo-terminal`);
  await page.getByRole("heading", { name: "Mi Trabajo Terminal" }).waitFor();
  const ficha = page.getByRole("article");
  await ficha.waitFor();
  const directorIndividual = sql(
    `SELECT u.nombre || ' ' || u.apellido_paterno FROM protocolo_directores d JOIN usuarios u ON u.id = d.docente_id WHERE d.protocolo_id = ${ID_INDIVIDUAL} LIMIT 1`,
  );
  check(
    (await ficha.count()) === 1 &&
      (await ficha.getByRole("heading", { name: TITULO_INDIVIDUAL }).count()) === 1 &&
      (await ficha.getByText("TT-I", { exact: true }).count()) === 1 &&
      (await ficha.getByText("Inscrito", { exact: true }).count()) === 1 &&
      (await ficha.getByText(/Periodo 2026-2/).count()) === 1,
    "el alumno ve su TT con título, etapa, estado y periodo",
  );
  check(
    (await ficha.getByText(nombreDe("mariajose.cornejo@alumno.ipn.mx")).count()) === 1 &&
      (await ficha.getByText(directorIndividual).count()) === 1 &&
      (await ficha.getByText("Sinodales", { exact: true }).count()) === 1 &&
      (await ficha.locator("dd").nth(2).locator("li").count()) === 3,
    "ve a su equipo, a su director y a los tres sinodales",
  );
  check(
    (await page.getByRole("button", { name: /Dar de alta/ }).count()) === 0 &&
      (await page.getByText("Próximamente", { exact: true }).count()) === 0,
    "el alumno no ve controles de alta",
  );
  await page.screenshot({ path: `${DIR}/shots/tt-alumno-1280.png`, fullPage: true });
  await ctx.close();

  // Equipo de 3: el compañero (no responsable) ve el mismo TT con los tres integrantes.
  ({ ctx, page } = await abrir(browser, "luisfernando.aguilar@alumno.ipn.mx", "AlumnoDemo1"));
  await page.goto(`${BASE}/panel/trabajo-terminal`);
  await page.getByRole("heading", { name: "Mi Trabajo Terminal" }).waitFor();
  const fichaEquipo = page.getByRole("article");
  await fichaEquipo.waitFor();
  check(
    (await fichaEquipo.getByRole("heading", { name: TITULO_EQUIPO }).count()) === 1 &&
      (await fichaEquipo.locator("dd").first().locator("li").count()) === 3 &&
      (await fichaEquipo.getByText("Responsable", { exact: true }).count()) === 1 &&
      (await fichaEquipo.getByText("Equipo", { exact: true }).count()) === 1,
    "un compañero de equipo ve el mismo TT con los tres integrantes y al responsable marcado",
  );
  await ctx.close();

  // Alumno sin TT: estado vacío con camino a su protocolo.
  ({ ctx, page } = await abrir(browser, "sebastian.dominguez@alumno.ipn.mx", "AlumnoDemo1"));
  await page.goto(`${BASE}/panel/trabajo-terminal`);
  await page.getByText("Todavía no tienes un TT inscrito").waitFor();
  await page.getByRole("link", { name: "Ver mi protocolo" }).click();
  await page.waitForURL(/\/panel\/protocolo/);
  check(page.url().includes("/panel/protocolo"), "sin TT: estado vacío que lleva a «Mi protocolo»");
  await ctx.close();

  console.log("G. Docente sin acceso");
  ({ ctx, page } = await abrir(browser, "francisco.cabanas@ipn.mx", "DocenteDemo1"));
  await page.goto(`${BASE}/panel/trabajo-terminal`);
  await page.getByRole("heading", { name: "Acceso denegado" }).waitFor();
  check(true, "un docente sin rol CATT recibe «Acceso denegado»");
  await ctx.close();

  console.log("H. Móvil 390 px sin desborde horizontal");
  ({ ctx, page } = await abrir(browser, "karla.islas@ipn.mx", "PersonalDemo1", 390, 844));
  await page.goto(`${BASE}/panel/trabajo-terminal`);
  await listado(page).getByRole("row").filter({ hasText: TITULO_INDIVIDUAL }).waitFor();
  await page.waitForTimeout(300);
  check(await sinDesborde(page), "listado de la CATT sin desborde horizontal a 390 px");
  await page.getByRole("button", { name: "Dar de alta un TT" }).click();
  await page.getByRole("form", { name: "Dar de alta un TT" }).waitFor();
  await page.waitForTimeout(300);
  check(await sinDesborde(page), "formulario de alta sin desborde horizontal a 390 px");
  await page.screenshot({ path: `${DIR}/shots/tt-catt-390.png`, fullPage: true });
  await ctx.close();
  ({ ctx, page } = await abrir(browser, "luisfernando.aguilar@alumno.ipn.mx", "AlumnoDemo1", 390, 844));
  await page.goto(`${BASE}/panel/trabajo-terminal`);
  await page.getByRole("article").waitFor();
  await page.waitForTimeout(300);
  check(await sinDesborde(page), "vista del alumno sin desborde horizontal a 390 px");
  await page.screenshot({ path: `${DIR}/shots/tt-alumno-390.png`, fullPage: true });
  await ctx.close();

  check(erroresConsola === 0 && erroresPagina === 0, "sin errores de consola ni pageerror durante todo el flujo");
} finally {
  sql(`DELETE FROM trabajos_terminales WHERE id > ${maxTTInicial}`);
  sql(`DELETE FROM bitacora WHERE id > ${maxBitacoraInicial} AND accion = 'alta_trabajo_terminal'`);
  sql(`UPDATE protocolos SET estado = '${estadoEquipoInicial}' WHERE id = ${ID_EQUIPO}`);
  await browser.close();
}
console.log(`\n${ok} correctas, ${fail} fallas`);
console.log(`Capturas guardadas en: ${DIR}/shots`);
process.exit(fail ? 1 : 0);
