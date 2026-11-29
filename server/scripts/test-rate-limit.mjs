// scripts/test-rate-limit.mjs — exercises the API rate limits over real HTTP (no DB needed).
// Run: node scripts/test-rate-limit.mjs
import express from 'express';
import { applyApiLimits } from '../utils/rateLimit.js';

const app = express();
app.set('trust proxy', 1);
applyApiLimits(app, { api: { windowMs: 2000, max: 5 }, write: { windowMs: 2000, max: 2 } });
app.all('/api/*', (req, res) => res.json({ ok: true }));
app.get('/health', (req, res) => res.json({ ok: true }));

const server = app.listen(0);
const base = `http://127.0.0.1:${server.address().port}`;
const hit = async (path, opts = {}) => {
  const r = await fetch(base + path, opts);
  return { status: r.status, retryAfter: r.headers.get('retry-after') };
};
const as = (ip) => ({ headers: { 'x-forwarded-for': ip } });

let failed = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`); if (!ok) failed++; };

// 1. General limit: 5 allowed, 6th is 429 with Retry-After.
const gets = [];
for (let i = 0; i < 6; i++) gets.push(await hit('/api/config', as('1.1.1.1')));
check('first 5 GETs allowed', gets.slice(0, 5).every((r) => r.status === 200), gets.map((r) => r.status).join(','));
check('6th GET is 429', gets[5].status === 429);
check('429 carries Retry-After (1-2s)', ['1', '2'].includes(gets[5].retryAfter), `Retry-After=${gets[5].retryAfter}`);

// 2. Limits are per IP.
check('a different IP is not limited', (await hit('/api/config', as('2.2.2.2'))).status === 200);

// 3. POST limit: 2 allowed, 3rd is 429.
const posts = [];
for (let i = 0; i < 3; i++) posts.push(await hit('/api/subscribers', { method: 'POST', ...as('3.3.3.3') }));
check('POST limit: 2 allowed then 429', posts.map((r) => r.status).join(',') === '200,200,429', posts.map((r) => r.status).join(','));

// 4. Stripe webhooks are exempt from both limits.
const hooks = [];
for (let i = 0; i < 8; i++) hooks.push(await hit('/api/webhooks/stripe', { method: 'POST', ...as('4.4.4.4') }));
check('webhooks exempt', hooks.every((r) => r.status === 200), hooks.map((r) => r.status).join(','));

// 5. Admin POSTs are exempt from the POST limit (still under the general limit).
const admin = [];
for (let i = 0; i < 4; i++) admin.push(await hit('/api/admin/x', { method: 'POST', ...as('5.5.5.5') }));
check('admin POSTs exempt from POST limit', admin.every((r) => r.status === 200), admin.map((r) => r.status).join(','));

// 6. Non-API routes are not limited.
const health = [];
for (let i = 0; i < 8; i++) health.push(await hit('/health', as('1.1.1.1')));
check('/health not limited', health.every((r) => r.status === 200));

// 7. The window expires.
await new Promise((r) => setTimeout(r, 2100));
check('limit resets after the window', (await hit('/api/config', as('1.1.1.1'))).status === 200);

server.close();
console.log(failed ? `\n${failed} check(s) FAILED` : '\nall checks passed');
process.exit(failed ? 1 : 0);
