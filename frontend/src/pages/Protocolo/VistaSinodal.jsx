import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import FechaLimiteEtapa from "../../components/FechaLimiteEtapa";
import DialogoConfirmacion from "../../components/ui/DialogoConfirmacion";
import Esqueleto from "../../components/ui/Esqueleto";
import Etiqueta from "../../components/ui/Etiqueta";
import { useAviso } from "../../components/ui/Avisos";
import { IconoDocumento } from "../../components/iconos";
import { api, descargarArchivo } from "../../lib/api";
import { etiquetaDirectores, nombreDirector } from "../../lib/directores";
import { estadoDe } from "./estados";
import Integrantes from "./Integrantes";
import { claseBotonPrimario, claseBotonSecundario, claseFoco } from "./estilos";
import { MarcaRonda, Versiones } from "./Rondas";
import { formatearFecha } from "../../lib/fechas";

// Pantalla: protocolos que evalúo como sinodal (HU-21). Consume
// GET /api/protocolos/por-evaluar (ya filtra por la sesión y trae primero los
// pendientes) y POST /api/protocolos/:id/evaluacion. Una evaluación entregada
// no se puede modificar, por eso se confirma antes de enviarla.
//
// `encabezado={false}` la deja sin título cuando vive dentro de las pestañas
// de "Mis protocolos" (VistaDocente); `onCargado` le avisa la lista actual.

const DICTAMENES = {
  aprobado: { etiqueta: "Aprobado", variante: "exito" },
  no_aprobado: { etiqueta: "No aprobado", variante: "peligro" },
};

const MAX_OBSERVACIONES = 5000;

