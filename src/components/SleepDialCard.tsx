import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, ChevronUp, Dumbbell, Flame, Heart, Moon } from 'lucide-react';
import { api } from '../lib/api';
import { formatMinutesToHours } from '../lib/date';
import { CycleState, ExerciseState, SleepLogEntry } from '../types/schemas';

interface Props {
  refreshKey?: number;
}

export function SleepDialCard({ refreshKey = 0 }: Props) {
  const [logs, setLogs] = useState<SleepLogEntry[]>([]);
  const [minutes, setMinutes] = useState(480); // Default display 8h
  const [dragging, setDragging] = useState(false);
  const [cycle, setCycle] = useState<CycleState | null>(null);
  const [cycleOpen, setCycleOpen] = useState(false);
  const [periodDateInput, setPeriodDateInput] = useState('');
  const [exercise, setExercise] = useState<ExerciseState>({
    done_today: false,
    streak: 0,
    total_days: 0,
  });
  const svgRef = useRef<SVGSVGElement | null>(null);

  const load = async () => {
    try {
      const [data, cyc, ex] = await Promise.all([
        api.listSleep(),
        api.cycleGetState(),
        api.exerciseGetState(),
      ]);
      setLogs(data);
      const todayLog = data[data.length - 1];
      if (todayLog && todayLog.updated_at) {
        setMinutes(todayLog.minutes);
      }
      setCycle(cyc);
      setExercise(ex);
      if (cyc.last_start_date) setPeriodDateInput(cyc.last_start_date);
      if (cyc.has_update) setCycleOpen(true);
    } catch {
      // ignore if previewing outside Tauri
    }
  };

  useEffect(() => {
    void load();
  }, [refreshKey]);

  const persistMinutes = async (val: number) => {
    const snapped = Math.max(0, Math.min(720, Math.round(val / 15) * 15));
    setMinutes(snapped);
    try {
      await api.saveSleep(snapped);
      const updated = await api.listSleep();
      setLogs(updated);
    } catch {
      // ignore in browser preview
    }
  };

  const updateFromPointer = (clientX: number, clientY: number) => {
    const el = svgRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    let angle = Math.atan2(clientY - cy, clientX - cx) + Math.PI / 2;
    if (angle < 0) angle += Math.PI * 2;
    const rawMins = (angle / (Math.PI * 2)) * 720;
    const snapped = Math.max(0, Math.min(720, Math.round(rawMins / 15) * 15));
    setMinutes(snapped);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      e.preventDefault();
      void persistMinutes(minutes + 15);
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      e.preventDefault();
      void persistMinutes(minutes - 15);
    }
  };

  const handleSavePeriodDate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!periodDateInput) return;
    const updated = await api.cycleLogStart(periodDateInput);
    setCycle(updated);
  };

  const radius = 64;
  const circumference = 2 * Math.PI * radius;
  const ratio = minutes / 720;
  const dashOffset = circumference * (1 - ratio);
  const knobAngle = ratio * Math.PI * 2 - Math.PI / 2;
  const knobX = 84 + radius * Math.cos(knobAngle);
  const knobY = 84 + radius * Math.sin(knobAngle);

  const cyclePillText = () => {
    if (!cycle) return 'Cycle tracker';
    if (!cycle.last_start_date) return 'Cycle · Add date';
    if (cycle.days_until_next != null && cycle.days_until_next < 0) {
      return `Cycle · ${Math.abs(cycle.days_until_next)}d late`;
    }
    if (cycle.days_until_next === 0) return 'Cycle · Expected today';
    if (cycle.phase === 'Period') return `Cycle · Day ${cycle.cycle_day}`;
    return `Cycle · In ${cycle.days_until_next}d`;
  };

  return (
    <section
      className="glass-card"
      aria-label="Sleep Dial"
      style={{ alignItems: 'center', gap: 10, padding: '16px 20px' }}
    >
      <div className="card-header" style={{ width: '100%', marginBottom: 0 }}>
        <div className="card-title-group">
          <Moon size={16} color="var(--lilac)" />
          <h2 className="card-title">Sleep Dial</h2>
        </div>
        <span className="badge" style={{ background: 'rgba(187, 166, 236, 0.30)' }}>
          Private
        </span>
      </div>

      <svg
        ref={svgRef}
        width="168"
        height="168"
        viewBox="0 0 168 168"
        role="slider"
        tabIndex={0}
        aria-label="Sleep duration in hours"
        aria-valuemin={0}
        aria-valuemax={12}
        aria-valuenow={minutes / 60}
        style={{ flexShrink: 0, cursor: dragging ? 'grabbing' : 'grab', touchAction: 'none' }}
        onKeyDown={handleKeyDown}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          setDragging(true);
          updateFromPointer(e.clientX, e.clientY);
        }}
        onPointerMove={(e) => {
          if (dragging) updateFromPointer(e.clientX, e.clientY);
        }}
        onPointerUp={() => {
          setDragging(false);
          void persistMinutes(minutes);
        }}
      >
        <circle cx="84" cy="84" r={radius} fill="none" stroke="var(--pill-bg)" strokeWidth="12" />
        <line x1="25" y1="118" x2="14" y2="124" stroke="var(--sage)" strokeWidth="3" strokeLinecap="round" />
        <circle
          cx="84"
          cy="84"
          r={radius}
          fill="none"
          stroke="var(--lilac)"
          strokeWidth="12"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          transform="rotate(-90 84 84)"
        />
        <circle cx={knobX} cy={knobY} r="9" fill="var(--ink)" stroke="#fff" strokeWidth="2.5" />
        <text
          x="84"
          y="82"
          textAnchor="middle"
          fill="var(--text-primary)"
          style={{ fontFamily: 'var(--font-mono)', fontSize: 24, fontWeight: 700 }}
        >
          {formatMinutesToHours(minutes)}
        </text>
        <text x="84" y="102" textAnchor="middle" fill="var(--text-muted)" style={{ fontSize: 11 }}>
          goal 8h
        </text>
      </svg>

      {/* 7-day mini bar chart */}
      <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 4 }}>
        <div style={{ display: 'flex', alignItems: 'flex-end', gap: 7, height: 38 }}>
          {logs.map((l) => {
            const hPct = Math.max(10, Math.round((l.minutes / 720) * 100));
            const metGoal = l.minutes >= 480;
            return (
              <div
                key={l.wake_date}
                title={`${l.wake_date}: ${formatMinutesToHours(l.minutes)}`}
                style={{
                  flex: 1,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: 3,
                  height: '100%',
                  justifyContent: 'flex-end',
                }}
              >
                <div
                  style={{
                    width: '100%',
                    height: `${l.minutes > 0 ? hPct : 10}%`,
                    borderRadius: 6,
                    background:
                      l.minutes === 0
                        ? 'var(--pill-bg)'
                        : metGoal
                        ? 'var(--sage)'
                        : 'var(--lilac)',
                    transition: 'height 220ms ease',
                  }}
                />
                <span style={{ fontSize: 9.5, color: 'var(--text-muted)' }}>
                  {l.wake_date.slice(8, 10)}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Exercise of the Day toggle + streak counter */}
      <div style={{ width: '100%', borderTop: '1px solid var(--card-border)', paddingTop: 8 }}>
        <button
          type="button"
          className={`btn ${exercise.done_today ? 'btn-primary' : ''}`}
          style={{
            width: '100%',
            justifyContent: 'space-between',
            padding: '6px 11px',
            fontSize: 12,
          }}
          onClick={async () => {
            try {
              const next = await api.exerciseToggleToday();
              setExercise(next);
            } catch {}
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            {exercise.done_today ? <Check size={13} strokeWidth={3} /> : <Dumbbell size={13} />}
            {exercise.done_today ? 'Exercise done today' : 'Exercise of the day'}
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, fontWeight: 700, fontSize: 11.5 }}>
            <Flame size={12} color={exercise.streak > 0 ? 'var(--coral)' : 'currentColor'} />
            {exercise.streak}d
          </span>
        </button>
      </div>

      {/* Private Cycle Predictor — sits tucked inside Sleep Dial until clicked or update due */}
      {cycle?.enabled && (
        <div style={{ width: '100%', borderTop: '1px solid var(--card-border)', paddingTop: 8 }}>
          <button
            type="button"
            className="btn"
            style={{
              width: '100%',
              justifyContent: 'space-between',
              padding: '5px 10px',
              fontSize: 11.5,
              background: cycle.has_update ? 'rgba(236, 148, 130, 0.28)' : 'var(--pill-bg)',
            }}
            onClick={() => setCycleOpen((v) => !v)}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <Heart size={12} color="var(--coral)" />
              {cyclePillText()}
            </span>
            {cycleOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
          </button>

          {cycleOpen && (
            <form
              onSubmit={handleSavePeriodDate}
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
                marginTop: 8,
                fontSize: 11.5,
              }}
            >
              {cycle.next_start_date && (
                <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--text-secondary)' }}>
                  <span>Phase: <strong>{cycle.phase}</strong></span>
                  <span>Next: <strong>{cycle.next_start_date}</strong></span>
                </div>
              )}
              <div style={{ display: 'flex', gap: 6 }}>
                <input
                  className="input"
                  type="date"
                  value={periodDateInput}
                  onChange={(e) => setPeriodDateInput(e.target.value)}
                  aria-label="Latest period start date"
                />
                <button className="btn btn-primary" type="submit" style={{ padding: '5px 10px', whiteSpace: 'nowrap' }}>
                  Update
                </button>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                <label style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                  Cycle (days)
                  <input
                    className="input"
                    type="number"
                    min={20}
                    max={45}
                    defaultValue={cycle.cycle_length_days}
                    onBlur={async (e) => {
                      const v = parseInt(e.target.value, 10);
                      if (v >= 20 && v <= 45) setCycle(await api.cycleUpdateSettings(v, undefined));
                    }}
                  />
                </label>
                <label style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                  Period (days)
                  <input
                    className="input"
                    type="number"
                    min={2}
                    max={10}
                    defaultValue={cycle.period_length_days}
                    onBlur={async (e) => {
                      const v = parseInt(e.target.value, 10);
                      if (v >= 2 && v <= 10) setCycle(await api.cycleUpdateSettings(undefined, v));
                    }}
                  />
                </label>
              </div>
            </form>
          )}
        </div>
      )}
    </section>
  );
}
