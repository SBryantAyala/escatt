import { useCallback, useEffect, useState } from "react";
import Esqueleto from "../../components/ui/Esqueleto";
import Etiqueta from "../../components/ui/Etiqueta";
import { IconoFlujo } from "../../components/iconos";
import { api } from "../../lib/api";
import { nombreDirector } from "../../lib/directores";
import { formatearFecha } from "../../lib/fechas";
import { nombresIntegrantes } from "../../lib/integrantes";
import { ROLES_GESTION, tieneRol } from "../../lib/roles";
import { ETAPAS_TT, estadoTT } from "../../lib/trabajosTerminales";
import { claseBotonPrimario, claseBotonSecundario, claseInput, claseLabel } from "../Protocolo/estilos";
import FormularioAlta from "./FormularioAlta";

// Listado de TT inscritos para la CATT (HU-M3-02), con filtros por periodo y
// etapa. Secretario Ejecutivo y personal auxiliar además dan de alta; Consulta
// solo lee.
export default function VistaCatt({ actor }) {
  const puedeGestionar = tieneRol(actor, ...ROLES_GESTION);
  const [filtros, setFiltros] = useState({ periodo: "", etapa: "" });
  const [lista, setLista] = useState(null);
  const [periodos, setPeriodos] = useState([]);
  const [errorCarga, setErrorCarga] = useState(null);
  const [alta, setAlta] = useState(false);
  const [aprobados, setAprobados] = useState([]);
  const [periodosUsados, setPeriodosUsados] = useState([]);
  const [preparandoAlta, setPreparandoAlta] = useState(false);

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
        // Las opciones del filtro son los periodos que ya se vieron: no
        // desaparecen al filtrar por uno.
        setPeriodos((previos) => [...new Set([...previos, ...filas.map((t) => t.periodo)])].sort());
      })
      .catch((e) => setErrorCarga(e.message));
  }, [filtros]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  // El formulario se abre ya con los protocolos cargados: si no, mostraría
  // «no hay protocolos» un instante antes de tener la lista.
  const abrirAlta = useCallback(async () => {
    setPreparandoAlta(true);
    try {
      const [protocolos, inscritos] = await Promise.all([
        api("/api/protocolos?estado=aprobado"),
        api("/api/trabajos-terminales"),
      ]);
      const conTT = new Set(inscritos.map((t) => t.protocolo_id));
      setAprobados(protocolos.filter((p) => !conTT.has(p.id)));
      setPeriodosUsados([...new Set(inscritos.map((t) => t.periodo))]);
      setAlta(true);
    } catch (e) {
      setErrorCarga(e.message);
    } finally {
      setPreparandoAlta(false);
    }
  }, []);

  const hayFiltros = Boolean(filtros.periodo || filtros.etapa);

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
            <p className="mt-1 text-sm text-slate-600">TT inscritos por periodo y etapa</p>
          </div>
        </div>
        {puedeGestionar && !alta && (
          <button type="button" onClick={abrirAlta} disabled={preparandoAlta} className={claseBotonPrimario}>
            Dar de alta un TT
          </button>
        )}
      </div>

      {puedeGestionar && alta && (
        <FormularioAlta
          protocolos={aprobados}
          periodosUsados={periodosUsados}
          onCancelar={() => setAlta(false)}
          onCreado={() => {
            setAlta(false);
            cargar();
          }}
        />
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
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
      </div>

      {errorCarga && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700"
        >
          <p className="min-w-0 flex-1">No se pudieron cargar los trabajos terminales. {errorCarga}</p>
          <button type="button" onClick={cargar} className={`${claseBotonSecundario} border-red-200 bg-white text-red-700 hover:bg-red-100`}>
            Reintentar
          </button>
        </div>
      )}
      {!lista && !errorCarga && <Esqueleto className="h-24 w-full" />}
      {lista?.length === 0 && (
        <div className="rounded-3xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
          {hayFiltros ? "Ningún TT coincide con esos filtros." : "Todavía no hay TT inscritos."}
        </div>
      )}
      {lista?.length > 0 && (
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
          <table className="w-full text-left text-sm">
            <caption className="sr-only">Trabajos terminales inscritos</caption>
            <thead>
              <tr className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-600">
                <th scope="col" className="py-2 pl-4 pr-4 font-medium">Trabajo</th>
                <th scope="col" className="py-2 pr-4 font-medium">Etapa</th>
                <th scope="col" className="py-2 pr-4 font-medium">Periodo</th>
                <th scope="col" className="py-2 pr-4 font-medium">Equipo</th>
                <th scope="col" className="py-2 pr-4 font-medium">Directores</th>
                <th scope="col" className="py-2 pr-4 font-medium">Estado</th>
                <th scope="col" className="py-2 pr-4 font-medium">Alta</th>
              </tr>
            </thead>
            <tbody>
              {lista.map((tt) => {
                const estado = estadoTT(tt.estado);
                return (
                  <tr key={tt.id} className="border-b border-slate-100 align-top last:border-0">
                    <th scope="row" className="py-3 pl-4 pr-4 font-semibold text-slate-900">{tt.titulo}</th>
                    <td className="py-3 pr-4"><Etiqueta variante="info" className="whitespace-nowrap">{tt.etapa}</Etiqueta></td>
                    <td className="py-3 pr-4 text-slate-700">{tt.periodo}</td>
                    <td className="py-3 pr-4 text-slate-700">{nombresIntegrantes(tt)}</td>
                    <td className="py-3 pr-4 text-slate-700">{tt.directores.map(nombreDirector).join(", ")}</td>
                    <td className="py-3 pr-4"><Etiqueta variante={estado.variante}>{estado.etiqueta}</Etiqueta></td>
                    <td className="py-3 pr-4 text-slate-700">{formatearFecha(tt.alta_en)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
