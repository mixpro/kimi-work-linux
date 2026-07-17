import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCron, cronMatch, nextFire, describeCron, CronEngine } from '../electron/core/cron.js';

const at = (y, mo, d, h, mi) => new Date(y, mo - 1, d, h, mi, 0, 0);

test('parseCron accepts standard forms', () => {
  for (const e of ['* * * * *', '*/15 * * * *', '0 3 * * *', '30 4 1 * 0', '0 0 1 1 *', '0 9 * * MON-FRI', '0 0 * JAN,MAR *', '5-10/5 * * * *']) {
    assert.doesNotThrow(() => parseCron(e), e);
  }
});

test('parseCron rejects bad input', () => {
  for (const e of ['* * * *', '* * * * * *', '61 * * * *', '* 25 * * *', '0 0 0 * *', '0 0 * FOO *', 'a b c d e', '*/0 * * * *']) {
    assert.throws(() => parseCron(e), e);
  }
});

test('cronMatch basics', () => {
  const p = parseCron('0 3 * * *');
  assert.equal(cronMatch(p, at(2026, 7, 17, 3, 0)), true);
  assert.equal(cronMatch(p, at(2026, 7, 17, 3, 1)), false);
  assert.equal(cronMatch(p, at(2026, 7, 17, 4, 0)), false);
});

test('cronMatch dom/dow OR semantics', () => {
  const p = parseCron('0 0 1 * 0'); // 1st of month OR Sunday
  assert.equal(cronMatch(p, at(2026, 8, 1, 0, 0)), true);  // Sat Aug 1: dom hits, dow misses
  assert.equal(cronMatch(p, at(2026, 8, 2, 0, 0)), true);  // Sun Aug 2: dow hits, dom misses
  assert.equal(cronMatch(p, at(2026, 8, 3, 0, 0)), false); // Mon Aug 3: both miss
});

test('cronMatch ranges and steps', () => {
  const p = parseCron('*/15 9-17 * * MON-FRI');
  assert.equal(cronMatch(p, at(2026, 7, 17, 10, 15)), true); // Friday 10:15
  assert.equal(cronMatch(p, at(2026, 7, 17, 10, 16)), false);
  assert.equal(cronMatch(p, at(2026, 7, 17, 18, 0)), false);
  assert.equal(cronMatch(p, at(2026, 7, 18, 10, 15)), false); // Saturday
});

test('nextFire finds the next minute boundary', () => {
  const from = at(2026, 7, 17, 10, 7, 30, 500).getTime(); // Friday 10:07:30
  assert.equal(nextFire('*/15 * * * *', from), at(2026, 7, 17, 10, 15).getTime());
  assert.equal(nextFire('0 3 * * *', from), at(2026, 7, 18, 3, 0).getTime());
  assert.equal(nextFire('0 9 * * MON', from), at(2026, 7, 20, 9, 0).getTime()); // Monday
  assert.equal(nextFire('0 0 29 2 *', at(2027, 1, 1, 0, 0).getTime()), at(2028, 2, 29, 0, 0).getTime()); // leap day
});

test('nextFire returns null for impossible dates', () => {
  assert.equal(nextFire('0 0 30 2 *', at(2026, 1, 1, 0, 0).getTime()), null);
});

test('describeCron renders friendly text', () => {
  assert.equal(describeCron('0 3 * * *'), 'Every day at 03:00');
  assert.equal(describeCron('30 4 * * 1'), 'Every Monday at 04:30');
  assert.equal(describeCron('0 0 15 * *'), 'Monthly on day 15 at 00:00');
});

test('CronEngine fires due jobs and reschedules', async () => {
  let now = at(2026, 7, 17, 10, 0).getTime();
  const fired = [];
  const jobs = [{ id: 'a', name: 't', cron: '0 3 * * *', enabled: true, nextAt: now - 1000 }];
  const engine = new CronEngine({ jobs, onFire: async (j) => fired.push(j.id), now: () => now, tickMs: 999999 });
  engine.tick();
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(fired, ['a']);
  assert.ok(jobs[0].nextAt > now, 'rescheduled into the future');
  engine.tick();
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(fired, ['a'], 'does not double-fire');
});

test('CronEngine fires one-shot jobs once', async () => {
  let now = Date.now();
  const fired = [];
  const jobs = [{ id: 'x', type: 'once', at: now - 1000, enabled: true }];
  const engine = new CronEngine({ jobs, onFire: async (j) => fired.push(j.id), now: () => now, tickMs: 999999 });
  engine.tick();
  await new Promise((r) => setImmediate(r));
  engine.tick();
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(fired, ['x']);
  assert.equal(jobs[0].enabled, false);
});

test('CronEngine treats any job with at and no cron as one-shot (ipc shape)', async () => {
  let now = Date.now();
  const fired = [];
  const jobs = [{ id: 'y', type: 'agent', name: 'one off', at: now - 500, enabled: true }];
  const engine = new CronEngine({ jobs, onFire: async (j) => fired.push(j.id), now: () => now, tickMs: 999999 });
  engine.tick();
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(fired, ['y']);
  assert.equal(jobs[0].enabled, false);
});
