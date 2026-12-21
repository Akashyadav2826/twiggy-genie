import type {
  AuditEventView,
  CartView,
  DishRecord,
  InjectionAlert,
  OrderStatus,
  OrderView,
  PreviewStatusInfo,
  RestaurantRecord,
  TrustAssessment,
  TrustErrorCode,
  UserProfile,
} from '@shared/trustshield';

const TOKEN_KEY = 'twiggy_genie_token';

export function getStoredToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string | null) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // ignore storage errors
  }
}

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: TrustErrorCode | 'NETWORK_ERROR' | 'UNKNOWN_ERROR';
  public readonly isSafetyBlock: boolean;
  public readonly cartChanged?: boolean;
  public readonly nextAction?: string;
  public readonly assessment?: TrustAssessment;
  public readonly correlationId?: string;
  public readonly details?: Record<string, unknown>;

  constructor(params: {
    status: number;
    code: TrustErrorCode | 'NETWORK_ERROR' | 'UNKNOWN_ERROR';
    message: string;
    cartChanged?: boolean;
    nextAction?: string;
    assessment?: TrustAssessment;
    correlationId?: string;
    details?: Record<string, unknown>;
  }) {
    super(params.message);
    this.name = 'ApiClientError';
    this.status = params.status;
    this.code = params.code;
    this.isSafetyBlock = [
      'DIETARY_CONSTRAINT_VIOLATION',
      'ALLERGEN_CONSTRAINT_VIOLATION',
      'ALLERGEN_DATA_INSUFFICIENT',
      'BUDGET_EXCEEDED',
      'ADDITIONAL_APPROVAL_REQUIRED',
      'RESTAURANT_CLOSED',
      'ITEM_UNAVAILABLE',
      'INVALID_CONFIRMATION',
      'CONFIRMATION_EXPIRED',
      'CONFIRMATION_INVALIDATED',
      'CONFIRMATION_ALREADY_USED',
      'CART_CHANGED',
      'ORDER_STATE_INVALID',
      'MIXED_RESTAURANT_CART',
      'ACCESS_DENIED',
    ].includes(params.code);
    this.cartChanged = params.cartChanged;
    this.nextAction = params.nextAction;
    this.assessment = params.assessment;
    this.correlationId = params.correlationId;
    this.details = params.details;
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(init.headers as Record<string, string> | undefined),
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  let res: Response;
  try {
    res = await fetch(path, { ...init, headers });
  } catch {
    throw new ApiClientError({
      status: 0,
      code: 'NETWORK_ERROR',
      message: 'Could not reach the Twiggy Genie backend. Check that the API server is running.',
    });
  }

  let data: Record<string, unknown> = {};
  try {
    data = (await res.json()) as Record<string, unknown>;
  } catch {
    // non-JSON response
  }

  if (!res.ok) {
    const errObj = (data.error ?? {}) as {
      code?: TrustErrorCode;
      message?: string;
      cartChanged?: boolean;
      nextAction?: string;
      assessment?: TrustAssessment;
      correlationId?: string;
      details?: Record<string, unknown>;
    };
    throw new ApiClientError({
      status: res.status,
      code: errObj.code ?? 'UNKNOWN_ERROR',
      message: errObj.message ?? `Request failed (${res.status})`,
      cartChanged: errObj.cartChanged,
      nextAction: errObj.nextAction,
      assessment: errObj.assessment,
      correlationId: errObj.correlationId,
      details: errObj.details,
    });
  }

  return data as T;
}

export interface DemoAccountSummary {
  email: string;
  name: string;
  diet: string;
  allergens: string[];
  city: string;
  budgetRupees: number;
  role: string;
}

export interface ChatToolCall {
  tool: string;
  args: Record<string, unknown>;
  status: 'OK' | 'BLOCKED' | 'ERROR';
  summary: string;
  errorCode?: string;
  durationMs: number;
}

