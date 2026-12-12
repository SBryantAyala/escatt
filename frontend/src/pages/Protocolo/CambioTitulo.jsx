import { useCallback, useEffect, useRef, useState } from "react";
import DialogoConfirmacion from "../../components/ui/DialogoConfirmacion";
import Esqueleto from "../../components/ui/Esqueleto";
import Etiqueta from "../../components/ui/Etiqueta";
import { useAviso } from "../../components/ui/Avisos";
import { IconoAlerta, IconoDocumento, IconoEditar, IconoSubir } from "../../components/iconos";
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

const ESTADOS = {
  pendiente: { etiqueta: "En revisión", variante: "alerta" },
  aprobada: { etiqueta: "Aprobada", variante: "exito" },
  rechazada: { etiqueta: "Rechazada", variante: "peligro" },
};

// Estados en los que el título se puede cambiar (como en el backend).
const ESTADOS_CAMBIABLES = ["registrado", "en_evaluacion", "no_aprobado"];
const MAX_TITULO = 300;
const MAX_MOTIVO = 2000;

// Qué le pasa a la evaluación si la CATT aprueba el cambio, según el estado.
const AVISO_REINICIO = {
  registrado: "Tu protocolo todavía no se evalúa: solo cambiará el título.",
  en_evaluacion:
    "Si la CATT lo aprueba, la evaluación vuelve a empezar: los dictámenes que ya hayan entregado tus sinodales se archivan y cada uno evalúa de nuevo.",
  no_aprobado:
    "Si la CATT lo aprueba, tu protocolo vuelve a evaluación con los mismos sinodales, que lo evalúan de nuevo con el título nuevo. Cuenta como tu única corrección y reenvío. Si vuelve a salir no aprobado, quedarás dado de baja del Trabajo Terminal.",
};

function formatearTamano(bytes) {
  if (!bytes) return "";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function ZonaArchivo({
  id,
  etiqueta,
  tituloAccion,
  subtitulo,
  archivo,
  inputRef,
  obligatorio = false,
  deshabilitado = false,
  onSeleccionar,
  onQuitar,
}) {
  const [arrastrando, setArrastrando] = useState(false);

  return (
    <div className="min-w-0">
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1.5">
        <label htmlFor={id} className="text-sm font-semibold text-slate-900">
          {etiqueta}
        </label>
        <span
          className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
            obligatorio
              ? "bg-[#0F5C8C]/10 text-[#0F5C8C]"
              : "bg-slate-200/80 text-slate-600"
          }`}
        >
          {obligatorio ? "Obligatorio" : "Opcional"}
        </span>
      </div>
      <input
        ref={inputRef}
        id={id}
        type="file"
        accept=".pdf,.jpg,.jpeg,.png"
        disabled={deshabilitado}
        onChange={(e) => onSeleccionar(e.target.files?.[0] ?? null)}
        className="sr-only"
      />

      {archivo ? (
        <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-emerald-300 bg-emerald-50/80 p-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-600 text-white">
              <IconoDocumento className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <p className="break-all text-sm font-semibold text-slate-900">{archivo.name}</p>
              <p className="text-sm text-emerald-800">Listo para subir · {formatearTamano(archivo.size)}</p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <label
              htmlFor={id}
              className={`inline-flex min-h-9 cursor-pointer items-center rounded-full border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 ${claseFoco}`}
            >
              Cambiar
            </label>
            <button type="button" onClick={onQuitar} disabled={deshabilitado} className={claseBotonSecundario}>
              Quitar
            </button>
          </div>
        </div>
      ) : (
        <label
          htmlFor={id}
          onDragOver={(e) => {
            e.preventDefault();
            setArrastrando(true);
          }}
          onDragLeave={() => setArrastrando(false)}
          onDrop={(e) => {
            e.preventDefault();
            setArrastrando(false);
            onSeleccionar(e.dataTransfer?.files?.[0] ?? null);
          }}
          className={`flex cursor-pointer items-center gap-3 rounded-xl border-2 border-dashed px-3.5 py-3 text-left transition ${
            arrastrando
              ? "border-[#0F5C8C] bg-sky-100/80"
              : obligatorio
                ? "border-[#1878B6]/50 bg-sky-50/70 hover:border-[#1878B6] hover:bg-sky-50"
                : "border-slate-300 bg-white hover:border-[#1878B6] hover:bg-sky-50/50"
          }`}
        >
          <span
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full shadow-sm ${
              obligatorio ? "bg-[#1878B6] text-white" : "bg-sky-100 text-[#0F5C8C]"
            }`}
          >
            {obligatorio ? <IconoSubir className="h-5 w-5" /> : <IconoDocumento className="h-5 w-5" />}
          </span>
          <span className="min-w-0">
            <span className="block text-sm font-bold text-[#0F5C8C]">{tituloAccion}</span>
            <span className="block text-sm text-slate-600">{subtitulo}</span>
          </span>
        </label>
      )}
    </div>
  );
}

