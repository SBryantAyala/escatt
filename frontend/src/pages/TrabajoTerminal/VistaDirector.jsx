import { useCallback, useEffect, useState } from "react";
import Esqueleto from "../../components/ui/Esqueleto";
import Etiqueta from "../../components/ui/Etiqueta";
import { useAviso } from "../../components/ui/Avisos";
import { IconoFlujo } from "../../components/iconos";
import { api } from "../../lib/api";
import { formatearDia } from "../../lib/calendario";
import { formatearFecha } from "../../lib/fechas";
import { nombresIntegrantes } from "../../lib/integrantes";
import { estadoTT } from "../../lib/trabajosTerminales";
import { claseBotonPrimario, claseBotonSecundario } from "../Protocolo/estilos";
import ArchivosEntrega from "./ArchivosEntrega";

// «Mis TT dirigidos» (HU-M3-08): los TT que dirige el docente. Cuando el
// equipo entrega su documentación, el director puede marcar «Revisé y firmé el
// reporte». ESCATT solo guarda quién y cuándo: no es una firma ni valida nada,
// y la CATT valida la documentación sin esperarlo.
export default function VistaDirector({ actor }) {
  const aviso = useAviso();
  const [lista, setLista] = useState(null);
  const [errorCarga, setErrorCarga] = useState(null);
  const [enviando, setEnviando] = useState(null);

  const cargar = useCallback(() => {
    setErrorCarga(null);
    api("/api/trabajos-terminales/dirigidos")
      .then((d) => setLista(Array.isArray(d) ? d : []))
      .catch((e) => setErrorCarga(e.message));
  }, []);

  useEffect(() => {
    cargar();
  }, [cargar]);

  async function marcar(tt) {
    setEnviando(tt.id);
    try {
      await api(`/api/trabajos-terminales/${tt.id}/visto-bueno`, { method: "POST" });
      aviso.exito("Quedó registrado que revisaste y firmaste el reporte.");
      cargar();
    } catch (e) {
      aviso.error(e.message);
    } finally {
      setEnviando(null);
    }
  }

  return (
    <div className="min-w-0 space-y-6">
      <div className="flex items-center gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-sky-100 text-[#1878B6]">
          <IconoFlujo className="h-6 w-6" />
        </span>
        <div className="min-w-0">
          <h1 className="text-2xl font-bold text-slate-900">TT que diriges</h1>
          <p className="mt-1 text-sm text-slate-700">Trabajos terminales de los que eres director</p>
        </div>
      </div>

      {errorCarga && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          <p className="min-w-0 flex-1">No se pudieron cargar tus trabajos terminales. {errorCarga}</p>
          <button type="button" onClick={cargar} className={`${claseBotonSecundario} border-red-200 bg-white text-red-700 hover:bg-red-100`}>
            Reintentar
          </button>
        </div>
      )}
      {!lista && !errorCarga && <Esqueleto className="h-40 w-full" />}
      {lista?.length === 0 && (
        <div className="rounded-3xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-700">
          Todavía no diriges ningún TT inscrito.
        </div>
      )}
      {lista?.map((tt) => {
        const estado = estadoTT(tt.estado);
        const entrega = tt.entrega;
        const vistos = entrega?.vistos_buenos ?? [];
        const yoMarque = vistos.some((v) => v.docente_id === actor?.id);
        const puedeMarcar =
          Boolean(entrega) &&
          entrega.estado !== "rechazada" &&
          ["documentacion_entregada", "listo_para_presentar"].includes(tt.estado) &&
          !yoMarque;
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
              <h2 className="text-lg font-bold text-slate-900">{tt.titulo}</h2>
              <p className="mt-1 text-sm text-slate-700">
                {nombresIntegrantes(tt)} · periodo {tt.periodo}
                {tt.fecha_limite_entrega ? ` · entrega hasta el ${formatearDia(tt.fecha_limite_entrega)}` : ""}
              </p>
            </div>

            {entrega && entrega.estado !== "rechazada" ? (
              <>
                <p className="text-sm text-slate-700">
                  El equipo entregó su documentación el {formatearFecha(entrega.subida_en)}.
                </p>
                <ArchivosEntrega ttId={tt.id} entrega={entrega} />
                {yoMarque ? (
                  <p className="text-sm font-medium text-slate-700">
                    Registraste que revisaste y firmaste el reporte.
                  </p>
                ) : puedeMarcar ? (
                  <div className="space-y-2">
                    <button
                      type="button"
                      onClick={() => marcar(tt)}
                      disabled={enviando === tt.id}
                      className={claseBotonPrimario}
                    >
                      {enviando === tt.id ? "Registrando…" : "Revisé y firmé el reporte"}
                    </button>
                    <p className="text-sm text-slate-700">
                      Solo deja constancia de quién y cuándo. No sustituye tu firma ni condiciona la validación de la CATT.
                    </p>
                  </div>
                ) : null}
              </>
            ) : (
              <p className="text-sm text-slate-700">
                {tt.estado === "inscrito"
                  ? "El equipo todavía no entrega su documentación."
                  : "Este TT no tiene documentación pendiente de tu visto bueno."}
              </p>
            )}
          </article>
        );
      })}
    </div>
  );
}
