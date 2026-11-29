import { useState, useEffect } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import styles from './Onboarding.module.css'
import ExitIntent from '../components/ExitIntent.jsx'
import useSeo from '../hooks/useSeo.js'

const NICHES = [
  'Sports Cards', 'Pokémon', 'Vintage Comics', 'Coins & Currency',
  'Magic: The Gathering', 'Vintage Toys', 'Video Games', 'Sports Memorabilia', 'Other'
]

// Popular starter picks per niche — pre-fills the watchlist so users don't
// abandon at a blank text field. Keywords mirror the same well-tested search
// terms used in the sample brief / SEO market pages.
const STARTER_PICKS = {
  'Sports Cards': [
    { label: '2018 Luka Doncic Prizm PSA 10', keywords: 'luka doncic prizm 2018 PSA 10' },
    { label: '2017 Patrick Mahomes Prizm PSA 10', keywords: 'patrick mahomes prizm 2017 PSA 10' },
    { label: '1986 Fleer Michael Jordan PSA 8', keywords: '1986 fleer michael jordan PSA 8' },
  ],
  'Pokémon': [
    { label: 'PSA 10 1999 Charizard Base Set Holo', keywords: 'charizard base set holo PSA 10' },
    { label: 'PSA 10 Umbreon VMAX Alt Art', keywords: 'umbreon vmax alt art PSA 10' },
    { label: 'PSA 10 1999 Blastoise Base Set Holo', keywords: 'blastoise base set holo PSA 10' },
  ],
  'Vintage Comics': [
    { label: 'Amazing Fantasy #15 CGC 6.0', keywords: 'amazing fantasy 15 CGC 6.0' },
    { label: 'Incredible Hulk #181 CGC 8.0', keywords: 'incredible hulk 181 CGC 8.0' },
    { label: 'X-Men #1 1963 CGC 5.0', keywords: 'x-men 1 1963 CGC 5.0' },
  ],
  'Coins & Currency': [
    { label: '1916-D Mercury Dime MS65', keywords: '1916-D mercury dime MS65' },
    { label: '1909-S VDB Lincoln Cent MS65', keywords: '1909-S VDB lincoln cent MS65' },
  ],
  'Magic: The Gathering': [
    { label: 'Black Lotus Alpha PSA 8', keywords: 'black lotus alpha PSA 8' },
    { label: 'Mox Sapphire Unlimited', keywords: 'mox sapphire unlimited' },
  ],
  'Vintage Toys': [
    { label: 'Star Wars Kenner Boba Fett 1979', keywords: 'star wars kenner boba fett 1979 rocket firing' },
    { label: '1959 Barbie #1 Doll', keywords: '1959 barbie number 1 doll' },
  ],
  'Video Games': [
    { label: 'Sealed Super Mario 64 WATA 9.4', keywords: 'super mario 64 sealed WATA 9.4' },
    { label: 'Sealed Pokémon Red WATA 9.2', keywords: 'pokemon red sealed WATA 9.2' },
  ],
  'Sports Memorabilia': [
    { label: 'Babe Ruth Signed Baseball PSA/DNA', keywords: 'babe ruth signed baseball PSA DNA' },
    { label: 'Michael Jordan Signed Jersey UDA', keywords: 'michael jordan signed jersey UDA' },
  ],
}

const STEPS = ['Your details', 'Your watchlist', 'Review & subscribe']

