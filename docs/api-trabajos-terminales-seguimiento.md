# Seguimiento del TT y consulta para docentes (Módulo 3, parte 5)

Contrato de HU-M3-03 (grupo y profesor de seguimiento), HU-M3-04 (avances),
HU-M3-05 (calificación de seguimiento y asistencia) y HU-M3-11 (consulta de los
TT en curso para docentes). Complementa a `docs/api-trabajos-terminales.md`:
todo cuelga de `/api/trabajos-terminales`, con la misma autenticación y los
mismos errores (`{ "error": "…" }`; 400 datos inválidos, 403 sin permiso, 404 no
existe, 409 regla de negocio).

| Historia | Router (`backend/src/routes/`) | Tablas (`backend/src/db/index.js`) |
| --- | --- | --- |
| HU-M3-03 | `trabajos-terminales-seguimiento.js` | columnas de `trabajos_terminales` (`migrarSeguimientoTT`) |
| HU-M3-04 | `trabajos-terminales-avances.js` | `trabajos_terminales_avances` (`migrarAvancesTT`) |
| HU-M3-05 | `trabajos-terminales-calificaciones.js` | `trabajos_terminales_seguimiento` (`migrarCalificacionesSeguimientoTT`) |
| HU-M3-11 | `trabajos-terminales-consulta.js` | ninguna |

Las tres migraciones son funciones separadas e idempotentes (`IF NOT EXISTS`, la
restricción solo se agrega si falta); se probó correrlas dos veces sobre una
base del esquema anterior. La lógica compartida está en
`backend/src/lib/seguimiento-tt.js`.

## Ficha de TT: lo que se agrega

Toda ficha de TT (ver «Ficha de TT» en el otro documento) trae además:

```json
{
  "seguimiento": {
    "grupo": "5CM3",
    "profesor": { "id": 31, "nombre": "Patricia Elena Guzmán Rentería" },
    "asignado_en": "2026-12-14T08:30:00.000Z",
    "fecha_cierre": "2026-12-24",
    "captura_abierta": true
  },
  "avances_total": 2
}
```

`grupo` y `profesor` son `null` mientras el TT no tenga seguimiento asignado
(siempre van juntos: lo exige un CHECK de la base). `fecha_cierre` es el `fin` de
la etapa «calificaciones de seguimiento» del Calendario y `captura_abierta` dice
si todavía se puede capturar (ver HU-M3-05). El alumno también ve su grupo y su
profesor en `/mio`.

## HU-M3-03 · Grupo y profesor de seguimiento

Cada TT en curso (`ESTADOS_TT_ACTIVOS`) puede tener **un grupo** y **un profesor
de seguimiento**. El profesor es **cualquier docente con la cuenta activa**: puede
ser el director del equipo, un sinodal u otro docente. La pregunta abierta 4
sigue sin respuesta, así que la API no restringe ni impone ninguno de los dos
casos (el requisito de Bryan: «déjalo permitido en ambos casos»).

El grupo se guarda en mayúsculas y sin espacios, de 2 a 10 letras o números
(`5CM1`, `6CV2`); se aceptan claves cortas para no rechazar un grupo real que no
conocemos.

### `PUT /api/trabajos-terminales/:id/seguimiento`

Solo el Secretario Ejecutivo (`catt_ejecutivo`). Cuerpo:
`{ "grupo": "5CM1", "profesor_id": 31, "motivo": "…" }`.

- Primera asignación: **201**, el motivo es opcional.
- Cambiar una asignación ya hecha (grupo, profesor o ambos): **200**, el
  **motivo es obligatorio** (400 si falta; máximo 500 caracteres).
- 400: grupo inválido, `profesor_id` que no es un docente con cuenta activa.
- 404: el TT no existe. 409: el TT ya no está en curso (`baja`,
  `reprobado_incumplimiento`) o no hay cambios (mismo grupo y mismo profesor).
- Responde la ficha del TT. Bitácora: `asignar_seguimiento_tt` o
  `reasignar_seguimiento_tt`, con `grupo`, `profesor_id`, `motivo` y, al
  reasignar, `grupo_anterior` y `profesor_anterior_id`.

### `POST /api/trabajos-terminales/seguimiento/lote`

