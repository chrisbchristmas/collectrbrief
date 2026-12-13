// routes/public.js — Public, no-auth pages served by the API
// /b/:briefId?t=<token>   — shareable web version of a brief
// /sample                 — latest public sample brief (landing page CTA)
// /market/:nicheSlug      — weekly SEO market roundup page
// POST /api/public/price-check — free single-item lookup lead magnet

import { Router } from 'express';
import { query } from '../db/index.js';
import { verifyToken } from '../utils/token.js';
import { fetchSoldSales, computeTrend, computeInsights } from '../services/cardhedge.js';
import { MARKET_NICHES, fetchItems } from '../services/publicContent.js';

const router = Router();

// Pages are baked (in the DB) with whatever API_ORIGIN was set at generation time.
// Normalise at serve time so canonicals/links always point at the public origin
// (www.collectrbrief.com proxies these paths to this service).
const LEGACY_ORIGIN = 'https://collectrbrief-api.onrender.com';
const publicOrigin = () => process.env.API_ORIGIN || LEGACY_ORIGIN;
const withOrigin = html => String(html)
  .split(LEGACY_ORIGIN).join(publicOrigin())
  .split(encodeURIComponent(LEGACY_ORIGIN)).join(encodeURIComponent(publicOrigin()));


// Serve-time SEO pass for baked pages: guarantee one <h1> and a JSON-LD block.
// Pages are stored in the DB at generation time, so patching here fixes old and new rows.
const attr = (html, re) => (html.match(re) || [])[1] || '';
const jsonLdSafe = o => JSON.stringify(o).replace(/</g, '\u003c');
function seoify(html, type = 'WebPage') {
  let out = String(html);
  const title = attr(out, /<title>([^<]*)<\/title>/).replace(/\s*[·|]\s*CollectrBrief\s*$/, '').trim();
  if (!/<h1[\s>]/i.test(out) && title) {
    out = out.replace(
      /<p style="([^"]*)">\s*SAMPLE BRIEF[^<]*<\/p>/,
      (_m, st) => `<h1 style="${st};font-weight:400">${title}</h1>`
    );
  }
  if (!/application\/ld\+json/i.test(out) && title) {
    const url = attr(out, /<link rel="canonical" href="([^"]+)"/);
    const description = attr(out, /<meta name="description" content="([^"]*)"/)
      .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
    const site = process.env.CLIENT_ORIGIN || 'https://www.collectrbrief.com';
    const ld = {
      '@context': 'https://schema.org',
      '@type': type,
      name: title,
      ...(description && { description }),
      ...(url && { url }),
      inLanguage: 'en',
      isPartOf: { '@type': 'WebSite', name: 'CollectrBrief', url: site },
      publisher: { '@type': 'Organization', name: 'CollectrBrief', url: site },
    };
    out = out.replace('</head>', `<script type="application/ld+json">${jsonLdSafe(ld)}</script></head>`);
  }
  return out;
}

// Very light in-memory rate limit: max 8 lookups per IP per hour.
// Resets on process restart — acceptable for a free-tier abuse guard.
const rateLimitMap = new Map();
function isRateLimited(ip) {
  const now = Date.now();
  const windowMs = 60 * 60 * 1000;
  const hits = (rateLimitMap.get(ip) || []).filter(t => now - t < windowMs);
  hits.push(now);
  rateLimitMap.set(ip, hits);
  return hits.length > 8;
}

// POST /api/public/price-check — { keywords, email? }
// Returns a single free trend lookup. If email is provided, stores the lead
// for follow-up (no email is sent synchronously — keeps this endpoint fast).
router.post('/api/public/price-check', async (req, res, next) => {
  try {
    const ip = req.headers['cf-connecting-ip'] || req.ip; // not raw X-Forwarded-For: its first hop is client-controlled
    if (isRateLimited(ip)) {
      return res.status(429).json({ error: 'Too many lookups — try again in a bit.' });
    }

    const keywords = String(req.body?.keywords || '').trim().slice(0, 120);
    const email = req.body?.email ? String(req.body.email).trim().toLowerCase().slice(0, 200) : null;

    if (keywords.length < 3) {
      return res.status(400).json({ error: 'Enter an item name (e.g. "PSA 10 Charizard Base Set")' });
    }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'Invalid email address' });
    }

    const sales = await fetchSoldSales(keywords, { limit: 12, daysBack: 14 });
    const trend = computeTrend(sales);
    const insights = computeInsights(sales);
    const result = {
      keywords,
      trend,
      insights,
      recentSales: sales.slice(0, 5).map(s => ({ title: s.title, price: s.price, source: s.source, date: s.date })),
    };

    await query(
      `INSERT INTO price_check_leads (email, keywords, result) VALUES ($1, $2, $3)`,
      [email, keywords, JSON.stringify(result)]
    ).catch(err => console.warn('[PriceCheck] Lead insert failed:', err.message));

    res.json(result);
  } catch (err) {
    next(err);
  }
});

