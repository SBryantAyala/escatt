# API de trabajos terminales inscritos (Módulo 3)

Contrato del backend de HU-M3-01 (alta del TT inscrito, individual y por lote),
HU-M3-02 (consulta del TT por el alumno y por la CATT), HU-M3-12 (baja de un
TT) y, desde la parte 4, HU-M3-06 (entrega de la documentación), HU-M3-07
(validación de la CATT), HU-M3-08 (visto bueno del director), HU-M3-09 (etapas
del TT en el Calendario) y HU-M3-10 (vencimiento automático). Vive en
`backend/src/routes/trabajos-terminales.js` (alta, baja y consultas) y en
cuatro routers que se montan dentro de él, todos bajo
`/api/trabajos-terminales`: `trabajos-terminales-entrega.js`,
`trabajos-terminales-validacion.js`, `trabajos-terminales-visto-bueno.js` y
`trabajos-terminales-incumplimientos.js`. La tabla es `trabajos_terminales`
(`migrarTrabajosTerminales`, `migrarBajaTrabajosTerminales` y
`migrarEntregaDocumentosTT` en `backend/src/db/index.js`).

Desde la parte 5 el seguimiento del TT (grupo y profesor de seguimiento,
avances, calificación de seguimiento y la consulta para docentes) tiene su propio
documento: `docs/api-trabajos-terminales-seguimiento.md`. La ficha de TT trae
además `seguimiento` y `avances_total` (ver allí).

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
| `estado` | cualquiera de los 17 del modelo (ver «Estados»); el CHECK los declara todos |
| `alta_por`, `alta_en` | quién y cuándo dio el alta |
| `baja_motivo`, `baja_por`, `baja_en` | motivo, quién y cuándo dio la baja; solo con `estado = 'baja'` (el CHECK exige motivo y fecha) |
| `incumplimiento_motivo`, `incumplimiento_en` | por qué y cuándo venció la fecha límite (HU-M3-10) |
| `exento_vencimiento` | `true` cuando la CATT resolvió el caso (art. 59): el vencimiento ya no lo toca y se puede entregar aunque la fecha pasó |
| `resolucion_motivo`, `resolucion_por`, `resolucion_en` | la resolución de la CATT |

**La baja es un cambio de estado, nunca un borrado**: la fila se conserva con su
motivo. El índice único de `(protocolo_id, etapa)` es **parcial**
(`WHERE estado NOT IN ('baja', 'reprobado_incumplimiento')`): un protocolo tiene
como máximo un TT vigente por etapa, pero puede acumular varios que ya no
cuentan. `ESTADOS_TT_ACTIVOS = ["inscrito", "documentacion_entregada",
"listo_para_presentar"]`; **`baja` y `reprobado_incumplimiento` liberan la
etapa** (el equipo puede inscribirla de nuevo y el protocolo vuelve a «aprobados
sin TT»). La migración quita y vuelve a crear el CHECK de `estado` y el índice
solo si no están completos, así que se puede correr cualquier número de veces y
conserva las filas que ya existían.

### Estados

Módulo 3 mueve el TT así: `inscrito` → `documentacion_entregada` (el alumno
entrega) → `listo_para_presentar` (la CATT aprueba); de `documentacion_entregada`
regresa a `inscrito` si la CATT rechaza; de `inscrito` o
`documentacion_entregada` pasa a `reprobado_incumplimiento` si vence la fecha
límite; y a `baja` desde los tres estados activos. El CHECK declara además los
del Módulo 4 (`programado`, `en_evaluacion`, `calificacion_registrada`,
`aprobado`, `no_acreditado_ordinario`, `solicita_extraordinario`,
`evaluacion_extraordinaria`, `reprobado_definitivo`, `pendiente_documentos`,
`concluido`, `requiere_nuevo_protocolo`, `requiere_ttr`) para que ese módulo no
necesite otra migración; esta parte no los usa.

**Baja**: se permite en `inscrito`, `documentacion_entregada` y
`listo_para_presentar`. No se permite en `reprobado_incumplimiento`: ese caso se
resuelve con `resolver-incumplimiento`, no con una baja que escondería el
motivo (409 «Este TT ya no admite baja en su estado actual»).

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
  "fecha_limite_entrega": "2026-12-23",
  "puede_entregar": true,
  "plazo_extendido": false,
  "entregas_total": 0,
  "entrega": null,
  "incumplimiento": null,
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

