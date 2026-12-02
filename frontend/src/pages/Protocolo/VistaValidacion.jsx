import { useCallback, useEffect, useMemo, useState } from "react";
import DialogoConfirmacion from "../../components/ui/DialogoConfirmacion";
import Esqueleto from "../../components/ui/Esqueleto";
import Etiqueta from "../../components/ui/Etiqueta";
import { useAviso } from "../../components/ui/Avisos";
import { IconoDocumento } from "../../components/iconos";
import { api, descargarArchivo } from "../../lib/api";
import { ROLES_GESTION, tieneRol } from "../../lib/roles";
import PanelPadron from "./PanelPadron";
import { claseBotonSecundario, claseFoco, claseInput } from "./estilos";
import { formatearFecha } from "../../lib/fechas";

// Pantalla: validar elegibilidad de alumnos para TT (HU-13). El Secretario
// Ejecutivo marca elegible/no elegible; el resto del personal CATT y el
// administrador solo consultan (el backend ya lo exige igual en el PATCH).

const ESTADOS = {
  pendiente: { etiqueta: "En revisión", variante: "alerta" },
  elegible: { etiqueta: "Elegible", variante: "exito" },
  no_elegible: { etiqueta: "No elegible", variante: "peligro" },
};

const COTEJO = {
  coincide: { etiqueta: "Boleta en el padrón", variante: "exito" },
  no_coincide: { etiqueta: "Boleta no está en el padrón", variante: "alerta" },
  sin_padron: { etiqueta: "Sin padrón para cotejar", variante: "neutro" },
};

const FILTROS = [
  { id: "pendiente", etiqueta: "Pendientes" },
  { id: "elegible", etiqueta: "Elegibles" },
  { id: "no_elegible", etiqueta: "No elegibles" },
  { id: "todos", etiqueta: "Todos" },
];

