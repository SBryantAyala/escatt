// Módulo 3: TT inscrito. Espejo de backend/src/lib/trabajos-terminales.js.
export const ETAPAS_TT = [
  { valor: "TT-I", etiqueta: "TT-I" },
  { valor: "TT-II", etiqueta: "TT-II" },
  { valor: "TTR", etiqueta: "TTR" },
];

// Estados del TT. Módulo 3 mueve el TT entre inscrito, documentación entregada
// y listo para presentar (y a baja o reprobado por incumplimiento); los demás
// los usa el Módulo 4. Un estado desconocido se muestra tal cual, en neutro.
const ESTADOS_TT = {
  inscrito: { etiqueta: "Inscrito", variante: "info" },
  documentacion_entregada: { etiqueta: "Documentación entregada", variante: "alerta" },
  listo_para_presentar: { etiqueta: "Listo para presentar", variante: "exito" },
  programado: { etiqueta: "Programado", variante: "info" },
  en_evaluacion: { etiqueta: "En evaluación", variante: "info" },
  calificacion_registrada: { etiqueta: "Calificación registrada", variante: "info" },
  aprobado: { etiqueta: "Aprobado", variante: "exito" },
  no_acreditado_ordinario: { etiqueta: "No acreditado (ordinario)", variante: "alerta" },
  solicita_extraordinario: { etiqueta: "Solicita extraordinario", variante: "alerta" },
  evaluacion_extraordinaria: { etiqueta: "Evaluación extraordinaria", variante: "info" },
  reprobado_definitivo: { etiqueta: "Reprobado definitivo", variante: "peligro" },
  pendiente_documentos: { etiqueta: "Pendiente de documentos", variante: "alerta" },
  concluido: { etiqueta: "Concluido", variante: "exito" },
  reprobado_incumplimiento: { etiqueta: "Reprobado por incumplimiento", variante: "peligro" },
  requiere_nuevo_protocolo: { etiqueta: "Requiere nuevo protocolo", variante: "peligro" },
  requiere_ttr: { etiqueta: "Requiere TTR", variante: "alerta" },
  baja: { etiqueta: "Baja", variante: "alerta" },
};

export function estadoTT(estado) {
  return ESTADOS_TT[estado] ?? { etiqueta: estado, variante: "neutro" };
}

// Estados en los que el TT sigue vigente y admite baja (los mismos de la API).
// Reprobado por incumplimiento se resuelve por otra vía (art. 59), no con baja.
export const ESTADOS_BAJA_PERMITIDA = ["inscrito", "documentacion_entregada", "listo_para_presentar"];

// Estados en los que el TT sigue en curso: los mismos de ESTADOS_TT_ACTIVOS de
// la API. Con ellos se asigna el seguimiento y se registran avances.
export const ESTADOS_TT_ACTIVOS = ESTADOS_BAJA_PERMITIDA;

// Seguimiento (parte 5): topes de la API y papeles de un docente en un TT.
export const MAX_OBSERVACIONES = 2000;
export const ETIQUETA_PAPEL = {
  director: "Director",
  sinodal: "Sinodal",
  presidente_academia: "Presidente de academia",
};

// Calificación de seguimiento con coma decimal, p. ej. 8,5. Vacía = «—».
export function formatearCalificacion(valor) {
  return valor === null || valor === undefined ? "—" : Number(valor).toFixed(1).replace(".", ",");
}

// Tope de cada PDF de la entrega y del motivo de rechazo o resolución (los de la API).
export const MAX_PDF_BYTES = 10 * 1024 * 1024;
export const MAX_MOTIVO = 500;

export function formatearTamano(bytes) {
  if (!Number.isFinite(bytes)) return "";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

// Periodos que se ofrecen al dar de alta un TT. Es una lista cerrada para que
// nadie escriba un periodo con otro formato y el filtro del listado (que
// compara el texto tal cual) deje de encontrarlo: el del protocolo, los dos
// semestres siguientes (en el mismo formato) y los que ya tienen algún TT.
const PERIODO = /^(\d{2}|\d{4})([-/])([12])$/;

function siguientePeriodo(periodo) {
  const m = PERIODO.exec(periodo ?? "");
  if (!m) return null;
  const [, anio, separador, semestre] = m;
  if (semestre === "1") return `${anio}${separador}2`;
  const nuevo = String(Number(anio) + 1).padStart(anio.length, "0");
  return `${nuevo}${separador}1`;
}

export function opcionesPeriodo(periodoBase, periodosExistentes = []) {
  const opciones = new Set(periodosExistentes);
  if (periodoBase) {
    opciones.add(periodoBase);
    const uno = siguientePeriodo(periodoBase);
    const dos = siguientePeriodo(uno);
    if (uno) opciones.add(uno);
    if (dos) opciones.add(dos);
  }
  return [...opciones].sort();
}

// Tope de protocolos por alta por lote (el mismo de la API).
export const MAX_LOTE = 50;

// Opciones de periodo del alta por lote: las de cada protocolo pendiente (el
// suyo y los dos siguientes) y los que ya tienen algún TT.
export function periodosParaLote(aprobados, periodosUsados = []) {
  const todos = new Set(periodosUsados);
  for (const p of aprobados) for (const o of opcionesPeriodo(p.periodo)) todos.add(o);
  return [...todos].sort();
}
