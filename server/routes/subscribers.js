// routes/subscribers.js — Subscriber CRUD + Stripe checkout
import { Router } from 'express';
import { query } from '../db/index.js';
import { sendWelcome, sendFreeConfirm, sendManageLink } from '../services/emailer.js';
import { verifyToken } from '../utils/token.js';
import { isPro, maxItems, FREE_MAX_ITEMS, PRO_MAX_ITEMS, clientOrigin, accountLink, dashboardLink } from '../utils/plan.js';
import { stripe, createCheckoutSession, createPortalUrl, pauseSubscriber, resumeSubscriber, annualEnabled, stripeCapabilities } from '../services/billing.js';
import { sendFirstBrief } from '../services/briefEngine.js';
import { notifyOwner } from '../services/ownerAlert.js';

// The free plan costs one email per account per week; the email provider's free tier allows 100 a day.
// New free signups stop at this many active free accounts (paid signups are never capped).
const FREE_PLAN_CAP = Number(process.env.FREE_PLAN_CAP || 60);
async function freePlanFull() {
  const r = await query(
    `SELECT count(*)::int AS n FROM subscribers
     WHERE plan='free' AND subscription_status='active' AND unsubscribed_at IS NULL`
  );
  return r.rows[0].n >= FREE_PLAN_CAP;
}

// One "you already have an account" email per address per hour
const manageLinkSent = new Map();
function manageLinkAllowed(email) {
  const now = Date.now();
  if (manageLinkSent.size > 5000) manageLinkSent.clear();
  if (now - (manageLinkSent.get(email) || 0) < 3600_000) return false;
  manageLinkSent.set(email, now);
  return true;
}

// Magic-link guard: requires ?token=<hmac> (or x-pref-token header) matching the subscriber id
function requireMagicToken(req, res, next) {
  const token = req.query.token || req.headers['x-pref-token'];
  if (!verifyToken(req.params.id, token)) {
    return res.status(403).json({ error: 'Invalid or missing access token' });
  }
  next();
}

const router = Router();

// Per-IP signup throttle (in-memory): max 15 POSTs per hour. Stops Stripe-session / email spam.
const signupHits = new Map();
function signupLimited(ip) {
  const now = Date.now();
  const hits = (signupHits.get(ip) || []).filter(t => now - t < 3600_000);
  hits.push(now);
  signupHits.set(ip, hits);
  if (signupHits.size > 5000) for (const [k, v] of signupHits) if (!v.some(t => now - t < 3600_000)) signupHits.delete(k);
  return hits.length > 15;
}