function normalizarTexto(valor) {
  return (valor ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

export default function VistaValidacion({ actor, soloLectura = false, onContar }) {
  const aviso = useAviso();
  const puedeValidar = tieneRol(actor, "catt_ejecutivo");
  const puedeCargarPadron = tieneRol(actor, ...ROLES_GESTION);
  const [registros, setRegistros] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [errorCarga, setErrorCarga] = useState(null);
  const [filtro, setFiltro] = useState("pendiente");
  const [busqueda, setBusqueda] = useState("");
  const [procesando, setProcesando] = useState(null); // id en curso
  const [confirmandoElegible, setConfirmandoElegible] = useState(null); // registro por confirmar
  const [motivoAbierto, setMotivoAbierto] = useState(null); // id con el textarea abierto
  const [motivo, setMotivo] = useState("");
  const [errorMotivo, setErrorMotivo] = useState(null);

  const cargar = useCallback(() => {
    setCargando(true);
    setErrorCarga(null);
    api("/api/elegibilidad?estado=todos")
      .then((data) => {
        const lista = Array.isArray(data) ? data : [];
        setRegistros(lista);
        onContar?.(lista.filter((r) => r.estado === "pendiente").length);
      })
      .catch((e) => setErrorCarga(e.message))
      .finally(() => setCargando(false));
  }, [onContar]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  const conteos = useMemo(() => {
    if (!registros) return null;
    return {
      pendiente: registros.filter((r) => r.estado === "pendiente").length,
      elegible: registros.filter((r) => r.estado === "elegible").length,
      no_elegible: registros.filter((r) => r.estado === "no_elegible").length,
      todos: registros.length,
    };
  }, [registros]);

  const termino = normalizarTexto(busqueda);

  const visibles = useMemo(() => {
    if (!registros) return null;
    const porEstado = filtro === "todos" ? registros : registros.filter((r) => r.estado === filtro);
    if (!termino) return porEstado;
    return porEstado.filter(
      (r) => normalizarTexto(r.alumno.nombre).includes(termino) || normalizarTexto(r.alumno.boleta).includes(termino),
    );
  }, [registros, filtro, termino]);

  function verEvidencia(r) {
    descargarArchivo(`/api/elegibilidad/${r.id}/evidencia`, `${r.tipo_evidencia === "carta" ? "carta" : "kardex"}-${r.id}-${r.periodo}`).catch(
      (e) => aviso.error(e.message),
    );
  }

  async function validar(id, estado, motivoTexto) {
    setProcesando(id);
    try {
      await api(`/api/elegibilidad/${id}`, { method: "PATCH", body: { estado, motivo: motivoTexto } });
      aviso.exito(estado === "elegible" ? "Alumno marcado como elegible." : "Alumno marcado como no elegible.");
      setConfirmandoElegible(null);
      setMotivoAbierto(null);
      setMotivo("");
      setErrorMotivo(null);
      cargar();
    } catch (err) {
      setConfirmandoElegible(null);
      aviso.error(err.message);
    } finally {
      setProcesando(null);
    }
  }

  function confirmarNoElegible(id) {
    if (!motivo.trim()) {
      setErrorMotivo("Escribe el motivo de la no elegibilidad.");
      return;
    }
    setErrorMotivo(null);
    validar(id, "no_elegible", motivo.trim());
  }

  return (
    <div className="min-w-0">
      <div className="flex items-center gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-sky-100 text-[#1878B6]">
          <IconoDocumento className="h-6 w-6" />
        </span>
        <div>
          <h2 className="text-xl font-bold text-slate-900">Elegibilidad para Trabajo Terminal</h2>
          <p className="mt-1 text-sm text-slate-600">
            {puedeValidar
              ? "Valida la evidencia que suben los alumnos"
              : soloLectura
                ? "Evidencia enviada por los alumnos para validar su elegibilidad"
                : "Carga el padrón de boletas y consulta la evidencia que suben los alumnos"}
          </p>
        </div>
      </div>

      <PanelPadron puedeCargar={puedeCargarPadron} onCargado={cargar} />

      <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Filtrar solicitudes de elegibilidad">
          {FILTROS.map((f) => (
            <button
              key={f.id}
              type="button"
              aria-pressed={filtro === f.id}
              onClick={() => setFiltro(f.id)}
              className={`min-h-11 rounded-full px-4 text-sm font-semibold transition ${claseFoco} ${
                filtro === f.id ? "bg-[#1878B6] text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"
              }`}
            >
              {f.etiqueta}
              {conteos && (
                <>
                  {" "}
                  <span className={filtro === f.id ? "text-white/85" : "text-slate-600"}>({conteos[f.id]})</span>
                </>
              )}
            </button>
          ))}
        </div>

        <div className="w-full min-w-0 sm:max-w-xs">
          <label htmlFor="elegibilidad-busqueda" className="mb-1 block text-xs font-semibold text-slate-700">
            Buscar por nombre o boleta
          </label>
          <input
            id="elegibilidad-busqueda"
            type="search"
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder="Ej. Diego o 2020630452"
            className={claseInput}
          />
        </div>
      </div>

      {errorCarga && (
        <div className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          <p role="alert">No se pudo cargar la lista. {errorCarga}</p>
          <button type="button" onClick={cargar} className={`mt-3 bg-white ${claseBotonSecundario}`}>
            Reintentar
          </button>
        </div>
      )}

      {cargando && !registros && (
        <div className="mt-6 space-y-2">
          {Array.from({ length: 3 }).map((_, i) => (
            <Esqueleto key={i} className="h-20 w-full" />
          ))}
        </div>
      )}

      {visibles && visibles.length === 0 && (
        <p className="mt-6 text-sm text-slate-600">
          {termino
            ? `No se encontraron solicitudes que coincidan con «${busqueda.trim()}».`
            : filtro === "pendiente" && registros.length > 0
              ? "No hay solicitudes pendientes. Puedes revisar las elegibles o no elegibles en los otros filtros."
              : "No hay solicitudes en este filtro."}
        </p>
      )}

      {visibles && visibles.length > 0 && (
        <div className="mt-6 space-y-3">
          {visibles.map((r) => {
            const estado = ESTADOS[r.estado];
            const enProceso = procesando === r.id;
            const idErrorMotivo = `motivo-error-${r.id}`;
            return (
              <div key={r.id} className="rounded-2xl border border-slate-200 bg-white p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-slate-800">{r.alumno.nombre}</span>
                      <Etiqueta variante={estado.variante}>{estado.etiqueta}</Etiqueta>
                      {COTEJO[r.padron?.estado] && (
                        <Etiqueta variante={COTEJO[r.padron.estado].variante}>{COTEJO[r.padron.estado].etiqueta}</Etiqueta>
                      )}
                      {r.alumno.procedencia === "externa" && <Etiqueta variante="info">Otra escuela</Etiqueta>}
                    </div>
                    <p className="mt-1 text-xs text-slate-600">
                      {[r.alumno.boleta ? `Boleta ${r.alumno.boleta}` : null, r.alumno.carrera, `Periodo ${r.periodo}`]
                        .filter(Boolean)
                        .join(" · ")}{" "}
                      · Enviado el {formatearFecha(r.creado_en)}
                    </p>
                    {r.padron?.estado === "coincide" && r.padron.nombre && (
                      <p className="mt-1 text-xs text-slate-600">Nombre en el padrón: {r.padron.nombre}</p>
                    )}
                    {r.estado !== "pendiente" && (
                      <p className="mt-1 text-xs text-slate-600">
                        Validado por {r.validado_por} el {formatearFecha(r.validado_en)}
                      </p>
                    )}
                    {r.motivo && <p className="mt-2 text-sm text-red-700"><span className="font-semibold">Motivo: </span>{r.motivo}</p>}
                  </div>
                  <div className="flex min-w-0 flex-wrap gap-2">
                    {r.tiene_evidencia && (
                      <button
                        type="button"
                        onClick={() => verEvidencia(r)}
                        className={claseBotonSecundario}
                      >
                        {r.tipo_evidencia === "carta" ? "Ver carta de participación" : "Ver kárdex"}
                      </button>
                    )}
                    {puedeValidar && r.estado === "pendiente" && (
                      <>
                        <button
                          type="button"
                          disabled={enProceso}
                          onClick={() => setConfirmandoElegible(r)}
                          className={`min-h-10 rounded-full bg-emerald-600 px-4 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-60 ${claseFoco}`}
                        >
                          Elegible
                        </button>
                        <button
                          type="button"
                          disabled={enProceso}
                          onClick={() => {
                            setMotivoAbierto(r.id);
                            setMotivo("");
                            setErrorMotivo(null);
                          }}
                          className={`min-h-10 rounded-full border border-red-200 px-4 text-sm font-semibold text-red-700 transition hover:bg-red-50 disabled:opacity-60 ${claseFoco}`}
                        >
                          No elegible
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {motivoAbierto === r.id && (
                  <div className="mt-4 rounded-xl border border-red-200 bg-red-50 p-3">
                    <label htmlFor={`motivo-no-elegible-${r.id}`} className="mb-1.5 block text-sm font-semibold text-red-800">
                      Motivo de la no elegibilidad
                    </label>
                    <textarea
                      id={`motivo-no-elegible-${r.id}`}
                      value={motivo}
                      onChange={(e) => {
                        setMotivo(e.target.value);
                        if (errorMotivo) setErrorMotivo(null);
                      }}
                      rows={2}
                      aria-invalid={Boolean(errorMotivo)}
                      aria-describedby={errorMotivo ? idErrorMotivo : undefined}
                      placeholder="Ej. Faltan 2 UA del nivel III"
                      className="w-full rounded-xl border border-red-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-red-400 focus:ring-4 focus:ring-red-100"
                    />
                    {errorMotivo && (
                      <p id={idErrorMotivo} role="alert" className="mt-1.5 text-sm text-red-700">
                        {errorMotivo}
                      </p>
                    )}
                    <div className="mt-2 flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={enProceso}
                        onClick={() => confirmarNoElegible(r.id)}
                        className={`min-h-10 rounded-full bg-red-600 px-4 text-sm font-semibold text-white transition hover:bg-red-700 disabled:opacity-60 ${claseFoco}`}
                      >
                        Confirmar
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setMotivoAbierto(null);
                          setErrorMotivo(null);
                        }}
                        className={`bg-white ${claseBotonSecundario}`}
                      >
                        Cancelar
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <DialogoConfirmacion
        abierto={Boolean(confirmandoElegible)}
        titulo="¿Marcar alumno como elegible?"
        descripcion={
          confirmandoElegible
            ? `Vas a marcar a ${confirmandoElegible.alumno.nombre} como elegible para el periodo ${confirmandoElegible.periodo}. Podrá registrar su protocolo de Trabajo Terminal; cualquier cambio posterior solo podrá hacerse mediante el flujo de validación vigente.`
            : undefined
        }
        etiquetaConfirmar="Marcar elegible"
        cargando={Boolean(confirmandoElegible && procesando === confirmandoElegible.id)}
        onConfirmar={() => validar(confirmandoElegible.id, "elegible")}
        onCancelar={() => !procesando && setConfirmandoElegible(null)}
      />
    </div>
  );
}
