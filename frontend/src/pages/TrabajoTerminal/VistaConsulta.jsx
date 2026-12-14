import { useCallback, useEffect, useState } from "react";
import Esqueleto from "../../components/ui/Esqueleto";
import Etiqueta from "../../components/ui/Etiqueta";
import { IconoFlujo } from "../../components/iconos";
import { api } from "../../lib/api";
import { formatearDia } from "../../lib/calendario";
import { nombreDirector } from "../../lib/directores";
import { nombresIntegrantes } from "../../lib/integrantes";
import { ETIQUETA_PAPEL, estadoTT } from "../../lib/trabajosTerminales";
import { claseBotonSecundario, claseInput, claseLabel } from "../Protocolo/estilos";
import AvancesTT from "./AvancesTT";

// «Mis TT en curso» (HU-M3-11): solo lectura. El director y el sinodal ven los
// suyos; el presidente de academia, además, los de los protocolos turnados a su
// academia. Cada TT muestra etapa, estado, equipo y, cuando existan, grupo y
// fecha de presentación. El director y los sinodales registran aquí las
// reuniones de avance de sus TT (HU-M3-04).
export default function VistaConsulta() {
  const [lista, setLista] = useState(null);
  const [errorCarga, setErrorCarga] = useState(null);
  const [papel, setPapel] = useState("");

  const cargar = useCallback(() => {
    setErrorCarga(null);
    api("/api/trabajos-terminales/consulta")
      .then((d) => setLista(Array.isArray(d) ? d : []))
      .catch((e) => setErrorCarga(e.message));
  }, []);

  useEffect(() => {
    cargar();
  }, [cargar]);

  // Los papeles que tiene la persona, para ofrecer solo esos en el filtro.
  const papeles = lista ? Object.keys(ETIQUETA_PAPEL).filter((p) => lista.some((t) => t.roles.includes(p))) : [];
  const visibles = lista?.filter((t) => !papel || t.roles.includes(papel)) ?? null;

  return (
    <div className="min-w-0 space-y-6">
      <div className="flex items-center gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-sky-100 text-[#1878B6]">
          <IconoFlujo className="h-6 w-6" />
        </span>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold text-slate-900">Trabajos terminales en curso</h1>
            <Etiqueta variante="neutro">Solo lectura</Etiqueta>
          </div>
          <p className="mt-1 text-sm text-slate-700">Los TT en los que participas o que corresponden a tu academia</p>
        </div>
      </div>

      {papeles.length > 1 && (
        <div className="max-w-xs">
          <label htmlFor="consulta-papel" className={claseLabel}>Mostrar</label>
          <select id="consulta-papel" value={papel} onChange={(e) => setPapel(e.target.value)} className={claseInput}>
            <option value="">Todos</option>
            {papeles.map((p) => (
              <option key={p} value={p}>
                {p === "presidente_academia" ? "De mi academia" : p === "director" ? "Los que dirijo" : "Donde soy sinodal"}
              </option>
            ))}
          </select>
        </div>
      )}

      {errorCarga && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          <p className="min-w-0 flex-1">No se pudieron cargar los trabajos terminales. {errorCarga}</p>
          <button type="button" onClick={cargar} className={`${claseBotonSecundario} border-red-200 bg-white text-red-700 hover:bg-red-100`}>
            Reintentar
          </button>
        </div>
      )}
      {!lista && !errorCarga && <Esqueleto className="h-40 w-full" />}
      {visibles?.length === 0 && (
        <div className="rounded-3xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-700">
          {papel ? "Ningún TT coincide con ese filtro." : "Todavía no tienes trabajos terminales en curso."}
        </div>
      )}
      {visibles?.map((tt) => {
        const estado = estadoTT(tt.estado);
        const participa = tt.roles.includes("director") || tt.roles.includes("sinodal");
        return (
          <article
            key={tt.id}
            aria-label={`${tt.etapa}: ${tt.titulo}`}
            className="space-y-4 rounded-3xl border border-slate-200 bg-white p-6 sm:p-8"
          >
            <div className="flex flex-wrap items-center gap-2">
              <Etiqueta variante="info">{tt.etapa}</Etiqueta>
              <Etiqueta variante={estado.variante}>{estado.etiqueta}</Etiqueta>
              {tt.roles.map((r) => (
                <Etiqueta key={r} variante="neutro">{ETIQUETA_PAPEL[r]}</Etiqueta>
              ))}
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900">{tt.titulo}</h2>
              <p className="mt-1 text-sm text-slate-700">
                {nombresIntegrantes(tt)} · periodo {tt.periodo}
              </p>
            </div>
            <dl className="grid gap-3 text-sm text-slate-700 sm:grid-cols-2">
              {tt.grupo && (
                <div>
                  <dt className="font-semibold text-slate-800">Grupo de seguimiento</dt>
                  <dd>{tt.grupo} · {tt.profesor_seguimiento?.nombre}</dd>
                </div>
              )}
              {tt.fecha_presentacion && (
                <div>
                  <dt className="font-semibold text-slate-800">Presentación</dt>
                  <dd>{formatearDia(tt.fecha_presentacion)}</dd>
                </div>
              )}
              <div>
                <dt className="font-semibold text-slate-800">Directores</dt>
                <dd>{tt.directores.map(nombreDirector).join(", ") || "Sin director registrado"}</dd>
              </div>
              <div>
                <dt className="font-semibold text-slate-800">Sinodales</dt>
                <dd>{tt.sinodales.map((s) => s.nombre).join(", ") || "Sin sinodales asignados"}</dd>
              </div>
            </dl>
            {participa && <AvancesTT tt={tt} puedeRegistrar />}
          </article>
        );
      })}
    </div>
  );
}
