// Express app factory. Dependencies are injected so tests can run fully offline.
import express from 'express';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import { randomUUID } from 'node:crypto';
import { requireAuth, requireAdmin } from './middleware/auth.js';
import { HttpError, badRequest, notFound } from './lib/errors.js';
import { isUuidV4 } from './lib/validate.js';
import { log, subRef } from './lib/log.js';
import { LIMITS, ALLOWED_CONTENT_TYPES } from './config.js';
import { toScan, toSummary, computeAdminStats } from './scans.js';
import { UnsupportedImageError } from './pipeline/analyze.js';
import { CONTEXTS, scrubText } from './pipeline/bedrock.js';
import { MAX_QUESTIONS } from './pipeline/ask.js';

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

/**
 * @param {object} deps
 * @param {object} deps.config   from loadConfig()
 * @param {object} deps.store    from createScanStore()
 * @param {object} deps.verifier { verify(token) } (CognitoJwtVerifier)
 * @param {Function} deps.analyze (buffer) => analyzeImage(...) result
 * @param {Function} [deps.ask] (item, question) => { answer, model }
 * @param {Function} [deps.correlate] (items) => correlation result
 */
export function createApp({ config, store, verifier, analyze, correlate, ask }) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 2); // CloudFront + nginx
  app.set('etag', false);

  // Structured access log (no tokens, no bodies, sub truncated to 8 chars).
  app.use((req, res, next) => {
    const t0 = process.hrtime.bigint();
    res.on('finish', () => {
      log('info', 'request', {
        method: req.method,
        path: req.path,
        status: res.statusCode,
        ms: Number((process.hrtime.bigint() - t0) / 1000000n),
        sub: subRef(req.user?.sub),
      });
    });
    next();
  });

  app.use(helmet());
  app.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    // Same-origin via CloudFront in practice; allow the configured origin explicitly if a browser sends one.
    const origin = req.get('origin');
    if (origin && config.allowedOrigin && origin === config.allowedOrigin) {
      res.set('Access-Control-Allow-Origin', origin);
      res.set('Vary', 'Origin');
      res.set('Access-Control-Allow-Headers', 'Authorization, Content-Type');
      res.set('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
      res.set('Access-Control-Max-Age', '600');
      if (req.method === 'OPTIONS') return res.status(204).end();
    }
    next();
  });

  const limiterOpts = {
    windowMs: 60 * 1000,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: (_req, res) => res.status(429).json({ error: 'Too many requests, slow down' }),
  };
  const generalLimiter = rateLimit({ ...limiterOpts, limit: 60 });
  const heavyLimiter = rateLimit({ ...limiterOpts, limit: 10 });

  app.get('/api/health', (_req, res) => res.json({ ok: true, service: 'dyf-api' }));

  const api = express.Router();
  api.use(generalLimiter);
  api.use(express.json({ limit: '10kb', strict: true }));
  api.use(requireAuth(verifier));

  const scanIdParam = (req) => {
    const id = req.params.scanId;
    if (!isUuidV4(id)) throw badRequest('Invalid scanId');
    return id.toLowerCase();
  };
  const loadOwned = async (req) => {
    const scanId = scanIdParam(req);
    const item = await store.get(req.user.sub, scanId); // key = verified sub: ownership is implicit
    if (!item) throw notFound('Scan not found');
    return item;
  };

  api.get('/me', (req, res) => {
    const { sub, email, groups } = req.user;
    res.json({ sub, email, groups, isAdmin: groups.includes('ADMIN') });
  });

  api.post('/uploads', heavyLimiter, wrap(async (req, res) => {
    const contentType = req.body?.contentType;
    const ext = typeof contentType === 'string' ? ALLOWED_CONTENT_TYPES[contentType] : undefined;
    if (!ext) throw badRequest('contentType must be one of image/jpeg, image/png, image/webp');
    const rawCtx = req.body?.context;
    if (rawCtx !== undefined && rawCtx !== null && !CONTEXTS.includes(rawCtx)) throw badRequest('Invalid context');
    const context = rawCtx ?? null;
    const scanId = randomUUID();
    const upload = await store.createUpload({
      sub: req.user.sub, scanId, contentType, ext, maxBytes: LIMITS.maxUploadBytes, expiresIn: LIMITS.uploadExpiresIn, context,
    });
    res.json({ scanId, upload: { url: upload.url, fields: upload.fields }, maxBytes: LIMITS.maxUploadBytes, expiresIn: LIMITS.uploadExpiresIn });
  }));

  // One in-flight analysis per scan: concurrent calls share the same promise.
  const inflight = new Map();

  async function runAnalysis(sub, item) {
    const { scanId, ext } = item;
    const head = await store.headOriginal(sub, scanId, ext);
    if (!head.exists) {
      if (item.originalAvailable) await store.setOriginalUnavailable(sub, scanId).catch(() => {});
      throw notFound('Original image not found (not uploaded yet, expired or burned)');
    }
    if (head.size > LIMITS.maxUploadBytes) {
      await store.deleteOriginal(sub, scanId, ext).catch(() => {});
      throw new HttpError(413, 'Image exceeds 10 MB limit');
    }
    const buffer = await store.getOriginal(sub, scanId, ext);
    if (buffer.length > LIMITS.maxUploadBytes) {
      await store.deleteOriginal(sub, scanId, ext).catch(() => {});
      throw new HttpError(413, 'Image exceeds 10 MB limit');
    }
    let result;
    try {
      result = await analyze(buffer, { context: item.context ?? null });
    } catch (e) {
      if (e instanceof UnsupportedImageError) {
        await store.deleteOriginal(sub, scanId, ext).catch(() => {});
        await store.setOriginalUnavailable(sub, scanId).catch(() => {});
        throw badRequest(e.message);
      }
      throw e;
    }
    await store.putSafe(sub, scanId, result.safeBuffer);
    const saved = await store.saveAnalysis(sub, scanId, result);
    log('info', 'scan_analyzed', { sub: subRef(sub), scan: scanId.slice(0, 8), findings: result.findings.length, blurred: result.blurredCount, risk: result.attackerView.riskScore, ai: result.attackerSource });
    return saved;
  }

  api.post('/scans/:scanId/analyze', heavyLimiter, wrap(async (req, res) => {
    const item = await loadOwned(req);
    const sub = req.user.sub;
    if (item.status === 'ANALYZED') return res.json(toScan(item, await freshUrls(sub, item)));
    const key = `${sub}/${item.scanId}`;
    let p = inflight.get(key);
    if (!p) {
      p = runAnalysis(sub, item).finally(() => inflight.delete(key));
      inflight.set(key, p);
    }
    let saved;
    try {
      saved = await p;
    } catch (e) {
      const safeMsg = e instanceof HttpError ? e.message : 'Analysis failed';
      if (!(e instanceof HttpError && e.status === 404)) await store.markFailed(sub, item.scanId, safeMsg).catch(() => {});
      if (e instanceof HttpError) throw e;
      log('error', 'analyze_failed', { sub: subRef(sub), scan: item.scanId.slice(0, 8), err: e?.name || 'Error', code: e?.code });
      throw new HttpError(500, 'Analysis failed. Please try again.');
    }
    res.json(toScan(saved, await freshUrls(sub, saved)));
  }));

  async function freshUrls(sub, item) {
    const urls = {};
    if (item.originalAvailable && item.ext) urls.original = await store.presignOriginal(sub, item.scanId, item.ext, LIMITS.viewUrlExpiresIn);
    if (item.safe?.available) urls.safe = await store.presignSafe(sub, item.scanId, LIMITS.viewUrlExpiresIn);
    return urls;
  }

  // Follow-up questions to the scan's analyst (text-only, masked case data, max MAX_QUESTIONS per scan).
  api.post('/scans/:scanId/ask', heavyLimiter, wrap(async (req, res) => {
    const item = await loadOwned(req);
    if (item.status !== 'ANALYZED') throw new HttpError(409, 'Analyze the scan first');
    const raw = req.body?.question;
    const question = typeof raw === 'string' ? raw.trim() : '';
    if (question.length < 3 || question.length > 300) throw badRequest('question must be 3 to 300 characters');
    const used = Array.isArray(item.qa) ? item.qa.length : 0;
    const limitErr = () => new HttpError(429, 'Question limit reached for this case');
    if (used >= MAX_QUESTIONS) throw limitErr();
    if (!ask) throw new HttpError(501, 'Questions are not enabled');
    const sub = req.user.sub;
    let out;
    try {
      out = await ask(item, question);
    } catch (e) {
      log('error', 'ask_failed', { sub: subRef(sub), scan: item.scanId.slice(0, 8), err: e?.name || 'Error', code: e?.code });
      throw new HttpError(502, 'The analyst is unavailable right now. Try again.');
    }
    const stored = await store.appendQa(sub, item.scanId, { q: scrubText(question, 300), a: out.answer, at: new Date().toISOString() }, MAX_QUESTIONS);
    if (!stored) throw limitErr();
    log('info', 'scan_question', { sub: subRef(sub), scan: item.scanId.slice(0, 8), qLen: question.length, aLen: out.answer.length, model: out.model });
    res.json({ answer: out.answer, remaining: Math.max(0, MAX_QUESTIONS - used - 1), model: out.model });
  }));

  // Re-check: copy the blurred safe copy into a NEW scan (client then calls /analyze). A second real scan, not a safety claim.
  api.post('/scans/:scanId/rescan', heavyLimiter, wrap(async (req, res) => {
    const item = await loadOwned(req);
    if (item.status !== 'ANALYZED' || !item.safe?.available) throw new HttpError(409, 'No safe copy to re-check');
    const sub = req.user.sub;
    let buffer;
    try {
      buffer = await store.getSafe(sub, item.scanId);
    } catch (e) {
      const code = e?.$metadata?.httpStatusCode;
      if (e?.name === 'NoSuchKey' || code === 404 || code === 403) throw new HttpError(409, 'No safe copy to re-check');
      throw e;
    }
    const scanId = randomUUID();
    await store.createFromSafe({ sub, scanId, buffer, context: item.context ?? null, previousScanId: item.scanId });
    log('info', 'scan_rescan', { sub: subRef(sub), scan: scanId.slice(0, 8), from: item.scanId.slice(0, 8) });
    res.json({ scanId });
  }));

  // Owner-only summary of the scan this one re-checked; null if it is gone.
  async function resolvePrevious(sub, item) {
    if (!item.previousScanId) return null;
    const prev = await store.get(sub, item.previousScanId).catch(() => null);
    if (!prev) return null;
    return {
      scanId: prev.scanId,
      riskScore: prev.attackerView?.riskScore ?? null,
      riskLevel: prev.attackerView?.riskLevel ?? null,
      createdAt: prev.createdAt,
    };
  }

  api.get('/scans', wrap(async (req, res) => {
    const items = await store.list(req.user.sub, 50);
    res.json({ items: items.map(toSummary) });
  }));

  api.get('/scans/:scanId', wrap(async (req, res) => {
    const item = await loadOwned(req);
    const sub = req.user.sub;
    // Originals expire via lifecycle (1 day): reconcile the flag with reality.
    if (item.originalAvailable && item.ext) {
      const head = await store.headOriginal(sub, item.scanId, item.ext);
      if (!head.exists && item.status !== 'UPLOADED') {
        await store.setOriginalUnavailable(sub, item.scanId).catch(() => {});
        item.originalAvailable = false;
      }
      if (!head.exists && item.status === 'UPLOADED') item.originalAvailable = false;
    }
    res.json(toScan(item, await freshUrls(sub, item), await resolvePrevious(sub, item)));
  }));

  api.post('/scans/:scanId/share', wrap(async (req, res) => {
    const item = await loadOwned(req);
    if (!item.safe?.available) throw badRequest('No sanitized image yet: analyze the scan first');
    const url = await store.presignSafe(req.user.sub, item.scanId, LIMITS.shareUrlExpiresIn, true);
    res.json({ url, expiresAt: new Date(Date.now() + LIMITS.shareUrlExpiresIn * 1000).toISOString() });
  }));

  api.delete('/scans/:scanId/original', wrap(async (req, res) => {
    const item = await loadOwned(req);
    if (item.ext) await store.deleteOriginal(req.user.sub, item.scanId, item.ext);
    await store.setOriginalUnavailable(req.user.sub, item.scanId);
    log('info', 'original_burned', { sub: subRef(req.user.sub), scan: item.scanId.slice(0, 8) });
    res.json({ burned: true });
  }));

  // Cross-photo correlation over the caller's OWN analyzed scans (keys are derived from the verified sub).
  api.post('/correlate', heavyLimiter, wrap(async (req, res) => {
    if (!correlate) throw new HttpError(501, 'Correlation is not enabled');
    const ids = req.body?.scanIds;
    if (!Array.isArray(ids) || ids.length < 2 || ids.length > 5) throw badRequest('scanIds must contain 2 to 5 scan ids');
    const norm = ids.map((id) => {
      if (!isUuidV4(id)) throw badRequest('Invalid scanId');
      return id.toLowerCase();
    });
    if (new Set(norm).size !== norm.length) throw badRequest('scanIds must be distinct');
    const items = await Promise.all(norm.map((id) => store.get(req.user.sub, id)));
    if (items.some((i) => !i)) throw notFound('Scan not found');
    if (items.some((i) => i.status !== 'ANALYZED')) throw badRequest('All scans must be analyzed first');
    const out = await correlate(items);
    log('info', 'correlated', { sub: subRef(req.user.sub), scans: items.length, model: out.model });
    res.json(out);
  }));

  api.get('/admin/stats', requireAdmin, wrap(async (_req, res) => {
    const items = await store.scanAllForStats();
    res.json(computeAdminStats(items));
  }));

  app.use('/api', api);

  app.use((_req, _res, next) => next(notFound('Not found')));

  // Central error handler: never leaks stack traces or internal messages.
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, _next) => {
    let status = 500;
    let message = 'Internal server error';
    if (err instanceof HttpError) {
      status = err.status;
      message = err.message;
    } else if (err?.type === 'entity.too.large') {
      status = 413;
      message = 'Request body too large';
    } else if (err?.type === 'entity.parse.failed') {
      status = 400;
      message = 'Malformed JSON body';
    } else if (Number.isInteger(err?.status) && err.status >= 400 && err.status < 500) {
      status = err.status;
      message = 'Bad request';
    }
    if (status >= 500) log('error', 'unhandled_error', { path: req.path, err: err?.name || 'Error', code: err?.code });
    if (res.headersSent) return;
    res.status(status).json({ error: message });
  });

  return app;
}
