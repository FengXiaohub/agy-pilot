/**
 * AGY Pilot sidecar backend.
 *
 * Read-only telemetry aggregator + safe one-click session actions via
 * official Antigravity ConversationService / agentapi. Zero CDP injection.
 */

import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { buildAdvisor, DEFAULT_CNY_PER_USD } from './advisor.mjs';
import {
  ID_RE,
  analyzeConversation,
  extractColdHandoff,
  getConversationProjectAndTitle,
  listRecentConversations,
  resolveConversationAppData,
  statOf,
} from './context_engine.mjs';
import { discoverLiveDaemons, getOfficialModelCatalog, getQuotas } from './quota_client.mjs';
import {
  applyOfficialModelCatalog,
  findProjectScopeForWorkspaces,
  queryUsage,
  refreshAntigravityProjects,
  refreshLiveRatesIfNeeded,
} from './usage_engine.mjs';

const execFileAsync = promisify(execFile);

const sdkFallbackUrl = pathToFileURL(
  join(homedir(), '.gemini', 'antigravity', 'lib', 'node_modules', 'sidecar_sdk', 'index.mjs')
).href;

const { SidecarApp, Response } = await import('sidecar_sdk').catch(() =>
  import(sdkFallbackUrl)
);

const __dirname = dirname(fileURLToPath(import.meta.url));
const NO_STORE = { 'Cache-Control': 'no-store' };
const CONTEXT_IDLE_CACHE_MS = 4000;
const contextIdleCache = new Map();
const handoffJobs = new Map();

// ---------------------------------------------------------------------------
// Persistent UI Preferences (survives SafeContentFrame opaque-origin iframes)
// ---------------------------------------------------------------------------

const PREFS_PATH = join(homedir(), '.gemini', 'antigravity', 'plugin_data', 'agy-pilot', 'prefs.json');
let cachedPrefs = null;

function sanitizePrefsPatch(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  if (raw.lang === 'zh' || raw.lang === 'en') out.lang = raw.lang;
  if (raw.currency === 'cny' || raw.currency === 'usd') out.currency = raw.currency;
  if (raw.fxRate !== undefined) {
    const fx = Number(raw.fxRate);
    if (Number.isFinite(fx) && fx >= 0.1 && fx <= 100) {
      out.fxRate = Math.round(fx * 10000) / 10000;
    }
  }
  if (raw.ctxView === 'bar' || raw.ctxView === 'grid') out.ctxView = raw.ctxView;
  if (typeof raw.usageScope === 'string' && raw.usageScope.trim() && raw.usageScope.length <= 160) {
    out.usageScope = raw.usageScope.trim();
  }
  if (['24h', '7d', '30d', '90d'].includes(raw.usagePeriod)) out.usagePeriod = raw.usagePeriod;
  if (raw.usageMetric === 'tokens' || raw.usageMetric === 'cost') out.usageMetric = raw.usageMetric;
  if (['model', 'project', 'session', 'time'].includes(raw.bdTab)) out.bdTab = raw.bdTab;
  return out;
}

function loadPrefs() {
  if (cachedPrefs) return { ...cachedPrefs };
  try {
    if (existsSync(PREFS_PATH)) {
      const parsed = JSON.parse(readFileSync(PREFS_PATH, 'utf-8'));
      cachedPrefs = sanitizePrefsPatch(parsed);
      return { ...cachedPrefs };
    }
  } catch {
    // ignore corrupt prefs file
  }
  cachedPrefs = {};
  return {};
}

function savePrefs(patch) {
  const clean = sanitizePrefsPatch(patch);
  const next = { ...loadPrefs(), ...clean };
  cachedPrefs = next;
  try {
    mkdirSync(dirname(PREFS_PATH), { recursive: true });
    const tmp = `${PREFS_PATH}.tmp-${process.pid}`;
    writeFileSync(tmp, JSON.stringify(next, null, 2), 'utf-8');
    renameSync(tmp, PREFS_PATH);
  } catch {
    // non-fatal if plugin_data is read-only
  }
  return { ...next };
}

const convServiceMetaCache = new Map(); // convId -> { atMs, title, projectId }

