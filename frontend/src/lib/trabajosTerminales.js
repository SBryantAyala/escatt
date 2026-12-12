// Módulo 3: TT inscrito. Espejo de backend/src/lib/trabajos-terminales.js.
export const ETAPAS_TT = [
  { valor: "TT-I", etiqueta: "TT-I" },
  { valor: "TT-II", etiqueta: "TT-II" },
  { valor: "TTR", etiqueta: "TTR" },
];

// Por ahora la API solo maneja "inscrito"; los demás estados llegan con los
// módulos 3 y 4. Un estado desconocido se muestra tal cual, en neutro.
const ESTADOS_TT = {
  inscrito: { etiqueta: "Inscrito", variante: "info" },
};

export function estadoTT(estado) {
  return ESTADOS_TT[estado] ?? { etiqueta: estado, variante: "neutro" };
}
