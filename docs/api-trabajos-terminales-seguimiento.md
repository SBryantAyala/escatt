# API de seguimiento del TT

Todas las rutas de esta página usan el prefijo `/api/trabajos-terminales` y una sesión Bearer. Las rutas con `:id` usan el identificador del TT. CATT abarca `catt_ejecutivo`, `catt_auxiliar` y `catt_consulta`. Sin sesión, la API responde `401`. Los errores tienen el formato `{"error":"mensaje"}`. En las rutas con visibilidad por TT, un TT ajeno devuelve `404`, igual que uno inexistente. Un rol sin permiso para una operación sobre un TT que puede consultar recibe `403`.

## Grupos y profesor de seguimiento

Cualquier docente puede ser asignado, incluido un director del mismo TT. La asignación solo procede mientras el TT esté activo. El profesor ve los TT que tiene asignados actualmente, aunque otro profesor use la misma clave de grupo. Se conserva el historial aunque cambien el grupo o el profesor.

### PUT /:id/seguimiento

Solo `catt_ejecutivo`. Cuerpo `{"grupo":"5CM1","docente_id":18,"motivo":"Ajuste de carga"}`. El grupo admite de 1 a 50 caracteres. La reasignación exige un motivo de hasta 500 caracteres. Repetir los mismos valores devuelve la asignación vigente sin duplicar historial.

Respuesta `200` con la ficha completa del TT. Ejemplo de los campos nuevos dentro de la ficha.

```json
{"id":42,"grupo":"5CM1","profesor_seguimiento":{"id":18,"nombre":"Nombre del docente"}}
```

Devuelve `400` por datos inválidos, identificador sin perfil docente o motivo faltante al reasignar, `403` por rol, `404` si falta el TT y `409` si dejó de estar activo. La bitácora `asignar_seguimiento_tt` conserva actor, fecha, valores anteriores y nuevos, y motivo.

### POST /seguimiento/lote

Solo `catt_ejecutivo`. Cuerpo `{"tt_ids":[42,43],"grupo":"5CM1","docente_id":18,"motivo":"Ajuste de carga"}`. Acepta hasta 50 TT, deduplica los identificadores y ejecuta una transacción por TT con las mismas reglas de la asignación individual.

Respuesta `200` con fichas completas dentro de `asignados` y el error por TT dentro de `fallidos`.

```json
{"solicitados":2,"asignados":[{"id":42,"grupo":"5CM1","profesor_seguimiento":{"id":18,"nombre":"Nombre del docente"}}],"fallidos":[{"tt_id":43,"status":409,"error":"El TT no está activo"}]}
```

Devuelve `400` por un cuerpo global inválido y `403` por rol. Los fallos de cada TT se reportan con su propio código, incluido `500` si su transacción falla inesperadamente.

### GET /:id/seguimiento/historial

Solo CATT. Sin cuerpo. Respuesta `200` de más reciente a más antigua, o `[]` si el TT carece de asignaciones.

```json
[{"id":12,"grupo":"5CM1","docente_id":18,"motivo":"Ajuste de carga","creado_por":7,"creado_en":"2026-12-14T18:45:00Z"}]
```

Devuelve `400` por identificador inválido, `403` por rol y `404` si falta el TT.

## Avances

El equipo, la CATT y los directores o sinodales del TT leen el historial completo. La asignación como profesor de seguimiento o la presidencia de la Academia por sí solas no conceden acceso al historial. Los avances no condicionan entregas, bajas ni otras transiciones.

### GET /:id/avances

Sin cuerpo. Respuesta `200`, ordenada por fecha descendente, o `[]`.

```json
[{"id":5,"docente_id":18,"fecha":"2026-12-14","observaciones":"Se revisó el prototipo.","creado_en":"2026-12-14T18:45:00Z","actualizado_en":"2026-12-14T18:45:00Z"}]
```

Devuelve `400` por identificador inválido y `404` por TT inexistente o fuera del alcance.

### POST /:id/avances y PATCH /:id/avances/:avanceId

Solo directores y sinodales del TT activo. Ambos reciben `{"fecha":"2026-12-14","observaciones":"Se revisó el prototipo."}`, con fecha `YYYY-MM-DD` y observaciones de 1 a 2000 caracteres. El autor puede actualizar ambos campos. Responden `201` y `200`, respectivamente, con un objeto del mismo formato que un elemento de `GET /:id/avances`.

