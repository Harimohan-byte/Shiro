import { useEffect, useState } from 'react';
import { BookOpen, CheckCircle2, Coffee, RefreshCw, Sparkles, X } from 'lucide-react';
import { api } from '../lib/api';
import { ReadingState } from '../types/schemas';

const GENRE_OPTIONS = [
  'fiction',
  'mystery',
  'romance',
  'fantasy',
  'science_fiction',
  'self_help',
  'biography',
  'poetry',
];

interface Props {
  onToast: (message: string) => void;
}

export function ReadingCornerCard({ onToast }: Props) {
  const [state, setState] = useState<ReadingState>({
    active_book: null,
    suggestions: [],
    completed_books: [],
    read_today: false,
    reading_days_this_week: 0,
    genres: ['fiction', 'mystery', 'romance'],
    offline_fallback: false,
  });
  const [pageInput, setPageInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [celebrating, setCelebrating] = useState(false);
  const [showGenres, setShowGenres] = useState(false);

  const load = async () => {
    try {
      const s = await api.readingGetState();
      setState(s);
      if (s.active_book) setPageInput(String(s.active_book.current_page));
    } catch {
      // ignore if outside Tauri
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const refreshSuggestions = async () => {
    setLoading(true);
    try {
      const s = await api.readingRefreshSuggestions();
      setState(s);
      if (s.offline_fallback) {
        onToast('Offline — showing cached book suggestions.');
      }
    } finally {
      setLoading(false);
    }
  };

  const toggleGenre = async (g: string) => {
    const next = state.genres.includes(g)
      ? state.genres.filter((x) => x !== g)
      : [...state.genres, g];
    const updated = await api.readingSetGenres(next.length ? next : ['fiction']);
    setState((prev) => ({ ...prev, genres: updated }));
  };

  const handleLogToday = async () => {
    if (!state.active_book) return;
    const p = parseInt(pageInput, 10);
    const s = await api.readingLogToday(
      state.active_book.ol_key,
      Number.isFinite(p) ? p : undefined,
      undefined
    );
    setState(s);
    onToast('Coffee and one chapter — logged for today!');
  };

  const handleComplete = async () => {
    if (!state.active_book) return;
    setCelebrating(true);
    const s = await api.readingCompleteBook(state.active_book.ol_key);
    setState(s);
    onToast('Book completed! Here are 3 fresh suggestions.');
    window.setTimeout(() => setCelebrating(false), 2600);
  };

  const active = state.active_book;
  const totalPages = active?.pages && active.pages > 0 ? active.pages : 300;
  const pct = active
    ? Math.max(4, Math.min(100, Math.round((active.current_page / totalPages) * 100)))
    : 0;

  return (
    <section className="glass-card card-compact" aria-label="Reading Corner">
      <div className="card-header">
        <div className="card-title-group">
          <BookOpen size={16} color="var(--mocha)" />
          <h2 className="card-title">Reading Corner</h2>
          <span className="badge" style={{ background: 'rgba(139, 94, 74, 0.22)' }}>
            {state.reading_days_this_week}d this week
          </span>
          {celebrating && (
            <span className="badge badge-done">
              <Sparkles size={11} /> Book finished!
            </span>
          )}
        </div>
        <div style={{ display: 'flex', gap: 6 }}>
          <button className="btn" type="button" onClick={() => setShowGenres((v) => !v)}>
            Genres
          </button>
          <button
            className="btn btn-icon"
            type="button"
            disabled={loading}
            onClick={() => void refreshSuggestions()}
            title="Get new book picks"
          >
            <RefreshCw size={14} />
          </button>
        </div>
      </div>

      {showGenres && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
          {GENRE_OPTIONS.map((g) => {
            const selected = state.genres.includes(g);
            return (
              <button
                key={g}
                type="button"
                className={`btn ${selected ? 'btn-primary' : ''}`}
                style={{ padding: '4px 10px', fontSize: 11 }}
                onClick={() => void toggleGenre(g)}
              >
                {g.replace('_', ' ')}
              </button>
            );
          })}
        </div>
      )}

      {active ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 18, flex: 1, minHeight: 0 }}>
          {/* Coffee cup fill meter */}
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', flexShrink: 0 }}>
            <svg width="88" height="96" viewBox="0 0 88 96" aria-label={`Coffee meter ${pct}%`}>
              <defs>
                <clipPath id="cup-clip">
                  <path d="M12 18 L70 18 L63 76 C62 82, 20 82, 19 76 Z" />
                </clipPath>
              </defs>
              {/* Handle */}
              <path
                d="M66 30 C84 30, 84 60, 64 62"
                stroke="var(--mocha)"
                strokeWidth="7"
                fill="none"
                strokeLinecap="round"
              />
              {/* Cup background */}
              <path
                d="M12 18 L70 18 L63 76 C62 82, 20 82, 19 76 Z"
                fill="rgba(255,255,255,0.45)"
                stroke="var(--mocha)"
                strokeWidth="3"
              />
              {/* Liquid fill */}
              <rect
                x="10"
                y={18 + 64 * (1 - pct / 100)}
                width="62"
                height={64 * (pct / 100) + 4}
                fill="var(--mocha)"
                clipPath="url(#cup-clip)"
                style={{ transition: 'all 320ms ease' }}
              />
              <text
                x="41"
                y="54"
                textAnchor="middle"
                fill={pct > 45 ? '#FFFFFF' : 'var(--text-primary)'}
                style={{ fontFamily: 'var(--font-mono)', fontSize: 14, fontWeight: 700 }}
              >
                {pct}%
              </text>
            </svg>
          </div>

          <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div>
              <div className="heading-display" style={{ fontSize: '1.15rem' }}>
                {active.title}
              </div>
              <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                {active.author ?? 'Unknown author'} · Page {active.current_page} / {totalPages}
              </div>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
              <input
                className="input"
                type="number"
                min={0}
                max={totalPages}
                style={{ width: 92 }}
                value={pageInput}
                onChange={(e) => setPageInput(e.target.value)}
                aria-label="Current page"
              />
              <button className="btn btn-primary" type="button" onClick={() => void handleLogToday()}>
                <Coffee size={14} /> {state.read_today ? 'Logged today ✓' : 'I read today'}
              </button>
              <button className="btn" type="button" onClick={() => void handleComplete()}>
                <CheckCircle2 size={14} /> Completed
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="card-scroll">
          {state.suggestions.length === 0 ? (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                padding: '12px 6px',
              }}
            >
              <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
                Pick your favourite genres to get 3 cozy book suggestions.
              </div>
              <button className="btn btn-primary" type="button" onClick={() => void refreshSuggestions()} disabled={loading}>
                {loading ? 'Loading...' : 'Find 3 Books'}
              </button>
            </div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 10 }}>
              {state.suggestions.map((b) => (
                <div
                  key={b.ol_key}
                  style={{
                    padding: 10,
                    borderRadius: 16,
                    background: 'var(--card-bg-strong)',
                    border: '1px solid var(--input-border)',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    gap: 8,
                  }}
                >
                  <div>
                    <div style={{ fontSize: 12.5, fontWeight: 700, lineHeight: 1.25 }}>{b.title}</div>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 3 }}>
                      {b.author ?? 'Recommended'}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 5 }}>
                    <button
                      className="btn btn-primary"
                      type="button"
                      style={{ flex: 1, padding: '5px 8px', fontSize: 11 }}
                      onClick={async () => setState(await api.readingChooseBook(b.ol_key))}
                    >
                      Read this
                    </button>
                    <button
                      className="btn btn-icon"
                      type="button"
                      style={{ padding: 5 }}
                      onClick={async () => setState(await api.readingSkipBook(b.ol_key))}
                      title="Skip this book"
                    >
                      <X size={12} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
