// Automated end-to-end smoke drive, activated with KIMI_SMOKE=1.
// Runs against the mock API (KIMI_API_BASE) in an isolated KIMI_DATA_DIR:
// creates a session, sends a message that makes the mock backend issue a
// write_file tool call, verifies the file landed, screenshots the window.

import fs from 'node:fs';
import path from 'node:path';

const log = (...a) => console.log('[smoke]', ...a);
const fail = (app, msg, code = 1) => { console.error('[smoke] FAIL:', msg); app.exit(code); };

export async function runSmoke({ store, runner, getWindow, app }) {
  const win = getWindow();
  const deadline = Date.now() + 90_000;
  try {
    await new Promise((resolve, reject) => {
      win.webContents.once('did-finish-load', resolve);
      win.webContents.once('did-fail-load', (_e, code, desc) => reject(new Error(`load failed ${code}: ${desc}`)));
    });
    log('window loaded');

    // Isolate the workspace inside the smoke data dir.
    const ws = path.join(store.dir, 'workspace');
    fs.mkdirSync(ws, { recursive: true });
    store.saveSettings({ defaultWorkspace: ws, permissionMode: 'full' });

    const session = store.createSession({ mode: 'work', title: 'Smoke test' });
    log('session', session.id);

    session.messages.push({ role: 'user', content: 'SMOKE_TOOL_TEST: please create the file now.', ts: Date.now() });
    store.saveSession(session);
    await runner.run(session, { onChange: () => store.saveSession(session) });
    store.saveSession(session);
    log('run finished');

    // Verify: tool wrote the file, assistant replied with the marker.
    const file = path.join(ws, 'hello-from-kimi.txt');
    if (!fs.existsSync(file)) return fail(app, `tool did not write ${file}`);
    if (!fs.readFileSync(file, 'utf8').includes('smoke ok')) return fail(app, 'file content wrong');
    const last = session.messages.at(-1);
    if (!last || last.role !== 'assistant' || !last.content.includes('SMOKE_OK')) {
      return fail(app, `final assistant message missing SMOKE_OK: ${JSON.stringify(last?.content)?.slice(0, 200)}`);
    }
    log('agent loop verified: file written, final answer received');

    // Give the renderer a beat to paint the finished state, then screenshot.
    await new Promise((r) => setTimeout(r, 1500));
    const img = await win.webContents.capturePage();
    const out = process.env.KIMI_SMOKE_SHOT || path.join(process.cwd(), 'smoke.png');
    fs.writeFileSync(out, img.toPNG());
    log('screenshot written to', out);

    if (Date.now() > deadline) return fail(app, 'exceeded deadline');
    console.log('[smoke] PASS');
    app.exit(0);
  } catch (e) {
    fail(app, e.stack || String(e));
  }
}
