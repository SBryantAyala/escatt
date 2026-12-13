import { useMemo, useState } from "react";
import { useAviso } from "../../components/ui/Avisos";
import { api } from "../../lib/api";
import { nombreDirector } from "../../lib/directores";
import { nombresIntegrantes } from "../../lib/integrantes";
import { ETAPAS_TT, MAX_LOTE, periodosParaLote } from "../../lib/trabajosTerminales";
import { claseBotonPrimario, claseInput, claseLabel } from "../Protocolo/estilos";

const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

// Texto del aviso que cierra un lote: un solo mensaje con cuántos se dieron
// de alta y, si hubo fallidos, cuáles y por qué.
function resumenLote(resultado, titulos) {
  const { creados, fallidos, solicitados } = resultado;
  if (fallidos.length === 0) {
    return { exito: true, texto: `${plural(creados.length, "TT dado de alta", "TT dados de alta")}.` };
  }
  const detalle = fallidos
    .map((f) => `«${titulos.get(f.protocolo_id) ?? `Protocolo ${f.protocolo_id}`}» (${f.error})`)
    .join("; ");
  const inicio = creados.length
    ? `Se dieron de alta ${creados.length} de ${solicitados}.`
    : "No se dio de alta ningún TT.";
  return { exito: false, texto: `${inicio} No se pudo con: ${detalle}.` };
}

