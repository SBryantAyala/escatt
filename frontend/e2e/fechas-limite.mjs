import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  describirFechaLimite,
  diasParaCierre,
  etapaRelevante,
  formatearDiaCorto,
  hoyCatt,
  sumarDiasFecha,
  textoUrgenciaCierre,
} from "../src/lib/calendario.js";

const require = createRequire(`${process.cwd()}/`);
const { chromium } = require("playwright");

// Fase 7: fechas límite del calendario en tarjetas de protocolos.
// Corre contra escatt_pruebas recién sembrada (ver docs/pruebas.md); inserta
// un calendario de prueba para 2026-2 y limpia todo lo creado en finally.

const BASE = process.env.BASE_URL || "http://localhost:5173";
const API = process.env.API_ORIGIN || "http://localhost:3000";
const DIR = process.env.CAPTURAS || path.join(os.tmpdir(), "escatt-e2e-fechas-limite");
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
let erroresPagina = 0;
let erroresConsolaJs = 0;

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

async function abrir(browser, correo, password, ancho = 1280, alto = 800, { esperar404Calendario = false } = {}) {
  const ctx = await browser.newContext({ viewport: { width: ancho, height: alto } });
  await ctx.addInitScript((t) => localStorage.setItem("escatt_token", t), await token(correo, password));
  const page = await ctx.newPage();
  page.on("pageerror", (e) => {
    erroresPagina++;
    fail++;
    console.log("  FALLA pageerror", e.message);
  });
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    const texto = m.text();
    const loc = m.location()?.url ?? "";
    const es404Calendario =
      esperar404Calendario &&
      texto.includes("status of 404") &&
      loc.includes("/api/calendario");
    if (!es404Calendario) {
      erroresConsolaJs++;
      fail++;
      console.log("  FALLA console.error:", texto, loc);
    }
  });
  return { ctx, page };
}

const sinDesborde = (p) => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

