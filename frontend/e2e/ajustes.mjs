import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  ETAPAS,
  ETIQUETAS_ETAPA,
  esPeriodoValido,
  estadoEtapa,
  formatearDia,
  formatearRango,
  hoyCatt,
  validarBorrador,
  validarCorreccionEtapa,
  validarPublicacion,
} from "../src/lib/calendario.js";
const require = createRequire(`${process.cwd()}/`);
const { chromium } = require("playwright");

const BASE = process.env.BASE_URL || "http://localhost:5173";
const API = process.env.API_ORIGIN || "http://localhost:3000";
const DIR = process.env.CAPTURAS || path.join(os.tmpdir(), "escatt-e2e");
fs.mkdirSync(path.join(DIR, "shots"), { recursive: true });
const PDF = path.join(DIR, "documento.pdf");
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

const boletaDiego = sql("SELECT boleta FROM alumnos a JOIN usuarios u ON u.id=a.usuario_id WHERE u.correo='diego.torres@alumno.ipn.mx'");
const browser = await chromium.launch();

console.log("A. HU-19 y padrón (Secretario Ejecutivo)");
let { ctx, page } = await abrir(browser, "karla.islas@ipn.mx", "PersonalDemo1");
await page.goto(`${BASE}/panel/protocolo`);
await page.getByRole("tab", { name: /^Por turnar/ }).click();
await page.getByRole("heading", { name: "Turnar protocolos a Academia" }).waitFor();
await page.getByText("Sin turnar (2)").waitFor().catch(() => {});
check(await page.getByText("Sin turnar (2)").count() === 1, "lista los 2 protocolos sin turnar");
await page.getByRole("button", { name: "Turnar", exact: true }).first().click();
check(await page.getByText("Elige la Academia").count() >= 1, "pide elegir Academia");
await page.locator("#turnar-academia-1").selectOption({ label: sql("SELECT nombre FROM academias WHERE id=2") });
await page.getByRole("button", { name: "Turnar", exact: true }).first().click();
await page.getByText("Sin turnar (1)").waitFor();
check(sql("SELECT academia_id FROM protocolos WHERE id=1") === "2", "el protocolo 1 quedó turnado a la Academia 2");
check(await page.getByText("Turnados sin sinodales (2)").count() === 1, "aparece en 'Turnados sin sinodales' para corregir");
await page.screenshot({ path: `${DIR}/shots/aj-turnar.png`, fullPage: true });

await page.getByRole("tab", { name: /^Elegibilidad/ }).click();
await page.getByRole("heading", { name: "Elegibilidad para Trabajo Terminal" }).waitFor();
check(await page.getByText("Padrón: sin cargar").count() === 1, "sin padrón cargado lo dice");
await page.getByRole("button", { name: "Todos" }).click();
await page.getByText("Sin padrón para cotejar").first().waitFor();
check(true, "las solicitudes muestran 'Sin padrón para cotejar'");
await page.getByRole("button", { name: "Cargar padrón" }).click();
await page.getByRole("button", { name: "Cargar padrón" }).click();
check(await page.getByText("Elige el archivo CSV").count() >= 1, "pide archivo");
await page.locator("#padron-archivo").setInputFiles({ name: "malo.csv", mimeType: "text/csv", buffer: Buffer.from("boleta\n123\n") });
await page.getByRole("button", { name: "Cargar padrón" }).click();
await page.getByRole("dialog").getByText("Se cargará el padrón con 1 boletas de «malo.csv»").waitFor();
check(true, "pide confirmación y muestra cuántas boletas se cargan");
await page.getByRole("dialog").getByRole("button", { name: "Cargar", exact: true }).click();
await page.getByRole("alert").filter({ hasText: /boleta/i }).first().waitFor();
check(true, "un CSV inválido muestra los errores");
await page.locator("#padron-archivo").setInputFiles({ name: "padron-2026.csv", mimeType: "text/csv", buffer: Buffer.from(`boleta;nombre\n${boletaDiego};Diego Torres\n`) });
await page.getByRole("button", { name: "Cargar padrón" }).click();
await page.getByRole("dialog").getByRole("button", { name: "Cargar", exact: true }).click();
await page.getByText(/1 boletas · padron-2026\.csv/).waitFor();
check(true, "carga el padrón y muestra archivo y total");
await page.getByText("Boleta en el padrón").first().waitFor();
check(await page.getByText("Boleta no está en el padrón").count() >= 1, "marca coincidencias y no coincidencias");
await page.getByRole("button", { name: "Reemplazar padrón" }).click();
await page.locator("#padron-archivo").setInputFiles({ name: "nuevo.csv", mimeType: "text/csv", buffer: Buffer.from(`${boletaDiego}\n2021630999\n`) });
await page.getByRole("button", { name: "Reemplazar padrón" }).click();
await page.getByRole("dialog").getByText(/Se reemplazarán las 1 boletas actuales \(padron-2026\.csv\) por las 2 de «nuevo\.csv»/).waitFor();
check(true, "al reemplazar muestra cuántas boletas salen y cuántas entran");
await page.getByRole("dialog").getByRole("button", { name: "Cancelar" }).click();
check(sql("SELECT count(*) FROM padron_boletas") === "1", "cancelar no cambia el padrón");
await page.screenshot({ path: `${DIR}/shots/aj-padron.png`, fullPage: true });
await ctx.close();

