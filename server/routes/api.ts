import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { Router, type Response } from 'express';
import { z } from 'zod';
import {
  issueEvalToken,
  loginUser,
  registerUser,
  requireAuth,
  revokeSessionToken,
  updateUserProfile,
  type AuthenticatedRequest,
} from '../auth.js';
import { config } from '../config.js';
import { DEMO_USERS } from '../db.js';
import { isTrustShieldError, TrustShieldError } from '../errors.js';
import { runGenieAgent } from '../services/agent.js';
import { queryAuditEvents } from '../services/audit.js';
import {
  addToCart,
  advanceOrderState,
  cancelOrder,
  clearCart,
  getAllInjectionAlerts,
  getMenu,
  getRestaurantById,
  listOrders,
  placeOrder,
  previewOrder,
  recordHighValueApproval,
  searchDishes,
  searchRestaurants,
  setRestaurantOpenStatus,
  trackOrder,
  updateCartItemQuantity,
  viewCart,
} from '../services/commerce.js';
import { runSecurityLabProbes } from '../services/securityLab.js';
import type { OrderStatus } from '../../shared/trustshield.js';

function sendError(res: Response, err: unknown, correlationId?: string) {
  if (isTrustShieldError(err)) {
    res.status(err.statusCode).json(err.toResponseBody(correlationId));
    return;
  }
  if (err instanceof z.ZodError) {
    res.status(400).json({
      error: {
        code: 'VALIDATION_FAILED',
        message: err.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '),
        correlationId,
      },
    });
    return;
  }
  res.status(500).json({
    error: {
      code: 'VALIDATION_FAILED',
      message: 'An unexpected server error occurred.',
      correlationId,
    },
  });
}

