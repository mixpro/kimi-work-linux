import React, { useState } from 'react';
import { CronJob, kimi } from '../api';
import { IconPlus, IconPlay, IconTrash, IconClock, IconX } from '../icons';

type Freq = 'once' | 'daily' | 'weekly' | 'monthly';
type TaskType = 'agent' | 'shell' | 'python';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function pad(n: number) { return String(n).padStart(2, '0'); }

function CreateTaskDialog({ onClose, onCreated }: { onClose(): void; onCreated(): void }) {
  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');
  const [taskType, setTaskType] = useState<TaskType>('agent');
  const [freq, setFreq] = useState<Freq>('daily');
  const [time, setTime] = useState('03:00');
  const [weekday, setWeekday] = useState(1);
  const [monthday, setMonthday] = useState(1);
  const [onceAt, setOnceAt] = useState(() => new Date(Date.now() + 3600_000).toISOString().slice(0, 16));
  const [error, setError] = useState('');

  const submit = async () => {
    const [h, m] = time.split(':').map(Number);
    try {
      const payload = taskType === 'agent' ? { prompt: desc } : taskType === 'shell' ? { command: desc } : { code: desc };
      if (freq === 'once') {
        await kimi.createCron({ name, type: taskType, at: new Date(onceAt).getTime(), payload });
      } else {
        const cron = freq === 'daily' ? `${m} ${h} * * *`
          : freq === 'weekly' ? `${m} ${h} * * ${weekday}`
          : `${m} ${h} ${monthday} * *`;
        await kimi.createCron({ name, type: taskType, cron, payload });
      }
      onCreated(); onClose();
    } catch (e: any) { setError(e.message || String(e)); }
  };

  const descLabel = taskType === 'agent' ? 'Requirements Description' : taskType === 'shell' ? 'Shell command' : 'Python code';

  return (
    <div className="overlay" onClick={onClose}>
      <div className="dialog cron-dialog" onClick={(e) => e.stopPropagation()}>
        <div className="dialog-title-row">
          <h2>Create Scheduled Task</h2>
          <button className="icon-btn lg" onClick={onClose}><IconX size={16} /></button>
        </div>

        <label className="field-label">Name</label>
        <div className="field-count-wrap">
          <input className="field" maxLength={50} value={name} placeholder="Daily Sales Report"
            onChange={(e) => setName(e.target.value)} />
          <span className="field-count">{name.length}/50</span>
        </div>

        <label className="field-label">Task type</label>
        <div className="segmented wide">
          {(['agent', 'shell', 'python'] as TaskType[]).map((t) => (
            <span key={t} className={`seg ${taskType === t ? 'active' : ''}`} onClick={() => setTaskType(t)}>
              {t === 'agent' ? 'Agent' : t === 'shell' ? 'Shell' : 'Python'}
            </span>
          ))}
        </div>

        <label className="field-label">{descLabel}</label>
        <textarea
          className="field area" rows={4} value={desc}
          placeholder={taskType === 'agent'
            ? "Automatically generate yesterday's sales report at 3 AM every day, and save the PDF to the workspace…"
            : taskType === 'shell' ? 'e.g. rsync -a ./data ./backup' : 'e.g. print("hello from cron")'}
          onChange={(e) => setDesc(e.target.value)}
        />

        <label className="field-label">Execution Time</label>
        <div className="cron-time-row">
          <select className="field select" value={freq} onChange={(e) => setFreq(e.target.value as Freq)}>
            <option value="once">Once</option>
            <option value="daily">Every Day</option>
            <option value="weekly">Every Week</option>
            <option value="monthly">Every Month</option>
          </select>
          {freq === 'once' && (
            <input className="field select" type="datetime-local" value={onceAt} onChange={(e) => setOnceAt(e.target.value)} />
          )}
          {freq !== 'once' && (
            <input className="field select" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
          )}
          {freq === 'weekly' && (
            <select className="field select" value={weekday} onChange={(e) => setWeekday(Number(e.target.value))}>
              {WEEKDAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}
            </select>
          )}
          {freq === 'monthly' && (
            <select className="field select" value={monthday} onChange={(e) => setMonthday(Number(e.target.value))}>
              {Array.from({ length: 28 }, (_, i) => <option key={i + 1} value={i + 1}>{pad(i + 1)}</option>)}
            </select>
          )}
        </div>

        {error && <div className="form-error">{error}</div>}

        <div className="dialog-actions">
          <button className="btn ghost" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={!name.trim() || !desc.trim()} onClick={submit}>Create task</button>
        </div>
      </div>
    </div>
  );
}

export function CronView({ jobs, onRefresh }: { jobs: CronJob[]; onRefresh(): void }) {
  const [creating, setCreating] = useState(false);
  return (
    <div className="cron-view">
      <div className="view-header">
        <h2>Scheduled Tasks</h2>
        <button className="btn primary" onClick={() => setCreating(true)}><IconPlus size={15} /> New task</button>
      </div>
      {jobs.length === 0 && (
        <div className="empty-state">
          <IconClock size={40} />
          <p>No scheduled tasks yet.</p>
          <p className="dim-text">Create one here, or ask the agent in a Work session — e.g. “summarize the news every morning at 8”.</p>
        </div>
      )}
      <div className="cron-list">
        {jobs.map((j) => (
          <div key={j.id} className={`cron-row ${j.enabled ? '' : 'disabled'}`}>
            <label className="switch" title={j.enabled ? 'Enabled' : 'Disabled'}>
              <input type="checkbox" checked={j.enabled} onChange={(e) => kimi.toggleCron(j.id, e.target.checked)} />
              <span />
            </label>
            <div className="cron-main">
              <div className="cron-name">
                {j.name}
                <span className={`type-badge ${j.type}`}>{j.type}</span>
              </div>
              <div className="cron-sub">
                {j.describe}
                {j.enabled && j.nextAt ? ` · next ${new Date(j.nextAt).toLocaleString()}` : ''}
                {j.lastRunAt ? ` · last run ${new Date(j.lastRunAt).toLocaleString()}` : ''}
              </div>
              {j.lastResult && <div className="cron-result" title={j.lastResult}>{j.lastResult.slice(0, 140)}</div>}
            </div>
            <button className="icon-btn lg" title="Run now" onClick={() => kimi.runCronNow(j.id)}><IconPlay size={15} /></button>
            <button className="icon-btn lg" title="Delete" onClick={() => kimi.removeCron(j.id)}><IconTrash size={15} /></button>
          </div>
        ))}
      </div>
      {creating && <CreateTaskDialog onClose={() => setCreating(false)} onCreated={onRefresh} />}
    </div>
  );
}