Devuelven `400` por datos inválidos, `403` por escritura sin permiso o si el avance pertenece a otro docente, `404` por TT fuera del alcance o avance ausente y `409` si el TT visible dejó de estar activo.

## Calificación y asistencia

La captura cierra después del día `fin` de `calificaciones_seguimiento` en el Calendario **publicado** del periodo del TT, en hora de Ciudad de México. El último día es inclusivo. Con un borrador o sin fecha publicada permanece abierta. Se guardan los dos valores por alumno y TT para su uso posterior en el Módulo 4.

### GET /:id/calificaciones-seguimiento

Sin cuerpo. El profesor asignado y la CATT ven los registros de todo el equipo. Cada alumno ve únicamente su registro. Respuesta `200`; sin registros visibles devuelve `calificaciones: []` y, sin fecha publicada, `fecha_limite: null` y `cerrada: false`.

```json
{"fecha_limite":"2026-12-18","cerrada":false,"calificaciones":[{"alumno_id":28,"calificacion":8.5,"asistencia":90,"actualizado_en":"2026-12-14T18:45:00Z"}]}
```

Devuelve `400` por identificador inválido o `404` por TT ajeno o inexistente.

### PUT /:id/calificaciones-seguimiento/:alumnoId

Durante la captura solo escribe el profesor asignado. Después del cierre solo puede escribir `catt_ejecutivo`, con un motivo de hasta 500 caracteres. Cuerpo `{"calificacion":8.5,"asistencia":90}`, con motivo adicional `"motivo":"Captura extemporánea autorizada"` después del cierre. Ambos valores son números JSON, de 0 a 10 y de 0 a 100 inclusive. Respuesta `200` con el mismo formato que un registro del listado.

Devuelve `400` por valores fuera de rango, datos requeridos inválidos o motivo ausente tras el cierre, `403` por escritura sin permiso, `404` por TT ajeno o alumno que no pertenece al equipo y `409` si el profesor intenta guardar tras el cierre o el TT está en baja. La bitácora `guardar_calificacion_seguimiento_tt` guarda actor, fecha, alumno, valores anteriores y nuevos, y el motivo de la corrección extemporánea.

## Listados

### GET /participaciones

Solo `docente`. Sin cuerpo. Devuelve `200` con una ficha resumida por TT en el que participa según la sesión. Incluye todos sus roles en cada TT. Los TT en baja se omiten. Devuelve `403` para otros roles.

```json
[{"id":42,"protocolo_id":12,"titulo":"Prototipo","periodo":"2027-1","etapa":"TT-I","estado":"inscrito","grupo":"5CM1","profesor_seguimiento":{"id":18,"nombre":"Nombre del docente"},"fecha_presentacion":null,"roles":["director","profesor_seguimiento"]}]
```

Los valores de `roles` son `director`, `sinodal` y `profesor_seguimiento`. `fecha_presentacion` es `null` en esta parte. El endpoint `GET /api/protocolos/dirigidos` conserva su contrato.

### GET /mi-academia

Solo `presidente_academia`. Sin cuerpo. Devuelve `200` con los TT de protocolos turnados a la Academia que preside la sesión, excepto los TT en baja. Usa la misma ficha resumida de `/participaciones` sin el campo `roles`. Devuelve `403` para otros roles.

```json
[{"id":42,"protocolo_id":12,"titulo":"Prototipo","periodo":"2027-1","etapa":"TT-I","estado":"inscrito","grupo":null,"profesor_seguimiento":null,"fecha_presentacion":null}]
```

### GET /?grupo=5CM1&sin_profesor=false

Solo CATT. Sin cuerpo. Devuelve `200` con las fichas existentes, que ahora incluyen `grupo` y `profesor_seguimiento`, ambos nulos antes de la primera asignación. `grupo` filtra por coincidencia exacta y `sin_profesor=true` muestra los TT sin asignación. `sin_profesor=false` filtra los que ya tienen profesor. Los filtros se combinan con `periodo` y `etapa`.

```json
[{"id":42,"grupo":"5CM1","profesor_seguimiento":{"id":18,"nombre":"Nombre del docente"},"plazo_vencido":false}]
```

El ejemplo muestra un extracto de la ficha. Devuelve `400` por filtros inválidos y `403` por rol.