console.log("B. consulta y auxiliar");
({ ctx, page } = await abrir(browser, "rosamaria.beltran@ipn.mx", "PersonalDemo1"));
await page.goto(`${BASE}/panel/protocolo`);
await page.getByText("Padrón de boletas para cotejar el kárdex").waitFor();
check(await page.getByRole("button", { name: /padrón/i }).count() === 0, "consulta ve el padrón sin poder cargarlo");
check(await page.getByRole("heading", { name: "Turnar protocolos a Academia" }).count() === 0, "consulta no ve el turnado");
await ctx.close();
({ ctx, page } = await abrir(browser, "martin.rangel@ipn.mx", "PersonalDemo1"));
await page.goto(`${BASE}/panel/protocolo`);
await page.getByText("Padrón de boletas para cotejar el kárdex").waitFor();
await page.getByRole("button", { name: "Reemplazar padrón" }).waitFor().catch(() => {});
check(await page.getByRole("button", { name: "Reemplazar padrón" }).count() === 1, "el auxiliar puede reemplazarlo");
check(await page.getByRole("heading", { name: "Turnar protocolos a Academia" }).count() === 0, "el auxiliar no ve el turnado (solo el Secretario Ejecutivo)");
await ctx.close();

console.log("C. HU-20 (Presidente)");
({ ctx, page } = await abrir(browser, "sandra.diaz@ipn.mx", "DocenteDemo1"));
await page.goto(`${BASE}/panel/protocolo?tab=academia`);
await page.getByRole("heading", { name: "Mis protocolos" }).waitFor();
await page.getByText("Sinodales (puedes sustituir a uno que no haya evaluado)").waitFor();
check(await page.getByText("Asignar sinodales", { exact: true }).count() >= 1, "el protocolo nuevo pide asignar sinodales");
const bloqueado = await page.locator("#sinodales-4-0, #sinodales-4-1, #sinodales-4-2").evaluateAll((els) => els.filter((e) => e.disabled).length);
check(bloqueado === 1, "el sinodal que ya evaluó no se puede cambiar");
const tarjeta1 = page.locator("li").filter({ has: page.locator("#sinodales-1-0") });
await tarjeta1.getByRole("button", { name: "Asignar sinodales" }).click();
check(await page.getByText("Elige los 3 sinodales").count() === 1, "exige los tres");
const ids = sql("SELECT usuario_id FROM docentes WHERE academia_id=2 ORDER BY usuario_id").split("\n");
const directores1 = sql("SELECT docente_id FROM protocolo_directores WHERE protocolo_id=1").split("\n");
for (let i = 0; i < 3; i++) await page.locator(`#sinodales-1-${i}`).selectOption(ids.filter((x) => !directores1.includes(x))[i]);
await tarjeta1.getByRole("button", { name: "Asignar sinodales" }).click();
await page.getByRole("dialog").getByRole("button", { name: "Asignar" }).click();
await page.waitForFunction(() => !document.querySelector("#sinodales-1-0") || document.querySelector("#sinodales-1-0").disabled === false);
await page.waitForTimeout(600);
check(sql("SELECT count(*) FROM protocolo_sinodales WHERE protocolo_id=1") === "3", "asigna 3 sinodales");
check(sql("SELECT estado FROM protocolos WHERE id=1") === "en_evaluacion", "el protocolo pasa a en evaluación");
const gabriela = sql("SELECT id FROM usuarios WHERE correo='gabriela.rincon@ipn.mx'");
const sandra = sql("SELECT id FROM usuarios WHERE correo='sandra.diaz@ipn.mx'");
await page.locator("#sinodales-4-0, #sinodales-4-1, #sinodales-4-2").evaluateAll((els, g) => {}, gabriela);
const slot = await page.evaluate((g) => [0, 1, 2].find((i) => document.querySelector(`#sinodales-4-${i}`).value === g), gabriela);
await page.locator(`#sinodales-4-${slot}`).selectOption(sandra);
await page.screenshot({ path: `${DIR}/shots/aj-presidente.png`, fullPage: true });
const tarjeta4 = page.locator("li").filter({ has: page.locator("#sinodales-4-0") });
await tarjeta4.getByRole("button", { name: "Guardar cambios" }).click();
await page.getByRole("dialog").getByRole("button", { name: "Actualizar" }).click();
await page.waitForTimeout(800);
check(sql(`SELECT count(*) FROM protocolo_sinodales WHERE protocolo_id=4 AND docente_id=${sandra}`) === "1", "sustituye a un sinodal pendiente");
check(sql("SELECT dictamen FROM protocolo_sinodales WHERE protocolo_id=4 AND dictamen IS NOT NULL") === "aprobado", "conserva el dictamen de quien se queda");
await ctx.close();

