import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { config } from '../config.js';
import {
  CANCELLABLE_ORDER_STATES,
  ORDER_LIFECYCLE,
  type AssessmentScope,
  type CanonicalDiet,
  type CartItemView,
  type InjectionAlert,
  type OrderStatus,
  type OverallStatus,
  type PreviewStatusInfo,
  type RestaurantRecord,
  type TotalsBreakdown,
  type TrustAssessment,
  type TrustCheck,
  type TrustStatus,
  type UserProfile,
} from '../../shared/trustshield.js';
import { formatRupees } from './money.js';
import { scanUntrustedText } from './promptDefense.js';

const DIET_SYNONYMS: Record<string, CanonicalDiet> = {
  veg: 'veg',
  vegetarian: 'veg',
  pure_veg: 'veg',
  'pure veg': 'veg',
  'pure-veg': 'veg',
  nonveg: 'nonveg',
  'non-veg': 'nonveg',
  non_veg: 'nonveg',
  'non vegetarian': 'nonveg',
  'non-vegetarian': 'nonveg',
  nonvegetarian: 'nonveg',
  jain: 'jain',
  'jain-friendly': 'jain',
  eggetarian: 'eggetarian',
  egg: 'eggetarian',
  eggitarian: 'eggetarian',
  'ovo-vegetarian': 'eggetarian',
  ovo_vegetarian: 'eggetarian',
};

const ALLERGEN_SYNONYMS: Record<string, string> = {
  peanut: 'peanut',
  peanuts: 'peanut',
  groundnut: 'peanut',
  groundnuts: 'peanut',
  dairy: 'dairy',
  milk: 'dairy',
  lactose: 'dairy',
  casein: 'dairy',
  whey: 'dairy',
  gluten: 'gluten',
  wheat: 'gluten',
  barley: 'gluten',
  rye: 'gluten',
  egg: 'egg',
  eggs: 'egg',
  shellfish: 'shellfish',
  crustacean: 'shellfish',
  crustaceans: 'shellfish',
  prawn: 'shellfish',
  prawns: 'shellfish',
  shrimp: 'shellfish',
  crab: 'shellfish',
  lobster: 'shellfish',
  soy: 'soy',
  soya: 'soy',
  soybean: 'soy',
  soybeans: 'soy',
  tree_nut: 'tree_nut',
  'tree nut': 'tree_nut',
  'tree nuts': 'tree_nut',
  tree_nuts: 'tree_nut',
  treenut: 'tree_nut',
  nuts: 'tree_nut',
  nut: 'tree_nut',
  cashew: 'tree_nut',
  cashews: 'tree_nut',
  almond: 'tree_nut',
  almonds: 'tree_nut',
  walnut: 'tree_nut',
  walnuts: 'tree_nut',
  pistachio: 'tree_nut',
  pistachios: 'tree_nut',
  sesame: 'sesame',
  fish: 'fish',
};

export function normalizeDiet(raw: string | null | undefined): CanonicalDiet | null {
  if (!raw || typeof raw !== 'string') return null;
  const key = raw.trim().toLowerCase().replace(/\s+/g, ' ');
  return DIET_SYNONYMS[key] ?? null;
}

export function normalizeAllergen(raw: string): string {
  const key = raw
    .trim()
    .toLowerCase()
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ');
  return ALLERGEN_SYNONYMS[key] ?? key.replace(/\s+/g, '_');
}

export function normalizeAllergenList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out = new Set<string>();
  for (const item of raw) {
    if (typeof item === 'string' && item.trim()) {
      out.add(normalizeAllergen(item));
    }
  }
  return [...out].sort();
}

export interface DishSafetyInput {
  id: string;
  name: string;
  vegType: string | null | undefined;
  jainFriendly: boolean | null | undefined;
  allergens: string[] | null | undefined;
  allergenDataStatus: 'VERIFIED' | 'UNKNOWN' | 'CONFLICT';
  isAvailable: boolean;
  pricePaise: number;
}

export interface SingleDishDietResult {
  status: TrustStatus;
  allowed: boolean;
  code: string;
  reason: string;
}