export default function CambioTitulo({ actor, alternativaReenvio = false, enPestana = false }) {
  const aviso = useAviso();
  const [protocolo, setProtocolo] = useState(null);
  const [solicitudes, setSolicitudes] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [errorCarga, setErrorCarga] = useState(null);
  const [titulo, setTitulo] = useState("");
  const [motivo, setMotivo] = useState("");
  const [archivoConstancia, setArchivoConstancia] = useState(null);
  const [archivoProtocolo, setArchivoProtocolo] = useState(null);
  const [confirmando, setConfirmando] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const constanciaRef = useRef(null);
  const protocoloRef = useRef(null);

  const cargar = useCallback(() => {
    setErrorCarga(null);
    Promise.all([api("/api/protocolos/mio"), api("/api/cambios-titulo/mias")])
      .then(([protocolos, mias]) => {
        // Igual que el backend: el más reciente del que es responsable y que
        // admite el cambio; si no hay, el más reciente (/mio ya viene así).
        const lista = Array.isArray(protocolos) ? protocolos : [];
        const propio = lista.find((p) => p.alumno.id === actor?.id && ESTADOS_CAMBIABLES.includes(p.estado));
        setProtocolo(propio ?? lista[0] ?? null);
        setSolicitudes(Array.isArray(mias) ? mias : []);
      })
      .catch((e) => setErrorCarga(e.message))
      .finally(() => setCargando(false));
  }, [actor?.id]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  if (cargando) return <Esqueleto className="h-40 w-full" />;
  if (errorCarga) {
    return (
      <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
        No se pudo cargar el cambio de título. {errorCarga}
      </p>
    );
  }
  if (!protocolo) return null;

  // /mias trae las solicitudes de todos los equipos en los que ha estado el
  // alumno; solo cuenta la de su protocolo actual.
  const pendiente = solicitudes.find((s) => s.estado === "pendiente" && s.protocolo.id === protocolo.id);
  const soyResponsable = protocolo.alumno.id === actor?.id;
  const puedeSolicitar = ESTADOS_CAMBIABLES.includes(protocolo.estado);
  // Solo el responsable, y solo si el estado lo admite: con el protocolo
  // aprobado el título ya no cambia (Art. 44), ni en baja (HU-23). A los demás
  // no se les muestra la sección.
  if (!soyResponsable || !puedeSolicitar) return null;

  function revisar(e) {
    e.preventDefault();
    const constancia = archivoConstancia ?? constanciaRef.current?.files?.[0];
    if (!titulo.trim()) return aviso.error("Escribe el nuevo título");
    if (!motivo.trim()) return aviso.error("Explica el motivo del cambio");
    if (!constancia) return aviso.error("Adjunta el formato de cambio de título firmado (PDF, JPG o PNG)");
    setConfirmando(true);
  }

  async function confirmarEnvio() {
    const constancia = archivoConstancia ?? constanciaRef.current?.files?.[0];
    const corregido = archivoProtocolo ?? protocoloRef.current?.files?.[0];
    if (!constancia) {
      setConfirmando(false);
      return aviso.error("Adjunta el formato de cambio de título firmado (PDF, JPG o PNG)");
    }

    const datos = new FormData();
    datos.append("titulo_propuesto", titulo.trim());
    datos.append("motivo", motivo.trim());
    datos.append("constancia", constancia);
    if (corregido) datos.append("protocolo", corregido);

    setEnviando(true);
    try {
      await api("/api/cambios-titulo", { method: "POST", body: datos });
      setConfirmando(false);
      aviso.exito("Solicitud enviada. La CATT la revisará.");
      setTitulo("");
      setMotivo("");
      setArchivoConstancia(null);
      setArchivoProtocolo(null);
      if (constanciaRef.current) constanciaRef.current.value = "";
      if (protocoloRef.current) protocoloRef.current.value = "";
      cargar();
    } catch (err) {
      setConfirmando(false);
      aviso.error(err.message);
      if (err.status === 409) cargar();
    } finally {
      setEnviando(false);
    }
  }

  function descargar(s, documento) {
    descargarArchivo(`/api/cambios-titulo/${s.id}/${documento}`, `${documento}-cambio-titulo-${s.id}`).catch((e) =>
      aviso.error(e.message),
    );
  }

  const esNoAprobado = protocolo.estado === "no_aprobado";

  const contenido = (
    <>
      {pendiente ? (
        <div className="mt-4 flex items-start gap-3 rounded-2xl border border-[#1878B6]/30 border-l-4 border-l-[#1878B6] bg-sky-50 p-4">
          <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#1878B6] text-white">
            <IconoDocumento className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <p className="text-base font-bold text-slate-900">Solicitud de cambio de título en revisión</p>
            <p className="mt-1 text-sm text-slate-700">
              Tu solicitud para cambiar el título a «{pendiente.titulo_propuesto}» está en revisión. No puedes enviar
              otra hasta que la CATT la resuelva.
            </p>
          </div>
        </div>
      ) : (
        <form
          onSubmit={revisar}
          noValidate
          className={`mt-3 space-y-4 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 ${enviando ? "opacity-70" : ""}`}
        >
          {/* Franja superior: Título actual (azul oscuro) + Aviso de consecuencia */}
          <div className="grid gap-3 lg:grid-cols-12 lg:items-stretch">
            <div className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-[#0F5C8C]/25 bg-white lg:col-span-5">
              <div className="flex items-center gap-2 bg-[#0F5C8C] px-3.5 py-2 text-white">
                <IconoDocumento className="h-4 w-4 shrink-0" />
                <span className="text-xs font-bold uppercase tracking-wide">Título actual</span>
              </div>
              <p className="flex-1 bg-[#0F5C8C]/[0.03] px-3.5 py-2.5 text-sm font-semibold text-[#0D223A]">
                {protocolo.titulo}
              </p>
            </div>

            <div
              className={`flex min-w-0 items-start gap-3 rounded-xl border border-l-4 px-3.5 py-3 lg:col-span-7 ${
                esNoAprobado
                  ? "border-red-200 border-l-red-600 bg-red-50"
                  : "border-sky-200 border-l-[#1878B6] bg-sky-50"
              }`}
            >
              <span
                className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-white ${
                  esNoAprobado ? "bg-red-600" : "bg-[#1878B6]"
                }`}
              >
                <IconoAlerta className="h-4 w-4" />
              </span>
              <p className={`text-sm font-medium leading-snug ${esNoAprobado ? "text-red-900" : "text-slate-800"}`}>
                {AVISO_REINICIO[protocolo.estado]}
              </p>
            </div>
          </div>

          {/* Cuerpo en 2 columnas equilibradas: Datos de solicitud | Documentos adjuntos */}
          <div className="grid gap-4 lg:grid-cols-12 lg:items-stretch">
            <div className="flex min-w-0 flex-col gap-3.5 rounded-2xl border border-slate-200 bg-slate-50/70 p-4 lg:col-span-7">
              <div className="flex items-center gap-2 text-[#0F5C8C]">
                <IconoEditar className="h-4 w-4 shrink-0" />
                <h3 className="text-sm font-bold uppercase tracking-wide">1. Nuevo título y motivo</h3>
              </div>

              <label className="block">
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-slate-800">Nuevo título</span>
                  <span className="text-xs text-slate-600">
                    {titulo.length}/{MAX_TITULO}
                  </span>
                </div>
                <input
                  type="text"
                  value={titulo}
                  onChange={(e) => setTitulo(e.target.value)}
                  placeholder="Escribe el título corregido de tu protocolo"
                  maxLength={MAX_TITULO}
                  disabled={enviando}
                  className={claseInput}
                />
              </label>

              <label className="flex flex-1 flex-col">
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-slate-800">Motivo del cambio</span>
                  <span className="text-xs text-slate-600">
                    {motivo.length}/{MAX_MOTIVO}
                  </span>
                </div>
                <textarea
                  value={motivo}
                  onChange={(e) => setMotivo(e.target.value)}
                  placeholder="Explica brevemente qué observación o ajuste motivó el cambio de título"
                  rows={3}
                  maxLength={MAX_MOTIVO}
                  disabled={enviando}
                  className={`flex-1 ${claseInput}`}
                />
              </label>
            </div>

            <div className="flex min-w-0 flex-col justify-between gap-3.5 rounded-2xl border border-slate-200 bg-slate-50/70 p-4 lg:col-span-5">
              <div className="space-y-3.5">
                <div className="flex items-center gap-2 text-[#0F5C8C]">
                  <IconoSubir className="h-4 w-4 shrink-0" />
                  <h3 className="text-sm font-bold uppercase tracking-wide">2. Documentos adjuntos</h3>
                </div>

                <ZonaArchivo
                  id={`cambio-titulo-constancia-${protocolo.id}`}
                  etiqueta="Formato de cambio de título firmado (PDF, JPG o PNG, máx. 10 MB)"
                  tituloAccion="Subir formato firmado"
                  subtitulo="Haz clic o arrastra · PDF, JPG o PNG"
                  archivo={archivoConstancia}
                  inputRef={constanciaRef}
                  obligatorio
                  deshabilitado={enviando}
                  onSeleccionar={setArchivoConstancia}
                  onQuitar={() => {
                    setArchivoConstancia(null);
                    if (constanciaRef.current) constanciaRef.current.value = "";
                  }}
                />

                <ZonaArchivo
                  id={`cambio-titulo-protocolo-${protocolo.id}`}
                  etiqueta="Protocolo corregido, opcional (PDF, JPG o PNG, máx. 10 MB)"
                  tituloAccion="Subir protocolo corregido"
                  subtitulo="Opcional · PDF, JPG o PNG"
                  archivo={archivoProtocolo}
                  inputRef={protocoloRef}
                  deshabilitado={enviando}
                  onSeleccionar={setArchivoProtocolo}
                  onQuitar={() => {
                    setArchivoProtocolo(null);
                    if (protocoloRef.current) protocoloRef.current.value = "";
                  }}
                />
              </div>
            </div>
          </div>

          {/* Barra inferior de acción */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
            <p className="text-sm text-slate-600">
              Al enviar, la CATT revisará tu solicitud junto con los documentos adjuntos.
            </p>
            <button type="submit" disabled={enviando} className={`w-full sm:w-auto ${claseBotonPrimario}`}>
              {enviando ? "Enviando…" : "Enviar solicitud"}
            </button>
          </div>

          <DialogoConfirmacion
            abierto={confirmando}
            titulo="¿Enviar solicitud de cambio de título?"
            descripcion={
              protocolo.estado === "no_aprobado"
                ? "Si la CATT aprueba este cambio, sustituye tu única oportunidad de corrección y reenvío normal: tu protocolo vuelve a evaluación con el nuevo título y, si vuelve a salir no aprobado, quedarás dado de baja del Trabajo Terminal."
                : AVISO_REINICIO[protocolo.estado]
            }
            etiquetaConfirmar="Enviar solicitud"
            cargando={enviando}
            onConfirmar={confirmarEnvio}
            onCancelar={() => !enviando && setConfirmando(false)}
          />
        </form>
      )}

      {solicitudes.length > 0 && (
        <div className="mt-6">
          <h3 className="text-base font-bold text-slate-800">Historial de cambios de título</h3>
          <ul className="mt-3 space-y-3">
            {solicitudes.map((s) => {
              const estado = ESTADOS[s.estado];
              return (
                <li key={s.id} className="rounded-2xl border border-slate-200 bg-white p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm text-slate-600 line-through">{s.titulo_anterior}</p>
                      <p className="font-semibold text-slate-900">{s.titulo_propuesto}</p>
                      <p className="mt-1 text-sm text-slate-600">
                        Enviada el {formatearFecha(s.creado_en)}
                        {s.resuelta_en && ` · Resuelta el ${formatearFecha(s.resuelta_en)}`}
                      </p>
                    </div>
                    <Etiqueta variante={estado.variante}>{estado.etiqueta}</Etiqueta>
                  </div>
                  <p className="mt-2 whitespace-pre-line text-sm text-slate-700">{s.motivo}</p>
                  {s.observaciones_resolucion && (
                    <p className="mt-2 rounded-xl bg-slate-50 p-3 text-sm text-slate-700">
                      <span className="font-semibold">Respuesta de la CATT: </span>
                      {s.observaciones_resolucion}
                    </p>
                  )}
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button type="button" onClick={() => descargar(s, "constancia")} className={claseBotonSecundario}>
                      Ver formato firmado
                    </button>
                    {s.tiene_protocolo && (
                      <button type="button" onClick={() => descargar(s, "protocolo")} className={claseBotonSecundario}>
                        Ver protocolo corregido
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </>
  );

  if (alternativaReenvio && enPestana) {
    return (
      <div className="min-w-0">
        <div className="flex items-center gap-3">
          <span className={claseIconoSecundario}>
            <IconoEditar className="h-5 w-5" />
          </span>
          <div>
            <h2 className={claseTituloSecundario}>¿Tus sinodales pidieron cambiar el título?</h2>
            <p className="mt-0.5 text-sm text-slate-600">
              Solicitar cambio de título sustituye tu única oportunidad de corrección y reenvío normal.
            </p>
          </div>
        </div>

        {contenido}
      </div>
    );
  }

  if (alternativaReenvio) {
    return (
      <details className="group min-w-0 rounded-2xl border border-slate-200 bg-white">
        <summary
          className={`flex min-h-14 cursor-pointer list-none items-center gap-3 rounded-2xl p-4 [&::-webkit-details-marker]:hidden ${claseFoco}`}
        >
          <span className={claseIconoSecundario}>
            <IconoEditar className="h-5 w-5" />
          </span>
          <span className="min-w-0 flex-1">
            <h2 className={claseTituloSecundario}>¿Tus sinodales pidieron cambiar el título?</h2>
            <span className="mt-0.5 block text-sm text-slate-600">
              Solicitar cambio de título sustituye tu única oportunidad de corrección y reenvío normal.
            </span>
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
      <div className="flex items-center gap-3">
        <span className={claseIconoSecundario}>
          <IconoEditar className="h-5 w-5" />
        </span>
        <div>
          <h2 className={claseTituloSecundario}>Cambio de título</h2>
          <p className="mt-0.5 text-sm text-slate-600">
            Si tus sinodales o directores observaron el título, solicita cambiarlo y presentarlo de nuevo
          </p>
        </div>
      </div>

      {contenido}
    </div>
  );
}
