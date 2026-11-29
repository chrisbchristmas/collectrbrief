import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import useSeo from '../hooks/useSeo.js'
import styles from './Success.module.css'

const REASONS = [
  'Too expensive',
  "Didn't track the items I wanted",
  'Not using it enough',
  'Found a better alternative',
  'Just needed it temporarily',
  'Other',
]

export default function Unsubscribe() {
  useSeo({ noindex: true })
  const [params] = useSearchParams()
  const id = params.get('id')
  const t = params.get('t')
  const [status, setStatus] = useState('prompt') // prompt | feedback | loading | done | paused | error
  const [pausedUntil, setPausedUntil] = useState(null)
  const [error, setError] = useState('')
  const [reason, setReason] = useState('')
  const [otherText, setOtherText] = useState('')

  function goToFeedback() {
    setStatus('feedback')
  }

  async function confirm() {
    if (!id) { setError('Missing subscriber ID'); return }
    if (!t) { setError('This unsubscribe link is outdated. Please use the Unsubscribe link in your most recent CollectrBrief email.'); setStatus('error'); return }
    setStatus('loading')
    try {
      const API = import.meta.env.VITE_API_URL || ''
      const finalReason = reason === 'Other' ? (otherText.trim() || 'Other') : reason
      const res = await fetch(`${API}/api/subscribers/${id}/unsubscribe`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json', 'x-pref-token': t },
        body: JSON.stringify({ reason: finalReason || undefined }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Failed to unsubscribe')
      setStatus('done')
    } catch (err) {
      setError(err.message)
      setStatus('error')
    }
  }

  // Pause instead: no briefs and no charges for a few weeks, then everything resumes on its own.
  async function pause(weeks) {
    if (!id || !t) { setError('This link is outdated. Please use the Unsubscribe link in your most recent CollectrBrief email.'); setStatus('error'); return }
    setStatus('loading')
    try {
      const API = import.meta.env.VITE_API_URL || ''
      const res = await fetch(`${API}/api/subscribers/${id}/pause`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-pref-token': t },
        body: JSON.stringify({ weeks }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Could not pause')
      setPausedUntil(data.paused_until)
      setStatus('paused')
    } catch (err) {
      // Back to the choice, so unsubscribing is still one click away
      setError(err.message)
      setStatus('prompt')
    }
  }

  return (
    <div className={styles.page}>
      <div className={styles.card}>
        {status === 'prompt' && (
          <>
            <div className={styles.icon}>💌</div>
            <h2 className={styles.title}>Unsubscribe from CollectrBrief?</h2>
            <p className={styles.body}>You'll stop receiving your weekly market brief. Any paid subscription is cancelled too — no further charges.</p>
            <button className="btn btn-primary" style={{ background: '#dc2626', marginTop: '1rem' }} onClick={goToFeedback}>
              Yes, unsubscribe me
            </button>
            <div style={{ marginTop: '1.25rem', paddingTop: '1rem', borderTop: '1px solid #eee' }}>
              <p className={styles.body} style={{ fontSize: '0.9rem', marginBottom: '0.6rem' }}>
                Just need a break? Pause instead — no briefs and no charges, then it picks back up by itself.
              </p>
              <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'center', flexWrap: 'wrap' }}>
                {[2, 4, 8].map(w => (
                  <button key={w} type="button" onClick={() => pause(w)}
                    style={{ padding: '0.5rem 0.9rem', borderRadius: 6, border: '1px solid #ccc', background: '#fff', cursor: 'pointer', fontFamily: 'inherit', fontSize: '0.9rem' }}>
                    Pause {w} weeks
                  </button>
                ))}
              </div>
            </div>
            {error && <p style={{ color: '#dc2626', fontSize: '0.9rem' }}>{error}</p>}
            <div style={{ marginTop: '0.75rem' }}>
              <a href="/" style={{ color: '#888', fontSize: '0.9rem' }}>Actually, keep my subscription →</a>
            </div>
          </>
        )}

        {status === 'feedback' && (
          <>
            <h2 className={styles.title}>Before you go — why are you leaving?</h2>
            <p className={styles.body} style={{ marginBottom: '1rem' }}>Totally optional, but it helps us improve. One click.</p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', textAlign: 'left', marginBottom: '1rem' }}>
              {REASONS.map(r => (
                <label key={r} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.9rem', cursor: 'pointer' }}>
                  <input type="radio" name="reason" value={r} checked={reason === r} onChange={() => setReason(r)} />
                  {r}
                </label>
              ))}
            </div>
            {reason === 'Other' && (
              <textarea
                placeholder="Tell us more (optional)"
                value={otherText}
                onChange={e => setOtherText(e.target.value)}
                rows={3}
                style={{ width: '100%', padding: '0.6rem', borderRadius: 6, border: '1px solid #ddd', fontFamily: 'inherit', fontSize: '0.9rem', marginBottom: '1rem', boxSizing: 'border-box' }}
              />
            )}
            <button className="btn btn-primary" style={{ background: '#dc2626', width: '100%' }} onClick={confirm}>
              Confirm unsubscribe
            </button>
            <div style={{ marginTop: '0.75rem' }}>
              <a href="/" style={{ color: '#888', fontSize: '0.9rem' }}>Actually, keep my subscription →</a>
            </div>
          </>
        )}

        {status === 'loading' && <p className={styles.body}>Processing…</p>}
        {status === 'done' && (
          <>
            <div className={styles.icon}>✓</div>
            <h2 className={styles.title}>You've been unsubscribed</h2>
            <p className={styles.body}>No more briefs. Your subscription has been cancelled.</p>
            <a href="/" className={styles.homeLink}>← Back to home</a>
          </>
        )}
        {status === 'paused' && (
          <>
            <div className={styles.icon}>⏸</div>
            <h2 className={styles.title}>Paused</h2>
            <p className={styles.body}>
              No briefs and no charges until {pausedUntil ? new Date(pausedUntil).toLocaleDateString('en-US', { month: 'long', day: 'numeric' }) : 'the pause ends'}.
              It resumes on its own after that. You can resume sooner, or cancel, from your dashboard.
            </p>
            <a href="/" className={styles.homeLink}>← Back to home</a>
          </>
        )}
        {status === 'error' && <p style={{ color: '#dc2626' }}>{error}</p>}
      </div>
    </div>
  )
}
