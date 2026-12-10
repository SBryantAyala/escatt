import { useCallback, useEffect, useState } from "react";
import FechaLimiteEtapa from "../../components/FechaLimiteEtapa";
import DialogoConfirmacion from "../../components/ui/DialogoConfirmacion";
import Esqueleto from "../../components/ui/Esqueleto";
import Etiqueta from "../../components/ui/Etiqueta";
import { useAviso } from "../../components/ui/Avisos";
import { IconoDocumento } from "../../components/iconos";
import { api } from "../../lib/api";
import { etiquetaDirectores, nombreDirector } from "../../lib/directores";
import { claseBotonDeshabilitado, claseBotonPrimario, claseBotonSecundario, claseFoco, claseInput } from "./estilos";
import { estadoDe } from "./estados";
import Integrantes from "./Integrantes";
import { MarcaRonda, Versiones } from "./Rondas";

const SINODALES = 3;

function EstadoSinodal({ sinodal }) {
  if (!sinodal.activo) return <Etiqueta variante="peligro">Cuenta revocada</Etiqueta>;
  if (sinodal.evaluo) return <Etiqueta variante="exito">Ya evaluó</Etiqueta>;
  return <Etiqueta variante="alerta">Pendiente</Etiqueta>;
}

function TarjetaProtocolo({ protocolo, miembros, onGuardado }) {
  const aviso = useAviso();
  const estado = estadoDe(protocolo.estado);
  const editable = protocolo.estado === "registrado" || protocolo.estado === "en_evaluacion";
  const actuales = protocolo.sinodales;
  const bloqueados = new Set(actuales.filter((s) => s.evaluo && s.activo).map((s) => s.id));
  const [elegidos, setElegidos] = useState(() => {
    const base = actuales.map((s) => String(s.id));
    return Array.from({ length: SINODALES }, (_, i) => base[i] ?? "");
  });
  const [confirmando, setConfirmando] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState(null);

  const idBase = `sinodales-${protocolo.id}`;
  const hayCambio =
    elegidos.some(Boolean) &&
    (elegidos.length !== actuales.length ||
      !actuales.every((s) => elegidos.includes(String(s.id))));
  const reemplazo = actuales.length > 0;
  const directoresIds = new Set(protocolo.directores.filter((d) => !d.externo).map((d) => String(d.id)));
  const idsMiembros = new Set(miembros.map((m) => String(m.id)));
  // Sinodal asignado originalmente a cada posición que no aparece entre los docentes activos de la
  // academia (p. ej. cuenta revocada). Solo se ofrece en su propia posición para que el select lo muestre.
  const fueraDeLista = Array.from({ length: SINODALES }, (_, i) => {
    const s = actuales[i];
    return s && !idsMiembros.has(String(s.id)) ? s : null;
  });

  function elegir(i, valor) {
    setError(null);
    setElegidos((prev) => prev.map((v, j) => (j === i ? valor : v)));
  }

  function revisar(e) {
    e.preventDefault();
    if (elegidos.some((v) => !v)) return setError(`Elige los ${SINODALES} sinodales.`);
    if (new Set(elegidos).size !== SINODALES) return setError("No repitas a un mismo sinodal.");
    if (elegidos.some((v) => directoresIds.has(v))) return setError("Un director del protocolo no puede ser su sinodal.");
    setError(null);
    setConfirmando(true);
  }

  async function guardar() {
    setEnviando(true);
    try {
      await api(`/api/protocolos/${protocolo.id}/sinodales`, {
        method: "PUT",
        body: { sinodales: elegidos.map(Number) },
      });
      aviso.exito(reemplazo ? "Sinodales actualizados." : "Sinodales asignados. El protocolo pasa a evaluación.");
      setConfirmando(false);
      onGuardado();
    } catch (err) {
      setConfirmando(false);
      aviso.error(err.message);
    } finally {
      setEnviando(false);
    }
  }

  const nombreDe = (id) =>
    miembros.find((m) => String(m.id) === id)?.nombre_completo ??
    actuales.find((s) => String(s.id) === id)?.nombre ??
    "";
  const resumen = protocolo.resumen || protocolo.versiones?.at(-1)?.resumen || null;
  const sinCambios = reemplazo && !hayCambio;

  return (
    <li className="rounded-2xl border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-semibold text-slate-800">{protocolo.titulo}</p>
          <Integrantes protocolo={protocolo} className="mt-1" />
          {protocolo.directores.length > 0 && (
            <p className="mt-1 text-xs text-slate-600">
              {etiquetaDirectores(protocolo.directores)} {protocolo.directores.map(nombreDirector).join(" · ")}
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <MarcaRonda protocolo={protocolo} />
          <Etiqueta variante={estado.variante}>{estado.etiqueta}</Etiqueta>
        </div>
      </div>

      <FechaLimiteEtapa periodo={protocolo.periodo} rol="presidente" protocolo={protocolo} className="mt-2.5" />

      {resumen && (
        <details className="group/resumen mt-3 text-sm text-slate-700">
          <summary
            className={`inline-flex min-h-11 cursor-pointer list-none items-center gap-1.5 rounded-lg px-1 font-semibold text-[#1878B6] [&::-webkit-details-marker]:hidden ${claseFoco}`}
          >
            <span>Ver resumen</span>
            <span aria-hidden="true" className="text-slate-600 transition group-open/resumen:rotate-180">
              ▾
            </span>
          </summary>
          <p className="mt-1 whitespace-pre-line">{resumen}</p>
        </details>
      )}

      {protocolo.ronda === 2 && <Versiones protocolo={protocolo} />}

      {!editable && actuales.length > 0 && (
        <div className="mt-3 rounded-xl bg-slate-50 p-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">Sinodales asignados</p>
          <ul className="mt-1.5 space-y-1 text-sm text-slate-700">
            {actuales.map((s) => (
              <li key={s.id}>{s.nombre}</li>
            ))}
          </ul>
        </div>
      )}

      {editable && (
        <form onSubmit={revisar} noValidate className="mt-4">
          <p className="text-sm font-semibold text-slate-800">
            {reemplazo ? "Sinodales (puedes sustituir a uno que no haya evaluado)" : "Asignar sinodales"}
          </p>
          <div className="mt-2 grid gap-3 md:grid-cols-3">
            {elegidos.map((valor, i) => {
              const actual = actuales.find((s) => String(s.id) === valor);
              const fijo = actual && bloqueados.has(actual.id);
              const propio = fueraDeLista[i];
              const elegidosEnOtros = new Set(elegidos.filter((v, j) => j !== i && v));
              return (
                <div key={i} className="min-w-0">
                  <label htmlFor={`${idBase}-${i}`} className="mb-1.5 block text-xs font-semibold text-slate-600">
                    Sinodal {i + 1}
                  </label>
                  <select
                    id={`${idBase}-${i}`}
                    value={valor}
                    disabled={fijo || enviando}
                    onChange={(e) => elegir(i, e.target.value)}
                    className={claseInput}
                  >
                    <option value="">Elige un docente</option>
                    {propio && (
                      <option value={propio.id}>
                        {propio.activo ? propio.nombre : `${propio.nombre} (cuenta revocada)`}
                      </option>
                    )}
                    {miembros.map((m) => {
                      const idStr = String(m.id);
                      const esDirector = directoresIds.has(idStr);
                      const yaElegido = elegidosEnOtros.has(idStr);
                      return (
                        <option key={m.id} value={m.id} disabled={esDirector || yaElegido}>
                          {esDirector ? `${m.nombre_completo} (director del protocolo)` : m.nombre_completo}
                        </option>
                      );
                    })}
                  </select>
                  {actual && (
                    <p className="mt-1.5">
                      <EstadoSinodal sinodal={actual} />
                    </p>
                  )}
                </div>
              );
            })}
          </div>
          {actuales.some((s) => !s.activo) && (
            <p className="mt-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-900 ring-1 ring-amber-200">
              Hay sinodales con cuenta revocada. Sustitúyelos para que el protocolo siga su evaluación; su evaluación
              previa se conserva en el historial.
            </p>
          )}
          {error && (
            <p role="alert" className="mt-3 text-sm text-red-700">
              {error}
            </p>
          )}
          <button
            type="submit"
            disabled={enviando || sinCambios}
            className={`mt-4 ${sinCambios ? claseBotonDeshabilitado : claseBotonPrimario}`}
          >
            {reemplazo ? "Guardar cambios" : "Asignar sinodales"}
          </button>
        </form>
      )}

      <DialogoConfirmacion
        abierto={confirmando}
        titulo={reemplazo ? "¿Actualizar los sinodales?" : "¿Asignar estos sinodales?"}
        descripcion={`${elegidos.map(nombreDe).join(", ")}. ${
          reemplazo
            ? "Quien salga deja de ver el protocolo; las evaluaciones de quienes se quedan se conservan."
            : "El protocolo pasará a «En evaluación»."
        }`}
        etiquetaConfirmar={reemplazo ? "Actualizar" : "Asignar"}
        cargando={enviando}
        onConfirmar={guardar}
        onCancelar={() => setConfirmando(false)}
      />
    </li>
  );
}

export default function VistaSinodalesPresidente({ actor, encabezado = true, onCargado, onContar }) {
  const [protocolos, setProtocolos] = useState(null);
  const [miembros, setMiembros] = useState([]);
  const [errorCarga, setErrorCarga] = useState(null);
  const [dictamenAbierto, setDictamenAbierto] = useState(null);
  const academiaId = actor?.academia_id;

  const cargar = useCallback(() => {
    setErrorCarga(null);
    if (!academiaId) {
      setProtocolos([]);
      return;
    }
    Promise.all([api("/api/protocolos"), api(`/api/academias/${academiaId}`)])
      .then(([lista, ficha]) => {
        setProtocolos(Array.isArray(lista) ? lista : []);
        setMiembros(
          (ficha.integrantes ?? []).filter((m) => m.activo).map((m) => ({ id: m.id, nombre_completo: m.nombre_completo })),
        );
      })
      .catch((e) => setErrorCarga(e.message));
  }, [academiaId]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  useEffect(() => {
    if (protocolos) {
      onCargado?.(protocolos);
      onContar?.(protocolos.filter((p) => p.estado === "registrado" && p.sinodales.length === 0).length);
    }
  }, [protocolos, onCargado, onContar]);

  const sinSinodales = protocolos?.filter((p) => p.estado === "registrado") ?? [];
  const enEvaluacion = protocolos?.filter((p) => p.estado === "en_evaluacion") ?? [];
  const cerrados = protocolos?.filter((p) => ["aprobado", "no_aprobado", "baja"].includes(p.estado)) ?? [];
  const mostrarCerrados = dictamenAbierto ?? cerrados.length <= 3;

  return (
    <div className="min-w-0">
      {encabezado && (
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-sky-100 text-[#1878B6]">
            <IconoDocumento className="h-6 w-6" />
          </span>
          <div>
            <h2 className="text-2xl font-bold text-slate-900">Sinodales de mi Academia</h2>
            <p className="mt-1 text-sm text-slate-600">Asigna tres sinodales a cada protocolo turnado o sustituye a uno</p>
          </div>
        </div>
      )}

      {errorCarga && (
        <div className={`${encabezado ? "mt-4" : "mb-4"} rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700`}>
          <p role="alert">No se pudieron cargar los protocolos. {errorCarga}</p>
          <button type="button" onClick={cargar} className={`mt-3 bg-white ${claseBotonSecundario}`}>
            Reintentar
          </button>
        </div>
      )}

      {!protocolos && !errorCarga && (
        <div className={`${encabezado ? "mt-6 " : ""}space-y-2`}>
          {Array.from({ length: 2 }).map((_, i) => (
            <Esqueleto key={i} className="h-40 w-full" />
          ))}
        </div>
      )}

      {protocolos && protocolos.length === 0 && (
        <p className={`${encabezado ? "mt-6 " : ""}text-sm text-slate-600`}>
          No hay protocolos turnados a tu Academia todavía. Cuando la CATT turne uno, aparecerá aquí.
        </p>
      )}

      {protocolos && protocolos.length > 0 && (
        <div className={`${encabezado ? "mt-6 " : ""}space-y-6`}>
          <section aria-labelledby="presidente-por-asignar">
            <h3 id="presidente-por-asignar" className="text-base font-bold text-slate-800">
              Por asignar sinodales ({sinSinodales.length})
            </h3>
            {sinSinodales.length === 0 ? (
              <p className="mt-2 text-sm text-slate-600">
                No hay protocolos turnados a tu Academia que esperen sinodales.
              </p>
            ) : (
              <ul className="mt-3 space-y-3">
                {sinSinodales.map((p) => (
                  <TarjetaProtocolo
                    key={`${p.id}-${p.sinodales.map((s) => s.id).join("-")}`}
                    protocolo={p}
                    miembros={miembros}
                    onGuardado={cargar}
                  />
                ))}
              </ul>
            )}
          </section>

          <section aria-labelledby="presidente-en-evaluacion">
            <h3 id="presidente-en-evaluacion" className="text-base font-bold text-slate-800">
              En evaluación ({enEvaluacion.length})
            </h3>
            {enEvaluacion.length === 0 ? (
              <p className="mt-2 text-sm text-slate-600">No hay protocolos en evaluación en este momento.</p>
            ) : (
              <ul className="mt-3 space-y-3">
                {enEvaluacion.map((p) => (
                  <TarjetaProtocolo
                    key={`${p.id}-${p.sinodales.map((s) => s.id).join("-")}`}
                    protocolo={p}
                    miembros={miembros}
                    onGuardado={cargar}
                  />
                ))}
              </ul>
            )}
          </section>

          {cerrados.length > 0 && (
            <details
              open={mostrarCerrados}
              onToggle={(e) => setDictamenAbierto(e.currentTarget.open)}
              className="group/dictamen min-w-0 rounded-2xl border border-slate-200 bg-slate-50/50"
            >
              <summary
                className={`flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 rounded-2xl px-4 py-3 [&::-webkit-details-marker]:hidden ${claseFoco}`}
              >
                <span className="text-base font-bold text-slate-800">Con dictamen ({cerrados.length})</span>
                <span aria-hidden="true" className="text-slate-600 transition group-open/dictamen:rotate-180">
                  ▾
                </span>
              </summary>
              <ul className="space-y-3 border-t border-slate-200 p-4">
                {cerrados.map((p) => (
                  <TarjetaProtocolo key={p.id} protocolo={p} miembros={miembros} onGuardado={cargar} />
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
    </div>
  );
}
