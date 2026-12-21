/**
 * Presentation-layer food photography mapper for Twiggy Genie.
 * Maps existing dataset dish names and restaurant cuisines to locally bundled,
 * CC-licensed / Public Domain WebP photographs in /public/images/food/.
 *
 * NOTE: Images are purely untrusted presentation assets and NEVER influence
 * TrustShield dietary, allergen, budget, availability, or confirmation checks.
 */

const FOOD_BASE = '/images/food';

const EXACT_DISH_IMAGES: Record<string, string> = {
  'aloo paratha': `${FOOD_BASE}/aloo-paratha.webp`,
  'bhel puri': `${FOOD_BASE}/bhel-puri.webp`,
  'butter chicken': `${FOOD_BASE}/butter-chicken.webp`,
  'chettinad chicken': `${FOOD_BASE}/chettinad-chicken.webp`,
  'chicken kathi roll': `${FOOD_BASE}/chicken-kathi-roll.webp`,
  'chilli paneer': `${FOOD_BASE}/chilli-paneer.webp`,
  'chocolate brownie': `${FOOD_BASE}/chocolate-brownie.webp`,
  'chole bhature': `${FOOD_BASE}/chole-bhature.webp`,
  'crab masala': `${FOOD_BASE}/crab-masala.webp`,
  'dabeli': `${FOOD_BASE}/dabeli.webp`,
  'dal makhani': `${FOOD_BASE}/dal-makhani.webp`,
  'egg biryani': `${FOOD_BASE}/egg-biryani.webp`,
  'egg fried rice': `${FOOD_BASE}/egg-fried-rice.webp`,
  'fish fry': `${FOOD_BASE}/fish-fry.webp`,
  'fruit custard': `${FOOD_BASE}/fruit-custard.webp`,
  'grilled chicken bowl': `${FOOD_BASE}/grilled-chicken-bowl.webp`,
  'gulab jamun': `${FOOD_BASE}/gulab-jamun.webp`,
  'hyderabadi chicken biryani': `${FOOD_BASE}/hyderabadi-chicken-biryani.webp`,
  'idli sambar': `${FOOD_BASE}/idli-sambar.webp`,
  'jeera rice': `${FOOD_BASE}/jeera-rice.webp`,
  'kadai paneer': `${FOOD_BASE}/kadai-paneer.webp`,
  'kung pao chicken': `${FOOD_BASE}/kung-pao-chicken.webp`,
  'lemon rice': `${FOOD_BASE}/lemon-rice.webp`,
  'masala dosa': `${FOOD_BASE}/masala-dosa.webp`,
  'medu vada': `${FOOD_BASE}/medu-vada.webp`,
  'millet khichdi': `${FOOD_BASE}/millet-khichdi.webp`,
  'mutton biryani': `${FOOD_BASE}/mutton-biryani.webp`,
  'mysore masala dosa': `${FOOD_BASE}/mysore-masala-dosa.webp`,
  'paneer biryani': `${FOOD_BASE}/paneer-biryani.webp`,
  'paneer butter masala': `${FOOD_BASE}/paneer-butter-masala.webp`,
  'paneer tikka salad': `${FOOD_BASE}/paneer-tikka-salad.webp`,
  'pani puri': `${FOOD_BASE}/pani-puri.webp`,
  'pav bhaji': `${FOOD_BASE}/pav-bhaji.webp`,
  'peanut chikki': `${FOOD_BASE}/peanut-chikki.webp`,
  'prawn curry': `${FOOD_BASE}/prawn-curry.webp`,
  'quinoa salad': `${FOOD_BASE}/quinoa-salad.webp`,
  'rasmalai': `${FOOD_BASE}/rasmalai.webp`,
  'rava upma': `${FOOD_BASE}/rava-upma.webp`,
  'rogan josh': `${FOOD_BASE}/rogan-josh.webp`,
  'schezwan fried rice': `${FOOD_BASE}/schezwan-fried-rice.webp`,
  'sprouts chaat': `${FOOD_BASE}/sprouts-chaat.webp`,
  'vada pav': `${FOOD_BASE}/vada-pav.webp`,
  'veg dum biryani': `${FOOD_BASE}/veg-dum-biryani.webp`,
  'veg hakka noodles': `${FOOD_BASE}/veg-hakka-noodles.webp`,
  'veg manchurian': `${FOOD_BASE}/veg-manchurian.webp`,
  'veg thali (coastal)': `${FOOD_BASE}/veg-thali.webp`,
  'veg thali': `${FOOD_BASE}/veg-thali.webp`,
};

