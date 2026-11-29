# CollectrBrief audit — NVIDIA Nemotron 3 Ultra 550B (2026-11-28)

## Verification notes (added after checking the claims against the code and live site)
- #2 / #17 CAN-SPAM address: FALSE POSITIVE. COMPANY_MAILING_ADDRESS is set on Render (verified earlier).
- #5 PWA start_url auth: FALSE POSITIVE. Dashboard.jsx saves id/token to localStorage (cb_auth) and redirects on launch.
- #3 Webhook dedupe table: minor. Creation is memoised and idempotent; moving it to startup is tidy-up only.
- #4 / #7 Rate limiting: PARTLY TRUE. Only /api/support and public lookups have in-memory limits. Cloudflare rate-limit rules are the free fix; Redis is unnecessary at this scale.
- #1 Soft-404: TRUE (unknown routes return HTTP 200). Low real impact: sitemap lists real URLs only and NotFound is noindex.
- #6 No CSP on the HTML shell: TRUE (API has helmet; static host does not). Can be set with a Cloudflare Transform Rule.
- #8 Referral double-grant: plausible, unverified.
- #9 SW cache version static: TRUE.
- #10 No prerender: TRUE for non-Google crawlers and social previews.
- #13-#20: generic hygiene, low priority.

## Raw model output
**RANKED FINDINGS**

---

### 1. Soft-404 on every unknown route (Critical, SEO/Indexing)
**Evidence:** `GET /nonexistent-xyz → 200 text/html 3446B` (identical to `/`). `NotFound.jsx` sets `noindex` client-side only; raw HTML returns 200 with app shell.  
**Fix:** Configure Render/Cloudflare to return 404 for non-asset, non-API paths *before* falling back to `index.html`, or add a Cloudflare Worker/Render rewrite that serves a static 404.html for unmatched routes.

### 2. CAN-SPAM violation: placeholder physical address in all emails (Critical, Legal/Email)
**Evidence:** `emailer.js:22` `const COMPANY_ADDRESS = process.env.COMPANY_MAILING_ADDRESS || '[TODO: add CAN-SPAM-compliant mailing address]';` — footer injected into every commercial email.  
**Fix:** Set `COMPANY_MAILING_ADDRESS` in Render env vars to a real street address/PO box/commercial mail agency. Deploy immediately.

### 3. Stripe webhook dedupe table created on first request (Critical, Reliability)
**Evidence:** `webhooks.js:18-22` `ensureDedupe()` runs `CREATE TABLE IF NOT EXISTS` lazily; concurrent webhooks can race, and a failed migration drops the event (500 → Stripe retry).  
**Fix:** Move `stripe_events` table creation to `runMigrations()` in `db/index.js` so it runs once at startup.

### 4. No rate limiting on `/api/subscribers`, `/api/admin`, `/api/alerts`, `/api/webhooks` (High, Security)
**Evidence:** Only `/api/support` has a throttle (`support.js:10-22`). All other API routes accept unlimited requests. `admin` returns 403 without auth but no brute-force protection.  
**Fix:** Add `express-rate-limit` with a Redis store (e.g., `@rate-limiter-flexible/redis`) on all API routers; apply stricter limits on auth-sensitive endpoints.

### 5. PWA `start_url` points to `/dashboard` (likely auth-gated) (High, PWA/Mobile)
**Evidence:** `manifest.webmanifest:8` `"start_url": "/dashboard?source=pwa"`. Dashboard requires login; installed PWA will open to a redirect loop or blank shell.  
**Fix:** Change `start_url` to `"/app?source=pwa"` (public install page) or `"/"`; handle auth state inside the app after load.

### 6. No Content-Security-Policy on HTML responses (High, Security)
**Evidence:** `HEADERS /` shows no `content-security-policy`; only API responses have CSP. SPA loads scripts/styles from `/assets/*` and self-hosted fonts.  
**Fix:** Add Helmet CSP middleware for non-API routes: `script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self' https://api.resend.com https://api.stripe.com; frame-src https://js.stripe.com;`.

