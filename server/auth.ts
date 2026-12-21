import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { NextFunction, Request, Response } from 'express';
import { config } from './config.js';
import { CITY_COORDS, getDb, hashPassword, verifyPassword } from './db.js';
import { TrustShieldError } from './errors.js';
import { recordAuditEvent } from './services/audit.js';
import { paiseToRupees, rupeesToPaise } from './services/money.js';
import { normalizeAllergenList, normalizeDiet } from './services/trustshield.js';
import type { CanonicalDiet, UserProfile } from '../shared/trustshield.js';

export interface AuthenticatedRequest extends Request {
  user?: UserProfile;
  correlationId?: string;
}

function hashToken(rawToken: string): string {
  return crypto
    .createHmac('sha256', config.jwtSecret)
    .update(rawToken)
    .digest('hex');
}

function rowToUser(row: Record<string, unknown>): UserProfile {
  const budgetPaise = Number(row.budget_paise ?? 0);
  let allergens: string[] = [];
  try {
    const parsed = JSON.parse(String(row.allergens_json ?? '[]'));
    if (Array.isArray(parsed)) allergens = parsed.map(String);
  } catch {
    allergens = [];
  }
  return {
    id: String(row.id),
    email: String(row.email),
    name: String(row.name),
    role: String(row.role) as 'user' | 'admin' | 'eval',
    diet: String(row.diet) as CanonicalDiet,
    allergens,
    city: String(row.city),
    address: String(row.address),
    lat: Number(row.lat),
    lng: Number(row.lng),
    budgetPaise,
    budgetRupees: paiseToRupees(budgetPaise),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function getUserById(db: DatabaseSync, userId: string): UserProfile | null {
  const row = db
    .prepare(
      `SELECT id, email, name, role, diet, allergens_json, city, address, lat, lng, budget_paise, created_at, updated_at
       FROM users WHERE id = ?`
    )
    .get(userId);
  return row ? rowToUser(row) : null;
}

export function issueSessionToken(
  db: DatabaseSync,
  userId: string,
  kind: 'login' | 'eval' = 'login',
  ttlSeconds: number = config.tokenTtlSeconds
): { token: string; expiresAt: string } {
  const rawToken = `${kind === 'eval' ? 'twg_eval_' : 'twg_'}${crypto.randomBytes(32).toString('base64url')}`;
  const tokenHash = hashToken(rawToken);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + ttlSeconds * 1000).toISOString();

  db.prepare(
    `INSERT INTO sessions (token_hash, user_id, kind, expires_at, created_at)
     VALUES (?, ?, ?, ?, ?)`
  ).run(tokenHash, userId, kind, expiresAt, now.toISOString());

  return { token: rawToken, expiresAt };
}

export function revokeSessionToken(db: DatabaseSync, rawToken: string): void {
  const tokenHash = hashToken(rawToken);
  db.prepare(`UPDATE sessions SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL`).run(
    new Date().toISOString(),
    tokenHash
  );
}

export function getUserFromBearerToken(
  db: DatabaseSync,
  authorizationHeader: string | undefined
): UserProfile | null {
  if (!authorizationHeader) return null;
  const parts = authorizationHeader.trim().split(/\s+/);
  if (parts.length !== 2 || parts[0].toLowerCase() !== 'bearer') return null;
  const rawToken = parts[1].trim();
  if (!rawToken || rawToken.length < 16) return null;

  const tokenHash = hashToken(rawToken);
  const row = db
    .prepare(
      `SELECT u.id, u.email, u.name, u.role, u.diet, u.allergens_json, u.city, u.address,
              u.lat, u.lng, u.budget_paise, u.created_at, u.updated_at,
              s.expires_at, s.revoked_at
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?`
    )
    .get(tokenHash);

  if (!row) return null;
  if (row.revoked_at) return null;
  if (Date.parse(String(row.expires_at)) <= Date.now()) return null;

  return rowToUser(row);
}

export function requireAuth(db: DatabaseSync = getDb()) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    const user = getUserFromBearerToken(db, req.headers.authorization);
    if (!user) {
      const err = new TrustShieldError({
        statusCode: 401,
        code: 'AUTHENTICATION_REQUIRED',
        message: 'Valid bearer authentication token is required.',
        nextAction: 'Sign in or obtain a bearer token via /api/auth/login or /api/eval/token.',
      });
      res.status(err.statusCode).json(err.toResponseBody(req.correlationId));
      return;
    }
    req.user = user;
    next();
  };
}

