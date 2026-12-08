# House of Bread — Code Review Findings

**Date:** 2026-12-08  
**Scope:** Architecture consistency, security (auth/permissions/secrets/uploads), auth flows, orders/invoices/data layer, frontend (public + dashboard)  
**Mode:** Read-only review — no code changes in this pass

---

## 1. Executive summary

1. **Authorization is client-declared, not route-bound.** Global middleware accepts any `Permission` / `X-Permission` header value the user already holds. Customers seed with `create.order` (and profile perms), so they can authorize admin-only mutating APIs that do not re-check a specific permission in the controller.
2. **Order delete and several finance mutations lack controller-level AuthZ and ownership checks** (`mark-paid`, `DELETE /orders/:id`, invoice generate/pay/void, collections process/downgrade, standing-order generate).
3. **Credit balance can leak:** wholesale credit orders increment `creditBalance` on place; hard-delete and invoice void do not unwind that balance (payment path does). Soft cancel (`status=cancelled`) also skips unwind.
4. **Auth session model is dual-path** (httpOnly cookie + JWT in JSON/`sessionStorage` Bearer) with short JWT TTL (`15m`), unused `SESSION_TTL_DAYS`, and leftover `debugger` statements on live auth paths.
5. **Frontend dashboard protection is client-only** (no Next.js middleware); API remains the real gate — which makes backend AuthZ gaps especially dangerous.

---

## 2. Findings

