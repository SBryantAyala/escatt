import { useCallback, useEffect, useState } from "react";
import Esqueleto from "../../components/ui/Esqueleto";
import { useAviso } from "../../components/ui/Avisos";
import { api } from "../../lib/api";
import { formatearDia } from "../../lib/calendario";
import { formatearCalificacion } from "../../lib/trabajosTerminales";
import { claseBotonPrimario, claseInput } from "../Protocolo/estilos";

// Convierte lo escrito («8,5», «8.5») a número; NaN si no es un número.
const aNumero = (texto) => (/^\d+([.,]\d+)?$/.test(texto.trim()) ? Number(texto.trim().replace(",", ".")) : Number.NaN);

function errorDe({ calificacion, asistencia }) {
  if (calificacion.trim()) {
    const n = aNumero(calificacion);
    if (!Number.isFinite(n) || n < 0 || n > 10) return "La calificación va de 0,0 a 10,0.";
    if (Math.abs(n * 10 - Math.round(n * 10)) > 1e-9) return "La calificación admite un solo decimal.";
  }
  if (asistencia.trim()) {
    const n = aNumero(asistencia);
    if (!Number.isInteger(n) || n < 0 || n > 100) return "La asistencia es un entero de 0 a 100.";
  }
  return null;
}

// Calificación de seguimiento (0,0 a 10,0) y asistencia (0 a 100) de cada
// alumno del equipo (HU-M3-05), que captura el profesor de seguimiento hasta el
// cierre del Calendario. No calcula la calificación semestral.
export default function CalificacionesSeguimiento({ tt }) {
  const aviso = useAviso();
  const [datos, setDatos] = useState(null);
  const [errorCarga, setErrorCarga] = useState(null);
  const [valores, setValores] = useState({});
  const [error, setError] = useState(null);
  const [enviando, setEnviando] = useState(false);

  const cargar = useCallback(() => {
    setErrorCarga(null);
    api(`/api/trabajos-terminales/${tt.id}/calificaciones-seguimiento`)
      .then((d) => {
        setDatos(d);
        setValores(
          Object.fromEntries(
            d.alumnos.map((a) => [
              a.alumno_id,
              {
                calificacion: a.calificacion === null ? "" : formatearCalificacion(a.calificacion),
                asistencia: a.asistencia === null ? "" : String(a.asistencia),
              },
            ]),
          ),
        );
      })
      .catch((e) => setErrorCarga(e.message));
  }, [tt.id]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  function cambiar(alumnoId, campo, valor) {
    setValores((v) => ({ ...v, [alumnoId]: { ...v[alumnoId], [campo]: valor } }));
    setError(null);
  }

  async function guardar(e) {
    e.preventDefault();
    const filas = [];
    for (const a of datos.alumnos) {
      const v = valores[a.alumno_id];
      const problema = errorDe(v);
      if (problema) {
        setError(`${a.nombre}: ${problema}`);
        return;
      }
      const fila = { alumno_id: a.alumno_id };
      if (v.calificacion.trim()) fila.calificacion = v.calificacion.trim();
      if (v.asistencia.trim()) fila.asistencia = v.asistencia.trim();
      if (fila.calificacion !== undefined || fila.asistencia !== undefined) filas.push(fila);
    }
    if (filas.length === 0) {
      setError("Captura al menos una calificación o una asistencia.");
      return;
    }
    setEnviando(true);
    setError(null);
    try {
      await api(`/api/trabajos-terminales/${tt.id}/calificaciones-seguimiento`, {
        method: "PUT",
        body: { calificaciones: filas },
      });
      aviso.exito("Calificación y asistencia guardadas.");
      cargar();
    } catch (err) {
      setError(err.message);
    } finally {
      setEnviando(false);
    }
  }

  if (errorCarga) {
    return (
      <p role="alert" className="text-sm text-red-700">
        No se pudo cargar la calificación de seguimiento. {errorCarga}
      </p>
    );
  }
  if (!datos) return <Esqueleto className="h-24 w-full" />;

  const abierta = datos.captura_abierta;
  return (
    <form onSubmit={guardar} aria-label="Calificación de seguimiento y asistencia" className="space-y-3">
      <div>
        <h3 className="text-base font-bold text-slate-900">Calificación de seguimiento y asistencia</h3>
        <p className="mt-1 text-sm text-slate-700">
          {abierta
            ? datos.fecha_cierre
              ? `Puedes capturar y corregir hasta el ${formatearDia(datos.fecha_cierre)}.`
              : "La CATT todavía no publica la fecha de cierre de la captura."
            : datos.fecha_cierre
              ? `La captura cerró el ${formatearDia(datos.fecha_cierre)}.`
              : "La captura ya no está abierta."}
        </p>
      </div>
      <div className="overflow-x-auto rounded-2xl border border-slate-200">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">Calificación y asistencia por alumno</caption>
          <thead>
            <tr className="border-b border-slate-200 text-slate-700">
              <th scope="col" className="py-2 pl-4 pr-4 font-semibold">Alumno</th>
              <th scope="col" className="py-2 pr-4 font-semibold">Calificación (0,0 a 10,0)</th>
              <th scope="col" className="py-2 pr-4 font-semibold">Asistencia (0 a 100)</th>
            </tr>
          </thead>
          <tbody>
            {datos.alumnos.map((a) => (
              <tr key={a.alumno_id} className="border-b border-slate-100 align-middle last:border-0">
                <th scope="row" className="py-2 pl-4 pr-4 font-semibold text-slate-900">
                  {a.nombre}
                  <span className="block font-normal text-slate-700">{a.boleta}</span>
                </th>
                {abierta ? (
                  <>
                    <td className="py-2 pr-4">
                      <input
                        inputMode="decimal"
                        value={valores[a.alumno_id]?.calificacion ?? ""}
                        onChange={(e) => cambiar(a.alumno_id, "calificacion", e.target.value)}
                        aria-label={`Calificación de ${a.nombre}`}
                        disabled={enviando}
                        className={`${claseInput} !min-h-11 w-28`}
                      />
                    </td>
                    <td className="py-2 pr-4">
                      <input
                        inputMode="numeric"
                        value={valores[a.alumno_id]?.asistencia ?? ""}
                        onChange={(e) => cambiar(a.alumno_id, "asistencia", e.target.value)}
                        aria-label={`Asistencia de ${a.nombre}`}
                        disabled={enviando}
                        className={`${claseInput} !min-h-11 w-28`}
                      />
                    </td>
                  </>
                ) : (
                  <>
                    <td className="py-2 pr-4 text-slate-700">{formatearCalificacion(a.calificacion)}</td>
                    <td className="py-2 pr-4 text-slate-700">{a.asistencia === null ? "—" : a.asistencia}</td>
                  </>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {error && (
        <p role="alert" className="text-sm font-medium text-red-700">
          {error}
        </p>
      )}
      {abierta && (
        <button type="submit" disabled={enviando} className={claseBotonPrimario}>
          {enviando ? "Guardando…" : "Guardar"}
        </button>
      )}
    </form>
  );
}
