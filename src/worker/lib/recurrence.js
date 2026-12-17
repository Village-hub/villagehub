import { ukLocalToUtc, utcToUkNaive } from './dates.js';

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
