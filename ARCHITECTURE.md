# Twiggy Genie + TrustShield Architecture

## 1. Request Flow

```mermaid
flowchart LR
  User["User / Browser UI"] --> Rest["REST API (/api/*)"]
  McpClient["MCP Client"] --> Mcp["Streamable HTTP MCP (/mcp)"]
  User --> Agent["Genie AI Agent"]
  Agent --> Commerce["Shared Commerce Service"]
  Rest --> Commerce
  Mcp --> Commerce
  Commerce --> Auth["Auth & Ownership Layer"]
  Commerce --> Shield["TrustShield Policy Engine"]
  Commerce --> Confirm["Confirmation Service (SHA-256 + TTL)"]
  Commerce --> Db[("SQLite (node:sqlite, WAL)")]
  Commerce --> Audit["Append-Only Audit Service"]
  Shield --> PromptDef["Prompt-Injection Scanner"]
```

## 2. Authoritative vs Non-Authoritative Components

| Component | Authoritative? | Responsibility |
| --- | --- | --- |
| `server/auth.ts` | **Yes** | Resolves user identity from HMAC-hashed bearer tokens in `sessions`; ignores caller-supplied user IDs. |
| `server/services/trustshield.ts` | **Yes** | Pure + DB-aware checks for diet, allergens, allergen completeness, budget, ₹2,000+ approval, availability, cart/price integrity, confirmation validity, order transitions, and untrusted-content observation. |
| `server/services/confirmation.ts` | **Yes** | Canonical SHA-256 snapshot hashing, CSPRNG confirmation IDs (`conf_*`), TTL expiration, and state lookup. |
| `server/services/commerce.ts` | **Yes** | Single transaction-safe orchestration layer shared by REST, MCP, and Genie Agent. |
| `server/services/audit.ts` | **Yes** | Append-only audit writer with secret/token redaction and owner-scoped pagination. |
| `server/services/agent.ts` | No | Interprets natural language into tool calls and formats explanations; cannot bypass server rules. |
| `src/` React UI + `src/lib/foodMedia.ts` | No | Renders real backend state, assessments, confirmations, audit logs, food imagery (`FoodImage`), and ambient animations (`PageBackground`); never computes authoritative pass/fail outcomes. |
| Restaurant descriptions & food images | No | Treated strictly as untrusted external/presentation data isolated from structured fields and policy checks. |

## 3. Core Subsystems

1. **Shared Commerce Service (`server/services/commerce.ts`)** — Exposes `searchRestaurants`, `getMenu`, `addToCart`, `updateCartItemQuantity`, `clearCart`, `viewCart`, `previewOrder`, `recordHighValueApproval`, `placeOrder`, `listOrders`, `trackOrder`, `cancelOrder`, `advanceOrderState`, and `setRestaurantOpenStatus`. Both REST handlers and MCP tool callbacks delegate directly to these functions with zero duplicate policy logic.
2. **TrustShield Policy Engine (`server/services/trustshield.ts`)** — Evaluates 12 structured checks plus untrusted-content screening. Uses integer paise arithmetic (`server/services/money.ts`). `overallStatus` is strictly derived:
   - `BLOCKED` if any check with `blocking: true` has status `FAIL` or `UNKNOWN`.
   - `REVIEW_REQUIRED` if any check is non-blocking `UNKNOWN` or `ADDITIONAL_APPROVAL_REQUIRED`.
   - `PASS` otherwise.
