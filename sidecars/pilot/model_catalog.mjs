/**
 * Shared dynamic model catalog, slug normalization, and Protobuf wire decoder
 * for AGY Pilot (`context_engine.mjs`, `usage_engine.mjs`, `quota_client.mjs`).
 */

const utf8Decoder = new TextDecoder('utf-8', { fatal: true });

export const EFFORT_RE =
  /-(?:extra-low|low|medium|high|xhigh|tiered|thinking|trial|preview|control|agent|safety-le|customtools)$/;
export const VARIANT_RE = /-(?:agent(?:-[ab])?|[abfn])$/;

export const BASE_MODEL_IDS = {
  246: 'gemini-2.5-pro',
  312: 'gemini-2.5-flash',
  313: 'gemini-2.5-flash-thinking',
  329: 'gemini-2.5-flash-thinking',
  330: 'gemini-2.5-flash-lite',
  281: 'claude-sonnet-4',
  282: 'claude-sonnet-4',
  290: 'claude-opus-4',
  291: 'claude-opus-4',
  333: 'claude-sonnet-4-5',
  334: 'claude-sonnet-4-5',
  340: 'claude-haiku-4-5',
  341: 'claude-haiku-4-5',
  342: 'gpt-oss-120b-medium',
  1016: 'gemini-3.1-pro',
  1018: 'gemini-3-flash-preview',
  1020: 'gemini-3.5-flash-medium',
  1021: 'gemini-3.1-flash-image',
  1026: 'claude-opus-4-6',
  1035: 'claude-sonnet-4-6',
  1036: 'gemini-3.1-pro',
  1037: 'gemini-3.1-pro',
  1047: 'gemini-3-flash-preview',
  1050: 'gemini-3.1-flash-lite',
  1071: 'gemini-3.6-flash-high',
  1072: 'gemini-3.6-flash-medium',
  1073: 'gemini-3.6-flash-low',
  1084: 'gemini-3-flash-preview',
  1132: 'gemini-3.5-flash-high',
  1133: 'gemini-3.5-flash-high',
  1187: 'gemini-3.5-flash-extra-low',
  1196: 'gemini-3.6-flash',
  1266: 'gemini-3.6-flash',
  1298: 'gemini-3.7-flash-high',
  1299: 'gemini-3.7-flash-medium',
  1300: 'gemini-3.7-flash-low',
  1301: 'gemini-3.7-flash-tiered',
  1318: 'gemini-3.8-flash-high',
  1319: 'gemini-3.8-flash-medium',
  1320: 'gemini-3.8-flash-low',
  1322: 'gemini-3.8-flash-tiered',
  1400: 'claude-opus-5-5-low',
  1401: 'claude-opus-5-5-medium',
  1402: 'claude-opus-5-5-high',
  1403: 'claude-sonnet-5-5-low',
  1404: 'claude-sonnet-5-5-medium',
  1405: 'claude-sonnet-5-5-high',
  1417: 'gemini-4-argon-high',
  1418: 'gemini-4-argon-medium',
  1419: 'gemini-4-argon-low',
  1427: 'gemini-4-carbon-high',
  1437: 'gemini-4-carbon-medium',
  1438: 'gemini-4-carbon-low',
  1525: 'gemini-4-hydrogen-high',
  1526: 'gemini-4-hydrogen-medium',
  1527: 'gemini-4-hydrogen-low',
  1528: 'gemini-4-hydrogen-xhigh',
  1532: 'gemini-4-neon-high',
  1533: 'gemini-4-neon-medium',
  1534: 'gemini-4-neon-low',
  1535: 'gemini-4-neon-xhigh',
  1537: 'gemini-pro-orchestrator-neon',
  1667: 'gemini-pro-orchestrator',
  1669: 'gemini-flash-worker-agy',
  1681: 'gemini-pro-orchestrator-argon',
};

const STATIC_PLACEHOLDER_ENUMS = {
  MODEL_OPENAI_GPT_OSS_120B_MEDIUM: 'gpt-oss-120b-medium',
  MODEL_GOOGLE_GEMINI_2_5_FLASH: 'gemini-2.5-flash',
  MODEL_GOOGLE_GEMINI_2_5_PRO: 'gemini-2.5-pro',
  MODEL_CLAUDE_4_5_HAIKU: 'claude-haiku-4-5',
};

const dynamicIdToSlug = new Map();
const dynamicIdToLabel = new Map();
const dynamicEnumToSlug = new Map();
const dynamicSlugToLabel = new Map();
const dynamicSlugMaxTokens = new Map();
const dynamicSlugSet = new Set();

let officialCatalogState = {
  sig: '',
  version: 0,
  orderByKey: new Map(), // canonicalBaseKey -> { order, displayName, isOrchestrator }
  groupedBySlug: new Map(), // slug -> displayName
};

// ---------------------------------------------------------------------------
// Shared Protobuf Wire Decoder
// ---------------------------------------------------------------------------

