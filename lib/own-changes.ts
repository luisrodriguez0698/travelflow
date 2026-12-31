// Cambios propios recientes (venta, cotizacion, cliente, proveedor) hechos fuera
// de su lista: al volver a ella, esa fila se ilumina para que veas donde quedo lo
// que guardaste. Memoria de la pestaña (se pierde al recargar, a proposito).

const OWN_CHANGE_TTL = 2 * 60_000;

const ownChanges = new Map<string, number>();
const mountedLists = new Map<string, number>();

/** Anota un cambio propio. Si su lista esta abierta, no: ella misma lo ilumina al momento. */
export function recordOwnChange(entity: string, id: string, now = Date.now()) {
  if (mountedLists.get(entity)) return;
  ownChanges.set(`${entity}:${id}`, now);
}

/** Saca (y olvida) los cambios recientes de esas listas. Los de hace mas de 2 minutos se descartan. */
export function takeOwnChanges(entities: string[], now = Date.now()): string[] {
  const ids: string[] = [];
  for (const [key, at] of ownChanges) {
    const sep = key.indexOf(':');
    const entity = key.slice(0, sep);
    const id = key.slice(sep + 1);
    if (now - at > OWN_CHANGE_TTL) ownChanges.delete(key);
    else if (entities.includes(entity)) {
      ids.push(id);
      ownChanges.delete(key);
    }
  }
  return ids;
}

/** La lista se abrio; devuelve la funcion para cuando se cierra. */
export function listMounted(entities: string[]): () => void {
  entities.forEach((en) => mountedLists.set(en, (mountedLists.get(en) ?? 0) + 1));
  return () => entities.forEach((en) => mountedLists.set(en, Math.max(0, (mountedLists.get(en) ?? 1) - 1)));
}
