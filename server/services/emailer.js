// services/emailer.js — Resend transactional email (REST API, no SDK)
// Free tier: 3,000 emails/mo, 100/day. Pro $20/mo for 50k/mo.

import { signToken } from '../utils/token.js';

const FROM_EMAIL = process.env.FROM_EMAIL || 'briefs@collectrbrief.com';
const FROM_NAME = 'CollectrBrief';
const CLIENT_ORIGIN = process.env.CLIENT_ORIGIN || 'https://collectrbrief.com';
// CAN-SPAM requires a real physical postal address (street address, PO box, or
// commercial mail receiving agency) in every commercial email footer.
// TODO: set COMPANY_MAILING_ADDRESS in .env — until then this is a visible placeholder, not a real fix.
const COMPANY_ADDRESS = process.env.COMPANY_MAILING_ADDRESS || '[TODO: add CAN-SPAM-compliant mailing address]';

/**
 * CAN-SPAM compliant footer: physical address + one-click unsubscribe.
 * Every commercial/transactional email must include this.
 * @param {string|null} subscriberId - if present, links to the real unsubscribe endpoint
 */
function canSpamFooter(subscriberId) {
  const unsubUrl = subscriberId
    ? `${CLIENT_ORIGIN}/unsubscribe?id=${subscriberId}&t=${signToken(subscriberId)}`
    : `${CLIENT_ORIGIN}/unsubscribe`;
  return `
    <div style="text-align:center;color:#bbb;font-size:12px;padding:16px 0;margin-top:16px;border-top:1px solid #eee">
      <p style="margin:0 0 4px">${COMPANY_ADDRESS}</p>
      <p style="margin:0"><a href="${unsubUrl}" style="color:#bbb">Unsubscribe</a></p>
    </div>`;
}

/**
 * Send the weekly brief to a subscriber.
 * @param {string} toEmail
 * @param {string} subject
 * @param {string} htmlContent
 * @param {string} subscriberId - used for unsubscribe link
 */
export async function sendBrief(toEmail, subject, htmlContent, subscriberId) {
  if (!process.env.RESEND_API_KEY) {
    console.warn(`[Emailer] No RESEND_API_KEY — would have sent to ${toEmail}`);
    console.log(`[Emailer] Subject: ${subject}`);
    return { messageId: 'mock-' + Date.now(), mock: true };
  }

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: `${FROM_NAME} <${FROM_EMAIL}>`, to: [toEmail], subject, html: htmlContent }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Resend error: ${body.message || res.status}`);
  return { messageId: body.id, statusCode: res.status };
}

/**
 * Shared shell for the short account emails below.
 */
function shell(bodyHtml, subscriberId) {
  return `
<!DOCTYPE html>
<html>
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="font-family:Georgia,serif;background:#f9f6f1;margin:0;padding:0">
  <div style="max-width:600px;margin:0 auto;padding:40px 24px">
    <div style="text-align:center;margin-bottom:28px">
      <span style="font-size:28px;font-weight:700;color:#1a1a1a;letter-spacing:-0.5px">CollectrBrief</span>
    </div>
    ${bodyHtml}
    <p style="color:#888;font-size:14px;margin-top:28px">Questions? Reply to this email — we read everything.</p>
    <p style="color:#888;font-size:14px">— The CollectrBrief team</p>
    ${canSpamFooter(subscriberId)}
  </div>
