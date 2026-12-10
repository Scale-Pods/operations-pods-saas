import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

function attachJsonHandler(server, path, getHandler) {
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
        const handler = await getHandler();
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
  for (const key of [
    'ANTHROPIC_API_KEY',
    'SUPABASE_URL',
    'VITE_SUPABASE_URL',
    'SUPABASE_SERVICE_ROLE_KEY',
    'SUPABASE_ANON_KEY',
    'VITE_SUPABASE_ANON_KEY'
  ]) {
    if (env[key] && !process.env[key]) {
      process.env[key] = env[key];
    }
  }

  return {
    plugins: [
      react(),
      {
        name: 'crr-direct-api',
        async configureServer(server) {
          const { attachAdminMiddleware } = await import('./server/adminApi.mjs');
          attachJsonHandler(server, '/api/crr/ingest', () =>
            import('./server/crrAnalyzer.mjs').then((m) => m.runCrrIngest)
          );
          attachJsonHandler(server, '/api/crr/predict', () =>
            import('./server/crrAnalyzer.mjs').then((m) => m.runCrrPredict)
          );
          attachJsonHandler(server, '/api/crr/sync-analyze', () =>
            import('./server/crrAnalyzer.mjs').then((m) => m.runCrrSyncAndPredict)
          );
          attachJsonHandler(server, '/api/crr/tenants', () =>
            import('./server/crrData.mjs').then((m) => m.runCrrTenants)
          );
          attachJsonHandler(server, '/api/crr/dashboard', () =>
            import('./server/crrData.mjs').then((m) => m.runCrrDashboard)
          );
          attachJsonHandler(server, '/api/crr/provision', () =>
            import('./server/crrData.mjs').then((m) => m.runCrrProvision)
          );
          attachJsonHandler(server, '/api/cc', () =>
            import('./server/ccApi.mjs').then((m) => m.runCcAction)
          );
          attachAdminMiddleware(server);
        }
      }
    ]
  };
});