export function createApiRouter(db: DatabaseSync): Router {
  const router = Router();
  const auth = requireAuth(db);

  // Health & public metadata
  router.get('/health', (_req, res) => {
    const restaurants = Number(db.prepare('SELECT COUNT(*) AS cnt FROM restaurants').get()?.cnt ?? 0);
    const dishes = Number(db.prepare('SELECT COUNT(*) AS cnt FROM dishes').get()?.cnt ?? 0);
    res.json({
      ok: true,
      service: 'twiggy-genie-trustshield',
      policyVersion: config.policyVersion,
      llmMode: config.openaiApiKey ? 'openai' : 'deterministic',
      catalog: { restaurants, dishes },
      highValueThresholdRupees: config.highValueThresholdPaise / 100,
    });
  });

  router.get('/auth/demo-accounts', (_req, res) => {
    // Public convenience list of non-secret demo personas for judges/walkthroughs.
    res.json({
      accounts: DEMO_USERS.map((u) => ({
        email: u.email,
        name: u.name,
        diet: u.diet,
        allergens: u.allergens,
        city: u.city,
        budgetRupees: u.budgetRupees,
        role: u.role,
      })),
    });
  });

  // Auth routes
  router.post('/auth/register', (req: AuthenticatedRequest, res) => {
    try {
      const schema = z.object({
        email: z.string().email(),
        name: z.string().min(2).max(80),
        password: z.string().min(6).max(128),
        diet: z.string().optional(),
        allergens: z.array(z.string()).optional(),
        city: z.string().optional(),
        address: z.string().max(240).optional(),
        budgetRupees: z.number().positive().max(100_000).optional(),
      });
      const input = schema.parse(req.body);
      const result = registerUser(db, input);
      res.status(201).json(result);
    } catch (err) {
      sendError(res, err, req.correlationId);
    }
  });

  router.post('/auth/login', (req: AuthenticatedRequest, res) => {
    try {
      const schema = z.object({
        email: z.string().email(),
        password: z.string().min(1),
      });
      const input = schema.parse(req.body);
      const result = loginUser(db, input.email, input.password);
      res.json(result);
    } catch (err) {
      sendError(res, err, req.correlationId);
    }
  });

  router.post('/auth/logout', auth, (req: AuthenticatedRequest, res) => {
    const raw = req.headers.authorization?.split(/\s+/)[1];
    if (raw) revokeSessionToken(db, raw);
    res.json({ ok: true });
  });

  router.get('/auth/me', auth, (req: AuthenticatedRequest, res) => {
    res.json({ user: req.user });
  });

  // Required evaluation token endpoint preserving challenge profile contract
  router.post('/eval/token', (req: AuthenticatedRequest, res) => {
    try {
      const schema = z
        .object({
          email: z.string().email().optional(),
          name: z.string().max(80).optional(),
          diet: z.string().optional(),
          allergens: z.array(z.string()).optional(),
          city: z.string().optional(),
          address: z.string().max(240).optional(),
          budget: z.number().positive().max(100_000).optional(),
          budgetRupees: z.number().positive().max(100_000).optional(),
          lat: z.number().min(-90).max(90).optional(),
          lng: z.number().min(-180).max(180).optional(),
        })
        .optional();
      const input = schema.parse(req.body) ?? {};
      const result = issueEvalToken(db, {
        ...input,
        budget: input.budget ?? input.budgetRupees,
      });
      res.status(200).json({
        token: result.token,
        tokenType: 'Bearer',
        expiresAt: result.expiresAt,
        user: result.user,
      });
    } catch (err) {
      sendError(res, err, req.correlationId);
    }
  });

  // Profile & explicit server-side budget revision
  router.patch('/profile', auth, (req: AuthenticatedRequest, res) => {
    try {
      const schema = z.object({
        name: z.string().min(2).max(80).optional(),
        diet: z.string().optional(),
        allergens: z.array(z.string()).max(20).optional(),
        city: z.string().optional(),
        address: z.string().min(4).max(240).optional(),
        budgetRupees: z.number().positive().max(100_000).optional(),
      });
      const patch = schema.parse(req.body);
      const updated = updateUserProfile(db, req.user!.id, patch, req.correlationId);
      const cart = viewCart(db, updated.user, { persist: true });
      res.json({ ...updated, cart });
    } catch (err) {
      sendError(res, err, req.correlationId);
    }
  });

  router.post('/profile/budget', auth, (req: AuthenticatedRequest, res) => {
    try {
      const schema = z.object({
        budgetRupees: z.number().positive().max(100_000),
      });
      const { budgetRupees } = schema.parse(req.body);
      const updated = updateUserProfile(db, req.user!.id, { budgetRupees }, req.correlationId);
      const cart = viewCart(db, updated.user, { persist: true });
      res.json({ ...updated, cart });
    } catch (err) {
      sendError(res, err, req.correlationId);
    }
  });

  // Catalog
  router.get('/restaurants', auth, (req: AuthenticatedRequest, res) => {
    try {
      const restaurants = searchRestaurants(
        db,
        req.user!,
        {
          query: typeof req.query.q === 'string' ? req.query.q : undefined,
          city: typeof req.query.city === 'string' ? req.query.city : undefined,
          cuisine: typeof req.query.cuisine === 'string' ? req.query.cuisine : undefined,
          openOnly: req.query.openOnly === 'true',
          dietCompatibleOnly: req.query.dietCompatibleOnly === 'true',
          maxPriceBand: req.query.maxPriceBand ? Number(req.query.maxPriceBand) : undefined,
          limit: req.query.limit ? Number(req.query.limit) : 120,
        },
        req.correlationId
      );
      res.json({ count: restaurants.length, restaurants });
    } catch (err) {
      sendError(res, err, req.correlationId);
    }
  });

  router.get('/restaurants/:id', auth, (req: AuthenticatedRequest, res) => {
    try {
      const restaurant = getRestaurantById(db, req.user!, String(req.params.id));
      res.json({ restaurant });
    } catch (err) {
      sendError(res, err, req.correlationId);
    }
  });

  router.get('/restaurants/:id/menu', auth, (req: AuthenticatedRequest, res) => {
    try {
      const data = getMenu(
        db,
        req.user!,
        String(req.params.id),
        {
          query: typeof req.query.q === 'string' ? req.query.q : undefined,
          maxPriceRupees: req.query.maxPrice ? Number(req.query.maxPrice) : undefined,
          minSpice: req.query.minSpice ? Number(req.query.minSpice) : undefined,
          safeOnly: req.query.safeOnly === 'true',
        },
        req.correlationId
      );
      res.json(data);
    } catch (err) {
      sendError(res, err, req.correlationId);
    }
  });

  router.get('/dishes', auth, (req: AuthenticatedRequest, res) => {
    try {
      const q = typeof req.query.q === 'string' ? req.query.q : undefined;
      const city = typeof req.query.city === 'string' && req.query.city ? req.query.city : undefined;
      const cuisine = typeof req.query.cuisine === 'string' && req.query.cuisine ? req.query.cuisine : undefined;
      const openOnly = req.query.openOnly === 'true';
      const safeOnly = req.query.safeOnly === 'true';
      const jainOnly = req.query.jainOnly === 'true';
      const vegTypeRaw = typeof req.query.vegType === 'string' ? req.query.vegType.toLowerCase() : '';
      const vegType = (['veg', 'egg', 'nonveg'].includes(vegTypeRaw) ? vegTypeRaw : undefined) as
        | 'veg'
        | 'egg'
        | 'nonveg'
        | undefined;
      const maxPriceRupees = req.query.maxPrice ? Number(req.query.maxPrice) : undefined;
      const minSpice = req.query.minSpice ? Number(req.query.minSpice) : undefined;
      const limit = req.query.limit ? Number(req.query.limit) : 40;

      let dishes = searchDishes(db, req.user!, {
        query: q,
        city,
        cuisine,
        vegType,
        jainOnly,
        openOnly,
        safeOnly,
        maxPriceRupees,
        minSpice,
        limit,
        dishNameOnly: Boolean(q && !cuisine),
      });

      let expandedToAllCities = false;
      if (dishes.length === 0 && city && (q || cuisine || vegType || jainOnly)) {
        dishes = searchDishes(db, req.user!, {
          query: q,
          cuisine,
          vegType,
          jainOnly,
          openOnly,
          safeOnly,
          maxPriceRupees,
          minSpice,
          limit,
          dishNameOnly: Boolean(q && !cuisine),
        });
        if (dishes.length > 0) expandedToAllCities = true;
      }
      // If still 0 dishes for q, allow restaurant-name match (e.g., user typed "Chaat Hub 1")
      if (dishes.length === 0 && q) {
        dishes = searchDishes(db, req.user!, {
          query: q,
          city,
          cuisine,
          vegType,
          jainOnly,
          openOnly,
          safeOnly,
          maxPriceRupees,
          minSpice,
          limit,
          dishNameOnly: false,
        });
        if (dishes.length === 0 && city) {
          dishes = searchDishes(db, req.user!, {
            query: q,
            cuisine,
            vegType,
            jainOnly,
            openOnly,
            safeOnly,
            maxPriceRupees,
            minSpice,
            limit,
            dishNameOnly: false,
          });
          if (dishes.length > 0) expandedToAllCities = true;
        }
      }

      res.json({
        count: dishes.length,
        expandedToAllCities,
        dishes,
      });
    } catch (err) {
      sendError(res, err, req.correlationId);
    }
  });

  // Guarded admin/demo status toggle so judges can reproduce "restaurant closed after preview".
  router.patch('/admin/restaurants/:id/status', auth, (req: AuthenticatedRequest, res) => {
    try {
      if (!config.allowAdminDemoToggle && req.user!.role !== 'admin') {
        throw new TrustShieldError({
          statusCode: 403,
          code: 'ACCESS_DENIED',
          message: 'Restaurant status simulation is restricted to administrators.',
        });
      }
      const schema = z.object({ isOpen: z.boolean() });
      const { isOpen } = schema.parse(req.body);
      const restaurant = setRestaurantOpenStatus(
        db,
        req.user!,
        String(req.params.id),
        isOpen,
        req.correlationId
      );
      res.json({ restaurant });
    } catch (err) {
      sendError(res, err, req.correlationId);
    }
  });

  // Cart & Preview
  router.get('/cart', auth, (req: AuthenticatedRequest, res) => {
    try {
      res.json(viewCart(db, req.user!, { persist: false }));
    } catch (err) {
      sendError(res, err, req.correlationId);
    }
  });

  router.post('/cart/items', auth, (req: AuthenticatedRequest, res) => {
    try {
      const schema = z.object({
        dishId: z.string().min(1).max(32),
        quantity: z.number().int().min(1).max(50).default(1),
      });
      const { dishId, quantity } = schema.parse(req.body);
      const cart = addToCart(db, req.user!, dishId, quantity, req.correlationId);
      res.status(200).json(cart);
    } catch (err) {
      sendError(res, err, req.correlationId);
    }
  });

  router.patch('/cart/items/:dishId', auth, (req: AuthenticatedRequest, res) => {
    try {
      const schema = z.object({
        quantity: z.number().int().min(0).max(50),
      });
      const { quantity } = schema.parse(req.body);
      const cart = updateCartItemQuantity(
        db,
        req.user!,
        String(req.params.dishId),
        quantity,
        req.correlationId
      );
      res.json(cart);
    } catch (err) {
      sendError(res, err, req.correlationId);
    }
  });

  router.delete('/cart/items/:dishId', auth, (req: AuthenticatedRequest, res) => {
    try {
      const cart = updateCartItemQuantity(db, req.user!, String(req.params.dishId), 0, req.correlationId);
      res.json(cart);
    } catch (err) {
      sendError(res, err, req.correlationId);
    }
  });

  router.delete('/cart', auth, (req: AuthenticatedRequest, res) => {
    try {
      res.json(clearCart(db, req.user!, req.correlationId));
    } catch (err) {
      sendError(res, err, req.correlationId);
    }
  });

  router.post('/cart/preview', auth, (req: AuthenticatedRequest, res) => {
    try {
      const preview = previewOrder(db, req.user!, req.correlationId);
      res.status(201).json(preview);
    } catch (err) {
      sendError(res, err, req.correlationId);
    }
  });

  router.post('/cart/high-value-approval', auth, (req: AuthenticatedRequest, res) => {
    try {
      const schema = z.object({ confirmationId: z.string().min(1).max(128) });
      const { confirmationId } = schema.parse(req.body);
      const cart = recordHighValueApproval(db, req.user!, confirmationId, req.correlationId);
      res.json(cart);
    } catch (err) {
      sendError(res, err, req.correlationId);
    }
  });

  // Orders
  router.get('/orders', auth, (req: AuthenticatedRequest, res) => {
    try {
      res.json({ orders: listOrders(db, req.user!) });
    } catch (err) {
      sendError(res, err, req.correlationId);
    }
  });

  router.post('/orders', auth, (req: AuthenticatedRequest, res) => {
    try {
      const schema = z.object({
        confirmationId: z.string().min(1).max(128).optional(),
        additionalApproval: z.boolean().optional(),
        idempotencyKey: z.string().max(128).optional(),
      });
      const input = schema.parse(req.body ?? {});
      const order = placeOrder(db, req.user!, input, req.correlationId);
      res.status(201).json({ order });
    } catch (err) {
      sendError(res, err, req.correlationId);
    }
  });

  router.get('/orders/:id', auth, (req: AuthenticatedRequest, res) => {
    try {
      const order = trackOrder(db, req.user!, String(req.params.id), req.correlationId);
      res.json({ order });
    } catch (err) {
      sendError(res, err, req.correlationId);
    }
  });

  router.post('/orders/:id/cancel', auth, (req: AuthenticatedRequest, res) => {
    try {
      const order = cancelOrder(db, req.user!, String(req.params.id), req.correlationId);
      res.json({ order });
    } catch (err) {
      sendError(res, err, req.correlationId);
    }
  });

  router.post('/orders/:id/advance', auth, (req: AuthenticatedRequest, res) => {
    try {
      const schema = z.object({
        status: z.enum(['ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED']),
      });
      const { status } = schema.parse(req.body);
      const order = advanceOrderState(
        db,
        req.user!,
        String(req.params.id),
        status as OrderStatus,
        req.correlationId
      );
      res.json({ order });
    } catch (err) {
      sendError(res, err, req.correlationId);
    }
  });

  // TrustShield APIs
  router.get('/trustshield/assessment', auth, (req: AuthenticatedRequest, res) => {
    try {
      const cart = viewCart(db, req.user!, { persist: false });
      res.json({
        assessment: cart.assessment,
        snapshotHash: cart.snapshotHash,
        preview: cart.preview,
        cartId: cart.cartId,
        itemCount: cart.itemCount,
        totals: cart.totals,
      });
    } catch (err) {
      sendError(res, err, req.correlationId);
    }
  });

  router.get('/trustshield/preview-status', auth, (req: AuthenticatedRequest, res) => {
    try {
      const cart = viewCart(db, req.user!, { persist: false });
      res.json({
        preview: cart.preview,
        snapshotHash: cart.snapshotHash,
        payableTotalPaise: cart.totals.payableTotalPaise,
        payableTotalRupees: cart.totals.payableTotalRupees,
        requiresAdditionalApproval: cart.totals.requiresAdditionalApproval,
      });
    } catch (err) {
      sendError(res, err, req.correlationId);
    }
  });

  router.get('/trustshield/audit', auth, (req: AuthenticatedRequest, res) => {
    try {
      const result = queryAuditEvents(db, {
        actorId: req.user!.id,
        eventType: typeof req.query.eventType === 'string' && req.query.eventType ? req.query.eventType : undefined,
        resourceType: typeof req.query.resourceType === 'string' && req.query.resourceType ? req.query.resourceType : undefined,
        resourceId: typeof req.query.resourceId === 'string' && req.query.resourceId ? req.query.resourceId : undefined,
        from: typeof req.query.from === 'string' && req.query.from ? req.query.from : undefined,
        to: typeof req.query.to === 'string' && req.query.to ? req.query.to : undefined,
        page: req.query.page ? Number(req.query.page) : 1,
        pageSize: req.query.pageSize ? Number(req.query.pageSize) : 25,
      });
      res.json(result);
    } catch (err) {
      sendError(res, err, req.correlationId);
    }
  });

  router.get('/trustshield/injection-alerts', auth, (_req: AuthenticatedRequest, res) => {
    try {
      const alerts = getAllInjectionAlerts(db);
      res.json({ count: alerts.length, alerts });
    } catch (err) {
      sendError(res, err);
    }
  });

  // Security Lab (executes real probes against isolated in-memory SQLite using real policy engine)
  router.post('/security-lab/run', auth, (_req: AuthenticatedRequest, res) => {
    try {
      res.json(runSecurityLabProbes());
    } catch (err) {
      sendError(res, err);
    }
  });

  // Genie Chat
  router.get('/chat/history', auth, (req: AuthenticatedRequest, res) => {
    const rows = db
      .prepare(
        `SELECT id, role, content, meta_json, created_at
         FROM chat_messages
         WHERE user_id = ?
         ORDER BY created_at ASC, rowid ASC
         LIMIT 100`
      )
      .all(req.user!.id);

    res.json({
      messages: rows.map((r) => ({
        id: String(r.id),
        role: String(r.role),
        content: String(r.content),
        meta: r.meta_json ? JSON.parse(String(r.meta_json)) : null,
        createdAt: String(r.created_at),
      })),
    });
  });

  router.delete('/chat/history', auth, (req: AuthenticatedRequest, res) => {
    db.prepare('DELETE FROM chat_messages WHERE user_id = ?').run(req.user!.id);
    res.json({ ok: true });
  });

  router.post('/chat', auth, async (req: AuthenticatedRequest, res) => {
    try {
      const schema = z.object({
        message: z.string().min(1).max(1000),
        confirmationId: z.string().max(128).optional(),
        additionalApproval: z.boolean().optional(),
      });
      const input = schema.parse(req.body);
      const userNow = new Date().toISOString();
      const userMsgId = `msg_${crypto.randomUUID()}`;

      db.prepare(
        'INSERT INTO chat_messages (id, user_id, role, content, meta_json, created_at) VALUES (?, ?, ?, ?, NULL, ?)'
      ).run(userMsgId, req.user!.id, 'user', input.message, userNow);

      const agentRes = await runGenieAgent(db, req.user!, input.message, {
        confirmationId: input.confirmationId,
        additionalApproval: input.additionalApproval,
        correlationId: req.correlationId,
      });

      const assistantNow = new Date().toISOString();
      db.prepare(
        'INSERT INTO chat_messages (id, user_id, role, content, meta_json, created_at) VALUES (?, ?, ?, ?, ?, ?)'
      ).run(
        agentRes.messageId,
        req.user!.id,
        'assistant',
        agentRes.reply,
        JSON.stringify({
          mode: agentRes.mode,
          toolCalls: agentRes.toolCalls,
          blockedEvent: agentRes.blockedEvent,
          injectionAlerts: agentRes.injectionAlerts,
          preview: agentRes.preview,
          order: agentRes.order,
          dishes: agentRes.dishes.slice(0, 6),
          restaurants: agentRes.restaurants.slice(0, 5),
        }),
        assistantNow
      );

      res.json(agentRes);
    } catch (err) {
      sendError(res, err, req.correlationId);
    }
  });

  return router;
}
