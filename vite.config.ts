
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
      const ac = new AbortController();
      const onClose = () => {
        if (!res.writableEnded) ac.abort();
      };
      res.on('close', onClose);
      try {
        const handler = await getHandler();
        const payload = JSON.parse(body || '{}');
        const result = await handler(payload, { signal: ac.signal });
        if (!res.writableEnded && !ac.signal.aborted) {
          res.statusCode = result.success ? 200 : 400;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(result));
        }
      } catch (err) {
        if (!res.writableEnded && !ac.signal.aborted) {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ success: false, error: err?.message || 'Internal server error' }));
        }
      } finally {
        res.off('close', onClose);
      }
    });
  });
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');

  for (const key of [
    'ANTHROPIC_API_KEY',
    'ANTHROPIC_OCR_MODEL',
    'ANTHROPIC_OCR_SONNET_MODEL',
    'ANTHROPIC_OCR_ESCALATION_CONFIDENCE',
    'ANTHROPIC_OCR_MAX_TOKENS',
    'ANTHROPIC_OCR_CONCURRENCY',
    'ANTHROPIC_OCR_TIMEOUT_MS',
    'ANTHROPIC_OCR_MAX_RETRIES',
    'AUDIT_DOC_PARALLELISM',
    'API_MAX_BODY_BYTES',
    'SUPABASE_URL',
    'VITE_SUPABASE_URL',
    'SUPABASE_SERVICE_ROLE_KEY',
    'SUPABASE_ANON_KEY',
    'VITE_SUPABASE_ANON_KEY',
    'N8N_INVITE_WEBHOOK_URL',
    'AUDIT_REJECT_WEBHOOK_URL',
    'AUDIT_INTERNAL_ALERT_WEBHOOK_URL',
    'VITE_N8N_WEBHOOK_URL',
    'META_APP_ID',
    'META_APP_SECRET',
    'META_REDIRECT_URI',
    'META_GRAPH_API_VERSION',
    'META_TOKEN_ENCRYPTION_KEY',
    'APP_BASE_URL',
    'INSTAGRAM_APP_ID',
    'INSTAGRAM_APP_SECRET',
    'INSTAGRAM_REDIRECT_URI',
    'IG_GRAPH_VERSION',
    'N8N_IG_SEND_URL',
    'IG_SEND_SECRET',
    'WHATSAPP_META_APP_ID',
    'WHATSAPP_META_CONFIG_ID',
    'WHATSAPP_META_APP_SECRET',
    'WHATSAPP_META_GRAPH_VERSION',
    'WHATSAPP_VERIFY_TOKEN',
    'N8N_APP_TICKET_WEBHOOK_URL',
    'N8N_APP_TICKET_SECRET',
    'N8N_KB_DRAFT_WEBHOOK_URL'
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

          attachJsonHandler(server, '/api/audit/tenants', () =>
            import('./server/auditData.mjs').then((m) => m.runAuditTenants)
          );
          attachJsonHandler(server, '/api/audit/provision', () =>
            import('./server/auditData.mjs').then((m) => m.runAuditProvision)
          );
          attachJsonHandler(server, '/api/audit/profile/save', () =>
            import('./server/auditData.mjs').then((m) => m.runAuditProfileSave)
          );
          attachJsonHandler(server, '/api/audit/profile', () =>
            import('./server/auditData.mjs').then((m) => m.runAuditProfileGet)
          );
          attachJsonHandler(server, '/api/audit/execute', () =>
            import('./server/auditData.mjs').then((m) => m.runAuditExecute)
          );
          attachJsonHandler(server, '/api/audit/ingest', () =>
            import('./server/auditData.mjs').then((m) => m.runAuditExecute)
          );
          attachJsonHandler(server, '/api/audit/dashboard', () =>
            import('./server/auditData.mjs').then((m) => m.runAuditDashboard)
          );
          attachJsonHandler(server, '/api/audit/run', () =>
            import('./server/auditData.mjs').then((m) => m.runAuditRunDetail)
          );
          attachJsonHandler(server, '/api/audit/correct', () =>
            import('./server/auditData.mjs').then((m) => m.runAuditCorrectDocument)
          );
          attachJsonHandler(server, '/api/audit/decide', () =>
            import('./server/auditData.mjs').then((m) => m.runAuditDecide)
          );
          attachJsonHandler(server, '/api/audit/exception/resolve', () =>
            import('./server/auditData.mjs').then((m) => m.runAuditResolveException)
          );
          attachJsonHandler(server, '/api/audit/gst/reconcile', () =>
            import('./server/auditData.mjs').then((m) => m.runAuditGstReconcile)
          );
          attachJsonHandler(server, '/api/audit/gst/history', () =>
            import('./server/auditData.mjs').then((m) => m.runAuditGstHistory)
          );
          attachJsonHandler(server, '/api/audit/quota/topup', () =>
            import('./server/auditData.mjs').then((m) => m.runAuditAddTopup)
          );
          attachJsonHandler(server, '/api/audit/alerts/read', () =>
            import('./server/auditData.mjs').then((m) => m.runAuditAlertsRead)
          );
          attachJsonHandler(server, '/api/audit/analytics', () =>
            import('./server/auditData.mjs').then((m) => m.runAuditAnalytics)
          );
          attachJsonHandler(server, '/api/audit/webhook/test', () =>
            import('./server/auditData.mjs').then((m) => m.runAuditTestWebhook)
          );
          attachJsonHandler(server, '/api/audit/document/url', () =>
            import('./server/auditData.mjs').then((m) => m.runAuditDocumentUrl)
          );
          attachJsonHandler(server, '/api/audit/upload-url', () =>
            import('./server/auditData.mjs').then((m) => m.runAuditCreateUploadUrl)
          );

          // Longest paths first: the dev server matches by prefix
          const { P4_ROUTES } = await import('./server/p4Data.mjs');
          for (const [path, fn] of Object.entries(P4_ROUTES).sort((a, b) => b[0].length - a[0].length)) {
            attachJsonHandler(server, path, async () => fn);
          }

          attachAdminMiddleware(server);

          const { attachMetaMiddleware } = await import('./server/metaApi.mjs');
          attachMetaMiddleware(server);

          const { attachIgMiddleware } = await import('./server/igApi.mjs');
          attachIgMiddleware(server);

          const { attachAuditWhatsappMiddleware } = await import('./server/auditWhatsapp.mjs');
          attachAuditWhatsappMiddleware(server);
        }
      }
    ]
  };
});
