import { useEffect, useState } from 'react';
import { Flame, GitBranch, RefreshCw, X } from 'lucide-react';
import { api } from '../lib/api';
import { GitHubStats } from '../types/schemas';

const LEVEL_COLORS = [
  'rgba(255,255,255,0.14)',
  'rgba(113,186,133,0.40)',
  'rgba(113,186,133,0.65)',
  'rgba(113,186,133,0.85)',
  '#71BA85',
];

interface Props {
  onToast: (message: string) => void;
}

export function GitHubDrawer({ onToast }: Props) {
  const [open, setOpen] = useState(false);
  const [stats, setStats] = useState<GitHubStats | null>(null);
  const [urlInput, setUrlInput] = useState('');
  const [editing, setEditing] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        const cached = await api.githubGetCached();
        if (cached) {
          setStats(cached);
          setUrlInput(cached.profile_url);
        }
        const refreshed = await api.githubRefresh();
        if (refreshed) setStats(refreshed);
      } catch {
        // stay silent offline or outside Tauri
      }
    })();
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!urlInput.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const next = await api.githubSetAndFetch(urlInput.trim());
      setStats(next);
      setEditing(false);
      onToast(`Loaded GitHub stats for ${next.username}!`);
    } catch (err) {
      setError(String(err));
    } finally {
      setLoading(false);
    }
  };

  const handleRefresh = async () => {
    setLoading(true);
    setError(null);
    try {
      const next = await api.githubRefresh();
      if (next) {
        setStats(next);
        onToast(next.cached_offline ? 'Offline — showing saved stats.' : 'GitHub stats updated!');
      }
    } catch (err) {
      setError(String(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <aside
      className={`gh-edge-wrap ${open ? 'is-open' : ''}`}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => {
        if (!editing && stats) setOpen(false);
        else if (!urlInput.trim()) setOpen(false);
      }}
      aria-label="GitHub drawer"
    >
      <button
        type="button"
        className="tt-vertical-tab gh-vertical-tab"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label="Toggle GitHub stats"
      >
        {'GITHUB'.split('').map((ch, idx) => (
          <span key={idx}>{ch}</span>
        ))}
      </button>

      {open && (
        <div className="tt-panel glass-card" style={{ width: 'min(340px, 82vw)' }}>
          <div className="card-header" style={{ marginBottom: 8 }}>
            <div className="card-title-group">
              <GitBranch size={16} />
              <h2 className="card-title">{stats && !editing ? `@${stats.username}` : 'GitHub Stats'}</h2>
            </div>
            <div style={{ display: 'flex', gap: 4 }}>
              {stats && !editing && (
                <>
                  <button
                    className="btn btn-icon"
                    type="button"
                    disabled={loading}
                    onClick={() => void handleRefresh()}
                    title="Refresh stats"
                  >
                    <RefreshCw size={13} />
                  </button>
                  <button
                    className="btn"
                    type="button"
                    style={{ padding: '4px 8px', fontSize: 11 }}
                    onClick={() => setEditing(true)}
                  >
                    Change
                  </button>
                </>
              )}
              <button
                className="btn btn-icon"
                type="button"
                onClick={() => {
                  setEditing(false);
                  setOpen(false);
                }}
                aria-label="Close GitHub panel"
              >
                <X size={14} />
              </button>
            </div>
          </div>

          {error && (
            <div style={{ fontSize: 11.5, color: 'var(--coral)', fontWeight: 700, marginBottom: 6 }}>
              {error}
            </div>
          )}

          {!stats || editing ? (
            <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                Paste your GitHub profile URL to track your contributions and daily streak.
              </div>
              <input
                className="input"
                type="text"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="https://github.com/your-username"
                required
              />
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
                {stats && (
                  <button className="btn" type="button" onClick={() => setEditing(false)}>
                    Cancel
                  </button>
                )}
                <button className="btn btn-primary" type="submit" disabled={loading}>
                  {loading ? 'Loading…' : 'Save & Load'}
                </button>
              </div>
            </form>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
                <div className="gh-stat-box">
                  <div className="gh-stat-num">{stats.total_contributions}</div>
                  <div className="gh-stat-lbl">Last Year</div>
                </div>
                <div className="gh-stat-box">
                  <div className="gh-stat-num" style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                    <Flame size={14} color="var(--coral)" />
                    {stats.current_streak}d
                  </div>
                  <div className="gh-stat-lbl">Streak</div>
                </div>
                <div className="gh-stat-box">
                  <div className="gh-stat-num">{stats.today_contributions}</div>
                  <div className="gh-stat-lbl">Today</div>
                </div>
              </div>

              <div>
                <div style={{ fontSize: 10.5, color: 'var(--text-muted)', marginBottom: 5, display: 'flex', justifyContent: 'space-between' }}>
                  <span>Last 12 weeks</span>
                  <span>Best streak: {stats.longest_streak}d</span>
                </div>
                <div className="gh-heatmap" aria-label="Contribution heatmap">
                  {stats.recent_days.map((d) => (
                    <span
                      key={d.date}
                      title={`${d.date}: ${d.count} contribution${d.count === 1 ? '' : 's'}`}
                      style={{
                        background: LEVEL_COLORS[Math.min(4, Math.max(0, d.level))],
                      }}
                    />
                  ))}
                </div>
              </div>
              {stats.cached_offline && (
                <div style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                  Offline — showing last saved snapshot.
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </aside>
  );
}
