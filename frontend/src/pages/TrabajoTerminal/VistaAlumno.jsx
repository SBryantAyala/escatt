import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import Esqueleto from "../../components/ui/Esqueleto";
import { IconoFlujo } from "../../components/iconos";
import { api } from "../../lib/api";
import { ESTADOS_TT_ACTIVOS } from "../../lib/trabajosTerminales";
import { claseBotonSecundario } from "../Protocolo/estilos";
import EntregaDocumentos from "./EntregaDocumentos";
import FichaTT from "./FichaTT";
import SeguimientoEquipo from "./SeguimientoEquipo";
import PanelEvaluacionTT from "./PanelEvaluacionTT";

export default function VistaAlumno({ actor }) {
  const [lista, setLista] = useState(null);
  const [errorCarga, setErrorCarga] = useState(null);

  const cargar = useCallback(() => {
    setLista(null);
    setErrorCarga(null);
    api("/api/trabajos-terminales/mio")
      .then((datos) => setLista(Array.isArray(datos) ? datos : []))
      .catch((e) => setErrorCarga(e.message));
  }, []);

  useEffect(() => {
    cargar();
  }, [cargar]);

  return (
    <div className="min-w-0 space-y-6">
      <div className="flex items-center gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-sky-100 text-[#1878B6]">
          <IconoFlujo className="h-6 w-6" />
        </span>
        <div className="min-w-0">
          <h1 className="text-2xl font-bold text-slate-900">Mi Trabajo Terminal</h1>
          <p className="mt-1 text-sm text-slate-600">Etapa, estado, equipo, directores y evaluación de tu TT</p>
        </div>
      </div>

      {errorCarga && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700"
        >
          <p className="min-w-0 flex-1">No se pudo cargar tu Trabajo Terminal. {errorCarga}</p>
          <button
            type="button"
            onClick={cargar}
            className={`${claseBotonSecundario} border-red-200 bg-white text-red-700 hover:bg-red-100`}
          >
            Reintentar
          </button>
        </div>
      )}
      {!lista && !errorCarga && <Esqueleto className="h-48 w-full" />}
      {lista?.length === 0 && (
        <div className="rounded-3xl border border-slate-200 bg-white p-8 text-center">
          <h2 className="text-lg font-bold text-slate-900">Todavía no tienes un TT inscrito</h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-slate-600">
            Tu Trabajo Terminal aparece aquí cuando la CATT da de alta tu TT, después de que tu protocolo es aprobado.
          </p>
          <Link to="/panel/protocolo" className={`${claseBotonSecundario} mt-5 inline-flex items-center`}>
            Ver mi protocolo
          </Link>
        </div>
      )}
      {lista?.map((tt) => (
        <div key={tt.id} className="space-y-4">
          <FichaTT tt={tt}>
            <EntregaDocumentos tt={tt} onCambio={cargar} />
            {ESTADOS_TT_ACTIVOS.includes(tt.estado) && <SeguimientoEquipo tt={tt} />}
          </FichaTT>
          {tt.estado !== "baja" && <PanelEvaluacionTT ttId={tt.id} actor={actor} onActualizado={cargar} />}
        </div>
      ))}
    </div>
  );
}
