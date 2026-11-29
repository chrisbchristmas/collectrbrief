import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import useSeo from '../hooks/useSeo.js'
import styles from './Success.module.css'

export default function Success() {
  useSeo({ noindex: true })
  const [params] = useSearchParams()
  const sessionId = params.get('session_id')
  const free = params.get('plan') === 'free'
  const [status, setStatus] = useState('loading')

  useEffect(() => {
    // Small delay so Stripe webhook has time to fire
    const t = setTimeout(() => setStatus('ready'), 1500)
    return () => clearTimeout(t)
  }, [])

  return (
    <div className={styles.page}>
      <div className={styles.card}>
        <div className={styles.icon}>🎉</div>
        {status === 'loading' ? (
          <h2 className={styles.title}>Setting up your brief…</h2>
        ) : (
          <>
            <h2 className={styles.title}>{free ? "You're confirmed!" : "You're in!"}</h2>
            <p className={styles.body}>
              Your first CollectrBrief is being put together now and lands in your inbox within a few
              minutes. After that it arrives every Sunday morning.
            </p>
            {free ? (
              <p className={styles.body}>
                You're on the free plan: one item, real sold prices. Every brief has a link to try Pro
                free for 14 days — up to 15 items plus the AI buy / hold / watch take.
              </p>
            ) : (
              <p className={styles.body}>
                Your 14-day free trial has started. Check your inbox for a welcome note with your
                dashboard link and the date your trial ends.
              </p>
            )}
            <a href="/" className={styles.homeLink}>← Back to home</a>
          </>
        )}
      </div>
    </div>
  )
}
