import { useCallback, useMemo, useState } from "react";
import { IconoDocumento } from "../../components/iconos";
import Etiqueta from "../../components/ui/Etiqueta";
import Pestanas, { usePestanaUrl } from "../../components/ui/Pestanas";
import SeccionProximamente from "../Panel/SeccionProximamente";
import { ADMIN_Y_CATT } from "../../routes/secciones";
import { tieneRol } from "../../lib/roles";
import CambioDirector from "./CambioDirector";
import CambioTitulo from "./CambioTitulo";
import { claseIconoSecundario, claseTituloSecundario } from "./estilos";
import MiProtocolo from "./MiProtocolo";
import RegistroProtocolo from "./RegistroProtocolo";
import VistaAlumno from "./VistaAlumno";
import VistaCambiosDirector from "./VistaCambiosDirector";
import VistaCambiosTitulo from "./VistaCambiosTitulo";
import VistaDirector from "./VistaDirector";
import VistaDocente from "./VistaDocente";
import VistaSinodal from "./VistaSinodal";
import VistaSinodalesPresidente from "./VistaSinodalesPresidente";
import VistaTurnar from "./VistaTurnar";
import VistaValidacion from "./VistaValidacion";

const DESCRIPCION_PROXIMAMENTE =
  "Esta sección estará disponible en un próximo sprint. Ya está conectada al panel: cuando se implemente aparecerá aquí sin tocar el layout.";

function VistaPersonal({ actor, esDirector }) {
  const esEjecutivo = tieneRol(actor, "catt_ejecutivo");
  const esPresidente = tieneRol(actor, "presidente_academia");
  const soloLectura = !tieneRol(actor, "catt_ejecutivo", "catt_auxiliar", "presidente_academia") && !esDirector;
  const [conteos, setConteos] = useState({});

  const actualizarConteo = useCallback((id, total) => {
    setConteos((prev) => (prev[id] === total ? prev : { ...prev, [id]: total }));
  }, []);

  const reportar = useMemo(
    () => ({
      elegibilidad: (n) => actualizarConteo("elegibilidad", n),
      turnar: (n) => actualizarConteo("turnar", n),
      "cambios-director": (n) => actualizarConteo("cambios-director", n),
      "cambios-titulo": (n) => actualizarConteo("cambios-titulo", n),
      academia: (n) => actualizarConteo("academia", n),
      evaluar: (n) => actualizarConteo("evaluar", n),
      dirijo: (n) => actualizarConteo("dirijo", n),
    }),
    [actualizarConteo],
  );

  const pestanas = [
    { id: "elegibilidad", etiqueta: "Elegibilidad", contador: conteos.elegibilidad || null },
    ...(esEjecutivo ? [{ id: "turnar", etiqueta: "Por turnar", contador: conteos.turnar || null }] : []),
    { id: "cambios-director", etiqueta: "Cambios de director", contador: conteos["cambios-director"] || null },
    { id: "cambios-titulo", etiqueta: "Cambios de título", contador: conteos["cambios-titulo"] || null },
    ...(esPresidente ? [{ id: "academia", etiqueta: "Sinodales", contador: conteos.academia || null }] : []),
    ...(esDirector
      ? [
          { id: "evaluar", etiqueta: "Por evaluar", contador: conteos.evaluar || null },
          { id: "dirijo", etiqueta: "Que dirijo", contador: conteos.dirijo || null },
        ]
      : []),
  ];

  const [activa, cambiar] = usePestanaUrl(pestanas);

  return (
    <div className="min-w-0 space-y-6">
      <div className="flex items-center gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-sky-100 text-[#1878B6]">
          <IconoDocumento className="h-6 w-6" />
        </span>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold text-slate-900">Protocolos</h1>
            {soloLectura && <Etiqueta variante="neutro">Solo lectura</Etiqueta>}
          </div>
          <p className="mt-1 text-sm text-slate-600">
            {soloLectura
              ? "Consulta de elegibilidad y solicitudes de cambio de los alumnos"
              : esDirector
                ? "Gestiona los trámites de la CATT y los protocolos en los que participas como docente"
                : "Gestiona la elegibilidad, el turnado y las solicitudes de cambio de los alumnos"}
          </p>
        </div>
      </div>

      <div>
        <Pestanas pestanas={pestanas} activa={activa} onCambiar={cambiar} idBase="protocolos" />

        <div
          role="tabpanel"
          id="protocolos-panel-elegibilidad"
          aria-labelledby="protocolos-tab-elegibilidad"
          hidden={activa !== "elegibilidad"}
          className="pt-6"
        >
          <VistaValidacion actor={actor} soloLectura={soloLectura} onContar={reportar.elegibilidad} />
        </div>

        {esEjecutivo && (
          <div
            role="tabpanel"
            id="protocolos-panel-turnar"
            aria-labelledby="protocolos-tab-turnar"
            hidden={activa !== "turnar"}
            className="pt-6"
          >
            <VistaTurnar onContar={reportar.turnar} />
          </div>
        )}

        <div
          role="tabpanel"
          id="protocolos-panel-cambios-director"
          aria-labelledby="protocolos-tab-cambios-director"
          hidden={activa !== "cambios-director"}
          className="pt-6"
        >
          <VistaCambiosDirector actor={actor} onContar={reportar["cambios-director"]} />
        </div>

        <div
          role="tabpanel"
          id="protocolos-panel-cambios-titulo"
          aria-labelledby="protocolos-tab-cambios-titulo"
          hidden={activa !== "cambios-titulo"}
          className="pt-6"
        >
          <VistaCambiosTitulo actor={actor} onContar={reportar["cambios-titulo"]} />
        </div>

        {esPresidente && (
          <div
            role="tabpanel"
            id="protocolos-panel-academia"
            aria-labelledby="protocolos-tab-academia"
            hidden={activa !== "academia"}
            className="pt-6"
          >
            <VistaSinodalesPresidente actor={actor} encabezado={false} onContar={reportar.academia} />
          </div>
        )}

        {esDirector && (
          <>
            <div
              role="tabpanel"
              id="protocolos-panel-evaluar"
              aria-labelledby="protocolos-tab-evaluar"
              hidden={activa !== "evaluar"}
              className="pt-6"
            >
              <VistaSinodal encabezado={false} activo={activa === "evaluar"} onContar={reportar.evaluar} />
            </div>
            <div
              role="tabpanel"
              id="protocolos-panel-dirijo"
              aria-labelledby="protocolos-tab-dirijo"
              hidden={activa !== "dirijo"}
              className="pt-6"
            >
              <VistaDirector encabezado={false} activo={activa === "dirijo"} onContar={reportar.dirijo} />
            </div>
          </>
        )}
      </div>
    </div>
  );
}

