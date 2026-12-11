# API de protocolos (Módulo 2)

Contrato del backend de HU-18, HU-19, HU-20, HU-21 y HU-23 (corregir y
reenviar), y el esquema sobre el que se construyen HU-22, HU-24 y HU-25. Todo vive en
`backend/src/routes/protocolos.js` y cuelga de `/api/protocolos`.

Todas las rutas requieren `Authorization: Bearer <token>`. Los errores son
siempre `{ "error": "texto legible" }` con el código HTTP correspondiente
(400 datos inválidos, 403 sin permiso, 404 no existe, 409 regla de negocio).

## Datos de prueba

```bash
cd backend
node scripts/seed-demo-usuarios.js
node scripts/seed-demo-protocolos.js
```

| Quién | Correo | Contraseña | Para probar |
|---|---|---|---|
| Alumno elegible sin protocolo | `jonathan.salazar@alumno.ipn.mx` | `AlumnoDemo1` | HU-18 (registrar) |
| Secretario Ejecutivo | `karla.islas@ipn.mx` | `PersonalDemo1` | HU-19 (turnar) |
| Presidenta de Ing. de Software | `mriverad@ipn.mx` | `DocenteDemo1` | HU-20 (sinodales) |
| Presidenta de Ciencias de la Computación | `sandra.diaz@ipn.mx` | `DocenteDemo1` | HU-20 |
| Sinodal con una evaluación pendiente | `gabriela.rincon@ipn.mx` | `DocenteDemo1` | HU-21 (evaluar) |
| Sinodal que ya evaluó (aprobó uno, rechazó otro) | `hector.zuniga@ipn.mx` | `DocenteDemo1` | HU-21 (consulta) |
| Director (y Consulta CATT) | `francisco.cabanas@ipn.mx` / `rosamaria.beltran@ipn.mx` | `DocenteDemo1` / `PersonalDemo1` | HU-25 / consulta |
| Responsable de un protocolo no aprobado | `sebastian.dominguez@alumno.ipn.mx` | `AlumnoDemo1` | HU-23 (corregir y reenviar) |
| Compañera de ese equipo (solo lectura) | `renata.ochoa@alumno.ipn.mx` | `AlumnoDemo1` | HU-23 |
| Responsable de un protocolo en 2ª evaluación | `emmanuel.barrera@alumno.ipn.mx` | `AlumnoDemo1` | HU-23 (ronda 2) |
| Sinodal que vuelve a evaluar en la ronda 2 | `arturo.delgado@ipn.mx` | `DocenteDemo1` | HU-23 |
| Alumno con un protocolo dado de baja | `andres.villalobos@alumno.ipn.mx` | `AlumnoDemo1` | HU-23 (baja) |

El seed deja un protocolo en cada estado: dos `registrado` sin Academia, uno
`registrado` turnado a Ing. de Software sin sinodales, uno `en_evaluacion`
(un sinodal ya evaluó), uno `aprobado`, uno `no_aprobado` con observaciones
(equipo de 2), uno `en_evaluacion` en la ronda 2 (con historial de la ronda 1
y sus dos versiones) y uno en `baja`. Las versiones sembradas no tienen
documento.

## Ficha de protocolo

Todas las rutas (salvo `/candidatos-director` y `/companeros/validar`) responden con
esta forma, o un arreglo de ella. Después de cualquier escritura, el frontend
puede reemplazar la fila con la respuesta tal cual.

