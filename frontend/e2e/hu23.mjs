import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const require = createRequire(`${process.cwd()}/`);
const { chromium } = require("playwright");

// HU-23 (corregir y reenviar) en la interfaz. Corre contra la base de pruebas
// recién sembrada (ver docs/pruebas.md); modifica los datos.

const BASE = process.env.BASE_URL || "http://localhost:5173";
const API = process.env.API_ORIGIN || "http://localhost:3000";
const DIR = process.env.CAPTURAS || path.join(os.tmpdir(), "escatt-e2e");
fs.mkdirSync(path.join(DIR, "shots"), { recursive: true });
const PDF = path.join(DIR, "protocolo-corregido.pdf");
fs.writeFileSync(PDF, "%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n");
// El SQL va por stdin (no como argumento de shell: cmd.exe corta en el primer salto de
// línea) y la salida se normaliza a \n, porque psql en Windows responde con \r\n.
const sql = (q) =>
  execFileSync("psql", ["-At", "-v", "ON_ERROR_STOP=1"], { input: q, env: { ...process.env, PGCLIENTENCODING: "UTF8" } })
    .toString().replace(/\r\n/g, "\n").trim();
let ok = 0, fail = 0;
const check = (cond, msg) => { if (cond) { ok++; console.log("  ok  ", msg); } else { fail++; console.log("  FALLA", msg); } };