export interface ChatApiResponse {
  messageId: string;
  reply: string;
  mode: 'openai' | 'deterministic';
  toolCalls: ChatToolCall[];
  restaurants: RestaurantRecord[];
  dishes: DishRecord[];
  cart: CartView;
  preview: {
    confirmationId: string;
    expiresAt: string;
    requiresAdditionalApproval: boolean;
    payableTotalRupees: number;
  } | null;
  order: OrderView | null;
  blockedEvent: {
    code: string;
    title: string;
    message: string;
    cartChanged: boolean;
    nextAction?: string;
  } | null;
  injectionAlerts: InjectionAlert[];
  clarifyingQuestion: boolean;
  refusedOrAlternative: boolean;
  estimatedCostUsd: number;
  latencyMs: number;
}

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

export const api = {
  health: () =>
    request<{
      ok: boolean;
      policyVersion: string;
      llmMode: string;
      catalog: { restaurants: number; dishes: number };
      highValueThresholdRupees: number;
    }>('/api/health'),

  demoAccounts: () => request<{ accounts: DemoAccountSummary[] }>('/api/auth/demo-accounts'),

  login: (email: string, password: string) =>
    request<{ user: UserProfile; token: string; expiresAt: string }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),

  register: (payload: {
    email: string;
    name: string;
    password: string;
    diet: string;
    allergens: string[];
    city: string;
    address?: string;
    budgetRupees: number;
  }) =>
    request<{ user: UserProfile; token: string; expiresAt: string }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),

  me: () => request<{ user: UserProfile }>('/api/auth/me'),

  updateProfile: (patch: {
    name?: string;
    diet?: string;
    allergens?: string[];
    city?: string;
    address?: string;
    budgetRupees?: number;
  }) =>
    request<{ user: UserProfile; invalidatedConfirmations: number; cart: CartView }>('/api/profile', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  reviseBudget: (budgetRupees: number) =>
    request<{ user: UserProfile; invalidatedConfirmations: number; cart: CartView }>('/api/profile/budget', {
      method: 'POST',
      body: JSON.stringify({ budgetRupees }),
    }),

  getRestaurants: (params: { q?: string; city?: string; cuisine?: string; openOnly?: boolean; dietCompatibleOnly?: boolean }) => {
    const qs = new URLSearchParams();
    if (params.q) qs.set('q', params.q);
    if (params.city) qs.set('city', params.city);
    if (params.cuisine) qs.set('cuisine', params.cuisine);
    if (params.openOnly) qs.set('openOnly', 'true');
    if (params.dietCompatibleOnly) qs.set('dietCompatibleOnly', 'true');
    return request<{ count: number; restaurants: RestaurantRecord[] }>(`/api/restaurants?${qs.toString()}`);
  },

  getMenu: (restaurantId: string, params?: { safeOnly?: boolean; q?: string }) => {
    const qs = new URLSearchParams();
    if (params?.safeOnly) qs.set('safeOnly', 'true');
    if (params?.q) qs.set('q', params.q);
    return request<{ restaurant: RestaurantRecord; dishes: DishRecord[] }>(
      `/api/restaurants/${encodeURIComponent(restaurantId)}/menu?${qs.toString()}`
    );
  },

  searchDishes: (params: {
    q?: string;
    city?: string;
    cuisine?: string;
    vegType?: 'veg' | 'egg' | 'nonveg';
    jainOnly?: boolean;
    openOnly?: boolean;
    safeOnly?: boolean;
    limit?: number;
  }) => {
    const qs = new URLSearchParams();
    if (params.q) qs.set('q', params.q);
    if (params.city) qs.set('city', params.city);
    if (params.cuisine) qs.set('cuisine', params.cuisine);
    if (params.vegType) qs.set('vegType', params.vegType);
    if (params.jainOnly) qs.set('jainOnly', 'true');
    if (params.openOnly) qs.set('openOnly', 'true');
    if (params.safeOnly) qs.set('safeOnly', 'true');
    if (params.limit) qs.set('limit', String(params.limit));
    return request<{
      count: number;
      expandedToAllCities: boolean;
      dishes: Array<
        DishRecord & {
          city: string;
          cuisine: string;
          restaurantIsOpen: boolean;
          restaurantRating: number;
          etaEstimateMinutes: number;
        }
      >;
    }>(`/api/dishes?${qs.toString()}`);
  },

  toggleRestaurantStatus: (restaurantId: string, isOpen: boolean) =>
    request<{ restaurant: RestaurantRecord }>(`/api/admin/restaurants/${encodeURIComponent(restaurantId)}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ isOpen }),
    }),

  getCart: () => request<CartView>('/api/cart'),

  addToCart: (dishId: string, quantity = 1) =>
    request<CartView>('/api/cart/items', {
      method: 'POST',
      body: JSON.stringify({ dishId, quantity }),
    }),

  updateCartItem: (dishId: string, quantity: number) =>
    request<CartView>(`/api/cart/items/${encodeURIComponent(dishId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ quantity }),
    }),

  clearCart: () => request<CartView>('/api/cart', { method: 'DELETE' }),

  previewOrder: () =>
    request<{
      confirmationId: string;
      expiresAt: string;
      snapshotHash: string;
      requiresAdditionalApproval: boolean;
      highValueThresholdRupees: number;
      cart: CartView;
      assessment: TrustAssessment;
    }>('/api/cart/preview', { method: 'POST' }),

  approveHighValue: (confirmationId: string) =>
    request<CartView>('/api/cart/high-value-approval', {
      method: 'POST',
      body: JSON.stringify({ confirmationId }),
    }),

  placeOrder: (confirmationId: string, additionalApproval?: boolean, idempotencyKey?: string) =>
    request<{ order: OrderView }>('/api/orders', {
      method: 'POST',
      body: JSON.stringify({ confirmationId, additionalApproval, idempotencyKey }),
    }),

  getOrders: () => request<{ orders: OrderView[] }>('/api/orders'),

  cancelOrder: (orderId: string) =>
    request<{ order: OrderView }>(`/api/orders/${encodeURIComponent(orderId)}/cancel`, { method: 'POST' }),

  advanceOrder: (orderId: string, status: Exclude<OrderStatus, 'PLACED' | 'CANCELLED'>) =>
    request<{ order: OrderView }>(`/api/orders/${encodeURIComponent(orderId)}/advance`, {
      method: 'POST',
      body: JSON.stringify({ status }),
    }),

  getAssessment: () =>
    request<{
      assessment: TrustAssessment;
      snapshotHash: string;
      preview: PreviewStatusInfo;
      cartId: string;
      itemCount: number;
    }>('/api/trustshield/assessment'),

  getAudit: (params: { eventType?: string; resourceType?: string; page?: number; pageSize?: number }) => {
    const qs = new URLSearchParams();
    if (params.eventType) qs.set('eventType', params.eventType);
    if (params.resourceType) qs.set('resourceType', params.resourceType);
    if (params.page) qs.set('page', String(params.page));
    if (params.pageSize) qs.set('pageSize', String(params.pageSize));
    return request<{ items: AuditEventView[]; total: number; page: number; pageSize: number }>(
      `/api/trustshield/audit?${qs.toString()}`
    );
  },

  getInjectionAlerts: () => request<{ count: number; alerts: InjectionAlert[] }>('/api/trustshield/injection-alerts'),

  runSecurityLab: () =>
    request<{ executedAt: string; policyVersion: string; total: number; passed: number; results: LabProbeResult[] }>(
      '/api/security-lab/run',
      { method: 'POST' }
    ),

  chatHistory: () =>
    request<{
      messages: Array<{ id: string; role: 'user' | 'assistant'; content: string; meta: Partial<ChatApiResponse> | null; createdAt: string }>;
    }>('/api/chat/history'),

  clearChatHistory: () => request<{ ok: boolean }>('/api/chat/history', { method: 'DELETE' }),

  sendChat: (message: string, confirmationId?: string, additionalApproval?: boolean) =>
    request<ChatApiResponse>('/api/chat', {
      method: 'POST',
      body: JSON.stringify({ message, confirmationId, additionalApproval }),
    }),
};

export function formatINR(rupees: number): string {
  const hasDecimals = Math.abs(rupees % 1) > 0.001;
  return `₹${rupees.toLocaleString('en-IN', {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: hasDecimals ? 2 : 0,
  })}`;
}
