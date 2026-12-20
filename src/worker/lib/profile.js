import { ukParts } from './dates.js';
import { escapeHtml as esc } from './html.js';
import { isHttpUrl, isInstagramUrl, isFacebookUrl } from './validate.js';
import { featureFields, publicFeatures, readFeatures } from './listing-features.js';

const validPhone = value => /^\+?[0-9 ()-]{7,30}$/.test(value) && /^\d{7,15}$/.test(value.replace(/\D/g, ''));

const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const time = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
// HTML time fields stop at 23:59. Keep midnight sortable after all other closing times.
const closingTime = value => value === '00:00' ? '24:00' : value;
const validClose = value => time.test(value) || value === '24:00';
const timeInput = value => value === '24:00' ? '00:00' : value;
const linkSlots = [0, 1, 2, 3, 4];
const specialSlots = [0, 1, 2, 3, 4, 5];
const validDate = value => /^\d{4}-\d\d-\d\d$/.test(value) && Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString().startsWith(value);

export function parseProfile(form) {
  const read = key => String(form.get(key) || '').trim();
  const group = read('kind') === 'group';
  // Older forms only sent daily slots. Preserve them when no mode was supplied.
  const legacySlots = days.some((_, i) => ['mode_', 'start_', 'end_', 'second_', 'finish_'].some(prefix => read(prefix + i)));
  const availability = group
    ? read('group_schedule') || (legacySlots ? 'regular' : 'events')
    : read('availability') || 'regular';
  if (!(group ? ['regular', 'events'] : ['regular', 'call', 'flexible']).includes(availability)) {
    return { error: 'Choose how to show your availability.' };
  }
  const regular = availability === 'regular';
  const hours = {};
  for (const [i, day] of (regular ? days : []).entries()) {
    const mode = read('mode_' + i);
    const start = read('start_' + i);
    const end = closingTime(read('end_' + i));
    const second = read('second_' + i);
    const finish = closingTime(read('finish_' + i));
    if (second || finish) {
      if (mode || !time.test(second) || !validClose(finish) || second <= end || finish <= second) {
        return { error: `Enter a separate, later second session on ${day}.` };
      }
    } else if (!mode && !start && !end) continue;
    if (mode === 'closed' || mode === 'arrange') {
      if (start || end) return { error: `Clear the times for ${day} or choose “Set times”.` };
      hours[i] = { mode };
    } else {
      if (mode || !time.test(start) || !validClose(end) || start >= end) {
        return { error: `Enter a start and later end time on ${day}.` };
      }
      hours[i] = { start, end, second, finish };
    }
  }
  if (regular && !Object.values(hours).some(h => h.mode !== 'closed')) {
    return { error: group ? 'Enter a meeting time or choose “Use the events calendar”.' :
      'Enter opening hours, choose “By arrangement” for a day, or select “No fixed hours”.' };
  }
  const links = [];
  for (const i of linkSlots) {
    const label = read('label_' + i);
    const url = read('link_' + i);
    if (!label && !url) continue;
    if (!label || label.length > 60 || !isHttpUrl(url)) {
      return { error: `Link ${i + 1} needs a short label and an http or https address.` };
    }
    links.push({ label, url });
  }
  const instagram = read('instagram_url');
  if (instagram && !isInstagramUrl(instagram)) return { error: 'Use an Instagram profile URL like https://www.instagram.com/yourname/' };
  const phone = read('phone');
  if (availability === 'call' && !validPhone(phone)) {
    return { error: 'For “Call anytime”, enter a public phone number with 7 to 15 digits or choose “No fixed hours”.' };
  }
  const facebook = read('facebook_url');
  if (phone && !validPhone(phone)) return { error: 'Enter a public phone number with 7 to 15 digits.' };
  if (facebook && (facebook.length > 500 || !isFacebookUrl(facebook))) return { error: 'Enter a Facebook page or group URL.' };
  const address = read('address');
  const postcode = read('postcode').toUpperCase();
  if (address.length > 250 || postcode.length > 10 || (postcode && !/^[A-Z0-9 ]+$/.test(postcode))) {
    return { error: 'Check the public address and postcode.' };
  }
  const exceptions = [];
  for (const i of regular ? specialSlots : []) {
    const from = read('fromDate_' + i);
    const until = read('toDate_' + i) || from;
    const start = read('specialStart_' + i);
    const end = closingTime(read('specialEnd_' + i));
    if (!from && !until && !start && !end) continue;
    if (!validDate(from) || !validDate(until) || until < from ||
        exceptions.some(e => from <= e.until && until >= e.from)) {
      return { error: 'Use valid special dates without overlapping ranges.' };
    }
    if ((start || end) && (!time.test(start) || !validClose(end) || start >= end)) {
      return { error: 'Enter both special times in order, or clear both to mark a closure.' };
    }
    exceptions.push({ from, until, start, end });
  }
  const features = readFeatures(form, group ? 'group' : 'business');
  return { json: JSON.stringify({ availability, hours, links, instagram, phone, facebook, address, postcode, exceptions, features }) };
}

