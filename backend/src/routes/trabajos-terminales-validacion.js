import { Router } from "express";

import { enTransaccion } from "../db/index.js";
import { requiereRol } from "../lib/auth.js";
import { MENSAJE_ESTADO_ENTREGA, idPositivo, texto } from "../lib/acceso-documentos-tt.js";
import { MAX_MOTIVO_RECHAZO } from "../lib/entrega-documentos-tt.js";
import { vencerSinFallar } from "../lib/vencimiento-tt.js";
import { ruta } from "../lib/ruta.js";
import { ESTADO_DOCUMENTACION, ESTADO_INSCRITO, ESTADO_LISTO, obtenerTT } from "../lib/trabajos-terminales.js";
import { registrarBitacora } from "../lib/usuarios.js";

// Módulo 3: validación de la documentación por el Secretario Ejecutivo
// (HU-M3-07).
const router = Router();

// Bloquea el TT y su entrega más reciente y comprueba que esté pendiente de
// validar. Devuelve { tt, entrega } o { status, error }.
async function entregaPendiente(client, ttId, entregaId) {
  const { rows } = await client.query(
    "SELECT id, protocolo_id, etapa, estado FROM trabajos_terminales WHERE id = $1 FOR UPDATE",
    [ttId],
  );
  const tt = rows[0];
  if (!tt) return { status: 404, error: "El TT no existe" };
  if (tt.estado !== ESTADO_DOCUMENTACION) {
    return { status: 409, error: MENSAJE_ESTADO_ENTREGA[tt.estado] ?? "El TT no tiene documentación pendiente de validar" };
  }
  const { rows: entregas } = await client.query(
    "SELECT id, numero, estado FROM trabajos_terminales_entregas WHERE tt_id = $1 ORDER BY numero DESC LIMIT 1 FOR UPDATE",
    [ttId],
  );
  const entrega = entregas[0];
  if (!entrega || entrega.id !== entregaId || entrega.estado !== "pendiente") {
    return { status: 409, error: "Esa entrega ya no está pendiente de validar" };
  }
  return { tt, entrega };
}

// POST /api/trabajos-terminales/:id/entregas/:entregaId/aprobar
//   El TT pasa a "listo_para_presentar". Solo catt_ejecutivo.
router.post(
  "/:id/entregas/:entregaId/aprobar",
  requiereRol("catt_ejecutivo"),
  ruta(async (req, res) => {
    const id = idPositivo(req.params.id);
    const entregaId = idPositivo(req.params.entregaId);
    if (!id || !entregaId) return res.status(400).json({ error: "id y entrega deben ser números enteros positivos" });

    // Actualiza los incumplimientos sin afectar las entregas pendientes.
    await vencerSinFallar();
    const resultado = await enTransaccion(async (client) => {
      const previo = await entregaPendiente(client, id, entregaId);
      if (previo.error) return previo;
      await client.query(
        "UPDATE trabajos_terminales_entregas SET estado = 'aprobada', revisada_por = $2, revisada_en = now() WHERE id = $1",
        [entregaId, req.usuario.id],
      );
      await client.query("UPDATE trabajos_terminales SET estado = $2 WHERE id = $1", [id, ESTADO_LISTO]);
      await registrarBitacora(client, req.usuario.id, "aprobar_documentacion_tt", "trabajos_terminales", id, {
        protocolo_id: previo.tt.protocolo_id,
        etapa: previo.tt.etapa,
        entrega_id: entregaId,
        numero: previo.entrega.numero,
      });
      return { status: 200, ficha: await obtenerTT(client, id) };
    });
    if (resultado.error) return res.status(resultado.status).json({ error: resultado.error });
    return res.json(resultado.ficha);
  }),
);

// POST /api/trabajos-terminales/:id/entregas/:entregaId/rechazar { motivo }
//   Motivo obligatorio (máx. MAX_MOTIVO_RECHAZO). El TT vuelve a "inscrito" para
//   que el alumno suba una entrega nueva mientras siga vigente el plazo. Solo
//   catt_ejecutivo.
router.post(
  "/:id/entregas/:entregaId/rechazar",
  requiereRol("catt_ejecutivo"),
  ruta(async (req, res) => {
    const id = idPositivo(req.params.id);
    const entregaId = idPositivo(req.params.entregaId);
    if (!id || !entregaId) return res.status(400).json({ error: "id y entrega deben ser números enteros positivos" });
    const motivo = texto((req.body ?? {}).motivo);
    if (!motivo) return res.status(400).json({ error: "El motivo del rechazo es obligatorio" });
    if (motivo.length > MAX_MOTIVO_RECHAZO) {
      return res.status(400).json({ error: `El motivo admite como máximo ${MAX_MOTIVO_RECHAZO} caracteres` });
    }

    await vencerSinFallar();
    const resultado = await enTransaccion(async (client) => {
      const previo = await entregaPendiente(client, id, entregaId);
      if (previo.error) return previo;
      await client.query(
        `UPDATE trabajos_terminales_entregas
            SET estado = 'rechazada', rechazo_motivo = $3, revisada_por = $2, revisada_en = now()
          WHERE id = $1`,
        [entregaId, req.usuario.id, motivo],
      );
      await client.query("UPDATE trabajos_terminales SET estado = $2 WHERE id = $1", [id, ESTADO_INSCRITO]);
      await registrarBitacora(client, req.usuario.id, "rechazar_documentacion_tt", "trabajos_terminales", id, {
        protocolo_id: previo.tt.protocolo_id,
        etapa: previo.tt.etapa,
        entrega_id: entregaId,
        numero: previo.entrega.numero,
        motivo,
      });
      return { status: 200, ficha: await obtenerTT(client, id) };
    });
    if (resultado.error) return res.status(resultado.status).json({ error: resultado.error });
    return res.json(resultado.ficha);
  }),
);

export default router;
