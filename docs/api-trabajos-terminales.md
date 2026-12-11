# API de trabajos terminales inscritos (Módulo 3)

Contrato del backend de HU-M3-01 (alta del TT inscrito) y HU-M3-02 (consulta
del TT por el alumno y por la CATT). Vive en
`backend/src/routes/trabajos-terminales.js` y cuelga de
`/api/trabajos-terminales`. La tabla es `trabajos_terminales`
(`migrarTrabajosTerminales` en `backend/src/db/index.js`).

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
| `estado` | por ahora solo `inscrito`; los demás estados llegan con los módulos 3 y 4 |
| `alta_por`, `alta_en` | quién y cuándo dio el alta |

`UNIQUE (protocolo_id, etapa)`: un protocolo tiene como máximo un TT por etapa.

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
  "integrantes": [
    { "id": 12, "nombre": "María José Cornejo …", "boleta": "…", "carrera": "ISC", "es_responsable": true }
  ],
  "directores": [
    { "id": 30, "externo_id": null, "externo": false, "nombre": "Francisco Javier Cabañas Ortiz" }
  ],
  "sinodales": [{ "id": 28, "nombre": "Claudia Berenice Espinoza Tovar" }]
}
```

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
| 409 | el protocolo no está `aprobado`; algún integrante del equipo ya tiene un TT activo (en este protocolo o en otro); o ya existe una fila para ese protocolo y esa etapa |

El protocolo se bloquea (`FOR UPDATE`) durante el alta, así que dos altas
simultáneas del mismo equipo no pueden crear dos TT.

## `GET /api/trabajos-terminales/mio`

Solo `alumno`. Arreglo con los TT de los protocolos de los que la persona es
integrante (responsable o compañero), el más reciente primero. `[]` si todavía
no tiene ninguno. El filtro sale de la sesión: no hay parámetro para pedir el TT
de otra persona.

## `GET /api/trabajos-terminales`

`catt_ejecutivo`, `catt_auxiliar` y `catt_consulta` (solo lectura). Todos los
TT, el más reciente primero. Filtros opcionales por query string:

| Parámetro | Notas |
|---|---|
| `periodo` | coincidencia exacta con el texto guardado (`2026-2` no es lo mismo que `26-2`) |
| `etapa` | `TT-I`, `TT-II` o `TTR`; otro valor responde 400 |

## Pruebas

`backend/pruebas/trabajos-terminales.mjs` (ver `docs/pruebas.md`).