Solo el Secretario Ejecutivo. Cuerpo
`{ "tt_ids": [1, 2, 3], "grupo": "5CM1", "profesor_id": 31, "motivo": "…" }`
(máximo 50 TT; un id repetido se procesa una vez). Cada TT va en su propia
transacción y con las reglas de arriba, así que uno que falle (por ejemplo una
reasignación sin motivo) no detiene a los demás. Responde **200** con un solo
resultado:

```json
{
  "solicitados": 3,
  "asignados": [ { "…ficha…": "…" } ],
  "fallidos": [ { "tt_id": 2, "status": 400, "error": "El motivo de la reasignación es obligatorio" } ]
}
```

400 (sin tocar nada) si la lista está vacía, trae ids inválidos o más de 50, o si
el grupo o el profesor no son válidos. La bitácora de cada TT lleva `lote: true`.

### Otras rutas

- `GET /seguimiento/docentes` (solo `catt_ejecutivo`): docentes con cuenta
  activa que se pueden elegir (`id`, `nombre`, `academia`).
- `GET /seguimiento/mios` (solo `docente`): los TT en curso de los que la
  persona es profesor de seguimiento, ordenados por grupo. **Es lo que significa
  «el docente ve solo los TT de su grupo»**: nadie ve los de otro profesor.
- `GET /:id/seguimiento/historial` (solo la CATT): asignaciones y
  reasignaciones del TT, la más reciente primero (`reasignacion`, `en`, `por`,
  `grupo`, `profesor`, `grupo_anterior`, `profesor_anterior`, `motivo`). Sale de
  la bitácora, que es la historia de las asignaciones.

## HU-M3-04 · Avances

Reuniones de avance de un TT: fecha y observaciones. No bloquean nada (las
preguntas abiertas 11 sobre el mínimo de revisiones siguen sin resolverse): no
cambian el estado del TT ni condicionan la entrega o la validación.

- `POST /:id/avances` `{ "fecha": "AAAA-MM-DD", "observaciones": "…" }`: el
  **director o un sinodal** del TT (rol `docente`). Un docente sin relación con
  el TT recibe 404 (no se revela que existe); el resto de los roles, 403.
  Solo con el TT en curso (409). La fecha no puede ser futura; las observaciones
  son obligatorias (máximo 2000 caracteres). 201 con el avance.
- `PUT /:id/avances/:avanceId`: corrige una reunión. **Solo su autor**: otro
  docente, aunque sea el director o un sinodal del mismo TT, recibe 403. Solo con
  el TT en curso. Marca `editado_en`.
- `GET /:id/avances`: historial, el más reciente primero. Lo ven la CATT (los
  tres roles), los integrantes del equipo, los directores, los sinodales y el
  profesor de seguimiento del TT; cualquier otra persona recibe 404. Cada
  elemento: `id`, `fecha`, `observaciones`, `docente` (`id`, `nombre`, `rol`
  `director|sinodal|null`), `creado_en`, `editado_en` y `editable` (si es de
  quien consulta).

**Decisión sobre el alumno.** El equipo **sí** ve el historial completo,
observaciones incluidas, como pedía el requisito («en principio el equipo sí ve
el historial de avances»). No existen «observaciones internas» separadas en esta
historia. Si la CATT decide después que algo es solo para docentes, bastaría una
columna que lo marque; hoy no se inventó. El presidente de academia no ve
avances (su vista es de etapa, estado y presentación).

Bitácora: `registrar_avance_tt` y `editar_avance_tt` (con `fecha_anterior`).

## HU-M3-05 · Calificación de seguimiento y asistencia

Una calificación (0,0 a 10,0, un decimal) y una asistencia (entero de 0 a 100)
por alumno del equipo. **No se calcula la calificación semestral**: otra
historia.

- `GET /:id/calificaciones-seguimiento`: el profesor de seguimiento del TT y la
  CATT. Devuelve `{ tt_id, etapa, periodo, fecha_cierre, captura_abierta,
  alumnos: [{ alumno_id, nombre, boleta, calificacion, asistencia,
  actualizada_en }] }` con **todos** los integrantes (vacíos si no se ha
  capturado). Cualquier otra persona recibe 404.
  Los alumnos **no** la ven por esta ruta: las calificaciones se publican por
  otra vía, no se adelantan.
