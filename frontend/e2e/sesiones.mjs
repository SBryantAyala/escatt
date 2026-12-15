import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const require = createRequire(`${process.cwd()}/`);
const { chromium } = require("playwright");

// Fase 6: módulo Sesiones CATT en la interfaz. Corre contra la base de pruebas
// recién sembrada (ver docs/pruebas.md); crea sus sesiones durante la corrida y
// las borra en finally.

const BASE = process.env.BASE_URL || "http://localhost:5173";
const API = process.env.API_ORIGIN || "http://localhost:3000";
const DIR = process.env.CAPTURAS || path.join(os.tmpdir(), "escatt-e2e-sesiones");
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
    if (m.type() === "error") {
      erroresConsola++;
      fail++;
      console.log("  FALLA console.error:", m.text());
    }
  });
  return { ctx, page };
}

const sinDesborde = (p) => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

// Las sesiones que crea la corrida se borran en finally (sus asistentes y
// acuerdos se van en cascada); no se toca lo que ya hubiera antes.
const maxIdSesionesInicial = Number(sql("SELECT coalesce(max(id), 0) FROM sesiones_catt"));

const browser = await chromium.launch();

try {
  console.log("A. Listado vacío y convocatoria (catt_ejecutivo)");
  let { ctx, page } = await abrir(browser, "karla.islas@ipn.mx", "PersonalDemo1");
  await page.goto(`${BASE}/panel/sesiones`);
  await page.getByRole("heading", { name: "Sesiones CATT" }).waitFor();
  check(
    (await page.getByRole("tab", { name: "Acuerdos", exact: true }).count()) === 1,
    "la pestaña de acuerdos se llama «Acuerdos»",
  );
  await page.getByText("Todavía no hay sesiones registradas.").waitFor();
  check(
    (await page.getByRole("button", { name: "Convocar sesión" }).count()) === 1,
    "estado vacío de sesiones ofrece el botón «Convocar sesión»",
  );

  // (a) Convocar sin fecha muestra error junto al campo y mueve el foco al campo
  await page.getByRole("button", { name: "Convocar sesión" }).click();
  await page.getByText("Se permiten fechas pasadas para capturar sesiones que ya ocurrieron.").waitFor();
  await page.getByRole("button", { name: "Crear sesión" }).click();
  await page.locator("#convocatoria-fecha-error").waitFor();
  check(
    (await page.locator("#convocatoria-fecha-hora").getAttribute("aria-invalid")) === "true" &&
      (await page.evaluate(() => document.activeElement?.id)) === "convocatoria-fecha-hora",
    "(a) convocar sin fecha muestra el error junto al campo y mueve el foco al input",
  );

  // (b) Convocar con fecha pasada crea la sesión y navega al detalle
  await page.locator("#convocatoria-fecha-hora").fill("2026-10-15T10:00");
  check(
    (await page.locator("#convocatoria-fecha-error").count()) === 0,
    "al corregir la fecha se limpia el error inline",
  );
  await page.locator("#convocatoria-lugar").fill("Sala de juntas de la CATT");
  await page.locator("#convocatoria-orden").fill("1. Lista de asistencia\n2. Seguimiento de protocolos");
  await page.getByRole("button", { name: "Crear sesión" }).click();
  await page.waitForURL(/\/panel\/sesiones\/\d+$/);
  const sesionId = page.url().split("/").pop();
  await page.getByRole("heading", { name: "Sesión ordinaria" }).waitFor();
  check(
    (await page.getByRole("link", { name: "← Sesiones CATT" }).count()) === 1 &&
      sql(`SELECT estado FROM sesiones_catt WHERE id=${sesionId}`) === "convocada",
    "(b) convocar con fecha pasada crea la sesión y navega al detalle",
  );

  console.log("B. Integrantes y confirmación al quitar");
  const nombreManual = "Dr. Manuel Alejandro Rodríguez Santillán de la Torre";
  await page.getByLabel("Nombre", { exact: true }).fill(nombreManual);
  await page.getByLabel("Cargo", { exact: true }).fill("Director de la ESCOM (Presidente de la CATT)");
  await page.getByRole("button", { name: "Agregar", exact: true }).click();
  await page.getByText(nombreManual).waitFor();

  // (d) Quitar integrante agregado a mano: diálogo avisa de herencia y cancelar no lo quita
  await page.getByRole("button", { name: `Quitar a ${nombreManual}` }).click();
  await page.getByRole("dialog").getByRole("heading", { name: `¿Quitar a ${nombreManual}?` }).waitFor();
  check(
    (await page.getByRole("dialog").getByText(/heredaba/i).count()) === 1,
    "(d) diálogo de quitar integrante sin cuenta avisa que se heredaba a futuras sesiones",
  );
  await page.getByRole("dialog").getByRole("button", { name: "Cancelar", exact: true }).click();
  check(
    (await page.getByText(nombreManual).count()) === 1 &&
      sql(`SELECT count(*) FROM sesion_asistentes WHERE sesion_id=${sesionId} AND nombre='${nombreManual}'`) === "1",
    "(d) cancelar el diálogo de quitar conserva al integrante",
  );
  await page.screenshot({ path: `${DIR}/shots/sesiones-detalle-convocada-1280.png`, fullPage: true });

  console.log("C. Asistencia sin guardar al marcar como realizada");
  // (c) Marcar casillas sin guardar y pulsar «Marcar como realizada» guarda asistencia y cierra sin 409
  const checkboxes = page.locator('section[aria-labelledby="asistencia-sesion"] input[type="checkbox"]');
  await checkboxes.nth(0).check();
  await checkboxes.nth(1).check();
  check(
    (await page.getByText("Hay cambios de asistencia sin guardar.").count()) === 2,
    "muestra el aviso de asistencia sin guardar tanto en cabecera como en la sección de asistencia",
  );
  await page.getByRole("button", { name: "Marcar como realizada" }).click();
  await page.getByRole("dialog").getByText(/cambios de asistencia sin guardar/i).waitFor();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Guardar asistencia y marcar como realizada" })
    .click();
  await page.getByText("Realizada", { exact: true }).waitFor();
  check(
    sql(`SELECT estado FROM sesiones_catt WHERE id=${sesionId}`) === "realizada" &&
      sql(`SELECT count(*) FROM sesion_asistentes WHERE sesion_id=${sesionId} AND asistio=true`) === "2",
    "(c) confirma guardar asistencia y marcar como realizada sin error 409",
  );

  console.log("D. Acuerdos: validación, selector de protocolo y cancelación confirmada");
  // Validación inline en descripción
  await page.getByRole("button", { name: "Agregar acuerdo" }).click();
  await page.locator("#acuerdo-descripcion-error").waitFor();
  check(
    (await page.locator("#acuerdo-descripcion").getAttribute("aria-invalid")) === "true" &&
      (await page.evaluate(() => document.activeElement?.id)) === "acuerdo-descripcion",
    "descripción vacía en acuerdo muestra error inline y enfoca el textarea",
  );

  // Selector de protocolo sin #id
  const opcionesProtocolo = await page.locator("#acuerdo-protocolo option").allTextContents();
  check(
    opcionesProtocolo.length > 1 && opcionesProtocolo.every((t) => !/^#\d+/.test(t.trim())),
    "selector de protocolo no muestra el #id interno de base de datos",
  );

  // Fecha compromiso pasada muestra aviso no bloqueante y permite guardar
  await page.locator("#acuerdo-descripcion").fill("Revisar dictámenes pendientes de la Academia de IA.");
  await page.locator("#acuerdo-responsable").fill("Secretario Ejecutivo");
  await page.locator("#acuerdo-fecha-compromiso").fill("2026-01-15");
  await page.locator("#acuerdo-fecha-aviso").waitFor();
  check(true, "fecha compromiso anterior a hoy muestra aviso no bloqueante");
  await page.getByRole("button", { name: "Agregar acuerdo" }).click();
  await page.getByText("Revisar dictámenes pendientes de la Academia de IA.").waitFor();
  // La etiqueta puede pintarse un instante después del texto: se espera a que
  // aparezca en la tarjeta del acuerdo en lugar de contarla una sola vez.
  const etiquetaVencido = page
    .locator("li", { hasText: "Revisar dictámenes pendientes de la Academia de IA." })
    .getByText("Vencido", { exact: true });
  const marcadoVencido = await etiquetaVencido.waitFor({ timeout: 5000 }).then(
    () => true,
    () => false,
  );
  check(
    marcadoVencido && (await page.getByText("Vencido", { exact: true }).count()) === 1,
    "guarda el acuerdo con fecha pasada y lo marca como vencido",
  );

  // (e) Cambiar estado a «cancelado»: confirmación, cancelar mantiene valor, confirmar cancela
  const selectEstado = page.getByLabel("Estado del acuerdo 1");
  await selectEstado.selectOption("cancelado");
  await page.getByRole("dialog").getByRole("heading", { name: "¿Cancelar el acuerdo 1?" }).waitFor();
  check(
    (await page.getByRole("dialog").getByText(/no se borra/i).count()) === 1,
    "(e) cancelar acuerdo pide confirmación y aclara que no se borra y puede reabrirse",
  );
  await page.getByRole("dialog").getByRole("button", { name: "Volver", exact: true }).click();
  check(
    (await selectEstado.inputValue()) === "pendiente" &&
      sql(`SELECT estado FROM acuerdos_catt WHERE sesion_id=${sesionId} AND numero=1`) === "pendiente",
    "(e) cancelar el diálogo mantiene el select sincronizado en el estado anterior",
  );
  await selectEstado.selectOption("cancelado");
  await page.getByRole("dialog").getByRole("button", { name: "Cancelar acuerdo" }).click();
  await page.waitForFunction(
    () => document.querySelector('select[aria-label="Estado del acuerdo 1"]')?.value === "cancelado",
  );
  check(
    sql(`SELECT estado FROM acuerdos_catt WHERE sesion_id=${sesionId} AND numero=1`) === "cancelado",
    "(e) confirmar el diálogo deja el acuerdo en estado cancelado",
  );
  await page.screenshot({ path: `${DIR}/shots/sesiones-detalle-realizada-1280.png`, fullPage: true });

  // Listado y pestaña Acuerdos a 1280 px
  await page.goto(`${BASE}/panel/sesiones`);
  await page.getByText("Sala de juntas de la CATT").waitFor();
  await page.screenshot({ path: `${DIR}/shots/sesiones-listado-1280.png`, fullPage: true });
  await page.getByRole("tab", { name: "Acuerdos", exact: true }).click();
  await page.getByText("No hay acuerdos abiertos.").waitFor();
  check(true, "pestaña Acuerdos distingue estado vacío «No hay acuerdos abiertos.»");
  await page.getByLabel("Mostrar").selectOption("cancelado");
  await page.getByText("Revisar dictámenes pendientes de la Academia de IA.").waitFor();
  await page.screenshot({ path: `${DIR}/shots/sesiones-acuerdos-1280.png`, fullPage: true });
  await ctx.close();

  console.log("E. Presidente de Academia en solo lectura");
  // (f) presidente_academia entra al detalle y ve los datos sin controles de edición
  ({ ctx, page } = await abrir(browser, "sandra.diaz@ipn.mx", "DocenteDemo1"));
  await page.goto(`${BASE}/panel/sesiones/${sesionId}`);
  await page.getByRole("heading", { name: "Sesión ordinaria" }).waitFor();
  await page.getByText("Revisar dictámenes pendientes de la Academia de IA.").waitFor();
  check(
    (await page.getByRole("button", { name: /Guardar datos|Guardar asistencia|Agregar|Marcar como realizada|Cancelar sesión|Quitar/i }).count()) === 0 &&
      (await page.locator('select[aria-label^="Estado del acuerdo"]').count()) === 0,
    "(f) presidente_academia consulta el detalle en solo lectura sin controles de edición",
  );
  await ctx.close();

  console.log("F. Móvil 390 px sin desborde horizontal");
  // (g) A 390 px no hay desborde horizontal en listado ni en detalle
  ({ ctx, page } = await abrir(browser, "karla.islas@ipn.mx", "PersonalDemo1", 390, 844));
  await page.goto(`${BASE}/panel/sesiones`);
  await page.getByText("Sala de juntas de la CATT").waitFor();
  await page.waitForTimeout(300);
  check(await sinDesborde(page), "(g) listado de sesiones sin desborde horizontal a 390 px");
  await page.screenshot({ path: `${DIR}/shots/sesiones-listado-390.png`, fullPage: true });

  await page.goto(`${BASE}/panel/sesiones/${sesionId}`);
  await page.getByRole("heading", { name: "Sesión ordinaria" }).waitFor();
  await page.waitForTimeout(300);
  check(await sinDesborde(page), "(g) detalle de sesión sin desborde horizontal a 390 px");
  await page.screenshot({ path: `${DIR}/shots/sesiones-detalle-390.png`, fullPage: true });
  await ctx.close();

  // (h) Sin errores de consola ni pageerror
  check(erroresConsola === 0 && erroresPagina === 0, "(h) sin errores de consola ni pageerror durante todo el flujo");
} finally {
  sql(`DELETE FROM sesiones_catt WHERE id > ${maxIdSesionesInicial}`);
  await browser.close();
}
console.log(`\n${ok} correctas, ${fail} fallas`);
console.log(`Capturas guardadas en: ${DIR}/shots`);
process.exit(fail ? 1 : 0);
