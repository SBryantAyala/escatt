// Utilidades compartidas del calendario de actividades CATT (HU-27).
// Se reutilizan en la consulta, la edición y las fechas límite en tarjetas.

export const ETAPAS = [
  "propuestas",
  "platica",
  "registro",
  "asignacion_sinodales",
  "evaluacion_1",
  "dictamenes_1",
  "registro_reestructurados",
  "evaluacion_2",
  "dictamenes_2",
];

// Etapas del Trabajo Terminal (Módulo 3). Son opcionales para publicar y no
// tienen un orden impuesto entre ellas; la fecha límite de la entrega del
// reporte y el acuse se lee siempre de aquí.
export const ETAPAS_TT = [
  "publicacion_grupos",
  "entrega_reporte_acuse",
  "calificaciones_seguimiento",
  "presentaciones_ordinarias",
  "presentaciones_extraordinarias",
  "calificaciones_finales",
];

export const TODAS_LAS_ETAPAS = [...ETAPAS, ...ETAPAS_TT];

export const esEtapaTT = (etapa) => ETAPAS_TT.includes(etapa);

export const ETIQUETAS_ETAPA = {
  publicacion_grupos: "Publicación de grupos",
  entrega_reporte_acuse: "Entrega del reporte y el acuse",
  calificaciones_seguimiento: "Calificaciones de seguimiento",
  presentaciones_ordinarias: "Presentaciones ordinarias",
  presentaciones_extraordinarias: "Presentaciones extraordinarias",
  calificaciones_finales: "Calificaciones finales",
  propuestas: "Propuestas de protocolo",
  platica: "Plática informativa",
  registro: "Registro de protocolos",
  asignacion_sinodales: "Asignación de sinodales",
  evaluacion_1: "Primera evaluación",
  dictamenes_1: "Dictámenes de la primera evaluación",
  registro_reestructurados: "Registro de protocolos reestructurados",
  evaluacion_2: "Segunda evaluación",
  dictamenes_2: "Dictámenes de la segunda evaluación",
};

const MESES_CORTOS = [
  "ene",
  "feb",
  "mar",
  "abr",
  "may",
  "jun",
  "jul",
  "ago",
  "sep",
  "oct",
  "nov",
  "dic",
];

const FORMATO_DIA_CATT = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Mexico_City",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

// Fecha de hoy en formato "YYYY-MM-DD" en la zona horaria de la CATT (CDMX).
export function hoyCatt(ahora = new Date()) {
  return FORMATO_DIA_CATT.format(ahora);
}

// Descompone "YYYY-MM-DD" sin usar new Date("YYYY-MM-DD"), que JS interpreta
// como UTC y en México desplaza la fecha al día anterior.
function descomponerFecha(fecha) {
  if (typeof fecha !== "string") return null;
  const coincidencia = /^(\d{4})-(\d{2})-(\d{2})$/.exec(fecha.trim());
  if (!coincidencia) return null;
  const anio = Number(coincidencia[1]);
  const mes = Number(coincidencia[2]);
  const dia = Number(coincidencia[3]);
  if (mes < 1 || mes > 12 || dia < 1 || dia > 31) return null;
  return { anio, mes, dia };
}

// Muestra "YYYY-MM-DD" en español corto, p. ej. "2 dic 2026".
export function formatearDia(fecha) {
  const partes = descomponerFecha(fecha);
  if (!partes) return fecha ?? "";
  return `${partes.dia} ${MESES_CORTOS[partes.mes - 1]} ${partes.anio}`;
}

// Muestra "YYYY-MM-DD" sin año, p. ej. "9 dic".
export function formatearDiaCorto(fecha) {
  const partes = descomponerFecha(fecha);
  if (!partes) return fecha ?? "";
  return `${partes.dia} ${MESES_CORTOS[partes.mes - 1]}`;
}

// Muestra un timestamp ISO (como publicado_en) como fecha en zona de CDMX.
export function formatearFechaPublicacion(iso) {
  if (!iso) return "";
  const fecha = new Date(iso);
  if (Number.isNaN(fecha.getTime())) return "";
  return formatearDia(hoyCatt(fecha));
}

// Estado de una etapa respecto a una fecha "YYYY-MM-DD" (por defecto hoy en CDMX).
export function estadoEtapa(actividad, hoy = hoyCatt()) {
  if (actividad.inicio > hoy) return "proxima";
  if (actividad.fin < hoy) return "cerrada";
  return "en_curso";
}

