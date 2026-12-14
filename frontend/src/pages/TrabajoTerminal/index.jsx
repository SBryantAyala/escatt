import { ROLES_CATT, tieneRol } from "../../lib/roles";
import SeccionProximamente from "../Panel/SeccionProximamente";
import VistaAlumno from "./VistaAlumno";
import VistaCatt from "./VistaCatt";

// Sección «Trabajo Terminal» (Módulo 3): el alumno ve el TT de su equipo y
// entrega su documentación y la CATT lista, da de alta y valida. El docente ve
// los TT que dirige en VistaDirector (ruta propia).
export default function TrabajoTerminalPage({ actor }) {
  if (tieneRol(actor, ...ROLES_CATT)) return <VistaCatt actor={actor} />;
  if (tieneRol(actor, "alumno")) return <VistaAlumno />;
  return (
    <SeccionProximamente
      titulo="Trabajo Terminal"
      descripcion="Esta sección estará disponible para tu rol en un próximo sprint."
    />
  );
}
