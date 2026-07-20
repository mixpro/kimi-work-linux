# Kimi Work for Linux

A faithful core clone of [Kimi Work](https://www.kimi.com/products/kimi-work) — Moonshot AI's
local desktop AI agent — for Linux. The official app ships only for macOS and Windows;
this project recreates its core experience natively on Linux (tested on CachyOS / KDE Plasma /
Wayland).

Built with Electron + React + TypeScript. Model inference talks to any OpenAI-compatible
endpoint — by default the official Moonshot API (`https://api.moonshot.ai/v1`), exactly like
the real product.

## Features

| Kimi Work feature | Status |
|---|---|
| Work / Chat mode switch | ✅ |
| Chat UI (streaming, Markdown, code blocks, LaTeX math, thinking view) | ✅ |
| Workspace folders ("projects") with agent jail | ✅ |
| "Ask permissions" / "Full access" permission model with approval dialog | ✅ |
| Agent tools: read/write/edit files, shell, Python, URL fetch, time | ✅ |
| Goal Mode (`/goal <objective> [:: <criterion>]`) — multi-round autonomy with reviewer | ✅ |
| Scheduled Tasks (cron engine, Once/Daily/Weekly/Monthly, keep-awake) | ✅ |
| Session history, rename/delete, persisted to disk | ✅ |
| Attachments (drag & drop, collapsible cards, image thumbnails, text inlined, images to multimodal models) | ✅ |
| Light + dark theme, Ctrl+K new task, Ctrl+, settings | ✅ |
| Agent Swarm (300 cloud sub-agents) | ❌ Moonshot cloud feature — segmented control shown disabled |
| WebBridge browser automation | ❌ placeholder page |
| Plugins marketplace (MCP + OAuth) | ❌ placeholder page |
| Widgets / dashboard | ❌ out of scope for the core clone |

## Quick start

```bash
pnpm install
# Electron's binary download is a postinstall script; if pnpm skipped it:
node node_modules/electron/install.js

pnpm build        # build the renderer into dist/
pnpm start        # run the app
# or, for development with hot reload:
pnpm dev
```

Then open **Settings** (Ctrl+,) and either:

- paste your **Moonshot API key** from <https://platform.moonshot.ai> (model default: `kimi-k2.6`), or
- switch to **Custom / local OpenAI-compatible** and point the base URL at a local server
  (Ollama, LM Studio, vLLM, …) — no key needed there.

## Testing

```bash
pnpm test     # 30 unit tests: cron parser/engine, SSE client, tool jail, agent loop, goal mode
pnpm smoke    # full end-to-end drive: mock API + real Electron window + tool call + screenshot
```

The smoke test starts a mock OpenAI backend (`scripts/mock-api.mjs`), launches the real app in
an isolated data dir, sends a message that triggers a `write_file` tool call, verifies the file
landed on disk and the final answer streamed back, and saves `smoke.png`.

## Usage notes

- **Work mode** mounts folders as projects ("Work in a project" chip below the composer, or
  "Mount a folder…" in the sidebar). All file/shell tools are jailed to mounted roots plus the
  default workspace (`~/Documents/KimiWorkspace`).
- **Goal mode**: type `/goal organize my downloads folder :: every file is in a category subfolder`
  in a Work session. The agent loops autonomously (max 10 rounds / 60 min) until the criterion
  is met; a reviewer pass validates each round. Stop it from the banner.
- **Scheduled tasks**: create them in the sidebar view, or just ask the agent
  ("every morning at 8, summarize today's calendar"). Agent tasks run as background Work
  sessions; shell/Python tasks run directly.
- **Permissions**: in "Ask permissions" mode every side-effecting tool call pops an approval
  dialog (Allow once / Always allow per tool / Deny). "Full access" runs everything.

## Architecture

```
electron/
  main.js          window, cron engine wiring, demo/smoke drives
  ipc.js           renderer ↔ main surface
  preload.cjs      window.kimi bridge (context-isolated, sandboxed)
  core/
    openai.js      OpenAI-compatible streaming client (SSE, tool-call accumulation)
    tools.js       agent tools + workspace jail (path confinement)
    agent.js       agent loop, permission gate, goal-mode runner + reviewer
    cron.js        5-field cron parser, nextFire, scheduler engine
    store.js       JSON persistence (settings, sessions, projects, cron jobs)
src/               React renderer (sidebar, chat, composer, cron view, dialogs)
scripts/           dev runner, mock OpenAI backend, smoke driver
test/              node:test unit suites
docs/reference/    official Kimi Work screenshots used for the UI match
```

Data lives in `~/.config/kimi-work-linux/kimi-work/` (override with `KIMI_DATA_DIR`).

## Linux notes

- **VS Code terminals export `ELECTRON_RUN_AS_NODE=1`**, which turns Electron into plain
  Node and breaks every Electron app launched from them. `pnpm dev` / `pnpm smoke` already
  strip it; if you run `electron .` by hand, use `env -u ELECTRON_RUN_AS_NODE`.
- On Wayland you may see a harmless `'--ozone-platform=wayland' is not compatible with Vulkan`
  warning — rendering falls back to GL and works fine.
