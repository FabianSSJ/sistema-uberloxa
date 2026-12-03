/**
 * Búsqueda con RANKING por relevancia: UNA sola fuente de verdad para todo el sistema.
 *
 * No es un filtro sí/no — es un score. Cada entidad define sus campos buscables con un
 * PESO (qué tan fuerte es ese campo). El score de un registro = el MEJOR match que logró,
 * combinando el peso del campo con el tipo de coincidencia:
 *
 *   - igual exacto    → ×3
 *   - empieza con     → ×2   (prefijo: "lu" matchea "Lucrecia" fuerte)
 *   - contiene        → ×1   (en el medio: "lu" en "caluma" matchea débil)
 *
 * Así "lu" pone a Lucrecia (nombre prefijo: 50×2=100) muy por encima de un cliente cuya
 * dirección dice "caluma" (15×1=15). El ruido se hunde, lo relevante flota.
 *
 * IMPORTANTE: estos pesos están ESPEJADOS en el backend (clientes.service.ts → findPaginated,
 * ranking SQL). Si tocás un peso acá, actualizá el otro lado para mantener consistencia.
 */

// --- Definición de campos + pesos por entidad (única fuente de verdad) ---

interface FieldDef<T> {
  weight: number;
  get: (x: T) => unknown;
  /** Si es true, SOLO cuenta la coincidencia exacta (no prefijo ni "contiene"). Ej: código: "12" → solo el 12. */
  exact?: boolean;
}

const CLIENTE_FIELDS: FieldDef<any>[] = [
  { weight: 100, get: (c) => c?.codigo, exact: true },
  { weight: 50, get: (c) => c?.nombre },
  { weight: 40, get: (c) => c?.telefono },
  { weight: 40, get: (c) => c?.telefonoAlt },
  { weight: 20, get: (c) => c?.sector?.nombre },
  { weight: 15, get: (c) => c?.direccion },
  { weight: 10, get: (c) => c?.descripcion },
];

const UNIDAD_FIELDS: FieldDef<any>[] = [
  { weight: 50, get: (u) => u?.numeroUnidad },
  { weight: 50, get: (u) => u?.placa },
  { weight: 45, get: (u) => u?.choferNombre },
  { weight: 40, get: (u) => u?.choferTelefono },
  { weight: 20, get: (u) => u?.vehiculo },
  { weight: 15, get: (u) => u?.modelo?.nombre },
  { weight: 15, get: (u) => u?.modelo?.marca?.nombre },
  { weight: 10, get: (u) => u?.color },
  { weight: 10, get: (u) => u?.anio },
];

const CARRERA_FIELDS: FieldDef<any>[] = [
  // OJO con los identificadores "numéricos" acá: NO incluir r.id (PK interna, invisible)
  // NI r.numeroDiario (el "#1" de la card): ese contador se REINICIA todos los días
  // (carreras.service.ts: `count + 1` sobre las carreras de hoy), así que "carrera #1" existe
  // una vez por cada día del historial. Si entra al score, buscar "1" trae carreras de fechas
  // completamente distintas sin ninguna unidad en común — exactamente el bug reportado.
  // El identificador numérico real y estable es el número de unidad (u.numeroUnidad).
  { weight: 60, get: (r) => r?.creadoPor?.nombre },
  { weight: 60, get: (r) => r?.creadoPor?.username },
  // Datos del cliente
  { weight: 100, get: (r) => r?.cliente?.codigo, exact: true },
  { weight: 50, get: (r) => r?.cliente?.nombre },
  { weight: 40, get: (r) => r?.cliente?.telefono },
  { weight: 20, get: (r) => r?.cliente?.sector?.nombre },
  { weight: 15, get: (r) => r?.cliente?.direccion },
  // Datos de la unidad asignada
  { weight: 50, get: (r) => r?.unidad?.numeroUnidad },
  { weight: 50, get: (r) => r?.unidad?.placa },
  { weight: 45, get: (r) => r?.unidad?.choferNombre },
  { weight: 40, get: (r) => r?.unidad?.choferTelefono },
  // Estado y notas
  { weight: 30, get: (r) => r?.estado },
  { weight: 10, get: (r) => r?.notas },
];

const USUARIO_FIELDS: FieldDef<any>[] = [
  { weight: 50, get: (u) => u?.nombre },
  { weight: 40, get: (u) => u?.username },
  { weight: 30, get: (u) => u?.rol },
  { weight: 10, get: (u) => (Array.isArray(u?.modulosPermitidos) ? u.modulosPermitidos.join(' ') : '') },
];


// Bandeja de "Nuevos clientes": no tienen código; además de sus datos se busca por la
// primera carrera (la que muestra la tarjeta: Charlie y unidad).
const PENDIENTE_FIELDS: FieldDef<any>[] = [
  { weight: 50, get: (c) => c?.nombre },
  { weight: 45, get: (c) => c?.carreras?.[0]?.creadoPor?.nombre },
  { weight: 45, get: (c) => c?.carreras?.[0]?.creadoPor?.username },
  { weight: 40, get: (c) => c?.telefono },
  { weight: 40, get: (c) => c?.telefonoAlt },
  { weight: 40, get: (c) => c?.carreras?.[0]?.unidad?.numeroUnidad },
  { weight: 35, get: (c) => c?.carreras?.[0]?.unidad?.choferNombre },
  { weight: 20, get: (c) => c?.sector?.nombre },
  { weight: 15, get: (c) => c?.direccion },
  { weight: 10, get: (c) => c?.descripcion },
];

