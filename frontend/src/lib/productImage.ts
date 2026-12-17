// Fallbacks gamer por categoría — cuando un producto no trae imageUrl
// y el seed/admin no la cargó, se usa una imagen acorde al rubro.
//
// El lookup es tolerante: normaliza acentos, mayúsculas, plurales y espacios,
// así que "Placas de Video", "placas de video" y "Placa de Video" caen todas
// en el mismo fallback. Si una URL remota falla, `ProductImage` degrada sola
// al placeholder SVG inline, así que un id muerto nunca rompe la UI.

const UNSPLASH = (id: string) => `https://images.unsplash.com/${id}?w=800&q=80`;

/** Claves ya normalizadas (sin acentos, minúsculas). */
const CATEGORY_FALLBACK: Record<string, string> = {
  // --- catálogo gamer original ---
  consolas: UNSPLASH("photo-1486572788966-cfd3df1f5b42"),
  mandos: UNSPLASH("photo-1593305841991-05c297ba4575"),
  auriculares: UNSPLASH("photo-1545127398-14699f92334b"),
  mouse: UNSPLASH("photo-1527864550417-7fd91fc51a46"),
  teclados: UNSPLASH("photo-1541140532154-b024d705b90a"),
  monitores: UNSPLASH("photo-1593640408182-31c70c8268f5"),
  sillas: UNSPLASH("photo-1592078615290-033ee584e267"),
  streaming: UNSPLASH("photo-1611532736597-de2d4265fba3"),
  juegos: UNSPLASH("photo-1556438064-2d7646166914"),
  accesorios: UNSPLASH("photo-1542751371-adc38448a05e"),

  // --- componentes de PC (docs/compatibilidad-pc.md) ---
  procesadores: UNSPLASH("photo-1555617981-dac3880eac6e"),
  motherboards: UNSPLASH("photo-1518770660439-4636190af475"),
  "memorias ram": UNSPLASH("photo-1562976540-1502c2145186"),
  "placas de video": UNSPLASH("photo-1591488320449-011701bb6704"),
  almacenamiento: UNSPLASH("photo-1597872200969-2b65d56bd16b"),
  fuentes: UNSPLASH("photo-1624705002806-5d72df19c3ad"),
  gabinetes: UNSPLASH("photo-1587202372775-e229f172b9d7"),
  refrigeracion: UNSPLASH("photo-1587202372634-32705e3bf49c"),
  perifericos: UNSPLASH("photo-1527864550417-7fd91fc51a46"),
};

/**
 * Sinónimos → clave canónica. Cubre las variantes con las que el admin/seed
 * puede cargar la misma categoría (singular, sigla, nombre en inglés).
 */
const CATEGORY_ALIASES: Record<string, string> = {
  procesador: "procesadores",
  cpu: "procesadores",
  cpus: "procesadores",
  motherboard: "motherboards",
  mother: "motherboards",
  mothers: "motherboards",
  "placa madre": "motherboards",
  "placas madre": "motherboards",
  ram: "memorias ram",
  rams: "memorias ram",
  memoria: "memorias ram",
  memorias: "memorias ram",
  "memoria ram": "memorias ram",
  gpu: "placas de video",
  gpus: "placas de video",
  "placa de video": "placas de video",
  "tarjeta grafica": "placas de video",
  "tarjetas graficas": "placas de video",
  ssd: "almacenamiento",
  ssds: "almacenamiento",
  hdd: "almacenamiento",
  nvme: "almacenamiento",
  disco: "almacenamiento",
  discos: "almacenamiento",
  "disco rigido": "almacenamiento",
  "discos rigidos": "almacenamiento",
  fuente: "fuentes",
  psu: "fuentes",
  "fuente de alimentacion": "fuentes",
  "fuentes de alimentacion": "fuentes",
  gabinete: "gabinetes",
  case: "gabinetes",
  cases: "gabinetes",
  cooler: "refrigeracion",
  coolers: "refrigeracion",
  cooling: "refrigeracion",
  ventiladores: "refrigeracion",
  periferico: "perifericos",
  monitor: "monitores",
  teclado: "teclados",
  mouses: "mouse",
  consola: "consolas",
  mando: "mandos",
  joystick: "mandos",
  joysticks: "mandos",
  gamepad: "mandos",
  gamepads: "mandos",
  auricular: "auriculares",
  headset: "auriculares",
  headsets: "auriculares",
  silla: "sillas",
  "silla gamer": "sillas",
  "sillas gamer": "sillas",
  juego: "juegos",
  accesorio: "accesorios",
};

const DEFAULT_FALLBACK = UNSPLASH("photo-1542751371-adc38448a05e");

/** Minúsculas, sin acentos y con espacios colapsados. */
function normalizeCategory(category: string): string {
  return category
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** Fallback de imagen para una categoría (o `null` si no hay uno específico). */
export function categoryFallbackImage(
  category: string | null | undefined
): string | null {
  if (!category) return null;
  const key = normalizeCategory(category);
  const canonical = CATEGORY_ALIASES[key] ?? key;
  return CATEGORY_FALLBACK[canonical] ?? null;
}

/**
 * URL cargada a mano por el admin, lista para usar en `src`. Solo http(s) e imagenes
 * embebidas: cualquier otro esquema (`javascript:`, `file:`…) o una URL rota da `null`
 * y la imagen cae en el fallback de la categoria.
 */
export function safeImageUrl(imageUrl: string | null | undefined): string | null {
  const raw = imageUrl?.trim();
  if (!raw) return null;
  let url: URL;
  try {
    url = new URL(raw, window.location.origin);
  } catch {
    return null;
  }
  const allowed = ["http:", "https:"].includes(url.protocol) || /^data:image\//i.test(url.href);
  // `href` ya viene codificada: encodeURI solo duplicaria los `%`, por eso se restauran.
  return allowed ? encodeURI(url.href).replace(/%25/g, "%") : null;
}

export function productImage(
  imageUrl: string | null | undefined,
  category?: string | null
): string {
  const own = safeImageUrl(imageUrl);
  if (own) return own;
  return categoryFallbackImage(category) ?? DEFAULT_FALLBACK;
}
