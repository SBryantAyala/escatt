import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { IconoCalendario } from "../../components/iconos";
import Esqueleto from "../../components/ui/Esqueleto";
import Etiqueta from "../../components/ui/Etiqueta";
import { useSesion } from "../../context/SesionContext";
import { api } from "../../lib/api";
import {
  ETAPAS,
  ETIQUETAS_ETAPA,
  estadoEtapa,
  formatearDiaCorto,
  formatearFechaPublicacion,
  formatearRango,
  hoyCatt,
} from "../../lib/calendario";
import { ROLES_CATT, tieneRol } from "../../lib/roles";
import { claseBotonSecundario } from "../Protocolo/estilos";

const BADGE_ESTADO = {
  en_curso: { texto: "En curso", variante: "info", extra: "font-semibold" },
  proxima: { texto: "Próxima", variante: "alerta", extra: "font-semibold" },
  cerrada: { texto: "Cerrada", variante: "neutro", extra: "!text-slate-700" },
};

function ordenarActividades(actividades = []) {
  return [...actividades].sort((a, b) => {
    const idxA = ETAPAS.indexOf(a.etapa);
    const idxB = ETAPAS.indexOf(b.etapa);
    const ordenA = idxA === -1 ? ETAPAS.length : idxA;
    const ordenB = idxB === -1 ? ETAPAS.length : idxB;
    return ordenA - ordenB;
  });
}

function resumenActual(etapas) {
  const enCurso = etapas.filter((e) => e.estado === "en_curso");
  if (enCurso.length > 0) {
    const actual = enCurso[0];
    const nombre = ETIQUETAS_ETAPA[actual.etapa] ?? actual.etapa;
    const sufijo = enCurso.length > 1 ? ` · y ${enCurso.length - 1} más en curso` : "";
    return {
      tipo: "en_curso",
      texto: `Ahora: ${nombre}, hasta el ${formatearDiaCorto(actual.fin)}${sufijo}`,
    };
  }
  const siguiente = etapas.find((e) => e.estado === "proxima");
  if (siguiente) {
    const nombre = ETIQUETAS_ETAPA[siguiente.etapa] ?? siguiente.etapa;
    const fecha =
      siguiente.inicio === siguiente.fin
        ? `el ${formatearDiaCorto(siguiente.inicio)}`
        : `inicia el ${formatearDiaCorto(siguiente.inicio)}`;
    return {
      tipo: "proxima",
      etapaSiguiente: siguiente.etapa,
      texto: `Sigue: ${nombre}, ${fecha}`,
    };
  }
  if (etapas.length > 0) {
    return {
      tipo: "cerrada",
      texto: "Todas las etapas de este periodo han concluido.",
    };
  }
  return null;
}

