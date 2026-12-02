import { useCallback, useEffect, useMemo, useState } from "react";
import DialogoConfirmacion from "../../components/ui/DialogoConfirmacion";
import Esqueleto from "../../components/ui/Esqueleto";
import Etiqueta from "../../components/ui/Etiqueta";
import Integrantes from "./Integrantes";
import { useAviso } from "../../components/ui/Avisos";
import { IconoDocumento } from "../../components/iconos";
import { api, descargarArchivo } from "../../lib/api";
import { tieneRol } from "../../lib/roles";
import { estadoDe } from "./estados";
import { MarcaRonda } from "./Rondas";
import { claseBotonPrimarioBase, claseBotonSecundario, claseFoco } from "./estilos";
import { formatearFecha } from "../../lib/fechas";

const ESTADOS = {
  pendiente: { etiqueta: "En revisión", variante: "alerta" },
  aprobada: { etiqueta: "Aprobada", variante: "exito" },
  rechazada: { etiqueta: "Rechazada", variante: "peligro" },
};

const FILTROS = [
  { id: "pendiente", etiqueta: "Pendientes" },
  { id: "aprobada", etiqueta: "Aprobadas" },
  { id: "rechazada", etiqueta: "Rechazadas" },
  { id: "todas", etiqueta: "Todas" },
];

const DICTAMENES = {
  aprobado: { etiqueta: "Aprobado", variante: "exito" },
  no_aprobado: { etiqueta: "No aprobado", variante: "peligro" },
};

const MAX_OBSERVACIONES = 2000;

function ListaEvaluaciones({ evaluaciones, conTitulo = false }) {
  return (
    <ul className="space-y-2">
      {evaluaciones.map((e, i) => {
        const d = DICTAMENES[e.dictamen];
        return (
          <li key={i} className="rounded-xl bg-slate-50 p-3 text-sm text-slate-700">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-slate-800">{e.sinodal}</span>
              <Etiqueta variante={d.variante}>{d.etiqueta}</Etiqueta>
              {conTitulo && <span className="text-xs text-slate-600">sobre «{e.titulo}»</span>}
            </div>
            {e.observaciones && <p className="mt-1 whitespace-pre-line">{e.observaciones}</p>}
          </li>
        );
      })}
    </ul>
  );
}

// Lo que provoca aprobar el cambio, según el estado del protocolo.
function efectoDeAprobar(solicitud) {
  const base = `El título del protocolo cambiará a «${solicitud.titulo_propuesto}».`;
  switch (solicitud.protocolo.estado) {
    case "no_aprobado":
      return `${base} El protocolo volverá a evaluación con los mismos sinodales y su dictamen anterior se archivará. Cuenta como su corrección y reenvío: será su segunda y última evaluación, y si sale no aprobado otra vez causa baja.`;
    case "en_evaluacion":
      return `${base} La evaluación se reinicia: los dictámenes entregados se archivan y cada sinodal evalúa de nuevo.`;
    default:
      return base;
  }
}

