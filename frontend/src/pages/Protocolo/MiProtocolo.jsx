import { useCallback, useEffect, useRef, useState } from "react";
import DialogoConfirmacion from "../../components/ui/DialogoConfirmacion";
import Esqueleto from "../../components/ui/Esqueleto";
import Etiqueta from "../../components/ui/Etiqueta";
import { useAviso } from "../../components/ui/Avisos";
import { IconoDocumento } from "../../components/iconos";
import { api } from "../../lib/api";
import { nombreDirector } from "../../lib/directores";
import { integrantesDe } from "../../lib/integrantes";
import Integrantes from "./Integrantes";
import { claseArchivo, claseBotonPrimario, claseBotonSecundario, claseInput, claseLabel } from "./estilos";
import { ObservacionesAnteriores, Versiones } from "./Rondas";

const ESTADOS = {
  registrado: {
    etiqueta: "Registrado",
    variante: "info",
    titulo: "Tu protocolo está registrado",
    texto: "La CATT lo turnará a una Academia para que se asignen los sinodales.",
  },
  en_evaluacion: {
    etiqueta: "En evaluación",
    variante: "alerta",
    titulo: "Tu protocolo está en evaluación",
    texto: "Los sinodales lo están evaluando. Aquí verás el dictamen cuando haya uno.",
  },
  aprobado: {
    etiqueta: "Aprobado",
    variante: "exito",
    titulo: "Tu protocolo fue aprobado",
    texto: "Los 3 sinodales lo aprobaron. Puedes continuar con tu Trabajo Terminal.",
  },
  no_aprobado: {
    etiqueta: "No aprobado",
    variante: "peligro",
    titulo: "Tu protocolo no fue aprobado",
    texto: "Un sinodal lo evaluó como no aprobado. Revisa las observaciones.",
  },
  baja: {
    etiqueta: "Baja",
    variante: "peligro",
    titulo: "Tu protocolo causó baja",
    texto:
      "Después de corregirlo y reenviarlo volvió a ser evaluado como no aprobado, así que se dio de baja. Podrás registrar un protocolo nuevo en el siguiente periodo de registro que publique la CATT.",
  },
};

// Ronda 2 en evaluación: ya se corrigió y reenvió (HU-23).
const SEGUNDA_EVALUACION = {
  etiqueta: "Segunda evaluación",
  variante: "alerta",
  titulo: "Tu protocolo corregido está en su segunda evaluación",
  texto:
    "Vuelven a evaluarlo los sinodales que no lo habían aprobado; quienes lo aprobaron conservan su aprobación. Si sale no aprobado otra vez, el protocolo causa baja.",
};

const MAX_RESUMEN = 5000;
// Mismo texto que el 409 del backend: si hay una solicitud de cambio de título
// pendiente, al aprobarse reiniciaría todas las evaluaciones.
const AVISO_TITULO_PENDIENTE =
  "Tienes una solicitud de cambio de título pendiente; la CATT debe resolverla antes de reenviar.";
const TAMANO_MAXIMO = 10 * 1024 * 1024;

