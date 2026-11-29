// Build-time only: rendered by scripts/prerender.mjs to produce one static HTML file per route.
import React from 'react'
import { renderToString } from 'react-dom/server'
import { StaticRouter } from 'react-router-dom/server'
import App, { ROUTES as APP_ROUTES } from './App.jsx'

export const ROUTES = APP_ROUTES.map(({ element, ...meta }) => meta)

export function render(url) {
  globalThis.__CB_SEO__ = null // filled by useSeo() during the render
  const html = renderToString(
    <React.StrictMode>
      <StaticRouter location={url}>
        <App />
      </StaticRouter>
    </React.StrictMode>
  )
  return { html, seo: globalThis.__CB_SEO__ }
}