async function token(correo, password) {
  const r = await fetch(`${API}/api/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ correo, password }) });
  return (await r.json()).token;
}
async function abrir(browser, correo, password, ancho = 1280) {
  const ctx = await browser.newContext({ viewport: { width: ancho, height: 1100 }, acceptDownloads: true });
  await ctx.addInitScript((t) => localStorage.setItem("escatt_token", t), await token(correo, password));
  const page = await ctx.newPage();
  page.on("pageerror", (e) => { fail++; console.log("  FALLA pageerror", e.message); });
  page.on("console", (m) => { if (m.type() === "error") console.log("  console.error:", m.text()); });
  return { ctx, page };
}
const sinDesborde = (p) => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
// Paso marcado en la línea de avance de «Mi protocolo».
const pasoActual = async (p) => (await p.locator('ol[aria-label="Avance del protocolo"] [aria-current="step"]').textContent()).trim();
const queSigue = (p) => p.getByRole("region", { name: "Qué sigue" });

const P6 = sql("SELECT id FROM protocolos WHERE titulo = 'Sistema distribuido de monitoreo de sensores'");
const P7 = sql("SELECT id FROM protocolos WHERE titulo = 'Recomendador de rutas de transporte público'");
const browser = await chromium.launch();

console.log("A. compañero de equipo (solo lectura)");
let { ctx, page } = await abrir(browser, "renata.ochoa@alumno.ipn.mx", "AlumnoDemo1");
await page.goto(`${BASE}/panel/protocolo`);
await queSigue(page).getByText(/^Esperando a que .+ corrija y reenvíe\.$/).waitFor();
check(await queSigue(page).getByRole("button").count() === 0, "«Qué sigue» le dice que espera al responsable, sin botón");
check(await page.getByText("El alcance no está acotado", { exact: false }).count() === 1, "ve las observaciones de quien lo rechazó");
check(await page.locator(`#reenvio-${P6}-resumen`).count() === 0, "no ve el formulario de reenvío");
check(await page.getByRole("heading", { name: "Corrige y reenvía tu protocolo" }).count() === 0, "no ve el bloque de corrección");
check((await pasoActual(page)).startsWith("Corrección"), "la línea de avance marca «Corrección»");
await page.waitForLoadState("networkidle");
check(await page.getByRole("heading", { name: "Registrar protocolo" }).count() === 0, "con uno por corregir no se ofrece registrar otro");
check(await page.getByRole("heading", { name: "Cambio de título" }).count() === 0, "la compañera no ve la sección de cambio de título");
await ctx.close();

console.log("B. responsable: corregir y reenviar");
// Con una solicitud de cambio de título pendiente no se ofrece el reenvío.
const solicitud = sql(
  `INSERT INTO solicitudes_cambio_titulo (protocolo_id, solicitante_id, titulo_anterior, titulo_propuesto, motivo, constancia_archivo)
   SELECT id, alumno_id, titulo, 'Título pendiente de prueba', 'motivo', 'no-existe.pdf' FROM protocolos WHERE id = ${P6} RETURNING id`,
).split("\n")[0];
({ ctx, page } = await abrir(browser, "sebastian.dominguez@alumno.ipn.mx", "AlumnoDemo1"));
await page.goto(`${BASE}/panel/protocolo`);
await page.getByRole("heading", { name: "Corrige y reenvía tu protocolo" }).waitFor();
await page.getByText("Tienes una solicitud de cambio de título pendiente; la CATT debe resolverla antes de reenviar.").waitFor();
check(await queSigue(page).count() === 0 && await page.getByRole("button", { name: "Ir a la corrección" }).count() === 0, "en no aprobado se omite «Qué sigue» y el botón «Ir a la corrección»");
check(await page.getByText("Tu protocolo necesita correcciones").count() === 1, "muestra el aviso único de correcciones en la tarjeta");
check(await page.locator(`#reenvio-${P6}-resumen`).count() === 0, "con un cambio de título pendiente explica por qué no puede reenviar y no muestra el formulario");
sql(`DELETE FROM solicitudes_cambio_titulo WHERE id = ${solicitud}`);
await page.reload();
await page.getByRole("heading", { name: "Corrige y reenvía tu protocolo" }).waitFor();
await page.locator(`#reenvio-${P6}-resumen`).waitFor();
await page.getByRole("tab", { name: "Cambio de título" }).click();
await page.getByRole("heading", { name: "¿Tus sinodales pidieron cambiar el título?" }).waitFor();
check(await page.getByLabel("Nuevo título").count() === 1, "en no aprobado sí se ofrece el cambio de título (control)");
await page.getByRole("tab", { name: "Corrección" }).click();
check(await page.getByText("El alcance no está acotado", { exact: false }).count() === 1, "ve las observaciones de quien lo rechazó");
check(await page.getByText(/El título no se cambia aquí: si necesitas cambiarlo, haz una solicitud de cambio de título/).count() === 1, "avisa que el título va por la solicitud de cambio");
check(await page.getByLabel("Título", { exact: true }).count() === 0, "el formulario no tiene campo de título");
await page.getByRole("button", { name: "Reenviar protocolo" }).click();
const alerta = page.getByRole("alert").filter({ hasText: "Corrige el resumen o adjunta el protocolo corregido" });
await alerta.waitFor();
check(await alerta.count() === 1 && await page.getByRole("dialog").count() === 0, "sin cambios muestra el error en línea y no abre la confirmación");
await page.getByRole("button", { name: "Editar" }).click();
await page.getByLabel("Resumen u objetivo corregido").fill("Se acota a 20 sensores y se justifica MQTT frente a Kafka por el volumen esperado.");
await page.getByRole("button", { name: "Guardar resumen" }).click();
await page.getByLabel("Protocolo corregido, opcional (PDF, máx. 10 MB)").setInputFiles(PDF);
await page.getByRole("button", { name: "Reenviar protocolo" }).click();
await page.getByRole("dialog").waitFor();
const confirmacion = await page.locator("#dialogo-confirmacion-titulo + p").innerText();
check(/Solo vuelven a evaluarlo los sinodales que no lo aprobaron/.test(confirmacion), "la confirmación dice que solo reevalúan quienes no lo aprobaron");
check(/última oportunidad/.test(confirmacion) && /quedarás dado de baja del Trabajo Terminal/.test(confirmacion), "la confirmación avisa que es la última oportunidad");
await page.screenshot({ path: `${DIR}/shots/hu23-confirmar.png`, fullPage: true });
await page.getByRole("dialog").getByRole("button", { name: "Reenviar" }).click();
await queSigue(page).getByText("Tu protocolo está en evaluación. No tienes que hacer nada por ahora.").waitFor();
check(sql(`SELECT estado || '|' || ronda FROM protocolos WHERE id = ${P6}`) === "en_evaluacion|2", "el protocolo vuelve a evaluación en la ronda 2");
check((await pasoActual(page)).startsWith("2ª evaluación"), "la línea de avance marca «2ª evaluación»");
check(await page.getByText("2ª evaluación", { exact: true }).count() === 1, "muestra la etiqueta «2ª evaluación»");
check(await page.getByText(/Si vuelve a salir no aprobado, quedarás dado de baja del Trabajo Terminal\./).count() === 1, "avisa de la baja con el texto nuevo");
check(await page.getByText("Observaciones de la ronda anterior").count() === 1, "muestra las observaciones anteriores");
check(await page.getByText("Documento de la ronda 1: sin documento adjunto").count() === 1, "la ronda 1 dice que no tiene documento adjunto");
check(await page.getByRole("heading", { name: "Corrige y reenvía tu protocolo" }).count() === 0, "ya no ofrece reenviar");
await page.getByRole("tab", { name: "Historial" }).click();
const [descarga] = await Promise.all([
  page.waitForEvent("download"),
  page.getByRole("button", { name: "Descargar documento de la ronda 2" }).click(),
]);
check(descarga.suggestedFilename() === `protocolo-${P6}-ronda-2.pdf`, `descarga el documento de la ronda 2 (${descarga.suggestedFilename()})`);
await page.screenshot({ path: `${DIR}/shots/hu23-segunda.png`, fullPage: true });
await ctx.close();

console.log("C. sinodal en la 2ª evaluación");
({ ctx, page } = await abrir(browser, "arturo.delgado@ipn.mx", "DocenteDemo1"));
await page.goto(`${BASE}/panel/protocolo?tab=evaluar`);
const tarjeta = page.locator("li").filter({ hasText: "Recomendador de rutas de transporte público" }).first();
await tarjeta.waitFor();
check(await tarjeta.getByText("2ª evaluación", { exact: true }).count() === 1, "marca «2ª evaluación»");
check(await tarjeta.getByText("Tu evaluación de la ronda 1:").count() === 1, "muestra su evaluación anterior");
check(await tarjeta.getByText("No se define cómo se evaluará la calidad", { exact: false }).count() === 1, "con sus observaciones de la ronda 1");
check(await tarjeta.getByText("Versiones enviadas").count() === 1, "muestra las versiones");
check(await tarjeta.getByRole("button", { name: "Entregar evaluación" }).count() === 1, "puede evaluar otra vez");
await page.screenshot({ path: `${DIR}/shots/hu23-sinodal.png`, fullPage: true });
await ctx.close();
check(sql(`SELECT count(*) FROM protocolo_sinodales WHERE protocolo_id = ${P7} AND dictamen IS NULL`) === "2", "los datos del protocolo en ronda 2 siguen como se sembraron");

console.log("D. baja");
({ ctx, page } = await abrir(browser, "andres.villalobos@alumno.ipn.mx", "AlumnoDemo1"));
await page.goto(`${BASE}/panel/protocolo`);
await queSigue(page).getByText("Tu protocolo causó baja. Consulta con la CATT los siguientes pasos.").waitFor();
check(await queSigue(page).getByRole("button").count() === 0, "«Qué sigue» explica la baja, sin botón");
check(await page.getByText("Tu protocolo causó baja", { exact: false }).count() === 1, "el aviso de baja no se repite en la ficha");
check(await page.getByText("Baja", { exact: true }).count() === 1, "etiqueta «Baja»");
await page.getByRole("tab", { name: "Nuevo registro" }).click();
await page.getByRole("heading", { name: "Registrar protocolo" }).waitFor();
check(await page.getByLabel("Título del protocolo").count() === 1, "puede registrar uno nuevo");
// Las secciones cargan cada una por su cuenta: se espera a que terminen todas.
await page.waitForLoadState("networkidle");
check(
  await page.getByRole("heading", { name: "Cambio de título" }).count() === 0 && await page.getByLabel("Nuevo título").count() === 0,
  "en baja no se ofrece el cambio de título",
);
check(await page.getByRole("heading", { name: "Cambio de director" }).count() === 0, "en baja no se ofrece el cambio de director");
await page.screenshot({ path: `${DIR}/shots/hu23-baja.png`, fullPage: true });
await ctx.close();

console.log("E. móvil 390 px");
for (const [correo, password, ruta, espera] of [
  ["sebastian.dominguez@alumno.ipn.mx", "AlumnoDemo1", "/panel/protocolo", "Tu protocolo está en evaluación. No tienes que hacer nada por ahora."],
  ["renata.ochoa@alumno.ipn.mx", "AlumnoDemo1", "/panel/protocolo", "Historial"],
  ["andres.villalobos@alumno.ipn.mx", "AlumnoDemo1", "/panel/protocolo", "Tu protocolo causó baja. Consulta con la CATT los siguientes pasos."],
  ["arturo.delgado@ipn.mx", "DocenteDemo1", "/panel/protocolo?tab=evaluar", "Tu evaluación de la ronda 1:"],
]) {
  ({ ctx, page } = await abrir(browser, correo, password, 390));
  await page.goto(`${BASE}${ruta}`);
  await page.getByText(espera).first().waitFor();
  check(await sinDesborde(page), `sin scroll horizontal a 390 px (${correo.split("@")[0]} en ${ruta})`);
  await ctx.close();
}

await browser.close();
for (const archivo of sql(`SELECT archivo FROM protocolo_versiones WHERE protocolo_id = ${P6} AND archivo IS NOT NULL`).split("\n").filter(Boolean)) {
  fs.rmSync(path.join(process.cwd(), "..", "backend", "uploads", "protocolos", archivo), { force: true });
}
console.log(`\n${ok} correctas, ${fail} fallas`);
process.exit(fail ? 1 : 0);