// POST /api/subscribers — create subscriber, then Stripe checkout (paid) or an email confirmation (free)
// Body: { email, first_name, niche, watchlist, plan?: 'monthly'|'annual'|'free', ref?: <referrer subscriber id> }
router.post('/', async (req, res, next) => {
  try {
    if (signupLimited(req.headers['cf-connecting-ip'] || req.ip)) return res.status(429).json({ error: 'Too many signup attempts. Please try again later.' });
    const { email, first_name, niche, watchlist, plan, ref, age_confirmed } = req.body;
    if (age_confirmed !== true) {
      return res.status(400).json({ error: 'You must confirm you are 13 or older to subscribe' });
    }

    if (!email || !niche || !Array.isArray(watchlist) || watchlist.length === 0) {
      return res.status(400).json({ error: 'email, niche, and watchlist are required' });
    }
    if (typeof email !== 'string' || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      return res.status(400).json({ error: 'Please enter a valid email address' });
    }
    const wantsFree = plan === 'free';
    if (watchlist.length > PRO_MAX_ITEMS) {
      return res.status(400).json({ error: `Maximum ${PRO_MAX_ITEMS} watchlist items` });
    }
    if (wantsFree && watchlist.length > FREE_MAX_ITEMS) {
      return res.status(400).json({ error: `The free plan tracks ${FREE_MAX_ITEMS} item. Remove the others or start the 14-day Pro trial.` });
    }
    const signupPlan = wantsFree ? 'free' : (plan === 'annual' && annualEnabled() ? 'annual' : 'monthly');

    // Validate referrer (must be an existing, distinct subscriber)
    let referrerId = null;
    if (ref && /^[0-9a-f-]{36}$/i.test(ref)) {
      const r = await query(
        `SELECT id FROM subscribers WHERE id=$1 AND unsubscribed_at IS NULL AND email <> $2`,
        [ref, email.toLowerCase().trim()]
      );
      if (r.rows.length > 0) referrerId = r.rows[0].id;
    }

    // Never let an unauthenticated request touch (or learn the id of) a live account, free or paid:
    // the address itself is sent its own manage link instead.
    const cleanEmail = email.toLowerCase().trim();
    const existing = await query(
      `SELECT id, first_name FROM subscribers WHERE email=$1
         AND subscription_status IN ('active','trialing','past_due') AND unsubscribed_at IS NULL`,
      [cleanEmail]
    );
    if (existing.rows.length > 0) {
      if (manageLinkAllowed(cleanEmail)) {
        sendManageLink(cleanEmail, existing.rows[0].first_name, dashboardLink(existing.rows[0].id), existing.rows[0].id)
          .catch(e => console.error('[Signup] manage-link email failed:', e.message));
      }
      return res.status(409).json({ error: 'This email already has an account. We just emailed you a link to manage it.' });
    }

    if (wantsFree && await freePlanFull()) {
      return res.status(409).json({ error: 'The free plan is full right now. The 14-day Pro trial is open — you pay nothing if you cancel before it ends.' });
    }

    // Upsert subscriber (pending until checkout completes or the email is confirmed)
    const result = await query(
      `INSERT INTO subscribers (email, first_name, niche, watchlist, referred_by, subscription_status, signup_plan)
       VALUES ($1, $2, $3, $4, $5, 'pending', $6)
       ON CONFLICT (email) DO UPDATE
         SET first_name = EXCLUDED.first_name,
             niche = EXCLUDED.niche,
             watchlist = EXCLUDED.watchlist,
             referred_by = COALESCE(subscribers.referred_by, EXCLUDED.referred_by),
             subscription_status = 'pending',
             signup_plan = EXCLUDED.signup_plan,
             plan = 'free',
             unsubscribed_at = NULL,
             paused_until = NULL,
             first_brief_sent_at = NULL,
             checkout_reminder_sent_at = NULL,
             updated_at = NOW()
       RETURNING id, email, subscription_status, stripe_customer_id`,
      [cleanEmail, first_name ? String(first_name).slice(0, 100) : null, String(niche).slice(0, 200), JSON.stringify(watchlist), referrerId, signupPlan]
    );

    const subscriber = result.rows[0];

    // Free plan: no card. Confirm the address first (double opt-in), then the first brief goes out.
    if (wantsFree) {
      await sendFreeConfirm(cleanEmail, first_name, accountLink(subscriber.id, 'confirm'));
      return res.json({ subscriberId: subscriber.id, checkoutUrl: null, status: 'confirm_email' });
    }

    // If no Stripe, just welcome them and return
    if (!stripe) {
      await query(`UPDATE subscribers SET subscription_status='trialing' WHERE id=$1 AND subscription_status='pending'`, [subscriber.id]);
      await sendWelcome(cleanEmail, first_name, subscriber.id, { dashUrl: dashboardLink(subscriber.id) });
      sendFirstBrief(subscriber.id);
      return res.json({ subscriberId: subscriber.id, checkoutUrl: null, status: 'active' });
    }

    const session = await createCheckoutSession(subscriber, signupPlan);
    res.json({ subscriberId: subscriber.id, checkoutUrl: session.url });
  } catch (err) {
    next(err);
  }
});

// ---- One-click account links (opened from emails and the dashboard; signed token in the URL) ----

