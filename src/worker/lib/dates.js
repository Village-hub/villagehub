/**
 * Date/time helpers - pure functions, no CF-specific APIs (EXIT_PLAN.md rule 2).
 *
 * Storage convention (Decision Log 2026-12-08): events are stored UTC as
 * 'YYYY-MM-DD HH:MM:SS' (SQLite datetime() format) and displayed in the
 * Europe/London timezone. All display formatting goes through here so the
 * Worker, smoke tests and any future host behave identically.
 */

const UK_TZ = 'Europe/London';
// Limit this shortcut to the years checked against Europe/London in CI.
// At 01:00 UTC on the last Sunday of March/October the UK offset changes.
// Historical dates and later years always use the runtime timezone database.
const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
function recentLondonOffset(date) {
  const year = date.getUTCFullYear();
  if (!(year >= 2025 && year <= 2028)) return null;
  const month = date.getUTCMonth();
  if (month < 2 || month > 9) return 0;
  if (month > 2 && month < 9) return 3600000;
  const last = Date.UTC(year, month, 31, 1);
  const transition = last - new Date(last).getUTCDay() * 86400000;
  return (date.getTime() >= transition) === (month === 2) ? 3600000 : 0;
}

let london;
function londonParts(date) {
  london ??= new Intl.DateTimeFormat('en-GB', {
    timeZone: UK_TZ, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', weekday: 'short', hour12: false,
  });
  const parts = {};
  for (const p of london.formatToParts(date)) {
    if (p.type !== 'literal') parts[p.type] = p.value;
  }
  return parts;
}

/** Parse a stored UTC string ('YYYY-MM-DD HH:MM:SS') to epoch ms; NaN if invalid. */
export function parseUtc(utc) {
  const s = String(utc ?? '').trim();
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (!m) return NaN;
  return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] ?? 0));
}

/** Epoch ms → 'YYYY-MM-DD HH:MM:SS' UTC string (same shape SQLite stores). */
export function toUtcString(epochMs) {
  const d = new Date(epochMs);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().slice(0, 19).replace('T', ' ');
}

/** Epoch ms → ICS stamp 'YYYYMMDDTHHMMSSZ'. */
export function toIcsStampUtc(epochMs) {
  const d = new Date(epochMs);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

/** Break an epoch ms into Europe/London calendar parts. */
export function ukParts(epochMs) {
  const d = new Date(epochMs);
  if (Number.isNaN(d.getTime())) return null;
  const offset = recentLondonOffset(d);
  if (offset !== null) {
    if (offset) d.setTime(d.getTime() + offset);
    return {
      year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate(),
      hour: d.getUTCHours(), minute: d.getUTCMinutes(), weekday: weekdays[d.getUTCDay()],
    };
  }
  const parts = londonParts(d);
  return {
    year: +parts.year,
    month: +parts.month,          // 1-12
    day: +parts.day,
    hour: +parts.hour % 24,      // en-GB can render '24' at midnight
    minute: +parts.minute,
    weekday: parts.weekday,       // e.g. 'Sat'
  };
}

/* ---------- UK wall time ↔ UTC storage conversion (Phase 6) ----------
 * <input type="datetime-local"> submits a NAIVE UK wall-clock string
 * ('YYYY-MM-DDTHH:MM'), while events.starts_at/ends_at store UTC
 * ('YYYY-MM-DD HH:MM:SS'). These two pure helpers bridge the gap using the
 * Intl-offset technique: format an instant in Europe/London, read its wall
 * parts back, and derive the zone offset from the difference. No fixed +01:00
 * assumption - GMT/BST is handled correctly, including the March/October
 * transition instants (ambiguous/non-existent local times resolve
 * deterministically; village-scale precision is minutes).
 */

/** Europe/London UTC offset in ms at a given instant (0 in GMT, 3600000 in BST). */
function ukOffsetMs(epochMs) {
  const date = new Date(epochMs);
  const offset = recentLondonOffset(date);
  if (offset !== null) return offset;
  const parts = londonParts(date);
  // en-GB can render midnight as '24' with hour12:false - same guard as ukParts().
  const wallAsUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, (+parts.hour) % 24, +parts.minute, +parts.second);
  return wallAsUtc - Math.floor(epochMs / 1000) * 1000;
}

/**
 * Convert a naive UK wall-clock datetime (datetime-local value shape:
 * 'YYYY-MM-DDTHH:MM', optional ':SS'; space separator also accepted) to the
 * UTC storage format 'YYYY-MM-DD HH:MM:SS'. Returns '' when invalid.
 */
export function ukLocalToUtc(naive) {
  const s = String(naive ?? '').trim().replace(' ', 'T');
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (!m) return '';
  const y = +m[1], mo = +m[2], d = +m[3], h = +m[4], mi = +m[5], se = +(m[6] ?? '0');
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || se > 59) return '';
  const wallAsUtc = Date.UTC(y, mo - 1, d, h, mi, se);
  if (Number.isNaN(wallAsUtc)) return '';
  // Two-pass DST correction: derive the offset at the guessed instant, then
  // re-derive it at the corrected epoch (matters only within an hour of a
  // transition; converges for every real UK date).
  const off1 = ukOffsetMs(wallAsUtc);
  let epoch = wallAsUtc - off1;
  const off2 = ukOffsetMs(epoch);
  if (off2 !== off1) epoch = wallAsUtc - off2;
  // Invalid dates and the skipped hour in March cannot round-trip to UK wall time.
  const stored = toUtcString(epoch);
  return utcToUkNaive(stored) === s.slice(0, 16) ? stored : '';
}

