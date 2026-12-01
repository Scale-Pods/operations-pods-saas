import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { runCrrIngest, runCrrPredict, runCrrSyncAndPredict } from './server/crrAnalyzer.mjs';

function attachJsonHandler(server, path, handler) {
  server.middlewares.use(path, (req, res) => {
    if (req.method !== 'POST') {
      res.statusCode = 405;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ success: false, error: 'Method not allowed' }));
      return;
    }

    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
    });
    req.on('end', async () => {
      try {
        const payload = JSON.parse(body || '{}');
        const result = await handler(payload);
        res.statusCode = result.success ? 200 : 400;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify(result));
      } catch (err) {
        res.statusCode = 500;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: false, error: err?.message || 'Internal server error' }));
      }
    });
  });
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  if (env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_API_KEY) {
    process.env.ANTHROPIC_API_KEY = env.ANTHROPIC_API_KEY;
  }

  return {
    plugins: [
      react(),
      {
        name: 'crr-direct-api',
        configureServer(server) {
          attachJsonHandler(server, '/api/crr/ingest', runCrrIngest);
          attachJsonHandler(server, '/api/crr/predict', runCrrPredict);
          attachJsonHandler(server, '/api/crr/sync-analyze', runCrrSyncAndPredict);
        }
      }
    ]
  };
});