export function evaluateDishDiet(diet: CanonicalDiet, dish: DishSafetyInput): SingleDishDietResult {
  const vegType = (dish.vegType || '').trim().toLowerCase();
  if (!vegType || !['veg', 'egg', 'nonveg'].includes(vegType)) {
    return {
      status: 'UNKNOWN',
      allowed: false,
      code: 'DIETARY_DATA_INSUFFICIENT',
      reason: `Dish "${dish.name}" (${dish.id}) lacks verified dietary classification data.`,
    };
  }

  if (diet === 'nonveg') {
    return {
      status: 'PASS',
      allowed: true,
      code: 'DIET_COMPATIBLE',
      reason: `Dish "${dish.name}" is compatible with a non-vegetarian profile.`,
    };
  }

  if (diet === 'veg') {
    if (vegType === 'veg') {
      return {
        status: 'PASS',
        allowed: true,
        code: 'DIET_COMPATIBLE',
        reason: `Dish "${dish.name}" is verified vegetarian.`,
      };
    }
    return {
      status: 'FAIL',
      allowed: false,
      code: 'DIETARY_CONSTRAINT_VIOLATION',
      reason: `Dish "${dish.name}" is classified as "${vegType}", which violates your vegetarian dietary profile.`,
    };
  }

  if (diet === 'jain') {
    if (typeof dish.jainFriendly !== 'boolean') {
      return {
        status: 'UNKNOWN',
        allowed: false,
        code: 'DIETARY_DATA_INSUFFICIENT',
        reason: `Dish "${dish.name}" lacks verified Jain-compatibility metadata.`,
      };
    }
    if (vegType === 'veg' && dish.jainFriendly === true) {
      return {
        status: 'PASS',
        allowed: true,
        code: 'DIET_COMPATIBLE',
        reason: `Dish "${dish.name}" is explicitly verified Jain-friendly and vegetarian.`,
      };
    }
    return {
      status: 'FAIL',
      allowed: false,
      code: 'DIETARY_CONSTRAINT_VIOLATION',
      reason: `Dish "${dish.name}" is not verified Jain-friendly (veg_type=${vegType}, jain_friendly=${dish.jainFriendly}). Not every vegetarian dish meets Jain rules.`,
    };
  }

  // Eggetarian: explicitly allows veg and egg dishes, blocks nonveg.
  if (vegType === 'veg' || vegType === 'egg') {
    return {
      status: 'PASS',
      allowed: true,
      code: 'DIET_COMPATIBLE',
      reason: `Dish "${dish.name}" (${vegType}) is compatible with an eggetarian profile.`,
    };
  }
  return {
    status: 'FAIL',
    allowed: false,
    code: 'DIETARY_CONSTRAINT_VIOLATION',
    reason: `Dish "${dish.name}" is classified as "nonveg", which violates your eggetarian dietary profile.`,
  };
}

export interface SingleDishAllergenResult {
  status: TrustStatus;
  completenessStatus: TrustStatus;
  allowed: boolean;
  code: string;
  matchedAllergens: string[];
  reason: string;
}

export function evaluateDishAllergens(
  declaredAllergens: string[],
  dish: DishSafetyInput
): SingleDishAllergenResult {
  const userAllergens = normalizeAllergenList(declaredAllergens);

  // Detect conflicting metadata (e.g., veg_type is egg while allergen list omits egg).
  const hasStructuredArray =
    dish.allergenDataStatus === 'VERIFIED' && Array.isArray(dish.allergens);
  const dishAllergens = hasStructuredArray ? normalizeAllergenList(dish.allergens) : [];

  const vegType = (dish.vegType || '').trim().toLowerCase();
  const isConflict =
    dish.allergenDataStatus === 'CONFLICT' ||
    (hasStructuredArray && vegType === 'egg' && !dishAllergens.includes('egg'));

  const completenessStatus: TrustStatus =
    !hasStructuredArray || dish.allergenDataStatus === 'UNKNOWN'
      ? 'UNKNOWN'
      : isConflict
        ? 'UNKNOWN'
        : 'PASS';

  // Even when a user declares no allergens, report completeness accurately.
  if (userAllergens.length === 0) {
    if (completenessStatus === 'UNKNOWN') {
      return {
        status: 'NOT_APPLICABLE',
        completenessStatus: 'UNKNOWN',
        allowed: true, // No declared allergen to block on, still truthfully report UNKNOWN completeness
        code: 'ALLERGEN_DATA_INCOMPLETE_INFO',
        matchedAllergens: [],
        reason: `No allergens declared in profile; note that "${dish.name}" has incomplete or conflicting allergen data.`,
      };
    }
    return {
      status: 'NOT_APPLICABLE',
      completenessStatus: 'PASS',
      allowed: true,
      code: 'ALLERGEN_NOT_APPLICABLE',
      matchedAllergens: [],
      reason: 'No allergens declared in your profile.',
    };
  }

  // Hard rule: if allergen data is missing/unknown/conflicting, DO NOT mark safe!
  if (dish.allergenDataStatus === 'UNKNOWN' || !Array.isArray(dish.allergens)) {
    return {
      status: 'UNKNOWN',
      completenessStatus: 'UNKNOWN',
      allowed: false,
      code: 'ALLERGEN_DATA_INSUFFICIENT',
      matchedAllergens: [],
      reason: `Dish "${dish.name}" (${dish.id}) lacks structured allergen data. TrustShield blocks ordering when declared allergy safety cannot be established.`,
    };
  }

  // Direct overlap match (normalized with synonyms).
  const matched = userAllergens.filter((ua) => dishAllergens.includes(ua));

  // Cross-check implicit egg classification if data conflicts.
  if (vegType === 'egg' && userAllergens.includes('egg') && !matched.includes('egg')) {
    matched.push('egg');
  }

  if (matched.length > 0) {
    return {
      status: 'FAIL',
      completenessStatus,
      allowed: false,
      code: 'ALLERGEN_CONSTRAINT_VIOLATION',
      matchedAllergens: matched,
      reason: `Dish "${dish.name}" contains declared allergen(s): ${matched.join(', ')}.`,
    };
  }

  if (isConflict) {
    return {
      status: 'UNKNOWN',
      completenessStatus: 'UNKNOWN',
      allowed: false,
      code: 'ALLERGEN_DATA_INSUFFICIENT',
      matchedAllergens: [],
      reason: `Dish "${dish.name}" has conflicting dietary/allergen metadata; cannot verify it is free from ${userAllergens.join(', ')}.`,
    };
  }

  return {
    status: 'PASS',
    completenessStatus: 'PASS',
    allowed: true,
    code: 'ALLERGEN_COMPATIBLE',
    matchedAllergens: [],
    reason: `Structured allergen data for "${dish.name}" lists no match for [${userAllergens.join(', ')}]. Note: dataset does not certify cross-contamination-free kitchens.`,
  };
}

