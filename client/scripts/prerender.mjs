// Post-build step: turns the single-page shell into one real HTML file per route.
//
// Why: with a catch-all rewrite to index.html every unknown URL answered HTTP 200 (soft-404),
// and every page shared the home page's <title>/description/OG tags and an empty <body>,
// so link previews and non-JS crawlers saw nothing route-specific.
//
// Output (in dist/):
//   <route>/index.html  for every entry in src/App.jsx ROUTES (head tags per route; body rendered for public pages)
//   404.html            served by the static host, with a 404 status, for anything else
//   sitemap.xml         generated from the same route list
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const ORIGIN = 'https://www.collectrbrief.com'
const dist = path.resolve('dist')
const ssrDir = path.resolve('dist-ssr')

const shell = readFileSync(path.join(dist, 'index.html'), 'utf8')
if (!shell.includes('<div id="root"></div>')) throw new Error('prerender: dist/index.html has no empty #root (already prerendered?)')

const { render, ROUTES } = await import(pathToFileURL(path.join(ssrDir, 'entry-server.js')).href)

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

function setAttr(html, tagRe, value) {
  // tagRe captures (prefix)(old value)(suffix); function replacer so "$" in copy is never treated as a pattern.
  if (!tagRe.test(html)) throw new Error(`prerender: head tag not found for ${tagRe}`)
  return html.replace(tagRe, (_m, a, _old, c) => a + esc(value) + c)
}

// The "/" file can be handed out for another URL (service worker offline fallback, or a host-level
// fallback rewrite). Clear the home markup before first paint in that case so the visitor never
// sees a flash of the landing page; the app then renders the right route.
const GUARD = '<script>if(location.pathname!=="/")document.getElementById("root").innerHTML=""</script>'

function page({ title, description, canonical, noindex, body, guard }) {
  let html = shell
  if (title) {
    html = html.replace(/<title>[\s\S]*?<\/title>/, () => `<title>${esc(title)}</title>`)
    html = setAttr(html, /(<meta property="og:title" content=")([^"]*)(")/, title)
    html = setAttr(html, /(<meta name="twitter:title" content=")([^"]*)(")/, title)
  }
  if (description) {
    html = setAttr(html, /(<meta name="description" content=")([^"]*)(")/, description)
    html = setAttr(html, /(<meta property="og:description" content=")([^"]*)(")/, description)
    html = setAttr(html, /(<meta name="twitter:description" content=")([^"]*)(")/, description)
  }
  if (canonical) {
    html = setAttr(html, /(<link rel="canonical" href=")([^"]*)(")/, ORIGIN + canonical)
    html = setAttr(html, /(<meta property="og:url" content=")([^"]*)(")/, ORIGIN + canonical)
  }
  if (noindex) html = html.replace('</title>', () => '</title>\n    <meta name="robots" content="noindex,nofollow" />')
  if (body) html = html.replace('<div id="root"></div>', () => `<div id="root">${body}</div>${guard ? GUARD : ''}`)
  return html
}

function write(rel, html) {
  const file = path.join(dist, rel)
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, html)
}

let rendered = 0
for (const r of ROUTES) {
  let body = ''
  let seo = null
  if (r.prerender) {
    const out = render(r.path) // a public page that cannot render is a build failure, not a silent empty page
    if (!out.html || out.html.length < 200) throw new Error(`prerender: ${r.path} rendered empty`)
    body = out.html
    seo = out.seo
    rendered++
  }
  const html = page({
    title: seo?.title,
    description: seo?.description,
    canonical: r.canonical || seo?.path || r.path,
    noindex: r.noindex || seo?.noindex,
    body,
    guard: r.path === '/',
  })
  write(r.path === '/' ? 'index.html' : path.join(r.path.slice(1), 'index.html'), html)
}

// Real 404 page (the host returns it with a 404 status for any path that is not a file).
const nf = render('/__not-found__')
write('404.html', page({ title: nf.seo?.title || 'Page not found | CollectrBrief', noindex: true, body: nf.html })
  .replace(/\s*<link rel="canonical"[^>]*>/, ''))

// Sitemap from the same route list, so it can never list a URL that is not a real page.
const today = new Date().toISOString().slice(0, 10)
const urls = ROUTES.filter((r) => r.sitemap)
  .map((r) => `  <url>\n    <loc>${ORIGIN}${r.path}</loc>\n    <lastmod>${today}</lastmod>\n    <changefreq>${r.sitemap[0]}</changefreq>\n    <priority>${r.sitemap[1]}</priority>\n  </url>`)
write('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`)

rmSync(ssrDir, { recursive: true, force: true })
console.log(`prerender: ${ROUTES.length} route files (${rendered} with rendered body), 404.html, sitemap.xml (${urls.length} urls)`)
