import useSeo from '../hooks/useSeo.js'

export default function NotFound() {
  useSeo({ title: 'Page not found | CollectrBrief', noindex: true })
  return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24, textAlign: 'center', fontFamily: 'Inter, system-ui, sans-serif' }}>
      <div>
        <h1 style={{ fontFamily: 'Playfair Display, serif', fontSize: 32, margin: '0 0 8px' }}>Page not found</h1>
        <p style={{ color: '#666', margin: '0 0 20px' }}>That page does not exist or has moved.</p>
        <a href="/" style={{ color: '#1a1a1a', fontWeight: 600 }}>Back to CollectrBrief</a>
      </div>
    </div>
  )
}
