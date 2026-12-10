import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import FechaLimiteEtapa from "../../components/FechaLimiteEtapa";
import BienvenidaPanel from "../../components/ui/BienvenidaPanel";
import Esqueleto from "../../components/ui/Esqueleto";
import Etiqueta from "../../components/ui/Etiqueta";
import { IconoCuenta, IconoDocumento } from "../../components/iconos";
import { api } from "../../lib/api";
import { formatearFecha } from "../../lib/fechas";
import { integrantesDe } from "../../lib/integrantes";
import { ETIQUETA_SEGUNDA_EVALUACION, estadoDe } from "../Protocolo/estados";
import { claseBotonPrimario, claseBotonSecundario } from "../Protocolo/estilos";

// Home del alumno: muestra en primer plano la etapa real en la que está hoy
// (elegibilidad si aún no tiene protocolo, o el estado de su protocolo y la
// única acción que le corresponde).

const ESTADOS_ELEGIBILIDAD = {
  pendiente: {
    etiqueta: "En revisión",
    variante: "alerta",
    titulo: "Tu solicitud está en revisión",
    texto: "La CATT está revisando tu evidencia. Te avisaremos cuando haya una decisión.",
    accion: { etiqueta: "Ver elegibilidad", primario: false },
  },
  elegible: {
    etiqueta: "Elegible",
    variante: "exito",
    titulo: "¡Ya eres elegible para continuar!",
    texto: "Ya puedes registrar tu protocolo de Trabajo Terminal.",
    accion: { etiqueta: "Registrar protocolo", primario: true },
  },
  no_elegible: {
    etiqueta: "No elegible",
    variante: "peligro",
    titulo: "Todavía no cumples los requisitos",
    texto: "Revisa el motivo y, cuando estés listo, sube evidencia para un periodo posterior.",
    accion: { etiqueta: "Subir nueva evidencia", primario: false },
  },
};

function detalleProtocolo(protocolo, soyResponsable) {
  const segunda = protocolo.ronda === 2 && protocolo.estado === "en_evaluacion";
  const badge = segunda ? { etiqueta: ETIQUETA_SEGUNDA_EVALUACION, variante: "alerta" } : estadoDe(protocolo.estado);
  const evaluaron = protocolo.sinodales.filter((s) => s.evaluo).length;

  switch (protocolo.estado) {
    case "registrado":
      return {
        badge,
        iconoFondo: "bg-sky-100 text-[#1878B6]",
        texto: "Tu protocolo fue registrado. La CATT lo turnará a una Academia para que se asignen los sinodales.",
        accion: { etiqueta: "Ver mi protocolo", primario: false },
      };
    case "en_evaluacion":
      return {
        badge,
        iconoFondo: "bg-amber-100 text-amber-700",
        texto: segunda
          ? "Vuelven a evaluarlo los sinodales que no lo aprobaron. Si vuelve a salir no aprobado, causará baja."
          : "Los sinodales lo están evaluando. Aquí verás el dictamen cuando haya uno.",
        progreso:
          protocolo.sinodales.length > 0
            ? `${evaluaron} de ${protocolo.sinodales.length} sinodales han entregado su evaluación.`
            : null,
        accion: { etiqueta: "Ver mi protocolo", primario: false },
      };
    case "aprobado":
      return {
        badge,
        iconoFondo: "bg-emerald-100 text-emerald-700",
        texto: "Los 3 sinodales lo aprobaron. Puedes continuar con tu Trabajo Terminal.",
        accion: { etiqueta: "Ver mi protocolo", primario: false },
      };
    case "no_aprobado":
      return {
        badge,
        iconoFondo: "bg-red-100 text-red-700",
        texto: soyResponsable
          ? "Al menos un sinodal no lo aprobó. Tienes una única oportunidad para corregirlo y reenviarlo."
          : `Al menos un sinodal no lo aprobó. Esperando a que ${protocolo.alumno.nombre} corrija y reenvíe.`,
        accion: soyResponsable
          ? { etiqueta: "Corregir y reenviar", primario: true }
          : { etiqueta: "Ver observaciones", primario: false },
      };
    case "baja":
      return {
        badge,
        iconoFondo: "bg-red-100 text-red-700",
        texto: "Tu protocolo causó baja. Consulta con la CATT los siguientes pasos.",
        accion: { etiqueta: "Ver mi protocolo", primario: false },
      };
    default:
      return {
        badge,
        iconoFondo: "bg-slate-100 text-slate-600",
        texto: "Consulta el estado actual de tu protocolo.",
        accion: { etiqueta: "Ver mi protocolo", primario: false },
      };
  }
}