console.log("0. Pruebas unitarias de etapaRelevante y urgencia de cierre");
{
  const reg = etapaRelevante({ rol: "alumno", protocolo: null });
  check(reg?.etapa === "registro" && reg?.texto === "Registro de protocolos", "alumno sin protocolo -> registro");

  const aReg = etapaRelevante({ rol: "alumno", protocolo: { estado: "registrado", ronda: 1 } });
  const aEv1 = etapaRelevante({ rol: "alumno", protocolo: { estado: "en_evaluacion", ronda: 1 } });
  check(
    aReg?.etapa === "evaluacion_1" && aEv1?.etapa === "evaluacion_1" && aEv1?.texto === "Primera evaluación",
    "alumno registrado o en_evaluacion ronda 1 -> evaluacion_1",
  );

  const aReenv = etapaRelevante({ rol: "alumno", protocolo: { estado: "no_aprobado", ronda: 1 } });
  check(
    aReenv?.etapa === "registro_reestructurados" && aReenv?.texto === "Fecha límite para reenviar tu protocolo",
    "alumno no_aprobado ronda 1 -> registro_reestructurados",
  );

  const aEv2 = etapaRelevante({ rol: "alumno", protocolo: { estado: "en_evaluacion", ronda: 2 } });
  check(aEv2?.etapa === "evaluacion_2" && aEv2?.texto === "Segunda evaluación", "alumno en_evaluacion ronda 2 -> evaluacion_2");

  check(
    etapaRelevante({ rol: "alumno", protocolo: { estado: "aprobado", ronda: 1 } }) === null &&
      etapaRelevante({ rol: "alumno", protocolo: { estado: "baja", ronda: 2 } }) === null &&
      etapaRelevante({ rol: "alumno", protocolo: { estado: "no_aprobado", ronda: 2 } }) === null,
    "alumno aprobado, baja o no_aprobado ronda 2 -> null",
  );

  const s1 = etapaRelevante({ rol: "sinodal", protocolo: { estado: "en_evaluacion", ronda: 1, mi_evaluacion: null } });
  const s2 = etapaRelevante({ rol: "sinodal", protocolo: { estado: "en_evaluacion", ronda: 2, mi_evaluacion: null } });
  check(
    s1?.etapa === "evaluacion_1" &&
      s1?.texto === "Entrega tu evaluación" &&
      s2?.etapa === "evaluacion_2" &&
      s2?.texto === "Entrega tu evaluación",
    "sinodal pendiente ronda 1 y ronda 2 -> evaluacion_1 / evaluacion_2",
  );
  check(
    etapaRelevante({ rol: "sinodal", protocolo: { estado: "en_evaluacion", ronda: 1, mi_evaluacion: { dictamen: "aprobado" } } }) === null &&
      etapaRelevante({ rol: "sinodal", protocolo: { estado: "aprobado", ronda: 1, mi_evaluacion: null } }) === null,
    "sinodal ya evaluado o no en_evaluacion -> null",
  );

  const pres = etapaRelevante({ rol: "presidente", protocolo: { estado: "registrado", sinodales: [] } });
  check(
    pres?.etapa === "asignacion_sinodales" &&
      pres?.texto === "Asigna sinodales" &&
      etapaRelevante({ rol: "presidente", protocolo: { estado: "registrado", sinodales: [{ id: 1 }] } }) === null &&
      etapaRelevante({ rol: "presidente", protocolo: { estado: "en_evaluacion", sinodales: [] } }) === null,
    "presidente solo en registrado sin sinodales -> asignacion_sinodales",
  );

  const dir = etapaRelevante({ rol: "director", protocolo: { estado: "no_aprobado", ronda: 1 } });
  check(
    dir?.etapa === "registro_reestructurados" &&
      dir?.texto === "El alumno debe reenviar" &&
      etapaRelevante({ rol: "director", protocolo: { estado: "registrado", ronda: 1 } }) === null &&
      etapaRelevante({ rol: "director", protocolo: { estado: "no_aprobado", ronda: 2 } }) === null &&
      etapaRelevante({ rol: "director", protocolo: { estado: "baja", ronda: 2 } }) === null,
    "director solo en no_aprobado ronda 1 -> registro_reestructurados",
  );

  const catt = etapaRelevante({ rol: "catt_ejecutivo", protocolo: null });
  check(
    catt?.etapa === "asignacion_sinodales" &&
      catt?.texto === "Asignación de sinodales" &&
      etapaRelevante({ rol: "otro", protocolo: null }) === null,
    "catt_ejecutivo -> asignacion_sinodales y rol desconocido -> null",
  );

  const baseHoy = "2026-12-09";
  check(
    diasParaCierre("2026-12-09", baseHoy) === 0 &&
      textoUrgenciaCierre(0) === "vence hoy" &&
      diasParaCierre("2026-12-10", baseHoy) === 1 &&
      textoUrgenciaCierre(1) === "vence mañana" &&
      diasParaCierre("2026-12-11", baseHoy) === 2 &&
      textoUrgenciaCierre(2) === "vence en 2 días" &&
      diasParaCierre("2026-12-12", baseHoy) === null,
    "diasParaCierre y textoUrgenciaCierre calculan vence hoy, mañana y en 2 días sin new Date()",
  );

  const dCurso = describirFechaLimite("Entrega tu evaluación", { inicio: "2026-12-01", fin: "2026-12-10" }, baseHoy);
  const dProx = describirFechaLimite("Registro de protocolos", { inicio: "2026-12-15", fin: "2026-12-20" }, baseHoy);
  const dCerr = describirFechaLimite("Primera evaluación", { inicio: "2026-11-01", fin: "2026-11-10" }, baseHoy);
  check(
    dCurso?.mensaje === "Entrega tu evaluación: hasta el 10 dic (vence mañana)" &&
      dProx?.mensaje === "Registro de protocolos: inicia el 15 dic" &&
      dCerr?.mensaje === "Primera evaluación: la ventana cerró el 10 nov" &&
      !dCerr.mensaje.toLowerCase().includes("vencido") &&
      !dCerr.mensaje.toLowerCase().includes("bloqueado"),
    "describirFechaLimite genera los textos exactos para en_curso, proxima y cerrada",
  );
}

