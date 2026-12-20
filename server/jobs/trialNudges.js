// jobs/trialNudges.js — Day 3 "build your watchlist" + Day 12 "trial ending" +
// 30-day post-cancellation win-back emails. Runs daily.

import cron from 'node-cron';
import { query } from '../db/index.js';
import { sendTrialDay3Nudge, sendTrialEndingNudge, sendWinBackEmail, sendCheckoutReminder, sendFreeConfirm } from '../services/emailer.js';
import { signToken } from '../utils/token.js';
import { accountLink } from '../utils/plan.js';
import { PRICE_TEXT } from '../services/billing.js';
import { trackJob, notifyOwner, opsStatus } from '../services/ownerAlert.js';

const DAY_MS = 24 * 60 * 60 * 1000;

export function scheduleTrialNudgeJob() {
  // Once a day at 10am server time — clear of the Sunday 8am brief job
  cron.schedule('0 10 * * *', () => {
    console.log('[TrialNudges] Daily run starting...');
    trackJob('nudges', () => runTrialNudgeJob());
  }, { timezone: 'America/New_York' });
  // Unfinished signups get one reminder an hour or so after they stop — checked hourly.
  cron.schedule('20 * * * *', () => {
    runCheckoutReminders().catch(err => console.error('[CheckoutReminder] Fatal error:', err));
  });
  console.log('[TrialNudges] Scheduled: daily at 10:00am ET; checkout reminders hourly');
}

/**
 * One reminder for a signup that stopped before finishing (payment page, or free-plan email confirm).
 * The flag is claimed before sending, so a crash can never produce a second email.
 */
export async function runCheckoutReminders() {
  const stats = { sent: 0, failed: 0 };
  const claimed = await query(
    `UPDATE subscribers SET checkout_reminder_sent_at = NOW()
     WHERE id IN (
       SELECT id FROM subscribers
       WHERE unsubscribed_at IS NULL
         AND subscription_status = 'pending'
         AND stripe_subscription_id IS NULL
         AND checkout_reminder_sent_at IS NULL
         AND COALESCE(updated_at, created_at) <= NOW() - INTERVAL '1 hour'
         AND COALESCE(updated_at, created_at) >= NOW() - INTERVAL '7 days'
         AND email NOT LIKE '%@example.com'
       LIMIT 20
     )
     RETURNING id, email, first_name, signup_plan`
  );
  for (const sub of claimed.rows) {
    try {
      if (sub.signup_plan === 'free') {
        await sendFreeConfirm(sub.email, sub.first_name, accountLink(sub.id, 'confirm'));
      } else {
        await sendCheckoutReminder(sub.email, sub.first_name, accountLink(sub.id, 'checkout'), accountLink(sub.id, 'confirm'), sub.id);
      }
      stats.sent++;
    } catch (err) {
      stats.failed++;
      console.error(`[CheckoutReminder] failed for ${sub.email}:`, err.message);
    }
  }
  if (stats.sent || stats.failed) console.log(`[CheckoutReminder] Sent: ${stats.sent} | Failed: ${stats.failed}`);
  if (stats.failed) await notifyOwner('Checkout reminder emails failed', [`${stats.failed} reminder(s) could not be sent. Check the email provider.`]);
  return stats;
}

