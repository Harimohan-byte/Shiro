import { ThemeName } from '../lib/date';

interface Props {
  theme: ThemeName;
  paused?: boolean;
}

const THEMES: ThemeName[] = ['morning', 'day', 'evening', 'night'];

export function CafeWindowWallpaper({ theme }: Props) {
  return (
    <div className="wallpaper-layer" aria-hidden="true">
      {THEMES.map((t) => (
        <img
          key={t}
          src={`/wallpapers/${t}.svg`}
          alt=""
          draggable={false}
          className={`wallpaper-img ${t === theme ? 'is-active' : ''}`}
        />
      ))}
    </div>
  );
}
