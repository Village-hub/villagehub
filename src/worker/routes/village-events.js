/**
 * Village calendar, event detail, ICS feeds, and event management routes.
 */
import { villageTrail } from '../lib/navigation.js';
import { occurrences, shiftSeries, meetingDates } from '../lib/recurrence.js';
import { publicListing, addMeetings, setCancellation, meetingCoverage, publicEvent, upcoming, calendarPage, saveEvent, managedEvents, deleteEvent, seriesDates } from '../lib/db.js';
import { sha256Hex } from '../lib/auth.js';
import { escapeHtml } from '../lib/html.js';
import { saveControl } from './residents.js';
import { londonMidnights, discoveryWindow, formatUkTime, parseUtc, ukParts, monthGrid, shiftMonthKey, currentUkMonthKey, parseMonthKey, monthKeyLabel, ukLocalToUtc, utcToUkNaive } from '../lib/dates.js';
import { buildEventIcs, buildCalendarIcs } from '../lib/ics.js';
import {
  getSessionEmail,
  publisherAccess,
  canPublishAs,
  organiserSelect,
  publicMeta,
  shareLink,
  recentPanel,
  formatEventWhen,
  htmlPage,
  invalidForm,
  missingPage,
  redirect,
} from './village-shared.js';

export function calendarSelection(requested, now) {
  const today = ukParts(now);
  const current = `${today.year}-${String(today.month).padStart(2, '0')}`;
  const month = parseMonthKey(requested) && requested >= '1900-01' && requested <= '9998-12' ? requested : current;
  const parsed = parseMonthKey(month);
  const next = shiftMonthKey(month, 1);
  const boundaries = londonMidnights(month);
  return { current, month, parsed, today, next, boundaries, from: boundaries[0], until: boundaries.at(-1) };
}

export function villageCalendar({ current, month, parsed, today, next }, counts, events, later) {
  const label = monthKeyLabel(month);
  const totals = new Map(counts.map(row => [row.day, row.count]));
  const days = new Map();
  for (const event of events) {
    const date = ukParts(parseUtc(event.starts_at));
    if (!date) continue;
    if (!days.has(date.day)) days.set(date.day, []);
    days.get(date.day).push(event);
  }
  function cell(day) {
    if (!day) return '<td></td>';
    const count = totals.get(day);
    const destination = days.get(day)?.length === count ? '#day-' + day :
      '/events?month=' + month + '&amp;day=' + day + '#agenda';
    const mark = month === current && day === today.day ? ' aria-current="date"' : '';
    return `<td${mark}>${count
      ? `<a href="${destination}" aria-label="${day} ${label}, ${count} event${count === 1 ? '' : 's'}">${day}</a>`
      : `<span>${day}</span>`}</td>`;
  }
  return `<aside class="card diary" id="calendar" tabindex="-1" aria-label="Events calendar">
    <h2>Events calendar</h2>
    <div class="event-shortcuts" role="navigation" aria-label="Find upcoming events">
      ${Object.entries(periods).map(([key, name]) => `<a href="/events?range=${key}#calendar-results">${name}</a>`).join('')}
    </div>
    <nav aria-label="Calendar month">
      <a href="?month=${shiftMonthKey(month,-1)}#calendar" aria-label="Previous month">←</a>
      <strong>${label}</strong>
      <a href="?month=${next}#calendar" aria-label="Next month">→</a>
    </nav>
    <table><caption class="sr-only">${label} events</caption>
      <thead><tr>${['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(d => `<th scope="col">${d}</th>`).join('')}</tr></thead>
      <tbody>${monthGrid(parsed.year, parsed.month).map(week => `<tr>${week.map(d => cell(d?.day)).join('')}</tr>`).join('')}</tbody>
    </table>
    ${month !== current ? '<a href="/#calendar">Back to this month</a>' : ''}
    ${counts.reduce((n, row) => n + row.count, 0) > events.length ? '<p>Showing six events. Choose a date or open the full calendar for more.</p>' : ''}
    ${[...days].map(([day, items]) => `<div id="day-${day}">${items.map(e =>
      `<p><a href="/events/${e.id}">${escapeHtml(e.title)}</a><br>${formatEventWhen(e.starts_at)}${e.location ? ' · ' + escapeHtml(e.location) : ''}${hostedBy(e)}</p>`).join('')}</div>`).join('') || '<p>No events this month.</p>'}
    ${later.length ? `<h3>Coming up</h3>${later.map(e => `<p><a href="/events/${e.id}">${escapeHtml(e.title)}</a><br>${formatEventWhen(e.starts_at)}</p>`).join('')}` : ''}
    <a href="/events?month=${month}">Full calendar →</a>
  </aside>`;
}