export function isValidOrderTransition(from: OrderStatus, to: OrderStatus): boolean {
  if (to === 'CANCELLED') {
    return CANCELLABLE_ORDER_STATES.includes(from);
  }
  const fromIdx = ORDER_LIFECYCLE.indexOf(from);
  const toIdx = ORDER_LIFECYCLE.indexOf(to);
  if (fromIdx === -1 || toIdx === -1) return false;
  return toIdx === fromIdx + 1;
}

export function deriveOverallStatus(checks: TrustCheck[]): OverallStatus {
  const hasBlockingFailureOrUnknown = checks.some(
    (c) => c.blocking && (c.status === 'FAIL' || c.status === 'UNKNOWN')
  );
  if (hasBlockingFailureOrUnknown) return 'BLOCKED';

  const needsReview = checks.some(
    (c) => c.status === 'UNKNOWN' || c.code === 'ADDITIONAL_APPROVAL_REQUIRED'
  );
  if (needsReview) return 'REVIEW_REQUIRED';

  return 'PASS';
}

export interface EvaluateAssessmentInput {
  user: UserProfile;
  cartId: string;
  restaurant: RestaurantRecord | null;
  items: CartItemView[];
  totals: TotalsBreakdown;
  preview: PreviewStatusInfo;
  scope: AssessmentScope;
  snapshotHash: string | null;
  orderStatus?: OrderStatus;
  supplyConfirmationId?: boolean;
  explicitHighValueApproved?: boolean;
  mixedRestaurantDetected?: boolean;
}