</body>
</html>`;
}

const P = 'color:#444;line-height:1.7;font-size:16px';
const H2 = 'color:#1a1a1a;font-size:22px;margin:0 0 16px';
const button = (href, text) => `
    <div style="text-align:center;margin:28px 0">
      <a href="${href}" style="display:inline-block;background:#1a1a1a;color:#fff;padding:12px 28px;border-radius:6px;text-decoration:none;font-size:15px;font-weight:600">${text}</a>
    </div>`;
const escText = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const hi = firstName => (firstName ? `, ${escText(firstName)}` : '');

/**
 * Welcome email after checkout. The first brief is generated right away, so this says so
 * and states plainly when the trial ends and what is charged.
 * @param {{ trialEndsAt?: Date|string|null, priceText?: string, dashUrl?: string, billingUrl?: string }} info
 */
export async function sendWelcome(toEmail, firstName, subscriberId, info = {}) {
  const { trialEndsAt = null, priceText = '$9.99/month', dashUrl = null, billingUrl = null } = info;
  const endDate = trialEndsAt ? new Date(trialEndsAt).toLocaleDateString('en-US', { month: 'long', day: 'numeric' }) : null;
  const subject = `Welcome to CollectrBrief — your first brief is on its way`;
  const html = shell(`
    <h2 style="${H2}">You're in${hi(firstName)} 🎉</h2>
    <p style="${P}">
      Your first brief is being put together now and will land in this inbox within a few minutes:
      what your items actually sold for over the last 7 days, the trend, and an AI-written buy / hold / watch take.
    </p>
    <p style="${P}">After that it arrives every Sunday morning. No fluff, no generic market news — just your items.</p>
    ${endDate ? `<p style="${P}">Your 14-day free trial runs until <strong>${endDate}</strong>. After that it is ${priceText}. Cancel any time before then and you pay nothing.</p>` : ''}
    ${dashUrl ? button(dashUrl, 'Open my dashboard →') : ''}
    ${billingUrl ? `<p style="color:#888;font-size:14px;text-align:center">Need to change your card or see invoices? <a href="${billingUrl}" style="color:#888">Manage billing</a></p>` : ''}`, subscriberId);
  return sendBrief(toEmail, subject, html, null);
}

/** Free plan: confirm the email address before any brief is sent (double opt-in). */
export async function sendFreeConfirm(toEmail, firstName, confirmUrl) {
  const subject = `Confirm your email to start your free CollectrBrief`;
  const html = shell(`
    <h2 style="${H2}">One click to start${hi(firstName)}</h2>
    <p style="${P}">Confirm your email and your first brief — real sold prices for your item over the last 7 days — arrives within a few minutes. Then every Sunday morning.</p>
    ${button(confirmUrl, 'Confirm and send my first brief →')}
    <p style="color:#888;font-size:14px">The free plan tracks 1 item. No card, no trial clock. If you did not sign up, ignore this email and nothing happens.</p>`, null);
  return sendBrief(toEmail, subject, html, null);
}

/** One-shot reminder for a signup that stopped at the payment page. */
export async function sendCheckoutReminder(toEmail, firstName, checkoutUrl, freeUrl, subscriberId) {
  const subject = `Your CollectrBrief watchlist is saved — one step left`;
  const html = shell(`
    <h2 style="${H2}">Your watchlist is saved${hi(firstName)}</h2>
    <p style="${P}">You set up your watchlist but did not finish, so no brief has been sent yet. Pick up where you left off — your first brief arrives minutes after you finish.</p>
    ${button(checkoutUrl, 'Finish — 14 days free →')}
    <p style="${P}">Not ready to put a card in? Start on the free plan instead: one item, real sold prices every Sunday, no card.</p>
    <p style="text-align:center;margin:20px 0"><a href="${freeUrl}" style="color:#1a1a1a;font-weight:700;font-size:15px">Start free with one item →</a></p>
    <p style="color:#888;font-size:14px">This is the only reminder we will send.</p>`, subscriberId);
  return sendBrief(toEmail, subject, html, null);
}

/** A renewal payment failed: say so and link straight to the card update page. */
export async function sendPaymentFailed(toEmail, firstName, billingUrl, subscriberId) {
  const subject = `Action needed: your CollectrBrief payment did not go through`;
  const html = shell(`
    <h2 style="${H2}">Your payment did not go through${hi(firstName)}</h2>
    <p style="${P}">We could not charge the card on file for your CollectrBrief subscription. It is usually an expired card or a bank hold.</p>
    <p style="${P}">Your briefs are on hold until this is sorted. Updating your card takes about a minute:</p>
    ${button(billingUrl, 'Update my card →')}
    <p style="color:#888;font-size:14px">We will retry the charge automatically. If you would rather stop, you can cancel from the same page.</p>`, subscriberId);
  return sendBrief(toEmail, subject, html, null);
}

/** Someone tried to sign up with an address that already has an account: send that address its own links. */
export async function sendManageLink(toEmail, firstName, dashUrl, subscriberId) {
  const subject = `Your CollectrBrief account link`;
  const html = shell(`
    <h2 style="${H2}">You already have an account${hi(firstName)}</h2>
    <p style="${P}">Someone (hopefully you) just tried to sign up with this address. It is already subscribed, so nothing was changed. Use this link to see your dashboard, change your watchlist or manage your plan:</p>
    ${button(dashUrl, 'Open my dashboard →')}
    <p style="color:#888;font-size:14px">If this was not you, ignore this email.</p>`, subscriberId);
  return sendBrief(toEmail, subject, html, null);
}

/**
 * Send a price alert notification email.
 * @param {string} toEmail
 * @param {string|null} firstName
 * @param {object} alert  — { label, direction, threshold }
 * @param {number} currentAvg — the current market avg that triggered the alert
 * @param {string} dashUrl — link to the subscriber's dashboard
 */
export async function sendAlertNotification(toEmail, firstName, alert, currentAvg, dashUrl, subscriberId) {
  const dir = alert.direction === 'above' ? 'above' : 'below';
  const icon = alert.direction === 'above' ? '📈' : '📉';
  const subject = `${icon} Alert: ${alert.label} is now ${dir} $${Number(alert.threshold).toLocaleString()}`;

  const html = `
