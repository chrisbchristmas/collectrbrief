import { useState } from 'react'

const API = import.meta.env.VITE_API_URL || ''

// Optional tip: creates a one-time Stripe Checkout session server-side and redirects. Never required.
export default function SupportButton({ amount = 5, children, style, className }) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  async function go(e) {
    e.preventDefault()
    if (busy) return
    setBusy(true); setErr('')
    try {
      const r = await fetch(`${API}/api/support`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ amount }),
      })
      const d = await r.json()
      if (!r.ok || !d.url) throw new Error(d.error || 'Could not start checkout')
      window.location.href = d.url
    } catch (ex) {
      setErr(ex.message); setBusy(false)
    }
  }

  return (
    <>
      <a href="/app#support" onClick={go} className={className} style={style}>
        {busy ? 'Opening…' : children}
      </a>
      {err && <span style={{ color: '#b00020', fontSize: '0.8rem', marginLeft: '0.5rem' }}>{err}</span>}
    </>
  )
}
