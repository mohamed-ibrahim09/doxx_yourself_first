/**
 * Retention facts shown in the "What we keep and delete" card.
 * Keep in sync with the S3 lifecycle rules (originals/ expire after 1 day, safe/ after 7 days)
 * and backend/src/config.js LIMITS.shareUrlExpiresIn (600 s). Lifecycle runs asynchronously,
 * so the UI always says "about", never an exact time.
 */
export const RETENTION = {
  originalDays: 1,
  safeDays: 7,
  shareLinkMinutes: 10,
} as const;
