import "dotenv/config";
import express from "express";
import cors from "cors";
import multer from "multer";

import { pool } from "./db/index.js";
import healthRouter from "./routes/health.js";
import usuariosRouter from "./routes/usuarios.js";
import authRouter from "./routes/auth.js";
import academiasRouter from "./routes/academias.js";
import bitacoraRouter from "./routes/bitacora.js";
import elegibilidadRouter from "./routes/elegibilidad.js";
import padronRouter from "./routes/padron.js";
import protocolosRouter from "./routes/protocolos.js";
import cambiosDirectorRouter from "./routes/cambios-director.js";
import cambiosTituloRouter from "./routes/cambios-titulo.js";
import directoresExternosRouter from "./routes/directores-externos.js";
import sesionesRouter from "./routes/sesiones.js";
import calendarioRouter from "./routes/calendario.js";
import { programarVencimiento } from "./lib/vencimiento-tt.js";
import trabajosTerminalesRouter from "./routes/trabajos-terminales.js";
import evaluacionTTRouter from "./routes/evaluacion-tt.js";

const app = express();

app.use(
  cors({
    origin: process.env.CORS_ORIGIN || "http://localhost:5173",
    // Sin esto el navegador no deja leer este header entre orígenes distintos;
    // lo usa el frontend para nombrar el archivo al descargar evidencia TT.
    exposedHeaders: ["Content-Disposition"],
  }),
);
app.use(express.json());

app.get("/", (_req, res) => {
  res.json({ servicio: "ESCATT API", ok: true });
});

// Todas las rutas de la API cuelgan de /api
app.use("/api", healthRouter);
app.use("/api/usuarios", usuariosRouter);
app.use("/api/auth", authRouter);
app.use("/api/academias", academiasRouter);
app.use("/api/bitacora", bitacoraRouter);
app.use("/api/elegibilidad", elegibilidadRouter);
app.use("/api/padron", padronRouter);
app.use("/api/protocolos", protocolosRouter);
app.use("/api/cambios-director", cambiosDirectorRouter);
app.use("/api/cambios-titulo", cambiosTituloRouter);
app.use("/api/directores-externos", directoresExternosRouter);
app.use("/api/sesiones", sesionesRouter);
app.use("/api/calendario", calendarioRouter);
app.use("/api/trabajos-terminales", trabajosTerminalesRouter);
app.use("/api/evaluacion-tt", evaluacionTTRouter);

// Punto único para registrar las rutas de cada pantalla.
// Cada integrante agrega aquí SU router desde su rama feature/*:
//   import otroRouter from "./routes/otro.js";
//   app.use("/api/otro", otroRouter);

// Ruta no encontrada dentro de /api -> JSON en vez del HTML de Express.
app.use("/api", (_req, res) => res.status(404).json({ error: "Ruta no encontrada" }));

// Manejador de errores: cualquier excepción no controlada responde JSON.
// eslint-disable-next-line no-unused-vars
app.use((err, _req, res, _next) => {
  if (err.type === "entity.parse.failed") {
    return res.status(400).json({ error: "El cuerpo de la petición no es JSON válido" });
  }
  if (err instanceof multer.MulterError) {
    const mensajes = {
      LIMIT_FILE_SIZE: "El archivo supera el tamaño máximo permitido (10 MB)",
    };
    return res.status(400).json({ error: mensajes[err.code] || "No se pudo subir el archivo" });
  }
  // Errores propios marcados con `status` (p. ej. el fileFilter de multer en
  // routes/elegibilidad.js) responden con ese código en vez del 500 genérico.
  if (err.status) {
    // Los errores del sistema (p. ej. ENOENT al descargar un archivo que ya no
    // está) traen rutas del servidor en el mensaje: no se muestran.
    if (err.syscall) {
      return res.status(err.status).json({ error: err.status === 404 ? "El archivo ya no está disponible" : "No se pudo leer el archivo" });
    }
    return res.status(err.status).json({ error: err.message });
  }
  console.error("[api] error:", err);
  return res.status(500).json({ error: "Error interno del servidor" });
});

const port = Number(process.env.PORT) || 3000;
app.listen(port, async () => {
  console.log(`[api] ESCATT escuchando en http://localhost:${port}`);
  const { rows } = await pool.query(
    "SELECT count(*) AS n FROM information_schema.tables WHERE table_schema = 'public'",
  );
  console.log(`[api] tablas: ${rows[0].n}`);
  // HU-M3-10: vencimiento automático de la entrega de documentos del TT.
  programarVencimiento();
});
