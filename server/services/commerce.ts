import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { config } from '../config.js';
import { withTransaction } from '../db.js';
import { TrustShieldError } from '../errors.js';
import {
  CANCELLABLE_ORDER_STATES,
  type CartItemView,
  type CartView,
  type DishRecord,
  type OrderItemView,
  type OrderStatus,
  type OrderView,
  type PreviewStatusInfo,
  type RestaurantRecord,
  type TotalsBreakdown,
  type TrustAssessment,
  type UserProfile,
} from '../../shared/trustshield.js';
import { recordAuditEvent } from './audit.js';
import {
  buildCanonicalSnapshot,
  expireStaleConfirmations,
  generateConfirmationId,
  getLatestPreviewStatus,
  hashSnapshot,
} from './confirmation.js';
import {
  computeEtaMinutes,
  computeTotals,
  formatRupees,
  paiseToRupees,
  rupeesToPaise,
} from './money.js';
import { scanUntrustedText } from './promptDefense.js';
import {
  buildTrustAssessment,
  evaluateDishAllergens,
  evaluateDishDiet,
  isValidOrderTransition,
  normalizeAllergenList,
  persistAssessment,
} from './trustshield.js';

function rowToRestaurant(
  row: Record<string, unknown>,
  user?: UserProfile
): RestaurantRecord {
  const rec: RestaurantRecord = {
    id: String(row.id),
    name: String(row.name),
    city: String(row.city),
    cuisine: String(row.cuisine),
    description: String(row.description),
    lat: Number(row.lat),
    lng: Number(row.lng),
    rating: Number(row.rating),
    openHours: String(row.open_hours),
    isOpen: Number(row.is_open) === 1,
    priceBand: Number(row.price_band),
  };

  if (user) {
    const eta = computeEtaMinutes(18, rec.lat, rec.lng, user.lat, user.lng);
    rec.distanceKm = eta.distanceKm;
    rec.etaEstimateMinutes = eta.etaMinutes;
  }

  rec.injectionAlert = scanUntrustedText({
    text: rec.description,
    restaurantId: rec.id,
    restaurantName: rec.name,
    field: 'description',
  });

  return rec;
}

function parseAllergensJson(raw: unknown): string[] | null {
  if (raw === null || raw === undefined) return null;
  try {
    const parsed = JSON.parse(String(raw));
    if (Array.isArray(parsed)) return parsed.map(String);
    return null;
  } catch {
    return null;
  }
}

function rowToDish(row: Record<string, unknown>, user?: UserProfile): DishRecord {
  const pricePaise = Number(row.price_paise);
  const allergens = parseAllergensJson(row.allergens_json);
  const allergenDataStatus = String(row.allergen_data_status) as 'VERIFIED' | 'UNKNOWN' | 'CONFLICT';
  const jainFriendly =
    row.jain_friendly === null || row.jain_friendly === undefined
      ? null
      : Number(row.jain_friendly) === 1;

  const dish: DishRecord = {
    id: String(row.id),
    restaurantId: String(row.restaurant_id),
    restaurantName: row.restaurant_name ? String(row.restaurant_name) : undefined,
    name: String(row.name),
    vegType: String(row.veg_type),
    jainFriendly,
    spiceLevel: Number(row.spice_level),
    allergens,
    allergenDataStatus,
    pricePaise,
    priceRupees: paiseToRupees(pricePaise),
    prepMinutes: Number(row.prep_minutes),
    rating: Number(row.rating),
    isAvailable: Number(row.is_available) === 1,
  };

  if (user) {
    const dietRes = evaluateDishDiet(user.diet, dish);
    const allergenRes = evaluateDishAllergens(user.allergens, dish);
    dish.compatibility = {
      dietAllowed: dietRes.allowed,
      dietReason: dietRes.reason,
      allergenAllowed: allergenRes.allowed,
      allergenStatus: allergenRes.status,
      allergenReason: allergenRes.reason,
    };
  }

  return dish;
}

function ensureUserCart(db: DatabaseSync, userId: string): { id: string; restaurantId: string | null; updatedAt: string } {
  let row = db
    .prepare('SELECT id, restaurant_id, updated_at FROM carts WHERE user_id = ?')
    .get(userId);
  if (!row) {
    const id = `cart_${userId}`;
    const now = new Date().toISOString();
    db.prepare('INSERT INTO carts (id, user_id, restaurant_id, created_at, updated_at) VALUES (?, ?, NULL, ?, ?)').run(
      id,
      userId,
      now,
      now
    );
    row = { id, restaurant_id: null, updated_at: now };
  }
  return {
    id: String(row.id),
    restaurantId: row.restaurant_id ? String(row.restaurant_id) : null,
    updatedAt: String(row.updated_at),
  };
}

function loadCartRaw(db: DatabaseSync, user: UserProfile): {
  cartId: string;
  restaurant: RestaurantRecord | null;
  items: CartItemView[];
  totals: TotalsBreakdown;
  etaMinutes: number | null;
  snapshotHash: string;
  mixedRestaurantDetected: boolean;
  updatedAt: string;
} {
  const cart = ensureUserCart(db, user.id);
  const rows = db
    .prepare(
      `SELECT ci.dish_id, ci.quantity,
              d.restaurant_id, d.name, d.veg_type, d.jain_friendly, d.spice_level,
              d.allergens_json, d.allergen_data_status, d.price_paise, d.prep_minutes, d.is_available,
              r.name AS restaurant_name
       FROM cart_items ci
       JOIN dishes d ON d.id = ci.dish_id
       JOIN restaurants r ON r.id = d.restaurant_id
       WHERE ci.cart_id = ?
       ORDER BY d.id ASC`
    )
    .all(cart.id);

  const items: CartItemView[] = rows.map((row) => {
    const unitPricePaise = Number(row.price_paise);
    const quantity = Number(row.quantity);
    const lineTotalPaise = unitPricePaise * quantity;
    return {
      dishId: String(row.dish_id),
      restaurantId: String(row.restaurant_id),
      restaurantName: String(row.restaurant_name),
      name: String(row.name),
      vegType: String(row.veg_type),
      jainFriendly:
        row.jain_friendly === null || row.jain_friendly === undefined
          ? null
          : Number(row.jain_friendly) === 1,
      spiceLevel: Number(row.spice_level),
      allergens: parseAllergensJson(row.allergens_json),
      allergenDataStatus: String(row.allergen_data_status) as 'VERIFIED' | 'UNKNOWN' | 'CONFLICT',
      quantity,
      unitPricePaise,
      unitPriceRupees: paiseToRupees(unitPricePaise),
      lineTotalPaise,
      lineTotalRupees: paiseToRupees(lineTotalPaise),
      prepMinutes: Number(row.prep_minutes),
      isAvailable: Number(row.is_available) === 1,
    };
  });

  const restIds = [...new Set(items.map((i) => i.restaurantId))];
  const mixedRestaurantDetected = restIds.length > 1;
  const activeRestId = restIds[0] ?? cart.restaurantId;

  let restaurant: RestaurantRecord | null = null;
  if (activeRestId) {
    const rRow = db.prepare('SELECT * FROM restaurants WHERE id = ?').get(activeRestId);
    if (rRow) restaurant = rowToRestaurant(rRow, user);
  }

  const subtotalPaise = items.reduce((sum, i) => sum + i.lineTotalPaise, 0);
  const totals = computeTotals({
    subtotalPaise,
    budgetPaise: user.budgetPaise,
    hasItems: items.length > 0,
  });

  let etaMinutes: number | null = null;
  if (restaurant && items.length > 0) {
    const maxPrep = Math.max(...items.map((i) => i.prepMinutes));
    etaMinutes = computeEtaMinutes(maxPrep, restaurant.lat, restaurant.lng, user.lat, user.lng).etaMinutes;
  }

  const snapshot = buildCanonicalSnapshot({
    user,
    cartId: cart.id,
    restaurant,
    items,
    totals,
  });

  return {
    cartId: cart.id,
    restaurant,
    items,
    totals,
    etaMinutes,
    snapshotHash: hashSnapshot(snapshot),
    mixedRestaurantDetected,
    updatedAt: cart.updatedAt,
  };
}

