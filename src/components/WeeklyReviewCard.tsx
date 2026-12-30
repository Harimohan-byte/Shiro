import { useEffect, useState } from 'react';
import { Award, RefreshCw } from 'lucide-react';
import { api } from '../lib/api';
import { WeeklyReviewRecord } from '../types/schemas';

export function WeeklyReviewCard() {
  const [reviews, setReviews] = useState<WeeklyReviewRecord[]>([]);
  const [index, setIndex] = useState(0);
  const [loading, setLoading] = useState(false);

  const load = async () => {
    try {
      const list = await api.reviewList();
      setReviews(list);
      setIndex(0);
    } catch {
      // ignore outside Tauri
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const generateNow = async () => {
    setLoading(true);
    try {
      await api.reviewGenerateNow(true);
      await load();
    } finally {
      setLoading(false);
    }
  };

  const current = reviews[index];

  return (
    <section className="glass-card cell-review" aria-label="Weekly Review">
      <div className="card-header">
        <div className="card-title-group">
          <Award size={16} color="var(--butter)" />
          <h2 className="card-title">Weekly Review</h2>
        </div>
        <div style={{ display: 'flex', gap: 6 }}>
          {reviews.length > 1 && (
            <select
              className="select"
              style={{ padding: '4px 8px', fontSize: 11, width: 'auto' }}
              value={index}
              onChange={(e) => setIndex(Number(e.target.value))}
            >
              {reviews.map((r, i) => (
                <option key={r.week_start} value={i}>
                  Week of {r.week_start}
                </option>
              ))}
            </select>
          )}
          <button
            className="btn btn-icon"
            type="button"
            disabled={loading}
            onClick={() => void generateNow()}
            title="Refresh weekly review (tasks & reading only — no sleep or journal)"
          >
            <RefreshCw size={14} />
          </button>
        </div>
      </div>

      <div className="card-scroll">
        {!current ? (
          <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', padding: '8px 2px' }}>
            Reviews run every Sunday at 7 PM using only your tasks and reading — never your sleep or journal. Click refresh to check this week now.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div className="heading-display" style={{ fontSize: '1.02rem' }}>
                {current.review?.headline ?? `Week of ${current.week_start}`}
              </div>
              {current.review && (
                <span className="badge badge-done" style={{ fontFamily: 'var(--font-mono)', fontSize: 12 }}>
                  {current.review.rating}/10
                </span>
              )}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
              <div style={{ padding: 8, borderRadius: 12, background: 'var(--card-bg-strong)', textAlign: 'center' }}>
                <div style={{ fontFamily: 'var(--font-mono)', fontSize: 16, fontWeight: 700 }}>
                  {current.stats.college_done_on_time + current.stats.self_study_done_on_time}
                </div>
                <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>On time</div>
              </div>
              <div style={{ padding: 8, borderRadius: 12, background: 'var(--card-bg-strong)', textAlign: 'center' }}>
                <div style={{ fontFamily: 'var(--font-mono)', fontSize: 16, fontWeight: 700 }}>
                  {current.stats.college_missed + current.stats.self_study_missed}
                </div>
                <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>Missed</div>
              </div>
              <div style={{ padding: 8, borderRadius: 12, background: 'var(--card-bg-strong)', textAlign: 'center' }}>
                <div style={{ fontFamily: 'var(--font-mono)', fontSize: 16, fontWeight: 700 }}>
                  {current.stats.reading_days}d
                </div>
                <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>Read</div>
              </div>
            </div>

            {current.review ? (
              <div style={{ fontSize: 12, lineHeight: 1.45, color: 'var(--text-secondary)' }}>
                {current.review.praised.length > 0 && (
                  <div>
                    <strong>Wins:</strong> {current.review.praised.join(' · ')}
                  </div>
                )}
                {current.review.improve.length > 0 && (
                  <div style={{ marginTop: 3 }}>
                    <strong>Next steps:</strong> {current.review.improve.join(' · ')}
                  </div>
                )}
                {current.review.book_note && (
                  <div style={{ marginTop: 3 }}>
                    <strong>Reading:</strong> {current.review.book_note}
                  </div>
                )}
              </div>
            ) : (
              <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                Your weekly summary is saved. Add an assistant key in Settings for Hari’s personal note.
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
