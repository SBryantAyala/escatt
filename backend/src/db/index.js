import pg from "pg";
import "dotenv/config";

import { CLAVES_COLOR_ACADEMIA, ICONOS_ACADEMIA } from "../lib/academias.js";
import { ROLES } from "../lib/roles.js";

const { Pool } = pg;

export const pool = new Pool({
  host: process.env.PGHOST || "localhost",
  port: Number(process.env.PGPORT) || 5432,
  user: process.env.PGUSER || "escatt",
  password: process.env.PGPASSWORD || "escatt_dev",
  database: process.env.PGDATABASE || "escatt",
});

// Ejecuta una consulta con parámetros nombrados (@nombre) en vez de los
// posicionales ($1, $2...) que usa `pg` de por sí. Acepta un `client` opcional
// para usarse dentro de una transacción.
export async function queryNamed(sql, params = {}, client = pool) {
  const values = [];
  const text = sql.replace(/@(\w+)/g, (_coincide, nombre) => {
    if (!(nombre in params)) {
      throw new Error(`Falta el parámetro "${nombre}" para la consulta`);
    }
    values.push(params[nombre] ?? null);
    return `$${values.length}`;
  });
  return client.query(text, values);
}

// Ejecuta `fn(client)` dentro de BEGIN/COMMIT; si algo falla hace ROLLBACK.
export async function enTransaccion(fn) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const resultado = await fn(client);
    await client.query("COMMIT");
    return resultado;
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

// ---------------------------------------------------------------------------
// Esquema (Sprint 3): usuarios con tablas de perfil + roles múltiples.
// Ver el diagrama ER y el diccionario de datos del Módulo de Usuarios.
//
//   usuarios       datos comunes de cualquier persona
//   alumnos        perfil de alumno (1:0..1 con usuarios)
//   empleados      número de empleado (1:0..1 con usuarios)
//   docentes       perfil de docente (1:0..1 con empleados)
//   personal_catt  perfil de personal CATT (1:0..1 con empleados)
//   roles          catálogo de roles globales
//   usuario_roles  roles de cada usuario (N:M)
//   academias      catálogo de academias
//   elegibilidad   requisitos para TT por alumno y periodo
//   protocolos            protocolos de TT (Módulo 2)
//   protocolo_directores  1 o 2 directores por protocolo
//   protocolo_integrantes alumnos del equipo de cada protocolo (incluye al responsable)
//   protocolo_sinodales   3 sinodales por protocolo + su evaluación
//   solicitudes_cambio_titulo     el alumno pide cambiar el título de su protocolo
//   protocolo_evaluaciones_historial  evaluaciones archivadas al reiniciar la evaluación
//   protocolo_versiones   título/resumen/archivo de cada ronda de evaluación (HU-23)
//   sesiones_catt         sesiones de la CATT; sesion_asistentes y acuerdos_catt cuelgan de ella
//   bitacora       historial de acciones sensibles
//   credenciales   contraseña (scrypt) de cada usuario
//   sesiones       tokens Bearer activos
// ---------------------------------------------------------------------------

const SQL_USUARIOS = `
  CREATE TABLE IF NOT EXISTS usuarios (
    id                    SERIAL      PRIMARY KEY,
    nombre                TEXT        NOT NULL,
    apellido_paterno      TEXT        NOT NULL DEFAULT '',
    apellido_materno      TEXT        NOT NULL DEFAULT '',
    correo                TEXT        NOT NULL UNIQUE,
    telefono              TEXT,
    estado                TEXT        NOT NULL DEFAULT 'activa'
                          CHECK (estado IN ('pendiente_verificacion', 'activa', 'revocada')),
    debe_cambiar_password BOOLEAN     NOT NULL DEFAULT FALSE,
    creado_por            INTEGER     REFERENCES usuarios(id) ON DELETE SET NULL,
    creado_en             TIMESTAMPTZ NOT NULL DEFAULT now()
  );
`;

