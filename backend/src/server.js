// Entry point: node src/server.js  (env from /etc/dyf/app.env via systemd EnvironmentFile)
import { loadConfig, LIMITS } from './config.js';
import { createClients } from './aws.js';
import { createScanStore } from './scans.js';
import { createVerifier } from './middleware/auth.js';
import { createApp } from './app.js';
import { analyzeImage } from './pipeline/analyze.js';
import { askAnalyst } from './pipeline/ask.js';
import { correlateScans } from './pipeline/correlate.js';
import { log } from './lib/log.js';

let config;
try {
  config = loadConfig();
} catch (e) {
  log('fatal', 'config_error', { err: e.message });
  process.exit(1);
}

const clients = createClients(config.region);
const store = createScanStore({ s3: clients.s3, ddb: clients.ddb, bucket: config.bucket, table: config.table });
const verifier = createVerifier(config);
verifier.hydrate().catch((e) => log('warn', 'jwks_prefetch_failed', { err: e?.name || 'Error' }));

const analyze = (buffer, { context = null } = {}) => analyzeImage(buffer, {
  context,
  rekognition: clients.rekognition,
  bedrock: clients.bedrock,
  comprehend: clients.comprehend,
  textract: clients.textract,
  modelId: config.bedrockModelId,
  maxFindings: LIMITS.maxFindings,
  logger: log,
});

const correlate = (items) => correlateScans(items, { bedrock: clients.bedrock, modelId: config.bedrockModelId, logger: log });

const ask = (item, question) => askAnalyst(item, question, { bedrock: clients.bedrock, modelId: config.bedrockModelId });

const app = createApp({ config, store, verifier, analyze, correlate, ask });
const server = app.listen(config.port, config.host, () => {
  log('info', 'listening', { host: config.host, port: config.port, region: config.region });
});
server.requestTimeout = 60_000;
server.headersTimeout = 15_000;
server.keepAliveTimeout = 65_000;

const shutdown = (sig) => {
  log('info', 'shutdown', { sig });
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 10_000).unref();
};
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('unhandledRejection', (r) => log('error', 'unhandled_rejection', { err: r?.name || 'Error' }));