| ID | Area | Severity | Summary | Evidence | Suggested fix direction |
|----|------|----------|---------|----------|-------------------------|
| F01 | Security / AuthZ | **Critical** | Middleware only verifies “user has the permission named in the request header,” not “this route requires permission X.” Any authenticated user with ≥1 permission (all customers have `create.order`) can call non–auth-only routes by sending that header. | [`authorization.middleware.ts`](../backend/src/shared/middleware/authorization.middleware.ts) L50–57; customer keys in [`ensure-admin.ts`](../backend/src/bootstrap/ensure-admin.ts) L61 | Replace with route→permission map (or `requirePermission('…')` on each route). Stop trusting client-chosen permission strings as the capability gate. |
| F02 | Security / Orders | **Critical** | `DELETE /api/orders/:id` and `POST …/mark-paid` have no controller AuthZ, ownership, or staff-role checks. Combined with F01, any customer can delete arbitrary orders or mark prepaid orders paid. | [`order.controller.ts`](../backend/src/modules/orders/order.controller.ts) L115–137; [`order.routes.ts`](../backend/src/modules/orders/order.routes.ts) | Require staff perms (e.g. `view.orders` / dedicated `mark.paid`); enforce ownership or staff for delete; prefer soft cancel over hard delete. |
| F03 | Security / Invoices & collections | **Critical** | Invoice generate / record payment / void and collections process / resolve / downgrade only check `req.auth` in controllers — no specific permission. Standing-order **generate** has no auth check in controller at all. | [`invoice.controller.ts`](../backend/src/modules/invoices/invoice.controller.ts) L30–48, L114–153; [`collection.controller.ts`](../backend/src/modules/collections/collection.controller.ts); [`standingOrder.controller.ts`](../backend/src/modules/standing-orders/standingOrder.controller.ts) L105–116 | Bind each route to `create.invoice`, `record.payment`, `manage.collections`, `manage.standing_orders` server-side. |
| F04 | Data / Credit | **Critical** | Credit wholesale `placeOrder` increments `creditBalance`. `cancelOrder` → `deleteOrderById` hard-deletes with **no** credit decrement. `voidInvoice` sets status void with **no** credit unwind. Soft cancel via status also leaves balance. | [`order.service.ts`](../backend/src/modules/orders/order.service.ts) L194–207, L306–308; [`order.repository.ts`](../backend/src/modules/orders/order.repository.ts) L137–139; [`invoice.service.ts`](../backend/src/modules/invoices/invoice.service.ts) L269–279; payment path correctly decrements in [`invoice.repository.ts`](../backend/src/modules/invoices/invoice.repository.ts) L158–168 | On cancel/void/delete of credit-linked orders/invoices, decrement unused credit in the same transaction; define whether void restores full invoice subtotal to available credit. |
| F05 | Auth / Google | **High** | Google sign-in links an existing password account by email match and upserts `OAuthAccount` without proving password ownership. | [`google-auth.service.ts`](../backend/src/modules/authentication/google-auth.service.ts) L86–145 | Require explicit account linking when password user exists; or only auto-link if `emailVerifiedAt` was already set via your own flow and Google `email_verified`. Document threat model. |
| F06 | Auth / Rate limit | **High** | Register / verify / resend / email-change are rate-limited; **login, Google auth, and `POST /api/messages` are not**. | [`auth.controller.ts`](../backend/src/modules/authentication/auth.controller.ts) login/google; [`rate-limit.ts`](../backend/src/shared/lib/rate-limit.ts); messages public in authorization middleware | Add IP (+ email) rate limits on login/Google; rate-limit contact messages. |
| F07 | Auth / Session | **High** | JWT returned in JSON and stored in `sessionStorage` (`hob.session`) as Bearer fallback — XSS-readable. Cookie has no `Max-Age` while JWT defaults to `15m`. `SESSION_TTL_DAYS` is loaded but unused. Logout clears cookie only (client must clear storage). | [`auth.controller.ts`](../backend/src/modules/authentication/auth.controller.ts) L29–37, L52–53; [`api.ts`](../frontend/src/lib/api.ts); [`env.ts`](../backend/src/config/env.ts) L70–73 | Prefer cookie-only sessions under same-origin rewrite; if Bearer needed, shorten exposure and align cookie Max-Age with JWT; wire or remove `SESSION_TTL_DAYS`. |
| F08 | Auth / Email change | **Medium** | Confirm email change updates DB email but does not revoke outstanding JWTs (old `email` claim remains until expiry). Client is told to sign in again; old Bearer still works. | [`email-change.service.ts`](../backend/src/modules/authentication/email-change.service.ts) L59–78; [`auth.controller.ts`](../backend/src/modules/authentication/auth.controller.ts) L147–151 | Version sessions / token blacklist / bump `tokenVersion` on user and embed in JWT. |
| F09 | Security / Uploads | **Medium** | Business-account uploads allowlist MIME types only (no magic-byte check). Files on disk under `backend/uploads`. Download AuthZ looks sound (owner or `view.business_accounts`). No `express.static` of uploads found (good). | [`businessAccount.upload.ts`](../backend/src/modules/business-accounts/businessAccount.upload.ts); [`businessAccount.controller.ts`](../backend/src/modules/business-accounts/businessAccount.controller.ts) L107–128 | Validate file signatures; ensure host never serves `/uploads` publicly; clean orphan files on failed register. |
| F10 | Security / Hygiene | **Medium** | `debugger` statements on auth hot paths. Default bootstrap password `change-me-now`. Prod JWT secret checks are good. `.env` / `.env.local` exist locally (gitignored — verify never committed). Frontend `next.config.ts` hardcodes a default hosted backend URL. | [`auth.controller.ts`](../backend/src/modules/authentication/auth.controller.ts) L93; [`google-auth.service.ts`](../backend/src/modules/authentication/google-auth.service.ts) L20; [`email-verification.service.ts`](../backend/src/modules/authentication/email-verification.service.ts); [`env.ts`](../backend/src/config/env.ts) L72; [`next.config.ts`](../frontend/next.config.ts) L5–7 | Remove all `debugger`s; fail bootstrap if default password in production; require env for backend URL in production builds. |
| F11 | Auth / UX gap | **Medium** | “Forgot password?” UI exists but only shows “not available yet.” No reset API. | [`account/page.tsx`](../frontend/src/app/(auth)/account/page.tsx) ~552 | Hide control until implemented, or implement tokenized reset with rate limits. |
| F12 | Architecture | **Medium** | Public-route lists duplicated: prefix list in `auth.middleware` vs regex list in `authorization.middleware` — drift risk (e.g. public GETs for products only fully gated in authorization layer). | [`auth.middleware.ts`](../backend/src/modules/authentication/auth.middleware.ts) L17–28; [`authorization.middleware.ts`](../backend/src/shared/middleware/authorization.middleware.ts) L3–21 | Single shared route policy module imported by both. |
| F13 | Architecture | **Low** | Module pattern inconsistent: full mapper stack on commerce CMS modules; orders/messages/users/roles/permissions/settings lack mappers; testimonials/health skip validators. Auth is a multi-service subdomain (acceptable but sprawling). `placeOrder` uses `prisma.$transaction` directly; repository `createOrder` helpers unused by happy path. | `backend/src/modules/*` | Document canonical layout; add order mapper or accept Prisma shape project-wide; route writes through repository. |
| F14 | Architecture / Deps | **Low** | Frontend `package.json` still declares unused `drizzle-orm`, `drizzle-kit`, `pg`, `express`, `cookie-parser`, `cors`, `jsonwebtoken` (no `src` imports). Backend has `migrations-drizzle-archive/`. Dead `buildApiUrl` / `NEXT_PUBLIC_API_BASE_URL`. | [`frontend/package.json`](../frontend/package.json); [`api.ts`](../frontend/src/lib/api.ts) L63–67 | Remove dead deps and helpers; keep Prisma-only story clear in README. |
| F15 | Frontend / AuthZ UX | **Medium** | Dashboard `(protected)/layout.tsx` gates via client `useEffect` → `/api/auth/me` only. No `middleware.ts`. Deep links briefly render null then redirect; API must enforce AuthZ (currently weak — F01–F03). Dual login: `/account` and `/dashboard/login`. | [`layout.tsx`](../frontend/src/app/dashboard/(protected)/layout.tsx); no `frontend/src/middleware.ts` | Add Next middleware cookie check for `/dashboard`; consolidate login to one route. |
| F16 | Frontend / API client | **Low** | Mixed `apiFetch` vs raw `fetch(apiUrl…, withPermission…)`. Sidebar/permission strings must stay manually aligned with backend seeds. | Dashboard pages under `frontend/src/app/dashboard/(protected)/` | Standardize on `apiFetch` + `withPermission`; optionally generate permission constants shared with backend. |
| F17 | Frontend / Catalog | **Low** | Public pages mix API products (`lib/products.ts` + fallbacks) with static `data/products.ts` for gallery/contact/categories — stale-content risk if CMS diverges. | [`data/products.ts`](../frontend/src/data/products.ts); public pages | Prefer API (or settings) for contact/categories; keep static only as true offline fallback. |
| F18 | AuthZ consistency | **Medium** | Some controllers correctly re-check perms (orders list/get/update; BA document download; invoice list admin). Others do not — uneven defense in depth. Invoice `canAdminListAll` also treats raw header equality as admin (`requestedPermission === "create.invoice"`), redundant/confusing with F01. | [`order.controller.ts`](../backend/src/modules/orders/order.controller.ts); [`invoice.controller.ts`](../backend/src/modules/invoices/invoice.controller.ts) L21–27 | After F01 fix, use `req.permissions.includes(...)` only; never treat header string as authority. |
| F19 | Data / Naming | **Low** | `cancelOrder` hard-deletes; status pipeline also supports `cancelled`. Operators/API consumers can confuse soft vs hard cancel. | [`order.service.ts`](../backend/src/modules/orders/order.service.ts) L81–88, L306–308 | Rename delete endpoint; implement soft cancel with credit unwind. |
| F20 | Security / CORS & docs | **Low** | CORS allows `*` if configured; Swagger/OpenAPI mounted publicly (`/docs`, `/openapi.json`) — acceptable for many apps, but exposes API surface. | [`app.ts`](../backend/src/app.ts); [`env.ts`](../backend/src/config/env.ts) | Disallow `*` with `credentials: true` in prod; protect `/docs` in production. |