const SQL_RESTO = `
  CREATE TABLE IF NOT EXISTS credenciales (
    usuario_id     INTEGER     PRIMARY KEY REFERENCES usuarios(id) ON DELETE CASCADE,
    password_hash  TEXT        NOT NULL,
    password_salt  TEXT        NOT NULL,
    creado_en      TIMESTAMPTZ NOT NULL DEFAULT now()
  );

  CREATE TABLE IF NOT EXISTS sesiones (
    token      TEXT        PRIMARY KEY,
    usuario_id INTEGER     NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
    creado_en  TIMESTAMPTZ NOT NULL DEFAULT now(),
    expira_en  TIMESTAMPTZ NOT NULL
  );

  CREATE TABLE IF NOT EXISTS roles (
    id     SERIAL PRIMARY KEY,
    clave  TEXT   NOT NULL UNIQUE,
    nombre TEXT   NOT NULL
  );

  CREATE TABLE IF NOT EXISTS academias (
    id           SERIAL  PRIMARY KEY,
    nombre       TEXT    NOT NULL UNIQUE,
    departamento TEXT,
    activa       BOOLEAN NOT NULL DEFAULT TRUE
  );

  CREATE TABLE IF NOT EXISTS alumnos (
    usuario_id    INTEGER PRIMARY KEY REFERENCES usuarios(id) ON DELETE CASCADE,
    boleta        TEXT    NOT NULL UNIQUE,
    carrera       TEXT    NOT NULL CHECK (carrera IN ('ISC', 'IIA', 'LCD')),
    plan_estudios TEXT    NOT NULL
  );

  CREATE TABLE IF NOT EXISTS empleados (
    usuario_id      INTEGER PRIMARY KEY REFERENCES usuarios(id) ON DELETE CASCADE,
    numero_empleado TEXT    NOT NULL UNIQUE
  );

  CREATE TABLE IF NOT EXISTS docentes (
    usuario_id         INTEGER PRIMARY KEY REFERENCES empleados(usuario_id) ON DELETE CASCADE,
    academia_id        INTEGER NOT NULL REFERENCES academias(id),
    cedula_profesional TEXT,
    extension          TEXT
  );

  CREATE TABLE IF NOT EXISTS personal_catt (
    usuario_id INTEGER PRIMARY KEY REFERENCES empleados(usuario_id) ON DELETE CASCADE,
    cargo      TEXT
  );

  CREATE TABLE IF NOT EXISTS usuario_roles (
    usuario_id   INTEGER     NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
    rol_id       INTEGER     NOT NULL REFERENCES roles(id),
    asignado_por INTEGER     REFERENCES usuarios(id) ON DELETE SET NULL,
    asignado_en  TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (usuario_id, rol_id)
  );

  CREATE TABLE IF NOT EXISTS elegibilidad (
    id            SERIAL      PRIMARY KEY,
    alumno_id     INTEGER     NOT NULL REFERENCES alumnos(usuario_id) ON DELETE CASCADE,
    periodo       TEXT        NOT NULL,
    estado        TEXT        NOT NULL DEFAULT 'pendiente'
                  CHECK (estado IN ('pendiente', 'elegible', 'no_elegible')),
    motivo        TEXT,
    evidencia_url TEXT,
    validado_por  INTEGER     REFERENCES usuarios(id) ON DELETE SET NULL,
    validado_en   TIMESTAMPTZ,
    creado_en     TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (alumno_id, periodo)
  );

  -- Módulo 2: protocolos de TT.
  --   registrado    -> lo registró el alumno (HU-18); falta Academia/sinodales
  --   en_evaluacion -> ya tiene Academia (HU-19) y sus 3 sinodales (HU-20)
  --   aprobado / no_aprobado -> dictamen (HU-22)
  --   baja          -> segundo "no aprobado" tras corregir y reenviar (HU-23); terminal
  -- ronda: 1 al registrarse, 2 tras el reenvío (HU-23) o un cambio de título
  -- aprobado sobre uno no aprobado. Solo hay una segunda oportunidad.
  -- Las columnas que no están en el CREATE original (resumen, periodo,
  -- academia…) también se agregan con ALTER en migrarProtocolos(), para las
  -- bases que ya tenían la tabla provisional de HU-25.
  CREATE TABLE IF NOT EXISTS protocolos (
    id                   SERIAL      PRIMARY KEY,
    alumno_id            INTEGER     NOT NULL REFERENCES alumnos(usuario_id),
    titulo               TEXT        NOT NULL,
    resumen              TEXT        NOT NULL DEFAULT '',
    periodo              TEXT,
    visto_bueno_archivo  TEXT,
    academia_id          INTEGER     REFERENCES academias(id),
    academia_asignada_por INTEGER    REFERENCES usuarios(id) ON DELETE SET NULL,
    academia_asignada_en TIMESTAMPTZ,
    estado               TEXT        NOT NULL DEFAULT 'registrado'
                         CHECK (estado IN ('registrado', 'en_evaluacion', 'aprobado', 'no_aprobado', 'baja')),
    creado_en            TIMESTAMPTZ NOT NULL DEFAULT now()
  );

  -- Uno o dos directores por protocolo (el límite lo valida el registro, HU-18).
  CREATE TABLE IF NOT EXISTS protocolo_directores (
    protocolo_id INTEGER NOT NULL REFERENCES protocolos(id) ON DELETE CASCADE,
    docente_id   INTEGER NOT NULL REFERENCES docentes(usuario_id),
    PRIMARY KEY (protocolo_id, docente_id)
  );

  -- La llave primaria empieza por protocolo_id; HU-25 busca por docente.
  CREATE INDEX IF NOT EXISTS protocolo_directores_docente_idx
    ON protocolo_directores (docente_id);

  -- Exactamente 3 sinodales por protocolo (lo valida HU-20 al asignar).
  -- dictamen/observaciones/evaluado_en son la evaluación de cada sinodal
  -- (HU-21); el dictamen final del protocolo se calcula a partir de estas
  -- tres filas (HU-22). NULL en dictamen = todavía no evalúa.
  CREATE TABLE IF NOT EXISTS protocolo_sinodales (
    protocolo_id  INTEGER     NOT NULL REFERENCES protocolos(id) ON DELETE CASCADE,
    docente_id    INTEGER     NOT NULL REFERENCES docentes(usuario_id),
    asignado_por  INTEGER     REFERENCES usuarios(id) ON DELETE SET NULL,
    asignado_en   TIMESTAMPTZ NOT NULL DEFAULT now(),
    dictamen      TEXT        CHECK (dictamen IN ('aprobado', 'no_aprobado')),
    observaciones TEXT,
    evaluado_en   TIMESTAMPTZ,
    PRIMARY KEY (protocolo_id, docente_id)
  );

  CREATE INDEX IF NOT EXISTS protocolo_sinodales_docente_idx
    ON protocolo_sinodales (docente_id);

  CREATE TABLE IF NOT EXISTS solicitudes_cambio_director (
    id                       SERIAL      PRIMARY KEY,
    protocolo_id             INTEGER     NOT NULL REFERENCES protocolos(id) ON DELETE CASCADE,
    solicitante_id           INTEGER     NOT NULL REFERENCES usuarios(id),
    director_saliente_id     INTEGER     NOT NULL REFERENCES docentes(usuario_id),
    director_propuesto_id    INTEGER     NOT NULL REFERENCES docentes(usuario_id),
    motivo                   TEXT        NOT NULL,
    constancia_archivo       TEXT        NOT NULL,
    estado                   TEXT        NOT NULL DEFAULT 'pendiente'
                             CHECK (estado IN ('pendiente', 'aprobada', 'rechazada')),
    resuelta_por             INTEGER     REFERENCES usuarios(id) ON DELETE SET NULL,
    resuelta_en              TIMESTAMPTZ,
    observaciones_resolucion TEXT,
    creado_en                TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (director_saliente_id <> director_propuesto_id)
  );

  CREATE UNIQUE INDEX IF NOT EXISTS solicitudes_cambio_director_pendiente_uq
    ON solicitudes_cambio_director (protocolo_id) WHERE estado = 'pendiente';

  CREATE INDEX IF NOT EXISTS solicitudes_cambio_director_estado_idx
    ON solicitudes_cambio_director (estado, creado_en);

  CREATE TABLE IF NOT EXISTS bitacora (
    id         SERIAL      PRIMARY KEY,
    usuario_id INTEGER     REFERENCES usuarios(id) ON DELETE SET NULL,
    accion     TEXT        NOT NULL,
    entidad    TEXT        NOT NULL,
    entidad_id INTEGER,
    detalle    JSONB,
    creado_en  TIMESTAMPTZ NOT NULL DEFAULT now()
  );
`;

// Catálogo oficial de academias de ESCOM (hoja "Jefes y Presidentes de
// Academia" de la CATT). Se siembra una sola vez; después el Secretario
// Ejecutivo lo administra desde el sistema. El departamento solo se conoce
// para las cinco academias que ya existían en el catálogo de ejemplo.
const ACADEMIAS_OFICIALES = [
  ["Academia de Ciencias Básicas", "Formación Básica"],
  ["Academia de Ciencias de la Computación", "Ciencias e Ingeniería de la Computación"],
  ["Academia de Fundamentos de Sistemas Electrónicos", null],
  ["Academia de Inteligencia Artificial", null],
  ["Academia de Ciencia de Datos", null],
  ["Academia de Ingeniería de Software", "Ingeniería en Sistemas Computacionales"],
  ["Academia de Sistemas Digitales", null],
  ["Academia de Sistemas Distribuidos", "Ingeniería en Sistemas Computacionales"],
  ["Academia de Proyectos Estratégicos y Toma de Decisiones", null],
  ["Academia de Ciencias Sociales", null],
  ["Academia de Trabajo Terminal", "Formación Integral e Institucional"],
];

const ACADEMIA_SIN_ASIGNAR = "Sin academia asignada";

async function columnaExiste(client, tabla, columna) {
  const { rows } = await client.query(
    `SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = $1 AND column_name = $2`,
    [tabla, columna],
  );
  return rows.length > 0;
}

async function sembrarCatalogos(client) {
  for (const { clave, nombre } of ROLES) {
    await client.query(
      `INSERT INTO roles (clave, nombre) VALUES ($1, $2)
       ON CONFLICT (clave) DO UPDATE SET nombre = EXCLUDED.nombre`,
      [clave, nombre],
    );
  }

  // Una sola vez por base: en una nueva siembra las 11; en una que ya tenía
  // el catálogo de ejemplo agrega las que faltan sin tocar las existentes.
  // La marca en la bitácora evita volver a crear una academia que el
  // Secretario Ejecutivo haya renombrado después.
  const { rows } = await client.query(
    "SELECT 1 FROM bitacora WHERE accion = 'migracion_catalogo_academias' LIMIT 1",
  );
  if (rows.length > 0) return;

  const agregadas = [];
  for (const [nombre, departamento] of ACADEMIAS_OFICIALES) {
    const { rowCount } = await client.query(
      `INSERT INTO academias (nombre, departamento) VALUES ($1, $2)
       ON CONFLICT (nombre) DO NOTHING`,
      [nombre, departamento],
    );
    if (rowCount > 0) agregadas.push(nombre);
  }
  await client.query(
    `INSERT INTO bitacora (usuario_id, accion, entidad, detalle)
     VALUES (NULL, 'migracion_catalogo_academias', 'academias', $1)`,
    [JSON.stringify({ agregadas })],
  );
}