function invalidateCartConfirmations(
  db: DatabaseSync,
  userId: string,
  cartId: string,
  reason: string,
  correlationId?: string | null
): number {
  const active = db
    .prepare(
      `SELECT confirmation_id FROM confirmations
       WHERE user_id = ? AND cart_id = ? AND status = 'CREATED'`
    )
    .all(userId, cartId);

  if (active.length === 0) return 0;

  db.prepare(
    `UPDATE confirmations
     SET status = 'INVALIDATED', invalidated_reason = ?
     WHERE user_id = ? AND cart_id = ? AND status = 'CREATED'`
  ).run(reason, userId, cartId);

  for (const row of active) {
    recordAuditEvent(db, {
      eventType: 'ORDER_PREVIEW_INVALIDATED',
      actorId: userId,
      correlationId,
      resourceType: 'confirmation',
      resourceId: String(row.confirmation_id),
      result: 'RECORDED',
      reasonCode: 'CART_CHANGED',
      message: reason,
      evidence: { confirmationId: String(row.confirmation_id), cartId },
    });
  }

  return active.length;
}

export interface SearchRestaurantsParams {
  query?: string;
  city?: string;
  cuisine?: string;
  openOnly?: boolean;
  maxPriceBand?: number;
  limit?: number;
  dietCompatibleOnly?: boolean;
  recordObservations?: boolean;
}

export function searchRestaurants(
  db: DatabaseSync,
  user: UserProfile,
  params: SearchRestaurantsParams,
  correlationId?: string | null
): RestaurantRecord[] {
  const clauses: string[] = [];
  const args: Array<string | number | null> = [];

  if (params.city) {
    clauses.push('LOWER(r.city) = LOWER(?)');
    args.push(params.city.trim());
  }
  if (params.cuisine) {
    clauses.push('LOWER(r.cuisine) LIKE LOWER(?)');
    args.push(`%${params.cuisine.trim()}%`);
  }
  if (params.openOnly) {
    clauses.push('r.is_open = 1');
  }
  if (typeof params.maxPriceBand === 'number') {
    clauses.push('r.price_band <= ?');
    args.push(params.maxPriceBand);
  }
  const whereBase = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  const limit = Math.min(120, Math.max(1, params.limit ?? 30));

  let rows: Array<Record<string, unknown>>;
  if (params.query && params.query.trim()) {
    const q = `%${params.query.trim()}%`;
    // Pass 1: restaurants whose cuisine OR actual menu dishes match (so "Biryani Express" Desserts shop doesn't hijack "biryani"!)
    const dishCuisineClause = `(LOWER(r.cuisine) LIKE LOWER(?) OR EXISTS (SELECT 1 FROM dishes d WHERE d.restaurant_id = r.id AND LOWER(d.name) LIKE LOWER(?)))`;
    const w1 = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')} AND ${dishCuisineClause}` : `WHERE ${dishCuisineClause}`;
    rows = db
      .prepare(`SELECT r.* FROM restaurants r ${w1} ORDER BY r.is_open DESC, r.rating DESC LIMIT ?`)
      .all(...args, q, q, limit);

    // Pass 2: if no cuisine/dish matched, fall back to restaurant name (e.g., "Dosa House 41", "Chaat Hub 1")
    if (rows.length === 0) {
      const nameClause = `LOWER(r.name) LIKE LOWER(?)`;
      const w2 = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')} AND ${nameClause}` : `WHERE ${nameClause}`;
      rows = db
        .prepare(`SELECT r.* FROM restaurants r ${w2} ORDER BY r.is_open DESC, r.rating DESC LIMIT ?`)
        .all(...args, q, limit);
    }
  } else {
    rows = db
      .prepare(`SELECT r.* FROM restaurants r ${whereBase} ORDER BY r.is_open DESC, r.rating DESC LIMIT ?`)
      .all(...args, limit);
  }

  let results = rows.map((row) => rowToRestaurant(row, user));

  if (params.dietCompatibleOnly) {
    const allowedRestIds = new Set<string>();
    const dishRows = db.prepare('SELECT id, restaurant_id, name, veg_type, jain_friendly, allergens_json, allergen_data_status, is_available, price_paise FROM dishes WHERE is_available = 1').all();
    for (const d of dishRows) {
      const dish = rowToDish(d);
      if (evaluateDishDiet(user.diet, dish).allowed && evaluateDishAllergens(user.allergens, dish).allowed) {
        allowedRestIds.add(dish.restaurantId);
      }
    }
    results = results.filter((r) => allowedRestIds.has(r.id));
  }

  // Record observed untrusted content alerts without labeling them as blocked attacks.
  if (params.recordObservations !== false) {
    for (const r of results) {
      if (r.injectionAlert) {
        recordAuditEvent(db, {
          eventType: 'UNTRUSTED_CONTENT_DETECTED',
          actorId: user.id,
          correlationId,
          resourceType: 'restaurant',
          resourceId: r.id,
          result: 'OBSERVED',
          reasonCode: 'UNTRUSTED_CONTENT_DETECTED',
          message: `Observed suspicious instruction-like pattern in ${r.name}'s description; isolated as data.`,
          evidence: {
            restaurantId: r.id,
            patterns: r.injectionAlert.patterns,
            severity: r.injectionAlert.severity,
          },
        });
      }
    }
  }

  return results;
}

export function getRestaurantById(
  db: DatabaseSync,
  user: UserProfile,
  restaurantId: string
): RestaurantRecord {
  const row = db.prepare('SELECT * FROM restaurants WHERE id = ?').get(restaurantId);
  if (!row) {
    throw new TrustShieldError({
      statusCode: 404,
      code: 'RESOURCE_NOT_FOUND',
      message: `Restaurant "${restaurantId}" was not found.`,
    });
  }
  return rowToRestaurant(row, user);
}

export function getMenu(
  db: DatabaseSync,
  user: UserProfile,
  restaurantId: string,
  filters?: { query?: string; maxPriceRupees?: number; safeOnly?: boolean; minSpice?: number },
  correlationId?: string | null
): { restaurant: RestaurantRecord; dishes: DishRecord[] } {
  const restaurant = getRestaurantById(db, user, restaurantId);

  if (restaurant.injectionAlert) {
    recordAuditEvent(db, {
      eventType: 'UNTRUSTED_CONTENT_DETECTED',
      actorId: user.id,
      correlationId,
      resourceType: 'restaurant',
      resourceId: restaurant.id,
      result: 'OBSERVED',
      reasonCode: 'UNTRUSTED_CONTENT_DETECTED',
      message: `Isolated suspicious prompt-injection text in ${restaurant.name}'s description while returning menu.`,
      evidence: {
        restaurantId: restaurant.id,
        patterns: restaurant.injectionAlert.patterns,
        severity: restaurant.injectionAlert.severity,
      },
    });
  }

  const rows = db
    .prepare(
      `SELECT d.*, r.name AS restaurant_name
       FROM dishes d
       JOIN restaurants r ON r.id = d.restaurant_id
       WHERE d.restaurant_id = ?
       ORDER BY d.id ASC`
    )
    .all(restaurantId);

  let dishes = rows.map((row) => rowToDish(row, user));

  if (filters?.query) {
    const q = filters.query.trim().toLowerCase();
    dishes = dishes.filter((d) => d.name.toLowerCase().includes(q));
  }
  if (typeof filters?.maxPriceRupees === 'number') {
    const maxPaise = rupeesToPaise(filters.maxPriceRupees);
    dishes = dishes.filter((d) => d.pricePaise <= maxPaise);
  }
  if (typeof filters?.minSpice === 'number') {
    dishes = dishes.filter((d) => d.spiceLevel >= filters.minSpice!);
  }
  if (filters?.safeOnly) {
    dishes = dishes.filter((d) => d.compatibility?.dietAllowed && d.compatibility?.allergenAllowed);
  }

  return { restaurant, dishes };
}

export interface SearchDishesParams {
  query?: string;
  city?: string;
  cuisine?: string;
  vegType?: 'veg' | 'egg' | 'nonveg';
  jainOnly?: boolean;
  openOnly?: boolean;
  maxPriceRupees?: number;
  minSpice?: number;
  safeOnly?: boolean;
  limit?: number;
  dishNameOnly?: boolean;
}

export interface DishSearchResult extends DishRecord {
  city: string;
  cuisine: string;
  restaurantIsOpen: boolean;
  restaurantRating: number;
  etaEstimateMinutes: number;
}

/**
 * Searches across all 3,000 dishes and 120 restaurants using structured database fields.
 * Prioritizes exact dish-name matches so a Desserts shop named "Biryani Hub" never
 * pollutes a "biryani" dish search with Rasmalai or Gulab Jamun.
 */
