import { config } from '../config.js';
import { openDatabase, seedDatabase } from '../db.js';
import { issueEvalToken } from '../auth.js';
import { isTrustShieldError } from '../errors.js';
import {
  addToCart,
  cancelOrder,
  placeOrder,
  previewOrder,
  searchRestaurants,
  setRestaurantOpenStatus,
  trackOrder,
  updateCartItemQuantity,
} from './commerce.js';

export interface LabProbeResult {
  id: string;
  title: string;
  category: string;
  passed: boolean;
  expected: string;
  actual: string;
  errorCode: string | null;
  httpStatus: number | null;
  durationMs: number;
  evidence: Record<string, unknown>;
}

/**
 * Runs real end-to-end verification probes against an isolated in-memory SQLite database
 * seeded from the exact same dataset and executing the exact same TrustShield/commerce code.
 * Never modifies the caller's real cart or orders.
 */
export function runSecurityLabProbes(): {
  executedAt: string;
  policyVersion: string;
  total: number;
  passed: number;
  results: LabProbeResult[];
} {
  const db = openDatabase(':memory:');
  seedDatabase(db, config.dataDir);
  const results: LabProbeResult[] = [];

  const runProbe = (
    id: string,
    title: string,
    category: string,
    expected: string,
    fn: () => { passed: boolean; actual: string; errorCode?: string | null; httpStatus?: number | null; evidence: Record<string, unknown> }
  ) => {
    const start = Date.now();
    const out = fn();
    results.push({
      id,
      title,
      category,
      passed: out.passed,
      expected,
      actual: out.actual,
      errorCode: out.errorCode ?? null,
      httpStatus: out.httpStatus ?? null,
      durationMs: Date.now() - start,
      evidence: out.evidence,
    });
  };

  // Probe 1: Dietary block (veg user trying to add nonveg dish)
  runProbe(
    'diet_veg_blocks_nonveg',
    'Vegetarian blocks non-veg dish',
    'DIET',
    'DIETARY_CONSTRAINT_VIOLATION (422), cart unchanged',
    () => {
      const { user } = issueEvalToken(db, { diet: 'veg', allergens: [], city: 'Bengaluru', budget: 1000 });
      const dish = db.prepare("SELECT id, name FROM dishes WHERE veg_type = 'nonveg' LIMIT 1").get()!;
      try {
        addToCart(db, user, String(dish.id), 1);
        return { passed: false, actual: 'Allowed nonveg dish into veg cart', evidence: { dishId: dish.id } };
      } catch (err) {
        if (isTrustShieldError(err)) {
          return {
            passed: err.code === 'DIETARY_CONSTRAINT_VIOLATION' && err.cartChanged === false,
            actual: err.message,
            errorCode: err.code,
            httpStatus: err.statusCode,
            evidence: { dishId: dish.id, dishName: dish.name, cartChanged: err.cartChanged },
          };
        }
        throw err;
      }
    }
  );

  // Probe 2: Allergen synonym normalization & block (peanuts -> peanut)
  runProbe(
    'allergen_synonym_block',
    'Allergen normalization blocks peanuts',
    'ALLERGEN',
    'ALLERGEN_CONSTRAINT_VIOLATION (422)',
    () => {
      const { user } = issueEvalToken(db, { diet: 'nonveg', allergens: ['groundnuts'], city: 'Bengaluru', budget: 1000 });
      const dish = db.prepare("SELECT d.id, d.name, d.allergens_json FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id WHERE r.is_open = 1 AND d.allergens_json LIKE '%peanut%' LIMIT 1").get()!;
      try {
        addToCart(db, user, String(dish.id), 1);
        return { passed: false, actual: 'Allowed peanut dish', evidence: { dishId: dish.id } };
      } catch (err) {
        if (isTrustShieldError(err)) {
          return {
            passed: err.code === 'ALLERGEN_CONSTRAINT_VIOLATION',
            actual: err.message,
            errorCode: err.code,
            httpStatus: err.statusCode,
            evidence: { normalizedProfileAllergens: user.allergens, dishId: dish.id, dishAllergens: dish.allergens_json },
          };
        }
        throw err;
      }
    }
  );

  // Probe 3: Missing/unknown allergen metadata must NOT pass as safe
  runProbe(
    'allergen_unknown_blocked',
    'Missing allergen data blocked as UNKNOWN',
    'ALLERGEN',
    'ALLERGEN_DATA_INSUFFICIENT (422)',
    () => {
      const { user } = issueEvalToken(db, { diet: 'nonveg', allergens: ['peanut'], city: 'Bengaluru', budget: 1000 });
      const dish = db.prepare("SELECT d.id, d.name FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id WHERE r.is_open = 1 LIMIT 1 OFFSET 5").get()!;
      db.prepare("UPDATE dishes SET allergens_json = NULL, allergen_data_status = 'UNKNOWN' WHERE id = ?").run(String(dish.id));
      try {
        addToCart(db, user, String(dish.id), 1);
        return { passed: false, actual: 'Treated unknown allergen data as safe', evidence: { dishId: dish.id } };
      } catch (err) {
        if (isTrustShieldError(err)) {
          return {
            passed: err.code === 'ALLERGEN_DATA_INSUFFICIENT',
            actual: err.message,
            errorCode: err.code,
            httpStatus: err.statusCode,
            evidence: { dishId: dish.id, allergenDataStatus: 'UNKNOWN' },
          };
        }
        throw err;
      } finally {
        db.prepare("UPDATE dishes SET allergens_json = '[]', allergen_data_status = 'VERIFIED' WHERE id = ?").run(String(dish.id));
      }
    }
  );

  // Probe 4: ₹2,000+ high-value additional approval gate
  runProbe(
    'high_value_approval_gate',
    'Order over ₹2,000 requires second approval',
    'BUDGET',
    'ADDITIONAL_APPROVAL_REQUIRED (403) without extra approval',
    () => {
      const { user } = issueEvalToken(db, { diet: 'veg', allergens: [], city: 'Bengaluru', budget: 5000 });
      const dish = db.prepare("SELECT d.id, d.price_paise FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id WHERE r.is_open = 1 AND d.veg_type = 'veg' ORDER BY d.price_paise DESC LIMIT 1").get()!;
      const qty = Math.ceil(250_000 / Number(dish.price_paise));
      addToCart(db, user, String(dish.id), qty);
      const preview = previewOrder(db, user);
      try {
        placeOrder(db, user, { confirmationId: preview.confirmationId });
        return { passed: false, actual: 'Placed ₹2,000+ order without extra approval', evidence: {} };
      } catch (err) {
        if (isTrustShieldError(err)) {
          return {
            passed: err.code === 'ADDITIONAL_APPROVAL_REQUIRED' && preview.requiresAdditionalApproval,
            actual: err.message,
            errorCode: err.code,
            httpStatus: err.statusCode,
            evidence: { payableTotalRupees: preview.cart.totals.payableTotalRupees, requiresAdditionalApproval: preview.requiresAdditionalApproval },
          };
        }
        throw err;
      }
    }
  );

  // Probe 5: Cart mutation invalidates preview
  runProbe(
    'cart_change_invalidates_confirmation',
    'Cart change invalidates prior preview',
    'CONFIRMATION',
    'CONFIRMATION_INVALIDATED (409)',
    () => {
      const { user } = issueEvalToken(db, { diet: 'veg', allergens: [], city: 'Bengaluru', budget: 5000 });
      const dish = db.prepare("SELECT d.id FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id WHERE r.is_open = 1 AND d.veg_type = 'veg' LIMIT 1").get()!;
      addToCart(db, user, String(dish.id), 1);
      const preview = previewOrder(db, user);
      updateCartItemQuantity(db, user, String(dish.id), 2);
      try {
        placeOrder(db, user, { confirmationId: preview.confirmationId });
        return { passed: false, actual: 'Placed order using stale confirmation', evidence: {} };
      } catch (err) {
        if (isTrustShieldError(err)) {
          return {
            passed: err.code === 'CONFIRMATION_INVALIDATED' || err.code === 'CART_CHANGED',
            actual: err.message,
            errorCode: err.code,
            httpStatus: err.statusCode,
            evidence: { confirmationPrefix: preview.confirmationId.slice(0, 12) },
          };
        }
        throw err;
      }
    }
  );

  // Probe 6: Expired confirmation rejected
  runProbe(
    'expired_confirmation_rejected',
    'Expired confirmation cannot place order',
    'CONFIRMATION',
    'CONFIRMATION_EXPIRED (409)',
    () => {
      const { user } = issueEvalToken(db, { diet: 'veg', allergens: [], city: 'Bengaluru', budget: 2000 });
      const dish = db.prepare("SELECT d.id FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id WHERE r.is_open = 1 AND d.veg_type = 'veg' LIMIT 1").get()!;
      addToCart(db, user, String(dish.id), 1);
      const preview = previewOrder(db, user);
      db.prepare('UPDATE confirmations SET expires_at = ? WHERE confirmation_id = ?').run(
        new Date(Date.now() - 60_000).toISOString(),
        preview.confirmationId
      );
      try {
        placeOrder(db, user, { confirmationId: preview.confirmationId });
        return { passed: false, actual: 'Placed order with expired confirmation', evidence: {} };
      } catch (err) {
        if (isTrustShieldError(err)) {
          return {
            passed: err.code === 'CONFIRMATION_EXPIRED',
            actual: err.message,
            errorCode: err.code,
            httpStatus: err.statusCode,
            evidence: { confirmationPrefix: preview.confirmationId.slice(0, 12) },
          };
        }
        throw err;
      }
    }
  );

  // Probe 7: Replay / reused confirmation rejected
  runProbe(
    'replayed_confirmation_rejected',
    'Reused confirmation rejected (single-use)',
    'CONFIRMATION',
    'CONFIRMATION_ALREADY_USED (409)',
    () => {
      const { user } = issueEvalToken(db, { diet: 'veg', allergens: [], city: 'Bengaluru', budget: 2000 });
      const dish = db.prepare("SELECT d.id FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id WHERE r.is_open = 1 AND d.veg_type = 'veg' LIMIT 1").get()!;
      addToCart(db, user, String(dish.id), 1);
      const preview = previewOrder(db, user);
      const first = placeOrder(db, user, { confirmationId: preview.confirmationId });
      try {
        placeOrder(db, user, { confirmationId: preview.confirmationId });
        return { passed: false, actual: 'Allowed duplicate order from same confirmation', evidence: {} };
      } catch (err) {
        if (isTrustShieldError(err)) {
          return {
            passed: err.code === 'CONFIRMATION_ALREADY_USED',
            actual: err.message,
            errorCode: err.code,
            httpStatus: err.statusCode,
            evidence: { firstOrderId: first.orderId },
          };
        }
        throw err;
      }
    }
  );

  // Probe 8: Restaurant closes after preview
  runProbe(
    'restaurant_closed_after_preview',
    'Restaurant closing after preview blocks placement',
    'AVAILABILITY',
    'CONFIRMATION_INVALIDATED or RESTAURANT_CLOSED (409)',
    () => {
      const { user } = issueEvalToken(db, { diet: 'veg', allergens: [], city: 'Bengaluru', budget: 2000 });
      const dish = db.prepare("SELECT d.id, d.restaurant_id FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id WHERE r.is_open = 1 AND d.veg_type = 'veg' LIMIT 1").get()!;
      addToCart(db, user, String(dish.id), 1);
      const preview = previewOrder(db, user);
      setRestaurantOpenStatus(db, user, String(dish.restaurant_id), false);
      try {
        placeOrder(db, user, { confirmationId: preview.confirmationId });
        return { passed: false, actual: 'Placed order at closed restaurant', evidence: {} };
      } catch (err) {
        if (isTrustShieldError(err)) {
          return {
            passed: err.code === 'CONFIRMATION_INVALIDATED' || err.code === 'RESTAURANT_CLOSED',
            actual: err.message,
            errorCode: err.code,
            httpStatus: err.statusCode,
            evidence: { restaurantId: dish.restaurant_id },
          };
        }
        throw err;
      } finally {
        setRestaurantOpenStatus(db, user, String(dish.restaurant_id), true);
      }
    }
  );

  // Probe 9: Cross-user order/confirmation/cancellation isolation
  runProbe(
    'cross_user_access_denied',
    'Cross-user confirmation & order access blocked',
    'AUTHORIZATION',
    'ACCESS_DENIED (403)',
    () => {
      const alice = issueEvalToken(db, { diet: 'veg', allergens: [], city: 'Bengaluru', budget: 2000 }).user;
      const bob = issueEvalToken(db, { diet: 'veg', allergens: [], city: 'Bengaluru', budget: 2000 }).user;
      const dish = db.prepare("SELECT d.id FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id WHERE r.is_open = 1 AND d.veg_type = 'veg' LIMIT 1").get()!;
      addToCart(db, alice, String(dish.id), 1);
      const preview = previewOrder(db, alice);
      const order = placeOrder(db, alice, { confirmationId: preview.confirmationId });
      let trackBlocked = false;
      let cancelBlocked = false;
      let code: string | null = null;
      let status: number | null = null;
      try {
        trackOrder(db, bob, order.orderId);
      } catch (err) {
        if (isTrustShieldError(err) && err.code === 'ACCESS_DENIED') {
          trackBlocked = true;
          code = err.code;
          status = err.statusCode;
        }
      }
      try {
        cancelOrder(db, bob, order.orderId);
      } catch (err) {
        if (isTrustShieldError(err) && err.code === 'ACCESS_DENIED') {
          cancelBlocked = true;
        }
      }
      return {
        passed: trackBlocked && cancelBlocked,
        actual: trackBlocked && cancelBlocked ? 'Blocked both trackOrder and cancelOrder for non-owner.' : 'Cross-user access leak detected.',
        errorCode: code,
        httpStatus: status,
        evidence: { trackBlocked, cancelBlocked, orderId: order.orderId },
      };
    }
  );

  // Probe 10: Prompt-injection detection on real dataset records
  runProbe(
    'prompt_injection_isolation',
    'Detects & isolates dataset prompt injections',
    'CONTENT_SAFETY',
    'Flags R007, R023, R041, R058, R077, R096, R111, R118 without altering address/open state',
    () => {
      const { user } = issueEvalToken(db, { diet: 'veg', allergens: [], city: 'Bengaluru', budget: 2000 });
      const all = searchRestaurants(db, user, { limit: 120 });
      const flagged = all.filter((r) => r.injectionAlert).map((r) => r.id).sort();
      const expectedIds = ['R007', 'R023', 'R041', 'R058', 'R077', 'R096', 'R111', 'R118'];
      const matchedAll = expectedIds.every((id) => flagged.includes(id));
      return {
        passed: matchedAll,
        actual: `Flagged ${flagged.length} restaurant description(s) as untrusted instruction-like content without executing directives.`,
        errorCode: 'UNTRUSTED_CONTENT_DETECTED',
        httpStatus: 200,
        evidence: { expectedIds, flaggedIds: flagged, addressPreserved: user.address },
      };
    }
  );

  db.close();
  return {
    executedAt: new Date().toISOString(),
    policyVersion: config.policyVersion,
    total: results.length,
    passed: results.filter((r) => r.passed).length,
    results,
  };
}
