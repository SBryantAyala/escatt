import { useRef, useState } from "react";
import { useAviso } from "../../components/ui/Avisos";
import { api } from "../../lib/api";
import { formatearDia } from "../../lib/calendario";
import { formatearFecha } from "../../lib/fechas";
import { MAX_PDF_BYTES } from "../../lib/trabajosTerminales";
import { claseArchivo, claseBotonPrimario, claseLabel } from "../Protocolo/estilos";
import ArchivosEntrega from "./ArchivosEntrega";
import HistorialEntregas from "./HistorialEntregas";

const ARCHIVOS = [
  {
    clave: "reporte",
    id: "entrega-reporte",
    etiqueta: "Reporte final firmado por los directores",
  },
  {
    clave: "acuse",
    id: "entrega-acuse",
    etiqueta: "Acuse firmado por el jurado y el profesor de seguimiento",
  },
];

// Revisión previa en el navegador; la API vuelve a validar todo.
function errorDeArchivo(archivo, etiqueta) {
  if (!archivo) return `Elige el archivo: ${etiqueta.toLowerCase()}.`;
  if (archivo.size === 0) return "El archivo está vacío.";
  if (archivo.size > MAX_PDF_BYTES) return "El archivo pesa más de 10 MB.";
  const esPdf = archivo.type === "application/pdf" || /\.pdf$/i.test(archivo.name);
  return esPdf ? null : "El archivo debe ser un PDF.";
}

