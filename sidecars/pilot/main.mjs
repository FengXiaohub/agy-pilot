/**
 * AGY Pilot sidecar backend.
 *
 * Read-only telemetry aggregator + safe one-click session actions via
 * official Antigravity ConversationService / agentapi. Zero CDP injection.
 */

import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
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
  const fallbackBin = join(homedir(), '.gemini', 'antigravity', 'bin', 'agentapi');
  const file = exe || (existsSync(fallbackBin) ? fallbackBin : 'agentapi');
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

function resolveConvMeta(convId) {
  const appData = convId && ID_RE.test(convId) ? resolveConversationAppData(convId) : null;
  const meta = appData ? getConversationProjectAndTitle(appData, convId) : { title: '', projectId: '' };
  return {
    appData,
    title: meta.title,
    projectId: meta.projectId || app.config.projectId || '',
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
refreshLiveRatesIfNeeded();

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
    const usagePeriod = ['24h', '7d', '30d', '90d'].includes(data.usagePeriod)
      ? data.usagePeriod
      : '24h';
    const rawScope = typeof data.usageScope === 'string' ? data.usageScope.trim() : '';
    const usageFamily = typeof data.usageFamily === 'string' ? data.usageFamily.trim() : '';
    const parsedFx = Number(data.cnyPerUsd);
    const cnyPerUsd =
      Number.isFinite(parsedFx) && parsedFx >= 0.1 && parsedFx <= 100
        ? Math.round(parsedFx * 10000) / 10000
        : DEFAULT_CNY_PER_USD;
    const timeZone = typeof data.tz === 'string' ? data.tz : undefined;
    const forceQuota = data.forceQuota === '1';

    refreshLiveRatesIfNeeded();
    const [contextSnap, quotas, modelCatalog] = await Promise.all([
      getContextSnapshotCached(conv, workspaceUris),
      getQuotas({ force: forceQuota }),
      getOfficialModelCatalog({ force: forceQuota }),
      refreshAntigravityProjects(),
    ]);
    applyOfficialModelCatalog(modelCatalog);

    const convMeta = resolveConvMeta(conv);
    const convProjScope =
      convMeta.projectId && convMeta.projectId !== 'outside-of-project'
        ? `project:${convMeta.projectId}`
        : '';
    const currentProjectScope = convProjScope || findProjectScopeForWorkspaces(workspaceUris) || '';
    const defaultScope = currentProjectScope || 'all';
    const usageScope = !rawScope || rawScope === 'auto' ? defaultScope : rawScope;

    const scopedUsage = queryUsage({
      period: usagePeriod,
      scope: usageScope,
      family: usageFamily,
      currentConversationId: conv,
      timeZone,
    });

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

// 1-Click Action: Enable Subagent Context-Saver Mode in active chat
app.api(
  '/api/action/send-guard',
  async (data) => {
    const convId = String(data.conversationId || app.config.conversationId || '').trim();
    if (!convId || !ID_RE.test(convId)) {
      return { ok: false, error: 'Missing or invalid conversationId' };
    }
    const lang = data.lang === 'en' ? 'en' : 'zh';
    const { projectId } = resolveConvMeta(convId);
    const msg =
      lang === 'en'
        ? '[AGY Pilot Context Guard] For the rest of this conversation, please delegate multi-file codebase reads, large log scans, or broad searches to the `research` subagent and return only concise summaries to keep the main context window lean.'
        : '[AGY Pilot 省流守护] 在本会话接下来的执行中，如需批量翻阅源码、长日志或做大范围检索，请优先派 `research` 子智能体在独立上下文中查阅，主对话仅保留精简结论，避免撑爆当前窗口。';

    await execAgentApiAsync(['send-message', convId, msg], { projectId });
    return { ok: true };
  },
  'POST'
);

// 1-Click Action: 0-Token Clean New Chat (no prompt sent, zero context reused)
app.api(
  '/api/action/new-blank',
  async (data) => {
    const convId = String(data.conversationId || app.config.conversationId || '').trim();
    const { projectId } = resolveConvMeta(convId);
    const newConversationId = await createConversationViaService({
      projectId,
      blank: true,
    });
    return { ok: true, newConversationId };
  },
  'POST'
);

// 1-Click Action: Start Model-Right-Sized New Chat in same project
app.api(
  '/api/action/new-chat',
  async (data) => {
    const convId = String(data.conversationId || app.config.conversationId || '').trim();
    const modelTier = ['flash', 'pro', 'flash_lite'].includes(data.modelTier)
      ? data.modelTier
      : 'flash';
    const lang = data.lang === 'en' ? 'en' : 'zh';
    const { projectId } = resolveConvMeta(convId);
    const title =
      typeof data.title === 'string' && data.title.trim()
        ? data.title.trim()
        : undefined;
    const defaultPrompt =
      lang === 'en'
        ? modelTier === 'pro'
          ? 'Ready for a deep-focus task. Wait for my next instruction or ask what we are building.'
          : 'Ready for a fast, lightweight task. Wait for my first question.'
        : modelTier === 'pro'
          ? '已开启深度攻坚窗口（主力档位），请简短响应并等待我的具体任务指令。'
          : '已开启日常省流窗口（Flash 档位），请简短响应并等待我的问题。';
    const promptText =
      typeof data.prompt === 'string' && data.prompt.trim()
        ? data.prompt.trim()
        : defaultPrompt;

    const newConversationId = await createConversationViaService({
      projectId,
      modelTier,
      title,
      promptText,
    });
    return { ok: true, newConversationId };
  },
  'POST'
);

// 1-Click Action: Session Handoff (AI summary or 0-Token Fast Cold Handoff) + New Chat
app.api(
  '/api/action/handoff',
  async (data) => {
    const convId = String(data.conversationId || app.config.conversationId || '').trim();
    if (!convId || !ID_RE.test(convId)) {
      return { ok: false, error: 'Missing or invalid conversationId' };
    }
    const mode = data.mode === 'fast' ? 'fast' : 'ai';
    const lang = data.lang === 'en' ? 'en' : 'zh';
    const { appData, title, projectId } = resolveConvMeta(convId);
    if (!appData) {
      return { ok: false, error: 'Conversation data directory not found' };
    }

    const brainConvDir = join(appData, 'brain', convId);
    mkdirSync(brainConvDir, { recursive: true });

    if (mode === 'fast') {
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
      return { ok: true, status: 'done', newConversationId, handoffPath };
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

    const jobId = randomUUID();
    handoffJobs.set(jobId, {
      convId,
      projectId,
      origTitle: title || convId.slice(0, 8),
      handoffPath,
      lang,
      startedAt: now,
      creating: false,
      done: false,
      newConversationId: '',
    });

    const aiPrompt =
      lang === 'en'
        ? `[AGY Pilot Handoff] Please immediately use \`write_file\` (with \`Overwrite: true\`) to write a concise handoff summary of this conversation to \`${handoffPath}\` (covering: 1. Goal, 2. Completed Work, 3. Modified Files, 4. Pending Risks, 5. Exact Next Step), then reply in one short line that handoff is ready. Do not edit any workspace files.`
        : `[AGY Pilot 一键交接] 请立刻用 \`write_file\`（\`Overwrite: true\`）把本会话的精简交接摘要写入 \`${handoffPath}\`（包含：1. 当前目标、2. 已完成工作、3. 涉及改动文件、4. 遗留风险、5. 明确下一步），写完后用一句话回复即可，不要修改其他工作区文件。`;

    await execAgentApiAsync(['send-message', convId, aiPrompt], { projectId });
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
        newConversationId: job.newConversationId,
        handoffPath: job.handoffPath,
      };
    }
    if (Date.now() - job.startedAt > 95_000) {
      return { ok: false, status: 'timeout' };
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

    return { ok: true, status: 'pending' };
  },
  'GET'
);

app.run();