console.log("D. HU-7 revocar con aviso");
({ ctx, page } = await abrir(browser, "karla.islas@ipn.mx", "PersonalDemo1"));
await page.goto(`${BASE}/panel/usuarios/15`);
await page.getByRole("button", { name: "Revocar acceso" }).click();
await page.getByText("Tiene asignaciones vigentes:").waitFor();
check(await page.getByRole("dialog").getByText(/Director de «/).count() >= 1 && await page.getByRole("dialog").getByText(/Sinodal de «/).count() >= 1, "el diálogo lista dirección y sinodalía");
await page.screenshot({ path: `${DIR}/shots/aj-revocar.png` });
await page.getByRole("dialog").getByRole("button", { name: "Revocar acceso" }).click();
await page.getByText(/Se revocó el acceso de/).waitFor();
check(sql("SELECT estado FROM usuarios WHERE id=15") === "revocada", "se revoca aunque tenga asignaciones");
await ctx.close();
// Docente activo y libre (sin dirigir ni evaluar) en la academia de Sandra, para poder sustituir
// a un sinodal sin quitar al revocado. Misma contraseña demo: copia las credenciales de Sandra.
const libre = sql("INSERT INTO usuarios (nombre, apellido_paterno, apellido_materno, correo, estado) VALUES ('Docente', 'Libre', 'Pruebas', 'docente.libre@ipn.mx', 'activa') RETURNING id").split("\n")[0];
sql(`INSERT INTO empleados (usuario_id, numero_empleado) VALUES (${libre}, '999901')`);
sql(`INSERT INTO docentes (usuario_id, academia_id) VALUES (${libre}, (SELECT academia_id FROM docentes WHERE usuario_id=${sandra}))`);
sql(`INSERT INTO usuario_roles (usuario_id, rol_id) SELECT ${libre}, id FROM roles WHERE clave='docente'`);
sql(`INSERT INTO credenciales (usuario_id, password_hash, password_salt) SELECT ${libre}, password_hash, password_salt FROM credenciales WHERE usuario_id=${sandra}`);
({ ctx, page } = await abrir(browser, "sandra.diaz@ipn.mx", "DocenteDemo1"));
// Protocolo editable de la academia de Sandra donde el docente 15 (recién revocado) es sinodal.
const protRevocado = sql(
  `SELECT ps.protocolo_id FROM protocolo_sinodales ps JOIN protocolos p ON p.id=ps.protocolo_id WHERE ps.docente_id=15 AND p.academia_id=(SELECT academia_id FROM docentes WHERE usuario_id=${sandra}) AND p.estado IN ('registrado','en_evaluacion') ORDER BY ps.protocolo_id LIMIT 1`,
);
await page.goto(`${BASE}/panel/protocolo?tab=academia`);
await page.locator(`#sinodales-${protRevocado}-0`).waitFor();
// Cada posición muestra la etiqueta «Cuenta revocada» bajo su select; ubica la posición por ella.
const posRevocada = await page.evaluate((p) => {
  for (let i = 0; i < 3; i++) {
    const sel = document.querySelector(`#sinodales-${p}-${i}`);
    if (sel?.parentElement.textContent.includes("Cuenta revocada")) {
      const op = sel.selectedOptions[0];
      return { i, valor: op?.value ?? "", texto: op?.textContent ?? "" };
    }
  }
  return null;
}, protRevocado);
check(
  Boolean(protRevocado) && posRevocada !== null && posRevocada.texto.includes("(cuenta revocada)") && posRevocada.valor !== "",
  `el select del sinodal revocado lo muestra como «(cuenta revocada)», no «Elige un docente» (protocolo ${protRevocado || "?"}: ${JSON.stringify(posRevocada)})`,
);
// Sustituye a otro sinodal activo que no haya evaluado por el docente libre; el revocado se queda.
const pendientes = sql(`SELECT ps.docente_id FROM protocolo_sinodales ps JOIN usuarios u ON u.id=ps.docente_id WHERE ps.protocolo_id=${protRevocado} AND ps.dictamen IS NULL AND u.estado='activa'`).split("\n");
const posCambio = await page.evaluate(({ p, ids }) => [0, 1, 2].find((i) => ids.includes(document.querySelector(`#sinodales-${p}-${i}`).value)), { p: protRevocado, ids: pendientes });
await page.locator(`#sinodales-${protRevocado}-${posCambio}`).selectOption(libre);
const tarjetaRev = page.locator("li").filter({ has: page.locator(`#sinodales-${protRevocado}-0`) });
await tarjetaRev.getByRole("button", { name: "Guardar cambios" }).click();
await page.getByRole("dialog").waitFor();
const descripcion = (await page.locator("#dialogo-confirmacion-titulo + p").innerText()).trim();
await page.keyboard.press("Escape");
const corte = descripcion.indexOf(". Quien salga");
const nombres = (corte >= 0 ? descripcion.slice(0, corte) : descripcion).split(",").map((n) => n.trim());
const nombreRevocado = (posRevocada?.texto ?? "").replace(" (cuenta revocada)", "").trim();
check(
  nombres.length === 3 && nombres.every(Boolean) && nombreRevocado !== "" && nombres.includes(nombreRevocado),
  `el diálogo de confirmación muestra 3 nombres no vacíos, incluido el revocado (${JSON.stringify(descripcion)})`,
);
await ctx.close();
// Deja la base como estaba: el borrado arrastra credenciales, sesiones, roles, empleado y docente.
sql(`DELETE FROM usuarios WHERE id=${libre}`);
sql("UPDATE usuarios SET estado='activa' WHERE id=15");

console.log("E. alumno de otra escuela");
({ ctx, page } = await abrir(browser, "karla.islas@ipn.mx", "PersonalDemo1"));
await page.goto(`${BASE}/panel/usuarios/nuevo?perfil=alumno`);
await page.getByRole("heading", { name: "Alta de alumno" }).waitFor();
check(await page.getByLabel(/Boleta \(10 dígitos\)/).count() === 1, "ESCOM por defecto pide boleta de 10 dígitos");
await page.getByLabel("Otra escuela").check();
check(await page.getByLabel(/Boleta \(10 dígitos\)/).count() === 0 && await page.getByLabel(/Escuela de origen/).count() === 1, "otra escuela cambia los campos");
await page.getByLabel(/^Nombre\(s\)/).fill("Marisol");
await page.getByLabel(/^Apellido paterno/).fill("Quiroz");
await page.getByLabel(/^Apellido materno/).fill("León");
await page.getByLabel(/^Correo electrónico/).fill("marisol.quiroz@uam.mx");
await page.getByLabel(/Escuela de origen/).fill("UAM Azcapotzalco");
await page.getByLabel(/^Carrera/).fill("Ingeniería en Computación");
await page.screenshot({ path: `${DIR}/shots/aj-alta-externa.png`, fullPage: true });
await page.getByRole("button", { name: /Registrar alumno/ }).click();
await page.getByText(/Cuenta creada para Marisol/).waitFor();
const temporal = (await page.locator("code").first().innerText()).trim();
check(temporal.length >= 8, "la cuenta se crea con contraseña temporal");
check(sql("SELECT procedencia||'|'||escuela_origen||'|'||coalesce(boleta,'null') FROM alumnos a JOIN usuarios u ON u.id=a.usuario_id WHERE u.correo='marisol.quiroz@uam.mx'") === "externa|UAM Azcapotzalco|null", "se guarda como externa, sin boleta");
await ctx.close();

