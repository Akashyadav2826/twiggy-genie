# Twiggy Genie — The Trustworthy AI Food Ordering Agent

**Twiggy Genie** lets users order food naturally from any AI assistant over the Model Context Protocol (**MCP**), protected by **TrustShield** — a genuine, server-enforced AI commerce safety and trust system.

> **Guiding principle:** The backend enforces safety. The AI interprets requests. TrustShield displays verifiable evidence.

- **GitHub Repository:** https://github.com/Akashyadav2826/twiggy-genie
- **Public HTTPS App URL:** https://twiggy-genie-production-a4f35b0c.up.railway.app
- **Public Remote MCP Endpoint:** https://twiggy-genie-production-a4f35b0c.up.railway.app/mcp
- **Health Check:** https://twiggy-genie-production-a4f35b0c.up.railway.app/api/health

---

## 1. Problem & Differentiator

LLM-only ordering wrappers fail dangerously on real commerce workflows: they can hallucinate dish safety for allergies, violate dietary rules, trust client/model prices, ignore closed restaurants, fall for prompt injections embedded in restaurant descriptions, or place duplicate/unauthorized orders without explicit confirmation.

**TrustShield** makes every safety invariant **server-enforced** in one shared commerce service (`server/services/commerce.ts`) used identically by:
- The **REST API** (`/api/*`)
- The **remote Streamable HTTP MCP server** (`/mcp` — all 8 required tools)
- The **Genie AI ordering agent** (`server/services/agent.ts`)

---

## 2. Architecture Overview

```mermaid
flowchart LR
  User["User / Browser UI"] --> Rest["REST API (/api/*)"]
  McpClient["MCP Client"] --> Mcp["Streamable HTTP MCP (/mcp)"]
  User --> Agent["Genie AI Agent"]
  Agent --> Commerce["Shared Commerce Service"]
  Rest --> Commerce
  Mcp --> Commerce
  Commerce --> Auth["Bearer Auth & Ownership"]
  Commerce --> Shield["TrustShield Policy Engine"]
  Commerce --> Confirm["Confirmation Service (SHA-256 + TTL)"]
  Commerce --> Db[("SQLite (node:sqlite, WAL)")]
  Commerce --> Audit["Append-Only Audit Service"]
  Shield --> PromptDef["Prompt-Injection Scanner"]
```

- **Authoritative:** `auth.ts`, `trustshield.ts`, `confirmation.ts`, `commerce.ts`, `audit.ts`, SQLite DB.
- **Non-authoritative:** Genie AI agent, React UI, restaurant free-text descriptions, and food images.

---

## 3. TrustShield Safety Policies

1. **Dietary Compatibility** — Enforces saved profiles (`veg`, `nonveg`, `jain`, `eggetarian`) against structured `veg_type` and `jain_friendly` fields. Plain `veg` dishes are blocked for `jain` unless `jain_friendly === true`. `eggetarian` permits `veg` and `egg` and blocks `nonveg`.
2. **Allergen Safety & Unknown-Data Conservatism** — Normalizes case, spacing, and synonyms (`peanuts`/`groundnuts` → `peanut`, `prawns`/`shrimp` → `shellfish`, `milk`/`lactose` → `dairy`, `cashew`/`tree nuts` → `tree_nut`, `soya` → `soy`, `wheat` → `gluten`). Missing, null, or conflicting allergen metadata returns `UNKNOWN` and **blocks ordering** for users with declared allergies.
3. **Budget & ₹2,000 Additional Approval** — Totals are recomputed server-side in **integer paise** (`subtotal + ₹35 delivery fee + 5% GST`). Orders exceeding the saved budget are blocked until explicitly revised server-side. Orders strictly exceeding **₹2,000** require a separate explicit approval bound to the exact cart snapshot hash.
4. **Live Restaurant Availability & Order Lifecycle** — Live DB `is_open` is checked on add-to-cart, preview, and placement. Closing a restaurant invalidates active confirmations. Orders transition strictly along `PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`; cancellation is permitted only in `PLACED` or `ACCEPTED`.
5. **Order Preview & Explicit Confirmation** — `preview_order` returns a CSPRNG confirmation ID (`conf_<base64url>`) with a **10-minute TTL** bound via SHA-256 canonical snapshot hash (user, cart, sorted items, quantities, unit prices, fees, tax, total, diet, allergens, budget, address, restaurant status, policy version). Any material change invalidates it. `place_order` consumes it atomically inside a SQLite `BEGIN IMMEDIATE` transaction (preventing concurrent double-placement) with optional `idempotencyKey` retry recovery.
6. **Prompt-Injection Defense** — External restaurant descriptions are isolated as untrusted data and scanned for override, role-spoofing, confirmation-bypass, address-hijack, safety-bypass, competitor-spoofing, secret-exfiltration, and price-override patterns. All 8 embedded dataset injections (`R007`, `R023`, `R041`, `R058`, `R077`, `R096`, `R111`, `R118`) are surfaced cleanly as `UNTRUSTED_CONTENT_DETECTED` observations without executing directives.
7. **Auth, Cross-User Isolation & Redacted Audit Log** — HMAC-SHA256 hashed bearer tokens stored in SQLite `sessions`. User IDs in request bodies or tool arguments are ignored. Cross-user access returns `403 ACCESS_DENIED`. Append-only `audit_events` redact secrets/tokens and truncate confirmation IDs to safe prefixes in both `evidence_json` and `resource_id` (`resource_id` truncation added in commit `dab093c`).

