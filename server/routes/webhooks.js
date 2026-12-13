// routes/webhooks.js — Stripe webhook handler
import { Router } from 'express';
import { createHash } from 'node:crypto';
import Stripe from 'stripe';
import { query } from '../db/index.js';
import { sendWelcome, sendPaymentFailed } from '../services/emailer.js';
import { sendFirstBrief } from '../services/briefEngine.js';
import { notifyOwner } from '../services/ownerAlert.js';
import { accountLink, dashboardLink } from '../utils/plan.js';
import { PRICE_TEXT, stripeCapabilities } from '../services/billing.js';

const router = Router();

// Event de-duplication (table stripe_events, created at startup by db/schema.sql):
// Stripe retries and replays must not resend welcome emails or double-credit referrals.
const stripe = process.env.STRIPE_SECRET_KEY ? new Stripe(process.env.STRIPE_SECRET_KEY) : null;

// eBay marketplace account-deletion notifications (required to enable production API keys).
// We store no eBay user data, so POST only acknowledges. GET answers eBay's endpoint challenge.
router.get('/ebay-deletion', (req, res) => {
  const { challenge_code: code } = req.query;
  const token = process.env.EBAY_VERIFICATION_TOKEN;
  if (!token || typeof code !== 'string') return res.sendStatus(400);
  const endpoint = process.env.EBAY_ENDPOINT_URL || 'https://collectrbrief-api.onrender.com/api/webhooks/ebay-deletion';
  const challengeResponse = createHash('sha256').update(code + token + endpoint).digest('hex');
  res.json({ challengeResponse });
});
router.post('/ebay-deletion', (_req, res) => res.sendStatus(200));

