import { useCallback, useEffect, useState } from "react";
import Esqueleto from "../../components/ui/Esqueleto";
import Etiqueta from "../../components/ui/Etiqueta";
import { IconoFlujo } from "../../components/iconos";
import { api } from "../../lib/api";
import { estadoTT } from "../../lib/trabajosTerminales";
import PanelEvaluacionTT from "./PanelEvaluacionTT";

export default function VistaDocente({ actor }) {
  const [lista, setLista] = useState(null);
  const [seleccionadoId, setSeleccionadoId] = useState(null);
  const [error, setError] = useState(null);

  const cargar = useCallback(() => {
    setError(null);
    api("/api/evaluacion-tt/mis-asignaciones")
      .then((datos) => {
        const arr = Array.isArray(datos) ? datos : [];
        setLista(arr);
        if (arr.length && !seleccionadoId) setSeleccionadoId(arr[0].id);
      })
      .catch((e) => setError(e.message));
  }, [seleccionadoId]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  return (
    <div className="min-w-0 space-y-6">
      <div className="flex items-center gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-sky-100 text-[#1878B6]">
          <IconoFlujo className="h-6 w-6" />
        </span>
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Trabajos Terminales Asignados</h1>
          <p className="mt-1 text-sm text-slate-600">
            Evaluaciones donde participas como director, sinodal o moderador
          </p>
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          {error}
        </div>
      )}
      {!lista && !error && <Esqueleto className="h-32 w-full" />}
      {lista?.length === 0 && (
        <div className="rounded-3xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
          Aún no tienes Trabajos Terminales asignados como director o sinodal.
        </div>
      )}

      {lista?.length > 0 && (
        <div className="grid gap-3 sm:grid-cols-2">
          {lista.map((tt) => {
            const est = estadoTT(tt.estado);
            const activo = tt.id === seleccionadoId;
            return (
              <button
                key={tt.id}
                type="button"
                onClick={() => setSeleccionadoId(tt.id)}
                className={`rounded-2xl border p-4 text-left transition ${
                  activo ? "border-[#1878B6] bg-sky-50/40" : "border-slate-200 bg-white hover:border-slate-300"
                }`}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <Etiqueta variante="info">{tt.etapa}</Etiqueta>
                  <Etiqueta variante={est.variante}>{est.etiqueta}</Etiqueta>
                  {tt.mi_funcion?.es_moderador && <Etiqueta variante="exito">Moderador</Etiqueta>}
                  {tt.mi_funcion?.es_director && <Etiqueta variante="neutro">Director</Etiqueta>}
                </div>
                <p className="mt-2 font-semibold text-slate-900">{tt.titulo}</p>
                <p className="mt-1 text-xs text-slate-600">Periodo {tt.periodo}</p>
              </button>
            );
          })}
        </div>
      )}

      {seleccionadoId && <PanelEvaluacionTT ttId={seleccionadoId} actor={actor} onActualizado={cargar} />}
    </div>
  );
}
