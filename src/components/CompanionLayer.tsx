import { useCallback, useEffect, useRef, useState } from 'react';
import { ThemeName } from '../lib/date';

export type CompanionSceneKey = 'morning' | 'period' | 'day' | 'evening' | 'night' | 'dance';

interface SceneConfig {
  intro?: string | null;
  introMs?: number;
  loop?: string | null;
}

type ScenesMap = Partial<Record<CompanionSceneKey, SceneConfig>>;

export interface CompanionTestRequest {
  scene: CompanionSceneKey;
  nonce: number;
}

interface Props {
  visible: boolean;
  theme: ThemeName;
  periodDay: boolean;
  isTyping: boolean;
  isRecording: boolean;
  isModalOpen: boolean;
  testRequest: CompanionTestRequest | null;
  onTestDone: () => void;
  onPlayingIntroOrDance?: (active: boolean) => void;
}

const COMP_BASE = '/companions';

function getCurrentIstHour(): number {
  const fmt = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour12: false,
    hour: '2-digit',
  });
  const h = parseInt(fmt.format(new Date()), 10);
  return Number.isNaN(h) ? new Date().getHours() : h % 24;
}

/**
 * Companion scene schedule:
 * - Morning: 05:00 - 10:59
 * - Day (chilling): 11:00 - 16:59
 * - Evening (jump & hug after 5 PM): 17:00 - 20:59
 * - Night (sleep): 21:00 - 04:59
 * Period day overrides morning/day/evening, never night.
 */
function resolveBaseScene(periodDay: boolean): CompanionSceneKey {
  const hour = getCurrentIstHour();
  if (hour >= 21 || hour < 5) return 'night';
  if (periodDay) return 'period';
  if (hour >= 17) return 'evening';
  if (hour >= 11) return 'day';
  return 'morning';
}