export default function InicioAlumno({ usuario }) {
  const [historial, setHistorial] = useState(null);
  const [protocolos, setProtocolos] = useState(null);
  const [errorCarga, setErrorCarga] = useState(null);

  useEffect(() => {
    let vivo = true;
    Promise.all([api("/api/elegibilidad/mi"), api("/api/protocolos/mio")])
      .then(([eleg, prots]) => {
        if (!vivo) return;
        setHistorial(Array.isArray(eleg) ? eleg : []);
        setProtocolos(Array.isArray(prots) ? prots : []);
      })
      .catch((e) => {
        if (vivo) setErrorCarga(e.message);
      });
    return () => {
      vivo = false;
    };
  }, []);

  const cargando = !errorCarga && (historial === null || protocolos === null);
  const ultimo = historial?.[0] ?? null;
  const estadoEleg = ultimo ? ESTADOS_ELEGIBILIDAD[ultimo.estado] : null;
  const protocolo = protocolos?.[0] ?? null;
  const soyResponsable = protocolo ? protocolo.alumno.id === usuario.id : false;
  const esEquipo = protocolo ? integrantesDe(protocolo).length > 1 : false;
  const infoProtocolo = protocolo ? detalleProtocolo(protocolo, soyResponsable) : null;

  return (
    <div className="space-y-6">
      <BienvenidaPanel
        etiqueta={`Alumno${usuario.carrera ? ` · ${usuario.carrera}` : ""}`}
        nombre={usuario.nombre}
        descripcion={`${usuario.boleta ? `Boleta ${usuario.boleta} · ` : ""}Tu espacio de seguimiento para Trabajo Terminal.`}
      />

      <section aria-labelledby="inicio-estado">
        <h2 id="inicio-estado" className="mb-3 text-base font-bold text-[#102D4B]">
          {protocolo ? "Mi protocolo de Trabajo Terminal" : "Elegibilidad para Trabajo Terminal"}
        </h2>

        {errorCarga && (
          <p role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
            No se pudo cargar tu estado. {errorCarga}
          </p>
        )}

        {cargando && <Esqueleto className="h-32 w-full !rounded-[20px]" />}

        {!errorCarga && !cargando && protocolo && infoProtocolo && (
          <div className="rounded-[20px] border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex flex-col items-start justify-between gap-4 sm:flex-row">
              <div className="flex min-w-0 flex-1 items-start gap-4">
                <span className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ${infoProtocolo.iconoFondo}`}>
                  <IconoDocumento className="h-6 w-6" />
                </span>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-bold text-slate-800">{protocolo.titulo}</p>
                    <Etiqueta variante={infoProtocolo.badge.variante}>{infoProtocolo.badge.etiqueta}</Etiqueta>
                  </div>
                  <p className="mt-1 max-w-xl text-sm text-slate-600">{infoProtocolo.texto}</p>
                  {infoProtocolo.progreso && (
                    <p className="mt-1 text-xs font-medium text-slate-600">{infoProtocolo.progreso}</p>
                  )}
                  <FechaLimiteEtapa periodo={protocolo.periodo} rol="alumno" protocolo={protocolo} className="mt-2" />
                  {esEquipo && !soyResponsable && (
                    <p className="mt-2 text-xs text-slate-600">
                      <span className="font-semibold">Responsable del equipo: </span>
                      {protocolo.alumno.nombre}
                    </p>
                  )}
                </div>
              </div>
              <Link
                to="/panel/protocolo"
                className={`inline-flex shrink-0 items-center ${
                  infoProtocolo.accion.primario ? claseBotonPrimario : claseBotonSecundario
                }`}
              >
                {infoProtocolo.accion.etiqueta}
              </Link>
            </div>
          </div>
        )}

        {!errorCarga && !cargando && !protocolo && !ultimo && (
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-[20px] border border-sky-100 bg-sky-50/60 p-6">
            <div className="flex items-start gap-4">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-sky-100 text-[#1878B6]">
                <IconoDocumento className="h-6 w-6" />
              </span>
              <div>
                <p className="font-bold text-slate-800">
                  {usuario.procedencia === "externa" ? "Aún no has subido tu carta de participación" : "Aún no has subido tu kárdex"}
                </p>
                <p className="mt-1 max-w-md text-sm text-slate-600">
                  {usuario.procedencia === "externa"
                    ? "Sube la carta que te dio tu escuela para que la CATT valide tu participación."
                    : "Sube tu kárdex (tramitarlo tarda días, pídelo con anticipación) para que la CATT revise si cumples los requisitos del Art. 6 para cursar TT-I."}
                </p>
              </div>
            </div>
            <Link to="/panel/protocolo" className={`inline-flex shrink-0 items-center ${claseBotonPrimario}`}>
              Subir evidencia
            </Link>
          </div>
        )}

        {!errorCarga && !cargando && !protocolo && ultimo && estadoEleg && (
          <div className="rounded-[20px] border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex items-start gap-4">
                <span
                  className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ${
                    ultimo.estado === "elegible"
                      ? "bg-emerald-100 text-emerald-700"
                      : ultimo.estado === "no_elegible"
                        ? "bg-red-100 text-red-700"
                        : "bg-amber-100 text-amber-700"
                  }`}
                >
                  <IconoDocumento className="h-6 w-6" />
                </span>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-bold text-slate-800">{estadoEleg.titulo}</p>
                    <Etiqueta variante={estadoEleg.variante}>{estadoEleg.etiqueta}</Etiqueta>
                  </div>
                  <p className="mt-1 max-w-md text-sm text-slate-600">{estadoEleg.texto}</p>
                  <p className="mt-2 text-xs text-slate-600">
                    Periodo {ultimo.periodo} · Enviado el {formatearFecha(ultimo.creado_en)}
                  </p>
                  {ultimo.estado === "elegible" && (
                    <FechaLimiteEtapa periodo={ultimo.periodo} rol="alumno" protocolo={null} className="mt-2" />
                  )}
                  {ultimo.estado === "no_elegible" && ultimo.motivo && (
                    <p className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">
                      <span className="font-semibold">Motivo: </span>
                      {ultimo.motivo}
                    </p>
                  )}
                </div>
              </div>
              <Link
                to="/panel/protocolo"
                className={`inline-flex shrink-0 items-center ${
                  estadoEleg.accion.primario ? claseBotonPrimario : claseBotonSecundario
                }`}
              >
                {estadoEleg.accion.etiqueta}
              </Link>
            </div>
          </div>
        )}
      </section>

      <section aria-labelledby="inicio-accesos">
        <h2 id="inicio-accesos" className="mb-3 text-base font-bold text-[#102D4B]">
          Accesos rápidos
        </h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <Link
            to="/panel/protocolo"
            className="inicio-acceso group flex min-h-28 min-w-0 flex-col rounded-[20px] border border-white/10 bg-[#C2410C] p-4 text-white shadow-md outline-none hover:border-white/40 hover:shadow-lg focus-visible:ring-4 focus-visible:ring-sky-200 focus-visible:ring-offset-2"
          >
            <div className="flex items-center gap-3">
              <span className="inicio-acceso-icono flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/25">
                <IconoDocumento className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <h3 className="text-sm font-bold leading-snug text-white">Protocolo</h3>
              </div>
              <span aria-hidden="true" className="inicio-acceso-flecha inline-flex shrink-0 items-center justify-center">
                <span className="h-1.5 w-1.5 rotate-45 border-r-2 border-t-2" />
              </span>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-white">
              Estado, registro, dictamen y trámites de tu protocolo
            </p>
          </Link>

          <Link
            to="/panel/mi-cuenta"
            className="inicio-acceso group flex min-h-28 min-w-0 flex-col rounded-[20px] border border-white/10 bg-[#0F766E] p-4 text-white shadow-md outline-none hover:border-white/40 hover:shadow-lg focus-visible:ring-4 focus-visible:ring-sky-200 focus-visible:ring-offset-2"
          >
            <div className="flex items-center gap-3">
              <span className="inicio-acceso-icono flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/25">
                <IconoCuenta className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <h3 className="text-sm font-bold leading-snug text-white">Mi cuenta</h3>
              </div>
              <span aria-hidden="true" className="inicio-acceso-flecha inline-flex shrink-0 items-center justify-center">
                <span className="h-1.5 w-1.5 rotate-45 border-r-2 border-t-2" />
              </span>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-white">Tus datos de contacto y tu contraseña</p>
          </Link>
        </div>
      </section>

      <p className="text-center text-xs text-slate-600">
        Próximamente podrás consultar Trabajo Terminal y Presentaciones aquí.
      </p>
    </div>
  );
}
