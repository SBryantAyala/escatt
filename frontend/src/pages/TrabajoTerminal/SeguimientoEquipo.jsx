import AvancesTT from "./AvancesTT";

// «Seguimiento» en el TT del alumno (HU-M3-03 y HU-M3-04): su grupo y su
// profesor de seguimiento, y el historial de reuniones de avance que registran
// su director y sus sinodales. El alumno solo lee. La calificación de
// seguimiento no se muestra aquí: se publica por otra vía.
export default function SeguimientoEquipo({ tt }) {
  const { grupo, profesor } = tt.seguimiento;
  return (
    <section aria-label="Seguimiento" className="space-y-3 border-t border-slate-100 p-6 sm:p-8">
      <h2 className="text-base font-bold text-slate-900">Seguimiento</h2>
      <p className="text-sm text-slate-700">
        {grupo
          ? `Grupo ${grupo} · profesor de seguimiento: ${profesor?.nombre}.`
          : "La CATT todavía no te asigna grupo ni profesor de seguimiento."}
      </p>
      <AvancesTT tt={tt} etiqueta="Reuniones de avance" />
    </section>
  );
}
