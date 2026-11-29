import { useState, useEffect, useCallback } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer
} from 'recharts'
import useSeo from '../hooks/useSeo.js'
import styles from './Onboarding.module.css'

const NICHES = [
  'Sports Cards', 'Pokémon', 'Vintage Comics', 'Coins & Currency',
  'Magic: The Gathering', 'Vintage Toys', 'Video Games', 'Sports Memorabilia', 'Other'
]

const API = import.meta.env.VITE_API_URL || ''

// ─── Helpers ─────────────────────────────────────────────────────────────────

function fmt(n) {
  return Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

function weekLabel(dateStr) {
  return new Date(dateStr).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

function authHeaders(token) {
  return { 'x-pref-token': token, 'Content-Type': 'application/json' }
}

// ─── Sub-components ──────────────────────────────────────────────────────────

function Section({ title, children }) {
  return (
    <div style={{ background: '#fff', borderRadius: 10, border: '1px solid #eee', padding: '24px', marginBottom: 24 }}>
      <h2 style={{ margin: '0 0 18px', fontSize: '0.8rem', textTransform: 'uppercase', letterSpacing: '1px', color: '#888' }}>{title}</h2>
      {children}
    </div>
  )
}

// ─── Portfolio snapshot ───────────────────────────────────────────────────────

function PortfolioBlock({ history }) {
  const latest = history?.[0]
  const metrics = latest?.metrics
  if (!metrics) return <p style={{ color: '#999', fontSize: 14 }}>No brief data yet — your first brief arrives Sunday.</p>

  const pf = metrics.portfolio
  const wowPct = metrics.wowPct

  // Engagement streak: consecutive sent briefs counting back from the most recent.
  // Pure computed stat from brief history already fetched — no new data needed.
  const streak = (() => {
    let count = 0
    for (const brief of history) {
      if (brief.sent_at) count++
      else break
    }
    return count
  })()

  return (
    <div>
      {streak >= 2 && (
        <div style={{
          background: '#fef3c7', borderRadius: 8, padding: '10px 16px', marginBottom: 16,
          textAlign: 'center', fontSize: 13, color: '#92400e', fontWeight: 600,
        }}>
          🔥 {streak}-week streak — you've tracked your collection {streak} weeks running
        </div>
      )}
      {typeof wowPct === 'number' && (
        <div style={{
          background: wowPct >= 0 ? '#dcfce7' : '#fee2e2',
          borderRadius: 8, padding: '14px 20px', marginBottom: 16, textAlign: 'center'
        }}>
          <span style={{ fontSize: 17, fontWeight: 700, color: wowPct >= 0 ? '#166534' : '#991b1b' }}>
            Watchlist {wowPct >= 0 ? '+' : ''}{wowPct}% this week
          </span>
          <span style={{ display: 'block', color: '#666', fontSize: 13, marginTop: 2 }}>
            Combined avg ${fmt(metrics.avgTotal)} vs ${fmt(metrics.prevAvgTotal)} last week
          </span>
        </div>
      )}
      {pf && (
        <div style={{ background: '#1a1a1a', borderRadius: 8, padding: '20px 24px', color: '#e8e4dc' }}>
          <div style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: 1, color: '#aaa', marginBottom: 8 }}>
            Your portfolio ({pf.items} tracked item{pf.items === 1 ? '' : 's'})
          </div>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14 }}>
            <tbody>
              <tr><td>You paid</td><td style={{ textAlign: 'right', fontWeight: 600 }}>${fmt(pf.paid)}</td></tr>
              <tr><td>Market value now</td><td style={{ textAlign: 'right', fontWeight: 600 }}>${fmt(pf.now)}</td></tr>
              <tr>
                <td style={{ paddingTop: 6, borderTop: '1px solid #333' }}>Gain / loss</td>
                <td style={{ paddingTop: 6, borderTop: '1px solid #333', textAlign: 'right', fontWeight: 700, color: pf.gain >= 0 ? '#4ade80' : '#f87171' }}>
                  {pf.gain >= 0 ? '+' : ''}${fmt(pf.gain)} ({pf.gainPct >= 0 ? '+' : ''}{pf.gainPct}%)
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
      {!pf && (
        <p style={{ color: '#999', fontSize: 13, margin: 0 }}>
          Add a "What you paid" price on any watchlist item in <a href={`/preferences?id=${new URLSearchParams(window.location.search).get('id')}&token=${new URLSearchParams(window.location.search).get('token')}`} style={{ color: '#1a1a1a' }}>Preferences</a> to unlock portfolio tracking.
        </p>
      )}
    </div>
  )
}

// ─── Trend charts ─────────────────────────────────────────────────────────────