// Migra una base con el esquema anterior (una sola tabla `usuarios` con
// columna `tipo`) al esquema de perfiles + roles, conservando los ids para
// que credenciales y sesiones sigan funcionando.
//   alumno   -> alumnos + rol alumno
//   sinodal  -> empleados + docentes + rol docente
//   personal -> empleados + personal_catt + rol catt_auxiliar
// (el administrador promueve a mano a catt_ejecutivo a quien corresponda).
async function migrarEsquemaAnterior(client) {
  console.log("[db] Esquema anterior detectado: migrando a perfiles + roles…");

  await client.query(`
    ALTER TABLE usuarios
      ADD COLUMN IF NOT EXISTS estado TEXT NOT NULL DEFAULT 'activa'
        CHECK (estado IN ('pendiente_verificacion', 'activa', 'revocada')),
      ADD COLUMN IF NOT EXISTS debe_cambiar_password BOOLEAN NOT NULL DEFAULT FALSE,
      ADD COLUMN IF NOT EXISTS creado_por INTEGER REFERENCES usuarios(id) ON DELETE SET NULL;
  `);

  if (await columnaExiste(client, "usuarios", "activo")) {
    await client.query(
      "UPDATE usuarios SET estado = CASE WHEN activo THEN 'activa' ELSE 'revocada' END",
    );
  }

  // Academia comodín (inactiva) para los sinodales migrados, que no tenían
  // academia. El Secretario Ejecutivo la corrige desde el Detalle.
  const { rows: acad } = await client.query(
    `INSERT INTO academias (nombre, departamento, activa) VALUES ($1, NULL, FALSE)
     ON CONFLICT (nombre) DO UPDATE SET nombre = EXCLUDED.nombre
     RETURNING id`,
    [ACADEMIA_SIN_ASIGNAR],
  );
  const academiaComodin = acad[0].id;

  // Alumnos. La carrera podía venir como clave o como nombre completo.
  await client.query(`
    INSERT INTO alumnos (usuario_id, boleta, carrera, plan_estudios)
    SELECT id,
           COALESCE(NULLIF(trim(boleta), ''), 'PENDIENTE-' || id),
           CASE
             WHEN carrera IN ('ISC', 'IIA', 'LCD') THEN carrera
             WHEN carrera ILIKE '%inteligencia%' THEN 'IIA'
             WHEN carrera ILIKE '%datos%' THEN 'LCD'
             ELSE 'ISC'
           END,
           '2020'
    FROM usuarios WHERE tipo = 'alumno'
    ON CONFLICT DO NOTHING;
  `);

  await client.query(`
    INSERT INTO empleados (usuario_id, numero_empleado)
    SELECT id, COALESCE(NULLIF(trim(numero_empleado), ''), 'PENDIENTE-' || id)
    FROM usuarios WHERE tipo IN ('sinodal', 'personal')
    ON CONFLICT DO NOTHING;
  `);

  await client.query(
    `INSERT INTO docentes (usuario_id, academia_id)
     SELECT id, $1 FROM usuarios WHERE tipo = 'sinodal'
     ON CONFLICT DO NOTHING`,
    [academiaComodin],
  );

  await client.query(`
    INSERT INTO personal_catt (usuario_id, cargo)
    SELECT id, NULLIF(trim(cargo), '') FROM usuarios WHERE tipo = 'personal'
    ON CONFLICT DO NOTHING;
  `);

  await client.query(`
    INSERT INTO usuario_roles (usuario_id, rol_id)
    SELECT u.id, r.id
    FROM usuarios u
    JOIN roles r ON r.clave = CASE u.tipo
      WHEN 'alumno' THEN 'alumno'
      WHEN 'sinodal' THEN 'docente'
      WHEN 'personal' THEN 'catt_auxiliar'
    END
    ON CONFLICT DO NOTHING;
  `);

  await client.query(`
    ALTER TABLE usuarios
      DROP COLUMN IF EXISTS tipo,
      DROP COLUMN IF EXISTS boleta,
      DROP COLUMN IF EXISTS carrera,
      DROP COLUMN IF EXISTS protocolo_tt,
      DROP COLUMN IF EXISTS numero_empleado,
      DROP COLUMN IF EXISTS especialidad,
      DROP COLUMN IF EXISTS cargo,
      DROP COLUMN IF EXISTS activo;
  `);

  await client.query(
    `INSERT INTO bitacora (usuario_id, accion, entidad, detalle)
     VALUES (NULL, 'migracion_esquema', 'usuarios', '{"de": "tipo", "a": "perfiles_y_roles"}')`,
  );

  console.log("[db] Migración terminada.");
}

// Academias: columnas de presidencia y de personalización (color/ícono),
// agregadas después del esquema original. Van en ALTER (no en el CREATE TABLE
// de arriba) porque presidente_id referencia a `docentes`, que se crea
// después que `academias` en este mismo archivo.
//
// Invariante que esta función mantiene: un usuario tiene el rol
// presidente_academia SI Y SOLO SI es el presidente_id de alguna academia Y
// su docentes.academia_id es esa misma academia. Es idempotente: solo toca
// columnas/filas que todavía estén en NULL o que violen el invariante.
async function migrarAcademiasPresidenteColorIcono(client) {
  await client.query(`
    ALTER TABLE academias
      ADD COLUMN IF NOT EXISTS presidente_id INTEGER UNIQUE REFERENCES docentes(usuario_id) ON DELETE SET NULL,
      ADD COLUMN IF NOT EXISTS color TEXT,
      ADD COLUMN IF NOT EXISTS icono TEXT;
  `);

  // Color e ícono por orden de id, reciclando los catálogos si hay más
  // academias que colores/íconos. Solo se tocan las que todavía no tienen.
  const { rows: sinEstilo } = await client.query(
    "SELECT id FROM academias WHERE color IS NULL OR icono IS NULL ORDER BY id",
  );
  for (let i = 0; i < sinEstilo.length; i += 1) {
    const color = CLAVES_COLOR_ACADEMIA[i % CLAVES_COLOR_ACADEMIA.length];
    const icono = ICONOS_ACADEMIA[i % ICONOS_ACADEMIA.length];
    await client.query(
      "UPDATE academias SET color = COALESCE(color, $1), icono = COALESCE(icono, $2) WHERE id = $3",
      [color, icono, sinEstilo[i].id],
    );
  }

  // Relleno inicial de presidente_id (solo si es NULL): el docente de menor
  // id con rol presidente_academia en esa academia.
  const { rows: academiasSinPresidente } = await client.query(
    "SELECT id FROM academias WHERE presidente_id IS NULL ORDER BY id",
  );
  for (const { id: academiaId } of academiasSinPresidente) {
    const { rows: candidatos } = await client.query(
      `SELECT d.usuario_id FROM docentes d
       JOIN usuario_roles ur ON ur.usuario_id = d.usuario_id
       JOIN roles r ON r.id = ur.rol_id AND r.clave = 'presidente_academia'
       WHERE d.academia_id = $1
       ORDER BY d.usuario_id
       LIMIT 1`,
      [academiaId],
    );
    if (candidatos.length === 0) continue;
    await client.query("UPDATE academias SET presidente_id = $1 WHERE id = $2", [
      candidatos[0].usuario_id,
      academiaId,
    ]);
  }

  // A cualquier docente que conserve el rol presidente_academia sin ser el
  // presidente_id de SU academia actual (duplicados del relleno anterior, o
  // alguien cuyo rol quedó huérfano) se le quita el rol y se deja constancia.
  const { rows: sobrantes } = await client.query(`
    SELECT ur.usuario_id FROM usuario_roles ur
    JOIN roles r ON r.id = ur.rol_id AND r.clave = 'presidente_academia'
    JOIN docentes d ON d.usuario_id = ur.usuario_id
    LEFT JOIN academias ac ON ac.presidente_id = ur.usuario_id AND ac.id = d.academia_id
    WHERE ac.id IS NULL
  `);
  for (const { usuario_id } of sobrantes) {
    await client.query(
      `DELETE FROM usuario_roles
       WHERE usuario_id = $1 AND rol_id = (SELECT id FROM roles WHERE clave = 'presidente_academia')`,
      [usuario_id],
    );
    await client.query(
      `INSERT INTO bitacora (usuario_id, accion, entidad, entidad_id, detalle)
       VALUES (NULL, 'ajuste_presidente_migracion', 'usuarios', $1, $2)`,
      [usuario_id, JSON.stringify({ motivo: "rol_presidente_sin_academia_valida" })],
    );
  }
}

