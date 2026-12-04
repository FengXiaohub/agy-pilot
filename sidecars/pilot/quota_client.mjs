/**
 * Read-only Antigravity 5H & 7D quota reader.
 *
 * Queries the local Language Server `RetrieveUserQuotaSummary` RPC over 127.0.0.1
 * (using env `ANTIGRAVITY_LS_ADDRESS` / `ANTIGRAVITY_CSRF_TOKEN` or fallback
 * discovery via `~/.gemini/antigravity/daemon/hub_*.json`). Zero external network
 * calls and zero mutation.
 */

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const CACHE_TTL_MS = 60_000;
const MIN_FORCE_GAP_MS = 4_000;
const CATALOG_TTL_MS = 300_000;

let cachedQuota = null;
let cachedAtMs = 0;
let inFlight = null;

let cachedCatalog = null;
let catalogAtMs = 0;
let catalogInFlight = null;

function normalizeDaemonAddr(addr) {
  return String(addr || '').trim().replace(/^localhost:/i, '127.0.0.1:');
}

export function discoverLiveDaemons() {
  const results = [];
  const seen = new Set();
  const pushDaemon = (addr, csrf) => {
    const clean = String(addr || '').trim();
    const norm = normalizeDaemonAddr(clean);
    if (!clean || !csrf || seen.has(norm)) return;
    seen.add(norm);
    results.push({ addr: clean, csrf });
  };

  const envAddr = process.env.ANTIGRAVITY_LS_ADDRESS;
  const envCsrf = process.env.ANTIGRAVITY_CSRF_TOKEN;
  if (envAddr && envCsrf) {
    pushDaemon(envAddr, envCsrf);
  }

  const daemonDir = join(homedir(), '.gemini', 'antigravity', 'daemon');
  if (!existsSync(daemonDir)) return results;

  try {
    const entries = readdirSync(daemonDir)
      .filter((name) => name.startsWith('hub_') && name.endsWith('.json'))
      .map((name) => {
        const full = join(daemonDir, name);
        try {
          return { full, mtimeMs: statSync(full).mtimeMs };
        } catch {
          return null;
        }
      })
      .filter(Boolean)
      .sort((a, b) => b.mtimeMs - a.mtimeMs);

    for (const entry of entries) {
      try {
        const raw = JSON.parse(readFileSync(entry.full, 'utf-8'));
        const pid = Number(raw?.pid);
        const port = Number(raw?.httpPort);
        const csrf = typeof raw?.csrfToken === 'string' ? raw.csrfToken : '';
        if (!Number.isInteger(pid) || pid <= 0 || !port || !csrf) continue;
        try {
          process.kill(pid, 0);
        } catch {
          continue;
        }
        pushDaemon(`127.0.0.1:${port}`, csrf);
      } catch {
        // ignore unreadable hub file
      }
    }
  } catch {
    // ignore daemon dir errors
  }

  return results;
}

function classifyLevel(remainingPercent, disabled) {
  if (disabled || remainingPercent < 15) return 'danger';
  if (remainingPercent < 30) return 'warn';
  return 'ok';
}

function normalizeBucket(bucket, siblingWeeklyFraction = null) {
  if (!bucket) return null;
  const disabled = Boolean(bucket.disabled);
  const rawFrac = typeof bucket.remainingFraction === 'number' ? bucket.remainingFraction : null;
  let remainingPercent = rawFrac !== null ? Math.max(0, Math.min(100, Math.round(rawFrac * 100))) : 0;
  // Antigravity sets 5h remainingFraction=1 with disabled=true once the weekly pool hits 0
  if (disabled && siblingWeeklyFraction !== null && siblingWeeklyFraction <= 0) {
    remainingPercent = 0;
  }
  return {
    id: String(bucket.bucketId || bucket.id || ''),
    window: String(bucket.window || ''),
    remainingPercent,
    disabled,
    resetTime: typeof bucket.resetTime === 'string' && bucket.resetTime ? bucket.resetTime : null,
    level: classifyLevel(remainingPercent, disabled && siblingWeeklyFraction !== null && siblingWeeklyFraction <= 0),
  };
}

