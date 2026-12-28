// The /api routes for hosted deployments. In local development vite.config.ts serves the same ones.
import { runCrrIngest, runCrrPredict, runCrrSyncAndPredict } from './crrAnalyzer.mjs';
import { runCrrDashboard, runCrrProvision, runCrrTenants } from './crrData.mjs';
import {
  runAuditAddTopup,
  runAuditAlertsRead,
  runAuditAnalytics,
  runAuditCorrectDocument,
  runAuditCreateUploadUrl,
  runAuditDashboard,
  runAuditDecide,
  runAuditDocumentUrl,
  runAuditExecute,
  runAuditGstHistory,
  runAuditGstReconcile,
  runAuditProfileGet,
  runAuditProfileSave,
  runAuditProvision,
  runAuditResolveException,
  runAuditRunDetail,
  runAuditTenants,
  runAuditTestWebhook
} from './auditData.mjs';
import { attachAdminMiddleware } from './adminApi.mjs';
import { handleMetaRequest } from './metaApi.mjs';
import { handleIgRequest } from './igApi.mjs';
import { handleAuditWhatsappRequest } from './auditWhatsapp.mjs';
import { P4_ROUTES } from './p4Data.mjs';

const CRR_ROUTES = {
  '/api/crr/ingest': runCrrIngest,
  '/api/crr/predict': runCrrPredict,
  '/api/crr/sync-analyze': runCrrSyncAndPredict,
  '/api/crr/tenants': runCrrTenants,
  '/api/crr/dashboard': runCrrDashboard,
  '/api/crr/provision': runCrrProvision,
  '/api/audit/tenants': runAuditTenants,
  '/api/audit/provision': runAuditProvision,
  '/api/audit/profile': runAuditProfileGet,
  '/api/audit/profile/save': runAuditProfileSave,
  '/api/audit/execute': runAuditExecute,
  '/api/audit/ingest': runAuditExecute,
  '/api/audit/dashboard': runAuditDashboard,
  '/api/audit/run': runAuditRunDetail,
  '/api/audit/correct': runAuditCorrectDocument,
  '/api/audit/decide': runAuditDecide,
  '/api/audit/exception/resolve': runAuditResolveException,
  '/api/audit/gst/reconcile': runAuditGstReconcile,
  '/api/audit/gst/history': runAuditGstHistory,
  '/api/audit/quota/topup': runAuditAddTopup,
  '/api/audit/alerts/read': runAuditAlertsRead,
  '/api/audit/analytics': runAuditAnalytics,
  '/api/audit/webhook/test': runAuditTestWebhook,
  '/api/audit/document/url': runAuditDocumentUrl,
  '/api/audit/upload-url': runAuditCreateUploadUrl,
  ...P4_ROUTES
};

let adminHandler = null;
attachAdminMiddleware({
  middlewares: {
    use: (_path, handler) => {
      adminHandler = handler;
    }
  }
});

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(body));
}

const MAX_BODY_BYTES = Number(process.env.API_MAX_BODY_BYTES || 15 * 1024 * 1024);

/** Some hosts parse the body before calling us; others hand over the raw stream. */
async function readPayload(req) {
  let body = req.body;
  if (body === undefined) {
    const chunks = [];
    let total = 0;
    for await (const chunk of req) {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        const err = new Error(`Request payload exceeds ${(MAX_BODY_BYTES / (1024 * 1024)).toFixed(0)}MB limit. Use direct storage upload.`);
        err.statusCode = 413;
        throw err;
      }
      chunks.push(chunk);
    }
    body = Buffer.concat(chunks);
  }
  if (Buffer.isBuffer(body)) {
    if (body.length > MAX_BODY_BYTES) {
      const err = new Error(`Request payload exceeds ${(MAX_BODY_BYTES / (1024 * 1024)).toFixed(0)}MB limit.`);
      err.statusCode = 413;
      throw err;
    }
    body = body.toString('utf8');
  }
  if (typeof body === 'string') return JSON.parse(body || '{}');
  return body || {};
}

export async function handleApi(req, res) {
  const url = new URL(req.url || '/', 'http://localhost');
  // vercel.json rewrites /api/<path> to this function with the path in ?__path=
  const rewritten = url.searchParams.get('__path');
  url.searchParams.delete('__path');
  const path = rewritten !== null ? `/api/${rewritten}` : url.pathname;

  if (path.startsWith('/api/admin/')) {
    // The admin routes expect the URL without their mount prefix, as in the dev server
    req.url = path.slice('/api/admin'.length) + url.search;
    return adminHandler(req, res, () => send(res, 404, { success: false, error: 'Not found' }));
  }

  if (path.startsWith('/api/meta/') || path.startsWith('/api/integrations/meta/')) {
    req.url = path + url.search;
    return handleMetaRequest(req, res, path);
  }

  if (path.startsWith('/api/ig/')) {
    req.url = path + url.search;
    return handleIgRequest(req, res, path);
  }

  if (path === '/api/webhooks/whatsapp' || path === '/api/audit/whatsapp' || path.startsWith('/api/audit/whatsapp/')) {
    req.url = path + url.search;
    return handleAuditWhatsappRequest(req, res, path, url);
  }

  const handler = CRR_ROUTES[path];
  if (!handler) return send(res, 404, { success: false, error: 'This feature is not available yet.' });
  if (req.method !== 'POST') return send(res, 405, { success: false, error: 'Method not allowed' });

  const ac = new AbortController();
  const onClose = () => {
    if (!res.writableEnded) ac.abort();
  };
  res.on('close', onClose);

  try {
    const result = await handler(await readPayload(req), { signal: ac.signal });
    if (!res.writableEnded && !ac.signal.aborted) {
      send(res, result.success ? 200 : 400, result);
    }
  } catch (err) {
    if (!res.writableEnded && !ac.signal.aborted) {
      send(res, err?.statusCode || 500, { success: false, error: err?.message || 'Internal server error' });
    }
  } finally {
    res.off('close', onClose);
  }
}
