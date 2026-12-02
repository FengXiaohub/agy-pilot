---
name: agy-pilot
description: Open the native AGY Pilot side-pane copilot to inspect 5h/7d quotas, context window health, model value advice, RMB/USD cost breakdown, and one-click session handoff. Use when the user asks about quota, token usage, cost, context health, model advice, or AGY Pilot.
---

# AGY Pilot

Open or guide the user to the **AGY Pilot** side-pane panel (`agy-pilot/pilot`).

## Instructions

1. Check read-only whether the `agy-pilot/pilot` sidecar is active:
   - Check `~/.gemini/antigravity/sidecar_data/agy-pilot/pilot/logs/sidecar.log` or inspect `GetAllPlugins` for `agy-pilot` (`disabled == false`).
2. **If active**, output the one-click pill on its own line:
   `[AGY Pilot](sidecar://agy-pilot/pilot/)`
   Mention that the user can open it from the `+` button (`Cmd+T`) in the side panel and pin it via **Right-click tab -> Pin Tab**.
3. **If not yet enabled**, do not emit a `sidecar://agy-pilot/pilot/` link. Instead, provide:
   - `[AGY Pilot](customization://agy-pilot)`
   - `[Open Sidecars Dashboard](sidecar://dashboard)`
   Ask the user to enable **AGY Pilot** once so it appears in the side panel `+` menu (`Cmd+T` / `Ctrl+T`).
4. **If the user asks to install or update from source**, run `node scripts/install.mjs` inside the repository (works across macOS, Windows, and Linux with Node.js 22.5+).