// GET /api/subscribers/:id/confirm?token= — free plan: confirm the email address and start.
// Also the "start free instead" link in the unfinished-checkout reminder.
router.get('/:id/confirm', requireMagicToken, async (req, res, next) => {
  try {
    const origin = clientOrigin();
    const cur = await query(`SELECT id, subscription_status, unsubscribed_at FROM subscribers WHERE id=$1`, [req.params.id]);
    if (cur.rows.length === 0) return res.redirect(303, `${origin}/subscribe`);
    const sub = cur.rows[0];
    if (sub.unsubscribed_at) return res.redirect(303, `${origin}/subscribe`);
    if (sub.subscription_status !== 'pending') return res.redirect(303, dashboardLink(sub.id)); // already confirmed / already a customer
    if (await freePlanFull()) return res.redirect(303, accountLink(sub.id, 'checkout'));

    const done = await query(
      `UPDATE subscribers SET subscription_status='active', plan='free', signup_plan='free', updated_at=NOW()
       WHERE id=$1 AND subscription_status='pending' AND unsubscribed_at IS NULL
       RETURNING email`,
      [sub.id]
    );
    if (done.rows.length > 0) {
      sendFirstBrief(sub.id); // not awaited; never throws
      notifyOwner('New free-plan signup', [`${done.rows[0].email} confirmed their email.`], { throttleMinutes: 0 });
    }
    res.redirect(303, `${origin}/success?plan=free`);
  } catch (err) { next(err); }
});

// GET /api/subscribers/:id/checkout?token=&plan=monthly|annual — start (or resume) the 14-day Pro trial
router.get('/:id/checkout', requireMagicToken, async (req, res, next) => {
  try {
    const cur = await query(
      `SELECT id, email, subscription_status, stripe_customer_id, stripe_subscription_id, signup_plan, unsubscribed_at
       FROM subscribers WHERE id=$1`,
      [req.params.id]
    );
    if (cur.rows.length === 0 || cur.rows[0].unsubscribed_at) return res.redirect(303, `${clientOrigin()}/subscribe`);
    const sub = cur.rows[0];
    if (!stripe) return res.redirect(303, dashboardLink(sub.id));
    // Already has a live subscription: send them to billing rather than charge twice.
    if (sub.stripe_subscription_id && ['active', 'trialing', 'past_due'].includes(sub.subscription_status)) {
      return res.redirect(303, accountLink(sub.id, 'billing'));
    }
    const choice = req.query.plan === 'annual' || (req.query.plan === undefined && sub.signup_plan === 'annual') ? 'annual' : 'monthly';
    const session = await createCheckoutSession(sub, choice);
    res.redirect(303, session.url);
  } catch (err) { next(err); }
});

// GET /api/subscribers/:id/billing?token= — Stripe billing portal: update card, invoices, cancel
router.get('/:id/billing', requireMagicToken, async (req, res, next) => {
  try {
    const cur = await query(`SELECT id, stripe_customer_id FROM subscribers WHERE id=$1`, [req.params.id]);
    if (cur.rows.length === 0) return res.redirect(303, `${clientOrigin()}/subscribe`);
    const sub = cur.rows[0];
    if (!stripe || !sub.stripe_customer_id) return res.redirect(303, dashboardLink(sub.id));
    try {
      res.redirect(303, await createPortalUrl(sub));
    } catch (e) {
      console.error('[Billing] portal failed:', e.message);
      await notifyOwner('Billing portal link failed', [`A customer could not open the billing page.`, `Error: ${e.message}`]);
      res.redirect(303, `${dashboardLink(sub.id)}&billing=unavailable`);
    }
  } catch (err) { next(err); }
});

// POST /api/subscribers/:id/pause?token= — Body: { weeks: 2|4|8 }. No briefs and no charges until then.
router.post('/:id/pause', requireMagicToken, async (req, res, next) => {
  try {
    const weeks = [2, 4, 8].includes(Number(req.body?.weeks)) ? Number(req.body.weeks) : 4;
    const cur = await query(
      `SELECT id, subscription_status, stripe_subscription_id FROM subscribers WHERE id=$1 AND unsubscribed_at IS NULL`,
      [req.params.id]
    );
    if (cur.rows.length === 0) return res.status(404).json({ error: 'Not found' });
    try {
      const until = await pauseSubscriber(cur.rows[0], weeks);
      res.json({ success: true, paused_until: until });
    } catch (e) {
      console.error('[Billing] pause failed:', e.message);
      await notifyOwner('A customer could not pause', [`Subscriber ${req.params.id}`, `Stripe said: ${e.message}`.slice(0, 400)]);
      res.status(502).json({ error: 'Could not pause your billing right now. Please try again in a few minutes.' });
    }
  } catch (err) { next(err); }
});