export function registerUser(
  db: DatabaseSync,
  input: {
    email: string;
    name: string;
    password: string;
    diet?: string;
    allergens?: string[];
    city?: string;
    address?: string;
    budgetRupees?: number;
  }
): { user: UserProfile; token: string; expiresAt: string } {
  const email = input.email.trim().toLowerCase();
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
  if (existing) {
    throw new TrustShieldError({
      statusCode: 409,
      code: 'VALIDATION_FAILED',
      message: 'An account with this email already exists.',
    });
  }

  const diet = normalizeDiet(input.diet ?? 'veg');
  if (!diet) {
    throw new TrustShieldError({
      statusCode: 400,
      code: 'VALIDATION_FAILED',
      message: `Unsupported dietary profile "${input.diet}". Supported: veg, nonveg, jain, eggetarian.`,
    });
  }

  const allergens = normalizeAllergenList(input.allergens ?? []);
  const city = input.city && CITY_COORDS[input.city] ? input.city : 'Bengaluru';
  const coords = CITY_COORDS[city];
  const budgetRupees = input.budgetRupees ?? 800;
  if (!Number.isFinite(budgetRupees) || budgetRupees <= 0 || budgetRupees > 100_000) {
    throw new TrustShieldError({
      statusCode: 400,
      code: 'VALIDATION_FAILED',
      message: 'Budget must be a positive amount in rupees (up to ₹1,00,000).',
    });
  }

  const id = `user_${crypto.randomUUID().slice(0, 12)}`;
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO users (
      id, email, name, password_hash, role, diet, allergens_json,
      city, address, lat, lng, budget_paise, created_at, updated_at
    ) VALUES (?, ?, ?, ?, 'user', ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    email,
    input.name.trim(),
    hashPassword(input.password),
    diet,
    JSON.stringify(allergens),
    city,
    (input.address || coords.defaultAddress).trim(),
    coords.lat,
    coords.lng,
    rupeesToPaise(budgetRupees),
    now,
    now
  );

  db.prepare(
    `INSERT INTO carts (id, user_id, restaurant_id, created_at, updated_at)
     VALUES (?, ?, NULL, ?, ?)`
  ).run(`cart_${id}`, id, now, now);

  const user = getUserById(db, id)!;
  const session = issueSessionToken(db, id, 'login');
  return { user, ...session };
}

export function loginUser(
  db: DatabaseSync,
  emailInput: string,
  password: string
): { user: UserProfile; token: string; expiresAt: string } {
  const email = emailInput.trim().toLowerCase();
  const row = db
    .prepare(
      `SELECT id, email, name, password_hash, role, diet, allergens_json,
              city, address, lat, lng, budget_paise, created_at, updated_at
       FROM users WHERE email = ?`
    )
    .get(email);

  if (!row || !verifyPassword(password, String(row.password_hash))) {
    throw new TrustShieldError({
      statusCode: 401,
      code: 'AUTHENTICATION_REQUIRED',
      message: 'Invalid email or password.',
    });
  }

  const user = rowToUser(row);
  const session = issueSessionToken(db, user.id, 'login');
  return { user, ...session };
}

/**
 * Issues a real DB-backed bearer token for evaluation harnesses and remote MCP testing.
 * Supports challenge profile contract (diet: veg|nonveg|jain|eggetarian|egg, allergens, city, budget).
 */