function hostedBy(event) {
  return event.organiser ? ` · Hosted by ${escapeHtml(event.organiser)}` : '';
}

function calendarDescription(event) {
  return [event.description, event.organiser && 'Hosted by ' + event.organiser].filter(Boolean).join('\n');
}

const periods = {today: 'Today', tomorrow: 'Tomorrow', weekend: 'This weekend', upcoming: 'Upcoming (30 days)'};

function calendarQuery(month, organiser, range, day, page) {
  const query = new URLSearchParams({ month });
  if (Number.isSafeInteger(organiser) && organiser > 0) query.set('listing_id', organiser);
  if (Object.hasOwn(periods, range)) query.set('range', range);
  if (day) query.set('day', day);
  if (page > 1) query.set('agendaPage', page);
  return '?' + escapeHtml(query.toString());
}

function eventTimes(event) {
  const start = formatEventWhen(event.starts_at);
  if (!event.ends_at) return start;
  const sameDay = utcToUkNaive(event.starts_at).slice(0, 10) === utcToUkNaive(event.ends_at).slice(0, 10);
  return start + ' - ' + (sameDay ? formatUkTime(event.ends_at) : formatEventWhen(event.ends_at));
}

function dateNumber(url, name, max) {
  const value = Number(url.searchParams.get(name));
  return Number.isInteger(value) && value > 0 && value <= max ? value : 0;
}

