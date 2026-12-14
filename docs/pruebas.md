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

### Entrega y validación de la documentación del Módulo 3 (200 verificaciones)

`backend/pruebas/trabajos-terminales-entrega.mjs` también parte de una base
recién sembrada y necesita las variables `PG*` (importa y llama directo
`vencerTTsIncumplidos`). Crea calendarios (`2026-2`, `2027-1`, `2027-2`), TT,
entregas y PDF de prueba; todo se deshace en el `finally`, incluidos los
archivos del disco, los calendarios y los estados de protocolo. Se puede repetir
sobre la misma base.

```bash
cd backend
node pruebas/trabajos-terminales-entrega.mjs
SECCIONES=CE node pruebas/trabajos-terminales-entrega.mjs   # solo algunas
```

| Sección | Qué prueba |
|---|---|
| A | etapas del TT en el Calendario: roles, etapa inventada, fechas inválidas, repetida, publicar con y sin ellas, orden de lectura, agregar y corregir tras publicar (incluida una etapa que ya empezó), fin en el pasado (400), etapa terminada (409), bitácora |
| B | el CHECK acepta los 17 estados y rechaza uno inventado; `inscrito`, `documentacion_entregada` y `listo_para_presentar` siguen activos (409 e índice único); `reprobado_incumplimiento` y `baja` liberan la etapa |
| C | subida: 401/403/404 por rol y por equipo ajeno, sin archivo, vacío, texto disfrazado de PDF, ZIP, PDF truncado y de más de 10 MB; entrega válida (archivos en disco con el mismo contenido, nombre aleatorio, bitácora); reentrega 409; compañero de equipo; dos subidas simultáneas |
| D | fecha límite: sin calendario avisa y no bloquea, después de la fecha 409, el último día todavía se entrega, mover la fecha en el Calendario cambia el resultado sin tocar código |
| E | validación: solo el ejecutivo (403 al auxiliar, consulta, docente, alumno y administrador), motivo vacío o de más de 500, entrega que no es la vigente, rechazo y reentrega con historial intacto y archivos conservados, aprobar y volver a aprobar, aprobar y rechazar a la vez |
| F | descarga: 401, quién sí (CATT, equipo, director) y quién no (alumno ajeno, otro docente, administrador: 404), archivo que falta en disco sin revelar rutas, entrega de otro TT |
| G | visto bueno: solo el director del TT, `/dirigidos`, no cambia el estado, segundo visto bueno 409, entrega rechazada y entrega nueva sin vistos buenos |
| H | vencimiento: `inscrito` y `documentacion_entregada` vencen, `listo_para_presentar`, sin fecha y dentro del plazo no; bitácora con actor «sistema»; idempotencia; parámetro `hoy`; se dispara al listar y en `/mio`; aprobar tras vencer 409; lista de incumplimientos; la etapa queda libre |
| I | resolver un caso (art. 59): solo el ejecutivo, motivo, otro TT activo del equipo (409), el TT vuelve a inscrito con plazo extendido, se puede entregar y validar, el vencimiento ya no lo toca |
| J | baja en `documentacion_entregada` y `listo_para_presentar` (200), no en `reprobado_incumplimiento` (409), el alumno sigue sin ver el motivo de la baja |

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

### Entrega y validación de la documentación en la interfaz (54 verificaciones)

`frontend/e2e/trabajo-terminal-entrega.mjs`. Mismos requisitos que las demás
pruebas de interfaz (API y Vite levantados, `psql` con las variables `PG*`, base
recién sembrada; la API necesita escribir en su carpeta de documentos). Crea los
calendarios `2026-2` y `2027-1` con etapas del TT y dos TT, y al terminar borra
todo, incluidos los PDF de prueba y los archivos de la carpeta de documentos.

```bash
cd frontend
PGHOST=localhost PGUSER=escatt PGPASSWORD=escatt_dev PGDATABASE=escatt_pruebas node e2e/trabajo-terminal-entrega.mjs
```

Cubre: etapas del TT en el Calendario (encabezado «Trabajo Terminal», nota,
etapas sin fechas que se agregan después de publicar); la alumna entrega
(fecha límite leída del Calendario, errores por campo, un archivo que no es PDF
se rechaza sin guardar nada, entrega válida, archivos en disco, bitácora); el
director marca su visto bueno desde su Inicio; auxiliar y consulta ven y
descargan, pero no aprueban ni rechazan; el Secretario Ejecutivo descarga,
rechaza (sin motivo se bloquea), la alumna ve el motivo y reentrega con el
historial de dos entregas, y la CATT aprueba (TT listo para presentar); fecha
límite vencida (se corre el vencimiento al consultar, motivo con actor sistema,
sin «Dar de baja»), resolución con motivo y la alumna puede entregar; 390 px sin
desborde en la alumna (rechazo, historial, incumplimiento), la CATT, el director
y el Calendario. Guarda 18 capturas numeradas.

