import { useEffect, useState } from "react";
import DialogoConfirmacion from "../../components/ui/DialogoConfirmacion";
import { useAviso } from "../../components/ui/Avisos";
import { api } from "../../lib/api";
import { claseLabel } from "../Protocolo/estilos";

const MAX_MOTIVO = 500;

// Baja de un TT (HU-M3-12): pide el motivo, que es obligatorio, y confirma. La
// baja no borra nada: el TT queda en el listado con estado «Baja» y el equipo
// puede inscribir esa etapa de nuevo. El error de la API se muestra junto al
// motivo y el diálogo sigue abierto.
export default function DialogoBaja({ tt, onCerrar, onHecha }) {
  const aviso = useAviso();
  const [motivo, setMotivo] = useState("");
  const [error, setError] = useState(null);
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    if (tt) {
      setMotivo("");
      setError(null);
      setEnviando(false);
    }
  }, [tt]);

  async function confirmar() {
    const texto = motivo.trim();
    if (!texto) {
      setError("Escribe el motivo de la baja.");
      return;
    }
    setEnviando(true);
    setError(null);
    try {
      await api(`/api/trabajos-terminales/${tt.id}/baja`, { method: "POST", body: { motivo: texto } });
      aviso.exito("TT dado de baja.");
      onHecha();
    } catch (err) {
      setError(err.message);
      setEnviando(false);
    }
  }

  return (
    <DialogoConfirmacion
      abierto={Boolean(tt)}
      titulo="¿Dar de baja este TT?"
      descripcion={
        tt
          ? `«${tt.titulo}» (${tt.etapa}, periodo ${tt.periodo}) queda en baja con su motivo. El equipo podrá inscribir esa etapa de nuevo.`
          : ""
      }
      detalle={
        <div className="mt-4">
          <label htmlFor="baja-tt-motivo" className={claseLabel}>
            Motivo de la baja <span className="font-normal text-slate-700">(obligatorio)</span>
          </label>
          <textarea
            id="baja-tt-motivo"
            value={motivo}
            onChange={(e) => {
              setMotivo(e.target.value);
              setError(null);
            }}
            rows={3}
            maxLength={MAX_MOTIVO}
            disabled={enviando}
            aria-invalid={error ? "true" : undefined}
            aria-describedby={error ? "baja-tt-error" : undefined}
            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-[#1878B6] focus:ring-4 focus:ring-[#4FB3E8]/30"
          />
          {error && (
            <p id="baja-tt-error" role="alert" className="mt-1.5 text-sm font-medium text-red-700">
              {error}
            </p>
          )}
        </div>
      }
      etiquetaCerrar="Volver"
      etiquetaConfirmar="Dar de baja"
      colorConfirmar="bg-red-700 hover:bg-red-800 shadow-md shadow-red-700/20"
      cargando={enviando}
      onConfirmar={confirmar}
      onCancelar={onCerrar}
    />
  );
}
