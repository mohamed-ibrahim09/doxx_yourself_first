// Cognito ID-token verification (aws-jwt-verify checks signature via JWKS, exp, iss, aud=client_id, token_use=id).
import { CognitoJwtVerifier } from 'aws-jwt-verify';
import { HttpError } from '../lib/errors.js';

export function createVerifier(config) {
  return CognitoJwtVerifier.create({ userPoolId: config.userPoolId, tokenUse: 'id', clientId: config.userPoolClientId });
}

export function requireAuth(verifier) {
  return async (req, _res, next) => {
    const h = req.get('authorization') || '';
    const m = h.match(/^Bearer\s+([A-Za-z0-9\-_=]+\.[A-Za-z0-9\-_=]+\.[A-Za-z0-9\-_=]+)$/);
    if (!m) return next(new HttpError(401, 'Missing or malformed Authorization header'));
    try {
      const claims = await verifier.verify(m[1]);
      if (!claims?.sub) throw new Error('no sub');
      const groups = Array.isArray(claims['cognito:groups']) ? claims['cognito:groups'].map(String) : [];
      req.user = { sub: String(claims.sub), email: typeof claims.email === 'string' ? claims.email : null, groups };
      return next();
    } catch {
      return next(new HttpError(401, 'Invalid or expired token'));
    }
  };
}

export function requireAdmin(req, _res, next) {
  if (req.user?.groups?.includes('ADMIN')) return next();
  return next(new HttpError(403, 'Insufficient clearance: ADMIN group required'));
}
