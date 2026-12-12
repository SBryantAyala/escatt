import { useCallback, useEffect, useRef, useState } from "react";
import FechaLimiteEtapa from "../../components/FechaLimiteEtapa";
import DialogoConfirmacion from "../../components/ui/DialogoConfirmacion";
import Esqueleto from "../../components/ui/Esqueleto";
import Etiqueta from "../../components/ui/Etiqueta";
import { useAviso } from "../../components/ui/Avisos";
import { IconoDocumento } from "../../components/iconos";
import { api } from "../../lib/api";
import { etiquetaDirectores, nombreDirector } from "../../lib/directores";
import { integrantesDe } from "../../lib/integrantes";
import { ETIQUETA_SEGUNDA_EVALUACION } from "./estados";
import Integrantes from "./Integrantes";
import { claseArchivo, claseBotonPrimario, claseBotonSecundario, claseFoco, claseInput, claseLabel } from "./estilos";
import { ObservacionesAnteriores, Versiones } from "./Rondas";

// Pantalla del alumno: su protocolo, qué sigue y, si no fue aprobado en la
// primera ronda, la corrección y reenvío (HU-23).

const AVISO_BAJA = "Si vuelve a salir no aprobado, quedarás dado de baja del Trabajo Terminal.";

// Etiqueta y explicación de cada estado (sin repetir lo que ya dice la etiqueta).
const ESTADOS = {
  registrado: {
    etiqueta: "Registrado",
    variante: "info",
    texto: "La CATT lo turnará a una Academia para que se asignen los sinodales.",
  },
  en_evaluacion: {
    etiqueta: "En evaluación",
    variante: "alerta",
    texto: "Los sinodales lo están evaluando. Aquí verás el dictamen cuando haya uno.",
  },
  aprobado: {
    etiqueta: "Aprobado",
    variante: "exito",
    texto: "Los 3 sinodales lo aprobaron. Puedes continuar con tu Trabajo Terminal.",
  },
  no_aprobado: {
    etiqueta: "No aprobado",
    variante: "peligro",
    texto: "Al menos un sinodal lo evaluó como no aprobado.",
  },
  baja: {
    etiqueta: "Baja",
    variante: "peligro",
    texto: "Después de corregirlo y reenviarlo, volvió a ser evaluado como no aprobado.",
  },
};

// Ronda 2 en evaluación: ya se corrigió y reenvió (HU-23).
const SEGUNDA_EVALUACION = {
  etiqueta: ETIQUETA_SEGUNDA_EVALUACION,
  variante: "alerta",
  texto: `Vuelven a evaluarlo los sinodales que no lo habían aprobado; quienes lo aprobaron conservan su aprobación. ${AVISO_BAJA}`,
};

const MAX_RESUMEN = 5000;
// Mismo texto que el 409 del backend: si hay una solicitud de cambio de título
// pendiente, al aprobarse reiniciaría todas las evaluaciones.
const AVISO_TITULO_PENDIENTE =
  "Tienes una solicitud de cambio de título pendiente; la CATT debe resolverla antes de reenviar.";
const TAMANO_MAXIMO = 10 * 1024 * 1024;

// Lleva la vista a una sección y le pasa el foco (los encabezados destino
// tienen tabIndex={-1}).
function irA(id) {
  const destino = document.getElementById(id);
  if (!destino) return;
  destino.scrollIntoView({ behavior: "smooth", block: "start" });
  destino.focus({ preventScroll: true });
}

// ---------------------------------------------------------------------------
// Qué sigue: una frase y, como máximo, una acción.
// ---------------------------------------------------------------------------

