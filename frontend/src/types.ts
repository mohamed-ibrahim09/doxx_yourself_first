// Mirrors /CONTRACT.md "Types" — keep in sync with the backend.
export type Severity = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
export type Category =
  | 'LOCATION' | 'IDENTITY' | 'TRAVEL' | 'VEHICLE' | 'FACE' | 'SCREEN'
  | 'DOCUMENT' | 'CONTACT' | 'TEXT' | 'PLACE' | 'OTHER';

export interface Box { left: number; top: number; width: number; height: number }

export interface Finding {
  id: string;
  category: Category;
  label: string;
  detail: string;
  confidence: number;
  severity: Severity;
  box: Box | null;
  source: 'REKOGNITION' | 'METADATA' | 'BEDROCK' | 'COMPREHEND' | 'TEXTRACT';
  blurred: boolean;
}

export interface Inference {
  title: string; evidence: string; severity: Severity;
  /** v3, optional: ids of the findings that support this inference (shown as exhibit letters). */
  findingIds?: string[];
}

/** v3, optional: what a stranger could infer about the photo owner. Values are masked by the API; never real names. */
export interface ProfileTrait { label: string; value: string; confidence: 'LOW' | 'MEDIUM' | 'HIGH'; evidence?: string }
export interface SubjectProfile { summary: string; traits: ProfileTrait[] }

/** v2: a location hint the model drew from the BLURRED safe image. */
export interface GeoClue { clue: string; evidence: string; confidence: 'LOW' | 'MEDIUM' | 'HIGH' }

/** v2: deterministic Fix-it checklist. done=true means the app already handled it. */
export interface FixItem { id: string; action: string; reason: string; severity: Severity; done: boolean }

/** Where the photo will be shared; the AI judges risk for that audience. */
export type Context = 'public' | 'work' | 'friends' | 'market';
export const CONTEXTS: Context[] = ['public', 'work', 'friends', 'market'];
export const CONTEXT_LABEL: Record<Context, string> = { public: 'Public social', work: 'Work profile', friends: 'Friends and family', market: 'Marketplace or dating' };

export interface QaItem { q: string; a: string; at: string }
export interface AskReply { answer: string; remaining: number; model: string }

export interface AttackerView {
  riskScore: number;
  riskLevel: Severity;
  headline: string;
  inferences: Inference[];
  advice: string[];
  /** v2, all optional — absent on older scans. */
  geoClues?: GeoClue[];
  timeOfDay?: string | null;
  model?: string | null;
  /** v3, optional. */
  profile?: SubjectProfile | null;
  /** Optional: one line on how the chosen audience changes the risk. */
  contextNote?: string;
}

export interface Scan {
  scanId: string;
  createdAt: string;
  status: 'UPLOADED' | 'ANALYZED' | 'FAILED';
  image: { width: number; height: number } | null;
  metadata: {
    hadExif: boolean;
    gps: { lat: number; lon: number } | null;
    device: string | null;
    takenAt: string | null;
  };
  findings: Finding[];
  attackerView: AttackerView | null;
  safe: { available: boolean; blurredCount: number };
  originalAvailable: boolean;
  /** v2, optional — absent on older scans. */
  fixIt?: FixItem[];
  /** Optional: audience chosen at upload, and earlier Ask-the-analyst exchanges. */
  context?: Context | null;
  qa?: QaItem[];
  /** Present on a re-check of a safe copy: the scan it re-checked (null when that scan is gone). */
  previous?: { scanId: string; riskScore: number | null; riskLevel: Severity | null; createdAt: string } | null;
  urls: { original?: string; safe?: string };
}

export interface ScanSummary {
  scanId: string;
  createdAt: string;
  status: string;
  riskScore: number | null;
  riskLevel: Severity | null;
  findingsCount: number;
  headline: string | null;
  /** Optional list-level extras (newer API); absent on older backends, then the UI falls back to a lazy GET /scans/:id. */
  categories?: Category[];
  device?: string | null;
  context?: Context | null;
  /** Optional: model that wrote the headline. */
  model?: string | null;
}

export interface AdminStats {
  totalScans: number;
  analyzedScans: number;
  avgRisk: number;
  highRiskCount: number;
  byCategory: Record<Category, number>;
  bySeverity: Record<Severity, number>;
  last24h: number;
  gpsLeaksStripped: number;
  recent: {
    scanRef: string;
    riskScore: number | null;
    riskLevel: Severity | null;
    categories: Category[];
    createdAt: string;
  }[];
}

export interface Me { sub: string; email: string; groups: string[]; isAdmin: boolean }
export interface Health { ok: boolean; service: string }
export type AllowedType = 'image/jpeg' | 'image/png' | 'image/webp';
export interface UploadTicket {
  scanId: string;
  upload: { url: string; fields: Record<string, string> };
  maxBytes: number;
  expiresIn: number;
}
export interface ShareLink { url: string; expiresAt: string }

/** POST /api/correlate response (v2). */
export interface Correlation {
  headline: string;
  riskLevel: Severity;
  patterns: { title: string; evidence: string; severity: Severity }[];
  links: {
    sameDevice: boolean;
    locationClusters: { approx: { lat: number; lon: number }; count: number }[];
    timeSpanHours: number | null;
    sharedCategories: Category[];
  };
  advice: string[];
  scansUsed: number;
  model: string;
}

export interface RuntimeConfig {
  region: string;
  userPoolId: string;
  userPoolClientId: string;
  apiBase: string;
  author?: string;
  /** v2: Amazon Location API key (referer-restricted). Absent → map degrades to a coordinates card. */
  mapApiKey?: string;
  mapRegion?: string;
}
