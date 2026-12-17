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
export function occurrences(start, end, repeat, count) {
  if (!repeat) return [{ start, end }];
  if (!['weekly', 'fortnightly', 'monthly'].includes(repeat) ||
      !Number.isInteger(count) || count < 2 || count > 52) return null;
  const first = new Date(utcToUkNaive(start) + 'Z');
  const last = end && new Date(utcToUkNaive(end) + 'Z');
  const dates = [{ start, end }];
  for (let i = 1; dates.length < count && i <= count * 2; i++) {
    const next = new Date(first);
    if (repeat === 'monthly') {
      next.setUTCMonth(first.getUTCMonth() + i);
      if (next.getUTCDate() !== first.getUTCDate()) continue;
    } else {
      next.setUTCDate(first.getUTCDate() + i * (repeat === 'weekly' ? 7 : 14));
    }
    const convert = d => ukLocalToUtc(d.toISOString().slice(0, 16));
    const from = convert(next);
    const until = last ? convert(new Date(last.getTime() + (next - first))) : null;
    if (!from || (last && (!until || until <= from))) return null;
    dates.push({ start: from, end: until });
  }
  return dates.length === count ? dates : null;
}
