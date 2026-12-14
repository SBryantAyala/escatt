import { useEffect, useMemo, useState } from "react";
import { useAviso } from "../../components/ui/Avisos";
import { api } from "../../lib/api";
import {
  ERROR_PERIODO,
  ETAPAS,
  ETAPAS_TT,
  ETIQUETAS_ETAPA,
  TODAS_LAS_ETAPAS,
  esPeriodoValido,
  validarBorrador,
} from "../../lib/calendario";
import {
  claseBotonPrimario,
  claseBotonSecundario,
  claseFoco,
} from "../Protocolo/estilos";

const claseCampo = `min-h-11 w-full min-w-0 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 outline-none transition placeholder:text-slate-500 hover:border-sky-400 focus:border-[#1878B6] ${claseFoco}`;

function crearMapaInicial(actividades = []) {
  const porEtapa = new Map(actividades.map((a) => [a.etapa, a]));
  const mapa = {};
  for (const etapa of TODAS_LAS_ETAPAS) {
    const item = porEtapa.get(etapa);
    mapa[etapa] = {
      inicio: item?.inicio ?? "",
      fin: item?.fin ?? "",
      nota: item?.nota ?? "",
    };
  }
  return mapa;
}

function serializarEstado(periodo, filas) {
  return JSON.stringify({
    periodo: (periodo ?? "").trim(),
    filas: TODAS_LAS_ETAPAS.map((e) => [
      (filas[e]?.inicio ?? "").trim(),
      (filas[e]?.fin ?? "").trim(),
      (filas[e]?.nota ?? "").trim(),
    ]),
  });
}