---

## 3. Prioritized fix backlog

Ordered by severity then blast radius. **Do not start coding until this backlog is approved.**

### P0 — ship blockers

1. **Fix authorization model (F01)** — Route-bound permissions (map or per-route middleware). Remove client-chosen permission as the sole gate.
2. **Lock mutating finance/order routes (F02, F03)** — Explicit staff permissions + ownership where needed on mark-paid, delete, invoice generate/pay/void, collections, standing-order generate.
3. **Credit unwind (F04)** — Transactional decrement on order cancel/delete and invoice void (and soft cancel).

### P1 — high

4. **Login / Google / contact rate limits (F06)**  
5. **Google account-linking policy (F05)**  
6. **Session hardening (F07)** — Cookie Max-Age, reduce Bearer exposure, remove or use `SESSION_TTL_DAYS`  
7. **Remove `debugger` + bootstrap/default secret hygiene (F10)**  
8. **Email-change session invalidation (F08)**

### P2 — medium

9. **Unify public-route policy (F12)**  
10. **Dashboard Next middleware + single login entry (F15)**  
11. **Upload content sniffing / orphan cleanup (F09)**  
12. **Forgot-password UX or implementation (F11)**  
13. **Clean invoice admin permission helpers (F18)**

### P3 — consistency / hygiene

14. Module mappers / repository usage (F13, F19)  
15. Remove dead frontend deps and `buildApiUrl` (F14, F16)  
16. Catalog source-of-truth cleanup (F17)  
17. Prod CORS/`/docs` lockdown (F20)

---

## 4. Consistency recommendations (non-blocking)

- Treat `routes → controller → service → repository → validator (+ mapper when DTO snake_case)` as the documented standard; note intentional exceptions (health, auth subdomain).
- Prefer server-side reprice pattern already used in `placeOrder` (good); stop accepting unused client `total`/`price` in the public contract or document them as ignored.
- Keep permission keys in one shared constants module consumed by backend seeds, middleware map, and frontend `sidebar.config` / `withPermission` calls.
- Auth tests exist for PBKDF2, email tokens, rate-limit buckets — extend with authorization-middleware and Google-link regression tests after P0/P1 fixes.

---

## 5. What looked solid

- Password hashing: PBKDF2-SHA256 at 600k iterations with legacy rehash path ([`shared/lib/auth.ts`](../backend/src/shared/lib/auth.ts)).
- Session JWT `typ: "session"` rejection of other tokens.
- Email registration: pending registration + hashed single-use tokens; anti-enumeration messaging on register/resend.
- Order placement: server-side product lookup and pricing; wholesale credit capacity checks before commit.
- Invoice payment path decrements credit correctly.
- Business document download checks owner vs admin.
- Production JWT secret validation (≥32 chars, rejects `dev-secret-change-me`).
- Verify-page `Referrer-Policy: no-referrer` headers in Next config.
- `.env*` entries present in `.gitignore`.

---

## 6. Suggested next step

Approve P0 items (F01–F04), then implement in Agent mode in that order: authorization map → controller guards → credit unwind, with regression tests for “customer cannot mark-paid / delete others’ orders / void invoices.”
