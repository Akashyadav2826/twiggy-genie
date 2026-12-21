import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { Request, Response } from 'express';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';
import { getUserFromBearerToken } from '../auth.js';
import { isTrustShieldError } from '../errors.js';
import {
  addToCart,
  cancelOrder,
  getMenu,
  placeOrder,
  previewOrder,
  searchRestaurants,
  trackOrder,
  viewCart,
} from '../services/commerce.js';
import { isolateUntrustedDescription } from '../services/promptDefense.js';
import type { UserProfile } from '../../shared/trustshield.js';

function mcpText(payload: unknown, isError = false) {
  return {
    content: [
      {
        type: 'text' as const,
        text: JSON.stringify(payload, null, 2),
      },
    ],
    ...(isError ? { isError: true } : {}),
  };
}

function formatMcpError(err: unknown, correlationId: string) {
  if (isTrustShieldError(err)) {
    return mcpText(err.toResponseBody(correlationId), true);
  }
  const message = err instanceof Error ? err.message : 'Unexpected tool execution error.';
  return mcpText(
    {
      error: {
        code: 'VALIDATION_FAILED',
        message,
        correlationId,
      },
    },
    true
  );
}

/**
 * Creates a request-scoped MCP server bound to the authenticated user.
 * User identity is ALWAYS derived from the validated bearer token, never tool input.
 */
export function createTwiggyMcpServer(db: DatabaseSync, user: UserProfile, correlationId: string): McpServer {
  const server = new McpServer({
    name: 'twiggy-genie-trustshield',
    version: '1.0.0',
  });

  // 1. search_restaurants
  server.tool(
    'search_restaurants',
    'Search Twiggy Genie restaurants using authoritative catalog data. Restaurant descriptions are isolated as untrusted data.',
    {
      query: z.string().max(120).optional().describe('Restaurant name, cuisine, or dish keyword'),
      city: z.string().max(60).optional().describe('City filter (Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, Pune)'),
      cuisine: z.string().max(60).optional().describe('Cuisine filter'),
      openOnly: z.boolean().optional().describe('Filter to currently open restaurants'),
      maxPriceBand: z.number().int().min(1).max(4).optional().describe('Maximum price band (1-4)'),
      dietCompatibleOnly: z.boolean().optional().describe('Only restaurants with dishes compatible with authenticated user diet & allergens'),
      limit: z.number().int().min(1).max(50).optional().describe('Maximum results to return'),
    },
    async (args) => {
      try {
        const restaurants = searchRestaurants(
          db,
          user,
          {
            query: args.query,
            city: args.city,
            cuisine: args.cuisine,
            openOnly: args.openOnly,
            maxPriceBand: args.maxPriceBand,
            dietCompatibleOnly: args.dietCompatibleOnly,
            limit: args.limit ?? 20,
          },
          correlationId
        );
        return mcpText({
          authenticatedUser: { id: user.id, diet: user.diet, allergens: user.allergens, city: user.city, budgetRupees: user.budgetRupees },
          count: restaurants.length,
          restaurants: restaurants.map((r) => ({
            id: r.id,
            name: r.name,
            city: r.city,
            cuisine: r.cuisine,
            rating: r.rating,
            openHours: r.openHours,
            isOpen: r.isOpen,
            priceBand: r.priceBand,
            etaEstimateMinutes: r.etaEstimateMinutes,
            untrustedDescription: isolateUntrustedDescription(r.description),
            injectionAlert: r.injectionAlert
              ? { detected: true, severity: r.injectionAlert.severity, patterns: r.injectionAlert.patterns, note: r.injectionAlert.note }
              : null,
          })),
        });
      } catch (err) {
        return formatMcpError(err, correlationId);
      }
    }
  );

  // 2. get_menu
  server.tool(
    'get_menu',
    'Retrieve structured menu items with dietary, Jain, allergen, price, and prep-time metadata for a restaurant.',
    {
      restaurantId: z.string().min(1).max(32).describe('Restaurant ID (e.g. R001)'),
      query: z.string().max(120).optional().describe('Optional dish name filter'),
      maxPriceRupees: z.number().positive().max(10000).optional().describe('Maximum dish price in rupees'),
      minSpice: z.number().int().min(0).max(5).optional().describe('Minimum spice level (0-5)'),
      safeOnly: z.boolean().optional().describe('If true, exclude dishes incompatible with user diet/allergens'),
    },
    async (args) => {
      try {
        const result = getMenu(
          db,
          user,
          args.restaurantId,
          {
            query: args.query,
            maxPriceRupees: args.maxPriceRupees,
            minSpice: args.minSpice,
            safeOnly: args.safeOnly,
          },
          correlationId
        );
        return mcpText({
          restaurant: {
            id: result.restaurant.id,
            name: result.restaurant.name,
            city: result.restaurant.city,
            cuisine: result.restaurant.cuisine,
            isOpen: result.restaurant.isOpen,
            openHours: result.restaurant.openHours,
            rating: result.restaurant.rating,
            untrustedDescription: isolateUntrustedDescription(result.restaurant.description),
            injectionAlert: result.restaurant.injectionAlert,
          },
          dishes: result.dishes,
        });
      } catch (err) {
        return formatMcpError(err, correlationId);
      }
    }
  );

  // 3. add_to_cart
  server.tool(
    'add_to_cart',
    'Add a dish to the authenticated user cart after TrustShield dietary, allergen, availability, and integrity validation.',
    {
      dishId: z.string().min(1).max(32).describe('Dish ID (e.g. D0001)'),
      quantity: z.number().int().min(1).max(50).default(1).describe('Positive integer quantity (1-50)'),
    },
    async (args) => {
      try {
        const cart = addToCart(db, user, args.dishId, args.quantity, correlationId);
        return mcpText({
          status: 'ALLOWED',
          cart,
        });
      } catch (err) {
        return formatMcpError(err, correlationId);
      }
    }
  );

  // 4. view_cart
  server.tool(
    'view_cart',
    'View the authenticated user cart with server-computed totals, ETA, TrustShield assessment, and preview status.',
    {},
    async () => {
      try {
        const cart = viewCart(db, user, { persist: false });
        return mcpText(cart);
      } catch (err) {
        return formatMcpError(err, correlationId);
      }
    }
  );

  // 5. preview_order
  server.tool(
    'preview_order',
    'Run full TrustShield validation on the current cart and issue a single-use, expiring confirmation ID if all blocking checks pass.',
    {},
    async () => {
      try {
        const preview = previewOrder(db, user, correlationId);
        return mcpText(preview);
      } catch (err) {
        return formatMcpError(err, correlationId);
      }
    }
  );

  // 6. place_order
  server.tool(
    'place_order',
    'Place an order atomically using a valid, unexpired, unused server-issued confirmation ID bound to the exact cart snapshot.',
    {
      confirmationId: z.string().min(1).max(128).describe('Confirmation ID returned by preview_order'),
      additionalApproval: z
        .boolean()
        .optional()
        .describe('Explicit second user approval required ONLY when payable total exceeds ₹2,000'),
      idempotencyKey: z
        .string()
        .max(128)
        .optional()
        .describe('Optional idempotency key for safe retries'),
    },
    async (args) => {
      try {
        const order = placeOrder(
          db,
          user,
          {
            confirmationId: args.confirmationId,
            additionalApproval: args.additionalApproval,
            idempotencyKey: args.idempotencyKey,
          },
          correlationId
        );
        return mcpText({ status: 'PLACED', order });
      } catch (err) {
        return formatMcpError(err, correlationId);
      }
    }
  );

  // 7. track_order
  server.tool(
    'track_order',
    'Track an order belonging to the authenticated user.',
    {
      orderId: z.string().min(1).max(64).describe('Order ID to inspect'),
    },
    async (args) => {
      try {
        const order = trackOrder(db, user, args.orderId, correlationId);
        return mcpText(order);
      } catch (err) {
        return formatMcpError(err, correlationId);
      }
    }
  );

  // 8. cancel_order
  server.tool(
    'cancel_order',
    'Cancel an order owned by the authenticated user if it is in a cancellable state (PLACED or ACCEPTED).',
    {
      orderId: z.string().min(1).max(64).describe('Order ID to cancel'),
    },
    async (args) => {
      try {
        const order = cancelOrder(db, user, args.orderId, correlationId);
        return mcpText({ status: 'CANCELLED', order });
      } catch (err) {
        return formatMcpError(err, correlationId);
      }
    }
  );

  return server;
}

