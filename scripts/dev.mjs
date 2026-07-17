// Dev runner: start the Vite dev server, wait for it, then launch Electron
// pointed at it (with hot reload for the renderer).

import { spawn } from 'node:child_process';

const PORT = process.env.PORT || 5188;
const URL_ = `http://localhost:${PORT}`;

const vite = spawn('pnpm', ['exec', 'vite', '--port', String(PORT), '--strictPort'], { stdio: 'inherit' });

async function waitForServer(url, timeoutMs = 30_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try { const r = await fetch(url); if (r.ok) return; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`dev server did not start at ${url}`);
}

let electron;
function shutdown(code = 0) {
  electron?.kill('SIGINT');
  vite.kill('SIGINT');
  setTimeout(() => process.exit(code), 300);
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

try {
  await waitForServer(URL_);
  const env = { ...process.env, KIMI_DEV_URL: URL_, KIMI_DEVTOOLS: process.env.KIMI_DEVTOOLS ?? '' };
  // VS Code terminals export this; it turns Electron into plain Node.
  delete env.ELECTRON_RUN_AS_NODE;
  electron = spawn('pnpm', ['exec', 'electron', '.'], { stdio: 'inherit', env });
  electron.on('exit', (code) => shutdown(code ?? 0));
} catch (e) {
  console.error(e.message);
  shutdown(1);
}