// Protocolos: completa la tabla provisional de HU-25 con lo que piden
// HU-18/HU-19 y agrega la regla de HU-19 en la propia base: un protocolo no
// sale de "registrado" sin Academia asignada. Idempotente.
async function migrarProtocolos(client) {
  await client.query(`
    ALTER TABLE protocolos
      ADD COLUMN IF NOT EXISTS resumen TEXT NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS periodo TEXT,
      ADD COLUMN IF NOT EXISTS visto_bueno_archivo TEXT,
      ADD COLUMN IF NOT EXISTS academia_id INTEGER REFERENCES academias(id),
      ADD COLUMN IF NOT EXISTS academia_asignada_por INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
      ADD COLUMN IF NOT EXISTS academia_asignada_en TIMESTAMPTZ;
  `);
  await client.query("CREATE INDEX IF NOT EXISTS protocolos_academia_idx ON protocolos (academia_id)");
  await client.query("CREATE INDEX IF NOT EXISTS protocolos_alumno_idx ON protocolos (alumno_id)");

  const { rows } = await client.query(
    "SELECT 1 FROM pg_constraint WHERE conname = 'protocolos_academia_antes_de_evaluar'",
  );
  if (rows.length === 0) {
    // NOT VALID: no revisa filas viejas (p. ej. las sembradas para HU-25
    // antes de que existiera academia_id), pero sí toda escritura nueva.
    await client.query(`
      ALTER TABLE protocolos ADD CONSTRAINT protocolos_academia_antes_de_evaluar
        CHECK (estado = 'registrado' OR academia_id IS NOT NULL) NOT VALID
    `);
  }
}

// Cambio de título (Art. 7 III): el alumno pide cambiar el título de su
// protocolo; la CATT valida con el formato firmado. Al aprobar, la evaluación
// se reinicia y las evaluaciones anteriores se archivan en el historial.
// Idempotente.
async function migrarCambioTitulo(client) {
  await client.query(`
    CREATE TABLE IF NOT EXISTS solicitudes_cambio_titulo (
      id                       SERIAL      PRIMARY KEY,
      protocolo_id             INTEGER     NOT NULL REFERENCES protocolos(id) ON DELETE CASCADE,
      solicitante_id           INTEGER     NOT NULL REFERENCES usuarios(id),
      titulo_anterior          TEXT        NOT NULL,
      titulo_propuesto         TEXT        NOT NULL,
      motivo                   TEXT        NOT NULL,
      constancia_archivo       TEXT        NOT NULL,
      protocolo_archivo        TEXT,
      estado                   TEXT        NOT NULL DEFAULT 'pendiente'
                               CHECK (estado IN ('pendiente', 'aprobada', 'rechazada')),
      resuelta_por             INTEGER     REFERENCES usuarios(id) ON DELETE SET NULL,
      resuelta_en              TIMESTAMPTZ,
      observaciones_resolucion TEXT,
      creado_en                TIMESTAMPTZ NOT NULL DEFAULT now()
    );

    CREATE UNIQUE INDEX IF NOT EXISTS solicitudes_cambio_titulo_pendiente_uq
      ON solicitudes_cambio_titulo (protocolo_id) WHERE estado = 'pendiente';

    CREATE INDEX IF NOT EXISTS solicitudes_cambio_titulo_estado_idx
      ON solicitudes_cambio_titulo (estado, creado_en);

    -- Evaluaciones de sinodales que se archivaron cuando la CATT aprobó un
    -- cambio de título y la evaluación volvió a empezar. titulo es el título
    -- que se evaluó; solicitud_id, la solicitud que provocó el reinicio.
    CREATE TABLE IF NOT EXISTS protocolo_evaluaciones_historial (
      id            SERIAL      PRIMARY KEY,
      protocolo_id  INTEGER     NOT NULL REFERENCES protocolos(id) ON DELETE CASCADE,
      docente_id    INTEGER     NOT NULL REFERENCES docentes(usuario_id),
      dictamen      TEXT        NOT NULL CHECK (dictamen IN ('aprobado', 'no_aprobado')),
      observaciones TEXT,
      evaluado_en   TIMESTAMPTZ,
      titulo        TEXT        NOT NULL,
      solicitud_id  INTEGER     REFERENCES solicitudes_cambio_titulo(id) ON DELETE SET NULL,
      archivada_en  TIMESTAMPTZ NOT NULL DEFAULT now()
    );

    CREATE INDEX IF NOT EXISTS protocolo_evaluaciones_historial_protocolo_idx
      ON protocolo_evaluaciones_historial (protocolo_id);
  `);
}

async function agregarCheck(client, tabla, nombre, expresion) {
  const { rows } = await client.query("SELECT 1 FROM pg_constraint WHERE conname = $1", [nombre]);
  if (rows.length === 0) {
    await client.query(`ALTER TABLE ${tabla} ADD CONSTRAINT ${nombre} CHECK (${expresion})`);
  }
}

