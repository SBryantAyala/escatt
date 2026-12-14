import { useState } from "react";
import DialogoConfirmacion from "../../components/ui/DialogoConfirmacion";
import { useAviso } from "../../components/ui/Avisos";
import { api } from "../../lib/api";
import { formatearDia } from "../../lib/calendario";
import { formatearFecha } from "../../lib/fechas";
import { claseBotonPrimario, claseBotonSecundario } from "../Protocolo/estilos";
import ArchivosEntrega from "./ArchivosEntrega";
import DialogoMotivo from "./DialogoMotivo";
import HistorialEntregas from "./HistorialEntregas";

// Documentación entregada por un equipo (HU-M3-07). Todo el personal de la CATT
// la ve y descarga los PDF; aprobar o rechazar es solo del Secretario Ejecutivo.
// Mientras la entrega está pendiente es la única acción principal de la pantalla.
export default function RevisionDocumentacion({ tt, puedeValidar, onCerrar, onCambio }) {
  const aviso = useAviso();
  const [confirmando, setConfirmando] = useState(false);
  const [rechazando, setRechazando] = useState(false);
  const [aprobando, setAprobando] = useState(false);
  const entrega = tt.entrega;
  const pendiente = tt.estado === "documentacion_entregada" && entrega?.estado === "pendiente";
  const vistos = entrega?.vistos_buenos ?? [];

  async function aprobar() {
    setAprobando(true);
    try {
      await api(`/api/trabajos-terminales/${tt.id}/entregas/${entrega.id}/aprobar`, { method: "POST" });
      aviso.exito("Documentación aprobada. El TT quedó listo para presentar.");
      setConfirmando(false);
      onCambio();
    } catch (e) {
      setConfirmando(false);
      aviso.error(e.message);
      onCambio();
    } finally {
      setAprobando(false);
    }
  }

  return (
    <section
      aria-label={`Documentación de ${tt.titulo}`}
      className="space-y-4 rounded-3xl border border-slate-200 bg-white p-6 sm:p-8"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-bold text-slate-900">Documentación de «{tt.titulo}»</h2>
          <p className="mt-1 text-sm text-slate-700">
            {tt.etapa} · periodo {tt.periodo}
            {tt.fecha_limite_entrega ? ` · fecha límite ${formatearDia(tt.fecha_limite_entrega)}` : ""}
          </p>
        </div>
        <button type="button" onClick={onCerrar} className={claseBotonSecundario}>
          Cerrar
        </button>
      </div>

      {entrega ? (
        <>
          <p className="text-sm text-slate-700">
            Entrega {entrega.numero}, enviada el {formatearFecha(entrega.subida_en)}.
          </p>
          <ArchivosEntrega ttId={tt.id} entrega={entrega} />
          {vistos.length > 0 ? (
            <p className="text-sm text-slate-700">
              {vistos.map((v) => `${v.nombre} (${formatearFecha(v.en)})`).join(", ")}: marcó que revisó y firmó el
              reporte.
            </p>
          ) : (
            <p className="text-sm text-slate-700">El director todavía no marca que revisó el reporte. No es requisito para validar.</p>
          )}
          {pendiente &&
            (puedeValidar ? (
              <div className="flex flex-wrap items-center gap-3">
                <button type="button" onClick={() => setConfirmando(true)} className={claseBotonPrimario}>
                  Aprobar documentación
                </button>
                <button
                  type="button"
                  onClick={() => setRechazando(true)}
                  className={`${claseBotonSecundario} border-red-200 text-red-700 hover:bg-red-50`}
                >
                  Rechazar
                </button>
              </div>
            ) : (
              <p className="text-sm text-slate-700">Solo el Secretario Ejecutivo aprueba o rechaza la documentación.</p>
            ))}
          {tt.entregas_total > 1 && <HistorialEntregas ttId={tt.id} total={tt.entregas_total} />}
        </>
      ) : (
        <p className="text-sm text-slate-700">Este equipo todavía no entrega su documentación.</p>
      )}

      <DialogoConfirmacion
        abierto={confirmando}
        titulo="¿Aprobar la documentación?"
        descripcion="El TT pasa a «Listo para presentar» y el equipo lo verá de inmediato."
        etiquetaCerrar="Volver"
        etiquetaConfirmar="Aprobar"
        cargando={aprobando}
        onConfirmar={aprobar}
        onCancelar={() => setConfirmando(false)}
      />
      <DialogoMotivo
        abierto={rechazando}
        clave={`rechazo-${tt.id}`}
        titulo="¿Rechazar la documentación?"
        descripcion="El TT regresa a «Inscrito» mientras el plazo siga vigente. El equipo verá tu motivo y podrá subir una entrega nueva."
        etiquetaMotivo="Motivo del rechazo y qué debe corregir"
        etiquetaConfirmar="Rechazar"
        colorConfirmar="bg-red-700 hover:bg-red-800 shadow-md shadow-red-700/20"
        ruta={entrega ? `/api/trabajos-terminales/${tt.id}/entregas/${entrega.id}/rechazar` : ""}
        mensajeExito="Documentación rechazada."
        onCerrar={() => setRechazando(false)}
        onHecha={() => {
          setRechazando(false);
          onCambio();
        }}
      />
    </section>
  );
}
