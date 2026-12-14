import { useState } from "react";
import { api } from "../../lib/api";
import { formatearFecha } from "../../lib/fechas";
import AvancesTT from "./AvancesTT";

// Historial de asignaciones del seguimiento de un TT (HU-M3-03), plegado, para
// la CATT. Se pide al abrirlo.
function HistorialAsignaciones({ ttId }) {
  const [lista, setLista] = useState(null);
  const [error, setError] = useState(null);

  function alAbrir(e) {
    if (e.currentTarget.open && lista === null && !error) {
      api(`/api/trabajos-terminales/${ttId}/seguimiento/historial`)
        .then((d) => setLista(Array.isArray(d) ? d : []))
        .catch((err) => setError(err.message));
    }
  }

  return (
    <details onToggle={alAbrir} className="text-sm text-slate-700">
      <summary className="cursor-pointer font-medium text-[#0F5C8C]">Historial de asignaciones</summary>
      <div className="mt-2">
        {error && <p role="alert" className="text-red-700">No se pudo cargar. {error}</p>}
        {!lista && !error && <p>Cargando…</p>}
        {lista?.length === 0 && <p>Todavía no se asigna el seguimiento.</p>}
        {lista?.length > 0 && (
          <ul className="space-y-2">
            {lista.map((h) => (
              <li key={h.id}>
                <p className="font-medium text-slate-900">
                  {h.grupo} · {h.profesor ?? "—"}
                </p>
                <p>
                  {h.reasignacion
                    ? `Reasignado el ${formatearFecha(h.en)}${h.por ? ` por ${h.por}` : ""}. Antes: ${h.grupo_anterior} · ${h.profesor_anterior ?? "—"}.`
                    : `Asignado el ${formatearFecha(h.en)}${h.por ? ` por ${h.por}` : ""}.`}
                </p>
                {h.motivo && <p>Motivo: {h.motivo}</p>}
              </li>
            ))}
          </ul>
        )}
      </div>
    </details>
  );
}

// Celda «Seguimiento» del listado de la CATT: grupo y profesor, y plegados el
// historial de asignaciones y los avances del TT. `children` lleva la acción de
// asignar o reasignar.
export default function DetalleSeguimiento({ tt, children }) {
  const { grupo, profesor } = tt.seguimiento;
  return (
    <div className="space-y-2">
      {grupo ? (
        <p className="text-slate-700">
          <span className="font-semibold text-slate-900">{grupo}</span>
          <span> · {profesor?.nombre}</span>
        </p>
      ) : (
        <p className="text-slate-700">Sin asignar</p>
      )}
      {children}
      <HistorialAsignaciones ttId={tt.id} />
      <AvancesTT tt={tt} />
    </div>
  );
}
