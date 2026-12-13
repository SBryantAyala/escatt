// Módulo 3: TT inscrito. Espejo de backend/src/lib/trabajos-terminales.js.
export const ETAPAS_TT = [
  { valor: "TT-I", etiqueta: "TT-I" },
  { valor: "TT-II", etiqueta: "TT-II" },
  { valor: "TTR", etiqueta: "TTR" },
];

// La API maneja "inscrito" y "baja"; los demás estados llegan con los módulos
// 3 y 4. Un estado desconocido se muestra tal cual, en neutro.
const ESTADOS_TT = {
  inscrito: { etiqueta: "Inscrito", variante: "info" },
  baja: { etiqueta: "Baja", variante: "alerta" },
};

export function estadoTT(estado) {
  return ESTADOS_TT[estado] ?? { etiqueta: estado, variante: "neutro" };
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