function TrendCharts({ history }) {
  if (!history?.length) return <p style={{ color: '#999', fontSize: 14 }}>No history yet — charts populate after your first brief.</p>

  // Build per-item series: [{ week, Label1: avg, Label2: avg, ... }]
  const allLabels = [...new Set(history.flatMap(b => b.items.map(i => i.label)))]
  const weeks = [...history].reverse() // oldest → newest

  const chartData = weeks.map(brief => {
    const point = { week: weekLabel(brief.week_of) }
    for (const item of brief.items) {
      if (item.avg > 0) point[item.label] = item.avg
    }
    return point
  })

  const COLORS = ['#2563eb', '#16a34a', '#dc2626', '#9333ea', '#ea580c', '#0891b2', '#4f46e5', '#be185d']

  if (allLabels.length === 0) return <p style={{ color: '#999', fontSize: 14 }}>No price data recorded yet.</p>

  return (
    <div>
      <p style={{ color: '#666', fontSize: 13, marginTop: 0, marginBottom: 16 }}>
        Market average per week for your watchlist items, last {weeks.length} week{weeks.length === 1 ? '' : 's'}.
      </p>
      <ResponsiveContainer width="100%" height={280}>
        <LineChart data={chartData} margin={{ top: 4, right: 16, left: 0, bottom: 4 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
          <XAxis dataKey="week" tick={{ fontSize: 11 }} />
          <YAxis tick={{ fontSize: 11 }} tickFormatter={v => `$${v >= 1000 ? (v / 1000).toFixed(1) + 'k' : v}`} width={52} />
          <Tooltip formatter={(v, name) => [`$${fmt(v)}`, name]} />
          <Legend wrapperStyle={{ fontSize: 12 }} />
          {allLabels.map((label, i) => (
            <Line key={label} type="monotone" dataKey={label} stroke={COLORS[i % COLORS.length]}
              strokeWidth={2} dot={{ r: 3 }} connectNulls />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </div>
  )
}

// ─── Brief archive ────────────────────────────────────────────────────────────

function BriefArchive({ history }) {
  if (!history?.length) return <p style={{ color: '#999', fontSize: 14 }}>No briefs sent yet.</p>

  return (
    <div>
      {history.map(brief => {
        const m = brief.metrics
        const wow = m?.wowPct
        return (
          <div key={brief.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 0', borderBottom: '1px solid #f0f0f0' }}>
            <div>
              <span style={{ fontWeight: 600, fontSize: 14 }}>Week of {weekLabel(brief.week_of)}</span>
              {typeof wow === 'number' && (
                <span style={{ marginLeft: 8, fontSize: 12, color: wow >= 0 ? '#16a34a' : '#dc2626', fontWeight: 600 }}>
                  {wow >= 0 ? '▲' : '▼'} {Math.abs(wow)}%
                </span>
              )}
              <span style={{ marginLeft: 8, fontSize: 12, color: '#bbb' }}>
                {brief.items.length} item{brief.items.length === 1 ? '' : 's'}
              </span>
            </div>
            <a
              href={`${API}/b/${brief.id}`}
              target="_blank" rel="noopener noreferrer"
              style={{ fontSize: 13, color: '#555', textDecoration: 'none', border: '1px solid #ddd', padding: '4px 10px', borderRadius: 5 }}
            >
              View →
            </a>
          </div>
        )
      })}
    </div>
  )
}

// ─── Price alerts ─────────────────────────────────────────────────────────────

function PriceAlerts({ subscriberId, token, watchlist }) {
  const [alerts, setAlerts] = useState([])
  const [loading, setLoading] = useState(true)
  const [form, setForm] = useState({ label: '', keywords: '', direction: 'below', threshold: '' })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try {
      const r = await fetch(`${API}/api/alerts/${subscriberId}?token=${encodeURIComponent(token)}`)
      if (r.ok) setAlerts(await r.json())
    } finally { setLoading(false) }
  }, [subscriberId, token])

  useEffect(() => { load() }, [load])

  // Pre-fill label/keywords when user picks a watchlist item
  function pickItem(label) {
    const item = watchlist.find(w => w.label === label)
    setForm(f => ({ ...f, label, keywords: item?.keywords || label }))
  }

  async function createAlert(e) {
    e.preventDefault()
    if (!form.label || !form.threshold) return
    setSaving(true); setError('')
    try {
      const r = await fetch(`${API}/api/alerts/${subscriberId}?token=${encodeURIComponent(token)}`, {
        method: 'POST',
        headers: authHeaders(token),
        body: JSON.stringify({ ...form, threshold: parseFloat(form.threshold) }),
      })
      const data = await r.json()
      if (!r.ok) throw new Error(data.error || 'Failed')
      setAlerts(a => [data, ...a])
      setForm({ label: '', keywords: '', direction: 'below', threshold: '' })
    } catch (err) { setError(err.message) }
    finally { setSaving(false) }
  }

  async function dismiss(alertId) {
    await fetch(`${API}/api/alerts/${subscriberId}/${alertId}?token=${encodeURIComponent(token)}`, {
      method: 'DELETE', headers: authHeaders(token),
    })
    setAlerts(a => a.filter(x => x.id !== alertId))
  }

  if (loading) return <p style={{ color: '#999', fontSize: 14 }}>Loading alerts…</p>

  return (
    <div>
      {/* Existing alerts */}
      {alerts.length > 0 && (
        <div style={{ marginBottom: 20 }}>
          {alerts.map(a => (
            <div key={a.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 12px', background: '#f9f6f1', borderRadius: 6, marginBottom: 6 }}>
              <div>
                <span style={{ fontWeight: 600, fontSize: 13 }}>{a.label}</span>
                <span style={{ color: '#888', fontSize: 12, marginLeft: 6 }}>
                  {a.direction === 'above' ? '📈 above' : '📉 below'} ${Number(a.threshold).toLocaleString()}
                </span>
                {a.triggered_at && <span style={{ color: '#ea580c', fontSize: 11, marginLeft: 6 }}>✓ triggered</span>}
              </div>
              <button onClick={() => dismiss(a.id)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#bbb', fontSize: 16, padding: '0 4px' }}>✕</button>
            </div>
          ))}
        </div>
      )}

      {alerts.length === 0 && <p style={{ color: '#999', fontSize: 13, marginBottom: 16 }}>No active alerts. Set one below — we'll email you when it triggers.</p>}

      {/* New alert form */}
      <form onSubmit={createAlert} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <div style={{ flex: '1 1 160px' }}>
            <label style={{ display: 'block', fontSize: 11, color: '#888', marginBottom: 3 }}>Item</label>
            <select value={form.label} onChange={e => pickItem(e.target.value)}
              style={{ width: '100%', padding: '8px 10px', borderRadius: 6, border: '1px solid #ddd', fontSize: 13 }}>
              <option value="">Pick from watchlist…</option>
              {watchlist.map(w => <option key={w.label} value={w.label}>{w.label}</option>)}
            </select>
          </div>
          <div style={{ flex: '0 0 120px' }}>
            <label style={{ display: 'block', fontSize: 11, color: '#888', marginBottom: 3 }}>Alert when</label>
            <select value={form.direction} onChange={e => setForm(f => ({ ...f, direction: e.target.value }))}
              style={{ width: '100%', padding: '8px 10px', borderRadius: 6, border: '1px solid #ddd', fontSize: 13 }}>
              <option value="below">drops below</option>
              <option value="above">rises above</option>
            </select>
          </div>
          <div style={{ flex: '0 0 110px' }}>
            <label style={{ display: 'block', fontSize: 11, color: '#888', marginBottom: 3 }}>Price ($)</label>
            <input type="number" min="0" step="0.01" placeholder="e.g. 500"
              value={form.threshold} onChange={e => setForm(f => ({ ...f, threshold: e.target.value }))}
              style={{ width: '100%', padding: '8px 10px', borderRadius: 6, border: '1px solid #ddd', fontSize: 13, boxSizing: 'border-box' }} />
          </div>
          <div style={{ flex: '0 0 auto', display: 'flex', alignItems: 'flex-end' }}>
            <button type="submit" disabled={saving || !form.label || !form.threshold}
              style={{ padding: '8px 18px', background: '#1a1a1a', color: '#fff', border: 'none', borderRadius: 6, fontSize: 13, cursor: 'pointer', fontWeight: 600 }}>
              {saving ? '…' : 'Set alert'}
            </button>
          </div>
        </div>
        {error && <p style={{ color: '#dc2626', fontSize: 13, margin: 0 }}>{error}</p>}
      </form>
    </div>
  )
}

// ─── Categories ───────────────────────────────────────────────────────────────

function CategorySelector({ subscriberId, token, currentCategories, onSaved }) {
  const [selected, setSelected] = useState(currentCategories || [])
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)

  function toggle(niche) {
    setSelected(s => s.includes(niche) ? s.filter(n => n !== niche) : [...s, niche])
    setSaved(false)
  }

  async function save() {
    setSaving(true)
    try {
      await fetch(`${API}/api/subscribers/${subscriberId}?token=${encodeURIComponent(token)}`, {
        method: 'PATCH',
        headers: authHeaders(token),
        body: JSON.stringify({ categories: selected }),
      })
      setSaved(true)
      onSaved(selected)
    } finally { setSaving(false) }
  }

  return (
    <div>
      <p style={{ color: '#666', fontSize: 13, marginTop: 0, marginBottom: 12 }}>
        Pick which categories appear in your weekly brief. Leave all unchecked to include everything.
      </p>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 16 }}>
        {NICHES.map(n => (
          <button key={n} onClick={() => toggle(n)}
            style={{
              padding: '6px 14px', borderRadius: 20, fontSize: 13, cursor: 'pointer', fontWeight: selected.includes(n) ? 700 : 400,
              background: selected.includes(n) ? '#1a1a1a' : '#f9f6f1',
              color: selected.includes(n) ? '#fff' : '#555',
              border: selected.includes(n) ? '1px solid #1a1a1a' : '1px solid #ddd',
              transition: 'all 0.15s',
            }}>
            {n}
          </button>
        ))}
      </div>
      {selected.length === 0 && (
        <p style={{ color: '#aaa', fontSize: 12, margin: '0 0 12px' }}>All categories included.</p>
      )}
      <button onClick={save} disabled={saving}
        style={{ padding: '8px 20px', background: '#1a1a1a', color: '#fff', border: 'none', borderRadius: 6, fontSize: 13, cursor: 'pointer', fontWeight: 600 }}>
        {saving ? 'Saving…' : saved ? '✓ Saved' : 'Save categories'}
      </button>
    </div>
  )
}

// ─── Bookmarklet: add items from any listing page ─────────────────────────────

function BookmarkletTool({ subscriberId, token }) {
  const clientOrigin = window.location.origin

  // Grabs the current page's title (works reasonably well on eBay/TCGplayer/Goldin
  // listing pages, which put the item name in <title> or the first <h1>), then
  // redirects to /add-item pre-filled. Kept deliberately simple — no scraping of
  // prices or images, just the title text, to stay robust across site redesigns.
  const bookmarkletCode = `javascript:(function(){var h1=document.querySelector('h1');var t=(h1&&h1.innerText)||document.title||'';t=t.replace(/\\s*\\|.*$/,'').replace(/\\s*-\\s*eBay.*$/i,'').trim().slice(0,150);var u='${clientOrigin}/add-item?id=${subscriberId}&token=${token}&title='+encodeURIComponent(t);window.open(u,'_blank','width=480,height=560');})();`

  return (
    <div>
      <p style={{ color: '#666', fontSize: 13, marginTop: 0, marginBottom: 14 }}>
        Drag this button to your bookmarks bar. Then, while viewing any item on eBay, TCGplayer, Goldin, or elsewhere, click it to add that item to your watchlist in one step — no retyping.
      </p>
      <a
        href={bookmarkletCode}
        onClick={e => e.preventDefault()}
        draggable="true"
        style={{
          display: 'inline-block', padding: '10px 20px', background: '#1a1a1a', color: '#fff',
          borderRadius: 6, fontSize: 14, fontWeight: 700, textDecoration: 'none', cursor: 'grab',
          border: '1px dashed #999',
        }}
      >
        ＋ Add to CollectrBrief
      </a>
      <p style={{ color: '#aaa', fontSize: 12, marginTop: 10 }}>
        Can't drag it? Right-click the button → "Bookmark link" (or copy the link and add it as a bookmark manually).
      </p>
    </div>
  )
}

// ─── Grading calculator ────────────────────────────────────────────────────────
// Fee data: PSA figures pulled live from psacard.com/services (verified current).
// BGS/SGC figures are commonly-cited 2026 rates from grading-cost trackers —
// third-party sources disagree slightly, so these are shown as estimates with a
// link to verify before submitting, rather than presented as exact quotes.
const GRADING_FEES = [
  { company: 'PSA', tier: 'Regular', fee: 79.99, turnaround: '~45 days', maxValue: 1500, verified: true, url: 'https://www.psacard.com/services' },
  { company: 'PSA', tier: 'Express', fee: 199, turnaround: '~20 days', maxValue: 2500, verified: true, url: 'https://www.psacard.com/services' },
  { company: 'PSA', tier: 'Super Express', fee: 349, turnaround: '~10 days', maxValue: 5000, verified: true, url: 'https://www.psacard.com/services' },
  { company: 'SGC', tier: 'Standard', fee: 25, turnaround: '~45-60 days', maxValue: 1500, verified: false, url: 'https://www.gosgc.com/pricing' },
  { company: 'SGC', tier: 'Expedited', fee: 150, turnaround: '~2-3 days', maxValue: 1500, verified: false, url: 'https://www.gosgc.com/pricing' },
  { company: 'BGS', tier: 'Standard', fee: 34.95, turnaround: '~20 days', maxValue: null, verified: false, url: 'https://www.beckett.com/grading' },
  { company: 'BGS', tier: 'Express', fee: 79.95, turnaround: '~5-10 days', maxValue: null, verified: false, url: 'https://www.beckett.com/grading' },
]

function GradingCalculator({ watchlist }) {
  const [selectedLabel, setSelectedLabel] = useState('')
  const [rawValue, setRawValue] = useState('')
  const [gradedValue, setGradedValue] = useState('')
  const [feeIdx, setFeeIdx] = useState(0)
  const [shipping, setShipping] = useState('20')

  const fee = GRADING_FEES[feeIdx]
  const raw = parseFloat(rawValue) || 0
  const graded = parseFloat(gradedValue) || 0
  const totalCost = fee.fee + (parseFloat(shipping) || 0)
  const netGain = graded - raw - totalCost
  const worthIt = raw > 0 && graded > 0 && netGain > 0

  return (
    <div>
      <p style={{ color: '#666', fontSize: 13, marginTop: 0, marginBottom: 14 }}>
        Estimate whether grading a raw item is worth it. Pull the graded-vs-raw comps from your brief's 💎 grading premium insight, or check any item above.
      </p>

      {watchlist.length > 0 && (
        <div style={{ marginBottom: 10 }}>
          <label style={{ display: 'block', fontSize: 11, color: '#888', marginBottom: 3 }}>Item (optional)</label>
          <select value={selectedLabel} onChange={e => setSelectedLabel(e.target.value)}
            style={{ width: '100%', padding: '8px 10px', borderRadius: 6, border: '1px solid #ddd', fontSize: 13 }}>
            <option value="">— pick from watchlist —</option>
            {watchlist.map(w => <option key={w.label} value={w.label}>{w.label}</option>)}
          </select>
        </div>
      )}

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
        <div style={{ flex: '1 1 140px' }}>
          <label style={{ display: 'block', fontSize: 11, color: '#888', marginBottom: 3 }}>Raw / current value ($)</label>
          <input type="number" min="0" step="0.01" value={rawValue} onChange={e => setRawValue(e.target.value)}
            style={{ width: '100%', padding: '8px 10px', borderRadius: 6, border: '1px solid #ddd', fontSize: 13, boxSizing: 'border-box' }} />
        </div>
        <div style={{ flex: '1 1 140px' }}>
          <label style={{ display: 'block', fontSize: 11, color: '#888', marginBottom: 3 }}>Expected graded value ($)</label>
          <input type="number" min="0" step="0.01" value={gradedValue} onChange={e => setGradedValue(e.target.value)}
            style={{ width: '100%', padding: '8px 10px', borderRadius: 6, border: '1px solid #ddd', fontSize: 13, boxSizing: 'border-box' }} />
        </div>
      </div>

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
        <div style={{ flex: '1 1 220px' }}>
          <label style={{ display: 'block', fontSize: 11, color: '#888', marginBottom: 3 }}>Grading service &amp; tier</label>
          <select value={feeIdx} onChange={e => setFeeIdx(Number(e.target.value))}
            style={{ width: '100%', padding: '8px 10px', borderRadius: 6, border: '1px solid #ddd', fontSize: 13 }}>
            {GRADING_FEES.map((f, i) => (
              <option key={i} value={i}>{f.company} {f.tier} — ${f.fee} ({f.turnaround}){f.verified ? '' : ' *est.'}</option>
            ))}
          </select>
        </div>
        <div style={{ flex: '0 0 120px' }}>
          <label style={{ display: 'block', fontSize: 11, color: '#888', marginBottom: 3 }}>Shipping ($)</label>
          <input type="number" min="0" step="1" value={shipping} onChange={e => setShipping(e.target.value)}
            style={{ width: '100%', padding: '8px 10px', borderRadius: 6, border: '1px solid #ddd', fontSize: 13, boxSizing: 'border-box' }} />
        </div>
      </div>

      {!fee.verified && (
        <p style={{ color: '#a16207', fontSize: 11, margin: '0 0 12px' }}>
          * {fee.company} rate is a commonly-cited estimate, not pulled live — <a href={fee.url} target="_blank" rel="noopener noreferrer" style={{ color: '#a16207' }}>verify current pricing</a> before submitting.
        </p>
      )}

      {raw > 0 && graded > 0 && (
        <div style={{
          background: worthIt ? '#dcfce7' : '#fee2e2', borderRadius: 8, padding: '14px 18px',
        }}>
          <div style={{ fontSize: 13, color: '#444', marginBottom: 6 }}>
            Grading cost: <strong>${totalCost.toFixed(2)}</strong> (${fee.fee} fee + ${(parseFloat(shipping) || 0).toFixed(0)} shipping)
          </div>
          <div style={{ fontSize: 17, fontWeight: 800, color: worthIt ? '#166534' : '#991b1b' }}>
            {worthIt ? '✓ Worth grading' : '✕ Not worth grading'} — net {netGain >= 0 ? '+' : ''}${netGain.toFixed(2)}
          </div>
          <div style={{ fontSize: 12, color: '#666', marginTop: 4 }}>
            ${graded.toFixed(2)} graded value − ${raw.toFixed(2)} raw value − ${totalCost.toFixed(2)} grading cost
          </div>
        </div>
      )}
    </div>
  )
}

// ─── Lot value calculator ──────────────────────────────────────────────────────
// Sums the current market value of any combination of watchlist items — e.g.
// "what's this bundle of 4 cards worth if I sell/trade them together?"
// Uses each item's most recent brief avg (already in history) — zero new calls.

function LotValueCalculator({ watchlist, history }) {
  const [selected, setSelected] = useState([])

  // Latest known avg per label, from the most recent brief that has data for it
  const latestAvgByLabel = {}
  for (const brief of history) {
    for (const item of brief.items) {
      if (item.avg > 0 && !(item.label in latestAvgByLabel)) {
        latestAvgByLabel[item.label] = item.avg
      }
    }
  }

  function toggle(label) {
    setSelected(s => s.includes(label) ? s.filter(l => l !== label) : [...s, label])
  }

  const total = selected.reduce((sum, label) => sum + (latestAvgByLabel[label] || 0), 0)
  const missingData = selected.filter(l => !(l in latestAvgByLabel))

  if (!watchlist.length) return <p style={{ color: '#999', fontSize: 14 }}>Add watchlist items in Preferences to use the lot calculator.</p>

  return (
    <div>
      <p style={{ color: '#666', fontSize: 13, marginTop: 0, marginBottom: 14 }}>
        Select items to see their combined current market value — useful for pricing a bundle, trade, or partial sale.
      </p>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 14 }}>
        {watchlist.map(w => {
          const label = w.label || w.keywords || w
          const avg = latestAvgByLabel[label]
          const checked = selected.includes(label)
          return (
            <label key={label} style={{
              display: 'flex', justifyContent: 'space-between', alignItems: 'center',
              padding: '8px 12px', background: checked ? '#f0f4ff' : '#f9f6f1', borderRadius: 6, cursor: 'pointer',
              border: checked ? '1px solid #c7d2fe' : '1px solid transparent',
            }}>
              <span style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
                <input type="checkbox" checked={checked} onChange={() => toggle(label)} />
                {label}
              </span>
              <span style={{ fontSize: 13, color: avg ? '#333' : '#bbb', fontWeight: 600 }}>
                {avg ? `$${avg.toLocaleString()}` : 'no data yet'}
              </span>
            </label>
          )
        })}
      </div>
      {selected.length > 0 && (
        <div style={{ background: '#1a1a1a', borderRadius: 8, padding: '14px 20px' }}>
          <div style={{ fontSize: 12, textTransform: 'uppercase', letterSpacing: 1, color: '#aaa', marginBottom: 4 }}>
            Lot value ({selected.length} item{selected.length === 1 ? '' : 's'})
          </div>
          <div style={{ fontSize: 22, fontWeight: 800, color: '#fff' }}>${total.toLocaleString()}</div>
          {missingData.length > 0 && (
            <div style={{ fontSize: 12, color: '#f59e0b', marginTop: 6 }}>
              {missingData.length} item{missingData.length === 1 ? '' : 's'} not yet priced — total will update once next brief runs.
            </div>
          )}
        </div>
      )}
    </div>
  )
}

// iPhone home-screen apps keep their own storage, so email links (which open Safari) cannot sign the app in.
// Letting the user paste the link once fixes that.
function PasteLink() {
  const [val, setVal] = useState('')
  const [err, setErr] = useState('')
  function go(e) {
    e.preventDefault()
    try {
      const u = new URL(val.trim())
      const id = u.searchParams.get('id'); const token = u.searchParams.get('token')
      if (!id || !token) throw new Error('bad')
      window.location.replace(`/dashboard?id=${encodeURIComponent(id)}&token=${encodeURIComponent(token)}`)
    } catch { setErr('That does not look like a dashboard link. Copy the full "My dashboard" link from your email.') }
  }
  return (
    <form onSubmit={go} style={{ marginTop: 16 }}>
      <label style={{ display: 'block', fontSize: 13, color: '#666', marginBottom: 6 }}>Installed the app? Paste your dashboard link here:</label>
      <input value={val} onChange={(e) => { setVal(e.target.value); setErr('') }} placeholder="https://www.collectrbrief.com/dashboard?id=..." autoCapitalize="off" autoCorrect="off" style={{ width: '100%', boxSizing: 'border-box', padding: '10px 12px', fontSize: 16, border: '1px solid #ccc', borderRadius: 8 }} />
      {err && <p style={{ color: '#b00020', fontSize: 13, margin: '6px 0 0' }}>{err}</p>}
      <button type="submit" className="btn btn-primary" style={{ marginTop: 10 }}>Open dashboard</button>
    </form>
  )
}

// ─── Plan & billing ──────────────────────────────────────────────────────────

function PlanBilling({ subscriber, id, token, billingUnavailable }) {
  const [pausedUntil, setPausedUntil] = useState(subscriber.paused_until || null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const fmt = d => new Date(d).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })
  const st = subscriber.subscription_status
  const annual = subscriber.signup_plan === 'annual'

  let label = 'Free plan'
  let detail = `1 watchlist item, real sold prices every Sunday.`
  if (st === 'past_due') { label = 'Payment problem'; detail = 'Your last payment did not go through, so briefs are on hold. Update your card to pick back up.' }
  else if (st === 'canceled') { label = 'Cancelled'; detail = 'Your subscription has ended and briefs have stopped.' }
  else if (st === 'pending') { label = 'Not started yet'; detail = 'Finish signing up to get your first brief.' }
  else if (st === 'trialing' && subscriber.has_billing) { label = 'Pro — free trial'; detail = subscriber.trial_ends_at ? `Trial ends ${fmt(subscriber.trial_ends_at)}, then ${annual ? '$99/year' : '$9.99/month'}. Cancel before then and you pay nothing.` : 'Up to 15 items, AI take and price alerts.' }
  else if (subscriber.is_pro) { label = 'Pro'; detail = 'Up to 15 items, AI take and price alerts.' }

  async function call(path, body) {
    setBusy(true); setErr('')
    try {
      const r = await fetch(`${API}/api/subscribers/${id}/${path}?token=${encodeURIComponent(token)}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}),
      })
      const data = await r.json()
      if (!r.ok) throw new Error(data.error || 'Something went wrong')
      setPausedUntil(path === 'pause' ? data.paused_until : null)
    } catch (e) { setErr(e.message) }
    setBusy(false)
  }

  const linkBtn = { display: 'inline-block', textDecoration: 'none', padding: '8px 18px', fontSize: 13 }
  const plainBtn = { padding: '7px 14px', fontSize: 13, borderRadius: 6, border: '1px solid #ccc', background: '#fff', cursor: 'pointer', fontFamily: 'inherit' }
  const canPause = subscriber.can_pause === true

  return (
    <div>
      <p style={{ margin: 0, fontWeight: 700, fontSize: 15, color: '#1a1a1a' }}>{label}{pausedUntil ? ' — paused' : ''}</p>
      <p style={{ color: '#666', fontSize: 13, margin: '4px 0 14px' }}>
        {pausedUntil ? `No briefs and no charges until ${fmt(pausedUntil)}. It resumes on its own after that.` : detail}
      </p>
      {billingUnavailable && (
        <p style={{ background: '#fef2f2', color: '#991b1b', padding: '8px 12px', borderRadius: 6, fontSize: 13 }}>
          The billing page could not be opened just now. Please try again shortly, or email hello@collectrbrief.com and we will sort it out the same day.
        </p>
      )}
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        {subscriber.upgrade_url && st !== 'past_due' && (
          <a href={subscriber.upgrade_url} className="btn btn-primary" style={linkBtn}>
            {st === 'pending' ? 'Finish signing up →' : 'Try Pro free for 14 days →'}
          </a>
        )}
        {subscriber.billing_url && (
          <a href={subscriber.billing_url} className={st === 'past_due' ? 'btn btn-primary' : undefined} style={st === 'past_due' ? linkBtn : { ...plainBtn, textDecoration: 'none', color: '#1a1a1a' }}>
            {st === 'past_due' ? 'Update my card →' : 'Billing, card & invoices'}
          </a>
        )}
        {canPause && !pausedUntil && [2, 4, 8].map(w => (
          <button key={w} type="button" disabled={busy} style={plainBtn} onClick={() => call('pause', { weeks: w })}>Pause {w} wks</button>
        ))}
        {pausedUntil && <button type="button" disabled={busy} style={plainBtn} onClick={() => call('resume')}>Resume now</button>}
        <a href={`/unsubscribe?id=${id}&t=${token}`} style={{ color: '#888', fontSize: 13 }}>Cancel</a>
      </div>
      {err && <p style={{ color: '#dc2626', fontSize: 13, marginTop: 10 }}>{err}</p>}
    </div>
  )
}

// ─── Main Dashboard ───────────────────────────────────────────────────────────

export default function Dashboard() {
  useSeo({ noindex: true })
  const [params] = useSearchParams()
  let id = params.get('id')
  let token = params.get('token')

  // Remember sign-in on this device so the installed app opens straight to the dashboard.
  if (id && token) {
    try { localStorage.setItem('cb_auth', JSON.stringify({ id, token })) } catch {}
  } else {
    try {
      const saved = JSON.parse(localStorage.getItem('cb_auth') || 'null')
      if (saved && saved.id && saved.token) {
        window.location.replace(`/dashboard?id=${encodeURIComponent(saved.id)}&token=${encodeURIComponent(saved.token)}`)
      }
    } catch {}
  }
  const [status, setStatus] = useState('loading')
  const [subscriber, setSubscriber] = useState(null)
  const [history, setHistory] = useState([])
  const [categories, setCategories] = useState([])

  useEffect(() => {
    if (!id || !token) { setStatus('denied'); return }

    Promise.all([
      fetch(`${API}/api/subscribers/${id}?token=${encodeURIComponent(token)}`).then(r => r.json()),
      fetch(`${API}/api/subscribers/${id}/history?token=${encodeURIComponent(token)}`).then(r => r.ok ? r.json() : []),
    ])
      .then(([sub, hist]) => {
        if (sub.error) { try { localStorage.removeItem('cb_auth') } catch {} ; setStatus('denied'); return }
        setSubscriber(sub)
        setHistory(hist || [])
        const cats = typeof sub.categories === 'string' ? JSON.parse(sub.categories) : (sub.categories || [])
        setCategories(cats)
        setStatus('ready')
      })
      .catch(() => setStatus('error'))
  }, [id, token])

  const watchlist = subscriber
    ? (typeof subscriber.watchlist === 'string' ? JSON.parse(subscriber.watchlist) : (subscriber.watchlist || []))
    : []

  if (status === 'loading') return (
    <div className={styles.page}>
      <div className={styles.header}><a href="/" className={styles.logo}>CollectrBrief</a></div>
      <div className={styles.wrapper}><div className="card"><p style={{ textAlign: 'center', color: '#888' }}>Loading your dashboard…</p></div></div>
    </div>
  )

  if (status === 'denied') return (
    <div className={styles.page}>
      <div className={styles.header}><a href="/" className={styles.logo}>CollectrBrief</a></div>
      <div className={styles.wrapper}><div className="card">
        <h2 className={styles.stepTitle}>Link invalid or expired</h2>
        <p className={styles.stepSub}>Use the "My dashboard" link from your most recent brief email to access this page.</p>
        <PasteLink />
      </div></div>
    </div>
  )

  return (
    <div className={styles.page}>
      <div className={styles.header}><a href="/" className={styles.logo}>CollectrBrief</a></div>
      <div style={{ maxWidth: 720, margin: '0 auto', padding: '0 16px 40px' }}>

        {/* Header row */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '24px 0 20px' }}>
          <div>
            <h1 style={{ margin: 0, fontSize: '1.35rem', fontWeight: 700, color: '#1a1a1a' }}>
              {subscriber?.first_name ? `${subscriber.first_name}'s Dashboard` : 'My Dashboard'}
            </h1>
            <p style={{ margin: '4px 0 0', color: '#888', fontSize: 13 }}>{subscriber?.email}</p>
          </div>
          <a href={`/preferences?id=${id}&token=${token}`}
            style={{ fontSize: 13, color: '#555', textDecoration: 'none', border: '1px solid #ddd', padding: '6px 14px', borderRadius: 6 }}>
            Preferences ↗
          </a>
        </div>

        <Section title="Plan & Billing">
          <PlanBilling subscriber={subscriber} id={id} token={token} billingUnavailable={params.get('billing') === 'unavailable'} />
        </Section>

        <Section title="Collection Value">
          <PortfolioBlock history={history} />
        </Section>

        <Section title="Price Trend Charts">
          <TrendCharts history={history} />
        </Section>

        <Section title="Price Alerts">
          <PriceAlerts subscriberId={id} token={token} watchlist={watchlist} />
        </Section>

        <Section title="Brief Archive">
          <BriefArchive history={history} />
        </Section>

        <Section title="Add Items From Any Listing">
          <BookmarkletTool subscriberId={id} token={token} />
        </Section>

        <Section title="Grading Calculator">
          <GradingCalculator watchlist={watchlist} />
        </Section>

        <Section title="Lot Value Calculator">
          <LotValueCalculator watchlist={watchlist} history={history} />
        </Section>

        <Section title="Export Your Data">
          <p style={{ color: '#666', fontSize: 13, marginTop: 0, marginBottom: 14 }}>
            Download every sold-price record CollectrBrief has ever pulled for your watchlist, as a CSV.
          </p>
          <a
            href={`${API}/api/subscribers/${id}/export.csv?token=${encodeURIComponent(token)}`}
            className="btn btn-primary"
            style={{ display: 'inline-block', textDecoration: 'none', padding: '8px 20px', fontSize: 13 }}
          >
            ⬇ Download CSV
          </a>
        </Section>

        <Section title="My Categories">
          <CategorySelector
            subscriberId={id} token={token}
            currentCategories={categories}
            onSaved={setCategories}
          />
        </Section>

      </div>
    </div>
  )
}