function Solicitud({ solicitud, puedeResolver, onResuelta, onDesactualizada }) {
  const aviso = useAviso();
  const [rechazando, setRechazando] = useState(false);
  const [observaciones, setObservaciones] = useState("");
  const [errorObservaciones, setErrorObservaciones] = useState(null);
  const [aprobando, setAprobando] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const estado = ESTADOS[solicitud.estado];
  const estadoProtocolo = estadoDe(solicitud.protocolo.estado);
  const actuales = solicitud.evaluaciones_actuales ?? [];
  const previas = solicitud.evaluaciones_previas ?? [];
  const idError = `rechazo-titulo-error-${solicitud.id}`;

  async function resolver(decision) {
    if (decision === "rechazada" && !observaciones.trim()) {
      setErrorObservaciones("Escribe las observaciones de resolución para rechazar la solicitud.");
      return;
    }
    setErrorObservaciones(null);
    setEnviando(true);
    try {
      const actualizada = await api(`/api/cambios-titulo/${solicitud.id}`, {
        method: "PATCH",
        body: { decision, observaciones: observaciones.trim() || undefined },
      });
      aviso.exito(decision === "aprobada" ? "Cambio de título aprobado." : "Solicitud rechazada.");
      setAprobando(false);
      setRechazando(false);
      setObservaciones("");
      onResuelta(actualizada);
    } catch (err) {
      setAprobando(false);
      aviso.error(err.message);
      // 409: otra persona de la CATT la resolvió primero (o cambió el
      // protocolo). Se recarga la lista para mostrar el estado real.
      if (err.status === 409) {
        setRechazando(false);
        onDesactualizada();
      }
    } finally {
      setEnviando(false);
    }
  }

  function descargar(documento) {
    descargarArchivo(`/api/cambios-titulo/${solicitud.id}/${documento}`, `${documento}-cambio-titulo-${solicitud.id}`).catch(
      (e) => aviso.error(e.message),
    );
  }

  return (
    <li className="rounded-2xl border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm text-slate-600 line-through">{solicitud.titulo_anterior}</p>
          <p className="font-semibold text-slate-800">{solicitud.titulo_propuesto}</p>
          <Integrantes protocolo={solicitud} className="mt-1" />
          <p className="mt-1 text-xs text-slate-600">
            Enviada el {formatearFecha(solicitud.creado_en)}
            {solicitud.resuelta_en &&
              ` · Resuelta el ${formatearFecha(solicitud.resuelta_en)}${solicitud.resuelta_por ? ` por ${solicitud.resuelta_por}` : ""}`}
          </p>
        </div>
        <div className="flex flex-col items-end gap-1.5">
          <Etiqueta variante={estado.variante}>{estado.etiqueta}</Etiqueta>
          <span className="flex items-center gap-1.5 text-xs text-slate-600">
            Protocolo <Etiqueta variante={estadoProtocolo.variante}>{estadoProtocolo.etiqueta}</Etiqueta>
          </span>
          <MarcaRonda protocolo={solicitud.protocolo} />
        </div>
      </div>

      <p className="mt-3 whitespace-pre-line text-sm text-slate-700">{solicitud.motivo}</p>
      {solicitud.observaciones_resolucion && (
        <div className="mt-2 rounded-xl bg-slate-50 p-3 text-sm text-slate-700">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">Observaciones de resolución</p>
          <p className="mt-1 whitespace-pre-line">{solicitud.observaciones_resolucion}</p>
        </div>
      )}

      {actuales.length > 0 && (
        <div className="mt-3">
          <h4 className="mb-2 text-sm font-semibold text-slate-800">Evaluaciones del protocolo</h4>
          <ListaEvaluaciones evaluaciones={actuales} />
        </div>
      )}
      {previas.length > 0 && (
        <details className="group/previas mt-3">
          <summary
            className={`inline-flex min-h-11 cursor-pointer list-none items-center gap-1.5 rounded-lg px-1 text-sm font-semibold text-slate-700 [&::-webkit-details-marker]:hidden ${claseFoco}`}
          >
            <span>Evaluaciones de títulos anteriores ({previas.length})</span>
            <span aria-hidden="true" className="text-slate-600 transition group-open/previas:rotate-180">
              ▾
            </span>
          </summary>
          <div className="mt-2">
            <ListaEvaluaciones evaluaciones={previas} conTitulo />
          </div>
        </details>
      )}

      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" onClick={() => descargar("constancia")} className={claseBotonSecundario}>
          Ver formato firmado
        </button>
        {solicitud.tiene_protocolo && (
          <button type="button" onClick={() => descargar("protocolo")} className={claseBotonSecundario}>
            Ver protocolo corregido
          </button>
        )}
        {puedeResolver && solicitud.estado === "pendiente" && !rechazando && (
          <>
            <button
              type="button"
              onClick={() => setAprobando(true)}
              className={`min-h-10 px-4 ${claseBotonPrimarioBase}`}
            >
              Aprobar
            </button>
            <button
              type="button"
              onClick={() => {
                setRechazando(true);
                setErrorObservaciones(null);
              }}
              className={`min-h-10 rounded-full border border-red-200 px-4 text-sm font-semibold text-red-700 transition hover:bg-red-50 ${claseFoco}`}
            >
              Rechazar
            </button>
          </>
        )}
      </div>

      {rechazando && (
        <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
          <label htmlFor={`rechazo-titulo-${solicitud.id}`} className="block text-sm font-semibold text-slate-800">
            Observaciones de resolución
          </label>
          <textarea
            id={`rechazo-titulo-${solicitud.id}`}
            value={observaciones}
            onChange={(e) => {
              setObservaciones(e.target.value);
              if (errorObservaciones) setErrorObservaciones(null);
            }}
            rows={3}
            maxLength={MAX_OBSERVACIONES}
            aria-invalid={Boolean(errorObservaciones)}
            aria-describedby={errorObservaciones ? idError : undefined}
            placeholder="Explica el motivo del rechazo"
            className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-[#1878B6] focus:ring-4 focus:ring-[#4FB3E8]/30"
          />
          {errorObservaciones && (
            <p id={idError} role="alert" className="mt-1.5 text-sm text-red-700">
              {errorObservaciones}
            </p>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={enviando}
              onClick={() => resolver("rechazada")}
              className={`min-h-10 rounded-full bg-red-600 px-4 text-sm font-semibold text-white transition hover:bg-red-700 disabled:opacity-60 ${claseFoco}`}
            >
              Confirmar rechazo
            </button>
            <button
              type="button"
              onClick={() => {
                setRechazando(false);
                setErrorObservaciones(null);
              }}
              className={`bg-white ${claseBotonSecundario}`}
            >
              Cancelar
            </button>
          </div>
        </div>
      )}

      <DialogoConfirmacion
        abierto={aprobando}
        titulo="¿Aprobar el cambio de título?"
        descripcion={efectoDeAprobar(solicitud)}
        etiquetaConfirmar="Aprobar"
        cargando={enviando}
        onConfirmar={() => resolver("aprobada")}
        onCancelar={() => setAprobando(false)}
      />
    </li>
  );
}

export default function VistaCambiosTitulo({ actor, onContar }) {
  const [solicitudes, setSolicitudes] = useState(null);
  const [errorCarga, setErrorCarga] = useState(null);
  const [filtro, setFiltro] = useState("pendiente");
  const puedeResolver = tieneRol(actor, "catt_ejecutivo", "catt_auxiliar");

  const cargar = useCallback(() => {
    setErrorCarga(null);
    api("/api/cambios-titulo")
      .then((data) => setSolicitudes(Array.isArray(data) ? data : []))
      .catch((e) => setErrorCarga(e.message));
  }, []);

  useEffect(() => {
    cargar();
  }, [cargar]);

  useEffect(() => {
    if (solicitudes) onContar?.(solicitudes.filter((s) => s.estado === "pendiente").length);
  }, [solicitudes, onContar]);

  const conteos = useMemo(() => {
    if (!solicitudes) return null;
    return {
      pendiente: solicitudes.filter((s) => s.estado === "pendiente").length,
      aprobada: solicitudes.filter((s) => s.estado === "aprobada").length,
      rechazada: solicitudes.filter((s) => s.estado === "rechazada").length,
      todas: solicitudes.length,
    };
  }, [solicitudes]);

  const visibles = useMemo(() => {
    if (!solicitudes) return null;
    return filtro === "todas" ? solicitudes : solicitudes.filter((s) => s.estado === filtro);
  }, [solicitudes, filtro]);

  const pendientes = conteos?.pendiente ?? 0;

  return (
    <div className="min-w-0">
      <div className="flex items-center gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-sky-100 text-[#1878B6]">
          <IconoDocumento className="h-6 w-6" />
        </span>
        <div>
          <h2 className="text-xl font-bold text-slate-900">Cambios de título</h2>
          <p className="mt-1 text-sm text-slate-600">
            {solicitudes && pendientes > 0
              ? `${pendientes} ${pendientes === 1 ? "solicitud pendiente" : "solicitudes pendientes"}`
              : "Solicitudes de los alumnos"}
          </p>
        </div>
      </div>

      <div className="mt-6 flex flex-wrap gap-2" role="group" aria-label="Filtrar solicitudes de cambio de título">
        {FILTROS.map((f) => (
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
            {conteos && (
              <>
                {" "}
                <span className={filtro === f.id ? "text-white/85" : "text-slate-600"}>({conteos[f.id]})</span>
              </>
            )}
          </button>
        ))}
      </div>

      {errorCarga && (
        <div className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          <p role="alert">No se pudieron cargar las solicitudes. {errorCarga}</p>
          <button type="button" onClick={cargar} className={`mt-3 bg-white ${claseBotonSecundario}`}>
            Reintentar
          </button>
        </div>
      )}

      {!solicitudes && !errorCarga && (
        <div className="mt-6 space-y-2">
          {Array.from({ length: 2 }).map((_, i) => (
            <Esqueleto key={i} className="h-28 w-full" />
          ))}
        </div>
      )}

      {visibles && visibles.length === 0 && (
        <p className="mt-6 text-sm text-slate-600">
          {solicitudes.length === 0
            ? "No hay solicitudes de cambio de título."
            : filtro === "pendiente"
              ? "No hay solicitudes pendientes. Puedes revisar las aprobadas o rechazadas en los otros filtros."
              : "No hay solicitudes en este filtro."}
        </p>
      )}

      {/* Resolver una solicitud cambia el título, el estado y las evaluaciones
          del protocolo, y eso se ve en todas sus filas: se recarga la lista. */}
      {visibles && visibles.length > 0 && (
        <ul className="mt-6 space-y-3">
          {visibles.map((s) => (
            <Solicitud
              key={s.id}
              solicitud={s}
              puedeResolver={puedeResolver}
              onResuelta={cargar}
              onDesactualizada={cargar}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
