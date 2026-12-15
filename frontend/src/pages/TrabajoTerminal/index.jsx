import { ROLES_CATT, tieneRol } from "../../lib/roles";
import SeccionProximamente from "../Panel/SeccionProximamente";
import VistaAlumno from "./VistaAlumno";
import VistaCatt from "./VistaCatt";
import VistaDocente from "./VistaDocente";

// Sección «Trabajo Terminal»: el alumno ve el TT de su equipo, entrega su
// documentación y consulta su evaluación (Módulo 4); la CATT lista, da de alta,
// valida y evalúa. El docente ve los TT que dirige en VistaDirector (ruta propia)
// y su vista de evaluación en VistaDocente.
export default function TrabajoTerminalPage({ actor }) {
  if (tieneRol(actor, ...ROLES_CATT)) return <VistaCatt actor={actor} />;
  if (tieneRol(actor, "docente")) return <VistaDocente actor={actor} />;
  if (tieneRol(actor, "alumno")) return <VistaAlumno actor={actor} />;
  return (
    <SeccionProximamente
      titulo="Trabajo Terminal"
      descripcion="Esta sección estará disponible para tu rol en un próximo sprint."
    />
  );
}
