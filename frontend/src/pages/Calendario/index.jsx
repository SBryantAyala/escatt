import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { IconoCalendario } from "../../components/iconos";
import { useAviso } from "../../components/ui/Avisos";
import DialogoConfirmacion from "../../components/ui/DialogoConfirmacion";
import Esqueleto from "../../components/ui/Esqueleto";
import Etiqueta from "../../components/ui/Etiqueta";
import { useSesion } from "../../context/SesionContext";
import { api } from "../../lib/api";
import {
  ERROR_PERIODO,
  ETAPAS_TT,
  ETIQUETAS_ETAPA,
  TODAS_LAS_ETAPAS,
  esEtapaTT,
  esPeriodoValido,
  estadoEtapa,
  formatearDiaCorto,
  formatearFechaPublicacion,
  formatearRango,
  hoyCatt,
  validarPublicacion,
} from "../../lib/calendario";
import { ROLES_CATT, tieneRol } from "../../lib/roles";
import {
  claseBotonPrimario,
  claseBotonSecundario,
  claseFoco,
} from "../Protocolo/estilos";
import EditorEtapa from "./EditorEtapa";
import FormularioBorrador from "./FormularioBorrador";

const BADGE_ESTADO = {
  en_curso: { texto: "En curso", variante: "info", extra: "font-semibold" },
  proxima: { texto: "Próxima", variante: "alerta", extra: "font-semibold" },
  cerrada: { texto: "Cerrada", variante: "neutro", extra: "" },
};

const claseInputPeriodo = `min-h-11 w-full min-w-0 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 outline-none transition placeholder:text-slate-500 hover:border-sky-400 focus:border-[#1878B6] ${claseFoco}`;