// --- Núcleo del scoring ---

const norm = (v: unknown): string => (v == null ? '' : String(v).toLowerCase());

/** Multiplicador según el tipo de coincidencia: exacto ×3, prefijo ×2, contiene ×1, nada 0. */
const matchMultiplier = (value: unknown, query: string): number => {
  const v = norm(value);
  if (!v) return 0;
  if (v === query) return 3;
  if (v.startsWith(query)) return 2;
  if (v.includes(query)) return 1;
  return 0;
};

/** Score de un registro = el mejor (peso × multiplicador) entre todos sus campos. */
const scoreFields = <T>(item: T, query: string, fields: FieldDef<T>[]): number => {
  const q = query.toLowerCase().trim();
  if (!q) return 0;
  let best = 0;
  for (const f of fields) {
    // Campos 'exact' (ej. código): solo suman si coinciden EXACTO. El resto: exacto/prefijo/contiene.
    const mult = f.exact ? (norm(f.get(item)) === q ? 3 : 0) : matchMultiplier(f.get(item), q);
    const s = f.weight * mult;
    if (s > best) best = s;
  }
  return best;
};

/**
 * Ordena una lista por relevancia: puntúa, descarta lo que no matchea (score 0) y ordena
 * de mayor a menor. Sin query devuelve la lista tal cual (no filtra ni reordena).
 * El sort de JS es estable: ante mismo score, se respeta el orden original.
 */
export const rankBy = <T>(items: T[], query: string, scoreFn: (item: T, q: string) => number): T[] => {
  if (!query || !query.trim()) return items;
  return items
    .map((item) => ({ item, score: scoreFn(item, query) }))
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((s) => s.item);
};

// --- Scorers por entidad (para buscadores de listas) ---

export const scoreCliente = (cliente: any, query: string): number => {
  const q = query.trim();
  // Query PURAMENTE NUMÉRICA = búsqueda por CÓDIGO: solo coincidencia exacta.
  // Así "12" trae únicamente el código 12 (no el 120, ni nombres/direcciones que contengan "12").
  if (/^\d+$/.test(q)) return String(cliente?.codigo ?? '') === q ? 300 : 0;
  return scoreFields(cliente, query, CLIENTE_FIELDS);
};
export const scoreUnidad = (unidad: any, query: string): number => scoreFields(unidad, query, UNIDAD_FIELDS);
export const scoreCarrera = (carrera: any, query: string): number => {
  const q = query.trim();
  // Query PURAMENTE NUMÉRICA = búsqueda por NÚMERO DE UNIDAD (identificador real y estable),
  // con el código de cliente como segundo criterio también exacto. NO se usa r.numeroDiario
  // (se reinicia cada día, ver comentario en CARRERA_FIELDS) ni ningún otro campo por
  // "contiene": "1" no debe traer la unidad "10", un teléfono o una dirección con un 1 adentro.
  //
  // OJO: numeroUnidad es un campo STRING libre (schema.prisma: String? @unique), así que en la
  // DB puede estar guardado con cero adelante ("01", "03"...). Comparar como STRING ("01"==="1")
  // da false y no matchea nada — hay que comparar como NÚMERO (Number("01")===Number("1")) para
  // que "1" encuentre la unidad Nº 01 sin volver a abrir la puerta a matches por "contiene".
  if (/^\d+$/.test(q)) {
    const qNum = Number(q);
    const numUnidad = carrera?.unidad?.numeroUnidad;
    if (numUnidad != null && Number(numUnidad) === qNum) return 300;
    if (String(carrera?.cliente?.codigo ?? '') === q) return 200;
    return 0;
  }
  return scoreFields(carrera, query, CARRERA_FIELDS);
};
export const scorePendiente = (cliente: any, query: string): number => {
  const q = query.trim();
  // Query PURAMENTE NUMÉRICA: número de unidad exacto (igual que en carreras). Recién desde
  // 4 dígitos se busca también en el resto de campos (teléfono), para que "1" no traiga todo.
  if (/^\d+$/.test(q)) {
    const numUnidad = cliente?.carreras?.[0]?.unidad?.numeroUnidad;
    if (numUnidad != null && Number(numUnidad) === Number(q)) return 300;
    if (q.length < 4) return 0;
  }
  return scoreFields(cliente, query, PENDIENTE_FIELDS);
};
export const scoreUsuario =(usuario: any, query: string): number => scoreFields(usuario, query, USUARIO_FIELDS);

// --- searchText para opciones de <Select> (busca por todos los campos, no solo el label visible) ---

const toSearchText = <T>(item: T, fields: FieldDef<T>[]): string =>
  fields
    .map((f) => f.get(item))
    .filter((v) => v != null && v !== '')
    .join(' ');

export const clienteSearchText = (cliente: any): string => toSearchText(cliente, CLIENTE_FIELDS);
export const unidadSearchText = (unidad: any): string => toSearchText(unidad, UNIDAD_FIELDS);
