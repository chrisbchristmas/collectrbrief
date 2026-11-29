// utils/rateLimit.js — lightweight per-IP sliding-window rate limiter (in memory).
// Fine for a single Render instance; state resets on deploy/restart.
export function rateLimit({ windowMs, max }) {
  const hits = new Map(); // ip -> ascending timestamps inside the window
  setInterval(() => {
    const cut = Date.now() - windowMs;
    for (const [k, v] of hits) if (v[v.length - 1] < cut) hits.delete(k);
  }, windowMs).unref();

  return (req, res, next) => {
    const now = Date.now();
    const arr = (hits.get(req.ip) || []).filter((t) => now - t < windowMs);
    if (arr.length >= max) {
      hits.set(req.ip, arr);
      // Seconds until the oldest counted request leaves the window.
      res.set('Retry-After', String(Math.max(1, Math.ceil((arr[0] + windowMs - now) / 1000))));
      return res.status(429).json({ error: 'Too many requests, please slow down.' });
    }
    arr.push(now);
    hits.set(req.ip, arr);
    next();
  };
}

// Mounts the API limits on an Express app:
//   - every /api request: 600 per 15 minutes per IP
//   - POSTs: additionally 40 per hour per IP
// Stripe webhooks are exempt from both (Stripe retries from shared IPs); admin calls are exempt from the POST limit.
export function applyApiLimits(app, { api = { windowMs: 15 * 60 * 1000, max: 600 }, write = { windowMs: 60 * 60 * 1000, max: 40 } } = {}) {
  const apiLimiter = rateLimit(api);
  const writeLimiter = rateLimit(write);
  app.use('/api', (req, res, next) => (req.path.startsWith('/webhooks') ? next() : apiLimiter(req, res, next)));
  app.use('/api', (req, res, next) =>
    req.method === 'POST' && !req.path.startsWith('/webhooks') && !req.path.startsWith('/admin')
      ? writeLimiter(req, res, next)
      : next()
  );
}
