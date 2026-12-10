import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import FechaLimiteEtapa from "../../components/FechaLimiteEtapa";
import Esqueleto from "../../components/ui/Esqueleto";
import Etiqueta from "../../components/ui/Etiqueta";
import { IconoDocumento } from "../../components/iconos";
import { useSesion } from "../../context/SesionContext";
import { api } from "../../lib/api";
import { etiquetaDirectores, nombreDirector } from "../../lib/directores";
import { ESTADOS_PROTOCOLO, estadoDe } from "./estados";
import Integrantes from "./Integrantes";
import { formatearFecha } from "../../lib/fechas";
import { claseBotonSecundario, claseFoco } from "./estilos";
import { MarcaRonda, ObservacionesAnteriores, Versiones } from "./Rondas";

// Pantalla: protocolos que dirijo y su estado (HU-25). Solo lectura: el
// director da seguimiento, no edita el protocolo. Consume
// GET /api/protocolos/dirigidos, que ya filtra por la sesión.
//
// `encabezado={false}` la deja sin título cuando vive dentro de las pestañas
// de "Mis protocolos" (VistaDocente); `onCargado` le avisa la lista actual.

const FILTROS_ESTADO = [
  { id: "todos", etiqueta: "Todos" },
  { id: "no_aprobado", etiqueta: ESTADOS_PROTOCOLO.no_aprobado.etiqueta },
  { id: "en_evaluacion", etiqueta: ESTADOS_PROTOCOLO.en_evaluacion.etiqueta },
  { id: "registrado", etiqueta: ESTADOS_PROTOCOLO.registrado.etiqueta },
  { id: "aprobado", etiqueta: ESTADOS_PROTOCOLO.aprobado.etiqueta },
  { id: "baja", etiqueta: ESTADOS_PROTOCOLO.baja.etiqueta },
];

function prioridadProtocolo(p) {
  if (p.estado === "no_aprobado") return 0;
  if (p.estado === "en_evaluacion" && p.ronda === 2) return 1;
  return 2;
}

function formatearDirectores(directores, yoId) {
  if (!directores?.length) return null;
  return directores
    .map((d) => (!d.externo && d.id === yoId ? `${nombreDirector(d)} (tú)` : nombreDirector(d)))
    .join(" · ");
}