const CUISINE_IMAGES: Record<string, string[]> = {
  'south indian': [
    `${FOOD_BASE}/cuisine-south-indian.webp`,
    `${FOOD_BASE}/mysore-masala-dosa.webp`,
    `${FOOD_BASE}/idli-sambar.webp`,
    `${FOOD_BASE}/masala-dosa.webp`,
    `${FOOD_BASE}/medu-vada.webp`,
    `${FOOD_BASE}/rava-upma.webp`,
  ],
  'north indian': [
    `${FOOD_BASE}/cuisine-north-indian.webp`,
    `${FOOD_BASE}/paneer-butter-masala.webp`,
    `${FOOD_BASE}/dal-makhani.webp`,
    `${FOOD_BASE}/chole-bhature.webp`,
    `${FOOD_BASE}/butter-chicken.webp`,
    `${FOOD_BASE}/aloo-paratha.webp`,
  ],
  chinese: [
    `${FOOD_BASE}/cuisine-chinese.webp`,
    `${FOOD_BASE}/veg-hakka-noodles.webp`,
    `${FOOD_BASE}/veg-manchurian.webp`,
    `${FOOD_BASE}/chilli-paneer.webp`,
    `${FOOD_BASE}/schezwan-fried-rice.webp`,
    `${FOOD_BASE}/kung-pao-chicken.webp`,
  ],
  biryani: [
    `${FOOD_BASE}/cuisine-biryani.webp`,
    `${FOOD_BASE}/hyderabadi-chicken-biryani.webp`,
    `${FOOD_BASE}/veg-dum-biryani.webp`,
    `${FOOD_BASE}/paneer-biryani.webp`,
    `${FOOD_BASE}/mutton-biryani.webp`,
    `${FOOD_BASE}/egg-biryani.webp`,
  ],
  'street food': [
    `${FOOD_BASE}/cuisine-street-food.webp`,
    `${FOOD_BASE}/pani-puri.webp`,
    `${FOOD_BASE}/pav-bhaji.webp`,
    `${FOOD_BASE}/vada-pav.webp`,
    `${FOOD_BASE}/bhel-puri.webp`,
    `${FOOD_BASE}/dabeli.webp`,
  ],
  healthy: [
    `${FOOD_BASE}/cuisine-healthy.webp`,
    `${FOOD_BASE}/quinoa-salad.webp`,
    `${FOOD_BASE}/grilled-chicken-bowl.webp`,
    `${FOOD_BASE}/sprouts-chaat.webp`,
    `${FOOD_BASE}/paneer-tikka-salad.webp`,
    `${FOOD_BASE}/millet-khichdi.webp`,
  ],
  desserts: [
    `${FOOD_BASE}/cuisine-desserts.webp`,
    `${FOOD_BASE}/gulab-jamun.webp`,
    `${FOOD_BASE}/rasmalai.webp`,
    `${FOOD_BASE}/chocolate-brownie.webp`,
    `${FOOD_BASE}/fruit-custard.webp`,
    `${FOOD_BASE}/peanut-chikki.webp`,
  ],
  seafood: [
    `${FOOD_BASE}/cuisine-seafood.webp`,
    `${FOOD_BASE}/prawn-curry.webp`,
    `${FOOD_BASE}/fish-fry.webp`,
    `${FOOD_BASE}/crab-masala.webp`,
    `${FOOD_BASE}/veg-thali.webp`,
  ],
};

