// utils/plan.js — plan tiers + the public URLs used in emails.
//
// Tiers:
//   Pro  — plan='pro' (set by the Stripe checkout webhook) or any 'trialing' account
//          (this also grandfathers the pre-Stripe accounts, which sit at trialing/free).
//   Free — plan='free' + subscription_status='active' (email-confirmed, no card):
//          1 watchlist item, weekly sold prices, no AI take.

import { signToken } from './token.js';

export const FREE_MAX_ITEMS = 1;
export const PRO_MAX_ITEMS = 15;

export function isPro(sub) {
  return Boolean(sub) && (sub.plan === 'pro' || sub.subscription_status === 'trialing');
}

export function maxItems(sub) {
  return isPro(sub) ? PRO_MAX_ITEMS : FREE_MAX_ITEMS;
}

export function clientOrigin() {
  return (process.env.CLIENT_ORIGIN || 'https://www.collectrbrief.com').replace(/\/$/, '');
}

// Public base URL of THIS API service (email links that must hit the API directly).
// RENDER_EXTERNAL_URL is set automatically by Render on web services.
export function apiBase() {
  return (process.env.API_BASE_URL || process.env.RENDER_EXTERNAL_URL || 'https://collectrbrief-api.onrender.com').replace(/\/$/, '');
}

// Signed one-click account links: /api/subscribers/:id/<action>?token=...
// action: 'checkout' (start/resume Stripe checkout), 'billing' (Stripe billing portal), 'confirm' (free-plan email confirm)
export function accountLink(subscriberId, action, params = {}) {
  const qs = new URLSearchParams({ token: signToken(subscriberId), ...params }).toString();
  return `${apiBase()}/api/subscribers/${subscriberId}/${action}?${qs}`;
}

export function dashboardLink(subscriberId) {
  return `${clientOrigin()}/dashboard?id=${subscriberId}&token=${signToken(subscriberId)}`;
}
