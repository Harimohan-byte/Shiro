import { useEffect, useRef, useState } from 'react';

export type ShiroMode = 'light' | 'dark';

interface Props {
  mode: ShiroMode;
  paused?: boolean;
}

export function BackdropLayer({ mode, paused }: Props) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [videoFailed, setVideoFailed] = useState(false);

  const reduceMotion =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  useEffect(() => {
    setVideoFailed(false);
  }, [mode]);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    if (paused || reduceMotion) {
      v.pause();
    } else {
      v.play().catch(() => {});
    }
  }, [paused, reduceMotion, mode]);

  return (
    <div className={`shiro-backdrop shiro-backdrop--${mode}`} aria-hidden="true">
      {!videoFailed && !reduceMotion && (
        <video
          key={mode}
          ref={videoRef}
          className="shiro-backdrop-video"
          src={`/backdrops/${mode}.mp4`}
          poster={`/backdrops/${mode}-poster.jpg`}
          autoPlay
          loop
          muted
          playsInline
          onError={() => setVideoFailed(true)}
        />
      )}
      <div className="shiro-backdrop-scrim" />
    </div>
  );
}
