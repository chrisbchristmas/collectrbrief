// services/ownerAlert.js — tell the owner when something breaks, and keep a record of job runs.
//
// Why: briefs once failed silently for nine Sundays because the email provider's quota ran out.
// Two channels, because the email provider itself can be the thing that is down:
//   1. Email to OWNER_ALERT_EMAIL (falls back to ADMIN_EMAIL, then hello@collectrbrief.com)
//   2. Optional Discord webhook in OWNER_DISCORD_WEBHOOK
// Plus GET /api/health/ops (index.js), which an outside monitor can poll without either channel.

import { query } from '../db/index.js';
import { sendBrief } from './emailer.js';

const lastSent = new Map(); // subject -> ts, so a crash loop cannot send hundreds of alerts

export function ownerEmail() {
  return process.env.OWNER_ALERT_EMAIL || process.env.ADMIN_EMAIL || 'hello@collectrbrief.com';
}

const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * Notify the owner. Never throws.
 * @param {string} subject
 * @param {string[]} lines plain-text lines
 * @param {{ throttleMinutes?: number }} opts
 */
export async function notifyOwner(subject, lines = [], { throttleMinutes = 60 } = {}) {
  const now = Date.now();
  const prev = lastSent.get(subject);
  if (prev && now - prev < throttleMinutes * 60_000) return { skipped: true };
  lastSent.set(subject, now);
  if (lastSent.size > 500) lastSent.clear();

  const fullSubject = `[CollectrBrief ops] ${subject}`;
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#1a1a1a;line-height:1.6">
<p style="font-weight:700;font-size:16px;margin:0 0 12px">${esc(subject)}</p>
${lines.map(l => `<p style="margin:0 0 6px">${esc(l)}</p>`).join('\n')}
<p style="color:#999;font-size:12px;margin-top:18px">Automated message from the CollectrBrief API. Live status: /api/health/ops</p>
</div>`;

  const out = { email: false, discord: false };
  try {
    const sent = await sendBrief(ownerEmail(), fullSubject, html, null);
    out.email = true;
    out.messageId = sent?.messageId;
  } catch (err) {
    console.error('[OwnerAlert] email failed:', err.message);
  }
  if (process.env.OWNER_DISCORD_WEBHOOK) {
    try {
      const r = await fetch(process.env.OWNER_DISCORD_WEBHOOK, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: `**${fullSubject}**\n${lines.join('\n')}`.slice(0, 1900) }),
      });
      out.discord = r.ok;
    } catch (err) {
      console.error('[OwnerAlert] discord failed:', err.message);
    }
  }
  console.log(`[OwnerAlert] ${fullSubject} (email=${out.email} discord=${out.discord})`);
  return out;
}

/**
 * Run a scheduled job with a job_runs record. A thrown error is recorded, alerted and swallowed
 * (a cron tick must never crash the API process).
 * @param {string} job
 * @param {() => Promise<object>} fn returns a stats object; stats.failed > 0 marks the run not-ok
 */
export async function trackJob(job, fn) {
  let runId = null;
  try {
    const r = await query(`INSERT INTO job_runs (job) VALUES ($1) RETURNING id`, [job]);
    runId = r.rows[0].id;
  } catch (err) {
    console.error('[Jobs] could not record job start:', err.message);
  }
  try {
    const stats = (await fn()) || {};
    const ok = !(Number(stats.failed) > 0);
    if (runId) {
      await query(`UPDATE job_runs SET finished_at=NOW(), ok=$2, stats=$3 WHERE id=$1`, [runId, ok, JSON.stringify(stats)])
        .catch(err => console.error('[Jobs] could not record job end:', err.message));
    }
    return stats;
  } catch (err) {
    console.error(`[Jobs] ${job} crashed:`, err);
    if (runId) {
      await query(`UPDATE job_runs SET finished_at=NOW(), ok=FALSE, error=$2 WHERE id=$1`, [runId, String(err.message).slice(0, 500)]).catch(() => {});
    }
    await notifyOwner(`Job "${job}" crashed`, [String(err.message), 'The job did not finish. Check the Render logs for the API service.']);
    return null;
  }
}

/**
 * Operational status with no personal data — safe to expose publicly for an uptime monitor.
 * @returns {Promise<{ ok: boolean, issues: string[], checks: object }>}
 */
export async function opsStatus() {
  const issues = [];
  const checks = {};

  const runs = await query(
    `SELECT DISTINCT ON (job) job, started_at, finished_at, ok, error
     FROM job_runs ORDER BY job, started_at DESC`
  );
  for (const r of runs.rows) checks[`job_${r.job}`] = { started_at: r.started_at, finished: Boolean(r.finished_at), ok: r.ok };

  const briefs = runs.rows.find(r => r.job === 'briefs');
  if (briefs) {
    const ageDays = (Date.now() - new Date(briefs.started_at).getTime()) / 86_400_000;
    if (ageDays > 8) issues.push(`weekly brief job last ran ${Math.floor(ageDays)} days ago`);
    if (briefs.finished_at && briefs.ok === false) issues.push('last weekly brief run had failures');
    if (!briefs.finished_at && ageDays > 0.25) issues.push('last weekly brief run never finished');
  }

  // Deliveries for the current week (week_of = most recent Sunday, UTC date).
  // Only judged from Sunday 20:00 UTC on, after the 8am ET run and the 2pm ET retry.
  const d = new Date();
  const sundayStart = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - d.getUTCDay()));
  const weekOf = sundayStart.toISOString().split('T')[0];
  const due = Date.now() > sundayStart.getTime() + 20 * 3_600_000;
  const delivery = await query(
    `SELECT count(*)::int AS expected,
            count(*) FILTER (WHERE EXISTS (
              SELECT 1 FROM briefs b WHERE b.subscriber_id = s.id AND b.week_of = $1 AND b.status = 'sent'
            ))::int AS sent
     FROM subscribers s
     WHERE s.unsubscribed_at IS NULL
       AND s.subscription_status IN ('active','trialing')
       AND (s.paused_until IS NULL OR s.paused_until < NOW())
       AND s.created_at < $2`,
    [weekOf, new Date(sundayStart.getTime() + 13 * 3_600_000)]
  );
  const { expected, sent } = delivery.rows[0];
  checks.briefs_this_week = { week_of: weekOf, expected, sent, judged: due };
  if (due && expected > 0 && sent < expected) issues.push(`${expected - sent} of ${expected} briefs for week ${weekOf} not delivered`);

  checks.email_configured = Boolean(process.env.RESEND_API_KEY);
  if (!checks.email_configured) issues.push('email provider key is not set');
  checks.stripe_configured = Boolean(process.env.STRIPE_SECRET_KEY && process.env.STRIPE_WEBHOOK_SECRET);
  if (!checks.stripe_configured) issues.push('Stripe keys are not set');
  if (checks.stripe_configured) {
    try {
      const { stripeCapabilities } = await import('./billing.js');
      const c = await stripeCapabilities();
      checks.stripe_can_cancel_and_pause = c.subscriptions;
      checks.stripe_can_open_billing_portal = c.portal;
      if (c.subscriptions === false) issues.push('Stripe key cannot cancel or pause subscriptions — customers cannot cancel (key needs "Subscriptions: Write")');
      if (c.portal === false) issues.push('Stripe key cannot open the billing portal — customers cannot update a card (key needs "Customer portal: Write")');
    } catch (err) {
      console.error('[Ops] Stripe capability check failed:', err.message);
    }
  }

  return { ok: issues.length === 0, issues, checks };
}
