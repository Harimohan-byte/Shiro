import { useEffect, useState } from 'react';
import { Download, Gift, KeyRound, Play, Upload, Volume2, VolumeX, X } from 'lucide-react';
import { api, playCachedPhraseIfUnmuted } from '../lib/api';
import { ThemeName } from '../lib/date';
import { CompanionSceneKey } from './CompanionLayer';

const VOICE_TEST_BUTTONS: { id: string; label: string }[] = [
  { id: 'welcome_morning', label: 'Good Morning' },
  { id: 'welcome_afternoon', label: 'Good Afternoon' },
  { id: 'welcome_evening', label: 'Good Evening' },
  { id: 'welcome_night', label: 'Good Night' },
  { id: 'open_chatgpt', label: 'Open ChatGPT' },
  { id: 'open_claude', label: 'Open Claude' },
  { id: 'open_antigravity', label: 'Open Antigravity' },
  { id: 'added', label: 'Task Added' },
];

const TEST_SCENES: { key: CompanionSceneKey; label: string }[] = [
  { key: 'morning', label: 'Morning' },
  { key: 'period', label: 'Period' },
  { key: 'day', label: 'Day' },
  { key: 'evening', label: 'Evening' },
  { key: 'night', label: 'Night' },
  { key: 'dance', label: 'Dance' },
];

interface Props {
  open: boolean;
  onClose: () => void;
  themeOverride: ThemeName | 'auto';
  onThemeOverride: (t: ThemeName | 'auto') => void;
  showCompanions: boolean;
  onToggleCompanions: (val: boolean) => void;
  periodDay: boolean;
  onTogglePeriodDay: (val: boolean) => void;
  onTestCompanion: (scene: CompanionSceneKey) => void;
  onPreviewBirthday: () => void;
  onToast: (msg: string) => void;
  onSettingsChanged: () => void;
}