async function migrarDirectoresExternos(client) {
  await client.query(`
    CREATE TABLE IF NOT EXISTS directores_externos (
      id                 SERIAL      PRIMARY KEY,
      nombre             TEXT        NOT NULL,
      institucion        TEXT        NOT NULL,
      correo             TEXT        NOT NULL,
      cedula_numero      TEXT        NOT NULL,
      cedula_archivo     TEXT        NOT NULL,
      curriculum_archivo TEXT        NOT NULL,
      registrado_por     INTEGER     REFERENCES usuarios(id) ON DELETE SET NULL,
      creado_en          TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);
  await client.query(
    "CREATE UNIQUE INDEX IF NOT EXISTS directores_externos_correo_uq ON directores_externos (lower(correo))",
  );

  // `id SERIAL` solo si falta: ADD COLUMN IF NOT EXISTS con SERIAL crea la
  // secuencia aunque la columna ya exista.
  if (!(await columnaExiste(client, "protocolo_directores", "id"))) {
    await client.query("ALTER TABLE protocolo_directores ADD COLUMN id SERIAL");
  }
  await client.query(`
    ALTER TABLE protocolo_directores
      ADD COLUMN IF NOT EXISTS externo_id INTEGER REFERENCES directores_externos(id)
  `);
  const { rows: pkViejo } = await client.query(`
    SELECT conname FROM pg_constraint
     WHERE conrelid = 'protocolo_directores'::regclass AND contype = 'p' AND array_length(conkey, 1) = 2
  `);
  if (pkViejo.length > 0) {
    await client.query(`ALTER TABLE protocolo_directores DROP CONSTRAINT "${pkViejo[0].conname}"`);
    await client.query("ALTER TABLE protocolo_directores ADD PRIMARY KEY (id)");
  }
  await client.query("ALTER TABLE protocolo_directores ALTER COLUMN docente_id DROP NOT NULL");
  await agregarCheck(
    client,
    "protocolo_directores",
    "protocolo_directores_uno_solo",
    "(docente_id IS NOT NULL) <> (externo_id IS NOT NULL)",
  );
  await client.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS protocolo_directores_docente_uq
      ON protocolo_directores (protocolo_id, docente_id) WHERE docente_id IS NOT NULL
  `);
  await client.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS protocolo_directores_externo_uq
      ON protocolo_directores (protocolo_id, externo_id) WHERE externo_id IS NOT NULL
  `);
  await client.query(
    "CREATE INDEX IF NOT EXISTS protocolo_directores_externo_idx ON protocolo_directores (externo_id)",
  );
  // La llave anterior (protocolo_id, docente_id) servía de índice por
  // protocolo; los únicos de arriba son parciales y no lo reemplazan.
  await client.query(
    "CREATE INDEX IF NOT EXISTS protocolo_directores_protocolo_idx ON protocolo_directores (protocolo_id)",
  );

  await client.query(`
    ALTER TABLE solicitudes_cambio_director
      ADD COLUMN IF NOT EXISTS director_saliente_externo_id INTEGER REFERENCES directores_externos(id),
      ADD COLUMN IF NOT EXISTS director_propuesto_externo_id INTEGER REFERENCES directores_externos(id),
      ALTER COLUMN director_saliente_id DROP NOT NULL,
      ALTER COLUMN director_propuesto_id DROP NOT NULL
  `);
  await agregarCheck(
    client,
    "solicitudes_cambio_director",
    "solicitudes_cambio_director_saliente_uno",
    "(director_saliente_id IS NOT NULL) <> (director_saliente_externo_id IS NOT NULL)",
  );
  await agregarCheck(
    client,
    "solicitudes_cambio_director",
    "solicitudes_cambio_director_propuesto_uno",
    "(director_propuesto_id IS NOT NULL) <> (director_propuesto_externo_id IS NOT NULL)",
  );
  await agregarCheck(
    client,
    "solicitudes_cambio_director",
    "solicitudes_cambio_director_externos_distintos",
    "director_saliente_externo_id IS NULL OR director_propuesto_externo_id IS NULL OR director_saliente_externo_id <> director_propuesto_externo_id",
  );
}

async function migrarSesionesCatt(client) {
  await client.query(`
    ALTER TABLE academias
      ADD COLUMN IF NOT EXISTS expresidente_id INTEGER REFERENCES docentes(usuario_id) ON DELETE SET NULL;

    CREATE TABLE IF NOT EXISTS sesiones_catt (
      id             SERIAL      PRIMARY KEY,
      tipo           TEXT        NOT NULL DEFAULT 'ordinaria' CHECK (tipo IN ('ordinaria', 'extraordinaria')),
      fecha_hora     TIMESTAMPTZ NOT NULL,
      lugar          TEXT,
      estado         TEXT        NOT NULL DEFAULT 'convocada' CHECK (estado IN ('convocada', 'realizada', 'cancelada')),
      orden_del_dia  TEXT,
      presidida_por  TEXT,
      minuta_archivo TEXT,
      creada_por     INTEGER     REFERENCES usuarios(id) ON DELETE SET NULL,
      creado_en      TIMESTAMPTZ NOT NULL DEFAULT now(),
      actualizado_en TIMESTAMPTZ NOT NULL DEFAULT now()
    );

    CREATE INDEX IF NOT EXISTS sesiones_catt_fecha_idx ON sesiones_catt (fecha_hora DESC);

    CREATE TABLE IF NOT EXISTS sesion_asistentes (
      id         SERIAL  PRIMARY KEY,
      sesion_id  INTEGER NOT NULL REFERENCES sesiones_catt(id) ON DELETE CASCADE,
      usuario_id INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
      nombre     TEXT    NOT NULL,
      cargo      TEXT    NOT NULL,
      asistio    BOOLEAN NOT NULL DEFAULT FALSE
    );

    CREATE INDEX IF NOT EXISTS sesion_asistentes_sesion_idx ON sesion_asistentes (sesion_id);

    CREATE TABLE IF NOT EXISTS acuerdos_catt (
      id              SERIAL      PRIMARY KEY,
      sesion_id       INTEGER     NOT NULL REFERENCES sesiones_catt(id) ON DELETE CASCADE,
      numero          INTEGER     NOT NULL,
      descripcion     TEXT        NOT NULL,
      responsable     TEXT,
      fecha_compromiso DATE,
      estado          TEXT        NOT NULL DEFAULT 'pendiente'
                      CHECK (estado IN ('pendiente', 'en_proceso', 'cumplido', 'cancelado')),
      observaciones   TEXT,
      protocolo_id    INTEGER     REFERENCES protocolos(id) ON DELETE SET NULL,
      cumplido_en     TIMESTAMPTZ,
      creado_en       TIMESTAMPTZ NOT NULL DEFAULT now(),
      actualizado_en  TIMESTAMPTZ NOT NULL DEFAULT now(),
      UNIQUE (sesion_id, numero)
    );

    CREATE INDEX IF NOT EXISTS acuerdos_catt_estado_idx ON acuerdos_catt (estado, fecha_compromiso);
  `);
}

// Equipos de TT (Documento Rector, Art. 4: "preferentemente en equipo"): un
// protocolo lo desarrollan uno o más alumnos. protocolo_integrantes lista a
// todos; el responsable (quien registra y envía las solicitudes) es solo
// protocolos.alumno_id, y la llave protocolos_responsable_integrante_fk
// obliga a que tenga su fila en protocolo_integrantes (diferida: se revisa al
// commit, así se inserta primero el protocolo y luego sus integrantes).
// Idempotente: también agrega al responsable de los protocolos que ya
// existían y quita la columna es_responsable de una versión anterior.
async function migrarEquiposTT(client) {
  await client.query(`
    CREATE TABLE IF NOT EXISTS protocolo_integrantes (
      protocolo_id   INTEGER     NOT NULL REFERENCES protocolos(id) ON DELETE CASCADE,
      alumno_id      INTEGER     NOT NULL REFERENCES alumnos(usuario_id),
      agregado_en    TIMESTAMPTZ NOT NULL DEFAULT now(),
      PRIMARY KEY (protocolo_id, alumno_id)
    );

    ALTER TABLE protocolo_integrantes DROP COLUMN IF EXISTS es_responsable;

    CREATE INDEX IF NOT EXISTS protocolo_integrantes_alumno_idx
      ON protocolo_integrantes (alumno_id);

    INSERT INTO protocolo_integrantes (protocolo_id, alumno_id)
    SELECT id, alumno_id FROM protocolos
    ON CONFLICT (protocolo_id, alumno_id) DO NOTHING;
  `);
  const { rows } = await client.query(
    "SELECT 1 FROM pg_constraint WHERE conname = 'protocolos_responsable_integrante_fk'",
  );
  if (!rows[0]) {
    await client.query(`
      ALTER TABLE protocolos
        ADD CONSTRAINT protocolos_responsable_integrante_fk
        FOREIGN KEY (id, alumno_id) REFERENCES protocolo_integrantes (protocolo_id, alumno_id)
        DEFERRABLE INITIALLY DEFERRED
    `);
  }
}

async function migrarAlumnosExternos(client) {
  await client.query(`
    ALTER TABLE alumnos
      ADD COLUMN IF NOT EXISTS procedencia TEXT NOT NULL DEFAULT 'escom',
      ADD COLUMN IF NOT EXISTS escuela_origen TEXT,
      ALTER COLUMN boleta DROP NOT NULL,
      ALTER COLUMN plan_estudios DROP NOT NULL
  `);
  await client.query("ALTER TABLE alumnos DROP CONSTRAINT IF EXISTS alumnos_carrera_check");
  await client.query("ALTER TABLE alumnos DROP CONSTRAINT IF EXISTS alumnos_boleta_key");
  await agregarCheck(client, "alumnos", "alumnos_procedencia_check", "procedencia IN ('escom', 'externa')");
  await agregarCheck(
    client,
    "alumnos",
    "alumnos_datos_segun_procedencia",
    `(procedencia = 'escom' AND carrera IN ('ISC', 'IIA', 'LCD') AND boleta IS NOT NULL AND plan_estudios IS NOT NULL)
     OR (procedencia = 'externa' AND escuela_origen IS NOT NULL AND carrera <> '')`,
  );
  await client.query(
    "CREATE UNIQUE INDEX IF NOT EXISTS alumnos_boleta_escom_uq ON alumnos (boleta) WHERE procedencia = 'escom'",
  );
}

// HU-23: corregir y reenviar un protocolo no aprobado. Agrega la ronda de
// evaluación, el estado terminal "baja" y las versiones que el alumno envió
// en cada ronda. Idempotente y apta para bases con datos: los protocolos y
// evaluaciones archivadas que ya existían quedan en la ronda 1.
async function migrarReenvioProtocolo(client) {
  await client.query("ALTER TABLE protocolos ADD COLUMN IF NOT EXISTS ronda INTEGER NOT NULL DEFAULT 1");
  await agregarCheck(client, "protocolos", "protocolos_ronda_check", "ronda IN (1, 2)");

  // El CHECK de estado se creó sin nombre propio en el CREATE TABLE; se busca
  // por su definición (la que aún no admite 'baja') y se recrea con nombre.
  const { rows: viejos } = await client.query(`
    SELECT conname FROM pg_constraint
     WHERE conrelid = 'protocolos'::regclass AND contype = 'c'
       AND pg_get_constraintdef(oid) LIKE '%no_aprobado%'
       AND pg_get_constraintdef(oid) NOT LIKE '%baja%'
  `);
  for (const { conname } of viejos) {
    await client.query(`ALTER TABLE protocolos DROP CONSTRAINT "${conname}"`);
  }
  await agregarCheck(
    client,
    "protocolos",
    "protocolos_estado_check",
    "estado IN ('registrado', 'en_evaluacion', 'aprobado', 'no_aprobado', 'baja')",
  );

  await client.query(`
    ALTER TABLE protocolo_evaluaciones_historial
      ADD COLUMN IF NOT EXISTS ronda INTEGER NOT NULL DEFAULT 1;

    -- Lo que el alumno entregó en cada ronda. La de la ronda 1 se guarda al
    -- reenviar (instantánea de lo que se evaluó); archivo NULL si en esa
    -- ronda no se subió documento (el registro solo pide el visto bueno).
    CREATE TABLE IF NOT EXISTS protocolo_versiones (
      id           SERIAL      PRIMARY KEY,
      protocolo_id INTEGER     NOT NULL REFERENCES protocolos(id) ON DELETE CASCADE,
      ronda        INTEGER     NOT NULL,
      titulo       TEXT        NOT NULL,
      resumen      TEXT        NOT NULL DEFAULT '',
      archivo      TEXT,
      enviado_por  INTEGER     REFERENCES usuarios(id) ON DELETE SET NULL,
      enviado_en   TIMESTAMPTZ NOT NULL DEFAULT now()
    );

    -- Una versión por ronda; también sirve de índice por protocolo_id.
    CREATE UNIQUE INDEX IF NOT EXISTS protocolo_versiones_ronda_uq
      ON protocolo_versiones (protocolo_id, ronda);
  `);
}

async function migrarPadronBoletas(client) {
  await client.query(`
    CREATE TABLE IF NOT EXISTS padron_boletas (
      boleta  TEXT PRIMARY KEY,
      nombre  TEXT,
      carrera TEXT
    );

    CREATE TABLE IF NOT EXISTS padron_cargas (
      id         SERIAL      PRIMARY KEY,
      archivo    TEXT        NOT NULL,
      total      INTEGER     NOT NULL,
      cargado_por INTEGER    REFERENCES usuarios(id) ON DELETE SET NULL,
      cargado_en TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);
}

