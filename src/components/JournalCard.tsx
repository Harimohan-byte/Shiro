import { useEffect, useState } from 'react';
import { listen } from '@tauri-apps/api/event';
import { Lock, LockOpen, Send, ShieldCheck, Trash2 } from 'lucide-react';
import { api } from '../lib/api';
import { JournalEntryDecrypted, JournalStatus } from '../types/schemas';

export function JournalCard() {
  const [status, setStatus] = useState<JournalStatus>({
    has_password: false,
    is_unlocked: false,
    entry_count: 0,
  });
  const [entries, setEntries] = useState<JournalEntryDecrypted[]>([]);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const refreshStatus = async () => {
    try {
      const s = await api.getJournalStatus();
      setStatus(s);
      if (s.is_unlocked) {
        const list = await api.listJournalEntries();
        setEntries(list);
      } else {
        setEntries([]);
      }
    } catch {
      // ignore if outside Tauri
    }
  };

  useEffect(() => {
    void refreshStatus();
    const unlistenPromise = listen('journal-locked', () => {
      setStatus((prev) => ({ ...prev, is_unlocked: false }));
      setEntries([]);
      setDraft('');
    });
    return () => {
      void unlistenPromise.then((fn) => fn());
    };
  }, []);

  // Auto-lock after 5 minutes of idle while unlocked
  useEffect(() => {
    if (!status.is_unlocked) return;
    let timer = window.setTimeout(() => {
      void api.lockJournal();
      setStatus((prev) => ({ ...prev, is_unlocked: false }));
      setEntries([]);
      setDraft('');
    }, 5 * 60 * 1000);

    const resetTimer = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        void api.lockJournal();
        setStatus((prev) => ({ ...prev, is_unlocked: false }));
        setEntries([]);
        setDraft('');
      }, 5 * 60 * 1000);
    };
    window.addEventListener('pointerdown', resetTimer);
    window.addEventListener('keydown', resetTimer);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pointerdown', resetTimer);
      window.removeEventListener('keydown', resetTimer);
    };
  }, [status.is_unlocked]);

  const handleSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password.length < 4) {
      setError('Password must be at least 4 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      await api.setupJournalPassword(password);
      setPassword('');
      setConfirmPassword('');
      await refreshStatus();
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const ok = await api.unlockJournal(password);
      setPassword('');
      if (!ok) {
        setError('Wrong password. Please try again.');
        return;
      }
      await refreshStatus();
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleLock = async () => {
    await api.lockJournal();
    setStatus((prev) => ({ ...prev, is_unlocked: false }));
    setEntries([]);
    setDraft('');
  };

  const handleSaveEntry = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!draft.trim()) return;
    try {
      await api.saveJournalEntry({ text: draft.trim() });
      setDraft('');
      await refreshStatus();
    } catch (err) {
      setError(String(err));
    }
  };

  const handleDeleteEntry = async (id: string) => {
    await api.deleteJournalEntry(id);
    await refreshStatus();
  };

  return (
    <section
      className="glass-card card-compact"
      aria-label="Private Journal"
      style={status.is_unlocked ? { maxHeight: '320px' } : undefined}
    >
      <div className="card-header" style={{ marginBottom: 6 }}>
        <div className="card-title-group">
          {status.is_unlocked ? <LockOpen size={15} color="var(--sage)" /> : <Lock size={15} />}
          <h2 className="card-title">Journal</h2>
          <span className="badge" style={{ background: 'rgba(113, 186, 133, 0.26)' }}>
            <ShieldCheck size={11} /> Private
          </span>
        </div>
        {status.is_unlocked && (
          <button className="btn btn-icon" type="button" onClick={() => void handleLock()} title="Lock journal">
            <Lock size={13} />
          </button>
        )}
      </div>

      {!status.has_password ? (
        <form onSubmit={handleSetup} className="card-scroll" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', lineHeight: 1.35 }}>
            Pick a password (at least 4 characters) to keep your journal private on this laptop.{' '}
            <strong>Keep it safe — it can’t be reset.</strong>
          </div>
          <input
            className="input"
            type="password"
            placeholder="New password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
          <input
            className="input"
            type="password"
            placeholder="Confirm password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            required
          />
          {error && <div style={{ fontSize: 11.5, color: 'var(--coral)', fontWeight: 700 }}>{error}</div>}
          <button className="btn btn-primary" type="submit" disabled={busy}>
            Create My Journal
          </button>
        </form>
      ) : !status.is_unlocked ? (
        <form onSubmit={handleUnlock} style={{ display: 'flex', flexDirection: 'column', gap: 7, marginTop: 2 }}>
          <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
            {status.entry_count} private {status.entry_count === 1 ? 'note' : 'notes'}. Stays on this laptop only.
          </div>
          <input
            className="input"
            type="password"
            placeholder="Enter password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
          {error && <div style={{ fontSize: 11.5, color: 'var(--coral)', fontWeight: 700 }}>{error}</div>}
          <button className="btn btn-primary" type="submit" disabled={busy}>
            <LockOpen size={13} /> Open Journal
          </button>
        </form>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 7, flex: 1, minHeight: 0 }}>
          <form onSubmit={handleSaveEntry} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <textarea
              className="journal-textarea"
              rows={5}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                  e.preventDefault();
                  void handleSaveEntry();
                }
              }}
              placeholder="Write whatever is on your mind today… (Ctrl+Enter to save)"
            />
            <button className="btn btn-primary" type="submit" style={{ alignSelf: 'flex-end', padding: '5px 12px' }}>
              <Send size={12} /> Save note
            </button>
          </form>
          <div className="card-scroll">
            {entries.length === 0 ? (
              <div style={{ fontSize: 11.5, color: 'var(--text-muted)', padding: '4px 2px' }}>
                No notes yet. Your words stay private here.
              </div>
            ) : (
              entries.map((entry) => (
                <div
                  key={entry.id}
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    justifyContent: 'space-between',
                    gap: 6,
                    padding: '7px 9px',
                    borderRadius: 12,
                    background: 'var(--card-bg-strong)',
                    marginBottom: 5,
                    fontSize: 12,
                  }}
                >
                  <div style={{ whiteSpace: 'pre-wrap', lineHeight: 1.4 }}>
                    <div style={{ fontSize: 10.5, color: 'var(--text-muted)', fontWeight: 700, marginBottom: 2 }}>
                      {entry.entry_date}
                    </div>
                    <div>{entry.text}</div>
                  </div>
                  <button
                    className="btn btn-icon"
                    type="button"
                    style={{ padding: 4 }}
                    onClick={() => void handleDeleteEntry(entry.id)}
                    aria-label="Delete note"
                  >
                    <Trash2 size={11} />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </section>
  );
}