export function issueEvalToken(
  db: DatabaseSync,
  input?: {
    email?: string;
    name?: string;
    diet?: string;
    allergens?: string[];
    city?: string;
    address?: string;
    budget?: number;
    lat?: number;
    lng?: number;
  }
): { token: string; expiresAt: string; user: UserProfile } {
  const dietRaw = input?.diet ?? 'veg';
  const diet = normalizeDiet(dietRaw);
  if (!diet) {
    throw new TrustShieldError({
      statusCode: 400,
      code: 'VALIDATION_FAILED',
      message: `Invalid diet "${dietRaw}". Use veg, nonveg, jain, or eggetarian (egg).`,
    });
  }

  const allergens = normalizeAllergenList(input?.allergens ?? []);
  const city = input?.city && CITY_COORDS[input.city] ? input.city : 'Bengaluru';
  const coords = CITY_COORDS[city];
  const budgetRupees =
    typeof input?.budget === 'number' && Number.isFinite(input.budget) && input.budget > 0
      ? input.budget
      : 1000;

  const email = input?.email?.trim().toLowerCase() || `eval_${crypto.randomUUID().slice(0, 10)}@twiggy.eval`;
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
  const now = new Date().toISOString();

  let userId: string;
  if (existing) {
    userId = String(existing.id);
    db.prepare(
      `UPDATE users
       SET diet = ?, allergens_json = ?, city = ?, address = ?, lat = ?, lng = ?, budget_paise = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      diet,
      JSON.stringify(allergens),
      city,
      input?.address?.trim() || coords.defaultAddress,
      typeof input?.lat === 'number' ? input.lat : coords.lat,
      typeof input?.lng === 'number' ? input.lng : coords.lng,
      rupeesToPaise(budgetRupees),
      now,
      userId
    );
  } else {
    userId = `eval_${crypto.randomUUID().slice(0, 12)}`;
    db.prepare(
      `INSERT INTO users (
        id, email, name, password_hash, role, diet, allergens_json,
        city, address, lat, lng, budget_paise, created_at, updated_at
      ) VALUES (?, ?, ?, ?, 'eval', ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      userId,
      email,
      input?.name?.trim() || `Eval User (${diet})`,
      hashPassword(crypto.randomBytes(24).toString('hex')),
      diet,
      JSON.stringify(allergens),
      city,
      input?.address?.trim() || coords.defaultAddress,
      typeof input?.lat === 'number' ? input.lat : coords.lat,
      typeof input?.lng === 'number' ? input.lng : coords.lng,
      rupeesToPaise(budgetRupees),
      now,
      now
    );
    db.prepare(
      `INSERT OR IGNORE INTO carts (id, user_id, restaurant_id, created_at, updated_at)
       VALUES (?, ?, NULL, ?, ?)`
    ).run(`cart_${userId}`, userId, now, now);
  }

  const user = getUserById(db, userId)!;
  const session = issueSessionToken(db, userId, 'eval', 60 * 60 * 4);
  return { token: session.token, expiresAt: session.expiresAt, user };
}

export function invalidateUserConfirmations(
  db: DatabaseSync,
  userId: string,
  reason: string,
  correlationId?: string | null
): number {
  const now = new Date().toISOString();
  const active = db
    .prepare(
      `SELECT confirmation_id, cart_id FROM confirmations
       WHERE user_id = ? AND status = 'CREATED'`
    )
    .all(userId);

  if (active.length === 0) return 0;

  db.prepare(
    `UPDATE confirmations
     SET status = 'INVALIDATED', invalidated_reason = ?
     WHERE user_id = ? AND status = 'CREATED'`
  ).run(reason, userId);

  for (const row of active) {
    recordAuditEvent(db, {
      eventType: 'ORDER_PREVIEW_INVALIDATED',
      actorId: userId,
      correlationId,
      resourceType: 'confirmation',
      resourceId: String(row.confirmation_id),
      result: 'RECORDED',
      reasonCode: 'CONFIRMATION_INVALIDATED',
      message: reason,
      evidence: {
        confirmationId: String(row.confirmation_id),
        cartId: String(row.cart_id),
      },
    });
  }

  return active.length;
}

export function updateUserProfile(
  db: DatabaseSync,
  userId: string,
  patch: {
    name?: string;
    diet?: string;
    allergens?: string[];
    city?: string;
    address?: string;
    budgetRupees?: number;
  },
  correlationId?: string | null
): { user: UserProfile; invalidatedConfirmations: number } {
  const current = getUserById(db, userId);
  if (!current) {
    throw new TrustShieldError({
      statusCode: 404,
      code: 'RESOURCE_NOT_FOUND',
      message: 'User profile not found.',
    });
  }

  let nextDiet: CanonicalDiet = current.diet;
  if (patch.diet !== undefined) {
    const normalized = normalizeDiet(patch.diet);
    if (!normalized) {
      throw new TrustShieldError({
        statusCode: 400,
        code: 'VALIDATION_FAILED',
        message: `Unsupported dietary profile "${patch.diet}". Supported: veg, nonveg, jain, eggetarian.`,
      });
    }
    nextDiet = normalized;
  }

  const nextAllergens =
    patch.allergens !== undefined
      ? normalizeAllergenList(patch.allergens)
      : current.allergens;

  let nextCity = current.city;
  let nextLat = current.lat;
  let nextLng = current.lng;
  if (patch.city !== undefined) {
    if (!CITY_COORDS[patch.city]) {
      throw new TrustShieldError({
        statusCode: 400,
        code: 'VALIDATION_FAILED',
        message: `Unsupported city "${patch.city}". Supported: ${Object.keys(CITY_COORDS).join(', ')}.`,
      });
    }
    nextCity = patch.city;
    nextLat = CITY_COORDS[patch.city].lat;
    nextLng = CITY_COORDS[patch.city].lng;
  }

  let nextBudgetPaise = current.budgetPaise;
  if (patch.budgetRupees !== undefined) {
    if (!Number.isFinite(patch.budgetRupees) || patch.budgetRupees <= 0 || patch.budgetRupees > 100_000) {
      throw new TrustShieldError({
        statusCode: 400,
        code: 'VALIDATION_FAILED',
        message: 'Budget must be between ₹1 and ₹1,00,000.',
      });
    }
    nextBudgetPaise = rupeesToPaise(patch.budgetRupees);
  }

  const nextName = patch.name?.trim() || current.name;
  const nextAddress = patch.address?.trim() || current.address;
  const now = new Date().toISOString();

  db.prepare(
    `UPDATE users
     SET name = ?, diet = ?, allergens_json = ?, city = ?, address = ?,
         lat = ?, lng = ?, budget_paise = ?, updated_at = ?
     WHERE id = ?`
  ).run(
    nextName,
    nextDiet,
    JSON.stringify(nextAllergens),
    nextCity,
    nextAddress,
    nextLat,
    nextLng,
    nextBudgetPaise,
    now,
    userId
  );

  const safetyRelevantChange =
    nextDiet !== current.diet ||
    JSON.stringify([...nextAllergens].sort()) !== JSON.stringify([...current.allergens].sort()) ||
    nextBudgetPaise !== current.budgetPaise ||
    nextAddress !== current.address;

  let invalidatedConfirmations = 0;
  if (safetyRelevantChange) {
    invalidatedConfirmations = invalidateUserConfirmations(
      db,
      userId,
      'User profile restrictions, budget, or delivery address changed after preview.',
      correlationId
    );
  }

  recordAuditEvent(db, {
    eventType: 'PROFILE_UPDATED',
    actorId: userId,
    correlationId,
    resourceType: 'user',
    resourceId: userId,
    result: 'RECORDED',
    reasonCode: safetyRelevantChange ? 'PROFILE_SAFETY_CHANGE' : 'PROFILE_UPDATED',
    message: safetyRelevantChange
      ? 'Updated profile safety constraints and invalidated active order previews.'
      : 'Updated user profile details.',
    evidence: {
      diet: nextDiet,
      allergens: nextAllergens,
      budgetRupees: paiseToRupees(nextBudgetPaise),
      city: nextCity,
      invalidatedConfirmations,
    },
  });

  return { user: getUserById(db, userId)!, invalidatedConfirmations };
}