// POST /api/subscribers/:id/resume?token=
router.post('/:id/resume', requireMagicToken, async (req, res, next) => {
  try {
    const cur = await query(
      `SELECT id, subscription_status, stripe_subscription_id FROM subscribers WHERE id=$1 AND unsubscribed_at IS NULL`,
      [req.params.id]
    );
    if (cur.rows.length === 0) return res.status(404).json({ error: 'Not found' });
    try {
      await resumeSubscriber(cur.rows[0]);
      res.json({ success: true });
    } catch (e) {
      console.error('[Billing] resume failed:', e.message);
      res.status(502).json({ error: 'Could not resume right now. Please try again in a few minutes.' });
    }
  } catch (err) { next(err); }
});

// GET /api/subscribers/:id — get subscriber info (for preferences page, magic-link protected)
router.get('/:id', requireMagicToken, async (req, res, next) => {
  try {
    const result = await query(
      `SELECT id, email, first_name, niche, watchlist, categories, subscription_status, created_at, discord_webhook_url,
              plan, signup_plan, trial_ends_at, paused_until, (stripe_customer_id IS NOT NULL) AS has_billing
       FROM subscribers WHERE id=$1 AND unsubscribed_at IS NULL`,
      [req.params.id]
    );
    if (result.rows.length === 0) return res.status(404).json({ error: 'Not found' });
    const row = result.rows[0];
    const paused = row.paused_until && new Date(row.paused_until) > new Date();
    const caps = await stripeCapabilities();
    const live = ['active', 'trialing'].includes(row.subscription_status);
    res.json({
      ...row,
      paused_until: paused ? row.paused_until : null,
      is_pro: isPro(row),
      max_items: maxItems(row),
      // Pausing a paid account also pauses its charges, which needs Stripe to allow it
      can_pause: live && (!row.has_billing || caps.subscriptions !== false),
      // Signed links the client can send the browser to (the token is the caller's own)
      upgrade_url: isPro(row) && row.has_billing ? null : accountLink(row.id, 'checkout'),
      billing_url: row.has_billing && caps.portal !== false ? accountLink(row.id, 'billing') : null,
    });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/subscribers/:id — update watchlist / preferences (magic-link protected)
router.patch('/:id', requireMagicToken, async (req, res, next) => {
  try {
    const { first_name, niche, watchlist } = req.body;
    const updates = [];
    const values = [];
    let idx = 1;

    if (first_name !== undefined) { updates.push(`first_name=$${idx++}`); values.push(String(first_name).slice(0, 100)); }
    if (niche !== undefined) { updates.push(`niche=$${idx++}`); values.push(String(niche).slice(0, 200)); }
    if (watchlist !== undefined) {
      if (!Array.isArray(watchlist) || watchlist.length > PRO_MAX_ITEMS) {
        return res.status(400).json({ error: 'Invalid watchlist' });
      }
      const me = await query(`SELECT plan, subscription_status FROM subscribers WHERE id=$1`, [req.params.id]);
      const cap = maxItems(me.rows[0]);
      if (watchlist.length > cap) {
        return res.status(400).json({ error: `Your plan tracks ${cap} item${cap === 1 ? '' : 's'}. Upgrade to Pro to track up to ${PRO_MAX_ITEMS}.`, upgrade: true });
      }
      updates.push(`watchlist=$${idx++}`); values.push(JSON.stringify(watchlist));
    }
    if (req.body.categories !== undefined) {
      const cats = req.body.categories;
      if (!Array.isArray(cats)) return res.status(400).json({ error: 'categories must be an array' });
      updates.push(`categories=$${idx++}`); values.push(JSON.stringify(cats.slice(0, 30).map((c) => String(c).slice(0, 60))));
    }
    if (req.body.discord_webhook_url !== undefined) {
      const url = req.body.discord_webhook_url === null || req.body.discord_webhook_url === ''
        ? null
        : String(req.body.discord_webhook_url).trim().slice(0, 300);
      // Only accept genuine Discord webhook URLs (or null to clear) — prevents SSRF
      if (url !== null && !/^https:\/\/(discord\.com|discordapp\.com)\/api\/webhooks\/\d+\/[\w-]+$/.test(url)) {
        return res.status(400).json({ error: 'Invalid Discord webhook URL' });
      }
      updates.push(`discord_webhook_url=$${idx++}`); values.push(url);
    }

    if (updates.length === 0) return res.status(400).json({ error: 'Nothing to update' });
    updates.push(`updated_at=NOW()`);
    values.push(req.params.id);

    await query(
      `UPDATE subscribers SET ${updates.join(', ')} WHERE id=$${idx} AND unsubscribed_at IS NULL`,
      values
    );
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

// POST /api/subscribers/:id/discord-test?token= — send a test message to the saved webhook
router.post('/:id/discord-test', requireMagicToken, async (req, res, next) => {
  try {
    const r = await query(
      `SELECT discord_webhook_url FROM subscribers WHERE id=$1 AND unsubscribed_at IS NULL`,
      [req.params.id]
    );
    const url = r.rows[0]?.discord_webhook_url;
    if (!url) return res.status(400).json({ error: 'No Discord webhook saved' });
    const { sendDiscordTest } = await import('../services/discord.js');
    const ok = await sendDiscordTest(url);
    res.json({ success: ok });
  } catch (err) {
    next(err);
  }
});

// POST /api/subscribers/:id/watchlist-item — bookmarklet target: append one item
// Body: { label, keywords }. Dedupes case-insensitively on keywords, caps at 15.
router.post('/:id/watchlist-item', requireMagicToken, async (req, res, next) => {
  try {
    const label = String(req.body?.label || '').trim().slice(0, 120);
    const keywords = String(req.body?.keywords || label || '').trim().slice(0, 200);
    if (label.length < 2 || keywords.length < 2) {
      return res.status(400).json({ error: 'Item name is too short' });
    }

    const r = await query(
      `SELECT watchlist, plan, subscription_status FROM subscribers WHERE id=$1 AND unsubscribed_at IS NULL`,
      [req.params.id]
    );
    if (r.rows.length === 0) return res.status(404).json({ error: 'Not found' });
    const cap = maxItems(r.rows[0]);

    const current = Array.isArray(r.rows[0].watchlist) ? r.rows[0].watchlist : [];
    const already = current.some(w => (w.keywords || w.label || '').toLowerCase() === keywords.toLowerCase());
    if (already) {
      return res.json({ success: true, added: false, message: 'Already on your watchlist', count: current.length });
    }
    if (current.length >= cap) {
      return res.status(400).json({
        error: cap < PRO_MAX_ITEMS
          ? `The free plan tracks ${cap} item — upgrade to Pro to track up to ${PRO_MAX_ITEMS}`
          : `Watchlist is full (${cap} items) — remove one in Preferences first`,
        upgrade: cap < PRO_MAX_ITEMS,
      });
    }

    const updated = [...current, { label, keywords }];
    await query(
      `UPDATE subscribers SET watchlist=$1, updated_at=NOW() WHERE id=$2`,
      [JSON.stringify(updated), req.params.id]
    );
    res.json({ success: true, added: true, count: updated.length });
  } catch (err) {
    next(err);
  }
});

// GET /api/subscribers/:id/export.csv?token= — full sold-sales history across all sent briefs
router.get('/:id/export.csv', requireMagicToken, async (req, res, next) => {
  try {
    const r = await query(
      `SELECT week_of, raw_data FROM briefs
       WHERE subscriber_id=$1 AND raw_data IS NOT NULL
       ORDER BY week_of ASC`,
      [req.params.id]
    );

    const rows = [['week_of', 'item_label', 'sale_title', 'price', 'sold_date', 'marketplace', 'grader', 'grade', 'listing_url']];
    for (const brief of r.rows) {
      const items = brief.raw_data?.items || [];
      for (const item of items) {
        for (const sale of (item.sales || [])) {
          rows.push([
            brief.week_of instanceof Date ? brief.week_of.toISOString().slice(0, 10) : String(brief.week_of),
            item.label || '',
            sale.title || '',
            sale.price ?? '',
            sale.date || '',
            sale.source || '',
            sale.grader || '',
            sale.grade || '',
            sale.url || '',
          ]);
        }
      }
    }

    const csv = rows.map(row => row.map(csvEscape).join(',')).join('\r\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="collectrbrief-sales-history.csv"`);
    res.send(csv);
  } catch (err) {
    next(err);
  }
});

function csvEscape(val) {
  let s = String(val ?? '');
  if (typeof val === 'string' && /^[=+\-@\t\r]/.test(s)) s = "'" + s; // CSV formula injection
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

// GET /api/subscribers/:id/history?token= — last 12 briefs for chart data
router.get('/:id/history', requireMagicToken, async (req, res, next) => {
  try {
    const result = await query(
      `SELECT id, week_of, metrics, status, sent_at,
              raw_data->'items' AS items
       FROM briefs
       WHERE subscriber_id=$1 AND status IN ('sent','generated')
       ORDER BY week_of DESC LIMIT 12`,
      [req.params.id]
    );
    // Slim down: only return label + avg per item (no full sales array)
    const history = result.rows.map(row => ({
      id: row.id,
      week_of: row.week_of,
      metrics: row.metrics,
      sent_at: row.sent_at,
      items: Array.isArray(row.items)
        ? row.items.map(i => ({ label: i.label, avg: i.trend?.avg ?? 0, trend: i.trend?.trend ?? 'stable', count: i.trend?.count ?? 0 }))
        : [],
    }));
    res.json(history);
  } catch (err) { next(err); }
});

// DELETE /api/subscribers/:id/unsubscribe
// Body: { reason?: string } — optional cancellation feedback
router.delete('/:id/unsubscribe', requireMagicToken, async (req, res, next) => {
  try {
    const reason = req.body?.reason ? String(req.body.reason).slice(0, 500) : null;
    const cur = await query(`SELECT stripe_subscription_id FROM subscribers WHERE id=$1`, [req.params.id]);
    if (cur.rows.length === 0) return res.status(404).json({ error: 'Not found' });

    // Cancel billing first: if Stripe fails, stay subscribed and tell the user rather than keep charging an "unsubscribed" account.
    const subId = cur.rows[0].stripe_subscription_id;
    if (stripe && subId) {
      try { await stripe.subscriptions.cancel(subId); }
      catch (e) {
        if (e.code !== 'resource_missing') { // already-cancelled is fine
          console.error('[Stripe] Cancel subscription error:', e.message);
          // A customer who cannot cancel is the worst failure this product can have: tell the owner at once.
          const who = await query(`SELECT email FROM subscribers WHERE id=$1`, [req.params.id]).catch(() => ({ rows: [] }));
          await notifyOwner('URGENT: a customer could not cancel', [
            `${who.rows[0]?.email || req.params.id} tried to cancel and Stripe refused the request.`,
            `Stripe said: ${e.message}`.slice(0, 400),
            'Cancel their subscription by hand in the Stripe dashboard today, then fix the cause.',
          ], { throttleMinutes: 0 });
          return res.status(502).json({ error: 'We could not cancel your billing automatically. We have been alerted and will cancel it for you today — you will not be charged. You can also email hello@collectrbrief.com.' });
        }
      }
    }
    await query(`UPDATE subscribers SET unsubscribed_at=NOW(), cancellation_reason=$2 WHERE id=$1`, [req.params.id, reason]);
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

export default router;