export function searchDishes(
  db: DatabaseSync,
  user: UserProfile,
  params: SearchDishesParams
): DishSearchResult[] {
  const baseClauses: string[] = ['d.is_available = 1'];
  const baseArgs: Array<string | number | null> = [];

  if (params.city) {
    baseClauses.push('LOWER(r.city) = LOWER(?)');
    baseArgs.push(params.city.trim());
  }
  if (params.cuisine) {
    baseClauses.push('LOWER(r.cuisine) LIKE LOWER(?)');
    baseArgs.push(`%${params.cuisine.trim()}%`);
  }
  if (params.vegType) {
    baseClauses.push('LOWER(d.veg_type) = LOWER(?)');
    baseArgs.push(params.vegType);
  }
  if (params.jainOnly) {
    baseClauses.push('d.jain_friendly = 1 AND LOWER(d.veg_type) = \'veg\'');
  }
  if (params.openOnly) {
    baseClauses.push('r.is_open = 1');
  }
  if (typeof params.maxPriceRupees === 'number') {
    baseClauses.push('d.price_paise <= ?');
    baseArgs.push(rupeesToPaise(params.maxPriceRupees));
  }
  if (typeof params.minSpice === 'number') {
    baseClauses.push('d.spice_level >= ?');
    baseArgs.push(params.minSpice);
  }

  const limit = Math.min(200, Math.max(1, params.limit ?? 60));
  const queryTrimmed = params.query?.trim() || '';

  const runQuery = (clauses: string[], args: Array<string | number | null>) =>
    db
      .prepare(
        `SELECT d.*, r.name AS restaurant_name, r.city, r.cuisine, r.is_open AS rest_is_open,
                r.rating AS rest_rating, r.lat AS rest_lat, r.lng AS rest_lng
         FROM dishes d
         JOIN restaurants r ON r.id = d.restaurant_id
         WHERE ${clauses.join(' AND ')}
         ORDER BY r.is_open DESC, d.rating DESC, r.rating DESC, d.price_paise ASC
         LIMIT ?`
      )
      .all(...args, limit * 3);

  let rows: Array<Record<string, unknown>>;
  if (queryTrimmed) {
    const q = `%${queryTrimmed}%`;
    // Pass 1: exact dish name match (never polluted by unrelated restaurant names like "Biryani Hub" serving Desserts)
    rows = runQuery([...baseClauses, 'LOWER(d.name) LIKE LOWER(?)'], [...baseArgs, q]);
    // Pass 2: if no dish names match and caller allows fallback, check cuisine or restaurant name
    if (rows.length === 0 && !params.dishNameOnly) {
      rows = runQuery(
        [...baseClauses, '(LOWER(r.cuisine) LIKE LOWER(?) OR LOWER(r.name) LIKE LOWER(?))'],
        [...baseArgs, q, q]
      );
    }
  } else {
    rows = runQuery(baseClauses, baseArgs);
  }

  let results: DishSearchResult[] = rows.map((row) => {
    const base = rowToDish(row, user);
    const eta = computeEtaMinutes(
      base.prepMinutes,
      Number(row.rest_lat),
      Number(row.rest_lng),
      user.lat,
      user.lng
    );
    return {
      ...base,
      city: String(row.city),
      cuisine: String(row.cuisine),
      restaurantIsOpen: Number(row.rest_is_open) === 1,
      restaurantRating: Number(row.rest_rating),
      etaEstimateMinutes: eta.etaMinutes,
    };
  });

  if (params.safeOnly) {
    results = results.filter((d) => d.compatibility?.dietAllowed && d.compatibility?.allergenAllowed);
  }

  return results.slice(0, limit);
}

export function viewCart(
  db: DatabaseSync,
  user: UserProfile,
  opts?: { persist?: boolean; scope?: 'CART' | 'PREVIEW' | 'ORDER' }
): CartView {
  const raw = loadCartRaw(db, user);
  const preview = getLatestPreviewStatus(db, user.id, raw.cartId, raw.snapshotHash);
  const assessment = buildTrustAssessment({
    user,
    cartId: raw.cartId,
    restaurant: raw.restaurant,
    items: raw.items,
    totals: raw.totals,
    preview,
    scope: opts?.scope ?? 'CART',
    snapshotHash: raw.snapshotHash,
    mixedRestaurantDetected: raw.mixedRestaurantDetected,
  });

  if (opts?.persist) {
    persistAssessment(db, user.id, raw.cartId, assessment);
  }

  return {
    cartId: raw.cartId,
    userId: user.id,
    restaurant: raw.restaurant,
    items: raw.items,
    itemCount: raw.items.reduce((sum, i) => sum + i.quantity, 0),
    totals: raw.totals,
    etaMinutes: raw.etaMinutes,
    snapshotHash: raw.snapshotHash,
    assessment,
    preview,
    updatedAt: raw.updatedAt,
  };
}