async function migrarCalendario(client) {
  await client.query(`
    CREATE TABLE IF NOT EXISTS calendario_periodo (
      periodo TEXT PRIMARY KEY,
      publicado_en TIMESTAMPTZ,
      publicado_por INTEGER REFERENCES usuarios(id) ON DELETE SET NULL
    );
    CREATE TABLE IF NOT EXISTS calendario_actividades (
      id SERIAL PRIMARY KEY,
      periodo TEXT NOT NULL REFERENCES calendario_periodo(periodo) ON DELETE CASCADE,
      etapa TEXT NOT NULL,
      inicio DATE NOT NULL,
      fin DATE NOT NULL CHECK (fin >= inicio),
      nota TEXT,
      UNIQUE (periodo, etapa)
    );
  `);
}

// Módulo 3 (Cursado de TT): un TT inscrito nace de un protocolo aprobado. El
// equipo, los directores y los sinodales no se copian: se leen del protocolo,
// así el cambio de director (HU-24) se refleja sin sincronizar nada.
async function migrarTrabajosTerminales(client) {
  await client.query(`
    CREATE TABLE IF NOT EXISTS trabajos_terminales (
      id           SERIAL      PRIMARY KEY,
      protocolo_id INTEGER     NOT NULL REFERENCES protocolos(id) ON DELETE CASCADE,
      etapa        TEXT        NOT NULL CHECK (etapa IN ('TT-I', 'TT-II', 'TTR')),
      periodo      TEXT        NOT NULL,
      estado       TEXT        NOT NULL DEFAULT 'inscrito' CHECK (estado IN ('inscrito')),
      alta_por     INTEGER     REFERENCES usuarios(id) ON DELETE SET NULL,
      alta_en      TIMESTAMPTZ NOT NULL DEFAULT now(),
      -- Un protocolo tiene como máximo un TT por etapa; también sirve de
      -- índice por protocolo_id.
      UNIQUE (protocolo_id, etapa)
    );

    CREATE INDEX IF NOT EXISTS trabajos_terminales_periodo_etapa_idx
      ON trabajos_terminales (periodo, etapa);
  `);
}

// Módulo 3, baja de TT (HU-M3-12): la baja es un estado, nunca un borrado. El
// índice único de (protocolo_id, etapa) pasa a ser parcial para que, tras una
// baja, el equipo pueda tener un TT nuevo de la misma etapa. Se aplica sobre la
// tabla ya creada por migrarTrabajosTerminales, así sirve igual para bases
// nuevas y existentes.
async function migrarBajaTrabajosTerminales(client) {
  await client.query(`
    ALTER TABLE trabajos_terminales
      ADD COLUMN IF NOT EXISTS baja_motivo TEXT,
      ADD COLUMN IF NOT EXISTS baja_por    INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
      ADD COLUMN IF NOT EXISTS baja_en     TIMESTAMPTZ
  `);

  const { rows } = await client.query(
    `SELECT pg_get_constraintdef(oid) AS definicion
       FROM pg_constraint
      WHERE conrelid = 'trabajos_terminales'::regclass AND conname = 'trabajos_terminales_estado_check'`,
  );
  if (!rows[0]?.definicion.includes("baja")) {
    await client.query(`
      ALTER TABLE trabajos_terminales DROP CONSTRAINT IF EXISTS trabajos_terminales_estado_check;
      ALTER TABLE trabajos_terminales
        ADD CONSTRAINT trabajos_terminales_estado_check CHECK (estado IN ('inscrito', 'baja'))
    `);
  }

  await client.query(`
    DO $$
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'trabajos_terminales_baja_completa') THEN
        ALTER TABLE trabajos_terminales
          ADD CONSTRAINT trabajos_terminales_baja_completa
          CHECK (estado <> 'baja' OR (baja_motivo IS NOT NULL AND baja_en IS NOT NULL));
      END IF;
    END $$;

    ALTER TABLE trabajos_terminales DROP CONSTRAINT IF EXISTS trabajos_terminales_protocolo_id_etapa_key;

    CREATE UNIQUE INDEX IF NOT EXISTS trabajos_terminales_protocolo_etapa_vigente_uidx
      ON trabajos_terminales (protocolo_id, etapa)
      WHERE estado <> 'baja';

    -- El UNIQUE anterior también servía de índice por protocolo_id.
    CREATE INDEX IF NOT EXISTS trabajos_terminales_protocolo_idx
      ON trabajos_terminales (protocolo_id);
  `);
}