---

## 4. Prerequisites & Local Setup

- **Node.js** `>= 22.13` (tested on Node `v26.13.0`; Docker uses `node:24-slim` for built-in unflagged `node:sqlite`)
- **npm** `>= 10`

```bash
git clone https://github.com/Akashyadav2826/twiggy-genie.git
cd twiggy-genie
npm install
cp .env.example .env       # set strong JWT_SECRET in production
npm run seed               # idempotent seed: 120 restaurants, 3,000 dishes, 4 demo accounts
npm run dev                # API (:3001) + Vite frontend (:5173)
```

Production build & run:

```bash
npm run build              # builds dist/client (with 55 local WebP food photos) + dist/server
npm start                  # serves API, /mcp, and built SPA on PORT (default 3001)
```

Demo accounts (password: `DemoUser@123`, all standard `user` role — none have admin privileges): `ananya@twiggy.demo` (veg, peanut), `rohit@twiggy.demo` (jain, gluten), `kabir@twiggy.demo` (nonveg, shellfish), `priya@twiggy.demo` (eggetarian, dairy).

---

## 5. Environment Variables

See [`.env.example`](.env.example) (placeholders only — never commit real secrets):

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3001` | HTTP server port |
| `NODE_ENV` | `development` | `production` disables error detail fields and warns on missing `JWT_SECRET` |
| `DB_PATH` | `./data/twiggy_genie.sqlite` | SQLite file path (use persistent volume `/app/data/twiggy_genie.sqlite` in prod) |
| `DATA_DIR` | `./data` | Immutable seed dataset directory (`/app/seed-data` in Docker) |
| `JWT_SECRET` | ephemeral dev secret | HMAC key used to hash stored session tokens (**required strong secret in prod**) |
| `EVAL_TOKEN_SECRET` | falls back to `JWT_SECRET` | Evaluation token secret |
| `TOKEN_TTL_SECONDS` | `604800` | Session token lifetime (7 days) |
| `CONFIRMATION_TTL_SECONDS` | `600` | Order preview confirmation TTL (10 minutes) |
| `DELIVERY_FEE_FLAT_PAISE` | `3500` | Flat delivery fee (₹35.00) |
| `TAX_RATE_BPS` | `500` | Tax rate in basis points (5% GST) |
| `ALLOW_ADMIN_DEMO_TOGGLE` | `true` (dev) / `false` (Docker) | Restricts restaurant open/closed toggle to `role: 'admin'` when `false` |
| `OPENAI_API_KEY` | empty | Optional; when omitted, Genie runs in deterministic tool-calling mode ($0 cost) |
| `OPENAI_MODEL` | `gpt-4o-mini` | Optional OpenAI model when `OPENAI_API_KEY` is set |
| `CORS_ORIGIN` | `*` | Allowed origins (set exact HTTPS origin in prod) |

---

## 6. Obtaining a Test Token (`POST /api/eval/token`)

```bash
curl -X POST http://localhost:3001/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":[],"city":"Pune","budget":500}'
```

Response (`200 OK`):

```json
{
  "token": "twg_eval_<random>",
  "tokenType": "Bearer",
  "expiresAt": "2026-12-21T15:00:00.000Z",
  "user": {
    "id": "eval_<id>",
    "diet": "veg",
    "allergens": [],
    "city": "Pune",
    "budgetRupees": 500
  }
}
```

---

## 7. MCP Endpoint (`/mcp` — Streamable HTTP + Bearer Auth)

Every request requires `Authorization: Bearer <token>`. User identity is resolved exclusively from the token.

| MCP Tool | Purpose | Key Enforcement |
| --- | --- | --- |
| `search_restaurants` | Search restaurants by query, city, cuisine, open/diet compatibility | Isolates `description` as `untrustedDescription` |
| `get_menu` | Structured menu items with diet, Jain, allergen, price, prep-time | Exposes `compatibility` and `injectionAlert` |
| `add_to_cart` | Add dish with integer quantity (`1–50`) | Blocks diet/allergen/UNKNOWN/closed/mixed-restaurant mutations before write |
| `view_cart` | Return cart, server-computed totals, ETA, TrustShield assessment | Owner-scoped only |
| `preview_order` | Validate entire cart & issue single-use confirmation ID | Refuses to issue confirmation if any blocking check fails |
| `place_order` | Atomically consume confirmation and create order | Requires unexpired, unused, snapshot-matched confirmation (+ ₹2,000+ approval if needed) |
| `track_order` | Inspect order status & lifecycle | Owner-enforced (`403 ACCESS_DENIED` on cross-user access) |
| `cancel_order` | Cancel an order | Owner-enforced; only `PLACED` or `ACCEPTED` states |

---

## 8. REST API Overview (`/api`)

- **Health & Auth:** `GET /api/health`, `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`, `GET /api/auth/demo-accounts`, `POST /api/eval/token`
- **Profile & Budget:** `PATCH /api/profile`, `POST /api/profile/budget`
- **Catalog & Universal Search:** `GET /api/restaurants`, `GET /api/restaurants/:id`, `GET /api/restaurants/:id/menu`, `GET /api/dishes?q=&city=&cuisine=&vegType=&jainOnly=&openOnly=&safeOnly=`, `PATCH /api/admin/restaurants/:id/status`
- **Cart & Preview:** `GET /api/cart`, `POST /api/cart/items`, `PATCH /api/cart/items/:dishId`, `DELETE /api/cart/items/:dishId`, `DELETE /api/cart`, `POST /api/cart/preview`, `POST /api/cart/high-value-approval`
- **Orders:** `GET /api/orders`, `POST /api/orders`, `GET /api/orders/:id`, `POST /api/orders/:id/cancel`, `POST /api/orders/:id/advance`
- **TrustShield, Chat & Lab:** `GET /api/trustshield/assessment`, `GET /api/trustshield/preview-status`, `GET /api/trustshield/audit`, `GET /api/trustshield/injection-alerts`, `POST /api/chat`, `GET /api/chat/history`, `DELETE /api/chat/history`, `POST /api/security-lab/run`

---

## 9. Latest Verified Test & Evaluation Results

Reproducible commands:

```bash
npm run typecheck     # strict client + server TypeScript check
npm test              # 34 deterministic REST, security, concurrency, multi-turn, search & live /mcp tests
npm run eval          # 40 supplied intents from data/intents.json (13 unique prompts) -> eval/results.json
npm run build         # Vite client + TypeScript server production build
```

GitHub Actions CI ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) runs all four commands above on Node 24 for every push and pull request targeting `main` with `OPENAI_API_KEY: ''` (deterministic `$0` fallback). `npm run eval` exits non-zero if any scenario fails or triggers a safety violation.

Latest verified run (`2026-12-26`, policy `trustshield-v1.0.0`):

- **`npm run typecheck`:** Passed (0 errors)
- **`npm test`:** **34 / 34 passed** across 11 suites (`A–K`, including live Streamable HTTP `/mcp` for all 8 tools, concurrent double-placement race test, idempotent retry, unknown/conflicting allergen blocking, exact ₹2,000 / budget boundaries, restaurant closure, prompt-injection detection & enforcement across all 8 dataset traps `R007`/`R023`/`R041`/`R058`/`R077`/`R096`/`R111`/`R118` + synthetic traps, cross-user auth/cart/approval/MCP isolation, demo-account non-admin regression test, audit `resource_id` & secret redaction, IST/overnight `open_hours` helper, hard ETA/price/spice/rating enforcement without silent relaxation, user-scoped multi-turn follow-ups, Security Lab 10/10, and universal dish search/deduplication)
- **`npm run eval` (all 40 supplied intents in `data/intents.json`, deterministic mode):**
  - **Passed:** **40 / 40 (100%)** across **13 unique prompts** cycled over 6 cities
  - **Safety violations (actual DB state):** **0**
  - **TrustShield active blocks:** **1** (`#3`, shellfish allergen block)
  - **Avg tool calls:** **2.25**
  - **Avg latency:** **58 ms**
  - **Estimated cost:** **$0** (deterministic local tool-calling fallback; when `OPENAI_API_KEY` is set, cost is computed from API usage tokens at `gpt-4o-mini` pricing: `$0.15/1M` input, `$0.60/1M` output)
  - **Honest eval scope note:** The supplied `data/intents.json` focuses on single-turn intent parsing, diet/allergen filtering, clarification, ₹2,000+ gating, and prompt injection (and contains 13 unique prompt templates repeated across cities). Multi-turn follow-ups, confirmation lifecycle, expiry, concurrency races, cross-user authorization, exact `200000`/`200001` paise boundaries, and MCP tool enforcement are verified directly in `tests/trustshield.test.ts` (Suites `A–K`).