<!DOCTYPE html>
<html>
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="font-family:Georgia,serif;background:#f9f6f1;margin:0;padding:0">
  <div style="max-width:600px;margin:0 auto;padding:40px 24px">
    <div style="text-align:center;margin-bottom:24px">
      <span style="font-size:26px;font-weight:700;color:#1a1a1a;letter-spacing:-0.5px">CollectrBrief</span>
      <p style="color:#888;font-size:13px;margin:4px 0">Price Alert</p>
    </div>
    <div style="background:${alert.direction === 'above' ? '#dcfce7' : '#fee2e2'};border-radius:8px;padding:20px 24px;margin-bottom:24px;text-align:center">
      <div style="font-size:32px;margin-bottom:8px">${icon}</div>
      <div style="font-size:20px;font-weight:700;color:${alert.direction === 'above' ? '#166534' : '#991b1b'}">
        ${alert.label}
      </div>
      <div style="color:#444;font-size:15px;margin-top:8px">
        Current market avg: <strong>$${Number(currentAvg).toLocaleString()}</strong>
      </div>
      <div style="color:#666;font-size:14px;margin-top:4px">
        Your alert: ${dir} $${Number(alert.threshold).toLocaleString()}
      </div>
    </div>
    <div style="text-align:center;margin-bottom:32px">
      <a href="${dashUrl}" style="display:inline-block;background:#1a1a1a;color:#fff;padding:12px 28px;border-radius:6px;text-decoration:none;font-size:15px;font-weight:600">
        View my dashboard →
      </a>
    </div>
    <p style="color:#bbb;font-size:12px;text-align:center">CollectrBrief · This alert has been marked as triggered and won't fire again.</p>
    ${canSpamFooter(subscriberId)}
  </div>
</body>
</html>`;

  return sendBrief(toEmail, subject, html, null);
}

/**
 * Trial nudge — Day 3: encourage them to flesh out a thin watchlist.
 */
export async function sendTrialDay3Nudge(toEmail, firstName, watchlistCount, prefsUrl, subscriberId) {
  const subject = `Quick tip: get more out of your CollectrBrief trial`;
  const html = `
<!DOCTYPE html>
<html>
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="font-family:Georgia,serif;background:#f9f6f1;margin:0;padding:0">
  <div style="max-width:600px;margin:0 auto;padding:40px 24px">
    <div style="text-align:center;margin-bottom:24px">
      <span style="font-size:26px;font-weight:700;color:#1a1a1a;letter-spacing:-0.5px">CollectrBrief</span>
    </div>
    <h2 style="color:#1a1a1a;font-size:20px;margin-bottom:16px">Hey${firstName ? ` ${firstName}` : ''}, your next brief lands this Sunday</h2>
    <p style="color:#444;line-height:1.7;font-size:16px">
      You're tracking <strong>${watchlistCount} item${watchlistCount === 1 ? '' : 's'}</strong> right now.
      ${watchlistCount < 5
        ? `You can add up to 15 — the more specific items you track, the more useful your Sunday brief becomes.`
        : `Nice list. Make sure every item is as specific as possible (grade, set, year) for the sharpest price matches.`}
    </p>
    <p style="color:#444;line-height:1.7;font-size:16px">
      Two minutes now makes Sunday's brief a lot more useful.
    </p>
    <div style="text-align:center;margin:28px 0">
      <a href="${prefsUrl}" style="display:inline-block;background:#1a1a1a;color:#fff;padding:12px 28px;border-radius:6px;text-decoration:none;font-size:15px;font-weight:600">
        Review my watchlist →
      </a>
    </div>
    <p style="color:#888;font-size:14px">Questions? Just reply — we read everything.</p>
    <p style="color:#888;font-size:14px">— The CollectrBrief team</p>
    ${canSpamFooter(subscriberId)}
  </div>
