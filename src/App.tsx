import { useCallback, useEffect, useRef, useState } from 'react';
import { listen } from '@tauri-apps/api/event';
import {
  BarChart3,
  BookMarked,
  Coffee,
  EyeOff,
  Home,
  KeyRound,
  Moon,
  Settings,
  Sparkles,
  Sun,
  Undo2,
} from 'lucide-react';
import { BackdropLayer, ShiroMode } from './components/BackdropLayer';
import { HariBar } from './components/HariBar';
import { TaskCard } from './components/TaskCard';
import { SleepDialCard } from './components/SleepDialCard';
import { MyZoneView } from './components/MyZoneView';
import { MyStatsView } from './components/MyStatsView';
import { StudyCompanionView } from './components/StudyCompanionView';
import { SettingsModal } from './components/SettingsModal';
import { WelcomeModal } from './components/WelcomeModal';
import { CompanionSceneKey, CompanionTestRequest } from './components/CompanionLayer';
import { api, playCachedPhraseIfUnmuted } from './lib/api';
import { getGreeting, getIstParts, ThemeName } from './lib/date';
import { ApiKeyStatus, TaskRecord } from './types/schemas';

type PageKey = 'dashboard' | 'zone' | 'stats' | 'study';

export default function App() {
  const [page, setPage] = useState<PageKey>('dashboard');
  const [mode, setMode] = useState<ShiroMode>(() => {
    try {
      const saved = localStorage.getItem('shiro_mode');
      if (saved === 'light' || saved === 'dark') return saved;
    } catch {}
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  });
  const [now, setNow] = useState(() => new Date());
  const [userName, setUserName] = useState('Friend');
  const [tasks, setTasks] = useState<TaskRecord[]>([]);
  const [keyStatus, setKeyStatus] = useState<ApiKeyStatus>({
    has_gemini_key: false,
    has_elevenlabs_key: false,
    gemini_model: 'gemini-3.1-flash-lite',
    status_line: 'Place API key to have Shiro',
  });
  const [manualPrefill, setManualPrefill] = useState<string | null>(null);
  const [toast, setToast] = useState<{ message: string; undoTask?: TaskRecord } | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [welcomeOpen, setWelcomeOpen] = useState(false);
  const [docHidden, setDocHidden] = useState(false);
  const [themeOverride, setThemeOverride] = useState<ThemeName | 'auto'>('auto');

  const [showCompanions, setShowCompanions] = useState<boolean>(() => {
    try {
      const s = localStorage.getItem('show_companions');
      return s === null ? true : s === 'true';
    } catch {
      return true;
    }
  });
  const [periodDay, setPeriodDay] = useState<boolean>(() => {
    try {
      return localStorage.getItem('period_day_date') === new Date().toLocaleDateString('en-CA');
    } catch {
      return false;
    }
  });
  const [companionTest, setCompanionTest] = useState<CompanionTestRequest | null>(null);
  const handleCompanionTestDone = useCallback(() => setCompanionTest(null), []);
  const chatInputRef = useRef<HTMLInputElement | null>(null);

  const toggleMode = () => {
    setMode((prev) => {
      const next = prev === 'dark' ? 'light' : 'dark';
      try { localStorage.setItem('shiro_mode', next); } catch {}
      return next;
    });
  };

  const showToast = useCallback((message: string, undoTask?: TaskRecord) => {
    setToast({ message, undoTask });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), toast.undoTask ? 6000 : 3200);
    return () => window.clearTimeout(t);
  }, [toast]);

  const refreshKeyStatus = useCallback(async () => {
    try { setKeyStatus(await api.getApiKeyStatus()); } catch {}
  }, []);

  const refreshTasks = useCallback(async () => {
    try { setTasks(await api.listTasks()); } catch {}
  }, []);

  const loadSettings = useCallback(async () => {
    try {
      const s = await api.settingsGetAll();
      if (s.user_name) setUserName(s.user_name);
      if (s.welcome_completed === 'false') setWelcomeOpen(true);
    } catch {}
  }, []);

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    const onVis = () => setDocHidden(document.hidden);
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  // Keyboard shortcuts: Ctrl+1..4 navigate pages, Ctrl+K focuses Ask Shiro
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      if (e.key === '1') { e.preventDefault(); setPage('dashboard'); }
      else if (e.key === '2') { e.preventDefault(); setPage('zone'); }
      else if (e.key === '3') { e.preventDefault(); setPage('stats'); }
      else if (e.key === '4') { e.preventDefault(); setPage('study'); }
      else if (e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPage('dashboard');
        window.setTimeout(() => chatInputRef.current?.focus(), 60);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    void refreshKeyStatus();
    void refreshTasks();
    void loadSettings();
    const poll = window.setInterval(() => void refreshKeyStatus(), 10_000);
    const onFocus = () => void refreshKeyStatus();
    window.addEventListener('focus', onFocus);
    const unlistenVoice = listen<string>('voice-phrase', (ev) => {
      if (typeof ev.payload === 'string') void playCachedPhraseIfUnmuted(ev.payload);
    });
    return () => {
      window.clearInterval(poll);
      window.removeEventListener('focus', onFocus);
      void unlistenVoice.then((fn) => fn());
    };
  }, [refreshKeyStatus, refreshTasks, loadSettings]);

  const ist = getIstParts(now);

  // Spoken greeting on first open of the day and when the time-of-day period transitions
  const lastPeriodRef = useRef<string | null>(null);
  useEffect(() => {
    const period =
      ist.hour >= 5 && ist.hour < 12
        ? 'welcome_morning'
        : ist.hour >= 12 && ist.hour < 17
          ? 'welcome_afternoon'
          : ist.hour >= 17 && ist.hour < 21
            ? 'welcome_evening'
            : 'welcome_night';
    const todayKey = `${ist.year}-${ist.month}-${ist.day}`;

    if (lastPeriodRef.current === null) {
      lastPeriodRef.current = period;
      try {
        if (localStorage.getItem('shiro_last_greeting_date') !== todayKey) {
          localStorage.setItem('shiro_last_greeting_date', todayKey);
          const t = window.setTimeout(() => void playCachedPhraseIfUnmuted(period), 1400);
          return () => window.clearTimeout(t);
        }
      } catch {}
    } else if (lastPeriodRef.current !== period) {
      lastPeriodRef.current = period;
      void playCachedPhraseIfUnmuted(period);
    }
  }, [ist.hour, ist.year, ist.month, ist.day]);

  const collegeTasks = tasks.filter((t) => t.section === 'college');
  const studyTasks = tasks.filter((t) => t.section === 'self_study');
  const everydayTasks = tasks.filter((t) => t.section === 'everyday');

  return (
    <div className="planner-root" data-theme={mode}>
      <BackdropLayer mode={mode} paused={docHidden} />

      <div className="shiro-shell">
        {/* Left Navigation Sidebar */}
        <nav className="shiro-nav" aria-label="Main navigation">
          <div>
            <div className="shiro-brand">
              <img src="/shiro-logo.png" alt="Shiro" className="shiro-logo-img" />
              <span>Shiro</span>
            </div>
            <div className="shiro-nav-list">
              <button type="button" className={`shiro-nav-btn ${page === 'dashboard' ? 'is-active' : ''}`} onClick={() => setPage('dashboard')}>
                <Home size={16} /> <span>Dashboard</span>
              </button>
              <button type="button" className={`shiro-nav-btn ${page === 'zone' ? 'is-active' : ''}`} onClick={() => setPage('zone')}>
                <Coffee size={16} /> <span>My Zone</span>
              </button>
              <button type="button" className={`shiro-nav-btn ${page === 'stats' ? 'is-active' : ''}`} onClick={() => setPage('stats')}>
                <BarChart3 size={16} /> <span>My Stats</span>
              </button>
              <button type="button" className={`shiro-nav-btn ${page === 'study' ? 'is-active' : ''}`} onClick={() => setPage('study')}>
                <BookMarked size={16} /> <span>Study Companion</span>
              </button>
            </div>
          </div>

          <div className="shiro-nav-list">
            <button type="button" className="shiro-nav-btn" onClick={toggleMode} title="Toggle Light / Dark mode">
              {mode === 'dark' ? <Sun size={16} color="var(--amber)" /> : <Moon size={16} />}
              <span>{mode === 'dark' ? 'Light Mode' : 'Dark Mode'}</span>
            </button>
            <button type="button" className="shiro-nav-btn" onClick={() => void api.openKeyFile()}>
              <KeyRound size={16} /> <span>Key File</span>
            </button>
            <button type="button" className="shiro-nav-btn" onClick={() => setSettingsOpen(true)}>
              <Settings size={16} /> <span>Settings</span>
            </button>
            <button type="button" className="shiro-nav-btn" onClick={() => void api.hideDesktopWindow()}>
              <EyeOff size={16} /> <span>Hide to Tray</span>
            </button>
          </div>
        </nav>

        {/* Active Page */}
        <main className="shiro-content">
          {page === 'dashboard' && (
            <div className="shiro-dashboard-grid">
              <div className="main-stage">
                <div className="stage-center">
                  <div className="hero-greeting">
                    <h1 className="heading-display greeting-title">
                      {getGreeting(ist.hour, userName)}
                    </h1>
                    <p className="greeting-sub">
                      {collegeTasks.filter((t) => t.status === 'open').length} college ·{' '}
                      {studyTasks.filter((t) => t.status === 'open').length} self-study open
                    </p>
                  </div>
                  <div className="center-sleep-wrap">
                    <SleepDialCard />
                  </div>
                  {everydayTasks.length > 0 && (
                    <TaskCard
                      className="everyday-float"
                      section="everyday"
                      title="Everyday Tasks"
                      accentColor="var(--butter)"
                      tasks={everydayTasks}
                      onChanged={() => void refreshTasks()}
                      onDeleted={(t) => showToast(`Deleted "${t.title}"`, t)}
                    />
                  )}
                </div>

                <div className="bottom-dock">
                  <HariBar
                    keyStatus={keyStatus}
                    theme={mode === 'dark' ? 'night' : 'day'}
                    showCompanions={showCompanions}
                    periodDay={periodDay}
                    isModalOpen={settingsOpen || welcomeOpen}
                    companionTest={companionTest}
                    onCompanionTestDone={handleCompanionTestDone}
                    onTaskAdded={() => void refreshTasks()}
                    onOpenManualFallback={(text) => setManualPrefill(text)}
                    onToast={(msg) => showToast(msg)}
                    inputRef={chatInputRef}
                  />
                  <span className="footer-banner">
                    <Sparkles size={11} /> Built by Harimohan Mishra <Sparkles size={11} />
                  </span>
                </div>
              </div>

              <aside className="right-sidebar" aria-label="Schedule and tasks">
                <section className="glass-card cell-clock-side">
                  <div className="clock-digits">
                    {String(ist.hour).padStart(2, '0')}:{ist.minute}:{ist.second}
                  </div>
                  <div className="clock-date">
                    {ist.weekday}, {ist.day} {ist.month} {ist.year}
                  </div>
                </section>
                <TaskCard
                  section="college"
                  title="College Assignments"
                  accentColor="var(--coral)"
                  tasks={collegeTasks}
                  onChanged={() => void refreshTasks()}
                  onDeleted={(t) => showToast(`Deleted "${t.title}"`, t)}
                  externalPrefill={manualPrefill}
                  onClearPrefill={() => setManualPrefill(null)}
                />
                <TaskCard
                  section="self_study"
                  title="Self-Study Zone"
                  accentColor="var(--sky)"
                  tasks={studyTasks}
                  onChanged={() => void refreshTasks()}
                  onDeleted={(t) => showToast(`Deleted "${t.title}"`, t)}
                />
              </aside>
            </div>
          )}

          {page === 'zone' && <MyZoneView onToast={(m) => showToast(m)} />}
          {page === 'stats' && <MyStatsView onToast={(m) => showToast(m)} />}
          {page === 'study' && <StudyCompanionView onToast={(m) => showToast(m)} />}
        </main>
      </div>

      {toast && (
        <div className="toast-bar" role="status">
          <span>{toast.message}</span>
          {toast.undoTask && (
            <button
              className="btn"
              type="button"
              style={{ padding: '4px 10px', background: 'rgba(255,255,255,0.2)', color: '#FFF' }}
              onClick={async () => {
                await api.undoRemoveTask(toast.undoTask!);
                setToast(null);
                await refreshTasks();
              }}
            >
              <Undo2 size={12} /> Undo
            </button>
          )}
        </div>
      )}

      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        themeOverride={themeOverride}
        onThemeOverride={setThemeOverride}
        showCompanions={showCompanions}
        onToggleCompanions={(v) => {
          setShowCompanions(v);
          try { localStorage.setItem('show_companions', String(v)); } catch {}
        }}
        periodDay={periodDay}
        onTogglePeriodDay={(v) => {
          setPeriodDay(v);
          try {
            if (v) localStorage.setItem('period_day_date', new Date().toLocaleDateString('en-CA'));
            else localStorage.removeItem('period_day_date');
          } catch {}
        }}
        onTestCompanion={(scene: CompanionSceneKey) =>
          setCompanionTest({ scene, nonce: Date.now() })
        }
        onPreviewBirthday={() => {}}
        onToast={(msg) => showToast(msg)}
        onSettingsChanged={() => void loadSettings()}
      />

      <WelcomeModal
        open={welcomeOpen}
        onComplete={() => {
          setWelcomeOpen(false);
          void loadSettings();
        }}
      />
    </div>
  );
}
