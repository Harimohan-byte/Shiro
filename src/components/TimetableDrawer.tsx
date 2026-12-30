import { useEffect, useState } from 'react';
import { CalendarDays, Check, Copy, GraduationCap, Pencil, Plus, Utensils, X } from 'lucide-react';
import { api } from '../lib/api';
import { TimetableSlot, TimetableState } from '../types/schemas';

const COURSES = ['CSE', 'DSAI', 'ECE'] as const;
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;

const TIMETABLE_PROMPT = `Convert the uploaded B.Tech semester timetable PDF/image into ONLY valid JSON matching this exact format. Classes run from 09:00 to 18:00, and 13:00-14:00 is Lunch Break (skip it). Use 24-hour start_time values (09:00, 10:00, 11:00, 12:00, 14:00, 15:00, 16:00, 17:00). Do not include extra commentary.

{
  "course": "CSE",
  "semester": 4,
  "days": {
    "Monday": [
      { "start_time": "09:00", "subject": "Data Structures", "room": "LT-1", "teacher": "Prof. Sharma" },
      { "start_time": "10:00", "subject": "Discrete Maths", "room": "CR-204" }
    ],
    "Tuesday": [],
    "Wednesday": [],
    "Thursday": [],
    "Friday": [],
    "Saturday": []
  }
}`;

function formatTimeRange(start: string, end: string): string {
  const fmt = (hhmm: string) => {
    const h = parseInt(hhmm.slice(0, 2), 10);
    const period = h >= 12 ? 'PM' : 'AM';
    const h12 = h % 12 === 0 ? 12 : h % 12;
    return `${h12} ${period}`;
  };
  return `${fmt(start)} – ${fmt(end)}`;
}

interface Props {
  onToast: (message: string) => void;
}

