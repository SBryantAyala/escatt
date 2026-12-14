export const ETAPAS_TT = [
  { valor: "TT-I", etiqueta: "TT-I" },
  { valor: "TT-II", etiqueta: "TT-II" },
  { valor: "TTR", etiqueta: "TTR" },
];

const ESTADOS_TT = {
  inscrito: { etiqueta: "Inscrito", variante: "info" },
  documentacion_entregada: { etiqueta: "Documentación entregada", variante: "info" },
  listo_para_presentar: { etiqueta: "Listo para presentar", variante: "info" },
  programado: { etiqueta: "Programado", variante: "info" },
  en_evaluacion: { etiqueta: "En evaluación", variante: "alerta" },
  calificacion_registrada: { etiqueta: "Calificación registrada", variante: "info" },
  aprobado: { etiqueta: "Aprobado", variante: "exito" },
  no_acreditado_ordinario: { etiqueta: "No acreditado ordinario", variante: "alerta" },
  solicita_extraordinario: { etiqueta: "Solicita extraordinario", variante: "alerta" },
  evaluacion_extraordinaria: { etiqueta: "En evaluación extraordinaria", variante: "alerta" },
  reprobado_definitivo: { etiqueta: "Reprobado definitivo", variante: "peligro" },
  pendiente_documentos: { etiqueta: "Pendiente de documentos", variante: "alerta" },
  concluido: { etiqueta: "Concluido", variante: "exito" },
  reprobado_incumplimiento: { etiqueta: "Reprobado por incumplimiento", variante: "peligro" },
  requiere_nuevo_protocolo: { etiqueta: "Requiere nuevo protocolo", variante: "peligro" },
  requiere_ttr: { etiqueta: "Requiere TTR", variante: "peligro" },
  baja: { etiqueta: "Baja", variante: "alerta" },
};

export function estadoTT(estado) {
  return ESTADOS_TT[estado] ?? { etiqueta: estado, variante: "neutro" };
}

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

export const MAX_LOTE = 50;

export function periodosParaLote(aprobados, periodosUsados = []) {
  const todos = new Set(periodosUsados);
  for (const p of aprobados) for (const o of opcionesPeriodo(p.periodo)) todos.add(o);
  return [...todos].sort();
}
