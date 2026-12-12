# API de trabajos terminales inscritos (Módulo 3)

Contrato del backend de HU-M3-01 (alta del TT inscrito, individual y por lote),
HU-M3-02 (consulta del TT por el alumno y por la CATT) y HU-M3-12 (baja de un
TT). Vive en
`backend/src/routes/trabajos-terminales.js` y cuelga de
`/api/trabajos-terminales`. La tabla es `trabajos_terminales`
(`migrarTrabajosTerminales` y `migrarBajaTrabajosTerminales` en
`backend/src/db/index.js`).

Todas las rutas requieren `Authorization: Bearer <token>`. Los errores son
siempre `{ "error": "texto legible" }` con el código HTTP correspondiente
(400 datos inválidos, 403 sin permiso, 404 no existe, 409 regla de negocio).

## Modelo

Un protocolo `aprobado` se vuelve un **TT inscrito** cuando la CATT da de alta
una etapa. Una fila de `trabajos_terminales` es una etapa de un protocolo:

| Columna | Notas |
|---|---|
| `protocolo_id` | protocolo de origen (`ON DELETE CASCADE`) |
| `etapa` | `TT-I`, `TT-II` o `TTR` |
| `periodo` | texto literal, mismo formato que el del protocolo (`2026-2`, `26-2`, `2027/1`); no se normaliza |
| `estado` | `inscrito` o `baja`; los demás estados llegan con los módulos 3 y 4 |
| `alta_por`, `alta_en` | quién y cuándo dio el alta |
| `baja_motivo`, `baja_por`, `baja_en` | motivo, quién y cuándo dio la baja; solo con `estado = 'baja'` (el CHECK exige motivo y fecha) |

**La baja es un cambio de estado, nunca un borrado**: la fila se conserva con su
motivo. El índice único de `(protocolo_id, etapa)` es **parcial**
(`WHERE estado <> 'baja'`): un protocolo tiene como máximo un TT vigente por
etapa, pero puede acumular varios en baja de la misma etapa. `baja` no cuenta
como estado activo (`ESTADOS_TT_ACTIVOS = ["inscrito"]`), así que un equipo con
su TT en baja puede inscribir uno nuevo.

**Equipo, directores y sinodales no se copian**: la ficha los lee del protocolo
en cada consulta, así que un cambio de director aprobado (RN-TT-04) se ve en el
TT sin sincronizar nada.

## Ficha de TT

Todas las rutas responden con esta forma, o un arreglo de ella.

```json
{
  "id": 1,
  "protocolo_id": 5,
  "titulo": "Análisis de series de tiempo para consumo energético",
  "etapa": "TT-I",
  "periodo": "2026-2",
  "estado": "inscrito",
  "alta_en": "2026-12-11T20:15:00.000Z",
  "baja": null,
  "integrantes": [
    { "id": 12, "nombre": "María José Cornejo …", "boleta": "…", "carrera": "ISC", "es_responsable": true }
  ],
  "directores": [
    { "id": 30, "externo_id": null, "externo": false, "nombre": "Francisco Javier Cabañas Ortiz" }
  ],
  "sinodales": [{ "id": 28, "nombre": "Claudia Berenice Espinoza Tovar" }]
}
```

`baja` es `null` mientras el TT no esté en baja. En baja trae
`{ "motivo": "…", "en": "<fecha>", "por": "Nombre de quien la dio" }`; al
alumno (`/mio`) solo le llega `{ "en": "<fecha>" }`, sin motivo ni autor.

`integrantes` y `directores` tienen la misma forma que en la ficha de
protocolo (ver `docs/api-protocolos.md`): el responsable va primero y un
director externo va después de los docentes. `sinodales` trae solo `id` y
`nombre`.

## `POST /api/trabajos-terminales`

Da de alta el TT inscrito de un protocolo aprobado. Solo `catt_ejecutivo` y
`catt_auxiliar`. Cuerpo JSON:

| Campo | Obligatorio | Notas |
|---|---|---|
| `protocolo_id` | sí | entero positivo |
| `etapa` | no | `TT-I` (por defecto), `TT-II` o `TTR` |
| `periodo` | no | por defecto el del protocolo; si se indica debe cumplir `^[0-9]{2}([0-9]{2})?[-/][12]$` y se guarda literal |

Responde `201` con la ficha. El alta se registra en la bitácora
(`alta_trabajo_terminal`, entidad `trabajos_terminales`, detalle con
`protocolo_id`, `etapa` y `periodo`). No modifica el protocolo.

| Código | Cuándo |
|---|---|
| 400 | `protocolo_id`, `etapa` o `periodo` inválidos |
| 403 | cualquier otro rol (alumno, docente, `catt_consulta`, `admin_sistema`) |
| 404 | el protocolo no existe |
| 409 | el protocolo no está `aprobado`; algún integrante del equipo ya tiene un TT activo (en este protocolo o en otro); o ya hay un TT vigente (no en baja) para ese protocolo y esa etapa |

El protocolo se bloquea (`FOR UPDATE`) durante el alta, así que dos altas
simultáneas del mismo equipo no pueden crear dos TT.

