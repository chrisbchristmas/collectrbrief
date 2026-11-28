import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import SupportButton from '../components/SupportButton.jsx'
import useSeo from '../hooks/useSeo.js'

const card = { background: '#fff', border: '1px solid var(--border)', borderRadius: 12, padding: '1.25rem 1.5rem', marginBottom: '1.25rem' }
const btn = { display: 'inline-block', background: '#1a1a1a', color: '#f0ead9', padding: '0.75rem 1.4rem', borderRadius: 8, fontWeight: 600, border: 'none', cursor: 'pointer', fontSize: '1rem', textDecoration: 'none' }
const tip = { display: 'inline-block', border: '1px solid #1a1a1a', color: '#1a1a1a', padding: '0.55rem 1.1rem', borderRadius: 8, fontWeight: 600, textDecoration: 'none', marginRight: '0.6rem', marginBottom: '0.6rem' }

export default function AppDownload() {
  useSeo && useSeo({ title: 'Get the CollectrBrief App — Free for iPhone & Android', description: 'Install CollectrBrief on your phone in seconds. Free app, no app store needed.', path: '/app' })
  const [prompt, setPrompt] = useState(null)
  const [installed, setInstalled] = useState(false)
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : ''
  const isIOS = /iphone|ipad|ipod/i.test(ua)
  const standalone = typeof window !== 'undefined' && (window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone)
  const thanks = new URLSearchParams(typeof window !== 'undefined' ? window.location.search : '').get('thanks')

  useEffect(() => {
    const onPrompt = (e) => { e.preventDefault(); setPrompt(e) }
    const onInstalled = () => { setInstalled(true); setPrompt(null) }
    window.addEventListener('beforeinstallprompt', onPrompt)
    window.addEventListener('appinstalled', onInstalled)
    return () => { window.removeEventListener('beforeinstallprompt', onPrompt); window.removeEventListener('appinstalled', onInstalled) }
  }, [])

  async function install() {
    if (!prompt) return
    prompt.prompt()
    await prompt.userChoice
    setPrompt(null)
  }

  return (
    <div style={{ maxWidth: 640, margin: '0 auto', padding: '1.5rem 1.25rem 3rem' }}>
      <p><Link to="/" style={{ color: 'var(--muted)' }}>← CollectrBrief</Link></p>
      <h1 style={{ fontFamily: "'Playfair Display', Georgia, serif", fontSize: '2rem', margin: '0.5rem 0' }}>Get the CollectrBrief app</h1>
      <p style={{ color: 'var(--muted)', marginBottom: '1.5rem' }}>Free. Installs in seconds from this page — no app store, no extra account. Your dashboard, price alerts and watchlist, one tap from your home screen.</p>

      {thanks && <div style={{ ...card, borderColor: '#2e7d32' }}>Thank you for supporting CollectrBrief — it genuinely helps keep the app free.</div>}

      <div style={card}>
        <h2 style={{ marginTop: 0, fontSize: '1.15rem' }}>Install</h2>
        {(standalone || installed) ? (
          <p>The app is installed on this device. ✓</p>
        ) : prompt ? (
          <button style={btn} onClick={install}>Install app</button>
        ) : isIOS ? (
          <ol style={{ paddingLeft: '1.2rem', lineHeight: 1.7 }}>
            <li>Open this page in <b>Safari</b>.</li>
            <li>Tap the <b>Share</b> button (square with an arrow).</li>
            <li>Choose <b>Add to Home Screen</b>, then <b>Add</b>.</li>
          </ol>
        ) : (
          <ol style={{ paddingLeft: '1.2rem', lineHeight: 1.7 }}>
            <li><b>Android (Chrome):</b> tap the ⋮ menu, then <b>Install app</b> (or <b>Add to Home screen</b>).</li>
            <li><b>Desktop (Chrome / Edge):</b> click the install icon at the right of the address bar.</li>
            <li><b>iPhone / iPad (Safari):</b> Share → <b>Add to Home Screen</b>.</li>
          </ol>
        )}
      </div>

      <div style={card}>
        <h2 style={{ marginTop: 0, fontSize: '1.15rem' }}>Sign in on your phone</h2>
        <p style={{ margin: 0, color: 'var(--muted)' }}>Open the dashboard link from any CollectrBrief email once, inside the installed app or its browser. The app remembers you on that device after that. Not a subscriber yet? <Link to="/subscribe" style={{ color: '#1a1a1a' }}>Start the 14-day free trial</Link>.</p>
      </div>

      <div style={card} id="support">
        <h2 style={{ marginTop: 0, fontSize: '1.15rem' }}>Support the app</h2>
        <p style={{ color: 'var(--muted)' }}>The app is free and always will be. If CollectrBrief earns its place on your phone, an optional one-time tip helps cover data and hosting. No subscription, no strings.</p>
        <SupportButton amount={3} style={tip}>$3</SupportButton>
        <SupportButton amount={5} style={tip}>$5</SupportButton>
        <SupportButton amount={10} style={tip}>$10</SupportButton>
        <SupportButton amount={25} style={tip}>$25</SupportButton>
      </div>
    </div>
  )
}