function ordenarActividades(actividades = []) {
  return [...actividades].sort((a, b) => {
    const idxA = TODAS_LAS_ETAPAS.indexOf(a.etapa);
    const idxB = TODAS_LAS_ETAPAS.indexOf(b.etapa);
    const ordenA = idxA === -1 ? TODAS_LAS_ETAPAS.length : idxA;
    const ordenB = idxB === -1 ? TODAS_LAS_ETAPAS.length : idxB;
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
  const aviso = useAviso();
  const [searchParams, setSearchParams] = useSearchParams();
  const periodoSolicitado = searchParams.get("periodo")?.trim() || "";
  const esCatt = tieneRol(usuario, ...ROLES_CATT);
  const esEjecutivo = tieneRol(usuario, "catt_ejecutivo");

  const [calendario, setCalendario] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [sinCalendario, setSinCalendario] = useState(false);
  const [error, setError] = useState(null);
  const [intentos, setIntentos] = useState(0);

  // Selector de periodo (solo catt_ejecutivo)
  const [periodoInput, setPeriodoInput] = useState(periodoSolicitado);
  const [errorPeriodoInput, setErrorPeriodoInput] = useState(null);

  // Edición de borrador, publicación y corrección inline (solo catt_ejecutivo)
  const [editandoBorrador, setEditandoBorrador] = useState(false);
  const [etapaEnCorreccion, setEtapaEnCorreccion] = useState(null);
  const [motivosPublicacion, setMotivosPublicacion] = useState([]);
  const [errorPublicacion, setErrorPublicacion] = useState(null);
  const [dialogoPublicar, setDialogoPublicar] = useState(false);
  const [publicando, setPublicando] = useState(false);

  // Control de cambios sin guardar
  const [hayCambiosSinGuardar, setHayCambiosSinGuardar] = useState(false);
  const [accionPendienteSalir, setAccionPendienteSalir] = useState(null);

  const manejarCambioSucio = useCallback((sucio) => {
    setHayCambiosSinGuardar(Boolean(sucio));
  }, []);

  useEffect(() => {
    setPeriodoInput(periodoSolicitado);
    setErrorPeriodoInput(null);
  }, [periodoSolicitado]);

  useEffect(() => {
    if (!hayCambiosSinGuardar) return undefined;
    function alCerrarPestana(e) {
      e.preventDefault();
      e.returnValue = "";
    }
    window.addEventListener("beforeunload", alCerrarPestana);
    return () => window.removeEventListener("beforeunload", alCerrarPestana);
  }, [hayCambiosSinGuardar]);

  useEffect(() => {
    let activo = true;
    setCargando(true);
    setSinCalendario(false);
    setError(null);
    setCalendario(null);
    setEditandoBorrador(false);
    setEtapaEnCorreccion(null);
    setMotivosPublicacion([]);
    setErrorPublicacion(null);
    setHayCambiosSinGuardar(false);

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

  // Etapas del TT que el calendario publicado todavía no trae: el Secretario
  // Ejecutivo puede agregarlas después de publicar.
  const etapasTTFaltantes = useMemo(() => {
    if (!calendario?.publicado_en) return [];
    const presentes = new Set((calendario.actividades ?? []).map((a) => a.etapa));
    return ETAPAS_TT.filter((e) => !presentes.has(e));
  }, [calendario]);

  const periodoVisible = calendario?.periodo || periodoSolicitado || null;
  const fechaPublicacion = calendario?.publicado_en
    ? formatearFechaPublicacion(calendario.publicado_en)
    : "";
  const esBorrador = Boolean(calendario && !calendario.publicado_en);
  const estaPublicado = Boolean(calendario?.publicado_en);

  function ejecutarConGuardia(accion) {
    if (hayCambiosSinGuardar) {
      setAccionPendienteSalir(() => accion);
      return;
    }
    accion();
  }

  function alBuscarPeriodo(e) {
    e.preventDefault();
    const limpio = periodoInput.trim();
    if (!limpio) {
      setErrorPeriodoInput(null);
      if (periodoSolicitado) {
        ejecutarConGuardia(() => {
          setHayCambiosSinGuardar(false);
          setSearchParams({});
        });
      }
      return;
    }
    if (!esPeriodoValido(limpio)) {
      setErrorPeriodoInput(ERROR_PERIODO);
      return;
    }
    setErrorPeriodoInput(null);
    if (limpio === periodoSolicitado) {
      ejecutarConGuardia(() => {
        setHayCambiosSinGuardar(false);
        setIntentos((n) => n + 1);
      });
      return;
    }
    ejecutarConGuardia(() => {
      setHayCambiosSinGuardar(false);
      setSearchParams({ periodo: limpio });
    });
  }

  function alIntentarPublicar() {
    setErrorPublicacion(null);
    const revision = validarPublicacion(calendario?.actividades ?? [], hoyCatt());
    if (!revision.valido) {
      setMotivosPublicacion(revision.motivos);
      return;
    }
    setMotivosPublicacion([]);
    setDialogoPublicar(true);
  }

  async function confirmarPublicacion() {
    if (!calendario?.periodo) return;
    setPublicando(true);
    setErrorPublicacion(null);
    try {
      const publicado = await api(
        `/api/calendario/${encodeURIComponent(calendario.periodo)}/publicar`,
        { method: "POST" },
      );
      setDialogoPublicar(false);
      setMotivosPublicacion([]);
      setCalendario(publicado);
      aviso.exito("Calendario publicado.");
    } catch (err) {
      setDialogoPublicar(false);
      setErrorPublicacion(err?.message || "No se pudo publicar el calendario. Inténtalo de nuevo.");
    } finally {
      setPublicando(false);
    }
  }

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

      {esEjecutivo && (
        <form
          onSubmit={alBuscarPeriodo}
          noValidate
          className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs"
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="min-w-0 flex-1 sm:max-w-xs">
              <label
                htmlFor="calendario-periodo"
                className="mb-1 block text-sm font-semibold text-slate-800"
              >
                Periodo
              </label>
              <input
                id="calendario-periodo"
                type="text"
                value={periodoInput}
                onChange={(e) => {
                  setPeriodoInput(e.target.value);
                  if (errorPeriodoInput) setErrorPeriodoInput(null);
                }}
                placeholder="2027-1"
                aria-describedby="calendario-periodo-ayuda"
                aria-invalid={Boolean(errorPeriodoInput) || undefined}
                className={claseInputPeriodo}
              />
            </div>
            <button
              type="submit"
              className={`${claseBotonSecundario} min-h-11 shrink-0 bg-white`}
            >
              Ver periodo
            </button>
          </div>
          <p id="calendario-periodo-ayuda" className="mt-1.5 text-xs text-slate-600">
            Ejemplo: 2027-1. Déjalo vacío para consultar el periodo vigente.
          </p>
          {errorPeriodoInput && (
            <p role="alert" className="mt-2 text-sm font-medium text-rose-700">
              {errorPeriodoInput}
            </p>
          )}
        </form>
      )}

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

      {!cargando && sinCalendario && !editandoBorrador && (
        <section
          aria-live="polite"
          className="rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-xs sm:p-8"
        >
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-sky-50 text-[#1878B6]">
            <IconoCalendario className="h-6 w-6" />
          </span>
          {esEjecutivo ? (
            <>
              <p className="mt-4 text-base font-semibold text-slate-800">
                {periodoSolicitado
                  ? `Aún no hay calendario para el periodo ${periodoSolicitado}.`
                  : "Aún no hay calendario para el periodo vigente."}
              </p>
              <div className="mt-5">
                <button
                  type="button"
                  onClick={() => setEditandoBorrador(true)}
                  className={claseBotonPrimario}
                >
                  Crear calendario
                </button>
              </div>
            </>
          ) : (
            <p className="mt-4 text-base font-semibold text-slate-800">
              La CATT todavía no publica el calendario de actividades de este periodo.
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
            className={`${claseBotonSecundario} min-h-11 border-rose-200 bg-white text-rose-800 hover:bg-rose-100`}
          >
            Reintentar
          </button>
        </div>
      )}

      {!cargando && esEjecutivo && editandoBorrador && (
        <FormularioBorrador
          periodoInicial={calendario?.periodo || periodoSolicitado}
          actividadesIniciales={calendario?.actividades ?? []}
          esNuevo={!calendario}
          onCambioSucio={manejarCambioSucio}
          onGuardado={(guardado) => {
            setCalendario(guardado);
            setSinCalendario(false);
            setEditandoBorrador(false);
            setMotivosPublicacion([]);
            setErrorPublicacion(null);
            setPeriodoInput(guardado.periodo);
            if (periodoSolicitado && guardado.periodo !== periodoSolicitado) {
              setSearchParams({ periodo: guardado.periodo });
            } else if (!periodoSolicitado && !calendario) {
              setSearchParams({ periodo: guardado.periodo });
            }
          }}
          onCancelar={() =>
            ejecutarConGuardia(() => {
              setHayCambiosSinGuardar(false);
              setEditandoBorrador(false);
            })
          }
        />
      )}

      {!cargando && calendario && !editandoBorrador && (
        <>
          {esEjecutivo && esBorrador && (
            <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setMotivosPublicacion([]);
                    setErrorPublicacion(null);
                    setEditandoBorrador(true);
                  }}
                  className={`${claseBotonSecundario} min-h-11 bg-white`}
                >
                  Editar borrador
                </button>
                <button
                  type="button"
                  onClick={alIntentarPublicar}
                  disabled={publicando}
                  className={claseBotonPrimario}
                >
                  Publicar calendario
                </button>
              </div>

              {motivosPublicacion.length > 0 && (
                <div
                  role="alert"
                  className="space-y-1.5 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950"
                >
                  <p className="font-semibold">
                    Todavía no se puede publicar el calendario:
                  </p>
                  <ul className="list-disc space-y-1 pl-5">
                    {motivosPublicacion.map((motivo) => (
                      <li key={motivo}>{motivo}</li>
                    ))}
                  </ul>
                </div>
              )}

              {errorPublicacion && (
                <div
                  role="alert"
                  className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800"
                >
                  {errorPublicacion}
                </div>
              )}
            </div>
          )}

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
              const editandoEsta = etapaEnCorreccion === actividad.etapa;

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

              const primeraTT = esEtapaTT(actividad.etapa) && !esEtapaTT(etapas[indice - 1]?.etapa);

              return (
                <Fragment key={actividad.id ?? actividad.etapa}>
                {primeraTT && (
                  <li className="pt-3">
                    <h2 className="text-lg font-bold text-[#102D4B]">Trabajo Terminal</h2>
                    <p className="mt-1 text-sm text-slate-700">
                      Fechas de entrega de documentos, calificaciones y presentaciones.
                    </p>
                  </li>
                )}
                <li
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
                    <div className="flex flex-wrap items-center gap-2 pl-10 sm:shrink-0 sm:flex-col sm:items-end sm:pl-0">
                      <Etiqueta variante={badge.variante} className={`shrink-0 ${badge.extra}`}>
                        {badge.texto}
                      </Etiqueta>
                      {esEjecutivo && estaPublicado && (
                        actividad.estado === "proxima" || (esEtapaTT(actividad.etapa) && actividad.estado !== "cerrada") ? (
                          !editandoEsta && (
                            <button
                              type="button"
                              onClick={() =>
                                ejecutarConGuardia(() => {
                                  setHayCambiosSinGuardar(false);
                                  setEtapaEnCorreccion(actividad.etapa);
                                })
                              }
                              className={`${claseBotonSecundario} min-h-11 bg-white`}
                            >
                              Corregir fechas
                            </button>
                          )
                        ) : (
                          <span className="text-sm text-slate-700">
                            {esEtapaTT(actividad.etapa) ? "Ya cerró, no se puede corregir" : "Ya inició, no se puede corregir"}
                          </span>
                        )
                      )}
                    </div>
                  </div>

                  {esEjecutivo && estaPublicado && editandoEsta && (
                    <EditorEtapa
                      periodo={calendario.periodo}
                      actividad={actividad}
                      actividadesActuales={calendario.actividades}
                      onCambioSucio={manejarCambioSucio}
                      onGuardado={(actualizado) => {
                        setCalendario(actualizado);
                        setEtapaEnCorreccion(null);
                      }}
                      onCancelar={() =>
                        ejecutarConGuardia(() => {
                          setHayCambiosSinGuardar(false);
                          setEtapaEnCorreccion(null);
                        })
                      }
                    />
                  )}
                </li>
                </Fragment>
              );
            })}
          </ol>

          {esEjecutivo && estaPublicado && etapasTTFaltantes.length > 0 && (
            <section
              aria-labelledby="calendario-tt-faltantes"
              className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5"
            >
              <div>
                <h2 id="calendario-tt-faltantes" className="text-base font-semibold text-slate-900">
                  Etapas del Trabajo Terminal sin fechas
                </h2>
                <p className="mt-1 text-sm text-slate-700">
                  Se pueden agregar ahora, aunque el calendario ya esté publicado.
                </p>
              </div>
              <ul className="space-y-3">
                {etapasTTFaltantes.map((etapa) => (
                  <li key={etapa} className="rounded-xl border border-slate-200 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-slate-900">{ETIQUETAS_ETAPA[etapa]}</span>
                      {etapaEnCorreccion !== etapa && (
                        <button
                          type="button"
                          onClick={() =>
                            ejecutarConGuardia(() => {
                              setHayCambiosSinGuardar(false);
                              setEtapaEnCorreccion(etapa);
                            })
                          }
                          className={`${claseBotonSecundario} min-h-11 bg-white`}
                        >
                          Agregar fechas
                        </button>
                      )}
                    </div>
                    {etapaEnCorreccion === etapa && (
                      <EditorEtapa
                        periodo={calendario.periodo}
                        actividad={{ etapa, inicio: "", fin: "", nota: "" }}
                        actividadesActuales={calendario.actividades}
                        onCambioSucio={manejarCambioSucio}
                        onGuardado={(actualizado) => {
                          setCalendario(actualizado);
                          setEtapaEnCorreccion(null);
                        }}
                        onCancelar={() =>
                          ejecutarConGuardia(() => {
                            setHayCambiosSinGuardar(false);
                            setEtapaEnCorreccion(null);
                          })
                        }
                      />
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}

      <DialogoConfirmacion
        abierto={dialogoPublicar}
        titulo="Publicar calendario"
        descripcion="Al publicar, alumnos, docentes y presidentes verán estas fechas. Después solo podrás corregir etapas que aún no hayan iniciado."
        etiquetaConfirmar="Publicar"
        cargando={publicando}
        onConfirmar={confirmarPublicacion}
        onCancelar={() => {
          if (!publicando) setDialogoPublicar(false);
        }}
      />

      <DialogoConfirmacion
        abierto={Boolean(accionPendienteSalir)}
        titulo="Tienes cambios sin guardar"
        descripcion="Si sales ahora, perderás los cambios que hiciste en el calendario."
        etiquetaConfirmar="Salir sin guardar"
        onConfirmar={() => {
          const accion = accionPendienteSalir;
          setAccionPendienteSalir(null);
          setHayCambiosSinGuardar(false);
          accion?.();
        }}
        onCancelar={() => setAccionPendienteSalir(null)}
      />
    </div>
  );
}
