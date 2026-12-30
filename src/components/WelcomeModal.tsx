import { useState } from 'react';
import { KeyRound, Sparkles } from 'lucide-react';
import { api } from '../lib/api';

interface Props {
  open: boolean;
  onComplete: () => void;
}

export function WelcomeModal({ open, onComplete }: Props) {
  const [name, setName] = useState('');
  const [readingTime, setReadingTime] = useState('21:00');
  const [saving, setSaving] = useState(false);

  if (!open) return null;

  const finish = async () => {
    setSaving(true);
    try {
      await api.settingsSet('user_name', name.trim() || 'Friend');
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
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <Sparkles size={24} color="var(--sky)" />
          <h2 className="heading-display" style={{ fontSize: '1.5rem', margin: 0 }}>
            Welcome to Shiro
          </h2>
        </div>
        <div style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
          Your desktop planner, local RAG study bookshelf, and AI assistant. Everything works offline out of the box — API keys are optional.
        </div>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12.5, fontWeight: 600 }}>
          What should Shiro call you?
          <input className="input" placeholder="Your name" value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12.5, fontWeight: 600 }}>
          Daily reading reminder
          <input className="input" type="time" value={readingTime} onChange={(e) => setReadingTime(e.target.value)} />
        </label>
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