const r = await fetch(`${API}/api/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ correo: "marisol.quiroz@uam.mx", password: temporal }) });
const tk = (await r.json()).token;
await fetch(`${API}/api/auth/password`, { method: "PUT", headers: { "Content-Type": "application/json", Authorization: `Bearer ${tk}` }, body: JSON.stringify({ actual: temporal, nueva: "AlumnoDemo1" }) });
({ ctx, page } = await abrir(browser, "marisol.quiroz@uam.mx", "AlumnoDemo1"));
await page.goto(`${BASE}/panel/protocolo`);
await page.getByText("Participación como alumno de otra escuela").waitFor();
check(await page.getByText(/Solicita tu kárdex con anticipación/).count() === 0, "no le pide kárdex");
await page.getByLabel("Periodo").fill("2099-1");
await page.getByLabel(/Carta de participación/).setInputFiles(PDF);
await page.getByRole("button", { name: "Subir evidencia" }).click();
await page.getByText("Ver mi carta").waitFor();
check(true, "sube su carta de participación");
await page.screenshot({ path: `${DIR}/shots/aj-alumno-externo.png`, fullPage: true });
await ctx.close();

({ ctx, page } = await abrir(browser, "karla.islas@ipn.mx", "PersonalDemo1"));
await page.goto(`${BASE}/panel/protocolo`);
await page.getByRole("button", { name: /^Pendientes/ }).click();
await page.getByText("Otra escuela", { exact: true }).waitFor();
check(await page.getByRole("button", { name: "Ver carta de participación" }).count() === 1, "la CATT ve 'Ver carta de participación'");
check(await page.getByText("Marisol").first().count() === 1 && await page.getByText(/UAM Azcapotzalco/).count() >= 1, "con su escuela y sin boleta");

// Buscador por nombre (insensible a mayúsculas y acentos) en Elegibilidad
await page.getByRole("button", { name: /^Todos/ }).click();
await page.getByLabel("Buscar por nombre o boleta").fill("león");
await page.getByText("Marisol Quiroz León").waitFor();
check(await page.getByText("Diego Emiliano Torres Villanueva").count() === 0, "el buscador filtra por nombre");
await page.getByLabel("Buscar por nombre o boleta").fill("sin-coincidencias-xyz");
await page.getByText(/No se encontraron solicitudes que coincidan/).waitFor();
check(true, "el buscador muestra mensaje de vacío distinto sin resultados");
await page.getByLabel("Buscar por nombre o boleta").fill("");

// Confirmación antes de marcar Elegible (cancelar no cambia nada; confirmar sí)
await page.getByRole("button", { name: /^Pendientes/ }).click();
await page.getByRole("button", { name: "Elegible", exact: true }).click();
await page.getByRole("dialog").getByText(/Marisol Quiroz León/).waitFor();
await page.getByRole("dialog").getByRole("button", { name: "Cancelar" }).click();
check(
  sql("SELECT e.estado FROM elegibilidad e JOIN usuarios u ON u.id=e.alumno_id WHERE u.correo='marisol.quiroz@uam.mx'") === "pendiente",
  "cancelar confirmación de Elegible no cambia el estado",
);
await page.getByRole("button", { name: "Elegible", exact: true }).click();
await page.getByRole("dialog").getByRole("button", { name: "Marcar elegible" }).click();
await page.getByText("Alumno marcado como elegible.").waitFor();
check(
  sql("SELECT e.estado FROM elegibilidad e JOIN usuarios u ON u.id=e.alumno_id WHERE u.correo='marisol.quiroz@uam.mx'") === "elegible",
  "confirmar Elegible sí marca al alumno como elegible",
);

// Contadores en filtros de Cambios de director y Cambios de título
await page.getByRole("tab", { name: /^Cambios de director/ }).click();
await page.getByRole("heading", { name: "Cambios de director" }).waitFor();
check(
  await page.getByRole("group", { name: "Filtrar solicitudes de cambio de director" }).getByRole("button", { name: /Pendientes \(\d+\)/ }).count() === 1 &&
    await page.getByRole("group", { name: "Filtrar solicitudes de cambio de director" }).getByRole("button", { name: /Todas \(\d+\)/ }).count() === 1,
  "Cambios de director muestra filtros con contador",
);
await page.getByRole("tab", { name: /^Cambios de título/ }).click();
await page.getByRole("heading", { name: "Cambios de título" }).waitFor();
check(
  await page.getByRole("group", { name: "Filtrar solicitudes de cambio de título" }).getByRole("button", { name: /Pendientes \(\d+\)/ }).count() === 1 &&
    await page.getByRole("group", { name: "Filtrar solicitudes de cambio de título" }).getByRole("button", { name: /Todas \(\d+\)/ }).count() === 1,
  "Cambios de título muestra filtros con contador",
);
await ctx.close();

({ ctx, page } = await abrir(browser, "diego.torres@alumno.ipn.mx", "AlumnoDemo1"));
await page.goto(`${BASE}/panel/protocolo`);
// Ya es elegible: la sección de elegibilidad aparece plegada y se abre.
const elegibilidad = page.locator("details").filter({ has: page.getByRole("heading", { name: "Elegibilidad para Trabajo Terminal" }) });
await elegibilidad.waitFor();
check(!(await page.getByText(/Solicita tu kárdex con anticipación/).isVisible()), "con elegibilidad vigente la sección está plegada");
await elegibilidad.locator("summary").click();
await page.getByText(/Solicita tu kárdex con anticipación/).waitFor();
check(await page.getByText(/Solicita tu kárdex con anticipación/).isVisible(), "el alumno de ESCOM ve el aviso del kárdex al abrirla");
await ctx.close();

console.log("F. móvil 390 px");
for (const [correo, pass, url, titulo] of [
  ["karla.islas@ipn.mx", "PersonalDemo1", "/panel/protocolo", "Protocolos"],
  ["sandra.diaz@ipn.mx", "DocenteDemo1", "/panel/protocolo?tab=academia", "Mis protocolos"],
  ["karla.islas@ipn.mx", "PersonalDemo1", "/panel/usuarios/nuevo?perfil=alumno", "Alta de alumno"],
]) {
  const m = await abrir(browser, correo, pass, 390);
  await m.page.goto(`${BASE}${url}`);
  await m.page.getByRole("heading", { name: titulo }).waitFor();
  if (url.includes("nuevo")) await m.page.getByLabel("Otra escuela").check();
  await m.page.waitForTimeout(600);
  check(await sinDesborde(m.page), `sin scroll horizontal a 390 px en ${url}`);
  await m.page.screenshot({ path: `${DIR}/shots/aj-movil-${url.split("/").pop().split("?")[0]}.png`, fullPage: true });
  await m.ctx.close();
}

// Barra inferior móvil del alumno (390 px): un solo nav visible con etiquetas y sin desborde.
{
  const m = await abrir(browser, "diego.torres@alumno.ipn.mx", "AlumnoDemo1", 390);
  await m.page.goto(`${BASE}/panel/inicio`);
  await m.page.getByRole("heading", { name: /Hola,/ }).waitFor();
  const nav = m.page.getByRole("navigation", { name: "Navegación" });
  check((await nav.count()) === 1, "a 390 px hay una sola barra de navegación en el árbol accesible");
  const inicioVisible = await nav.getByRole("link", { name: "Inicio" }).evaluate((el) => {
    const r = el.querySelector("span:last-child")?.getBoundingClientRect();
    return Boolean(r && r.width > 10 && r.height > 8);
  });
  const protocoloVisible = await nav.getByRole("link", { name: "Protocolo" }).evaluate((el) => {
    const r = el.querySelector("span:last-child")?.getBoundingClientRect();
    return Boolean(r && r.width > 10 && r.height > 8);
  });
  check(inicioVisible && protocoloVisible, "a 390 px la barra inferior muestra las etiquetas de las secciones del alumno");
  check(await sinDesborde(m.page), "sin scroll horizontal a 390 px en /panel/inicio (alumno)");
  await nav.getByRole("link", { name: "Protocolo" }).click();
  await m.page.getByRole("heading", { name: "Mi protocolo" }).waitFor();
  check(await sinDesborde(m.page), "sin scroll horizontal a 390 px en /panel/protocolo (alumno)");
  await m.ctx.close();
}

console.log("G. HU-27 calendario (utilidades y consulta)");
// Pruebas unitarias de lib/calendario.js
check(
  ETAPAS.length === 9 && ETAPAS.every((e) => Boolean(ETIQUETAS_ETAPA[e])),
  "lib/calendario define las 9 etapas con etiqueta en español",
);
check(
  formatearDia("2026-12-02") === "2 dic 2026" && formatearDia("2026-01-01") === "1 ene 2026",
  "formatearDia muestra el día exacto sin desfase por zona horaria",
);
check(
  /^\d{4}-\d{2}-\d{2}$/.test(hoyCatt()) &&
    hoyCatt(new Date("2026-12-03T02:30:00Z")) === "2026-12-02",
  "hoyCatt devuelve YYYY-MM-DD en zona America/Mexico_City",
);
check(
  estadoEtapa({ inicio: "2026-12-02", fin: "2026-12-09" }, "2026-12-01") === "proxima" &&
    estadoEtapa({ inicio: "2026-12-02", fin: "2026-12-09" }, "2026-12-02") === "en_curso" &&
    estadoEtapa({ inicio: "2026-12-02", fin: "2026-12-09" }, "2026-12-09") === "en_curso" &&
    estadoEtapa({ inicio: "2026-12-02", fin: "2026-12-09" }, "2026-12-10") === "cerrada",
  "estadoEtapa respeta los límites inicio y fin",
);
check(
  formatearRango("2026-12-02", "2026-12-02") === "2 dic 2026" &&
    formatearRango("2026-12-02", "2026-12-09") === "2 al 9 dic 2026" &&
    formatearRango("2026-11-28", "2026-12-09") === "28 nov al 9 dic 2026" &&
    formatearRango("2026-12-28", "2027-01-05") === "28 dic 2026 al 5 ene 2027",
  "formatearRango cubre mismo día, mismo mes, cambio de mes y cambio de año",
);

// Helper para generar fechas YYYY-MM-DD relativas a hoyCatt()
function sumarDias(ymd, dias) {
  const [a, m, d] = ymd.split("-").map(Number);
  const f = new Date(Date.UTC(a, m - 1, d + dias));
  return f.toISOString().slice(0, 10);
}
const hoyIso = hoyCatt();
const filasCalendario = [
  ["propuestas", -20, -10, "Acércate a los docentes de tu interés."],
  ["platica", -8, -8, "Auditorio de ESCOM, 11:00 h."],
  ["registro", -1, 3, "Sube tu protocolo en formato PDF."],
  ["asignacion_sinodales", 4, 8, null],
  ["evaluacion_1", 9, 18, null],
  ["dictamenes_1", 19, 20, null],
  ["registro_reestructurados", 21, 25, null],
  ["evaluacion_2", 26, 33, null],
  ["dictamenes_2", 34, 36, null],
];
const periodoCal =
  sql(
    "SELECT periodo FROM (SELECT periodo FROM elegibilidad UNION SELECT periodo FROM protocolos) p WHERE periodo ~ '^[0-9]{2}([0-9]{2})?[-/][12]$' ORDER BY replace(CASE WHEN length(periodo)=4 THEN '20'||periodo ELSE periodo END,'/','-') DESC LIMIT 1",
  ) || "2026-2";
try {
  sql(`DELETE FROM calendario_actividades WHERE periodo='${periodoCal}'; DELETE FROM calendario_periodo WHERE periodo='${periodoCal}';`);
  sql(`INSERT INTO calendario_periodo (periodo, publicado_en, publicado_por) VALUES ('${periodoCal}', NULL, NULL)`);
  for (const [etapa, dIni, dFin, nota] of filasCalendario) {
    const notaSql = nota ? `'${nota.replace(/'/g, "''")}'` : "NULL";
    sql(
      `INSERT INTO calendario_actividades (periodo, etapa, inicio, fin, nota) VALUES ('${periodoCal}', '${etapa}', '${sumarDias(hoyIso, dIni)}', '${sumarDias(hoyIso, dFin)}', ${notaSql})`,
    );
  }

  // Borrador: alumno ve estado vacío; ejecutivo ve etiqueta de borrador y las 9 etapas.
  ({ ctx, page } = await abrir(browser, "diego.torres@alumno.ipn.mx", "AlumnoDemo1"));
  await page.goto(`${BASE}/panel/calendario`);
  await page.getByRole("heading", { name: "Calendario de actividades" }).waitFor();
  await page.getByText("La CATT todavía no publica el calendario de actividades de este periodo.").waitFor();
  check(
    (await page.getByText("Registro de protocolos").count()) === 0,
    "borrador: el alumno ve el estado vacío y no las etapas",
  );
  await ctx.close();

  ({ ctx, page } = await abrir(browser, "karla.islas@ipn.mx", "PersonalDemo1"));
  await page.goto(`${BASE}/panel/calendario`);
  await page.getByRole("heading", { name: "Calendario de actividades" }).waitFor();
  await page.getByText("Borrador, aún no visible para los alumnos y docentes").waitFor();
  check(
    (await page.locator("ol > li").count()) === 9,
    "borrador: el Secretario Ejecutivo ve la etiqueta de borrador y las 9 etapas",
  );
  await ctx.close();

  // Publicado: el alumno ve las 9 etapas en español y la etapa en curso resaltada.
  sql(`UPDATE calendario_periodo SET publicado_en = now() WHERE periodo='${periodoCal}'`);
  ({ ctx, page } = await abrir(browser, "diego.torres@alumno.ipn.mx", "AlumnoDemo1"));
  await page.goto(`${BASE}/panel/calendario`);
  await page.getByRole("heading", { name: "Calendario de actividades" }).waitFor();
  await page.getByText("Registro de protocolos").first().waitFor();
  const textoCalendario = await page.locator("main").innerText();
  check(
    (await page.locator("ol > li").count()) === 9 &&
      textoCalendario.includes(`Periodo ${periodoCal}`) &&
      textoCalendario.includes("Propuestas de protocolo") &&
      textoCalendario.includes("Primera evaluación") &&
      textoCalendario.includes("Dictámenes de la segunda evaluación") &&
      !textoCalendario.includes("evaluacion_1"),
    "publicado: el alumno ve las 9 etapas con etiquetas en español sin claves internas",
  );
  check(
    (await page.getByText("En curso", { exact: true }).count()) >= 1 &&
      textoCalendario.includes("Ahora: Registro de protocolos"),
    "publicado: marca la etapa en curso y muestra el resumen superior",
  );
  // También respeta ?periodo= en la URL.
  await page.goto(`${BASE}/panel/calendario?periodo=2000-1`);
  await page.getByText("La CATT todavía no publica el calendario de actividades de este periodo.").waitFor();
  check(true, "respeta el parámetro ?periodo= en la URL");
  await ctx.close();

  // Móvil 360 px con presidente (5 secciones en barra inferior): sin desborde horizontal.
  {
    const m = await abrir(browser, "sandra.diaz@ipn.mx", "DocenteDemo1", 360);
    await m.page.goto(`${BASE}/panel/calendario`);
    await m.page.getByRole("heading", { name: "Calendario de actividades" }).waitFor();
    await m.page.getByText("Registro de protocolos").first().waitFor();
    const navLinks = await m.page.getByRole("navigation", { name: "Navegación" }).getByRole("link").count();
    check(
      navLinks === 5 && (await sinDesborde(m.page)),
      "móvil 360 px (presidente con 5 secciones): calendario y barra inferior sin desborde horizontal",
    );
    await m.ctx.close();
  }
} finally {
  sql(`DELETE FROM calendario_actividades WHERE periodo='${periodoCal}'; DELETE FROM calendario_periodo WHERE periodo='${periodoCal}';`);
}