```json
{
  "id": 7,
  "titulo": "Mi TT",
  "resumen": "Objetivo…",
  "periodo": "2026-2",
  "estado": "registrado",
  "ronda": 1,
  "creado_en": "2026-10-14T19:54:25.918Z",
  "tiene_visto_bueno": true,
  "alumno": { "id": 12, "nombre": "Jonathan Uriel Salazar Nava", "boleta": "2021630074", "carrera": "ISC" },
  "integrantes": [
    { "id": 12, "nombre": "Jonathan Uriel Salazar Nava", "boleta": "2021630074", "carrera": "ISC", "es_responsable": true },
    { "id": 15, "nombre": "Emmanuel Rodrigo Barrera Solís", "boleta": "2020630156", "carrera": "IIA", "es_responsable": false }
  ],
  "directores": [
    { "id": 30, "externo_id": null, "externo": false, "nombre": "Francisco Javier Cabañas Ortiz" },
    { "id": null, "externo_id": 5, "externo": true, "nombre": "Mariana Soto Reyes", "institucion": "UNAM" }
  ],
  "academia": { "id": 2, "nombre": "Academia de Ingeniería de Software", "color": "…", "icono": "…" },
  "academia_asignada_en": "2026-10-14T19:55:01.000Z",
  "sinodales": [{ "id": 28, "nombre": "Claudia Berenice Espinoza Tovar", "evaluo": false }],
  "versiones": [],
  "observaciones_anteriores": []
}
```

- `estado`: `registrado` → `en_evaluacion` → `aprobado` | `no_aprobado`; uno
  `no_aprobado` puede volver a `en_evaluacion` una vez (HU-23) y, si vuelve a
  salir no aprobado, pasa a `baja` (terminal).
- `ronda`: `1` al registrarse; `2` tras corregir y reenviar (HU-23).
- `versiones` y `observaciones_anteriores`: ver HU-23. La respuesta de
  `/por-evaluar` (sinodal) no trae `observaciones_anteriores`.