export const FORMATO_PERIODO = /^[0-9]{2}([0-9]{2})?[-/][12]$/;
export const ERROR_PERIODO =
  "Periodo inválido: usa año de 2 o 4 dígitos y semestre 1 o 2, por ejemplo 2027-1 o 27-1.";

export function esPeriodoValido(periodo) {
  return FORMATO_PERIODO.test((periodo ?? "").trim());
}

export function sumarDiasFecha(ymd, dias) {
  const partes = descomponerFecha(ymd);
  if (!partes) return "";
  const fecha = new Date(Date.UTC(partes.anio, partes.mes - 1, partes.dia + dias));
  return fecha.toISOString().slice(0, 10);
}

// Revalida el orden cronológico de una lista de actividades ya validadas
// individualmente (mismas reglas que backend/src/routes/calendario.js).
function validarOrden(porEtapa) {
  const errores = {};
  let finAnterior = "";
  let etiquetaAnterior = "";

  for (const etapa of ETAPAS) {
    const actividad = porEtapa.get(etapa);
    if (!actividad) continue;

    if (etapa === "platica") {
      const propuestas = porEtapa.get("propuestas");
      if (propuestas && actividad.inicio < propuestas.inicio) {
        errores[etapa] = `No puede empezar antes que ${ETIQUETAS_ETAPA.propuestas} (${formatearDia(propuestas.inicio)}).`;
      }
    } else if (finAnterior && actividad.inicio < finAnterior) {
      errores[etapa] = `No puede empezar antes de que termine ${etiquetaAnterior} (${formatearDia(finAnterior)}).`;
    }

    if (actividad.fin > finAnterior) {
      finAnterior = actividad.fin;
      etiquetaAnterior = ETIQUETAS_ETAPA[etapa];
    }
  }
  return errores;
}

// Valida las filas de un borrador antes de enviarlo por PUT.
// Las filas vacías se omiten; las parciales marcan error en la fila.
export function validarBorrador(filasPorEtapa) {
  const erroresPorEtapa = {};
  const porEtapa = new Map();
  const actividades = [];

  for (const etapa of TODAS_LAS_ETAPAS) {
    const fila = filasPorEtapa?.[etapa] ?? {};
    const inicio = (fila.inicio ?? "").trim();
    const fin = (fila.fin ?? "").trim();
    const nota = (fila.nota ?? "").trim();

    if (!inicio && !fin) {
      if (nota) {
        erroresPorEtapa[etapa] = "Indica las fechas de inicio y fin para guardar una nota en esta etapa.";
      }
      continue;
    }

    if (!inicio || !fin) {
      erroresPorEtapa[etapa] = "Indica tanto la fecha de inicio como la fecha de fin.";
      continue;
    }

    if (!descomponerFecha(inicio) || !descomponerFecha(fin)) {
      erroresPorEtapa[etapa] = "Usa fechas válidas con formato AAAA-MM-DD.";
      continue;
    }

    if (fin < inicio) {
      erroresPorEtapa[etapa] = "La fecha de fin debe ser igual o posterior al inicio.";
      continue;
    }

    const actividad = { etapa, inicio, fin, nota: nota || null };
    porEtapa.set(etapa, actividad);
    actividades.push(actividad);
  }

  const erroresOrden = validarOrden(porEtapa);
  for (const [etapa, mensaje] of Object.entries(erroresOrden)) {
    if (!erroresPorEtapa[etapa]) erroresPorEtapa[etapa] = mensaje;
  }

  const tieneErroresFila = Object.keys(erroresPorEtapa).length > 0;
  let errorGeneral = null;
  if (!tieneErroresFila && actividades.length === 0) {
    errorGeneral = "Captura al menos una etapa con inicio y fin para guardar el borrador.";
  }

  return {
    valido: !tieneErroresFila && !errorGeneral,
    actividades,
    erroresPorEtapa,
    errorGeneral,
  };
}

// Comprueba en cliente los requisitos previos para publicar (9 etapas y
// evaluacion_1 con al menos 7 días naturales de anticipación).
export function validarPublicacion(actividades = [], hoy = hoyCatt()) {
  const motivos = [];
  const porEtapa = new Map(actividades.map((a) => [a.etapa, a]));

  const faltantes = ETAPAS.filter((etapa) => !porEtapa.has(etapa));
  if (faltantes.length > 0) {
    const nombres = faltantes.map((etapa) => ETIQUETAS_ETAPA[etapa]).join(", ");
    motivos.push(`Faltan etapas por capturar: ${nombres}.`);
  }

  const eval1 = porEtapa.get("evaluacion_1");
  const inicioMinimo = sumarDiasFecha(hoy, 7);
  if (eval1 && inicioMinimo && eval1.inicio < inicioMinimo) {
    motivos.push(
      `La primera evaluación debe iniciar al menos 7 días naturales después de hoy (a partir del ${formatearDia(inicioMinimo)}).`,
    );
  }

  return { valido: motivos.length === 0, motivos };
}

