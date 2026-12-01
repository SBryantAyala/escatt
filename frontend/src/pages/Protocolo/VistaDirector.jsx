import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import Esqueleto from "../../components/ui/Esqueleto";
import Etiqueta from "../../components/ui/Etiqueta";
import { IconoDocumento } from "../../components/iconos";
import { api } from "../../lib/api";
import { etiquetaDirectores, nombreDirector } from "../../lib/directores";
import { estadoDe } from "./estados";
import Integrantes from "./Integrantes";
import { formatearFecha } from "../../lib/fechas";
import { claseBotonSecundario } from "./estilos";
import { MarcaRonda, ObservacionesAnteriores, Versiones } from "./Rondas";

// Pantalla: protocolos que dirijo y su estado (HU-25). Solo lectura: el
// director da seguimiento, no edita el protocolo. Consume
// GET /api/protocolos/dirigidos, que ya filtra por la sesión.
//
// `encabezado={false}` la deja sin título cuando vive dentro de las pestañas
// de "Mis protocolos" (VistaDocente); `onCargado` le avisa la lista actual.

export default function VistaDirector({ encabezado = true, activo = true, onCargado }) {
  const [params] = useSearchParams();
  const protocoloObjetivo = Number(params.get("protocolo")) || null;
  const [protocolos, setProtocolos] = useState(null);
  const [errorCarga, setErrorCarga] = useState(null);
  const [resaltado, setResaltado] = useState(null);

  const cargar = useCallback(() => {
    setErrorCarga(null);
    api("/api/protocolos/dirigidos")
      .then((data) => setProtocolos(Array.isArray(data) ? data : []))
      .catch((e) => setErrorCarga(e.message));
  }, []);

  useEffect(() => {
    cargar();
  }, [cargar]);

  useEffect(() => {
    if (protocolos) onCargado?.(protocolos);
  }, [protocolos, onCargado]);

  useEffect(() => {
    if (!activo || !protocolos || !protocoloObjetivo) return undefined;
    if (!protocolos.some((p) => p.id === protocoloObjetivo)) return undefined;
    const el = document.getElementById(`protocolo-dirijo-${protocoloObjetivo}`);
    if (!el) return undefined;
    const reducir = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
    el.scrollIntoView({ behavior: reducir ? "auto" : "smooth", block: "center" });
    setResaltado(protocoloObjetivo);
    const timer = setTimeout(() => setResaltado(null), 2600);
    return () => clearTimeout(timer);
  }, [activo, protocolos, protocoloObjetivo]);

  return (
    <div className="min-w-0">
      {encabezado && (
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-sky-100 text-[#1878B6]">
            <IconoDocumento className="h-6 w-6" />
          </span>
          <div>
            <h2 className="text-2xl font-bold text-slate-900">Protocolos que dirijo</h2>
            <p className="mt-1 text-sm text-slate-500">Consulta de solo lectura del estado de cada protocolo</p>
          </div>
        </div>
      )}

      {errorCarga && (
        <div className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          <p role="alert">No se pudieron cargar tus protocolos. {errorCarga}</p>
          <button type="button" onClick={cargar} className={`mt-3 bg-white ${claseBotonSecundario}`}>
            Reintentar
          </button>
        </div>
      )}

      {!protocolos && !errorCarga && (
        <div className="mt-6 space-y-2">
          {Array.from({ length: 3 }).map((_, i) => (
            <Esqueleto key={i} className="h-24 w-full" />
          ))}
        </div>
      )}

      {protocolos && protocolos.length === 0 && (
        <p className="mt-6 text-sm text-slate-500">
          Todavía no diriges ningún protocolo. Cuando un alumno te registre como su director, aparecerá aquí con su
          estado y, al tener dictamen, las observaciones de los sinodales.
        </p>
      )}

      {protocolos && protocolos.length > 0 && (
        <ul className="mt-6 space-y-3">
          {protocolos.map((p) => {
            const estado = estadoDe(p.estado);
            const otros = p.directores.length > 1 ? p.directores.map(nombreDirector).join(" · ") : null;
            return (
              <li
                key={p.id}
                id={`protocolo-dirijo-${p.id}`}
                className={`rounded-2xl border bg-white p-4 transition motion-reduce:transition-none ${
                  resaltado === p.id ? "border-[#1878B6] ring-2 ring-[#1878B6] ring-offset-2" : "border-slate-200"
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-800">{p.titulo}</p>
                    <Integrantes protocolo={p} className="mt-1" />
                    <p className="mt-1 text-xs text-slate-500">
                      Registrado el {formatearFecha(p.creado_en)}
                      {otros ? ` · ${etiquetaDirectores(p.directores)} ${otros}` : ""}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <MarcaRonda protocolo={p} />
                    <Etiqueta variante={estado.variante}>{estado.etiqueta}</Etiqueta>
                  </div>
                </div>

                {p.observaciones.length > 0 && (
                  <div className="mt-3 rounded-xl bg-slate-50 p-3">
                    <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                      Observaciones de los sinodales
                    </p>
                    <ul className="mt-2 space-y-2">
                      {p.observaciones.map((o, i) => (
                        <li key={i} className="text-sm text-slate-700">
                          {o.sinodal && <span className="font-semibold">{o.sinodal}</span>}
                          {o.dictamen && (
                            <span className="text-slate-500"> ({o.dictamen === "aprobado" ? "Aprobado" : "No aprobado"})</span>
                          )}
                          {o.sinodal ? ": " : ""}
                          <span className="whitespace-pre-line">{o.observaciones}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {p.ronda === 2 && (
                  <>
                    <ObservacionesAnteriores observaciones={p.observaciones_anteriores} />
                    <Versiones protocolo={p} />
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
