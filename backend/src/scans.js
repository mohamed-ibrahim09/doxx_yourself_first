// Persistence + object storage for scans. Every key is derived from the verified `sub`, never from client input.
import { PutCommand, GetCommand, QueryCommand, UpdateCommand, ScanCommand } from '@aws-sdk/lib-dynamodb';
import { HeadObjectCommand, GetObjectCommand, PutObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { createPresignedPost } from '@aws-sdk/s3-presigned-post';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { CATEGORIES, SEVERITIES } from './pipeline/constants.js';

export const originalKey = (sub, scanId, ext) => `originals/${sub}/${scanId}.${ext}`;
export const safeKey = (sub, scanId) => `safe/${sub}/${scanId}.jpg`;

const EMPTY_METADATA = Object.freeze({ hadExif: false, gps: null, device: null, takenAt: null });

// Map a stored item to the contract's Scan shape (drops userId and internal attributes).
export function toScan(item, urls = {}, previous = null) {
  return {
    scanId: item.scanId,
    createdAt: item.createdAt,
    status: item.status,
    image: item.image ?? null,
    metadata: { ...EMPTY_METADATA, ...(item.metadata || {}) },
    findings: Array.isArray(item.findings) ? item.findings : [],
    attackerView: item.attackerView ?? null,
    safe: { available: Boolean(item.safe?.available), blurredCount: Number(item.safe?.blurredCount || 0) },
    originalAvailable: Boolean(item.originalAvailable),
    ...(Array.isArray(item.fixIt) ? { fixIt: item.fixIt } : {}),
    context: item.context ?? null,
    ...(item.previousScanId ? { previous: previous ?? null } : {}),
    ...(Array.isArray(item.qa) ? { qa: item.qa.map(({ q, a, at }) => ({ q, a, at })) } : {}),
    urls,
  };
}

export function toSummary(item) {
  return {
    scanId: item.scanId,
    createdAt: item.createdAt,
    status: item.status,
    riskScore: item.attackerView?.riskScore ?? null,
    riskLevel: item.attackerView?.riskLevel ?? null,
    findingsCount: Array.isArray(item.findings) ? item.findings.length : 0,
    headline: item.attackerView?.headline ?? null,
    categories: Array.isArray(item.findings)
      ? [...new Set(item.findings.map((f) => f.category).filter(Boolean))].slice(0, 6)
      : [],
    device: item.metadata?.device ?? null,
    context: item.context ?? null,
    ...(item.previousScanId ? { previousScanId: item.previousScanId } : {}),
  };
}

export function createScanStore({ s3, ddb, bucket, table }) {
  return {
    async createUpload({ sub, scanId, contentType, ext, maxBytes, expiresIn, context = null }) {
      const upload = await createPresignedPost(s3, {
        Bucket: bucket,
        Key: originalKey(sub, scanId, ext),
        Conditions: [['content-length-range', 1, maxBytes], ['eq', '$Content-Type', contentType]],
        Fields: { 'Content-Type': contentType },
        Expires: expiresIn,
      });
      await ddb.send(new PutCommand({
        TableName: table,
        Item: {
          userId: sub,
          scanId,
          createdAt: new Date().toISOString(),
          status: 'UPLOADED',
          ext,
          contentType,
          image: null,
          metadata: { ...EMPTY_METADATA },
          findings: [],
          attackerView: null,
          safe: { available: false, blurredCount: 0 },
          originalAvailable: true,
          ...(context ? { context } : {}),
        },
        ConditionExpression: 'attribute_not_exists(scanId)',
      }));
      return upload;
    },

    // Bytes of the blurred, metadata-free safe copy (role has s3:GetObject on safe/*).
    async getSafe(sub, scanId) {
      const r = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: safeKey(sub, scanId) }));
      return Buffer.from(await r.Body.transformToByteArray());
    },

    // New UPLOADED scan whose "original" is a previous scan's safe copy (re-check). Same shape as createUpload.
    async createFromSafe({ sub, scanId, buffer, context = null, previousScanId }) {
      await s3.send(new PutObjectCommand({ Bucket: bucket, Key: originalKey(sub, scanId, 'jpg'), Body: buffer, ContentType: 'image/jpeg', CacheControl: 'private, no-store' }));
      await ddb.send(new PutCommand({
        TableName: table,
        Item: {
          userId: sub,
          scanId,
          createdAt: new Date().toISOString(),
          status: 'UPLOADED',
          ext: 'jpg',
          contentType: 'image/jpeg',
          image: null,
          metadata: { ...EMPTY_METADATA },
          findings: [],
          attackerView: null,
          safe: { available: false, blurredCount: 0 },
          originalAvailable: true,
          previousScanId,
          ...(context ? { context } : {}),
        },
        ConditionExpression: 'attribute_not_exists(scanId)',
      }));
    },

    async get(sub, scanId) {
      const r = await ddb.send(new GetCommand({ TableName: table, Key: { userId: sub, scanId } }));
      return r.Item || null;
    },

    async list(sub, limit = 50) {
      const items = [];
      let ExclusiveStartKey;
      do {
        const r = await ddb.send(new QueryCommand({
          TableName: table,
          KeyConditionExpression: 'userId = :u',
          ExpressionAttributeValues: { ':u': sub },
          ProjectionExpression: '#id, #c, #s, #av, #f, #ctx',
          ExpressionAttributeNames: { '#id': 'scanId', '#c': 'createdAt', '#s': 'status', '#av': 'attackerView', '#f': 'findings', '#ctx': 'context' },
          ExclusiveStartKey,
        }));
        items.push(...(r.Items || []));
        ExclusiveStartKey = r.LastEvaluatedKey;
      } while (ExclusiveStartKey && items.length < 1000);
      items.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
      return items.slice(0, limit);
    },

    async headOriginal(sub, scanId, ext) {
      try {
        const h = await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: originalKey(sub, scanId, ext) }));
        return { exists: true, size: Number(h.ContentLength || 0) };
      } catch (e) {
        // Least privilege: the instance role has no s3:ListBucket, so S3 answers 403 (not 404)
        // for a key that does not exist. The role DOES hold s3:GetObject on originals/*, so a 403
        // here can only mean "object missing" (e.g. expired by lifecycle or burned by the owner).
        const code = e?.$metadata?.httpStatusCode;
        if (e?.name === 'NotFound' || code === 404 || code === 403) return { exists: false, size: 0 };
        throw e;
      }
    },

    async getOriginal(sub, scanId, ext) {
      const r = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: originalKey(sub, scanId, ext) }));
      return Buffer.from(await r.Body.transformToByteArray());
    },

    async deleteOriginal(sub, scanId, ext) {
      await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: originalKey(sub, scanId, ext) }));
    },

    async putSafe(sub, scanId, buffer) {
      await s3.send(new PutObjectCommand({ Bucket: bucket, Key: safeKey(sub, scanId), Body: buffer, ContentType: 'image/jpeg', CacheControl: 'private, no-store' }));
    },

    presignOriginal(sub, scanId, ext, expiresIn) {
      return getSignedUrl(s3, new GetObjectCommand({ Bucket: bucket, Key: originalKey(sub, scanId, ext) }), { expiresIn });
    },

    presignSafe(sub, scanId, expiresIn, inline = false) {
      return getSignedUrl(s3, new GetObjectCommand({
        Bucket: bucket,
        Key: safeKey(sub, scanId),
        ...(inline ? { ResponseContentDisposition: 'inline', ResponseContentType: 'image/jpeg' } : {}),
      }), { expiresIn });
    },

    async saveAnalysis(sub, scanId, r) {
      const res = await ddb.send(new UpdateCommand({
        TableName: table,
        Key: { userId: sub, scanId },
        UpdateExpression: 'SET #s = :s, #img = :img, #m = :m, #f = :f, #av = :av, #safe = :safe, #oa = :oa, #at = :at, #fix = :fix REMOVE #err',
        ConditionExpression: 'attribute_exists(scanId)',
        ExpressionAttributeNames: {
          '#s': 'status', '#img': 'image', '#m': 'metadata', '#f': 'findings', '#av': 'attackerView',
          '#safe': 'safe', '#oa': 'originalAvailable', '#at': 'analyzedAt', '#fix': 'fixIt', '#err': 'errorMessage',
        },
        ExpressionAttributeValues: {
          ':s': 'ANALYZED', ':img': r.image, ':m': r.metadata, ':f': r.findings, ':av': r.attackerView,
          ':safe': { available: true, blurredCount: r.blurredCount }, ':oa': true, ':at': new Date().toISOString(), ':fix': r.fixIt ?? [],
        },
        ReturnValues: 'ALL_NEW',
      }));
      return res.Attributes;
    },

    // Append one Q&A exchange; the condition makes the cap of `max` hold atomically. Returns false when full.
    async appendQa(sub, scanId, entry, max = 8) {
      try {
        await ddb.send(new UpdateCommand({
          TableName: table,
          Key: { userId: sub, scanId },
          UpdateExpression: 'SET #qa = list_append(if_not_exists(#qa, :empty), :e)',
          ConditionExpression: 'attribute_exists(scanId) AND (attribute_not_exists(#qa) OR size(#qa) < :max)',
          ExpressionAttributeNames: { '#qa': 'qa' },
          ExpressionAttributeValues: { ':empty': [], ':e': [entry], ':max': max },
        }));
        return true;
      } catch (e) {
        if (e?.name === 'ConditionalCheckFailedException') return false;
        throw e;
      }
    },

    async markFailed(sub, scanId, message) {
      await ddb.send(new UpdateCommand({
        TableName: table,
        Key: { userId: sub, scanId },
        UpdateExpression: 'SET #s = :s, #err = :e',
        ConditionExpression: 'attribute_exists(scanId)',
        ExpressionAttributeNames: { '#s': 'status', '#err': 'errorMessage' },
        ExpressionAttributeValues: { ':s': 'FAILED', ':e': String(message).slice(0, 200) },
      }));
    },

    async setOriginalUnavailable(sub, scanId) {
      await ddb.send(new UpdateCommand({
        TableName: table,
        Key: { userId: sub, scanId },
        UpdateExpression: 'SET #oa = :f',
        ConditionExpression: 'attribute_exists(scanId)',
        ExpressionAttributeNames: { '#oa': 'originalAvailable' },
        ExpressionAttributeValues: { ':f': false },
      }));
    },

    // Admin aggregation. Never projects userId, email, metadata.gps coordinates or keys.
    async scanAllForStats() {
      const items = [];
      let ExclusiveStartKey;
      do {
        const r = await ddb.send(new ScanCommand({
          TableName: table,
          ProjectionExpression: '#id, #c, #s, #av.#rs, #av.#rl, #f',
          ExpressionAttributeNames: { '#id': 'scanId', '#c': 'createdAt', '#s': 'status', '#av': 'attackerView', '#rs': 'riskScore', '#rl': 'riskLevel', '#f': 'findings' },
          ExclusiveStartKey,
        }));
        items.push(...(r.Items || []));
        ExclusiveStartKey = r.LastEvaluatedKey;
      } while (ExclusiveStartKey);
      return items;
    },
  };
}

