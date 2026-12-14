import { useState } from "react";
import { useAviso } from "../../components/ui/Avisos";
import { descargarArchivo } from "../../lib/api";
import { formatearTamano } from "../../lib/trabajosTerminales";
import { claseBotonSecundario } from "../Protocolo/estilos";

// Los dos PDF de una entrega, cada uno con su botón de descarga. La descarga
// pasa por la API (lleva el token): quien no pertenece al TT recibe un error.
export default function ArchivosEntrega({ ttId, entrega }) {
  const aviso = useAviso();
  const [bajando, setBajando] = useState(null);

  async function bajar(archivo, nombre) {
    setBajando(archivo);
    try {
      await descargarArchivo(`/api/trabajos-terminales/${ttId}/entregas/${entrega.id}/${archivo}`, nombre);
    } catch (e) {
      aviso.error(e.message || "No se pudo descargar el archivo.");
    } finally {
      setBajando(null);
    }
  }

  const archivos = [
    { clave: "reporte", titulo: "Reporte final", datos: entrega.reporte },
    { clave: "acuse", titulo: "Acuse de recibo", datos: entrega.acuse },
  ];

  return (
    <ul className="divide-y divide-slate-100 rounded-2xl border border-slate-200">
      {archivos.map(({ clave, titulo, datos }) => (
        <li key={clave} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 py-3 text-sm">
          <div className="min-w-0">
            <p className="font-semibold text-slate-800">{titulo}</p>
            <p className="break-words text-slate-700">
              {datos.nombre} · {formatearTamano(datos.bytes)}
            </p>
          </div>
          <button
            type="button"
            onClick={() => bajar(clave, datos.nombre)}
            disabled={bajando === clave}
            aria-label={`Descargar ${titulo.toLowerCase()} de la entrega ${entrega.numero}`}
            className={claseBotonSecundario}
          >
            {bajando === clave ? "Descargando…" : "Descargar"}
          </button>
        </li>
      ))}
    </ul>
  );
}