async function fetchConvMetaViaService(convId) {
  if (!convId || !ID_RE.test(convId)) return null;
  const hit = convServiceMetaCache.get(convId);
  if (hit && Date.now() - hit.atMs < 15_000) return hit;

  const daemons = discoverLiveDaemons();
  for (const d of daemons) {
    try {
      const res = await fetch(`http://${d.addr}/product.v1.ConversationService/GetConversation`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Connect-Protocol-Version': '1',
          'x-antigravity-csrf-token': d.csrf,
          'x-codeium-csrf-token': d.csrf,
        },
        body: JSON.stringify({ conversationId: convId }),
        signal: AbortSignal.timeout(2000),
      });
      if (!res.ok) continue;
      const json = await res.json();
      const conv = json?.conversation || json;
      const projectId = String(conv?.metadata?.projectId || conv?.metadata?.project_id || '').trim();
      const title = String(conv?.annotations?.title || conv?.state?.summary || '').trim();
      const entry = { atMs: Date.now(), projectId, title };
      if (convServiceMetaCache.size > 100) convServiceMetaCache.clear();
      convServiceMetaCache.set(convId, entry);
      return entry;
    } catch {
      // try next daemon
    }
  }
  return null;
}

function parseWorkspaceUris(raw) {
  if (!raw || typeof raw !== 'string') return [];
  const trimmed = raw.trim();
  if (!trimmed) return [];
  if (trimmed.startsWith('[')) {
    try {
      const arr = JSON.parse(trimmed);
      return Array.isArray(arr) ? arr.filter((u) => typeof u === 'string' && u) : [];
    } catch {
      return [];
    }
  }
  return trimmed
    .split('|')
    .map((s) => s.trim())
    .filter(Boolean);
}

async function execAgentApiAsync(args, { projectId } = {}) {
  const env = { ...process.env };
  if (projectId) env.ANTIGRAVITY_PROJECT_ID = projectId;

  const exe = process.env.ANTIGRAVITY_AGENTAPI_EXE;
  const binName = process.platform === 'win32' ? 'agentapi.exe' : 'agentapi';
  const fallbackBin = join(homedir(), '.gemini', 'antigravity', 'bin', binName);
  const file = exe || (existsSync(fallbackBin) ? fallbackBin : binName);
  const execArgs = exe ? ['agentapi', ...args] : args;

  const { stdout } = await execFileAsync(file, execArgs, {
    encoding: 'utf-8',
    env,
    timeout: 15000,
  });
  const trimmed = String(stdout || '').trim();
  return trimmed ? JSON.parse(trimmed) : {};
}

async function createConversationViaService({ projectId, modelTier, title, promptText, blank = false }) {
  const daemons = discoverLiveDaemons();
  const model = ['flash_lite', 'flash', 'pro'].includes(modelTier) ? modelTier : 'pro';

  for (const d of daemons) {
    try {
      const body = {};
      if (!blank) body.model = model;
      if (projectId && projectId !== 'outside-of-project') body.projectId = projectId;
      if (title) body.title = title;
      if (!blank && promptText) body.prompt = [{ text: promptText }];

      const res = await fetch(
        `http://${d.addr}/product.v1.ConversationService/CreateConversation`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Connect-Protocol-Version': '1',
            'x-antigravity-csrf-token': d.csrf,
            'x-codeium-csrf-token': d.csrf,
          },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(10000),
        }
      );
      if (res.ok) {
        const json = await res.json();
        const id = json?.conversation?.id || json?.id || '';
        if (id) return id;
      }
    } catch {
      // try next live daemon
    }
  }

  if (blank) {
    throw new Error('ConversationService unavailable for 0-token blank chat');
  }
  const args = ['new-conversation', '--model', model];
  if (title) args.push('--title', title);
  args.push(promptText || 'Hello');
  const res = await execAgentApiAsync(args, { projectId });
  const id = res?.conversation?.id || res?.conversationId || res?.id || '';
  if (!id) throw new Error('Failed to obtain new conversation ID');
  return id;
}

async function resolveConvMeta(convId) {
  const appData = convId && ID_RE.test(convId) ? resolveConversationAppData(convId) : null;
  const meta = appData ? getConversationProjectAndTitle(appData, convId) : { title: '', projectId: '' };
  let title = meta.title;
  let projectId = meta.projectId;
  if ((!projectId || !title) && convId && ID_RE.test(convId)) {
    const live = await fetchConvMetaViaService(convId);
    if (live) {
      if (!projectId && live.projectId) projectId = live.projectId;
      if (!title && live.title) title = live.title;
    }
  }
  return {
    appData,
    title,
    projectId: projectId || app.config.projectId || '',
  };
}

