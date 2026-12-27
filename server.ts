import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as dotenv from 'dotenv';
import { createServer as createViteServer } from 'vite';
import { authSettingsRouter } from './src/server/routes/auth-settings.ts';
import { academicsRouter } from './src/server/routes/academics.ts';
import { peopleRouter } from './src/server/routes/people.ts';
import { learningRouter } from './src/server/routes/learning.ts';
import { financeRouter } from './src/server/routes/finance.ts';
import { operationsRouter } from './src/server/routes/operations.ts';
import { intelligenceRouter } from './src/server/routes/intelligence.ts';
import { rateLimit } from './src/server/middleware/validate.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  // Basic security headers (avoid X-Frame-Options to remain compatible with preview iframe)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.use(express.json({ limit: '2mb' }));
  app.use('/api', rateLimit(60_000, 300));

  // Public health check (no DB probe on startup)
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'oakridge-sms' });
  });

  // Mount domain API routers
  app.use('/api', authSettingsRouter);
  app.use('/api', academicsRouter);
  app.use('/api', peopleRouter);
  app.use('/api', learningRouter);
  app.use('/api', financeRouter);
  app.use('/api', operationsRouter);
  app.use('/api', intelligenceRouter);

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  const isProd = process.env['NODE_ENV'] === 'production';

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distPath, 'index.html'));
    });
  }

  const port = Number(process.env['PORT']) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`Oakridge SMS server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
