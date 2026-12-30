import { useState } from 'react';
import { KeyRound, Sparkles } from 'lucide-react';
import { api } from '../lib/api';

interface Props {
  open: boolean;
  onComplete: () => void;
}

export function WelcomeModal({ open, onComplete }: Props) {
  const [name, setName] = useState('');
  const [dob, setDob] = useState('');
  const [readingTime, setReadingTime] = useState('21:00');
  const [saving, setSaving] = useState(false);

  if (!open) return null;

  const finish = async () => {
    setSaving(true);
    try {
      await api.settingsSet('user_name', name.trim() || 'Friend');
      if (dob) {
        await api.settingsSet('dob', dob);
        await api.settingsSet('birthday', dob.slice(5, 10)); // MM-DD
      }
      await api.settingsSet('reminder_reading', readingTime);
      await api.settingsSet('welcome_completed', 'true');
      onComplete();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Welcome to Shiro">
      <div className="modal-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <img src="/shiro-logo.png" alt="Shiro logo" className="shiro-logo-img" style={{ width: 42, height: 42, borderRadius: 12 }} />
          <div>
            <h2 className="heading-display" style={{ fontSize: '1.45rem', margin: 0 }}>
              Welcome to Shiro
            </h2>
            <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              Desktop planner, study bookshelf & AI assistant
            </div>
          </div>
        </div>

        <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12.5, fontWeight: 600 }}>
          Your Name
          <input className="input" placeholder="What should Shiro call you?" value={name} onChange={(e) => setName(e.target.value)} />
        </label>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12.5, fontWeight: 600 }}>
            Date of Birth
            <input className="input" type="date" value={dob} onChange={(e) => setDob(e.target.value)} />
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12.5, fontWeight: 600 }}>
            Daily Reading Reminder
            <input className="input" type="time" value={readingTime} onChange={(e) => setReadingTime(e.target.value)} />
          </label>
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, paddingTop: 4 }}>
          <button className="btn" type="button" onClick={() => void api.openKeyFile()}>
            <KeyRound size={14} /> Open key file (optional)
          </button>
          <button className="btn btn-primary" type="button" disabled={saving} onClick={() => void finish()}>
            <Sparkles size={14} /> Get started
          </button>
        </div>
      </div>
    </div>
  );
}