### 7. In-memory rate limiter not persistent/distributed (High, Security/Reliability)
**Evidence:** `support.js:10-22` uses a process-local `Map`; resets on deploy/cold-start, ineffective across multiple Render instances.  
**Fix:** Replace with Redis-backed limiter (same as #4) or Cloudflare Rate Limiting rule on `/api/support`.

### 8. Referral credit double-grant risk if DB flag update fails after Stripe success (High, Payments/Logic)
**Evidence:** `webhooks.js:58-73` Stripe balance transaction uses idempotency key, but `referral_credited` flag updated *after* Stripe call. If DB fails, webhook retry (after 24h idempotency expiry) could re-grant.  
**Fix:** Set `referral_credited = TRUE` *before* Stripe call inside a DB transaction, or use a separate idempotency table with longer TTL.

### 9. Service worker version static (`cb-v1`), no update notification (Medium, PWA/Reliability)
**Evidence:** `sw.js:2` `const VERSION = 'cb-v1'`; no version bump on deploy, no `skipWaiting`/`clients.claim` user prompt.  
**Fix:** Generate VERSION from Vite build hash (e.g., `import.meta.env.VITE_APP_VERSION`), add `registration.update()` check in `main.jsx` with toast prompting reload.

### 10. No prerendering/SSG for content pages (`/sample`, `/trending`, `/market/*`) (Medium, SEO)
**Evidence:** All routes serve same 3.4KB shell; `/sample` 11.7KB, `/trending` 9.4KB, `/market/pokemon` 9.7KB — content rendered client-side only. Googlebot renders JS but other crawlers (Bing, social) may not.  
**Fix:** Add Vite SSG plugin (`vite-ssg` or `prerender-spa-plugin`) to generate static HTML for all sitemap URLs at build time.

### 11. Sitemap missing `<lastmod>`, no sitemap index (Medium, SEO)
**Evidence:** `sitemap-content.xml` only has `<changefreq>`/`<priority>`; no `<lastmod>`. `sitemap.xml` not shown but likely index.  
**Fix:** Add `<lastmod>` with ISO date from content timestamps; ensure `sitemap.xml` lists all sitemaps.

### 12. PWA missing iOS splash screens, `apple-touch-icon` only one size (Medium, PWA/Mobile)
**Evidence:** Manifest has no `screenshots` or `apple` splash links; only `/apple-touch-icon.png` (4122B) served.  
**Fix:** Generate splash images for iPhone/iPad sizes, add `<link rel="apple-touch-startup-image" href="…" media="…">` in `index.html`.

### 13. No automated tests, no CI/CD visible (Medium, Code Quality)
**Evidence:** Source shows no test files, no GitHub Actions/GitLab CI config. `render.yaml` only defines service.  
**Fix:** Add Vitest/Playwright tests, GitHub Actions workflow for lint/typecheck/test/deploy.

### 14. Database migrations block startup; no locking (Medium, Reliability)
**Evidence:** `server/index.js:33` `await runMigrations()` before `app.listen()`. Long migrations delay health checks; concurrent deploys could race.  
**Fix:** Run migrations as a separate Render **preDeploy** command; use advisory locks in migration script.

### 15. Jobs scheduled in-process (node-cron) — duplicate runs if scaled (Medium, Reliability)
**Evidence:** `server/index.js:35-37` `scheduleBriefJob()`, `scheduleTrialNudgeJob()`, `scheduleSnapshotJob()` called on startup. Render may run multiple instances.  
**Fix:** Move cron jobs to a separate Render **Cron Job** service or use `pg_cron`/`pg_boss` with leader election.

### 16. No `security.txt`, no `humans.txt` (Low, Security/Operations)
**Evidence:** Not present in probes.  
**Fix:** Add `/.well-known/security.txt` with contact/expires; optional `humans.txt`.

### 17. `COMPANY_MAILING_ADDRESS` TODO still in code (Low, Code Quality)
**Evidence:** `emailer.js:22` and `render.yaml:22` `sync: false` — env var not set.  
**Fix:** Set real address in Render dashboard; remove fallback placeholder.

### 18. No TypeScript, no linting config (Low, Code Quality)
**Evidence:** All `.js`/`.jsx`; no `tsconfig.json`, `.eslintrc`, `prettierrc`.  
**Fix:** Migrate to TypeScript; add ESLint + Prettier + Husky pre-commit.

### 19. Console logging in production webhook handler (Low, Observability)
**Evidence:** `webhooks.js:30, 40, 55, 71, 85` `console.log/console.error` — no structured logging, no log aggregation.  
**Fix:** Use `pino` or `winston` with JSON output; ship to Loki/Datadog.

### 20. Stripe webhook returns 503 when Stripe not configured (Low, Reliability)
**Evidence:** `webhooks.js:27-30` returns 503 if `!stripe`. Stripe will retry indefinitely.  
**Fix:** Return 200 with `{received: true}` but log alert; or fail fast at deploy if `STRIPE_SECRET_KEY` missing.

---

**TOP‑5 PRIORITY FIXES**

1. **Soft-404 / SPA indexing** — Configure edge (Cloudflare Worker or Render rewrite) to serve a real 404 status for non-asset, non-API paths.  
2. **CAN-SPAM physical address** — Set `COMPANY_MAILING_ADDRESS` in Render env vars today; redeploy.  
3. **Stripe webhook dedupe migration** — Move `stripe_events` table creation to `runMigrations()` startup script.  
4. **API rate limiting** — Deploy Redis-backed `express-rate-limit` on all `/api/*` routes (especially `/api/subscribers`, `/api/admin`, `/api/webhooks`).  
5. **PWA `start_url` auth gate** — Change manifest `start_url` to `"/app?source=pwa"` (public page) and handle auth redirect inside the app.
## Fix status (2026-11-29)
- #1 Soft-404: build now writes one HTML file per route plus `404.html` (client/scripts/prerender.mjs). The Render catch-all rewrite was replaced by one rewrite per route, so unknown URLs return HTTP 404 with the custom page.
- #3 Dedupe table: `stripe_events` is created by db/schema.sql at startup.
- #4 Rate limiting: in server/utils/rateLimit.js; 429 path covered by `node scripts/test-rate-limit.mjs` (server/). Retry-After now reports the real wait.
- #8 Referral double-grant: `referral_credited` is claimed atomically before the Stripe call.
- #10 Prerender: the 7 public pages ship rendered HTML and their own title/description/canonical/OG tags.
- #11 Sitemap: `<lastmod>` on both sitemaps; client sitemap.xml is generated from the route list.
- #16 security.txt added.
- Not done: #12 iOS splash screens, #13-#15 and #18-#20 (tests/CI, migrations as pre-deploy, cron service, TypeScript, structured logging, webhook 503).