function siguientePaso(protocolo, soyResponsable, estadoElegibilidad) {
  if (!protocolo) {
    if (estadoElegibilidad === "elegible") {
      return { texto: "Registra tu protocolo.", accion: { etiqueta: "Ir al registro", destino: "registro-protocolo" } };
    }
    if (estadoElegibilidad === "pendiente") {
      return {
        texto: "Tu elegibilidad está en revisión. Espera la respuesta de la CATT para registrar tu protocolo.",
      };
    }
    return {
      texto: "Sube tu evidencia de elegibilidad para poder registrar tu protocolo.",
      accion: { etiqueta: "Ir a elegibilidad", destino: "elegibilidad-tt" },
    };
  }
  switch (protocolo.estado) {
    case "registrado":
      return {
        texto: "Tu protocolo fue registrado. La CATT lo turnará a una Academia; no tienes que hacer nada por ahora.",
      };
    case "en_evaluacion":
      return { texto: "Tu protocolo está en evaluación. No tienes que hacer nada por ahora." };
    case "aprobado":
      return {
        texto: "Tu protocolo fue aprobado.",
        detalle: "Los 3 sinodales lo aprobaron. Puedes continuar con tu Trabajo Terminal.",
      };
    case "no_aprobado":
      if (protocolo.ronda !== 1 || soyResponsable) return null;
      return { texto: `Esperando a que ${protocolo.alumno.nombre} corrija y reenvíe.` };
    case "baja":
      return { texto: "Tu protocolo causó baja. Consulta con la CATT los siguientes pasos." };
    default:
      return null;
  }
}