`fecha_limite_entrega` es el `fin` de la etapa `entrega_reporte_acuse` del
Calendario **publicado** del mismo periodo del TT (`null` si no hay calendario
publicado o no trae esa etapa). Nunca se escribe en el código. `puede_entregar`
es `true` solo en `inscrito` y mientras `hoy <= fecha_limite_entrega` (fecha de
la CDMX), sin fecha publicada, o con `plazo_extendido`. `entrega` es la entrega
más reciente (`id`, `numero`, `estado` `pendiente|aprobada|rechazada`,
`subida_en`, `revisada_en`, `rechazo_motivo`, `reporte` y `acuse` con `nombre` y
`bytes`, y `vistos_buenos` con `docente_id`, `nombre` y `en`); `entregas_total`
cuenta todas. El alumno ve el motivo del rechazo, pero no el de la baja.
`incumplimiento` trae `{ motivo, en }` solo en `reprobado_incumplimiento`.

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

`GET /` y `GET /mio` corren el vencimiento (ver HU-M3-10) antes de leer.

## Etapas del TT en el Calendario (HU-M3-09)

El Calendario (HU-27, `backend/src/routes/calendario.js`) acepta seis etapas más, **opcionales**
(para publicar siguen bastando las nueve del protocolo) y sin orden impuesto
entre ellas ni respecto a las del protocolo: `publicacion_grupos`,
`entrega_reporte_acuse`, `calificaciones_seguimiento`,
`presentaciones_ordinarias`, `presentaciones_extraordinarias` y
`calificaciones_finales`. Solo `catt_ejecutivo` las edita, igual que el resto.

- `PUT /api/calendario/:periodo` (borrador) y `GET` las incluyen.
- `PATCH /api/calendario/:periodo/etapas/:etapa` con una etapa del TT, en un
  calendario **ya publicado**: la crea si no existe (bitácora
  `agregar_etapa_calendario`) o corrige sus fechas (`corregir_calendario`, con
  los valores anterior y nuevo). A diferencia de las del protocolo, se puede
  corregir aunque ya haya empezado (así se amplía la fecha límite), pero el
  `fin` no puede quedar en el pasado (400) y una etapa que ya terminó no se
  reabre (409).

## Entrega de la documentación (HU-M3-06)

`POST /api/trabajos-terminales/:id/entrega`: solo `alumno`, integrante del
equipo del TT. Multipart con dos campos de archivo, `reporte` (reporte final
firmado por los directores) y `acuse` (firmado por el jurado y el profesor de
seguimiento). No hay más campos.

Validación en el servidor, por archivo: obligatorio; no vacío; de hasta 10 MB
(`MAX_PDF_BYTES`); cabecera `%PDF-1.x` o `%PDF-2.x`; y `%%EOF` en el último
kilobyte (un PDF truncado se rechaza como dañado). El nombre y el tipo que manda
el navegador no cuentan. Los mensajes dicen cuál archivo falló.

Responde `201` con la ficha (`estado: "documentacion_entregada"`). Si el
periodo no tiene fecha límite publicada la entrega **no se bloquea**; la
respuesta trae `aviso` y la interfaz lo dice antes de subir. Bitácora:
`entregar_documentacion_tt`.

| Código | Cuándo |
|---|---|
| 400 | `id` inválido, falta un archivo, vacío, no es PDF, dañado o pasa de 10 MB |
| 401 / 403 | sin sesión / cualquier rol que no sea `alumno` |
| 404 | el TT no existe **o el alumno no es de ese equipo** (misma respuesta) |
| 409 | el TT no está en `inscrito`, o pasó la fecha límite del Calendario (mensaje con la fecha) |

La subida corre en una transacción con el TT bloqueado (`FOR UPDATE`): dos
integrantes que suben a la vez no crean dos entregas, y los archivos de la que
pierde se borran del disco.

**Dónde se guardan.** Los PDF van a disco, **fuera del repositorio** y de la base:
en el directorio de la variable `TT_DOCUMENTOS_DIR` (ver `backend/.env.example`);
si no existe se usa `backend/uploads/trabajos-terminales`, que `.gitignore` ya
excluye. En producción conviene una ruta absoluta fuera del árbol del proyecto y
con respaldo. Cada archivo se guarda como `<id del TT>-<uuid>.pdf` (permisos
0640): el nombre original no se usa para nada en disco. En
`trabajos_terminales_entregas` quedan solo los metadatos (nombre original,
tamaño, quién y cuándo). La base no guarda el contenido.

**Reentrega.** Cada subida es una fila de `trabajos_terminales_entregas` con
`numero` creciente. Si la CATT rechaza, el TT vuelve a `inscrito` y la nueva
entrega **reemplaza a la anterior como la vigente**, pero la rechazada, con su
motivo, y sus archivos se conservan en el historial.

`GET /api/trabajos-terminales/:id/entregas` devuelve el historial (más reciente
primero, con `subida_por`, `revisada_por`, motivo y vistos buenos) al equipo, a
los directores del TT y a la CATT; cualquier otra persona recibe 404.
`GET /api/trabajos-terminales/:id/entregas/:entregaId/(reporte|acuse)` descarga
el PDF (`application/pdf`, `nosniff`) con el mismo alcance. Un alumno ajeno al
equipo, otro docente o el administrador reciben 404, igual que si no existiera;
un archivo que falta en disco también es 404, sin revelar rutas.

