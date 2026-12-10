import { useEffect, useState } from "react";
import { useSesion } from "../context/SesionContext";
import { api } from "./api";

// Caché compartida en memoria de actividades del calendario por periodo.
// Evita repetir GET /api/calendario cuando varias tarjetas comparten periodo y
// se invalida al cerrar sesión o cambiar de usuario.
let usuarioCacheId = null;
let generacion = 0;
const cache = new Map();
const enVuelo = new Map();

export function limpiarCacheCalendario() {
  cache.clear();
  enVuelo.clear();
  generacion += 1;
  usuarioCacheId = null;
}

if (typeof window !== "undefined") {
  window.addEventListener("escatt:sesion-cerrada", limpiarCacheCalendario);
}

function sincronizarUsuario(usuarioId) {
  if (usuarioId !== usuarioCacheId) {
    limpiarCacheCalendario();
    usuarioCacheId = usuarioId;
  }
}

function indexarActividades(datos) {
  if (!datos || !Array.isArray(datos.actividades) || datos.actividades.length === 0) {
    return null;
  }
  const mapa = {};
  for (const actividad of datos.actividades) {
    if (actividad?.etapa) mapa[actividad.etapa] = actividad;
  }
  return mapa;
}

function obtenerPeriodo(clave) {
  if (cache.has(clave)) return Promise.resolve(cache.get(clave));
  if (enVuelo.has(clave)) return enVuelo.get(clave);

  const genActual = generacion;
  const ruta = clave
    ? `/api/calendario?periodo=${encodeURIComponent(clave)}`
    : "/api/calendario";

  const promesa = api(ruta)
    .then((datos) => {
      const mapa = indexarActividades(datos);
      if (genActual === generacion) cache.set(clave, mapa);
      return mapa;
    })
    .catch(() => {
      // 404, 403 o error de red: se guarda null en silencio y no se reintenta en bucle.
      if (genActual === generacion) cache.set(clave, null);
      return null;
    })
    .finally(() => {
      if (enVuelo.get(clave) === promesa) enVuelo.delete(clave);
    });

  enVuelo.set(clave, promesa);
  return promesa;
}

// Devuelve un mapa { [etapa]: actividad } para el periodo indicado (o vigente
// si periodo es vacío/null), o null mientras carga / si no hay calendario.
export default function useCalendarioPeriodo(periodo, habilitado = true) {
  const { usuario } = useSesion();
  const usuarioId = usuario?.id ?? null;
  sincronizarUsuario(usuarioId);

  const clave = typeof periodo === "string" ? periodo.trim() : "";
  const [actividades, setActividades] = useState(() =>
    habilitado && usuarioId && cache.has(clave) ? cache.get(clave) : null,
  );

  useEffect(() => {
    if (!habilitado || !usuarioId) {
      setActividades(null);
      return undefined;
    }
    sincronizarUsuario(usuarioId);
    if (cache.has(clave)) {
      setActividades(cache.get(clave));
      return undefined;
    }

    let vivo = true;
    obtenerPeriodo(clave).then((mapa) => {
      if (vivo) setActividades(mapa);
    });
    return () => {
      vivo = false;
    };
  }, [clave, habilitado, usuarioId]);

  return actividades;
}