export default function Onboarding() {
  useSeo({ title: 'Start your free trial | CollectrBrief', description: 'Start your 14-day free CollectrBrief trial: real sold prices, alerts and AI takes for your collection.', path: '/subscribe' })
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const ref = params.get('ref') || ''
  const [step, setStep] = useState(0)
  const [form, setForm] = useState({ email: '', first_name: '', niche: '' })
  const [ageConfirmed, setAgeConfirmed] = useState(false)
  const [watchlist, setWatchlist] = useState([{ label: '', keywords: '' }])
  const [plan, setPlan] = useState(params.get('plan') === 'free' ? 'free' : 'monthly')
  const [annualEnabled, setAnnualEnabled] = useState(false)
  const [freeEnabled, setFreeEnabled] = useState(true)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [confirmSent, setConfirmSent] = useState(false)

  useEffect(() => {
    const API = import.meta.env.VITE_API_URL || ''
    fetch(`${API}/api/config`).then(r => r.json()).then(c => {
      setAnnualEnabled(Boolean(c.annualEnabled))
      setFreeEnabled(c.freePlan !== false)
    }).catch(() => {})
  }, [])

  const isFree = plan === 'free' && freeEnabled
  // The free plan tracks one item: the first on the list.
  const submitList = isFree ? watchlist.slice(0, 1) : watchlist

  const set = (field, val) => setForm(f => ({ ...f, [field]: val }))

  const addItem = () => {
    if (watchlist.length >= 15) return
    setWatchlist(w => [...w, { label: '', keywords: '' }])
  }

  const updateItem = (i, field, val) => {
    setWatchlist(w => w.map((item, idx) => idx === i ? { ...item, [field]: val } : item))
  }

  const removeItem = (i) => {
    setWatchlist(w => w.filter((_, idx) => idx !== i))
  }

  // One-click starter pack: fills the watchlist with popular picks for the
  // subscriber's chosen niche, replacing any blank/unfilled placeholder rows.
  const applyStarterPicks = () => {
    const picks = STARTER_PICKS[form.niche]
    if (!picks) return
    const hasRealContent = watchlist.some(w => w.label.trim() || w.keywords.trim())
    setWatchlist(hasRealContent ? [...watchlist, ...picks].slice(0, 15) : picks)
  }

  const validStep0 = form.email.includes('@') && form.niche && ageConfirmed
  const validStep1 = watchlist.length > 0 && watchlist.every(w => w.label.trim() && w.keywords.trim())

  async function submit() {
    setLoading(true)
    setError('')
    try {
      const API = import.meta.env.VITE_API_URL || ''
      const res = await fetch(`${API}/api/subscribers`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: form.email.trim().toLowerCase(),
          first_name: form.first_name.trim() || null,
          age_confirmed: ageConfirmed,
          niche: form.niche,
          watchlist: submitList.map(w => ({ label: w.label.trim(), keywords: w.keywords.trim() })),
          plan: isFree ? 'free' : plan,
          ref: ref || undefined,
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Something went wrong')

      if (data.checkoutUrl) {
        // Redirect to Stripe checkout
        window.location.href = data.checkoutUrl
      } else if (data.status === 'confirm_email') {
        // Free plan: no card — the email address is confirmed first
        setConfirmSent(true)
        setLoading(false)
      } else {
        // No Stripe configured — dev mode
        navigate('/success')
      }
    } catch (err) {
      setError(err.message)
      setLoading(false)
    }
  }

  if (confirmSent) return (
    <div className={styles.page}>
      <div className={styles.header}>
        <a href="/" className={styles.logo}>CollectrBrief</a>
      </div>
      <div className={styles.wrapper}>
        <div className="card" style={{ textAlign: 'center' }}>
          <div style={{ fontSize: '2.5rem' }}>📬</div>
          <h2 className={styles.stepTitle}>Check your inbox</h2>
          <p className={styles.stepSub}>
            We sent a confirmation link to <strong>{form.email}</strong>. Click it and your first brief arrives within a few minutes.
          </p>
          <p style={{ color: '#888', fontSize: '0.85rem' }}>Nothing after a couple of minutes? Check spam or promotions, or go back and re-enter your address.</p>
          <button className={styles.backBtn} onClick={() => setConfirmSent(false)}>← Back</button>
        </div>
      </div>
    </div>
  )

  return (
    <div className={styles.page}>
      <ExitIntent />
      <div className={styles.header}>
        <a href="/" className={styles.logo}>CollectrBrief</a>
      </div>

      <div className={styles.wrapper}>
        {/* Progress */}
        <div className={styles.progress}>
          {STEPS.map((s, i) => (
            <div key={s} className={`${styles.progressStep} ${i <= step ? styles.active : ''}`}>
              <div className={styles.progressDot}>{i < step ? '✓' : i + 1}</div>
              <span className={styles.progressLabel}>{s}</span>
            </div>
          ))}
        </div>

        <div className="card">
          {/* Step 0 — Details */}
          {step === 0 && (
            <div>
              <h2 className={styles.stepTitle}>Tell us about yourself</h2>
              <p className={styles.stepSub}>Takes 2 minutes. Your first brief arrives minutes after you finish, then every Sunday.</p>
              <div className={styles.field}>
                <label>Email address *</label>
                <input type="email" placeholder="you@example.com" value={form.email} onChange={e => set('email', e.target.value)} />
              </div>
              <div className={styles.field}>
                <label>First name <span style={{ color: '#999', fontWeight: 400 }}>(optional)</span></label>
                <input type="text" placeholder="Alex" value={form.first_name} onChange={e => set('first_name', e.target.value)} />
              </div>
              <div className={styles.field}>
                <label>What do you collect? *</label>
                <select value={form.niche} onChange={e => set('niche', e.target.value)}>
                  <option value="">Select your niche…</option>
                  {NICHES.map(n => <option key={n} value={n}>{n}</option>)}
                </select>
              </div>
              <div className={styles.field} style={{ display: 'flex', alignItems: 'flex-start', gap: '0.5rem' }}>
                <input
                  type="checkbox"
                  id="age-confirm"
                  checked={ageConfirmed}
                  onChange={e => setAgeConfirmed(e.target.checked)}
                  style={{ marginTop: '0.2rem', width: 'auto' }}
                />
                <label htmlFor="age-confirm" style={{ fontWeight: 400, fontSize: '0.85rem' }}>
                  I confirm I am 13 years of age or older. *
                </label>
              </div>
              <button className="btn btn-primary" style={{ width: '100%', marginTop: '1rem' }} disabled={!validStep0} onClick={() => setStep(1)}>
                Next →
              </button>
            </div>
          )}

          {/* Step 1 — Watchlist */}
          {step === 1 && (
            <div>
              <h2 className={styles.stepTitle}>Build your watchlist</h2>
              <p className={styles.stepSub}>Add the specific items you want tracked. Be as specific as possible — e.g. "PSA 10 1999 Charizard Base Set" not just "Charizard".</p>

              {STARTER_PICKS[form.niche] && (
                <button type="button" className={styles.quickAddBtn} onClick={applyStarterPicks}>
                  ⚡ Quick-add popular {form.niche} picks
                </button>
              )}

              {watchlist.map((item, i) => (
                <div key={i} className={styles.watchItem}>
                  <div className={styles.watchItemHeader}>
                    <span className={styles.watchItemNum}>#{i + 1}</span>
                    {watchlist.length > 1 && (
                      <button className={styles.removeBtn} onClick={() => removeItem(i)}>✕</button>
                    )}
                  </div>
                  <div className={styles.field}>
                    <label>Display name</label>
                    <input type="text" placeholder="e.g. PSA 10 Charizard Base Set" value={item.label} onChange={e => updateItem(i, 'label', e.target.value)} />
                  </div>
                  <div className={styles.field}>
                    <label>Search keywords <span style={{ color: '#999', fontWeight: 400 }}>(what we search on eBay & auction houses)</span></label>
                    <input type="text" placeholder="e.g. Charizard base set holo PSA 10" value={item.keywords} onChange={e => updateItem(i, 'keywords', e.target.value)} />
                  </div>
                </div>
              ))}

              {watchlist.length < 15 && (
                <button className={styles.addBtn} onClick={addItem}>+ Add another item ({watchlist.length}/15)</button>
              )}

              <div className={styles.stepNav}>
                <button className={styles.backBtn} onClick={() => setStep(0)}>← Back</button>
                <button className="btn btn-primary" disabled={!validStep1} onClick={() => setStep(2)}>Next →</button>
              </div>
            </div>
          )}

          {/* Step 2 — Review */}
          {step === 2 && (
            <div>
              <h2 className={styles.stepTitle}>{isFree ? 'Review & start free' : 'Review & start your trial'}</h2>
              <p className={styles.stepSub}>
                {isFree
                  ? 'Free for one item. No card needed.'
                  : `14 days free, then ${plan === 'annual' && annualEnabled ? '$99/year' : '$9.99/month'}. Cancel anytime before the trial ends and you pay nothing.`}
              </p>

              <div style={{ display: 'flex', gap: '0.75rem', margin: '0 0 1.25rem', flexWrap: 'wrap' }}>
                {[
                  { key: 'monthly', title: 'Pro · $9.99/mo', sub: '14 days free · up to 15 items + AI take' },
                  ...(annualEnabled ? [{ key: 'annual', title: 'Pro · $99/yr', sub: '14 days free · 2 months free' }] : []),
                  ...(freeEnabled ? [{ key: 'free', title: 'Free · $0', sub: '1 item · sold prices · no card' }] : []),
                ].map(p => (
                  <button
                    key={p.key}
                    type="button"
                    aria-pressed={plan === p.key}
                    onClick={() => setPlan(p.key)}
                    style={{
                      flex: '1 1 150px', padding: '0.9rem', borderRadius: 8, cursor: 'pointer', fontFamily: 'inherit',
                      border: plan === p.key ? '2px solid #1a1a1a' : '1px solid #ddd',
                      background: plan === p.key ? '#f7f4ee' : '#fff',
                    }}
                  >
                    <div style={{ fontWeight: 700, fontSize: '1.05rem' }}>{p.title}</div>
                    <div style={{ color: '#888', fontSize: '0.8rem' }}>{p.sub}</div>
                  </button>
                ))}
              </div>

              {isFree && watchlist.length > 1 && (
                <p style={{ background: '#fef9c3', color: '#713f12', padding: '0.5rem 0.9rem', borderRadius: 6, fontSize: '0.85rem' }}>
                  The free plan tracks one item, so only <strong>{watchlist[0].label}</strong> will be tracked. Choose Pro to track all {watchlist.length}.
                </p>
              )}

              {ref && (
                <p style={{ background: '#dcfce7', color: '#166534', padding: '0.5rem 0.9rem', borderRadius: 6, fontSize: '0.85rem' }}>
                  🎁 Referred by a friend — you're helping them earn a free month!
                </p>
              )}

              <div className={styles.reviewSection}>
                <div className={styles.reviewLabel}>Email</div>
                <div>{form.email}</div>
              </div>
              <div className={styles.reviewSection}>
                <div className={styles.reviewLabel}>Niche</div>
                <div>{form.niche}</div>
              </div>
              <div className={styles.reviewSection}>
                <div className={styles.reviewLabel}>Watchlist ({submitList.length} {submitList.length === 1 ? 'item' : 'items'})</div>
                {submitList.map((w, i) => (
                  <div key={i} className={styles.reviewItem}>
                    <strong>{w.label}</strong>
                    <span style={{ color: '#888', fontSize: '0.85rem', display: 'block' }}>Keywords: {w.keywords}</span>
                  </div>
                ))}
              </div>

              {error && <p className={styles.error}>{error}</p>}

              <button className="btn btn-primary" style={{ width: '100%', marginTop: '1.5rem', fontSize: '1.05rem' }} onClick={submit} disabled={loading}>
                {isFree
                  ? (loading ? 'Sending your confirmation email…' : 'Start free — no card needed →')
                  : (loading ? 'Redirecting to checkout…' : 'Start 14-day free trial →')}
              </button>
              <div className={styles.stepNav} style={{ marginTop: '0.75rem' }}>
                <button className={styles.backBtn} onClick={() => setStep(1)}>← Back</button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