## Validación de la CATT (HU-M3-07)

`POST /api/trabajos-terminales/:id/entregas/:entregaId/aprobar` y
`.../rechazar` (cuerpo `{ "motivo": "…" }`, obligatorio y de hasta 500
caracteres). **Solo `catt_ejecutivo`**: el auxiliar y consulta ven la
documentación y descargan los PDF, pero reciben 403 al validar.

- Aprobar: `documentacion_entregada` → `listo_para_presentar`. Bitácora
  `aprobar_documentacion_tt`.
- Rechazar: la entrega queda `rechazada` con su motivo y el TT regresa a
  `inscrito` (mientras el plazo siga vigente). Bitácora
  `rechazar_documentacion_tt`.
- Las dos guardan quién y cuándo (`revisada_por`, `revisada_en`) y corren el
  vencimiento antes de decidir.

409 si el TT ya no está en `documentacion_entregada`, si la entrega no es la
vigente o ya se resolvió (dos decisiones simultáneas: solo una procede), o si el
TT ya venció. 404 si el TT no existe.

## Visto bueno del director (HU-M3-08)

`GET /api/trabajos-terminales/dirigidos` (solo `docente`): los TT que dirige la
persona (sin los dados de baja), primero los que tienen la documentación
entregada. `POST /api/trabajos-terminales/:id/visto-bueno` (solo `docente`
**director de ese TT**; otro docente recibe 404): registra «Revisé y firmé el
reporte» sobre la entrega vigente (`trabajos_terminales_vistos_buenos`, una por
entrega y docente; bitácora `visto_bueno_director_tt`). Solo guarda quién y
cuándo: **no es una firma, no tiene validez legal, no guarda el documento ni
condiciona la validación de la CATT**. 409 si ya lo dio, si la entrega fue
rechazada o si el TT no tiene documentación entregada. El alumno y la CATT lo ven
en `entrega.vistos_buenos`; una entrega nueva empieza sin vistos buenos.

## Vencimiento automático (HU-M3-10)

Cuando la fecha límite del Calendario pasa y el TT sigue en `inscrito` o en
`documentacion_entregada` sin validar, pasa a `reprobado_incumplimiento`, con el
motivo «No se validó la documentación antes de la fecha límite de entrega
(AAAA-MM-DD)» en `incumplimiento_motivo` y en la bitácora
(`vencimiento_trabajo_terminal`, sin usuario y con `actor: "sistema"`).

La función es `vencerTTsIncumplidos({ hoy })` en
`backend/src/lib/vencimiento-tt.js`: una sola consulta atómica, **idempotente**
(una segunda corrida no cambia nada ni duplica la bitácora), que no toca
`listo_para_presentar`, `baja`, TT con `exento_vencimiento` ni periodos sin
fecha publicada. Corre al arrancar el servidor, cada `TT_VENCIMIENTO_MINUTOS`
(60 por omisión) y antes de `GET /`, `GET /mio`, `GET /dirigidos`,
`GET /incumplimientos` y de aprobar o rechazar. Las pruebas la importan y la
llaman directo (con `hoy` para simular otra fecha).

> **Hallazgo a revisar con la CATT.** Por el diseño pedido, una documentación que
> el alumno entregó a tiempo pero que la CATT no alcanzó a validar antes de la
> fecha límite también vence: la tardanza de la CATT puede reprobar al equipo.
> Está así por el texto de la historia; si se prefiere que el alumno que entregó
> a tiempo no venza, basta quitar `documentacion_entregada` de la consulta.

`GET /api/trabajos-terminales/incumplimientos` (personal de la CATT): los TT en
`reprobado_incumplimiento`, el más reciente primero.
`POST /api/trabajos-terminales/:id/resolver-incumplimiento` (**solo
`catt_ejecutivo`**, cuerpo `{ "motivo": "…" }`, hasta 500): resuelve un caso no
previsto (art. 59). El TT vuelve a `inscrito` con `exento_vencimiento = true`
(el alumno puede entregar aunque la fecha pasó y el vencimiento no lo vuelve a
tocar), queda la resolución en `resolucion_*` y en la bitácora
(`resolver_incumplimiento_tt`, `fundamento: "art. 59"`). 409 si el TT no está en
`reprobado_incumplimiento` o si el equipo ya tiene otro TT vigente de esa etapa
o de otra (no se pueden tener dos).

## Pruebas

`backend/pruebas/trabajos-terminales.mjs` (alta y consulta),
`backend/pruebas/trabajos-terminales-baja-lote.mjs` (baja, aprobados sin TT y
alta por lote) y `backend/pruebas/trabajos-terminales-entrega.mjs` (parte 4) y
`backend/pruebas/trabajos-terminales-seguimiento.mjs` (parte 5); ver
`docs/pruebas.md`.