// Valida la corrección inline de una etapa de un calendario ya publicado,
// comprobando sus límites propios y el orden respecto a las etapas vecinas.
export function validarCorreccionEtapa(
  actividadesActuales = [],
  etapaObjetivo,
  { inicio = "", fin = "", nota = "" } = {},
  hoy = hoyCatt(),
) {
  const ini = inicio.trim();
  const fn = fin.trim();
  const nt = nota.trim();

  if (!ini || !fn) {
    return { valido: false, error: "Indica tanto la fecha de inicio como la fecha de fin." };
  }
  if (!descomponerFecha(ini) || !descomponerFecha(fn)) {
    return { valido: false, error: "Usa fechas válidas con formato AAAA-MM-DD." };
  }
  if (fn < ini) {
    return { valido: false, error: "La fecha de fin debe ser igual o posterior al inicio." };
  }
  if (esEtapaTT(etapaObjetivo)) {
    // Las etapas del TT se pueden mover aunque ya hayan empezado (así se
    // amplía la fecha límite), pero el fin no puede quedar en el pasado y no
    // tienen orden respecto a las demás.
    if (fn < hoy) {
      return { valido: false, error: "La fecha de fin no puede quedar en el pasado." };
    }
    return { valido: true, error: null, payload: { inicio: ini, fin: fn, nota: nt || null } };
  }
  if (ini <= hoy) {
    return { valido: false, error: "El nuevo inicio debe ser posterior a hoy." };
  }

  const porEtapa = new Map();
  for (const item of actividadesActuales) {
    porEtapa.set(
      item.etapa,
      item.etapa === etapaObjetivo
        ? { etapa: etapaObjetivo, inicio: ini, fin: fn, nota: nt || null }
        : item,
    );
  }
  if (!porEtapa.has(etapaObjetivo)) {
    porEtapa.set(etapaObjetivo, { etapa: etapaObjetivo, inicio: ini, fin: fn, nota: nt || null });
  }

  const erroresOrden = validarOrden(porEtapa);
  if (erroresOrden[etapaObjetivo]) {
    return { valido: false, error: erroresOrden[etapaObjetivo] };
  }

  const conflictoPosterior = ETAPAS.find(
    (etapa) => etapa !== etapaObjetivo && Boolean(erroresOrden[etapa]),
  );
  if (conflictoPosterior) {
    const posterior = porEtapa.get(conflictoPosterior);
    if (etapaObjetivo === "propuestas" && conflictoPosterior === "platica") {
      return {
        valido: false,
        error: `No puede empezar después de ${ETIQUETAS_ETAPA.platica} (${formatearDia(posterior.inicio)}).`,
      };
    }
    return {
      valido: false,
      error: `Debe terminar a más tardar el ${formatearDia(posterior.inicio)}, cuando inicia ${ETIQUETAS_ETAPA[conflictoPosterior]}.`,
    };
  }

  return { valido: true, error: null, payload: { inicio: ini, fin: fn, nota: nt || null } };
}

// Rango legible en español:
// - mismo día: "2 dic 2026"
// - mismo mes y año: "2 al 9 dic 2026"
// - mismo año, distinto mes: "28 nov al 9 dic 2026"
// - distinto año: "28 dic 2026 al 5 ene 2027"
export function formatearRango(inicio, fin) {
  const a = descomponerFecha(inicio);
  const b = descomponerFecha(fin);
  if (!a && !b) return "";
  if (!a) return formatearDia(fin);
  if (!b) return formatearDia(inicio);

  const mesA = MESES_CORTOS[a.mes - 1];
  const mesB = MESES_CORTOS[b.mes - 1];

  if (a.anio === b.anio && a.mes === b.mes && a.dia === b.dia) {
    return `${a.dia} ${mesA} ${a.anio}`;
  }
  if (a.anio === b.anio && a.mes === b.mes) {
    return `${a.dia} al ${b.dia} ${mesB} ${b.anio}`;
  }
  if (a.anio === b.anio) {
    return `${a.dia} ${mesA} al ${b.dia} ${mesB} ${b.anio}`;
  }
  return `${a.dia} ${mesA} ${a.anio} al ${b.dia} ${mesB} ${b.anio}`;
}

