export function ordenarPorNombre(lista) {
  return [...lista].sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
}

export function nombreDirector(director) {
  return director.externo && director.institucion ? `${director.nombre} (${director.institucion})` : director.nombre;
}

export function etiquetaDirectores(lista) {
  return lista?.length > 1 ? "Directores:" : "Director:";
}

export function claveDirector(director) {
  return director.externo ? `e:${director.externo_id}` : `d:${director.id}`;
}

export function separarClave(clave) {
  const [tipo, id] = clave.split(":");
  return { externo: tipo === "e", id };
}
