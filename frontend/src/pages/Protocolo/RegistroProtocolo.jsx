import { useCallback, useEffect, useRef, useState } from "react";
import FechaLimiteEtapa from "../../components/FechaLimiteEtapa";
import DialogoConfirmacion from "../../components/ui/DialogoConfirmacion";
import Esqueleto from "../../components/ui/Esqueleto";
import Etiqueta from "../../components/ui/Etiqueta";
import { useAviso } from "../../components/ui/Avisos";
import { IconoDocumento } from "../../components/iconos";
import { api } from "../../lib/api";
import { ordenarPorNombre } from "../../lib/directores";
import FormDirectorExterno from "./FormDirectorExterno";
import {
  claseArchivo,
  claseBotonPrimarioBase,
  claseBotonSecundario,
  claseFoco,
  claseIconoSecundario,
  claseInput,
  claseLabel,
  claseTituloSecundario,
} from "./estilos";

const ESTADOS_VIGENTES = ["registrado", "en_evaluacion", "aprobado"];
const MAX_TITULO = 300;
const MAX_RESUMEN = 5000;
// Compañeros además del responsable. Debe coincidir con MAX_INTEGRANTES - 1 del
// backend (lib/equipo.js); el cliente aún no confirma el máximo de alumnos.
const MAX_COMPANEROS = 3;

