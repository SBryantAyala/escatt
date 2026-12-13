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

### Baja y alta por lote del Módulo 3 (83 verificaciones)

`backend/pruebas/trabajos-terminales-baja-lote.mjs` es independiente de la
anterior y también parte de una base recién sembrada (no la corras en la misma
base donde ya corrió `trabajos-terminales.mjs`, porque espera que no haya TT).

```bash
cd backend
node pruebas/trabajos-terminales-baja-lote.mjs
SECCIONES=CD node pruebas/trabajos-terminales-baja-lote.mjs   # solo algunas
```

| Sección | Qué prueba |
|---|---|
| A | permisos de la baja, del lote y de aprobados sin TT (401 y 403 por rol; `catt_consulta` solo lee la lista) |
| B | aprobados sin TT: solo aprobados, orden por título, equipo y directores |
| C | baja: validaciones (id, motivo vacío, no texto, más de 500), 404, baja feliz con motivo, actor y fecha, bitácora, baja repetida (409), la fila no se borra, el alumno no ve el motivo, el protocolo vuelve a la lista |
| D | alta tras la baja de la misma etapa, índice único parcial y CHECK de la tabla, varias bajas de la misma etapa |
| E | lote con válidos, inexistente, no aprobado, con TT activo y repetido; bitácora por alta; periodo propio o literal; lote del auxiliar; alumno compartido entre dos protocolos del lote |
| F | lote vacío, sin lista, ids inválidos, etapa y periodo inválidos, 51 protocolos (400) y 50 (200) |
| G | altas simultáneas del mismo protocolo, por lote e individual: solo una procede |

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
API con el formulario abierto, queda en base y bitácora; el selector lee la
lista de `aprobados-sin-tt`); filtros por periodo y
etapa; `catt_auxiliar` con alta y `catt_consulta` en solo lectura; el alumno ve
su TT (etapa, estado, periodo, equipo, director y sinodales), un compañero de
equipo ve el mismo, y sin TT hay estado vacío; docente sin rol CATT recibe
«Acceso denegado»; 390 px sin desborde horizontal.

### Alta por lote y baja de TT en la interfaz (40 verificaciones)

Mismos requisitos que la prueba anterior (API y Vite levantados, `psql` con las
variables `PG*` y la base recién sembrada). Para tener varios aprobados sin TT
aprueba por SQL los protocolos 1, 2 y el de equipo; al terminar borra los TT y la
bitácora que creó y deja los protocolos con su estado y academia originales.

```bash
cd frontend
PGHOST=localhost PGUSER=escatt PGPASSWORD=escatt_dev PGDATABASE=escatt_pruebas node e2e/trabajo-terminal-baja-lote.mjs
```

| Sección | Qué prueba |
|---|---|
| A | el bloque «Aprobados sin TT (N)» va antes del listado, con contador, tabla, etapa, periodo (lista cerrada con «El de cada protocolo»), botón deshabilitado con 0 elegidos y el formulario individual como respaldo |
| B | alta de dos protocolos por lote con periodo elegido: un solo aviso, el listado y el contador se actualizan, queda en base y en bitácora como lote |
| C | lote con una falla (un protocolo deja de estar aprobado): un aviso con «Se dieron de alta 1 de 2» y el título que falló |
| D | con 0 pendientes desaparece el bloque y queda el mensaje; el formulario individual sigue |
| E | baja: diálogo con «Volver» y «Dar de baja», motivo obligatorio sin llamar a la API, «Volver» no cambia nada, baja con motivo, etiqueta «Baja», motivo plegado en «Ver motivo», base y bitácora, el protocolo vuelve a los aprobados sin TT |
| F | `catt_auxiliar` da de baja y ve el bloque; `catt_consulta` no ve botones, bloque ni columna «Acciones» |
| G | el alumno ve su TT en baja («Baja el …») sin el motivo interno |
| H | 390 px sin desborde horizontal y sin errores de consola |