</body>
</html>`;

  return sendBrief(toEmail, subject, html, null);
}

/**
 * Trial nudge — Day 12: trial ends in 2 days, highest-leverage conversion email.
 */
export async function sendTrialEndingNudge(toEmail, firstName, trialEndsAt, subscriberId, priceText = '$9.99/month') {
  const endDate = new Date(trialEndsAt).toLocaleDateString('en-US', { month: 'long', day: 'numeric' });
  const subject = `Your CollectrBrief trial ends ${endDate} — here's what continues`;
  const html = `
<!DOCTYPE html>
<html>
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="font-family:Georgia,serif;background:#f9f6f1;margin:0;padding:0">
  <div style="max-width:600px;margin:0 auto;padding:40px 24px">
    <div style="text-align:center;margin-bottom:24px">
      <span style="font-size:26px;font-weight:700;color:#1a1a1a;letter-spacing:-0.5px">CollectrBrief</span>
    </div>
    <h2 style="color:#1a1a1a;font-size:20px;margin-bottom:16px">Your trial ends ${endDate}${firstName ? `, ${firstName}` : ''}</h2>
    <p style="color:#444;line-height:1.7;font-size:16px">
      After that, your card will be charged ${priceText} and your weekly brief keeps arriving every Sunday —
      no action needed on your end.
    </p>
    <div style="background:#fff;border:1px solid #eee;border-radius:8px;padding:20px 24px;margin:24px 0">
      <p style="margin:0 0 10px;color:#1a1a1a;font-weight:700;font-size:15px">What continues:</p>
      <ul style="margin:0;padding-left:20px;color:#555;font-size:14px;line-height:1.9">
        <li>Weekly sold prices from eBay, Goldin, TCGplayer & more for your items</li>
        <li>AI-written buy / hold / watch take</li>
        <li>Price alerts and trend tracking</li>
        <li>Your full brief archive and dashboard</li>
      </ul>
    </div>
    <p style="color:#444;line-height:1.7;font-size:16px">
      Not for you? Cancel anytime before ${endDate} from any brief email or your dashboard — no charge, no questions.
    </p>
    <p style="color:#888;font-size:14px;margin-top:24px">Questions? Just reply — we read everything.</p>
    <p style="color:#888;font-size:14px">— The CollectrBrief team</p>
    ${canSpamFooter(subscriberId)}
  </div>
</body>
</html>`;

  return sendBrief(toEmail, subject, html, null);
}

/**
 * Win-back email — sent once, 30 days after cancellation.
 */
export async function sendWinBackEmail(toEmail, firstName, resubscribeUrl, subscriberId) {
  const subject = `Here's what you've missed on CollectrBrief`;
  const html = `
<!DOCTYPE html>
<html>
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="font-family:Georgia,serif;background:#f9f6f1;margin:0;padding:0">
  <div style="max-width:600px;margin:0 auto;padding:40px 24px">
    <div style="text-align:center;margin-bottom:24px">
      <span style="font-size:26px;font-weight:700;color:#1a1a1a;letter-spacing:-0.5px">CollectrBrief</span>
    </div>
    <h2 style="color:#1a1a1a;font-size:20px;margin-bottom:16px">It's been a month${firstName ? `, ${firstName}` : ''} — here's what's happened</h2>
    <p style="color:#444;line-height:1.7;font-size:16px">
      The market hasn't stood still. Sold prices have kept moving across sports cards, Pokémon, comics, and coins —
      and your specific items may have moved with them.
    </p>
    <p style="color:#444;line-height:1.7;font-size:16px">
      Coming back takes 30 seconds — same $9.99/month with 14 days free, or the free plan with one item and no card.
    </p>
    <div style="text-align:center;margin:28px 0">
      <a href="${resubscribeUrl}" style="display:inline-block;background:#1a1a1a;color:#fff;padding:12px 28px;border-radius:6px;text-decoration:none;font-size:15px;font-weight:600">
        Restart my brief →
      </a>
    </div>
    <p style="color:#888;font-size:14px">This is the only email you'll get about this — no further follow-ups.</p>
    <p style="color:#888;font-size:14px">— The CollectrBrief team</p>
    ${canSpamFooter(subscriberId)}
  </div>
</body>
</html>`;

  return sendBrief(toEmail, subject, html, null);
}
