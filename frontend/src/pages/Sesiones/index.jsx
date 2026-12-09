import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import Esqueleto from "../../components/ui/Esqueleto";
import Etiqueta from "../../components/ui/Etiqueta";
import Pestanas, { usePestanaUrl } from "../../components/ui/Pestanas";
import { useAviso } from "../../components/ui/Avisos";
import { IconoCalendario } from "../../components/iconos";
import { api } from "../../lib/api";
import { ROLES_GESTION, tieneRol } from "../../lib/roles";
import {
  claseBotonPrimario,
  claseBotonSecundario,
  claseFoco,
  claseInput,
  claseLabel,
  claseTarjeta,
} from "./estilos";
import {
  ESTADOS_ACUERDO,
  ESTADOS_SESION,
  TIPOS_SESION,
  estaVencido,
  formatearDia,
  formatearFechaHora,
} from "./formato";

const PESTANAS = [
  { id: "sesiones", etiqueta: "Sesiones" },
  { id: "acuerdos", etiqueta: "Acuerdos" },
];

function FormularioConvocatoria({ onCancelar }) {
  const aviso = useAviso();
  const navigate = useNavigate();
  const fechaInputRef = useRef(null);
  const [tipo, setTipo] = useState("ordinaria");
  const [fechaHora, setFechaHora] = useState("");
  const [errorFecha, setErrorFecha] = useState(null);
  const [lugar, setLugar] = useState("");
  const [orden, setOrden] = useState("");
  const [enviando, setEnviando] = useState(false);

  async function enviar(e) {
    e.preventDefault();
    if (!fechaHora) {
      setErrorFecha("Indica la fecha y la hora de la sesión.");
      fechaInputRef.current?.focus();
      return;
    }
    const fecha = new Date(fechaHora);
    if (Number.isNaN(fecha.getTime())) {
      setErrorFecha("La fecha y la hora no tienen un formato válido.");
      fechaInputRef.current?.focus();
      return;
    }
    setErrorFecha(null);
    setEnviando(true);
    try {
      const creada = await api("/api/sesiones", {
        method: "POST",
        body: {
          tipo,
          fecha_hora: fecha.toISOString(),
          lugar: lugar.trim() || undefined,
          orden_del_dia: orden.trim() || undefined,
        },
      });
      aviso.exito("Sesión creada con la lista de integrantes.");
      navigate(`/panel/sesiones/${creada.id}`);
    } catch (err) {
      aviso.error(err.message);
      setEnviando(false);
    }
  }

  return (
    <form
      onSubmit={enviar}
      noValidate
      aria-label="Convocar sesión"
      className={`mt-6 ${claseTarjeta} ${enviando ? "opacity-70" : ""}`}
    >
      <h2 className="text-base font-bold text-slate-800">Convocar sesión</h2>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <div className="min-w-0">
          <label htmlFor="convocatoria-fecha-hora" className={claseLabel}>
            Fecha y hora <span className="font-normal text-slate-600">(obligatorio)</span>
          </label>
          <input
            ref={fechaInputRef}
            id="convocatoria-fecha-hora"
            type="datetime-local"
            value={fechaHora}
            onChange={(e) => {
              setFechaHora(e.target.value);
              if (errorFecha) setErrorFecha(null);
            }}
            aria-invalid={errorFecha ? "true" : undefined}
            aria-describedby={
              errorFecha
                ? "convocatoria-fecha-ayuda convocatoria-fecha-error"
                : "convocatoria-fecha-ayuda"
            }
            disabled={enviando}
            className={`${claseInput} ${errorFecha ? "border-rose-400 focus:border-rose-600 focus:ring-rose-100" : ""}`}
          />
          <p id="convocatoria-fecha-ayuda" className="mt-1.5 text-xs text-slate-600">
            Se permiten fechas pasadas para capturar sesiones que ya ocurrieron.
          </p>
          {errorFecha && (
            <p id="convocatoria-fecha-error" role="alert" className="mt-1.5 text-sm font-medium text-rose-700">
              {errorFecha}
            </p>
          )}
        </div>
        <div className="min-w-0">
          <label htmlFor="convocatoria-tipo" className={claseLabel}>
            Tipo <span className="font-normal text-slate-600">(opcional)</span>
          </label>
          <select
            id="convocatoria-tipo"
            value={tipo}
            onChange={(e) => setTipo(e.target.value)}
            disabled={enviando}
            className={claseInput}
          >
            {Object.entries(TIPOS_SESION).map(([valor, etiqueta]) => (
              <option key={valor} value={valor}>
                {etiqueta}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="mt-4">
        <label htmlFor="convocatoria-lugar" className={claseLabel}>
          Lugar <span className="font-normal text-slate-600">(opcional)</span>
        </label>
        <input
          id="convocatoria-lugar"
          type="text"
          value={lugar}
          onChange={(e) => setLugar(e.target.value)}
          maxLength={200}
          disabled={enviando}
          className={claseInput}
        />
      </div>
      <div className="mt-4">
        <label htmlFor="convocatoria-orden" className={claseLabel}>
          Orden del día <span className="font-normal text-slate-600">(opcional)</span>
        </label>
        <textarea
          id="convocatoria-orden"
          value={orden}
          onChange={(e) => setOrden(e.target.value)}
          rows={4}
          maxLength={5000}
          disabled={enviando}
          className={claseInput}
        />
      </div>
      <p className="mt-3 text-xs text-slate-600">
        Al crearla se copian los Presidentes de Academia, los expresidentes inmediatos y los integrantes que agregaste
        en la sesión anterior.
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="submit" disabled={enviando} className={claseBotonPrimario}>
          {enviando ? "Creando…" : "Crear sesión"}
        </button>
        <button type="button" onClick={onCancelar} disabled={enviando} className={claseBotonSecundario}>
          Cancelar
        </button>
      </div>
    </form>
  );
}

function ListaSesiones({ sesiones, puedeGestionar, convocando, onConvocar }) {
  if (sesiones.length === 0) {
    if (!puedeGestionar) {
      return <p className="mt-6 text-sm text-slate-600">Todavía no hay sesiones registradas.</p>;
    }
    return (
      <div className={`mt-6 ${claseTarjeta} text-center`}>
        <p className="text-sm font-semibold text-slate-800">Todavía no hay sesiones registradas.</p>
        <p className="mt-1 text-sm text-slate-600">
          Convoca la primera sesión para llevar el seguimiento de asistencia, acuerdos y minutas.
        </p>
        {!convocando && (
          <button type="button" onClick={onConvocar} className={`mt-4 ${claseBotonPrimario}`}>
            Convocar sesión
          </button>
        )}
      </div>
    );
  }
  return (
    <ul className="mt-6 space-y-3">
      {sesiones.map((s) => {
        const estado = ESTADOS_SESION[s.estado];
        return (
          <li key={s.id}>
            <Link
              to={`/panel/sesiones/${s.id}`}
              className={`block ${claseTarjeta} outline-none transition hover:border-blue-300 hover:shadow-sm ${claseFoco}`}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <p className="break-words font-semibold text-slate-800">
                    Sesión {TIPOS_SESION[s.tipo].toLowerCase()} · {formatearFechaHora(s.fecha_hora)}
                  </p>
                  {s.lugar && <p className="mt-1 break-words text-sm text-slate-600">{s.lugar}</p>}
                  <p className="mt-1 text-xs text-slate-600">
                    {s.estado === "realizada"
                      ? `${s.asistieron} de ${s.total_asistentes} integrantes presentes`
                      : `${s.total_asistentes} integrantes convocados`}
                    {` · ${s.total_acuerdos} ${s.total_acuerdos === 1 ? "acuerdo" : "acuerdos"}`}
                    {s.acuerdos_abiertos > 0 && ` (${s.acuerdos_abiertos} abiertos)`}
                    {s.tiene_minuta && " · con minuta"}
                  </p>
                </div>
                <Etiqueta variante={estado.variante}>{estado.etiqueta}</Etiqueta>
              </div>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

const FILTROS_ACUERDO = [
  { valor: "abiertos", etiqueta: "Abiertos" },
  { valor: "cumplido", etiqueta: "Cumplidos" },
  { valor: "cancelado", etiqueta: "Cancelados" },
  { valor: "", etiqueta: "Todos" },
];

function ListaAcuerdos() {
  const [filtro, setFiltro] = useState("abiertos");
  const [acuerdos, setAcuerdos] = useState(null);
  const [errorCarga, setErrorCarga] = useState(null);
  const [intentos, setIntentos] = useState(0);

  useEffect(() => {
    let vivo = true;
    api(`/api/sesiones/acuerdos${filtro ? `?estado=${filtro}` : ""}`)
      .then((datos) => {
        if (vivo) setAcuerdos(Array.isArray(datos) ? datos : []);
      })
      .catch((e) => {
        if (vivo) setErrorCarga(e.message);
      });
    return () => {
      vivo = false;
    };
  }, [filtro, intentos]);

  function cambiarFiltro(valor) {
    setAcuerdos(null);
    setErrorCarga(null);
    setFiltro(valor);
  }

  function reintentar() {
    setAcuerdos(null);
    setErrorCarga(null);
    setIntentos((n) => n + 1);
  }

  return (
    <div className="mt-6">
      <label className="block max-w-xs">
        <span className={claseLabel}>Mostrar</span>
        <select value={filtro} onChange={(e) => cambiarFiltro(e.target.value)} className={claseInput}>
          {FILTROS_ACUERDO.map((f) => (
            <option key={f.valor} value={f.valor}>
              {f.etiqueta}
            </option>
          ))}
        </select>
      </label>

      {errorCarga && (
        <div
          role="alert"
          className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700"
        >
          <p className="min-w-0 flex-1">No se pudieron cargar los acuerdos. {errorCarga}</p>
          <button
            type="button"
            onClick={reintentar}
            className={`${claseBotonSecundario} border-red-200 bg-white text-red-700 hover:bg-red-100`}
          >
            Reintentar
          </button>
        </div>
      )}
      {!acuerdos && !errorCarga && <Esqueleto className="mt-4 h-24 w-full" />}
      {acuerdos && acuerdos.length === 0 && (
        <p className="mt-4 text-sm text-slate-600">
          {filtro === "abiertos" ? "No hay acuerdos abiertos." : "No hay acuerdos en este filtro."}
        </p>
      )}
      {acuerdos && acuerdos.length > 0 && (
        <ul className="mt-4 space-y-3">
          {acuerdos.map((a) => {
            const estado = ESTADOS_ACUERDO[a.estado];
            return (
              <li key={a.id} className={claseTarjeta}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <p className="min-w-0 flex-1 break-words whitespace-pre-line text-sm text-slate-800">
                    <span className="font-semibold">Acuerdo {a.numero}. </span>
                    {a.descripcion}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {estaVencido(a) && <Etiqueta variante="peligro">Vencido</Etiqueta>}
                    <Etiqueta variante={estado.variante}>{estado.etiqueta}</Etiqueta>
                  </div>
                </div>
                <p className="mt-2 break-words text-xs text-slate-600">
                  <Link
                    to={`/panel/sesiones/${a.sesion.id}`}
                    className={`rounded font-semibold text-[#1878B6] hover:underline ${claseFoco}`}
                  >
                    Sesión del {formatearFechaHora(a.sesion.fecha_hora)}
                  </Link>
                  {a.responsable && ` · Responsable: ${a.responsable}`}
                  {a.fecha_compromiso && ` · Compromiso: ${formatearDia(a.fecha_compromiso)}`}
                  {a.protocolo && ` · Protocolo: ${a.protocolo.titulo}`}
                </p>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export default function SesionesPage({ actor }) {
  const puedeGestionar = tieneRol(actor, ...ROLES_GESTION);
  const [activa, cambiar] = usePestanaUrl(PESTANAS);
  const [sesiones, setSesiones] = useState(null);
  const [errorCarga, setErrorCarga] = useState(null);
  const [convocando, setConvocando] = useState(false);

  const cargar = useCallback(() => {
    setSesiones(null);
    setErrorCarga(null);
    api("/api/sesiones")
      .then((datos) => setSesiones(Array.isArray(datos) ? datos : []))
      .catch((e) => setErrorCarga(e.message));
  }, []);

  useEffect(() => {
    cargar();
  }, [cargar]);

  return (
    <div className="min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-sky-100 text-[#1878B6]">
            <IconoCalendario className="h-6 w-6" />
          </span>
          <div>
            <h1 className="text-2xl font-bold text-slate-900">Sesiones CATT</h1>
            <p className="mt-1 text-sm text-slate-600">Convocatorias, asistencia, acuerdos y minutas</p>
          </div>
        </div>
        {puedeGestionar && !convocando && !(activa === "sesiones" && sesiones?.length === 0) && (
          <button type="button" onClick={() => setConvocando(true)} className={claseBotonPrimario}>
            Convocar sesión
          </button>
        )}
      </div>

      {convocando && <FormularioConvocatoria onCancelar={() => setConvocando(false)} />}

      <div className="mt-6">
        <Pestanas pestanas={PESTANAS} activa={activa} onCambiar={cambiar} idBase="sesiones" />
        <div role="tabpanel" id={`sesiones-panel-${activa}`} aria-labelledby={`sesiones-tab-${activa}`}>
          {activa === "sesiones" && (
            <>
              {errorCarga && (
                <div
                  role="alert"
                  className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700"
                >
                  <p className="min-w-0 flex-1">No se pudieron cargar las sesiones. {errorCarga}</p>
                  <button
                    type="button"
                    onClick={cargar}
                    className={`${claseBotonSecundario} border-red-200 bg-white text-red-700 hover:bg-red-100`}
                  >
                    Reintentar
                  </button>
                </div>
              )}
              {!sesiones && !errorCarga && <Esqueleto className="mt-6 h-24 w-full" />}
              {sesiones && (
                <ListaSesiones
                  sesiones={sesiones}
                  puedeGestionar={puedeGestionar}
                  convocando={convocando}
                  onConvocar={() => setConvocando(true)}
                />
              )}
            </>
          )}
          {activa === "acuerdos" && <ListaAcuerdos />}
        </div>
      </div>
    </div>
  );
}
