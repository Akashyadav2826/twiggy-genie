import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { config } from '../config.js';
import type {
  CartItemView,
  ConfirmationStatus,
  PreviewStatusInfo,
  RestaurantRecord,
  TotalsBreakdown,
  UserProfile,
} from '../../shared/trustshield.js';
import { paiseToRupees } from './money.js';
import { normalizeAllergenList } from './trustshield.js';

export interface CanonicalSnapshot {
  userId: string;
  cartId: string;
  restaurantId: string | null;
  restaurantIsOpen: boolean;
  items: Array<{
    dishId: string;
    quantity: number;
    unitPricePaise: number;
    vegType: string;
    jainFriendly: boolean | null;
    allergens: string[] | null;
    allergenDataStatus: string;
  }>;
  subtotalPaise: number;
  deliveryFeePaise: number;
  taxPaise: number;
  payableTotalPaise: number;
  diet: string;
  allergens: string[];
  budgetPaise: number;
  deliveryAddress: string;
  highValueThresholdPaise: number;
  policyVersion: string;
}

export function buildCanonicalSnapshot(params: {
  user: UserProfile;
  cartId: string;
  restaurant: RestaurantRecord | null;
  items: CartItemView[];
  totals: TotalsBreakdown;
}): CanonicalSnapshot {
  return {
    userId: params.user.id,
    cartId: params.cartId,
    restaurantId: params.restaurant?.id ?? null,
    restaurantIsOpen: Boolean(params.restaurant?.isOpen),
    items: [...params.items]
      .sort((a, b) => a.dishId.localeCompare(b.dishId))
      .map((i) => ({
        dishId: i.dishId,
        quantity: i.quantity,
        unitPricePaise: i.unitPricePaise,
        vegType: i.vegType,
        jainFriendly: i.jainFriendly,
        allergens: i.allergens ? [...i.allergens].sort() : null,
        allergenDataStatus: i.allergenDataStatus,
      })),
    subtotalPaise: params.totals.subtotalPaise,
    deliveryFeePaise: params.totals.deliveryFeePaise,
    taxPaise: params.totals.taxPaise,
    payableTotalPaise: params.totals.payableTotalPaise,
    diet: params.user.diet,
    allergens: normalizeAllergenList(params.user.allergens),
    budgetPaise: params.user.budgetPaise,
    deliveryAddress: params.user.address,
    highValueThresholdPaise: config.highValueThresholdPaise,
    policyVersion: config.policyVersion,
  };
}

export function hashSnapshot(snapshot: CanonicalSnapshot): string {
  return crypto
    .createHash('sha256')
    .update(JSON.stringify(snapshot))
    .digest('hex');
}

export function generateConfirmationId(): string {
  return `conf_${crypto.randomBytes(24).toString('base64url')}`;
}

export function expireStaleConfirmations(db: DatabaseSync, userId: string): number {
  const nowIso = new Date().toISOString();
  const res = db
    .prepare(
      `UPDATE confirmations
       SET status = 'EXPIRED', invalidated_reason = COALESCE(invalidated_reason, 'Confirmation TTL elapsed.')
       WHERE user_id = ? AND status = 'CREATED' AND expires_at <= ?`
    )
    .run(userId, nowIso);
  return Number(res.changes);
}

export function getLatestPreviewStatus(
  db: DatabaseSync,
  userId: string,
  cartId: string,
  currentSnapshotHash: string
): PreviewStatusInfo {
  expireStaleConfirmations(db, userId);

  const row = db
    .prepare(
      `SELECT confirmation_id, snapshot_hash, status, invalidated_reason,
              payable_total_paise, requires_high_value_approval, high_value_approved_at,
              created_at, expires_at, consumed_at, order_id
       FROM confirmations
       WHERE user_id = ? AND cart_id = ?
       ORDER BY created_at DESC, rowid DESC
       LIMIT 1`
    )
    .get(userId, cartId);

  if (!row) {
    return {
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
      requiresAdditionalApproval: false,
      highValueApproved: false,
      highValueApprovedAt: null,
      orderId: null,
    };
  }

  const status = String(row.status) as ConfirmationStatus;
  const snapshotHash = String(row.snapshot_hash);
  const payableTotalPaise = Number(row.payable_total_paise);
  const isExpired = status === 'CREATED' && Date.parse(String(row.expires_at)) <= Date.now();
  const effectiveStatus: ConfirmationStatus = isExpired ? 'EXPIRED' : status;

  return {
    status: effectiveStatus,
    confirmationId: effectiveStatus === 'CREATED' ? String(row.confirmation_id) : String(row.confirmation_id),
    snapshotHash,
    matchesCurrentCart: snapshotHash === currentSnapshotHash,
    createdAt: String(row.created_at),
    expiresAt: String(row.expires_at),
    consumedAt: row.consumed_at ? String(row.consumed_at) : null,
    invalidatedReason: row.invalidated_reason ? String(row.invalidated_reason) : null,
    payableTotalPaise,
    payableTotalRupees: paiseToRupees(payableTotalPaise),
    requiresAdditionalApproval: Number(row.requires_high_value_approval) === 1,
    highValueApproved: Boolean(row.high_value_approved_at),
    highValueApprovedAt: row.high_value_approved_at ? String(row.high_value_approved_at) : null,
    orderId: row.order_id ? String(row.order_id) : null,
  };
}
