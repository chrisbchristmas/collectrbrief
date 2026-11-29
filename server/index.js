// server/index.js — Express entry point
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import 'dotenv/config';
import { runMigrations } from './db/index.js';
import subscribersRouter from './routes/subscribers.js';
import webhooksRouter from './routes/webhooks.js';
import adminRouter from './routes/admin.js';
import publicRouter from './routes/public.js';
import alertsRouter from './routes/alerts.js';
import supportRouter from './routes/support.js';
import { scheduleBriefJob } from './jobs/sendBriefs.js';
import { scheduleTrialNudgeJob } from './jobs/trialNudges.js';
import { scheduleSnapshotJob } from './jobs/snapshotPrices.js';
import { applyApiLimits } from './utils/rateLimit.js';
import { opsStatus, notifyOwner } from './services/ownerAlert.js';

const app = express();
const PORT = process.env.PORT || 3001;

// Stripe webhook needs raw body — mount before json parser
app.use('/api/webhooks/stripe', express.raw({ type: 'application/json' }));

app.set('trust proxy', 1); // Render sits behind one proxy — needed for correct req.ip in rate limiters
app.use(helmet());
app.use(cors({
  origin: process.env.CLIENT_ORIGIN || 'http://localhost:5173',
  credentials: true,
}));
app.use(express.json());

// Per-IP rate limiting (in memory; single Render instance). Stripe webhooks are exempt. See utils/rateLimit.js.
applyApiLimits(app);

// Health check
app.get('/health', (req, res) => res.json({ status: 'ok', ts: new Date().toISOString() }));

// Operations status for an outside uptime monitor: 200 when healthy, 503 with the reasons when not.
// No personal data. Catches the failure that once went unseen for nine Sundays.
app.get('/api/health/ops', async (req, res) => {
  try {
    const status = await opsStatus();
    res.status(status.ok ? 200 : 503).json({ status: status.ok ? 'ok' : 'degraded', ...status, ts: new Date().toISOString() });
  } catch (err) {
    res.status(503).json({ status: 'error', ok: false, issues: ['status check failed'], ts: new Date().toISOString() });
  }
});

// Public config for the client (no secrets)
app.get('/api/config', (req, res) => res.json({
  annualEnabled: Boolean(process.env.STRIPE_ANNUAL_PRICE_ID),
  monthlyPrice: 9.99,
  annualPrice: 99,
  freePlan: true,
  freeMaxItems: 1,
  proMaxItems: 15,
}));

// API routes
app.use('/api/subscribers', subscribersRouter);
app.use('/api/webhooks', webhooksRouter);
app.use('/api/admin', adminRouter);
app.use('/api/alerts', alertsRouter);
app.use('/api/support', supportRouter);

// Public pages (shareable briefs, sample brief, SEO market pages)
app.use('/', publicRouter);

// Global error handler
app.use((err, req, res, _next) => {
  console.error('[Express]', err);
  const status = err.status || 500;
  if (status >= 500) notifyOwner('API error (500)', [`${req.method} ${req.path}`, String(err.message)], { throttleMinutes: 120 });
  res.status(status).json({ error: status < 500 ? err.message : 'Internal server error' });
});

async function start() {
  await runMigrations();
  // DISABLE_JOBS=1 runs the API without the schedulers (local development against the live database).
  if (process.env.DISABLE_JOBS === '1') {
    console.log('[Server] Scheduled jobs disabled (DISABLE_JOBS=1)');
  } else {
    scheduleBriefJob();
    scheduleTrialNudgeJob();
    scheduleSnapshotJob();
  }
  app.listen(PORT, () => console.log(`[Server] CollectrBrief API listening on :${PORT}`));
}

start().catch((err) => {
  console.error('[Server] Fatal startup error:', err);
  process.exit(1);
});