function buildColdHandoffMarkdown(info, lang) {
  const lines = [];
  if (lang === 'en') {
    lines.push(`# Session Handoff (${info.title})`);
    lines.push('');
    lines.push(`- Source Conversation ID: \`${info.convId}\``);
    lines.push(`- Generated At: ${new Date().toISOString()}`);
    lines.push('- Mode: Zero-Token Fast Cold Handoff');
    lines.push('');
    lines.push('## Initial Goal');
    lines.push(info.firstUserRequest || '(Not recorded)');
    lines.push('');
    if (info.recentUserRequests.length > 0) {
      lines.push('## Latest User Requests');
      info.recentUserRequests.forEach((req, idx) => {
        lines.push(`${idx + 1}. ${req.replace(/\n+/g, ' ')}`);
      });
      lines.push('');
    }
    if (info.modifiedFiles.length > 0) {
      lines.push('## Files Edited / Written');
      info.modifiedFiles.forEach((p) => lines.push(`- \`${p}\``));
      lines.push('');
    } else if (info.allTouchedFiles.length > 0) {
      lines.push('## Files Referenced');
      info.allTouchedFiles.forEach((p) => lines.push(`- \`${p}\``));
      lines.push('');
    }
    if (info.lastModelReply) {
      lines.push('## Latest Assistant Summary');
      lines.push(info.lastModelReply);
      lines.push('');
    }
    lines.push('## Next Step');
    lines.push('Review the context above, confirm current state briefly, and await the user’s next instruction.');
  } else {
    lines.push(`# 会话交接单（${info.title}）`);
    lines.push('');
    lines.push(`- 来源会话 ID：\`${info.convId}\``);
    lines.push(`- 生成时间：${new Date().toISOString()}`);
    lines.push('- 生成方式：0 Token 极速冷交接');
    lines.push('');
    lines.push('## 初始目标');
    lines.push(info.firstUserRequest || '（未记录）');
    lines.push('');
    if (info.recentUserRequests.length > 0) {
      lines.push('## 最近用户指令');
      info.recentUserRequests.forEach((req, idx) => {
        lines.push(`${idx + 1}. ${req.replace(/\n+/g, ' ')}`);
      });
      lines.push('');
    }
    if (info.modifiedFiles.length > 0) {
      lines.push('## 已修改 / 写入文件');
      info.modifiedFiles.forEach((p) => lines.push(`- \`${p}\``));
      lines.push('');
    } else if (info.allTouchedFiles.length > 0) {
      lines.push('## 涉及参考文件');
      info.allTouchedFiles.forEach((p) => lines.push(`- \`${p}\``));
      lines.push('');
    }
    if (info.lastModelReply) {
      lines.push('## 上一窗口最后进展');
      lines.push(info.lastModelReply);
      lines.push('');
    }
    lines.push('## 下一步');
    lines.push('请先核对以上背景与改动文件，简短确认已接手状态，并等待用户发出下一条指令。');
  }
  return lines.join('\n');
}

function buildHandoffOpenerPrompt(handoffPath, origTitle, lang) {
  if (lang === 'en') {
    return `Please read the handoff document from the previous conversation (${origTitle || 'previous session'}) at \`${handoffPath}\`, briefly confirm the current state and next step, and wait for my next instruction.`;
  }
  return `请先读取上一会话（${origTitle || '原会话'}）生成的交接文档 \`${handoffPath}\`，简短确认已接手的状态、改动文件和下一步计划，然后等待我的下一步指令。`;
}

// ---------------------------------------------------------------------------
// HTTP Server
// ---------------------------------------------------------------------------

const app = new SidecarApp();

app.page('/', () => new Response(readFileSync(join(__dirname, 'index.html'), 'utf-8'), {
  contentType: 'text/html; charset=utf-8',
  headers: NO_STORE,
}));

const STATIC_ROUTES = {
  '/styles.css': ['styles.css', 'text/css; charset=utf-8'],
  '/app.js': ['app.js', 'application/javascript; charset=utf-8'],
};

for (const [route, [fileName, contentType]] of Object.entries(STATIC_ROUTES)) {
  app.api(
    route,
    () => new Response(readFileSync(join(__dirname, fileName), 'utf-8'), { contentType, headers: NO_STORE }),
    'GET'
  );
}

