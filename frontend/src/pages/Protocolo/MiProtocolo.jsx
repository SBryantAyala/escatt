import { useCallback, useEffect, useRef, useState } from "react";
import FechaLimiteEtapa from "../../components/FechaLimiteEtapa";
import DialogoConfirmacion from "../../components/ui/DialogoConfirmacion";
import Esqueleto from "../../components/ui/Esqueleto";
import Etiqueta from "../../components/ui/Etiqueta";
import Pestanas from "../../components/ui/Pestanas";
import { useAviso } from "../../components/ui/Avisos";
import {
  IconoAcademia,
  IconoAlerta,
  IconoCandado,
  IconoDocumento,
  IconoEditar,
  IconoFlujo,
  IconoSubir,
  IconoUsuarios,
} from "../../components/iconos";
import { api } from "../../lib/api";
import { etiquetaDirectores, nombreDirector } from "../../lib/directores";
import { integrantesDe } from "../../lib/integrantes";
import { ESTADOS_PROTOCOLO, ETIQUETA_SEGUNDA_EVALUACION } from "./estados";
import {
  claseBotonPrimario,
  claseBotonSecundario,
  claseFoco,
  claseInput,
} from "./estilos";
import { ObservacionesAnteriores, Versiones } from "./Rondas";

// Pantalla del alumno: su protocolo, qué sigue y, si no fue aprobado en la
// primera ronda, la corrección y reenvío (HU-23).

const AVISO_BAJA = "Si vuelve a salir no aprobado, quedarás dado de baja del Trabajo Terminal.";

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

