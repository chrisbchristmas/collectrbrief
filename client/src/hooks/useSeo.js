import { useEffect } from 'react'

/**
 * Sets document title + meta description/canonical/OG tags for a route.
 *
 * In the browser this updates the tags on client-side navigation. At build time
 * (scripts/prerender.mjs renders each route in Node) the same values are recorded
 * and written into that route's static HTML file, so raw HTML, link previews and
 * non-JS crawlers see the per-route tags too.
 */
export default function useSeo({ title, description, path, noindex }) {
  if (typeof document === 'undefined') globalThis.__CB_SEO__ = { title, description, path, noindex }

  useEffect(() => {
    if (title) document.title = title

    const setMeta = (selector, attr, value) => {
      let el = document.querySelector(selector)
      if (!el) {
        el = document.createElement('meta')
        if (selector.includes('property=')) {
          el.setAttribute('property', selector.match(/property="([^"]+)"/)[1])
        } else if (selector.includes('name=')) {
          el.setAttribute('name', selector.match(/name="([^"]+)"/)[1])
        }
        document.head.appendChild(el)
      }
      el.setAttribute(attr, value)
    }

    if (description) {
      setMeta('meta[name="description"]', 'content', description)
      setMeta('meta[property="og:description"]', 'content', description)
      setMeta('meta[name="twitter:description"]', 'content', description)
    }
    if (title) {
      setMeta('meta[property="og:title"]', 'content', title)
      setMeta('meta[name="twitter:title"]', 'content', title)
    }
    if (path) {
      let canonical = document.querySelector('link[rel="canonical"]')
      if (!canonical) {
        canonical = document.createElement('link')
        canonical.setAttribute('rel', 'canonical')
        document.head.appendChild(canonical)
      }
      canonical.setAttribute('href', `https://www.collectrbrief.com${path}`)
    }
    if (noindex) {
      let r = document.querySelector('meta[name="robots"]')
      if (!r) { r = document.createElement('meta'); r.setAttribute('name', 'robots'); document.head.appendChild(r) }
      r.setAttribute('content', 'noindex,nofollow')
      // Always drop the tag on leave (a prerendered private page ships it in its static head,
      // so "restore the previous value" would leave the next public page marked noindex).
      return () => r.remove()
    }
  }, [title, description, path, noindex])
}