export function categoryField(categories, selected) {
  return `<label for="category">Category</label>
    <select id="category" name="category_id" aria-describedby="category-help">
      <option value="">Other</option>
      ${categories.map(c => `<option value="${c.id}"${c.id === Number(selected) ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}
    </select>
    <p class="muted" id="category-help">Choose Shops for a place people visit to buy goods. Choose Services for trades, repairs or craft work. You can list hours or choose “No fixed hours”.</p>`;
}

export function profileFields(json, form) {
  const { availability, hours = {}, links = [], instagram, phone, facebook, address, postcode, exceptions = [], features } =
    json ? JSON.parse(json) : { hours: {}, links: [] };
  const businessMode = form?.get('availability') || availability;
  const meetingMode = form?.get('group_schedule') ||
    (Object.keys(hours).length || days.some((_, i) => form?.get('start_' + i) || form?.get('mode_' + i)) ? 'regular' : 'events');
  const value = (key, stored) => esc((form ? form.get(key) : stored) || '');
  if (form) {
    const read = key => String(form.get(key) || '').slice(0, 500);
    days.forEach((_, i) => {
      hours[i] = { mode: read('mode_' + i), start: read('start_' + i), end: read('end_' + i) };
    });
    for (const i of linkSlots) {
      const label = read('label_' + i);
      const url = read('link_' + i);
      if (label || url) links.push({ label, url });
    }
  }
  return `<div class="business-hours">
    <label>Business availability<select name="availability">
      <option value="regular">Regular opening hours</option>
      <option value="call"${businessMode === 'call' ? ' selected' : ''}>Call anytime</option>
      <option value="flexible"${businessMode === 'flexible' ? ' selected' : ''}>No fixed hours</option>
    </select></label>
    <p class="muted">Choose “Call anytime” to invite calls on your public number without showing your business as open.</p>
  </div>
  <div class="group-meetings">
    <label>Group meetings<select name="group_schedule">
      <option value="events">Use the events calendar</option>
      <option value="regular"${meetingMode === 'regular' ? ' selected' : ''}>Show weekly meeting times</option>
    </select></label>
    <p class="muted">No regular meetings? Leave the calendar empty. Once your page is published, use Manage events to add one-off or repeating meetings.</p>
  </div>
  <label>Public phone number <span class="business-hours">(required for “Call anytime”)</span>
    <input type="tel" name="phone" maxlength="30" value="${value('phone', phone)}">
  </label>
  ${Object.keys(hours).length && !form ? '<p class="muted schedule-warning">Saving this choice clears weekly times and special dates on your page. Calendar events stay unchanged.</p>' : ''}
  <div class="weekly-times">
  <fieldset class="profile"><legend><span class="business-hours">Opening hours</span><span class="group-meetings">Meeting times</span></legend>
    <p class="muted">Use UK time. For midnight closing, enter 00:00 (12 am). Add at least one time or choose “By arrangement”. Leave unlisted days blank.</p>
    ${days.map((day, i) => {
      const h = hours[i] || {};
      return `<fieldset><legend>${day}</legend>
        ${i ? `<button type="button" hidden data-copy-hours="${i}">Copy ${days[i - 1]}’s hours</button>
          <span role="status"></span>` : ''}
        <div class="slots">
        <label>Availability<select name="mode_${i}">
          <option value="">Set times</option>
          <option value="closed"${h.mode === 'closed' ? ' selected' : ''}>Closed</option>
          <option value="arrange"${h.mode === 'arrange' ? ' selected' : ''}>By arrangement</option>
        </select></label>
        <label>From<input type="time" name="start_${i}" value="${esc(h.start || '')}"></label>
        <label>Until<input type="time" name="end_${i}" value="${esc(timeInput(h.end || ''))}"></label>
      </div>
      <details${value('second_' + i, h.second) || value('finish_' + i, h.finish) ? ' open' : ''}>
        <summary>Second session</summary><div class="slots">
          <label>From<input type="time" name="second_${i}" value="${value('second_' + i, h.second)}"></label>
          <label>Until<input type="time" name="finish_${i}" value="${timeInput(value('finish_' + i, h.finish))}"></label>
        </div></details></fieldset>`;
    }).join('')}
    </fieldset>
    <details class="profile"${exceptions.length || specialSlots.some(i => form?.get('fromDate_' + i)) ? ' open' : ''}>
      <summary>Holiday closures and special hours</summary>
      <p>Leave the last date blank for one day. Leave both times blank for a closure. These dates override normal hours. Clear a row to remove it.</p>
      ${specialSlots.map(i => `<fieldset><legend>Exception ${i + 1}</legend>
        <div class="slots"><label>First date<input type="date" name="fromDate_${i}" value="${value('fromDate_' + i, exceptions[i]?.from)}"></label>
        <label>Last date<input type="date" name="toDate_${i}" value="${value('toDate_' + i, exceptions[i]?.until)}"></label></div>
        <div class="slots"><label>From<input type="time" name="specialStart_${i}" value="${value('specialStart_' + i, exceptions[i]?.start)}"></label>
        <label>Until<input type="time" name="specialEnd_${i}" value="${timeInput(value('specialEnd_' + i, exceptions[i]?.end))}"></label></div></fieldset>`).join('')}
    </details></div>
    <label>Public venue address (optional)<input name="address" maxlength="250" value="${value('address', address)}"></label>
    <label>Public postcode (optional)<input name="postcode" maxlength="10" value="${value('postcode', postcode)}"></label>
    <p class="muted">Only enter a location you have permission to publish.</p>
    <label>Facebook page or group URL (optional)
      <input type="url" name="facebook_url" maxlength="500" value="${esc((form ? form.get('facebook_url') : facebook) || '')}">
    </label>
    <label>Instagram profile URL (optional)
      <input type="url" name="instagram_url" maxlength="500" value="${esc((form ? form.get('instagram_url') : instagram) || '')}" placeholder="https://www.instagram.com/yourname/">
    </label>
    <details class="profile"${links.length ? ' open' : ''}><summary>Additional links (${links.length}/5)</summary>
    <p>Clear both fields to remove a link.</p>
    ${linkSlots.map(i => `<div class="slots">
      <label>Label ${i + 1}<input name="label_${i}" maxlength="60" value="${esc(links[i]?.label || '')}"></label>
      <label>URL ${i + 1}<input type="url" name="link_${i}" maxlength="500" value="${esc(links[i]?.url || '')}"></label>
    </div>`).join('')}</details>
    ${featureFields(features, form)}`;
}

function scheduleClock(now) {
  const parts = ukParts(now);
  const date = [parts.year, parts.month, parts.day].map(n => String(n).padStart(2, '0')).join('-');
  const local = [parts.hour, parts.minute].map(n => String(n).padStart(2, '0')).join(':');
  return { date, local, weekday: days.findIndex(day => day.startsWith(parts.weekday)) };
}

function isActive(today, local) {
  return Boolean((today?.start && today.start <= local && local < today.end) ||
    (today?.second && today.second <= local && local < today.finish));
}

function scheduleAt({ hours = {}, exceptions = [] }, { date, local, weekday }) {
  const upcoming = exceptions.filter(e => e.until >= date).sort((a, b) => a.from.localeCompare(b.from));
  const override = upcoming.find(e => e.from <= date);
  const today = override || hours[weekday];

  const active = isActive(today, local);
  return { today, override, upcoming, active, local, date };
}

// Share one London clock across this request's directory, never across requests.
export function openBusinessAt(now = Date.now()) {
  const { date, local, weekday } = scheduleClock(now);
  return listing => {
    if (listing.kind !== 'business' || !listing.profile_json || listing.profile_json === '{}') return false;
    const profile = JSON.parse(listing.profile_json);
    if (profile.availability && profile.availability !== 'regular') return false;
    // Validated overrides never overlap. A closure also replaces regular hours.
    const override = profile.exceptions?.find(e => e.from <= date && e.until >= date);
    return isActive(override || profile.hours?.[weekday], local);
  };
}

function nextMeeting(profile, now) {
  // Use UK noon for subsequent calendar days to avoid DST boundary skips.
  const current = scheduleAt(profile, scheduleClock(now));
  const noon = Date.parse(current.date + 'T12:00:00Z');
  for (let i = 0; i <= 7; i++) {
    const { today, date } = i ? scheduleAt(profile, scheduleClock(noon + i * 86400000)) : current;
    const start = [today?.start, today?.second].find(t => t && (i || t > current.local));
    if (start) {
      const label = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'Europe/London' }).format(noon + i * 86400000);
      return `<p>Next scheduled meeting · <time datetime="${esc(date)}T${esc(start)}">${label} at ${esc(start)}</time></p>`;
    }
  }
  return '';
}

export function listingSummary(listing, village, preview = false, reviewSummary = '') {
  const heading = preview ? 'h2' : 'h1';
  return `<span class="category">${listing.kind === 'group' ? 'Group' : 'Business'} in ${esc(village.name)}</span>
    <${heading}>${esc(listing.title)}</${heading}>
    ${reviewSummary}
    ${listing.description ? `<p>${esc(listing.description)}</p>` : ''}
    ${publicProfile(listing, Date.now(), listing.url)}`;
}

function directions(place) {
  return 'https://www.google.com/maps/dir/?api=1&amp;destination=' + encodeURIComponent(place);
}

export function publicProfile(listing, now = Date.now(), website = '') {
  return profileSections(listing, now, website, false).details;
}

export function listingOverview(listing, now = Date.now()) {
  return profileSections(listing, now, listing.url, true);
}

function profileSections(listing, now, website, separateActions) {
  const profile = JSON.parse(listing.profile_json || '{}');
  const { hours = {}, links = [], instagram, phone, facebook, address, postcode } = profile;
  const place = [address, postcode].filter(Boolean).join(', ');
  const group = listing.kind === 'group';
  const { today, override, upcoming, active } = scheduleAt(profile, scheduleClock(now));
  const badge = active ? (group ? 'Meeting now' : 'Open now') :
    override ? (override.start ? 'Special hours today' : 'Closed today') :
    today?.mode === 'arrange' ? 'By arrangement today' : today?.mode === 'closed' ? (group ? 'No meeting today' : 'Closed today') : '';
  const rows = Object.entries(hours).map(([i, h]) => {
    const slot = h.mode === 'closed' ? (group ? 'No meeting' : 'Closed') :
      h.mode === 'arrange' ? 'By arrangement' : esc(h.start + '–' + h.end);
    return `<li>${days[i]} · ${slot}${h.second ? ', ' + esc(h.second + '–' + h.finish) : ''}</li>`;
  });
  const schedule = `<details class="schedule" open><summary>${group ? 'Meeting times' : 'Opening hours'}${badge ? ' · <strong>' + badge + '</strong>' : ''}</summary>
    ${upcoming.length ? `<h3>Special hours</h3><ul>${upcoming.map(e =>
      `<li>${esc(e.from === e.until ? e.from : e.from + ' to ' + e.until)} · ${e.start ? esc(e.start + '–' + e.end) : 'Closed'}</li>`).join('')}</ul><strong>Regular hours</strong>` : ''}
    ${group && rows.length ? nextMeeting(profile, now) : ''}
    <ul>${rows.join('')}</ul><small>All times are UK local time.</small></details>`;
  const call = !group && profile.availability === 'call';
  const flexible = !group && profile.availability === 'flexible';
  const external = (url, label) => `<a href="${esc(url)}" rel="noopener">${esc(label)}</a>`;
  const tel = phone && validPhone(phone) ? 'tel:' + phone.replace(/[^+0-9]/g, '') : '';
  const status = call ? 'Call anytime' : flexible ? 'No fixed hours' : badge;
  const overview = separateActions ? [status && `<strong>${status}</strong>`, esc(place)].filter(Boolean).join(' · ') : '';
  const actions = separateActions ? [
    tel && `<a href="${tel}">Call ${esc(phone)}</a>`,
    place && `<a href="${directions(place)}" rel="noopener noreferrer">Directions ↗</a>`,
    isHttpUrl(website) && external(website, 'Website ↗'),
  ].filter(Boolean).join('') : '';
  const contacts = [
    !separateActions && tel && `<span>${call ? '<strong>Call anytime</strong>' : 'Call'} <a href="${tel}">${esc(phone)}</a></span>`,
    !separateActions && isHttpUrl(website) && external(website, 'Visit website'),
    isFacebookUrl(facebook) && external(facebook, 'Facebook ↗'),
    isInstagramUrl(instagram) && external(instagram, 'Instagram ↗'),
    ...links.filter(l => isHttpUrl(l.url)).map(l => external(l.url, l.label))
  ].filter(Boolean);
  const details = `${contacts.length ? `<section class="listing-contacts"><h3>Contact and links</h3><div>${contacts.join(' ')}</div></section>` : ''}
    ${publicFeatures(profile.features, listing.kind)}
    ${flexible && !separateActions ? '<p>No fixed hours</p>' : !flexible && !call && rows.length ? schedule : ''}
    ${place && !separateActions ? `<p>${esc(place)}<br><a href="${directions(place)}" rel="noopener noreferrer">Directions in Google Maps ↗</a></p>` : ''}`;
  return { overview, actions, details };
}