// HU-23: el responsable corrige el resumen y/o sube el protocolo corregido y
// lo reenvía una sola vez. El título no se cambia aquí.
function FormularioReenvio({ protocolo, onReenviado }) {
  const aviso = useAviso();
  const entrada = useRef(null);
  const [resumen, setResumen] = useState(protocolo.resumen ?? "");
  const [archivo, setArchivo] = useState(null);
  const [error, setError] = useState(null);
  const [confirmando, setConfirmando] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const idBase = `reenvio-${protocolo.id}`;

  function revisar(e) {
    e.preventDefault();
    const cambioResumen = resumen.trim() !== "" && resumen.trim() !== (protocolo.resumen ?? "").trim();
    if (!cambioResumen && !archivo) {
      return setError("Corrige el resumen o adjunta el protocolo corregido para reenviarlo.");
    }
    if (resumen.trim().length > MAX_RESUMEN) {
      return setError(`El resumen no puede pasar de ${MAX_RESUMEN} caracteres.`);
    }
    if (archivo && archivo.type !== "application/pdf") return setError("El protocolo corregido debe ser un PDF.");
    if (archivo && archivo.size > TAMANO_MAXIMO) return setError("El archivo no puede pasar de 10 MB.");
    setError(null);
    setConfirmando(true);
  }

  async function reenviar() {
    setEnviando(true);
    try {
      const cuerpo = new FormData();
      const cambioResumen = resumen.trim() !== (protocolo.resumen ?? "").trim();
      if (cambioResumen && resumen.trim()) cuerpo.append("resumen", resumen.trim());
      if (archivo) cuerpo.append("archivo", archivo);
      await api(`/api/protocolos/${protocolo.id}/reenvio`, { method: "POST", body: cuerpo });
      setConfirmando(false);
      aviso.exito("Protocolo reenviado. Vuelve a evaluación con los mismos sinodales.");
      onReenviado();
    } catch (err) {
      setConfirmando(false);
      aviso.error(err.message);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <form onSubmit={revisar} noValidate className="mt-4 space-y-4">
      <div>
        <label htmlFor={`${idBase}-resumen`} className={claseLabel}>
          Resumen u objetivo corregido
        </label>
        <textarea
          id={`${idBase}-resumen`}
          value={resumen}
          onChange={(e) => {
            setError(null);
            setResumen(e.target.value);
          }}
          rows={5}
          maxLength={MAX_RESUMEN}
          disabled={enviando}
          className={claseInput}
        />
      </div>
      <div>
        <label htmlFor={`${idBase}-archivo`} className={claseLabel}>
          Protocolo corregido (PDF, opcional)
        </label>
        <input
          ref={entrada}
          id={`${idBase}-archivo`}
          type="file"
          accept="application/pdf,.pdf"
          disabled={enviando}
          onChange={(e) => {
            setError(null);
            setArchivo(e.target.files?.[0] ?? null);
          }}
          className={claseArchivo}
        />
        <p className="mt-1.5 text-xs text-slate-500">
          Máximo 10 MB. El título no se cambia aquí: si necesitas cambiarlo, haz una solicitud de cambio de título.
        </p>
      </div>
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
      <button type="submit" disabled={enviando} className={claseBotonPrimario}>
        Reenviar protocolo
      </button>

      <DialogoConfirmacion
        abierto={confirmando}
        titulo="¿Reenviar tu protocolo corregido?"
        descripcion="Solo vuelven a evaluarlo los sinodales que no lo aprobaron (y quien aún no lo evaluaba); quienes lo aprobaron conservan su aprobación. Es tu última oportunidad: si vuelve a salir no aprobado, el protocolo causa baja."
        etiquetaConfirmar="Reenviar"
        cargando={enviando}
        onConfirmar={reenviar}
        onCancelar={() => !enviando && setConfirmando(false)}
      />
    </form>
  );
}

const DICTAMEN = {
  aprobado: "Aprobado",
  no_aprobado: "No aprobado",
};

// `onSalir` avisa a la pantalla cuando el alumno se sale del equipo, para que
// las demás secciones recarguen.
// `onReenviado` hace lo mismo cuando reenvía su protocolo corregido (HU-23).
export default function MiProtocolo({ actor, onSalir, onReenviado }) {
  const aviso = useAviso();
  const [protocolos, setProtocolos] = useState(null);
  const [solicitudesTitulo, setSolicitudesTitulo] = useState([]);
  const [errorCarga, setErrorCarga] = useState(null);
  const [confirmarSalir, setConfirmarSalir] = useState(false);
  const [saliendo, setSaliendo] = useState(false);

  const cargar = useCallback(() => {
    setErrorCarga(null);
    Promise.all([api("/api/protocolos/mio"), api("/api/cambios-titulo/mias")])
      .then(([data, mias]) => {
        setProtocolos(Array.isArray(data) ? data : []);
        setSolicitudesTitulo(Array.isArray(mias) ? mias : []);
      })
      .catch((e) => setErrorCarga(e.message));
  }, []);

  useEffect(() => {
    cargar();
  }, [cargar]);

  if (errorCarga) {
    return (
      <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
        <p role="alert">No se pudo cargar tu protocolo. {errorCarga}</p>
        <button type="button" onClick={cargar} className={`mt-3 bg-white ${claseBotonSecundario}`}>
          Reintentar
        </button>
      </div>
    );
  }
  if (!protocolos) return <Esqueleto className="h-32 w-full" />;
  if (protocolos.length === 0) return null;

  const actual = protocolos[0];
  const segunda = actual.ronda === 2 && actual.estado === "en_evaluacion";
  const estado = segunda
    ? SEGUNDA_EVALUACION
    : (ESTADOS[actual.estado] ?? { etiqueta: actual.estado, variante: "neutro", titulo: actual.titulo, texto: "" });
  // HU-23: uno no aprobado en la ronda 1 se puede corregir y reenviar una vez.
  const corregible = actual.estado === "no_aprobado" && actual.ronda === 1;
  const rechazos = actual.observaciones.filter((o) => o.dictamen === "no_aprobado");
  const tituloPendiente = solicitudesTitulo.some((s) => s.estado === "pendiente" && s.protocolo?.id === actual.id);
  const evaluaron = actual.sinodales.filter((s) => s.evaluo).length;
  const equipo = integrantesDe(actual);
  const responsable = actual.alumno;
  const soyResponsable = responsable.id === actor?.id;
  // Al registrar, el responsable agrega a sus compañeros sin que confirmen:
  // mientras no empiece la evaluación, cualquiera de ellos puede salirse.
  const puedeSalir = !soyResponsable && actual.estado === "registrado";

  async function salirDelEquipo() {
    setSaliendo(true);
    try {
      await api(`/api/protocolos/${actual.id}/integrantes/yo`, { method: "DELETE" });
      setConfirmarSalir(false);
      aviso.exito("Saliste del equipo. Ya puedes registrar tu propio protocolo o unirte a otro.");
      cargar();
      onSalir?.();
    } catch (e) {
      aviso.error(e.message);
    } finally {
      setSaliendo(false);
    }
  }

  return (
    <section aria-labelledby="mi-protocolo" className="min-w-0">
      <div className="flex items-center gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-sky-100 text-[#1878B6]">
          <IconoDocumento className="h-6 w-6" />
        </span>
        <div>
          <h2 id="mi-protocolo" className="text-2xl font-bold text-slate-900">
            Mi protocolo
          </h2>
          <p className="mt-1 text-sm text-slate-500">Estado y dictamen de tu protocolo de Trabajo Terminal</p>
        </div>
      </div>

      <div className="mt-4 rounded-2xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="font-semibold text-slate-800">{actual.titulo}</p>
            <p className="mt-1 text-xs text-slate-500">
              {actual.academia ? actual.academia.nombre : "Aún sin Academia asignada"}
              {actual.directores.length > 0 ? ` · Director: ${actual.directores.map(nombreDirector).join(" · ")}` : ""}
            </p>
          </div>
          <Etiqueta variante={estado.variante}>{estado.etiqueta}</Etiqueta>
        </div>

        {equipo.length > 1 && (
          <div className="mt-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Equipo ({equipo.length} alumnos)
            </p>
            <Integrantes protocolo={actual} className="mt-1" />
            <p className="mt-1 text-xs text-slate-500">
              {soyResponsable
                ? "Eres el responsable: registras el protocolo y envías las solicitudes del equipo."
                : `El responsable del equipo es ${responsable.nombre}; solo él envía las solicitudes.`}
            </p>
            {puedeSalir && (
              <button
                type="button"
                onClick={() => setConfirmarSalir(true)}
                className="mt-2 text-xs font-semibold text-red-700 underline-offset-2 hover:underline"
              >
                Salirme del equipo
              </button>
            )}
          </div>
        )}

        <p className="mt-3 text-sm font-semibold text-slate-800">{estado.titulo}</p>
        <p className="mt-1 text-sm text-slate-600">{estado.texto}</p>

        {actual.estado === "en_evaluacion" && actual.sinodales.length > 0 && (
          <p className="mt-2 text-xs text-slate-500">
            {evaluaron} de {actual.sinodales.length} sinodales han entregado su evaluación
          </p>
        )}

        {!corregible && actual.observaciones.length > 0 && (
          <div className="mt-3 rounded-xl bg-slate-50 p-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Observaciones de los sinodales
            </p>
            <ul className="mt-2 space-y-2">
              {actual.observaciones.map((o, i) => (
                <li key={i} className="text-sm text-slate-700">
                  <span className="font-semibold">{o.sinodal}</span>
                  <span className="text-slate-500"> ({DICTAMEN[o.dictamen] ?? o.dictamen}): </span>
                  {o.observaciones}
                </li>
              ))}
            </ul>
          </div>
        )}

        {actual.ronda === 2 && (
          <>
            <ObservacionesAnteriores observaciones={actual.observaciones_anteriores} />
            <Versiones protocolo={actual} />
          </>
        )}
      </div>

      {corregible && (
        <div className="mt-4 rounded-2xl border border-amber-200 bg-amber-50/60 p-4">
          <h3 className="text-base font-bold text-slate-900">Corrige y reenvía tu protocolo</h3>
          <p className="mt-1 text-sm text-slate-600">
            Puedes corregirlo y reenviarlo una sola vez. Solo vuelven a evaluarlo los sinodales que no lo aprobaron;
            si sale no aprobado otra vez, el protocolo causa baja.
          </p>
          {rechazos.length > 0 && (
            <div className="mt-3 rounded-xl bg-white p-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Lo que debes corregir</p>
              <ul className="mt-2 space-y-2">
                {rechazos.map((o, i) => (
                  <li key={i} className="text-sm text-slate-700">
                    <span className="font-semibold">{o.sinodal}</span>
                    <span className="text-slate-500"> (No aprobado): </span>
                    <span className="whitespace-pre-line">{o.observaciones}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {soyResponsable && tituloPendiente ? (
            <p className="mt-3 rounded-xl bg-white p-3 text-sm font-medium text-amber-900 ring-1 ring-amber-200">
              {AVISO_TITULO_PENDIENTE}
            </p>
          ) : soyResponsable ? (
            <FormularioReenvio
              protocolo={actual}
              onReenviado={() => (onReenviado ? onReenviado() : cargar())}
            />
          ) : (
            <p className="mt-3 text-sm text-slate-600">
              Solo el responsable del equipo, {responsable.nombre}, puede corregir y reenviar el protocolo.
            </p>
          )}
        </div>
      )}

      <DialogoConfirmacion
        abierto={confirmarSalir}
        nivel="simple"
        titulo="Salirme del equipo"
        descripcion={`Dejarás de ser integrante de "${actual.titulo}". No podrás volver a este equipo.`}
        etiquetaConfirmar="Salirme del equipo"
        colorConfirmar="bg-red-600 hover:bg-red-700"
        cargando={saliendo}
        onConfirmar={salirDelEquipo}
        onCancelar={() => !saliendo && setConfirmarSalir(false)}
      />
    </section>
  );
}