function QueSigue({ protocolo, soyResponsable, estadoElegibilidad }) {
  const paso = siguientePaso(protocolo, soyResponsable, estadoElegibilidad);
  if (!paso) return null;
  return (
    <div
      aria-labelledby="que-sigue"
      role="region"
      className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-sky-200 bg-sky-50 p-4"
    >
      <div className="min-w-0">
        <h3 id="que-sigue" className="text-sm font-bold uppercase tracking-wide text-[#0F5C8C]">
          Qué sigue
        </h3>
        <p className="mt-1 text-base font-semibold text-slate-900">{paso.texto}</p>
        {paso.detalle && <p className="mt-1 text-sm text-slate-700">{paso.detalle}</p>}
        {protocolo && (
          <FechaLimiteEtapa periodo={protocolo.periodo} rol="alumno" protocolo={protocolo} className="mt-2" />
        )}
      </div>
      {paso.accion && (
        <button type="button" onClick={() => irA(paso.accion.destino)} className={claseBotonPrimario}>
          {paso.accion.etiqueta}
        </button>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Línea de avance: Registrado → Evaluación → Dictamen → Corrección → 2ª
// evaluación (→ Baja si aplica). En aprobado, todos los pasos aparecen completos.
// ---------------------------------------------------------------------------

const PASOS = ["Registrado", "Evaluación", "Dictamen", "Corrección", ETIQUETA_SEGUNDA_EVALUACION];

function pasosDe(p) {
  if (p.estado === "baja") {
    return [
      ...PASOS.map((nombre) => ({ nombre, estado: "hecho" })),
      { nombre: "Baja", estado: "baja" },
    ];
  }
  const lista = p.ronda === 2 || p.estado === "no_aprobado" ? PASOS : PASOS.slice(0, 3);
  if (p.estado === "aprobado") {
    return lista.map((nombre) => ({ nombre, estado: "hecho" }));
  }
  const actual =
    p.estado === "registrado"
      ? 0
      : p.estado === "no_aprobado"
        ? 3
        : p.ronda === 2
          ? 4
          : 1;
  return lista.map((nombre, i) => ({
    nombre,
    estado: i < actual ? "hecho" : i === actual ? "actual" : "pendiente",
  }));
}

function LineaAvance({ protocolo, className = "mt-4" }) {
  const pasos = pasosDe(protocolo);
  return (
    <ol aria-label="Avance del protocolo" className={`${className} flex flex-wrap items-center gap-2 text-sm sm:gap-x-1.5`}>
      {pasos.map(({ nombre, estado }, i) => (
        <li
          key={nombre}
          className="flex items-center gap-1.5"
          aria-current={estado === "actual" || estado === "baja" ? "step" : undefined}
        >
          <span
            className={`inline-flex min-h-8 items-center gap-1 rounded-full px-3 font-semibold ${
              estado === "actual"
                ? "bg-[#1878B6] text-white"
                : estado === "hecho"
                  ? "bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200"
                  : estado === "baja"
                    ? "bg-red-50 text-red-800 ring-1 ring-red-200"
                    : "bg-slate-100 text-slate-600"
            }`}
          >
            {estado === "hecho" && <span aria-hidden="true">✓</span>}
            {estado === "baja" && <span aria-hidden="true">✕</span>}
            {nombre}
            {estado === "hecho" && <span className="sr-only"> (completado)</span>}
            {estado === "actual" && <span className="sr-only"> (paso actual)</span>}
            {estado === "baja" && <span className="sr-only"> (estado final)</span>}
          </span>
          {i < pasos.length - 1 && (
            <span aria-hidden="true" className="hidden text-slate-400 sm:inline">
              →
            </span>
          )}
        </li>
      ))}
    </ol>
  );
}

// ---------------------------------------------------------------------------
// HU-23: el responsable corrige el resumen y/o sube el protocolo corregido y lo
// reenvía una sola vez. El título no se cambia aquí.
// ---------------------------------------------------------------------------

function FormularioReenvio({ protocolo, onReenviado }) {
  const aviso = useAviso();
  const entrada = useRef(null);
  const [resumen, setResumen] = useState(protocolo.resumen ?? "");
  const [archivo, setArchivo] = useState(null);
  const [error, setError] = useState(null);
  const [confirmando, setConfirmando] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const idBase = `reenvio-${protocolo.id}`;

  function revisar(e) {
    e.preventDefault();
    const cambioResumen = resumen.trim() !== "" && resumen.trim() !== (protocolo.resumen ?? "").trim();
    if (!cambioResumen && !archivo) {
      return setError("Corrige el resumen o adjunta el protocolo corregido para reenviarlo.");
    }
    if (resumen.trim().length > MAX_RESUMEN) {
      return setError(`El resumen no puede pasar de ${MAX_RESUMEN} caracteres.`);
    }
    if (archivo && archivo.type !== "application/pdf") return setError("El protocolo corregido debe ser un PDF.");
    if (archivo && archivo.size > TAMANO_MAXIMO) return setError("El archivo no puede pasar de 10 MB.");
    setError(null);
    setConfirmando(true);
  }

  async function reenviar() {
    setEnviando(true);
    try {
      const cuerpo = new FormData();
      const cambioResumen = resumen.trim() !== (protocolo.resumen ?? "").trim();
      if (cambioResumen && resumen.trim()) cuerpo.append("resumen", resumen.trim());
      if (archivo) cuerpo.append("archivo", archivo);
      await api(`/api/protocolos/${protocolo.id}/reenvio`, { method: "POST", body: cuerpo });
      setConfirmando(false);
      aviso.exito("Protocolo reenviado. Vuelve a evaluación con los mismos sinodales.");
      onReenviado();
    } catch (err) {
      setConfirmando(false);
      aviso.error(err.message);
    } finally {
      setEnviando(false);
    }
  }

  const ayudaResumenId = `${idBase}-ayuda-resumen`;

  return (
    <form onSubmit={revisar} noValidate className="mt-3 space-y-3.5">
      <div>
        <label htmlFor={`${idBase}-resumen`} className={claseLabel}>
          Resumen u objetivo corregido
        </label>
        <p id={ayudaResumenId} className="mb-1.5 text-sm text-slate-600">
          Mostramos el resumen de tu versión anterior; edítalo aquí para atender las observaciones.
        </p>
        <textarea
          id={`${idBase}-resumen`}
          value={resumen}
          onChange={(e) => {
            setError(null);
            setResumen(e.target.value);
          }}
          rows={4}
          maxLength={MAX_RESUMEN}
          disabled={enviando}
          aria-describedby={error ? `${ayudaResumenId} ${idBase}-error` : ayudaResumenId}
          className={claseInput}
        />
      </div>
      <div>
        <label htmlFor={`${idBase}-archivo`} className={claseLabel}>
          Protocolo corregido, opcional (PDF, máx. 10 MB)
        </label>
        <input
          ref={entrada}
          id={`${idBase}-archivo`}
          type="file"
          accept="application/pdf,.pdf"
          disabled={enviando}
          aria-describedby={`${idBase}-ayuda`}
          onChange={(e) => {
            setError(null);
            setArchivo(e.target.files?.[0] ?? null);
          }}
          className={claseArchivo}
        />
        <p id={`${idBase}-ayuda`} className="mt-1.5 text-sm text-slate-700">
          El título no se cambia aquí: si necesitas cambiarlo, haz una solicitud de cambio de título.
        </p>
      </div>
      {error && (
        <p id={`${idBase}-error`} role="alert" className="text-sm font-medium text-red-700">
          {error}
        </p>
      )}
      <button type="submit" disabled={enviando} className={claseBotonPrimario}>
        Reenviar protocolo
      </button>

      <DialogoConfirmacion
        abierto={confirmando}
        titulo="¿Reenviar tu protocolo corregido?"
        descripcion={`Solo vuelven a evaluarlo los sinodales que no lo aprobaron (y quien aún no lo evaluaba); quienes lo aprobaron conservan su aprobación. Es tu única y última oportunidad: ${AVISO_BAJA.charAt(0).toLowerCase()}${AVISO_BAJA.slice(1)}`}
        etiquetaConfirmar="Reenviar"
        cargando={enviando}
        onConfirmar={reenviar}
        onCancelar={() => !enviando && setConfirmando(false)}
      />
    </form>
  );
}

const DICTAMEN = {
  aprobado: "Aprobado",
  no_aprobado: "No aprobado",
};

function EncabezadoMiProtocolo({ compacto = false }) {
  return (
    <div className="flex items-center gap-3">
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-sky-100 text-[#1878B6]">
        <IconoDocumento className="h-6 w-6" />
      </span>
      <div className="min-w-0">
        <h2 id="mi-protocolo" className="text-2xl font-bold text-slate-900">
          Mi protocolo
        </h2>
        {!compacto && (
          <p className="mt-1 text-sm text-slate-600">Estado y dictamen de tu protocolo de Trabajo Terminal</p>
        )}
      </div>
    </div>
  );
}

function DetallesProtocolo({
  protocolo,
  equipo,
  responsable,
  soyResponsable,
  puedeSalir,
  onPedirSalir,
  mostrarLineaAvance = false,
}) {
  return (
    <details className="group mt-5 rounded-xl border border-slate-200 bg-slate-50/70">
      <summary
        className={`flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold text-slate-800 [&::-webkit-details-marker]:hidden ${claseFoco}`}
      >
        <span>Detalles del protocolo</span>
        <span aria-hidden="true" className="text-slate-600 transition group-open:rotate-180">
          ▾
        </span>
      </summary>
      <div className="space-y-4 border-t border-slate-200 px-4 py-4 text-sm text-slate-700">
        <div>
          <p className="font-semibold text-slate-900">Academia y dirección</p>
          <p className="mt-1 text-slate-700">
            {protocolo.academia ? protocolo.academia.nombre : "Aún sin Academia asignada"}
          </p>
          {protocolo.directores.length > 0 && (
            <p className="mt-1 text-slate-700">
              <span className="font-semibold text-slate-800">{etiquetaDirectores(protocolo.directores)} </span>
              {protocolo.directores.map(nombreDirector).join(" · ")}
            </p>
          )}
        </div>

        {mostrarLineaAvance && (
          <div>
            <p className="font-semibold text-slate-900">Avance</p>
            <LineaAvance protocolo={protocolo} className="mt-2" />
          </div>
        )}

        {equipo.length > 1 && (
          <div>
            <p className="font-semibold text-slate-900">Equipo ({equipo.length} alumnos)</p>
            <Integrantes protocolo={protocolo} className="mt-1.5" />
            <p className="mt-1.5 text-sm text-slate-700">
              {soyResponsable
                ? "Eres el responsable: registras el protocolo y envías las solicitudes del equipo."
                : `${responsable.nombre} es responsable del equipo y quien envía las solicitudes.`}
            </p>
            {puedeSalir && (
              <button
                type="button"
                onClick={onPedirSalir}
                className={`mt-1 inline-flex min-h-11 items-center text-sm font-semibold text-red-700 underline-offset-2 hover:underline ${claseFoco}`}
              >
                Salirme del equipo
              </button>
            )}
          </div>
        )}
      </div>
    </details>
  );
}

function HistorialEvaluaciones({ protocolo }) {
  const tieneObs = protocolo.observaciones?.length > 0;
  const tieneRonda2 =
    protocolo.ronda === 2 &&
    ((protocolo.observaciones_anteriores?.length ?? 0) > 0 || (protocolo.versiones?.length ?? 0) > 0);
  if (!tieneObs && !tieneRonda2) return null;

  return (
    <details className="group mt-3 rounded-xl border border-slate-200 bg-slate-50/70">
      <summary
        className={`flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold text-slate-800 [&::-webkit-details-marker]:hidden ${claseFoco}`}
      >
        <span>Ver historial de evaluaciones</span>
        <span aria-hidden="true" className="text-slate-600 transition group-open:rotate-180">
          ▾
        </span>
      </summary>
      <div className="space-y-3 border-t border-slate-200 px-4 py-4">
        {tieneObs && (
          <div className="rounded-xl bg-white p-3 ring-1 ring-slate-200">
            <p className="text-sm font-semibold text-slate-700">Observaciones de los sinodales</p>
            <ul className="mt-2 space-y-2">
              {protocolo.observaciones.map((o, i) => (
                <li key={i} className="text-sm text-slate-700">
                  <span className="font-semibold text-slate-900">{o.sinodal}</span>
                  <span className="text-slate-600"> ({DICTAMEN[o.dictamen] ?? o.dictamen}): </span>
                  <span className="whitespace-pre-line">{o.observaciones}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        {protocolo.ronda === 2 && (
          <>
            <ObservacionesAnteriores observaciones={protocolo.observaciones_anteriores} />
            <Versiones protocolo={protocolo} />
          </>
        )}
      </div>
    </details>
  );
}

// `onSalir` avisa a la pantalla cuando el alumno se sale del equipo, para que
// las demás secciones recarguen.
// `onReenviado` hace lo mismo cuando reenvía su protocolo corregido (HU-23).
export default function MiProtocolo({ actor, onSalir, onReenviado, onProtocoloCargado }) {
  const aviso = useAviso();
  const [protocolos, setProtocolos] = useState(null);
  const [solicitudesTitulo, setSolicitudesTitulo] = useState([]);
  const [estadoElegibilidad, setEstadoElegibilidad] = useState(null);
  const [errorCarga, setErrorCarga] = useState(null);
  const [confirmarSalir, setConfirmarSalir] = useState(false);
  const [saliendo, setSaliendo] = useState(false);

  const cargar = useCallback(() => {
    setErrorCarga(null);
    Promise.all([api("/api/protocolos/mio"), api("/api/cambios-titulo/mias"), api("/api/elegibilidad/mi")])
      .then(([data, mias, elegibilidad]) => {
        const lista = Array.isArray(data) ? data : [];
        setProtocolos(lista);
        setSolicitudesTitulo(Array.isArray(mias) ? mias : []);
        setEstadoElegibilidad(Array.isArray(elegibilidad) ? (elegibilidad[0]?.estado ?? null) : null);
        onProtocoloCargado?.(lista[0] ?? null);
      })
      .catch((e) => setErrorCarga(e.message));
  }, [onProtocoloCargado]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  if (errorCarga) {
    return (
      <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
        <p role="alert">No se pudo cargar tu protocolo. {errorCarga}</p>
        <button type="button" onClick={cargar} className={`mt-3 bg-white ${claseBotonSecundario}`}>
          Reintentar
        </button>
      </div>
    );
  }
  if (!protocolos) return <Esqueleto className="h-32 w-full" />;
  if (protocolos.length === 0) {
    return (
      <section aria-labelledby="mi-protocolo" className="min-w-0">
        <EncabezadoMiProtocolo />
        <QueSigue protocolo={null} soyResponsable={false} estadoElegibilidad={estadoElegibilidad} />
      </section>
    );
  }

  const actual = protocolos[0];
  const segunda = actual.ronda === 2 && actual.estado === "en_evaluacion";
  const estado = segunda
    ? SEGUNDA_EVALUACION
    : (ESTADOS[actual.estado] ?? { etiqueta: actual.estado, variante: "neutro", texto: "" });
  // HU-23: uno no aprobado en la ronda 1 se puede corregir y reenviar una vez.
  const corregible = actual.estado === "no_aprobado" && actual.ronda === 1;
  const tituloPendiente = solicitudesTitulo.some((s) => s.estado === "pendiente" && s.protocolo?.id === actual.id);
  const evaluaron = actual.sinodales.filter((s) => s.evaluo).length;
  const equipo = integrantesDe(actual);
  const responsable = actual.alumno;
  const soyResponsable = responsable.id === actor?.id;
  // Al registrar, el responsable agrega a sus compañeros sin que confirmen:
  // mientras no empiece la evaluación, cualquiera de ellos puede salirse.
  const puedeSalir = !soyResponsable && actual.estado === "registrado";

  async function salirDelEquipo() {
    setSaliendo(true);
    try {
      await api(`/api/protocolos/${actual.id}/integrantes/yo`, { method: "DELETE" });
      setConfirmarSalir(false);
      aviso.exito("Saliste del equipo. Ya puedes registrar tu propio protocolo o unirte a otro.");
      cargar();
      onSalir?.();
    } catch (e) {
      aviso.error(e.message);
    } finally {
      setSaliendo(false);
    }
  }

  if (corregible) {
    const observacionesCorreccion = actual.observaciones.filter((o) => o.dictamen === "no_aprobado");
    return (
      <section aria-labelledby="mi-protocolo" className="min-w-0">
        <EncabezadoMiProtocolo compacto={soyResponsable} />
        {!soyResponsable && <QueSigue protocolo={actual} soyResponsable={false} />}

        <div className="mt-4 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <p className="min-w-0 text-lg font-bold text-slate-900">{actual.titulo}</p>
            <Etiqueta variante={estado.variante}>{estado.etiqueta}</Etiqueta>
          </div>

          {soyResponsable && (
            <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4">
              <p className="text-base font-bold text-amber-950">Tu protocolo necesita correcciones</p>
              <p className="mt-1 text-sm font-medium text-amber-900">{AVISO_BAJA}</p>
              <FechaLimiteEtapa periodo={actual.periodo} rol="alumno" protocolo={actual} className="mt-2" />
            </div>
          )}

          {soyResponsable ? (
            <div className="mt-5 grid gap-5 lg:grid-cols-2 lg:items-start">
              <div className="min-w-0">
                <h3 className="text-sm font-bold uppercase tracking-wide text-slate-700">Lo que debes corregir</h3>
                {observacionesCorreccion.length > 0 ? (
                  <ul className="mt-3 space-y-3">
                    {observacionesCorreccion.map((o, i) => (
                      <li key={i} className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                        <p className="text-sm font-semibold text-slate-900">{o.sinodal}</p>
                        <p className="mt-1 whitespace-pre-line text-base leading-relaxed text-slate-800">
                          {o.observaciones}
                        </p>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-2 text-sm text-slate-700">No hay observaciones registradas.</p>
                )}
              </div>

              <div className="min-w-0 rounded-xl border border-slate-200 bg-slate-50/40 p-4">
                <h3 id={`corregir-${actual.id}`} tabIndex={-1} className={`text-base font-bold text-slate-900 ${claseFoco}`}>
                  Corrige y reenvía tu protocolo
                </h3>
                {tituloPendiente ? (
                  <p
                    role="alert"
                    className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-sm font-medium text-amber-900"
                  >
                    {AVISO_TITULO_PENDIENTE}
                  </p>
                ) : (
                  <FormularioReenvio protocolo={actual} onReenviado={() => (onReenviado ? onReenviado() : cargar())} />
                )}
              </div>
            </div>
          ) : (
            observacionesCorreccion.length > 0 && (
              <div className="mt-4">
                <h3 className="text-sm font-bold uppercase tracking-wide text-slate-700">
                  Observaciones para la corrección del equipo
                </h3>
                <ul className="mt-3 space-y-3">
                  {observacionesCorreccion.map((o, i) => (
                    <li key={i} className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                      <p className="text-sm font-semibold text-slate-900">{o.sinodal}</p>
                      <p className="mt-1 whitespace-pre-line text-base leading-relaxed text-slate-800">
                        {o.observaciones}
                      </p>
                    </li>
                  ))}
                </ul>
              </div>
            )
          )}

          <DetallesProtocolo
            protocolo={actual}
            equipo={equipo}
            responsable={responsable}
            soyResponsable={soyResponsable}
            puedeSalir={puedeSalir}
            onPedirSalir={() => setConfirmarSalir(true)}
            mostrarLineaAvance
          />
        </div>

        <DialogoConfirmacion
          abierto={confirmarSalir}
          nivel="simple"
          titulo="Salirme del equipo"
          descripcion={`Dejarás de ser integrante de "${actual.titulo}". No podrás volver a este equipo.`}
          etiquetaConfirmar="Salirme del equipo"
          colorConfirmar="bg-red-600 hover:bg-red-700"
          cargando={saliendo}
          onConfirmar={salirDelEquipo}
          onCancelar={() => !saliendo && setConfirmarSalir(false)}
        />
      </section>
    );
  }

  const esBaja = actual.estado === "baja";

  return (
    <section aria-labelledby="mi-protocolo" className="min-w-0">
      <EncabezadoMiProtocolo />
      <QueSigue protocolo={actual} soyResponsable={soyResponsable} />

      <div className="mt-4 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-lg font-bold text-slate-900">{actual.titulo}</p>
            {esBaja && (
              <p className="mt-1 text-sm text-slate-600">
                {actual.academia ? actual.academia.nombre : "Aún sin Academia asignada"}
                {actual.directores.length > 0
                  ? ` · ${etiquetaDirectores(actual.directores)} ${actual.directores.map(nombreDirector).join(" · ")}`
                  : ""}
              </p>
            )}
          </div>
          <Etiqueta variante={estado.variante}>{estado.etiqueta}</Etiqueta>
        </div>

        <LineaAvance protocolo={actual} />

        {segunda && (
          <p className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-sm text-amber-900">
            {SEGUNDA_EVALUACION.texto}
          </p>
        )}

        {esBaja && <p className="mt-3 text-sm text-slate-700">{estado.texto}</p>}

        {actual.estado === "en_evaluacion" && actual.sinodales.length > 0 && (
          <p className="mt-3 text-sm font-medium text-slate-700">
            {evaluaron} de {actual.sinodales.length} sinodales han entregado su evaluación.
          </p>
        )}

        {!esBaja && (
          <>
            <DetallesProtocolo
              protocolo={actual}
              equipo={equipo}
              responsable={responsable}
              soyResponsable={soyResponsable}
              puedeSalir={puedeSalir}
              onPedirSalir={() => setConfirmarSalir(true)}
            />
            <HistorialEvaluaciones protocolo={actual} />
          </>
        )}

        {esBaja && equipo.length > 1 && (
          <div className="mt-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">
              Equipo ({equipo.length} alumnos)
            </p>
            <Integrantes protocolo={actual} className="mt-1" />
            <p className="mt-1 text-sm text-slate-600">
              {soyResponsable
                ? "Eres el responsable: registras el protocolo y envías las solicitudes del equipo."
                : `${responsable.nombre} es responsable del equipo y quien envía las solicitudes.`}
            </p>
          </div>
        )}

        {esBaja && actual.observaciones.length > 0 && (
          <div className="mt-4 rounded-xl bg-slate-50 p-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">
              Observaciones de los sinodales
            </p>
            <ul className="mt-2 space-y-2">
              {actual.observaciones.map((o, i) => (
                <li key={i} className="text-sm text-slate-700">
                  <span className="font-semibold">{o.sinodal}</span>
                  <span className="text-slate-600"> ({DICTAMEN[o.dictamen] ?? o.dictamen}): </span>
                  <span className="whitespace-pre-line">{o.observaciones}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {esBaja && actual.ronda === 2 && (
          <>
            <ObservacionesAnteriores observaciones={actual.observaciones_anteriores} />
            <Versiones protocolo={actual} />
          </>
        )}
      </div>

      <DialogoConfirmacion
        abierto={confirmarSalir}
        nivel="simple"
        titulo="Salirme del equipo"
        descripcion={`Dejarás de ser integrante de "${actual.titulo}". No podrás volver a este equipo.`}
        etiquetaConfirmar="Salirme del equipo"
        colorConfirmar="bg-red-600 hover:bg-red-700"
        cargando={saliendo}
        onConfirmar={salirDelEquipo}
        onCancelar={() => !saliendo && setConfirmarSalir(false)}
      />
    </section>
  );
}
