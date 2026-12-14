import { useEffect, useState } from "react";
import DialogoConfirmacion from "../../components/ui/DialogoConfirmacion";
import { useAviso } from "../../components/ui/Avisos";
import { api } from "../../lib/api";
import { MAX_MOTIVO } from "../../lib/trabajosTerminales";
import { claseLabel } from "../Protocolo/estilos";

// Diálogo que pide un motivo obligatorio (máx. 500 caracteres) y lo manda por
// POST a `ruta`: rechazo de la documentación y resolución de un incumplimiento.
// El error de la API sale junto al motivo y el diálogo sigue abierto.
export default function DialogoMotivo({
  abierto,
  clave,
  titulo,
  descripcion,
  etiquetaMotivo,
  etiquetaConfirmar,
  colorConfirmar,
  ruta,
  mensajeExito,
  onCerrar,
  onHecha,
}) {
  const aviso = useAviso();
  const [motivo, setMotivo] = useState("");
  const [error, setError] = useState(null);
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    if (abierto) {
      setMotivo("");
      setError(null);
      setEnviando(false);
    }
  }, [abierto, clave]);

  async function confirmar() {
    const texto = motivo.trim();
    if (!texto) {
      setError("Escribe el motivo.");
      return;
    }
    setEnviando(true);
    setError(null);
    try {
      await api(ruta, { method: "POST", body: { motivo: texto } });
      aviso.exito(mensajeExito);
      onHecha();
    } catch (err) {
      setError(err.message);
      setEnviando(false);
    }
  }

  const id = `motivo-${clave}`;
  return (
    <DialogoConfirmacion
      abierto={abierto}
      titulo={titulo}
      descripcion={descripcion}
      detalle={
        <div className="mt-4">
          <label htmlFor={id} className={claseLabel}>
            {etiquetaMotivo} <span className="font-normal text-slate-700">(obligatorio)</span>
          </label>
          <textarea
            id={id}
            value={motivo}
            onChange={(e) => {
              setMotivo(e.target.value);
              setError(null);
            }}
            rows={4}
            maxLength={MAX_MOTIVO}
            disabled={enviando}
            aria-invalid={error ? "true" : undefined}
            aria-describedby={error ? `${id}-error` : undefined}
            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-[#1878B6] focus:ring-4 focus:ring-[#4FB3E8]/30"
          />
          {error && (
            <p id={`${id}-error`} role="alert" className="mt-1.5 text-sm font-medium text-red-700">
              {error}
            </p>
          )}
        </div>
      }
      etiquetaCerrar="Volver"
      etiquetaConfirmar={etiquetaConfirmar}
      colorConfirmar={colorConfirmar}
      cargando={enviando}
      onConfirmar={confirmar}
      onCancelar={onCerrar}
    />
  );
}