## `POST /api/trabajos-terminales/:id/baja`

Da de baja un TT. Solo `catt_ejecutivo` y `catt_auxiliar`. Cuerpo JSON:

| Campo | Obligatorio | Notas |
|---|---|---|
| `motivo` | sí | texto, se recorta; hasta 500 caracteres |

Responde `200` con la ficha (`estado: "baja"` y `baja` con motivo, fecha y
autor). La fila no se borra. Se registra en la bitácora
(`baja_trabajo_terminal`, entidad `trabajos_terminales`, detalle con
`protocolo_id`, `etapa`, `estado_anterior` y `motivo`). Después el equipo puede
dar de alta de nuevo esa etapa y el protocolo vuelve a la lista de aprobados
sin TT.

| Código | Cuándo |
|---|---|
| 400 | `id` inválido, motivo vacío, que no es texto o de más de 500 caracteres |
| 403 | cualquier otro rol, incluido `catt_consulta` |
| 404 | el TT no existe |
| 409 | el TT ya está en baja (no se cambia el motivo ni el autor) |

## `GET /api/trabajos-terminales/aprobados-sin-tt`

`catt_ejecutivo`, `catt_auxiliar` y `catt_consulta` (solo lectura). Los
protocolos `aprobado` que no tienen ningún TT fuera de baja, ordenados por
título; alimenta la lista y el contador «Aprobados sin TT (N)». N es la
longitud del arreglo. Cada elemento:

```json
{
  "protocolo_id": 5,
  "titulo": "Análisis de series de tiempo para consumo energético",
  "periodo": "2026-2",
  "integrantes": [{ "id": 12, "nombre": "…", "boleta": "…", "carrera": "ISC", "es_responsable": true }],
  "directores": [{ "id": 30, "externo_id": null, "externo": false, "nombre": "…" }]
}
```

`periodo` es el del protocolo (el sugerido para el alta). La lista no revisa si
un integrante ya tiene un TT activo en otro protocolo: esa regla la aplica el
alta y aparece como fallido del lote.

## `POST /api/trabajos-terminales/lote`

Da de alta varios protocolos aprobados con la misma etapa y el mismo periodo.
Solo `catt_ejecutivo` y `catt_auxiliar`. Cuerpo JSON:

| Campo | Obligatorio | Notas |
|---|---|---|
| `protocolo_ids` | sí | lista de 1 a 50 enteros positivos; un id repetido se procesa una vez |
| `etapa` | no | como en el alta individual (`TT-I` por defecto) |
| `periodo` | no | como en el alta individual; si falta, cada protocolo usa el suyo |

Cada protocolo va en **su propia transacción** y con las mismas reglas del alta
individual (misma función, `darAltaTT`): uno que falle no detiene a los demás.
Los protocolos se procesan en el orden recibido, así que dos protocolos que
comparten un alumno no se pueden dar de alta en el mismo lote (el segundo
falla). Responde `200` aunque haya fallidos (incluso si todos lo son):

```json
{
  "solicitados": 4,
  "creados": [ { "id": 7, "protocolo_id": 1, "…": "ficha completa" } ],
  "fallidos": [
    { "protocolo_id": 999999, "status": 404, "error": "El protocolo no existe" },
    { "protocolo_id": 6, "status": 409, "error": "Solo se puede dar de alta el TT de un protocolo aprobado" }
  ]
}
```

`status` es el código que habría tenido el alta individual de ese protocolo
(404 o 409); un error inesperado se reporta como `500` con un texto genérico y
queda en el log del servidor. Cada alta del lote escribe su propia entrada de
bitácora (`alta_trabajo_terminal`) con el actor y `lote: true` en el detalle.

| Código | Cuándo |
|---|---|
| 400 | lista vacía, que no es lista o de más de 50, algún id que no es entero positivo, `etapa` o `periodo` inválidos (no se procesa nada) |
| 403 | cualquier otro rol |

## `GET /api/trabajos-terminales/mio`

Solo `alumno`. Arreglo con los TT de los protocolos de los que la persona es
integrante (responsable o compañero), el más reciente primero. `[]` si todavía
no tiene ninguno. Incluye los TT en baja (sin motivo ni autor). El filtro sale de la sesión: no hay parámetro para pedir el TT
de otra persona.

## `GET /api/trabajos-terminales`

`catt_ejecutivo`, `catt_auxiliar` y `catt_consulta` (solo lectura). Todos los
TT, incluidos los que están en baja, el más reciente primero. Filtros
opcionales por query string:

| Parámetro | Notas |
|---|---|
| `periodo` | coincidencia exacta con el texto guardado (`2026-2` no es lo mismo que `26-2`) |
| `etapa` | `TT-I`, `TT-II` o `TTR`; otro valor responde 400 |

## Pruebas

`backend/pruebas/trabajos-terminales.mjs` (alta y consulta) y
`backend/pruebas/trabajos-terminales-baja-lote.mjs` (baja, aprobados sin TT y
alta por lote); ver `docs/pruebas.md`.