export async function handleEventsRoute(request, env, village, url) {
  const trail = villageTrail(url, env, village, 'Events');
  const current = currentUkMonthKey();
  const monthKey = url.searchParams.get('month') || current;
  const parsed = parseMonthKey(monthKey);
  if (!parsed || monthKey < '1900-01' || monthKey > '9998-12') return redirect('/events'); // bad param → default month

  const email = await getSessionEmail(request, env);
  const canManageEvents = Boolean(await publisherAccess(env, village.id, email));

  const selected = Number(url.searchParams.get('listing_id')) || null;
  if (selected && (!Number.isSafeInteger(selected) || selected < 1)) return redirect('/events');
  const filter = selected ? '&amp;listing_id=' + selected : '';
  const range = url.searchParams.get('range');
  const window = discoveryWindow(range);
  const boundaries = window ? null : londonMidnights(monthKey);
  const day = window ? 0 : dateNumber(url, 'day', boundaries.length - 1);
  const [from, until] = window || (day ? boundaries.slice(day-1, day+1) : [boundaries[0], boundaries.at(-1)]);
  const page = dateNumber(url, 'agendaPage', 99999) || 1;
  const size = 10;
  const { choices, items: events, more, counts } = await calendarPage(env, village.id, selected,
    from, until, boundaries, (page-1)*size, size);
  if (selected && !choices.some(l => l.id === selected)) return redirect('/events');
  const link = n => calendarQuery(monthKey, selected, range, day, n);
  const context = link(page);
  const pager = page > 1 || more ? `<nav class="manage-nav" aria-label="Event pages">
    ${page > 1 ? `<a href="/events${link(page-1)}#agenda">Previous events</a>` : ''}
    <span>Page ${page}</span>
    ${more ? `<a href="/events${link(page+1)}#agenda">Next events</a>` : ''}
  </nav>` : '';
  const agenda = items => {
    if (!items.length) return `<p>No events ${window ? 'in this period' : 'this month'}${selected ? ' for this organiser' : ''}.</p>
      ${selected ? `<p><a href="/events${calendarQuery(monthKey, null, range, day)}">Show all organisers</a></p>` : ''}
      ${range !== 'upcoming' ? `<p><a href="/events${calendarQuery(monthKey, selected, 'upcoming')}">See the next 30 days</a></p>` : ''}`;
    return items.map(e => `<article class="card event-summary">
      <strong>${eventTimes(e)}</strong>
      <h3><a href="/events/${e.id}${context}">${escapeHtml(e.title)}</a></h3>
      ${e.location ? `<p>${escapeHtml(e.location)}</p>` : ''}
      ${e.organiser ? `<p>Hosted by ${escapeHtml(e.organiser)}</p>` : ''}
    </article>`).join('');
  };
  const filters = `<nav class="manage-nav" aria-label="Find events">
    <a href="/events?month=${escapeHtml(monthKey)}${filter}"${window ? '' : ' aria-current="page"'}>Month</a>
    ${Object.entries(periods).map(([key, name]) => `<a href="/events${calendarQuery(monthKey, selected, key)}"${key === range ? ' aria-current="page"' : ''}>${name}</a>`).join('')}
    </nav>`;
  const choose = choices.length ? `<form method="get" action="/events">
    <input type="hidden" name="month" value="${escapeHtml(monthKey)}">
    ${window ? `<input type="hidden" name="range" value="${range}">` : ''}
    ${day ? `<input type="hidden" name="day" value="${day}">` : ''}
    ${organiserSelect(choices, selected, 'All organisers')}
    <button>Filter calendar</button></form>` : '';
  const subscription = `<p class="print-help">Use your browser's Print option to print this page of events.</p><details class="card" id="subscription"><summary>Follow the village calendar</summary>
    <p>For updates, copy the link below into your calendar app's subscribe by URL option. Opening the file once may only import a snapshot.</p>
    <a class="back-link" href="/events.ics">Subscribe to the calendar (.ics)</a></details>`;
  if (window) {
    return htmlPage(periods[range], `${trail}<a class="back-link" href="/#calendar">← Back to ${escapeHtml(village.name)}</a><h1>${escapeHtml(village.name)} events</h1>${filters}${choose}
      <h2 id="calendar-results">${periods[range]}</h2>
      <div id="agenda">${agenda(events)}${pager}</div>
      ${subscription}<a class="back-link" href="/">Village home</a>`);
  }
  const totals = new Map(counts.map(row => [row.day, row.count]));
  const weeks = monthGrid(parsed.year, parsed.month);
  const prevMonth = shiftMonthKey(monthKey, -1);
  const nextMonth = shiftMonthKey(monthKey, +1);
  const monthLabel = monthKeyLabel(monthKey);

  const calendarHtml = `
    <table style="width:100%;border-collapse:collapse;margin-top:1rem">
      <caption class="sr-only">${escapeHtml(village.name)} events, ${escapeHtml(monthLabel)}</caption>
      <thead><tr>${['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(d => `<th scope="col" style="padding:.4rem;text-align:center;font-size:.85rem;color:#6b7261">${d}</th>`).join('')}</tr></thead>
      <tbody>
        ${weeks.map(week => `
        <tr>${week.map(cell => {
          if (!cell) return '<td style="padding:.4rem;border:1px solid #e3ddcf;background:#faf6ee"></td>';
          const total = totals.get(cell.day);
          return `<td style="padding:.4rem;border:1px solid #e3ddcf;vertical-align:top;min-width:80px">
            <div style="font-weight:600;font-size:.9rem;color:#2d4a22">${cell.day}</div>
            ${total ? `<a class="calendar-event" href="/events${calendarQuery(monthKey, selected, null, cell.day)}#agenda">${total} event${total === 1 ? '' : 's'}</a>` : ''}
          </td>`;
        }).join('')}</tr>`).join('\n        ')}
      </tbody>
    </table>`;

  const body = `
    ${trail}<a class="back-link" href="/#calendar">← Back to ${escapeHtml(village.name)}</a><h1>${escapeHtml(village.name)} events</h1>
    <p class="muted">All times shown in UK local time. <a href="#agenda">Jump to the event list</a></p>
    ${filters}${choose}
    <nav id="calendar-results" class="month-nav" aria-label="Choose month">
      <a href="/events?month=${prevMonth}${filter}" class="btn" aria-label="Previous month, ${escapeHtml(monthKeyLabel(prevMonth))}" style="background:#6b7261;color:#fff;padding:.4rem .9rem;font-size:.9rem"><span aria-hidden="true">←</span> ${escapeHtml(monthKeyLabel(prevMonth))}</a>
      <strong style="font-size:1.1rem">${escapeHtml(monthLabel)}</strong>
      <a href="/events?month=${nextMonth}${filter}" class="btn" aria-label="Next month, ${escapeHtml(monthKeyLabel(nextMonth))}" style="background:#6b7261;color:#fff;padding:.4rem .9rem;font-size:.9rem">${escapeHtml(monthKeyLabel(nextMonth))} <span aria-hidden="true">→</span></a>
    </nav>
    ${monthKey !== current ? `<p><a href="/events?month=${current}${filter}">Back to this month</a></p>` : ''}
    <div class="table-scroll calendar-grid" role="region" aria-label="Monthly calendar" tabindex="0">${calendarHtml}</div>
    <section id="agenda" tabindex="-1"><h2>${day ? day + ' ' : ''}${escapeHtml(monthLabel)}</h2>
      ${day ? `<p><a href="/events${calendarQuery(monthKey, selected)}#agenda">Show the whole month</a></p>` : ''}
      <div class="agenda">${agenda(events)}</div>${pager}
    </section>
    ${subscription}
    <p style="margin-top:1.5rem"><a href="/">← Village home</a>${canManageEvents ? ` · <a href="/events/manage">Manage events</a>` : ''} · <a href="/privacy">Privacy</a></p>`;

  return htmlPage(`${village.name} events`, body);
}