export const HERO_IMAGE = `${FOOD_BASE}/hero-feast.webp`;

/** Featured food categories for the Genie Chat welcome discovery strip. */
export const FEATURED_DISCOVERY_CARDS = [
  {
    label: 'Veg Classics',
    prompt: 'North Indian veg dishes like paneer butter masala',
    image: `${FOOD_BASE}/paneer-butter-masala.webp`,
    tag: 'Veg',
  },
  {
    label: 'Non-Veg Specials',
    prompt: 'butter chicken and chicken biryani',
    image: `${FOOD_BASE}/butter-chicken.webp`,
    tag: 'Non-Veg',
  },
  {
    label: 'Royal Biryani',
    prompt: 'i want to eat biryani',
    image: `${FOOD_BASE}/hyderabadi-chicken-biryani.webp`,
    tag: 'All Cities',
  },
  {
    label: 'South Indian',
    prompt: 'Order something spicy South Indian under 300 in Bengaluru',
    image: `${FOOD_BASE}/mysore-masala-dosa.webp`,
    tag: 'Under ₹300',
  },
  {
    label: 'Street Food',
    prompt: 'pani puri and pav bhaji',
    image: `${FOOD_BASE}/pani-puri.webp`,
    tag: 'Chaat',
  },
  {
    label: 'Chinese Wok',
    prompt: 'veg hakka noodles and manchurian',
    image: `${FOOD_BASE}/veg-hakka-noodles.webp`,
    tag: 'Chinese',
  },
  {
    label: 'Sweet Desserts',
    prompt: 'a dessert like gulab jamun or rasmalai',
    image: `${FOOD_BASE}/gulab-jamun.webp`,
    tag: 'Desserts',
  },
  {
    label: 'Healthy Bowls',
    prompt: 'quinoa salad or sprouts chaat',
    image: `${FOOD_BASE}/quinoa-salad.webp`,
    tag: 'Healthy',
  },
];

function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

export function normalizeDishBaseName(name: string): string {
  return name
    .replace(/\s*\((Regular|Special|Large|Combo|Family|Half|Full|Mini)\)\s*$/i, '')
    .trim()
    .toLowerCase();
}

export function getCuisineImage(cuisine: string, restaurantId?: string): string {
  const key = cuisine.trim().toLowerCase();
  const pool = CUISINE_IMAGES[key];
  if (!pool || pool.length === 0) return HERO_IMAGE;
  if (!restaurantId) return pool[0];
  return pool[hashString(restaurantId) % pool.length];
}

