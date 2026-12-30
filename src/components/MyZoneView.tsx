import { useEffect, useState } from 'react';
import { CalendarDays, Check, Copy, Plus, Utensils } from 'lucide-react';
import { JournalCard } from './JournalCard';
import { ReadingCornerCard } from './ReadingCornerCard';
import { api } from '../lib/api';
import { TimetableState } from '../types/schemas';

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;
const HOURS = ['09:00', '10:00', '11:00', '12:00', '13:00', '14:00', '15:00', '16:00', '17:00'];

const TIMETABLE_PROMPT = `Convert the uploaded semester timetable PDF/image into ONLY valid JSON matching this format (09:00–18:00, 13:00–14:00 is Lunch Break):\n{\n  "course": "CSE",\n  "semester": 4,\n  "days": { "Monday": [{ "start_time": "09:00", "subject": "DSA", "room": "LT-1" }] }\n}`;

interface Props {
  onToast: (msg: string) => void;
}

export function MyZoneView({ onToast }: Props) {
  const [tt, setTt] = useState<TimetableState | null>(null);
  const [showImport, setShowImport] = useState(false);
  const [jsonInput, setJsonInput] = useState('');
  const [copied, setCopied] = useState(false);

  const load = async () => {
    try {
      setTt(await api.timetableGetState());
    } catch {}
  };

  useEffect(() => {
    void load();
  }, []);

  const todayName = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Kolkata',
    weekday: 'long',
  }).format(new Date());

  return (
    <div className="shiro-page">
      <div className="shiro-page-header">
        <div>
          <h1 className="heading-display" style={{ fontSize: '1.65rem' }}>My Zone</h1>
          <p className="greeting-sub">Your private journal, reading corner, and complete weekly timetable.</p>
        </div>
      </div>

      <div className="zone-top-grid">
        <JournalCard />
        <ReadingCornerCard onToast={onToast} />
      </div>

      {/* Full Weekly Timetable with Today's Column Highlighted */}
      <section className="glass-card" style={{ gap: 10, flex: 1, minHeight: 0 }}>
        <div className="card-header" style={{ marginBottom: 0 }}>
          <div className="card-title-group">
            <CalendarDays size={16} color="var(--sky)" />
            <h2 className="card-title">
              Weekly Timetable {tt ? `· ${tt.course} Sem ${tt.semester}` : ''}
            </h2>
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              className="btn"
              type="button"
              onClick={async () => {
                await navigator.clipboard.writeText(TIMETABLE_PROMPT).catch(() => {});
                setCopied(true);
                onToast('Prompt copied!');
                window.setTimeout(() => setCopied(false), 1800);
              }}
            >
              {copied ? <Check size={12} /> : <Copy size={12} />} Copy Prompt
            </button>
            <button className="btn btn-primary" type="button" onClick={() => setShowImport((v) => !v)}>
              <Plus size={12} /> Import JSON
            </button>
          </div>
        </div>

        {showImport && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <textarea
              className="journal-textarea"
              rows={4}
              value={jsonInput}
              onChange={(e) => setJsonInput(e.target.value)}
              placeholder='Paste timetable JSON here…'
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
              <button className="btn" type="button" onClick={() => setShowImport(false)}>Cancel</button>
              <button
                className="btn btn-primary"
                type="button"
                onClick={async () => {
                  try {
                    const updated = await api.timetableImportJson(jsonInput);
                    setTt(updated);
                    setJsonInput('');
                    setShowImport(false);
                    onToast('Timetable saved!');
                  } catch (e) {
                    onToast(String(e));
                  }
                }}
              >
                Save Timetable
              </button>
            </div>
          </div>
        )}

        <div className="card-scroll">
          <table className="tt-week-table">
            <thead>
              <tr>
                <th>Time</th>
                {DAYS.map((d) => (
                  <th key={d} className={d === todayName ? 'tt-col-today' : ''}>
                    {d.slice(0, 3)} {d === todayName ? '• Today' : ''}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {HOURS.map((hr, idx) => {
                const isLunch = hr === '13:00';
                return (
                  <tr key={hr} className={isLunch ? 'tt-row-lunch' : ''}>
                    <td style={{ fontFamily: 'var(--font-mono)', fontSize: 10.5, fontWeight: 700, whiteSpace: 'nowrap' }}>
                      {hr}
                    </td>
                    {isLunch ? (
                      <td colSpan={6} style={{ textAlign: 'center', fontSize: 11.5, fontWeight: 700 }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                          <Utensils size={12} /> Lunch Break (1 PM – 2 PM)
                        </span>
                      </td>
                    ) : (
                      DAYS.map((d) => {
                        const slot = tt?.all_slots.find((s) => s.day === d && s.slot_index === idx);
                        return (
                          <td key={d} className={d === todayName ? 'tt-col-today' : ''}>
                            {slot?.subject ? (
                              <div>
                                <div style={{ fontWeight: 700, fontSize: 11 }}>{slot.subject}</div>
                                {slot.room && <div style={{ fontSize: 9.5, color: 'var(--text-muted)' }}>{slot.room}</div>}
                              </div>
                            ) : (
                              <span style={{ opacity: 0.35, fontSize: 10 }}>—</span>
                            )}
                          </td>
                        );
                      })
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