- **Equipo:** el TT lo desarrolla uno o más alumnos (Art. 4: "preferentemente en
  equipo"). `integrantes` los lista a todos, con el **responsable primero**; las
  pantallas deben mostrar a todos, no solo a `alumno`. `alumno` es el
  responsable (quien registra el protocolo y envía las solicitudes de cambio)
  y se conserva por compatibilidad; `es_responsable` se calcula de él. Un
  protocolo individual tiene un solo integrante.
- `academia` es `null` hasta que se turna (HU-19).
- `sinodales` es `[]` hasta que el Presidente los asigna (HU-20).
- `directores` mezcla docentes y directores externos (ver "Directores
  externos"). En un docente `id` es su id de usuario y `externo` es `false`;
  en un externo `id` es `null`, `externo` es `true` y su identificador es
  `externo_id`. Para saber si alguien es director de la persona en sesión
  compara `id` solo cuando `externo` sea `false`.

## HU-18 — Registrar protocolo (alumno)

### `GET /api/protocolos/candidatos-director`
Solo alumnos. Docentes activos para el selector de director(es).
```json
[{ "id": 30, "nombre": "Francisco Javier Cabañas Ortiz", "academia_id": 3, "academia": "Academia de Sistemas Distribuidos" }]
```

### `POST /api/protocolos`
Solo alumnos. **multipart/form-data** (con `api()` de `lib/api.js`, pasa un `FormData`):

| Campo | Obligatorio | Notas |
|---|---|---|
| `titulo` | sí | máx. 300 caracteres |
| `resumen` | sí | resumen/objetivo, máx. 5000 |
| `directores` | sí | 1 o 2 ids de docente: campo repetido, `"[1,2]"` o `"1,2"` |
| `directores_externos` | no | 1 id de `directores_externos` como máximo, mismo formato |
| `visto_bueno` | sí | constancia del visto bueno, PDF/JPG/PNG, máx. 10 MB |
| `integrantes` | no | correos de los compañeros de equipo: campo repetido, `"[\"a@…\"]"` o `"a@…,b@…"`. Quien registra es el responsable y no se incluye |

Nota (Art. 35 y 49 del Documento Rector): entre `directores` y
`directores_externos` suman 1 o 2, al menos uno es docente de ESCOM y hay a
lo más un externo. La tabla no guarda un orden: en `directores` el externo
siempre va **después** de los docentes, así que nunca se muestra como primer
director. Un externo se registra antes con `POST /api/directores-externos`, o
se elige uno ya registrado.

`201` con la ficha. Errores:
- `409` si la elegibilidad del periodo más reciente del alumno no es `elegible`.
- `409` si ya tiene (o forma parte de) un protocolo `registrado`, `en_evaluacion` o `aprobado`.
- `409` si tiene (o forma parte de) un protocolo `no_aprobado` en la ronda 1, que
  todavía se puede corregir y reenviar (HU-23): «Tu protocolo no aprobado todavía
  se puede corregir y reenviar; no puedes registrar otro mientras tanto». Uno en
  `baja` no lo impide.
- `400` si faltan campos, el total entre `directores` y `directores_externos` no es 1 o 2, no hay ningún docente, hay más de un externo, algún docente no está activo o el externo no existe.
- Compañeros: `400` si un correo es inválido o es el propio, o si hay más de `MAX_INTEGRANTES` alumnos contando al responsable (hoy 4, constante en `lib/equipo.js`; el cliente aún no confirma el máximo). `409` si algún compañero no tiene cuenta de alumno activa, no es `elegible` en el **periodo del protocolo** (el de la elegibilidad del responsable) o ya está en un protocolo vigente o en uno `no_aprobado` de la ronda 1. El mensaje es el mismo para todos los motivos, para no revelar la elegibilidad ni los protocolos de otro alumno. Se valida dentro de la transacción con las filas del equipo bloqueadas.
- Los compañeros quedan en el equipo sin confirmar; pueden salirse con `DELETE /api/protocolos/:id/integrantes/yo` mientras el protocolo siga `registrado`.

> Pendiente (HU-27): validar la ventana de registro con el Calendario de la CATT.

### `POST /api/protocolos/companeros/validar`
Solo alumnos. Body JSON `{ "correo": "…" }`. Comprueba, antes de registrar, que
el compañero puede entrar al equipo (mismas reglas de arriba, con el periodo
de quien pregunta) y responde `{ "correo", "nombre", "carrera" }` para
confirmarlo en pantalla (sin boleta). `400` si el correo es inválido o es el
propio; `409` si quien pregunta no puede registrar un protocolo, o con el
mensaje genérico de arriba si el compañero no puede entrar.

### `DELETE /api/protocolos/:id/integrantes/yo`
Solo alumnos. Un compañero se sale del equipo (no confirmó al ser agregado).
`204`. `409` si es el responsable o si el protocolo ya no está `registrado`;
`404` si no existe el protocolo o no es integrante. Queda en la bitácora
(`salir_equipo_protocolo`).

### `GET /api/protocolos/mio`
Solo alumnos. Los protocolos de los que es integrante (responsable o
compañero), el más reciente primero (para ver el estado).

## HU-19 — Turnar a Academia (Secretario Ejecutivo)

### `GET /api/protocolos?academia=sin_asignar`
Lista para la pantalla de HU-19. Filtros (combinables):
- `academia`: `sin_asignar` o un id de academia.
- `estado`: `registrado`, `en_evaluacion`, `aprobado`, `no_aprobado`, `baja`.

Quién puede: personal CATT y admin (todos los protocolos). Un Presidente de
Academia solo recibe los de **su** academia (ignora `academia`). Cualquier
otro, `403`. Orden: el más antiguo primero (cola de trabajo).

Para el selector de academias usa `GET /api/academias` (solo devuelve activas).

### `PATCH /api/protocolos/:id/academia`
Solo `catt_ejecutivo`. Body JSON `{ "academia_id": 2 }` → ficha.
- Sirve para turnar y para corregir, **mientras** el protocolo esté
  `registrado` y sin sinodales; si no, `409`.
- `404` si la academia no existe; `409` si está inactiva.
- La base rechaza que un protocolo salga de `registrado` sin Academia
  (restricción `protocolos_academia_antes_de_evaluar`).

## HU-20 — Asignar sinodales (Presidente de Academia)

### `GET /api/protocolos`
Para el Presidente: los protocolos turnados a su academia. Los pendientes de
sinodales son los de `estado: "registrado"` (o `sinodales.length === 0`).

Candidatos a sinodal: `GET /api/academias/:id` → `integrantes` (el
Presidente ya tiene acceso a su academia). Filtra los `activo: false` y a
los directores del protocolo.

### `PUT /api/protocolos/:id/sinodales`
Body JSON `{ "sinodales": [28, 31, 14] }` → ficha con `estado: "en_evaluacion"`.
- Solo el Presidente de la academia a la que se turnó el protocolo (`403`).
- Exactamente 3 ids distintos (`400`).
- Cada uno debe ser docente activo de esa academia y no ser director del protocolo (`400`).
- Sirve para la primera asignación y para **sustituir** a un sinodal. Quien se
  queda conserva su dictamen; solo entran los nuevos, sin evaluar.
- Un sinodal que ya evaluó y sigue activo no se puede sustituir (`409`, el
  mensaje lo nombra). Si su cuenta fue revocada (renuncia), sí: su evaluación
  se archiva en `protocolo_evaluaciones_historial` (con `solicitud_id` nulo).
- Si el protocolo ya tiene dictamen, `409`.
- La bitácora registra `asignar_sinodales` o `reemplazar_sinodales` (con
  quiénes salen y entran).
- Cada sinodal de la ficha trae `activo` (`false` si su cuenta está revocada),
  para que el Presidente vea a quién sustituir.

## HU-21 — Evaluar protocolo (sinodal)

### `GET /api/protocolos/por-evaluar`
Solo cuentas con perfil de docente. Protocolos donde la persona es sinodal,
primero los pendientes. Cada elemento es la ficha más `mi_evaluacion`:

```json
{ "...ficha": "…", "mi_evaluacion": null }
{ "...ficha": "…", "mi_evaluacion": { "dictamen": "no_aprobado", "observaciones": "…", "evaluado_en": "…" } }
```

`null` = todavía no la entrega. Se puede evaluar si `mi_evaluacion` es `null`
**y** `estado` es `en_evaluacion`.

### `POST /api/protocolos/:id/evaluacion`
Body JSON `{ "dictamen": "aprobado" | "no_aprobado", "observaciones": "…" }`
→ `201` con la ficha y `mi_evaluacion`.
- `observaciones` es obligatoria si es `no_aprobado` (máx. 5000), opcional si es `aprobado` (`400`).
- Solo un sinodal asignado a ese protocolo (`403`).
- Una vez entregada no se puede modificar (`409`).
- Solo mientras el protocolo esté `en_evaluacion` (`409`).

> Pendiente (HU-27): validar el plazo de entrega con el Calendario de la CATT.

La ficha común **no** expone el dictamen ni las observaciones de cada
sinodal (solo `evaluo: true/false`). Solo el propio sinodal ve la suya; el
alumno y los directores las ven con el dictamen final (ver HU-22).

## HU-22 — Dictamen final

Sin ruta propia: se calcula al guardar cada evaluación (HU-21).

- `no_aprobado` en cuanto un sinodal evalúa `no_aprobado`, sin esperar a los otros dos.
  En la ronda 2 (HU-23) ese resultado deja el protocolo en `baja`.
- `aprobado` solo cuando los 3 sinodales evaluaron `aprobado`.
- Registra `dictamen_protocolo` en la bitácora (sin usuario: lo calcula el
  sistema) con `{ dictamen, ronda, estado, sinodales }`.
- Al aprobarse, una solicitud de cambio de título pendiente se cierra como
  rechazada. Al causar baja se cierran igual las pendientes de cambio de título
  y de cambio de director (motivo: el protocolo causó baja).
- `GET /api/protocolos/mio` (alumno) y `GET /api/protocolos/dirigidos` (director)
  traen `observaciones`: `[{ sinodal, dictamen, observaciones, evaluado_en }]`,
  una por sinodal que dejó texto. Es `[]` mientras el protocolo siga
  `en_evaluacion`, para no exponer evaluaciones parciales; también se muestran
  en `baja`.

## HU-23 — Corregir y reenviar un protocolo no aprobado

El responsable del equipo (`protocolos.alumno_id`) puede corregir y reenviar
**una sola vez** un protocolo `no_aprobado`. Vuelve a `en_evaluacion` en la
ronda 2 con los mismos sinodales:

- solo reevalúan quienes dieron `no_aprobado` (su evaluación se archiva en el
  historial con `ronda: 1` y queda sin dictamen) y quienes aún no evaluaban;
- quienes aprobaron conservan su aprobación;
- mientras esté `no_aprobado` en la ronda 1, nadie del equipo puede registrar
  otro protocolo ni sumarse a otro equipo (`409` en `POST /api/protocolos` y en
  `/companeros/validar`);
- si en la ronda 2 el dictamen final es `no_aprobado`, el protocolo pasa a
  `baja`: no hay otra oportunidad. `baja` no es vigente, así que el equipo
  puede registrar otro protocolo; tampoco admite cambio de título ni de
  director.

> Pendiente (HU-27): el plazo para reenviar y la fecha en que se puede
> registrar un protocolo nuevo dependen del Calendario de Actividades de la
> CATT. No se valida ninguna fecha todavía.

### `POST /api/protocolos/:id/reenvio`
`multipart/form-data` con `resumen` (texto, máx. 5000) y/o `archivo` (el
protocolo corregido; PDF, JPG o PNG, máx. 10 MB, mismo mecanismo y carpeta que
el visto bueno). Al menos uno de los dos. Responde la ficha (`200`) con
`estado: "en_evaluacion"`, `ronda: 2` y sus `versiones`.

En una transacción, con el protocolo bloqueado: guarda la versión de la ronda 1
si no existe, actualiza el resumen, archiva y reinicia las evaluaciones
`no_aprobado`, guarda la versión de la ronda 2 (con el archivo, si lo hay) y
deja `ronda = 2`, `estado = 'en_evaluacion'`. Bitácora `reenviar_protocolo`
con `{ ronda, sinodales_reiniciados }`. Si algo falla no se guarda nada y se
borra el archivo subido.

| Código | Cuándo |
|---|---|
| `400` | Trae `titulo` (el título se cambia con la solicitud de cambio de título); no trae ni `resumen` ni `archivo`; el resumen es igual al actual y no hay archivo; el resumen pasa de 5000; formato o tamaño de archivo inválido. |
| `403` | No es el responsable (un compañero del equipo u otro alumno). |
| `404` | No existe el protocolo. |
| `409` | El estado no es `no_aprobado`; ya está en la ronda 2; hay una solicitud de cambio de título pendiente («Tienes una solicitud de cambio de título pendiente; la CATT debe resolverla antes de reenviar»: al aprobarse reiniciaría todas las evaluaciones, también las que el reenvío conserva; la pantalla lo muestra en lugar del formulario); o algún integrante tiene la cuenta revocada, perdió la elegibilidad del periodo o tiene otro protocolo vigente (mismo criterio y mensaje que el cambio de título). |

### Versiones y observaciones anteriores
Las fichas de `/mio`, `/dirigidos`, `GET /api/protocolos`, `GET /api/protocolos/:id`
y las respuestas de las escrituras traen:

- `versiones`: `[{ ronda, titulo, resumen, tiene_archivo, enviado_en }]`, una por
  ronda. La de la ronda 1 se guarda al pasar a la ronda 2 y no tiene documento
  (el registro solo pide el visto bueno); la interfaz la muestra como
  "Documento de la ronda 1: no almacenado".
- `observaciones_anteriores`: `[{ sinodal, dictamen, observaciones, evaluado_en, ronda }]`,
  del historial de evaluaciones. Las archivadas de la ronda en curso (p. ej. de
  un sinodal sustituido en la ronda 2) se ocultan mientras el protocolo esté
  `registrado` o `en_evaluacion`.

`GET /api/protocolos/por-evaluar` (sinodal) y la respuesta de
`POST /:id/evaluacion` traen `versiones` y `mi_evaluacion_anterior`
(`{ dictamen, observaciones, evaluado_en, ronda }` o `null`): la evaluación del
propio sinodal que se archivó al reenviar. No incluyen las de los otros sinodales.

### `GET /api/protocolos/:id/versiones/:ronda/archivo`
Descarga el documento de esa versión, con los mismos permisos que ver el
protocolo. `404` si la versión no existe o no tiene documento.

### Interacción con el cambio de título
Aprobar un cambio de título sobre un protocolo `no_aprobado` **cuenta como el
reenvío**: pasa a la ronda 2 y a `en_evaluacion`, y archiva y reinicia todas
las evaluaciones (cambió el título). Guarda la versión de la ronda 1 si falta y
una de la ronda 2 con el título nuevo y sin documento: el protocolo corregido se
consulta desde la solicitud (`GET /api/cambios-titulo/:id/protocolo`). En
`registrado` y `en_evaluacion` el cambio de título no cambia la ronda. Como en
la ronda 2 un "no aprobado" es `baja`, el ciclo no puede repetirse.

## Directores externos

Un director que no es docente de ESCOM no tiene cuenta (Art. 49 del Documento
Rector). Se registra una sola vez (su correo es único; ver el `409` abajo), con su currículum y copia de su cédula
profesional de nivel superior; los externos recurrentes ya registrados se
eligen sin volver a entregar documentos. Se elige al registrar el protocolo
(`directores_externos`) o al pedir un cambio de director (ver
`api-cambios-director.md`), y nunca va solo: el protocolo siempre conserva al
menos un director docente de ESCOM. Un externo no inicia sesión: no aparece en
`GET /api/protocolos/dirigidos` ni en ninguna vista de docente.

### `POST /api/directores-externos`
Alumnos, `catt_ejecutivo` y `catt_auxiliar`. **multipart/form-data**:

| Campo | Obligatorio | Notas |
|---|---|---|
| `nombre` | sí | máx. 200 caracteres |
| `institucion` | sí | máx. 200 caracteres |
| `correo` | sí | correo válido |
| `cedula_numero` | sí | máx. 30 caracteres |
| `cedula` | sí | copia de la cédula, PDF/JPG/PNG, máx. 10 MB |
| `curriculum` | sí | mini currículum, PDF/JPG/PNG, máx. 10 MB |

`201` con
```json
{ "id": 5, "nombre": "Mariana Soto Reyes", "institucion": "UNAM", "correo": "msoto@unam.mx",
  "cedula_numero": "12345678", "creado_en": "2026-10-15T16:40:00.000Z" }
```
`400` si falta algo o el archivo no es válido. `409` si ya existe un externo con ese
correo: se elige de la lista en lugar de registrarlo otra vez.

### `GET /api/directores-externos`
El catálogo completo, por nombre. Es el selector de `directores_externos`.
Los alumnos reciben solo `id`, `nombre` e `institucion`; el personal CATT y el
admin reciben la misma forma que el `201`.

### `GET /api/directores-externos/:id/cedula` y `/curriculum`
Descargan el archivo. Los ven el personal CATT y el administrador, quien lo
registró y quien participa en un protocolo que ese externo dirige (el equipo
de alumnos, los otros directores, los sinodales y el Presidente de la academia
a la que se turnó); otros, `403`. `404` si el archivo ya no está en el
servidor. Usa `descargarArchivo()` de `lib/api.js`.

No hay ruta para borrar un externo. Las llaves foráneas de
`protocolo_directores` y `solicitudes_cambio_director` no tienen `ON DELETE`,
así que la base de datos impide borrar uno que aparezca en un protocolo o en
una solicitud. Una cuenta que registró externos tampoco se puede eliminar,
solo revocar.

Bitácora: `registrar_director_externo` (entidad `directores_externos`).

## Consulta común

### `GET /api/protocolos/:id`
Ficha. La ven: personal CATT y admin, los alumnos del equipo, sus directores,
sus sinodales y el Presidente de la academia a la que se turnó. Otros, `403`.

### `GET /api/protocolos/:id/visto-bueno`
Descarga la constancia (mismos permisos). Usa `descargarArchivo()` de `lib/api.js`.

### `GET /api/protocolos/:id/versiones/:ronda/archivo`
Documento de una versión (HU-23), mismos permisos.

### `GET /api/protocolos/dirigidos` (HU-25)
Protocolos donde la persona es director. Cada uno trae `alumno` (el
responsable), `integrantes` (todo el equipo), `periodo` (el mismo valor que
`periodo` en las demás fichas, p. ej. `"2026-2"`), `ronda`, `versiones` y
`observaciones_anteriores`.

## Esquema (para HU-21, HU-22, HU-24)

```
protocolos            id, alumno_id, titulo, resumen, periodo, visto_bueno_archivo,
                      academia_id, academia_asignada_por, academia_asignada_en,
                      estado ('registrado'|'en_evaluacion'|'aprobado'|'no_aprobado'|'baja'),
                      ronda (1|2), creado_en
protocolo_directores  id, protocolo_id, docente_id (NULL), externo_id (NULL)
                      -- 1 o 2 por protocolo; exactamente uno de docente_id / externo_id
                      -- únicos (protocolo_id, docente_id) y (protocolo_id, externo_id)
                      -- migración: antes la llave era (protocolo_id, docente_id); al
                      -- arrancar se cambia a `id` y docente_id deja de ser NOT NULL
directores_externos   id, nombre, institucion, correo (único, sin distinguir
                      mayúsculas), cedula_numero, cedula_archivo, curriculum_archivo,
                      registrado_por, creado_en
protocolo_integrantes (protocolo_id, alumno_id), agregado_en
                      -- el responsable es protocolos.alumno_id y siempre tiene su fila:
                      -- FK diferida protocolos (id, alumno_id) -> protocolo_integrantes
protocolo_sinodales   (protocolo_id, docente_id), asignado_por, asignado_en,
                      dictamen ('aprobado'|'no_aprobado'|NULL), observaciones, evaluado_en
protocolo_evaluaciones_historial
                      id, protocolo_id, docente_id, dictamen, observaciones, evaluado_en,
                      titulo, solicitud_id, ronda, archivada_en
                      -- evaluaciones archivadas al reiniciar (cambio de título, sustitución
                      -- de sinodal o reenvío); ronda = la ronda en que se entregaron
protocolo_versiones   id, protocolo_id, ronda, titulo, resumen, archivo (NULL),
                      enviado_por, enviado_en      -- único (protocolo_id, ronda)
```

Las evaluaciones se archivan siempre con `archivarEvaluaciones()`
(`lib/dictamen.js`): modo `"todas"` o `"no_aprobado"`, con filtro opcional por
docentes, y guarda la ronda vigente.

Usa estas tablas y nombres tal cual; no crees tablas paralelas de protocolos,
directores o sinodales.

- **HU-22 (dictamen):** `alRegistrarEvaluacion()` llama a `aplicarDictamen()`
  (`lib/dictamen.js`) dentro de la transacción de cada evaluación: `no_aprobado`
  en cuanto una fila tenga `no_aprobado`, `aprobado` cuando las 3 tengan
  `aprobado`, y registra `dictamen_protocolo` en la bitácora. Las observaciones
  salen por `observacionesPorProtocolo()` en `GET /api/protocolos/mio` y
  `/dirigidos` (campo `observaciones`), solo con dictamen final.
- **HU-24 (cambio de director):** los directores vigentes están en
  `protocolo_directores`; al aprobarse la solicitud se reemplazan ahí. La
  solicitud en sí va en una tabla nueva (sugerencia: `solicitudes_cambio_director`
  con `protocolo_id`, `director_propuesto_id`, `motivo`, `estado`, …).
  Registra cada acción en la bitácora con `registrarBitacora()`.

Acciones de bitácora que ya existen: `registrar_protocolo`,
`turnar_protocolo_academia`, `asignar_sinodales`, `reemplazar_sinodales`,
`evaluar_protocolo`, `dictamen_protocolo` y `reenviar_protocolo`
(entidad `protocolos`).