export async function handleEventDetailRoute(request, env, village, url, path) {
  const id = path.split('/').pop();
  if (!Number.isSafeInteger(+id)) return missingPage('Event');

  const event = await publicEvent(env, village.id, +id);
  if (!event) return missingPage('Event');

  const email = await getSessionEmail(request, env);
  const canManageEvents = canPublishAs(await publisherAccess(env, village.id, email), event.listing_id);
  const month = url.searchParams.get('month');
  const back = calendarQuery(parseMonthKey(month) ? month : utcToUkNaive(event.starts_at).slice(0, 7),
    Number(url.searchParams.get('listing_id')), url.searchParams.get('range'),
    dateNumber(url, 'day', 31), dateNumber(url, 'agendaPage', 99999));

  const body = `
    ${villageTrail(url, env, village, event.title, ['/events', 'Events'])}
    <a class="back-link" href="/events${back}#calendar-results">← Back to calendar</a>
    <h1>${escapeHtml(event.title)}</h1>
    ${recentPanel(village, env, 'events/' + event.id)}
    ${await saveControl(env, email, 'event', +id)}
    <p class="muted">${eventTimes(event)}${event.location ? ` · ${escapeHtml(event.location)}` : ''}${hostedBy(event)}</p>
    ${event.description ? `<div class="card" style="white-space:pre-wrap">${escapeHtml(event.description)}</div>` : ''}
    <p>${shareLink('/events/' + event.id, 'Event')}</p>
    <p><a href="/events/${event.id}/ics.ics" download class="back-link">Add to my calendar (.ics)</a><br>Downloads this event once. For future changes, <a href="/events#subscription">follow the village calendar</a>.</p>
    ${canManageEvents ? `<p><a href="/events/manage/${event.id}">Edit this event</a></p>` : ''}
    <p><a href="/">← Back to ${escapeHtml(village.name)}</a></p>`;

  return htmlPage(event.title, body, { headMeta: publicMeta(url, env, '/events/' + event.id,
    event.title + ' · ' + village.name, [eventTimes(event), event.location, event.description].filter(Boolean).join(' · ')) });
}

/** GET /events/<id>/ics.ics - downloadable calendar file for one event (RFC 5545). */
export async function handleEventIcs(env, village, id) {
  const event = await publicEvent(env, village.id, +id);
  if (!event) return missingPage('Event');

  let ics;
  try {
    ics = buildEventIcs({
      uid: `event-${event.id}@villagehub.uk`,
      startsAtUtc: event.starts_at,
      endsAtUtc: event.ends_at || null,
      title: event.title, cancelled: event.cancelled, sequence: event.calendar_sequence,
      description: calendarDescription(event),
      location: event.location,
    });
  } catch {
    return new Response('Event has an invalid start time', { status: 500 });
  }

  return new Response(ics, {
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': `attachment; filename="${village.slug}-event-${event.id}.ics"`,
      'Cache-Control': 'no-store',
    },
  });
}