async function getContextSnapshotCached(conv, workspaceUris) {
  if (!conv || !ID_RE.test(conv)) return { conversationId: conv || null, found: false };
  const appData = resolveConversationAppData(conv);
  if (!appData) return { conversationId: conv, found: false };

  const logsDir = join(appData, 'brain', conv, '.system_generated', 'logs');
  const fullStat = statOf(join(logsDir, 'transcript_full.jsonl'));
  const compactStat = statOf(join(logsDir, 'transcript.jsonl'));
  const tfp = `${fullStat.mtime}:${fullStat.size}:${compactStat.mtime}:${compactStat.size}`;
  const ckey = `${conv}|${workspaceUris.join(',')}`;
  const now = Date.now();
  const cached = contextIdleCache.get(ckey);

  if (cached && now - cached.atMs < CONTEXT_IDLE_CACHE_MS && cached.tfp === tfp) {
    return cached.snap;
  }

  const snap = await analyzeConversation(appData, conv, { workspaceUris });
  if (snap.found) {
    if (contextIdleCache.size > 40) contextIdleCache.clear();
    contextIdleCache.set(ckey, { atMs: now, tfp, snap });
  }
  return snap;
}

app.api(
  '/api/pilot',
  async (data) => {
    const requestedConv = typeof data.conversationId === 'string' ? data.conversationId.trim() : '';
    const hostConv = app.config.conversationId || '';
    const conv = requestedConv || hostConv || listRecentConversations(1)[0]?.id || '';
    const workspaceUris = parseWorkspaceUris(data.workspaces);
    let usagePeriod = ['24h', '7d', '30d', '90d'].includes(data.usagePeriod)
      ? data.usagePeriod
      : '24h';
    const autoPeriod = data.autoPeriod === '1';
    const rawScope = typeof data.usageScope === 'string' ? data.usageScope.trim() : '';
    const usageFamily = typeof data.usageFamily === 'string' ? data.usageFamily.trim() : '';
    const parsedFx = Number(data.cnyPerUsd);
    const cnyPerUsd =
      Number.isFinite(parsedFx) && parsedFx >= 0.1 && parsedFx <= 100
        ? Math.round(parsedFx * 10000) / 10000
        : DEFAULT_CNY_PER_USD;
    const timeZone = typeof data.tz === 'string' ? data.tz : undefined;
    const forceQuota = data.forceQuota === '1';

    const [contextSnap, quotas, modelCatalog, , convMeta] = await Promise.all([
      getContextSnapshotCached(conv, workspaceUris),
      getQuotas({ force: forceQuota }),
      getOfficialModelCatalog({ force: forceQuota }),
      refreshAntigravityProjects(),
      resolveConvMeta(conv),
    ]);
    applyOfficialModelCatalog(modelCatalog);

    const convProjScope =
      convMeta.projectId && convMeta.projectId !== 'outside-of-project'
        ? `project:${convMeta.projectId}`
        : '';
    const currentProjectScope = convProjScope || findProjectScopeForWorkspaces(workspaceUris) || '';
    const defaultScope = currentProjectScope || 'all';
    const usageScope = !rawScope || rawScope === 'auto' ? defaultScope : rawScope;

    let scopedUsage = queryUsage({
      period: usagePeriod,
      scope: usageScope,
      family: usageFamily,
      currentConversationId: conv,
      currentProjectScope,
      timeZone,
    });
    if (
      autoPeriod &&
      scopedUsage.totals.records === 0 &&
      scopedUsage.suggestedPeriod?.period
    ) {
      usagePeriod = scopedUsage.suggestedPeriod.period;
      scopedUsage = queryUsage({
        period: usagePeriod,
        scope: usageScope,
        family: usageFamily,
        currentConversationId: conv,
        currentProjectScope,
        timeZone,
      });
    }

    const advisor = buildAdvisor({ contextSnap, cnyPerUsd });

    const subSig = (contextSnap.details?.spawnedSubagents || [])
      .map((s) => `${s.conversationId || ''}:${s.stats?.steps || 0}`)
      .join(',');
    const etag = [
      conv,
      usageScope,
      defaultScope,
      usagePeriod,
      usageFamily,
      cnyPerUsd,
      contextSnap.found ? contextSnap.transcriptStats?.mtime : '0',
      contextSnap.found ? contextSnap.transcriptStats?.size : '0',
      contextSnap.usedTokens || 0,
      contextSnap.compaction?.count || 0,
      contextSnap.model?.id || '',
      subSig,
      scopedUsage.etag,
      quotas.fetchedAtMs,
      quotas.stale ? '1' : '0',
      quotas.gemini?.fiveHour?.remainingPercent ?? '-',
      quotas.gemini?.weekly?.remainingPercent ?? '-',
      quotas.claudeGpt?.weekly?.remainingPercent ?? '-',
    ].join('|');

    if (data.etag && data.etag === etag) {
      return { ok: true, conversationId: conv, unchanged: true, etag };
    }

    return {
      ok: true,
      etag,
      conversationId: conv,
      usageScope,
      defaultScope,
      currentProjectScope,
      usagePeriod,
      usageFamily,
      cnyPerUsd,
      contextSnap,
      scopedUsage,
      quotas,
      advisor,
    };
  },
  'GET'
);