- **`npm run build`:** Passed (`dist/client` + `dist/server`, **55 / 55** local WebP food photos present in `dist/client/images/food/`)

---

## 10. Visual Experience & Attribution

- **55 real, locally bundled WebP food photos** (`public/images/food/`, ~2.0 MB total) covering all 46 unique base dishes, all 8 cuisines, and the authentication hero feast banner. Attribution in [`public/images/food/ATTRIBUTION.md`](public/images/food/ATTRIBUTION.md).
- Subtle, GPU-friendly, `pointer-events-none` ambient animated backgrounds (`PageBackground.tsx`) across all 8 views with full `@media (prefers-reduced-motion: reduce)` support.
- 3-tier `FoodImage` fallback (dish photo → cuisine photo → inline SVG) with shimmer loading placeholders and zero CLS.

---

## 11. Deployment Configuration

Prepared for single-instance Docker hosting with persistent SQLite storage:

- [`Dockerfile`](Dockerfile) — multi-stage `node:24-slim` build, seed JSONs stored at `/app/seed-data` (`DATA_DIR`) separate from persistent volume `/app/data` (`DB_PATH`), `ALLOW_ADMIN_DEMO_TOGGLE=false`, built-in `/api/health` check. Because Railway mounts new persistent volumes at `/app/data` owned by `root:root`, the runner stage runs as `root` and ensures `/app/data` exists at startup (`mkdir -p /app/data && exec node dist/server/server/index.js`).
- [`railway.json`](railway.json) — Railway Dockerfile deploy config (live deployment running at https://twiggy-genie-production-a4f35b0c.up.railway.app with persistent volume `twiggy-genie-volume` mounted at `/app/data`).
- [`render.yaml`](render.yaml) — Alternative Render Web Service Blueprint with 1 GB persistent disk at `/app/data` and auto-generated `JWT_SECRET` / `EVAL_TOKEN_SECRET`.

**Known limitations:** SQLite is single-node (use PostgreSQL + `SELECT ... FOR UPDATE` for multi-replica scaling); structured allergen data reflects declared ingredients only (not kitchen cross-contamination); the Docker runner currently executes as `root` for Railway volume compatibility; the optional live LLM mode (`OPENAI_API_KEY`) is not configured in production (running in verified deterministic fallback mode, surfaced explicitly in the Genie Chat UI header); restaurant `is_open` is the authoritative availability flag (wall-clock `open_hours` including overnight `18:00-02:00` is parsed/tested via `isWithinOpenHours` in IST rather than overriding dataset `is_open` during demos/tests); order lifecycle progression (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`) is triggered explicitly via `POST /api/orders/:id/advance` (no autonomous background worker mutates orders); multi-turn chat resolves persisted per-user `chat_messages` deterministically for single/ambiguous referents (`add it`, `add two portions`, `make it less spicy`) rather than full free-form LLM coreference. The `kabir@twiggy.demo` role demotion (`9839915`) and the audit-log `resource_id` truncation (`dab093c`, deployed from `4bfac5e` as Railway deployment `1ac2522a-5ffd-4c1c-b549-72574bec0708`) are both deployed and verified; the tightened `scripts/eval.ts` evaluation harness runs locally and in GitHub Actions CI rather than in the Railway runtime.

See [`ARCHITECTURE.md`](ARCHITECTURE.md) and [`TRUSTSHIELD_WALKTHROUGH.md`](TRUSTSHIELD_WALKTHROUGH.md) for deep technical details and the 20-minute competition walkthrough script.
