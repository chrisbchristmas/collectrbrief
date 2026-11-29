// services/billing.js — Stripe checkout, billing portal and pause/resume in one place.
import Stripe from 'stripe';
import { query } from '../db/index.js';
import { clientOrigin, dashboardLink } from '../utils/plan.js';

export const stripe = process.env.STRIPE_SECRET_KEY ? new Stripe(process.env.STRIPE_SECRET_KEY) : null;

export const PRICE_TEXT = { monthly: '$9.99/month', annual: '$99/year' };

export function annualEnabled() {
  return Boolean(process.env.STRIPE_ANNUAL_PRICE_ID);
}

/**
 * Create a Stripe Checkout session (14-day trial) for a subscriber row { id, email, stripe_customer_id }.
 * @param {'monthly'|'annual'} planChoice
 */
export async function createCheckoutSession(subscriber, planChoice = 'monthly') {
  const annual = planChoice === 'annual' && annualEnabled();
  const origin = clientOrigin();
  const params = {
    mode: 'subscription',
    payment_method_types: ['card'],
    line_items: [{ price: annual ? process.env.STRIPE_ANNUAL_PRICE_ID : process.env.STRIPE_PRICE_ID, quantity: 1 }],
    metadata: { subscriber_id: subscriber.id, plan: annual ? 'annual' : 'monthly' },
    success_url: `${origin}/success?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${origin}/?cancelled=1`,
    subscription_data: {
      trial_period_days: 14,
      metadata: { subscriber_id: subscriber.id, plan: annual ? 'annual' : 'monthly' },
    },
    // Stripe account is shared with another product; override its brand name per session (needs newer API version)
    branding_settings: { display_name: 'CollectrBrief' },
  };
  // Reuse the Stripe customer when there is one, so referral credit and invoice history stay attached.
  if (subscriber.stripe_customer_id) params.customer = subscriber.stripe_customer_id;
  else params.customer_email = subscriber.email;
  return stripe.checkout.sessions.create(params, { apiVersion: '2025-09-30.clover' });
}

// What the configured Stripe key is allowed to do. The live key is a restricted key, and a missing
// permission only shows up when a customer clicks "cancel" or "update card" — so it is probed up
// front (requests against ids that do not exist: "no such customer" means allowed, a permission
// error means not). Cached for six hours; real calls update it as they succeed or fail.
const caps = { checkedAt: 0, portal: null, subscriptions: null };
const denied = e => e?.type === 'StripePermissionError' || e?.type === 'StripeAuthenticationError';
async function probe(fn, previous) {
  try { await fn(); return true; } catch (e) {
    if (denied(e)) return false;
    if (e?.type === 'StripeInvalidRequestError') return true; // reached the resource lookup: permitted
    return previous; // network trouble etc: no new information
  }
}
export async function stripeCapabilities() {
  if (!stripe) return { portal: false, subscriptions: false };
  // A failing result is rechecked after ten minutes, so fixing the key in Stripe clears the warning quickly.
  const failing = caps.portal === false || caps.subscriptions === false;
  if (caps.checkedAt && Date.now() - caps.checkedAt < (failing ? 600_000 : 6 * 3_600_000)) return caps;
  caps.portal = await probe(() => stripe.billingPortal.sessions.create({ customer: 'cus_capability_probe', return_url: clientOrigin() }), caps.portal);
  caps.subscriptions = await probe(() => stripe.subscriptions.update('sub_capability_probe', { metadata: { probe: '1' } }), caps.subscriptions);
  caps.checkedAt = Date.now();
  return caps;
}

// The Stripe account is shared with another product, so CollectrBrief uses its own portal
// configuration instead of touching the account default. Found by metadata, created once.
let portalConfigId = process.env.STRIPE_PORTAL_CONFIG_ID || null;
async function portalConfig() {
  if (portalConfigId) return portalConfigId;
  const list = await stripe.billingPortal.configurations.list({ limit: 100, active: true });
  const mine = list.data.find(c => c.metadata?.app === 'collectrbrief');
  if (mine) return (portalConfigId = mine.id);
  const origin = clientOrigin();
  const created = await stripe.billingPortal.configurations.create({
    business_profile: {
      headline: 'CollectrBrief — manage your subscription',
      privacy_policy_url: `${origin}/privacy`,
      terms_of_service_url: `${origin}/terms`,
    },
    features: {
      payment_method_update: { enabled: true },
      invoice_history: { enabled: true },
      subscription_cancel: { enabled: true, mode: 'at_period_end' },
    },
    default_return_url: origin,
    metadata: { app: 'collectrbrief' },
  });
  return (portalConfigId = created.id);
}

/** Stripe billing portal URL (update card, invoices, cancel) for a subscriber with a Stripe customer. */
export async function createPortalUrl(subscriber) {
  const base = { customer: subscriber.stripe_customer_id, return_url: dashboardLink(subscriber.id) };
  let configuration;
  try {
    configuration = await portalConfig();
  } catch (err) {
    console.error('[Billing] portal configuration unavailable, using the account default:', err.message);
  }
  try {
    const session = await stripe.billingPortal.sessions.create(configuration ? { ...base, configuration } : base);
    caps.portal = true;
    return session.url;
  } catch (err) {
    if (denied(err)) caps.portal = false;
    throw err;
  }
}

/**
 * Pause briefs (and, for paying accounts, charges) for N weeks. Stripe first: if it fails nothing changes.
 * @returns {Promise<Date>} when the pause ends
 */
export async function pauseSubscriber(subscriber, weeks) {
  const until = new Date(Date.now() + weeks * 7 * 86_400_000);
  if (stripe && subscriber.stripe_subscription_id && ['active', 'trialing', 'past_due'].includes(subscriber.subscription_status)) {
    try {
      await stripe.subscriptions.update(subscriber.stripe_subscription_id, {
        pause_collection: { behavior: 'void', resumes_at: Math.floor(until.getTime() / 1000) },
      });
      caps.subscriptions = true;
    } catch (err) {
      if (denied(err)) caps.subscriptions = false;
      throw err;
    }
  }
  await query(`UPDATE subscribers SET paused_until=$2, updated_at=NOW() WHERE id=$1`, [subscriber.id, until]);
  return until;
}

export async function resumeSubscriber(subscriber) {
  if (stripe && subscriber.stripe_subscription_id && ['active', 'trialing', 'past_due'].includes(subscriber.subscription_status)) {
    await stripe.subscriptions.update(subscriber.stripe_subscription_id, { pause_collection: '' });
  }
  await query(`UPDATE subscribers SET paused_until=NULL, updated_at=NOW() WHERE id=$1`, [subscriber.id]);
}
