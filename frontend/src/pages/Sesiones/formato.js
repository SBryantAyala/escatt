import {
  formatearDia as formatearDiaCalendario,
  formatearFechaPublicacion,
  hoyCatt,
} from "../../lib/calendario";

export const ESTADOS_SESION = {
  convocada: { etiqueta: "Convocada", variante: "info" },
  realizada: { etiqueta: "Realizada", variante: "exito" },
  cancelada: { etiqueta: "Cancelada", variante: "neutro" },
};

export const ESTADOS_ACUERDO = {
  pendiente: { etiqueta: "Pendiente", variante: "alerta" },
  en_proceso: { etiqueta: "En proceso", variante: "info" },
  cumplido: { etiqueta: "Cumplido", variante: "exito" },
  cancelado: { etiqueta: "Cancelado", variante: "neutro" },
};

export const TIPOS_SESION = { ordinaria: "Ordinaria", extraordinaria: "Extraordinaria" };

export { hoyCatt };

export function formatearFechaHora(iso) {
  return new Date(iso).toLocaleString("es-MX", { dateStyle: "medium", timeStyle: "short" });
}

export function formatearFechaCorta(iso) {
  return formatearFechaPublicacion(iso);
}

export function formatearDia(dia) {
  if (!dia) return null;
  return formatearDiaCalendario(dia);
}

export function estaVencido(acuerdo) {
  return (
    ["pendiente", "en_proceso"].includes(acuerdo.estado) &&
    Boolean(acuerdo.fecha_compromiso) &&
    acuerdo.fecha_compromiso < hoyCatt()
  );
}

export function valorParaInputFechaHora(iso) {
  const f = new Date(iso);
  const dos = (n) => String(n).padStart(2, "0");
  return `${f.getFullYear()}-${dos(f.getMonth() + 1)}-${dos(f.getDate())}T${dos(f.getHours())}:${dos(f.getMinutes())}`;
}