export function SettingsModal({
  open,
  onClose,
  themeOverride,
  onThemeOverride,
  showCompanions,
  onToggleCompanions,
  periodDay,
  onTogglePeriodDay,
  onTestCompanion,
  onPreviewBirthday,
  onToast,
  onSettingsChanged,
}: Props) {
  const [autostart, setAutostart] = useState(false);
  const [muted, setMuted] = useState(false);
  const [userName, setUserName] = useState('Bhavyaa');
  const [readingTime, setReadingTime] = useState('21:00');
  const [aiCallsToday, setAiCallsToday] = useState(0);

  useEffect(() => {
    if (!open) return;
    void (async () => {
      try {
        const [as, s, calls] = await Promise.all([
          api.autostartIsEnabled(),
          api.settingsGetAll(),
          api.getAiCallsToday(),
        ]);
        setAutostart(as);
        setMuted(s.voice_muted === 'true');
        setUserName(s.user_name ?? 'Bhavyaa');
        setReadingTime(s.reminder_reading ?? '21:00');
        setAiCallsToday(calls);
      } catch {
        // ignore outside Tauri
      }
    })();
  }, [open]);

  if (!open) return null;

  const handleExport = async () => {
    const json = await api.backupExport();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `planner-2027-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    onToast('Encrypted backup exported!');
  };

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const count = await api.backupImport(text);
    onToast(`Imported ${count} items from backup.`);
    onSettingsChanged();
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Settings">
      <div className="modal-card">
        <div className="card-header" style={{ marginBottom: 16 }}>
          <h2 className="heading-display" style={{ fontSize: '1.35rem' }}>
            Settings
          </h2>
          <button className="btn btn-icon" type="button" onClick={onClose} aria-label="Close settings">
            <X size={16} />
          </button>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12.5, fontWeight: 600 }}>
            Display Name
            <input
              className="input"
              value={userName}
              onChange={(e) => setUserName(e.target.value)}
              onBlur={async () => {
                await api.settingsSet('user_name', userName.trim() || 'Bhavyaa');
                onSettingsChanged();
              }}
            />
          </label>

          <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12.5, fontWeight: 600 }}>
            Daily Reading Reminder (IST)
            <input
              className="input"
              type="time"
              value={readingTime}
              onChange={async (e) => {
                setReadingTime(e.target.value);
                await api.settingsSet('reminder_reading', e.target.value);
              }}
            />
          </label>

          <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12.5, fontWeight: 600 }}>
            Café Window Theme
            <select
              className="select"
              value={themeOverride}
              onChange={(e) => onThemeOverride(e.target.value as ThemeName | 'auto')}
            >
              <option value="auto">Auto (follows IST time of day)</option>
              <option value="morning">Morning (05:00–10:59)</option>
              <option value="day">Day (11:00–15:59)</option>
              <option value="evening">Evening (16:00–18:59)</option>
              <option value="night">Night (19:00–04:59)</option>
            </select>
          </label>

          {/* Companions section */}
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
              padding: 12,
              borderRadius: 16,
              background: 'var(--pill-bg)',
              border: '1px solid var(--card-border)',
            }}
          >
            <div style={{ fontSize: 12.5, fontWeight: 700 }}>Companions</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <button
                className={`btn ${showCompanions ? 'btn-primary' : ''}`}
                type="button"
                onClick={() => onToggleCompanions(!showCompanions)}
              >
                Show Companion: {showCompanions ? 'ON' : 'OFF'}
              </button>
              <button
                className={`btn ${periodDay ? 'btn-primary' : ''}`}
                type="button"
                onClick={() => onTogglePeriodDay(!periodDay)}
                title="Stored only on this device; resets automatically at local midnight"
              >
                Period day: {periodDay ? 'ON' : 'OFF'}
              </button>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {TEST_SCENES.map((s) => (
                <button
                  key={s.key}
                  className="btn"
                  type="button"
                  style={{ padding: '4px 10px', fontSize: 11.5 }}
                  onClick={() => {
                    onClose();
                    onTestCompanion(s.key);
                  }}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <button className="btn" type="button" onClick={() => void api.openKeyFile()}>
              <KeyRound size={14} /> Open Assistant Key File
            </button>
            <button
              className="btn"
              type="button"
              onClick={async () => {
                const next = await api.autostartSetEnabled(!autostart);
                setAutostart(next);
                onToast(next ? 'Starts with Windows enabled.' : 'Autostart disabled.');
              }}
            >
              Start with Windows: {autostart ? 'ON' : 'OFF'}
            </button>
            <button
              className="btn"
              type="button"
              onClick={async () => {
                const next = !muted;
                setMuted(next);
                await api.settingsSet('voice_muted', String(next));
              }}
            >
              {muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
              Voice: {muted ? 'Muted' : 'On'}
            </button>
            <button
              className="btn"
              type="button"
              onClick={async () => {
                try {
                  const n = await api.voiceSyncPhrases();
                  onToast(n > 0 ? `Downloaded ${n} Shiro voice clips.` : 'Voice clips are ready.');
                } catch (e) {
                  onToast(String(e));
                }
              }}
            >
              Download Shiro’s Voice
            </button>
            <button
              className="btn"
              type="button"
              onClick={() => void api.openDebugLog()}
              title="Open diagnostic log in Notepad (never contains keys or private notes)"
            >
              Open Debug Log
            </button>
          </div>

          {/* Voice Test Section */}
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
              padding: 12,
              borderRadius: 16,
              background: 'var(--pill-bg)',
              border: '1px solid var(--card-border)',
            }}
          >
            <div style={{ fontSize: 12.5, fontWeight: 700 }}>Test Shiro’s Voice Clips</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {VOICE_TEST_BUTTONS.map((v) => (
                <button
                  key={v.id}
                  className="btn"
                  type="button"
                  style={{ padding: '4px 10px', fontSize: 11.5 }}
                  onClick={async () => {
                    try {
                      const b64 = await api.voiceGetPhraseAudio(v.id);
                      if (!b64) {
                        onToast('Clip not downloaded yet — click "Download Shiro’s Voice" first.');
                        return;
                      }
                      await playCachedPhraseIfUnmuted(v.id);
                    } catch (e) {
                      onToast(String(e));
                    }
                  }}
                >
                  <Play size={11} /> {v.label}
                </button>
              ))}
            </div>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, paddingTop: 4 }}>
            <button className="btn" type="button" onClick={() => void handleExport()}>
              <Download size={14} /> Save Backup
            </button>
            <label className="btn" style={{ cursor: 'pointer' }}>
              <Upload size={14} /> Restore Backup
              <input type="file" accept="application/json" hidden onChange={(e) => void handleImport(e)} />
            </label>
            <button
              className="btn"
              type="button"
              onClick={() => {
                onClose();
                onPreviewBirthday();
              }}
            >
              <Gift size={14} /> Preview Birthday Screen
            </button>
          </div>

          <div style={{ fontSize: 11.5, color: 'var(--text-muted)', paddingTop: 6 }}>
            Shiro replies today: <strong>{aiCallsToday}</strong> · Your journal and sleep always stay private on this laptop.
          </div>
        </div>
      </div>
    </div>
  );
}