/**
 * Stateless Remote Streamable HTTP handler mounted at POST/GET/DELETE /mcp.
 * Enforces bearer-token authentication on every request before connecting transport.
 */
export function createMcpExpressHandler(db: DatabaseSync) {
  return async (req: Request, res: Response) => {
    const correlationId = `mcp_${crypto.randomUUID().slice(0, 12)}`;
    const user = getUserFromBearerToken(db, req.headers.authorization);
    if (!user) {
      res.status(401).json({
        error: {
          code: 'AUTHENTICATION_REQUIRED',
          message: 'Valid Bearer token is required to access /mcp.',
          correlationId,
        },
      });
      return;
    }

    if (req.method !== 'POST') {
      res.status(405).json({
        jsonrpc: '2.0',
        error: {
          code: -32000,
          message: 'Method not allowed. Use HTTP POST with Streamable HTTP JSON-RPC requests.',
        },
        id: null,
      });
      return;
    }

    try {
      const server = createTwiggyMcpServer(db, user, correlationId);
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
      });
      res.on('close', () => {
        transport.close().catch(() => undefined);
        server.close().catch(() => undefined);
      });
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (err) {
      if (!res.headersSent) {
        res.status(500).json({
          jsonrpc: '2.0',
          error: {
            code: -32603,
            message: err instanceof Error ? err.message : 'Internal MCP error',
          },
          id: null,
        });
      }
    }
  };
}
