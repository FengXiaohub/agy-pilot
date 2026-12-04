/**
 * AGY Pilot v1.4.0 frontend.
 * Flat Operate-mode UI compatible with Antigravity 2.38+ SafeContentFrame:
 * safe storage + sidecar backend preference persistence, minimalist 5h/7d weekday quotas,
 * live aux-pane tab title watermark, deterministic context headroom, 3 side-by-side core actions,
 * Retina shareable savings card, editable USD/CNY FX rate, single-row toolbar, and incremental polling.
 */
(() => {
  const POLL_MS = 2000;
  const REMOTE_POLL_MS = 5000;
  const HIDDEN_POLL_MS = 10000;
  const REMOTE_HIDDEN_POLL_MS = 30000;
  const DEFAULT_FX = 6.65;
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const $ = (id) => document.getElementById(id);

  // Extract bootstrap search/config safely for SafeContentFrame (blob: / opaque origin)
  const rawSearch =
    (typeof window.__ANTIGRAVITY_SIDECAR_SEARCH__ === 'string' &&
      window.__ANTIGRAVITY_SIDECAR_SEARCH__) ||
    location.search ||
    '';
  const bootParams = new URLSearchParams(rawSearch.startsWith('?') || !rawSearch ? rawSearch : `?${rawSearch}`);
  const isRemoteHost = () => window.__ANTIGRAVITY_SIDECAR_CONFIG__?.remoteHost === true;
  const resolveConvId = () =>
    window.sidecar?.conversationId ||
    window.__ANTIGRAVITY_SIDECAR_CONFIG__?.conversationId ||
    bootParams.get('conversationId') ||
    '';

  function lsGet(key) {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  function lsSet(key, val) {
    try {
      if (val == null) window.localStorage.removeItem(key);
      else window.localStorage.setItem(key, String(val));
    } catch {
      // SafeContentFrame opaque iframe blocks localStorage; backend /api/prefs persists instead.
    }
  }

  let pendingPrefPatch = {};
  let prefFlushTimer = null;
  function savePref(prefKey, value, lsKey) {
    if (lsKey) lsSet(lsKey, value);
    pendingPrefPatch[prefKey] = value;
    clearTimeout(prefFlushTimer);
    prefFlushTimer = setTimeout(() => {
      const patch = pendingPrefPatch;
      pendingPrefPatch = {};
      const f = window.sidecar?.fetch ? window.sidecar.fetch.bind(window.sidecar) : fetch;
      f('/api/prefs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      }).catch(() => {});
    }, 120);
  }

  const FALLBACK_COLORS = [
    'var(--f-neon)',
    'var(--f-carbon)',
    'var(--f-argon)',
    'var(--f-hydrogen)',
    'var(--f-flash)',
    'var(--f-claude)',
    'var(--f-claude-2)',
    'var(--f-gpt)',
  ];

  const I18N = {
    zh: {
      quotaUnavailable: '暂未获取到 Antigravity 本地配额',
      quotaStale: '配额为缓存数据，可点右上角刷新',
      geminiPool: 'Gemini',
      claudePool: 'Claude & GPT',
      win5hTip: '5 小时窗口',
      win7dTip: '7 天周窗口',
      lockedShort: '周限已满',
      headroomOk: (free) => `剩余 ${free}`,
      headroomWarn: (free) => `偏重 · 剩余 ${free}`,
      headroomDanger: (free) => `即将触顶 · 仅剩 ${free}`,
      cacheMeta: (pct) => `本轮缓存 ${pct}%`,
      deltaMeta: (s) => `较上轮 ${s}`,
      compactedMeta: (n) => `已压缩 ${n} 次`,
      handoffPrimary: '写交接切新窗',
      handoffWorking: (sec) => `提炼中 ${sec}s…`,
      handoffFastWorking: '冷交接中…',
      blankPrimary: '0 Token 开新窗',
      blankWorking: '创建中…',
      compactPrimary: '复制 /compact',
      whyLabelRec: '推荐',
      whyHandoff: '上下文接近上限或已多次压缩时，总结核心背景无缝切新窗（按住 Alt 点击可 0 Token 秒切，配额满或超时自动降级冷交接）。',
      whyBlank: '准备切换无关新话题时，0 额度消耗直接开干净新窗，完全不背旧上下文包袱。',
      whyCompact: '同任务还想留在当前窗口继续聊时，复制后在输入框粘贴回车，压掉旧输出释放空间。',
      toastCompactOk: '已复制 /compact — 点左侧输入框 ⌘V 回车即可压缩。',
      toastCompactFail: '请在左侧输入框手动输入 /compact 并回车。',
      toastHandoffDone: '交接完成，已自动打开并跳转到新会话。',
      toastHandoffFastDone: '已完成 0 Token 极速冷交接，已跳转到新会话。',
      toastHandoffFallback: '当前会话忙碌或配额受限，已自动降级为 0 Token 极速冷交接并打开新会话。',
      toastBlankDone: '已创建空白新会话（0 Token，不复用旧上下文）。',
      toastSyncRatesOk: '已同步最新公开 API 参考单价。',
      toastSyncRatesFail: '暂未能连接单价源，继续使用内置离线参考费率。',
      catTools: '工具与文件输出',
      catDialogue: '对话与模型思考',
      catBaseline: '规则和技能',
      catCompacted: '历史压缩快照',
      catFree: '空闲可用空间',
      catTips: {
        tools: '助手读过的文件、命令输出与搜索结果，通常是上下文暴涨的主因。展开下方「技术明细」可定位最重的具体工具调用。',
        dialogue: '你的历次提问、助手回复以及模型内部推理过程（Thinking）累计占用的上下文。',
        baseline: '系统提示词、全局/项目规则、已启用 MCP 与已装技能目录的基础占用（空白新窗天生占 3%–6%，未发消息不扣额度）。展开「技术明细」可定位最重项。',
        compacted: '执行 /compact 或系统自动压缩后留存的历史摘要（Checkpoint）。若多次压缩后仍偏大，建议直接「写交接切新窗」。',
      },
      techSummary: '展开技术明细',
      techTools: '占用最高的工具调用',
      techMcp: '已启用 MCP 服务',
      techMcpTools: (n) => `${n} 工具`,
      techRules: '已加载规则',
      techSkills: '技能占用',
      techSkillsCatalog: (n) => `已装技能目录常驻索引（共 ${n} 个）`,
      techGrowth: '上下文增长曲线',
      openFile: '打开',
      noTechItems: '暂无明细',
      emptyChat: '当前会话暂无已落盘记录，发送消息后自动更新。',
      blankBaselineMeta: '空白新窗 · 仅含系统与规则基础占用（0 额度消耗）',
      helpTitle: '使用说明',
      helpItems: [
        { k: '顶部 5h / 7d 双条配额', v: '上行为 5 小时短窗、下行为 7 天周窗，右侧显示下次刷新星期与时间。' },
        { k: '新窗为何自带 3%–6% 占用', v: '这是系统指令、全局规则、已启用 MCP 与已装技能目录的基础估算，未发消息不消耗额度。' },
        {
          k: '三个按钮怎么选',
          lines: [
            '继续当前任务点「写交接切新窗」（按住 Alt 点击可 0 Token 秒切）',
            '换新话题点「0 Token 开新窗」',
            '原地瘦身点「复制 /compact」后在输入框粘贴回车',
          ],
        },
        { k: '消费、汇率与战报卡', v: '默认 100% 纯本地离线单价折算，点汇率可微调或手动同步单价；点「战报卡」可生成高清省钱分享图。' },
      ],
      usageTitle: '模型消费与统计',
      fxSave: '确定',
      fxReset: '6.65',
      fxSync: '同步单价',
      fxSyncing: '同步中…',
      shareBtn: '战报卡',
      shareModalTitle: 'AI 算力与省钱战报',
      shareCopyImg: '复制图片',
      shareSaveImg: '保存 PNG',
      shareCopyText: '复制文案',
      shareCopiedImg: '已复制高清战报图，可直接粘贴到小红书/微信！',
      shareSavedFallback: '当前环境不支持图片剪贴板，已自动保存 PNG 图片。',
      shareSavedImg: '已保存高清 PNG 战报图。',
      shareCopiedText: '已复制战报文案！',
      shareHeroLabel: 'Prompt 缓存累计省下',
      shareOrigCost: (orig, spend) => `API 原价 ${orig} · 折算仅 ${spend}`,
      shareSavedPct: (p) => `狂省 ${p}`,
      shareStatTokens: '总处理 Token',
      shareStatCache: '缓存命中率',
      shareStatCalls: '调用 / 会话',
      shareTopModels: '主力模型分布',
      shareFooter: 'Google Antigravity 2.0 原生插件 · github.com/FengXiaohub/agy-pilot',
      scopeAll: '所有会话',
      scopeCurrent: '当前会话',
      scopeNoProject: '无项目',
      scopeGroupGeneral: '范围',
      scopeGroupProjects: '项目',
      scopeGroupSurfaces: '端侧',
      surfaceApp: '桌面端',
      surfaceCli: 'CLI',
      surfaceIde: 'IDE',
      metricCost: '消费',
      metricTokens: 'Token',
      totSpend: '折算消费',
      totSaved: '缓存省下',
      totTokens: '总处理 Token',
      totInput: '输入',
      totOutput: '输出',
      totCache: '缓存',
      totPerCall: (v) => `均 ${v}`,
      totSavedRate: (p) => `省 ${p}`,
      totMeta: (calls, sess) => `${calls} 次 · ${sess} 会话`,
      famAll: '全部',
      bdTitle: '明细排行',
      tabModel: '模型',
      tabProject: '项目',
      tabSession: '会话',
      tabDay: '按日',
      tabHour: '按时',
      colModel: '模型',
      colProject: '项目',
      colSession: '会话',
      colDay: '日期',
      colHour: '时段',
      colCost: '消费',
      colShare: '占比',
      colTokens: 'Token',
      kvPerCall: '均次',
      kvUncached: '新输入',
      kvCached: '缓存读',
      kvOutput: '输出',
      kvHit: '命中',
      kvCalls: '调用',
      sessCount: (n) => `${n} 会话`,
      callsCount: (n) => `${n} 次`,
      usageEmpty: '当前筛选范围内暂无消费记录，可切换范围或更长时间窗口。',
      usageEmptyPeriod: (curP) => `当前项目在近 ${curP} 内暂无调用记录`,
      usageJumpPeriod: (nextP, tok) => `查看近 ${nextP}（${tok} Token）`,
      loadErrorMsg: '未能连接到 AGY Pilot 后台服务，请重试或在插件页重新启用 AGY Pilot。',
      retryBtn: '重新连接',
      today: '今天',
      weekdays: ['周日', '周一', '周二', '周三', '周四', '周五', '周六'],
    },
    en: {
      quotaUnavailable: 'Antigravity quota summary unavailable',
      quotaStale: 'Showing cached quota — click refresh',
      geminiPool: 'Gemini',
      claudePool: 'Claude & GPT',
      win5hTip: '5-hour window',
      win7dTip: '7-day weekly window',
      lockedShort: '7D cap',
      headroomOk: (free) => `${free} free`,
      headroomWarn: (free) => `Heavy · ${free} free`,
      headroomDanger: (free) => `Near limit · ${free} left`,
      cacheMeta: (pct) => `Cache ${pct}%`,
      deltaMeta: (s) => `${s} last turn`,
      compactedMeta: (n) => `Compacted ${n}×`,
      handoffPrimary: 'Handoff & New',
      handoffWorking: (sec) => `Handoff ${sec}s…`,
      handoffFastWorking: 'Fast handoff…',
      blankPrimary: '0-Tok New',
      blankWorking: 'Opening…',
      compactPrimary: 'Copy /compact',
      whyLabelRec: 'Suggested',
      whyHandoff: 'Summarizes state into a fresh chat (Alt+Click for instant 0-token cold handoff; auto-falls back if busy or quota locked).',
      whyBlank: 'Best when switching topics — opens a blank chat at 0 tokens without carrying old context.',
      whyCompact: 'Best to stay in this thread — paste /compact and press Enter to trim old tool outputs.',
      toastCompactOk: 'Copied /compact — paste into the chat box and press Enter.',
      toastCompactFail: 'Type /compact in the chat box and press Enter.',
      toastHandoffDone: 'Handoff complete — switched to the new conversation.',
      toastHandoffFastDone: '0-token fast cold handoff complete — switched to the new chat.',
      toastHandoffFallback: 'Agent busy or quota locked — auto-completed via 0-token fast cold handoff.',
      toastBlankDone: 'Opened a clean 0-token conversation (no context reused).',
      toastSyncRatesOk: 'Synced latest public API reference rates.',
      toastSyncRatesFail: 'Could not reach rate feed — keeping built-in offline rates.',
      catTools: 'Tool & File Outputs',
      catDialogue: 'Chat & Reasoning',
      catBaseline: 'Rules & Skills',
      catCompacted: 'Compacted History',
      catFree: 'Free Space',
      catTips: {
        tools: 'File reads, terminal logs, and search results — usually the biggest driver of context growth. Expand Technical details below to inspect top calls.',
        dialogue: 'Your prompts, assistant replies, and internal reasoning tokens accumulated across turns.',
        baseline: 'System prompt, active rules, enabled MCP servers, and installed skill catalog (3%–6% on a blank chat, 0 quota spent until you send a message).',
        compacted: 'Summary checkpoint retained after /compact or auto-compaction. If large after multiple compactions, prefer Handoff & New.',
      },
      techSummary: 'Technical details',
      techTools: 'Heaviest tool calls',
      techMcp: 'Active MCP servers',
      techMcpTools: (n) => `${n} tools`,
      techRules: 'Active rules',
      techSkills: 'Skills footprint',
      techSkillsCatalog: (n) => `Installed skill catalog index (${n})`,
      techGrowth: 'Context growth',
      openFile: 'Open',
      noTechItems: 'No details yet',
      emptyChat: 'No recorded turns yet in this conversation.',
      blankBaselineMeta: 'Clean chat · static system & rules baseline only (0 quota spent)',
      helpTitle: 'Quick Guide',
      helpItems: [
        { k: '5h / 7d quota bars', v: 'Top bar = 5-hour window, bottom bar = 7-day weekly window, with reset weekday on the right.' },
        { k: 'Why new chats show 3%–6%', v: 'Static baseline for system prompt, rules, active MCP servers, and installed skill catalog — 0 quota spent until you send a message.' },
        {
          k: 'Three actions',
          lines: [
            'Continue task: "Handoff & New" (Alt+Click for instant 0-token cold handoff)',
            'New topic: "0-Tok New"',
            'Trim in-place: "Copy /compact", paste & press Enter',
          ],
        },
        { k: 'Offline rates & Share card', v: '100% offline reference pricing by default. Click the FX rate to adjust or sync; click "Share" for a Retina summary card.' },
      ],
      usageTitle: 'Usage & Cost',
      fxSave: 'Save',
      fxReset: '6.65',
      fxSync: 'Sync',
      fxSyncing: 'Syncing…',
      shareBtn: 'Share',
      shareModalTitle: 'AI Usage & Savings Card',
      shareCopyImg: 'Copy PNG',
      shareSaveImg: 'Save PNG',
      shareCopyText: 'Copy Text',
      shareCopiedImg: 'Copied Retina PNG card to clipboard!',
      shareSavedFallback: 'Clipboard image blocked here — saved PNG automatically.',
      shareSavedImg: 'Saved Retina PNG card.',
      shareCopiedText: 'Copied summary text!',
      shareHeroLabel: 'Saved by Prompt Cache',
      shareOrigCost: (orig, spend) => `List API ${orig} → Est. ${spend}`,
      shareSavedPct: (p) => `Saved ${p}`,
      shareStatTokens: 'Total Tokens',
      shareStatCache: 'Cache Hit',
      shareStatCalls: 'Calls / Chats',
      shareTopModels: 'Top Models',
      shareFooter: 'Native Copilot for Antigravity 2.0 · github.com/FengXiaohub/agy-pilot',
      scopeAll: 'All usage',
      scopeCurrent: 'This chat',
      scopeNoProject: 'No project',
      scopeGroupGeneral: 'Scope',
      scopeGroupProjects: 'Projects',
      scopeGroupSurfaces: 'Surfaces',
      surfaceApp: 'Desktop app',
      surfaceCli: 'CLI',
      surfaceIde: 'IDE',
      metricCost: 'Cost',
      metricTokens: 'Tokens',
      totSpend: 'Est. Spend',
      totSaved: 'Saved',
      totTokens: 'Tokens',
      totInput: 'In',
      totOutput: 'Out',
      totCache: 'Cache',
      totPerCall: (v) => `${v}/call`,
      totSavedRate: (p) => `${p}`,
      totMeta: (calls, sess) => `${calls} calls · ${sess} chats`,
      famAll: 'All',
      bdTitle: 'Breakdown',
      tabModel: 'Model',
      tabProject: 'Project',
      tabSession: 'Session',
      tabDay: 'Day',
      tabHour: 'Hour',
      colModel: 'Model',
      colProject: 'Project',
      colSession: 'Session',
      colDay: 'Day',
      colHour: 'Hour',
      colCost: 'Cost',
      colShare: 'Share',
      colTokens: 'Tokens',
      kvPerCall: 'Avg',
      kvUncached: 'Uncached',
      kvCached: 'Cache read',
      kvOutput: 'Out',
      kvHit: 'Hit',
      kvCalls: 'Calls',
      sessCount: (n) => `${n} chats`,
      callsCount: (n) => `${n} calls`,
      usageEmpty: 'No usage recorded in this scope and window.',
      usageEmptyPeriod: (curP) => `No calls recorded for this project in the last ${curP}`,
      usageJumpPeriod: (nextP, tok) => `View last ${nextP} (${tok} tokens)`,
      loadErrorMsg: 'Unable to reach AGY Pilot backend. Retry or toggle AGY Pilot in Plugins.',
      retryBtn: 'Retry',
      today: 'Today',
      weekdays: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
    },
  };

  function loadStoredFx() {
    const v = Number(lsGet('agy_pilot_fx'));
    return Number.isFinite(v) && v >= 0.1 && v <= 100 ? v : DEFAULT_FX;
  }

  const storedScope = lsGet('agy_pilot_v3_scope');
  const storedPeriod = lsGet('agy_pilot_v3_period');
  const storedMetric = lsGet('agy_pilot_v3_metric');
  const storedBdTab = lsGet('agy_pilot_bd_tab');

  const state = {
    lang: lsGet('agy_pilot_lang') === 'en' ? 'en' : 'zh',
    currency: lsGet('agy_pilot_currency') === 'usd' ? 'usd' : 'cny',
    fxRate: loadStoredFx(),
    fxEditing: false,
    syncRatesBusy: false,
    ctxView: lsGet('agy_pilot_ctxview') === 'grid' ? 'grid' : 'bar',
    hoverCat: null,
    openCatTip: null, // 'tools' | 'dialogue' | 'baseline' | 'compacted' | null
    hoverAction: null, // 'handoff' | 'blank' | 'compact' | null
    // 'auto' defaults dynamically to the active Antigravity project (fallback: all)
    usageScope: storedScope || 'auto',
    usagePeriod: ['24h', '7d', '30d', '90d'].includes(storedPeriod) ? storedPeriod : '24h',
    hasStoredPeriod: Boolean(storedPeriod),
    usageMetric: storedMetric === 'cost' ? 'cost' : 'tokens',
    usageFamily: '',
    bdTab: ['model', 'project', 'session', 'time'].includes(storedBdTab) ? storedBdTab : 'model',
    expandedModels: new Set(),
    hoverChartIdx: null,
    lastChartClientX: null,
    lastScopeSig: '',
    lastTabTitle: '',
    helpOpen: false,
    shareOpen: false,
    shareFeedback: null,
    shareFeedbackTimer: null,
    busy: false,
    handoffElapsed: null, // null | number | 'fast'
    blankBusy: false,
    toast: null,
    toastTimer: null,
    etag: '',
    data: null,
    workspaces: [],
    fallbackConvId: resolveConvId(),
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
    timer: null,
  };

  const t = () => I18N[state.lang];

  function setHtmlIfChanged(el, nextHtml) {
    if (!el) return false;
    if (el._lastHtml === nextHtml) return false;
    el._lastHtml = nextHtml;
    el.innerHTML = nextHtml;
    return true;
  }

  // ---------- Host Theme Sync ----------
  function syncScheme() {
    const probe = document.createElement('span');
    probe.style.cssText = 'position:absolute;visibility:hidden;color:var(--background, #f7f7f8)';
    document.documentElement.appendChild(probe);
    const c = getComputedStyle(probe).color;
    probe.remove();
    const nums = (c.match(/[\d.]+/g) || []).map(Number);
    if (nums.length < 3) return;
    const scale = c.startsWith('color(') ? 1 : 255;
    const [r, g, b] = nums.slice(0, 3).map((v) => v / scale);
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const theme = lum < 0.5 ? 'dark' : 'light';
    if (document.documentElement.dataset.theme !== theme) {
      document.documentElement.dataset.theme = theme;
    }
  }
  syncScheme();
  new MutationObserver(syncScheme).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['style'],
  });

  // ---------- Formatters ----------
  const esc = (s) =>
    String(s ?? '').replace(/[&<>"']/g, (c) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    }[c]));

  function fmtTok(n) {
    const v = Number(n) || 0;
    const abs = Math.abs(v);
    const sign = v < 0 ? '-' : '';
    if (abs >= 1e9) return `${sign}${(abs / 1e9).toFixed(2).replace(/\.?0+$/, '')}B`;
    if (abs >= 1e6) return `${sign}${(abs / 1e6).toFixed(abs >= 1e7 ? 1 : 2).replace(/\.?0+$/, '')}M`;
    if (abs >= 1e3) return `${sign}${(abs / 1e3).toFixed(abs >= 1e5 ? 0 : 1).replace(/\.0$/, '')}k`;
    return `${sign}${Math.round(abs)}`;
  }

  function fmtMoney(usdVal) {
    const usd = Number(usdVal) || 0;
    if (state.currency === 'cny') {
      const cny = usd * state.fxRate;
      if (cny > 0 && cny < 0.01) return `¥${cny.toFixed(3)}`;
      return `¥${cny.toFixed(2)}`;
    }
    if (usd > 0 && usd < 0.01) return `$${usd.toFixed(4)}`;
    return `$${usd.toFixed(2)}`;
  }

  function fmtPct(ratio) {
    const pct = (Number(ratio) || 0) * 100;
    if (pct > 0 && pct < 0.1) return '<0.1%';
    return `${pct.toFixed(1)}%`;
  }

  function fmtResetWeekday(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const now = new Date();
    const sameDay =
      d.getFullYear() === now.getFullYear() &&
      d.getMonth() === now.getMonth() &&
      d.getDate() === now.getDate();
    const hm = d.toLocaleTimeString(state.lang === 'zh' ? 'zh-CN' : 'en-US', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    const T = t();
    if (sameDay) return `${T.today} ${hm}`;
    return `${T.weekdays[d.getDay()]} ${hm}`;
  }

  function shortChipLabel(label) {
    const s = String(label || '').trim();
    if (!s) return s;
    return s
      .replace(/^Gemini\s+/i, '')
      .replace(/^Claude\s+/i, '')
      .replace(/^Orchestrator\s*/i, 'Orch ');
  }

  function friendlyModelName(slug) {
    const raw = String(slug || '').trim();
    const s = raw.toLowerCase();
    if (!s) return 'Model';
    if (s.includes('orchestrator-argon')) return 'Orchestrator (Argon)';
    if (s.includes('orchestrator-neon')) return 'Orchestrator (Neon)';
    if (s.includes('orchestrator')) return 'Orchestrator (Carbon)';
    if (s.includes('flash-worker')) return 'Gemini Flash Worker';
    const numMatch = s.match(/^antigravity-model-(\d+)$/i);
    if (numMatch) return `Model #${numMatch[1]}`;

    // Extract optional effort/tier suffix cleanly into parentheses
    let core = raw;
    let suffix = '';
    const effMatch = core.match(/-(extra-low|xhigh|high|medium|low|thinking|preview|trial)$/i);
    if (effMatch) {
      const tag = effMatch[1].toLowerCase();
      suffix =
        tag === 'xhigh'
          ? ' (XHigh)'
          : tag === 'extra-low'
            ? ' (Extra-Low)'
            : ` (${tag[0].toUpperCase()}${tag.slice(1)})`;
      core = core.slice(0, -effMatch[0].length);
    }
    core = core.replace(/-tiered$/i, '');

    const formatted = core
      .replace(/^gemini-(\d+(?:\.\d+)?)-([a-z]+)(?:-([a-z]+))?$/i, (_, v, p1, p2) => {
        const cap = (w) => `${w[0].toUpperCase()}${w.slice(1).toLowerCase()}`;
        return `Gemini ${v} ${cap(p1)}${p2 ? ` ${cap(p2)}` : ''}`;
      })
      .replace(/^claude-([a-z]+)-(\d+)-(\d+)$/i, (_, tp, a, b) => `Claude ${tp[0].toUpperCase()}${tp.slice(1)} ${a}.${b}`)
      .replace(/^claude-([a-z]+)-(\d+)$/i, (_, tp, a) => `Claude ${tp[0].toUpperCase()}${tp.slice(1)} ${a}`)
      .replace(/^gpt-oss-(\d+b)$/i, (_, sz) => `GPT-OSS ${sz.toUpperCase()}`);

    return `${formatted}${suffix}`;
  }

  function familyColor(familyId, colorVar) {
    if (colorVar && colorVar.startsWith('--f-') && colorVar !== '--f-other') {
      return `var(${colorVar})`;
    }
    const k = String(familyId || '').toLowerCase();
    if (k.includes('neon')) return 'var(--f-neon)';
    if (k.includes('carbon')) return 'var(--f-carbon)';
    if (k.includes('argon')) return 'var(--f-argon)';
    if (k.includes('hydrogen')) return 'var(--f-hydrogen)';
    if (k.includes('opus')) return 'var(--f-claude)';
    if (k.includes('sonnet') || k.includes('haiku') || k.includes('claude')) return 'var(--f-claude-2)';
    if (k.includes('flash')) return 'var(--f-flash)';
    if (k.includes('gpt')) return 'var(--f-gpt)';
    if (k.includes('pro')) return 'var(--f-pro)';
    let hash = 0;
    for (let i = 0; i < k.length; i++) hash = (hash * 31 + k.charCodeAt(i)) >>> 0;
    return FALLBACK_COLORS[hash % FALLBACK_COLORS.length];
  }

  function copyTextSafe(text) {
    if (navigator.clipboard?.writeText) {
      return navigator.clipboard.writeText(text).then(() => true).catch(() => legacyCopy(text));
    }
    return Promise.resolve(legacyCopy(text));
  }

  function legacyCopy(text) {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch {
      return false;
    }
  }

  // ---------- Band 0: Header ----------
  function renderHeaderControls() {
    const T = t();
    document.querySelectorAll('[data-currency]').forEach((b) => {
      b.classList.toggle('on', b.dataset.currency === state.currency);
    });
    document.querySelectorAll('[data-lang]').forEach((b) => {
      b.classList.toggle('on', b.dataset.lang === state.lang);
    });

    const helpBtn = $('help-btn');
    const pop = $('help-popover');
    if (helpBtn && pop) {
      helpBtn.classList.toggle('active', state.helpOpen);
      helpBtn.setAttribute('aria-expanded', String(state.helpOpen));
      pop.classList.toggle('hidden', !state.helpOpen);
      if (state.helpOpen) {
        const sep = state.lang === 'zh' ? '：' : ': ';
        pop.innerHTML = `
          <div class="help-title">${esc(T.helpTitle)}</div>
          <div class="help-list">
            ${T.helpItems
              .map((item) => {
                if (Array.isArray(item.lines)) {
                  return `<div class="help-item"><strong>${esc(item.k)}</strong><div class="help-sublines">${item.lines.map((l) => `<div class="help-subline">${esc(l)}</div>`).join('')}</div></div>`;
                }
                return `<div class="help-item"><strong>${esc(item.k)}</strong>${sep}${esc(item.v)}</div>`;
              })
              .join('')}
          </div>
        `;
      }
    }
  }

  // ---------- Band 1: Minimalist Quotas ----------
  function renderQuotas(quotas) {
    const T = t();
    const cols = $('quota-cols');
    const status = $('quota-status');

    if (!quotas || !quotas.available) {
      setHtmlIfChanged(cols, '');
      status.textContent = T.quotaUnavailable;
      status.classList.remove('hidden');
      return;
    }

    if (quotas.stale) {
      status.textContent = T.quotaStale;
      status.classList.remove('hidden');
    } else {
      status.classList.add('hidden');
    }

    const renderLine = (win, shortTag, tip) => {
      if (!win) return '';
      const locked = Boolean(win.disabled && win.remainingPercent <= 0);
      const reset = locked ? T.lockedShort : fmtResetWeekday(win.resetTime);
      const pct = locked ? 0 : win.remainingPercent;
      const lvl = locked ? 'danger' : win.level;
      return `
        <div class="quota-line" title="${esc(tip)}">
          <span class="quota-win num">${esc(shortTag)}</span>
          <div class="mini-track"><div class="mini-fill ${esc(lvl)}" style="width:${pct}%"></div></div>
          <span class="quota-pct num ${esc(lvl)}">${pct}%</span>
          <span class="quota-reset num${locked ? ' locked' : ''}">${esc(reset)}</span>
        </div>
      `;
    };

    const groups = [
      { title: T.geminiPool, g: quotas.gemini },
      { title: T.claudePool, g: quotas.claudeGpt },
    ].filter((x) => x.g);

    const html = groups
      .map(
        ({ title, g }) => `
        <div class="quota-col">
          <div class="quota-pool-name">${esc(title)}</div>
          <div class="quota-bars">
            ${renderLine(g.fiveHour, '5h', T.win5hTip)}
            ${renderLine(g.weekly, '7d', T.win7dTip)}
          </div>
        </div>
      `
      )
      .join('');
    setHtmlIfChanged(cols, html);
  }

  // ---------- Band 2: Context Health, 3 Core Actions & Composition ----------
  function applyCatHover() {
    const active = state.hoverCat;
    document.querySelectorAll('#ctx-bar .bar-seg').forEach((el) => {
      const k = el.dataset.cat;
      el.classList.toggle('hot', Boolean(active && k === active));
      el.classList.toggle('dim', Boolean(active && k !== active));
    });
    document.querySelectorAll('#ctx-grid .grid-cell').forEach((el) => {
      const k = el.dataset.cat;
      el.classList.toggle('dim', Boolean(active && k !== active));
    });
    document.querySelectorAll('#ctx-rows .cat-row').forEach((el) => {
      const k = el.dataset.cat;
      el.classList.toggle('hot', Boolean(active && k === active));
    });
  }

  function getRecommendedAction(contextSnap) {
    if (!contextSnap?.found) return { key: 'blank', tone: 'rec-primary' };
    const pct = Number(contextSnap.usedPercent) || 0;
    const compactions = Number(contextSnap.compaction?.count) || 0;
    if (pct >= 80 || compactions >= 3) return { key: 'handoff', tone: 'rec-danger' };
    if (pct >= 60) return { key: 'compact', tone: 'rec-warn' };
    return { key: 'blank', tone: 'rec-primary' };
  }

  function renderActionBar(contextSnap) {
    const T = t();
    const rec = getRecommendedAction(contextSnap);

    const hBtn = $('btn-handoff-primary');
    const bBtn = $('btn-new-blank');
    const cBtn = $('btn-compact');

    $('btn-handoff-label').textContent =
      state.handoffElapsed === 'fast'
        ? T.handoffFastWorking
        : state.handoffElapsed != null
          ? T.handoffWorking(state.handoffElapsed)
          : T.handoffPrimary;
    $('btn-blank-label').textContent = state.blankBusy ? T.blankWorking : T.blankPrimary;
    $('btn-compact-label').textContent = T.compactPrimary;

    hBtn.disabled = state.busy;
    bBtn.disabled = state.busy;
    cBtn.disabled = state.busy;

    const btnMap = { handoff: hBtn, blank: bBtn, compact: cBtn };
    const titleMap = { handoff: T.handoffPrimary, blank: T.blankPrimary, compact: T.compactPrimary };
    const whyMap = { handoff: T.whyHandoff, blank: T.whyBlank, compact: T.whyCompact };

    for (const [key, btn] of Object.entries(btnMap)) {
      btn.classList.remove('rec-primary', 'rec-warn', 'rec-danger');
      if (key === rec.key) btn.classList.add(rec.tone);
      btn.title = whyMap[key];
    }

    const activeKey = state.hoverAction || rec.key;
    const isRec = activeKey === rec.key && !state.hoverAction;
    const sep = state.lang === 'zh' ? '：' : ' — ';
    const prefix = isRec
      ? (state.lang === 'zh' ? `${T.whyLabelRec}「${titleMap[activeKey]}」` : `${T.whyLabelRec} · ${titleMap[activeKey]}`)
      : titleMap[activeKey];
    $('action-why').innerHTML = `<strong>${esc(prefix)}</strong>${sep}${esc(whyMap[activeKey])}`;

    const toastEl = $('action-toast');
    if (state.toast) {
      toastEl.textContent = state.toast.text;
      toastEl.className = `action-toast${state.toast.error ? ' error' : ''}`;
    } else {
      toastEl.classList.add('hidden');
    }
  }

  function renderContext(snap, advisor) {
    const T = t();
    $('ctx-bar-btn').classList.toggle('on', state.ctxView === 'bar');
    $('ctx-grid-btn').classList.toggle('on', state.ctxView === 'grid');

    const heroEl = $('ctx-hero');
    const pctEl = $('ctx-pct');
    const statusEl = $('ctx-status-badge');
    const ratioEl = $('ctx-ratio');
    const metaEl = $('ctx-meta');

    if (!snap || !snap.found) {
      heroEl.className = 'ctx-hero';
      pctEl.className = 'ctx-pct num';
      pctEl.textContent = '0%';
      statusEl.classList.add('hidden');
      ratioEl.textContent = '--';
      $('ctx-bar').innerHTML = '';
      $('ctx-grid').innerHTML = '';
      metaEl.textContent = T.emptyChat;
      $('ctx-rows').innerHTML = '';
      $('ctx-details').classList.add('hidden');
      return;
    }

    const pct = Number(snap.usedPercent) || 0;
    const isDanger = pct >= 80;
    const isWarn = !isDanger && pct >= 60;
    const lvl = isDanger ? 'danger' : isWarn ? 'warn' : 'ok';

    heroEl.className = `ctx-hero${isDanger ? ' urgent' : isWarn ? ' warn-band' : ''}`;
    pctEl.className = `ctx-pct num${isDanger ? ' danger' : isWarn ? ' warn' : ''}`;
    pctEl.textContent = `${pct}%`;

    const freeStr = fmtTok(snap.freeTokens || 0);
    statusEl.className = `turns-badge num ${lvl}`;
    statusEl.textContent = isDanger
      ? T.headroomDanger(freeStr)
      : isWarn
        ? T.headroomWarn(freeStr)
        : T.headroomOk(freeStr);
    statusEl.classList.remove('hidden');

    ratioEl.textContent = `${fmtTok(snap.usedTokens)} / ${fmtTok(snap.contextLimit)}`;

    const isBlankBaseline = (snap.plannerTurnCount || 0) === 0 && (snap.details?.totalToolCalls || 0) === 0;
    if (isBlankBaseline) {
      metaEl.textContent = T.blankBaselineMeta;
    } else {
      const metaParts = [];
      const cachePct = snap.cache?.cacheHitRatio ?? 0;
      metaParts.push(`<span>${esc(T.cacheMeta(cachePct))}</span>`);
      if (advisor?.lastTurnDelta != null && advisor.lastTurnDelta !== 0) {
        const sign = advisor.lastTurnDelta > 0 ? '+' : '';
        metaParts.push(`<span>${esc(T.deltaMeta(`${sign}${fmtTok(advisor.lastTurnDelta)}`))}</span>`);
      }
      if ((snap.compaction?.count || 0) > 0) {
        metaParts.push(`<span>${esc(T.compactedMeta(snap.compaction.count))}</span>`);
      }
      metaEl.innerHTML = metaParts.join(' · ');
    }

    const sc = advisor?.simplifiedCategories || {};
    const limit = Math.max(snap.contextLimit || 512000, snap.usedTokens || 1, 1);
    const cats = [
      { key: 'tools', label: T.catTools, val: sc.tools || 0, color: 'var(--c-tools)', always: true },
      { key: 'dialogue', label: T.catDialogue, val: sc.dialogue || 0, color: 'var(--c-dialogue)', always: true },
      { key: 'baseline', label: T.catBaseline, val: sc.baseline || 0, color: 'var(--c-baseline)', always: true },
      { key: 'compacted', label: T.catCompacted, val: sc.compacted || 0, color: 'var(--c-compacted)', always: false },
    ];

    $('ctx-bar').innerHTML = cats
      .filter((c) => c.val > 0)
      .map((c) => {
        const w = Math.max(0.6, (c.val / limit) * 100);
        return `<div class="bar-seg" data-cat="${c.key}" style="width:${w.toFixed(2)}%;background:${c.color}" title="${esc(c.label)}: ${fmtTok(c.val)}"></div>`;
      })
      .join('');

    const cells = [];
    for (const c of cats) {
      if (c.val <= 0) continue;
      const count = Math.round((c.val / limit) * 100);
      for (let i = 0; i < count && cells.length < 100; i++) {
        cells.push(`<span class="grid-cell" data-cat="${c.key}" style="background:${c.color}" title="${esc(c.label)}: ${fmtTok(c.val)}"></span>`);
      }
    }
    while (cells.length < 100) {
      cells.push(`<span class="grid-cell free" data-cat="free" title="${esc(T.catFree)}: ${fmtTok(snap.freeTokens)}"></span>`);
    }
    $('ctx-grid').innerHTML = cells.join('');
    $('ctx-bar-shell').classList.toggle('hidden', state.ctxView === 'grid');
    $('ctx-grid').classList.toggle('hidden', state.ctxView !== 'grid');

    const helpSvg = `<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="8" r="6"/><path d="M6.4 6.2a1.7 1.7 0 0 1 3.2.7c0 1.1-1.6 1.3-1.6 2.3"/><circle cx="8" cy="11.6" r="0.6" fill="currentColor" stroke="none"/></svg>`;
    const activeRows = cats
      .filter((c) => c.always || c.val > 0)
      .map((c) => {
        const p = ((c.val / limit) * 100).toFixed(1);
        const tipText = T.catTips?.[c.key] || '';
        const isOpen = state.openCatTip === c.key;
        return `
          <div class="cat-row" data-cat="${c.key}">
            <span class="swatch" style="background:${c.color}"></span>
            <span class="cat-label-cell">
              <span class="cat-label">${esc(c.label)}</span>
              ${
                tipText
                  ? `<button type="button" class="cat-help-btn${isOpen ? ' open' : ''}" data-cat-tip="${c.key}" title="${esc(tipText)}" aria-label="${esc(c.label)}" aria-expanded="${isOpen}">${helpSvg}</button>`
                  : ''
              }
            </span>
            <span class="cat-tok num">${fmtTok(c.val)}</span>
            <span class="cat-pct num">${p}%</span>
            ${isOpen && tipText ? `<div class="cat-tip-box">${esc(tipText)}</div>` : ''}
          </div>
        `;
      })
      .join('');

    const freePct = ((snap.freeTokens / limit) * 100).toFixed(1);
    const rowsHtml = `
      ${activeRows}
      <div class="cat-divider" role="separator"></div>
      <div class="cat-row muted-row" data-cat="free">
        <span class="swatch free-swatch"></span>
        <span class="cat-label">${esc(T.catFree)}</span>
        <span class="cat-tok num">${fmtTok(snap.freeTokens)}</span>
        <span class="cat-pct num">${freePct}%</span>
      </div>
    `;
    setHtmlIfChanged($('ctx-rows'), rowsHtml);
    applyCatHover();

    // Technical details accordion (Tools, MCP Servers, Active Rules, Skills & Growth)
    const d = snap.details || {};
    const allowed = snap.allowedFiles || {};
    const tools = (d.heavyToolCalls || []).slice(0, 6);
    const activeMcp = (d.mcpServers || [])
      .filter((m) => !m.disabled)
      .map((m) => ({
        ...m,
        activeTokens: (m.manifestTokens || 0) + (m.instructionsTokens || 0) + (m.loadedTokens || 0),
      }))
      .sort((a, b) => b.activeTokens - a.activeTokens || b.deferredTokens - a.deferredTokens);
    const activeRules = (d.rules || [])
      .filter((r) => r.loaded)
      .sort((a, b) => (b.tokens || 0) - (a.tokens || 0));
    const allSkills = d.skills || [];
    const loadedSkills = allSkills
      .filter((sk) => sk.loaded)
      .sort((a, b) => (b.bodyTokens || 0) - (a.bodyTokens || 0));
    const skillIndexTotal = allSkills.reduce((acc, sk) => acc + (sk.indexTokens || 0), 0);
    const turns = d.turnsHistory || [];
    const blocks = [];

    if (tools.length > 0) {
      blocks.push(`
        <div>
          <div class="tech-group-title">${esc(T.techTools)} (${d.totalToolCalls || tools.length})</div>
          ${tools
            .map(
              (item) => `
            <div class="tech-row">
              <span class="tech-name" title="${esc(item.label)}">${esc(item.label)} · #${item.stepIndex}</span>
              <span class="tech-right num">
                <span>${fmtTok(item.tokens)}</span>
                ${item.path && allowed[item.path] ? `<button type="button" class="open-link" data-open-file="${esc(item.path)}">${esc(T.openFile)}</button>` : ''}
              </span>
            </div>
          `
            )
            .join('')}
        </div>
      `);
    }

    if (activeMcp.length > 0) {
      blocks.push(`
        <div>
          <div class="tech-group-title">${esc(T.techMcp)} (${activeMcp.length})</div>
          ${activeMcp
            .slice(0, 6)
            .map(
              (m) => `
            <div class="tech-row">
              <span class="tech-name">${esc(m.name)} (${esc(T.techMcpTools(m.toolCount || 0))})</span>
              <span class="tech-right num">
                <span>${fmtTok(m.activeTokens)}</span>
                ${m.instructionsPath && allowed[m.instructionsPath] ? `<button type="button" class="open-link" data-open-file="${esc(m.instructionsPath)}">${esc(T.openFile)}</button>` : ''}
              </span>
            </div>
          `
            )
            .join('')}
        </div>
      `);
    }

    if (activeRules.length > 0) {
      blocks.push(`
        <div>
          <div class="tech-group-title">${esc(T.techRules)} (${activeRules.length})</div>
          ${activeRules
            .slice(0, 6)
            .map(
              (r) => `
            <div class="tech-row">
              <span class="tech-name">${esc(r.label)} (${esc(r.scope)})</span>
              <span class="tech-right num">
                <span>${fmtTok(r.tokens)}</span>
                ${r.path && allowed[r.path] ? `<button type="button" class="open-link" data-open-file="${esc(r.path)}">${esc(T.openFile)}</button>` : ''}
              </span>
            </div>
          `
            )
            .join('')}
        </div>
      `);
    }

    if (loadedSkills.length > 0 || (allSkills.length > 0 && skillIndexTotal > 0)) {
      const topIndexSkills =
        loadedSkills.length === 0 && skillIndexTotal >= 1000
          ? [...allSkills].sort((a, b) => (b.indexTokens || 0) - (a.indexTokens || 0)).slice(0, 3)
          : [];
      blocks.push(`
        <div>
          <div class="tech-group-title">${esc(T.techSkills)} (${loadedSkills.length}/${allSkills.length})</div>
          ${
            skillIndexTotal > 0
              ? `
            <div class="tech-row">
              <span class="tech-name">${esc(T.techSkillsCatalog(allSkills.length))}</span>
              <span class="tech-right num"><span>${fmtTok(skillIndexTotal)}</span></span>
            </div>
          `
              : ''
          }
          ${loadedSkills
            .slice(0, 6)
            .map(
              (sk) => `
            <div class="tech-row">
              <span class="tech-name">${esc(sk.name)}</span>
              <span class="tech-right num">
                <span>${fmtTok(sk.bodyTokens)}</span>
                ${sk.path && allowed[sk.path] ? `<button type="button" class="open-link" data-open-file="${esc(sk.path)}">${esc(T.openFile)}</button>` : ''}
              </span>
            </div>
          `
            )
            .join('')}
          ${topIndexSkills
            .map(
              (sk) => `
            <div class="tech-row">
              <span class="tech-name">· ${esc(sk.name)}</span>
              <span class="tech-right num">
                <span>${fmtTok(sk.indexTokens)}</span>
                ${sk.path && allowed[sk.path] ? `<button type="button" class="open-link" data-open-file="${esc(sk.path)}">${esc(T.openFile)}</button>` : ''}
              </span>
            </div>
          `
            )
            .join('')}
        </div>
      `);
    }

    if (turns.length > 1) {
      const maxP = Math.max(1, ...turns.map((x) => x.promptTokens));
      const w = 320;
      const h = 54;
      const pts = turns
        .map((x, idx) => {
          const px = (idx / (turns.length - 1)) * (w - 8) + 4;
          const py = h - 6 - (x.promptTokens / maxP) * (h - 12);
          return `${px.toFixed(1)},${py.toFixed(1)}`;
        })
        .join(' ');
      blocks.push(`
        <div>
          <div class="tech-group-title">${esc(T.techGrowth)} (${turns.length})</div>
          <svg class="sparkline" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true">
            <polyline points="${pts}" fill="none" stroke="var(--c-dialogue)" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/>
          </svg>
        </div>
      `);
    }

    $('ctx-details').classList.remove('hidden');
    $('ctx-details-summary').textContent = T.techSummary;
    $('ctx-details-count').textContent = `${tools.length + activeMcp.length + activeRules.length + loadedSkills.length}`;
    const detailsHtml = blocks.length > 0 ? blocks.join('') : `<div class="tech-group-title">${esc(T.noTechItems)}</div>`;
    setHtmlIfChanged($('ctx-details-body'), detailsHtml);
  }

  // ---------- Band 3: Full Usage Analytics ----------
  function renderFxControl() {
    const T = t();
    $('share-card-label').textContent = T.shareBtn;
    const wrap = $('fx-wrap');
    if (state.currency !== 'cny') {
      wrap.classList.add('hidden');
      return;
    }
    wrap.classList.remove('hidden');
    const trigger = $('fx-trigger');
    const editor = $('fx-editor');

    if (state.fxEditing) {
      trigger.classList.add('hidden');
      editor.classList.remove('hidden');
      $('fx-save').textContent = T.fxSave;
      $('fx-reset').textContent = T.fxReset;
      const syncBtn = $('fx-sync');
      if (syncBtn) {
        syncBtn.textContent = state.syncRatesBusy ? T.fxSyncing : T.fxSync;
        syncBtn.disabled = state.syncRatesBusy;
      }
    } else {
      editor.classList.add('hidden');
      trigger.classList.remove('hidden');
      const rawFx = Number(state.fxRate) || DEFAULT_FX;
      const rateStr = Math.abs(Math.round(rawFx * 100) - rawFx * 100) < 1e-6 ? rawFx.toFixed(2) : String(rawFx);
      const fxHtml = `<span>1 USD = ¥${esc(rateStr)}</span><svg width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11.5 2.5l2 2-8 8H3.5v-2l8-8z"/></svg>`;
      setHtmlIfChanged(trigger, fxHtml);
    }
  }

  function localizeScopeLabel(sc) {
    const T = t();
    if (sc.id === 'all') return T.scopeAll;
    if (sc.id === 'current') return T.scopeCurrent;
    if (sc.id === 'project:none') return T.scopeNoProject;
    if (sc.id === 'surface:app') return T.surfaceApp;
    if (sc.id === 'surface:cli') return T.surfaceCli;
    if (sc.id === 'surface:ide') return T.surfaceIde;
    return sc.label;
  }

  function renderScopeDropdown(scopes, resolvedScope) {
    const T = t();
    const sel = $('scope-select');
    if (document.activeElement === sel) return;

    const list = scopes || [];
    const targetVal = resolvedScope || (state.usageScope === 'auto' ? 'all' : state.usageScope);
    const hasChoice = list.some((s) => s.id === targetVal);
    const desiredVal = hasChoice ? targetVal : 'all';

    const scopeSig = `${state.lang}|${list.map((s) => `${s.id}:${localizeScopeLabel(s)}`).join('|')}`;
    if (scopeSig !== state.lastScopeSig) {
      state.lastScopeSig = scopeSig;
      const general = [];
      const projects = [];
      const surfaces = [];

      for (const sc of list) {
        if (sc.id === 'all' || sc.id === 'current') general.push(sc);
        else if (sc.id.startsWith('project:')) projects.push(sc);
        else if (sc.id.startsWith('surface:')) surfaces.push(sc);
        else general.push(sc);
      }

      const optHtml = (sc) =>
        `<option value="${esc(sc.id)}">${esc(localizeScopeLabel(sc))}</option>`;

      const groups = [];
      if (projects.length) {
        groups.push(`<optgroup label="${esc(T.scopeGroupProjects)}">${projects.map(optHtml).join('')}</optgroup>`);
      }
      if (general.length) {
        groups.push(`<optgroup label="${esc(T.scopeGroupGeneral)}">${general.map(optHtml).join('')}</optgroup>`);
      }
      if (surfaces.length) {
        groups.push(`<optgroup label="${esc(T.scopeGroupSurfaces)}">${surfaces.map(optHtml).join('')}</optgroup>`);
      }
      sel.innerHTML = groups.join('');
    }
    if (sel.value !== desiredVal) {
      sel.value = desiredVal;
    }
  }

  function niceAxisMax(rawMax, isCost) {
    if (!(rawMax > 0)) return isCost ? 1 : 1000;
    const step = rawMax / 3;
    const pow10 = Math.pow(10, Math.floor(Math.log10(step)));
    const norm = step / pow10;
    const nice = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10;
    return nice * pow10 * 3;
  }

  function monotoneSplinePath(points) {
    if (points.length === 0) return '';
    if (points.length === 1) return `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
    const n = points.length;
    const dx = [];
    const dy = [];
    const m = [];
    for (let i = 0; i < n - 1; i++) {
      dx.push(points[i + 1].x - points[i].x);
      dy.push(points[i + 1].y - points[i].y);
      m.push(dx[i] === 0 ? 0 : dy[i] / dx[i]);
    }
    const tangents = [m[0]];
    for (let i = 1; i < n - 1; i++) {
      tangents.push(m[i - 1] * m[i] <= 0 ? 0 : (m[i - 1] + m[i]) / 2);
    }
    tangents.push(m[n - 2]);

    for (let i = 0; i < n - 1; i++) {
      if (m[i] === 0) {
        tangents[i] = 0;
        tangents[i + 1] = 0;
      } else {
        const a = tangents[i] / m[i];
        const b = tangents[i + 1] / m[i];
        const s = a * a + b * b;
        if (s > 9) {
          const tau = 3 / Math.sqrt(s);
          tangents[i] = tau * a * m[i];
          tangents[i + 1] = tau * b * m[i];
        }
      }
    }

    let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
    for (let i = 0; i < n - 1; i++) {
      const h = dx[i] / 3;
      const c1x = points[i].x + h;
      const c1y = points[i].y + tangents[i] * h;
      const c2x = points[i + 1].x - h;
      const c2y = points[i + 1].y - tangents[i + 1] * h;
      d += ` C ${c1x.toFixed(1)} ${c1y.toFixed(1)}, ${c2x.toFixed(1)} ${c2y.toFixed(1)}, ${points[i + 1].x.toFixed(1)} ${points[i + 1].y.toFixed(1)}`;
    }
    return d;
  }

  function renderAreaChart(scopedUsage) {
    const svg = $('area-chart');
    const timeline = scopedUsage?.timeline || [];
    const series = scopedUsage?.series || [];
    const isCost = state.usageMetric === 'cost';

    while (svg.firstChild) svg.removeChild(svg.firstChild);
    if (timeline.length === 0) return;

    const W = 560;
    const H = 140;
    const padL = 44;
    const padR = 8;
    const padT = 10;
    const padB = 22;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const baseY = padT + plotH;

    const valOf = (entry) => (isCost ? (entry?.costUsd || 0) : (entry?.processedTokens || 0));
    let rawMax = 0;
    for (const slot of timeline) {
      let sum = 0;
      for (const s of series) sum += valOf(slot.byFamily?.[s.id]);
      if (sum > rawMax) rawMax = sum;
    }
    const maxY = niceAxisMax(rawMax, isCost);

    const el = (tag, attrs = {}) => {
      const node = document.createElementNS(SVG_NS, tag);
      for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
      return node;
    };

    const safeGradId = (id) => `grad-${String(id).replace(/[^a-zA-Z0-9_-]/g, '_')}`;
    const defs = el('defs');
    series.forEach((s) => {
      const col = familyColor(s.id, s.colorVar);
      const grad = el('linearGradient', { id: safeGradId(s.id), x1: '0', y1: '0', x2: '0', y2: '1' });
      grad.appendChild(el('stop', { offset: '0%', 'stop-color': col, 'stop-opacity': '0.26' }));
      grad.appendChild(el('stop', { offset: '100%', 'stop-color': col, 'stop-opacity': '0.02' }));
      defs.appendChild(grad);
    });
    svg.appendChild(defs);

    for (let i = 0; i <= 3; i++) {
      const ratio = i / 3;
      const y = baseY - ratio * plotH;
      svg.appendChild(el('line', { x1: padL, y1: y.toFixed(1), x2: W - padR, y2: y.toFixed(1), class: 'chart-grid-line' }));
      const tickVal = maxY * ratio;
      const label = el('text', {
        x: padL - 6,
        y: (y + 3.5).toFixed(1),
        'text-anchor': 'end',
        class: 'chart-axis-text',
      });
      label.textContent = isCost ? fmtMoney(tickVal) : fmtTok(tickVal);
      svg.appendChild(label);
    }

    const xAt = (idx) =>
      timeline.length <= 1 ? padL + plotW / 2 : padL + (idx / (timeline.length - 1)) * plotW;

    const cumulative = new Array(timeline.length).fill(0);
    for (const s of series) {
      const col = familyColor(s.id, s.colorVar);
      const topPts = [];
      const botPts = [];
      for (let i = 0; i < timeline.length; i++) {
        const v = valOf(timeline[i].byFamily?.[s.id]);
        const y0 = baseY - (cumulative[i] / maxY) * plotH;
        cumulative[i] += v;
        const y1 = baseY - (cumulative[i] / maxY) * plotH;
        const x = xAt(i);
        topPts.push({ x, y: Math.max(padT, y1) });
        botPts.push({ x, y: Math.min(baseY, y0) });
      }
      const lineD = monotoneSplinePath(topPts);
      const revBot = [...botPts].reverse();
      const areaD = `${lineD} L ${revBot.map((p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' L ')} Z`;

      svg.appendChild(el('path', { d: areaD, fill: `url(#${safeGradId(s.id)})` }));
      svg.appendChild(
        el('path', {
          d: lineD,
          fill: 'none',
          stroke: col,
          'stroke-width': '1.6',
          'stroke-linejoin': 'round',
        })
      );
    }

    const tickCount = Math.min(5, timeline.length);
    for (let tIdx = 0; tIdx < tickCount; tIdx++) {
      const idx = tickCount <= 1 ? 0 : Math.round((tIdx / (tickCount - 1)) * (timeline.length - 1));
      const x = xAt(idx);
      const tx = el('text', {
        x: x.toFixed(1),
        y: H - 5,
        'text-anchor': tIdx === 0 ? 'start' : tIdx === tickCount - 1 ? 'end' : 'middle',
        class: 'chart-axis-text',
      });
      tx.textContent = timeline[idx].shortLabel || timeline[idx].label;
      svg.appendChild(tx);
    }

    if (state.hoverChartIdx != null && timeline[state.hoverChartIdx]) {
      const x = xAt(state.hoverChartIdx);
      svg.appendChild(el('line', { x1: x.toFixed(1), y1: padT, x2: x.toFixed(1), y2: baseY, class: 'chart-cursor-line' }));
    }
  }

  function updateChartTooltip(scopedUsage, clientX) {
    const tip = $('chart-tooltip');
    const stage = $('chart-stage');
    const timeline = scopedUsage?.timeline || [];
    const series = scopedUsage?.series || [];
    if (state.hoverChartIdx == null || !timeline[state.hoverChartIdx]) {
      tip.classList.add('hidden');
      return;
    }

    const slot = timeline[state.hoverChartIdx];
    const isCost = state.usageMetric === 'cost';
    const totalVal = isCost ? fmtMoney(slot.costUsd || 0) : fmtTok(slot.processedTokens || 0);

    const rows = series
      .map((s) => {
        const entry = slot.byFamily?.[s.id];
        const raw = isCost ? (entry?.costUsd || 0) : (entry?.processedTokens || 0);
        if (!(raw > 0)) return '';
        return `
          <div class="tt-row">
            <span class="tt-name"><span class="tt-dot" style="background:${familyColor(s.id, s.colorVar)}"></span>${esc(s.label)}</span>
            <span class="tt-val num">${esc(isCost ? fmtMoney(raw) : fmtTok(raw))}</span>
          </div>
        `;
      })
      .filter(Boolean)
      .join('');

    tip.innerHTML = `
      <div class="tt-head">
        <span>${esc(slot.label)}</span>
        <span class="num">${esc(totalVal)}</span>
      </div>
      ${rows ? `<div class="tt-rows">${rows}</div>` : ''}
    `;
    tip.classList.remove('hidden');

    const rect = stage.getBoundingClientRect();
    const relX = clientX - rect.left;
    const placeRight = relX < rect.width * 0.55;
    tip.style.left = placeRight ? `${Math.min(rect.width - 170, relX + 12)}px` : 'auto';
    tip.style.right = placeRight ? 'auto' : `${Math.min(rect.width - 170, rect.width - relX + 12)}px`;
  }

  function renderBreakdownTable(scopedUsage) {
    const T = t();
    const isHourly = scopedUsage?.resolution === 'hour';
    const isCost = state.usageMetric === 'cost';

    $('breakdown-heading').textContent = T.bdTitle;
    $('tab-model-btn').textContent = T.tabModel;
    $('tab-project-btn').textContent = T.tabProject;
    $('tab-session-btn').textContent = T.tabSession;
    $('tab-time-btn').textContent = isHourly ? T.tabHour : T.tabDay;

    document.querySelectorAll('[data-bdtab]').forEach((b) => {
      b.classList.toggle('on', b.dataset.bdtab === state.bdTab);
    });

    $('col-num-1').textContent = isCost ? T.colCost : T.colTokens;
    $('col-share').textContent = T.colShare;
    $('col-num-2').textContent = isCost ? T.colTokens : T.colCost;

    const numCols = (costUsd, tokens, share) => {
      const primary = isCost ? fmtMoney(costUsd || 0) : fmtTok(tokens || 0);
      const secondary = isCost ? fmtTok(tokens || 0) : fmtMoney(costUsd || 0);
      return `
        <td class="col-num num col-strong">${esc(primary)}</td>
        <td class="col-num num col-muted col-share-hide">${esc(fmtPct(share))}</td>
        <td class="col-num num col-muted">${esc(secondary)}</td>
      `;
    };

    const bd = scopedUsage?.breakdown || {};
    const tbody = $('breakdown-body');

    if (state.bdTab === 'model') {
      $('col-primary').textContent = T.colModel;
      const list = [...(bd.models || [])].sort((a, b) =>
        isCost
          ? (b.costUsd - a.costUsd) || (b.processedTokens - a.processedTokens)
          : (b.processedTokens - a.processedTokens) || (b.costUsd - a.costUsd)
      );
      const html = list
        .map((m, idx) => {
          const share = isCost ? m.costShare : m.tokenShare;
          const expanded = state.expandedModels.has(m.model);
          const avgUsd = m.records > 0 ? (m.costUsd || 0) / m.records : 0;
          const color = familyColor(m.family);
          return `
            <tr class="bd-row clickable" data-toggle-model="${esc(m.model)}">
              <td class="col-rank num">${idx + 1}</td>
              <td>
                <div class="primary-cell">
                  <div class="primary-title-row">
                    <span class="fam-dot" style="background:${color}"></span>
                    <span class="primary-name" title="${esc(m.model)}">${esc(friendlyModelName(m.model))}</span>
                  </div>
                  <div class="share-bar-bg"><div class="share-bar-fill" style="width:${Math.max(2, share * 100).toFixed(1)}%;background:${color}"></div></div>
                </div>
              </td>
              ${numCols(m.costUsd, m.processedTokens, share)}
            </tr>
            ${
              expanded
                ? `
              <tr class="bd-detail">
                <td colspan="5">
                  <div class="detail-grid num">
                    <span class="detail-kv">${esc(T.kvPerCall)} <strong>${esc(fmtMoney(avgUsd))}</strong></span>
                    <span class="detail-kv">${esc(T.kvUncached)} <strong>${esc(fmtTok(m.uncachedInputTokens))}</strong></span>
                    <span class="detail-kv">${esc(T.kvCached)} <strong>${esc(fmtTok(m.cachedInputTokens))}</strong></span>
                    <span class="detail-kv">${esc(T.kvOutput)} <strong>${esc(fmtTok(m.outputTokens))}</strong></span>
                    <span class="detail-kv">${esc(T.kvHit)} <strong>${esc(fmtPct(m.cacheHitRate))}</strong></span>
                    <span class="detail-kv">${esc(T.kvCalls)} <strong>${m.records}</strong></span>
                  </div>
                </td>
              </tr>
            `
                : ''
            }
          `;
        })
        .join('');
      setHtmlIfChanged(tbody, html);
      return;
    }

    if (state.bdTab === 'project') {
      $('col-primary').textContent = T.colProject;
      const list = [...(bd.projects || [])].sort((a, b) =>
        isCost
          ? (b.costUsd - a.costUsd) || (b.processedTokens - a.processedTokens)
          : (b.processedTokens - a.processedTokens) || (b.costUsd - a.costUsd)
      );
      const html = list
        .map((p, idx) => {
          const share = isCost ? p.costShare : p.tokenShare;
          const color = familyColor(p.family);
          const label = p.projectKey === 'none' ? T.scopeNoProject : p.label;
          return `
            <tr class="bd-row clickable" data-pick-scope="${esc(p.scopeId)}" title="${esc(label)}">
              <td class="col-rank num">${idx + 1}</td>
              <td>
                <div class="primary-cell">
                  <div class="primary-title-row">
                    <span class="fam-dot" style="background:${color}"></span>
                    <span class="primary-name">${esc(label)}</span>
                  </div>
                  <div class="primary-meta num">${esc(T.sessCount(p.sessions))} · ${esc(T.callsCount(p.records))}</div>
                  <div class="share-bar-bg"><div class="share-bar-fill" style="width:${Math.max(2, share * 100).toFixed(1)}%;background:${color}"></div></div>
                </div>
              </td>
              ${numCols(p.costUsd, p.processedTokens, share)}
            </tr>
          `;
        })
        .join('');
      setHtmlIfChanged(tbody, html);
      return;
    }

    if (state.bdTab === 'session') {
      $('col-primary').textContent = T.colSession;
      const list = [...(bd.sessions || [])]
        .sort((a, b) =>
          isCost
            ? (b.costUsd - a.costUsd) || (b.processedTokens - a.processedTokens)
            : (b.processedTokens - a.processedTokens) || (b.costUsd - a.costUsd)
        )
        .slice(0, 20);
      const html = list
        .map((s, idx) => {
          const share = isCost ? s.costShare : s.tokenShare;
          const color = familyColor(s.family);
          const sub = [s.workspaceLabel, friendlyModelName(s.topModel)].filter(Boolean).join(' · ');
          return `
            <tr class="bd-row clickable" data-session="${esc(s.sessionId)}">
              <td class="col-rank num">${idx + 1}</td>
              <td>
                <div class="primary-cell">
                  <div class="primary-title-row">
                    <span class="fam-dot" style="background:${color}"></span>
                    <span class="primary-name" title="${esc(s.title)}">${esc(s.title)}</span>
                  </div>
                  ${sub ? `<div class="primary-meta">${esc(sub)}</div>` : ''}
                  <div class="share-bar-bg"><div class="share-bar-fill" style="width:${Math.max(2, share * 100).toFixed(1)}%;background:${color}"></div></div>
                </div>
              </td>
              ${numCols(s.costUsd, s.processedTokens, share)}
            </tr>
          `;
        })
        .join('');
      setHtmlIfChanged(tbody, html);
      return;
    }

    $('col-primary').textContent = isHourly ? T.colHour : T.colDay;
    const rows = (bd.timeRows || []).filter((r) => r.records > 0 || r.processedTokens > 0);
    const html = rows
      .map((r, idx) => {
        const share = isCost ? r.costShare : r.tokenShare;
        return `
          <tr class="bd-row">
            <td class="col-rank num">${idx + 1}</td>
            <td>
              <div class="primary-cell">
                <span class="primary-name num">${esc(r.label)}</span>
                <div class="primary-meta num">${esc(T.sessCount(r.sessions))} · ${esc(T.callsCount(r.records))}</div>
                <div class="share-bar-bg"><div class="share-bar-fill" style="width:${Math.max(2, share * 100).toFixed(1)}%;background:var(--p-primary)"></div></div>
              </div>
            </td>
            ${numCols(r.costUsd, r.processedTokens, share)}
          </tr>
        `;
      })
      .join('');
    setHtmlIfChanged(tbody, html);
  }

  function renderUsage(scopedUsage) {
    const T = t();
    $('sec-usage-title').textContent = T.usageTitle;
    renderFxControl();

    renderScopeDropdown(scopedUsage?.scopes || [], scopedUsage?.scope);
    document.querySelectorAll('[data-period]').forEach((b) => {
      b.classList.toggle('on', b.dataset.period === state.usagePeriod);
    });
    $('metric-cost-btn').textContent = T.metricCost;
    $('metric-tokens-btn').textContent = T.metricTokens;
    document.querySelectorAll('[data-metric]').forEach((b) => {
      b.classList.toggle('on', b.dataset.metric === state.usageMetric);
    });

    const totals = scopedUsage?.totals || {};
    const hasData = (totals.records || 0) > 0 || (totals.processedTokens || 0) > 0;

    $('usage-content').classList.toggle('hidden', !hasData);
    $('usage-empty').classList.toggle('hidden', hasData);
    if (!hasData) {
      const sp = scopedUsage?.suggestedPeriod;
      if (sp?.period) {
        $('usage-empty').innerHTML = `
          <span>${esc(T.usageEmptyPeriod(state.usagePeriod))}</span>
          <button type="button" class="empty-jump-btn" data-period="${esc(sp.period)}">${esc(T.usageJumpPeriod(sp.period, fmtTok(sp.tokens || 0)))}</button>
        `;
      } else {
        $('usage-empty').textContent = T.usageEmpty;
      }
      return;
    }

    const totalInputTokens =
      (totals.uncachedInputTokens || 0) +
      (totals.cachedInputTokens || 0) +
      (totals.cacheCreationTokens || 0);
    const totalRecords = totals.records || 0;
    const avgCostUsd = totalRecords > 0 ? (totals.costUsd || 0) / totalRecords : 0;
    const grossCostUsd = (totals.costUsd || 0) + (totals.cacheSavingsUsd || 0);
    const savingsRatio = grossCostUsd > 0 ? (totals.cacheSavingsUsd || 0) / grossCostUsd : 0;

    $('usage-totals').innerHTML = `
      <div class="summary-col summary-tokens">
        <div class="sum-top">
          <span class="sum-top-main">
            <span class="sum-label">${esc(T.totTokens)}</span>
            <span class="sum-hero-val num">${esc(fmtTok(totals.processedTokens || 0))}</span>
          </span>
          <span class="sum-sub num">${esc(T.totMeta(totalRecords, totals.sessions || 0))}</span>
        </div>
        <div class="sum-inline-metrics num">
          <span class="sum-kv">${esc(T.totInput)} <strong>${esc(fmtTok(totalInputTokens))}</strong></span>
          <span class="sum-kv">${esc(T.totCache)} <strong>${esc(fmtTok(totals.cachedInputTokens || 0))}</strong> <span class="sum-tag">${esc(fmtPct(totals.cacheHitRate || 0))}</span></span>
          <span class="sum-kv">${esc(T.totOutput)} <strong>${esc(fmtTok(totals.outputTokens || 0))}</strong></span>
        </div>
      </div>

      <div class="summary-col summary-cost">
        <div class="sum-top">
          <span class="sum-top-main">
            <span class="sum-label">${esc(T.totSpend)}</span>
            <span class="sum-hero-val num">${esc(fmtMoney(totals.costUsd || 0))}</span>
          </span>
          <span class="sum-sub num">${esc(T.totPerCall(fmtMoney(avgCostUsd)))}</span>
        </div>
        <div class="sum-inline-metrics num">
          <span class="sum-kv savings">${esc(T.totSaved)} <strong>${esc(fmtMoney(totals.cacheSavingsUsd || 0))}</strong> <span class="sum-tag">${esc(T.totSavedRate(fmtPct(savingsRatio)))}</span></span>
        </div>
      </div>
    `;

    // Model Filter Chips: explicit "All" summary chip first + official dialog Model order
    const families = scopedUsage?.families || [];
    const activeFam = scopedUsage?.familyFilter || '';
    if (state.usageFamily && activeFam !== state.usageFamily) {
      state.usageFamily = activeFam;
    }

    const allChip = `
      <button type="button" class="fam-chip${!state.usageFamily ? ' active' : ''}" data-family="">
        <span>${esc(T.famAll)}</span>
      </button>
    `;
    const modelChips = families
      .map((f) => {
        const isActive = state.usageFamily === f.id;
        const isDimmed = Boolean(state.usageFamily && !isActive);
        return `
          <button type="button" class="fam-chip${isActive ? ' active' : ''}${isDimmed ? ' dimmed' : ''}" data-family="${esc(f.id)}" title="${esc(f.label)}">
            <span class="fam-dot" style="background:${familyColor(f.id, f.colorVar)}"></span>
            <span>${esc(shortChipLabel(f.label))}</span>
          </button>
        `;
      })
      .join('');

    setHtmlIfChanged($('family-chips'), allChip + modelChips);

    const timelineLen = scopedUsage?.timeline?.length || 0;
    if (state.hoverChartIdx != null && timelineLen > 0) {
      state.hoverChartIdx = Math.min(state.hoverChartIdx, timelineLen - 1);
    } else if (timelineLen === 0) {
      state.hoverChartIdx = null;
    }
    renderAreaChart(scopedUsage);
    if (state.hoverChartIdx != null && state.lastChartClientX != null) {
      updateChartTooltip(scopedUsage, state.lastChartClientX);
    }
    renderBreakdownTable(scopedUsage);
  }

  // ---------- Shareable Savings & Usage Card (Retina Canvas 2D) ----------
  function resolveCanvasHex(colorExpr, isDark) {
    const map = isDark
      ? {
          'var(--f-neon)': '#2dd4bf',
          'var(--f-carbon)': '#a78bfa',
          'var(--f-argon)': '#38bdf8',
          'var(--f-pro)': '#60a5fa',
          'var(--f-hydrogen)': '#34d399',
          'var(--f-flash)': '#fbbf24',
          'var(--f-claude)': '#fb923c',
          'var(--f-claude-2)': '#fb7185',
          'var(--f-gpt)': '#818cf8',
          'var(--f-other)': '#94a3b8',
        }
      : {
          'var(--f-neon)': '#0d9488',
          'var(--f-carbon)': '#7c3aed',
          'var(--f-argon)': '#0284c7',
          'var(--f-pro)': '#2563eb',
          'var(--f-hydrogen)': '#059669',
          'var(--f-flash)': '#d97706',
          'var(--f-claude)': '#ea580c',
          'var(--f-claude-2)': '#e11d48',
          'var(--f-gpt)': '#4f46e5',
          'var(--f-other)': '#64748b',
        };
    return map[colorExpr] || (isDark ? '#60a5fa' : '#2563eb');
  }

  function fillRoundRect(ctx, x, y, w, h, r) {
    const rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
  }

  function getActiveScopeDisplay(scopedUsage) {
    const scopes = scopedUsage?.scopes || [];
    const hit = scopes.find((s) => s.id === scopedUsage?.scope);
    return hit ? localizeScopeLabel(hit) : t().scopeAll;
  }

  function drawShareCardCanvas(canvas, scopedUsage) {
    const T = t();
    const isDark = document.documentElement.dataset.theme === 'dark';
    const totals = scopedUsage?.totals || {};
    const models = (scopedUsage?.breakdown?.models || []).slice(0, 4);
    const grossUsd = (totals.costUsd || 0) + (totals.cacheSavingsUsd || 0);
    const saveRatio = grossUsd > 0 ? (totals.cacheSavingsUsd || 0) / grossUsd : 0;
    const scopeLabel = getActiveScopeDisplay(scopedUsage);
    const periodLabel = (scopedUsage?.period || state.usagePeriod).toUpperCase();

    const W = 720;
    const H = 840;
    const dpr = 2;
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    const ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);

    const fontStack = '-apple-system, BlinkMacSystemFont, "SF Pro Display", "PingFang SC", "Microsoft YaHei", "Segoe UI", sans-serif';
    const bg = isDark ? '#14161a' : '#f7f8fa';
    const cardBg = isDark ? '#1c1f26' : '#ffffff';
    const subtleBg = isDark ? '#242832' : '#f1f3f6';
    const border = isDark ? 'rgba(255,255,255,0.09)' : 'rgba(15,23,42,0.08)';
    const fg = isDark ? '#f1f5f9' : '#111827';
    const fg2 = isDark ? '#cbd5e1' : '#374151';
    const muted = isDark ? '#94a3b8' : '#64748b';
    const ok = isDark ? '#34d399' : '#059669';
    const okBg = isDark ? 'rgba(52,211,153,0.14)' : 'rgba(5,150,105,0.10)';
    const blue = isDark ? '#60a5fa' : '#2563eb';

    // Outer background
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // Main card container
    const pad = 28;
    fillRoundRect(ctx, pad, pad, W - pad * 2, H - pad * 2, 24);
    ctx.fillStyle = cardBg;
    ctx.fill();
    ctx.strokeStyle = border;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Header: Logo + Brand + Scope/Period Pill
    const cx = pad + 32;
    let y = pad + 42;

    // Mini gauge icon
    ctx.save();
    ctx.translate(cx + 16, y + 4);
    ctx.lineCap = 'round';
    ctx.lineWidth = 3.2;
    ctx.strokeStyle = blue;
    ctx.beginPath();
    ctx.arc(0, 0, 12, Math.PI * 0.78, Math.PI * 2.22);
    ctx.stroke();
    ctx.strokeStyle = ok;
    ctx.beginPath();
    ctx.arc(0, 0, 12, -Math.PI * 0.5, Math.PI * 0.22);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, 2);
    ctx.lineTo(7, -6);
    ctx.strokeStyle = blue;
    ctx.lineWidth = 2.6;
    ctx.stroke();
    ctx.fillStyle = ok;
    ctx.beginPath();
    ctx.arc(0, 2, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.fillStyle = fg;
    ctx.font = `700 22px ${fontStack}`;
    ctx.fillText('AGY Pilot', cx + 40, y + 11);

    // Scope & period pill on right
    const badgeText = `${scopeLabel} · ${periodLabel}`;
    ctx.font = `500 15px ${fontStack}`;
    const bWidth = Math.min(280, ctx.measureText(badgeText).width + 26);
    const bx = W - pad - 32 - bWidth;
    fillRoundRect(ctx, bx, y - 13, bWidth, 32, 16);
    ctx.fillStyle = subtleBg;
    ctx.fill();
    ctx.fillStyle = fg2;
    ctx.textAlign = 'center';
    ctx.fillText(badgeText.slice(0, 26), bx + bWidth / 2, y + 8);
    ctx.textAlign = 'left';

    // Hero Savings Block
    y += 50;
    const heroH = 192;
    fillRoundRect(ctx, cx, y, W - (pad + 32) * 2, heroH, 18);
    ctx.fillStyle = okBg;
    ctx.fill();
    ctx.strokeStyle = isDark ? 'rgba(52,211,153,0.28)' : 'rgba(5,150,105,0.22)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.fillStyle = ok;
    ctx.font = `600 16px ${fontStack}`;
    ctx.fillText(T.shareHeroLabel, cx + 26, y + 40);

    // Saved percentage pill
    const pctTag = T.shareSavedPct(fmtPct(saveRatio));
    ctx.font = `700 15px ${fontStack}`;
    const pctW = ctx.measureText(pctTag).width + 24;
    const heroRight = W - pad - 32;
    fillRoundRect(ctx, heroRight - 24 - pctW, y + 20, pctW, 30, 15);
    ctx.fillStyle = ok;
    ctx.fill();
    ctx.fillStyle = isDark ? '#06281e' : '#ffffff';
    ctx.textAlign = 'center';
    ctx.fillText(pctTag, heroRight - 24 - pctW / 2, y + 40);
    ctx.textAlign = 'left';

    // Big Savings Value
    ctx.fillStyle = ok;
    ctx.font = `800 58px ${fontStack}`;
    ctx.fillText(fmtMoney(totals.cacheSavingsUsd || 0), cx + 24, y + 118);

    // Subline: API list vs Est spend
    ctx.fillStyle = fg2;
    ctx.font = `500 17px ${fontStack}`;
    ctx.fillText(
      T.shareOrigCost(fmtMoney(grossUsd), fmtMoney(totals.costUsd || 0)),
      cx + 26,
      y + 162
    );

    // 3 KPI Columns
    y += heroH + 22;
    const innerW = W - (pad + 32) * 2;
    const colGap = 14;
    const colW = (innerW - colGap * 2) / 3;
    const kpis = [
      { label: T.shareStatTokens, val: fmtTok(totals.processedTokens || 0) },
      { label: T.shareStatCache, val: fmtPct(totals.cacheHitRate || 0) },
      { label: T.shareStatCalls, val: `${totals.records || 0} / ${totals.sessions || 0}` },
    ];
    kpis.forEach((k, i) => {
      const kx = cx + i * (colW + colGap);
      fillRoundRect(ctx, kx, y, colW, 88, 14);
      ctx.fillStyle = subtleBg;
      ctx.fill();
      ctx.fillStyle = muted;
      ctx.font = `500 14px ${fontStack}`;
      ctx.fillText(k.label, kx + 18, y + 30);
      ctx.fillStyle = fg;
      ctx.font = `700 26px ${fontStack}`;
      ctx.fillText(k.val, kx + 18, y + 66);
    });

    // Top Models Breakdown
    y += 126;
    ctx.fillStyle = fg;
    ctx.font = `600 17px ${fontStack}`;
    ctx.fillText(T.shareTopModels, cx, y);
    y += 22;

    const maxShare = Math.max(0.01, ...models.map((m) => m.tokenShare || 0));
    models.forEach((m) => {
      const col = resolveCanvasHex(familyColor(m.family), isDark);
      const name = friendlyModelName(m.model);
      const valStr = `${fmtTok(m.processedTokens)} · ${fmtMoney(m.costUsd)}`;

      // Dot + name
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(cx + 6, y + 14, 5, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = fg;
      ctx.font = `500 16px ${fontStack}`;
      ctx.fillText(name, cx + 20, y + 19);

      ctx.fillStyle = fg2;
      ctx.font = `600 15px ${fontStack}`;
      ctx.textAlign = 'right';
      ctx.fillText(valStr, cx + innerW, y + 19);
      ctx.textAlign = 'left';

      // Progress bar
      const barY = y + 32;
      fillRoundRect(ctx, cx, barY, innerW, 8, 4);
      ctx.fillStyle = subtleBg;
      ctx.fill();
      const fillW = Math.max(12, ((m.tokenShare || 0) / maxShare) * innerW);
      fillRoundRect(ctx, cx, barY, fillW, 8, 4);
      ctx.fillStyle = col;
      ctx.fill();

      y += 62;
    });

    // Footer divider & attribution
    const footY = H - pad - 34;
    ctx.strokeStyle = border;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx, footY - 26);
    ctx.lineTo(cx + innerW, footY - 26);
    ctx.stroke();

    ctx.fillStyle = muted;
    ctx.font = `500 14px ${fontStack}`;
    ctx.fillText(T.shareFooter, cx, footY);
  }

  function showShareFeedback(text, error = false) {
    clearTimeout(state.shareFeedbackTimer);
    state.shareFeedback = { text, error };
    const el = $('share-feedback');
    if (el) {
      el.textContent = text;
      el.className = `share-feedback${error ? ' error' : ''}`;
    }
    state.shareFeedbackTimer = setTimeout(() => {
      state.shareFeedback = null;
      if (el) el.classList.add('hidden');
    }, 3500);
  }

  function renderShareModal() {
    const modal = $('share-modal');
    if (!modal) return;
    modal.classList.toggle('hidden', !state.shareOpen);
    if (!state.shareOpen) return;

    const T = t();
    $('share-modal-title').textContent = T.shareModalTitle;
    $('share-copy-img').textContent = T.shareCopyImg;
    $('share-download-img').textContent = T.shareSaveImg;
    $('share-copy-text').textContent = T.shareCopyText;
    if (state.data?.scopedUsage) {
      drawShareCardCanvas($('share-canvas'), state.data.scopedUsage);
    }
  }

  function triggerCanvasDownload(canvas) {
    try {
      const a = document.createElement('a');
      a.href = canvas.toDataURL('image/png');
      a.download = `agy-pilot-${state.usagePeriod}.png`;
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      a.remove();
      return true;
    } catch {
      return false;
    }
  }

  async function handleShareCopyImg() {
    const T = t();
    const canvas = $('share-canvas');
    if (!canvas) return;
    try {
      const blob = await new Promise((res) => canvas.toBlob(res, 'image/png'));
      if (blob && navigator.clipboard?.write && typeof ClipboardItem !== 'undefined') {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        showShareFeedback(T.shareCopiedImg);
        return;
      }
    } catch {
      // fall through to automatic PNG download
    }
    triggerCanvasDownload(canvas);
    showShareFeedback(T.shareSavedFallback);
  }

  function handleShareDownloadImg() {
    const canvas = $('share-canvas');
    if (!canvas) return;
    triggerCanvasDownload(canvas);
    showShareFeedback(t().shareSavedImg);
  }

  async function handleShareCopyText() {
    const T = t();
    const su = state.data?.scopedUsage;
    const totals = su?.totals || {};
    const grossUsd = (totals.costUsd || 0) + (totals.cacheSavingsUsd || 0);
    const saveRatio = grossUsd > 0 ? (totals.cacheSavingsUsd || 0) / grossUsd : 0;
    const topModels = (su?.breakdown?.models || [])
      .slice(0, 3)
      .map((m) => `${friendlyModelName(m.model)} (${fmtTok(m.processedTokens)})`)
      .join(' / ');
    const period = (su?.period || state.usagePeriod).toUpperCase();
    const text =
      state.lang === 'zh'
        ? `【AGY Pilot · ${period} AI 算力战报】\n总处理 Token：${fmtTok(totals.processedTokens || 0)}（缓存命中 ${fmtPct(totals.cacheHitRate || 0)}）\nAPI 原价 ${fmtMoney(grossUsd)} → 折算仅 ${fmtMoney(totals.costUsd || 0)}，靠缓存狂省 ${fmtMoney(totals.cacheSavingsUsd || 0)}（省 ${fmtPct(saveRatio)}）！${topModels ? `\n主力模型：${topModels}` : ''}`
        : `[AGY Pilot · ${period} AI Usage Summary]\nTotal Tokens: ${fmtTok(totals.processedTokens || 0)} (Cache hit ${fmtPct(totals.cacheHitRate || 0)})\nAPI list ${fmtMoney(grossUsd)} -> Est. ${fmtMoney(totals.costUsd || 0)} — Saved ${fmtMoney(totals.cacheSavingsUsd || 0)} (${fmtPct(saveRatio)}) via prompt cache!${topModels ? `\nTop models: ${topModels}` : ''}`;
    await copyTextSafe(text);
    showShareFeedback(T.shareCopiedText);
  }

  function syncHostTabTitle(snap) {
    if (!window.sidecar?.ui?.setTabTitle) return;
    let nextTitle = 'AGY Pilot';
    if (snap?.found && Number.isFinite(Number(snap.usedPercent))) {
      const pct = Math.round(Number(snap.usedPercent));
      nextTitle = pct >= 80 ? `AGY Pilot · ${pct}%!` : `AGY Pilot · ${pct}%`;
    }
    if (nextTitle !== state.lastTabTitle) {
      state.lastTabTitle = nextTitle;
      try {
        window.sidecar.ui.setTabTitle(nextTitle);
      } catch {}
    }
  }

  function renderAll() {
    renderHeaderControls();
    renderActionBar(state.data?.contextSnap);
    if (!state.data) return;

    $('loading').classList.add('hidden');
    $('load-error')?.classList.add('hidden');
    $('dashboard').classList.remove('hidden');
    $('live-dot').classList.remove('error');
    $('live-dot').classList.toggle('stale', Boolean(state.data.quotas?.stale));

    renderQuotas(state.data.quotas);
    renderContext(state.data.contextSnap, state.data.advisor);
    renderUsage(state.data.scopedUsage);
    syncHostTabTitle(state.data.contextSnap);
    if (state.shareOpen) renderShareModal();
  }

  function showLoadError(detail = '') {
    if (state.data) return;
    const T = t();
    $('loading')?.classList.add('hidden');
    const errEl = $('load-error');
    if (errEl) {
      $('load-error-msg').textContent = detail ? `${T.loadErrorMsg} (${detail})` : T.loadErrorMsg;
      $('load-retry-btn').textContent = T.retryBtn;
      errEl.classList.remove('hidden');
    }
    $('live-dot')?.classList.add('error');
  }

  // ---------- Polling ----------
  async function poll(force = false, forceQuota = false, autoPeriod = false, backgroundPoll = false) {
    const conv = resolveConvId() || state.fallbackConvId || '';
    const qs = new URLSearchParams();
    if (conv) qs.set('conversationId', conv);
    if (state.workspaces.length) qs.set('workspaces', state.workspaces.join('|'));
    qs.set('usageScope', state.usageScope);
    qs.set('usagePeriod', state.usagePeriod);
    if (autoPeriod) qs.set('autoPeriod', '1');
    if (state.usageFamily) qs.set('usageFamily', state.usageFamily);
    qs.set('cnyPerUsd', String(state.fxRate));
    qs.set('tz', state.timeZone);
    if (forceQuota) qs.set('forceQuota', '1');
    if (!force && state.etag) qs.set('etag', state.etag);

    try {
      const f = window.sidecar?.fetch ? window.sidecar.fetch.bind(window.sidecar) : fetch;
      const init = backgroundPoll
        ? { method: 'GET', headers: { 'X-Sidecar-Background-Poll': '1' } }
        : { method: 'GET' };
      const res = await f(`/api/pilot?${qs.toString()}`, init);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const payload = await res.json();
      if (payload.unchanged) return;
      if (payload.usagePeriod && payload.usagePeriod !== state.usagePeriod) {
        state.usagePeriod = payload.usagePeriod;
        savePref('usagePeriod', state.usagePeriod, 'agy_pilot_v3_period');
      }
      state.etag = payload.etag || '';
      state.data = payload;
      renderAll();
    } catch (err) {
      if (!state.data) {
        showLoadError(err?.message || '');
      }
    }
  }

  function schedulePoll() {
    clearTimeout(state.timer);
    const delay = document.hidden
      ? (isRemoteHost() ? REMOTE_HIDDEN_POLL_MS : HIDDEN_POLL_MS)
      : (isRemoteHost() ? REMOTE_POLL_MS : POLL_MS);
    state.timer = setTimeout(async () => {
      await poll(false, false, false, true);
      schedulePoll();
    }, delay);
  }

  // ---------- Actions ----------
  function showToast(text, error = false, autoHideMs = 5500) {
    clearTimeout(state.toastTimer);
    state.toast = { text, error };
    renderActionBar(state.data?.contextSnap);
    if (autoHideMs > 0) {
      state.toastTimer = setTimeout(() => {
        state.toast = null;
        renderActionBar(state.data?.contextSnap);
      }, autoHideMs);
    }
  }

  async function apiPost(path, body) {
    const f = window.sidecar?.fetch ? window.sidecar.fetch.bind(window.sidecar) : fetch;
    const res = await f(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const json = await res.json();
    if (!res.ok || !json.ok) {
      throw new Error(json?.error || `HTTP ${res.status}`);
    }
    return json;
  }

  async function handleCopyCompact() {
    const T = t();
    const ok = await copyTextSafe('/compact');
    showToast(ok ? T.toastCompactOk : T.toastCompactFail, !ok);
  }

  async function handleNewBlankChat() {
    const T = t();
    const convId = window.sidecar?.conversationId || state.data?.conversationId || state.fallbackConvId;
    state.busy = true;
    state.blankBusy = true;
    renderActionBar(state.data?.contextSnap);
    try {
      const res = await apiPost('/api/action/new-blank', { conversationId: convId });
      showToast(T.toastBlankDone);
      if (res.newConversationId && window.sidecar?.ui?.toggleConversation) {
        window.sidecar.ui.toggleConversation(res.newConversationId, { focus: true });
      }
    } catch (err) {
      showToast(err.message, true);
    } finally {
      state.busy = false;
      state.blankBusy = false;
      renderActionBar(state.data?.contextSnap);
    }
  }

  async function handleAiHandoff(fastRequested = false) {
    const T = t();
    const convId = window.sidecar?.conversationId || state.data?.conversationId || state.fallbackConvId;
    state.busy = true;
    state.handoffElapsed = fastRequested ? 'fast' : 0;
    renderActionBar(state.data?.contextSnap);

    try {
      const res = await apiPost('/api/action/handoff', {
        conversationId: convId,
        mode: fastRequested ? 'fast' : 'ai',
        lang: state.lang,
      });
      if (res.status === 'done' && res.newConversationId) {
        state.busy = false;
        state.handoffElapsed = null;
        const msg = res.fallback
          ? T.toastHandoffFallback
          : fastRequested || res.mode === 'fast'
            ? T.toastHandoffFastDone
            : T.toastHandoffDone;
        showToast(msg);
        window.sidecar?.ui?.toggleConversation?.(res.newConversationId, { focus: true });
        return;
      }
      if (res.status === 'pending' && res.jobId) {
        const started = Date.now();
        const pollJob = async () => {
          state.handoffElapsed = Math.max(1, Math.round((Date.now() - started) / 1000));
          renderActionBar(state.data?.contextSnap);

          const f = window.sidecar?.fetch ? window.sidecar.fetch.bind(window.sidecar) : fetch;
          const stRes = await f(`/api/action/handoff-status?jobId=${encodeURIComponent(res.jobId)}`);
          const st = await stRes.json();
          if (st.status === 'done' && st.newConversationId) {
            state.busy = false;
            state.handoffElapsed = null;
            showToast(st.fallback ? T.toastHandoffFallback : T.toastHandoffDone);
            window.sidecar?.ui?.toggleConversation?.(st.newConversationId, { focus: true });
            return;
          }
          if (st.status === 'timeout' || st.status === 'error' || st.status === 'not_found') {
            state.busy = false;
            state.handoffElapsed = null;
            showToast(st.error || st.status, true);
            return;
          }
          setTimeout(pollJob, 1500);
        };
        setTimeout(pollJob, 1500);
        return;
      }
    } catch (err) {
      showToast(err.message, true);
    }
    state.busy = false;
    state.handoffElapsed = null;
    renderActionBar(state.data?.contextSnap);
  }

  async function handleSyncRates() {
    if (state.syncRatesBusy) return;
    const T = t();
    state.syncRatesBusy = true;
    renderFxControl();
    try {
      const res = await apiPost('/api/action/sync-rates', {});
      showToast(res.updated ? T.toastSyncRatesOk : T.toastSyncRatesFail, !res.updated);
      if (res.updated) {
        state.etag = '';
        await poll(true, false);
      }
    } catch {
      showToast(T.toastSyncRatesFail, true);
    } finally {
      state.syncRatesBusy = false;
      renderFxControl();
    }
  }

  function applyFxValue(rawVal) {
    const n = Number(rawVal);
    if (Number.isFinite(n) && n >= 0.1 && n <= 100) {
      state.fxRate = Math.round(n * 10000) / 10000;
      savePref('fxRate', state.fxRate, 'agy_pilot_fx');
    }
    state.fxEditing = false;
    renderAll();
    state.etag = '';
    poll(true, false);
  }

  // ---------- Event Listeners ----------
  $('load-retry-btn')?.addEventListener('click', async () => {
    $('load-error')?.classList.add('hidden');
    $('loading')?.classList.remove('hidden');
    state.etag = '';
    await poll(true, true, !state.hasStoredPeriod);
  });

  $('refresh-btn').addEventListener('click', async () => {
    $('refresh-btn').classList.add('spinning');
    state.etag = '';
    await poll(true, true);
    setTimeout(() => $('refresh-btn').classList.remove('spinning'), 350);
  });

  $('help-btn').addEventListener('click', (e) => {
    e.stopPropagation();
    state.helpOpen = !state.helpOpen;
    renderHeaderControls();
  });

  $('share-card-btn')?.addEventListener('click', () => {
    state.shareOpen = true;
    renderShareModal();
  });
  $('share-close')?.addEventListener('click', () => {
    state.shareOpen = false;
    renderShareModal();
  });
  $('share-modal')?.addEventListener('click', (e) => {
    if (e.target === $('share-modal')) {
      state.shareOpen = false;
      renderShareModal();
    }
  });
  $('share-copy-img')?.addEventListener('click', handleShareCopyImg);
  $('share-download-img')?.addEventListener('click', handleShareDownloadImg);
  $('share-copy-text')?.addEventListener('click', handleShareCopyText);

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (state.shareOpen) {
        state.shareOpen = false;
        renderShareModal();
      } else if (state.helpOpen) {
        state.helpOpen = false;
        renderHeaderControls();
      }
    }
  });

  $('btn-handoff-primary').addEventListener('click', (e) => {
    if (!state.busy) handleAiHandoff(Boolean(e.altKey || e.shiftKey));
  });

  $('btn-new-blank').addEventListener('click', () => {
    if (!state.busy) handleNewBlankChat();
  });

  $('btn-compact').addEventListener('click', handleCopyCompact);

  const actionBarEl = document.querySelector('.action-bar-3');
  actionBarEl.addEventListener('pointerover', (e) => {
    const btn = e.target.closest('[data-hint-key]');
    const k = btn ? btn.dataset.hintKey : null;
    if (k !== state.hoverAction) {
      state.hoverAction = k;
      renderActionBar(state.data?.contextSnap);
    }
  });
  actionBarEl.addEventListener('pointerleave', () => {
    if (state.hoverAction !== null) {
      state.hoverAction = null;
      renderActionBar(state.data?.contextSnap);
    }
  });
  actionBarEl.addEventListener('focusin', (e) => {
    const btn = e.target.closest('[data-hint-key]');
    if (btn && btn.dataset.hintKey !== state.hoverAction) {
      state.hoverAction = btn.dataset.hintKey;
      renderActionBar(state.data?.contextSnap);
    }
  });
  actionBarEl.addEventListener('focusout', () => {
    if (state.hoverAction !== null) {
      state.hoverAction = null;
      renderActionBar(state.data?.contextSnap);
    }
  });

  $('scope-select').addEventListener('change', (e) => {
    const val = e.target.value || 'auto';
    state.usageScope = val;
    savePref('usageScope', val, 'agy_pilot_v3_scope');
    state.usageFamily = '';
    state.etag = '';
    poll(true, false, true);
  });

  $('fx-trigger').addEventListener('click', () => {
    state.fxEditing = true;
    renderFxControl();
    const inp = $('fx-input');
    inp.value = String(state.fxRate);
    inp.focus();
    inp.select();
  });

  $('fx-save').addEventListener('click', () => applyFxValue($('fx-input').value));
  $('fx-reset').addEventListener('click', () => applyFxValue(DEFAULT_FX));
  $('fx-sync')?.addEventListener('click', handleSyncRates);
  $('fx-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') applyFxValue(e.target.value);
    if (e.key === 'Escape') {
      state.fxEditing = false;
      renderFxControl();
    }
  });

  // Hover linkage for Context bar, grid, and rows
  const ctxSection = document.querySelector('.context-band');
  ctxSection.addEventListener('pointerover', (e) => {
    const el = e.target.closest('[data-cat]');
    const k = el ? el.dataset.cat : null;
    if (k !== state.hoverCat) {
      state.hoverCat = k;
      applyCatHover();
    }
  });
  ctxSection.addEventListener('pointerleave', () => {
    if (state.hoverCat !== null) {
      state.hoverCat = null;
      applyCatHover();
    }
  });

  // Chart hover interaction
  const chartStage = $('chart-stage');
  chartStage.addEventListener('pointermove', (e) => {
    const timeline = state.data?.scopedUsage?.timeline || [];
    if (timeline.length === 0) return;
    state.lastChartClientX = e.clientX;
    const rect = chartStage.getBoundingClientRect();
    const frac = Math.max(0, Math.min(1, (e.clientX - rect.left - 34) / Math.max(1, rect.width - 42)));
    const idx = Math.round(frac * (timeline.length - 1));
    if (idx !== state.hoverChartIdx) {
      state.hoverChartIdx = idx;
      renderAreaChart(state.data.scopedUsage);
    }
    updateChartTooltip(state.data.scopedUsage, e.clientX);
  });
  chartStage.addEventListener('pointerleave', () => {
    state.lastChartClientX = null;
    if (state.hoverChartIdx !== null) {
      state.hoverChartIdx = null;
      if (state.data?.scopedUsage) renderAreaChart(state.data.scopedUsage);
    }
    $('chart-tooltip').classList.add('hidden');
  });

  document.addEventListener('click', (e) => {
    if (state.helpOpen && !e.target.closest('.help-wrap')) {
      state.helpOpen = false;
      renderHeaderControls();
    }

    const catTipBtn = e.target.closest('[data-cat-tip]');
    if (catTipBtn) {
      e.stopPropagation();
      const k = catTipBtn.dataset.catTip;
      state.openCatTip = state.openCatTip === k ? null : k;
      if (state.data) renderContext(state.data.contextSnap, state.data.advisor);
      return;
    }
    if (state.openCatTip && !e.target.closest('.cat-tip-box')) {
      state.openCatTip = null;
      if (state.data) renderContext(state.data.contextSnap, state.data.advisor);
    }

    const curBtn = e.target.closest('[data-currency]');
    if (curBtn) {
      state.currency = curBtn.dataset.currency;
      savePref('currency', state.currency, 'agy_pilot_currency');
      state.fxEditing = false;
      renderAll();
      return;
    }

    const langBtn = e.target.closest('[data-lang]');
    if (langBtn) {
      state.lang = langBtn.dataset.lang;
      savePref('lang', state.lang, 'agy_pilot_lang');
      renderAll();
      return;
    }

    const ctxBtn = e.target.closest('[data-ctxview]');
    if (ctxBtn) {
      state.ctxView = ctxBtn.dataset.ctxview;
      savePref('ctxView', state.ctxView, 'agy_pilot_ctxview');
      if (state.data) renderContext(state.data.contextSnap, state.data.advisor);
      return;
    }

    const periodBtn = e.target.closest('[data-period]');
    if (periodBtn) {
      state.usagePeriod = periodBtn.dataset.period;
      state.hasStoredPeriod = true;
      savePref('usagePeriod', state.usagePeriod, 'agy_pilot_v3_period');
      state.etag = '';
      poll(true, false);
      return;
    }

    const metricBtn = e.target.closest('[data-metric]');
    if (metricBtn) {
      state.usageMetric = metricBtn.dataset.metric;
      savePref('usageMetric', state.usageMetric, 'agy_pilot_v3_metric');
      if (state.data) renderUsage(state.data.scopedUsage);
      return;
    }

    const famBtn = e.target.closest('[data-family]');
    if (famBtn) {
      const fId = famBtn.dataset.family;
      state.usageFamily = !fId ? '' : (state.usageFamily === fId ? '' : fId);
      state.etag = '';
      poll(true, false);
      return;
    }

    const bdTabBtn = e.target.closest('[data-bdtab]');
    if (bdTabBtn) {
      state.bdTab = bdTabBtn.dataset.bdtab;
      savePref('bdTab', state.bdTab, 'agy_pilot_bd_tab');
      if (state.data) renderBreakdownTable(state.data.scopedUsage);
      return;
    }

    const toggleModelRow = e.target.closest('[data-toggle-model]');
    if (toggleModelRow) {
      const m = toggleModelRow.dataset.toggleModel;
      if (state.expandedModels.has(m)) state.expandedModels.delete(m);
      else state.expandedModels.add(m);
      if (state.data) renderBreakdownTable(state.data.scopedUsage);
      return;
    }

    const pickScopeRow = e.target.closest('[data-pick-scope]');
    if (pickScopeRow) {
      state.usageScope = pickScopeRow.dataset.pickScope;
      savePref('usageScope', state.usageScope, 'agy_pilot_v3_scope');
      state.bdTab = 'model';
      savePref('bdTab', 'model', 'agy_pilot_bd_tab');
      state.usageFamily = '';
      state.etag = '';
      poll(true, false, true);
      return;
    }

    const openBtn = e.target.closest('[data-open-file]');
    if (openBtn) {
      const uri = state.data?.contextSnap?.allowedFiles?.[openBtn.dataset.openFile];
      if (uri) window.sidecar?.ui?.toggleAuxPane?.({ tabType: 'fileView', uri });
      return;
    }

    const sessBtn = e.target.closest('[data-session]');
    if (sessBtn) {
      const cid = sessBtn.dataset.session;
      if (cid) window.sidecar?.ui?.toggleConversation?.(cid, { focus: true });
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) poll(false, false);
    schedulePoll();
  });

  if (window.sidecar?.onWorkspaceChange) {
    window.sidecar.onWorkspaceChange((uris) => {
      state.workspaces = Array.isArray(uris) ? uris : [];
      state.etag = '';
      poll(true, false);
    });
  }

  async function hydrateBackendPrefs() {
    try {
      const f = window.sidecar?.fetch ? window.sidecar.fetch.bind(window.sidecar) : fetch;
      const res = await f('/api/prefs', { method: 'GET' });
      if (!res.ok) return;
      const json = await res.json();
      const p = json?.prefs;
      if (!p || typeof p !== 'object') return;
      if (!lsGet('agy_pilot_lang') && (p.lang === 'zh' || p.lang === 'en')) state.lang = p.lang;
      if (!lsGet('agy_pilot_currency') && (p.currency === 'cny' || p.currency === 'usd')) state.currency = p.currency;
      if (!lsGet('agy_pilot_fx') && Number.isFinite(Number(p.fxRate))) state.fxRate = Number(p.fxRate);
      if (!lsGet('agy_pilot_ctxview') && (p.ctxView === 'bar' || p.ctxView === 'grid')) state.ctxView = p.ctxView;
      if (!lsGet('agy_pilot_v3_scope') && typeof p.usageScope === 'string' && p.usageScope) state.usageScope = p.usageScope;
      if (!lsGet('agy_pilot_v3_period') && ['24h', '7d', '30d', '90d'].includes(p.usagePeriod)) {
        state.usagePeriod = p.usagePeriod;
        state.hasStoredPeriod = true;
      }
      if (!lsGet('agy_pilot_v3_metric') && (p.usageMetric === 'tokens' || p.usageMetric === 'cost')) state.usageMetric = p.usageMetric;
      if (!lsGet('agy_pilot_bd_tab') && ['model', 'project', 'session', 'time'].includes(p.bdTab)) state.bdTab = p.bdTab;
    } catch {
      // fall back to defaults cleanly
    }
  }

  (async () => {
    renderHeaderControls();
    renderActionBar(null);
    const wsPromise = window.sidecar?.getWorkspaceUris
      ? Promise.race([
          window.sidecar.getWorkspaceUris().catch(() => []),
          new Promise((resolve) => setTimeout(() => resolve([]), 500)),
        ])
      : Promise.resolve([]);
    const [ws] = await Promise.all([wsPromise, hydrateBackendPrefs()]);
    if (Array.isArray(ws)) state.workspaces = ws;
    renderHeaderControls();
    await poll(true, false, !state.hasStoredPeriod);
    schedulePoll();
  })();
})();