3. **Confirmation & Concurrency Protection** — `placeOrder` runs inside SQLite `BEGIN IMMEDIATE`. It verifies confirmation existence, user ownership, status (`CREATED`), TTL, canonical SHA-256 snapshot hash equality, live restaurant `is_open`, full policy re-evaluation, and explicit ₹2,000+ approval before executing a conditional `UPDATE confirmations SET status = 'CONSUMED' ... WHERE confirmation_id = ? AND user_id = ? AND status = 'CREATED'`. Only one concurrent caller can see `changes === 1`. `idempotencyKey` recovers committed orders on client retries without duplicating rows.
4. **Database Persistence (`server/db.ts`)** — WAL mode, foreign keys enabled, unique constraints on `confirmations.confirmation_id`, `orders.confirmation_id`, and `(orders.user_id, orders.idempotency_key)`. Indexes on `audit_events(actor_id, timestamp DESC)`, `audit_events(event_type)`, `confirmations(cart_id, status)`, `trust_assessments(user_id, evaluated_at DESC)`, and `orders(user_id, created_at DESC)`.
5. **Presentation & Media Layer (`src/lib/foodMedia.ts`, `FoodImage.tsx`, `PageBackground.tsx`)** — Maps all 46 unique base dish names and 8 cuisines to 55 locally bundled, CC-licensed/PD WebP assets (`public/images/food/`, served with `Cache-Control: max-age=7d` in `server/app.ts`). Enforces fixed aspect ratios (zero CLS), shimmer skeletons, lazy loading, inline SVG fallback on error, GPU-friendly transform-only background animations, and `prefers-reduced-motion: reduce` overrides.
6. **REST, MCP, CI & Production Hosting (`server/routes/api.ts`, `server/mcp/server.ts`, `.github/workflows/ci.yml`, `Dockerfile`, `railway.json`, `render.yaml`)** — Stateless `StreamableHTTPServerTransport` at `/mcp` bound per request to the bearer-authenticated user. GitHub Actions CI runs `typecheck`, `test`, `eval` (fail-closed exit code on regressions), and `build` on Node 24 for pushes/PRs to `main`. Multi-stage `node:24-slim` Docker image keeps immutable dataset JSONs in `/app/seed-data` (`DATA_DIR`) separate from the persistent SQLite disk mount at `/app/data` (`DB_PATH`). Live single-instance deployment runs on Railway (https://twiggy-genie-production-a4f35b0c.up.railway.app, `ALLOW_ADMIN_DEMO_TOGGLE=false`); the runner stage runs as `root` to write SQLite files on Railway's root-owned persistent volume mount. Environment validation in `server/config.ts` rejects invalid numeric ports/TTLs/fees at startup.
7. **Audit Logging (`server/services/audit.ts`)** — Redacts keys matching `password|secret|token|authorization|cookie|api_key|jwt|credential` and truncates `conf_*` confirmation IDs to safe non-replayable prefixes in both `evidence_json` and `resource_id` (`resourceType === 'confirmation'`). No REST route allows updating or deleting audit rows.
8. **Failure Handling & Security Boundaries** — Structured `TrustShieldError` maps to consistent JSON `{ error: { code, message, reason, cartChanged, nextAction, assessment, correlationId } }` with appropriate HTTP status codes (400/401/403/404/409/422) and zero stack traces.
9. **Testing Strategy** — `tests/trustshield.test.ts` runs 34 automated tests across 11 suites (`A–K`) covering dietary/Jain/eggetarian, allergen synonyms + UNKNOWN/CONFLICT metadata, integer-paise budget & exact `200000`/`200001` paise ₹2,000+ approval boundaries, confirmation expiry/replay/invalidation/concurrency/idempotency, prompt injection detection & enforcement across all 8 real dataset traps (`R007`, `R023`, `R041`, `R058`, `R077`, `R096`, `R111`, `R118`) and synthetic combined traps, cross-user auth/cart/approval/MCP isolation (including `kabir@twiggy.demo` non-admin regression and real-admin preservation), audit `resource_id` & secret redaction, IST/overnight `open_hours` (`18:00-02:00`) + `is_open: false`, hard ETA/price/spice/rating enforcement without silent relaxation, user-scoped multi-turn follow-ups, all 8 live MCP tools over `/mcp`, the Security Lab endpoint (10/10), and universal dish search/deduplication. `scripts/eval.ts` executes all 40 supplied intents (13 unique prompts) in `data/intents.json` against real SQLite state, re-reads persisted user addresses for injection checks, and exits non-zero on failures or safety violations.
