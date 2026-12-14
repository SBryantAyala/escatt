import { useCallback, useEffect, useState } from "react";
import Etiqueta from "../../components/ui/Etiqueta";
import { api } from "../../lib/api";
import { formatearFecha } from "../../lib/fechas";
import { nombresIntegrantes } from "../../lib/integrantes";
import { claseBotonSecundario } from "../Protocolo/estilos";
import DialogoMotivo from "./DialogoMotivo";

// TT reprobados por incumplimiento de la fecha límite (HU-M3-10): bloque
// plegado, solo aparece si hay casos. El Secretario Ejecutivo puede resolver un
// caso imprevisto (art. 59) con un motivo; el TT vuelve a «Inscrito» con el
// plazo extendido.
export default function Incumplimientos({ puedeResolver, refresco, onCambio }) {
  const [casos, setCasos] = useState(null);
  const [error, setError] = useState(null);
  const [resolviendo, setResolviendo] = useState(null);

  const cargar = useCallback(() => {
    api("/api/trabajos-terminales/incumplimientos")
      .then((d) => setCasos(Array.isArray(d) ? d : []))
      .catch((e) => setError(e.message));
  }, []);

  useEffect(() => {
    cargar();
  }, [cargar, refresco]);

  if (error) return <p role="alert" className="text-sm font-medium text-red-700">{error}</p>;
  if (!casos?.length) return null;

  return (
    <details className="rounded-2xl border border-slate-200 bg-white p-4">
      <summary className="cursor-pointer text-sm font-semibold text-slate-900">
        Reprobados por incumplimiento ({casos.length})
      </summary>
      <p className="mt-3 text-sm text-slate-700">
        TT cuya documentación no se validó antes de la fecha límite del Calendario.
        {puedeResolver ? " Puedes resolver un caso imprevisto con un motivo (art. 59)." : ""}
      </p>
      <ul className="mt-3 divide-y divide-slate-100">
        {casos.map((c) => (
          <li key={c.id} className="flex flex-wrap items-start justify-between gap-3 py-3 text-sm text-slate-700">
            <div className="min-w-0">
              <p className="font-semibold text-slate-900">{c.titulo}</p>
              <p className="mt-1 flex flex-wrap items-center gap-2">
                <Etiqueta variante="info">{c.etapa}</Etiqueta>
                <span>Periodo {c.periodo}</span>
                <span>{nombresIntegrantes(c)}</span>
              </p>
              <p className="mt-1">
                {c.incumplimiento?.motivo}
                {c.incumplimiento?.en ? ` (${formatearFecha(c.incumplimiento.en)})` : ""}
              </p>
            </div>
            {puedeResolver && (
              <button
                type="button"
                onClick={() => setResolviendo(c)}
                aria-label={`Resolver el caso de «${c.titulo}» (${c.etapa})`}
                className={claseBotonSecundario}
              >
                Resolver
              </button>
            )}
          </li>
        ))}
      </ul>
      <DialogoMotivo
        abierto={Boolean(resolviendo)}
        clave={`resolver-${resolviendo?.id ?? 0}`}
        titulo="¿Resolver este caso?"
        descripcion={
          resolviendo
            ? `«${resolviendo.titulo}» (${resolviendo.etapa}) vuelve a «Inscrito» y el equipo podrá entregar aunque la fecha límite ya pasó.`
            : ""
        }
        etiquetaMotivo="Motivo de la resolución (art. 59)"
        etiquetaConfirmar="Resolver caso"
        ruta={resolviendo ? `/api/trabajos-terminales/${resolviendo.id}/resolver-incumplimiento` : ""}
        mensajeExito="Caso resuelto. El TT volvió a Inscrito."
        onCerrar={() => setResolviendo(null)}
        onHecha={() => {
          setResolviendo(null);
          cargar();
          onCambio();
        }}
      />
    </details>
  );
}