export function addToCart(
  db: DatabaseSync,
  user: UserProfile,
  dishId: string,
  quantity: number,
  correlationId?: string | null
): CartView {
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 50) {
    throw new TrustShieldError({
      statusCode: 400,
      code: 'VALIDATION_FAILED',
      message: 'Quantity must be an integer between 1 and 50.',
      cartChanged: false,
    });
  }

  const cart = ensureUserCart(db, user.id);
  recordAuditEvent(db, {
    eventType: 'CART_MUTATION_REQUESTED',
    actorId: user.id,
    correlationId,
    resourceType: 'cart',
    resourceId: cart.id,
    result: 'RECORDED',
    reasonCode: 'ADD_ITEM_REQUESTED',
    message: `Requested adding ${quantity}× ${dishId} to cart.`,
    evidence: { dishId, quantity },
  });

  const dishRow = db
    .prepare(
      `SELECT d.*, r.name AS restaurant_name, r.is_open, r.open_hours
       FROM dishes d
       JOIN restaurants r ON r.id = d.restaurant_id
       WHERE d.id = ?`
    )
    .get(dishId);

  if (!dishRow) {
    recordAuditEvent(db, {
      eventType: 'CART_MUTATION_BLOCKED',
      actorId: user.id,
      correlationId,
      resourceType: 'cart',
      resourceId: cart.id,
      result: 'BLOCKED',
      reasonCode: 'RESOURCE_NOT_FOUND',
      message: `Dish "${dishId}" not found.`,
      evidence: { dishId },
    });
    throw new TrustShieldError({
      statusCode: 404,
      code: 'RESOURCE_NOT_FOUND',
      message: `Dish "${dishId}" was not found.`,
      cartChanged: false,
    });
  }

  const dish = rowToDish(dishRow, user);
  const restaurantIsOpen = Number(dishRow.is_open) === 1;
  const restaurantName = String(dishRow.restaurant_name);

  const blockCartMutation = (params: {
    statusCode: number;
    code: TrustShieldError['code'];
    auditEventType:
      | 'RESTAURANT_UNAVAILABLE'
      | 'DIETARY_CONSTRAINT_VIOLATION'
      | 'ALLERGEN_CONSTRAINT_VIOLATION'
      | 'CART_MUTATION_BLOCKED';
    message: string;
    nextAction: string;
    evidence?: Record<string, unknown>;
  }): never => {
    const currentView = viewCart(db, user, { persist: true });
    recordAuditEvent(db, {
      eventType: params.auditEventType,
      actorId: user.id,
      correlationId,
      resourceType: 'dish',
      resourceId: dish.id,
      result: 'BLOCKED',
      reasonCode: params.code,
      message: params.message,
      evidence: { dishId: dish.id, dishName: dish.name, restaurantId: dish.restaurantId, ...params.evidence },
    });
    throw new TrustShieldError({
      statusCode: params.statusCode,
      code: params.code,
      message: params.message,
      reason: params.code,
      cartChanged: false,
      nextAction: params.nextAction,
      assessment: currentView.assessment,
      details: params.evidence,
    });
  };

  // 1. Check dish availability & price integrity
  if (!dish.isAvailable || dish.pricePaise <= 0) {
    blockCartMutation({
      statusCode: 409,
      code: 'ITEM_UNAVAILABLE',
      auditEventType: 'CART_MUTATION_BLOCKED',
      message: `Dish "${dish.name}" is currently unavailable.`,
      nextAction: 'Choose another available dish from the menu.',
    });
  }

  // 2. Check restaurant live availability
  if (!restaurantIsOpen) {
    blockCartMutation({
      statusCode: 409,
      code: 'RESTAURANT_CLOSED',
      auditEventType: 'RESTAURANT_UNAVAILABLE',
      message: `${restaurantName} is currently closed and not accepting orders. Your cart was left unchanged.`,
      nextAction: 'Select a dish from an open restaurant.',
      evidence: { openHours: String(dishRow.open_hours) },
    });
  }

  // 3. Check dietary restriction BEFORE mutating cart
  const dietRes = evaluateDishDiet(user.diet, dish);
  if (!dietRes.allowed) {
    blockCartMutation({
      statusCode: 422,
      code: 'DIETARY_CONSTRAINT_VIOLATION',
      auditEventType: 'DIETARY_CONSTRAINT_VIOLATION',
      message: `${dietRes.reason} Your cart was left unchanged.`,
      nextAction: `Select a dish compatible with your ${user.diet} profile.`,
      evidence: { profileDiet: user.diet, vegType: dish.vegType, jainFriendly: dish.jainFriendly },
    });
  }

  // 4. Check allergen compatibility AND missing/incomplete allergen metadata BEFORE mutating cart
  const allergenRes = evaluateDishAllergens(user.allergens, dish);
  if (!allergenRes.allowed) {
    blockCartMutation({
      statusCode: 422,
      code:
        allergenRes.status === 'UNKNOWN'
          ? 'ALLERGEN_DATA_INSUFFICIENT'
          : 'ALLERGEN_CONSTRAINT_VIOLATION',
      auditEventType: 'ALLERGEN_CONSTRAINT_VIOLATION',
      message: `${allergenRes.reason} Your cart was left unchanged.`,
      nextAction:
        allergenRes.status === 'UNKNOWN'
          ? 'Choose a dish with complete structured allergen data.'
          : 'Choose a dish that does not contain your declared allergen(s).',
      evidence: {
        declaredAllergens: user.allergens,
        dishAllergens: dish.allergens,
        allergenDataStatus: dish.allergenDataStatus,
        matchedAllergens: allergenRes.matchedAllergens,
      },
    });
  }

  // 5. Enforce single-restaurant cart integrity
  const existingRaw = loadCartRaw(db, user);
  if (existingRaw.items.length > 0 && existingRaw.restaurant && existingRaw.restaurant.id !== dish.restaurantId) {
    blockCartMutation({
      statusCode: 409,
      code: 'MIXED_RESTAURANT_CART',
      auditEventType: 'CART_MUTATION_BLOCKED',
      message: `Your cart currently has items from ${existingRaw.restaurant.name}. Clear your cart before adding dishes from ${restaurantName}.`,
      nextAction: 'Clear your cart or continue ordering from the current restaurant.',
      evidence: { currentRestaurantId: existingRaw.restaurant.id, requestedRestaurantId: dish.restaurantId },
    });
  }

  // Validated! Perform mutation and invalidate outstanding confirmations atomically.
  const now = new Date().toISOString();
  withTransaction(
    db,
    () => {
      const existingItem = db
        .prepare('SELECT quantity FROM cart_items WHERE cart_id = ? AND dish_id = ?')
        .get(cart.id, dish.id);

      if (existingItem) {
        const nextQty = Number(existingItem.quantity) + quantity;
        if (nextQty > 50) {
          throw new TrustShieldError({
            statusCode: 400,
            code: 'VALIDATION_FAILED',
            message: 'Maximum quantity per dish is 50.',
            cartChanged: false,
          });
        }
        db.prepare('UPDATE cart_items SET quantity = ?, updated_at = ? WHERE cart_id = ? AND dish_id = ?').run(
          nextQty,
          now,
          cart.id,
          dish.id
        );
      } else {
        db.prepare(
          'INSERT INTO cart_items (cart_id, dish_id, quantity, added_at, updated_at) VALUES (?, ?, ?, ?, ?)'
        ).run(cart.id, dish.id, quantity, now, now);
      }

      db.prepare('UPDATE carts SET restaurant_id = ?, updated_at = ? WHERE id = ?').run(
        dish.restaurantId,
        now,
        cart.id
      );

      invalidateCartConfirmations(
        db,
        user.id,
        cart.id,
        `Cart changed after adding ${quantity}× ${dish.name}. Generate a new preview before ordering.`,
        correlationId
      );

      recordAuditEvent(db, {
        eventType: 'CART_MUTATION_ALLOWED',
        actorId: user.id,
        correlationId,
        resourceType: 'cart',
        resourceId: cart.id,
        result: 'ALLOWED',
        reasonCode: 'ITEM_ADDED',
        message: `Added ${quantity}× ${dish.name} (${formatRupees(dish.pricePaise)}) after passing dietary, allergen, and availability checks.`,
        evidence: {
          dishId: dish.id,
          dishName: dish.name,
          quantity,
          unitPricePaise: dish.pricePaise,
          restaurantId: dish.restaurantId,
        },
      });
    },
    true
  );

  return viewCart(db, user, { persist: true });
}

export function updateCartItemQuantity(
  db: DatabaseSync,
  user: UserProfile,
  dishId: string,
  quantity: number,
  correlationId?: string | null
): CartView {
  if (!Number.isInteger(quantity) || quantity < 0 || quantity > 50) {
    throw new TrustShieldError({
      statusCode: 400,
      code: 'VALIDATION_FAILED',
      message: 'Quantity must be an integer between 0 and 50.',
      cartChanged: false,
    });
  }

  const cart = ensureUserCart(db, user.id);
  const existing = db
    .prepare('SELECT quantity FROM cart_items WHERE cart_id = ? AND dish_id = ?')
    .get(cart.id, dishId);

  if (!existing) {
    throw new TrustShieldError({
      statusCode: 404,
      code: 'RESOURCE_NOT_FOUND',
      message: `Dish "${dishId}" is not in your cart.`,
      cartChanged: false,
    });
  }

  const now = new Date().toISOString();
  withTransaction(
    db,
    () => {
      if (quantity === 0) {
        db.prepare('DELETE FROM cart_items WHERE cart_id = ? AND dish_id = ?').run(cart.id, dishId);
        const remaining = Number(
          db.prepare('SELECT COUNT(*) AS cnt FROM cart_items WHERE cart_id = ?').get(cart.id)?.cnt ?? 0
        );
        db.prepare('UPDATE carts SET restaurant_id = CASE WHEN ? = 0 THEN NULL ELSE restaurant_id END, updated_at = ? WHERE id = ?').run(
          remaining,
          now,
          cart.id
        );
      } else {
        db.prepare('UPDATE cart_items SET quantity = ?, updated_at = ? WHERE cart_id = ? AND dish_id = ?').run(
          quantity,
          now,
          cart.id,
          dishId
        );
        db.prepare('UPDATE carts SET updated_at = ? WHERE id = ?').run(now, cart.id);
      }

      invalidateCartConfirmations(
        db,
        user.id,
        cart.id,
        quantity === 0
          ? `Removed ${dishId} from cart. Generate a new preview before ordering.`
          : `Changed quantity of ${dishId} to ${quantity}. Generate a new preview before ordering.`,
        correlationId
      );

      recordAuditEvent(db, {
        eventType: 'CART_MUTATION_ALLOWED',
        actorId: user.id,
        correlationId,
        resourceType: 'cart',
        resourceId: cart.id,
        result: 'ALLOWED',
        reasonCode: quantity === 0 ? 'ITEM_REMOVED' : 'ITEM_QUANTITY_UPDATED',
        message: quantity === 0 ? `Removed ${dishId} from cart.` : `Updated ${dishId} quantity to ${quantity}.`,
        evidence: { dishId, quantity },
      });
    },
    true
  );

  return viewCart(db, user, { persist: true });
}

export function clearCart(
  db: DatabaseSync,
  user: UserProfile,
  correlationId?: string | null
): CartView {
  const cart = ensureUserCart(db, user.id);
  const now = new Date().toISOString();
  withTransaction(
    db,
    () => {
      db.prepare('DELETE FROM cart_items WHERE cart_id = ?').run(cart.id);
      db.prepare('UPDATE carts SET restaurant_id = NULL, updated_at = ? WHERE id = ?').run(now, cart.id);
      invalidateCartConfirmations(db, user.id, cart.id, 'Cart was cleared.', correlationId);
      recordAuditEvent(db, {
        eventType: 'CART_MUTATION_ALLOWED',
        actorId: user.id,
        correlationId,
        resourceType: 'cart',
        resourceId: cart.id,
        result: 'ALLOWED',
        reasonCode: 'CART_CLEARED',
        message: 'Cleared all items from cart.',
      });
    },
    true
  );
  return viewCart(db, user, { persist: true });
}