export function decodeProtoFields(bytes) {
  const result = new Map();
  if (!(bytes instanceof Uint8Array) || bytes.length === 0) return result;
  let offset = 0;

  const readVarint = () => {
    let value = 0n;
    for (let shift = 0n; shift < 70n; shift += 7n) {
      if (offset >= bytes.length) throw new Error('Truncated protobuf varint');
      const byte = bytes[offset++];
      value |= BigInt(byte & 127) << shift;
      if (byte < 128) {
        return value > BigInt(Number.MAX_SAFE_INTEGER) ? value : Number(value);
      }
    }
    throw new Error('Malformed protobuf varint');
  };

  while (offset < bytes.length) {
    const tag = readVarint();
    if (typeof tag !== 'number') break;
    const fieldNumber = Math.floor(tag / 8);
    const wire = tag % 8;
    if (fieldNumber === 0) break;

    if (wire === 0) {
      const v = readVarint();
      let arr = result.get(fieldNumber);
      if (!arr) {
        arr = [];
        result.set(fieldNumber, arr);
      }
      arr.push(v);
    } else if (wire === 1 || wire === 5 || wire === 2) {
      const length = wire === 2 ? readVarint() : wire === 1 ? 8 : 4;
      if (typeof length !== 'number' || length < 0 || length > bytes.length - offset) break;
      const slice = bytes.subarray(offset, offset + length);
      offset += length;
      if (wire === 2) {
        let arr = result.get(fieldNumber);
        if (!arr) {
          arr = [];
          result.set(fieldNumber, arr);
        }
        arr.push(slice);
      }
    } else {
      break;
    }
  }
  return result;
}

export function protoNum(map, key) {
  const v = map.get(key)?.[0];
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
}

export function protoBytes(map, key) {
  const v = map.get(key)?.[0];
  return v instanceof Uint8Array ? v : undefined;
}

export function protoNested(map, key) {
  const b = protoBytes(map, key);
  if (!b) return new Map();
  try {
    return decodeProtoFields(b);
  } catch {
    return new Map();
  }
}

export function protoText(map, key) {
  const b = protoBytes(map, key);
  if (!b) return '';
  try {
    return utf8Decoder.decode(b).trim();
  } catch {
    return '';
  }
}

export function protoTimestampMs(map) {
  const seconds = protoNum(map, 1);
  if (seconds <= 0) return null;
  const nanos = protoNum(map, 2);
  return seconds * 1000 + Math.floor(nanos / 1e6);
}

// ---------------------------------------------------------------------------
// Model Normalization & Dynamic Official Catalog Sync
// ---------------------------------------------------------------------------

export function normalizeModelSlug(rawName) {
  if (!rawName || typeof rawName !== 'string') return '';
  let s = rawName
    .trim()
    .toLowerCase()
    .replace(/\s*\(([^)]*)\)\s*$/, '-$1')
    .replace(/\s+/g, '-');
  if (s.startsWith('claude-')) {
    s = s
      .replace(/^claude-(\d+(?:\.\d+)?)-(sonnet|opus|haiku)/, 'claude-$2-$1')
      .replaceAll('.', '-');
  }
  return s;
}

export function canonicalizeBaseSlug(rawSlug) {
  let s = String(rawSlug || '').trim().toLowerCase();
  if (!s) return 'unknown';
  if (s === 'gemini-pro-orchestrator' || s === 'orchestrator-carbon') return 'orchestrator-carbon';
  if (s === 'gemini-pro-orchestrator-argon' || s === 'orchestrator-argon') return 'orchestrator-argon';
  if (s.includes('orchestrator-neon')) return 'orchestrator-neon';
  if (s === 'gemini-flash-worker-agy') return 'gemini-flash-worker';

  for (let i = 0; i < 4; i++) {
    const next = s.replace(EFFORT_RE, '').replace(VARIANT_RE, '');
    if (next === s) break;
    s = next;
  }
  return s || 'unknown';
}

export function isConcreteModelSlug(model) {
  if (!model || typeof model !== 'string') return false;
  if (
    /^gemini-3-flash-(?:agent(?:-[ab])?|[ab])$/.test(model) ||
    /^gemini-4-argon-[bf]$/.test(model) ||
    /^gemini-3\.8-flash-n$/.test(model)
  ) {
    return false;
  }
  return (
    dynamicSlugSet.has(model) ||
    model === 'gemini-pro-orchestrator' ||
    model === 'gemini-pro-orchestrator-neon' ||
    model === 'gemini-pro-orchestrator-argon' ||
    model === 'gemini-flash-worker-agy' ||
    /^(?:gemini-\d|claude-(?:sonnet|opus|haiku)-\d|gpt-)/.test(model)
  );
}

export function lookupModelSlugById(id) {
  const num = Number(id);
  if (!Number.isInteger(num) || num <= 0) return '';
  return dynamicIdToSlug.get(num) || BASE_MODEL_IDS[num] || '';
}

