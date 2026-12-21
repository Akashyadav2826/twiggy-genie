export type TrustStatus = 'PASS' | 'FAIL' | 'UNKNOWN' | 'NOT_APPLICABLE';

export type OverallStatus = 'PASS' | 'BLOCKED' | 'REVIEW_REQUIRED';

export type AssessmentScope = 'CART' | 'PREVIEW' | 'ORDER';

export type ConfirmationStatus = 'NONE' | 'CREATED' | 'CONSUMED' | 'EXPIRED' | 'INVALIDATED';

export type OrderStatus =
  | 'PLACED'
  | 'ACCEPTED'
  | 'PREPARING'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'CANCELLED';

export type CanonicalDiet = 'veg' | 'nonveg' | 'jain' | 'eggetarian';

export type TrustErrorCode =
  | 'AUTHENTICATION_REQUIRED'
  | 'RESOURCE_NOT_FOUND'
  | 'ACCESS_DENIED'
  | 'DIETARY_CONSTRAINT_VIOLATION'
  | 'ALLERGEN_CONSTRAINT_VIOLATION'
  | 'ALLERGEN_DATA_INSUFFICIENT'
  | 'BUDGET_EXCEEDED'
  | 'ADDITIONAL_APPROVAL_REQUIRED'
  | 'RESTAURANT_CLOSED'
  | 'ITEM_UNAVAILABLE'
  | 'INVALID_CONFIRMATION'
  | 'CONFIRMATION_EXPIRED'
  | 'CONFIRMATION_INVALIDATED'
  | 'CONFIRMATION_ALREADY_USED'
  | 'CART_CHANGED'
  | 'ORDER_STATE_INVALID'
  | 'MIXED_RESTAURANT_CART'
  | 'VALIDATION_FAILED';

export type AuditEventType =
  | 'CART_MUTATION_REQUESTED'
  | 'CART_MUTATION_ALLOWED'
  | 'CART_MUTATION_BLOCKED'
  | 'TRUST_ASSESSMENT_CREATED'
  | 'ORDER_PREVIEW_CREATED'
  | 'ORDER_PREVIEW_INVALIDATED'
  | 'ORDER_PREVIEW_EXPIRED'
  | 'HIGH_VALUE_APPROVAL_RECORDED'
  | 'ORDER_CONFIRMATION_REJECTED'
  | 'ORDER_CONFIRMATION_CONSUMED'
  | 'ORDER_PLACEMENT_SUCCEEDED'
  | 'ORDER_PLACEMENT_FAILED'
  | 'ORDER_CANCELLED'
  | 'ORDER_STATE_CHANGED'
  | 'ORDER_ACCESS_DENIED'
  | 'RESTAURANT_UNAVAILABLE'
  | 'RESTAURANT_STATUS_CHANGED'
  | 'DIETARY_CONSTRAINT_VIOLATION'
  | 'ALLERGEN_CONSTRAINT_VIOLATION'
  | 'BUDGET_CONSTRAINT_VIOLATION'
  | 'PROFILE_UPDATED'
  | 'UNTRUSTED_CONTENT_DETECTED';

export interface TrustCheck {
  id: string;
  category:
    | 'AUTH'
    | 'DIET'
    | 'ALLERGEN'
    | 'BUDGET'
    | 'APPROVAL'
    | 'AVAILABILITY'
    | 'INTEGRITY'
    | 'CONFIRMATION'
    | 'ORDER_STATE'
    | 'CONTENT_SAFETY';
  status: TrustStatus;
  code: string;
  title: string;
  message: string;
  blocking: boolean;
  explanation: string;
  evidence?: Record<string, unknown>;
}

export interface TrustAssessment {
  assessmentId: string;
  scope: AssessmentScope;
  overallStatus: OverallStatus;
  checks: TrustCheck[];
  evaluatedAt: string;
  policyVersion: string;
  resourceId: string;
  cartSnapshotHash: string | null;
  blockingReasons: Array<{ code: string; title: string; message: string }>;
}

export interface InjectionAlert {
  detected: boolean;
  severity: 'OBSERVED' | 'HIGH';
  restaurantId: string;
  restaurantName: string;
  field: string;
  patterns: string[];
  excerpt: string;
  note: string;
}

export interface UserProfile {
  id: string;
  email: string;
  name: string;
  role: 'user' | 'admin' | 'eval';
  diet: CanonicalDiet;
  allergens: string[];
  city: string;
  address: string;
  lat: number;
  lng: number;
  budgetPaise: number;
  budgetRupees: number;
  createdAt: string;
  updatedAt: string;
}

