import React, { useEffect, useState } from 'react';
import { kimi, Settings } from '../api';
import { IconX } from '../icons';

const PROVIDERS = [
  { id: 'moonshot', label: 'Moonshot AI (Kimi)', baseURL: 'https://api.moonshot.ai/v1' },
  { id: 'custom', label: 'Custom / local OpenAI-compatible', baseURL: '' },
];

export function SettingsDialog({ settings, onClose }: { settings: Settings; onClose(): void }) {
  const [form, setForm] = useState<Settings>({ ...settings });
  const [dataDir, setDataDir] = useState('');
  const [saved, setSaved] = useState(false);

  useEffect(() => { kimi.appInfo().then((i) => setDataDir(i.dataDir)); }, []);

  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setForm((f) => ({ ...f, [k]: v }));

  const save = async () => {
    await kimi.saveSettings(form);
    setSaved(true);
    setTimeout(onClose, 350);
  };

  return (
    <div className="overlay" onClick={onClose}>
      <div className="dialog settings-dialog" onClick={(e) => e.stopPropagation()}>
        <div className="dialog-title-row">
          <h2>Settings</h2>
          <button className="icon-btn lg" onClick={onClose}><IconX size={16} /></button>
        </div>

        <label className="field-label">Provider</label>
        <select
          className="field select"
          value={form.provider}
          onChange={(e) => {
            const p = PROVIDERS.find((x) => x.id === e.target.value)!;
            setForm((f) => ({ ...f, provider: p.id as Settings['provider'], baseURL: p.baseURL || f.baseURL }));
          }}
        >
          {PROVIDERS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
        </select>

        <label className="field-label">API key</label>
        <input
          className="field" type="password" value={form.apiKey} placeholder="sk-…"
          onChange={(e) => set('apiKey', e.target.value)}
        />
        {form.provider === 'moonshot' && (
          <div className="field-hint">
            Get one at platform.moonshot.ai. Leave empty only if your endpoint needs no key (e.g. a local server).
          </div>
        )}

        <label className="field-label">Base URL</label>
        <input className="field" value={form.baseURL} onChange={(e) => set('baseURL', e.target.value)} />

        <label className="field-label">Model</label>
        <input className="field" value={form.model} onChange={(e) => set('model', e.target.value)} list="model-presets" />
        <datalist id="model-presets">
          <option value="kimi-k2.6" />
          <option value="kimi-k2.6-thinking" />
          <option value="kimi-k3" />
          <option value="kimi-k2.7-code" />
        </datalist>

        <label className="field-label">Default workspace</label>
        <input className="field" value={form.defaultWorkspace} onChange={(e) => set('defaultWorkspace', e.target.value)} />

        <div className="settings-row">
          <label className="check">
            <input type="checkbox" checked={form.permissionMode === 'full'}
              onChange={(e) => set('permissionMode', e.target.checked ? 'full' : 'ask')} />
            Full access by default (skip per-action permission prompts)
          </label>
        </div>
        <div className="settings-row">
          <label className="check">
            <input type="checkbox" checked={form.keepAwake}
              onChange={(e) => set('keepAwake', e.target.checked)} />
            Keep computer awake while scheduled tasks run
          </label>
        </div>
        <div className="settings-row">
          <label className="check">
            <input type="checkbox" checked={form.theme === 'dark'}
              onChange={(e) => set('theme', e.target.checked ? 'dark' : 'light')} />
            Dark theme
          </label>
        </div>

        <div className="field-hint">Data: {dataDir}</div>

        <div className="dialog-actions">
          <button className="btn ghost" onClick={onClose}>Cancel</button>
          <button className="btn primary" onClick={save}>{saved ? 'Saved ✓' : 'Save'}</button>
        </div>
      </div>
    </div>
  );
}