/** GET /events.ics - aggregate calendar subscription for all upcoming events in this village. */
export async function handleEventsIcsSubscription(env, village) {
  const events = await upcoming(env, village.id, 200);
  const ics = buildCalendarIcs({
    calendarName: `${village.name} - Village Hub events`,
    events: events.map((e) => ({
      uid: `event-${e.id}@villagehub.uk`, // same UID scheme as the per-event download → calendar apps de-duplicate correctly
      startsAtUtc: e.starts_at,
      endsAtUtc: e.ends_at || null,
      title: e.title, cancelled: e.cancelled, sequence: e.calendar_sequence,
      description: calendarDescription(e),
      location: e.location,
    })),
  });
  return new Response(ics, {
    headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

/**
 * /events/manage - Village Owners manage the calendar, listing owners only their events.
 */
export async function handleEventsManage(request, env, village, url) {
  const email = await getSessionEmail(request, env);
  const access = await publisherAccess(env, village.id, email);
  if (!access) {
    return htmlPage('Sign in required', `
      <h1>Managing ${escapeHtml(village.name)} events</h1>
      <div class="banner err">Only Village Owners and listing owners can manage events. Sign in with an account that has one of those roles for this village.</div>
      <p><a href="/manage?task=events">Sign in to manage events</a></p>
      <p><a href="/">← Back to ${escapeHtml(village.name)}</a></p>`);
  }

  if (request.method !== 'POST') {
    const editMatch = url.pathname.replace(/\/+$/, '').match(/^\/events\/manage\/(\d+)$/);
    if (editMatch) return renderEventForm(village, access, (await managedEvents(env, village.id, access, +editMatch[1]))[0], url.searchParams.get('err'));
    return renderEventsManageList(env, village, access, Number(url.searchParams.get('listing_id')), url.searchParams.get('msg'), url.searchParams.get('err'));
  }

  // POST: create / update / delete. All mutations redirect back to the list with a status param.
  const formData = await request.formData().catch(() => null);
  if (!formData) return invalidForm();
  const action = String(formData.get('action') || '');

  const scope = formData.get('scope') || 'one';
  if (!['one', 'following', 'all'].includes(scope)) return invalidForm();
  const idField = String(formData.get('id') || '');
  const id = idField ? Number(idField) : null;
  const selected = Number.isSafeInteger(id) && id > 0
    ? (await managedEvents(env, village.id, access, id))[0] : null;
  if ((idField || action === 'delete' || scope !== 'one') && !selected) return redirect('/events/manage?err=missing-id');
  if (scope !== 'one' && !selected.series_id) return invalidForm();

  if (action === 'meetings') {
    const organiser = Number(formData.get('listing_id'));
    if (!canPublishAs(access, organiser)) return invalidForm();
    const group = await publicListing(env, village.id, organiser);
    if (group?.kind !== 'group') return invalidForm();
    const dates = meetingDates(JSON.parse(group.profile_json || '{}'), Date.now());
    const rows = await meetingCoverage(env, village.id, group.id, dates);
    const coverage = new Map(rows.map(row => [row.starts_at, row.active]));
    const review = await sha256Hex(JSON.stringify([group.id, group.title, group.profile_json, dates, rows]));
    if (!dates.length || review !== formData.get('review')) {
      return htmlPage('Review meetings', `<h1>${escapeHtml(group.title)} meetings</h1>
        <p>Public calendar for ${escapeHtml(village.name)}. Existing entries at the same time are skipped.
        Check the next four weeks. Times missing during a clock change are skipped.</p>
        ${dates.length ? `<ul>${dates.map(d => `<li>${formatEventWhen(d.start)} to ${formatUkTime(d.end)} - <strong>${!coverage.has(d.start) ? 'Missing - will publish' : coverage.get(d.start) ? 'Already published' : 'Cancelled - skipped'}</strong></li>`).join('')}</ul>
        <form method="post" action="/events/manage">
          <input type="hidden" name="action" value="meetings">
          <input type="hidden" name="listing_id" value="${organiser}">
          <button name="review" value="${review}">Publish meetings</button>
        </form>` : '<p>Add weekly meeting times on the group page first.</p>'}
        <a class="back-link" href="/events/manage">Back without publishing</a>`);
    }
    const saved = await addMeetings(env, village.id, group, dates, access);
    return redirect('/events/manage?msg=' + (saved.meta.changes ? 'meetings' : 'unchanged'));
  }
  if (action === 'cancel-date' || action === 'restore-date') {
    if (!selected || scope !== 'one') return invalidForm();
    const cancel = action === 'cancel-date';
    const result = await setCancellation(env, village.id, selected, access, cancel);
    return redirect(result.meta.changes ? '/events/manage?msg=' + (cancel ? 'cancelled' : 'restored') : '/events/manage?err=missing-id');
  }

  if (action === 'delete') {
    // Recheck permission and the affected dates on both submissions. A changed
    // selection needs a fresh review, even when JavaScript is unavailable.
    const rows = scope === 'one' ? [selected] : await seriesDates(env, village.id, selected, scope, access);
    rows.sort((a, b) => a.starts_at.localeCompare(b.starts_at) || a.id - b.id);
    const review = await sha256Hex(JSON.stringify([village.id, id, scope, rows.map(e => [e.id, e.title, e.starts_at])]));
    if (formData.get('review') !== review) {
      const label = scope === 'all' ? 'Entire series, including past dates' :
        scope === 'following' ? 'This and all later dates' : 'This date only';
      return htmlPage('Review event deletion', `
        <h1>Review event deletion</h1>
        ${formData.has('review') ? '<p role="alert">The selection changed. Check the dates again.</p>' : ''}
        <p>${label}. This cannot be undone.</p>
        <ul>${rows.map(e => `<li><strong>${escapeHtml(e.title)}</strong> - ${formatEventWhen(e.starts_at)}</li>`).join('')}</ul>
        <a class="back-link" href="/events/manage">Cancel and keep events</a>
        <form method="post" action="/events/manage">
          <input type="hidden" name="action" value="delete">
          <input type="hidden" name="id" value="${id}">
          <input type="hidden" name="scope" value="${scope}">
          <button type="submit" class="reject" name="review" value="${review}">Delete ${rows.length} ${rows.length === 1 ? 'event' : 'events'}</button>
        </form>`);
    }
    const result = await deleteEvent(env, village.id, selected, scope, access);
    if (!result.meta.changes) return redirect('/events/manage?err=missing-id');
    return redirect('/events/manage?msg=deleted');
  }

  const title = String(formData.get('title') || '').trim().slice(0, 200);
  const description = String(formData.get('description') || '').trim().slice(0, 2000);
  const location = String(formData.get('location') || '').trim().slice(0, 300);
  // datetime-local submits naive UK wall time; convert to the UTC storage format here.
  const startsUtc = ukLocalToUtc(String(formData.get('starts_at') || ''));
  const endsRaw = String(formData.get('ends_at') || '').trim();
  const endsUtc = endsRaw ? ukLocalToUtc(endsRaw) : '';

  const draft = (code, dates) => {
    if (code && !formData.has('editor') && action !== 'preview') return redirect('/events/manage?err=' + code);
    const content = code ? `<p class="banner err" role="alert">${escapeHtml(eventErrorText(code))}</p>` :
      `<article class="card"><h2>${escapeHtml(title)}</h2><p>${escapeHtml(location)}</p>
      <p style="white-space:pre-wrap">${escapeHtml(description)}</p>
      <p>${escapeHtml(access.choices.find(l => l.id === Number(formData.get('listing_id')))?.title || village.name)}</p>
      <ol>${dates.map(d => `<li>${formatEventWhen(d.start)}${d.end ? ' - ' + formatEventWhen(d.end) : ''}</li>`).join('')}</ol>
      <strong>Preview only. Nothing has been saved.</strong></article>`;
    return htmlPage('Event details', `<h1>${code ? 'Check your event' : 'Event preview'}</h1>${content}
      <section class="card">${eventFormInner(access, selected, null, formData)}</section>`);
  };
  if (!title) return draft('title-required');
  if (!startsUtc) return draft('starts-invalid');
  if (endsRaw && !endsUtc) return draft('ends-invalid');
  if (endsUtc && endsUtc <= startsUtc) return draft('ends-before-starts');

  const raw = formData.get('listing_id');
  const organiser = raw ? Number(raw) : null;
  if (!canPublishAs(access, organiser)) {
    return draft('organiser');
  }
  const repeat = formData.get('repeat');
  let dates = occurrences(startsUtc, endsUtc || null, repeat, Number(formData.get('count')), formData.get('through'));
  if (!dates || (id && repeat)) return draft('repeat');
  if (scope !== 'one') {
    if (organiser !== selected.listing_id) return draft('series-organiser');
    const rows = await seriesDates(env, village.id, selected, scope, access);
    rows.sort((a, b) => a.starts_at.localeCompare(b.starts_at));
    dates = shiftSeries(rows, selected.starts_at, startsUtc, endsUtc);
    if (!dates) return draft('repeat');
  }
  if (action === 'preview') return draft(null, dates);
  const result = await saveEvent(env, village.id, id, {
    series: scope === 'one' ? null : selected.series_id,
    title, description, location, start: startsUtc, end: endsUtc || null, organiser, dates,
  }, access);
  if (!result.meta.changes) return redirect('/events/manage?err=missing-id');
  return redirect('/events/manage?msg=' + (id ? 'updated' : 'created'));
}

/** GET /events/manage - list every event with edit/delete actions + a "new event" form. */
async function renderEventsManageList(env, village, access, selected, msg, err) {
  const events = await managedEvents(env, village.id, access);

  const group = selected && canPublishAs(access, selected) ? await publicListing(env, village.id, selected) : null;
  const banner = msg === 'restored' ? '<p role="status">Date restored as a standalone event.</p>'
    : msg === 'cancelled' ? '<p role="status">Cancellation published for this date.</p>'
    : msg === 'meetings' ? '<p role="status">New meetings published. Check the dates below.</p>'
    : msg === 'unchanged' ? '<p role="status">No new dates added. Check for existing meetings or a changed schedule.</p>'
    : msg === 'created'
    ? `<div class="banner ok">Event created - it now appears on the calendar.</div>`
    : msg === 'updated'
      ? `<div class="banner ok">Event updated.</div>`
      : msg === 'deleted'
        ? `<div class="banner ok">Event deleted.</div>`
        : '';
  const errBanner = err
    ? `<div class="banner err">${escapeHtml(eventErrorText(err))}</div>`
    : '';

  const rows = events.length ? `
    <table style="width:100%;border-collapse:collapse;margin-top:.5rem">
      <thead><tr>
        <th scope="col" style="text-align:left;padding:.4rem;font-size:.85rem;color:#6b7261">When (UK)</th>
        <th scope="col" style="text-align:left;padding:.4rem;font-size:.85rem;color:#6b7261">Event</th>
        <th scope="col" style="padding:.4rem">Actions</th>
      </tr></thead>
      <tbody>${events.map((e) => `
      <tr style="border-top:1px solid #e3ddcf">
        <td style="padding:.5rem .4rem;white-space:nowrap">${formatEventWhen(e.starts_at)}</td>
        <td style="padding:.5rem .4rem"><strong>${escapeHtml(e.title)}</strong>${e.location ? `<div class="muted">${escapeHtml(e.location)}</div>` : ''}</td>
        <td style="padding:.5rem .4rem;text-align:right">
          ${e.cancelled ? `<strong>Cancelled</strong>
            <form method="post" action="/events/manage"><input type="hidden" name="id" value="${e.id}">
            <button name="action" value="restore-date" aria-label="Restore date for ${escapeHtml(e.title)} on ${formatEventWhen(e.starts_at)}">Restore date</button></form>` : `<details><summary aria-label="Cancel this date for ${escapeHtml(e.title)} on ${formatEventWhen(e.starts_at)}">Cancel this date</summary>
            <p style="white-space:normal">Keep a public cancellation notice for this date only.</p>
            <form method="post" action="/events/manage"><input type="hidden" name="id" value="${e.id}">
              <button name="action" value="cancel-date">Publish cancellation</button></form></details>`}
          <a href="/events/manage/${e.id}" aria-label="Edit ${escapeHtml(e.title)}">Edit</a> ·
          <form method="post" action="/events/manage" style="display:inline">
            <input type="hidden" name="action" value="delete"><input type="hidden" name="id" value="${e.id}">
            ${seriesScope(e)}
            <button type="submit" class="reject" aria-label="Delete ${escapeHtml(e.title)}" style="padding:.2rem .6rem;margin:0">Delete...</button>
          </form>
        </td>
      </tr>`).join('')}</tbody>
    </table>` : '<p class="muted">No events yet - create the first one below.</p>';

  const body = `
    <a class="back-link" href="/#calendar">← Back to ${escapeHtml(village.name)}</a><h1>${escapeHtml(village.name)} events</h1>
    ${banner}${errBanner}
    <section class="card">
      <h2 style="margin-top:0">Calendar entries (${events.length})</h2>
      <div class="table-scroll event-list" role="region" aria-label="Calendar entries" tabindex="0">${rows}</div>
    </section>
    <section class="card">
      <h2 id="add-event" style="margin-top:0">Add an event</h2>
      ${group?.kind === 'group' ? `<form method="post" action="/events/manage">
        <p>Build a calendar from the weekly schedule for ${escapeHtml(group.title)}. Review dates before publishing.</p>
        <input type="hidden" name="listing_id" value="${group.id}">
        <button name="action" value="meetings">Review four weeks of meetings</button>
      </form>` : ''}
      ${eventFormInner(access, null, selected)}
    </section>
    <p><a href="/">← Back to ${escapeHtml(village.name)}</a></p>`;

  return htmlPage(`${village.name} events - manage`, body);
}

/** GET /events/manage/<id> - edit form pre-filled from the stored event (UK wall time). */
function renderEventForm(village, access, event, err) {
  if (!event) {
    const body = `
      <h1>Event not found</h1>
      <div class="banner err">No event with that id exists in ${escapeHtml(village.name)}.</div>
      <p><a href="/events/manage">← Back to event management</a></p>`;
    return htmlPage('Event not found', body, { status: 404 });
  }

  const body = `
    <h1>Edit: ${escapeHtml(event.title)}</h1>
    ${event.cancelled ? '<p>This date stays cancelled until you choose Restore date in event management.</p>' : ''}
    ${err ? `<div class="banner err">${escapeHtml(eventErrorText(err))}</div>` : ''}
    <section class="card">
      ${eventFormInner(access, event)}
    </section>
    <p><a href="/events/manage">← Back to all events</a></p>`;

  return htmlPage(`Edit event - ${village.name}`, body);
}

/** Shared form fields for create + edit. datetime-local values are naive UK wall time. */
function seriesScope(event, scope) {
  return event?.series_id ? `<label>Apply to
    <select name="scope"><option value="one">This date only</option>
      <option value="following"${scope === 'following' ? ' selected' : ''}>This and all later dates</option>
      <option value="all"${scope === 'all' ? ' selected' : ''}>Entire series, including past dates</option>
    </select></label>` : '';
}

function eventFormInner(access, event, selected, draft) {
  const read = (field, stored) => draft?.get(field) ?? stored ?? '';
  const startsValue = read('starts_at', event ? utcToUkNaive(event.starts_at) : '');
  const endsValue = read('ends_at', event && event.ends_at ? utcToUkNaive(event.ends_at) : '');
  return `
    <form method="post" class="event-editor" action="/events/manage">
      <input type="hidden" name="editor" value="1">
      ${event ? `<input type="hidden" name="id" value="${event.id}">` : ''}
      <label for="title">Title *</label>
      <input id="title" name="title" type="text" required maxlength="200" autocomplete="off" value="${escapeHtml(read('title', event?.title))}" placeholder="e.g. Village litter pick">
      ${organiserSelect(access.choices, Number(read('listing_id', event?.listing_id ?? selected)), access.owner ? 'No organiser listed' : '')}
      <label for="starts_at">Starts (UK time) *</label>
      <input id="starts_at" name="starts_at" type="datetime-local" required value="${escapeHtml(startsValue)}">
      <label for="ends_at">Ends (UK time - leave blank if open-ended)</label>
      <input id="ends_at" name="ends_at" type="datetime-local" value="${escapeHtml(endsValue)}">
      ${event ? seriesScope(event, read('scope')) + (event.series_id ? '<p>Series changes replace details and duration across the selected dates. Moving the start shifts them together in UK time. Change organisers one date at a time.</p>' : '<p>Changes apply to this date only.</p>') : `
      <label>Repeat
        <select name="repeat"><option value="">One-off event</option>
          <option value="weekly"${read('repeat') === 'weekly' ? ' selected' : ''}>Weekly</option><option value="fortnightly"${read('repeat') === 'fortnightly' ? ' selected' : ''}>Fortnightly</option>
          <option value="monthly"${read('repeat') === 'monthly' ? ' selected' : ''}>Monthly on the same date</option>
          <option value="monthly-weekday"${read('repeat') === 'monthly-weekday' ? ' selected' : ''}>Monthly on the same weekday (for example, first Tuesday)</option>
        </select>
      </label>
      <label>Total dates if repeating (including the first)
        <input type="number" name="count" min="2" max="52" value="${escapeHtml(read('count', 4))}">
      </label>
        <label>Or repeat up to and including this date (optional)
          <input type="date" name="through" value="${escapeHtml(read('through'))}">
        </label>
        <p class="muted">An end date replaces the total above. Choose up to 52 dates. Monthly repeats skip months without that date or weekday occurrence. Preview the dates before saving. You can edit or cancel individual dates later.</p>`}
      <label for="location">Location</label>
      <input id="location" name="location" type="text" maxlength="300" autocomplete="off" value="${escapeHtml(read('location', event?.location))}" placeholder="e.g. St Mary's Church hall">
      <label for="description">Description</label>
      <textarea id="description" name="description" rows="4" maxlength="2000" style="width:100%;padding:.6rem .75rem;border:1px solid #c9c2b0;border-radius:8px;font-size:1rem;font-family:inherit">${escapeHtml(read('description', event?.description))}</textarea>
      <button type="submit">${event ? 'Save changes' : 'Add event'}</button>
      <button type="submit" name="action" value="preview">Preview event</button>
    </form>`;
}

/** Human text for the PRG error params used by /events/manage. */
function eventErrorText(code) {
  switch (code) {
    case 'title-required': return 'Please give the event a title.';
    case 'starts-invalid': return 'Enter a valid UK start date and time. Check the clock change in March.';
    case 'ends-invalid': return 'The end date/time is invalid - check the format.';
    case 'ends-before-starts': return 'The end time must be after the start time.';
    case 'organiser': return 'Choose a published listing in this village.';
    case 'series-organiser': return 'Keep the current organiser when editing multiple dates.';
    case 'repeat': return 'Choose a total or end date giving 2-52 dates. Check that every time exists across the UK clock change.';
    case 'missing-id': return 'That action was missing a valid event id.';
    default: return `Something went wrong (${escapeHtml(code)}).`;
  }
}