function normalizeQuotaGroup(group) {
  if (!group) return null;
  const buckets = Array.isArray(group.buckets) ? group.buckets : [];
  const fiveHourRaw = buckets.find(
    (b) => b.window === '5h' || /5h/i.test(String(b.bucketId || b.id || ''))
  );
  const weeklyRaw = buckets.find(
    (b) => b.window === 'weekly' || /weekly/i.test(String(b.bucketId || b.id || ''))
  );
  const weeklyFrac = typeof weeklyRaw?.remainingFraction === 'number' ? weeklyRaw.remainingFraction : null;
  return {
    displayName: String(group.displayName || group.name || ''),
    fiveHour: normalizeBucket(fiveHourRaw, weeklyFrac),
    weekly: normalizeBucket(weeklyRaw, null),
  };
}

function parseQuotaResponse(payload, nowMs) {
  const groups =
    payload?.response?.groups ||
    payload?.command?.data?.groups ||
    payload?.groups ||
    [];
  if (!Array.isArray(groups) || groups.length === 0) return null;

  const geminiGroup =
    groups.find(
      (g) =>
        /gemini/i.test(String(g.displayName || g.name || '')) ||
        (g.buckets || []).some((b) => /^gemini/i.test(String(b.bucketId || b.id || '')))
    ) || groups[0];

  const claudeGptGroup =
    groups.find(
      (g) =>
        /claude|gpt/i.test(String(g.displayName || g.name || '')) ||
        (g.buckets || []).some((b) => /^3p/i.test(String(b.bucketId || b.id || '')))
    ) || (groups.length > 1 ? groups[1] : null);

  return {
    available: true,
    stale: false,
    fetchedAtMs: nowMs,
    gemini: normalizeQuotaGroup(geminiGroup),
    claudeGpt: normalizeQuotaGroup(claudeGptGroup),
  };
}

export async function getQuotas({ force = false } = {}) {
  const nowMs = Date.now();
  if (cachedQuota && !force && nowMs - cachedAtMs < CACHE_TTL_MS) {
    return cachedQuota;
  }
  if (cachedQuota && force && nowMs - cachedAtMs < MIN_FORCE_GAP_MS) {
    return cachedQuota;
  }
  if (inFlight) return inFlight;

  inFlight = (async () => {
    const daemons = discoverLiveDaemons();
    for (const d of daemons) {
      try {
        const res = await fetch(
          `http://${d.addr}/exa.language_server_pb.LanguageServerService/RetrieveUserQuotaSummary`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Connect-Protocol-Version': '1',
              'x-codeium-csrf-token': d.csrf,
              'x-antigravity-csrf-token': d.csrf,
            },
            body: '{}',
            signal: AbortSignal.timeout(3000),
          }
        );
        if (!res.ok) continue;
        const json = await res.json();
        const parsed = parseQuotaResponse(json, Date.now());
        if (parsed) {
          cachedQuota = parsed;
          cachedAtMs = parsed.fetchedAtMs;
          return parsed;
        }
      } catch {
        // try next live daemon
      }
    }

    if (cachedQuota) {
      return { ...cachedQuota, stale: true };
    }
    return {
      available: false,
      stale: false,
      fetchedAtMs: Date.now(),
      gemini: null,
      claudeGpt: null,
    };
  })().finally(() => {
    inFlight = null;
  });

  return inFlight;
}

function stripEffortSuffix(label) {
  return String(label || '')
    .replace(/\s*\((?:Extra[- ]?Low|Low|Medium|High|XHigh|Tiered|Thinking)\)\s*$/i, '')
    .trim();
}