export function mapPlaceholderEnumToSlug(enumName) {
  if (!enumName || typeof enumName !== 'string') return '';
  const trimmed = enumName.trim();
  if (!trimmed) return '';
  if (dynamicEnumToSlug.has(trimmed)) return dynamicEnumToSlug.get(trimmed);
  if (STATIC_PLACEHOLDER_ENUMS[trimmed]) return STATIC_PLACEHOLDER_ENUMS[trimmed];
  const m = trimmed.match(/^MODEL_PLACEHOLDER_M(\d+)$/i);
  if (m) {
    return lookupModelSlugById(1000 + Number(m[1]));
  }
  return '';
}

export function lookupDynamicMaxTokens(slug) {
  const norm = normalizeModelSlug(slug);
  if (!norm) return 0;
  return dynamicSlugMaxTokens.get(norm) || dynamicSlugMaxTokens.get(canonicalizeBaseSlug(norm)) || 0;
}

export function lookupOfficialDisplayName(slugOrId) {
  if (typeof slugOrId === 'number' || /^\d+$/.test(String(slugOrId))) {
    const num = Number(slugOrId);
    if (dynamicIdToLabel.has(num)) return dynamicIdToLabel.get(num);
  }
  const norm = normalizeModelSlug(String(slugOrId || ''));
  if (!norm) return '';
  if (dynamicSlugToLabel.has(norm)) return dynamicSlugToLabel.get(norm);
  const base = canonicalizeBaseSlug(norm);
  const ord = officialCatalogState.orderByKey.get(base);
  if (ord?.displayName) return ord.displayName;
  const grp = officialCatalogState.groupedBySlug.get(norm) || officialCatalogState.groupedBySlug.get(base);
  if (grp) return grp;
  return '';
}

export function getOfficialCatalogState() {
  return officialCatalogState;
}

export function applyOfficialModelCatalog(catalog) {
  if (!catalog || !catalog.available) return false;
  let metaChanged = false;

  for (const [idStr, rawSlug] of Object.entries(catalog.idToSlug || {})) {
    const idNum = Number(idStr);
    const slug = normalizeModelSlug(rawSlug);
    if (Number.isInteger(idNum) && idNum > 0 && slug) {
      if (dynamicIdToSlug.get(idNum) !== slug) {
        dynamicIdToSlug.set(idNum, slug);
        metaChanged = true;
      }
      if (!dynamicSlugSet.has(slug)) {
        dynamicSlugSet.add(slug);
        metaChanged = true;
      }
    }
  }

  for (const [idStr, label] of Object.entries(catalog.idToLabel || {})) {
    const idNum = Number(idStr);
    const clean = String(label || '').trim();
    if (Number.isInteger(idNum) && idNum > 0 && clean) {
      if (dynamicIdToLabel.get(idNum) !== clean) {
        dynamicIdToLabel.set(idNum, clean);
        metaChanged = true;
      }
      const slug = dynamicIdToSlug.get(idNum);
      if (slug && dynamicSlugToLabel.get(slug) !== clean) {
        dynamicSlugToLabel.set(slug, clean);
      }
    }
  }

  for (const [enumName, rawSlug] of Object.entries(catalog.enumToSlug || {})) {
    const slug = normalizeModelSlug(rawSlug);
    if (enumName && slug) {
      if (dynamicEnumToSlug.get(enumName) !== slug) {
        dynamicEnumToSlug.set(enumName, slug);
        metaChanged = true;
      }
      if (!dynamicSlugSet.has(slug)) {
        dynamicSlugSet.add(slug);
        metaChanged = true;
      }
    }
  }

  for (const [rawSlug, maxTok] of Object.entries(catalog.slugToMaxTokens || {})) {
    const slug = normalizeModelSlug(rawSlug);
    const n = Number(maxTok);
    if (slug && Number.isFinite(n) && n > 0 && dynamicSlugMaxTokens.get(slug) !== n) {
      dynamicSlugMaxTokens.set(slug, n);
      metaChanged = true;
    }
  }

  const orderByKey = new Map();
  const groupedBySlug = new Map();
  const sigParts = [];

  for (const [slug, name] of Object.entries(catalog.groupedBySlug || {})) {
    const k = canonicalizeBaseSlug(slug);
    groupedBySlug.set(k, name);
    groupedBySlug.set(slug.toLowerCase(), name);
  }

  for (const grp of catalog.orderedGroups || []) {
    const k = canonicalizeBaseSlug(grp.key);
    const entry = {
      order: grp.order,
      displayName: grp.displayName,
      isOrchestrator: Boolean(grp.isOrchestrator),
    };
    if (!orderByKey.has(k)) orderByKey.set(k, entry);
    if (!orderByKey.has(grp.key)) orderByKey.set(grp.key, entry);
    const dashed = k.replace(/^claude-([a-z]+)-(\d+)\.(\d+)/, 'claude-$1-$2-$3');
    if (dashed !== k && !orderByKey.has(dashed)) orderByKey.set(dashed, entry);
    sigParts.push(`${grp.order}:${k}:${grp.displayName}`);
  }

  const sig = sigParts.join('|');
  const changed = metaChanged || sig !== officialCatalogState.sig;
  officialCatalogState = {
    sig,
    version: changed ? officialCatalogState.version + 1 : officialCatalogState.version,
    orderByKey,
    groupedBySlug,
  };
  return changed;
}