const hoy = hoyCatt();
const PERIODO = "2026-2";
const idsProtocolosExtra = [];
const browser = await chromium.launch();

function insertarCalendario({
  registro = [-2, 5, "Sube tu visto bueno antes de las 23:59 h."],
  asignacion = [-1, 1, null],
  evaluacion1 = [-1, 4, null],
  reestructurados = [-1, 2, "Revisa las observaciones de tus sinodales."],
  evaluacion2 = [-1, 0, null],
} = {}) {
  sql(`DELETE FROM calendario_actividades WHERE periodo='${PERIODO}'; DELETE FROM calendario_periodo WHERE periodo='${PERIODO}';`);
  sql(`INSERT INTO calendario_periodo (periodo, publicado_en, publicado_por) VALUES ('${PERIODO}', now(), NULL)`);
  const filas = [
    ["propuestas", -20, -15, null],
    ["platica", -14, -14, null],
    ["registro", ...registro],
    ["asignacion_sinodales", ...asignacion],
    ["evaluacion_1", ...evaluacion1],
    ["dictamenes_1", 10, 11, null],
    ["registro_reestructurados", ...reestructurados],
    ["evaluacion_2", ...evaluacion2],
    ["dictamenes_2", 25, 27, null],
  ];
  for (const [etapa, dIni, dFin, nota] of filas) {
    const notaSql = nota ? `'${nota.replace(/'/g, "''")}'` : "NULL";
    sql(
      `INSERT INTO calendario_actividades (periodo, etapa, inicio, fin, nota) VALUES ('${PERIODO}', '${etapa}', '${sumarDiasFecha(hoy, dIni)}', '${sumarDiasFecha(hoy, dFin)}', ${notaSql})`,
    );
  }
}

