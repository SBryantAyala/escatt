import { useCallback, useEffect, useState } from "react";
import Esqueleto from "../../components/ui/Esqueleto";
import Etiqueta from "../../components/ui/Etiqueta";
import { IconoFlujo } from "../../components/iconos";
import { api } from "../../lib/api";
import { nombreDirector } from "../../lib/directores";
import { formatearFecha } from "../../lib/fechas";
import { nombresIntegrantes } from "../../lib/integrantes";
import { ROLES_GESTION, tieneRol } from "../../lib/roles";
import { ESTADOS_BAJA_PERMITIDA, ETAPAS_TT, estadoTT } from "../../lib/trabajosTerminales";
import { claseBotonSecundario, claseInput, claseLabel } from "../Protocolo/estilos";
import AprobadosSinTT from "./AprobadosSinTT";
import AsignarSeguimiento from "./AsignarSeguimiento";
import DetalleSeguimiento from "./DetalleSeguimiento";
import DialogoBaja from "./DialogoBaja";
import FormularioAlta from "./FormularioAlta";
import Incumplimientos from "./Incumplimientos";
import RevisionDocumentacion from "./RevisionDocumentacion";
import PanelEvaluacionTT from "./PanelEvaluacionTT";

// Listado de TT inscritos para la CATT (HU-M3-02), con filtros por periodo,
// etapa, estado y seguimiento. El Secretario Ejecutivo asigna el grupo y el
// profesor de seguimiento por TT o por lote (HU-M3-03); toda la CATT ve el
// historial de asignaciones y de avances. Secretario Ejecutivo y personal auxiliar además dan de alta
// (por lote desde «Aprobados sin TT», o uno solo con el formulario de respaldo)
// y de baja; Consulta solo lee. Toda la CATT ve y descarga la documentación
// entregada (HU-M3-07); aprobarla o rechazarla es solo del Secretario Ejecutivo.
// Desde «Evaluar / Cierre» el Secretario Ejecutivo y el personal auxiliar abren
// la evaluación y el cierre del TT (Módulo 4); Consulta no lo ve.
export default function VistaCatt({ actor }) {
  const puedeGestionar = tieneRol(actor, ...ROLES_GESTION);
  const puedeValidar = tieneRol(actor, "catt_ejecutivo");
  const puedeAsignar = puedeValidar;
  const [filtros, setFiltros] = useState({ periodo: "", etapa: "", estado: "", seguimiento: "" });
  const [seleccion, setSeleccion] = useState(() => new Set());
  const [ttSeguimiento, setTtSeguimiento] = useState(null);
  const [ttRevision, setTtRevision] = useState(null);
  const [lista, setLista] = useState(null);
  const [periodos, setPeriodos] = useState([]);
  const [errorCarga, setErrorCarga] = useState(null);
  const [alta, setAlta] = useState(false);
  const [sinTT, setSinTT] = useState(null);
  const [ttBaja, setTtBaja] = useState(null);
  const [ttEvaluacionId, setTtEvaluacionId] = useState(null);

  const cargar = useCallback(() => {
    setLista(null);
    setErrorCarga(null);
    const params = new URLSearchParams();
    if (filtros.periodo) params.set("periodo", filtros.periodo);
    if (filtros.etapa) params.set("etapa", filtros.etapa);
    const consulta = params.toString();
    api(`/api/trabajos-terminales${consulta ? `?${consulta}` : ""}`)
      .then((datos) => {
        const filas = Array.isArray(datos) ? datos : [];
        setLista(filas);
        setPeriodos((previos) => [...new Set([...previos, ...filas.map((t) => t.periodo)])].sort());
      })
      .catch((e) => setErrorCarga(e.message));
  }, [filtros]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  const cargarSinTT = useCallback(() => {
    if (!puedeGestionar) return;
    api("/api/trabajos-terminales/aprobados-sin-tt")
      .then((datos) => setSinTT(Array.isArray(datos) ? datos : []))
      .catch((e) => setErrorCarga(e.message));
  }, [puedeGestionar]);

  useEffect(() => {
    cargarSinTT();
  }, [cargarSinTT]);

  const refrescar = useCallback(() => {
    cargar();
    cargarSinTT();
  }, [cargar, cargarSinTT]);

  const hayFiltros = Boolean(filtros.periodo || filtros.etapa || filtros.estado || filtros.seguimiento);
  // El estado y el seguimiento se filtran en el navegador: la API filtra por
  // periodo y etapa.
  const visibles =
    lista?.filter(
      (t) =>
        (!filtros.estado || t.estado === filtros.estado) &&
        (!filtros.seguimiento || !t.seguimiento.grupo),
    ) ?? null;
  // Consulta solo tiene acciones cuando hay documentación que ver.
  const hayAcciones = puedeGestionar || Boolean(visibles?.some((t) => t.entrega));
  // Lo elegido que ya no está a la vista (otro filtro, otra recarga) no se envía.
  const elegidos = lista?.filter((t) => seleccion.has(t.id) && ESTADOS_BAJA_PERMITIDA.includes(t.estado)) ?? [];
  const seleccionables = visibles?.filter((t) => ESTADOS_BAJA_PERMITIDA.includes(t.estado)) ?? [];
  const todosElegidos = seleccionables.length > 0 && seleccionables.every((t) => seleccion.has(t.id));

  function alternar(id) {
    setSeleccion((previa) => {
      const nueva = new Set(previa);
      if (nueva.has(id)) nueva.delete(id);
      else nueva.add(id);
      return nueva;
    });
  }

  function alternarTodos() {
    setSeleccion(todosElegidos ? new Set() : new Set(seleccionables.map((t) => t.id)));
  }
  const revision = ttRevision ? lista?.find((t) => t.id === ttRevision) : null;

  return (
    <div className="min-w-0 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-sky-100 text-[#1878B6]">
            <IconoFlujo className="h-6 w-6" />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-bold text-slate-900">Trabajos Terminales</h1>
              {!puedeGestionar && <Etiqueta variante="neutro">Solo lectura</Etiqueta>}
            </div>
            <p className="mt-1 text-sm text-slate-600">TT inscritos, evaluación y cierre por periodo y etapa</p>
          </div>
        </div>
        {puedeGestionar && !alta && (
          <button type="button" onClick={() => setAlta(true)} disabled={!sinTT} className={claseBotonSecundario}>
            Dar de alta un TT
          </button>
        )}
      </div>

      {puedeGestionar && alta && sinTT && (
        <FormularioAlta
          protocolos={sinTT}
          periodosUsados={periodos}
          onCancelar={() => setAlta(false)}
          onCreado={() => {
            setAlta(false);
            refrescar();
          }}
        />
      )}

      {puedeGestionar && sinTT && <AprobadosSinTT aprobados={sinTT} periodosUsados={periodos} onCambio={refrescar} />}
      {puedeGestionar && !sinTT && !errorCarga && <Esqueleto className="h-24 w-full" />}

      <Incumplimientos puedeResolver={puedeValidar} refresco={lista} onCambio={refrescar} />

      {puedeAsignar && ttSeguimiento && (
        <AsignarSeguimiento
          tts={ttSeguimiento}
          onCerrar={() => setTtSeguimiento(null)}
          onHecho={() => {
            setTtSeguimiento(null);
            setSeleccion(new Set());
            refrescar();
          }}
        />
      )}

      {revision && (
        <RevisionDocumentacion
          tt={revision}
          puedeValidar={puedeValidar}
          onCerrar={() => setTtRevision(null)}
          onCambio={refrescar}
        />
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="min-w-0">
          <label htmlFor="filtro-tt-periodo" className={claseLabel}>
            Periodo
          </label>
          <select
            id="filtro-tt-periodo"
            value={filtros.periodo}
            onChange={(e) => setFiltros((f) => ({ ...f, periodo: e.target.value }))}
            className={claseInput}
          >
            <option value="">Todos</option>
            {periodos.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        </div>
        <div className="min-w-0">
          <label htmlFor="filtro-tt-etapa" className={claseLabel}>
            Etapa
          </label>
          <select
            id="filtro-tt-etapa"
            value={filtros.etapa}
            onChange={(e) => setFiltros((f) => ({ ...f, etapa: e.target.value }))}
            className={claseInput}
          >
            <option value="">Todas</option>
            {ETAPAS_TT.map((et) => (
              <option key={et.valor} value={et.valor}>
                {et.etiqueta}
              </option>
            ))}
          </select>
        </div>
        <div className="min-w-0">
          <label htmlFor="filtro-tt-estado" className={claseLabel}>
            Estado
          </label>
          <select
            id="filtro-tt-estado"
            value={filtros.estado}
            onChange={(e) => setFiltros((f) => ({ ...f, estado: e.target.value }))}
            className={claseInput}
          >
            <option value="">Todos</option>
            {["inscrito", "documentacion_entregada", "listo_para_presentar", "reprobado_incumplimiento", "baja"].map((e) => (
              <option key={e} value={e}>
                {estadoTT(e).etiqueta}
              </option>
            ))}
          </select>
        </div>
        <div className="min-w-0">
          <label htmlFor="filtro-tt-seguimiento" className={claseLabel}>
            Seguimiento
          </label>
          <select
            id="filtro-tt-seguimiento"
            value={filtros.seguimiento}
            onChange={(e) => setFiltros((f) => ({ ...f, seguimiento: e.target.value }))}
            className={claseInput}
          >
            <option value="">Todos</option>
            <option value="sin_asignar">Sin asignar</option>
          </select>
        </div>
      </div>

      {errorCarga && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700"
        >
          <p className="min-w-0 flex-1">No se pudieron cargar los trabajos terminales. {errorCarga}</p>
          <button
            type="button"
            onClick={refrescar}
            className={`${claseBotonSecundario} border-red-200 bg-white text-red-700 hover:bg-red-100`}
          >
            Reintentar
          </button>
        </div>
      )}
      {!lista && !errorCarga && <Esqueleto className="h-24 w-full" />}
      {visibles?.length === 0 && (
        <div className="rounded-3xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
          {hayFiltros ? "Ningún TT coincide con esos filtros." : "Todavía no hay TT inscritos."}
        </div>
      )}
      {puedeAsignar && elegidos.length > 0 && !ttSeguimiento && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4">
          <p className="text-sm text-slate-700">
            {elegidos.length === 1 ? "1 TT elegido" : `${elegidos.length} TT elegidos`}
          </p>
          <button type="button" onClick={() => setTtSeguimiento(elegidos)} className={claseBotonSecundario}>
            Asignar grupo y profesor ({elegidos.length})
          </button>
        </div>
      )}
      {visibles?.length > 0 && (
        <div className="relative overflow-x-auto rounded-2xl border border-slate-200 bg-white">
          <table className="w-full text-left text-sm">
            <caption className="sr-only">Trabajos terminales inscritos</caption>
            <thead>
              <tr className="border-b border-slate-200 text-slate-700">
                {puedeAsignar && (
                  <th scope="col" className="w-14 py-1 pl-2 pr-2 font-semibold">
                    <label className="flex min-h-11 min-w-11 cursor-pointer items-center justify-center">
                      <input
                        type="checkbox"
                        checked={todosElegidos}
                        onChange={alternarTodos}
                        disabled={seleccionables.length === 0}
                        aria-label="Elegir todos los TT en curso de la lista"
                        className="h-5 w-5 accent-[#1878B6]"
                      />
                    </label>
                  </th>
                )}
                <th scope="col" className={`py-2 ${puedeAsignar ? "" : "pl-4 "}pr-4 font-semibold`}>Trabajo</th>
                <th scope="col" className="py-2 pr-4 font-semibold">Etapa</th>
                <th scope="col" className="py-2 pr-4 font-semibold">Periodo</th>
                <th scope="col" className="py-2 pr-4 font-semibold">Equipo</th>
                <th scope="col" className="py-2 pr-4 font-semibold">Directores</th>
                <th scope="col" className="py-2 pr-4 font-semibold">Estado</th>
                <th scope="col" className="py-2 pr-4 font-semibold">Seguimiento</th>
                <th scope="col" className="py-2 pr-4 font-semibold">Alta</th>
                {hayAcciones && <th scope="col" className="py-2 pr-4 font-semibold">Acciones</th>}
              </tr>
            </thead>
            <tbody>
              {visibles.map((tt) => {
                const estado = estadoTT(tt.estado);
                return (
                  <tr key={tt.id} className="border-b border-slate-100 align-top last:border-0">
                    {puedeAsignar && (
                      <td className="py-1 pl-2 pr-2">
                        {ESTADOS_BAJA_PERMITIDA.includes(tt.estado) && (
                          <label className="flex min-h-11 min-w-11 cursor-pointer items-center justify-center">
                            <input
                              type="checkbox"
                              checked={seleccion.has(tt.id)}
                              onChange={() => alternar(tt.id)}
                              aria-label={`Elegir «${tt.titulo}» (${tt.etapa})`}
                              className="h-5 w-5 accent-[#1878B6]"
                            />
                          </label>
                        )}
                      </td>
                    )}
                    <th scope="row" className={`py-3 ${puedeAsignar ? "" : "pl-4 "}pr-4 font-semibold text-slate-900`}>{tt.titulo}</th>
                    <td className="py-3 pr-4"><Etiqueta variante="info" className="whitespace-nowrap">{tt.etapa}</Etiqueta></td>
                    <td className="py-3 pr-4 text-slate-700">{tt.periodo}</td>
                    <td className="py-3 pr-4 text-slate-700">{nombresIntegrantes(tt)}</td>
                    <td className="py-3 pr-4 text-slate-700">{tt.directores.map(nombreDirector).join(", ")}</td>
                    <td className="py-3 pr-4">
                      <Etiqueta variante={estado.variante}>{estado.etiqueta}</Etiqueta>
                      {tt.baja && (
                        <details className="mt-2 text-slate-700">
                          <summary className="cursor-pointer font-medium text-[#0F5C8C]">Ver motivo</summary>
                          <p className="mt-1">{tt.baja.motivo}</p>
                          <p className="mt-1">
                            {formatearFecha(tt.baja.en)}
                            {tt.baja.por ? ` · ${tt.baja.por}` : ""}
                          </p>
                        </details>
                      )}
                      {tt.incumplimiento && (
                        <details className="mt-2 text-slate-700">
                          <summary className="cursor-pointer font-medium text-[#0F5C8C]">Ver motivo</summary>
                          <p className="mt-1">{tt.incumplimiento.motivo}</p>
                        </details>
                      )}
                    </td>
                    <td className="py-3 pr-4">
                      <DetalleSeguimiento tt={tt}>
                        {puedeAsignar && ESTADOS_BAJA_PERMITIDA.includes(tt.estado) && (
                          <button
                            type="button"
                            onClick={() => setTtSeguimiento([tt])}
                            aria-label={`${tt.seguimiento.grupo ? "Reasignar" : "Asignar"} el seguimiento del TT «${tt.titulo}» (${tt.etapa})`}
                            className={`${claseBotonSecundario} whitespace-nowrap`}
                          >
                            {tt.seguimiento.grupo ? "Reasignar" : "Asignar"}
                          </button>
                        )}
                      </DetalleSeguimiento>
                    </td>
                    <td className="py-3 pr-4 text-slate-700">{formatearFecha(tt.alta_en)}</td>
                    {hayAcciones && (
                    <td className="py-2 pr-4">
                      <div className="flex flex-wrap gap-2">
                        {tt.entrega && (
                          <button
                            type="button"
                            onClick={() => setTtRevision(tt.id)}
                            aria-label={`${puedeValidar && tt.estado === "documentacion_entregada" ? "Revisar" : "Ver"} la documentación del TT «${tt.titulo}» (${tt.etapa})`}
                            className={`${claseBotonSecundario} whitespace-nowrap`}
                          >
                            {puedeValidar && tt.estado === "documentacion_entregada" ? "Revisar documentación" : "Ver documentación"}
                          </button>
                        )}
                        {puedeGestionar && tt.estado !== "baja" && (
                          <button
                            type="button"
                            onClick={() => setTtEvaluacionId(tt.id)}
                            className={`${claseBotonSecundario} whitespace-nowrap`}
                          >
                            Evaluar / Cierre
                          </button>
                        )}
                        {puedeGestionar && ESTADOS_BAJA_PERMITIDA.includes(tt.estado) && (
                          <button
                            type="button"
                            onClick={() => setTtBaja(tt)}
                            aria-label={`Dar de baja el TT «${tt.titulo}» (${tt.etapa})`}
                            className={`${claseBotonSecundario} whitespace-nowrap border-red-200 text-red-700 hover:bg-red-50`}
                          >
                            Dar de baja
                          </button>
                        )}
                      </div>
                    </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {ttEvaluacionId && (
        <PanelEvaluacionTT ttId={ttEvaluacionId} actor={actor} onActualizado={refrescar} />
      )}

      {puedeGestionar && (
        <DialogoBaja
          tt={ttBaja}
          onCerrar={() => setTtBaja(null)}
          onHecha={() => {
            setTtBaja(null);
            refrescar();
          }}
        />
      )}
    </div>
  );
}
