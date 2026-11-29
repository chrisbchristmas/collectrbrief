import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App.jsx'
import './fonts.css'
import './index.css'

// Routes live in App.jsx (shared with the build-time prerender in scripts/prerender.mjs).
// createRoot, not hydrateRoot, on purpose: the prerendered HTML is for crawlers and first paint,
// and the service worker's offline fallback serves the "/" file for every URL, so the markup
// already in #root is not guaranteed to match the route being rendered.
ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>
)

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}))
}