// Módulo 3, entrega y validación de la documentación (HU-M3-06 a HU-M3-10).
//  - El estado del TT declara de una vez todos los estados del modelo
//    (entrega, presentación, evaluación y cierre), para que el Módulo 4 no
//    tenga que volver a tocar la restricción.
//  - Un TT que reprueba por incumplimiento, igual que uno en baja, deja libre
//    la etapa: el índice único parcial lo ignora.
//  - Cada entrega del alumno es una fila (reporte y acuse en disco, metadatos
//    aquí); una carga nueva no borra las anteriores.
//  - El visto bueno del director se guarda por entrega: si el alumno vuelve a
//    entregar, el director revisa el documento nuevo.
const ESTADOS_TT_MODELO = [
  "inscrito",
  "documentacion_entregada",
  "listo_para_presentar",
  "programado",
  "en_evaluacion",
  "calificacion_registrada",
  "aprobado",
  "no_acreditado_ordinario",
  "solicita_extraordinario",
  "evaluacion_extraordinaria",
  "reprobado_definitivo",
  "pendiente_documentos",
  "concluido",
  "reprobado_incumplimiento",
  "requiere_nuevo_protocolo",
  "requiere_ttr",
  "baja",
];

async function migrarEntregaDocumentosTT(client) {
  await client.query(`
    ALTER TABLE trabajos_terminales
      ADD COLUMN IF NOT EXISTS incumplimiento_motivo TEXT,
      ADD COLUMN IF NOT EXISTS incumplimiento_en     TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS exento_vencimiento    BOOLEAN NOT NULL DEFAULT false,
      ADD COLUMN IF NOT EXISTS resolucion_motivo     TEXT,
      ADD COLUMN IF NOT EXISTS resolucion_por        INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
      ADD COLUMN IF NOT EXISTS resolucion_en         TIMESTAMPTZ
  `);

  const { rows: restriccion } = await client.query(
    `SELECT pg_get_constraintdef(oid) AS definicion
       FROM pg_constraint
      WHERE conrelid = 'trabajos_terminales'::regclass AND conname = 'trabajos_terminales_estado_check'`,
  );
  const completa = ESTADOS_TT_MODELO.every((e) => restriccion[0]?.definicion.includes(`'${e}'`));
  if (!completa) {
    const lista = ESTADOS_TT_MODELO.map((e) => `'${e}'`).join(", ");
    await client.query(`
      ALTER TABLE trabajos_terminales DROP CONSTRAINT IF EXISTS trabajos_terminales_estado_check;
      ALTER TABLE trabajos_terminales
        ADD CONSTRAINT trabajos_terminales_estado_check CHECK (estado IN (${lista}))
    `);
  }

  const { rows: indice } = await client.query(
    "SELECT indexdef FROM pg_indexes WHERE indexname = 'trabajos_terminales_protocolo_etapa_vigente_uidx'",
  );
  if (!indice[0]?.indexdef.includes("reprobado_incumplimiento")) {
    await client.query(`
      DROP INDEX IF EXISTS trabajos_terminales_protocolo_etapa_vigente_uidx;
      CREATE UNIQUE INDEX trabajos_terminales_protocolo_etapa_vigente_uidx
        ON trabajos_terminales (protocolo_id, etapa)
        WHERE estado NOT IN ('baja', 'reprobado_incumplimiento')
    `);
  }

  await client.query(`
    CREATE TABLE IF NOT EXISTS trabajos_terminales_entregas (
      id              SERIAL      PRIMARY KEY,
      tt_id           INTEGER     NOT NULL REFERENCES trabajos_terminales(id) ON DELETE CASCADE,
      numero          INTEGER     NOT NULL,
      reporte_archivo TEXT        NOT NULL,
      reporte_nombre  TEXT        NOT NULL,
      reporte_bytes   INTEGER     NOT NULL,
      acuse_archivo   TEXT        NOT NULL,
      acuse_nombre    TEXT        NOT NULL,
      acuse_bytes     INTEGER     NOT NULL,
      subida_por      INTEGER     REFERENCES usuarios(id) ON DELETE SET NULL,
      subida_en       TIMESTAMPTZ NOT NULL DEFAULT now(),
      estado          TEXT        NOT NULL DEFAULT 'pendiente'
                                  CHECK (estado IN ('pendiente', 'aprobada', 'rechazada')),
      revisada_por    INTEGER     REFERENCES usuarios(id) ON DELETE SET NULL,
      revisada_en     TIMESTAMPTZ,
      rechazo_motivo  TEXT,
      UNIQUE (tt_id, numero),
      CHECK (estado <> 'rechazada' OR rechazo_motivo IS NOT NULL)
    );

    CREATE TABLE IF NOT EXISTS trabajos_terminales_vistos_buenos (
      id         SERIAL      PRIMARY KEY,
      entrega_id INTEGER     NOT NULL REFERENCES trabajos_terminales_entregas(id) ON DELETE CASCADE,
      docente_id INTEGER     NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
      creado_en  TIMESTAMPTZ NOT NULL DEFAULT now(),
      UNIQUE (entrega_id, docente_id)
    );
  `);
}

// Módulo 3, seguimiento del TT (HU-M3-03): grupo y profesor de seguimiento.
// Van juntos: o el TT tiene los dos o no tiene ninguno. El profesor es un
// docente cualquiera (puede ser también director o sinodal). La historia de
// asignaciones y reasignaciones vive en la bitácora.
async function migrarSeguimientoTT(client) {
  await client.query(`
    ALTER TABLE trabajos_terminales
      ADD COLUMN IF NOT EXISTS grupo                   TEXT,
      ADD COLUMN IF NOT EXISTS profesor_seguimiento_id INTEGER REFERENCES docentes(usuario_id),
      ADD COLUMN IF NOT EXISTS seguimiento_asignado_por INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
      ADD COLUMN IF NOT EXISTS seguimiento_asignado_en  TIMESTAMPTZ
  `);
  const { rows } = await client.query(
    "SELECT 1 FROM pg_constraint WHERE conrelid = 'trabajos_terminales'::regclass AND conname = 'trabajos_terminales_seguimiento_completo_check'",
  );
  if (!rows[0]) {
    await client.query(`
      ALTER TABLE trabajos_terminales
        ADD CONSTRAINT trabajos_terminales_seguimiento_completo_check
        CHECK ((grupo IS NULL) = (profesor_seguimiento_id IS NULL))
    `);
  }
  await client.query(`
    CREATE INDEX IF NOT EXISTS trabajos_terminales_profesor_seguimiento_idx
      ON trabajos_terminales (profesor_seguimiento_id)
  `);
}

