import { useCallback, useEffect, useState } from "react";
import Esqueleto from "../../components/ui/Esqueleto";
import Etiqueta from "../../components/ui/Etiqueta";
import { IconoFlujo } from "../../components/iconos";
import { api } from "../../lib/api";
import { nombresIntegrantes } from "../../lib/integrantes";
import { estadoTT } from "../../lib/trabajosTerminales";
import { claseBotonSecundario } from "../Protocolo/estilos";
import AvancesTT from "./AvancesTT";
import CalificacionesSeguimiento from "./CalificacionesSeguimiento";

// «Mis grupos» (HU-M3-03 y HU-M3-05): los TT en curso de los grupos que el
// docente tiene como profesor de seguimiento, con la captura de la calificación
// de seguimiento y la asistencia de cada alumno. Solo ve los de su grupo.
export default function VistaSeguimiento() {
  const [lista, setLista] = useState(null);
  const [errorCarga, setErrorCarga] = useState(null);

  const cargar = useCallback(() => {
    setErrorCarga(null);
    api("/api/trabajos-terminales/seguimiento/mios")
      .then((d) => setLista(Array.isArray(d) ? d : []))
      .catch((e) => setErrorCarga(e.message));
  }, []);

  useEffect(() => {
    cargar();
  }, [cargar]);

  const grupos = lista ? [...new Set(lista.map((t) => t.seguimiento.grupo))] : [];

  return (
    <div className="min-w-0 space-y-6">
      <div className="flex items-center gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-sky-100 text-[#1878B6]">
          <IconoFlujo className="h-6 w-6" />
        </span>
        <div className="min-w-0">
          <h1 className="text-2xl font-bold text-slate-900">Seguimiento de mis grupos</h1>
          <p className="mt-1 text-sm text-slate-700">Captura la calificación de seguimiento y la asistencia de tus alumnos</p>
        </div>
      </div>

      {errorCarga && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          <p className="min-w-0 flex-1">No se pudieron cargar tus grupos. {errorCarga}</p>
          <button type="button" onClick={cargar} className={`${claseBotonSecundario} border-red-200 bg-white text-red-700 hover:bg-red-100`}>
            Reintentar
          </button>
        </div>
      )}
      {!lista && !errorCarga && <Esqueleto className="h-40 w-full" />}
      {lista?.length === 0 && (
        <div className="rounded-3xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-700">
          La CATT todavía no te asigna ningún grupo de seguimiento.
        </div>
      )}
      {grupos.map((grupo) => (
        <section key={grupo} aria-label={`Grupo ${grupo}`} className="space-y-4">
          <h2 className="text-lg font-bold text-slate-900">Grupo {grupo}</h2>
          {lista
            .filter((t) => t.seguimiento.grupo === grupo)
            .map((tt) => {
              const estado = estadoTT(tt.estado);
              return (
                <article
                  key={tt.id}
                  aria-label={`${tt.etapa}: ${tt.titulo}`}
                  className="space-y-4 rounded-3xl border border-slate-200 bg-white p-6 sm:p-8"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <Etiqueta variante="info">{tt.etapa}</Etiqueta>
                    <Etiqueta variante={estado.variante}>{estado.etiqueta}</Etiqueta>
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-slate-900">{tt.titulo}</h3>
                    <p className="mt-1 text-sm text-slate-700">
                      {nombresIntegrantes(tt)} · periodo {tt.periodo}
                    </p>
                  </div>
                  <CalificacionesSeguimiento tt={tt} />
                  <AvancesTT tt={tt} etiqueta="Reuniones de avance" />
                </article>
              );
            })}
        </section>
      ))}
    </div>
  );
}
