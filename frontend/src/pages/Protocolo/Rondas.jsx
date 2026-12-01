import Etiqueta from "../../components/ui/Etiqueta";
import { useAviso } from "../../components/ui/Avisos";
import { descargarArchivo } from "../../lib/api";
import { formatearFecha } from "../../lib/fechas";
import { ETIQUETA_SEGUNDA_EVALUACION } from "./estados";
import { claseBotonSecundario } from "./estilos";

// Piezas de HU-23 (corregir y reenviar): la marca de segunda evaluación, las
// observaciones archivadas de la ronda anterior y lo que se envió en cada
// ronda. Las comparten la vista del alumno, del sinodal, del director, de la
// CATT y de la Academia.

const DICTAMEN = { aprobado: "Aprobado", no_aprobado: "No aprobado" };

// "2ª evaluación" cuando el protocolo ya se corrigió y reenvió (ronda 2).
export function MarcaRonda({ protocolo, className = "" }) {
  if (protocolo?.ronda !== 2) return null;
  return (
    <Etiqueta variante="info" className={className}>
      {ETIQUETA_SEGUNDA_EVALUACION}
    </Etiqueta>
  );
}

// Observaciones de rondas anteriores (protocolo.observaciones_anteriores).
export function ObservacionesAnteriores({ observaciones, titulo = "Observaciones de la ronda anterior" }) {
  if (!observaciones?.length) return null;
  return (
    <div className="mt-3 rounded-xl bg-slate-50 p-3">
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">{titulo}</p>
      <ul className="mt-2 space-y-2">
        {observaciones.map((o, i) => (
          <li key={i} className="text-sm text-slate-700">
            <span className="font-semibold">{o.sinodal}</span>
            <span className="text-slate-600">
              {" "}
              ({DICTAMEN[o.dictamen] ?? o.dictamen}, ronda {o.ronda}){o.observaciones ? ": " : ""}
            </span>
            {o.observaciones && <span className="whitespace-pre-line">{o.observaciones}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}

// Versiones enviadas en cada ronda, con descarga del documento si lo hay.
export function Versiones({ protocolo, mostrarResumen = false }) {
  const aviso = useAviso();
  const versiones = protocolo?.versiones ?? [];
  if (versiones.length === 0) return null;

  function descargar(ronda) {
    descargarArchivo(
      `/api/protocolos/${protocolo.id}/versiones/${ronda}/archivo`,
      `protocolo-${protocolo.id}-ronda-${ronda}`,
    ).catch((e) => aviso.error(e.message));
  }

  return (
    <div className="mt-3 rounded-xl border border-slate-200 p-3">
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">Versiones enviadas</p>
      <ul className="mt-2 space-y-3">
        {versiones.map((v) => (
          <li key={v.ronda} className="min-w-0 text-sm text-slate-700">
            <p>
              <span className="font-semibold">Ronda {v.ronda}</span>
              <span className="text-slate-600"> · enviada el {formatearFecha(v.enviado_en)}</span>
            </p>
            <p className="mt-0.5 break-words text-slate-700">«{v.titulo}»</p>
            {mostrarResumen && v.resumen && (
              <p className="mt-1.5 whitespace-pre-line rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700">
                {v.resumen}
              </p>
            )}
            {v.tiene_archivo ? (
              <button type="button" onClick={() => descargar(v.ronda)} className={`mt-1.5 ${claseBotonSecundario}`}>
                Descargar documento de la ronda {v.ronda}
              </button>
            ) : (
              <p className="mt-1 text-xs text-slate-600">Documento de la ronda {v.ronda}: sin documento adjunto</p>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