try {
  insertarCalendario();

  console.log("A. Alumno para reenviar (a) y sin protocolo (b)");
  {
    const { ctx, page } = await abrir(browser, "sebastian.dominguez@alumno.ipn.mx", "AlumnoDemo1");
    await page.goto(`${BASE}/panel/protocolo`);
    const esperado = `Fecha límite para reenviar tu protocolo: hasta el ${formatearDiaCorto(sumarDiasFecha(hoy, 2))} (vence en 2 días)`;
    await page.getByText(esperado).first().waitFor();
    check(
      (await page.getByText(esperado).count()) === 2 &&
        (await page.getByText("Revisa las observaciones de tus sinodales.").count()) >= 1,
      "(a) alumno para reenviar ve la fecha límite junto a Qué sigue y arriba del formulario de reenvío",
    );
    await page.screenshot({ path: `${DIR}/shots/fl-alumno-reenvio-1280.png`, fullPage: true });
    await ctx.close();
  }
  {
    const { ctx, page } = await abrir(browser, "sebastian.dominguez@alumno.ipn.mx", "AlumnoDemo1", 390, 844);
    await page.goto(`${BASE}/panel/protocolo`);
    await page.getByText(/Fecha límite para reenviar tu protocolo:/).first().waitFor();
    check(await sinDesborde(page), "(j) alumno para reenviar sin desborde horizontal a 390 px");
    await page.screenshot({ path: `${DIR}/shots/fl-alumno-reenvio-390.png`, fullPage: true });
    await ctx.close();
  }
  {
    const { ctx, page } = await abrir(browser, "jonathan.salazar@alumno.ipn.mx", "AlumnoDemo1");
    await page.goto(`${BASE}/panel/protocolo`);
    const esperado = `Registro de protocolos: hasta el ${formatearDiaCorto(sumarDiasFecha(hoy, 5))}`;
    await page.getByText(esperado).waitFor();
    check(true, "(b) alumno sin protocolo ve la ventana de registro encima del formulario");
    await ctx.close();
  }

  console.log("B. Sinodal (c), Presidente (d), Director (e) y Por turnar (f)");
  {
    const { ctx, page } = await abrir(browser, "arturo.delgado@ipn.mx", "DocenteDemo1");
    await page.goto(`${BASE}/panel/protocolo?tab=evaluar`);
    const esperado = `Entrega tu evaluación: hasta el ${formatearDiaCorto(hoy)} (vence hoy)`;
    await page.getByText(esperado).waitFor();
    const tarjetaPendiente = page.locator("li").filter({ hasText: "Recomendador de rutas de transporte público" });
    const tarjetaEvaluada = page.locator("li").filter({ hasText: "Análisis de series de tiempo para consumo energético" });
    check(
      (await tarjetaPendiente.getByText(esperado).count()) === 1 &&
        (await tarjetaEvaluada.getByText(/Entrega tu evaluación/).count()) === 0,
      "(c) sinodal ve la fecha en su tarjeta pendiente y no en las ya evaluadas",
    );
    await page.screenshot({ path: `${DIR}/shots/fl-sinodal-1280.png`, fullPage: true });
    await ctx.close();
  }
  {
    const { ctx, page } = await abrir(browser, "arturo.delgado@ipn.mx", "DocenteDemo1", 390, 844);
    await page.goto(`${BASE}/panel/protocolo?tab=evaluar`);
    await page.getByText(/Entrega tu evaluación:/).waitFor();
    check(await sinDesborde(page), "(j) sinodal sin desborde horizontal a 390 px");
    await page.screenshot({ path: `${DIR}/shots/fl-sinodal-390.png`, fullPage: true });
    await ctx.close();
  }

  {
    const { ctx, page } = await abrir(browser, "mriverad@ipn.mx", "DocenteDemo1");
    await page.goto(`${BASE}/panel/protocolo?tab=academia`);
    const esperado = `Asigna sinodales: hasta el ${formatearDiaCorto(sumarDiasFecha(hoy, 1))} (vence mañana)`;
    await page.getByText(esperado).waitFor();
    const tarjetaSinSinodales = page.locator("li").filter({ hasText: "Aplicación móvil para la gestión de laboratorios" });
    const tarjetaCerrada = page.locator("li").filter({ hasText: "Asistente conversacional para trámites escolares" });
    check(
      (await tarjetaSinSinodales.getByText(esperado).count()) === 1 &&
        (await tarjetaCerrada.getByText(/Asigna sinodales/).count()) === 0,
      "(d) presidente ve 'Asigna sinodales' en tarjetas sin sinodales y no en cerradas",
    );
    await page.screenshot({ path: `${DIR}/shots/fl-presidente-1280.png`, fullPage: true });
    await ctx.close();
  }
  {
    const { ctx, page } = await abrir(browser, "mriverad@ipn.mx", "DocenteDemo1", 390, 844);
    await page.goto(`${BASE}/panel/protocolo?tab=academia`);
    await page.getByText(/Asigna sinodales:/).waitFor();
    check(await sinDesborde(page), "(j) presidente sin desborde horizontal a 390 px");
    await page.screenshot({ path: `${DIR}/shots/fl-presidente-390.png`, fullPage: true });
    await ctx.close();
  }

  {
    const { ctx, page } = await abrir(browser, "francisco.cabanas@ipn.mx", "DocenteDemo1");
    await page.goto(`${BASE}/panel/protocolo?tab=dirijo`);
    const esperado = `El alumno debe reenviar: hasta el ${formatearDiaCorto(sumarDiasFecha(hoy, 2))} (vence en 2 días)`;
    await page.getByText(esperado).waitFor();
    const tarjetaNoAprobado = page.locator("li").filter({ hasText: "Sistema distribuido de monitoreo de sensores" });
    const tarjetaRegistrado = page.locator("li").filter({ hasText: "Aplicación móvil para la gestión de laboratorios" });
    const tarjetaRonda2 = page.locator("li").filter({ hasText: "Recomendador de rutas de transporte público" });
    check(
      (await tarjetaNoAprobado.getByText(esperado).count()) === 1 &&
        (await tarjetaRegistrado.getByText(/El alumno debe reenviar/).count()) === 0 &&
        (await tarjetaRonda2.getByText(/El alumno debe reenviar/).count()) === 0,
      "(e) director ve la fecha de reenvío solo en protocolos no aprobados de ronda 1",
    );
    await page.screenshot({ path: `${DIR}/shots/fl-director-1280.png`, fullPage: true });
    await ctx.close();
  }
  {
    const { ctx, page } = await abrir(browser, "francisco.cabanas@ipn.mx", "DocenteDemo1", 390, 844);
    await page.goto(`${BASE}/panel/protocolo?tab=dirijo`);
    await page.getByText(/El alumno debe reenviar:/).waitFor();
    check(await sinDesborde(page), "(j) director sin desborde horizontal a 390 px");
    await page.screenshot({ path: `${DIR}/shots/fl-director-390.png`, fullPage: true });
    await ctx.close();
  }

  {
    const { ctx, page } = await abrir(browser, "karla.islas@ipn.mx", "PersonalDemo1");
    await page.goto(`${BASE}/panel/protocolo?tab=turnar`);
    const esperado = `Asignación de sinodales: hasta el ${formatearDiaCorto(sumarDiasFecha(hoy, 1))} (vence mañana)`;
    await page.getByText(esperado).waitFor();
    check(
      (await page.getByText(/Asignación de sinodales:/).count()) === 1,
      "(f) el ejecutivo ve un solo aviso arriba de la lista en Por turnar",
    );
    await page.screenshot({ path: `${DIR}/shots/fl-turnar-1280.png`, fullPage: true });
    await ctx.close();
  }
  {
    const { ctx, page } = await abrir(browser, "karla.islas@ipn.mx", "PersonalDemo1", 390, 844);
    await page.goto(`${BASE}/panel/protocolo?tab=turnar`);
    await page.getByText(/Asignación de sinodales:/).waitFor();
    check(await sinDesborde(page), "(j) Por turnar sin desborde horizontal a 390 px");
    await page.screenshot({ path: `${DIR}/shots/fl-turnar-390.png`, fullPage: true });
    await ctx.close();
  }

  console.log("C. Estados próxima y cerrada (g)");
  // Próxima
  sql(
    `UPDATE calendario_actividades SET inicio='${sumarDiasFecha(hoy, 6)}', fin='${sumarDiasFecha(hoy, 12)}' WHERE periodo='${PERIODO}' AND etapa='registro_reestructurados'`,
  );
  {
    const { ctx, page } = await abrir(browser, "sebastian.dominguez@alumno.ipn.mx", "AlumnoDemo1");
    await page.goto(`${BASE}/panel/protocolo`);
    const esperado = `Fecha límite para reenviar tu protocolo: inicia el ${formatearDiaCorto(sumarDiasFecha(hoy, 6))}`;
    await page.getByText(esperado).first().waitFor();
    check(true, "(g) etapa próxima muestra 'inicia el <fecha>'");
    await ctx.close();
  }
  // Cerrada
  sql(
    `UPDATE calendario_actividades SET inicio='${sumarDiasFecha(hoy, -10)}', fin='${sumarDiasFecha(hoy, -3)}' WHERE periodo='${PERIODO}' AND etapa='registro_reestructurados'`,
  );
  {
    const { ctx, page } = await abrir(browser, "sebastian.dominguez@alumno.ipn.mx", "AlumnoDemo1");
    await page.goto(`${BASE}/panel/protocolo`);
    const esperado = `Fecha límite para reenviar tu protocolo: la ventana cerró el ${formatearDiaCorto(sumarDiasFecha(hoy, -3))}`;
    await page.getByText(esperado).first().waitFor();
    check(true, "(g) etapa cerrada muestra 'la ventana cerró el <fecha>'");
    await ctx.close();
  }

  console.log("D. Caché compartida con 5+ tarjetas del mismo periodo (i)");
  // Crea 5 protocolos adicionales en_evaluacion (ronda 1, 2026-2) asignados a patricia.guzman@ipn.mx
  const patriciaId = sql("SELECT id FROM usuarios WHERE correo='patricia.guzman@ipn.mx'");
  const alumnoId = sql("SELECT id FROM usuarios WHERE correo='jonathan.salazar@alumno.ipn.mx'");
  const academiaId = sql("SELECT academia_id FROM docentes WHERE usuario_id=" + patriciaId);
  for (let i = 1; i <= 5; i++) {
    const pid = sql(
      `BEGIN;
       WITH nuevo AS (
         INSERT INTO protocolos (alumno_id, titulo, resumen, periodo, estado, ronda, academia_id)
         VALUES (${alumnoId}, 'Protocolo prueba caché ${i}', 'Resumen de prueba', '${PERIODO}', 'en_evaluacion', 1, ${academiaId})
         RETURNING id
       ), ins_int AS (
         INSERT INTO protocolo_integrantes (protocolo_id, alumno_id)
         SELECT id, ${alumnoId} FROM nuevo
       )
       SELECT id FROM nuevo;
       COMMIT;`,
    )
      .split("\n")
      .find((line) => /^\d+$/.test(line.trim()));
    idsProtocolosExtra.push(pid);
    sql(`INSERT INTO protocolo_sinodales (protocolo_id, docente_id) VALUES (${pid}, ${patriciaId})`);
  }
  {
    const { ctx, page } = await abrir(browser, "patricia.guzman@ipn.mx", "DocenteDemo1");
    let peticionesCalendario = 0;
    page.on("request", (req) => {
      if (req.url().includes("/api/calendario")) peticionesCalendario++;
    });
    await page.goto(`${BASE}/panel/protocolo?tab=evaluar`);
    await page.getByText("Protocolo prueba caché 5").waitFor();
    await page.getByText(/Entrega tu evaluación: hasta el/).first().waitFor();
    const fechasVisibles = await page.getByText(/Entrega tu evaluación: hasta el/).count();
    check(
      fechasVisibles >= 6 && peticionesCalendario === 1,
      `(i) con ${fechasVisibles} tarjetas del mismo periodo solo se hace 1 petición a /api/calendario (hechas: ${peticionesCalendario})`,
    );
    await ctx.close();
  }

  console.log("E. Sin calendario publicado (h)");
  sql(`DELETE FROM calendario_actividades WHERE periodo='${PERIODO}'; DELETE FROM calendario_periodo WHERE periodo='${PERIODO}';`);
  {
    const { ctx, page } = await abrir(browser, "sebastian.dominguez@alumno.ipn.mx", "AlumnoDemo1", 1280, 800, {
      esperar404Calendario: true,
    });
    await page.goto(`${BASE}/panel/protocolo`);
    await page.getByRole("heading", { name: "Mi protocolo" }).waitFor();
    await page.waitForTimeout(500);
    check(
      (await page.getByText(/Fecha límite para reenviar|la ventana cerró|inicia el/i).count()) === 0 &&
        (await page.getByRole("alert").count()) === 0,
      "(h) sin calendario publicado: sin fecha, sin error en pantalla y sin errores de JS",
    );
    await ctx.close();
  }

  check(
    erroresPagina === 0 && erroresConsolaJs === 0,
    "(k) sin errores de consola de JS ni pageerror durante toda la corrida",
  );
} finally {
  if (idsProtocolosExtra.length > 0) {
    sql(
      `BEGIN;
       DELETE FROM protocolo_sinodales WHERE protocolo_id IN (${idsProtocolosExtra.join(",")});
       DELETE FROM protocolo_integrantes WHERE protocolo_id IN (${idsProtocolosExtra.join(",")});
       DELETE FROM protocolos WHERE id IN (${idsProtocolosExtra.join(",")});
       COMMIT;`,
    );
  }
  sql(`DELETE FROM calendario_actividades WHERE periodo='${PERIODO}'; DELETE FROM calendario_periodo WHERE periodo='${PERIODO}';`);
  await browser.close();
}

console.log(`\n${ok} correctas, ${fail} fallas`);
console.log(`Capturas guardadas en: ${DIR}/shots`);
process.exit(fail ? 1 : 0);