// Etapa del calendario relevante para una tarjeta según el rol y el estado del
// protocolo. Devuelve { etapa, texto, tipo } o null cuando no aplica mostrar
// fecha límite.
export function etapaRelevante({ rol, protocolo } = {}) {
  const ronda = protocolo?.ronda ?? 1;

  switch (rol) {
    case "alumno":
      if (!protocolo) {
        return { etapa: "registro", texto: "Registro de protocolos", tipo: "ventana" };
      }
      if (protocolo.estado === "registrado" || (protocolo.estado === "en_evaluacion" && ronda === 1)) {
        return { etapa: "evaluacion_1", texto: "Primera evaluación", tipo: "informativa" };
      }
      if (protocolo.estado === "no_aprobado" && ronda === 1) {
        return {
          etapa: "registro_reestructurados",
          texto: "Fecha límite para reenviar tu protocolo",
          tipo: "limite",
        };
      }
      if (protocolo.estado === "en_evaluacion" && ronda === 2) {
        return { etapa: "evaluacion_2", texto: "Segunda evaluación", tipo: "informativa" };
      }
      return null;

    case "sinodal":
      if (!protocolo || protocolo.estado !== "en_evaluacion" || protocolo.mi_evaluacion) {
        return null;
      }
      if (ronda === 2) {
        return { etapa: "evaluacion_2", texto: "Entrega tu evaluación", tipo: "limite" };
      }
      return { etapa: "evaluacion_1", texto: "Entrega tu evaluación", tipo: "limite" };

    case "presidente":
      if (
        !protocolo ||
        protocolo.estado !== "registrado" ||
        (Array.isArray(protocolo.sinodales) && protocolo.sinodales.length > 0)
      ) {
        return null;
      }
      return { etapa: "asignacion_sinodales", texto: "Asigna sinodales", tipo: "limite" };

    case "director":
      if (!protocolo || protocolo.estado !== "no_aprobado" || ronda !== 1) {
        return null;
      }
      return {
        etapa: "registro_reestructurados",
        texto: "El alumno debe reenviar",
        tipo: "limite",
      };

    case "catt_ejecutivo":
      return { etapa: "asignacion_sinodales", texto: "Asignación de sinodales", tipo: "ventana" };

    default:
      return null;
  }
}

// Calcula si faltan 0, 1 o 2 días naturales hasta `fin` usando solo cadenas
// YYYY-MM-DD y sumarDiasFecha (sin new Date("AAAA-MM-DD")).
export function diasParaCierre(fin, hoy = hoyCatt()) {
  if (!fin || !hoy) return null;
  if (fin === hoy) return 0;
  if (fin === sumarDiasFecha(hoy, 1)) return 1;
  if (fin === sumarDiasFecha(hoy, 2)) return 2;
  return null;
}

export function textoUrgenciaCierre(dias) {
  if (dias === 0) return "vence hoy";
  if (dias === 1) return "vence mañana";
  if (dias === 2) return "vence en 2 días";
  return null;
}

// Construye el mensaje de una línea y el estado ("proxima" | "en_curso" | "cerrada")
// para una etapa del calendario. Nunca dice "bloqueado" ni "vencido".
export function describirFechaLimite(textoBase, actividad, hoy = hoyCatt()) {
  if (!textoBase || !actividad) return null;
  const estado = estadoEtapa(actividad, hoy);
  if (estado === "proxima") {
    return {
      estado,
      urgente: false,
      mensaje: `${textoBase}: inicia el ${formatearDiaCorto(actividad.inicio)}`,
    };
  }
  if (estado === "cerrada") {
    return {
      estado,
      urgente: false,
      mensaje: `${textoBase}: la ventana cerró el ${formatearDiaCorto(actividad.fin)}`,
    };
  }
  const dias = diasParaCierre(actividad.fin, hoy);
  const urgencia = textoUrgenciaCierre(dias);
  return {
    estado,
    urgente: Boolean(urgencia),
    mensaje: urgencia
      ? `${textoBase}: hasta el ${formatearDiaCorto(actividad.fin)} (${urgencia})`
      : `${textoBase}: hasta el ${formatearDiaCorto(actividad.fin)}`,
  };
}