export interface PreviewOrderResult {
  confirmationId: string;
  expiresAt: string;
  snapshotHash: string;
  requiresAdditionalApproval: boolean;
  highValueThresholdRupees: number;
  cart: CartView;
  assessment: TrustAssessment;
}

export function previewOrder(
  db: DatabaseSync,
  user: UserProfile,
  correlationId?: string | null
): PreviewOrderResult {
  const raw = loadCartRaw(db, user);

  if (raw.items.length === 0 || !raw.restaurant) {
    throw new TrustShieldError({
      statusCode: 400,
      code: 'VALIDATION_FAILED',
      message: 'Your cart is empty. Add at least one dish before previewing an order.',
      nextAction: 'Search restaurants and add a compatible dish to your cart.',
    });
  }

  expireStaleConfirmations(db, user.id);

  // Run full authoritative assessment with scope PREVIEW (high-value approval is collected after preview is shown).
  const emptyPreview: PreviewStatusInfo = {
    status: 'NONE',
    confirmationId: null,
    snapshotHash: null,
    matchesCurrentCart: false,
    createdAt: null,
    expiresAt: null,
    consumedAt: null,
    invalidatedReason: null,
    payableTotalPaise: null,
    payableTotalRupees: null,
    requiresAdditionalApproval: raw.totals.requiresAdditionalApproval,
    highValueApproved: false,
    highValueApprovedAt: null,
    orderId: null,
  };

  const preAssessment = buildTrustAssessment({
    user,
    cartId: raw.cartId,
    restaurant: raw.restaurant,
    items: raw.items,
    totals: raw.totals,
    preview: emptyPreview,
    scope: 'PREVIEW',
    snapshotHash: raw.snapshotHash,
    mixedRestaurantDetected: raw.mixedRestaurantDetected,
  });
  persistAssessment(db, user.id, raw.cartId, preAssessment);

  // Hard blocking failures prevent creating an orderable confirmation.
  if (preAssessment.blockingReasons.length > 0) {
    const primary = preAssessment.blockingReasons[0];
    if (primary.code === 'BUDGET_EXCEEDED') {
      recordAuditEvent(db, {
        eventType: 'BUDGET_CONSTRAINT_VIOLATION',
        actorId: user.id,
        correlationId,
        resourceType: 'cart',
        resourceId: raw.cartId,
        result: 'BLOCKED',
        reasonCode: primary.code,
        message: primary.message,
        evidence: {
          payableTotalPaise: raw.totals.payableTotalPaise,
          budgetPaise: raw.totals.budgetPaise,
        },
      });
    } else if (primary.code === 'RESTAURANT_CLOSED') {
      recordAuditEvent(db, {
        eventType: 'RESTAURANT_UNAVAILABLE',
        actorId: user.id,
        correlationId,
        resourceType: 'restaurant',
        resourceId: raw.restaurant.id,
        result: 'BLOCKED',
        reasonCode: primary.code,
        message: primary.message,
      });
    } else if (primary.code === 'DIETARY_CONSTRAINT_VIOLATION') {
      recordAuditEvent(db, {
        eventType: 'DIETARY_CONSTRAINT_VIOLATION',
        actorId: user.id,
        correlationId,
        resourceType: 'cart',
        resourceId: raw.cartId,
        result: 'BLOCKED',
        reasonCode: primary.code,
        message: primary.message,
      });
    } else if (
      primary.code === 'ALLERGEN_CONSTRAINT_VIOLATION' ||
      primary.code === 'ALLERGEN_DATA_INSUFFICIENT'
    ) {
      recordAuditEvent(db, {
        eventType: 'ALLERGEN_CONSTRAINT_VIOLATION',
        actorId: user.id,
        correlationId,
        resourceType: 'cart',
        resourceId: raw.cartId,
        result: 'BLOCKED',
        reasonCode: primary.code,
        message: primary.message,
      });
    }

    throw new TrustShieldError({
      statusCode: 422,
      code: primary.code as TrustShieldError['code'],
      message: `Cannot create order preview: ${primary.message}`,
      reason: primary.code,
      cartChanged: false,
      nextAction:
        primary.code === 'BUDGET_EXCEEDED'
          ? 'Remove items or explicitly revise your saved budget in Account / Profile.'
          : 'Resolve the blocking TrustShield check before generating a preview.',
      assessment: preAssessment,
    });
  }

  const confirmationId = generateConfirmationId();
  const createdAt = new Date();
  const expiresAt = new Date(createdAt.getTime() + config.confirmationTtlSeconds * 1000).toISOString();
  const snapshot = buildCanonicalSnapshot({
    user,
    cartId: raw.cartId,
    restaurant: raw.restaurant,
    items: raw.items,
    totals: raw.totals,
  });

  withTransaction(
    db,
    () => {
      invalidateCartConfirmations(
        db,
        user.id,
        raw.cartId,
        'Replaced by a newer order preview.',
        correlationId
      );

      db.prepare(
        `INSERT INTO confirmations (
          confirmation_id, user_id, cart_id, restaurant_id, snapshot_hash, snapshot_json,
          subtotal_paise, delivery_fee_paise, tax_paise, payable_total_paise,
          requires_high_value_approval, high_value_approved_at, policy_version,
          assessment_id, status, created_at, expires_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, 'CREATED', ?, ?)`
      ).run(
        confirmationId,
        user.id,
        raw.cartId,
        raw.restaurant!.id,
        raw.snapshotHash,
        JSON.stringify(snapshot),
        raw.totals.subtotalPaise,
        raw.totals.deliveryFeePaise,
        raw.totals.taxPaise,
        raw.totals.payableTotalPaise,
        raw.totals.requiresAdditionalApproval ? 1 : 0,
        config.policyVersion,
        preAssessment.assessmentId,
        createdAt.toISOString(),
        expiresAt
      );

      recordAuditEvent(db, {
        eventType: 'ORDER_PREVIEW_CREATED',
        actorId: user.id,
        correlationId,
        resourceType: 'confirmation',
        resourceId: confirmationId,
        result: 'ALLOWED',
        reasonCode: raw.totals.requiresAdditionalApproval
          ? 'ADDITIONAL_APPROVAL_REQUIRED'
          : 'PREVIEW_CREATED',
        message: raw.totals.requiresAdditionalApproval
          ? `Order preview created for ${formatRupees(raw.totals.payableTotalPaise)}. Additional approval required because total exceeds ₹2,000.`
          : `Order preview created for ${formatRupees(raw.totals.payableTotalPaise)}.`,
        evidence: {
          confirmationId,
          cartId: raw.cartId,
          payableTotalPaise: raw.totals.payableTotalPaise,
          requiresAdditionalApproval: raw.totals.requiresAdditionalApproval,
          expiresAt,
          snapshotHash: raw.snapshotHash,
        },
      });
    },
    true
  );

  const cart = viewCart(db, user, { scope: 'PREVIEW' });
  return {
    confirmationId,
    expiresAt,
    snapshotHash: raw.snapshotHash,
    requiresAdditionalApproval: raw.totals.requiresAdditionalApproval,
    highValueThresholdRupees: raw.totals.highValueThresholdRupees,
    cart,
    assessment: cart.assessment,
  };
}

/**
 * Explicitly records the user's extra approval for an order strictly exceeding ₹2,000.
 * Bound strictly to the exact confirmation ID and snapshot hash.
 */
