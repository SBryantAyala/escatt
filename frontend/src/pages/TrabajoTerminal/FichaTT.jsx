import Etiqueta from "../../components/ui/Etiqueta";
import EncabezadoFicha from "../../components/ui/EncabezadoFicha";
import { IconoFlujo } from "../../components/iconos";
import { etiquetaDirectores, nombreDirector } from "../../lib/directores";
import { formatearFecha } from "../../lib/fechas";
import { integrantesDe } from "../../lib/integrantes";
import { estadoTT } from "../../lib/trabajosTerminales";

// Ficha de un TT inscrito: etapa, estado, periodo, equipo, directores y
// sinodales. Equipo, directores y sinodales los manda la API tal como están
// en el protocolo de origen. `children` va debajo (la entrega de documentos).
export default function FichaTT({ tt, children }) {
  const estado = estadoTT(tt.estado);
  const equipo = integrantesDe(tt);

  return (
    <article
      aria-label={`${tt.etapa}: ${tt.titulo}`}
      className="overflow-hidden rounded-3xl border border-slate-200 bg-white"
    >
      <EncabezadoFicha
        figura={
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-sky-100 text-[#1878B6]">
            <IconoFlujo className="h-6 w-6" />
          </span>
        }
        etiquetas={
          <>
            <Etiqueta variante="info">{tt.etapa}</Etiqueta>
            <Etiqueta variante={estado.variante}>{estado.etiqueta}</Etiqueta>
          </>
        }
        titulo={tt.titulo}
        subtitulo={`Periodo ${tt.periodo} · Alta el ${formatearFecha(tt.alta_en)}${tt.baja ? ` · Baja el ${formatearFecha(tt.baja.en)}` : ""}`}
      />
      <dl className="grid gap-6 p-6 sm:grid-cols-2 sm:p-8">
        <div className="min-w-0 sm:col-span-2">
          <dt className="text-sm font-semibold text-slate-800">{equipo.length > 1 ? "Equipo" : "Alumno"}</dt>
          <dd className="mt-2">
            <ul className="divide-y divide-slate-100 rounded-2xl border border-slate-200">
              {equipo.map((i) => (
                <li key={i.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-sm">
                  <span className="font-medium text-slate-800">{i.nombre}</span>
                  <span className="text-slate-600">{[i.boleta, i.carrera].filter(Boolean).join(" · ")}</span>
                  {equipo.length > 1 && i.es_responsable && <Etiqueta variante="neutro">Responsable</Etiqueta>}
                </li>
              ))}
            </ul>
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-sm font-semibold text-slate-800">
            {etiquetaDirectores(tt.directores).replace(":", "")}
          </dt>
          <dd className="mt-2 text-sm text-slate-700">
            {tt.directores.length ? (
              <ul className="space-y-1">
                {tt.directores.map((d) => (
                  <li key={d.externo ? `e${d.externo_id}` : `d${d.id}`}>{nombreDirector(d)}</li>
                ))}
              </ul>
            ) : (
              <span className="text-slate-600">Sin director registrado</span>
            )}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-sm font-semibold text-slate-800">Sinodales</dt>
          <dd className="mt-2 text-sm text-slate-700">
            {tt.sinodales.length ? (
              <ul className="space-y-1">
                {tt.sinodales.map((s) => (
                  <li key={s.id}>{s.nombre}</li>
                ))}
              </ul>
            ) : (
              <span className="text-slate-600">Sin sinodales asignados</span>
            )}
          </dd>
        </div>
      </dl>
      {children}
    </article>
  );
}