export default function CalendarioPage() {
  const { usuario } = useSesion();
  const [searchParams] = useSearchParams();
  const periodoSolicitado = searchParams.get("periodo")?.trim() || "";
  const esCatt = tieneRol(usuario, ...ROLES_CATT);

  const [calendario, setCalendario] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [sinCalendario, setSinCalendario] = useState(false);
  const [error, setError] = useState(null);
  const [intentos, setIntentos] = useState(0);

  useEffect(() => {
    let activo = true;
    setCargando(true);
    setSinCalendario(false);
    setError(null);
    setCalendario(null);

    const ruta = periodoSolicitado
      ? `/api/calendario?periodo=${encodeURIComponent(periodoSolicitado)}`
      : "/api/calendario";

    api(ruta)
      .then((datos) => {
        if (!activo) return;
        setCalendario(datos);
      })
      .catch((err) => {
        if (!activo) return;
        if (err?.status === 404) {
          setSinCalendario(true);
        } else {
          setError(err?.message || "Error de conexión.");
        }
      })
      .finally(() => {
        if (activo) setCargando(false);
      });

    return () => {
      activo = false;
    };
  }, [periodoSolicitado, intentos]);

  const { etapas, resumen } = useMemo(() => {
    if (!calendario?.actividades) return { etapas: [], resumen: null };
    const hoy = hoyCatt();
    const ordenadas = ordenarActividades(calendario.actividades).map((actividad) => ({
      ...actividad,
      estado: estadoEtapa(actividad, hoy),
    }));
    return { etapas: ordenadas, resumen: resumenActual(ordenadas) };
  }, [calendario]);

  const periodoVisible = calendario?.periodo || periodoSolicitado || null;
  const fechaPublicacion = calendario?.publicado_en
    ? formatearFechaPublicacion(calendario.publicado_en)
    : "";

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <header className="space-y-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <h1 className="text-2xl font-bold text-[#102D4B]">Calendario de actividades</h1>
          {periodoVisible && (
            <Etiqueta variante="info" className="text-sm font-semibold">
              Periodo {periodoVisible}
            </Etiqueta>
          )}
        </div>
        <p className="text-sm text-slate-600">
          Consulta las fechas oficiales de cada etapa del proceso de Trabajo Terminal.
        </p>
        {!cargando && calendario && esCatt && !calendario.publicado_en && (
          <div role="status" className="pt-1">
            <Etiqueta
              variante="alerta"
              className="!rounded-xl !px-3.5 !py-1.5 text-xs font-semibold leading-snug !text-amber-800 !ring-amber-300 sm:text-sm"
            >
              Borrador, aún no visible para los alumnos y docentes
            </Etiqueta>
          </div>
        )}
        {!cargando && fechaPublicacion && (
          <p className="text-xs text-slate-600">Publicado el {fechaPublicacion}</p>
        )}
      </header>

      {cargando && (
        <div
          role="status"
          aria-label="Cargando calendario de actividades"
          className="space-y-3"
        >
          <Esqueleto className="h-12 w-full !rounded-2xl" />
          {Array.from({ length: 5 }, (_, i) => (
            <Esqueleto key={i} className="h-24 w-full !rounded-2xl" />
          ))}
        </div>
      )}

      {!cargando && sinCalendario && (
        <section
          aria-live="polite"
          className="rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-xs sm:p-8"
        >
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-sky-50 text-[#1878B6]">
            <IconoCalendario className="h-6 w-6" />
          </span>
          <p className="mt-4 text-base font-semibold text-slate-800">
            La CATT todavía no publica el calendario de actividades de este periodo.
          </p>
          {esCatt && (
            <p className="mt-2 text-sm text-slate-600">
              La edición del calendario llegará en la siguiente actualización.
            </p>
          )}
        </section>
      )}

      {!cargando && error && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-800"
        >
          <p className="font-medium">
            No se pudo cargar el calendario de actividades. Revisa tu conexión e inténtalo de nuevo.
          </p>
          <button
            type="button"
            onClick={() => setIntentos((n) => n + 1)}
            className={`${claseBotonSecundario} border-rose-200 bg-white text-rose-800 hover:bg-rose-100`}
          >
            Reintentar
          </button>
        </div>
      )}

      {!cargando && calendario && (
        <>
          {resumen && (
            <div
              role="status"
              className={`rounded-2xl border px-4 py-3 text-sm font-semibold ${
                resumen.tipo === "en_curso"
                  ? "border-[#1878B6]/35 bg-sky-50 text-[#102D4B]"
                  : resumen.tipo === "proxima"
                    ? "border-amber-300/80 bg-amber-50/75 text-amber-950"
                    : "border-slate-200 bg-slate-50 text-slate-700"
              }`}
            >
              {resumen.texto}
            </div>
          )}

          <ol className="space-y-3">
            {etapas.map((actividad, indice) => {
              const badge = BADGE_ESTADO[actividad.estado] ?? BADGE_ESTADO.proxima;
              const esEnCurso = actividad.estado === "en_curso";
              const esSiguiente =
                resumen?.tipo === "proxima" && resumen.etapaSiguiente === actividad.etapa;
              const nombre = ETIQUETAS_ETAPA[actividad.etapa] ?? actividad.etapa;

              const estiloTarjeta = esEnCurso
                ? "border-[#1878B6]/50 bg-sky-50/60 shadow-sm ring-1 ring-[#1878B6]/20"
                : esSiguiente
                  ? "border-amber-300 bg-amber-50/45 shadow-sm ring-1 ring-amber-200/80"
                  : actividad.estado === "cerrada"
                    ? "border-slate-200/90 bg-slate-50/70"
                    : "border-slate-200 bg-white";

              const estiloNumero = esEnCurso
                ? "bg-[#1878B6] text-white"
                : esSiguiente
                  ? "bg-amber-600 text-white"
                  : "bg-slate-200 text-slate-700";

              return (
                <li
                  key={actividad.id ?? actividad.etapa}
                  className={`rounded-2xl border p-4 transition sm:p-5 ${estiloTarjeta}`}
                >
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
                    <div className="flex min-w-0 items-start gap-3">
                      <span
                        aria-hidden="true"
                        className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold tabular-nums ${estiloNumero}`}
                      >
                        {indice + 1}
                      </span>
                      <div className="min-w-0 space-y-1">
                        <h2
                          className={`text-base font-semibold leading-snug ${
                            actividad.estado === "cerrada" ? "text-slate-700" : "text-slate-900"
                          }`}
                        >
                          {nombre}
                        </h2>
                        <p className="flex flex-wrap items-center gap-1.5 text-sm font-medium text-slate-700">
                          <IconoCalendario className="h-4 w-4 shrink-0 text-slate-600" />
                          <span>{formatearRango(actividad.inicio, actividad.fin)}</span>
                        </p>
                        {actividad.nota && (
                          <p className="pt-0.5 text-sm leading-relaxed text-slate-600">
                            {actividad.nota}
                          </p>
                        )}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center pl-10 sm:pl-0">
                      <Etiqueta variante={badge.variante} className={`shrink-0 ${badge.extra}`}>
                        {badge.texto}
                      </Etiqueta>
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
        </>
      )}
    </div>
  );
}
