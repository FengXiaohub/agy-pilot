<div align="center">
  <img src="assets/logo.svg" width="64" height="64" alt="AGY Pilot Logo" />
  <h1>AGY Pilot</h1>
  <p>
    <strong>Native Session, Quota &amp; Cost Copilot for Google Antigravity 2.0</strong><br/>
    面向 Antigravity 2.0 桌面端的零注入原生「配额 · 上下文 · 消费领航员」插件
  </p>
  <p>
    <a href="https://github.com/FengXiaohub/agy-pilot/releases"><img src="https://img.shields.io/github/v/release/FengXiaohub/agy-pilot?style=flat-square&color=2563eb" alt="Release" /></a>
    <img src="https://img.shields.io/badge/Antigravity-2.0%2B-10b981?style=flat-square" alt="Antigravity 2.0+" />
    <img src="https://img.shields.io/badge/Zero_CDP-Sandboxed_Sidecar-0d9488?style=flat-square" alt="Zero CDP" />
    <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-64748b?style=flat-square" alt="MIT License" /></a>
  </p>
</div>

---

**AGY Pilot** brings **live 5H & 7D model quotas**, **real-time context window headroom**, **smart one-click session handoff**, and **project-scoped Token & RMB/USD usage analytics** into a single restrained native side-pane inside Antigravity 2.0 — with **zero CDP injection**, **zero `app.asar` patching**, and **zero extra LLM token overhead** during monitoring.

**AGY Pilot** 将 **5 小时 / 7 天实时配额监控**、**上下文水位与构成拆解**、**一键交接 / 0 Token 开新窗 / `/compact` 快捷操作** 以及 **按项目聚合的 Token 与人民币/美元消费统计** 合一呈现在 Antigravity 右侧原生面板中——**0 CDP 注入、0 客户端破拆、日常监控 0 额外 Token 消耗**。

## Preview / 真实界面预览

<table>
  <tr>
    <th width="50%">中文 · 浅色主题 · ¥ 人民币</th>
    <th width="50%">English · Dark Theme · $ USD</th>
  </tr>
  <tr>
    <td><img src="assets/preview-zh-light.png" alt="AGY Pilot Light Mode (Chinese / RMB)" /></td>
    <td><img src="assets/preview-en-dark.png" alt="AGY Pilot Dark Mode (English / USD)" /></td>
  </tr>
</table>

---

## Highlights / 核心特性

### 1. Minimalist 5H & 7D Live Quotas · 极简实时配额双条
- Reads `RetrieveUserQuotaSummary` directly over Antigravity's local loopback service (`127.0.0.1`).
- Displays **Gemini** and **Claude & GPT** short-term (5H, top bar) and weekly (7D, bottom bar) pools with weekday reset times (`Today 14:18` / `Fri 11:48`) and automatic weekly-cap lock detection.

### 2. Deterministic Context Health & Plain-Language Breakdown · 上下文水位与构成解读
- Automatically detects the active model's real context limit recorded by Antigravity (e.g., **512K** on Gemini 4 series, **256K** on Flash, **840K** on Claude 5.5).
- Shows exact remaining token headroom (`162k free` / `Near limit · 80.9k left`), turn-over-turn delta (`+16.4k`), prompt cache hit rate, and an internal `80%` threshold marker.
- Breaks context into **Tool & File Outputs**, **Chat & Reasoning**, **Rules & Skills**, and **Compacted History** with interactive bar/grid hover highlighting, inline `?` plain-language explainers, and expandable drill-downs (heaviest tool calls, loaded rules/skills with one-click file open, and turn growth sparkline).

### 3. Context-Aware 3-Button Session Bar · 智能推荐三按钮操作栏
- **Handoff & New (`写交接切新窗`)**: Prompts the active agent to write a structured handoff summary, then automatically creates and focuses a fresh linked conversation in the same project.
- **0-Tok New (`0 Token 开新窗`)**: Calls official `ConversationService/CreateConversation` without an initial prompt — opening a clean, idle conversation in the current project at **true 0 token cost** with zero old context carried over.
- **Copy `/compact` (`复制 /compact`)**: One-click copy for instant in-place history compression.
- Dynamically applies a soft low-opacity highlight to the most appropriate action based on current context fullness (`<60%` → `0-Tok New`, `60%–79%` → `Copy /compact`, `≥80%` → `Handoff & New`) with live contextual "Why this action" guidance underneath.

### 4. Project-Scoped Usage & Dynamic Official Model Order · 项目级消费统计与官方模型同步
- **Defaults to Current Project · 24h · Tokens** so the smooth multi-series spline chart immediately reveals meaningful activity waves across sessions; filterable by **any Antigravity Project** (including projects with scheduled automation sidecars), **This Chat**, **All Usage**, or **Desktop / CLI / IDE** across `24h / 7d / 30d / 90d`.
- **Zero Hardcoded Model Lists**: Dynamically syncs `GetCascadeModelConfigData` from the local Language Server to match the exact model names, IDs, and display order of Antigravity's own Model selector — automatically adapting as new models ship.
- Instant **`中 / EN`** language toggle and **`¥ / $`** currency toggle with an inline editable USD→CNY exchange rate (default `1 USD = ¥6.65`, persisted locally).

---

## Security & Architecture / 安全边界

- **100% Official Sidecar Sandbox**: Runs inside Antigravity's native `sidecar_sdk` isolated webview `iframe`, automatically inheriting host light/dark CSS tokens.
- **Zero Client Tampering**: Never touches `DevToolsActivePort`, CDP, or `app.asar`; survives every Antigravity app update cleanly.
- **Read-Only Telemetry**: Conversation SQLite databases and transcript logs are opened strictly read-only (`node:sqlite` `readOnly: true`). No external telemetry or analytics calls; optional LiteLLM rate-table refresh caches locally for 24h with built-in offline rates.

---

## Installation / 安装使用

### Requirements
- macOS / Linux with **Google Antigravity 2.0+** (`agy` CLI available) and Node.js 22.5+ (for built-in `node:sqlite`).

### Option A: Clone & Install (Recommended)

```bash
git clone https://github.com/FengXiaohub/agy-pilot.git
cd agy-pilot
./scripts/install.sh
```

### Option B: Install from Release Archive

Download `agy-pilot-v1.2.2.zip` from [Releases](https://github.com/FengXiaohub/agy-pilot/releases), unzip, and run:

```bash
./scripts/install.sh
```

### Opening in Antigravity
1. In the right auxiliary side pane of Antigravity, click **`+`** (or press `Cmd+T` / `Ctrl+T`) and select **AGY Pilot** (or ask the agent `"Open AGY Pilot"`).
2. Right-click the **AGY Pilot** tab and choose **Pin Tab** to keep it docked across conversations.

---

## Maintainer Release Workflow / 版本发布脚本

Repository updates and GitHub releases are automated via `./scripts/release.sh`:

```bash
# Syncs version across manifests, runs syntax & privacy checks,
# validates via `agy plugin validate --strict`, builds zip, tags, and publishes GitHub Release:
./scripts/release.sh 1.2.3 "Release notes summary"
```

## License

[MIT](LICENSE)