// Persistent UI preferences API (fallback when SafeContentFrame blocks localStorage)
app.api('/api/prefs', () => ({ ok: true, prefs: loadPrefs() }), 'GET');
app.api('/api/prefs', (data) => ({ ok: true, prefs: savePrefs(data) }), 'POST');

// Optional manual action: Sync latest API reference rates from LiteLLM (opt-in only)
app.api(
  '/api/action/sync-rates',
  async () => {
    const updated = await refreshLiveRatesIfNeeded({ force: true });
    return { ok: true, updated: Boolean(updated) };
  },
  'POST'
);

// 1-Click Action: 0-Token Clean New Chat (no prompt sent, zero context reused)
app.api(
  '/api/action/new-blank',
  async (data) => {
    const convId = String(data.conversationId || app.config.conversationId || '').trim();
    const { projectId } = await resolveConvMeta(convId);
    const newConversationId = await createConversationViaService({
      projectId,
      blank: true,
    });
    return { ok: true, newConversationId };
  },
  'POST'
);

async function executeFastColdHandoff({ appData, convId, projectId, lang, fallback = null }) {
  const brainConvDir = join(appData, 'brain', convId);
  mkdirSync(brainConvDir, { recursive: true });
  const info = extractColdHandoff(appData, convId);
  const handoffPath = join(brainConvDir, 'handoff-fast.md');
  writeFileSync(handoffPath, buildColdHandoffMarkdown(info, lang), 'utf-8');
  const newTitle = lang === 'en' ? `Resume: ${info.title}` : `接续：${info.title}`;
  const newConversationId = await createConversationViaService({
    projectId: projectId || info.projectId,
    modelTier: 'pro',
    title: newTitle,
    promptText: buildHandoffOpenerPrompt(handoffPath, info.title, lang),
  });
  return {
    ok: true,
    status: 'done',
    mode: 'fast',
    ...(fallback ? { fallback } : {}),
    newConversationId,
    handoffPath,
  };
}

function isQuotaLockedForModel(quotas, modelId) {
  if (!quotas || !quotas.available) return false;
  const isThirdParty = /claude|gpt/i.test(String(modelId || ''));
  const pool = isThirdParty ? quotas.claudeGpt : quotas.gemini;
  if (!pool) return false;
  const locked5h = Boolean(pool.fiveHour?.disabled && (pool.fiveHour?.remainingPercent ?? 0) <= 0);
  const locked7d = Boolean(pool.weekly?.disabled && (pool.weekly?.remainingPercent ?? 0) <= 0);
  return locked5h || locked7d;
}

