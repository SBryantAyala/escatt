import { ROLES_CATT, tieneRol } from "../../lib/roles";
import SeccionProximamente from "../Panel/SeccionProximamente";
import VistaAlumno from "./VistaAlumno";
import VistaCatt from "./VistaCatt";

// Sección «Trabajo Terminal» (Módulo 3): el alumno ve el TT de su equipo y la
// CATT lista y da de alta los TT inscritos.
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