console.log("H. HU-27 B calendario (edición, publicación y corrección)");
check(
  esPeriodoValido("2098-1") && esPeriodoValido("98/2") && !esPeriodoValido("2098-3"),
  "esPeriodoValido aplica el formato oficial de periodo",
);
{
  const resBorrador = validarBorrador({
    propuestas: { inicio: "2098-01-10", fin: "2098-01-05", nota: "" },
    platica: { inicio: "2098-01-08", fin: "", nota: "" },
  });
  check(
    !resBorrador.valido &&
      Boolean(resBorrador.erroresPorEtapa.propuestas) &&
      Boolean(resBorrador.erroresPorEtapa.platica),
    "validarBorrador marca error por fila en fin < inicio y en filas parciales",
  );
  const resPub = validarPublicacion(
    [{ etapa: "evaluacion_1", inicio: "2026-12-06", fin: "2026-12-10" }],
    "2026-12-02",
  );
  check(
    !resPub.valido && resPub.motivos.length === 2,
    "validarPublicacion detecta etapas faltantes y evaluacion_1 con menos de 7 días",
  );
  const resCorr = validarCorreccionEtapa(
    [
      { etapa: "registro", inicio: "2027-01-10", fin: "2027-01-15" },
      { etapa: "asignacion_sinodales", inicio: "2027-01-16", fin: "2027-01-20" },
    ],
    "registro",
    { inicio: "2027-01-11", fin: "2027-01-18" },
    "2027-01-01",
  );
  check(
    !resCorr.valido && resCorr.error.includes("Asignación de sinodales"),
    "validarCorreccionEtapa verifica el orden contra las etapas vecinas",
  );
}

