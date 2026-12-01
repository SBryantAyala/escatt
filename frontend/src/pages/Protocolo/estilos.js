export const claseInput =
  "min-h-13 w-full min-w-0 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm font-medium text-slate-800 outline-none transition duration-200 placeholder:font-normal placeholder:text-slate-500 hover:border-blue-300 focus:border-blue-600 focus:ring-4 focus:ring-blue-100";

export const claseLabel = "mb-2 block text-sm font-semibold text-slate-800";

export const claseArchivo = `${claseInput} px-3 py-2.5 file:mb-2 file:block file:rounded-full file:border-0 file:bg-blue-100 file:px-4 file:py-2 file:text-sm file:font-semibold file:text-blue-700 sm:file:mb-0 sm:file:mr-3 sm:file:inline-block`;

export const claseFoco = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500";

export const claseBotonSecundario = `min-h-10 rounded-full border border-slate-200 px-4 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-60 ${claseFoco}`;

// Botón primario sin tamaño, para los casos que necesitan otro alto o padding.
export const claseBotonPrimarioBase = `rounded-full bg-[#1878B6] text-sm font-semibold text-white transition hover:bg-[#0F5C8C] disabled:opacity-60 ${claseFoco}`;

export const claseBotonPrimario = `min-h-11 px-5 ${claseBotonPrimarioBase}`;

export const claseBotonDeshabilitado = `min-h-11 cursor-not-allowed rounded-full bg-slate-200 px-5 text-sm font-semibold text-slate-600 ${claseFoco}`;

// Encabezados de las secciones secundarias de una pantalla (la principal usa
// text-2xl). Ícono más chico para que la jerarquía se note.
export const claseTituloSecundario = "text-lg font-bold text-slate-900";
export const claseIconoSecundario =
  "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-sky-100 text-[#1878B6]";