// GET /api/public/weekly-movers — this week's movers with their recent sold listings.
// Data feed for the video pipeline. Same lookups as the /trending page, so no per-IP
// limit; a 30-min in-memory cache protects the upstream card-data quota instead.
let moversCache = { at: 0, data: null };
router.get('/api/public/weekly-movers', async (req, res, next) => {
  try {
    if (!moversCache.data || Date.now() - moversCache.at > 30 * 60 * 1000) {
      const ranked = [];
      for (const niche of MARKET_NICHES) {
        const items = await fetchItems(niche.items).catch(() => []);
        for (const it of items) ranked.push({ ...it, niche: niche.name });
      }
      ranked.sort((a, b) => Math.abs(b.trend.pctChange || 0) - Math.abs(a.trend.pctChange || 0));
      moversCache = {
        at: Date.now(),
        data: {
          generatedAt: new Date().toISOString(),
          movers: ranked.slice(0, 12).map((it, i) => ({
            rank: i + 1,
            label: it.label,
            keywords: it.keywords,
            niche: it.niche,
            trend: it.trend,
            sales: it.sales.slice(0, 10).map(s => ({
              title: s.title, price: s.price, source: s.source, date: s.date, grader: s.grader, grade: s.grade,
            })),
          })),
        },
      };
    }
    res.json(moversCache.data);
  } catch (err) {
    next(err);
  }
});

