// Íconos de línea propios (sin librería), 24x24, trazo en currentColor.
// Se usan en el sidebar del panel, los accesos rápidos y el topbar.

const COMUN = {
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.8,
  strokeLinecap: "round",
  strokeLinejoin: "round",
  "aria-hidden": "true",
};

export function IconoInicio({ className = "h-5 w-5" }) {
  return (
    <svg {...COMUN} className={className}>
      <path d="M3 10.5 12 4l9 6.5" />
      <path d="M5 9.5V20h14V9.5" />
      <path d="M10 20v-5h4v5" />
    </svg>
  );
}

export function IconoUsuarios({ className = "h-5 w-5" }) {
  return (
    <svg {...COMUN} className={className}>
      <path d="M16 19v-1a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v1" />
      <circle cx="9" cy="7" r="3" />
      <path d="M22 19v-1a4 4 0 0 0-3-3.85" />
      <path d="M16 4.13a4 4 0 0 1 0 7.75" />
    </svg>
  );
}

export function IconoAltaUsuario({ className = "h-5 w-5" }) {
  return (
    <svg {...COMUN} className={className}>
      <path d="M15 19v-1a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v1" />
      <circle cx="8.5" cy="7" r="3" />
      <path d="M19 8v6M22 11h-6" />
    </svg>
  );
}

export function IconoDocumento({ className = "h-5 w-5" }) {
  return (
    <svg {...COMUN} className={className}>
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
      <path d="M14 3v5h5" />
      <path d="M9 13h6M9 17h6" />
    </svg>
  );
}

export function IconoFlujo({ className = "h-5 w-5" }) {
  return (
    <svg {...COMUN} className={className}>
      <rect x="3" y="4" width="7" height="6" rx="1.5" />
      <rect x="14" y="14" width="7" height="6" rx="1.5" />
      <path d="M6.5 10v3a4 4 0 0 0 4 4h3" />
    </svg>
  );
}

export function IconoPresentacion({ className = "h-5 w-5" }) {
  return (
    <svg {...COMUN} className={className}>
      <path d="M3 4h18" />
      <path d="M4 4v10a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V4" />
      <path d="M12 16v4M9 20h6" />
    </svg>
  );
}

export function IconoSalir({ className = "h-5 w-5" }) {
  return (
    <svg {...COMUN} className={className}>
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
      <path d="M16 17l5-5-5-5" />
      <path d="M21 12H9" />
    </svg>
  );
}

export function IconoMenu({ className = "h-5 w-5" }) {
  return (
    <svg {...COMUN} className={className}>
      <path d="M3 6h18M3 12h18M3 18h18" />
    </svg>
  );
}

export function IconoCerrar({ className = "h-5 w-5" }) {
  return (
    <svg {...COMUN} className={className}>
      <path d="M18 6 6 18M6 6l12 12" />
    </svg>
  );
}

export function IconoCuenta({ className = "h-5 w-5" }) {
  return (
    <svg {...COMUN} className={className}>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1" />
    </svg>
  );
}

export function IconoAcademia({ className = "h-5 w-5" }) {
  return (
    <svg {...COMUN} className={className}>
      <path d="m2 9 10-5 10 5-10 5z" />
      <path d="M6 11.5V16c0 1.2 2.7 3 6 3s6-1.8 6-3v-4.5" />
      <path d="M22 9v6" />
    </svg>
  );
}

export function IconoCalendario({ className = "h-5 w-5" }) {
  return (
    <svg {...COMUN} className={className}>
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <path d="M3 10h18M8 3v4M16 3v4" />
      <path d="M8 15h3" />
    </svg>
  );
}

export function IconoAlerta({ className = "h-5 w-5" }) {
  return (
    <svg {...COMUN} className={className}>
      <path d="M12 9v4" />
      <path d="M12 17h.01" />
      <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
    </svg>
  );
}

export function IconoEditar({ className = "h-5 w-5" }) {
  return (
    <svg {...COMUN} className={className}>
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
    </svg>
  );
}

export function IconoCandado({ className = "h-5 w-5" }) {
  return (
    <svg {...COMUN} className={className}>
      <rect x="5" y="11" width="14" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </svg>
  );
}

export function IconoSubir({ className = "h-5 w-5" }) {
  return (
    <svg {...COMUN} className={className}>
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <path d="M17 8 12 3 7 8" />
      <path d="M12 3v12" />
    </svg>
  );
}
