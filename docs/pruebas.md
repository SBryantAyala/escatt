# Pruebas de los ajustes de la entrevista

No hay CI: las pruebas se corren a mano contra una base de pruebas con los datos demo.
Ambas suites **modifican los datos**; reinicia la base entre corridas.

## Base y API de prueba

```bash
createdb -U escatt escatt_pruebas            # o CREATE DATABASE desde psql
cd backend
cp .env.example .env                         # PGDATABASE=escatt_pruebas
npm install
npm run dev                                  # API en http://localhost:3000
node scripts/seed-demo-usuarios.js
node scripts/seed-demo-protocolos.js
```

Para reiniciar: `dropdb escatt_pruebas && createdb escatt_pruebas`, reiniciar la API
(crea las tablas) y volver a correr los dos seeds.

## Integración del backend (74 verificaciones)

```bash
cd backend
node pruebas/ajustes.mjs                     # todas las secciones
SECCIONES=A node pruebas/ajustes.mjs         # solo una o varias (p. ej. AB)
```

Usa `API_URL` (por defecto `http://localhost:3000/api`) y las variables `PG*` de
`backend/.env.example`. Cada sección corresponde a una rama:

| Sección | Qué prueba | Rama |
|---|---|---|
| A | HU-7: asignaciones y revocar sin bloqueo | `feature/hu7-revocar-docente` |
| B | Reemplazo de sinodal | `feature/sinodales` |
| C | Padrón de boletas y cotejo | `feature/padron-karded` |
| D | Alumnos de otras escuelas | `feature/alumnos-externos` (sobre la anterior) |

## Interfaz con Playwright (41 verificaciones)

Necesita las cuatro ramas integradas, la API y Vite levantados, y `psql` con las
variables `PG*` apuntando a la misma base.

```bash
cd frontend
npm run dev                                  # http://localhost:5173
npm install --no-save playwright
npx playwright install chromium
PGHOST=localhost PGUSER=escatt PGPASSWORD=escatt_dev PGDATABASE=escatt_pruebas node e2e/ajustes.mjs
```

Variables opcionales: `BASE_URL`, `API_ORIGIN` y `CAPTURAS` (carpeta de capturas; por
defecto una carpeta temporal). Incluye una verificación a 390 px sin scroll horizontal.

## HU-23: corregir y reenviar (85 + 41 verificaciones)

Dos suites más, con la misma base, API y variables que las anteriores. Cada una
modifica los datos: reinicia la base y vuelve a correr los dos seeds antes de
cada suite (también entre estas y las de ajustes).

```bash
cd backend
API_URL=http://localhost:3000/api node pruebas/hu23.mjs    # 85 verificaciones
SECCIONES=AB node pruebas/hu23.mjs                         # solo algunas secciones

cd ../frontend
PGHOST=localhost PGUSER=escatt PGPASSWORD=escatt_dev PGDATABASE=escatt_pruebas node e2e/hu23.mjs   # 41 verificaciones
```

| Suite | Qué prueba |
|---|---|
| `backend/pruebas/hu23.mjs` | A: errores del reenvío (400, 403 y 409, sin guardar nada) y registro bloqueado con uno no aprobado en la ronda 1. B: reenvío feliz, observaciones ocultas de la ronda en curso, descarga de versiones. C: ronda 2 aprobada. D: ronda 2 con rechazo → baja, solicitudes cerradas y registro de uno nuevo. E: cambio de título sobre uno no aprobado (ronda 2) y en evaluación, y sustitución de sinodal en la ronda 2. |
| `frontend/e2e/hu23.mjs` | «Qué sigue» y línea de avance en cada caso, compañero en solo lectura (sin registro ni cambio de título), responsable (cambio de título pendiente, error en línea, confirmación, reenvío, versiones y descarga), sinodal en la 2ª evaluación, baja sin formularios de cambio y 390 px sin scroll horizontal. |

Ambas suites borran los archivos que suben a `backend/uploads`.

## Módulo 3: alta del TT inscrito (73 verificaciones)

Misma base, API y variables que las anteriores. Modifica los datos: reinicia la
base y vuelve a correr los dos seeds antes de la corrida.

```bash
cd backend
node pruebas/trabajos-terminales.mjs                       # todas las secciones
SECCIONES=AB node pruebas/trabajos-terminales.mjs          # solo algunas
```

| Sección | Qué prueba |
|---|---|
| A | permisos del alta y de las consultas (401 y 403 por rol; no deja filas) |
| B | validaciones (400 y 404) |
| C | protocolos registrado, en evaluación, no aprobado, baja y ronda 2: 409 sin dejar fila |
| D | alta feliz: etapa, estado y periodo por defecto, equipo, director y sinodales heredados, bitácora, el protocolo no cambia |
| E | duplicados: segundo alta, otra etapa y TTR con un TT activo (409) |
| F | periodo indicado (literal), equipo de 3 y bloqueo por un integrante con TT activo en otro protocolo |
| G | «mi TT»: responsable y compañeros ven el del equipo, alumno sin TT recibe `[]`, otros roles 403 |
| H | listado de la CATT (incluye consulta), orden, filtros por periodo y etapa, combinados, 403 |
| I | tres altas simultáneas del mismo protocolo: solo una procede |

### Interfaz del Módulo 3 (27 verificaciones)

Necesita la API y Vite levantados y `psql` con las variables `PG*` apuntando a la
base de pruebas recién sembrada. Los TT que crea y el estado del protocolo que
modifica se deshacen al terminar.

```bash
cd frontend
PGHOST=localhost PGUSER=escatt PGPASSWORD=escatt_dev PGDATABASE=escatt_pruebas node e2e/trabajo-terminal.mjs
```

Cubre: sección ya sin «próximamente»; alta del TT individual y de un equipo con
periodo elegido de una lista cerrada (selector de aprobados sin TT, periodo del
protocolo y los dos siguientes, error junto al campo, error de la
API con el formulario abierto, queda en base y bitácora); filtros por periodo y
etapa; `catt_auxiliar` con alta y `catt_consulta` en solo lectura; el alumno ve
su TT (etapa, estado, periodo, equipo, director y sinodales), un compañero de
equipo ve el mismo, y sin TT hay estado vacío; docente sin rol CATT recibe
«Acceso denegado»; 390 px sin desborde horizontal.