export function computeAdminStats(items, now = Date.now()) {
  const byCategory = Object.fromEntries(CATEGORIES.map((c) => [c, 0]));
  const bySeverity = Object.fromEntries(SEVERITIES.map((s) => [s, 0]));
  let analyzed = 0;
  let riskSum = 0;
  let riskN = 0;
  let high = 0;
  let last24h = 0;
  let gps = 0;
  for (const it of items) {
    if (it.status === 'ANALYZED') analyzed++;
    const score = it.attackerView?.riskScore;
    if (typeof score === 'number' && Number.isFinite(score)) {
      riskSum += score;
      riskN++;
      if (score >= 70) high++;
    }
    const t = Date.parse(it.createdAt);
    if (Number.isFinite(t) && now - t <= 24 * 3600 * 1000) last24h++;
    const fs = Array.isArray(it.findings) ? it.findings : [];
    for (const f of fs) {
      if (f.category in byCategory) byCategory[f.category]++;
      if (f.severity in bySeverity) bySeverity[f.severity]++;
    }
    if (it.status === 'ANALYZED' && fs.some((f) => f.category === 'LOCATION' && f.source === 'METADATA')) gps++;
  }
  const recent = [...items]
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
    .slice(0, 10)
    .map((it) => ({
      scanRef: String(it.scanId).slice(0, 8),
      riskScore: it.attackerView?.riskScore ?? null,
      riskLevel: it.attackerView?.riskLevel ?? null,
      categories: [...new Set((it.findings || []).map((f) => f.category).filter(Boolean))],
      createdAt: it.createdAt,
    }));
  return {
    totalScans: items.length,
    analyzedScans: analyzed,
    avgRisk: riskN ? Math.round((riskSum / riskN) * 10) / 10 : 0,
    highRiskCount: high,
    byCategory,
    bySeverity,
    last24h,
    gpsLeaksStripped: gps,
    recent,
  };
}
