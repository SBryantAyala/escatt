import { useEffect, useState } from "react";
import { useAviso } from "../../components/ui/Avisos";
import DialogoConfirmacion from "../../components/ui/DialogoConfirmacion";
import { api } from "../../lib/api";
import {
  ETIQUETAS_ETAPA,
  hoyCatt,
  validarCorreccionEtapa,
} from "../../lib/calendario";
import {
  claseBotonPrimario,
  claseBotonSecundario,
  claseFoco,
} from "../Protocolo/estilos";

const claseCampo = `min-h-11 w-full min-w-0 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 outline-none transition placeholder:text-slate-500 hover:border-sky-400 focus:border-[#1878B6] ${claseFoco}`;

export default function EditorEtapa({
  periodo,
  actividad,
  actividadesActuales,
  onGuardado,
  onCancelar,
  onCambioSucio,
}) {
  const aviso = useAviso();
  const [inicio, setInicio] = useState(actividad.inicio ?? "");
  const [fin, setFin] = useState(actividad.fin ?? "");
  const [nota, setNota] = useState(actividad.nota ?? "");
  const [error, setError] = useState(null);
  const [payloadPendiente, setPayloadPendiente] = useState(null);
  const [guardando, setGuardando] = useState(false);

  const sucio =
    inicio.trim() !== (actividad.inicio ?? "") ||
    fin.trim() !== (actividad.fin ?? "") ||
    nota.trim() !== (actividad.nota ?? "");

  useEffect(() => {
    onCambioSucio?.(sucio);
  }, [sucio, onCambioSucio]);

  useEffect(() => () => onCambioSucio?.(false), [onCambioSucio]);

  function alEnviar(e) {
    e.preventDefault();
    setError(null);
    const resultado = validarCorreccionEtapa(
      actividadesActuales,
      actividad.etapa,
      { inicio, fin, nota },
      hoyCatt(),
    );
    if (!resultado.valido) {
      setError(resultado.error);
      return;
    }
    setPayloadPendiente(resultado.payload);
  }

  async function confirmarCorreccion() {
    if (!payloadPendiente) return;
    setGuardando(true);
    setError(null);
    try {
      const actualizado = await api(
        `/api/calendario/${encodeURIComponent(periodo)}/etapas/${encodeURIComponent(actividad.etapa)}`,
        {
          method: "PATCH",
          body: payloadPendiente,
        },
      );
      setPayloadPendiente(null);
      onCambioSucio?.(false);
      aviso.exito(`Fechas de ${ETIQUETAS_ETAPA[actividad.etapa] ?? actividad.etapa} actualizadas.`);
      onGuardado(actualizado);
    } catch (err) {
      setPayloadPendiente(null);
      setError(err?.message || "No se pudo guardar la corrección. Inténtalo de nuevo.");
    } finally {
      setGuardando(false);
    }
  }

  return (
    <>
      <form
        onSubmit={alEnviar}
        noValidate
        className="mt-4 space-y-3 border-t border-slate-200 pt-4"
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1.4fr]">
          <div>
            <label
              htmlFor={`corregir-${actividad.etapa}-inicio`}
              className="mb-1 block text-xs font-semibold text-slate-700"
            >
              Inicio
            </label>
            <input
              id={`corregir-${actividad.etapa}-inicio`}
              type="date"
              value={inicio}
              onChange={(e) => {
                setInicio(e.target.value);
                setError(null);
              }}
              aria-invalid={Boolean(error) || undefined}
              className={claseCampo}
            />
          </div>
          <div>
            <label
              htmlFor={`corregir-${actividad.etapa}-fin`}
              className="mb-1 block text-xs font-semibold text-slate-700"
            >
              Fin
            </label>
            <input
              id={`corregir-${actividad.etapa}-fin`}
              type="date"
              value={fin}
              onChange={(e) => {
                setFin(e.target.value);
                setError(null);
              }}
              aria-invalid={Boolean(error) || undefined}
              className={claseCampo}
            />
          </div>
          <div className="sm:col-span-2 lg:col-span-1">
            <label
              htmlFor={`corregir-${actividad.etapa}-nota`}
              className="mb-1 block text-xs font-semibold text-slate-700"
            >
              Nota (opcional)
            </label>
            <input
              id={`corregir-${actividad.etapa}-nota`}
              type="text"
              maxLength={240}
              value={nota}
              onChange={(e) => {
                setNota(e.target.value);
                setError(null);
              }}
              placeholder="Detalle breve para alumnos y docentes"
              className={claseCampo}
            />
          </div>
        </div>

        {error && (
          <p role="alert" className="text-sm font-medium text-rose-700">
            {error}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-2.5">
          <button type="submit" disabled={guardando} className={claseBotonPrimario}>
            Guardar corrección
          </button>
          <button
            type="button"
            onClick={onCancelar}
            disabled={guardando}
            className={`${claseBotonSecundario} min-h-11`}
          >
            Cancelar
          </button>
        </div>
      </form>

      <DialogoConfirmacion
        abierto={Boolean(payloadPendiente)}
        titulo="Confirmar corrección de fechas"
        descripcion="Esta corrección cambia las fechas que ya ven alumnos y docentes."
        etiquetaConfirmar="Guardar corrección"
        cargando={guardando}
        onConfirmar={confirmarCorreccion}
        onCancelar={() => {
          if (!guardando) setPayloadPendiente(null);
        }}
      />
    </>
  );
}