function formatearTamano(bytes) {
  if (!bytes) return "";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function iniciales(nombre = "") {
  return nombre
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
}

// ---------------------------------------------------------------------------
// Qué sigue: una frase y, como máximo, una acción.
// ---------------------------------------------------------------------------

function siguientePaso(protocolo, soyResponsable, estadoElegibilidad) {
  if (!protocolo) {
    if (estadoElegibilidad === "pendiente") {
      return {
        texto: "Tu elegibilidad está en revisión. Espera la respuesta de la CATT para registrar tu protocolo.",
      };
    }
    return null;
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
      className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-sky-200 bg-sky-50 p-4"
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
// HU-23: el responsable corrige el resumen (bloqueado por defecto hasta pulsar
// «Editar») y/o sube el protocolo corregido en PDF, y lo reenvía una sola vez.
// ---------------------------------------------------------------------------

function FormularioReenvio({ protocolo, observaciones, onReenviado }) {
  const aviso = useAviso();
  const entrada = useRef(null);
  const textareaRef = useRef(null);
  const resumenInicial = protocolo.resumen ?? "";
  const [resumenGuardado, setResumenGuardado] = useState(resumenInicial);
  const [borradorResumen, setBorradorResumen] = useState(resumenInicial);
  const [editandoResumen, setEditandoResumen] = useState(false);
  const [archivo, setArchivo] = useState(null);
  const [arrastrando, setArrastrando] = useState(false);
  const [error, setError] = useState(null);
  const [confirmando, setConfirmando] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const idBase = `reenvio-${protocolo.id}`;

  const resumenActual = editandoResumen ? borradorResumen : resumenGuardado;
  const resumenModificado = resumenGuardado.trim() !== resumenInicial.trim();

  function iniciarEdicion() {
    setError(null);
    setBorradorResumen(resumenGuardado);
    setEditandoResumen(true);
    setTimeout(() => {
      const el = textareaRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(el.value.length, el.value.length);
      }
    }, 0);
  }

  function guardarResumenLocal() {
    if (borradorResumen.trim().length > MAX_RESUMEN) {
      return setError(`El resumen no puede pasar de ${MAX_RESUMEN} caracteres.`);
    }
    setError(null);
    setResumenGuardado(borradorResumen);
    setEditandoResumen(false);
  }

  function cancelarEdicion() {
    setError(null);
    setBorradorResumen(resumenGuardado);
    setEditandoResumen(false);
  }

  function seleccionarArchivo(file) {
    setError(null);
    if (!file) {
      setArchivo(null);
      return;
    }
    if (file.type && file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
      setError("El protocolo corregido debe ser un PDF.");
      return;
    }
    if (file.size > TAMANO_MAXIMO) {
      setError("El archivo no puede pasar de 10 MB.");
      return;
    }
    setArchivo(file);
  }

  function quitarArchivo() {
    setArchivo(null);
    if (entrada.current) entrada.current.value = "";
  }

  function revisar(e) {
    e.preventDefault();
    const textoFinal = editandoResumen ? borradorResumen : resumenGuardado;
    const cambioResumen = textoFinal.trim() !== "" && textoFinal.trim() !== resumenInicial.trim();
    if (!cambioResumen && !archivo) {
      return setError("Corrige el resumen o adjunta el protocolo corregido para reenviarlo.");
    }
    if (textoFinal.trim().length > MAX_RESUMEN) {
      return setError(`El resumen no puede pasar de ${MAX_RESUMEN} caracteres.`);
    }
    if (archivo && archivo.type && archivo.type !== "application/pdf" && !archivo.name.toLowerCase().endsWith(".pdf")) {
      return setError("El protocolo corregido debe ser un PDF.");
    }
    if (archivo && archivo.size > TAMANO_MAXIMO) return setError("El archivo no puede pasar de 10 MB.");
    if (editandoResumen) {
      setResumenGuardado(borradorResumen);
      setEditandoResumen(false);
    }
    setError(null);
    setConfirmando(true);
  }

  async function reenviar() {
    setEnviando(true);
    try {
      const cuerpo = new FormData();
      const cambioResumen = resumenGuardado.trim() !== resumenInicial.trim();
      if (cambioResumen && resumenGuardado.trim()) cuerpo.append("resumen", resumenGuardado.trim());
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
    <form onSubmit={revisar} noValidate className="mt-4 space-y-4">
      {/* Fila superior equilibrada: observaciones a la izquierda, resumen a la derecha */}
      <div className="grid gap-4 lg:grid-cols-2 lg:items-stretch">
        <div className="flex min-w-0 flex-col rounded-2xl border border-[#0F5C8C]/20 bg-[#0F5C8C]/[0.03] p-4">
          <ListaObservacionesCorreccion
            observaciones={observaciones}
            titulo="Lo que debes corregir"
            compacto
          />
        </div>

        <div className="flex min-w-0 flex-col rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3
              id={`corregir-${protocolo.id}`}
              tabIndex={-1}
              className={`text-sm font-bold uppercase tracking-wide text-slate-800 ${claseFoco}`}
            >
              Corrige y reenvía tu protocolo
            </h3>
            <div className="flex items-center gap-2">
              {editandoResumen ? (
                <Etiqueta variante="info">Editando</Etiqueta>
              ) : resumenModificado ? (
                <Etiqueta variante="exito">Editado ✓</Etiqueta>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-0.5 text-xs font-medium text-slate-600 ring-1 ring-slate-200">
                  <IconoCandado className="h-3.5 w-3.5" />
                  Bloqueado
                </span>
              )}
              {!editandoResumen && (
                <button
                  type="button"
                  onClick={iniciarEdicion}
                  disabled={enviando}
                  className={`inline-flex min-h-9 items-center gap-1.5 rounded-full border border-[#1878B6] bg-white px-3.5 text-sm font-semibold text-[#0F5C8C] transition hover:bg-sky-50 disabled:opacity-60 ${claseFoco}`}
                >
                  <IconoEditar className="h-4 w-4" />
                  Editar
                </button>
              )}
            </div>
          </div>

          <label htmlFor={`${idBase}-resumen`} className="mt-2.5 block text-sm font-semibold text-slate-900">
            Resumen u objetivo corregido
          </label>
          <p id={ayudaResumenId} className="mt-0.5 text-sm text-slate-600">
            {editandoResumen
              ? "Modifica el texto para atender las observaciones y pulsa «Guardar resumen»."
              : resumenModificado
                ? "Resumen actualizado listo para reenviar."
                : "Versión anterior bloqueada. Pulsa «Editar» para modificarla."}
          </p>

          <textarea
            ref={textareaRef}
            id={`${idBase}-resumen`}
            value={resumenActual}
            readOnly={!editandoResumen}
            onChange={(e) => {
              if (!editandoResumen) return;
              setError(null);
              setBorradorResumen(e.target.value);
            }}
            rows={editandoResumen ? 4 : 3}
            maxLength={MAX_RESUMEN}
            disabled={enviando}
            aria-describedby={error ? `${ayudaResumenId} ${idBase}-error` : ayudaResumenId}
            className={
              editandoResumen
                ? `mt-2 flex-1 ${claseInput}`
                : "mt-2 w-full flex-1 cursor-not-allowed resize-none rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-700 outline-none"
            }
          />

          {editandoResumen && (
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={guardarResumenLocal}
                disabled={enviando}
                className={`inline-flex min-h-10 items-center rounded-full bg-[#0F5C8C] px-4 text-sm font-semibold text-white transition hover:bg-[#0D223A] disabled:opacity-60 ${claseFoco}`}
              >
                Guardar resumen
              </button>
              <button type="button" onClick={cancelarEdicion} disabled={enviando} className={claseBotonSecundario}>
                Cancelar
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Fila inferior equilibrada: subida de PDF a la izquierda, nota y envío a la derecha */}
      <div className="grid gap-4 rounded-2xl border border-slate-200 bg-slate-50/50 p-4 lg:grid-cols-2 lg:items-center">
        <div className="min-w-0">
          <label htmlFor={`${idBase}-archivo`} className="mb-1.5 block text-sm font-semibold text-slate-900">
            Protocolo corregido, opcional (PDF, máx. 10 MB)
          </label>
          <input
            ref={entrada}
            id={`${idBase}-archivo`}
            type="file"
            accept="application/pdf,.pdf"
            disabled={enviando}
            aria-describedby={`${idBase}-ayuda`}
            onChange={(e) => seleccionarArchivo(e.target.files?.[0] ?? null)}
            className="sr-only"
          />

          {archivo ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-300 bg-emerald-50/80 p-3">
              <div className="flex min-w-0 items-center gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white">
                  <IconoDocumento className="h-5 w-5" />
                </span>
                <div className="min-w-0">
                  <p className="break-all text-sm font-semibold text-slate-900">{archivo.name}</p>
                  <p className="text-sm text-emerald-800">PDF listo · {formatearTamano(archivo.size)}</p>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <label
                  htmlFor={`${idBase}-archivo`}
                  className={`inline-flex min-h-9 cursor-pointer items-center rounded-full border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 ${claseFoco}`}
                >
                  Cambiar
                </label>
                <button type="button" onClick={quitarArchivo} disabled={enviando} className={claseBotonSecundario}>
                  Quitar
                </button>
              </div>
            </div>
          ) : (
            <label
              htmlFor={`${idBase}-archivo`}
              onDragOver={(e) => {
                e.preventDefault();
                setArrastrando(true);
              }}
              onDragLeave={() => setArrastrando(false)}
              onDrop={(e) => {
                e.preventDefault();
                setArrastrando(false);
                seleccionarArchivo(e.dataTransfer?.files?.[0] ?? null);
              }}
              className={`flex cursor-pointer items-center gap-3.5 rounded-xl border-2 border-dashed px-4 py-3 text-left transition ${
                arrastrando
                  ? "border-[#0F5C8C] bg-sky-100/80"
                  : "border-[#1878B6]/50 bg-sky-50/70 hover:border-[#1878B6] hover:bg-sky-50"
              }`}
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#1878B6] text-white shadow-sm">
                <IconoSubir className="h-5 w-5" />
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-bold text-[#0F5C8C]">Subir PDF corregido</span>
                <span className="block text-sm text-slate-600">Haz clic aquí o arrastra tu archivo · PDF hasta 10 MB</span>
              </span>
            </label>
          )}
        </div>

        <div className="flex min-w-0 flex-col justify-between gap-3 lg:items-end lg:text-right">
          <p id={`${idBase}-ayuda`} className="text-sm text-slate-700">
            El título no se cambia aquí: si necesitas cambiarlo, haz una solicitud de cambio de título.
          </p>
          {error && (
            <p id={`${idBase}-error`} role="alert" className="text-sm font-medium text-red-700">
              {error}
            </p>
          )}
          <button type="submit" disabled={enviando} className={`w-full sm:w-auto ${claseBotonPrimario}`}>
            Reenviar protocolo
          </button>
        </div>
      </div>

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

function PanelDetalles({
  protocolo,
  equipo,
  responsable,
  soyResponsable,
  puedeSalir,
  onPedirSalir,
  mostrarLineaAvance = false,
}) {
  return (
    <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
      {/* Cabecera de ficha del protocolo */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3.5">
        <p className="min-w-0 text-lg font-bold text-slate-900">{protocolo.titulo}</p>
        {protocolo.periodo && <Etiqueta variante="info">Periodo {protocolo.periodo}</Etiqueta>}
      </div>

      {/* Avance del protocolo (cuando no está en la pestaña principal) */}
      {mostrarLineaAvance && (
        <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-4">
          <div className="flex items-center gap-2 text-[#0F5C8C]">
            <IconoFlujo className="h-4 w-4 shrink-0" />
            <h3 className="text-sm font-bold uppercase tracking-wide">Avance del protocolo</h3>
          </div>
          <LineaAvance protocolo={protocolo} className="mt-3" />
        </div>
      )}

      {/* Cuadrícula equilibrada de 2 columnas: Academia y dirección | Equipo */}
      <div className="grid gap-4 lg:grid-cols-2 lg:items-stretch">
        {/* Tarjeta 1: Academia y dirección */}
        <div className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-[#0F5C8C]/20 bg-white shadow-sm">
          <div className="flex items-center gap-2 bg-[#0F5C8C] px-4 py-2.5 text-white">
            <IconoAcademia className="h-4 w-4 shrink-0" />
            <h3 className="text-sm font-bold">Academia y dirección</h3>
          </div>
          <div className="flex flex-1 flex-col gap-4 bg-[#0F5C8C]/[0.03] p-4">
            <div>
              <p className="text-xs font-bold uppercase tracking-wide text-[#0F5C8C]">Academia asignada</p>
              <p className="mt-1 text-base font-semibold text-slate-900">
                {protocolo.academia ? protocolo.academia.nombre : "Aún sin Academia asignada"}
              </p>
            </div>

            {protocolo.directores.length > 0 && (
              <div className="border-t border-[#0F5C8C]/10 pt-3">
                <p className="text-xs font-bold uppercase tracking-wide text-[#0F5C8C]">
                  {etiquetaDirectores(protocolo.directores).replace(/:$/, "")}
                </p>
                <ul className="mt-2 space-y-2">
                  {protocolo.directores.map((d, idx) => {
                    const nombre = nombreDirector(d);
                    return (
                      <li
                        key={d.id ?? d.externo_id ?? idx}
                        className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5"
                      >
                        <span
                          aria-hidden="true"
                          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-sky-100 text-xs font-bold text-[#0F5C8C]"
                        >
                          {iniciales(d.nombre ?? nombre)}
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-slate-900">{nombre}</p>
                          <p className="text-sm text-slate-600">
                            {d.externo ? "Director externo" : "Docente de ESCOM"}
                          </p>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </div>
        </div>

        {/* Tarjeta 2: Equipo */}
        <div className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-[#1878B6]/25 bg-white shadow-sm">
          <div className="flex items-center justify-between gap-2 bg-[#1878B6] px-4 py-2.5 text-white">
            <div className="flex items-center gap-2">
              <IconoUsuarios className="h-4 w-4 shrink-0" />
              <h3 className="text-sm font-bold">Equipo</h3>
            </div>
            <span className="rounded-full bg-white/15 px-2.5 py-0.5 text-xs font-semibold text-white">
              {equipo.length > 1 ? `${equipo.length} alumnos` : "Individual"}
            </span>
          </div>
          <div className="flex flex-1 flex-col justify-between gap-3 bg-sky-50/40 p-4">
            <ul
              className="space-y-2"
              aria-label={equipo.length > 1 ? "Integrantes del equipo" : "Integrante del protocolo"}
            >
              {equipo.map((i) => (
                <li
                  key={i.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span
                      aria-hidden="true"
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#1878B6]/15 text-xs font-bold text-[#0F5C8C]"
                    >
                      {iniciales(i.nombre)}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-slate-900">{i.nombre}</p>
                      <p className="text-sm text-slate-600">
                        {[i.boleta, i.carrera].filter(Boolean).join(" · ")}
                      </p>
                    </div>
                  </div>
                  {equipo.length > 1 && i.es_responsable && <Etiqueta variante="info">Responsable</Etiqueta>}
                </li>
              ))}
            </ul>

            <div className="space-y-2">
              <p className="rounded-xl bg-white/90 px-3.5 py-2.5 text-sm font-medium text-slate-700 ring-1 ring-sky-200/80">
                {equipo.length === 1
                  ? "Protocolo individual: tú registras el protocolo y envías las solicitudes."
                  : soyResponsable
                    ? "Eres el responsable: registras el protocolo y envías las solicitudes del equipo."
                    : `${responsable.nombre} es responsable del equipo y quien envía las solicitudes.`}
              </p>
              {puedeSalir && (
                <button
                  type="button"
                  onClick={onPedirSalir}
                  className={`inline-flex min-h-10 items-center rounded-full border border-red-200 bg-white px-4 text-sm font-semibold text-red-700 transition hover:bg-red-50 ${claseFoco}`}
                >
                  Salirme del equipo
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function PanelHistorial({ protocolo }) {
  const tieneObs = protocolo.observaciones?.length > 0;
  return (
    <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
      <h3 className="text-base font-bold text-slate-900">Historial de evaluaciones</h3>
      {tieneObs && (
        <div className="rounded-xl bg-slate-50 p-4 ring-1 ring-slate-200">
          <p className="text-sm font-semibold text-slate-800">Observaciones de los sinodales</p>
          <ul className="mt-2.5 space-y-2.5">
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
  );
}

function ListaObservacionesCorreccion({ observaciones, titulo, compacto = false }) {
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <h3 className="text-sm font-bold uppercase tracking-wide text-[#0F5C8C]">{titulo}</h3>
      {observaciones.length > 0 ? (
        <ul className={`mt-3 flex flex-1 flex-col gap-3 ${compacto ? "" : ""}`}>
          {observaciones.map((o, i) => (
            <li
              key={i}
              className="flex flex-1 flex-col overflow-hidden rounded-xl border border-[#0F5C8C]/25 bg-white shadow-sm"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 bg-[#0F5C8C] px-4 py-2 text-white">
                <span className="text-sm font-bold">{o.sinodal}</span>
                <span className="rounded-full bg-white/15 px-2.5 py-0.5 text-xs font-semibold text-white">
                  Sinodal
                </span>
              </div>
              <p className="flex-1 whitespace-pre-line bg-white p-3.5 text-base font-medium leading-relaxed text-[#0D223A]">
                {o.observaciones}
              </p>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-sm text-slate-700">No hay observaciones registradas.</p>
      )}
    </div>
  );
}

// `onSalir` avisa a la pantalla cuando el alumno se sale del equipo, para que
// las demás secciones recarguen.
// `onReenviado` hace lo mismo cuando reenvía su protocolo corregido (HU-23).
export default function MiProtocolo({
  actor,
  onSalir,
  onReenviado,
  onProtocoloCargado,
  contenidoCambioTitulo = null,
  contenidoOtrasSolicitudes = null,
  contenidoElegibilidad = null,
  contenidoNuevoRegistro = null,
}) {
  const aviso = useAviso();
  const [protocolos, setProtocolos] = useState(null);
  const [solicitudesTitulo, setSolicitudesTitulo] = useState([]);
  const [estadoElegibilidad, setEstadoElegibilidad] = useState(null);
  const [errorCarga, setErrorCarga] = useState(null);
  const [confirmarSalir, setConfirmarSalir] = useState(false);
  const [saliendo, setSaliendo] = useState(false);
  const [pestana, setPestana] = useState(null);

  const cargar = useCallback(() => {
    setErrorCarga(null);
    Promise.all([api("/api/protocolos/mio"), api("/api/cambios-titulo/mias"), api("/api/elegibilidad/mi")])
      .then(([data, mias, elegibilidad]) => {
        const lista = Array.isArray(data) ? data : [];
        const eleg = Array.isArray(elegibilidad) ? (elegibilidad[0]?.estado ?? null) : null;
        setProtocolos(lista);
        setSolicitudesTitulo(Array.isArray(mias) ? mias : []);
        setEstadoElegibilidad(eleg);
        onProtocoloCargado?.(lista[0] ?? null, eleg);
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
    if (estadoElegibilidad !== "pendiente") return null;
    return (
      <section aria-labelledby="mi-protocolo" className="min-w-0 space-y-4">
        <EncabezadoMiProtocolo compacto />
        <QueSigue protocolo={null} soyResponsable={false} estadoElegibilidad={estadoElegibilidad} />
      </section>
    );
  }

  const actual = protocolos[0];
  const segunda = actual.ronda === 2 && actual.estado === "en_evaluacion";
  const estado = segunda
    ? SEGUNDA_EVALUACION
    : (ESTADOS_PROTOCOLO[actual.estado] ?? { etiqueta: actual.estado, variante: "neutro" });
  const corregible = actual.estado === "no_aprobado" && actual.ronda === 1;
  const tituloPendiente = solicitudesTitulo.some((s) => s.estado === "pendiente" && s.protocolo?.id === actual.id);
  const evaluaron = actual.sinodales.filter((s) => s.evaluo).length;
  const equipo = integrantesDe(actual);
  const responsable = actual.alumno;
  const soyResponsable = responsable.id === actor?.id;
  const puedeSalir = !soyResponsable && actual.estado === "registrado";
  const tieneHistorial =
    !corregible &&
    ((actual.observaciones?.length ?? 0) > 0 ||
      (actual.ronda === 2 &&
        ((actual.observaciones_anteriores?.length ?? 0) > 0 || (actual.versiones?.length ?? 0) > 0)));

  const pestanas = [
    { id: "principal", etiqueta: corregible && soyResponsable ? "Corrección" : "Resumen" },
    ...(contenidoNuevoRegistro ? [{ id: "nuevo-registro", etiqueta: "Nuevo registro" }] : []),
    ...(tieneHistorial ? [{ id: "historial", etiqueta: "Historial" }] : []),
    { id: "detalles", etiqueta: "Detalles del protocolo" },
    ...(contenidoCambioTitulo ? [{ id: "cambio-titulo", etiqueta: "Cambio de título" }] : []),
    ...(contenidoOtrasSolicitudes ? [{ id: "solicitudes", etiqueta: "Otras solicitudes" }] : []),
    ...(contenidoElegibilidad ? [{ id: "elegibilidad", etiqueta: "Elegibilidad" }] : []),
  ];
  const idsValidos = pestanas.map((p) => p.id);
  const activa = idsValidos.includes(pestana) ? pestana : pestanas[0].id;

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

  const observacionesCorreccion = actual.observaciones.filter((o) => o.dictamen === "no_aprobado");

  return (
    <section aria-labelledby="mi-protocolo" className="min-w-0 space-y-3">
      <EncabezadoMiProtocolo compacto={corregible && soyResponsable} />

      <Pestanas pestanas={pestanas} activa={activa} onCambiar={setPestana} idBase="mi-protocolo" />

      {/* Pestaña principal (Corrección o Resumen) */}
      <div
        role="tabpanel"
        id="mi-protocolo-panel-principal"
        aria-labelledby="mi-protocolo-tab-principal"
        hidden={activa !== "principal"}
        className="space-y-4"
      >
        {corregible ? (
          <>
            {!soyResponsable && <QueSigue protocolo={actual} soyResponsable={false} />}

            <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <p className="min-w-0 text-lg font-bold text-slate-900">{actual.titulo}</p>
                <Etiqueta variante={estado.variante}>{estado.etiqueta}</Etiqueta>
              </div>

              {soyResponsable && (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 border-l-4 border-l-red-600 bg-red-50 px-4 py-3">
                  <div className="flex min-w-0 items-start gap-3">
                    <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-red-600 text-white">
                      <IconoAlerta className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-base font-bold leading-snug text-red-950">Tu protocolo necesita correcciones</p>
                      <p className="mt-0.5 text-sm font-semibold text-red-800">{AVISO_BAJA}</p>
                    </div>
                  </div>
                  <FechaLimiteEtapa
                    periodo={actual.periodo}
                    rol="alumno"
                    protocolo={actual}
                    tonoUrgente="text-red-800"
                    className="rounded-lg bg-white/90 px-3 py-1.5 ring-1 ring-red-200"
                  />
                </div>
              )}

              {soyResponsable ? (
                tituloPendiente ? (
                  <div className="mt-4 grid gap-4 lg:grid-cols-2 lg:items-stretch">
                    <div className="flex min-w-0 flex-col rounded-2xl border border-[#0F5C8C]/20 bg-[#0F5C8C]/[0.03] p-4">
                      <ListaObservacionesCorreccion
                        observaciones={observacionesCorreccion}
                        titulo="Lo que debes corregir"
                        compacto
                      />
                    </div>
                    <div className="min-w-0 rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
                      <h3
                        id={`corregir-${actual.id}`}
                        tabIndex={-1}
                        className={`text-sm font-bold uppercase tracking-wide text-slate-800 ${claseFoco}`}
                      >
                        Corrige y reenvía tu protocolo
                      </h3>
                      <p
                        role="alert"
                        className="mt-3 rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm font-medium text-red-900"
                      >
                        {AVISO_TITULO_PENDIENTE}
                      </p>
                    </div>
                  </div>
                ) : (
                  <FormularioReenvio
                    protocolo={actual}
                    observaciones={observacionesCorreccion}
                    onReenviado={() => (onReenviado ? onReenviado() : cargar())}
                  />
                )
              ) : (
                <div className="mt-4">
                  <ListaObservacionesCorreccion
                    observaciones={observacionesCorreccion}
                    titulo="Observaciones para la corrección del equipo"
                  />
                </div>
              )}
            </div>
          </>
        ) : (
          <>
            <QueSigue protocolo={actual} soyResponsable={soyResponsable} />

            <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <p className="min-w-0 text-lg font-bold text-slate-900">{actual.titulo}</p>
                <Etiqueta variante={estado.variante}>{estado.etiqueta}</Etiqueta>
              </div>

              <LineaAvance protocolo={actual} />

              {segunda && (
                <div className="mt-4 flex items-start gap-3 rounded-xl border border-red-200 border-l-4 border-l-red-600 bg-red-50 p-3.5">
                  <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-red-600 text-white">
                    <IconoAlerta className="h-4 w-4" />
                  </span>
                  <p className="text-sm font-medium text-red-900">{SEGUNDA_EVALUACION.texto}</p>
                </div>
              )}

              {actual.estado === "en_evaluacion" && actual.sinodales.length > 0 && (
                <p className="mt-3 text-sm font-medium text-slate-700">
                  {evaluaron} de {actual.sinodales.length} sinodales han entregado su evaluación.
                </p>
              )}
            </div>
          </>
        )}
      </div>

      {/* Pestaña Nuevo registro (solo en baja) */}
      {contenidoNuevoRegistro && (
        <div
          role="tabpanel"
          id="mi-protocolo-panel-nuevo-registro"
          aria-labelledby="mi-protocolo-tab-nuevo-registro"
          hidden={activa !== "nuevo-registro"}
        >
          {contenidoNuevoRegistro}
        </div>
      )}

      {/* Pestaña Historial */}
      {tieneHistorial && (
        <div
          role="tabpanel"
          id="mi-protocolo-panel-historial"
          aria-labelledby="mi-protocolo-tab-historial"
          hidden={activa !== "historial"}
        >
          <PanelHistorial protocolo={actual} />
        </div>
      )}

      {/* Pestaña Detalles del protocolo */}
      <div
        role="tabpanel"
        id="mi-protocolo-panel-detalles"
        aria-labelledby="mi-protocolo-tab-detalles"
        hidden={activa !== "detalles"}
      >
        <PanelDetalles
          protocolo={actual}
          equipo={equipo}
          responsable={responsable}
          soyResponsable={soyResponsable}
          puedeSalir={puedeSalir}
          onPedirSalir={() => setConfirmarSalir(true)}
          mostrarLineaAvance={corregible}
        />
      </div>

      {/* Pestaña Cambio de título (en no_aprobado r1) */}
      {contenidoCambioTitulo && (
        <div
          role="tabpanel"
          id="mi-protocolo-panel-cambio-titulo"
          aria-labelledby="mi-protocolo-tab-cambio-titulo"
          hidden={activa !== "cambio-titulo"}
        >
          {contenidoCambioTitulo}
        </div>
      )}

      {/* Pestaña Otras solicitudes */}
      {contenidoOtrasSolicitudes && (
        <div
          role="tabpanel"
          id="mi-protocolo-panel-solicitudes"
          aria-labelledby="mi-protocolo-tab-solicitudes"
          hidden={activa !== "solicitudes"}
        >
          {contenidoOtrasSolicitudes}
        </div>
      )}

      {/* Pestaña Elegibilidad */}
      {contenidoElegibilidad && (
        <div
          role="tabpanel"
          id="mi-protocolo-panel-elegibilidad"
          aria-labelledby="mi-protocolo-tab-elegibilidad"
          hidden={activa !== "elegibilidad"}
        >
          {contenidoElegibilidad}
        </div>
      )}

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
