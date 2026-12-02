import assert from "node:assert/strict";
import pg from "pg";
import { hoyCatt } from "../src/lib/calendario.js";

// Define PGDATABASE con el nombre de una base recién recreada y sembrada
// (ver docs/pruebas.md). El nombre debe contener "pruebas".
// Normal: levanta la API con PORT=3100 y el modo estricto apagado.
// Estricto: reinicia la API con CALENDARIO_ESTRICTO=true y ejecuta esta suite con
// CALENDARIO_ESTRICTO=true también en su entorno para exigir que se pruebe el 409.
const database = process.env.PGDATABASE;
assert.ok(database && /pruebas/.test(database), 'Define PGDATABASE con el nombre de una base que contenga "pruebas".');
const base = process.env.API_URL || "http://localhost:3100/api";
const expectStrict = process.env.CALENDARIO_ESTRICTO === "true";
const pool = new pg.Pool({ database });
let checks = 0;

function equal(actual, expected, message) {
  assert.deepEqual(actual, expected, message);
  checks += 1;
}

async function request(path, { token, body, method = "GET" } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body && !(body instanceof FormData)) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(body);
  }
  const response = await fetch(`${base}${path}`, { method, headers, body });
  return { status: response.status, data: await response.json() };
}

async function login(correo, password) {
  const { status, data } = await request("/auth/login", { method: "POST", body: { correo, password } });
  assert.equal(status, 200, `No se pudo iniciar sesión: ${correo}`);
  return data.token;
}

try {
  const { rows: [protocol] } = await pool.query(
    "SELECT id, periodo, ronda, estado, resumen FROM protocolos WHERE titulo = $1",
    ["Sistema distribuido de monitoreo de sensores"],
  );
  assert.equal(protocol?.ronda, 1, "La suite requiere una base recién sembrada");
  const student = await login("sebastian.dominguez@alumno.ipn.mx", "AlumnoDemo1");
  const staff = await login("karla.islas@ipn.mx", "PersonalDemo1");
  const listing = await request("/protocolos", { token: staff });
  equal(listing.status, 200, "La CATT puede consultar el listado");
  const directors = listing.data.find(({ id }) => id === protocol.id)?.directores;
  const { rows: academies } = await pool.query(
    `SELECT d.docente_id AS director_id, ac.id, ac.nombre
       FROM protocolo_directores d
       JOIN docentes dd ON dd.usuario_id = d.docente_id
       JOIN academias ac ON ac.id = dd.academia_id
      WHERE d.protocolo_id = $1 ORDER BY d.docente_id`,
    [protocol.id],
  );
  assert.ok(academies.length, "El protocolo de prueba debe tener director interno");
  equal(
    directors.filter(({ externo }) => !externo).sort((a, b) => a.id - b.id)
      .map(({ id, academia }) => ({ director_id: id, ...academia })),
    academies,
    "Cada director interno trae solo id y nombre de su academia",
  );
  equal((await request("/protocolos", { token: student })).status, 403, "El listado sigue restringido");

  await pool.query(
    `INSERT INTO calendario_periodo (periodo, publicado_en) VALUES ($1, now())
       ON CONFLICT (periodo) DO UPDATE SET publicado_en = now()`,
    [protocol.periodo],
  );
  const today = hoyCatt();
  await pool.query(
    `INSERT INTO calendario_actividades (periodo, etapa, inicio, fin)
     VALUES ($1, 'registro_reestructurados', $2::date - 2, $2::date - 1)
     ON CONFLICT (periodo, etapa) DO UPDATE SET inicio = EXCLUDED.inicio, fin = EXCLUDED.fin`,
    [protocol.periodo, today],
  );

  const resend = () => {
    const body = new FormData();
    body.set("resumen", "Resumen corregido para verificar la ventana del calendario.");
    return request(`/protocolos/${protocol.id}/reenvio`, { method: "POST", token: student, body });
  };
  const closed = await resend();
  if (!expectStrict && closed.status === 200) {
    equal(closed.data.ronda, 2, "En modo normal, la etapa cerrada permite reenviar");
    console.log("Se omite la sección estricta: la API aceptó el reenvío fuera de la ventana.");
  } else {
    equal(closed.status, 409, "La API en modo estricto rechaza el reenvío fuera de la ventana");
    equal(
      closed.data.error,
      `La etapa registro_reestructurados del periodo ${protocol.periodo} está fuera de su ventana en el calendario de la CATT`,
      "El error identifica la etapa y el periodo",
    );
    const { rows: [unchanged] } = await pool.query(
      "SELECT id, periodo, ronda, estado, resumen FROM protocolos WHERE id = $1",
      [protocol.id],
    );
    equal(unchanged, protocol, "El intento fuera de la ventana conserva el protocolo");
    await pool.query(
      `UPDATE calendario_actividades SET inicio = $2, fin = $2
        WHERE periodo = $1 AND etapa = 'registro_reestructurados'`,
      [protocol.periodo, today],
    );
    const open = await resend();
    equal(open.status, 200, "El reenvío funciona dentro de la ventana");
    equal(open.data.ronda, 2, "El protocolo pasa a la segunda ronda");
  }
  console.log(`${checks} verificaciones correctas, 0 fallas`);
} finally {
  await pool.end();
}
