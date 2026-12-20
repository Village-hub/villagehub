import { ukLocalToUtc, utcToUkNaive } from './dates.js';

// Shift each existing occurrence by the same wall-clock interval, preserving
// skipped months and cancellations. Validate every date before writing any.
export function shiftSeries(rows, original, start, end) {
  const wall = value => Date.parse(utcToUkNaive(value) + 'Z');
  const delta = wall(start) - wall(original);
  const duration = end ? wall(end) - wall(start) : 0;
  const convert = ms => ukLocalToUtc(new Date(ms).toISOString().slice(0, 16));
  const dates = [];
  for (const row of rows) {
    const time = wall(row.starts_at) + delta;
    const from = convert(time);
    const until = end ? convert(time + duration) : null;
    if (!from || (end && (!until || until <= from))) return null;
    dates.push({ id: row.id, start: from, end: until });
  }
  return dates;
}

// Advance the UK wall clock, then convert each date separately across BST.
export function occurrences(start, end, repeat, count, through = '') {
  if (!repeat) return [{ start, end }];
  if (!['weekly', 'fortnightly', 'monthly', 'monthly-weekday'].includes(repeat)) return null;
  if (through) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(through) || !ukLocalToUtc(through + 'T12:00')) return null;
    count = 53; // Look one date ahead to reject series exceeding the limit.
  } else if (!Number.isInteger(count) || count < 2 || count > 52) return null;
  const first = new Date(utcToUkNaive(start) + 'Z');
  const last = end && new Date(utcToUkNaive(end) + 'Z');
  const dates = [{ start, end }];
  for (let i = 1; dates.length < count && i <= count * 6; i++) {
    const next = new Date(first);
    if (repeat === 'monthly-weekday') {
      next.setUTCMonth(first.getUTCMonth() + i, 1);
      const month = next.getUTCMonth();
      const week = Math.floor((first.getUTCDate() - 1) / 7);
      next.setUTCDate(1 + week * 7 + (first.getUTCDay() - next.getUTCDay() + 7) % 7);
      if (next.getUTCMonth() !== month) continue;
    } else if (repeat === 'monthly') {
      next.setUTCMonth(first.getUTCMonth() + i);
      if (next.getUTCDate() !== first.getUTCDate()) continue;
    } else {
      next.setUTCDate(first.getUTCDate() + i * (repeat === 'weekly' ? 7 : 14));
    }
    if (through && next.toISOString().slice(0, 10) > through) return dates.length >= 2 ? dates : null;
    const convert = d => ukLocalToUtc(d.toISOString().slice(0, 16));
    const from = convert(next);
    const until = last ? convert(new Date(last.getTime() + (next - first))) : null;
    if (!from || (last && (!until || until <= from))) return null;
    dates.push({ start: from, end: until });
  }
  return dates.length === count && count <= 52 ? dates : null;
}
