import { IconoCalendario } from "./iconos";
import { describirFechaLimite, etapaRelevante, hoyCatt } from "../lib/calendario";
import useCalendarioPeriodo from "../lib/useCalendarioPeriodo";

// Línea compacta con la fecha límite o ventana del calendario aplicable a una
// tarjeta. Mientras carga o si no hay calendario publicado no reserva espacio
// ni muestra errores.
export default function FechaLimiteEtapa({ periodo, rol, protocolo = null, className = "", tonoUrgente }) {
  const relevante = etapaRelevante({ rol, protocolo });
  const actividades = useCalendarioPeriodo(periodo, Boolean(relevante));

  if (!relevante || !actividades) return null;
  const actividad = actividades[relevante.etapa];
  if (!actividad) return null;

  const info = describirFechaLimite(relevante.texto, actividad, hoyCatt());
  if (!info) return null;

  const tono =
    info.estado === "en_curso"
      ? info.urgente
        ? (tonoUrgente ?? "text-amber-800")
        : "text-[#0F5C8C]"
      : info.estado === "proxima"
        ? "text-slate-700"
        : "text-slate-600";

  return (
    <div className={`min-w-0 text-sm ${tono} ${className}`}>
      <p className="flex items-start gap-1.5 font-medium leading-snug">
        <IconoCalendario className="mt-0.5 h-4 w-4 shrink-0" />
        <span className="min-w-0 break-words">{info.mensaje}</span>
      </p>
      {actividad.nota && (
        <p className="mt-0.5 break-words pl-[22px] text-sm text-slate-600">{actividad.nota}</p>
      )}
    </div>
  );
}