// Alta por lote (HU-M3-01): los protocolos aprobados que todavía no tienen TT,
// con casillas, una etapa y un periodo para todos los elegidos. La API aplica
// las mismas reglas del alta individual a cada protocolo y responde cuáles se
// crearon y cuáles no. Con 0 pendientes solo se muestra el mensaje.
export default function AprobadosSinTT({ aprobados, periodosUsados, onCambio }) {
  const aviso = useAviso();
  const [seleccion, setSeleccion] = useState(() => new Set());
  const [etapa, setEtapa] = useState("TT-I");
  // "" = el periodo de cada protocolo.
  const [periodo, setPeriodo] = useState("");
  const [enviando, setEnviando] = useState(false);

  const periodos = useMemo(() => periodosParaLote(aprobados, periodosUsados), [aprobados, periodosUsados]);
  const titulos = useMemo(() => new Map(aprobados.map((p) => [p.protocolo_id, p.titulo])), [aprobados]);

  if (aprobados.length === 0) {
    return (
      <p className="rounded-2xl border border-slate-200 bg-white p-4 text-sm text-slate-700">
        No hay protocolos aprobados pendientes de dar de alta.
      </p>
    );
  }

  // Lo elegido que ya no está en la lista (otro usuario le dio el alta) no se envía.
  const elegidos = aprobados.filter((p) => seleccion.has(p.protocolo_id)).map((p) => p.protocolo_id);
  const topeAlcanzado = elegidos.length >= MAX_LOTE;
  const todosElegidos = elegidos.length === Math.min(aprobados.length, MAX_LOTE);

  function alternar(id) {
    setSeleccion((previa) => {
      const nueva = new Set(previa);
      if (nueva.has(id)) nueva.delete(id);
      else if (nueva.size < MAX_LOTE) nueva.add(id);
      return nueva;
    });
  }

  function alternarTodos() {
    setSeleccion(todosElegidos ? new Set() : new Set(aprobados.slice(0, MAX_LOTE).map((p) => p.protocolo_id)));
  }

  async function darDeAlta(e) {
    e.preventDefault();
    if (elegidos.length === 0) return;
    setEnviando(true);
    try {
      const cuerpo = { protocolo_ids: elegidos, etapa };
      if (periodo) cuerpo.periodo = periodo;
      const resultado = await api("/api/trabajos-terminales/lote", { method: "POST", body: cuerpo });
      const { exito, texto } = resumenLote(resultado, titulos);
      if (exito) aviso.exito(texto);
      else aviso.error(texto, { duracion: 12000 });
      setSeleccion(new Set());
      onCambio();
    } catch (err) {
      aviso.error(err.message);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <form
      onSubmit={darDeAlta}
      aria-label="Dar de alta varios TT"
      className={`rounded-3xl border border-slate-200 bg-white p-6 ${enviando ? "opacity-70" : ""}`}
    >
      <h2 className="text-lg font-bold text-slate-900">Aprobados sin TT ({aprobados.length})</h2>
      <p className="mt-1 text-sm text-slate-700">
        Elige los protocolos que se inscriben juntos{aprobados.length > MAX_LOTE ? ` (hasta ${MAX_LOTE} por vez)` : ""}.
      </p>

      <div className="relative mt-4 overflow-x-auto rounded-2xl border border-slate-200">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">Protocolos aprobados sin TT inscrito</caption>
          <thead>
            <tr className="border-b border-slate-200 text-slate-700">
              <th scope="col" className="w-14 py-1 pl-2 pr-2 font-semibold">
                <label className="flex min-h-11 min-w-11 cursor-pointer items-center justify-center">
                  <input
                    type="checkbox"
                    checked={todosElegidos}
                    onChange={alternarTodos}
                    disabled={enviando}
                    aria-label="Elegir todos los protocolos"
                    className="h-5 w-5 accent-[#1878B6]"
                  />
                </label>
              </th>
              <th scope="col" className="py-2 pr-4 font-semibold">Trabajo</th>
              <th scope="col" className="py-2 pr-4 font-semibold">Equipo</th>
              <th scope="col" className="py-2 pr-4 font-semibold">Directores</th>
              <th scope="col" className="py-2 pr-4 font-semibold">Periodo</th>
            </tr>
          </thead>
          <tbody>
            {aprobados.map((p) => {
              const marcado = seleccion.has(p.protocolo_id);
              return (
                <tr key={p.protocolo_id} className="border-b border-slate-100 align-top last:border-0">
                  <td className="py-1 pl-2 pr-2">
                    <label className="flex min-h-11 min-w-11 cursor-pointer items-center justify-center">
                      <input
                        type="checkbox"
                        checked={marcado}
                        onChange={() => alternar(p.protocolo_id)}
                        disabled={enviando || (!marcado && topeAlcanzado)}
                        aria-label={`Elegir «${p.titulo}»`}
                        className="h-5 w-5 accent-[#1878B6]"
                      />
                    </label>
                  </td>
                  <th scope="row" className="py-3 pr-4 font-semibold text-slate-900">{p.titulo}</th>
                  <td className="py-3 pr-4 text-slate-700">{nombresIntegrantes(p)}</td>
                  <td className="py-3 pr-4 text-slate-700">{p.directores.map(nombreDirector).join(", ")}</td>
                  <td className="py-3 pr-4 text-slate-700">{p.periodo}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <div className="min-w-0">
          <label htmlFor="lote-tt-etapa" className={claseLabel}>
            Etapa
          </label>
          <select id="lote-tt-etapa" value={etapa} onChange={(e) => setEtapa(e.target.value)} disabled={enviando} className={claseInput}>
            {ETAPAS_TT.map((et) => (
              <option key={et.valor} value={et.valor}>
                {et.etiqueta}
              </option>
            ))}
          </select>
        </div>
        <div className="min-w-0">
          <label htmlFor="lote-tt-periodo" className={claseLabel}>
            Periodo
          </label>
          <select id="lote-tt-periodo" value={periodo} onChange={(e) => setPeriodo(e.target.value)} disabled={enviando} className={claseInput}>
            <option value="">El de cada protocolo</option>
            {periodos.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="mt-5">
        <button type="submit" disabled={enviando || elegidos.length === 0} className={claseBotonPrimario}>
          {enviando ? "Dando de alta…" : `Dar de alta seleccionados (${elegidos.length})`}
        </button>
      </div>
    </form>
  );
}
