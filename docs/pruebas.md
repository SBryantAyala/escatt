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
