import { joinedVillages, weekendEvents } from '../lib/db.js';
import { discoveryWindow, formatUkDate, formatUkTime, formatUkDateTime, parseUtc } from '../lib/dates.js';
import { escapeHtml as esc } from '../lib/html.js';
import { buildCalendarIcs } from '../lib/ics.js';
import { villageHref } from '../lib/village.js';
import { htmlPage, shareLink } from './village-shared.js';

// In start order, the latest end so far is enough to mark both sides of every overlap.
function clashes(events) {
  const conflicts = new Set();
  let latest;
  for (const event of events) {
    if (!event.saved || event.cancelled) continue;
    if (latest && (latest.starts_at === event.starts_at || latest.ends_at > event.starts_at)) {
      conflicts.add(latest.id);
      conflicts.add(event.id);
    }
    if (!latest || (event.ends_at || event.starts_at) > (latest.ends_at || latest.starts_at)) latest = event;
  }
  return conflicts;
}

function download(events) {
  const ics = buildCalendarIcs({
    calendarName: 'My weekend - Village Hub',
    events: events.map(e => ({
      uid: `event-${e.id}@villagehub.uk`, title: e.title, location: e.location,
      startsAtUtc: e.starts_at, endsAtUtc: e.ends_at, sequence: e.calendar_sequence,
    })),
  });
  return new Response(ics, { headers: {
    'Content-Type': 'text/calendar; charset=utf-8', 'Cache-Control': 'private, no-store',
    'Content-Disposition': 'attachment; filename="my-weekend.ics"',
  } });
}

export async function weekendPage(env, email, url) {
  const [from, until] = discoveryWindow('weekend');
  const [sunday] = discoveryWindow('tomorrow', parseUtc(from));
  const [joined, events] = await Promise.all([joinedVillages(env, email), weekendEvents(env, email, from, until)]);
  const villages = joined.filter(v => v.status === 'active');
  const saved = events.filter(e => e.saved && !e.cancelled);
  if (saved.length && url.searchParams.get('download') === '1') return download(saved);

  const conflicts = clashes(events);
  const village = villages.find(v => v.slug === url.searchParams.get('village'));
  const days = { saturday: 'Saturday', sunday: 'Sunday' };
  const day = url.searchParams.get('day');
  const selectedDay = Object.hasOwn(days, day) ? day : null;
  const dayOf = event => event.starts_at < sunday ? 'saturday' : 'sunday';
  const rows = events.filter(e => (!village || village.slug === e.slug) &&
    (!selectedDay || selectedDay === dayOf(e)));
  const scheduled = rows.filter(e => !e.cancelled).length;
  const cancelled = rows.length - scheduled;
  const summary = rows.length
    ? `${scheduled} ${scheduled === 1 ? 'event' : 'events'} scheduled${cancelled ? ' · ' + cancelled + ' cancelled' : ''}`
    : 'No events match this selection.';
  const sections = Object.keys(days).map(key => {
    const matches = rows.filter(e => dayOf(e) === key);
    if (!matches.length) return '';
    return `<section class="card weekend-day"><h2>${formatUkDate(matches[0].starts_at)}</h2>
      ${matches.map(e => {
        const href = villageHref(e, url, env) + '/events/' + e.id;
        const end = e.ends_at && (formatUkDate(e.ends_at) === formatUkDate(e.starts_at)
          ? formatUkTime(e.ends_at) : formatUkDateTime(e.ends_at));
        return `<article aria-labelledby="event-${e.id}"><h3 id="event-${e.id}">${e.cancelled ? 'Cancelled: ' : ''}<a href="${esc(href)}">${esc(e.title)}</a></h3>
          <p>${formatUkTime(e.starts_at)}${end ? ' to ' + end : ''} · ${esc(e.name)}${e.location ? ' · ' + esc(e.location) : ''}</p>
          ${e.saved ? `<strong>Saved${conflicts.has(e.id) ? ' · Overlaps another saved event' : ''}</strong>` : ''}
          ${shareLink(esc(href), 'Event')}</article>`;
      }).join('')}</section>`;
  }).join('');
  return htmlPage('My weekend', `<h1>My weekend</h1>
    <p>${formatUkDate(from)} to ${formatUkDate(sunday)} · UK local time</p>
    ${events.length ? '<p>Open an event to save it. Share sends only the public event link.</p>' : ''}
    <nav class="manage-nav"><a href="/">Home</a><a href="/manage?saved=1">Saved items</a>
      ${saved.length ? '<a href="/manage?weekend=1&amp;download=1" download>Download all saved weekend events (.ics)</a>' : ''}</nav>
    ${events.length ? `<form class="weekend-filters" method="get" action="/manage">
      <input type="hidden" name="weekend" value="1">
      <label for="village">Village</label><select id="village" name="village"><option value="">All joined villages</option>
        ${villages.map(v => `<option value="${esc(v.slug)}"${v === village ? ' selected' : ''}>${esc(v.name)}</option>`).join('')}</select>
      <label for="day">Day</label><select id="day" name="day"><option value="">Both days</option>
        ${Object.entries(days).map(([key,label]) => `<option value="${key}"${day === key ? ' selected' : ''}>${label}</option>`).join('')}</select>
      <button>Show events</button></form>
      <p>${summary}${village || selectedDay ? ' <a href="/manage?weekend=1">Show the whole weekend</a>' : ''}</p>
      ${sections}` :
      villages.length ? '<p>No events listed this weekend. <a href="/manage?residents=1">Browse your villages</a> for other dates.</p>' :
      '<p>Join a village to see its weekend events. <a href="/manage?residents=1">Find a village</a></p>'}`);
}