function normalizeBaseKey(label) {
  return stripEffortSuffix(label)
    .toLowerCase()
    .replace(/[^a-z0-9.]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function parseModelCatalog(payload) {
  if (!payload || typeof payload !== 'object') return null;

  const sortLabels = [];
  const sorts = Array.isArray(payload.clientModelSorts) ? payload.clientModelSorts : [];
  for (const sortObj of sorts) {
    for (const grp of sortObj?.groups || []) {
      for (const lbl of grp?.modelLabels || []) {
        if (typeof lbl === 'string' && lbl.trim()) sortLabels.push(lbl.trim());
      }
    }
    if (sortLabels.length > 0) break;
  }

  const configs = Array.isArray(payload.clientModelConfigs) ? payload.clientModelConfigs : [];
  if (sortLabels.length === 0) {
    for (const c of configs) {
      if (typeof c?.label === 'string' && c.label.trim()) sortLabels.push(c.label.trim());
    }
  }

  const orderedGroups = [];
  const seenGroupKeys = new Set();
  for (const lbl of sortLabels) {
    const displayName = stripEffortSuffix(lbl);
    const key = normalizeBaseKey(displayName);
    if (!key || seenGroupKeys.has(key)) continue;
    seenGroupKeys.add(key);
    orderedGroups.push({
      key,
      displayName,
      order: orderedGroups.length,
      isOrchestrator: /^orchestrator\b/i.test(displayName),
    });
  }

  // Map MODEL_PLACEHOLDER_M<num> (numeric id = 1000 + <num>), placeholder enums,
  // explicit modelIds, optional context limits, and groupedModels slugs -> official displayName
  const idToLabel = {};
  const idToSlug = {};
  const enumToSlug = {};
  const slugToMaxTokens = {};
  for (const c of configs) {
    const label = typeof c?.label === 'string' ? c.label.trim() : '';
    const rawModel = String(c?.modelOrAlias?.model || '').trim();
    const explicitSlug =
      typeof c?.modelId === 'string' && c.modelId.trim()
        ? c.modelId.trim().toLowerCase()
        : '';
    const derivedSlug = label
      ? label
          .toLowerCase()
          .replace(/\s*\(([^)]*)\)\s*$/, '-$1')
          .replace(/[^a-z0-9.-]+/g, '-')
          .replace(/-+/g, '-')
          .replace(/^-+|-+$/g, '')
      : '';
    const slug = explicitSlug || derivedSlug;
    if (rawModel && slug) {
      enumToSlug[rawModel] = slug;
    }
    const maxTok = Number(c?.maxTokens || c?.contextWindow || c?.maxInputTokens || 0);
    if (slug && Number.isFinite(maxTok) && maxTok > 0) {
      slugToMaxTokens[slug] = maxTok;
    }
    const m = rawModel.match(/^MODEL_PLACEHOLDER_M(\d+)$/i);
    if (m && (label || slug)) {
      const numericId = 1000 + Number(m[1]);
      if (label) idToLabel[numericId] = label;
      if (slug) idToSlug[numericId] = slug;
    }
  }

  const groupedBySlug = {};
  if (payload.groupedModels && typeof payload.groupedModels === 'object' && !Array.isArray(payload.groupedModels)) {
    for (const [slug, info] of Object.entries(payload.groupedModels)) {
      if (info && typeof info.displayName === 'string' && info.displayName.trim()) {
        groupedBySlug[String(slug).toLowerCase()] = info.displayName.trim();
      }
    }
  }

  return {
    available: orderedGroups.length > 0 || Object.keys(idToSlug).length > 0,
    fetchedAtMs: Date.now(),
    orderedGroups,
    idToLabel,
    idToSlug,
    enumToSlug,
    slugToMaxTokens,
    groupedBySlug,
  };
}

export async function getOfficialModelCatalog({ force = false } = {}) {
  const nowMs = Date.now();
  if (cachedCatalog && !force && nowMs - catalogAtMs < CATALOG_TTL_MS) {
    return cachedCatalog;
  }
  if (catalogInFlight) return catalogInFlight;

  catalogInFlight = (async () => {
    const daemons = discoverLiveDaemons();
    for (const d of daemons) {
      try {
        const res = await fetch(
          `http://${d.addr}/exa.language_server_pb.LanguageServerService/GetCascadeModelConfigData`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Connect-Protocol-Version': '1',
              'x-codeium-csrf-token': d.csrf,
              'x-antigravity-csrf-token': d.csrf,
            },
            body: '{}',
            signal: AbortSignal.timeout(3000),
          }
        );
        if (!res.ok) continue;
        const json = await res.json();
        const parsed = parseModelCatalog(json);
        if (parsed && parsed.available) {
          cachedCatalog = parsed;
          catalogAtMs = parsed.fetchedAtMs;
          return parsed;
        }
      } catch {
        // try next daemon
      }
    }
    return cachedCatalog || {
      available: false,
      fetchedAtMs: Date.now(),
      orderedGroups: [],
      idToLabel: {},
      idToSlug: {},
      enumToSlug: {},
      slugToMaxTokens: {},
      groupedBySlug: {},
    };
  })().finally(() => {
    catalogInFlight = null;
  });

  return catalogInFlight;
}