// Módulo 3, avances (HU-M3-04): reuniones de avance que registran el director
// o un sinodal del TT. Cada reunión es de quien la registró.
async function migrarAvancesTT(client) {
  await client.query(`
    CREATE TABLE IF NOT EXISTS trabajos_terminales_avances (
      id            SERIAL      PRIMARY KEY,
      tt_id         INTEGER     NOT NULL REFERENCES trabajos_terminales(id) ON DELETE CASCADE,
      docente_id    INTEGER     NOT NULL REFERENCES docentes(usuario_id),
      fecha         DATE        NOT NULL,
      observaciones TEXT        NOT NULL CHECK (length(btrim(observaciones)) > 0),
      creado_en     TIMESTAMPTZ NOT NULL DEFAULT now(),
      editado_en    TIMESTAMPTZ
    );

    CREATE INDEX IF NOT EXISTS trabajos_terminales_avances_tt_idx
      ON trabajos_terminales_avances (tt_id, fecha DESC, id DESC);
  `);
}

// Módulo 3, calificación de seguimiento y asistencia (HU-M3-05): una fila por
// alumno del equipo y TT. Cualquiera de los dos valores puede estar vacío
// mientras no se capture; fuera de rango no se guarda.
async function migrarCalificacionesSeguimientoTT(client) {
  await client.query(`
    CREATE TABLE IF NOT EXISTS trabajos_terminales_seguimiento (
      tt_id         INTEGER      NOT NULL REFERENCES trabajos_terminales(id) ON DELETE CASCADE,
      alumno_id     INTEGER      NOT NULL REFERENCES alumnos(usuario_id),
      calificacion  NUMERIC(3,1) CHECK (calificacion >= 0 AND calificacion <= 10),
      asistencia    INTEGER      CHECK (asistencia >= 0 AND asistencia <= 100),
      capturada_por INTEGER      REFERENCES usuarios(id) ON DELETE SET NULL,
      actualizada_en TIMESTAMPTZ NOT NULL DEFAULT now(),
      PRIMARY KEY (tt_id, alumno_id)
    );
  `);
}

async function initDb() {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const esquemaAnterior = await columnaExiste(client, "usuarios", "tipo");
    await client.query(SQL_USUARIOS);
    await client.query(SQL_RESTO);
    await sembrarCatalogos(client);
    if (esquemaAnterior) await migrarEsquemaAnterior(client);
    await migrarAcademiasPresidenteColorIcono(client);
    await migrarProtocolos(client);
    await migrarEquiposTT(client);
    await migrarCambioTitulo(client);
    await migrarDirectoresExternos(client);
    await migrarSesionesCatt(client);
    await migrarAlumnosExternos(client);
    await migrarPadronBoletas(client);
    await migrarReenvioProtocolo(client);
    await migrarCalendario(client);
    await migrarTrabajosTerminales(client);
    await migrarBajaTrabajosTerminales(client);
    await migrarEntregaDocumentosTT(client);
    await migrarSeguimientoTT(client);
    await migrarAvancesTT(client);
    await migrarCalificacionesSeguimientoTT(client);
    // creado_en se agregó después del CREATE TABLE original de elegibilidad.
    await client.query(
      "ALTER TABLE elegibilidad ADD COLUMN IF NOT EXISTS creado_en TIMESTAMPTZ NOT NULL DEFAULT now()",
    );
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }

  const { rows } = await pool.query(
    `SELECT count(*)::int AS n FROM usuario_roles ur
     JOIN roles r ON r.id = ur.rol_id WHERE r.clave = 'admin_sistema'`,
  );
  if (rows[0].n === 0) {
    console.warn(
      "[db] Aviso: no hay ningún administrador del sistema. Créalo con:\n" +
        '     node scripts/crear-admin.js <correo> "<contraseña>" "<nombre>"',
    );
  }

  console.log(
    `[db] PostgreSQL lista (${process.env.PGDATABASE || "escatt"}@${process.env.PGHOST || "localhost"}:${process.env.PGPORT || 5432})`,
  );

  await pool.query(`
  CREATE TABLE IF NOT EXISTS tt_evaluaciones (
    id SERIAL PRIMARY KEY,
    tt_id INTEGER NOT NULL REFERENCES trabajos_terminales(id) ON DELETE CASCADE,
    tipo TEXT NOT NULL CHECK (tipo IN ('ordinaria', 'extraordinaria')),
    fecha DATE NOT NULL,
    hora TIME NOT NULL,
    espacio TEXT NOT NULL,
    moderador_id INTEGER NOT NULL REFERENCES usuarios(id),
    quorum_confirmado BOOLEAN NOT NULL DEFAULT false,
    iniciada_en TIMESTAMPTZ,
    cerrada_en TIMESTAMPTZ,
    programado_por INTEGER REFERENCES usuarios(id),
    programado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
    publicado_en TIMESTAMPTZ,
    solicitud_motivo TEXT,
    UNIQUE (tt_id, tipo)
  );

  CREATE TABLE IF NOT EXISTS tt_evaluacion_asistencia (
    id SERIAL PRIMARY KEY,
    evaluacion_id INTEGER NOT NULL REFERENCES tt_evaluaciones(id) ON DELETE CASCADE,
    usuario_id INTEGER NOT NULL REFERENCES usuarios(id),
    rol_jurado TEXT NOT NULL CHECK (rol_jurado IN ('director', 'sinodal')),
    presente BOOLEAN NOT NULL DEFAULT false,
    registrado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (evaluacion_id, usuario_id)
  );

  CREATE TABLE IF NOT EXISTS tt_sustituciones_sinodal (
    id SERIAL PRIMARY KEY,
    tt_id INTEGER NOT NULL REFERENCES trabajos_terminales(id) ON DELETE CASCADE,
    sinodal_anterior_id INTEGER NOT NULL REFERENCES usuarios(id),
    sinodal_nuevo_id INTEGER NOT NULL REFERENCES usuarios(id),
    motivo TEXT NOT NULL,
    sustituido_por INTEGER REFERENCES usuarios(id),
    sustituido_en TIMESTAMPTZ NOT NULL DEFAULT now()
  );

  CREATE TABLE IF NOT EXISTS tt_resultados_integrante (
    id SERIAL PRIMARY KEY,
    tt_id INTEGER NOT NULL REFERENCES trabajos_terminales(id) ON DELETE CASCADE,
    evaluacion_id INTEGER NOT NULL REFERENCES tt_evaluaciones(id) ON DELETE CASCADE,
    alumno_id INTEGER NOT NULL REFERENCES usuarios(id),
    seguimiento_nota NUMERIC(4,2),
    asistencia_porcentaje NUMERIC(5,2),
    por_consenso BOOLEAN NOT NULL DEFAULT true,
    jurado_nota_directores NUMERIC(4,2),
    jurado_nota_sinodales NUMERIC(4,2),
    jurado_nota_final NUMERIC(4,2),
    calificacion_semestral NUMERIC(4,2),
    estado_resultado TEXT NOT NULL DEFAULT 'pendiente',
    ingles_b2_validado BOOLEAN NOT NULL DEFAULT false,
    plan_anterior_2009 BOOLEAN NOT NULL DEFAULT false,
    elegible_titulacion_curr BOOLEAN,
    registrado_por INTEGER REFERENCES usuarios(id),
    actualizado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (evaluacion_id, alumno_id)
  );

  CREATE TABLE IF NOT EXISTS tt_documentos_cierre (
    tt_id INTEGER PRIMARY KEY REFERENCES trabajos_terminales(id) ON DELETE CASCADE,
    fecha_limite DATE NOT NULL,
    discos_entregados BOOLEAN NOT NULL DEFAULT false,
    carta_responsiva_entregada BOOLEAN NOT NULL DEFAULT false,
    validado_por INTEGER REFERENCES usuarios(id),
    validado_en TIMESTAMPTZ
  );
`);
}

// Node (ESM) espera este top-level await antes de que otros módulos que
// importan `pool` sigan, así que el esquema ya existe cuando se usan las rutas.
await initDb();