// 1-Click Action: Session Handoff (AI summary with automatic 0-Token Cold Handoff fallback)
app.api(
  '/api/action/handoff',
  async (data) => {
    const convId = String(data.conversationId || app.config.conversationId || '').trim();
    if (!convId || !ID_RE.test(convId)) {
      return { ok: false, error: 'Missing or invalid conversationId' };
    }
    const mode = data.mode === 'fast' ? 'fast' : 'ai';
    const lang = data.lang === 'en' ? 'en' : 'zh';
    const { appData, title, projectId } = await resolveConvMeta(convId);
    if (!appData) {
      return { ok: false, error: 'Conversation data directory not found' };
    }

    const brainConvDir = join(appData, 'brain', convId);
    mkdirSync(brainConvDir, { recursive: true });

    if (mode === 'fast') {
      return executeFastColdHandoff({ appData, convId, projectId, lang });
    }

    // Auto-fallback to 0-Token Fast Cold Handoff if active quota pool is locked at 0%
    try {
      const [quotas, snap] = await Promise.all([
        getQuotas({ force: false }),
        getContextSnapshotCached(convId, []),
      ]);
      if (isQuotaLockedForModel(quotas, snap?.model?.id)) {
        return executeFastColdHandoff({
          appData,
          convId,
          projectId,
          lang,
          fallback: 'quota_locked',
        });
      }
    } catch {
      // proceed with AI handoff attempt
    }

    // AI summary handoff mode
    const handoffPath = join(brainConvDir, 'handoff-ai.md');
    try {
      if (existsSync(handoffPath)) unlinkSync(handoffPath);
    } catch {
      // ignore unlink error
    }

    const now = Date.now();
    for (const [k, v] of handoffJobs) {
      if (now - v.startedAt > 5 * 60_000) handoffJobs.delete(k);
    }

    const aiPrompt =
      lang === 'en'
        ? `[AGY Pilot Handoff] Please immediately use \`write_file\` (with \`Overwrite: true\`) to write a concise handoff summary of this conversation to \`${handoffPath}\` (covering: 1. Goal, 2. Completed Work, 3. Modified Files, 4. Pending Risks, 5. Exact Next Step), then reply in one short line that handoff is ready. Do not edit any workspace files.`
        : `[AGY Pilot 一键交接] 请立刻用 \`write_file\`（\`Overwrite: true\`）把本会话的精简交接摘要写入 \`${handoffPath}\`（包含：1. 当前目标、2. 已完成工作、3. 涉及改动文件、4. 遗留风险、5. 明确下一步），写完后用一句话回复即可，不要修改其他工作区文件。`;

    try {
      await execAgentApiAsync(['send-message', convId, aiPrompt], { projectId });
    } catch {
      return executeFastColdHandoff({
        appData,
        convId,
        projectId,
        lang,
        fallback: 'send_error',
      });
    }

    const jobId = randomUUID();
    handoffJobs.set(jobId, {
      appData,
      convId,
      projectId,
      origTitle: title || convId.slice(0, 8),
      handoffPath,
      lang,
      startedAt: now,
      creating: false,
      done: false,
      fallback: null,
      newConversationId: '',
    });

    return { ok: true, status: 'pending', jobId, handoffPath };
  },
  'POST'
);

app.api(
  '/api/action/handoff-status',
  async (data) => {
    const jobId = String(data.jobId || '').trim();
    const job = handoffJobs.get(jobId);
    if (!job) return { ok: false, status: 'not_found' };
    if (job.done) {
      return {
        ok: true,
        status: 'done',
        ...(job.fallback ? { fallback: job.fallback } : {}),
        newConversationId: job.newConversationId,
        handoffPath: job.handoffPath,
      };
    }

    const st = statOf(job.handoffPath);
    if (st.isFile && st.size > 40 && Date.now() - st.mtime >= 1000) {
      if (job.creating) return { ok: true, status: 'pending' };
      job.creating = true;
      try {
        const newTitle =
          job.lang === 'en' ? `Resume: ${job.origTitle}` : `接续：${job.origTitle}`;
        const newId = await createConversationViaService({
          projectId: job.projectId,
          modelTier: 'pro',
          title: newTitle,
          promptText: buildHandoffOpenerPrompt(job.handoffPath, job.origTitle, job.lang),
        });
        job.done = true;
        job.newConversationId = newId;
        return {
          ok: true,
          status: 'done',
          newConversationId: newId,
          handoffPath: job.handoffPath,
        };
      } catch (err) {
        job.creating = false;
        return { ok: false, status: 'error', error: err.message };
      }
    }

    // Auto-fallback after 45s so handoff never gets stuck when agent is busy/stalled
    if (Date.now() - job.startedAt > 45_000) {
      if (job.creating) return { ok: true, status: 'pending' };
      job.creating = true;
      try {
        const fastRes = await executeFastColdHandoff({
          appData: job.appData,
          convId: job.convId,
          projectId: job.projectId,
          lang: job.lang,
          fallback: 'timeout',
        });
        job.done = true;
        job.fallback = 'timeout';
        job.newConversationId = fastRes.newConversationId;
        job.handoffPath = fastRes.handoffPath;
        return fastRes;
      } catch (err) {
        job.creating = false;
        return { ok: false, status: 'error', error: err.message };
      }
    }

    return { ok: true, status: 'pending' };
  },
  'GET'
);

app.run();