### Seguimiento del TT y consulta para docentes (205 verificaciones)

`backend/pruebas/trabajos-terminales-seguimiento.mjs` (parte 5) también parte de
una base recién sembrada y necesita las variables `PG*`. Crea calendarios
(`2028-1`, `2028-2`, `2029-1`), tres TT, avances, calificaciones y bitácora, y
cambia temporalmente el estado y la academia de algunos protocolos; todo se
deshace en el `finally`. Se puede repetir sobre la misma base.

```bash
cd backend
node pruebas/trabajos-terminales-seguimiento.mjs
SECCIONES=EF node pruebas/trabajos-terminales-seguimiento.mjs   # solo algunas
```

| Sección | Qué verifica |
| --- | --- |
| A | migración (columnas, tablas y CHECK: un grupo sin profesor no cabe, la base rechaza calificaciones y asistencias fuera de rango) y bloque `seguimiento` de la ficha |
| B | HU-M3-03: solo el ejecutivo asigna (403 al auxiliar, consulta, docente, administrador y alumno), grupo en mayúsculas, el director puede ser el profesor y otro docente también, reasignar exige motivo y queda en bitácora con lo anterior, historial, docentes elegibles (una cuenta revocada no aparece ni se puede asignar), estados que sí y no admiten asignación, «mis grupos» solo trae los TT del profesor |
| C | asignación por lote: permisos, listas vacías, inválidas y de más de 50, un solo resultado con asignados y fallidos (el ya asignado pide motivo sin detener a los demás, un TT inexistente, un id repetido), reasignación por lote con motivo, repetir el lote |
| D | HU-M3-04: quién registra (director y sinodal sí; ejecutivo, auxiliar, alumno y administrador 403; un docente sin relación y el presidente 404), fecha futura o inválida, observaciones vacías o largas, historial por rol, nadie edita la reunión de otro docente (ni otro sinodal), edición propia con bitácora, no cambian el estado, TT en baja solo lectura |
| E | HU-M3-05: quién ve y quién captura (el director que no es profesor no), rangos y decimales, coma decimal, extremos 0 y 10, todo o nada, solo lo que cambió entra a la bitácora, no se borra lo que no se manda, el profesor anterior pierde el permiso, no hay calificación semestral |
| F | cierre: el último día todavía se captura, pasado el cierre 409 y se sigue leyendo, sin etapa publicada no se bloquea, TT en baja o incumplimiento 409 |
| G | HU-M3-11: director, sinodal y presidente de academia, docente sin relación, papeles combinados en una sola fila, protocolo turnado a otra academia, TT que ya no están en curso, `fecha_presentacion` presente y `null`, solo lectura |

### Seguimiento del TT en la interfaz (71 verificaciones)

`frontend/e2e/trabajo-terminal-seguimiento.mjs`. Mismos requisitos que las demás
pruebas de interfaz (API y Vite levantados, `psql` con las variables `PG*`, base
recién sembrada). Crea el calendario `2026-2` con la etapa «calificaciones de
seguimiento» y tres TT; al terminar borra todo y restaura los protocolos.

```bash
cd frontend
PGHOST=localhost PGUSER=escatt PGPASSWORD=escatt_dev PGDATABASE=escatt_pruebas node e2e/trabajo-terminal-seguimiento.mjs
```

Cubre: el Secretario Ejecutivo elige tres TT y les asigna grupo y profesor en un
solo envío (grupo en mayúsculas, un solo aviso, bitácora), reasigna uno con
motivo y ve el historial; auxiliar y consulta ven el grupo pero no asignan; el
director registra, corrige y ve su reunión, un sinodal no puede editar la de
otro, la presidenta de la academia solo lee; el profesor captura calificación y
asistencia (fuera de rango y más de un decimal se bloquean sin guardar, coma
decimal, persiste) y al pasar el cierre ya no hay campos; el alumno ve su grupo
y las reuniones pero no la calificación; el Inicio docente ya no dice
«próximamente»; 390 px sin desborde en CATT, director, profesor, alumno e Inicio.
Guarda 13 capturas numeradas.