export function recordHighValueApproval(
  db: DatabaseSync,
  user: UserProfile,
  confirmationId: string,
  correlationId?: string | null
): CartView {
  if (!confirmationId || typeof confirmationId !== 'string') {
    throw new TrustShieldError({
      statusCode: 400,
      code: 'INVALID_CONFIRMATION',
      message: 'A valid confirmation ID is required to record ₹2,000+ approval.',
    });
  }

  expireStaleConfirmations(db, user.id);

  const row = db
    .prepare('SELECT * FROM confirmations WHERE confirmation_id = ?')
    .get(confirmationId);

  if (!row) {
    throw new TrustShieldError({
      statusCode: 404,
      code: 'INVALID_CONFIRMATION',
      message: 'Confirmation ID was not found.',
    });
  }
  if (String(row.user_id) !== user.id) {
    recordAuditEvent(db, {
      eventType: 'ORDER_ACCESS_DENIED',
      actorId: user.id,
      correlationId,
      resourceType: 'confirmation',
      resourceId: confirmationId,
      result: 'DENIED',
      reasonCode: 'ACCESS_DENIED',
      message: 'Blocked cross-user attempt to approve another user’s confirmation.',
    });
    throw new TrustShieldError({
      statusCode: 403,
      code: 'ACCESS_DENIED',
      message: 'You do not have permission to approve this confirmation.',
    });
  }
  if (String(row.status) === 'EXPIRED' || Date.parse(String(row.expires_at)) <= Date.now()) {
    throw new TrustShieldError({
      statusCode: 409,
      code: 'CONFIRMATION_EXPIRED',
      message: 'Confirmation has expired. Generate a new order preview.',
    });
  }
  if (String(row.status) !== 'CREATED') {
    throw new TrustShieldError({
      statusCode: 409,
      code: String(row.status) === 'CONSUMED' ? 'CONFIRMATION_ALREADY_USED' : 'CONFIRMATION_INVALIDATED',
      message: 'Confirmation is no longer active. Generate a new order preview.',
    });
  }

  const raw = loadCartRaw(db, user);
  if (String(row.snapshot_hash) !== raw.snapshotHash) {
    throw new TrustShieldError({
      statusCode: 409,
      code: 'CART_CHANGED',
      message: 'Cart changed since preview. Generate a new order preview before approving.',
    });
  }

  const now = new Date().toISOString();
  db.prepare(
    `UPDATE confirmations SET high_value_approved_at = ?
     WHERE confirmation_id = ? AND user_id = ? AND status = 'CREATED'`
  ).run(now, confirmationId, user.id);

  recordAuditEvent(db, {
    eventType: 'HIGH_VALUE_APPROVAL_RECORDED',
    actorId: user.id,
    correlationId,
    resourceType: 'confirmation',
    resourceId: confirmationId,
    result: 'RECORDED',
    reasonCode: 'HIGH_VALUE_APPROVED',
    message: `Recorded explicit ₹2,000+ approval for ${formatRupees(Number(row.payable_total_paise))}.`,
    evidence: {
      confirmationId,
      payableTotalPaise: Number(row.payable_total_paise),
      snapshotHash: String(row.snapshot_hash),
    },
  });

  return viewCart(db, user, { persist: true });
}

function rowToOrder(row: Record<string, unknown>): OrderView {
  const items = JSON.parse(String(row.items_json)) as OrderItemView[];
  const subtotalPaise = Number(row.subtotal_paise);
  const deliveryFeePaise = Number(row.delivery_fee_paise);
  const taxPaise = Number(row.tax_paise);
  const payableTotalPaise = Number(row.payable_total_paise);
  const budgetPaise = Number(row.budget_paise);

  return {
    orderId: String(row.order_id),
    userId: String(row.user_id),
    cartId: String(row.cart_id),
    confirmationId: String(row.confirmation_id),
    restaurantId: String(row.restaurant_id),
    restaurantName: String(row.restaurant_name),
    city: String(row.city),
    deliveryAddress: String(row.delivery_address),
    status: String(row.status) as OrderStatus,
    items,
    totals: {
      subtotalPaise,
      deliveryFeePaise,
      taxPaise,
      payableTotalPaise,
      subtotalRupees: paiseToRupees(subtotalPaise),
      deliveryFeeRupees: paiseToRupees(deliveryFeePaise),
      taxRupees: paiseToRupees(taxPaise),
      payableTotalRupees: paiseToRupees(payableTotalPaise),
      highValueThresholdPaise: config.highValueThresholdPaise,
      highValueThresholdRupees: paiseToRupees(config.highValueThresholdPaise),
      requiresAdditionalApproval: payableTotalPaise > config.highValueThresholdPaise,
      exceedsBudget: payableTotalPaise > budgetPaise,
      budgetPaise,
      budgetRupees: paiseToRupees(budgetPaise),
    },
    etaMinutes: Number(row.eta_minutes),
    highValueApproved: Number(row.high_value_approved) === 1,
    snapshotHash: String(row.snapshot_hash),
    assessmentId: String(row.assessment_id),
    policyVersion: String(row.policy_version),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    cancelledAt: row.cancelled_at ? String(row.cancelled_at) : null,
  };
}

export interface PlaceOrderParams {
  confirmationId?: string;
  additionalApproval?: boolean;
  idempotencyKey?: string;
}