export default function FormularioBorrador({
  periodoInicial = "",
  actividadesIniciales = [],
  esNuevo = false,
  onGuardado,
  onCancelar,
  onCambioSucio,
}) {
  const aviso = useAviso();
  const [periodo, setPeriodo] = useState(periodoInicial);
  const [filas, setFilas] = useState(() => crearMapaInicial(actividadesIniciales));
  const [erroresPorEtapa, setErroresPorEtapa] = useState({});
  const [errorPeriodo, setErrorPeriodo] = useState(null);
  const [errorGeneral, setErrorGeneral] = useState(null);
  const [guardando, setGuardando] = useState(false);

  const huellaInicial = useMemo(
    () => serializarEstado(periodoInicial, crearMapaInicial(actividadesIniciales)),
    [periodoInicial, actividadesIniciales],
  );
  const sucio = serializarEstado(periodo, filas) !== huellaInicial;

  useEffect(() => {
    onCambioSucio?.(sucio);
  }, [sucio, onCambioSucio]);

  useEffect(() => () => onCambioSucio?.(false), [onCambioSucio]);

  function actualizarFila(etapa, campo, valor) {
    setFilas((prev) => ({
      ...prev,
      [etapa]: { ...prev[etapa], [campo]: valor },
    }));
    setErroresPorEtapa((prev) => {
      if (!prev[etapa]) return prev;
      const copia = { ...prev };
      delete copia[etapa];
      return copia;
    });
    setErrorGeneral(null);
  }

  async function guardar(e) {
    e.preventDefault();
    setErrorPeriodo(null);
    setErrorGeneral(null);

    const periodoLimpio = periodo.trim();
    if (!esPeriodoValido(periodoLimpio)) {
      setErrorPeriodo(ERROR_PERIODO);
      return;
    }

    const resultado = validarBorrador(filas);
    setErroresPorEtapa(resultado.erroresPorEtapa);
    if (!resultado.valido) {
      const primeraConError = TODAS_LAS_ETAPAS.find((etapa) => Boolean(resultado.erroresPorEtapa[etapa]));
      if (primeraConError) {
        document.getElementById(`borrador-${primeraConError}-inicio`)?.focus();
      }
      setErrorGeneral(
        resultado.errorGeneral ||
          "Revisa los errores marcados en las etapas antes de guardar el borrador.",
      );
      return;
    }

    setGuardando(true);
    try {
      const guardado = await api(`/api/calendario/${encodeURIComponent(periodoLimpio)}`, {
        method: "PUT",
        body: { actividades: resultado.actividades },
      });
      onCambioSucio?.(false);
      aviso.exito("Borrador del calendario guardado.");
      onGuardado(guardado);
    } catch (err) {
      setErrorGeneral(err?.message || "No se pudo guardar el borrador. Inténtalo de nuevo.");
    } finally {
      setGuardando(false);
    }
  }

  function renderFilas(etapas, desde = 0) {
    return etapas.map((etapa, i) => {
      const indice = desde + i;
          const fila = filas[etapa];
          const errorFila = erroresPorEtapa[etapa];
          return (
            <li
              key={etapa}
              className={`rounded-2xl border p-4 ${
                errorFila ? "border-rose-300 bg-rose-50/40" : "border-slate-200 bg-slate-50/40"
              }`}
            >
              <div className="flex items-center gap-2.5">
                <span
                  aria-hidden="true"
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-200 text-xs font-bold text-slate-700 tabular-nums"
                >
                  {indice + 1}
                </span>
                <h3 className="text-sm font-semibold text-slate-900 sm:text-base">
                  {ETIQUETAS_ETAPA[etapa]}
                </h3>
              </div>

              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1.4fr]">
                <div>
                  <label
                    htmlFor={`borrador-${etapa}-inicio`}
                    className="mb-1 block text-xs font-semibold text-slate-700"
                  >
                    Inicio
                  </label>
                  <input
                    id={`borrador-${etapa}-inicio`}
                    type="date"
                    value={fila.inicio}
                    onChange={(e) => actualizarFila(etapa, "inicio", e.target.value)}
                    aria-invalid={Boolean(errorFila) || undefined}
                    className={claseCampo}
                  />
                </div>
                <div>
                  <label
                    htmlFor={`borrador-${etapa}-fin`}
                    className="mb-1 block text-xs font-semibold text-slate-700"
                  >
                    Fin
                  </label>
                  <input
                    id={`borrador-${etapa}-fin`}
                    type="date"
                    value={fila.fin}
                    onChange={(e) => actualizarFila(etapa, "fin", e.target.value)}
                    aria-invalid={Boolean(errorFila) || undefined}
                    className={claseCampo}
                  />
                </div>
                <div className="sm:col-span-2 lg:col-span-1">
                  <label
                    htmlFor={`borrador-${etapa}-nota`}
                    className="mb-1 block text-xs font-semibold text-slate-700"
                  >
                    Nota (opcional)
                  </label>
                  <input
                    id={`borrador-${etapa}-nota`}
                    type="text"
                    maxLength={240}
                    value={fila.nota}
                    onChange={(e) => actualizarFila(etapa, "nota", e.target.value)}
                    placeholder="Detalle breve para alumnos y docentes"
                    className={claseCampo}
                  />
                </div>
              </div>

              {errorFila && (
                <p role="alert" className="mt-2.5 text-sm font-medium text-rose-700">
                  {errorFila}
                </p>
              )}
            </li>
          );
    });
  }

  return (
    <form
      onSubmit={guardar}
      noValidate
      className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-6"
    >
      <div className="space-y-1">
        <h2 className="text-lg font-bold text-[#102D4B]">
          {esNuevo ? "Crear borrador del calendario" : `Editar borrador · Periodo ${periodoInicial}`}
        </h2>
        <p className="text-sm text-slate-600">
          Captura las fechas de inicio y fin de las etapas. Puedes guardar un borrador parcial y
          completarlo antes de publicar.
        </p>
      </div>

      {!periodoInicial && (
        <div className="max-w-xs space-y-1">
          <label
            htmlFor="borrador-periodo"
            className="block text-sm font-semibold text-slate-800"
          >
            Periodo
          </label>
          <input
            id="borrador-periodo"
            type="text"
            value={periodo}
            onChange={(e) => {
              setPeriodo(e.target.value);
              setErrorPeriodo(null);
            }}
            placeholder="2027-1"
            aria-invalid={Boolean(errorPeriodo) || undefined}
            className={claseCampo}
          />
          <p className="text-xs text-slate-600">Ejemplo: 2027-1</p>
          {errorPeriodo && (
            <p role="alert" className="text-sm font-medium text-rose-700">
              {errorPeriodo}
            </p>
          )}
        </div>
      )}

      <ol className="space-y-3">
        {renderFilas(ETAPAS)}
      </ol>

      <div className="space-y-1 pt-2">
        <h3 className="text-base font-bold text-[#102D4B]">Trabajo Terminal (opcional)</h3>
        <p className="text-sm text-slate-700">
          No hacen falta para publicar: se pueden capturar ahora o agregar después. La fecha límite de la
          entrega del reporte y el acuse sale de aquí.
        </p>
      </div>
      <ol className="space-y-3">
        {renderFilas(ETAPAS_TT, ETAPAS.length)}
      </ol>

      {errorGeneral && (
        <div
          role="alert"
          className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800"
        >
          {errorGeneral}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3 pt-1">
        <button type="submit" disabled={guardando} className={claseBotonPrimario}>
          {guardando ? "Guardando…" : "Guardar borrador"}
        </button>
        <button
          type="button"
          onClick={onCancelar}
          disabled={guardando}
          className={`${claseBotonSecundario} min-h-11`}
        >
          Cancelar
        </button>
      </div>
    </form>
  );
}
