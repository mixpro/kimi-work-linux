// Cron engine for Kimi Work scheduled tasks.
// Supports standard 5-field cron: "min hour day-of-month month day-of-week"
// with '*', '*/n', lists 'a,b', ranges 'a-b', stepped ranges 'a-b/n',
// and month (JAN-DEC) / weekday (SUN-SAT) names. Both dom and dow restricted
// fields follow standard cron OR-semantics.

const MONTH_NAMES = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12 };
const DOW_NAMES = { SUN: 0, MON: 1, TUE: 2, WED: 3, THU: 4, FRI: 5, SAT: 6 };

function parseField(field, min, max, names = {}) {
  const values = new Set();
  const src = field.toUpperCase().replace(/[A-Z]{3}/g, (m) => {
    if (!(m in names)) throw new Error(`unknown name "${m}" in cron field "${field}"`);
    return String(names[m]);
  });
  for (const part of src.split(',')) {
    const m = part.match(/^(\*|\d+(?:-\d+)?)(?:\/(\d+))?$/);
    if (!m) throw new Error(`invalid cron field part "${part}"`);
    const step = m[2] ? parseInt(m[2], 10) : 1;
    if (step < 1) throw new Error(`invalid step in "${part}"`);
    let lo, hi;
    if (m[1] === '*') { lo = min; hi = max; }
    else if (m[1].includes('-')) { [lo, hi] = m[1].split('-').map(Number); }
    else { lo = parseInt(m[1], 10); hi = m[2] ? max : lo; }
    if (lo < min || hi > max || lo > hi) throw new Error(`cron field "${part}" out of range ${min}-${max}`);
    for (let v = lo; v <= hi; v += step) values.add(v);
  }
  return values;
}

export function parseCron(expr) {
  if (typeof expr !== 'string') throw new Error('cron expression must be a string');
  const f = expr.trim().split(/\s+/);
  if (f.length !== 5) throw new Error(`cron expression needs 5 fields, got ${f.length}: "${expr}"`);
  return {
    minute: parseField(f[0], 0, 59),
    hour: parseField(f[1], 0, 23),
    dom: parseField(f[2], 1, 31),
    month: parseField(f[3], 1, 12, MONTH_NAMES),
    dow: parseField(f[4], 0, 7, DOW_NAMES),
    domRestricted: f[2] !== '*',
    dowRestricted: f[4] !== '*',
  };
}

export function cronMatch(parsed, date) {
  const p = typeof parsed === 'string' ? parseCron(parsed) : parsed;
  const dow = date.getDay();
  if (!p.minute.has(date.getMinutes())) return false;
  if (!p.hour.has(date.getHours())) return false;
  if (!p.month.has(date.getMonth() + 1)) return false;
  const domHit = p.dom.has(date.getDate());
  const dowHit = p.dow.has(dow) || (dow === 0 && p.dow.has(7));
  if (p.domRestricted && p.dowRestricted) return domHit || dowHit;
  if (p.domRestricted) return domHit;
  if (p.dowRestricted) return dowHit;
  return true;
}

// Next fire time strictly after `from` (ms timestamp), or null if none within capDays.
export function nextFire(expr, from = Date.now(), capDays = 366 * 5) {
  const p = typeof expr === 'string' ? parseCron(expr) : expr;
  // Start at the next whole minute.
  const d = new Date(from);
  d.setSeconds(0, 0);
  d.setMinutes(d.getMinutes() + 1);
  const limit = from + capDays * 24 * 3600 * 1000;
  // Fast-forward by day for month/dom/dow mismatch, else by hour, else minute.
  while (d.getTime() <= limit) {
    const dowHit = p.dow.has(d.getDay()) || (d.getDay() === 0 && p.dow.has(7));
    const domHit = p.dom.has(d.getDate());
    let dayOk;
    if (p.domRestricted && p.dowRestricted) dayOk = domHit || dowHit;
    else if (p.domRestricted) dayOk = domHit;
    else if (p.dowRestricted) dayOk = dowHit;
    else dayOk = true;
    if (!p.month.has(d.getMonth() + 1) || !dayOk) {
      d.setDate(d.getDate() + 1); d.setHours(0, 0, 0, 0); continue;
    }
    if (!p.hour.has(d.getHours())) { d.setHours(d.getHours() + 1, 0, 0, 0); continue; }
    if (!p.minute.has(d.getMinutes())) { d.setMinutes(d.getMinutes() + 1, 0, 0); continue; }
    return d.getTime();
  }
  return null;
}

// Human-readable summary, e.g. "Every day at 03:00" (for the task list UI).
export function describeCron(expr) {
  const f = expr.trim().split(/\s+/);
  const pad = (n) => String(n).padStart(2, '0');
  const time = /^\d+$/.test(f[0]) && /^\d+$/.test(f[1]) ? ` at ${pad(f[1])}:${pad(f[0])}` : ` (${expr})`;
  if (f[2] === '*' && f[3] === '*' && f[4] === '*') return `Every day${time}`;
  if (f[2] === '*' && f[3] === '*' && /^\d$/.test(f[4])) {
    return `Every ${['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'][+f[4]]}${time}`;
  }
  if (/^\d+$/.test(f[2]) && f[3] === '*' && f[4] === '*') return `Monthly on day ${f[2]}${time}`;
  if (/^\d+$/.test(f[2]) && /^\d+$/.test(f[3]) && f[4] === '*') return `Yearly on ${f[3]}/${f[2]}${time}`;
  return expr;
}

// Scheduler: owns job timers, fires onJob(job) at each due time.
export class CronEngine {
  constructor({ jobs = [], onFire, tickMs = 15000, now = () => Date.now() }) {
    this.jobs = jobs; // live reference to the persisted array
    this.onFire = onFire;
    this.tickMs = tickMs;
    this.now = now;
    this.timer = null;
    this.running = new Set();
  }
  start() {
    if (this.timer) return;
    this.timer = setInterval(() => this.tick(), this.tickMs);
    this.timer.unref?.();
    this.tick();
  }
  stop() { clearInterval(this.timer); this.timer = null; }
  tick() {
    const now = this.now();
    for (const job of this.jobs) {
      if (!job.enabled) continue;
      if (job.at != null && !job.cron) {
        if (job.at <= now && !job.fired) {
          job.fired = true; job.enabled = false;
          this.fire(job, now);
        }
        continue;
      }
      if (job.nextAt == null) {
        try { job.nextAt = nextFire(job.cron, now); } catch { job.enabled = false; continue; }
      }
      if (job.nextAt <= now && !this.running.has(job.id)) {
        this.fire(job, now);
        try { job.nextAt = nextFire(job.cron, now); } catch { job.enabled = false; }
      }
    }
  }
  async fire(job, now) {
    this.running.add(job.id);
    job.lastRunAt = now;
    try { await this.onFire(job); }
    catch (e) { job.lastError = String(e?.message || e); }
    finally { this.running.delete(job.id); }
  }
}
