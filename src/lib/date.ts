export type ThemeName = 'morning' | 'day' | 'evening' | 'night';

export function getIstParts(date: Date = new Date()) {
  const fmt = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour12: false,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const parts = fmt.formatToParts(date);
  const pick = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  const hour = parseInt(pick('hour'), 10) % 24;
  return {
    weekday: pick('weekday'),
    day: pick('day'),
    month: pick('month'),
    year: pick('year'),
    hour,
    minute: pick('minute'),
    second: pick('second'),
  };
}

/** IST theme mapping per PLAN.md Section 4 */
export function getThemeForIstHour(hour: number): ThemeName {
  if (hour >= 5 && hour <= 10) return 'morning';
  if (hour >= 11 && hour <= 15) return 'day';
  if (hour >= 16 && hour <= 18) return 'evening';
  return 'night';
}

export function getGreeting(hour: number, name: string): string {
  const safeName = name.trim() || 'Bhavyaa';
  if (hour >= 5 && hour <= 11) return `Good morning, ${safeName}`;
  if (hour >= 12 && hour <= 16) return `Good afternoon, ${safeName}`;
  if (hour >= 17 && hour <= 20) return `Good evening, ${safeName}`;
  return `Cozy night, ${safeName}`;
}

export function isBirthdayToday(date: Date = new Date()): boolean {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    month: '2-digit',
    day: '2-digit',
  });
  const parts = fmt.formatToParts(date);
  const m = parts.find((p) => p.type === 'month')?.value;
  const d = parts.find((p) => p.type === 'day')?.value;
  return m === '12' && d === '03';
}

export function formatDueShort(dueAt?: string | null): string {
  if (!dueAt) return 'No date';
  const datePart = dueAt.slice(0, 10);
  const timePart = dueAt.length >= 16 ? dueAt.slice(11, 16) : '';
  const parsed = new Date(`${datePart}T12:00:00+05:30`);
  if (Number.isNaN(parsed.getTime())) return dueAt;
  const dateLabel = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    weekday: 'short',
  }).format(parsed);
  return timePart && timePart !== '23:59' ? `${dateLabel} · ${timePart}` : dateLabel;
}

export function formatMinutesToHours(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}