export default function VistaDirector({ encabezado = true, activo = true, onCargado, onContar }) {
  const { usuario } = useSesion();
  const [params] = useSearchParams();
  const protocoloObjetivo = Number(params.get("protocolo")) || null;
  const [protocolos, setProtocolos] = useState(null);
  const [errorCarga, setErrorCarga] = useState(null);
  const [filtro, setFiltro] = useState("todos");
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
    if (protocolos) {
      onCargado?.(protocolos);
      onContar?.(protocolos.length);
    }
  }, [protocolos, onCargado, onContar]);

  const ordenados = useMemo(
    () => (protocolos ? [...protocolos].sort((a, b) => prioridadProtocolo(a) - prioridadProtocolo(b)) : null),
    [protocolos],
  );
  const mostrarFiltros = Boolean(ordenados && ordenados.length > 3);
  const visibles = ordenados
    ? mostrarFiltros && filtro !== "todos"
      ? ordenados.filter((p) => p.estado === filtro)
      : ordenados
    : null;
  const filtrosDisponibles = mostrarFiltros
    ? FILTROS_ESTADO.filter((f) => f.id === "todos" || ordenados.some((p) => p.estado === f.id))
    : [];

  useEffect(() => {
    if (!activo || !ordenados || !protocoloObjetivo) return undefined;
    const objetivo = ordenados.find((p) => p.id === protocoloObjetivo);
    if (!objetivo) return undefined;
    if (mostrarFiltros && filtro !== "todos" && objetivo.estado !== filtro) {
      setFiltro("todos");
      return undefined;
    }
    const el = document.getElementById(`protocolo-dirijo-${protocoloObjetivo}`);
    if (!el) return undefined;
    const reducir = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
    el.scrollIntoView({ behavior: reducir ? "auto" : "smooth", block: "center" });
    setResaltado(protocoloObjetivo);
    const timer = setTimeout(() => setResaltado(null), 2600);
    return () => clearTimeout(timer);
  }, [activo, ordenados, protocoloObjetivo, mostrarFiltros, filtro]);

  return (
    <div className="min-w-0">
      {encabezado && (
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-sky-100 text-[#1878B6]">
            <IconoDocumento className="h-6 w-6" />
          </span>
          <div>
            <h2 className="text-2xl font-bold text-slate-900">Protocolos que dirijo</h2>
            <p className="mt-1 text-sm text-slate-600">Consulta de solo lectura del estado de cada protocolo</p>
          </div>
        </div>
      )}

      {errorCarga && (
        <div className={`${encabezado ? "mt-4" : "mb-4"} rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700`}>
          <p role="alert">No se pudieron cargar tus protocolos. {errorCarga}</p>
          <button type="button" onClick={cargar} className={`mt-3 bg-white ${claseBotonSecundario}`}>
            Reintentar
          </button>
        </div>
      )}

      {!ordenados && !errorCarga && (
        <div className={`${encabezado ? "mt-6 " : ""}space-y-2`}>
          {Array.from({ length: 3 }).map((_, i) => (
            <Esqueleto key={i} className="h-24 w-full" />
          ))}
        </div>
      )}

      {ordenados && ordenados.length === 0 && (
        <p className={`${encabezado ? "mt-6 " : ""}text-sm text-slate-600`}>
          Todavía no diriges ningún protocolo. Cuando un alumno te registre como su director, aparecerá aquí con su
          estado y, al tener dictamen, las observaciones de los sinodales.
        </p>
      )}

      {mostrarFiltros && (
        <div className={`${encabezado ? "mt-6 " : ""}flex flex-wrap gap-2`} role="group" aria-label="Filtrar protocolos por estado">
          {filtrosDisponibles.map((f) => (
            <button
              key={f.id}
              type="button"
              aria-pressed={filtro === f.id}
              onClick={() => setFiltro(f.id)}
              className={`min-h-11 rounded-full px-4 text-sm font-semibold transition ${claseFoco} ${
                filtro === f.id ? "bg-[#1878B6] text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"
              }`}
            >
              {f.etiqueta}
            </button>
          ))}
        </div>
      )}

      {visibles && visibles.length > 0 && (
        <ul className={`${encabezado || mostrarFiltros ? "mt-6 " : ""}space-y-3`}>
          {visibles.map((p) => {
            const estado = estadoDe(p.estado);
            const directoresTexto = formatearDirectores(p.directores, usuario?.id);
            const resumen = p.resumen || p.versiones?.at(-1)?.resumen || null;
            const totalSinodales = Array.isArray(p.sinodales) ? p.sinodales.length : 0;
            const evaluados = totalSinodales > 0 ? p.sinodales.filter((s) => s.entrego).length : 0;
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
                    <p className="mt-1 text-xs text-slate-600">
                      {p.academia?.nombre ? `${p.academia.nombre} · ` : ""}
                      Registrado el {formatearFecha(p.creado_en)}
                      {directoresTexto ? ` · ${etiquetaDirectores(p.directores)} ${directoresTexto}` : ""}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <MarcaRonda protocolo={p} />
                    <Etiqueta variante={estado.variante}>{estado.etiqueta}</Etiqueta>
                  </div>
                </div>

                <FechaLimiteEtapa periodo={p.periodo} rol="director" protocolo={p} className="mt-2.5" />

                {p.estado === "en_evaluacion" && totalSinodales > 0 && (
                  <p className="mt-2 text-xs font-medium text-slate-600">
                    {evaluados} de {totalSinodales} sinodales han evaluado
                  </p>
                )}

                {resumen && (
                  <details className="group/resumen mt-3 text-sm text-slate-700">
                    <summary
                      className={`inline-flex min-h-11 cursor-pointer list-none items-center gap-1.5 rounded-lg px-1 font-semibold text-[#1878B6] [&::-webkit-details-marker]:hidden ${claseFoco}`}
                    >
                      <span>Ver resumen</span>
                      <span aria-hidden="true" className="text-slate-600 transition group-open/resumen:rotate-180">
                        ▾
                      </span>
                    </summary>
                    <p className="mt-1 whitespace-pre-line">{resumen}</p>
                  </details>
                )}

                {p.observaciones.length > 0 && (
                  <div className="mt-3 rounded-xl bg-slate-50 p-3">
                    <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                      Observaciones de los sinodales
                    </p>
                    <ul className="mt-2 space-y-2">
                      {p.observaciones.map((o, i) => (
                        <li key={i} className="text-sm text-slate-700">
                          {o.sinodal && <span className="font-semibold">{o.sinodal}</span>}
                          {o.dictamen && (
                            <span className="text-slate-600"> ({o.dictamen === "aprobado" ? "Aprobado" : "No aprobado"})</span>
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
