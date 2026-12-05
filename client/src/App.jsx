import { Routes, Route, Navigate } from 'react-router-dom'
import Landing from './pages/Landing.jsx'
import Onboarding from './pages/Onboarding.jsx'
import Success from './pages/Success.jsx'
import Unsubscribe from './pages/Unsubscribe.jsx'
import Preferences from './pages/Preferences.jsx'
import Admin from './pages/Admin.jsx'
import Dashboard from './pages/Dashboard.jsx'
import Legal from './pages/Legal.jsx'
import CompareCardLadder from './pages/CompareCardLadder.jsx'
import Compare130point from './pages/Compare130point.jsx'
import ComparePriceCharting from './pages/ComparePriceCharting.jsx'
import CompareCollectr from './pages/CompareCollectr.jsx'
import AddItem from './pages/AddItem.jsx'
import AppDownload from './pages/AppDownload.jsx'
import NotFound from './pages/NotFound.jsx'

/**
 * Single source of truth for every client route.
 *
 * The build (scripts/prerender.mjs) writes one HTML file per entry here (<path>/index.html).
 * The static host (Render) has NO catch-all rewrite to index.html, so a path that is not a
 * real file returns HTTP 404 with 404.html.
 *
 * ADDING A PAGE takes two steps, or it will 404 on direct load / refresh:
 *   1. add it to ROUTES below;
 *   2. in the Render dashboard (static site -> Redirects/Rewrites) add a Rewrite rule
 *      /<path> -> /<path>/index.html  (Render only serves a folder's index.html for the
 *      trailing-slash URL; do not use a wildcard rule: a rewrite to a missing file returns
 *      an empty 200).
 *
 *   prerender: true  -> page body is rendered to static HTML at build time (public, crawlable pages)
 *   sitemap: [changefreq, priority] -> listed in sitemap.xml
 *   noindex   -> robots noindex in the generated file (private pages)
 *   canonical -> canonical URL override (redirect aliases point at the page they redirect to)
 */
export const ROUTES = [
  { path: '/', element: <Landing />, prerender: true, sitemap: ['weekly', '1.0'] },
  { path: '/subscribe', element: <Onboarding />, prerender: true, sitemap: ['monthly', '0.9'] },
  { path: '/compare/card-ladder', element: <CompareCardLadder />, prerender: true, sitemap: ['monthly', '0.8'] },
  { path: '/compare/130point', element: <Compare130point />, prerender: true, sitemap: ['monthly', '0.8'] },
  { path: '/compare/pricecharting', element: <ComparePriceCharting />, prerender: true, sitemap: ['monthly', '0.8'] },
  { path: '/compare/collectr', element: <CompareCollectr />, prerender: true, sitemap: ['monthly', '0.8'] },
  { path: '/app', element: <AppDownload />, prerender: true, sitemap: ['monthly', '0.7'] },
  { path: '/legal', element: <Legal />, prerender: true, sitemap: ['yearly', '0.3'] },
  { path: '/success', element: <Success />, noindex: true },
  { path: '/unsubscribe', element: <Unsubscribe />, noindex: true },
  { path: '/preferences', element: <Preferences />, noindex: true },
  { path: '/dashboard', element: <Dashboard />, noindex: true },
  { path: '/admin', element: <Admin />, noindex: true },
  { path: '/add-item', element: <AddItem />, noindex: true },
  { path: '/privacy', element: <Navigate to="/legal#privacy" replace />, canonical: '/legal' },
  { path: '/terms', element: <Navigate to="/legal#terms" replace />, canonical: '/legal' },
  { path: '/disclaimer', element: <Navigate to="/legal#disclaimer" replace />, canonical: '/legal' },
  { path: '/refund', element: <Navigate to="/legal#terms" replace />, canonical: '/legal' },
]

export default function App() {
  return (
    <Routes>
      {ROUTES.map((r) => <Route key={r.path} path={r.path} element={r.element} />)}
      <Route path="*" element={<NotFound />} />
    </Routes>
  )
}