// Pantalla "Protocolo" del panel: hoy cubre HU-12 (el alumno sube evidencia
// de requisitos para TT), HU-13 (la CATT la valida), HU-21 (el sinodal
// evalúa), HU-22 (alumno y director ven el dictamen), HU-24 (cambio de
// director), el cambio de título y HU-25 (el director consulta los protocolos que
// dirige). El alumno también registra su protocolo (HU-18), con directores
// docentes o un director externo.
export default function ProtocoloPage({ actor }) {
  // Cambia cuando el alumno registra su protocolo, se sale de su equipo o sube
  // evidencia de elegibilidad, para recargar las secciones que dependen de eso.
  const [version, setVersion] = useState(0);
  const [protocoloActual, setProtocoloActual] = useState(undefined);
  const [estadoElegibilidad, setEstadoElegibilidad] = useState(undefined);

  const onProtocoloCargado = useCallback((protocolo, elegibilidad) => {
    setProtocoloActual(protocolo);
    setEstadoElegibilidad(elegibilidad);
  }, []);

  if (tieneRol(actor, "alumno")) {
    const soyResponsable = Boolean(protocoloActual && protocoloActual.alumno?.id === actor?.id);
    const esNoAprobadoR1 = soyResponsable && protocoloActual.estado === "no_aprobado" && protocoloActual.ronda === 1;
    const admiteOtrasSolicitudes =
      soyResponsable && ["registrado", "en_evaluacion", "aprobado"].includes(protocoloActual.estado);
    const sinProtocoloElegible = protocoloActual === null && estadoElegibilidad === "elegible";
    const sinProtocoloSinElegibilidad = protocoloActual === null && estadoElegibilidad !== "elegible";
    const mostrarElegibilidad =
      protocoloActual !== undefined &&
      !sinProtocoloElegible &&
      protocoloActual?.estado !== "aprobado" &&
      protocoloActual?.estado !== "baja";

    return (
      <div className="space-y-8">
        <MiProtocolo
          key={`mi-${version}`}
          actor={actor}
          onProtocoloCargado={onProtocoloCargado}
          onSalir={() => setVersion((v) => v + 1)}
          onReenviado={() => setVersion((v) => v + 1)}
        />
        {sinProtocoloSinElegibilidad && (
          <VistaAlumno actor={actor} onEnviado={() => setVersion((v) => v + 1)} />
        )}
        <RegistroProtocolo
          key={`registro-${version}`}
          esPrincipal={sinProtocoloElegible}
          onRegistrado={() => setVersion((v) => v + 1)}
        />
        {esNoAprobadoR1 && <CambioTitulo key={`titulo-${version}`} actor={actor} alternativaReenvio />}
        {admiteOtrasSolicitudes && (
          <details className="group min-w-0 rounded-2xl border border-slate-200 bg-white">
            <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 rounded-2xl p-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 [&::-webkit-details-marker]:hidden">
              <span className={claseIconoSecundario}>
                <IconoDocumento className="h-5 w-5" />
              </span>
              <span className="min-w-0 flex-1">
                <h2 className={claseTituloSecundario}>Otras solicitudes</h2>
                <span className="mt-0.5 block text-sm text-slate-600">
                  {protocoloActual.estado === "aprobado" ? "Cambio de director" : "Cambio de director y cambio de título"}
                </span>
              </span>
              <span aria-hidden="true" className="text-slate-500 transition group-open:rotate-180">
                ▾
              </span>
            </summary>
            <div className="space-y-8 border-t border-slate-100 p-4 sm:p-5">
              <CambioDirector key={`cambio-${version}`} actor={actor} />
              {protocoloActual.estado !== "aprobado" && <CambioTitulo key={`titulo-${version}`} actor={actor} />}
            </div>
          </details>
        )}
        {mostrarElegibilidad && !sinProtocoloSinElegibilidad && (
          <VistaAlumno actor={actor} onEnviado={() => setVersion((v) => v + 1)} />
        )}
      </div>
    );
  }

  const esPersonal = tieneRol(actor, ...ADMIN_Y_CATT);
  // Cualquier cuenta con perfil de docente puede ser director (HU-25) o
  // sinodal (HU-21), con o sin rol de presidente o de la CATT.
  const esDirector = Boolean(actor?.perfiles?.includes("docente"));

  if (!esPersonal && !esDirector) {
    return <SeccionProximamente titulo="Protocolo" descripcion={DESCRIPCION_PROXIMAMENTE} />;
  }

  // El docente sin funciones de la CATT ve "Mis protocolos" con pestañas.
  if (!esPersonal) return <VistaDocente actor={actor} />;

  // Personal CATT, admin, consulta o docente comisionado: pestañas según roles.
  return <VistaPersonal actor={actor} esDirector={esDirector} />;
}