export function CompanionLayer({
  visible,
  theme: _theme,
  periodDay,
  isTyping,
  isRecording,
  isModalOpen,
  testRequest,
  onTestDone,
  onPlayingIntroOrDance,
}: Props) {
  const [scenes, setScenes] = useState<ScenesMap | null>(null);
  const [missing, setMissing] = useState(false);
  const [activeSrc, setActiveSrc] = useState<string | null>(null);
  const [useStillCanvas, setUseStillCanvas] = useState(false);
  const [baseScene, setBaseScene] = useState<CompanionSceneKey>(() =>
    resolveBaseScene(periodDay)
  );

  // Keep volatile callbacks & flags in refs so effects NEVER re-fire on App's 1s clock tick
  const onTestDoneRef = useRef(onTestDone);
  onTestDoneRef.current = onTestDone;
  const onPlayingRef = useRef(onPlayingIntroOrDance);
  onPlayingRef.current = onPlayingIntroOrDance;
  const periodDayRef = useRef(periodDay);
  periodDayRef.current = periodDay;
  const scenesRef = useRef<ScenesMap | null>(null);
  scenesRef.current = scenes;
  const busyRef = useRef(false);
  busyRef.current = isTyping || isRecording || isModalOpen;

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const blobUrlRef = useRef<string | null>(null);
  const blobCacheRef = useRef<Map<string, Blob>>(new Map());
  const playbackTimersRef = useRef<number[]>([]);
  const countdownTimerRef = useRef<number | null>(null);
  const phaseRef = useRef<{
    scene: CompanionSceneKey;
    part: 'intro' | 'loop' | 'dance';
    isTest: boolean;
  } | null>(null);
  const mountedRef = useRef(true);

  const reduceMotion =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  const clearPlaybackTimers = useCallback(() => {
    for (const id of playbackTimersRef.current) {
      window.clearTimeout(id);
      window.clearInterval(id);
    }
    playbackTimersRef.current = [];
  }, []);

  const clearCountdownTimer = useCallback(() => {
    if (countdownTimerRef.current !== null) {
      window.clearTimeout(countdownTimerRef.current);
      window.clearInterval(countdownTimerRef.current);
      countdownTimerRef.current = null;
    }
  }, []);

  const revokeCurrentBlob = useCallback(() => {
    if (blobUrlRef.current) {
      URL.revokeObjectURL(blobUrlRef.current);
      blobUrlRef.current = null;
    }
  }, []);

  // Re-evaluate base scene every minute (and whenever periodDay toggles)
  useEffect(() => {
    setBaseScene(resolveBaseScene(periodDay));
    const id = window.setInterval(() => {
      setBaseScene(resolveBaseScene(periodDayRef.current));
    }, 60_000);
    return () => window.clearInterval(id);
  }, [periodDay]);

  // Load scenes.json & preload WebP Blobs once on mount
  useEffect(() => {
    mountedRef.current = true;
    fetch(`${COMP_BASE}/scenes.json`)
      .then((res) => {
        if (!res.ok) throw new Error('missing');
        return res.json();
      })
      .then((data: ScenesMap) => {
        if (!mountedRef.current) return;
        if (!data || typeof data !== 'object') {
          setMissing(true);
          return;
        }
        setScenes(data);
        const urls = new Set<string>();
        Object.values(data).forEach((cfg) => {
          if (cfg?.intro) urls.add(cfg.intro);
          if (cfg?.loop) urls.add(cfg.loop);
        });
        urls.add('listening.webp');
        urls.forEach((rel) => {
          const full = `${COMP_BASE}/${rel.replace(/^\/+/, '')}`;
          fetch(full)
            .then((r) => (r.ok ? r.blob() : null))
            .then((b) => {
              if (b && mountedRef.current) {
                blobCacheRef.current.set(rel, b);
              }
            })
            .catch(() => {});
        });
      })
      .catch(() => {
        if (mountedRef.current) setMissing(true);
      });

    return () => {
      mountedRef.current = false;
      clearCountdownTimer();
      clearPlaybackTimers();
      revokeCurrentBlob();
    };
  }, [clearCountdownTimer, clearPlaybackTimers, revokeCurrentBlob]);

  const loadFreshBlobSrc = useCallback(
    async (rel: string): Promise<string | null> => {
      try {
        let blob = blobCacheRef.current.get(rel);
        if (!blob) {
          const res = await fetch(`${COMP_BASE}/${rel.replace(/^\/+/, '')}`);
          if (!res.ok) return null;
          blob = await res.blob();
          blobCacheRef.current.set(rel, blob);
        }
        const url = URL.createObjectURL(blob);
        revokeCurrentBlob();
        blobUrlRef.current = url;
        return url;
      } catch {
        return null;
      }
    },
    [revokeCurrentBlob]
  );

  const drawStillFrame = useCallback((srcUrl: string) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      canvas.width = img.naturalWidth || 1680;
      canvas.height = img.naturalHeight || 300;
      const ctx = canvas.getContext('2d');
      ctx?.clearRect(0, 0, canvas.width, canvas.height);
      ctx?.drawImage(img, 0, 0);
    };
    img.src = srcUrl;
  }, []);

  const showLoop = useCallback(
    (sceneKey: CompanionSceneKey, isTest = false, returnAfterMs?: number) => {
      const map = scenesRef.current;
      if (!map) return;
      const cfg = map[sceneKey];
      if (!cfg?.loop) {
        onPlayingRef.current?.(false);
        if (isTest && returnAfterMs != null) {
          const t = window.setTimeout(() => onTestDoneRef.current(), returnAfterMs);
          playbackTimersRef.current.push(t);
        }
        return;
      }
      phaseRef.current = { scene: sceneKey, part: 'loop', isTest };
      onPlayingRef.current?.(false);
      const url = `${COMP_BASE}/${cfg.loop.replace(/^\/+/, '')}`;
      if (reduceMotion && !isTest) {
        setUseStillCanvas(true);
        setActiveSrc(url);
        drawStillFrame(url);
      } else {
        setUseStillCanvas(false);
        setActiveSrc(url);
      }

      if (isTest && returnAfterMs != null) {
        const t = window.setTimeout(() => {
          onTestDoneRef.current();
        }, returnAfterMs);
        playbackTimersRef.current.push(t);
      }
    },
    [reduceMotion, drawStillFrame]
  );

  const playIntroOrDance = useCallback(
    async (sceneKey: CompanionSceneKey, isTest: boolean) => {
      const map = scenesRef.current;
      if (!map) return;
      const cfg = map[sceneKey];
      if (!cfg) return;

      if (reduceMotion && !isTest) {
        showLoop(sceneKey, false);
        return;
      }

      const introFile = cfg.intro;
      if (!introFile) {
        showLoop(sceneKey, isTest, isTest ? 20_000 : undefined);
        return;
      }

      const src = await loadFreshBlobSrc(introFile);
      if (!src || !mountedRef.current) {
        showLoop(sceneKey, isTest, isTest ? 20_000 : undefined);
        return;
      }

      phaseRef.current = {
        scene: sceneKey,
        part: sceneKey === 'dance' ? 'dance' : 'intro',
        isTest,
      };
      setUseStillCanvas(false);
      setActiveSrc(src);
      onPlayingRef.current?.(true);
    },
    [reduceMotion, loadFreshBlobSrc, showLoop]
  );

  const handleImageLoad = useCallback(() => {
    const phase = phaseRef.current;
    const map = scenesRef.current;
    if (!phase || !map) return;
    if (phase.part !== 'intro' && phase.part !== 'dance') return;

    const cfg = map[phase.scene];
    const duration = cfg?.introMs ?? 4000;
    const t = window.setTimeout(() => {
      if (!mountedRef.current) return;
      if (phase.scene === 'dance') {
        if (phase.isTest) {
          onPlayingRef.current?.(false);
          onTestDoneRef.current();
        } else {
          showLoop(resolveBaseScene(periodDayRef.current), false);
        }
      } else {
        showLoop(phase.scene, phase.isTest, phase.isTest ? 20_000 : undefined);
      }
    }, duration);
    playbackTimersRef.current.push(t);
  }, [showLoop]);

  const isTesting = Boolean(testRequest);

  // Normal ambient schedule — depends ONLY on stable primitives (never App's 1s clock tick)
  useEffect(() => {
    if (!visible || missing || !scenes || isTesting) return;
    clearCountdownTimer();
    clearPlaybackTimers();

    void playIntroOrDance(baseScene, false);

    // Replay intro every 15 minutes (except night)
    if (baseScene !== 'night' && !reduceMotion) {
      const replayId = window.setInterval(() => {
        if (!document.hidden && !busyRef.current) {
          void playIntroOrDance(baseScene, false);
        }
      }, 15 * 60 * 1000);
      playbackTimersRef.current.push(replayId);
    }

    // Random dance every 8–15 minutes when idle
    const scheduleNextDance = () => {
      const delayMs = (8 + Math.random() * 7) * 60 * 1000;
      const danceTimer = window.setTimeout(() => {
        if (!mountedRef.current || reduceMotion) return;
        if (!document.hidden && !busyRef.current && scenesRef.current?.dance?.intro) {
          void playIntroOrDance('dance', false);
        }
        scheduleNextDance();
      }, delayMs);
      playbackTimersRef.current.push(danceTimer);
    };
    if (!reduceMotion && scenes.dance?.intro) {
      scheduleNextDance();
    }

    const onVis = () => {
      if (!document.hidden && !busyRef.current) {
        void playIntroOrDance(resolveBaseScene(periodDayRef.current), false);
      }
    };
    document.addEventListener('visibilitychange', onVis);

    return () => {
      document.removeEventListener('visibilitychange', onVis);
      clearPlaybackTimers();
    };
  }, [visible, missing, scenes, baseScene, isTesting, reduceMotion, clearCountdownTimer, clearPlaybackTimers, playIntroOrDance]);

  // Test button: silent 2-second delay (no visible timer text) -> play scene
  const testNonce = testRequest?.nonce ?? null;
  const testScene = testRequest?.scene ?? null;

  useEffect(() => {
    if (!testNonce || !testScene || !visible || missing || !scenes) return;
    clearCountdownTimer();
    clearPlaybackTimers();

    countdownTimerRef.current = window.setTimeout(() => {
      if (!mountedRef.current) return;
      countdownTimerRef.current = null;
      void playIntroOrDance(testScene, true);
    }, 2000);

    return () => {
      clearCountdownTimer();
      clearPlaybackTimers();
    };
  }, [testNonce, testScene, visible, missing, scenes, clearCountdownTimer, clearPlaybackTimers, playIntroOrDance]);

  // Show listening.webp cleanly while the mic is actively recording, and restore loop afterward
  const wasRecordingRef = useRef(false);
  useEffect(() => {
    if (!visible || missing) return;
    if (isRecording) {
      wasRecordingRef.current = true;
      if (blobCacheRef.current.has('listening.webp')) {
        setUseStillCanvas(false);
        setActiveSrc(`${COMP_BASE}/listening.webp`);
      }
    } else if (wasRecordingRef.current) {
      wasRecordingRef.current = false;
      showLoop(resolveBaseScene(periodDayRef.current), false);
    }
  }, [isRecording, visible, missing, showLoop]);

  if (!visible || missing || !scenes) return null;

  return (
    <>
      {useStillCanvas ? (
        <canvas
          ref={canvasRef}
          className="companion-stage"
          aria-hidden="true"
        />
      ) : activeSrc ? (
        <img
          src={activeSrc}
          alt=""
          aria-hidden="true"
          className="companion-stage"
          onLoad={handleImageLoad}
          onError={() => {
            setActiveSrc(null);
          }}
        />
      ) : null}
    </>
  );
}
