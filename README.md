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
    <img src="https://img.shields.io/badge/macOS_%7C_Windows_%7C_Linux-3b82f6?style=flat-square" alt="Cross-platform" />
    <img src="https://img.shields.io/badge/Zero_CDP-100%25_Offline_Local-0d9488?style=flat-square" alt="Zero CDP" />
    <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-64748b?style=flat-square" alt="MIT License" /></a>
  </p>
</div>

---

**AGY Pilot** brings **live `5h` / `7d` model quotas**, **real-time context window headroom & MCP/Rule/Skill footprint**, **resilient one-click session handoff**, and **project-scoped Token & RMB/USD usage analytics with a Retina shareable savings card** into a single restrained native side-pane inside Antigravity 2.0 — with **zero CDP injection**, **zero unsolicited external network calls**, and **zero extra LLM token overhead** during monitoring.

**AGY Pilot** 将 **`5h` / `7d` 实时配额双条**、**上下文水位与工具/MCP/规则/技能构成拆解**、**一键交接（含 0 Token 极速冷交接自动兜底）/ 0 Token 开新窗 / `/compact` 快捷操作** 以及 **按项目聚合的 Token 与人民币/美元消费统计 & 高清省钱战报卡** 合一呈现在 Antigravity 右侧原生面板中——**0 CDP 注入、0 客户端破拆、默认 100% 纯本地离线零外联**。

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

## Quick Install / 快速安装（macOS · Windows · Linux）

### Option 1: One-Prompt AI Install（懒人一句话安装，零终端门槛）

直接复制下面这句话发送给 **Antigravity** 对话框，让 AI 自己帮你下载、安装并弹出启用入口：

```text
请帮我把 https://github.com/FengXiaohub/agy-pilot 克隆到本地并运行 node scripts/install.mjs 安装插件，装好后把启用和打开 AGY Pilot 面板的快捷链接发给我。
```

### Option 2: Cross-Platform CLI Install（跨平台终端安装）

Requires **Google Antigravity 2.0+** and **Node.js 22.5+** (for built-in `node:sqlite`, zero npm dependencies).

```bash
git clone https://github.com/FengXiaohub/agy-pilot.git
cd agy-pilot
node scripts/install.mjs
```

> Platform shortcuts: macOS / Linux can also run `./scripts/install.sh`; Windows PowerShell can run `.\scripts\install.ps1`.

### Option 3: Install from Release Archive / 压缩包安装

Download `agy-pilot-v1.3.0.zip` from [Releases](https://github.com/FengXiaohub/agy-pilot/releases), unzip, and run `node scripts/install.mjs`.

### Opening & Pinning in Antigravity / 打开并常驻侧栏
1. In the right auxiliary side pane of Antigravity, click **`+`** (or press `Cmd+T` / `Ctrl+T`) and select **AGY Pilot** (or ask the agent `"打开 AGY Pilot"`).
2. Right-click the **AGY Pilot** tab and choose **Pin Tab** to keep it docked across conversations.

---

## Highlights / 核心特性

### 1. Minimalist `5h` & `7d` Live Quotas · 极简 `5h / 7d` 实时配额双条
- Reads `RetrieveUserQuotaSummary` directly over Antigravity's local loopback service (`127.0.0.1`).
- Displays **Gemini** and **Claude & GPT** `5h` (top bar) and `7d` (bottom bar) pools with restrained micro-tags, weekday reset times (`今天 14:18` / `周五 11:48`), and automatic weekly-cap lock detection.

### 2. Context Health + MCP / Rule / Skill Footprint · 上下文水位与隐形占用定位
- Dynamically syncs official models via `GetCascadeModelConfigData` across **both** context and usage engines (zero hardcoded model lists).
- Shows exact remaining token headroom, turn-over-turn delta, prompt cache hit rate, interactive bar/grid hover highlighting, and inline `?` plain-language explainers.
- Expand **Technical Details (`展开技术明细`)** to inspect the heaviest tool calls, **active MCP servers**, **sorted active rules**, **loaded skills & installed skill catalog index overhead**, and turn growth sparkline — with one-click file opening.

### 3. Resilient 3-Button Session Bar · 智能推荐三按钮（含 0 Token 冷交接自动兜底）
- **Handoff & New (`写交接切新窗`)**: Prompts the active agent to write a structured handoff summary and opens a fresh linked chat in the same project.
  - **Auto-Fallback & Instant Mode**: Automatically falls back to **0-Token Fast Cold Handoff** (local transcript extraction) if quota is locked at `0%` or the agent is busy (`>45s`), or hold **`Alt` + Click** to trigger instant 1-second 0-Token cold handoff anytime.
- **0-Tok New (`0 Token 开新窗`)**: Calls official `ConversationService/CreateConversation` without an initial prompt — opening a clean idle conversation at **true 0 token cost**.
- **Copy `/compact` (`复制 /compact`)**: One-click clipboard copy for instant in-place history compression.

### 4. Retina Share Card, Smart Project Analytics & Persistent Cold-Start Cache · 战报卡、智能项目统计与毫秒冷启动
- **Compact Single-Row Toolbar & Smart Period Stepping**: Project picker, time window (`24h / 7d / 30d / 90d`), and `Tokens / Cost` toggle sit cleanly on one row; switching to a project that was active earlier in the week automatically widens the window so its usage appears immediately.
- **Retina Shareable Savings Card (`战报卡`)**: Generates a 2x Retina PNG summary card offline via pure Canvas 2D (`Copy PNG` / `Save PNG` / `Copy Text`), highlighting total tokens processed, cache hit rate, API-equivalent savings, and top models.
- **Persistent SQLite Index Cache**: Caches parsed conversation summaries locally by `(size, mtime, WAL)` fingerprint so restarting Antigravity loads thousands of historical sessions in milliseconds, with non-disruptive incremental DOM updates during live streaming.
- Instant **`中 / EN`** language toggle and **`¥ / $`** currency toggle with inline editable USD→CNY rate (default `1 USD = ¥6.65`, persisted locally) plus optional manual API rate sync.

---

## Security & Architecture / 安全边界

- **100% Official Sidecar Sandbox**: Runs inside Antigravity's native `sidecar_sdk` isolated webview `iframe`, automatically inheriting host light/dark CSS tokens and system fonts.
- **Zero Client Tampering**: Never touches `DevToolsActivePort`, CDP, or `app.asar`; survives every Antigravity app update cleanly.
- **100% Offline by Default**: Conversation SQLite databases and transcript logs are opened strictly read-only (`node:sqlite` `readOnly: true`). Zero Google Fonts external links, zero analytics, and zero background network calls (optional LiteLLM reference rate sync runs only when manually clicked).

---

## Maintainer Release Workflow / 版本发布脚本

```bash
# Syncs version across manifests, runs syntax & privacy checks,
# validates via `agy plugin validate --strict`, builds zip, tags, and publishes GitHub Release:
./scripts/release.sh 1.3.0 "Release notes summary"
```

## License

[MIT](LICENSE)