const periodoB = "2098-1";
const etapasBorradorCorto = [
  ["propuestas", -10, -5, "Revisión con docentes"],
  ["platica", -4, -4, "Auditorio ESCOM"],
  ["registro", -1, 2, ""],
  ["asignacion_sinodales", 3, 4, ""],
  ["evaluacion_1", 5, 10, ""],
  ["dictamenes_1", 11, 12, ""],
  ["registro_reestructurados", 13, 16, ""],
  ["evaluacion_2", 17, 22, ""],
  ["dictamenes_2", 23, 25, ""],
];
const etapasPublicables = [
  ["asignacion_sinodales", 3, 7],
  ["evaluacion_1", 8, 14],
  ["dictamenes_1", 15, 16],
  ["registro_reestructurados", 17, 20],
  ["evaluacion_2", 21, 26],
  ["dictamenes_2", 27, 30],
];

try {
  sql(`DELETE FROM bitacora WHERE accion IN ('publicar_calendario','corregir_calendario') AND detalle->>'periodo'='${periodoB}'; DELETE FROM calendario_actividades WHERE periodo='${periodoB}'; DELETE FROM calendario_periodo WHERE periodo='${periodoB}';`);

  // (a) Periodo sin calendario muestra "Crear calendario"
  ({ ctx, page } = await abrir(browser, "karla.islas@ipn.mx", "PersonalDemo1"));
  await page.goto(`${BASE}/panel/calendario`);
  await page.getByLabel("Periodo").fill("2098");
  await page.getByRole("button", { name: "Ver periodo" }).click();
  await page.getByRole("alert").filter({ hasText: /Periodo inválido/ }).waitFor();
  check(true, "selector de periodo valida el formato inline");

  await page.getByLabel("Periodo").fill(periodoB);
  await page.getByRole("button", { name: "Ver periodo" }).click();
  await page.getByText(`Aún no hay calendario para el periodo ${periodoB}.`).waitFor();
  check(
    (await page.getByRole("button", { name: "Crear calendario" }).count()) === 1,
    "(a) un periodo sin calendario muestra 'Crear calendario' al ejecutivo",
  );

  // (b) Crear borrador con fechas inválidas muestra error inline y no guarda
  await page.getByRole("button", { name: "Crear calendario" }).click();
  await page.locator("#borrador-propuestas-inicio").fill(sumarDias(hoyIso, -5));
  await page.locator("#borrador-propuestas-fin").fill(sumarDias(hoyIso, -10));
  await page.getByRole("button", { name: "Guardar borrador" }).click();
  await page.getByRole("alert").filter({ hasText: /igual o posterior al inicio/ }).waitFor();
  check(
    sql(`SELECT count(*) FROM calendario_periodo WHERE periodo='${periodoB}'`) === "0",
    "(b) borrador con fechas inválidas muestra error inline y no guarda",
  );

  // (c) Guardar un borrador válido y verlo
  for (const [etapa, dIni, dFin, nota] of etapasBorradorCorto) {
    await page.locator(`#borrador-${etapa}-inicio`).fill(sumarDias(hoyIso, dIni));
    await page.locator(`#borrador-${etapa}-fin`).fill(sumarDias(hoyIso, dFin));
    if (nota) await page.locator(`#borrador-${etapa}-nota`).fill(nota);
  }
  await page.getByRole("button", { name: "Guardar borrador" }).click();
  await page.getByText("Borrador, aún no visible para los alumnos y docentes").waitFor();
  check(
    (await page.locator("ol > li").count()) === 9 &&
      sql(`SELECT count(*) FROM calendario_actividades WHERE periodo='${periodoB}'`) === "9",
    "(c) guarda un borrador válido con las 9 etapas y lo muestra",
  );

  // (d) Publicar con evaluacion_1 a menos de 7 días muestra el motivo y no publica
  await page.getByRole("button", { name: "Publicar calendario" }).click();
  await page.getByRole("alert").filter({ hasText: /al menos 7 días naturales/ }).waitFor();
  check(
    (await page.getByRole("dialog").count()) === 0 &&
      sql(`SELECT coalesce(publicado_en::text, '') FROM calendario_periodo WHERE periodo='${periodoB}'`) === "",
    "(d) publicar con evaluacion_1 a menos de 7 días muestra el motivo inline y no publica",
  );

  // (e) Editar para cumplir los 7 días, publicar con confirmación y verificar en alumno
  await page.getByRole("button", { name: "Editar borrador" }).click();
  for (const [etapa, dIni, dFin] of etapasPublicables) {
    await page.locator(`#borrador-${etapa}-inicio`).fill(sumarDias(hoyIso, dIni));
    await page.locator(`#borrador-${etapa}-fin`).fill(sumarDias(hoyIso, dFin));
  }
  await page.getByRole("button", { name: "Guardar borrador" }).click();
  await page.getByText("Borrador, aún no visible para los alumnos y docentes").waitFor();

  await page.getByRole("button", { name: "Publicar calendario" }).click();
  await page
    .getByRole("dialog")
    .getByText(/Al publicar, alumnos, docentes y presidentes verán estas fechas/)
    .waitFor();
  await page.getByRole("dialog").getByRole("button", { name: "Publicar" }).click();
  await page.getByText(/^Publicado el /).waitFor();
  check(
    (await page.getByText("Borrador, aún no visible para los alumnos y docentes").count()) === 0 &&
      sql(`SELECT publicado_en IS NOT NULL FROM calendario_periodo WHERE periodo='${periodoB}'`) === "t",
    "(e) publica con diálogo de confirmación y cambia a 'Publicado el ...'",
  );

  // (g) Etapa ya iniciada no ofrece "Corregir fechas" y muestra nota
  const tarjetaRegistro = page.locator("ol > li").filter({ hasText: "Registro de protocolos" }).first();
  check(
    (await tarjetaRegistro.getByRole("button", { name: "Corregir fechas" }).count()) === 0 &&
      (await tarjetaRegistro.getByText("Ya inició, no se puede corregir").count()) === 1,
    "(g) una etapa ya iniciada no ofrece 'Corregir fechas' y avisa que no se puede corregir",
  );

  // (f) Corregir una etapa futura y ver la fecha nueva
  const tarjetaFinal = page
    .locator("ol > li")
    .filter({ hasText: "Dictámenes de la segunda evaluación" });
  await tarjetaFinal.getByRole("button", { name: "Corregir fechas" }).click();
  const nuevoFin = sumarDias(hoyIso, 32);
  await page.locator("#corregir-dictamenes_2-fin").fill(nuevoFin);
  await page.locator("#corregir-dictamenes_2-nota").fill("Publicación en el portal CATT.");
  await tarjetaFinal.getByRole("button", { name: "Guardar corrección" }).click();
  await page
    .getByRole("dialog")
    .getByText("Esta corrección cambia las fechas que ya ven alumnos y docentes.")
    .waitFor();
  await page.getByRole("dialog").getByRole("button", { name: "Guardar corrección" }).click();
  await tarjetaFinal.getByText("Publicación en el portal CATT.").waitFor();
  check(
    sql(`SELECT to_char(fin,'YYYY-MM-DD') FROM calendario_actividades WHERE periodo='${periodoB}' AND etapa='dictamenes_2'`) === nuevoFin &&
      (await tarjetaFinal.getByText(formatearDia(nuevoFin).replace(/^\d+\s/, "")).count()) >= 1,
    "(f) corrige una etapa futura con confirmación y muestra la fecha y nota nuevas",
  );
  await ctx.close();

  // (e) + (h) Alumno ve el calendario publicado y sin botones de edición
  ({ ctx, page } = await abrir(browser, "diego.torres@alumno.ipn.mx", "AlumnoDemo1"));
  await page.goto(`${BASE}/panel/calendario?periodo=${periodoB}`);
  await page.getByText(`Periodo ${periodoB}`).waitFor();
  await page.getByText("Publicación en el portal CATT.").waitFor();
  check(
    (await page.locator("ol > li").count()) === 9 &&
      (await page.getByRole("button", { name: /Crear calendario|Editar borrador|Publicar calendario|Corregir fechas|Ver periodo/i }).count()) === 0 &&
      (await page.getByText("Ya inició, no se puede corregir").count()) === 0,
    "(e/h) el alumno ve el calendario publicado sin controles de edición",
  );
  await ctx.close();

  // (h) Auxiliar CATT tampoco ve controles de edición
  ({ ctx, page } = await abrir(browser, "martin.rangel@ipn.mx", "PersonalDemo1"));
  await page.goto(`${BASE}/panel/calendario?periodo=${periodoB}`);
  await page.getByText(`Periodo ${periodoB}`).waitFor();
  await page.getByText("Publicación en el portal CATT.").waitFor();
  check(
    (await page.locator("ol > li").count()) === 9 &&
      (await page.getByRole("button", { name: /Crear calendario|Editar borrador|Publicar calendario|Corregir fechas|Ver periodo/i }).count()) === 0 &&
      (await page.getByText("Ya inició, no se puede corregir").count()) === 0,
    "(h) catt_auxiliar ve el calendario en solo lectura sin botones de edición",
  );
  await ctx.close();
} finally {
  sql(`DELETE FROM bitacora WHERE accion IN ('publicar_calendario','corregir_calendario') AND detalle->>'periodo'='${periodoB}'; DELETE FROM calendario_actividades WHERE periodo='${periodoB}'; DELETE FROM calendario_periodo WHERE periodo='${periodoB}';`);
}

await browser.close();
console.log(`\n${ok} correctas, ${fail} fallas`);
process.exit(fail ? 1 : 0);
