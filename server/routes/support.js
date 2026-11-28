// Optional "support the app" tip. One-time Stripe Checkout payment, no subscription, no account.
import { Router } from 'express';
import Stripe from 'stripe';

const router = Router();
const stripe = process.env.STRIPE_SECRET_KEY ? new Stripe(process.env.STRIPE_SECRET_KEY) : null;
const ORIGIN = (process.env.CLIENT_ORIGIN || 'https://www.collectrbrief.com').split(',')[0].trim().replace(/\/$/, '');

// Light in-memory throttle: 10 checkout sessions per IP per hour.
const hits = new Map();
function throttled(ip) {
  const now = Date.now();
  const recent = (hits.get(ip) || []).filter((t) => now - t < 3600_000);
  recent.push(now);
  hits.set(ip, recent);
  if (hits.size > 5000) for (const [k, v] of hits) if (!v.some((t) => now - t < 3600_000)) hits.delete(k);
  return recent.length > 10;
}

router.post('/', async (req, res) => {
  const ip = String(req.headers['x-forwarded-for'] || req.ip || '').split(',')[0].trim();
  if (throttled(ip)) return res.status(429).json({ error: 'Too many requests, try again later' });
  if (!stripe) return res.status(503).json({ error: 'Tips are temporarily unavailable' });
  const amount = Math.round(Number(req.body?.amount));
  if (!Number.isFinite(amount) || amount < 1 || amount > 500) {
    return res.status(400).json({ error: 'Amount must be between $1 and $500' });
  }
  try {
    const session = await stripe.checkout.sessions.create({
      mode: 'payment',
      submit_type: 'donate',
      line_items: [{
        quantity: 1,
        price_data: {
          currency: 'usd',
          unit_amount: amount * 100,
          product_data: { name: 'Support CollectrBrief (optional tip)' },
        },
      }],
      metadata: { kind: 'app_tip' },
      success_url: `${ORIGIN}/app?thanks=1`,
      cancel_url: `${ORIGIN}/app#support`,
    });
    res.json({ url: session.url });
  } catch (err) {
    console.error('[support]', err.message);
    res.status(500).json({ error: 'Could not start checkout' });
  }
});

export default router;
