// routes/admin.js — Internal admin endpoints (protected by ADMIN_KEY env var)
import { Router } from 'express';
import { query } from '../db/index.js';
import { generateBriefForSubscriber } from '../services/briefEngine.js';
import { sendBrief } from '../services/emailer.js';
import { signToken } from '../utils/token.js';
import { notifyOwner, ownerEmail } from '../services/ownerAlert.js';

const router = Router();

function requireAdmin(req, res, next) {
  const key = req.headers['x-admin-key'];
  if (!process.env.ADMIN_KEY || key !== process.env.ADMIN_KEY) {
    return res.status(403).json({ error: 'Forbidden' });
  }
  next();
}

router.use(requireAdmin);

// GET /api/admin/stats
router.get('/stats', async (req, res, next) => {
  try {
    const [subs, briefs] = await Promise.all([
      query(`SELECT subscription_status, COUNT(*) as count FROM subscribers
             WHERE unsubscribed_at IS NULL GROUP BY subscription_status`),
      query(`SELECT status, COUNT(*) as count FROM briefs
             WHERE created_at > NOW() - INTERVAL '7 days' GROUP BY status`),
    ]);
    res.json({ subscribers: subs.rows, briefs_this_week: briefs.rows });
  } catch (err) {
    next(err);
  }
});

// GET /api/admin/subscribers
router.get('/subscribers', async (req, res, next) => {
  try {
    const result = await query(
      `SELECT id, email, first_name, niche, watchlist, subscription_status, created_at
       FROM subscribers WHERE unsubscribed_at IS NULL ORDER BY created_at DESC LIMIT 100`
    );
    res.json(result.rows);
  } catch (err) {
    next(err);
  }
});

// POST /api/admin/trigger-brief — manually trigger brief for one or all active subscribers
// Body: { subscriber_id?: string }  — omit to run for all active subs
router.post('/trigger-brief', async (req, res, next) => {
  try {
    const { subscriber_id } = req.body || {};
    const weekOf = getMostRecentSunday();

    let subscribers;
    if (subscriber_id) {
      const r = await query(
        `SELECT * FROM subscribers WHERE id=$1 AND unsubscribed_at IS NULL`,
        [subscriber_id]
      );
      subscribers = r.rows;
    } else {
      const r = await query(
        `SELECT * FROM subscribers
         WHERE unsubscribed_at IS NULL
           AND subscription_status IN ('active', 'trialing')
         LIMIT 10`
      );
      subscribers = r.rows;
    }

    const results = [];
    for (const sub of subscribers) {
      try {
        const { briefId, html } = await generateBriefForSubscriber(sub, weekOf);
        await sendBrief(sub.email, `Your CollectrBrief — ${weekLabel(weekOf)}`, html, sub.id);
        await query(`UPDATE briefs SET status='sent', sent_at=NOW() WHERE id=$1`, [briefId]);
        results.push({ email: sub.email, status: 'sent', briefId });
      } catch (err) {
        results.push({ email: sub.email, status: 'failed', error: err.message });
      }
    }

    res.json({ weekOf, results });
  } catch (err) {
    next(err);
  }
});

// GET /api/admin/preview-brief/:subscriberId — preview without sending
router.get('/preview-brief/:subscriberId', async (req, res, next) => {
  try {
    const subResult = await query(
      `SELECT * FROM subscribers WHERE id=$1`,
      [req.params.subscriberId]
    );
    if (subResult.rows.length === 0) return res.status(404).json({ error: 'Not found' });

    const weekOf = getMostRecentSunday();
    const { html, itemResults, commentary } = await generateBriefForSubscriber(subResult.rows[0], weekOf);

    res.setHeader('Content-Type', 'text/html');
    res.send(html);
  } catch (err) {
    next(err);
  }
});

// POST /api/admin/generate-public-content — regenerate sample brief + market pages + trending now
router.post('/generate-public-content', async (req, res, next) => {
  try {
    const { generateSampleBrief, generateMarketPages, generateTrendingPage } = await import('../services/publicContent.js');
    const weekOf = getMostRecentSunday();
    await generateSampleBrief(weekOf);
    await generateMarketPages(weekOf);
    await generateTrendingPage(weekOf);
    res.json({ success: true, weekOf });
  } catch (err) {
    next(err);
  }
});

// POST /api/admin/snapshot-prices — run the daily price-history warmer now
router.post('/snapshot-prices', async (req, res, next) => {
  try {
    const { runSnapshotJob } = await import('../jobs/snapshotPrices.js');
    const stats = await runSnapshotJob();
    res.json({ success: true, ...stats });
  } catch (err) {
    next(err);
  }
});

// GET /api/admin/magic-link/:subscriberId — generate the preferences magic link for a subscriber
router.get('/magic-link/:subscriberId', async (req, res, next) => {
  try {
    const r = await query(`SELECT id, email FROM subscribers WHERE id=$1`, [req.params.subscriberId]);
    if (r.rows.length === 0) return res.status(404).json({ error: 'Not found' });
    const origin = process.env.CLIENT_ORIGIN || 'https://collectrbrief.com';
    const url = `${origin}/preferences?id=${r.rows[0].id}&token=${signToken(r.rows[0].id)}`;
    res.json({ email: r.rows[0].email, url });
  } catch (err) {
    next(err);
  }
});

// POST /api/admin/test-alert — send one test owner alert and one test message to hello@,
// so both inboxes can be checked end to end after a config change.
router.post('/test-alert', async (req, res, next) => {
  try {
    const mask = e => String(e).replace(/^(.{3})[^@]*(@.*)$/, '$1***$2');
    const stamp = new Date().toISOString();
    const alert = await notifyOwner(
      'Test alert',
      [`Sent ${stamp} from the admin test endpoint.`, 'If you can read this, owner alerts reach this inbox.'],
      { throttleMinutes: 0 }
    );
    let hello;
    try {
      const r = await sendBrief(
        'hello@collectrbrief.com',
        '[CollectrBrief ops] Test of the hello@ address',
        `<p style="font-family:Arial,Helvetica,sans-serif;font-size:14px">Sent ${stamp}. If you can read this, mail to hello@collectrbrief.com reaches this inbox.</p>`,
        null
      );
      hello = { sent: true, messageId: r.messageId };
    } catch (e) {
      hello = { sent: false, error: e.message };
    }
    res.json({
      owner_alert: {
        to: mask(ownerEmail()),
        source: process.env.OWNER_ALERT_EMAIL ? 'OWNER_ALERT_EMAIL' : process.env.ADMIN_EMAIL ? 'ADMIN_EMAIL' : 'default',
        ...alert,
      },
      hello,
    });
  } catch (err) {
    next(err);
  }
});

function getMostRecentSunday() {
  const d = new Date();
  d.setDate(d.getDate() - d.getDay()); // roll back to Sunday
  return d.toISOString().split('T')[0];
}

function weekLabel(dateStr) {
  return new Date(dateStr).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
}

export default router;