export function TimetableDrawer({ onToast }: Props) {
  const [state, setState] = useState<TimetableState | null>(null);
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<'view' | 'import' | 'edit' | 'grades'>('view');
  const [jsonInput, setJsonInput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  // Edit single slot state
  const [editDay, setEditDay] = useState<string>('Monday');
  const [editingSlot, setEditingSlot] = useState<TimetableSlot | null>(null);
  const [slotSubject, setSlotSubject] = useState('');
  const [slotRoom, setSlotRoom] = useState('');
  const [slotTeacher, setSlotTeacher] = useState('');

  // Grades draft map
  const [gradeInputs, setGradeInputs] = useState<Record<number, string>>({});

  const load = async () => {
    try {
      const s = await api.timetableGetState();
      setState(s);
      setEditDay(s.display_day);
      const draft: Record<number, string> = {};
      s.grades.forEach((g) => {
        draft[g.semester] = g.cgpa != null ? String(g.cgpa) : '';
      });
      setGradeInputs(draft);
    } catch {
      // ignore outside Tauri
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const handleCopyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(TIMETABLE_PROMPT);
      setCopied(true);
      onToast('Prompt copied! Paste it with your timetable PDF/JPG.');
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      onToast('Could not copy automatically — select the prompt text and copy.');
    }
  };

  const handleImport = async () => {
    setError(null);
    if (!jsonInput.trim()) {
      setError('Paste the JSON produced by your prompt first.');
      return;
    }
    try {
      const updated = await api.timetableImportJson(jsonInput);
      setState(updated);
      setJsonInput('');
      setMode('view');
      onToast('Timetable imported!');
    } catch (e) {
      setError(String(e));
    }
  };

  const handleSaveSlot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSlot) return;
    try {
      const updated = await api.timetableUpdateSlot({
        day: editDay,
        slotIndex: editingSlot.slot_index,
        subject: slotSubject,
        room: slotRoom || null,
        teacher: slotTeacher || null,
      });
      setState(updated);
      setEditingSlot(null);
      onToast('Class slot updated.');
    } catch (err) {
      setError(String(err));
    }
  };

  const handleSaveGrade = async (sem: number) => {
    const raw = (gradeInputs[sem] ?? '').trim();
    const val = raw === '' ? null : parseFloat(raw);
    if (val !== null && (Number.isNaN(val) || val < 0 || val > 10)) {
      setError('CGPA must be between 0 and 10.');
      return;
    }
    setError(null);
    const updated = await api.timetableSaveGrade(sem, val);
    setState(updated);
    onToast(`Semester ${sem} CGPA saved.`);
  };

  const editDaySlots =
    state?.all_slots.filter((s) => s.day === editDay) ?? state?.day_slots ?? [];

  return (
    <aside
      className={`tt-edge-wrap ${open ? 'is-open' : ''}`}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => {
        if (mode === 'view') setOpen(false);
      }}
      aria-label="Timetable drawer"
    >
      {/* Slim vertical TIMETABLE tab */}
      <button
        type="button"
        className="tt-vertical-tab"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label="Toggle Timetable"
      >
        {'TIMETABLE'.split('').map((ch, idx) => (
          <span key={idx}>{ch}</span>
        ))}
      </button>

      {/* Slide-out Glass Panel */}
      {open && (
        <div className="tt-panel glass-card">
          <div className="card-header" style={{ marginBottom: 8 }}>
            <div className="card-title-group">
              <CalendarDays size={16} color="var(--sky)" />
              <h2 className="card-title">B.Tech Timetable</h2>
            </div>
            <button
              className="btn btn-icon"
              type="button"
              onClick={() => {
                setMode('view');
                setEditingSlot(null);
                setOpen(false);
              }}
              aria-label="Close timetable"
            >
              <X size={14} />
            </button>
          </div>

          {/* Course, Semester (4+ default, 1–3 marked Completed), and CGPA */}
          {state && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 7, marginBottom: 10 }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.35fr auto', gap: 6, alignItems: 'center' }}>
                <select
                  className="select"
                  aria-label="B.Tech course"
                  value={state.course}
                  onChange={async (e) =>
                    setState(await api.timetableUpdateProfile(e.target.value, undefined))
                  }
                >
                  {COURSES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <select
                  className="select"
                  aria-label="Semester"
                  value={state.semester}
                  onChange={async (e) =>
                    setState(await api.timetableUpdateProfile(undefined, Number(e.target.value)))
                  }
                >
                  {[4, 5, 6, 7, 8].map((s) => (
                    <option key={s} value={s}>
                      Semester {s}
                    </option>
                  ))}
                  <optgroup label="Completed">
                    {[1, 2, 3].map((s) => (
                      <option key={s} value={s} disabled>
                        Semester {s} (Completed ✓)
                      </option>
                    ))}
                  </optgroup>
                </select>
                <button
                  className="btn"
                  type="button"
                  onClick={() => setMode(mode === 'grades' ? 'view' : 'grades')}
                  title="Optional semester CGPA"
                >
                  <GraduationCap size={14} />
                  {state.current_cgpa != null ? `${state.current_cgpa}` : 'Grades'}
                </button>
              </div>
              <div style={{ fontSize: 11, color: 'var(--text-muted)', display: 'flex', justifyContent: 'space-between' }}>
                <span>Sem 1, 2, 3 completed ✓</span>
                <span>
                  {state.current_cgpa != null ? `CGPA: ${state.current_cgpa} / 10` : 'No CGPA added yet'}
                </span>
              </div>
            </div>
          )}

          {error && (
            <div style={{ fontSize: 11.5, color: 'var(--coral)', fontWeight: 700, marginBottom: 6 }}>
              {error}
            </div>
          )}

          {/* Optional Semester Grades / CGPA Editor */}
          {mode === 'grades' && state && (
            <div className="card-scroll" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', marginBottom: 2 }}>
                Optional: Enter CGPA out of 10 for any semester.
              </div>
              {state.grades.map((g) => (
                <div
                  key={g.semester}
                  style={{ display: 'grid', gridTemplateColumns: '1fr 82px auto', gap: 6, alignItems: 'center' }}
                >
                  <span style={{ fontSize: 12, fontWeight: 600 }}>
                    Sem {g.semester} {g.completed ? '· Completed ✓' : ''}
                  </span>
                  <input
                    className="input"
                    type="number"
                    step="0.01"
                    min="0"
                    max="10"
                    placeholder="0–10"
                    value={gradeInputs[g.semester] ?? ''}
                    onChange={(e) =>
                      setGradeInputs((prev) => ({ ...prev, [g.semester]: e.target.value }))
                    }
                  />
                  <button className="btn" type="button" onClick={() => void handleSaveGrade(g.semester)}>
                    Save
                  </button>
                </div>
              ))}
              <button className="btn btn-primary" type="button" onClick={() => setMode('view')} style={{ marginTop: 6 }}>
                Done
              </button>
            </div>
          )}

          {/* Import Timetable Prompt + JSON Paste */}
          {(mode === 'import' || (mode === 'view' && state && !state.has_timetable)) && (
            <div className="card-scroll" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                Upload your semester timetable PDF/JPG to any AI tool along with this prompt, then paste the JSON result below.
              </div>
              <div style={{ position: 'relative' }}>
                <textarea
                  className="journal-textarea"
                  readOnly
                  rows={5}
                  value={TIMETABLE_PROMPT}
                  style={{ fontSize: 10.5, fontFamily: 'monospace', minHeight: 86, maxHeight: 112 }}
                />
                <button
                  className="btn btn-primary"
                  type="button"
                  onClick={() => void handleCopyPrompt()}
                  style={{ position: 'absolute', right: 8, bottom: 8, padding: '4px 9px', fontSize: 11 }}
                >
                  {copied ? <Check size={12} /> : <Copy size={12} />}
                  {copied ? 'Copied' : 'Copy Prompt'}
                </button>
              </div>
              <textarea
                className="journal-textarea"
                rows={4}
                value={jsonInput}
                onChange={(e) => setJsonInput(e.target.value)}
                placeholder='Paste timetable JSON here… { "course": "CSE", "days": { ... } }'
                style={{ minHeight: 82, maxHeight: 120 }}
              />
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
                {state?.has_timetable && (
                  <button className="btn" type="button" onClick={() => setMode('view')}>
                    Cancel
                  </button>
                )}
                <button className="btn btn-primary" type="button" onClick={() => void handleImport()}>
                  <Plus size={13} /> Add Timetable
                </button>
              </div>
            </div>
          )}

          {/* View Day Timetable (Today, or Tomorrow after 6 PM) */}
          {mode === 'view' && state && state.has_timetable && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, flex: 1, minHeight: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span className="badge" style={{ background: 'rgba(112, 165, 222, 0.28)' }}>
                  {state.display_label}
                </span>
                <div style={{ display: 'flex', gap: 5 }}>
                  <button className="btn" type="button" style={{ padding: '4px 9px', fontSize: 11 }} onClick={() => setMode('edit')}>
                    <Pencil size={11} /> Edit
                  </button>
                  <button className="btn" type="button" style={{ padding: '4px 9px', fontSize: 11 }} onClick={() => setMode('import')}>
                    <Plus size={11} /> Re-import
                  </button>
                </div>
              </div>

              <div className="card-scroll">
                {state.day_slots.map((slot) => (
                  <div
                    key={slot.slot_index}
                    className={`tt-slot-row ${slot.is_lunch ? 'tt-slot-lunch' : ''} ${
                      !slot.is_lunch && !slot.subject ? 'tt-slot-free' : ''
                    }`}
                  >
                    <span className="tt-slot-time">
                      {formatTimeRange(slot.start_time, slot.end_time)}
                    </span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 12, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 5 }}>
                        {slot.is_lunch && <Utensils size={12} />}
                        {slot.is_lunch ? 'Lunch Break' : slot.subject || 'Free Slot'}
                      </div>
                      {(slot.room || slot.teacher) && !slot.is_lunch && (
                        <div style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                          {[slot.room, slot.teacher].filter(Boolean).join(' · ')}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Edit Individual Slot Mode */}
          {mode === 'edit' && state && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, flex: 1, minHeight: 0 }}>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <select className="select" value={editDay} onChange={(e) => setEditDay(e.target.value)}>
                  {DAYS.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
                <button className="btn btn-primary" type="button" onClick={() => { setEditingSlot(null); setMode('view'); }}>
                  Done
                </button>
              </div>

              {editingSlot ? (
                <form onSubmit={handleSaveSlot} style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                  <div style={{ fontSize: 11.5, fontWeight: 700 }}>
                    {editDay} · {formatTimeRange(editingSlot.start_time, editingSlot.end_time)}
                  </div>
                  <input
                    className="input"
                    placeholder="Subject (leave blank for Free)"
                    value={slotSubject}
                    onChange={(e) => setSlotSubject(e.target.value)}
                  />
                  <input
                    className="input"
                    placeholder="Room (optional)"
                    value={slotRoom}
                    onChange={(e) => setSlotRoom(e.target.value)}
                  />
                  <input
                    className="input"
                    placeholder="Teacher (optional)"
                    value={slotTeacher}
                    onChange={(e) => setSlotTeacher(e.target.value)}
                  />
                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
                    <button className="btn" type="button" onClick={() => setEditingSlot(null)}>
                      Cancel
                    </button>
                    <button className="btn btn-primary" type="submit">
                      Save Slot
                    </button>
                  </div>
                </form>
              ) : (
                <div className="card-scroll">
                  {editDaySlots.map((slot) => (
                    <div
                      key={slot.slot_index}
                      className={`tt-slot-row ${slot.is_lunch ? 'tt-slot-lunch' : ''}`}
                    >
                      <span className="tt-slot-time">
                        {formatTimeRange(slot.start_time, slot.end_time)}
                      </span>
                      <div style={{ flex: 1, fontSize: 12, fontWeight: 600 }}>
                        {slot.is_lunch ? 'Lunch Break' : slot.subject || 'Free Slot'}
                      </div>
                      {!slot.is_lunch && (
                        <button
                          className="btn btn-icon"
                          type="button"
                          style={{ padding: 4 }}
                          onClick={() => {
                            setEditingSlot(slot);
                            setSlotSubject(slot.subject);
                            setSlotRoom(slot.room ?? '');
                            setSlotTeacher(slot.teacher ?? '');
                          }}
                          aria-label="Edit slot"
                        >
                          <Pencil size={11} />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </aside>
  );
}