/**
 * Inverse of ukLocalToUtc for form pre-fill: UTC storage string → naive UK
 * wall-clock 'YYYY-MM-DDTHH:MM' (datetime-local value shape, minute precision).
 * Returns '' when the input is not a valid stored timestamp. Round-trip is exact:
 * ukLocalToUtc(utcToUkNaive(x)) === x for any minute-precision UTC value.
 */
export function utcToUkNaive(utc) {
  const ms = parseUtc(utc);
  if (Number.isNaN(ms)) return '';
  const p = ukParts(ms);
  if (!p) return '';
  const pad = (n, w = 2) => String(n).padStart(w, '0');
  return `${pad(p.year, 4)}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}`;
}

/** 'YYYY-MM' key (UK-local) for an epoch ms - used by the events calendar. */
export function ukMonthKey(epochMs) {
  const p = ukParts(epochMs);
  return p ? `${p.year}-${String(p.month).padStart(2, '0')}` : '';
}

/** Validate a 'YYYY-MM' query param; returns {year, month} or null. */
export function parseMonthKey(key) {
  const m = String(key ?? '').match(/^(\d{4})-(\d{2})$/);
  if (!m) return null;
  const month = +m[2];
  if (month < 1 || month > 12) return null;
  return { year: +m[1], month };
}

/** Shift a 'YYYY-MM' key by ±n months (handles year rollover). */
export function shiftMonthKey(key, delta) {
  const p = parseMonthKey(key);
  if (!p) return key;
  const d = new Date(Date.UTC(p.year, p.month - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** Days in a month (month is 1-12). */
export function daysInMonth(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/**
 * Monday-first month grid for the events calendar.
 * Returns an array of weeks; each week is 7 cells: { day } or null (padding).
 */
export function monthGrid(year, month) {
  const first = new Date(Date.UTC(year, month - 1, 1));
  const weekday = first.getUTCDay();               // 0=Sun..6=Sat
  const leading = (weekday + 6) % 7;               // Monday-first offset
  const total = daysInMonth(year, month);
  const cells = [];
  for (let i = 0; i < leading; i++) cells.push(null);
  for (let day = 1; day <= total; day++) cells.push({ day });
  while (cells.length % 7 !== 0) cells.push(null);
  const weeks = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

const months = ['January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'];

function displayDate(parts) {
  const month = parts.month === 9 ? 'Sept' : months[parts.month - 1].slice(0, 3);
  return parts.weekday + ', ' + parts.day + ' ' + month + ' ' + parts.year;
}

function displayTime(parts) {
  return parts.hour + ':' + String(parts.minute).padStart(2, '0');
}

export function formatUkDate(utc) {
  const parts = ukParts(parseUtc(utc));
  return parts ? displayDate(parts) : '';
}
export function formatUkTime(utc) {
  const parts = ukParts(parseUtc(utc));
  return parts ? displayTime(parts) : '';
}
export function formatUkDateTime(utc) {
  const parts = ukParts(parseUtc(utc));
  return parts ? displayDate(parts) + ', ' + displayTime(parts) : '';
}

/** Current 'YYYY-MM' (UK-local) - default month for the calendar. */
export function currentUkMonthKey() {
  return ukMonthKey(Date.now());
}


/**
 * Human label for a 'YYYY-MM' key ('2026-12' → 'December 2026') - used by the events
 * calendar's prev/next nav buttons so they never show raw keys to visitors.
 */
export function monthKeyLabel(key) {
  const p = parseMonthKey(key);
  return p ? months[p.month - 1] + ' ' + p.year : String(key ?? '');
}

// Advance UK calendar days before converting boundaries, including 23/25-hour days.
export function discoveryWindow(range, now = Date.now()) {
  const { year, month, day } = ukParts(now);
  const date = new Date(Date.UTC(year, month - 1, day));
  const weekday = date.getUTCDay();
  const midnight = offset => ukLocalToUtc(new Date(Date.UTC(year, month - 1, day + offset))
    .toISOString().slice(0, 10) + 'T00:00');
  if (range === 'today') return [midnight(0), midnight(1)];
  if (range === 'tomorrow') return [midnight(1), midnight(2)];
  if (range === 'weekend') {
    const saturday = weekday ? 6 - weekday : -1;
    return [midnight(saturday), midnight(saturday + 2)];
  }
  if (range === 'upcoming') return [toUtcString(now), midnight(31)];
  return null;
}

// Only cache deterministic time-zone conversions, never event or account data.
const monthBoundaries = new Map();
export function londonMidnights(month) {
  if (monthBoundaries.has(month)) return monthBoundaries.get(month);
  const { year, month: number } = parseMonthKey(month);
  const start = ukLocalToUtc(month + '-01T00:00');
  const end = ukLocalToUtc(shiftMonthKey(month, 1) + '-01T00:00');
  const days = daysInMonth(year, number);
  const first = parseUtc(start);
  const constantOffset = parseUtc(end) - first === days * 86400000;
  const values = [start];
  for (let day = 2; day <= days; day++) {
    values.push(constantOffset ? toUtcString(first + (day-1)*86400000)
      : ukLocalToUtc(month + '-' + String(day).padStart(2, '0') + 'T00:00'));
  }
  values.push(end);
  if (monthBoundaries.size >= 6) monthBoundaries.delete(monthBoundaries.keys().next().value);
  monthBoundaries.set(month, values);
  return values;
}