export default function RegistroProtocolo({ onRegistrado, esPrincipal = false }) {
  const aviso = useAviso();
  const [vigente, setVigente] = useState(false);
  const [elegible, setElegible] = useState(false);
  const [periodoElegibilidad, setPeriodoElegibilidad] = useState(null);
  const [docentes, setDocentes] = useState([]);
  const [externos, setExternos] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [errorCarga, setErrorCarga] = useState(null);
  const [titulo, setTitulo] = useState("");
  const [resumen, setResumen] = useState("");
  const [director, setDirector] = useState("");
  const [segundoTipo, setSegundoTipo] = useState("ninguno");
  const [segundoDocente, setSegundoDocente] = useState("");
  const [segundoExterno, setSegundoExterno] = useState("");
  const [companeros, setCompaneros] = useState([]);
  const [correoCompanero, setCorreoCompanero] = useState("");
  const [validando, setValidando] = useState(false);
  const [confirmando, setConfirmando] = useState(null);
  const [enviando, setEnviando] = useState(false);
  const vistoBuenoRef = useRef(null);

  // Los catálogos de directores solo hacen falta si el alumno puede registrar
  // (es elegible y no tiene un protocolo vigente), que es el caso menos común.
  const cargar = useCallback(async () => {
    setErrorCarga(null);
    try {
      const [protocolos, elegibilidad] = await Promise.all([api("/api/protocolos/mio"), api("/api/elegibilidad/mi")]);
      // Tampoco se registra otro mientras uno no aprobado de la ronda 1 se puede
      // corregir y reenviar (HU-23); el backend responde 409. En baja, sí.
      const tieneVigente = (Array.isArray(protocolos) ? protocolos : []).some(
        (p) => ESTADOS_VIGENTES.includes(p.estado) || (p.estado === "no_aprobado" && p.ronda === 1),
      );
      const esElegible = Array.isArray(elegibilidad) && elegibilidad[0]?.estado === "elegible";
      setVigente(tieneVigente);
      setElegible(esElegible);
      setPeriodoElegibilidad(Array.isArray(elegibilidad) ? (elegibilidad[0]?.periodo ?? null) : null);
      if (!tieneVigente && esElegible) {
        const [candidatos, catalogo] = await Promise.all([
          api("/api/protocolos/candidatos-director"),
          api("/api/directores-externos"),
        ]);
        setDocentes(Array.isArray(candidatos) ? candidatos : []);
        setExternos(Array.isArray(catalogo) ? ordenarPorNombre(catalogo) : []);
      }
    } catch (e) {
      setErrorCarga(e.message);
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => {
    cargar();
  }, [cargar]);

  if (cargando) return <Esqueleto className="h-40 w-full" />;
  if (errorCarga) {
    return (
      <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
        No se pudo cargar el registro de protocolo. {errorCarga}
      </p>
    );
  }
  if (vigente) return null;

  const docentesSegundo = docentes.filter((d) => String(d.id) !== director);

  function externoRegistrado(creado) {
    setExternos((lista) => ordenarPorNombre([...lista, creado]));
    setSegundoTipo("externo");
    setSegundoExterno(String(creado.id));
  }

  async function agregarCompanero() {
    const correo = correoCompanero.trim().toLowerCase();
    if (!correo) return aviso.error("Escribe el correo institucional de tu compañero");
    if (companeros.some((c) => c.correo.toLowerCase() === correo)) {
      return aviso.error("Ese compañero ya está en la lista");
    }
    setValidando(true);
    try {
      const alumno = await api("/api/protocolos/companeros/validar", { method: "POST", body: { correo } });
      setCompaneros((lista) => [...lista, alumno]);
      setCorreoCompanero("");
    } catch (err) {
      aviso.error(err.message);
    } finally {
      setValidando(false);
    }
  }

  function revisar(e) {
    e.preventDefault();
    const vistoBueno = vistoBuenoRef.current?.files?.[0];
    if (!titulo.trim()) return aviso.error("Escribe el título del protocolo");
    if (!resumen.trim()) return aviso.error("Escribe el resumen del protocolo");
    if (!director) return aviso.error("Elige al menos un director docente de ESCOM");
    if (segundoTipo === "docente" && !segundoDocente) return aviso.error("Elige al segundo director docente");
    if (segundoTipo === "externo" && !segundoExterno) return aviso.error("Elige o registra al director externo");
    if (!vistoBueno) return aviso.error("Adjunta la constancia del visto bueno (PDF, JPG o PNG)");

    const equipo =
      companeros.length === 0
        ? "Individual (solo tú)"
        : `${companeros.length + 1} integrantes (tú y ${companeros.map((c) => c.nombre).join(", ")})`;
    setConfirmando({
      titulo: titulo.trim(),
      equipo,
      archivoNombre: vistoBueno.name,
    });
  }

  async function confirmarRegistro() {
    const vistoBueno = vistoBuenoRef.current?.files?.[0];
    if (!vistoBueno) {
      setConfirmando(null);
      return aviso.error("Adjunta la constancia del visto bueno (PDF, JPG o PNG)");
    }

    const datos = new FormData();
    datos.append("titulo", titulo.trim());
    datos.append("resumen", resumen.trim());
    datos.append("directores", director);
    if (segundoTipo === "docente") datos.append("directores", segundoDocente);
    if (segundoTipo === "externo") datos.append("directores_externos", segundoExterno);
    for (const c of companeros) datos.append("integrantes", c.correo);
    datos.append("visto_bueno", vistoBueno);

    setEnviando(true);
    try {
      await api("/api/protocolos", { method: "POST", body: datos });
      setConfirmando(null);
      aviso.exito("Protocolo registrado. La CATT lo turnará a una Academia.");
      onRegistrado?.();
    } catch (err) {
      setConfirmando(null);
      aviso.error(err.message);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <section aria-labelledby="registro-protocolo" className="min-w-0">
      <div className="flex items-center gap-3">
        <span
          className={
            esPrincipal
              ? "flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-sky-100 text-[#1878B6]"
              : claseIconoSecundario
          }
        >
          <IconoDocumento className={esPrincipal ? "h-6 w-6" : "h-5 w-5"} />
        </span>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2
              id="registro-protocolo"
              tabIndex={-1}
              className={`${esPrincipal ? "text-2xl font-bold text-slate-900" : claseTituloSecundario} ${claseFoco}`}
            >
              Registrar protocolo
            </h2>
            {elegible && (
              <Etiqueta variante="exito">
                {periodoElegibilidad ? `Elegible · ${periodoElegibilidad}` : "Elegible"}
              </Etiqueta>
            )}
          </div>
          <p className="mt-1 text-sm text-slate-600">Registra tu protocolo de Trabajo Terminal con sus directores</p>
        </div>
      </div>

      <FechaLimiteEtapa periodo={periodoElegibilidad} rol="alumno" protocolo={null} className="mt-3" />

      {!elegible ? (
        <p className="mt-4 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          Para registrar tu protocolo, la CATT debe haber dictaminado tu elegibilidad como «Elegible». Sube tu evidencia
          arriba y espera la respuesta.
        </p>
      ) : (
        <form
          onSubmit={revisar}
          noValidate
          className={`mt-4 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 ${enviando ? "opacity-70" : ""}`}
        >
          <label className="block">
            <span className={claseLabel}>Título del protocolo</span>
            <input
              type="text"
              value={titulo}
              onChange={(e) => setTitulo(e.target.value)}
              maxLength={MAX_TITULO}
              disabled={enviando}
              className={claseInput}
            />
          </label>

          <label className="mt-4 block">
            <span className={claseLabel}>Resumen y objetivo</span>
            <textarea
              value={resumen}
              onChange={(e) => setResumen(e.target.value)}
              rows={4}
              maxLength={MAX_RESUMEN}
              disabled={enviando}
              className={claseInput}
            />
          </label>

          <fieldset className="mt-4 min-w-0" disabled={enviando}>
            <legend className={claseLabel}>Equipo</legend>
            <p className="text-sm text-slate-600">
              El TT puede desarrollarse en equipo (Art. 4 del Documento Rector). Tú serás el responsable: registras el
              protocolo y envías las solicitudes. Agrega a tus compañeros por su correo; cada uno debe tener la
              elegibilidad vigente y no estar en otro protocolo.
            </p>
            {companeros.length > 0 && (
              <ul className="mt-3 space-y-2" aria-label="Compañeros de equipo">
                {companeros.map((c) => (
                  <li
                    key={c.correo}
                    className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm"
                  >
                    <span className="min-w-0 break-words text-slate-700">
                      <span className="font-semibold text-slate-800">{c.nombre}</span>
                      {c.carrera ? ` · ${c.carrera}` : ""} · {c.correo}
                    </span>
                    <button
                      type="button"
                      onClick={() => setCompaneros((lista) => lista.filter((x) => x.correo !== c.correo))}
                      className={`${claseBotonSecundario} shrink-0`}
                      aria-label={`Quitar a ${c.nombre}`}
                    >
                      Quitar
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {companeros.length < MAX_COMPANEROS ? (
              <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                <label className="block min-w-0 flex-1">
                  <span className="sr-only">Compañero de equipo (correo)</span>
                  <input
                    type="email"
                    value={correoCompanero}
                    onChange={(e) => setCorreoCompanero(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        agregarCompanero();
                      }
                    }}
                    placeholder="correo.del.companero@alumno.ipn.mx"
                    className={claseInput}
                  />
                </label>
                <button
                  type="button"
                  onClick={agregarCompanero}
                  disabled={validando}
                  className={`${claseBotonSecundario} min-h-13 shrink-0`}
                >
                  {validando ? "Validando…" : "Agregar compañero"}
                </button>
              </div>
            ) : (
              <p className="mt-3 text-sm text-slate-600">
                Llegaste al máximo de {MAX_COMPANEROS + 1} alumnos por equipo.
              </p>
            )}
          </fieldset>

          <p className="mt-4 text-sm text-slate-600">
            Un protocolo lleva uno o dos directores y al menos uno debe ser docente de ESCOM (Art. 35 y 49 del Documento
            Rector). Un director externo solo puede ser el segundo, y se muestra después de los docentes.
          </p>

          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            <label className="block min-w-0">
              <span className={claseLabel}>Director (docente de ESCOM)</span>
              <select
                value={director}
                onChange={(e) => {
                  setDirector(e.target.value);
                  if (segundoDocente === e.target.value) setSegundoDocente("");
                }}
                disabled={enviando}
                className={claseInput}
              >
                <option value="">Elige un docente</option>
                {docentes.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.nombre} · {d.academia}
                  </option>
                ))}
              </select>
            </label>
            <label className="block min-w-0">
              <span className={claseLabel}>Segundo director</span>
              <select
                value={segundoTipo}
                onChange={(e) => setSegundoTipo(e.target.value)}
                disabled={enviando}
                className={claseInput}
              >
                <option value="ninguno">Sin segundo director</option>
                <option value="docente">Docente de ESCOM</option>
                <option value="externo">Director externo</option>
              </select>
            </label>
          </div>

          {segundoTipo === "docente" && (
            <label className="mt-4 block min-w-0">
              <span className={claseLabel}>Segundo director (docente de ESCOM)</span>
              <select
                value={segundoDocente}
                onChange={(e) => setSegundoDocente(e.target.value)}
                disabled={enviando}
                className={claseInput}
              >
                <option value="">Elige un docente</option>
                {docentesSegundo.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.nombre} · {d.academia}
                  </option>
                ))}
              </select>
            </label>
          )}

          {segundoTipo === "externo" && (
            <div className="mt-4">
              <label className="block min-w-0">
                <span className={claseLabel}>Director externo</span>
                <select
                  value={segundoExterno}
                  onChange={(e) => setSegundoExterno(e.target.value)}
                  disabled={enviando}
                  className={claseInput}
                >
                  <option value="">{externos.length > 0 ? "Elige un director externo" : "Aún no hay directores externos"}</option>
                  {externos.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.nombre} · {x.institucion}
                    </option>
                  ))}
                </select>
              </label>
              <FormDirectorExterno onRegistrado={externoRegistrado} deshabilitado={enviando} />
            </div>
          )}

          <label className="mt-4 block min-w-0">
            <span className={claseLabel}>Constancia del visto bueno (PDF, JPG o PNG, máx. 10 MB)</span>
            <input
              ref={vistoBuenoRef}
              type="file"
              accept=".pdf,.jpg,.jpeg,.png"
              disabled={enviando}
              className={claseArchivo}
            />
          </label>

          <button
            type="submit"
            disabled={enviando}
            className={`mt-5 inline-flex min-h-12 items-center gap-2 px-6 font-bold shadow-md hover:shadow-lg ${claseBotonPrimarioBase}`}
          >
            {enviando ? "Registrando…" : "Registrar protocolo"}
          </button>

          <DialogoConfirmacion
            abierto={Boolean(confirmando)}
            titulo="¿Registrar tu protocolo?"
            descripcion="Al confirmar, tu equipo quedará vinculado y la CATT turnará el protocolo a una Academia para evaluación."
            detalle={
              confirmando && (
                <dl className="mt-3 space-y-1.5 rounded-xl bg-slate-50 p-3 text-sm text-slate-700">
                  <div>
                    <dt className="font-semibold text-slate-900">Título</dt>
                    <dd className="break-words">{confirmando.titulo}</dd>
                  </div>
                  <div>
                    <dt className="font-semibold text-slate-900">Equipo</dt>
                    <dd className="break-words">{confirmando.equipo}</dd>
                  </div>
                  <div>
                    <dt className="font-semibold text-slate-900">Archivo</dt>
                    <dd className="break-all">{confirmando.archivoNombre}</dd>
                  </div>
                </dl>
              )
            }
            etiquetaConfirmar="Registrar"
            cargando={enviando}
            onConfirmar={confirmarRegistro}
            onCancelar={() => !enviando && setConfirmando(null)}
          />
        </form>
      )}
    </section>
  );
}
