import { useCallback, useEffect, useState } from "react";
import Etiqueta from "../../components/ui/Etiqueta";
import { useAviso } from "../../components/ui/Avisos";
import { api } from "../../lib/api";
import { formatearDia, hoyCatt } from "../../lib/calendario";
import { ESTADOS_TT_ACTIVOS, ETIQUETA_PAPEL, MAX_OBSERVACIONES } from "../../lib/trabajosTerminales";
import { claseBotonPrimario, claseBotonSecundario, claseInput, claseLabel } from "../Protocolo/estilos";

// Historial de reuniones de avance de un TT (HU-M3-04), plegado: se carga al
// abrirlo. El director y los sinodales (`puedeRegistrar`) agregan reuniones y
// corrigen las suyas mientras el TT sigue en curso; los demás solo leen. Los
// avances no bloquean nada.
export default function AvancesTT({ tt, puedeRegistrar = false, etiqueta = "Avances" }) {
  const aviso = useAviso();
  const [abierto, setAbierto] = useState(false);
  const [lista, setLista] = useState(null);
  const [errorCarga, setErrorCarga] = useState(null);
  // null = sin formulario; "nuevo" o el id de la reunión que se corrige.
  const [editando, setEditando] = useState(null);
  const [fecha, setFecha] = useState(hoyCatt());
  const [observaciones, setObservaciones] = useState("");
  const [error, setError] = useState(null);
  const [enviando, setEnviando] = useState(false);

  const enCurso = ESTADOS_TT_ACTIVOS.includes(tt.estado);
  const cargar = useCallback(() => {
    setErrorCarga(null);
    api(`/api/trabajos-terminales/${tt.id}/avances`)
      .then((d) => setLista(Array.isArray(d) ? d : []))
      .catch((e) => setErrorCarga(e.message));
  }, [tt.id]);

  useEffect(() => {
    if (abierto && lista === null) cargar();
  }, [abierto, lista, cargar]);

  function abrirFormulario(avance) {
    setEditando(avance ? avance.id : "nuevo");
    setFecha(avance ? avance.fecha : hoyCatt());
    setObservaciones(avance ? avance.observaciones : "");
    setError(null);
  }

  async function guardar(e) {
    e.preventDefault();
    if (!observaciones.trim()) {
      setError("Escribe las observaciones de la reunión.");
      return;
    }
    setEnviando(true);
    setError(null);
    try {
      const nuevo = editando === "nuevo";
      await api(`/api/trabajos-terminales/${tt.id}/avances${nuevo ? "" : `/${editando}`}`, {
        method: nuevo ? "POST" : "PUT",
        body: { fecha, observaciones: observaciones.trim() },
      });
      aviso.exito(nuevo ? "Reunión registrada." : "Reunión actualizada.");
      setEditando(null);
      cargar();
    } catch (err) {
      setError(err.message);
    } finally {
      setEnviando(false);
    }
  }

  const total = lista ? lista.length : (tt.avances_total ?? null);
  const idForm = `avance-${tt.id}`;
  return (
    <details onToggle={(e) => setAbierto(e.currentTarget.open)} className="text-sm text-slate-700">
      <summary className="cursor-pointer font-medium text-[#0F5C8C]">
        {etiqueta}
        {total !== null ? ` (${total})` : ""}
      </summary>
      <div className="mt-3 space-y-3">
        {errorCarga && (
          <p role="alert" className="text-red-700">
            No se pudo cargar el historial. {errorCarga}
          </p>
        )}
        {!lista && !errorCarga && <p>Cargando…</p>}
        {lista?.length === 0 && <p>Todavía no hay reuniones registradas.</p>}
        {lista?.length > 0 && (
          <ul className="space-y-3">
            {lista.map((a) => (
              <li key={a.id} className="rounded-2xl border border-slate-200 p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-slate-900">{formatearDia(a.fecha)}</span>
                  <span>{a.docente.nombre}</span>
                  {a.docente.rol && <Etiqueta variante="neutro">{ETIQUETA_PAPEL[a.docente.rol]}</Etiqueta>}
                  {a.editado_en && <span className="text-slate-600">· editada</span>}
                </div>
                <p className="mt-2 whitespace-pre-wrap">{a.observaciones}</p>
                {puedeRegistrar && enCurso && a.editable && editando !== a.id && (
                  <button
                    type="button"
                    onClick={() => abrirFormulario(a)}
                    aria-label={`Editar la reunión del ${formatearDia(a.fecha)}`}
                    className={`${claseBotonSecundario} mt-3`}
                  >
                    Editar
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}

        {puedeRegistrar && enCurso && editando === null && (
          <button type="button" onClick={() => abrirFormulario(null)} className={claseBotonSecundario}>
            Registrar reunión
          </button>
        )}
        {puedeRegistrar && editando !== null && (
          <form
            onSubmit={guardar}
            aria-label={editando === "nuevo" ? "Registrar reunión de avance" : "Editar reunión de avance"}
            className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50 p-4"
          >
            <div className="max-w-xs">
              <label htmlFor={`${idForm}-fecha`} className={claseLabel}>Fecha de la reunión</label>
              <input
                id={`${idForm}-fecha`}
                type="date"
                value={fecha}
                max={hoyCatt()}
                onChange={(e) => setFecha(e.target.value)}
                required
                disabled={enviando}
                className={claseInput}
              />
            </div>
            <div>
              <label htmlFor={`${idForm}-obs`} className={claseLabel}>Observaciones</label>
              <textarea
                id={`${idForm}-obs`}
                value={observaciones}
                onChange={(e) => setObservaciones(e.target.value)}
                rows={4}
                maxLength={MAX_OBSERVACIONES}
                disabled={enviando}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-[#1878B6] focus:ring-4 focus:ring-[#4FB3E8]/30"
              />
            </div>
            {error && (
              <p role="alert" className="font-medium text-red-700">
                {error}
              </p>
            )}
            <div className="flex flex-wrap gap-3">
              <button type="submit" disabled={enviando} className={claseBotonPrimario}>
                {enviando ? "Guardando…" : "Guardar reunión"}
              </button>
              <button type="button" onClick={() => setEditando(null)} disabled={enviando} className={claseBotonSecundario}>
                Cancelar
              </button>
            </div>
          </form>
        )}
      </div>
    </details>
  );
}