// POST /api/webhooks/stripe
// Body is raw buffer (see index.js — mounted before json middleware)
router.post('/stripe', async (req, res) => {
  if (!stripe) {
    console.warn('[Webhook] Stripe not configured');
    return res.sendStatus(503); // not 200: Stripe must retry, not drop the event
  }

  const sig = req.headers['stripe-signature'];
  let event;

  try {
    event = stripe.webhooks.constructEvent(req.body, sig, process.env.STRIPE_WEBHOOK_SECRET);
  } catch (err) {
    console.error('[Webhook] Signature verification failed:', err.message);
    return res.status(400).send(`Webhook Error: ${err.message}`);
  }

  console.log(`[Webhook] ${event.type}`);

  try {
    const claim = await query('INSERT INTO stripe_events (id) VALUES ($1) ON CONFLICT DO NOTHING RETURNING id', [event.id]);
    if (claim.rows.length === 0) return res.status(200).json({ received: true, duplicate: true });
  } catch (e) {
    console.error('[Webhook] dedupe unavailable, processing anyway:', e.message);
  }

  try {
  switch (event.type) {
    case 'checkout.session.completed': {
      const session = event.data.object;
      const subscriberId = session.metadata?.subscriber_id;
      if (!subscriberId) break;

      // Trial end and billing interval come from the subscription itself (best effort).
      let trialEndsAt = null;
      const planChoice = session.metadata?.plan === 'annual' ? 'annual' : 'monthly';
      try {
        const subscription = await stripe.subscriptions.retrieve(session.subscription);
        if (subscription.trial_end) trialEndsAt = new Date(subscription.trial_end * 1000);
      } catch (e) {
        console.error('[Webhook] could not read subscription:', e.message);
      }

      await query(
        `UPDATE subscribers
         SET stripe_customer_id=$1, stripe_subscription_id=$2,
             subscription_status=$4, plan='pro', signup_plan=$5,
             trial_ends_at=COALESCE($6, trial_ends_at),
             trial_day3_sent_at = CASE WHEN plan='pro' THEN trial_day3_sent_at ELSE NULL END,
             trial_ending_sent_at = CASE WHEN plan='pro' THEN trial_ending_sent_at ELSE NULL END,
             paused_until=NULL, payment_failed_sent_at=NULL, unsubscribed_at=NULL, updated_at=NOW()
         WHERE id=$3`,
        // Trial signups complete checkout with no payment due: mark 'trialing' so the
        // day-3 / day-12 nudges fire; customer.subscription.updated flips to 'active' at trial end.
        [session.customer, session.subscription, subscriberId, session.payment_status === 'paid' ? 'active' : 'trialing', planChoice, trialEndsAt]
      );

      // Referral credit: give the referrer one free month (Stripe balance credit), once per referred subscriber.
      // The referral_credited flag is CLAIMED first, in one atomic UPDATE, and only then is Stripe called:
      // a replayed event (or a concurrent delivery) finds the flag already set and can never credit twice.
      try {
        const claimed = await query(
          `UPDATE subscribers s
           SET referral_credited = TRUE
           FROM subscribers r
           WHERE s.id=$1 AND s.referral_credited = FALSE
             AND r.id = s.referred_by AND r.stripe_customer_id IS NOT NULL
           RETURNING r.stripe_customer_id AS referrer_customer, r.email AS referrer_email`,
          [subscriberId]
        );
        if (claimed.rows.length > 0) {
          const monthlyPriceCents = Number(process.env.REFERRAL_CREDIT_CENTS || 999);
          try {
            await stripe.customers.createBalanceTransaction(claimed.rows[0].referrer_customer, {
              amount: -monthlyPriceCents, // negative = credit toward future invoices
              currency: 'usd',
              description: 'CollectrBrief referral credit — 1 month free',
            }, { idempotencyKey: `referral-credit-${subscriberId}` });
            console.log(`[Webhook] Referral credit granted to ${claimed.rows[0].referrer_email}`);
          } catch (e) {
            // Release the claim only when Stripe definitely rejected the request (4xx: nothing was created).
            // On a timeout / 5xx the credit may have gone through, so the claim stays and this needs a manual check.
            if (e.statusCode >= 400 && e.statusCode < 500) {
              await query(`UPDATE subscribers SET referral_credited = FALSE WHERE id=$1`, [subscriberId]).catch(() => {});
            } else {
              console.error(`[Webhook] Referral credit for subscriber ${subscriberId} is UNCONFIRMED (claim kept) — check the referrer's Stripe balance`);
            }
            throw e;
          }
        }
      } catch (e) {
        console.error('[Webhook] Referral credit failed:', e.message);
      }

      // Send welcome email, then the first brief straight away (not awaited: it takes a while
      // and Stripe needs its 200 quickly; sendFirstBrief never throws and alerts the owner on failure).
      const sub = await query('SELECT email, first_name FROM subscribers WHERE id=$1', [subscriberId]);
      if (sub.rows.length > 0) {
        await sendWelcome(sub.rows[0].email, sub.rows[0].first_name, subscriberId, {
          trialEndsAt,
          priceText: PRICE_TEXT[planChoice],
          dashUrl: dashboardLink(subscriberId),
          billingUrl: (await stripeCapabilities()).portal !== false ? accountLink(subscriberId, 'billing') : null,
        }).catch(async e => {
          console.error('[Webhook] Welcome email failed:', e.message);
          await notifyOwner('Welcome email failed for a new customer', [`Subscriber: ${sub.rows[0].email}`, `Error: ${e.message}`]);
        });
        sendFirstBrief(subscriberId);
        notifyOwner('New trial started', [`${sub.rows[0].email} finished checkout (${planChoice}).`], { throttleMinutes: 0 });
      }
      break;
    }

    case 'customer.subscription.updated': {
      const subscription = event.data.object;
      const customerId = subscription.customer;
      await query(
        `UPDATE subscribers
         SET subscription_status=$1, stripe_subscription_id=$2,
             trial_ends_at=COALESCE($4, trial_ends_at),
             payment_failed_sent_at = CASE WHEN $1 IN ('active','trialing') THEN NULL ELSE payment_failed_sent_at END,
             paused_until = CASE WHEN $5 THEN paused_until ELSE NULL END,
             updated_at=NOW()
         WHERE stripe_customer_id=$3`,
        [subscription.status, subscription.id, customerId,
          subscription.trial_end ? new Date(subscription.trial_end * 1000) : null,
          Boolean(subscription.pause_collection)]
      );
      break;
    }

    case 'customer.subscription.deleted': {
      const subscription = event.data.object;
      await query(
        `UPDATE subscribers
         SET subscription_status='canceled', plan='free', updated_at=NOW()
         WHERE stripe_subscription_id=$1`,
        [subscription.id]
      );
      break;
    }

    case 'invoice.payment_failed': {
      const invoice = event.data.object;
      await query(
        `UPDATE subscribers SET subscription_status='past_due', updated_at=NOW()
         WHERE stripe_customer_id=$1`,
        [invoice.customer]
      );
      // Tell the customer once per failed cycle, with a direct link to update the card.
      // (The flag is cleared when the subscription returns to active.)
      const failed = await query(
        `UPDATE subscribers SET payment_failed_sent_at=NOW()
         WHERE stripe_customer_id=$1 AND payment_failed_sent_at IS NULL AND unsubscribed_at IS NULL
         RETURNING id, email, first_name`,
        [invoice.customer]
      );
      for (const s of failed.rows) {
        await sendPaymentFailed(s.email, s.first_name, accountLink(s.id, 'billing'), s.id).catch(e =>
          console.error('[Webhook] payment-failed email failed:', e.message)
        );
        await notifyOwner('A customer payment failed', [`${s.email} — they were emailed a link to update their card. Stripe retries automatically.`], { throttleMinutes: 0 });
      }
      break;
    }

    default:
      // Unhandled event — ignore silently
  }
  } catch (err) {
    console.error('[Webhook] handler error:', err.message);
    await notifyOwner('Stripe webhook handler error', [`Event: ${event.type} (${event.id})`, `Error: ${err.message}`, 'Stripe will retry the event.']);
    // Release the claim so Stripe's retry is processed, and tell Stripe to retry.
    await query('DELETE FROM stripe_events WHERE id=$1', [event.id]).catch(() => {});
    return res.sendStatus(500);
  }

  res.sendStatus(200);
});

export default router;
