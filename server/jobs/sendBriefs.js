// jobs/sendBriefs.js — Weekly Sunday 8am cron job (+ a 2pm retry for anything that failed)
// Uses node-cron. Sends personalized briefs to all active subscribers.
// Every run is recorded in job_runs and the owner is told when anything fails.

import cron from 'node-cron';
import { query } from '../db/index.js';
import { deliverBrief, currentWeekOf } from '../services/briefEngine.js';
import { generateSampleBrief, generateMarketPages, generateTrendingPage } from '../services/publicContent.js';
import { trackJob, notifyOwner } from '../services/ownerAlert.js';

const BATCH_SIZE = 10; // Process subscribers in batches to avoid hammering APIs
const BATCH_DELAY_MS = 2000;
// Resend's free tier allows 100 emails a day. Warn the owner well before a Sunday run can hit it.
const DAILY_EMAIL_WARN = Number(process.env.DAILY_EMAIL_WARN || 80);

export function scheduleBriefJob() {
  // Every Sunday at 8:00am ET
  cron.schedule('0 8 * * 0', () => {
    console.log('[BriefJob] Weekly brief run starting...');
    trackJob('briefs', () => runBriefJob());
  }, { timezone: 'America/New_York' });
  // Retry at 2:00pm ET: subscribers already sent are skipped, so this only picks up failures
  // (an email-provider or data-API outage in the morning) and anyone who joined in between.
  cron.schedule('0 14 * * 0', () => {
    console.log('[BriefJob] Sunday retry run starting...');
    trackJob('briefs', () => runBriefJob({ retry: true }));
  }, { timezone: 'America/New_York' });
  console.log('[BriefJob] Scheduled: Sundays at 8:00am ET (retry 2:00pm ET)');
}

export async function runBriefJob({ retry = false } = {}) {
  const weekOf = currentWeekOf();
  console.log(`[BriefJob] Week of ${weekOf}${retry ? ' (retry)' : ''}`);

  // Active/trialing subscribers who are not paused. Paying and trialing accounts go first,
  // so if the daily email allowance ever runs short it is the free plan that waits.
  const result = await query(
    `SELECT * FROM subscribers
     WHERE unsubscribed_at IS NULL
       AND subscription_status IN ('active', 'trialing')
       AND (paused_until IS NULL OR paused_until < NOW())
     ORDER BY (plan = 'pro' OR subscription_status = 'trialing') DESC, created_at`
  );

  const subscribers = result.rows;
  console.log(`[BriefJob] ${subscribers.length} subscribers to process`);

  const stats = { weekOf, retry, subscribers: subscribers.length, sent: 0, failed: 0, skipped: 0, degraded: 0 };
  const errors = [];

  // Process in batches
  for (let i = 0; i < subscribers.length; i += BATCH_SIZE) {
    const batch = subscribers.slice(i, i + BATCH_SIZE);

    await Promise.allSettled(
      batch.map(async (sub) => {
        try {
          const r = await deliverBrief(sub, weekOf);
          if (r.status === 'skipped') { stats.skipped++; return; }
          stats.sent++;
          if (r.degraded) stats.degraded++;
          console.log(`[BriefJob] ✓ ${sub.email}`);
        } catch (err) {
          stats.failed++;
          if (errors.length < 5) errors.push(`${sub.email}: ${err.message}`);
          console.error(`[BriefJob] ✗ ${sub.email}: ${err.message}`);
        }
      })
    );

    // Delay between batches
    if (i + BATCH_SIZE < subscribers.length) {
      await sleep(BATCH_DELAY_MS);
    }
  }

  console.log(`[BriefJob] Done. Sent: ${stats.sent} | Failed: ${stats.failed} | Skipped: ${stats.skipped} | No AI take: ${stats.degraded}`);

  if (stats.failed > 0) {
    await notifyOwner(`${stats.failed} of ${subscribers.length} weekly briefs failed${retry ? ' (after retry)' : ''}`, [
      `Week of ${weekOf}. Sent: ${stats.sent}, failed: ${stats.failed}, already sent: ${stats.skipped}.`,
      ...errors,
      retry
        ? 'This was the 2pm retry, so these subscribers have no brief this week. Trigger a resend from /admin once the cause is fixed.'
        : 'A retry runs automatically at 2:00pm ET.',
    ], { throttleMinutes: 30 });
  }
  if (stats.degraded > 0) {
    await notifyOwner(`${stats.degraded} briefs went out without the AI take`, [
      `Week of ${weekOf}. The LLM call failed, so those briefs carried sold prices only.`,
      'Check the LLM API key / quota in the Render environment.',
    ], { throttleMinutes: 600 });
  }
  if (!retry && subscribers.length >= DAILY_EMAIL_WARN) {
    await notifyOwner('Approaching the free email allowance', [
      `${subscribers.length} briefs went out today. The email provider's free tier allows 100 a day.`,
      'Past that, sends fail. Either upgrade the email plan or lower FREE_PLAN_CAP.',
    ], { throttleMinutes: 60 * 24 * 6 });
  }

  // Regenerate public content (sample brief + SEO market pages) — non-fatal, first run only
  if (!retry) {
    try {
      await generateSampleBrief(weekOf);
      await generateMarketPages(weekOf);
      await generateTrendingPage(weekOf);
    } catch (err) {
      console.error('[BriefJob] Public content generation failed:', err.message);
    }
  }

  return stats;
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}
