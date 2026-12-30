import { useEffect, useState } from 'react';
import { Code2, Flame, RefreshCw, Trophy, X } from 'lucide-react';
import { api } from '../lib/api';
import { DsaStats } from '../types/schemas';

interface Props {
  onToast: (message: string) => void;
}

export function DsaDrawer({ onToast }: Props) {
  const [open, setOpen] = useState(false);
  const [stats, setStats] = useState<DsaStats | null>(null);
  const [urlInput, setUrlInput] = useState('');
  const [editing, setEditing] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        const cached = await api.dsaGetCached();
        if (cached) {
          setStats(cached);
          setUrlInput(cached.profile_url);
        }
        const refreshed = await api.dsaRefresh();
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
      const next = await api.dsaSetAndFetch(urlInput.trim());
      setStats(next);
      setEditing(false);
      onToast(`Loaded LeetCode stats for ${next.username}!`);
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
      const next = await api.dsaRefresh();
      if (next) {
        setStats(next);
        onToast(next.cached_offline ? 'Offline — showing saved LeetCode stats.' : 'LeetCode stats updated!');
      }
    } catch (err) {
      setError(String(err));
    } finally {
      setLoading(false);
    }
  };

  const totalDenom = stats ? Math.max(1, stats.total_solved) : 1;

  return (
    <aside
      className={`dsa-edge-wrap ${open ? 'is-open' : ''}`}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => {
        if (!editing && stats) setOpen(false);
        else if (!urlInput.trim()) setOpen(false);
      }}
      aria-label="DSA LeetCode drawer"
    >
      <button
        type="button"
        className="tt-vertical-tab"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label="Toggle DSA LeetCode stats"
      >
        {'DSA'.split('').map((ch, idx) => (
          <span key={idx}>{ch}</span>
        ))}
      </button>

      {open && (
        <div className="tt-panel glass-card" style={{ width: 'min(340px, 82vw)' }}>
          <div className="card-header" style={{ marginBottom: 8 }}>
            <div className="card-title-group">
              <Code2 size={16} color="var(--butter)" />
              <h2 className="card-title">
                {stats && !editing ? `LeetCode · ${stats.username}` : 'DSA · LeetCode'}
              </h2>
            </div>
            <div style={{ display: 'flex', gap: 4 }}>
              {stats && !editing && (
                <>
                  <button
                    className="btn btn-icon"
                    type="button"
                    disabled={loading}
                    onClick={() => void handleRefresh()}
                    title="Refresh LeetCode stats"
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
                aria-label="Close DSA panel"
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
                Paste your LeetCode profile URL or username to track solved problems and your daily streak.
              </div>
              <input
                className="input"
                type="text"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="https://leetcode.com/u/your-username"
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
                  <div className="gh-stat-num">{stats.total_solved}</div>
                  <div className="gh-stat-lbl">Solved</div>
                </div>
                <div className="gh-stat-box">
                  <div className="gh-stat-num" style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                    <Flame size={14} color="var(--coral)" />
                    {stats.streak}d
                  </div>
                  <div className="gh-stat-lbl">Streak</div>
                </div>
                <div className="gh-stat-box">
                  <div className="gh-stat-num">{stats.total_active_days}</div>
                  <div className="gh-stat-lbl">Active Days</div>
                </div>
              </div>

              {/* Difficulty Breakdown Bars */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 7, fontSize: 11.5 }}>
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 3 }}>
                    <span>Easy</span>
                    <strong>{stats.easy_solved}</strong>
                  </div>
                  <div className="dsa-bar-track">
                    <div
                      className="dsa-bar-fill"
                      style={{ width: `${Math.round((stats.easy_solved / totalDenom) * 100)}%`, background: 'var(--sage)' }}
                    />
                  </div>
                </div>
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 3 }}>
                    <span>Medium</span>
                    <strong>{stats.medium_solved}</strong>
                  </div>
                  <div className="dsa-bar-track">
                    <div
                      className="dsa-bar-fill"
                      style={{ width: `${Math.round((stats.medium_solved / totalDenom) * 100)}%`, background: 'var(--butter)' }}
                    />
                  </div>
                </div>
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 3 }}>
                    <span>Hard</span>
                    <strong>{stats.hard_solved}</strong>
                  </div>
                  <div className="dsa-bar-track">
                    <div
                      className="dsa-bar-fill"
                      style={{ width: `${Math.round((stats.hard_solved / totalDenom) * 100)}%`, background: 'var(--coral)' }}
                    />
                  </div>
                </div>
              </div>

              {stats.ranking != null && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5, color: 'var(--text-secondary)' }}>
                  <Trophy size={13} color="var(--butter)" />
                  Global Rank: <strong>#{stats.ranking.toLocaleString()}</strong>
                </div>
              )}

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
