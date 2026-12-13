/**
 * ICS (RFC 5545) builder — pure string functions, no CF-specific APIs.
 * Produces a downloadable VCALENDAR for one-off events (Phase 4 v1).
 *
 * Timestamps are emitted in UTC ('...Z') per the storage convention; calendar
 * clients convert to the viewer's timezone. Line folding at 75 octets is
 * implemented simply (character count) — good enough for village-scale content.
 */

import { parseUtc, toIcsStampUtc } from './dates.js';

/** Escape a TEXT value per RFC 5545 §3.3.11 (backslash, semicolon, comma, newline). */
export function escapeIcsText(value) {
  return String(value ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n|\r|\n/g, '\\n');
}

/** Fold a content line to ≤75 octets with CRLF + space continuations. */
function foldLine(line) {
  if (line.length <= 75) return line;
  const out = [];
  let rest = line;
  while (rest.length > 75) {
    out.push(rest.slice(0, 75));
    rest = ' ' + rest.slice(75); // continuation lines carry a leading space
  }
  out.push(rest);
  return out.join('\r\n');
}

function contentLine(value) {
  return foldLine(value);
}

/**
 * Build a single-event VCALENDAR document (CRLF line endings, as RFC 5545 requires).
 * @param {object} e
 * @param {string} e.uid            globally-unique id, e.g. 'event-12@villagehub.uk'
 * @param {string} e.startsAtUtc    'YYYY-MM-DD HH:MM:SS' (stored format)
 * @param {?string} e.endsAtUtc     same shape, or null/undefined for open-ended
 * @param {string} e.title
 * @param {string} [e.description]
 * @param {string} [e.location]
 * @returns {string} full .ics body
 */
export function buildEventIcs({ uid, startsAtUtc, endsAtUtc, title, description = '', location = '' }) {
  const startMs = parseUtc(startsAtUtc);
  if (Number.isNaN(startMs)) throw new Error('buildEventIcs: invalid starts_at');

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Village Hub//events v1//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    ...veventLines({ uid, startsAtUtc, endsAtUtc, title, description, location }),
    'END:VCALENDAR',
  ];

  return lines.join('\r\n') + '\r\n';
}

/**
 * Build a multi-event VCALENDAR for subscription feeds (Phase 6 `/events.ics`).
 * Rows whose starts_at cannot be parsed are skipped rather than failing the whole
 * feed — one corrupt legacy row must not break every subscriber's calendar app.
 * @param {object} opts
 * @param {string} [opts.calendarName] shown as X-WR-CALNAME by calendar apps
 * @param {Array<{uid:string, startsAtUtc:string, endsAtUtc?:?string, title:string, description?:string, location?:string}>} opts.events
 * @returns {string} full .ics body (CRLF line endings per RFC 5545)
 */
export function buildCalendarIcs({ calendarName = 'Village Hub', events = [] }) {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Village Hub//events v1//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    contentLine(`X-WR-CALNAME:${escapeIcsText(calendarName)}`),
  ];
  for (const e of events) {
    if (Number.isNaN(parseUtc(e.startsAtUtc))) continue; // unrenderable row — skip, keep the feed alive
    lines.push(...veventLines(e));
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}

/** The VEVENT block shared by the single-event and calendar builders (no BEGIN/END:VCALENDAR). */
function veventLines({ uid, startsAtUtc, endsAtUtc, title, description = '', location = '' }) {
  const startMs = parseUtc(startsAtUtc);
  const endMs = endsAtUtc ? parseUtc(endsAtUtc) : NaN;

  const lines = [
    contentLine(`BEGIN:VEVENT`),
    contentLine(`UID:${uid}`),
    contentLine(`DTSTAMP:${toIcsStampUtc(Date.now())}`),
    contentLine(`DTSTART:${toIcsStampUtc(startMs)}`),
  ];
  if (!Number.isNaN(endMs)) lines.push(contentLine(`DTEND:${toIcsStampUtc(endMs)}`));
  lines.push(
    contentLine(`SUMMARY:${escapeIcsText(title)}`),
  );
  if (description) lines.push(contentLine(`DESCRIPTION:${escapeIcsText(description)}`));
  if (location) lines.push(contentLine(`LOCATION:${escapeIcsText(location)}`));
  lines.push('END:VEVENT');
  return lines;
}