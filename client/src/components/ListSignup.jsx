import { useState } from 'react'

const API = import.meta.env.VITE_API_URL || 'https://collectrbrief-api.onrender.com'

export default function ListSignup() {
  const [email, setEmail] = useState('')
  const [state, setState] = useState('idle') // idle | busy | done | error

  async function submit(e) {
    e.preventDefault()
    setState('busy')
    try {
      const r = await fetch(`${API}/api/public/list-signup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      })
      setState(r.ok ? 'done' : 'error')
    } catch {
      setState('error')
    }
  }

  if (state === 'done') return <p style={{ textAlign: 'center' }}>You're on the list. Thanks!</p>
  return (
    <form onSubmit={submit} style={{ textAlign: 'center', margin: '2rem auto', maxWidth: 480 }}>
      <p><strong>Not ready to subscribe?</strong> Get the free weekly sample brief by email.</p>
      <input type="email" required value={email} onChange={e => setEmail(e.target.value)}
        placeholder="you@example.com" aria-label="Email address"
        style={{ padding: '0.6rem', width: '65%', marginRight: 8 }} />
      <button className="btn btn-primary" disabled={state === 'busy'}>Send it</button>
      {state === 'error' && <p style={{ color: '#b00' }}>Something went wrong — try again.</p>}
    </form>
  )
}