- `PUT /:id/calificaciones-seguimiento`
  `{ "calificaciones": [{ "alumno_id": 12, "calificacion": 8.5, "asistencia": 95 }] }`:
  solo el **profesor de seguimiento asignado** (403 a cualquier otra persona, el
  director incluido si no es el profesor; 404 si el TT no existe). Cada fila lleva
  calificación, asistencia o las dos; lo que no se manda no se toca. Acepta coma
  decimal y números como texto (`"9,5"`, `"100"`). Es **todo o nada**: una fila
  fuera de rango, con más de un decimal, no numérica, `null`, de un alumno que no
  es del equipo o repetida rechaza el envío completo con 400 y no guarda nada. El
  profesor anterior pierde el permiso en cuanto se reasigna el TT.

**Cierre de la captura.** La captura está abierta mientras el TT sigue en curso
(`ESTADOS_TT_ACTIVOS`) y **no haya pasado el último día (`fin`, inclusive) de la
etapa «calificaciones de seguimiento» del Calendario publicado del periodo del
TT**. Después, el `PUT` responde 409 («La captura de calificaciones de
seguimiento cerró el AAAA-MM-DD») y las calificaciones capturadas se siguen
leyendo. No se agregó ninguna fecha ni bandera propias: se lee la etapa que ya
publica el Secretario Ejecutivo, igual que la fecha límite de entrega. **Sin
etapa publicada para ese periodo no se bloquea** (`fecha_cierre: null`,
`captura_abierta: true`), por la misma razón que en la entrega: no se castiga a
nadie por una fecha que la CATT no ha publicado. Mover la fecha en el Calendario
abre o cierra la captura sin tocar código.

Bitácora: `capturar_seguimiento_tt`, una entrada por envío con `cambios` (por
alumno: valores anteriores y nuevos). Un envío que no cambia nada no genera
bitácora.

## HU-M3-11 · Consulta de los TT en curso para docentes

`GET /api/trabajos-terminales/consulta` (roles `docente` y
`presidente_academia`; solo lectura, no hay rutas de escritura). Devuelve los TT
en curso (todos menos `baja` y `reprobado_incumplimiento`) donde la persona es:

- **director** o **sinodal** del protocolo, o
- **presidente de la academia** a la que está turnado el protocolo
  (`academias.presidente_id` y `protocolos.academia_id`).

Cada elemento: `id`, `protocolo_id`, `titulo`, `etapa`, `periodo`, `estado`,
`integrantes`, `directores`, `sinodales`, `grupo`, `profesor_seguimiento`,
`avances_total`, `fecha_presentacion` y `roles` (`director`, `sinodal`,
`presidente_academia`; quien suma varios papeles aparece una sola vez con todos).
No trae documentos, bajas ni incumplimientos.

**Dato que falta: la fecha de presentación.** El requisito pide mostrarla «cuando
exista», pero la programación de las presentaciones es del Módulo 4 y todavía no
hay tabla ni columna de la que leerla. La respuesta incluye `fecha_presentacion`
siempre en `null` y la pantalla solo la muestra cuando venga un valor; cuando el
Módulo 4 la guarde, basta con llenar ese campo en `consulta`.

La CATT no usa esta ruta (403): su listado es `GET /api/trabajos-terminales`.

## Interfaz

| Quién | Dónde |
| --- | --- |
| CATT | «Trabajo Terminal»: columna **Seguimiento** (grupo, profesor, historial de asignaciones y avances plegados); el Secretario Ejecutivo además elige TT con casillas y usa «Asignar grupo y profesor (n)», o «Asignar/Reasignar» en un TT; filtro «Seguimiento: sin asignar». |
| Alumno | «Trabajo Terminal»: sección **Seguimiento** (grupo, profesor y reuniones de avance, solo lectura). |
| Docente | Inicio → «Trabajos terminales»: **Ver mis TT en curso** (`/panel/tt-consulta`: consulta y avances del director y los sinodales; el presidente de academia, solo lectura), **Ver mis TT dirigidos** (visto bueno, parte 4) y, si tiene un grupo, **Seguimiento de mis grupos** (`/panel/tt-seguimiento`: captura de calificación y asistencia). |

El texto «Próximamente podrás consultar Presentaciones aquí» se quitó del Inicio
del docente: la consulta de TT ya existe y Presentaciones sigue en la barra como
«Próximamente».
