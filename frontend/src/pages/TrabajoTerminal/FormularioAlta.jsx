import { useMemo, useState } from "react";
import { useAviso } from "../../components/ui/Avisos";
import { api } from "../../lib/api";
import { resumenIntegrantes } from "../../lib/integrantes";
import { ETAPAS_TT } from "../../lib/trabajosTerminales";
import { claseBotonPrimario, claseBotonSecundario, claseInput, claseLabel } from "../Protocolo/estilos";

// Alta del TT inscrito (HU-M3-01): solo catt_ejecutivo y catt_auxiliar. Ofrece
// los protocolos aprobados que todavía no tienen TT; la API vuelve a validar
// todo (protocolo aprobado, equipo sin TT activo, etapa repetida).
export default function FormularioAlta({ protocolos, onCreado, onCancelar }) {
  const aviso = useAviso();
  const [protocoloId, setProtocoloId] = useState("");
  const [etapa, setEtapa] = useState("TT-I");
  const [periodo, setPeriodo] = useState("");
  const [errorProtocolo, setErrorProtocolo] = useState(null);
  const [enviando, setEnviando] = useState(false);

  const elegido = useMemo(() => protocolos.find((p) => String(p.id) === protocoloId), [protocolos, protocoloId]);

  function elegirProtocolo(valor) {
    setProtocoloId(valor);
    setErrorProtocolo(null);
    // El periodo sugerido es el del protocolo; la CATT lo puede cambiar (el
    // TT-I suele inscribirse el semestre siguiente a la aprobación).
    const protocolo = protocolos.find((p) => String(p.id) === valor);
    setPeriodo(protocolo?.periodo ?? "");
  }

  async function enviar(e) {
    e.preventDefault();
    if (!elegido) {
      setErrorProtocolo("Elige el protocolo aprobado que se va a inscribir.");
      return;
    }
    setEnviando(true);
    try {
      const cuerpo = { protocolo_id: elegido.id, etapa };
      if (periodo.trim()) cuerpo.periodo = periodo.trim();
      await api("/api/trabajos-terminales", { method: "POST", body: cuerpo });
      aviso.exito("TT dado de alta.");
      onCreado();
    } catch (err) {
      aviso.error(err.message);
      setEnviando(false);
    }
  }

  return (
    <form
      onSubmit={enviar}
      noValidate
      aria-label="Dar de alta un TT"
      className={`rounded-3xl border border-slate-200 bg-white p-6 ${enviando ? "opacity-70" : ""}`}
    >
      <h2 className="text-base font-bold text-slate-800">Dar de alta un TT</h2>
      {protocolos.length === 0 ? (
        <p className="mt-3 text-sm text-slate-600">No hay protocolos aprobados sin TT inscrito.</p>
      ) : (
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div className="min-w-0 sm:col-span-2">
            <label htmlFor="alta-tt-protocolo" className={claseLabel}>
              Protocolo aprobado <span className="font-normal text-slate-600">(obligatorio)</span>
            </label>
            <select
              id="alta-tt-protocolo"
              value={protocoloId}
              onChange={(e) => elegirProtocolo(e.target.value)}
              aria-invalid={errorProtocolo ? "true" : undefined}
              aria-describedby={errorProtocolo ? "alta-tt-protocolo-error" : undefined}
              disabled={enviando}
              className={claseInput}
            >
              <option value="">Selecciona…</option>
              {protocolos.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.titulo} — {resumenIntegrantes(p, ["boleta"])}
                </option>
              ))}
            </select>
            {errorProtocolo && (
              <p id="alta-tt-protocolo-error" role="alert" className="mt-1.5 text-sm font-medium text-rose-700">
                {errorProtocolo}
              </p>
            )}
          </div>
          <div className="min-w-0">
            <label htmlFor="alta-tt-etapa" className={claseLabel}>
              Etapa
            </label>
            <select id="alta-tt-etapa" value={etapa} onChange={(e) => setEtapa(e.target.value)} disabled={enviando} className={claseInput}>
              {ETAPAS_TT.map((et) => (
                <option key={et.valor} value={et.valor}>
                  {et.etiqueta}
                </option>
              ))}
            </select>
          </div>
          <div className="min-w-0">
            <label htmlFor="alta-tt-periodo" className={claseLabel}>
              Periodo
            </label>
            <input
              id="alta-tt-periodo"
              value={periodo}
              onChange={(e) => setPeriodo(e.target.value)}
              placeholder="2026-2"
              aria-describedby="alta-tt-periodo-ayuda"
              disabled={enviando}
              className={claseInput}
            />
            <p id="alta-tt-periodo-ayuda" className="mt-1.5 text-xs text-slate-600">
              Por defecto el del protocolo. Se guarda tal como lo escribas (p. ej. 2026-2).
            </p>
          </div>
        </div>
      )}
      <div className="mt-5 flex flex-wrap gap-3">
        {protocolos.length > 0 && (
          <button type="submit" disabled={enviando} className={claseBotonPrimario}>
            {enviando ? "Dando de alta…" : "Dar de alta"}
          </button>
        )}
        <button type="button" onClick={onCancelar} disabled={enviando} className={claseBotonSecundario}>
          {protocolos.length > 0 ? "Cancelar" : "Cerrar"}
        </button>
      </div>
    </form>
  );
}
