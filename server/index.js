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

// Public config for the client (no secrets)
app.get('/api/config', (req, res) => res.json({
  annualEnabled: Boolean(process.env.STRIPE_ANNUAL_PRICE_ID),
  monthlyPrice: 9.99,
  annualPrice: 99,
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
  res.status(status).json({ error: status < 500 ? err.message : 'Internal server error' });
});

async function start() {
  await runMigrations();
  scheduleBriefJob();
  scheduleTrialNudgeJob();
  scheduleSnapshotJob();
  app.listen(PORT, () => console.log(`[Server] CollectrBrief API listening on :${PORT}`));
}

start().catch((err) => {
  console.error('[Server] Fatal startup error:', err);
  process.exit(1);
});
