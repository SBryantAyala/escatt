import { useEffect, useState } from "react";
import Etiqueta from "../../components/ui/Etiqueta";
import { api } from "../../lib/api";
import { formatearFecha } from "../../lib/fechas";
import ArchivosEntrega from "./ArchivosEntrega";

const ESTADOS_ENTREGA = {
  pendiente: { etiqueta: "En revisión", variante: "alerta" },
  aprobada: { etiqueta: "Aprobada", variante: "exito" },
  rechazada: { etiqueta: "Rechazada", variante: "peligro" },
};

// Historial de entregas de un TT, plegado: la más reciente primero, con su
// resultado, el motivo del rechazo y los archivos. Se carga al abrirlo. Una
// entrega rechazada se conserva aunque el equipo suba otra después.
export default function HistorialEntregas({ ttId, total, titulo = "Historial de entregas" }) {
  const [abierto, setAbierto] = useState(false);
  const [entregas, setEntregas] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!abierto) return;
    setEntregas(null);
    setError(null);
    api(`/api/trabajos-terminales/${ttId}/entregas`)
      .then((datos) => setEntregas(Array.isArray(datos) ? datos : []))
      .catch((e) => setError(e.message));
    // `total` cambia cuando se sube otra entrega: se vuelve a leer.
  }, [abierto, ttId, total]);

  return (
    <details className="text-sm text-slate-700" onToggle={(e) => setAbierto(e.currentTarget.open)}>
      <summary className="cursor-pointer font-medium text-[#0F5C8C]">
        {titulo} ({total})
      </summary>
      <div className="mt-3 space-y-4">
        {error && <p role="alert" className="font-medium text-red-700">{error}</p>}
        {!entregas && !error && <p>Cargando…</p>}
        {entregas?.map((e) => {
          const estado = ESTADOS_ENTREGA[e.estado] ?? { etiqueta: e.estado, variante: "neutro" };
          return (
            <section key={e.id} aria-label={`Entrega ${e.numero}`} className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-semibold text-slate-900">Entrega {e.numero}</h3>
                <Etiqueta variante={estado.variante}>{estado.etiqueta}</Etiqueta>
                <span>
                  {formatearFecha(e.subida_en)}
                  {e.subida_por ? ` · ${e.subida_por}` : ""}
                </span>
              </div>
              {e.estado === "rechazada" && e.rechazo_motivo && (
                <p>
                  <span className="font-semibold">Motivo del rechazo:</span> {e.rechazo_motivo}
                </p>
              )}
              <ArchivosEntrega ttId={ttId} entrega={e} />
            </section>
          );
        })}
      </div>
    </details>
  );
}