function FormularioEvaluacion({ protocolo, onEntregada }) {
  const aviso = useAviso();
  const [dictamen, setDictamen] = useState("");
  const [observaciones, setObservaciones] = useState("");
  const [error, setError] = useState(null);
  const [confirmando, setConfirmando] = useState(false);
  const [enviando, setEnviando] = useState(false);

  const idBase = `evaluacion-${protocolo.id}`;
  const obligatorias = dictamen === "no_aprobado";

  function revisar(e) {
    e.preventDefault();
    if (!dictamen) return setError("Elige si el protocolo se aprueba o no.");
    if (obligatorias && !observaciones.trim()) {
      return setError("Escribe tus observaciones para marcar el protocolo como no aprobado.");
    }
    setError(null);
    setConfirmando(true);
  }

  async function entregar() {
    setEnviando(true);
    try {
      const actualizado = await api(`/api/protocolos/${protocolo.id}/evaluacion`, {
        method: "POST",
        body: { dictamen, observaciones: observaciones.trim() || undefined },
      });
      aviso.exito("Evaluación entregada.");
      setConfirmando(false);
      onEntregada(actualizado);
    } catch (err) {
      setConfirmando(false);
      aviso.error(err.message);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <form onSubmit={revisar} noValidate className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
      <fieldset>
        <legend className="text-sm font-semibold text-slate-800">Tu evaluación</legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {Object.entries(DICTAMENES).map(([valor, { etiqueta }]) => (
            <label
              key={valor}
              className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-full border px-4 text-sm font-semibold transition has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-sky-500 ${
                dictamen === valor
                  ? valor === "aprobado"
                    ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                    : "border-red-300 bg-red-50 text-red-800"
                  : "border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
              }`}
            >
              <input
                type="radio"
                name={`${idBase}-dictamen`}
                value={valor}
                checked={dictamen === valor}
                onChange={() => setDictamen(valor)}
                className="h-4 w-4 accent-[#1878B6]"
              />
              {etiqueta}
            </label>
          ))}
        </div>
      </fieldset>

      <label htmlFor={`${idBase}-observaciones`} className="mt-4 block text-sm font-semibold text-slate-800">
        Observaciones {obligatorias ? "(obligatorias)" : "(opcionales)"}
      </label>
      <textarea
        id={`${idBase}-observaciones`}
        value={observaciones}
        onChange={(e) => setObservaciones(e.target.value)}
        rows={3}
        maxLength={MAX_OBSERVACIONES}
        aria-invalid={Boolean(error && obligatorias && !observaciones.trim())}
        aria-describedby={error ? `${idBase}-error` : undefined}
        placeholder={obligatorias ? "Explica qué debe corregir el alumno" : "Comentarios para el alumno y su director"}
        className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-[#1878B6] focus:ring-4 focus:ring-[#4FB3E8]/30"
      />

      {error && (
        <p id={`${idBase}-error`} role="alert" className="mt-2 text-sm text-red-700">
          {error}
        </p>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button
          type="submit"
          className={claseBotonPrimario}
        >
          Entregar evaluación
        </button>
        <p className="text-xs text-slate-600">Una vez entregada no podrás modificarla.</p>
      </div>

      <DialogoConfirmacion
        abierto={confirmando}
        titulo="¿Entregar tu evaluación?"
        descripcion={`Vas a marcar «${protocolo.titulo}» como ${DICTAMENES[dictamen]?.etiqueta.toLowerCase()}. Después no podrás modificarla.`}
        detalle={
          protocolo.ronda === 2 && dictamen === "no_aprobado" ? (
            <p className="mt-3 rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-800 ring-1 ring-red-200">
              Esta decisión dará de baja el protocolo del alumno.
            </p>
          ) : null
        }
        etiquetaConfirmar="Entregar"
        cargando={enviando}
        onConfirmar={entregar}
        onCancelar={() => setConfirmando(false)}
      />
    </form>
  );
}

export default function VistaSinodal({ encabezado = true, activo = true, onCargado, onContar }) {
  const aviso = useAviso();
  const [params] = useSearchParams();
  const protocoloObjetivo = Number(params.get("protocolo")) || null;
  const [protocolos, setProtocolos] = useState(null);
  const [errorCarga, setErrorCarga] = useState(null);
  const [resaltado, setResaltado] = useState(null);
  const [dictaminadosAbierto, setDictaminadosAbierto] = useState(null);

  const cargar = useCallback(() => {
    setErrorCarga(null);
    api("/api/protocolos/por-evaluar")
      .then((data) => setProtocolos(Array.isArray(data) ? data : []))
      .catch((e) => setErrorCarga(e.message));
  }, []);

  useEffect(() => {
    cargar();
  }, [cargar]);

  useEffect(() => {
    if (protocolos) {
      onCargado?.(protocolos);
      onContar?.(protocolos.filter((p) => !p.mi_evaluacion && p.estado === "en_evaluacion").length);
    }
  }, [protocolos, onCargado, onContar]);

  const listaPendientes = protocolos?.filter((p) => !p.mi_evaluacion && p.estado === "en_evaluacion") ?? [];
  const listaDictaminados = protocolos?.filter((p) => p.mi_evaluacion || p.estado !== "en_evaluacion") ?? [];
  const objetivoEnDictaminados = Boolean(protocoloObjetivo && listaDictaminados.some((p) => p.id === protocoloObjetivo));
  const mostrarDictaminados = dictaminadosAbierto ?? (listaDictaminados.length <= 3 || objetivoEnDictaminados);

  useEffect(() => {
    if (!activo || !protocolos || !protocoloObjetivo) return undefined;
    if (!protocolos.some((p) => p.id === protocoloObjetivo)) return undefined;
    if (objetivoEnDictaminados && !mostrarDictaminados) {
      setDictaminadosAbierto(true);
      return undefined;
    }
    const el = document.getElementById(`protocolo-evaluar-${protocoloObjetivo}`);
    if (!el) return undefined;
    const reducir = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
    el.scrollIntoView({ behavior: reducir ? "auto" : "smooth", block: "center" });
    setResaltado(protocoloObjetivo);
    const timer = setTimeout(() => setResaltado(null), 2600);
    return () => clearTimeout(timer);
  }, [activo, protocolos, protocoloObjetivo, objetivoEnDictaminados, mostrarDictaminados]);

  function reemplazar(actualizado) {
    setProtocolos((lista) => lista.map((p) => (p.id === actualizado.id ? actualizado : p)));
  }

  function verProtocoloCorregido(p) {
    const id = p.protocolo_corregido_solicitud_id;
    descargarArchivo(`/api/cambios-titulo/${id}/protocolo`, `protocolo-corregido-${p.id}`).catch((e) =>
      aviso.error(e.message),
    );
  }

  function verVistoBueno(p) {
    descargarArchivo(`/api/protocolos/${p.id}/visto-bueno`, `visto-bueno-protocolo-${p.id}`).catch((e) =>
      aviso.error(e.message),
    );
  }

  const pendientes = listaPendientes.length;

  function renderTarjeta(p) {
    const estado = estadoDe(p.estado);
    const mia = p.mi_evaluacion;
    return (
      <li
        key={p.id}
        id={`protocolo-evaluar-${p.id}`}
        className={`rounded-2xl border bg-white p-4 transition motion-reduce:transition-none ${
          resaltado === p.id ? "border-[#1878B6] ring-2 ring-[#1878B6] ring-offset-2" : "border-slate-200"
        }`}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="font-semibold text-slate-800">{p.titulo}</p>
            <Integrantes protocolo={p} className="mt-1" />
            <p className="mt-1 text-xs text-slate-600">
              {p.academia?.nombre ?? "Sin academia"} · Registrado el {formatearFecha(p.creado_en)}
              {p.directores.length > 0 &&
                ` · ${etiquetaDirectores(p.directores)} ${p.directores.map(nombreDirector).join(" · ")}`}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <MarcaRonda protocolo={p} />
            <Etiqueta variante={estado.variante}>{estado.etiqueta}</Etiqueta>
          </div>
        </div>

        <FechaLimiteEtapa periodo={p.periodo} rol="sinodal" protocolo={p} className="mt-2.5" />

        {p.resumen && (
          <details className="group/resumen mt-3 text-sm text-slate-700">
            <summary
              className={`inline-flex min-h-11 cursor-pointer list-none items-center gap-1.5 rounded-lg px-1 font-semibold text-[#1878B6] [&::-webkit-details-marker]:hidden ${claseFoco}`}
            >
              <span>Ver resumen</span>
              <span aria-hidden="true" className="text-slate-600 transition group-open/resumen:rotate-180">
                ▾
              </span>
            </summary>
            <p className="mt-1 whitespace-pre-line">{p.resumen}</p>
          </details>
        )}

        {(p.tiene_visto_bueno || p.protocolo_corregido_solicitud_id) && (
          <div className="mt-2 flex flex-wrap gap-2">
            {p.tiene_visto_bueno && (
              <button type="button" onClick={() => verVistoBueno(p)} className={claseBotonSecundario}>
                Ver visto bueno del director
              </button>
            )}
            {p.protocolo_corregido_solicitud_id && (
              <button type="button" onClick={() => verProtocoloCorregido(p)} className={claseBotonSecundario}>
                Ver protocolo corregido
              </button>
            )}
          </div>
        )}

        {p.ronda === 2 && (
          <>
            <p className="mt-3 text-sm text-slate-600">
              El alumno corrigió y reenvió este protocolo. Es su segunda y última evaluación: si sale no aprobado, causa
              baja.
            </p>
            {p.mi_evaluacion_anterior && (
              <div className="mt-3 rounded-xl bg-amber-50 p-3 ring-1 ring-amber-200">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-slate-700">
                    Tu evaluación de la ronda {p.mi_evaluacion_anterior.ronda}:
                  </span>
                  <Etiqueta variante={DICTAMENES[p.mi_evaluacion_anterior.dictamen].variante}>
                    {DICTAMENES[p.mi_evaluacion_anterior.dictamen].etiqueta}
                  </Etiqueta>
                  {p.mi_evaluacion_anterior.evaluado_en && (
                    <span className="text-xs text-slate-600">
                      Entregada el {formatearFecha(p.mi_evaluacion_anterior.evaluado_en)}
                    </span>
                  )}
                </div>
                {p.mi_evaluacion_anterior.observaciones && (
                  <p className="mt-2 whitespace-pre-line text-sm text-slate-700">
                    {p.mi_evaluacion_anterior.observaciones}
                  </p>
                )}
              </div>
            )}
            <Versiones protocolo={p} mostrarResumen />
          </>
        )}

        {mia && (
          <div className="mt-4 rounded-xl bg-slate-50 p-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold text-slate-700">Tu evaluación:</span>
              <Etiqueta variante={DICTAMENES[mia.dictamen].variante}>{DICTAMENES[mia.dictamen].etiqueta}</Etiqueta>
              <span className="text-xs text-slate-600">Entregada el {formatearFecha(mia.evaluado_en)}</span>
            </div>
            {mia.observaciones && <p className="mt-2 whitespace-pre-line text-sm text-slate-700">{mia.observaciones}</p>}
          </div>
        )}

        {!mia && p.estado === "en_evaluacion" && <FormularioEvaluacion protocolo={p} onEntregada={reemplazar} />}

        {!mia && p.estado !== "en_evaluacion" && (
          <p className="mt-4 rounded-xl bg-slate-50 p-3 text-sm text-slate-600">
            Este protocolo ya tiene dictamen; ya no es necesario que lo evalúes.
          </p>
        )}
      </li>
    );
  }

  return (
    <div className="min-w-0">
      {encabezado && (
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-sky-100 text-[#1878B6]">
            <IconoDocumento className="h-6 w-6" />
          </span>
          <div>
            <h2 className="text-2xl font-bold text-slate-900">Protocolos que evalúo</h2>
            <p className="mt-1 text-sm text-slate-600">
              {protocolos && pendientes > 0
                ? `Tienes ${pendientes} ${pendientes === 1 ? "evaluación pendiente" : "evaluaciones pendientes"}`
                : "Protocolos donde eres sinodal"}
            </p>
          </div>
        </div>
      )}

      {errorCarga && (
        <div className={`${encabezado ? "mt-4" : "mb-4"} rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700`}>
          <p role="alert">No se pudieron cargar tus protocolos por evaluar. {errorCarga}</p>
          <button type="button" onClick={cargar} className={`mt-3 bg-white ${claseBotonSecundario}`}>
            Reintentar
          </button>
        </div>
      )}

      {!protocolos && !errorCarga && (
        <div className={`${encabezado ? "mt-6 " : ""}space-y-2`}>
          {Array.from({ length: 2 }).map((_, i) => (
            <Esqueleto key={i} className="h-32 w-full" />
          ))}
        </div>
      )}

      {protocolos && protocolos.length === 0 && (
        <p className={`${encabezado ? "mt-6 " : ""}text-sm text-slate-600`}>
          No tienes protocolos asignados como sinodal. Cuando el Presidente de tu academia te asigne uno, aparecerá
          aquí para que lo evalúes.
        </p>
      )}

      {protocolos && protocolos.length > 0 && (
        <div className={`${encabezado ? "mt-6 " : ""}space-y-6`}>
          <section aria-labelledby="sinodal-pendientes">
            <h3 id="sinodal-pendientes" className="text-base font-bold text-slate-800">
              Pendientes de tu evaluación ({listaPendientes.length})
            </h3>
            {listaPendientes.length === 0 ? (
              <p className="mt-2 text-sm text-slate-600">No tienes evaluaciones pendientes por entregar.</p>
            ) : (
              <ul className="mt-3 space-y-3">{listaPendientes.map(renderTarjeta)}</ul>
            )}
          </section>

          {listaDictaminados.length > 0 && (
            <details
              open={mostrarDictaminados}
              onToggle={(e) => setDictaminadosAbierto(e.currentTarget.open)}
              className="group/dictaminados min-w-0 rounded-2xl border border-slate-200 bg-slate-50/50"
            >
              <summary
                className={`flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 rounded-2xl px-4 py-3 [&::-webkit-details-marker]:hidden ${claseFoco}`}
              >
                <span className="text-base font-bold text-slate-800">
                  Ya dictaminados ({listaDictaminados.length})
                </span>
                <span aria-hidden="true" className="text-slate-600 transition group-open/dictaminados:rotate-180">
                  ▾
                </span>
              </summary>
              <ul className="space-y-3 border-t border-slate-200 p-4">{listaDictaminados.map(renderTarjeta)}</ul>
            </details>
          )}
        </div>
      )}
    </div>
  );
}
