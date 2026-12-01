# ESCATT — Código

Este repositorio contiene **únicamente el código** del proyecto ESCATT.

## Stack

- **Backend:** Node.js + Express
- **Frontend:** React + Vite + Tailwind CSS (v4, compilado localmente)
- **Base de datos:** PostgreSQL (`pg`)

## Estructura

```
docs/
├── api-protocolos.md   # contrato de API del Módulo 2 (HU-18 a HU-23) y esquema de protocolos
├── api-revocacion-con-aviso.md  # revocar a un docente con asignaciones vigentes (HU-7)
├── api-cambios-titulo.md  # contrato de API del cambio de título del protocolo
├── api-padron-y-externos.md  # padrón de boletas y alumnos de otras escuelas
└── api-sesiones.md     # contrato de API de sesiones y acuerdos de la CATT (y expresidente de academia)
backend/
├── scripts/
│   ├── crear-admin.js           # crea el primer Administrador del sistema
│   ├── seed-demo-usuarios.js    # usuarios de prueba (uno o más por rol)
│   ├── seed-demo-protocolos.js  # protocolos de prueba, uno en cada estado (correr después del anterior)
│   └── asignar-credenciales.js  # asigna contraseña a un usuario desde la terminal
└── src/
    ├── index.js        # arranque, registro de rutas y manejador de errores
    ├── db/index.js     # conexión, esquema y migraciones idempotentes (incluida la del esquema anterior)
    ├── lib/            # roles y permisos, sesiones, acceso a usuarios
    └── routes/         # auth, usuarios, academias, health
frontend/src/
├── App.jsx             # árbol de rutas (react-router), landing, login/registro
├── context/            # SesionContext: usuario en sesión, sin pasarlo por props
├── routes/             # secciones.js (fuente única de nav/roles) + guardas (RequiereSesion, RequiereRol…)
├── lib/                # api, roles (espejo del backend), tema
├── components/
│   ├── ui/              # TablaDatos, EncabezadoFicha, Pestanas, DialogoConfirmacion, Avisos…
│   └── DashboardLayout.jsx, ChipsRol.jsx, íconos
└── pages/
    ├── Panel/          # layout + navegación por roles
    ├── Usuarios/       # Listado (Alumnos / Docentes / Personal CATT), Alta, Detalle
    ├── Academias/      # catálogo de academias (alta, edición, activar/desactivar)
    ├── MiCuenta/       # datos propios + cambio de contraseña
    └── CambiarPassword/
```

### Rutas (frontend)

El frontend usa `react-router-dom` (modo librería, `BrowserRouter`) con rutas
reales: `/`, `/login`, `/registro`, `/cambiar-password`, `/panel/...`. En
desarrollo (`vite dev`), Vite ya resuelve cualquier ruta desconocida contra
`index.html`, así que recargar en `/panel/usuarios/123` funciona sin
configuración extra.

**En producción**, el servidor que sirva los archivos estáticos de
`frontend/dist/` debe redirigir cualquier ruta no encontrada a `index.html`
(fallback de SPA) para que recargar o entrar directo a una URL del panel no
dé 404 a nivel servidor — react-router toma el control desde ahí.

### Modelo de usuarios (Módulo 1)

- `usuarios` guarda lo común; los datos propios viven en tablas de **perfil**:
  `alumnos`, `empleados` → `docentes` / `personal_catt`.
- Los **roles** (`roles` + `usuario_roles`) dicen qué puede hacer cada quien; una
  persona puede tener varios (p. ej. docente + presidente de academia).
- Roles: `admin_sistema`, `catt_ejecutivo`, `catt_auxiliar`, `catt_consulta`,
  `docente`, `presidente_academia`, `alumno`.
- Solo los alumnos de ESCOM se registran solos (`@alumno.ipn.mx`). La CATT da de alta a
  alumnos (también de otras escuelas, con escuela de origen y sin boleta obligatoria) y docentes; el Administrador del sistema da de alta al personal CATT.
  Las cuentas nuevas nacen con contraseña temporal.
- Lo normal es **revocar** una cuenta (baja lógica: conserva el historial y se
  puede reactivar). **Eliminar** borra la cuenta de forma permanente y solo se
  permite si no tiene historial (altas duplicadas o hechas por error).

## Requisitos

- Node.js **20 o superior** (probado con Node 25)
- npm

## Cómo correrlo en local

Abrí **dos terminales**.

### 1. Backend

Necesitas PostgreSQL con la base y el usuario de `.env` ya creados.

```bash
cd backend
cp .env.example .env
npm install
npm run dev            # http://localhost:3000  (GET /api/health)
```

Al arrancar, el backend crea las tablas que falten. Si detecta el **esquema
anterior** (columna `usuarios.tipo`), lo migra solo al modelo de perfiles + roles
conservando ids y contraseñas: alumno → alumno, sinodal → docente (academia
"Sin academia asignada"), personal → Auxiliar CATT.

Después, una sola vez:

```bash
node scripts/crear-admin.js admin@ipn.mx "UnaClave123" "Nombre"   # primer administrador
node scripts/seed-demo-usuarios.js                                # opcional: datos de demo
```

El seed deja las credenciales en `scripts/credenciales-demo.txt` (no se sube a git).

### 2. Frontend

```bash
cd frontend
npm install
npm run dev            # http://localhost:5173
```

Vite hace proxy de `/api` al backend en el puerto 3000, así que no hay líos de CORS
en desarrollo. Si el backend está corriendo, la pantalla base muestra
`status: ok` y `db: conectada`.

## Flujo de trabajo (Git)

- `main` — rama estable e integradora. **Protegida**: solo se actualiza vía Pull Request aprobado.
- Cada integrante trabaja en su rama y abre PR a `main`:

  | Rama | Pantalla | Carpeta |
  |------|----------|---------|
  | `feature/listado-revocar-eliminar` | listado / revocar / eliminar | `frontend/src/pages/Listado/` |
  | `feature/alta-usuario`             | alta de usuario               | `frontend/src/pages/Alta/` |
  | `feature/consultar-modificar`      | consultar / modificar         | `frontend/src/pages/Detalle/` |

- Antes de empezar a trabajar y seguido: `git fetch origin && git merge origin/main`.
- Cada quien trabaja solo dentro de **su** carpeta en `frontend/src/pages/`
  (tabla de arriba) y consume la API ya fija bajo `/api/usuarios` — no toques
  archivos de los demás ni el router del backend, eso ya está cerrado.

## Documentación del proyecto

Contexto, requerimientos, entregas y sprints **no viven aquí**. Están en las
carpetas hermanas, fuera de `01-Codigo`:

- `00-Contexto-Proyecto/`
- `02-Requerimientos-y-Entregas/`
- `03-Sprints/`
