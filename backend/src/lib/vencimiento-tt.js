import { enTransaccion } from "../db/index.js";
import { ETAPA_ENTREGA_TT, hoyCatt } from "./calendario.js";
import { ESTADO_DOCUMENTACION, ESTADO_INCUMPLIMIENTO, ESTADO_INSCRITO } from "./trabajos-terminales.js";
import { registrarBitacora } from "./usuarios.js";

// Módulo 3: vencimiento automático de la fecha límite de entrega (HU-M3-10).

export const MAX_MOTIVO_RESOLUCION = 500;

// Pasa a reprobado_incumplimiento los TT que siguen en inscrito o con la
// documentación entregada sin validar cuando ya pasó la fecha límite de la
// entrega del Calendario de su periodo. Es idempotente: un TT ya reprobado, o
// que la CATT validó o exentó, no se vuelve a tocar, y correrla dos veces seguidas
// no cambia nada. Sin fecha publicada para el periodo no hace nada.
// `hoy` (YYYY-MM-DD) se puede pasar en las pruebas. Devuelve los TT vencidos.
export async function vencerTTsIncumplidos({ hoy = hoyCatt() } = {}) {
  return enTransaccion(async (client) => {
    const { rows } = await client.query(
      `WITH vencidos AS (
         SELECT t.id, t.estado AS anterior, to_char(a.fin, 'YYYY-MM-DD') AS fecha_limite
           FROM trabajos_terminales t
           JOIN calendario_periodo c ON c.periodo = t.periodo AND c.publicado_en IS NOT NULL
           JOIN calendario_actividades a ON a.periodo = c.periodo AND a.etapa = $3
          WHERE t.estado = ANY($1)
            AND NOT t.exento_vencimiento
            AND a.fin < $2::date
            FOR UPDATE OF t SKIP LOCKED
       )
       UPDATE trabajos_terminales t
          SET estado = $4,
              incumplimiento_en = now(),
              incumplimiento_motivo = 'No se validó la documentación antes de la fecha límite de entrega (' || v.fecha_limite || ')'
         FROM vencidos v
        WHERE t.id = v.id
       RETURNING t.id, t.protocolo_id, t.etapa, t.periodo, v.anterior, v.fecha_limite, t.incumplimiento_motivo`,
      [[ESTADO_INSCRITO, ESTADO_DOCUMENTACION], hoy, ETAPA_ENTREGA_TT, ESTADO_INCUMPLIMIENTO],
    );
    for (const r of rows) {
      await registrarBitacora(client, null, "vencimiento_trabajo_terminal", "trabajos_terminales", r.id, {
        actor: "sistema",
        protocolo_id: r.protocolo_id,
        etapa: r.etapa,
        periodo: r.periodo,
        estado_anterior: r.anterior,
        fecha_limite: r.fecha_limite,
        motivo: r.incumplimiento_motivo,
      });
    }
    return rows;
  });
}

// Llamada que no deja caer a quien la usa: el vencimiento corre antes de
// listar y de validar, y un fallo aquí no debe impedir esas consultas.
export async function vencerSinFallar() {
  try {
    return await vencerTTsIncumplidos();
  } catch (err) {
    console.error("[trabajos-terminales] vencimiento:", err);
    return [];
  }
}

// Corre el vencimiento al arrancar y cada TT_VENCIMIENTO_MINUTOS (60 por
// defecto). El temporizador no mantiene vivo el proceso.
export function programarVencimiento() {
  const minutos = Number(process.env.TT_VENCIMIENTO_MINUTOS) || 60;
  vencerSinFallar().then((v) => {
    if (v.length) console.log(`[trabajos-terminales] vencidos al arrancar: ${v.length}`);
  });
  const temporizador = setInterval(() => {
    vencerSinFallar();
  }, minutos * 60 * 1000);
  temporizador.unref();
  return temporizador;
}
