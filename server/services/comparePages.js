// services/comparePages.js — static "CollectrBrief vs X" SEO pages (served at /compare/:slug).
// Facts here were checked against each vendor's public pages in Dec 2026. Keep claims
// verifiable and fair: a page that trashes a competitor won't rank or convert. Re-check
// prices before editing; never invent features or numbers.

const CHECKED = 'December 2026';

const US = {
  name: 'CollectrBrief',
  price: '$9.99/month, 14-day free trial',
  data: 'Real sold prices (eBay, Heritage, Fanatics) for the specific items on your watchlist',
  format: 'A personalised brief emailed every Sunday, with a buy / hold / watch take per item',
  cats: 'Sports cards, Pokémon, comics and coins',
  best: 'You want a weekly digest on your own items without logging in to check.',
};

export const COMPARISONS = [
  {
    slug: 'card-ladder',
    them: 'Card Ladder',
    title: 'CollectrBrief vs Card Ladder: Which Card Price Tool Fits You?',
    intro: 'Card Ladder is a searchable price guide and portfolio dashboard. CollectrBrief is a weekly email on just your items. They solve different problems, so here is an honest side-by-side.',
    row: {
      price: 'Free tier; Pro $19.99/month or $199.99/year (7-day trial)',
      data: 'Sales data across many platforms, price guide search, collection tracking and market indexes',
      format: 'Website and iPhone app you log in to and explore',
      cats: 'Sports cards and Pokémon',
      best: 'You want to research any card on demand, chart it, and track a large collection.',
    },
    chooseUs: 'You would rather get a short Sunday email about the 5–20 items you actually own or want, and you do not want another dashboard to check.',
    chooseThem: 'You need deep, on-demand research across the whole market, long price charts, or a full collection portfolio.',
  },
  {
    slug: 'collectr',
    them: 'Collectr',
    title: 'CollectrBrief vs Collectr: Portfolio App or Weekly Price Brief?',
    intro: 'Despite the similar names these are different products. Collectr is a portfolio app for scanning and valuing a collection. CollectrBrief is a weekly price email for the items you pick. They also work well together.',
    row: {
      price: 'Free app with a paid Pro tier (unlimited camera scans, full price history, export)',
      data: 'Market value for raw, graded and sealed items, charted like a portfolio',
      format: 'Mobile and web app with camera scanning',
      cats: '20+ trading card games including Pokémon, Magic and Yu-Gi-Oh!',
      best: 'You want to scan cards, track total collection value and see gains and losses.',
    },
    chooseUs: 'You collect sports cards, comics or coins as well as trading cards, or you want sold-price commentary delivered to your inbox rather than another app.',
    chooseThem: 'You mainly collect trading card games and want fast camera scanning and a live portfolio value.',
  },
  {
    slug: '130point',
    them: '130point',
    title: 'CollectrBrief vs 130point: Sold-Price Lookup vs Weekly Brief',
    intro: '130point is a free search tool for sold listings. CollectrBrief reads sold prices for you and emails a weekly summary of the items you follow. One is a lookup, the other is a digest.',
    row: {
      price: 'Free to search',
      data: 'Searchable sold-listing results you query yourself',
      format: 'Website search; you run each lookup manually',
      cats: 'Mostly trading cards and sports cards',
      best: 'You want a quick free check on one card right now.',
    },
    chooseUs: 'You are tired of re-searching the same cards every week and want trend direction and a plain-English take on each one sent to you.',
    chooseThem: 'You only need an occasional one-off lookup and do not want to pay for anything.',
  },
  {
    slug: 'pricecharting',
    them: 'PriceCharting',
    title: 'CollectrBrief vs PriceCharting: Price Guide or Weekly Market Brief?',
    intro: 'PriceCharting is a large price guide you look things up in. CollectrBrief tells you what moved on your watchlist each week. Pick based on whether you want a reference book or a briefing.',
    row: {
      price: 'Free price guide; paid options for extra tools',
      data: 'A broad catalogue of reference prices across many collectible categories',
      format: 'Website price guide you search and browse',
      cats: 'Video games, trading cards, comics and more',
      best: 'You want a reference price for almost anything, including video games.',
    },
    chooseUs: 'You care about recent sold prices and direction on a short list of items, delivered weekly with a buy / hold / watch view.',
    chooseThem: 'You need a general reference price across many categories, or you collect video games.',
  },
];

const origins = () => ({
  site: process.env.CLIENT_ORIGIN || 'https://www.collectrbrief.com',
  api: process.env.API_ORIGIN || 'https://collectrbrief-api.onrender.com',
});

