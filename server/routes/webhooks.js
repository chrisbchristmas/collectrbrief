// routes/webhooks.js — Stripe webhook handler
import { Router } from 'express';
import Stripe from 'stripe';
import { query } from '../db/index.js';
import { sendWelcome } from '../services/emailer.js';

const router = Router();

// Event de-duplication (table stripe_events, created at startup by db/schema.sql):
// Stripe retries and replays must not resend welcome emails or double-credit referrals.
const stripe = process.env.STRIPE_SECRET_KEY ? new Stripe(process.env.STRIPE_SECRET_KEY) : null;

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

      await query(
        `UPDATE subscribers
         SET stripe_customer_id=$1, stripe_subscription_id=$2,
             subscription_status=$4, plan='pro', updated_at=NOW()
         WHERE id=$3`,
        // Trial signups complete checkout with no payment due: mark 'trialing' so the
        // day-3 / day-12 nudges fire; customer.subscription.updated flips to 'active' at trial end.
        [session.customer, session.subscription, subscriberId, session.payment_status === 'paid' ? 'active' : 'trialing']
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

      // Send welcome email
      const sub = await query('SELECT email, first_name FROM subscribers WHERE id=$1', [subscriberId]);
      if (sub.rows.length > 0) {
        await sendWelcome(sub.rows[0].email, sub.rows[0].first_name, subscriberId).catch(e =>
          console.error('[Webhook] Welcome email failed:', e.message)
        );
      }
      break;
    }

    case 'customer.subscription.updated': {
      const subscription = event.data.object;
      const customerId = subscription.customer;
      await query(
        `UPDATE subscribers
         SET subscription_status=$1, stripe_subscription_id=$2, updated_at=NOW()
         WHERE stripe_customer_id=$3`,
        [subscription.status, subscription.id, customerId]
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
      break;
    }

    default:
      // Unhandled event — ignore silently
  }
  } catch (err) {
    console.error('[Webhook] handler error:', err.message);
    // Release the claim so Stripe's retry is processed, and tell Stripe to retry.
    await query('DELETE FROM stripe_events WHERE id=$1', [event.id]).catch(() => {});
    return res.sendStatus(500);
  }

  res.sendStatus(200);
});

export default router;