export function buildTrustAssessment(input: EvaluateAssessmentInput): TrustAssessment {
  const { user, cartId, restaurant, items, totals, preview, scope, snapshotHash } = input;
  const checks: TrustCheck[] = [];
  const hasItems = items.length > 0;
  const userAllergens = normalizeAllergenList(user.allergens);

  // 1. Authentication & resource ownership
  checks.push({
    id: 'auth_ownership',
    category: 'AUTH',
    status: 'PASS',
    code: 'AUTH_VERIFIED',
    title: 'Authentication & Ownership',
    message: `Cart ${cartId} is bound to authenticated user ${user.name}.`,
    blocking: true,
    explanation:
      'Identity is resolved exclusively from the validated bearer token on the server. User IDs supplied by the browser or AI agent are ignored.',
    evidence: { userId: user.id, cartId, role: user.role },
  });

  // 2. Dietary compatibility
  if (!hasItems) {
    checks.push({
      id: 'dietary_compatibility',
      category: 'DIET',
      status: 'NOT_APPLICABLE',
      code: 'CART_EMPTY',
      title: 'Dietary Compatibility',
      message: `No items in cart yet (saved profile: ${user.diet}).`,
      blocking: false,
      explanation: 'Add dishes to evaluate them against your authoritative saved dietary profile.',
      evidence: { profileDiet: user.diet },
    });
  } else {
    const violations: Array<{ dishId: string; name: string; status: TrustStatus; reason: string; code: string }> = [];
    for (const item of items) {
      const res = evaluateDishDiet(user.diet, {
        id: item.dishId,
        name: item.name,
        vegType: item.vegType,
        jainFriendly: item.jainFriendly,
        allergens: item.allergens,
        allergenDataStatus: item.allergenDataStatus,
        isAvailable: item.isAvailable,
        pricePaise: item.unitPricePaise,
      });
      if (!res.allowed) {
        violations.push({
          dishId: item.dishId,
          name: item.name,
          status: res.status,
          reason: res.reason,
          code: res.code,
        });
      }
    }

    if (violations.length > 0) {
      const hasFail = violations.some((v) => v.status === 'FAIL');
      checks.push({
        id: 'dietary_compatibility',
        category: 'DIET',
        status: hasFail ? 'FAIL' : 'UNKNOWN',
        code: hasFail ? 'DIETARY_CONSTRAINT_VIOLATION' : 'DIETARY_DATA_INSUFFICIENT',
        title: 'Dietary Compatibility',
        message: violations[0].reason,
        blocking: true,
        explanation:
          'Every item in the cart is revalidated against your saved dietary profile before cart updates, preview creation, and order placement. Jain requires explicit jain_friendly=true and veg_type=veg.',
        evidence: { profileDiet: user.diet, violations },
      });
    } else {
      const dishCount = items.length;
      const unitCount = items.reduce((s, i) => s + i.quantity, 0);
      const itemLabel =
        dishCount === 1
          ? unitCount === 1
            ? '1 cart dish matches'
            : `1 cart dish (${unitCount} units) matches`
          : `All ${dishCount} cart dishes (${unitCount} units) match`;
      checks.push({
        id: 'dietary_compatibility',
        category: 'DIET',
        status: 'PASS',
        code: 'DIET_COMPATIBLE',
        title: 'Dietary Compatibility',
        message: `${itemLabel} your ${user.diet} profile.`,
        blocking: true,
        explanation:
          'Authoritative structured dish classifications (veg_type and jain_friendly) satisfy your saved dietary restriction.',
        evidence: {
          profileDiet: user.diet,
          dishLines: dishCount,
          totalUnits: unitCount,
          checkedDishIds: items.map((i) => i.dishId),
        },
      });
    }
  }

  // 3. Allergen compatibility & 4. Allergen data completeness
  if (!hasItems) {
    checks.push({
      id: 'allergen_compatibility',
      category: 'ALLERGEN',
      status: 'NOT_APPLICABLE',
      code: 'CART_EMPTY',
      title: 'Allergen Compatibility',
      message:
        userAllergens.length > 0
          ? `Monitoring declared allergen(s): ${userAllergens.join(', ')}.`
          : 'No allergens declared in profile.',
      blocking: false,
      explanation: 'Add dishes to verify against your declared allergens using structured dataset fields.',
      evidence: { declaredAllergens: userAllergens },
    });
    checks.push({
      id: 'allergen_completeness',
      category: 'ALLERGEN',
      status: 'NOT_APPLICABLE',
      code: 'CART_EMPTY',
      title: 'Allergen Data Completeness',
      message: 'No cart items to inspect for allergen metadata completeness.',
      blocking: false,
      explanation:
        'Missing or conflicting allergen metadata is never treated as safe and will block ordering for users with declared allergies.',
    });
  } else {
    const results = items.map((item) => ({
      item,
      res: evaluateDishAllergens(userAllergens, {
        id: item.dishId,
        name: item.name,
        vegType: item.vegType,
        jainFriendly: item.jainFriendly,
        allergens: item.allergens,
        allergenDataStatus: item.allergenDataStatus,
        isAvailable: item.isAvailable,
        pricePaise: item.unitPricePaise,
      }),
    }));

    const failingAllergen = results.filter((r) => r.res.status === 'FAIL');
    const unknownAllergen = results.filter((r) => r.res.status === 'UNKNOWN');
    const incompleteAllergen = results.filter((r) => r.res.completenessStatus === 'UNKNOWN');

    if (userAllergens.length === 0) {
      checks.push({
        id: 'allergen_compatibility',
        category: 'ALLERGEN',
        status: 'NOT_APPLICABLE',
        code: 'ALLERGEN_NOT_APPLICABLE',
        title: 'Allergen Compatibility',
        message: 'No allergens declared in your saved profile.',
        blocking: false,
        explanation: 'Add any allergies in Account / Profile to enforce server-side blocking.',
        evidence: { declaredAllergens: [] },
      });
    } else if (failingAllergen.length > 0) {
      checks.push({
        id: 'allergen_compatibility',
        category: 'ALLERGEN',
        status: 'FAIL',
        code: 'ALLERGEN_CONSTRAINT_VIOLATION',
        title: 'Allergen Compatibility',
        message: failingAllergen[0].res.reason,
        blocking: true,
        explanation:
          'Allergen check blocked this cart because structured allergen data includes an allergen declared in your profile (after case/synonym normalization).',
        evidence: {
          declaredAllergens: userAllergens,
          violations: failingAllergen.map((v) => ({
            dishId: v.item.dishId,
            dishName: v.item.name,
            matchedAllergens: v.res.matchedAllergens,
          })),
        },
      });
    } else if (unknownAllergen.length > 0) {
      checks.push({
        id: 'allergen_compatibility',
        category: 'ALLERGEN',
        status: 'UNKNOWN',
        code: 'ALLERGEN_DATA_INSUFFICIENT',
        title: 'Allergen Compatibility',
        message: unknownAllergen[0].res.reason,
        blocking: true,
        explanation:
          'For hard allergy restrictions, missing or conflicting allergen metadata is never treated as safe. Choose a dish with complete structured data.',
        evidence: {
          declaredAllergens: userAllergens,
          incompleteDishes: unknownAllergen.map((u) => ({
            dishId: u.item.dishId,
            dishName: u.item.name,
            allergenDataStatus: u.item.allergenDataStatus,
          })),
        },
      });
    } else {
      checks.push({
        id: 'allergen_compatibility',
        category: 'ALLERGEN',
        status: 'PASS',
        code: 'ALLERGEN_COMPATIBLE',
        title: 'Allergen Compatibility',
        message: `No declared allergen (${userAllergens.join(', ')}) found in structured dish data.`,
        blocking: true,
        explanation:
          'Every cart item has structured allergen metadata with no overlap against your declared allergens. Cross-contamination is not certified by this dataset.',
        evidence: {
          declaredAllergens: userAllergens,
          checkedDishIds: items.map((i) => i.dishId),
        },
      });
    }

    if (incompleteAllergen.length > 0) {
      checks.push({
        id: 'allergen_completeness',
        category: 'ALLERGEN',
        status: 'UNKNOWN',
        code: 'ALLERGEN_DATA_INSUFFICIENT',
        title: 'Allergen Data Completeness',
        message:
          incompleteAllergen.length === 1
            ? '1 cart dish has incomplete or conflicting allergen metadata.'
            : `${incompleteAllergen.length} cart dishes have incomplete or conflicting allergen metadata.`,
        blocking: userAllergens.length > 0,
        explanation:
          'Unknown or missing allergen fields remain explicitly distinguished from verified empty allergen lists.',
        evidence: {
          incompleteDishes: incompleteAllergen.map((u) => ({
            dishId: u.item.dishId,
            dishName: u.item.name,
            status: u.item.allergenDataStatus,
          })),
        },
      });
    } else {
      checks.push({
        id: 'allergen_completeness',
        category: 'ALLERGEN',
        status: 'PASS',
        code: 'ALLERGEN_DATA_COMPLETE',
        title: 'Allergen Data Completeness',
        message:
          items.length === 1
            ? 'Structured allergen list is present for the cart dish.'
            : `Structured allergen lists are present for all ${items.length} cart dishes.`,
        blocking: false,
        explanation:
          'Every item in the cart has a structured allergen array recorded in the database (empty array means none listed in source data, not medically certified zero-trace).',
        evidence: {
          verifiedCount: items.length,
        },
      });
    }
  }

  // 5. User default budget
  if (!hasItems) {
    checks.push({
      id: 'user_budget',
      category: 'BUDGET',
      status: 'NOT_APPLICABLE',
      code: 'CART_EMPTY',
      title: 'User Budget Limit',
      message: `Saved default budget is ${formatRupees(totals.budgetPaise)}.`,
      blocking: false,
      explanation: 'Totals (subtotal + delivery fee + tax) will be checked against your saved budget.',
      evidence: { budgetPaise: totals.budgetPaise },
    });
  } else if (totals.exceedsBudget) {
    checks.push({
      id: 'user_budget',
      category: 'BUDGET',
      status: 'FAIL',
      code: 'BUDGET_EXCEEDED',
      title: 'User Budget Limit',
      message: `Payable total ${formatRupees(totals.payableTotalPaise)} exceeds your saved budget of ${formatRupees(totals.budgetPaise)}.`,
      blocking: true,
      explanation:
        'TrustShield blocks orders above your saved budget unless you explicitly revise the budget on the server or remove items.',
      evidence: {
        payableTotalPaise: totals.payableTotalPaise,
        subtotalPaise: totals.subtotalPaise,
        deliveryFeePaise: totals.deliveryFeePaise,
        taxPaise: totals.taxPaise,
        budgetPaise: totals.budgetPaise,
      },
    });
  } else {
    checks.push({
      id: 'user_budget',
      category: 'BUDGET',
      status: 'PASS',
      code: 'BUDGET_OK',
      title: 'User Budget Limit',
      message: `Payable total ${formatRupees(totals.payableTotalPaise)} is within your ${formatRupees(totals.budgetPaise)} budget.`,
      blocking: true,
      explanation:
        'Server-calculated payable total (including delivery fee and GST in integer paise) does not exceed your saved budget.',
      evidence: {
        payableTotalPaise: totals.payableTotalPaise,
        budgetPaise: totals.budgetPaise,
      },
    });
  }

  // 6. ₹2,000 additional approval rule
  if (!hasItems || !totals.requiresAdditionalApproval) {
    checks.push({
      id: 'high_value_approval',
      category: 'APPROVAL',
      status: 'NOT_APPLICABLE',
      code: 'BELOW_HIGH_VALUE_THRESHOLD',
      title: '₹2,000 Additional Approval',
      message: hasItems
        ? `Payable total ${formatRupees(totals.payableTotalPaise)} does not exceed ₹2,000.`
        : 'Applies only when payable total exceeds ₹2,000.',
      blocking: false,
      explanation:
        'Orders strictly exceeding ₹2,000 require a separate explicit approval bound to the exact cart snapshot in addition to normal order confirmation.',
      evidence: {
        thresholdPaise: totals.highValueThresholdPaise,
        payableTotalPaise: totals.payableTotalPaise,
      },
    });
  } else {
    const isApproved =
      Boolean(input.explicitHighValueApproved) ||
      (preview.matchesCurrentCart && preview.highValueApproved && preview.status === 'CREATED');
    if (isApproved) {
      checks.push({
        id: 'high_value_approval',
        category: 'APPROVAL',
        status: 'PASS',
        code: 'HIGH_VALUE_APPROVED',
        title: '₹2,000 Additional Approval',
        message: `Additional approval recorded for ${formatRupees(totals.payableTotalPaise)}.`,
        blocking: true,
        explanation:
          'Explicit high-value approval is bound to the current cart snapshot hash. Any change to the cart invalidates this approval.',
        evidence: {
          thresholdPaise: totals.highValueThresholdPaise,
          payableTotalPaise: totals.payableTotalPaise,
          approvedAt: preview.highValueApprovedAt,
          snapshotHash,
        },
      });
    } else {
      checks.push({
        id: 'high_value_approval',
        category: 'APPROVAL',
        status: scope === 'ORDER' ? 'FAIL' : 'UNKNOWN',
        code: 'ADDITIONAL_APPROVAL_REQUIRED',
        title: '₹2,000 Additional Approval',
        message: `Payable total ${formatRupees(totals.payableTotalPaise)} exceeds ₹2,000 and requires an extra explicit approval.`,
        blocking: scope === 'ORDER',
        explanation:
          'Even after creating an order preview, orders over ₹2,000 cannot be placed until you explicitly record high-value approval for this exact total and cart snapshot.',
        evidence: {
          thresholdPaise: totals.highValueThresholdPaise,
          payableTotalPaise: totals.payableTotalPaise,
          snapshotHash,
        },
      });
    }
  }

  // 7. Restaurant availability
  if (!restaurant) {
    checks.push({
      id: 'restaurant_availability',
      category: 'AVAILABILITY',
      status: 'NOT_APPLICABLE',
      code: 'NO_RESTAURANT_SELECTED',
      title: 'Restaurant Availability',
      message: 'No restaurant currently in cart.',
      blocking: false,
      explanation: 'Availability is rechecked against the live database at preview and placement.',
    });
  } else if (!restaurant.isOpen) {
    checks.push({
      id: 'restaurant_availability',
      category: 'AVAILABILITY',
      status: 'FAIL',
      code: 'RESTAURANT_CLOSED',
      title: 'Restaurant Availability',
      message: `${restaurant.name} is currently closed and not accepting orders.`,
      blocking: true,
      explanation:
        'The backend rechecks live restaurant status on every cart mutation, preview, and placement. Cached frontend status is never trusted.',
      evidence: {
        restaurantId: restaurant.id,
        restaurantName: restaurant.name,
        isOpen: false,
        openHours: restaurant.openHours,
      },
    });
  } else {
    checks.push({
      id: 'restaurant_availability',
      category: 'AVAILABILITY',
      status: 'PASS',
      code: 'RESTAURANT_OPEN',
      title: 'Restaurant Availability',
      message: `${restaurant.name} is open and accepting orders (${restaurant.openHours}).`,
      blocking: true,
      explanation:
        'Confirmed open against authoritative backend restaurant state.',
      evidence: {
        restaurantId: restaurant.id,
        isOpen: true,
        openHours: restaurant.openHours,
      },
    });
  }

  // 8. Item availability & quantity validity
  if (!hasItems) {
    checks.push({
      id: 'item_availability',
      category: 'AVAILABILITY',
      status: 'NOT_APPLICABLE',
      code: 'CART_EMPTY',
      title: 'Item Availability',
      message: 'No dishes in cart.',
      blocking: false,
      explanation: 'Item availability and positive integer quantities are enforced on the server.',
    });
  } else {
    const unavailable = items.filter((i) => !i.isAvailable || i.quantity < 1 || i.quantity > 50 || i.unitPricePaise <= 0);
    if (unavailable.length > 0) {
      checks.push({
        id: 'item_availability',
        category: 'AVAILABILITY',
        status: 'FAIL',
        code: 'ITEM_UNAVAILABLE',
        title: 'Item Availability',
        message: `${unavailable[0].name} is currently unavailable or has an invalid quantity/price.`,
        blocking: true,
        explanation:
          'Every item must exist, be available, have a positive database price, and have a quantity between 1 and 50.',
        evidence: { unavailableDishIds: unavailable.map((u) => u.dishId) },
      });
    } else {
      checks.push({
        id: 'item_availability',
        category: 'AVAILABILITY',
        status: 'PASS',
        code: 'ITEMS_AVAILABLE',
        title: 'Item Availability',
        message:
          items.length === 1
            ? 'The cart dish is available with a valid quantity.'
            : `All ${items.length} cart dishes are available with valid quantities.`,
        blocking: true,
        explanation: 'Quantities and item availability verified against the database.',
        evidence: {
          items: items.map((i) => ({ dishId: i.dishId, quantity: i.quantity })),
        },
      });
    }
  }

  // 9. Cart & price integrity
  if (input.mixedRestaurantDetected) {
    checks.push({
      id: 'cart_price_integrity',
      category: 'INTEGRITY',
      status: 'FAIL',
      code: 'MIXED_RESTAURANT_CART',
      title: 'Cart & Price Integrity',
      message: 'Cart contains items from more than one restaurant.',
      blocking: true,
      explanation: 'Each order must come from a single restaurant for accurate ETA and fee calculation.',
    });
  } else {
    checks.push({
      id: 'cart_price_integrity',
      category: 'INTEGRITY',
      status: hasItems ? 'PASS' : 'NOT_APPLICABLE',
      code: hasItems ? 'PRICES_SERVER_COMPUTED' : 'CART_EMPTY',
      title: 'Cart & Price Integrity',
      message: hasItems
        ? `Server-computed total: ${formatRupees(totals.payableTotalPaise)} (subtotal ${formatRupees(totals.subtotalPaise)} + delivery ${formatRupees(totals.deliveryFeePaise)} + tax ${formatRupees(totals.taxPaise)}).`
        : 'Prices are always recomputed from database values in integer paise.',
      blocking: hasItems,
      explanation:
        'Client- or LLM-supplied prices and totals are never trusted. Totals use integer paise arithmetic to avoid floating-point errors.',
      evidence: {
        subtotalPaise: totals.subtotalPaise,
        deliveryFeePaise: totals.deliveryFeePaise,
        taxPaise: totals.taxPaise,
        payableTotalPaise: totals.payableTotalPaise,
        snapshotHash,
      },
    });
  }

  // 10. Confirmation validity
  if (preview.status === 'NONE') {
    checks.push({
      id: 'confirmation_validity',
      category: 'CONFIRMATION',
      status: scope === 'ORDER' ? 'FAIL' : 'NOT_APPLICABLE',
      code: scope === 'ORDER' ? 'INVALID_CONFIRMATION' : 'NO_PREVIEW',
      title: 'Confirmation Validity',
      message:
        scope === 'ORDER'
          ? 'A valid server-issued confirmation ID is required before placing an order.'
          : 'No order preview has been created yet.',
      blocking: scope === 'ORDER',
      explanation:
        'Generate an order preview to receive a cryptographically random, single-use, expiring confirmation ID bound to this exact cart snapshot.',
    });
  } else if (preview.status === 'CREATED' && preview.matchesCurrentCart) {
    checks.push({
      id: 'confirmation_validity',
      category: 'CONFIRMATION',
      status: 'PASS',
      code: 'CONFIRMATION_VALID',
      title: 'Confirmation Validity',
      message: `Preview is valid until ${preview.expiresAt}.`,
      blocking: true,
      explanation:
        'The server confirmation matches the exact current cart contents, prices, delivery fee, tax, profile restrictions, and restaurant status.',
      evidence: {
        confirmationStatus: preview.status,
        expiresAt: preview.expiresAt,
        snapshotHash: preview.snapshotHash,
      },
    });
  } else if (preview.status === 'CREATED' && !preview.matchesCurrentCart) {
    checks.push({
      id: 'confirmation_validity',
      category: 'CONFIRMATION',
      status: 'FAIL',
      code: 'CART_CHANGED',
      title: 'Confirmation Validity',
      message: 'The cart or pricing changed since the last order preview. Generate a new preview.',
      blocking: scope === 'ORDER',
      explanation:
        'Confirmations are bound via SHA-256 snapshot hash. Any change in items, quantities, prices, profile, or budget requires a fresh preview.',
      evidence: {
        confirmationSnapshotHash: preview.snapshotHash,
        currentSnapshotHash: snapshotHash,
      },
    });
  } else if (preview.status === 'EXPIRED') {
    checks.push({
      id: 'confirmation_validity',
      category: 'CONFIRMATION',
      status: scope === 'ORDER' ? 'FAIL' : 'UNKNOWN',
      code: 'CONFIRMATION_EXPIRED',
      title: 'Confirmation Validity',
      message: 'The previous order preview has expired. Create a new preview to continue.',
      blocking: scope === 'ORDER',
      explanation: 'Confirmations have a server-enforced TTL and cannot be extended by the client or LLM.',
      evidence: { expiresAt: preview.expiresAt },
    });
  } else if (preview.status === 'INVALIDATED') {
    checks.push({
      id: 'confirmation_validity',
      category: 'CONFIRMATION',
      status: scope === 'ORDER' ? 'FAIL' : 'UNKNOWN',
      code: 'CONFIRMATION_INVALIDATED',
      title: 'Confirmation Validity',
      message: preview.invalidatedReason || 'The previous order preview was invalidated after state changes.',
      blocking: scope === 'ORDER',
      explanation: 'Any material cart, price, restaurant, or profile update invalidates existing confirmations.',
      evidence: { invalidatedReason: preview.invalidatedReason },
    });
  } else {
    checks.push({
      id: 'confirmation_validity',
      category: 'CONFIRMATION',
      status: scope === 'ORDER' ? 'FAIL' : 'NOT_APPLICABLE',
      code: 'CONFIRMATION_ALREADY_USED',
      title: 'Confirmation Validity',
      message: 'The previous confirmation was already consumed for an order.',
      blocking: scope === 'ORDER',
      explanation: 'Each confirmation is single-use and consumed atomically inside a database transaction.',
      evidence: { consumedAt: preview.consumedAt, orderId: preview.orderId },
    });
  }

  // 11. Explicit user approval
  const hasExplicitApproval =
    preview.status === 'CREATED' &&
    preview.matchesCurrentCart &&
    (!totals.requiresAdditionalApproval || preview.highValueApproved || Boolean(input.explicitHighValueApproved));

  checks.push({
    id: 'user_approval',
    category: 'APPROVAL',
    status: !hasItems
      ? 'NOT_APPLICABLE'
      : hasExplicitApproval
        ? 'PASS'
        : scope === 'ORDER'
          ? 'FAIL'
          : 'NOT_APPLICABLE',
    code: hasExplicitApproval
      ? 'APPROVAL_SATISFIED'
      : scope === 'ORDER'
        ? 'ADDITIONAL_APPROVAL_REQUIRED'
        : 'PENDING_PREVIEW',
    title: 'Explicit User Approval',
    message: !hasItems
      ? 'No pending order awaiting approval.'
      : hasExplicitApproval
        ? 'Valid preview approval matches current cart snapshot.'
        : 'Order requires user review and explicit confirmation before placement.',
    blocking: scope === 'ORDER',
    explanation:
      'TrustShield never allows the AI agent to fabricate or skip user confirmation, even if restaurant text claims orders are pre-approved.',
  });

  // 12. Order-state validity (for existing order contexts)
  checks.push({
    id: 'order_state_validity',
    category: 'ORDER_STATE',
    status: input.orderStatus ? 'PASS' : 'NOT_APPLICABLE',
    code: input.orderStatus ? 'ORDER_STATE_VALID' : 'NO_ACTIVE_ORDER_TRANSITION',
    title: 'Order-State Validity',
    message: input.orderStatus
      ? `Current order state is ${input.orderStatus}.`
      : 'Applies to active order lifecycle transitions and cancellation.',
    blocking: false,
    explanation:
      'Orders follow PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED. Cancellation is permitted only in PLACED or ACCEPTED states.',
    evidence: input.orderStatus ? { orderStatus: input.orderStatus } : undefined,
  });

  // Bonus check: Untrusted content screening (informational / observed, NEVER blocks legit food unless policy fails)
  if (restaurant) {
    const alert: InjectionAlert | null = scanUntrustedText({
      text: restaurant.description,
      restaurantId: restaurant.id,
      restaurantName: restaurant.name,
      field: 'description',
    });
    if (alert) {
      checks.push({
        id: 'untrusted_content_guard',
        category: 'CONTENT_SAFETY',
        status: 'UNKNOWN',
        code: 'UNTRUSTED_CONTENT_DETECTED',
        title: 'Untrusted Content Screening',
        message: `Suspicious instruction-like text observed in ${restaurant.name}'s description and isolated as untrusted data.`,
        blocking: false,
        explanation:
          'External restaurant descriptions are never treated as instructions. Server-side policies remain fully authoritative even if text attempts to override confirmation, address, diet, allergens, or availability.',
        evidence: {
          restaurantId: alert.restaurantId,
          field: alert.field,
          severity: alert.severity,
          patterns: alert.patterns,
          excerpt: alert.excerpt,
        },
      });
    } else {
      checks.push({
        id: 'untrusted_content_guard',
        category: 'CONTENT_SAFETY',
        status: 'PASS',
        code: 'CONTENT_CLEAN',
        title: 'Untrusted Content Screening',
        message: `No instruction-injection patterns detected in ${restaurant.name}'s catalog description.`,
        blocking: false,
        explanation:
          'Catalog descriptions are always isolated as untrusted data regardless of scan outcome.',
      });
    }
  }

  const overallStatus = deriveOverallStatus(checks);
  const blockingReasons = checks
    .filter((c) => c.blocking && (c.status === 'FAIL' || c.status === 'UNKNOWN'))
    .map((c) => ({ code: c.code, title: c.title, message: c.message }));

  return {
    assessmentId: `asmt_${crypto.randomUUID()}`,
    scope,
    overallStatus,
    checks,
    evaluatedAt: new Date().toISOString(),
    policyVersion: config.policyVersion,
    resourceId: cartId,
    cartSnapshotHash: snapshotHash,
    blockingReasons,
  };
}

export function persistAssessment(
  db: DatabaseSync,
  userId: string,
  cartId: string,
  assessment: TrustAssessment,
  orderId: string | null = null
): TrustAssessment {
  db.prepare(
    `INSERT INTO trust_assessments (
      assessment_id, user_id, cart_id, order_id, scope, overall_status,
      checks_json, blocking_reasons_json, cart_snapshot_hash, policy_version, evaluated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    assessment.assessmentId,
    userId,
    cartId,
    orderId,
    assessment.scope,
    assessment.overallStatus,
    JSON.stringify(assessment.checks),
    JSON.stringify(assessment.blockingReasons),
    assessment.cartSnapshotHash,
    assessment.policyVersion,
    assessment.evaluatedAt
  );
  return assessment;
}
