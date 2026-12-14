import { useEffect, useMemo, useState } from "react";
import Etiqueta from "../../components/ui/Etiqueta";
import { useAviso } from "../../components/ui/Avisos";
import { api } from "../../lib/api";
import { MAX_MOTIVO } from "../../lib/trabajosTerminales";
import { claseBotonPrimario, claseBotonSecundario, claseInput, claseLabel } from "../Protocolo/estilos";

const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

// Aviso único con el resultado: cuántos TT quedaron asignados y, si alguno
// falló, cuál y por qué.
function resumen(resultado, titulos) {
  const { asignados, fallidos, solicitados } = resultado;
  if (fallidos.length === 0) {
    return { exito: true, texto: `${plural(asignados.length, "TT con el seguimiento asignado", "TT con el seguimiento asignado")}.` };
  }
  const detalle = fallidos.map((f) => `«${titulos.get(f.tt_id) ?? `TT ${f.tt_id}`}» (${f.error})`).join("; ");
  const inicio = asignados.length ? `Se asignaron ${asignados.length} de ${solicitados}.` : "No se asignó ningún TT.";
  return { exito: false, texto: `${inicio} No se pudo con: ${detalle}.` };
}

// Grupo y profesor de seguimiento (HU-M3-03) de uno o varios TT en curso. Con
// uno solo se manda la asignación individual; con varios, el lote. Cambiar una
// asignación ya hecha pide el motivo.
export default function AsignarSeguimiento({ tts, onCerrar, onHecho }) {
  const aviso = useAviso();
  const unico = tts.length === 1 ? tts[0] : null;
  const [docentes, setDocentes] = useState(null);
  const [errorCarga, setErrorCarga] = useState(null);
  const [grupo, setGrupo] = useState(unico?.seguimiento?.grupo ?? "");
  const [profesor, setProfesor] = useState(unico?.seguimiento?.profesor ? String(unico.seguimiento.profesor.id) : "");
  const [motivo, setMotivo] = useState("");
  const [error, setError] = useState(null);
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    api("/api/trabajos-terminales/seguimiento/docentes")
      .then((d) => setDocentes(Array.isArray(d) ? d : []))
      .catch((e) => setErrorCarga(e.message));
  }, []);

  const titulos = useMemo(() => new Map(tts.map((t) => [t.id, t.titulo])), [tts]);
  const reasigna = tts.some((t) => t.seguimiento?.grupo);

  async function enviar(e) {
    e.preventDefault();
    const grupoLimpio = grupo.trim().toUpperCase();
    if (!/^[A-Z0-9]{2,10}$/.test(grupoLimpio)) {
      setError("Escribe el grupo con 2 a 10 letras o números, por ejemplo 5CM1.");
      return;
    }
    if (!profesor) {
      setError("Elige al profesor de seguimiento.");
      return;
    }
    if (reasigna && !motivo.trim()) {
      setError("Escribe el motivo de la reasignación.");
      return;
    }
    setEnviando(true);
    setError(null);
    const cuerpo = { grupo: grupoLimpio, profesor_id: Number(profesor) };
    if (motivo.trim()) cuerpo.motivo = motivo.trim();
    try {
      if (unico) {
        await api(`/api/trabajos-terminales/${unico.id}/seguimiento`, { method: "PUT", body: cuerpo });
        aviso.exito("Seguimiento asignado.");
      } else {
        const resultado = await api("/api/trabajos-terminales/seguimiento/lote", {
          method: "POST",
          body: { ...cuerpo, tt_ids: tts.map((t) => t.id) },
        });
        const { exito, texto } = resumen(resultado, titulos);
        if (exito) aviso.exito(texto);
        else aviso.error(texto, { duracion: 12000 });
      }
      onHecho();
    } catch (err) {
      setError(err.message);
      setEnviando(false);
    }
  }

  return (
    <form
      onSubmit={enviar}
      aria-label="Asignar grupo y profesor de seguimiento"
      className="space-y-4 rounded-3xl border border-slate-200 bg-white p-6"
    >
      <div>
        <h2 className="text-lg font-bold text-slate-900">Grupo y profesor de seguimiento</h2>
        <p className="mt-1 text-sm text-slate-700">
          {unico ? `«${unico.titulo}» (${unico.etapa})` : `${plural(tts.length, "TT elegido", "TT elegidos")} con el mismo grupo y profesor.`}
        </p>
        {!unico && (
          <div className="mt-2 flex flex-wrap gap-2">
            {tts.slice(0, 6).map((t) => (
              <Etiqueta key={t.id} variante="neutro">{t.titulo.length > 38 ? `${t.titulo.slice(0, 38)}…` : t.titulo}</Etiqueta>
            ))}
            {tts.length > 6 && <Etiqueta variante="neutro">+{tts.length - 6}</Etiqueta>}
          </div>
        )}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="min-w-0">
          <label htmlFor="seg-grupo" className={claseLabel}>Grupo</label>
          <input
            id="seg-grupo"
            value={grupo}
            onChange={(e) => setGrupo(e.target.value)}
            maxLength={10}
            placeholder="5CM1"
            autoComplete="off"
            disabled={enviando}
            className={`${claseInput} uppercase`}
          />
        </div>
        <div className="min-w-0">
          <label htmlFor="seg-profesor" className={claseLabel}>Profesor de seguimiento</label>
          <select
            id="seg-profesor"
            value={profesor}
            onChange={(e) => setProfesor(e.target.value)}
            disabled={enviando || !docentes}
            className={claseInput}
          >
            <option value="">{docentes ? "Elige un docente" : "Cargando docentes…"}</option>
            {docentes?.map((d) => (
              <option key={d.id} value={d.id}>
                {d.nombre}
              </option>
            ))}
          </select>
        </div>
      </div>
      <p className="text-sm text-slate-700">Puede ser el director del equipo u otro docente.</p>

      {reasigna && (
        <div>
          <label htmlFor="seg-motivo" className={claseLabel}>
            Motivo de la reasignación <span className="font-normal text-slate-700">(obligatorio)</span>
          </label>
          <textarea
            id="seg-motivo"
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            rows={3}
            maxLength={MAX_MOTIVO}
            disabled={enviando}
            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-[#1878B6] focus:ring-4 focus:ring-[#4FB3E8]/30"
          />
          {!unico && <p className="mt-1 text-sm text-slate-700">Se pide porque algún TT elegido ya tiene seguimiento asignado.</p>}
        </div>
      )}

      {(error || errorCarga) && (
        <p role="alert" className="text-sm font-medium text-red-700">
          {error ?? `No se pudieron cargar los docentes. ${errorCarga}`}
        </p>
      )}
      <div className="flex flex-wrap gap-3">
        <button type="submit" disabled={enviando || !docentes} className={claseBotonPrimario}>
          {enviando ? "Asignando…" : "Asignar"}
        </button>
        <button type="button" onClick={onCerrar} disabled={enviando} className={claseBotonSecundario}>
          Cancelar
        </button>
      </div>
    </form>
  );
}
