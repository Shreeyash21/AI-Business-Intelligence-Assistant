import express from 'express';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { env } from './server/config/env.ts';
import { db } from './server/db/adapter.ts';
import apiRouter from './server/routes/api.ts';

export async function createApp() {
  const app = express();
  app.set('trust proxy', 1);

  app.use(express.json({ limit: '5mb' }));
  app.use(express.urlencoded({ extended: true }));

  // Initialize database schema lazily on boot
  await db.init();

  app.use('/api', apiRouter);

  if (env.nodeEnv !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  return app;
}

const isMainModule =
  process.argv[1] &&
  (process.argv[1].endsWith('server.ts') || process.argv[1].endsWith('server.js'));

if (isMainModule) {
  createApp()
    .then((app) => {
      app.listen(env.port, '0.0.0.0', () => {
        console.log(`AI Business Intelligence Assistant listening on http://0.0.0.0:${env.port}`);
      });
    })
    .catch((err) => {
      console.error('Fatal server startup error:', err);
      process.exit(1);
    });
}
