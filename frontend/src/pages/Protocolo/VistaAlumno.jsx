import { useCallback, useEffect, useRef, useState } from "react";
import Esqueleto from "../../components/ui/Esqueleto";
import Etiqueta from "../../components/ui/Etiqueta";
import { useAviso } from "../../components/ui/Avisos";
import { IconoAcademia, IconoCalendario, IconoDocumento, IconoSubir } from "../../components/iconos";
import { api, descargarArchivo } from "../../lib/api";
import {
  claseBotonPrimario,
  claseBotonSecundario,
  claseFoco,
  claseIconoSecundario,
  claseInput,
  claseTituloSecundario,
} from "./estilos";
import { formatearFecha } from "../../lib/fechas";

// Pantalla: elegibilidad del alumno para TT (HU-12). Sube evidencia
// (kárdex/boleta) por periodo y ve el estado de cada envío.

const ESTADOS = {
  pendiente: { etiqueta: "En revisión", variante: "alerta" },
  elegible: { etiqueta: "Elegible", variante: "exito" },
  no_elegible: { etiqueta: "No elegible", variante: "peligro" },
};

function formatearTamano(bytes) {
  if (!bytes) return "";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

// `onEnviado` avisa a la pantalla cuando el alumno sube evidencia nueva: su
// elegibilidad vigente pasa a "en revisión" y el registro de protocolo debe
// recargarse.
export default function VistaAlumno({ actor, onEnviado, sinPlegar = false }) {
  const aviso = useAviso();
  const externa = actor?.procedencia === "externa";
  const nombreEvidencia = externa ? "carta de participación" : "kárdex";
  const [historial, setHistorial] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [errorCarga, setErrorCarga] = useState(null);
  const [periodo, setPeriodo] = useState("");
  const [archivoSeleccionado, setArchivoSeleccionado] = useState(null);
  const [arrastrando, setArrastrando] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const inputArchivoRef = useRef(null);

  const cargarHistorial = useCallback(() => {
    setCargando(true);
    setErrorCarga(null);
    api("/api/elegibilidad/mi")
      .then((data) => setHistorial(Array.isArray(data) ? data : []))
      .catch((e) => setErrorCarga(e.message))
      .finally(() => setCargando(false));
  }, []);

  useEffect(() => {
    cargarHistorial();
  }, [cargarHistorial]);

  async function enviar(e) {
    e.preventDefault();
    const archivo = archivoSeleccionado ?? inputArchivoRef.current?.files?.[0];
    if (!periodo.trim()) return aviso.error("Indica el periodo (ej. 2026-1)");
    if (!archivo) return aviso.error(`Adjunta tu ${nombreEvidencia} (PDF, JPG o PNG)`);

    const datos = new FormData();
    datos.append("periodo", periodo.trim());
    datos.append("evidencia", archivo);

    setEnviando(true);
    try {
      await api("/api/elegibilidad", { method: "POST", body: datos });
      aviso.exito("Evidencia enviada. La CATT revisará tu elegibilidad.");
      onEnviado?.();
      setPeriodo("");
      setArchivoSeleccionado(null);
      if (inputArchivoRef.current) inputArchivoRef.current.value = "";
      cargarHistorial();
    } catch (err) {
      aviso.error(err.message);
    } finally {
      setEnviando(false);
    }
  }

  function verEvidencia(registro) {
    descargarArchivo(`/api/elegibilidad/${registro.id}/evidencia`, `${externa ? "carta" : "kardex"}-${registro.periodo}`).catch(
      (e) => aviso.error(e.message),
    );
  }

  function quitarArchivo() {
    setArchivoSeleccionado(null);
    if (inputArchivoRef.current) inputArchivoRef.current.value = "";
  }

  const ultima = historial?.[0];
  const estadoUltima = ultima ? ESTADOS[ultima.estado] : null;
  // Ya elegible: la sección se pliega (con su estado en el título) salvo cuando
  // ya vive dentro de su propia pestaña.
  const plegada = !sinPlegar && ultima?.estado === "elegible";

  const contenido = (
    <div className="mt-3 grid gap-4 lg:grid-cols-12 lg:items-stretch">
      {/* Columna izquierda: Requisitos + Historial */}
      <div className="flex min-w-0 flex-col gap-4 lg:col-span-5">
        {/* Tarjeta Requisitos */}
        <div className="overflow-hidden rounded-2xl border border-[#0F5C8C]/20 bg-white shadow-sm">
          <div className="flex items-center gap-2 bg-[#0F5C8C] px-4 py-2.5 text-white">
            <IconoAcademia className="h-4 w-4 shrink-0" />
            <h3 className="text-sm font-bold">
              {externa ? "Participación externa" : "Requisitos para cursar TT-I"}
            </h3>
          </div>

          {externa ? (
            <div className="bg-[#0F5C8C]/[0.03] p-4 text-sm text-slate-700">
              <p className="font-semibold text-slate-900">Participación como alumno de otra escuela</p>
              <p className="mt-1.5 leading-relaxed">
                Sube la carta de participación en la CATT que te dio tu escuela. En lugar de kárdex, la CATT revisa esa
                carta para validar tu elegibilidad.
              </p>
            </div>
          ) : (
            <div className="space-y-3 bg-[#0F5C8C]/[0.03] p-4 text-sm text-slate-700">
              <p className="font-semibold text-slate-900">Requisitos para cursar TT-I (Art. 6 del Documento Rector)</p>
              <ul className="space-y-1.5">
                {[
                  "Haber aprobado todas las UA de los niveles I y II del ISC.",
                  "Haber aprobado 10 o más UA del nivel III del ISC.",
                  "Tener un Protocolo aprobado.",
                ].map((req) => (
                  <li key={req} className="flex items-start gap-2">
                    <span
                      aria-hidden="true"
                      className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-sky-100 text-xs font-bold text-[#0F5C8C]"
                    >
                      ✓
                    </span>
                    <span className="text-slate-800">{req}</span>
                  </li>
                ))}
              </ul>
              <div className="flex items-start gap-2.5 rounded-xl border border-sky-200 border-l-4 border-l-[#1878B6] bg-sky-50 px-3.5 py-2.5 text-sm text-slate-800">
                <IconoCalendario className="mt-0.5 h-4 w-4 shrink-0 text-[#0F5C8C]" />
                <p>
                  <span className="font-semibold text-[#0F5C8C]">Solicita tu kárdex con anticipación.</span> Tramitarlo
                  puede tardar varios días, así que no esperes al cierre del periodo para pedirlo.
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Tarjeta Historial de elegibilidad */}
        <div className="flex flex-1 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="flex items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2.5">
            <div className="flex items-center gap-2 text-slate-800">
              <IconoDocumento className="h-4 w-4 shrink-0 text-[#0F5C8C]" />
              <h3 className="text-sm font-bold">Historial de elegibilidad</h3>
            </div>
            {historial && (
              <span className="rounded-full bg-slate-200/80 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
                {historial.length} {historial.length === 1 ? "envío" : "envíos"}
              </span>
            )}
          </div>

          <div className="flex-1 p-3.5">
            {errorCarga && (
              <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
                No se pudo cargar tu historial. {errorCarga}
              </p>
            )}

            {cargando && !historial && (
              <div className="space-y-2">
                {Array.from({ length: 2 }).map((_, i) => (
                  <Esqueleto key={i} className="h-14 w-full" />
                ))}
              </div>
            )}

            {historial && historial.length === 0 && (
              <p className="py-2 text-sm text-slate-600">Todavía no has subido ninguna evidencia.</p>
            )}

            {historial && historial.length > 0 && (
              <div className="space-y-2.5">
                {historial.map((r) => {
                  const estado = ESTADOS[r.estado];
                  return (
                    <div
                      key={r.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/60 p-3"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-slate-900">Periodo {r.periodo}</span>
                          <Etiqueta variante={estado.variante}>{estado.etiqueta}</Etiqueta>
                        </div>
                        <p className="mt-1 text-sm text-slate-600">Enviado el {formatearFecha(r.creado_en)}</p>
                        {r.estado === "no_elegible" && r.motivo && (
                          <p className="mt-1.5 text-sm text-red-700">
                            <span className="font-semibold">Motivo: </span>
                            {r.motivo}
                          </p>
                        )}
                      </div>
                      {r.tiene_evidencia && (
                        <button
                          type="button"
                          onClick={() => verEvidencia(r)}
                          className={`shrink-0 bg-white ${claseBotonSecundario}`}
                        >
                          {externa ? "Ver mi carta" : "Ver mi kárdex"}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Columna derecha: Formulario Subir evidencia */}
      <form
        onSubmit={enviar}
        className={`flex min-w-0 flex-col overflow-hidden rounded-2xl border border-[#1878B6]/25 bg-white shadow-sm lg:col-span-7 ${enviando ? "opacity-70" : ""}`}
      >
        <div className="flex items-center gap-2 bg-[#1878B6] px-4 py-2.5 text-white">
          <IconoSubir className="h-4 w-4 shrink-0" />
          <h3 className="text-sm font-bold">Subir evidencia</h3>
        </div>

        <div className="flex flex-1 flex-col justify-between gap-4 bg-slate-50/40 p-4 sm:p-5">
          <div className="space-y-4">
            <label className="block min-w-0">
              <span className="mb-1.5 block text-sm font-semibold text-slate-900">Periodo</span>
              <input
                type="text"
                value={periodo}
                onChange={(e) => setPeriodo(e.target.value)}
                placeholder="Ej. 2026-1"
                maxLength={20}
                disabled={enviando}
                className={claseInput}
              />
              <span className="mt-1 block text-sm text-slate-600">
                Indica el periodo escolar al que corresponde tu solicitud (formato AAAA-1 o AAAA-2).
              </span>
            </label>

            <div className="min-w-0">
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1.5">
                <label htmlFor="elegibilidad-evidencia" className="text-sm font-semibold text-slate-900">
                  {externa ? "Carta de participación" : "Kárdex"} (PDF, JPG o PNG, máx. 10 MB)
                </label>
                <span className="rounded-full bg-[#0F5C8C]/10 px-2.5 py-0.5 text-xs font-semibold text-[#0F5C8C]">
                  Obligatorio
                </span>
              </div>
              <input
                ref={inputArchivoRef}
                id="elegibilidad-evidencia"
                type="file"
                accept=".pdf,.jpg,.jpeg,.png"
                disabled={enviando}
                onChange={(e) => setArchivoSeleccionado(e.target.files?.[0] ?? null)}
                className="sr-only"
              />

              {archivoSeleccionado ? (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-300 bg-emerald-50/80 p-3.5">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white">
                      <IconoDocumento className="h-5 w-5" />
                    </span>
                    <div className="min-w-0">
                      <p className="break-all text-sm font-semibold text-slate-900">{archivoSeleccionado.name}</p>
                      <p className="text-sm text-emerald-800">
                        Archivo listo · {formatearTamano(archivoSeleccionado.size)}
                      </p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <label
                      htmlFor="elegibilidad-evidencia"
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
                  htmlFor="elegibilidad-evidencia"
                  onDragOver={(e) => {
                    e.preventDefault();
                    setArrastrando(true);
                  }}
                  onDragLeave={() => setArrastrando(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setArrastrando(false);
                    setArchivoSeleccionado(e.dataTransfer?.files?.[0] ?? null);
                  }}
                  className={`flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed px-4 py-7 text-center transition ${
                    arrastrando
                      ? "border-[#0F5C8C] bg-sky-100/80"
                      : "border-[#1878B6]/50 bg-sky-50/70 hover:border-[#1878B6] hover:bg-sky-50"
                  }`}
                >
                  <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[#1878B6] text-white shadow-sm">
                    <IconoSubir className="h-6 w-6" />
                  </span>
                  <span className="text-sm font-bold text-[#0F5C8C]">
                    {externa ? "Subir carta de participación" : "Subir kárdex"}
                  </span>
                  <span className="text-sm text-slate-600">
                    Haz clic aquí o arrastra tu archivo · PDF, JPG o PNG hasta 10 MB
                  </span>
                </label>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200/80 pt-3.5">
            <p className="text-sm text-slate-600">
              La CATT revisará tu documento y verás el dictamen en tu historial.
            </p>
            <button type="submit" disabled={enviando} className={`w-full sm:w-auto ${claseBotonPrimario}`}>
              {enviando ? "Enviando…" : "Subir evidencia"}
            </button>
          </div>
        </div>
      </form>
    </div>
  );

  if (plegada) {
    return (
      <details className="group min-w-0 rounded-2xl border border-slate-200 bg-white">
        <summary
          className={`flex min-h-14 cursor-pointer list-none items-center gap-3 rounded-2xl p-4 [&::-webkit-details-marker]:hidden ${claseFoco}`}
        >
          <span className={claseIconoSecundario}>
            <IconoAcademia className="h-5 w-5" />
          </span>
          <span className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
            <h2 id="elegibilidad-tt" tabIndex={-1} className={`${claseTituloSecundario} ${claseFoco}`}>
              Elegibilidad para Trabajo Terminal
            </h2>
            <Etiqueta variante={ESTADOS.elegible.variante}>
              {ESTADOS.elegible.etiqueta} · {ultima.periodo}
            </Etiqueta>
          </span>
          <span aria-hidden="true" className="text-slate-500 transition group-open:rotate-180">
            ▾
          </span>
        </summary>
        <div className="border-t border-slate-100 px-4 pb-5">{contenido}</div>
      </details>
    );
  }

  return (
    <div className="min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className={claseIconoSecundario}>
            <IconoAcademia className="h-5 w-5" />
          </span>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 id="elegibilidad-tt" tabIndex={-1} className={`${claseTituloSecundario} ${claseFoco}`}>
                Elegibilidad para Trabajo Terminal
              </h2>
              {estadoUltima && (
                <Etiqueta variante={estadoUltima.variante}>
                  {estadoUltima.etiqueta} · {ultima.periodo}
                </Etiqueta>
              )}
            </div>
            <p className="mt-0.5 text-sm text-slate-600">Sube tu evidencia y revisa el estado de tu solicitud</p>
          </div>
        </div>
      </div>

      {contenido}
    </div>
  );
}