const head = (title, desc, url) => `<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title>
<meta name="description" content="${desc}">
<link rel="canonical" href="${url}">
<meta property="og:title" content="${title}"><meta property="og:description" content="${desc}"><meta property="og:url" content="${url}"><meta property="og:type" content="article">
</head>`;

const cta = site => `<div style="background:#1a1a1a;border-radius:8px;padding:24px;text-align:center;margin:28px 0">
  <p style="color:#fff;font-size:18px;font-weight:700;margin:0 0 6px">See a real brief before you pay</p>
  <p style="color:#aaa;font-size:14px;margin:0 0 16px">14 days free. Cancel any time.</p>
  <a href="${site}/subscribe" style="display:inline-block;background:#fff;color:#1a1a1a;font-weight:700;padding:12px 28px;border-radius:6px;text-decoration:none;font-size:15px">Start your free trial →</a>
</div>`;

export function renderComparePage(slug) {
  const c = COMPARISONS.find(x => x.slug === slug);
  if (!c) return null;
  const { site, api } = origins();
  const url = `${api}/compare/${c.slug}`;
  const rows = [['Price', 'price'], ['Data', 'data'], ['How you use it', 'format'], ['Categories', 'cats'], ['Best for', 'best']]
    .map(([label, k]) => `<tr><th style="text-align:left;padding:10px;border-bottom:1px solid #eee;vertical-align:top;width:20%;color:#666;font-size:13px">${label}</th><td style="padding:10px;border-bottom:1px solid #eee;vertical-align:top;font-size:14px">${US[k]}</td><td style="padding:10px;border-bottom:1px solid #eee;vertical-align:top;font-size:14px">${c.row[k]}</td></tr>`).join('');
  const others = COMPARISONS.filter(x => x.slug !== c.slug)
    .map(x => `<a href="${api}/compare/${x.slug}" style="color:#1a1a1a">vs ${x.them}</a>`).join(' · ');
  return `${head(c.title, c.intro.slice(0, 155), url)}
<body style="margin:0;background:#f9f6f1;font-family:Georgia,serif;color:#1a1a1a">
<div style="max-width:720px;margin:0 auto;padding:32px 16px">
  <a href="${site}" style="font-size:22px;font-weight:700;color:#1a1a1a;text-decoration:none">CollectrBrief</a>
  <h1 style="font-size:28px;margin:16px 0 8px">${c.title}</h1>
  <p style="color:#444;line-height:1.6">${c.intro}</p>
  <div style="background:#fff;border:1px solid #eee;border-radius:8px;padding:8px;margin:20px 0;overflow-x:auto">
    <table style="width:100%;border-collapse:collapse"><tr><th></th><th style="text-align:left;padding:10px">${US.name}</th><th style="text-align:left;padding:10px">${c.them}</th></tr>${rows}</table>
  </div>
  <h2 style="font-size:20px">Choose CollectrBrief if</h2><p style="line-height:1.6">${c.chooseUs}</p>
  <h2 style="font-size:20px">Choose ${c.them} if</h2><p style="line-height:1.6">${c.chooseThem}</p>
  ${cta(site)}
  <p style="font-size:12px;color:#888">${c.them} details checked ${CHECKED} from its public pages and may have changed; confirm on their site. ${c.them} is not affiliated with CollectrBrief.</p>
  <p style="font-size:13px;color:#666">More: ${others} · <a href="${api}/trending" style="color:#1a1a1a">This week's biggest movers</a></p>
</div></body></html>`;
}

export function renderCompareIndex() {
  const { site, api } = origins();
  const url = `${api}/compare`;
  const items = COMPARISONS.map(c => `<li style="margin:10px 0"><a href="${api}/compare/${c.slug}" style="color:#1a1a1a;font-weight:700">${c.title}</a></li>`).join('');
  return `${head('Collectibles Price Tool Comparisons | CollectrBrief', 'Honest side-by-side comparisons of CollectrBrief with Card Ladder, Collectr, 130point and PriceCharting.', url)}
<body style="margin:0;background:#f9f6f1;font-family:Georgia,serif;color:#1a1a1a">
<div style="max-width:720px;margin:0 auto;padding:32px 16px">
  <a href="${site}" style="font-size:22px;font-weight:700;color:#1a1a1a;text-decoration:none">CollectrBrief</a>
  <h1 style="font-size:28px;margin:16px 0 8px">Price tool comparisons</h1>
  <ul style="line-height:1.5;padding-left:20px">${items}</ul>
  ${cta(site)}
</div></body></html>`;
}