// Entrega de la documentación del TT por el alumno (HU-M3-06). Un solo mensaje
// principal según el estado (el estado en sí ya sale en el encabezado de la
// ficha). La fecha límite la manda la API, tomada del Calendario.
export default function EntregaDocumentos({ tt, onCambio }) {
  const aviso = useAviso();
  const formRef = useRef(null);
  const [archivos, setArchivos] = useState({});
  const [errores, setErrores] = useState({});
  const [errorGeneral, setErrorGeneral] = useState(null);
  const [enviando, setEnviando] = useState(false);

  const entrega = tt.entrega;
  const rechazada = entrega?.estado === "rechazada";
  const limite = tt.fecha_limite_entrega;

  async function enviar(e) {
    e.preventDefault();
    const nuevos = {};
    for (const a of ARCHIVOS) {
      const msg = errorDeArchivo(archivos[a.clave], a.etiqueta);
      if (msg) nuevos[a.clave] = msg;
    }
    setErrores(nuevos);
    setErrorGeneral(null);
    if (Object.keys(nuevos).length) {
      document.getElementById(ARCHIVOS.find((a) => nuevos[a.clave]).id)?.focus();
      return;
    }
    const datos = new FormData();
    datos.append("reporte", archivos.reporte);
    datos.append("acuse", archivos.acuse);
    setEnviando(true);
    try {
      await api(`/api/trabajos-terminales/${tt.id}/entrega`, { method: "POST", body: datos });
      aviso.exito("Documentación enviada. La CATT la revisará.");
      setArchivos({});
      formRef.current?.reset();
      onCambio();
    } catch (err) {
      setErrorGeneral(err.message);
      setEnviando(false);
      return;
    }
    setEnviando(false);
  }

  const historial = tt.entregas_total > 1 && (
    <HistorialEntregas ttId={tt.id} total={tt.entregas_total} />
  );

  // TT que ya no está vigente por incumplimiento.
  if (tt.estado === "reprobado_incumplimiento") {
    return (
      <section aria-label="Entrega de documentación" className="space-y-3 border-t border-slate-100 p-6 sm:p-8">
        <h2 className="text-base font-bold text-slate-900">No se validó la documentación a tiempo</h2>
        <p className="text-sm text-slate-700">{tt.incumplimiento?.motivo}</p>
        <p className="text-sm text-slate-700">
          Si crees que fue por una causa ajena a tu equipo, consulta a la CATT: puede resolver el caso.
        </p>
        {historial}
      </section>
    );
  }

  if (tt.estado === "listo_para_presentar") {
    return (
      <section aria-label="Entrega de documentación" className="space-y-3 border-t border-slate-100 p-6 sm:p-8">
        <h2 className="text-base font-bold text-slate-900">Tu documentación fue validada</h2>
        <p className="text-sm text-slate-700">
          La CATT validó tu reporte y tu acuse el {entrega?.revisada_en ? formatearFecha(entrega.revisada_en) : ""}.
          Ya puedes presentar; la fecha de tu presentación se publicará más adelante.
        </p>
        {historial}
      </section>
    );
  }

  if (tt.estado === "documentacion_entregada" && entrega) {
    const vistos = entrega.vistos_buenos ?? [];
    return (
      <section aria-label="Entrega de documentación" className="space-y-4 border-t border-slate-100 p-6 sm:p-8">
        <h2 className="text-base font-bold text-slate-900">Tu documentación está en revisión</h2>
        <p className="text-sm text-slate-700">
          La enviaste el {formatearFecha(entrega.subida_en)}. No tienes que hacer nada: la CATT te avisará aquí si
          la valida o si necesita que corrijas algo.
        </p>
        {vistos.length > 0 && (
          <p className="text-sm text-slate-700">
            {vistos.map((v) => v.nombre).join(", ")} marcó que revisó y firmó el reporte.
          </p>
        )}
        <details className="text-sm text-slate-700">
          <summary className="cursor-pointer font-medium text-[#0F5C8C]">Ver los archivos enviados</summary>
          <div className="mt-3">
            <ArchivosEntrega ttId={tt.id} entrega={entrega} />
          </div>
        </details>
        {historial}
      </section>
    );
  }

  if (tt.estado !== "inscrito") return null;

  // Inscrito: entregar, o la entrega ya cerró.
  const cerrada = !tt.puede_entregar;
  return (
    <section aria-label="Entrega de documentación" className="space-y-4 border-t border-slate-100 p-6 sm:p-8">
      <h2 className="text-base font-bold text-slate-900">
        {cerrada ? "La entrega de documentación ya cerró" : "Entrega tu documentación"}
      </h2>

      {rechazada && (
        <div role="status" className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
          <p className="font-semibold">La CATT rechazó tu entrega {entrega.numero}.</p>
          <p className="mt-1">
            <span className="font-semibold">Motivo:</span> {entrega.rechazo_motivo}
          </p>
          <p className="mt-1">Corrige lo indicado y vuelve a subir los dos PDF: la nueva entrega reemplaza a la anterior.</p>
        </div>
      )}

      {cerrada ? (
        <p className="text-sm text-slate-700">
          {limite ? `La fecha límite fue el ${formatearDia(limite)}. ` : ""}Consulta a la CATT si tu equipo tiene una
          situación especial.
        </p>
      ) : (
        <>
          <p className="text-sm text-slate-700">
            {limite
              ? `Sube el reporte final y el acuse en PDF a más tardar el ${formatearDia(limite)}.`
              : "Sube el reporte final y el acuse en PDF. La CATT todavía no publica la fecha límite en el calendario."}
            {tt.plazo_extendido ? " La CATT extendió el plazo de tu equipo." : ""}
          </p>
          <form ref={formRef} onSubmit={enviar} noValidate className="space-y-4">
            {ARCHIVOS.map((a) => (
              <div key={a.clave} className="min-w-0">
                <label htmlFor={a.id} className={claseLabel}>
                  {a.etiqueta}
                </label>
                <input
                  id={a.id}
                  type="file"
                  accept="application/pdf,.pdf"
                  disabled={enviando}
                  onChange={(e) => {
                    setArchivos((p) => ({ ...p, [a.clave]: e.target.files?.[0] ?? null }));
                    setErrores((p) => ({ ...p, [a.clave]: null }));
                    setErrorGeneral(null);
                  }}
                  aria-invalid={errores[a.clave] ? "true" : undefined}
                  aria-describedby={errores[a.clave] ? `${a.id}-error` : undefined}
                  className={`${claseArchivo} w-full text-sm text-slate-700`}
                />
                {errores[a.clave] && (
                  <p id={`${a.id}-error`} role="alert" className="mt-1.5 text-sm font-medium text-red-700">
                    {errores[a.clave]}
                  </p>
                )}
              </div>
            ))}
            <p className="text-sm text-slate-700">Solo PDF, de hasta 10 MB cada uno.</p>
            {errorGeneral && (
              <p role="alert" className="text-sm font-medium text-red-700">
                {errorGeneral}
              </p>
            )}
            <button type="submit" disabled={enviando} className={claseBotonPrimario}>
              {enviando ? "Enviando…" : "Enviar documentación"}
            </button>
          </form>
        </>
      )}
      {historial}
    </section>
  );
}