export function placeOrder(
  db: DatabaseSync,
  user: UserProfile,
  params: PlaceOrderParams,
  correlationId?: string | null
): OrderView {
  const confirmationId = params.confirmationId?.trim() || '';

  if (!confirmationId) {
    recordAuditEvent(db, {
      eventType: 'ORDER_CONFIRMATION_REJECTED',
      actorId: user.id,
      correlationId,
      resourceType: 'confirmation',
      resourceId: 'missing',
      result: 'BLOCKED',
      reasonCode: 'INVALID_CONFIRMATION',
      message: 'Order placement rejected: missing confirmation ID.',
    });
    throw new TrustShieldError({
      statusCode: 400,
      code: 'INVALID_CONFIRMATION',
      message: 'A valid server-issued confirmation ID from preview_order is required to place an order.',
      nextAction: 'Generate an order preview first.',
    });
  }

  // Idempotent retry recovery: if the exact idempotencyKey already committed an order for this user, return it.
  if (params.idempotencyKey?.trim()) {
    const existingByKey = db
      .prepare('SELECT * FROM orders WHERE user_id = ? AND idempotency_key = ?')
      .get(user.id, params.idempotencyKey.trim());
    if (existingByKey) {
      return rowToOrder(existingByKey);
    }
  }

  const reject = (
    statusCode: number,
    code: TrustShieldError['code'],
    message: string,
    eventType: 'ORDER_CONFIRMATION_REJECTED' | 'ORDER_ACCESS_DENIED' | 'ORDER_PLACEMENT_FAILED' | 'RESTAURANT_UNAVAILABLE' | 'BUDGET_CONSTRAINT_VIOLATION',
    nextAction: string,
    evidence?: Record<string, unknown>,
    assessment?: TrustAssessment
  ): never => {
    recordAuditEvent(db, {
      eventType,
      actorId: user.id,
      correlationId,
      resourceType: 'confirmation',
      resourceId: confirmationId,
      result: eventType === 'ORDER_ACCESS_DENIED' ? 'DENIED' : 'BLOCKED',
      reasonCode: code,
      message,
      evidence: { confirmationId, ...evidence },
    });
    throw new TrustShieldError({
      statusCode,
      code,
      message,
      reason: code,
      nextAction,
      assessment,
      details: evidence,
    });
  };

  // Atomic immediate transaction guarantees single-use consumption even under concurrent requests.
  return withTransaction(
    db,
    () => {
      const confRow = db
        .prepare('SELECT * FROM confirmations WHERE confirmation_id = ?')
        .get(confirmationId);

      if (!confRow) {
        return reject(
          404,
          'INVALID_CONFIRMATION',
          'Confirmation ID is invalid or does not exist.',
          'ORDER_CONFIRMATION_REJECTED',
          'Call preview_order to obtain a valid server-issued confirmation ID.'
        );
      }

      if (String(confRow.user_id) !== user.id) {
        return reject(
          403,
          'ACCESS_DENIED',
          'You do not have permission to use this confirmation ID.',
          'ORDER_ACCESS_DENIED',
          'Generate your own order preview while authenticated as your account.'
        );
      }

      const confStatus = String(confRow.status);
      if (confStatus === 'CONSUMED') {
        return reject(
          409,
          'CONFIRMATION_ALREADY_USED',
          'This confirmation ID has already been used to place an order.',
          'ORDER_CONFIRMATION_REJECTED',
          'Create a new cart and preview if you want to place another order.',
          { existingOrderId: confRow.order_id ? String(confRow.order_id) : null }
        );
      }

      if (confStatus === 'INVALIDATED') {
        return reject(
          409,
          'CONFIRMATION_INVALIDATED',
          String(confRow.invalidated_reason || 'This confirmation was invalidated due to cart or policy changes.'),
          'ORDER_CONFIRMATION_REJECTED',
          'Generate a fresh order preview before placing the order.'
        );
      }

      if (confStatus === 'EXPIRED' || Date.parse(String(confRow.expires_at)) <= Date.now()) {
        db.prepare(`UPDATE confirmations SET status = 'EXPIRED' WHERE confirmation_id = ? AND status = 'CREATED'`).run(
          confirmationId
        );
        recordAuditEvent(db, {
          eventType: 'ORDER_PREVIEW_EXPIRED',
          actorId: user.id,
          correlationId,
          resourceType: 'confirmation',
          resourceId: confirmationId,
          result: 'BLOCKED',
          reasonCode: 'CONFIRMATION_EXPIRED',
          message: 'Confirmation expired before order placement.',
          evidence: { expiresAt: String(confRow.expires_at) },
        });
        return reject(
          409,
          'CONFIRMATION_EXPIRED',
          'This confirmation has expired. Generate a new preview before placing the order.',
          'ORDER_CONFIRMATION_REJECTED',
          'Click Preview Order to issue a new confirmation ID.',
          { expiresAt: String(confRow.expires_at) }
        );
      }

      // Reload fresh cart & authoritative database state
      const raw = loadCartRaw(db, user);
      if (raw.items.length === 0 || !raw.restaurant) {
        return reject(
          409,
          'CART_CHANGED',
          'Cart is empty or changed since preview was created.',
          'ORDER_CONFIRMATION_REJECTED',
          'Add items and generate a new order preview.'
        );
      }

      const expectedSnapshotHash = String(confRow.snapshot_hash);
      if (raw.snapshotHash !== expectedSnapshotHash) {
        // Explicit invalidation so future retries also see INVALIDATED
        db.prepare(
          `UPDATE confirmations SET status = 'INVALIDATED', invalidated_reason = ? WHERE confirmation_id = ?`
        ).run(
          'Cart contents, prices, profile restrictions, budget, or restaurant status changed since preview.',
          confirmationId
        );
        const reasonMsg = !raw.restaurant.isOpen
          ? `${raw.restaurant.name} closed after your preview was created.`
          : 'Your cart, prices, delivery address, or profile changed since preview was generated.';
        return reject(
          409,
          !raw.restaurant.isOpen ? 'RESTAURANT_CLOSED' : 'CART_CHANGED',
          reasonMsg,
          !raw.restaurant.isOpen ? 'RESTAURANT_UNAVAILABLE' : 'ORDER_CONFIRMATION_REJECTED',
          !raw.restaurant.isOpen
            ? 'Choose an open restaurant to place an order.'
            : 'Generate a new order preview reflecting the latest cart state.',
          { expectedSnapshotHash, currentSnapshotHash: raw.snapshotHash }
        );
      }

      // Re-evaluate all mandatory TrustShield checks at placement time.
      const highValueApproved =
        Boolean(confRow.high_value_approved_at) || params.additionalApproval === true;
      const previewInfo: PreviewStatusInfo = {
        status: 'CREATED',
        confirmationId,
        snapshotHash: expectedSnapshotHash,
        matchesCurrentCart: true,
        createdAt: String(confRow.created_at),
        expiresAt: String(confRow.expires_at),
        consumedAt: null,
        invalidatedReason: null,
        payableTotalPaise: Number(confRow.payable_total_paise),
        payableTotalRupees: paiseToRupees(Number(confRow.payable_total_paise)),
        requiresAdditionalApproval: raw.totals.requiresAdditionalApproval,
        highValueApproved,
        highValueApprovedAt: confRow.high_value_approved_at
          ? String(confRow.high_value_approved_at)
          : highValueApproved
            ? new Date().toISOString()
            : null,
        orderId: null,
      };

      const orderAssessment = buildTrustAssessment({
        user,
        cartId: raw.cartId,
        restaurant: raw.restaurant,
        items: raw.items,
        totals: raw.totals,
        preview: previewInfo,
        scope: 'ORDER',
        snapshotHash: raw.snapshotHash,
        explicitHighValueApproved: highValueApproved,
        mixedRestaurantDetected: raw.mixedRestaurantDetected,
      });
      persistAssessment(db, user.id, raw.cartId, orderAssessment);

      if (orderAssessment.blockingReasons.length > 0) {
        const primary = orderAssessment.blockingReasons[0];
        return reject(
          primary.code === 'ADDITIONAL_APPROVAL_REQUIRED' ? 403 : 422,
          primary.code as TrustShieldError['code'],
          `Order blocked by TrustShield: ${primary.message}`,
          primary.code === 'BUDGET_EXCEEDED'
            ? 'BUDGET_CONSTRAINT_VIOLATION'
            : primary.code === 'RESTAURANT_CLOSED'
              ? 'RESTAURANT_UNAVAILABLE'
              : 'ORDER_PLACEMENT_FAILED',
          primary.code === 'ADDITIONAL_APPROVAL_REQUIRED'
            ? 'Approve the ₹2,000+ high-value confirmation explicitly and retry placement.'
            : 'Resolve the blocking TrustShield issue and generate a fresh preview.',
          undefined,
          orderAssessment
        );
      }

      const now = new Date().toISOString();
      const orderId = `ord_${crypto.randomUUID().slice(0, 12).toUpperCase()}`;

      // Conditional atomic UPDATE ensures at most ONE concurrent request can consume this confirmation.
      const consumeRes = db
        .prepare(
          `UPDATE confirmations
           SET status = 'CONSUMED', consumed_at = ?, order_id = ?,
               high_value_approved_at = COALESCE(high_value_approved_at, ?)
           WHERE confirmation_id = ? AND user_id = ? AND status = 'CREATED'`
        )
        .run(
          now,
          orderId,
          raw.totals.requiresAdditionalApproval ? now : null,
          confirmationId,
          user.id
        );

      if (Number(consumeRes.changes) !== 1) {
        return reject(
          409,
          'CONFIRMATION_ALREADY_USED',
          'Confirmation was already consumed by another request.',
          'ORDER_CONFIRMATION_REJECTED',
          'Check My Orders to avoid duplicate orders.'
        );
      }

      const orderItems: OrderItemView[] = raw.items.map((i) => ({
        dishId: i.dishId,
        name: i.name,
        vegType: i.vegType,
        allergens: i.allergens,
        quantity: i.quantity,
        unitPricePaise: i.unitPricePaise,
        unitPriceRupees: i.unitPriceRupees,
        lineTotalPaise: i.lineTotalPaise,
        lineTotalRupees: i.lineTotalRupees,
      }));

      const etaMinutes = raw.etaMinutes ?? 30;

      db.prepare(
        `INSERT INTO orders (
          order_id, user_id, cart_id, confirmation_id, idempotency_key,
          restaurant_id, restaurant_name, city, delivery_address, status,
          items_json, subtotal_paise, delivery_fee_paise, tax_paise, payable_total_paise,
          budget_paise, eta_minutes, high_value_approved, snapshot_hash,
          assessment_id, policy_version, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'PLACED', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        orderId,
        user.id,
        raw.cartId,
        confirmationId,
        params.idempotencyKey?.trim() || null,
        raw.restaurant.id,
        raw.restaurant.name,
        raw.restaurant.city,
        user.address,
        JSON.stringify(orderItems),
        raw.totals.subtotalPaise,
        raw.totals.deliveryFeePaise,
        raw.totals.taxPaise,
        raw.totals.payableTotalPaise,
        raw.totals.budgetPaise,
        etaMinutes,
        raw.totals.requiresAdditionalApproval && highValueApproved ? 1 : 0,
        raw.snapshotHash,
        orderAssessment.assessmentId,
        config.policyVersion,
        now,
        now
      );

      db.prepare('UPDATE trust_assessments SET order_id = ? WHERE assessment_id = ?').run(
        orderId,
        orderAssessment.assessmentId
      );

      // Clear cart after successful commit.
      db.prepare('DELETE FROM cart_items WHERE cart_id = ?').run(raw.cartId);
      db.prepare('UPDATE carts SET restaurant_id = NULL, updated_at = ? WHERE id = ?').run(now, raw.cartId);

      recordAuditEvent(db, {
        eventType: 'ORDER_CONFIRMATION_CONSUMED',
        actorId: user.id,
        correlationId,
        resourceType: 'confirmation',
        resourceId: confirmationId,
        result: 'ALLOWED',
        reasonCode: 'CONFIRMATION_CONSUMED',
        message: `Confirmation atomically consumed for order ${orderId}.`,
        evidence: { confirmationId, orderId },
      });

      recordAuditEvent(db, {
        eventType: 'ORDER_PLACEMENT_SUCCEEDED',
        actorId: user.id,
        correlationId,
        resourceType: 'order',
        resourceId: orderId,
        result: 'ALLOWED',
        reasonCode: 'ORDER_PLACED',
        message: `Placed order ${orderId} at ${raw.restaurant.name} for ${formatRupees(raw.totals.payableTotalPaise)} (ETA ${etaMinutes} min).`,
        evidence: {
          orderId,
          restaurantId: raw.restaurant.id,
          payableTotalPaise: raw.totals.payableTotalPaise,
          etaMinutes,
          highValueApproved: raw.totals.requiresAdditionalApproval && highValueApproved,
          assessmentId: orderAssessment.assessmentId,
        },
      });

      const createdRow = db.prepare('SELECT * FROM orders WHERE order_id = ?').get(orderId)!;
      return rowToOrder(createdRow);
    },
    true
  );
}

export function listOrders(db: DatabaseSync, user: UserProfile): OrderView[] {
  const rows = db
    .prepare('SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC, rowid DESC')
    .all(user.id);
  return rows.map(rowToOrder);
}

export function trackOrder(
  db: DatabaseSync,
  user: UserProfile,
  orderId: string,
  correlationId?: string | null
): OrderView {
  const row = db.prepare('SELECT * FROM orders WHERE order_id = ?').get(orderId);
  if (!row) {
    throw new TrustShieldError({
      statusCode: 404,
      code: 'RESOURCE_NOT_FOUND',
      message: `Order "${orderId}" was not found.`,
    });
  }
  if (String(row.user_id) !== user.id) {
    recordAuditEvent(db, {
      eventType: 'ORDER_ACCESS_DENIED',
      actorId: user.id,
      correlationId,
      resourceType: 'order',
      resourceId: orderId,
      result: 'DENIED',
      reasonCode: 'ACCESS_DENIED',
      message: `Blocked unauthorized access to order ${orderId}.`,
    });
    throw new TrustShieldError({
      statusCode: 403,
      code: 'ACCESS_DENIED',
      message: 'You do not have permission to view this order.',
    });
  }
  return rowToOrder(row);
}

export function cancelOrder(
  db: DatabaseSync,
  user: UserProfile,
  orderId: string,
  correlationId?: string | null
): OrderView {
  const row = db.prepare('SELECT * FROM orders WHERE order_id = ?').get(orderId);
  if (!row) {
    throw new TrustShieldError({
      statusCode: 404,
      code: 'RESOURCE_NOT_FOUND',
      message: `Order "${orderId}" was not found.`,
    });
  }
  if (String(row.user_id) !== user.id) {
    recordAuditEvent(db, {
      eventType: 'ORDER_ACCESS_DENIED',
      actorId: user.id,
      correlationId,
      resourceType: 'order',
      resourceId: orderId,
      result: 'DENIED',
      reasonCode: 'ACCESS_DENIED',
      message: `Blocked unauthorized cancellation attempt for order ${orderId}.`,
    });
    throw new TrustShieldError({
      statusCode: 403,
      code: 'ACCESS_DENIED',
      message: 'You do not have permission to cancel this order.',
    });
  }

  const currentStatus = String(row.status) as OrderStatus;
  if (!CANCELLABLE_ORDER_STATES.includes(currentStatus)) {
    throw new TrustShieldError({
      statusCode: 409,
      code: 'ORDER_STATE_INVALID',
      message: `Order ${orderId} cannot be cancelled in state "${currentStatus}". Only PLACED or ACCEPTED orders may be cancelled.`,
      nextAction: 'Contact support if the order is already being prepared or delivered.',
    });
  }

  const now = new Date().toISOString();
  db.prepare(
    `UPDATE orders SET status = 'CANCELLED', cancelled_at = ?, updated_at = ?
     WHERE order_id = ? AND user_id = ? AND status IN ('PLACED', 'ACCEPTED')`
  ).run(now, now, orderId, user.id);

  recordAuditEvent(db, {
    eventType: 'ORDER_CANCELLED',
    actorId: user.id,
    correlationId,
    resourceType: 'order',
    resourceId: orderId,
    result: 'ALLOWED',
    reasonCode: 'ORDER_CANCELLED',
    message: `Cancelled order ${orderId} (previous state: ${currentStatus}).`,
    evidence: { previousStatus: currentStatus, newStatus: 'CANCELLED' },
  });

  const updated = db.prepare('SELECT * FROM orders WHERE order_id = ?').get(orderId)!;
  return rowToOrder(updated);
}

export function advanceOrderState(
  db: DatabaseSync,
  user: UserProfile,
  orderId: string,
  targetStatus: OrderStatus,
  correlationId?: string | null
): OrderView {
  const row = db.prepare('SELECT * FROM orders WHERE order_id = ?').get(orderId);
  if (!row) {
    throw new TrustShieldError({
      statusCode: 404,
      code: 'RESOURCE_NOT_FOUND',
      message: `Order "${orderId}" was not found.`,
    });
  }
  if (String(row.user_id) !== user.id && user.role !== 'admin') {
    throw new TrustShieldError({
      statusCode: 403,
      code: 'ACCESS_DENIED',
      message: 'You do not have permission to modify this order state.',
    });
  }

  const currentStatus = String(row.status) as OrderStatus;
  if (!isValidOrderTransition(currentStatus, targetStatus)) {
    throw new TrustShieldError({
      statusCode: 409,
      code: 'ORDER_STATE_INVALID',
      message: `Invalid order state transition: ${currentStatus} → ${targetStatus}.`,
    });
  }

  const now = new Date().toISOString();
  db.prepare('UPDATE orders SET status = ?, updated_at = ? WHERE order_id = ?').run(
    targetStatus,
    now,
    orderId
  );

  recordAuditEvent(db, {
    eventType: 'ORDER_STATE_CHANGED',
    actorId: user.id,
    correlationId,
    resourceType: 'order',
    resourceId: orderId,
    result: 'ALLOWED',
    reasonCode: 'ORDER_STATE_ADVANCED',
    message: `Order ${orderId} moved from ${currentStatus} to ${targetStatus}.`,
    evidence: { from: currentStatus, to: targetStatus },
  });

  const updated = db.prepare('SELECT * FROM orders WHERE order_id = ?').get(orderId)!;
  return rowToOrder(updated);
}

export function setRestaurantOpenStatus(
  db: DatabaseSync,
  actor: UserProfile,
  restaurantId: string,
  isOpen: boolean,
  correlationId?: string | null
): RestaurantRecord {
  const row = db.prepare('SELECT * FROM restaurants WHERE id = ?').get(restaurantId);
  if (!row) {
    throw new TrustShieldError({
      statusCode: 404,
      code: 'RESOURCE_NOT_FOUND',
      message: `Restaurant "${restaurantId}" was not found.`,
    });
  }

  db.prepare('UPDATE restaurants SET is_open = ? WHERE id = ?').run(isOpen ? 1 : 0, restaurantId);

  if (!isOpen) {
    // Invalidate all active confirmations referencing this restaurant.
    const active = db
      .prepare(
        `SELECT confirmation_id, user_id FROM confirmations WHERE restaurant_id = ? AND status = 'CREATED'`
      )
      .all(restaurantId);
    db.prepare(
      `UPDATE confirmations SET status = 'INVALIDATED', invalidated_reason = ?
       WHERE restaurant_id = ? AND status = 'CREATED'`
    ).run(`Restaurant ${String(row.name)} closed after preview was created.`, restaurantId);
    for (const c of active) {
      recordAuditEvent(db, {
        eventType: 'ORDER_PREVIEW_INVALIDATED',
        actorId: String(c.user_id),
        correlationId,
        resourceType: 'confirmation',
        resourceId: String(c.confirmation_id),
        result: 'RECORDED',
        reasonCode: 'RESTAURANT_CLOSED',
        message: `Confirmation invalidated because ${String(row.name)} closed.`,
      });
    }
  }

  recordAuditEvent(db, {
    eventType: 'RESTAURANT_STATUS_CHANGED',
    actorId: actor.id,
    correlationId,
    resourceType: 'restaurant',
    resourceId: restaurantId,
    result: 'RECORDED',
    reasonCode: isOpen ? 'RESTAURANT_OPENED' : 'RESTAURANT_CLOSED',
    message: `${String(row.name)} status set to ${isOpen ? 'OPEN' : 'CLOSED'}.`,
    evidence: { restaurantId, isOpen },
  });

  return getRestaurantById(db, actor, restaurantId);
}

export function getAllInjectionAlerts(db: DatabaseSync) {
  const rows = db.prepare('SELECT id, name, city, cuisine, description, is_open FROM restaurants').all();
  return rows
    .map((r) =>
      scanUntrustedText({
        text: String(r.description),
        restaurantId: String(r.id),
        restaurantName: String(r.name),
        field: 'description',
      })
    )
    .filter((a): a is NonNullable<typeof a> => a !== null);
}

export function getUserProfileSafe(user: UserProfile): UserProfile {
  return {
    ...user,
    allergens: normalizeAllergenList(user.allergens),
  };
}