export async function runTrialNudgeJob() {
  const stats = { day3Sent: 0, endingSent: 0, winbackSent: 0, failed: 0 };

  // --- Day 3 nudge: created 2-4 days ago, still trialing, not yet sent ---
  try {
    const day3Candidates = await query(
      `SELECT id, email, first_name, watchlist, created_at
       FROM subscribers
       WHERE unsubscribed_at IS NULL
         AND subscription_status = 'trialing'
         AND trial_day3_sent_at IS NULL
         AND COALESCE(trial_ends_at, created_at + INTERVAL '14 days') <= NOW() + INTERVAL '11 days'
         AND COALESCE(trial_ends_at, created_at + INTERVAL '14 days') >= NOW() + INTERVAL '9 days'`
    );

    for (const sub of day3Candidates.rows) {
      try {
        const clientOrigin = process.env.CLIENT_ORIGIN || 'https://www.collectrbrief.com';
        const prefsUrl = `${clientOrigin}/preferences?id=${sub.id}&token=${signToken(sub.id)}`;
        const watchlistCount = Array.isArray(sub.watchlist) ? sub.watchlist.length : 0;
        await sendTrialDay3Nudge(sub.email, sub.first_name, watchlistCount, prefsUrl, sub.id);
        await query(`UPDATE subscribers SET trial_day3_sent_at = NOW() WHERE id=$1`, [sub.id]);
        stats.day3Sent++;
      } catch (err) {
        stats.failed++;
        console.error(`[TrialNudges] Day3 failed for ${sub.email}:`, err.message);
      }
    }
  } catch (err) {
    console.error('[TrialNudges] Day3 query failed:', err.message);
  }

  // --- Day 12 nudge: trial ends in ~2 days (14-day trial, created 12-13 days ago) ---
  try {
    const endingCandidates = await query(
      `SELECT id, email, first_name, created_at, trial_ends_at, signup_plan
       FROM subscribers
       WHERE unsubscribed_at IS NULL
         AND subscription_status = 'trialing'
         AND stripe_subscription_id IS NOT NULL
         AND trial_ending_sent_at IS NULL
         AND COALESCE(trial_ends_at, created_at + INTERVAL '14 days') <= NOW() + INTERVAL '2 days'
         AND COALESCE(trial_ends_at, created_at + INTERVAL '14 days') >= NOW()`
    );

    for (const sub of endingCandidates.rows) {
      try {
        const trialEndsAt = sub.trial_ends_at ? new Date(sub.trial_ends_at) : new Date(new Date(sub.created_at).getTime() + 14 * DAY_MS);
        await sendTrialEndingNudge(sub.email, sub.first_name, trialEndsAt, sub.id, PRICE_TEXT[sub.signup_plan] || PRICE_TEXT.monthly);
        await query(`UPDATE subscribers SET trial_ending_sent_at = NOW() WHERE id=$1`, [sub.id]);
        stats.endingSent++;
      } catch (err) {
        stats.failed++;
        console.error(`[TrialNudges] Ending nudge failed for ${sub.email}:`, err.message);
      }
    }
  } catch (err) {
    console.error('[TrialNudges] Ending query failed:', err.message);
  }

  // --- Win-back: unsubscribed 29-31 days ago, never sent a win-back email ---
  try {
    const winbackCandidates = await query(
      `SELECT id, email, first_name
       FROM subscribers
       WHERE unsubscribed_at IS NOT NULL
         AND winback_sent_at IS NULL
         AND unsubscribed_at <= NOW() - INTERVAL '30 days'
         AND unsubscribed_at >= NOW() - INTERVAL '32 days'
         AND email NOT LIKE '%@example.com'`
    );

    for (const sub of winbackCandidates.rows) {
      try {
        const clientOrigin = process.env.CLIENT_ORIGIN || 'https://www.collectrbrief.com';
        const resubscribeUrl = `${clientOrigin}/subscribe`;
        await sendWinBackEmail(sub.email, sub.first_name, resubscribeUrl, sub.id);
        await query(`UPDATE subscribers SET winback_sent_at = NOW() WHERE id=$1`, [sub.id]);
        stats.winbackSent++;
      } catch (err) {
        stats.failed++;
        console.error(`[TrialNudges] Winback failed for ${sub.email}:`, err.message);
      }
    }
  } catch (err) {
    console.error('[TrialNudges] Winback query failed:', err.message);
  }

  console.log(`[TrialNudges] Done. Day3: ${stats.day3Sent} | Ending: ${stats.endingSent} | Winback: ${stats.winbackSent} | Failed: ${stats.failed}`);
  if (stats.failed > 0) {
    await notifyOwner('Trial / win-back emails failed', [`${stats.failed} email(s) could not be sent in today's run. Check the email provider.`]);
  }

  // Daily self-check: the same test /api/health/ops runs, pushed to the owner when it finds something
  // (a brief run that never happened, undelivered briefs, missing keys).
  try {
    const ops = await opsStatus();
    stats.opsIssues = ops.issues.length;
    if (!ops.ok) await notifyOwner('Daily check found a problem', ops.issues, { throttleMinutes: 60 * 20 });
  } catch (err) {
    console.error('[TrialNudges] ops self-check failed:', err.message);
  }
  return stats;
}