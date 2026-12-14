import { ROLES_CATT, tieneRol } from "../../lib/roles";
import SeccionProximamente from "../Panel/SeccionProximamente";
import VistaAlumno from "./VistaAlumno";
import VistaCatt from "./VistaCatt";
import VistaDocente from "./VistaDocente";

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
