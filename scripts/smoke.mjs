// Smoke runner: mock API + isolated data dir + real Electron window.
// Exercises the full stack (renderer → preload → IPC → agent loop → tools).

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createMockServer } from './mock-api.mjs';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const shot = path.join(root, 'smoke.png');

const { server, baseURL } = await createMockServer({});
console.log(`[smoke] mock API at ${baseURL}`);

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kimi-smoke-'));
console.log(`[smoke] data dir ${dataDir}`);

// Build the renderer if needed so the app can load dist/ in production mode.
if (!fs.existsSync(path.join(root, 'dist', 'index.html'))) {
  console.log('[smoke] building renderer…');
  await new Promise((resolve, reject) => {
    spawn('pnpm', ['exec', 'vite', 'build'], { cwd: root, stdio: 'inherit' })
      .on('exit', (c) => (c === 0 ? resolve() : reject(new Error(`vite build failed (${c})`))));
  });
}

const env = {
  ...process.env,
  KIMI_SMOKE: '1',
  KIMI_API_BASE: baseURL,
  KIMI_DATA_DIR: dataDir,
  KIMI_SMOKE_SHOT: shot,
};
// VS Code terminals export this; it turns Electron into plain Node.
delete env.ELECTRON_RUN_AS_NODE;
const child = spawn('pnpm', ['exec', 'electron', '.'], { cwd: root, stdio: 'inherit', env });

const timeout = setTimeout(() => {
  console.error('[smoke] timed out, killing electron');
  child.kill('SIGKILL');
}, 150_000);

child.on('exit', (code) => {
  clearTimeout(timeout);
  server.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
  console.log(code === 0 ? '[smoke] PASS' : `[smoke] FAIL (exit ${code})`);
  process.exit(code ?? 1);
});
