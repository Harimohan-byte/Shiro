import { useEffect, useState } from 'react';
import { Code2, Flame, GitBranch, RefreshCw, Terminal, Trophy } from 'lucide-react';
import { api } from '../lib/api';
import { CodeforcesStats, DsaStats, GitHubStats } from '../types/schemas';

const LEVEL_COLORS = [
  'rgba(128,128,160,0.18)',
  'rgba(88,176,113,0.40)',
  'rgba(88,176,113,0.65)',
  'rgba(88,176,113,0.85)',
  '#58B071',
];

interface Props {
  onToast: (msg: string) => void;
}

export function MyStatsView({ onToast }: Props) {
  const [gh, setGh] = useState<GitHubStats | null>(null);
  const [ghInput, setGhInput] = useState('');
  const [lc, setLc] = useState<DsaStats | null>(null);
  const [lcInput, setLcInput] = useState('');
  const [cf, setCf] = useState<CodeforcesStats | null>(null);
  const [cfInput, setCfInput] = useState('');
  const [loading, setLoading] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        const [g, l, c] = await Promise.all([
          api.githubGetCached(),
          api.dsaGetCached(),
          api.cfGetCached(),
        ]);
        if (g) { setGh(g); setGhInput(g.profile_url); }
        if (l) { setLc(l); setLcInput(l.profile_url); }
        if (c) { setCf(c); setCfInput(c.profile_url); }
      } catch {}
    })();
  }, []);

  const totalLc = lc ? Math.max(1, lc.total_solved) : 1;

  return (
    <div className="shiro-page">
      <div className="shiro-page-header">
        <div>
          <h1 className="heading-display" style={{ fontSize: '1.65rem' }}>My Stats</h1>
          <p className="greeting-sub">GitHub, LeetCode & Codeforces — cached locally for fast offline viewing.</p>
        </div>
      </div>

      <div className="stats-grid-3">
        {/* GitHub */}
        <section className="glass-card" style={{ gap: 12 }}>
          <div className="card-header" style={{ marginBottom: 0 }}>
            <div className="card-title-group">
              <GitBranch size={16} color="var(--sage)" />
              <h2 className="card-title">{gh ? `GitHub · @${gh.username}` : 'GitHub'}</h2>
            </div>
            {gh && (
              <button
                className="btn btn-icon"
                type="button"
                disabled={loading === 'gh'}
                onClick={async () => {
                  setLoading('gh');
                  try {
                    const next = await api.githubRefresh();
                    if (next) setGh(next);
                  } catch (e) { onToast(String(e)); }
                  finally { setLoading(null); }
                }}
              >
                <RefreshCw size={13} />
              </button>
            )}
          </div>
          <form
            style={{ display: 'flex', gap: 6 }}
            onSubmit={async (e) => {
              e.preventDefault();
              setLoading('gh');
              try {
                const next = await api.githubSetAndFetch(ghInput);
                setGh(next);
                onToast(`Loaded GitHub for ${next.username}`);
              } catch (err) { onToast(String(err)); }
              finally { setLoading(null); }
            }}
          >
            <input className="input" placeholder="github.com/username" value={ghInput} onChange={(e) => setGhInput(e.target.value)} />
            <button className="btn btn-primary" type="submit" disabled={loading === 'gh'}>Load</button>
          </form>
          {gh && (
            <>
              <div className="mini-stat-row">
                <div className="gh-stat-box"><div className="gh-stat-num">{gh.total_contributions}</div><div className="gh-stat-lbl">Last Year</div></div>
                <div className="gh-stat-box"><div className="gh-stat-num"><Flame size={13} color="var(--coral)" /> {gh.current_streak}d</div><div className="gh-stat-lbl">Streak</div></div>
                <div className="gh-stat-box"><div className="gh-stat-num">{gh.today_contributions}</div><div className="gh-stat-lbl">Today</div></div>
              </div>
              <div className="gh-heatmap">
                {gh.recent_days.map((d) => (
                  <span key={d.date} title={`${d.date}: ${d.count}`} style={{ background: LEVEL_COLORS[Math.min(4, Math.max(0, d.level))] }} />
                ))}
              </div>
            </>
          )}
        </section>

        {/* LeetCode */}
        <section className="glass-card" style={{ gap: 12 }}>
          <div className="card-header" style={{ marginBottom: 0 }}>
            <div className="card-title-group">
              <Code2 size={16} color="var(--butter)" />
              <h2 className="card-title">{lc ? `LeetCode · ${lc.username}` : 'LeetCode'}</h2>
            </div>
            {lc && (
              <button
                className="btn btn-icon"
                type="button"
                disabled={loading === 'lc'}
                onClick={async () => {
                  setLoading('lc');
                  try {
                    const next = await api.dsaRefresh();
                    if (next) setLc(next);
                  } catch (e) { onToast(String(e)); }
                  finally { setLoading(null); }
                }}
              >
                <RefreshCw size={13} />
              </button>
            )}
          </div>
          <form
            style={{ display: 'flex', gap: 6 }}
            onSubmit={async (e) => {
              e.preventDefault();
              setLoading('lc');
              try {
                const next = await api.dsaSetAndFetch(lcInput);
                setLc(next);
                onToast(`Loaded LeetCode for ${next.username}`);
              } catch (err) { onToast(String(err)); }
              finally { setLoading(null); }
            }}
          >
            <input className="input" placeholder="leetcode.com/u/username" value={lcInput} onChange={(e) => setLcInput(e.target.value)} />
            <button className="btn btn-primary" type="submit" disabled={loading === 'lc'}>Load</button>
          </form>
          {lc && (
            <>
              <div className="mini-stat-row">
                <div className="gh-stat-box"><div className="gh-stat-num">{lc.total_solved}</div><div className="gh-stat-lbl">Solved</div></div>
                <div className="gh-stat-box"><div className="gh-stat-num"><Flame size={13} color="var(--coral)" /> {lc.streak}d</div><div className="gh-stat-lbl">Streak</div></div>
                <div className="gh-stat-box"><div className="gh-stat-num">{lc.total_active_days}</div><div className="gh-stat-lbl">Active</div></div>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 11.5 }}>
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>Easy</span><strong>{lc.easy_solved}</strong></div>
                  <div className="dsa-bar-track"><div className="dsa-bar-fill" style={{ width: `${Math.round((lc.easy_solved / totalLc) * 100)}%`, background: 'var(--sage)' }} /></div>
                </div>
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>Medium</span><strong>{lc.medium_solved}</strong></div>
                  <div className="dsa-bar-track"><div className="dsa-bar-fill" style={{ width: `${Math.round((lc.medium_solved / totalLc) * 100)}%`, background: 'var(--butter)' }} /></div>
                </div>
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>Hard</span><strong>{lc.hard_solved}</strong></div>
                  <div className="dsa-bar-track"><div className="dsa-bar-fill" style={{ width: `${Math.round((lc.hard_solved / totalLc) * 100)}%`, background: 'var(--coral)' }} /></div>
                </div>
              </div>
            </>
          )}
        </section>

        {/* Codeforces */}
        <section className="glass-card" style={{ gap: 12 }}>
          <div className="card-header" style={{ marginBottom: 0 }}>
            <div className="card-title-group">
              <Terminal size={16} color="var(--sky)" />
              <h2 className="card-title">{cf ? `Codeforces · ${cf.handle}` : 'Codeforces'}</h2>
            </div>
            {cf && (
              <button
                className="btn btn-icon"
                type="button"
                disabled={loading === 'cf'}
                onClick={async () => {
                  setLoading('cf');
                  try {
                    const next = await api.cfRefresh();
                    if (next) setCf(next);
                  } catch (e) { onToast(String(e)); }
                  finally { setLoading(null); }
                }}
              >
                <RefreshCw size={13} />
              </button>
            )}
          </div>
          <form
            style={{ display: 'flex', gap: 6 }}
            onSubmit={async (e) => {
              e.preventDefault();
              setLoading('cf');
              try {
                const next = await api.cfSetAndFetch(cfInput);
                setCf(next);
                onToast(`Loaded Codeforces for ${next.handle}`);
              } catch (err) { onToast(String(err)); }
              finally { setLoading(null); }
            }}
          >
            <input className="input" placeholder="codeforces.com/profile/handle" value={cfInput} onChange={(e) => setCfInput(e.target.value)} />
            <button className="btn btn-primary" type="submit" disabled={loading === 'cf'}>Load</button>
          </form>
          {cf && (
            <>
              <div className="mini-stat-row">
                <div className="gh-stat-box"><div className="gh-stat-num">{cf.rating ?? '—'}</div><div className="gh-stat-lbl">Rating</div></div>
                <div className="gh-stat-box"><div className="gh-stat-num">{cf.max_rating ?? '—'}</div><div className="gh-stat-lbl">Max</div></div>
                <div className="gh-stat-box"><div className="gh-stat-num">{cf.solved_count}</div><div className="gh-stat-lbl">Solved</div></div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--text-secondary)' }}>
                <Trophy size={14} color="var(--sky)" />
                Rank: <strong style={{ textTransform: 'capitalize' }}>{cf.rank ?? 'Unrated'}</strong>
                {cf.max_rank && <span>(Peak: {cf.max_rank})</span>}
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
