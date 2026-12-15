import { useCallback, useEffect, useState } from "react";
import Etiqueta from "../../components/ui/Etiqueta";
import { api } from "../../lib/api";
import { tieneRol } from "../../lib/roles";
import { estadoTT } from "../../lib/trabajosTerminales";
import {
  claseBotonPrimario,
  claseBotonSecundario,
  claseInput,
  claseLabel,
} from "../Protocolo/estilos";

export default function PanelEvaluacionTT({ ttId, actor, onActualizado }) {
  const [detalle, setDetalle] = useState(null);
  const [error, setError] = useState(null);
  const [aviso, setAviso] = useState(null);
  const [enviando, setEnviando] = useState(false);

  const [prog, setProg] = useState({ fecha: "", hora: "", espacio: "", moderador_id: "" });
  const [sust, setSust] = useState({
    sinodal_anterior_id: "",
    sinodal_nuevo_id: "",
    nuevo_moderador_id: "",
    motivo: "",
  });
  const [presentes, setPresentes] = useState({});
  const [notas, setNotas] = useState({});
  const [cerrarActa, setCerrarActa] = useState(true);
  const [extForm, setExtForm] = useState({ fecha: "", hora: "", espacio: "", motivo: "" });
  const [docsCierre, setDocsCierre] = useState({ discos: false, carta: false });

  const esEjecutivo = tieneRol(actor, "catt_ejecutivo");
  const esAuxiliar = tieneRol(actor, "catt_auxiliar");
  const esAlumno = tieneRol(actor, "alumno");

  const cargar = useCallback(() => {
    setError(null);
    api(`/api/evaluacion-tt/${ttId}`)
      .then((d) => {
        setDetalle(d);
        if (d.evaluacion_actual) {
          setProg({
            fecha: d.evaluacion_actual.fecha || "",
            hora: d.evaluacion_actual.hora || "",
            espacio: d.evaluacion_actual.espacio || "",
            moderador_id: String(d.evaluacion_actual.moderador_id || ""),
          });
        } else if (d.sinodales?.[0]) {
          setProg((p) => ({ ...p, moderador_id: String(d.sinodales[0].id) }));
        }
        if (d.documentos_cierre) {
          setDocsCierre({
            discos: Boolean(d.documentos_cierre.discos_entregados),
            carta: Boolean(d.documentos_cierre.carta_responsiva_entregada),
          });
        }
        const inicialNotas = {};
        for (const al of d.integrantes || []) {
          const prev = d.evaluacion_actual?.resultados?.find((r) => r.alumno_id === al.id);
          inicialNotas[al.id] = {
            seguimiento_nota: prev?.seguimiento_nota ?? "",
            asistencia_porcentaje: prev?.asistencia_porcentaje ?? "100",
            por_consenso: prev?.por_consenso ?? true,
            nota_consenso: prev?.jurado_nota_final ?? "",
            nota_directores: prev?.jurado_nota_directores ?? "",
            nota_sinodales: prev?.jurado_nota_sinodales ?? "",
          };
        }
        setNotas(inicialNotas);
      })
      .catch((e) => setError(e.message));
  }, [ttId]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  async function ejecutar(ruta, body, mensajeOk) {
    setEnviando(true);
    setError(null);
    setAviso(null);
    try {
      const resp = await api(ruta, { method: "POST", body });
      setDetalle(resp);
      setAviso(resp.advertencia || mensajeOk);
      onActualizado?.(resp);
    } catch (e) {
      setError(e.message);
    } finally {
      setEnviando(false);
    }
  }

  async function descargarActa() {
    setError(null);
    try {
      const token = localStorage.getItem("escatt_token") || sessionStorage.getItem("escatt_token");
      const base = import.meta.env.VITE_API_URL || "http://localhost:3000";
      const res = await fetch(`${base}/api/evaluacion-tt/${ttId}/acta.pdf`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error || "No se pudo descargar el acta");
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `acta-tt-${ttId}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setError(e.message);
    }
  }

  if (!detalle && !error) {
    return <p className="text-sm text-slate-600">Cargando panel de evaluación...</p>;
  }
  if (!detalle) {
    return (
      <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
        {error}
      </div>
    );
  }

  const ev = detalle.evaluacion_actual;
  const esModerador = ev?.moderador_id === actor?.id;
  const est = estadoTT(detalle.estado);

  return (
    <section className="space-y-6 rounded-3xl border border-slate-200 bg-white p-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-bold text-slate-900">Evaluación y Cierre · {detalle.etapa}</h2>
            <Etiqueta variante={est.variante}>{est.etiqueta}</Etiqueta>
          </div>
          <p className="mt-1 text-sm text-slate-600">{detalle.titulo}</p>
        </div>

        {ev?.quorum_confirmado && (esEjecutivo || esModerador) && (
          <button type="button" onClick={descargarActa} className={claseBotonSecundario}>
            Descargar Acta PDF (HU-M4-04)
          </button>
        )}
      </div>

      {error && (
        <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {error}
        </div>
      )}
      {aviso && (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
          {aviso}
        </div>
      )}

      {ev && (
        <div className="grid gap-3 rounded-2xl bg-slate-50 p-4 text-sm sm:grid-cols-4">
          <div>
            <span className="block text-xs font-semibold uppercase text-slate-500">Tipo</span>
            <span className="font-medium capitalize text-slate-800">{ev.tipo}</span>
          </div>
          <div>
            <span className="block text-xs font-semibold uppercase text-slate-500">Fecha y hora</span>
            <span className="font-medium text-slate-800">{ev.fecha} · {ev.hora}</span>
          </div>
          <div>
            <span className="block text-xs font-semibold uppercase text-slate-500">Espacio</span>
            <span className="font-medium text-slate-800">{ev.espacio}</span>
          </div>
          <div>
            <span className="block text-xs font-semibold uppercase text-slate-500">Moderador</span>
            <span className="font-medium text-slate-800">{ev.moderador_nombre}</span>
          </div>
        </div>
      )}

      {esEjecutivo && ["listo_para_presentar", "programado"].includes(detalle.estado) && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            ejecutar(
              `/api/evaluacion-tt/${ttId}/programar`,
              { ...prog, moderador_id: Number(prog.moderador_id) },
              "Presentación programada correctamente.",
            );
          }}
          className="space-y-4 rounded-2xl border border-slate-200 p-4"
        >
          <h3 className="font-semibold text-slate-900">Programar presentación y moderador (HU-M4-01)</h3>
          <div className="grid gap-4 sm:grid-cols-4">
            <div>
              <label className={claseLabel}>Fecha</label>
              <input
                type="date"
                required
                value={prog.fecha}
                onChange={(e) => setProg({ ...prog, fecha: e.target.value })}
                className={claseInput}
              />
            </div>
            <div>
              <label className={claseLabel}>Hora</label>
              <input
                type="time"
                required
                value={prog.hora}
                onChange={(e) => setProg({ ...prog, hora: e.target.value })}
                className={claseInput}
              />
            </div>
            <div>
              <label className={claseLabel}>Aula / Espacio</label>
              <input
                type="text"
                required
                placeholder="Sala de Usos Múltiples 1"
                value={prog.espacio}
                onChange={(e) => setProg({ ...prog, espacio: e.target.value })}
                className={claseInput}
              />
            </div>
            <div>
              <label className={claseLabel}>Moderador (Sinodal)</label>
              <select
                required
                value={prog.moderador_id}
                onChange={(e) => setProg({ ...prog, moderador_id: e.target.value })}
                className={claseInput}
              >
                <option value="">Selecciona...</option>
                {detalle.sinodales.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.nombre}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <button type="submit" disabled={enviando} className={claseBotonPrimario}>
            Guardar programación
          </button>
        </form>
      )}

      {esEjecutivo && !["baja", "concluido", "reprobado_definitivo"].includes(detalle.estado) && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            ejecutar(
              `/api/evaluacion-tt/${ttId}/sustituir-sinodal`,
              {
                sinodal_anterior_id: Number(sust.sinodal_anterior_id),
                sinodal_nuevo_id: Number(sust.sinodal_nuevo_id),
                nuevo_moderador_id: sust.nuevo_moderador_id ? Number(sust.nuevo_moderador_id) : null,
                motivo: sust.motivo,
              },
              "Sinodal sustituido y registrado en bitácora.",
            );
          }}
          className="space-y-4 rounded-2xl border border-slate-200 p-4"
        >
          <h3 className="font-semibold text-slate-900">Sustituir sinodal ausente (HU-M4-02)</h3>
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className={claseLabel}>Sinodal ausente</label>
              <select
                required
                value={sust.sinodal_anterior_id}
                onChange={(e) => setSust({ ...sust, sinodal_anterior_id: e.target.value })}
                className={claseInput}
              >
                <option value="">Selecciona...</option>
                {detalle.sinodales.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.nombre}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={claseLabel}>ID Docente sustituto</label>
              <input
                type="number"
                required
                min="1"
                value={sust.sinodal_nuevo_id}
                onChange={(e) => setSust({ ...sust, sinodal_nuevo_id: e.target.value })}
                className={claseInput}
              />
            </div>
            <div>
              <label className={claseLabel}>Nuevo moderador (si aplica)</label>
              <input
                type="number"
                min="1"
                placeholder="Opcional"
                value={sust.nuevo_moderador_id}
                onChange={(e) => setSust({ ...sust, nuevo_moderador_id: e.target.value })}
                className={claseInput}
              />
            </div>
          </div>
          <div>
            <label className={claseLabel}>Motivo de sustitución</label>
            <input
              type="text"
              required
              value={sust.motivo}
              onChange={(e) => setSust({ ...sust, motivo: e.target.value })}
              className={claseInput}
            />
          </div>
          <button type="submit" disabled={enviando} className={claseBotonSecundario}>
            Aplicar sustitución
          </button>
        </form>
      )}

      {(esModerador || esEjecutivo) && ["programado", "solicita_extraordinario"].includes(detalle.estado) && (
        <div className="space-y-4 rounded-2xl border border-slate-200 p-4">
          <h3 className="font-semibold text-slate-900">
            Verificar quórum e iniciar sesión (HU-M4-03 · mín. 1 director y 2 sinodales)
          </h3>
          <div className="grid gap-2 sm:grid-cols-2">
            {detalle.directores
              .filter((d) => d.id)
              .map((d) => (
                <label key={`d-${d.id}`} className="flex items-center gap-2 text-sm text-slate-700">
                  <input
                    type="checkbox"
                    checked={Boolean(presentes[d.id])}
                    onChange={(e) => setPresentes({ ...presentes, [d.id]: e.target.checked })}
                  />
                  <span>Director: {d.nombre}</span>
                </label>
              ))}
            {detalle.sinodales.map((s) => (
              <label key={`s-${s.id}`} className="flex items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={Boolean(presentes[s.id])}
                  onChange={(e) => setPresentes({ ...presentes, [s.id]: e.target.checked })}
                />
                <span>Sinodal: {s.nombre}</span>
              </label>
            ))}
          </div>
          <button
            type="button"
            disabled={enviando}
            onClick={() => {
              const presentesIds = Object.entries(presentes)
                .filter(([, ok]) => ok)
                .map(([id]) => Number(id));
              ejecutar(
                `/api/evaluacion-tt/${ttId}/iniciar`,
                { presentes_ids: presentesIds },
                "Quórum confirmado y evaluación iniciada.",
              );
            }}
            className={claseBotonPrimario}
          >
            Confirmar quórum e iniciar evaluación
          </button>
        </div>
      )}

      {(esModerador || esEjecutivo) && ["en_evaluacion", "evaluacion_extraordinaria"].includes(detalle.estado) && (
        <div className="space-y-4 rounded-2xl border border-slate-200 p-4">
          <h3 className="font-semibold text-slate-900">Calificaciones por integrante (HU-M4-05 / HU-M4-06)</h3>
          <div className="space-y-4">
            {detalle.integrantes.map((al) => {
              const n = notas[al.id] || {};
              return (
                <div key={al.id} className="space-y-3 rounded-xl bg-slate-50 p-3 text-sm">
                  <div className="font-semibold text-slate-900">
                    {al.nombre} {al.boleta ? `(${al.boleta})` : ""}
                  </div>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <div>
                      <label className={claseLabel}>Seguimiento 20% (0-10)</label>
                      <input
                        type="number"
                        step="0.1"
                        min="0"
                        max="10"
                        value={n.seguimiento_nota ?? ""}
                        onChange={(e) =>
                          setNotas({ ...notas, [al.id]: { ...n, seguimiento_nota: e.target.value } })
                        }
                        className={claseInput}
                      />
                    </div>
                    <div>
                      <label className={claseLabel}>Asistencia (%)</label>
                      <input
                        type="number"
                        step="1"
                        min="0"
                        max="100"
                        value={n.asistencia_porcentaje ?? "100"}
                        onChange={(e) =>
                          setNotas({ ...notas, [al.id]: { ...n, asistencia_porcentaje: e.target.value } })
                        }
                        className={claseInput}
                      />
                    </div>
                    <div className="flex items-end">
                      <label className="flex items-center gap-2 pb-2 font-medium text-slate-700">
                        <input
                          type="checkbox"
                          checked={n.por_consenso !== false}
                          onChange={(e) =>
                            setNotas({ ...notas, [al.id]: { ...n, por_consenso: e.target.checked } })
                          }
                        />
                        <span>Calificación por consenso</span>
                      </label>
                    </div>
                  </div>

                  {n.por_consenso !== false ? (
                    <div className="max-w-xs">
                      <label className={claseLabel}>Nota jurado consenso 80% (0-10)</label>
                      <input
                        type="number"
                        step="0.1"
                        min="0"
                        max="10"
                        value={n.nota_consenso ?? ""}
                        onChange={(e) =>
                          setNotas({ ...notas, [al.id]: { ...n, nota_consenso: e.target.value } })
                        }
                        className={claseInput}
                      />
                    </div>
                  ) : (
                    <div className="grid max-w-md gap-3 sm:grid-cols-2">
                      <div>
                        <label className={claseLabel}>Nota directores (30%)</label>
                        <input
                          type="number"
                          step="0.1"
                          min="0"
                          max="10"
                          value={n.nota_directores ?? ""}
                          onChange={(e) =>
                            setNotas({ ...notas, [al.id]: { ...n, nota_directores: e.target.value } })
                          }
                          className={claseInput}
                        />
                      </div>
                      <div>
                        <label className={claseLabel}>Nota sinodales (70%)</label>
                        <input
                          type="number"
                          step="0.1"
                          min="0"
                          max="10"
                          value={n.nota_sinodales ?? ""}
                          onChange={(e) =>
                            setNotas({ ...notas, [al.id]: { ...n, nota_sinodales: e.target.value } })
                          }
                          className={claseInput}
                        />
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <label className="flex items-center gap-2 text-sm font-medium text-slate-800">
            <input
              type="checkbox"
              checked={cerrarActa}
              onChange={(e) => setCerrarActa(e.target.checked)}
            />
            <span>Cerrar acta definitiva y calcular resultado semestral</span>
          </label>

          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              disabled={enviando}
              onClick={async () => {
                const regsSeg = detalle.integrantes
                  .filter((al) => notas[al.id]?.seguimiento_nota !== "")
                  .map((al) => ({
                    alumno_id: al.id,
                    seguimiento_nota: Number(notas[al.id].seguimiento_nota),
                    asistencia_porcentaje: Number(notas[al.id].asistencia_porcentaje || 100),
                  }));
                if (regsSeg.length) {
                  await api(`/api/evaluacion-tt/${ttId}/seguimiento`, {
                    method: "POST",
                    body: { registros: regsSeg },
                  }).catch((e) => setError(e.message));
                }
                const califs = detalle.integrantes.map((al) => {
                  const n = notas[al.id] || {};
                  return n.por_consenso !== false
                    ? {
                        alumno_id: al.id,
                        por_consenso: true,
                        nota_consenso: Number(n.nota_consenso),
                      }
                    : {
                        alumno_id: al.id,
                        por_consenso: false,
                        nota_directores: Number(n.nota_directores),
                        nota_sinodales: Number(n.nota_sinodales),
                      };
                });
                await ejecutar(
                  `/api/evaluacion-tt/${ttId}/calificar`,
                  { calificaciones: califs, cerrar_acta: cerrarActa },
                  cerrarActa ? "Acta cerrada y resultados calculados." : "Borrador guardado.",
                );
              }}
              className={claseBotonPrimario}
            >
              Guardar y emitir resultado
            </button>
          </div>
        </div>
      )}

      {esAlumno && detalle.estado === "no_acreditado_ordinario" && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            ejecutar(
              `/api/evaluacion-tt/${ttId}/solicitar-extraordinario`,
              extForm,
              "Solicitud de evaluación extraordinaria registrada.",
            );
          }}
          className="space-y-4 rounded-2xl border border-amber-200 bg-amber-50/50 p-4"
        >
          <h3 className="font-semibold text-slate-900">
            Solicitar evaluación extraordinaria (HU-M4-07 · mismo día de presentación)
          </h3>
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className={claseLabel}>Fecha acordada</label>
              <input
                type="date"
                required
                value={extForm.fecha}
                onChange={(e) => setExtForm({ ...extForm, fecha: e.target.value })}
                className={claseInput}
              />
            </div>
            <div>
              <label className={claseLabel}>Hora acordada</label>
              <input
                type="time"
                required
                value={extForm.hora}
                onChange={(e) => setExtForm({ ...extForm, hora: e.target.value })}
                className={claseInput}
              />
            </div>
            <div>
              <label className={claseLabel}>Espacio (opcional)</label>
              <input
                type="text"
                value={extForm.espacio}
                onChange={(e) => setExtForm({ ...extForm, espacio: e.target.value })}
                className={claseInput}
              />
            </div>
          </div>
          <button type="submit" disabled={enviando} className={claseBotonPrimario}>
            Solicitar extraordinario hoy
          </button>
        </form>
      )}

      {(esEjecutivo || esAuxiliar) && detalle.estado === "pendiente_documentos" && (
        <div className="space-y-3 rounded-2xl border border-slate-200 p-4">
          <h3 className="font-semibold text-slate-900">
            Cierre documental · Discos y Carta Responsiva (HU-M4-10 · límite {detalle.documentos_cierre?.fecha_limite})
          </h3>
          <div className="flex flex-wrap gap-6 text-sm text-slate-700">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={docsCierre.discos}
                onChange={(e) => setDocsCierre({ ...docsCierre, discos: e.target.checked })}
              />
              <span>Discos entregados</span>
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={docsCierre.carta}
                onChange={(e) => setDocsCierre({ ...docsCierre, carta: e.target.checked })}
              />
              <span>Carta responsiva entregada</span>
            </label>
          </div>
          <button
            type="button"
            disabled={enviando}
            onClick={() =>
              ejecutar(
                `/api/evaluacion-tt/${ttId}/documentos-cierre`,
                {
                  discos_entregados: docsCierre.discos,
                  carta_responsiva_entregada: docsCierre.carta,
                },
                "Entrega documental actualizada.",
              )
            }
            className={claseBotonPrimario}
          >
            Validar entrega documental
          </button>
        </div>
      )}

      {ev?.resultados?.length > 0 && (
        <div className="space-y-3">
          <h3 className="font-semibold text-slate-900">Resultados individuales y Titulación Curricular (HU-M4-11)</h3>
          <div className="overflow-x-auto rounded-2xl border border-slate-200">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-700">
                  <th className="px-3 py-2 font-semibold">Alumno</th>
                  <th className="px-3 py-2 font-semibold">Seg. (20%)</th>
                  <th className="px-3 py-2 font-semibold">Jurado (80%)</th>
                  <th className="px-3 py-2 font-semibold">Final</th>
                  <th className="px-3 py-2 font-semibold">Asist.</th>
                  <th className="px-3 py-2 font-semibold">Inglés B2</th>
                  <th className="px-3 py-2 font-semibold">Titulación Curricular</th>
                </tr>
              </thead>
              <tbody>
                {ev.resultados.map((r) => (
                  <tr key={r.alumno_id} className="border-b border-slate-100 last:border-0">
                    <td className="px-3 py-2 font-medium text-slate-900">{r.alumno_nombre}</td>
                    <td className="px-3 py-2">{r.seguimiento_nota ?? "—"}</td>
                    <td className="px-3 py-2">{r.jurado_nota_final ?? "—"}</td>
                    <td className="px-3 py-2 font-bold text-slate-900">{r.calificacion_semestral ?? "—"}</td>
                    <td className="px-3 py-2">{r.asistencia_porcentaje != null ? `${r.asistencia_porcentaje}%` : "—"}</td>
                    <td className="px-3 py-2">
                      {esEjecutivo ? (
                        <input
                          type="checkbox"
                          checked={Boolean(r.ingles_b2_validado)}
                          onChange={(e) =>
                            ejecutar(
                              `/api/evaluacion-tt/${ttId}/titulacion-curricular`,
                              { alumno_id: r.alumno_id, ingles_b2_validado: e.target.checked },
                              "Validación de inglés actualizada.",
                            )
                          }
                        />
                      ) : r.ingles_b2_validado || r.plan_anterior_2009 ? (
                        "Cumple"
                      ) : (
                        "Pendiente"
                      )}
                    </td>
                    <td className="px-3 py-2">
                      {r.elegible_titulacion_curr === true && <Etiqueta variante="exito">Elegible</Etiqueta>}
                      {r.elegible_titulacion_curr === false && <Etiqueta variante="neutro">No elegible</Etiqueta>}
                      {r.elegible_titulacion_curr == null && "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