export function getDishImage(dishName: string, cuisineFallback?: string): string {
  const base = normalizeDishBaseName(dishName);
  if (EXACT_DISH_IMAGES[base]) {
    return EXACT_DISH_IMAGES[base];
  }

  // Fuzzy keyword fallback when dataset contains future/variant dish names
  if (/biryani/.test(base)) {
    if (/egg/.test(base)) return EXACT_DISH_IMAGES['egg biryani'];
    if (/mutton|lamb/.test(base)) return EXACT_DISH_IMAGES['mutton biryani'];
    if (/paneer/.test(base)) return EXACT_DISH_IMAGES['paneer biryani'];
    if (/chicken/.test(base)) return EXACT_DISH_IMAGES['hyderabadi chicken biryani'];
    return EXACT_DISH_IMAGES['veg dum biryani'];
  }
  if (/mysore/.test(base)) return EXACT_DISH_IMAGES['mysore masala dosa'];
  if (/dosa/.test(base)) return EXACT_DISH_IMAGES['masala dosa'];
  if (/idli/.test(base)) return EXACT_DISH_IMAGES['idli sambar'];
  if (/vada\s*pav/.test(base)) return EXACT_DISH_IMAGES['vada pav'];
  if (/vada/.test(base)) return EXACT_DISH_IMAGES['medu vada'];
  if (/upma/.test(base)) return EXACT_DISH_IMAGES['rava upma'];
  if (/paneer/.test(base)) {
    if (/chilli|chili/.test(base)) return EXACT_DISH_IMAGES['chilli paneer'];
    if (/kadai|karahi/.test(base)) return EXACT_DISH_IMAGES['kadai paneer'];
    if (/salad|tikka/.test(base)) return EXACT_DISH_IMAGES['paneer tikka salad'];
    return EXACT_DISH_IMAGES['paneer butter masala'];
  }
  if (/prawn|shrimp/.test(base)) return EXACT_DISH_IMAGES['prawn curry'];
  if (/crab/.test(base)) return EXACT_DISH_IMAGES['crab masala'];
  if (/fish/.test(base)) return EXACT_DISH_IMAGES['fish fry'];
  if (/noodle|hakka|chow/.test(base)) return EXACT_DISH_IMAGES['veg hakka noodles'];
  if (/manchurian/.test(base)) return EXACT_DISH_IMAGES['veg manchurian'];
  if (/fried\s*rice/.test(base)) {
    return /egg/.test(base)
      ? EXACT_DISH_IMAGES['egg fried rice']
      : EXACT_DISH_IMAGES['schezwan fried rice'];
  }
  if (/salad/.test(base)) return EXACT_DISH_IMAGES['quinoa salad'];
  if (/brownie|chocolate/.test(base)) return EXACT_DISH_IMAGES['chocolate brownie'];
  if (/gulab|jamun/.test(base)) return EXACT_DISH_IMAGES['gulab jamun'];
  if (/rasmalai/.test(base)) return EXACT_DISH_IMAGES['rasmalai'];
  if (/custard/.test(base)) return EXACT_DISH_IMAGES['fruit custard'];
  if (/chikki/.test(base)) return EXACT_DISH_IMAGES['peanut chikki'];
  if (/dal/.test(base)) return EXACT_DISH_IMAGES['dal makhani'];
  if (/chole|bhature/.test(base)) return EXACT_DISH_IMAGES['chole bhature'];
  if (/paratha/.test(base)) return EXACT_DISH_IMAGES['aloo paratha'];
  if (/pav\s*bhaji/.test(base)) return EXACT_DISH_IMAGES['pav bhaji'];
  if (/pani\s*puri|golgappa/.test(base)) return EXACT_DISH_IMAGES['pani puri'];
  if (/bhel/.test(base)) return EXACT_DISH_IMAGES['bhel puri'];
  if (/dabeli/.test(base)) return EXACT_DISH_IMAGES['dabeli'];
  if (/chicken/.test(base)) return EXACT_DISH_IMAGES['butter chicken'];

  if (cuisineFallback) return getCuisineImage(cuisineFallback);
  return HERO_IMAGE;
}

/** Deterministic local inline SVG fallback — guaranteed never to fail network requests. */
export function buildSvgFallbackDataUri(label: string): string {
  const safe = (label || 'Twiggy Genie').replace(/[<>&"']/g, '').slice(0, 26);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="400" viewBox="0 0 640 400">
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#1e293b"/>
        <stop offset="55%" stop-color="#0f172a"/>
        <stop offset="100%" stop-color="#7c2d12"/>
      </linearGradient>
    </defs>
    <rect width="640" height="400" fill="url(#g)"/>
    <circle cx="320" cy="182" r="58" fill="none" stroke="#f59e0b" stroke-opacity="0.45" stroke-width="3"/>
    <circle cx="320" cy="182" r="40" fill="#f59e0b" fill-opacity="0.14"/>
    <path d="M306 164v36M306 164v14a4 4 0 0 0 8 0v-14M310 164v14M334 164c0 10-4 14-8 14v22" stroke="#fde68a" stroke-width="3" stroke-linecap="round" fill="none"/>
    <text x="320" y="274" text-anchor="middle" fill="#f8fafc" font-family="system-ui,sans-serif" font-size="18" font-weight="600">${safe}</text>
    <text x="320" y="298" text-anchor="middle" fill="#cbd5e1" font-family="system-ui,sans-serif" font-size="12">Twiggy Genie</text>
  </svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}