// POST /api/public/list-signup — { email }: free weekly-sample list. Reuses price_check_leads (keywords='weekly-list').
router.post('/api/public/list-signup', async (req, res, next) => {
  try {
    const ip = req.headers['cf-connecting-ip'] || req.ip;
    if (isRateLimited(ip)) return res.status(429).json({ error: 'Too many requests — try again later.' });
    const email = String(req.body?.email || '').trim().toLowerCase().slice(0, 200);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: 'Invalid email address' });
    await query(
      `INSERT INTO price_check_leads (email, keywords) SELECT $1, 'weekly-list'
       WHERE NOT EXISTS (SELECT 1 FROM price_check_leads WHERE email=$1 AND keywords='weekly-list')`,
      [email]
    );
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// GET /b/:briefId — tokenized shareable brief
router.get('/b/:briefId', async (req, res, next) => {
  try {
    if (!verifyToken(req.params.briefId, req.query.t)) {
      return res.status(403).send(shell('Link invalid', '<p>This share link is not valid.</p>'));
    }
    const r = await query(
      `SELECT generated_html FROM briefs WHERE id=$1 AND generated_html IS NOT NULL`,
      [req.params.briefId]
    );
    if (r.rows.length === 0) return res.status(404).send(shell('Not found', '<p>This brief no longer exists.</p>'));
    res.setHeader('Content-Type', 'text/html');
    // Robots: shared briefs shouldn't be indexed (they're personal)
    res.setHeader('X-Robots-Tag', 'noindex');
    res.send(injectCta(r.rows[0].generated_html));
  } catch (err) {
    next(err);
  }
});

// GET /sample — latest weekly sample brief (public, indexable)
router.get('/sample', async (req, res, next) => {
  try {
    const r = await query(`SELECT html FROM sample_briefs ORDER BY week_of DESC LIMIT 1`);
    if (r.rows.length === 0) {
      return res.status(404).send(shell('Coming soon', '<p>The sample brief is generated every Sunday. Check back shortly.</p>'));
    }
    res.setHeader('Content-Type', 'text/html');
    res.send(seoify(withOrigin(injectCta(r.rows[0].html)), 'WebPage'));
  } catch (err) {
    next(err);
  }
});

// GET /market/:nicheSlug — latest market roundup for a niche (SEO page)
router.get('/market/:nicheSlug', async (req, res, next) => {
  try {
    const slug = String(req.params.nicheSlug).toLowerCase().replace(/[^a-z0-9-]/g, '');
    const r = await query(
      `SELECT html FROM market_pages WHERE niche_slug=$1 ORDER BY week_of DESC LIMIT 1`,
      [slug]
    );
    if (r.rows.length === 0) return res.status(404).send(shell('Not found', '<p>No market page for this niche yet.</p>'));
    res.setHeader('Content-Type', 'text/html');
    res.send(seoify(withOrigin(r.rows[0].html), 'CollectionPage'));
  } catch (err) {
    next(err);
  }
});

// GET /trending — this week's biggest movers across all niches (SEO + shareable)
router.get('/trending', async (req, res, next) => {
  try {
    const r = await query(`SELECT html FROM trending_pages ORDER BY week_of DESC LIMIT 1`);
    if (r.rows.length === 0) {
      return res.status(404).send(shell('Coming soon', '<p>The trending leaderboard is generated every Sunday. Check back shortly.</p>'));
    }
    res.setHeader('Content-Type', 'text/html');
    res.send(seoify(withOrigin(r.rows[0].html), 'CollectionPage'));
  } catch (err) {
    next(err);
  }
});

// GET /sitemap.xml — sitemap for THIS domain's own content pages (sample, market/*, trending).
// Kept separate from the client's sitemap.xml since these pages are served from
// collectrbrief-api.onrender.com, a different origin — Google Search Console
// requires a distinct verified property + sitemap per origin.
router.get(['/sitemap.xml', '/sitemap-content.xml'], async (req, res, next) => {
  try {
    const apiOrigin = process.env.API_ORIGIN || 'https://collectrbrief-api.onrender.com';
    // lastmod = the week each page was last regenerated.
    const nicheRows = await query(`SELECT niche_slug, MAX(week_of)::text AS lastmod FROM market_pages GROUP BY niche_slug ORDER BY niche_slug`);
    const latest = (await query(
      `SELECT (SELECT MAX(week_of)::text FROM sample_briefs) AS sample, (SELECT MAX(week_of)::text FROM trending_pages) AS trending`
    )).rows[0] || {};
    const urls = [
      { loc: `${apiOrigin}/sample`, lastmod: latest.sample, changefreq: 'weekly', priority: '0.8' },
      { loc: `${apiOrigin}/trending`, lastmod: latest.trending, changefreq: 'weekly', priority: '0.8' },
      ...nicheRows.rows.map(r => ({ loc: `${apiOrigin}/market/${r.niche_slug}`, lastmod: r.lastmod, changefreq: 'weekly', priority: '0.7' })),
    ];
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map(u => `  <url>\n    <loc>${u.loc}</loc>\n${u.lastmod ? `    <lastmod>${u.lastmod}</lastmod>\n` : ''}    <changefreq>${u.changefreq}</changefreq>\n    <priority>${u.priority}</priority>\n  </url>`).join('\n')}
</urlset>`;
    res.setHeader('Content-Type', 'application/xml');
    res.send(xml);
  } catch (err) {
    next(err);
  }
});

// GET /robots.txt — points crawlers at this domain's own sitemap
router.get('/robots.txt', (req, res) => {
  const apiOrigin = process.env.API_ORIGIN || 'https://collectrbrief-api.onrender.com';
  res.setHeader('Content-Type', 'text/plain');
  res.send(`User-agent: *\nAllow: /sample\nAllow: /market/\nAllow: /trending\nDisallow: /b/\nDisallow: /api/\nSitemap: ${apiOrigin}/sitemap-content.xml\n`);
});

// GET /google11c1ff63d4017769.html — Search Console ownership verification file
// for this origin (collectrbrief-api.onrender.com), a separate property from
// the main www.collectrbrief.com domain since /sample, /market/*, /trending
// are served here, not by the static client.
router.get('/google11c1ff63d4017769.html', (req, res) => {
  res.setHeader('Content-Type', 'text/html');
  res.send('google-site-verification: google11c1ff63d4017769.html');
});

// Append a signup CTA banner to shared/sample brief HTML
function injectCta(html) {
  const origin = process.env.CLIENT_ORIGIN || 'https://www.collectrbrief.com';
  const cta = `
  <div style="max-width:620px;margin:0 auto;padding:0 16px 40px;font-family:Georgia,serif">
    <div style="background:#1a1a1a;border-radius:8px;padding:28px 24px;text-align:center">
      <p style="color:#fff;font-size:18px;font-weight:700;margin:0 0 6px">Want this for YOUR collection?</p>
      <p style="color:#aaa;font-size:14px;margin:0 0 16px">Your items. Your prices. Every Sunday. 14 days free.</p>
      <a href="${origin}/subscribe" style="display:inline-block;background:#fff;color:#1a1a1a;font-weight:700;padding:12px 28px;border-radius:6px;text-decoration:none;font-size:15px">Start your free trial →</a>
    </div>
  </div>`;
  return html.includes('</body>') ? html.replace('</body>', cta + '</body>') : html + cta;
}

function shell(title, body) {
  return `<!DOCTYPE html><html><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} · CollectrBrief</title></head>
<body style="font-family:Georgia,serif;background:#f9f6f1;margin:0;padding:60px 16px;text-align:center">
<div style="max-width:480px;margin:0 auto"><h1 style="font-size:24px;color:#1a1a1a">CollectrBrief</h1><h2 style="font-size:18px;color:#444">${title}</h2>${body}
<p><a href="${process.env.CLIENT_ORIGIN || 'https://www.collectrbrief.com'}" style="color:#888">← collectrbrief.com</a></p></div></body></html>`;
}

export default router;