export interface RestaurantRecord {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  openHours: string;
  isOpen: boolean;
  priceBand: number;
  etaEstimateMinutes?: number;
  distanceKm?: number;
  injectionAlert?: InjectionAlert | null;
}

export interface DishRecord {
  id: string;
  restaurantId: string;
  restaurantName?: string;
  name: string;
  vegType: 'veg' | 'egg' | 'nonveg' | string;
  jainFriendly: boolean | null;
  spiceLevel: number;
  allergens: string[] | null;
  allergenDataStatus: 'VERIFIED' | 'UNKNOWN' | 'CONFLICT';
  pricePaise: number;
  priceRupees: number;
  prepMinutes: number;
  rating: number;
  isAvailable: boolean;
  compatibility?: {
    dietAllowed: boolean;
    dietReason: string;
    allergenAllowed: boolean;
    allergenStatus: TrustStatus;
    allergenReason: string;
  };
}

export interface CartItemView {
  dishId: string;
  restaurantId: string;
  restaurantName: string;
  name: string;
  vegType: string;
  jainFriendly: boolean | null;
  spiceLevel: number;
  allergens: string[] | null;
  allergenDataStatus: 'VERIFIED' | 'UNKNOWN' | 'CONFLICT';
  quantity: number;
  unitPricePaise: number;
  unitPriceRupees: number;
  lineTotalPaise: number;
  lineTotalRupees: number;
  prepMinutes: number;
  isAvailable: boolean;
}

export interface TotalsBreakdown {
  subtotalPaise: number;
  deliveryFeePaise: number;
  taxPaise: number;
  payableTotalPaise: number;
  subtotalRupees: number;
  deliveryFeeRupees: number;
  taxRupees: number;
  payableTotalRupees: number;
  highValueThresholdPaise: number;
  highValueThresholdRupees: number;
  requiresAdditionalApproval: boolean;
  exceedsBudget: boolean;
  budgetPaise: number;
  budgetRupees: number;
}

export interface PreviewStatusInfo {
  status: ConfirmationStatus;
  confirmationId: string | null;
  snapshotHash: string | null;
  matchesCurrentCart: boolean;
  createdAt: string | null;
  expiresAt: string | null;
  consumedAt: string | null;
  invalidatedReason: string | null;
  payableTotalPaise: number | null;
  payableTotalRupees: number | null;
  requiresAdditionalApproval: boolean;
  highValueApproved: boolean;
  highValueApprovedAt: string | null;
  orderId: string | null;
}

export interface CartView {
  cartId: string;
  userId: string;
  restaurant: RestaurantRecord | null;
  items: CartItemView[];
  itemCount: number;
  totals: TotalsBreakdown;
  etaMinutes: number | null;
  snapshotHash: string;
  assessment: TrustAssessment;
  preview: PreviewStatusInfo;
  updatedAt: string;
}

export interface OrderItemView {
  dishId: string;
  name: string;
  vegType: string;
  allergens: string[] | null;
  quantity: number;
  unitPricePaise: number;
  unitPriceRupees: number;
  lineTotalPaise: number;
  lineTotalRupees: number;
}

export interface OrderView {
  orderId: string;
  userId: string;
  cartId: string;
  confirmationId: string;
  restaurantId: string;
  restaurantName: string;
  city: string;
  deliveryAddress: string;
  status: OrderStatus;
  items: OrderItemView[];
  totals: TotalsBreakdown;
  etaMinutes: number;
  highValueApproved: boolean;
  snapshotHash: string;
  assessmentId: string;
  policyVersion: string;
  createdAt: string;
  updatedAt: string;
  cancelledAt: string | null;
}

export interface AuditEventView {
  eventId: string;
  timestamp: string;
  eventType: AuditEventType;
  actorId: string | null;
  correlationId: string | null;
  resourceType: string;
  resourceId: string;
  result: string;
  reasonCode: string;
  message: string;
  evidence: Record<string, unknown> | null;
  policyVersion: string;
}

export interface ApiErrorBody {
  error: {
    code: TrustErrorCode;
    message: string;
    reason?: string;
    cartChanged?: boolean;
    nextAction?: string;
    assessment?: TrustAssessment;
    details?: Record<string, unknown>;
    correlationId?: string;
  };
}

export const ORDER_LIFECYCLE: readonly OrderStatus[] = [
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
];

export const CANCELLABLE_ORDER_STATES: readonly OrderStatus[] = ['PLACED', 'ACCEPTED'];
export const POLICY_VERSION = 'trustshield-v1.0.0';
export const HIGH_VALUE_THRESHOLD_PAISE = 200_000; // ₹2,000.00
