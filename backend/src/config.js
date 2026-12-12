// Runtime configuration. Read from process.env only (populated by systemd from /etc/dyf/app.env).
// AWS credentials are NEVER read here: the SDK default credential chain resolves the EC2 instance role.

const REQUIRED = ['AWS_REGION', 'APP_BUCKET', 'SCANS_TABLE', 'USER_POOL_ID', 'USER_POOL_CLIENT_ID', 'BEDROCK_MODEL_ID'];

export function loadConfig(env = process.env) {
  const missing = REQUIRED.filter((k) => !env[k] || !String(env[k]).trim());
  if (missing.length) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  }
  const port = Number.parseInt(env.PORT || '3000', 10);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT must be a valid TCP port');
  return Object.freeze({
    region: env.AWS_REGION,
    bucket: env.APP_BUCKET,
    table: env.SCANS_TABLE,
    userPoolId: env.USER_POOL_ID,
    userPoolClientId: env.USER_POOL_CLIENT_ID,
    bedrockModelId: env.BEDROCK_MODEL_ID,
    allowedOrigin: env.ALLOWED_ORIGIN || null,
    originSecret: env.ORIGIN_SECRET_HEADER_VALUE || null,
    port,
    host: '127.0.0.1',
  });
}

export const LIMITS = Object.freeze({
  maxUploadBytes: 10 * 1024 * 1024,
  uploadExpiresIn: 60,
  viewUrlExpiresIn: 120,
  shareUrlExpiresIn: 600,
  maxRekognitionBytes: 5 * 1024 * 1024,
  maxWorkSide: 1600,
  maxFindings: 40,
});

export const ALLOWED_CONTENT_TYPES = Object.freeze({
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
});
