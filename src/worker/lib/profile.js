import { ukParts } from './dates.js';
import { escapeHtml as esc } from './html.js';
import { isHttpUrl, isInstagramUrl, isFacebookUrl } from './validate.js';

const validPhone = value => /^\+?[0-9 ()-]{7,30}$/.test(value) && /^\d{7,15}$/.test(value.replace(/\D/g, ''));

const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const time = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const linkSlots = [0, 1, 2, 3, 4];
const specialSlots = [0, 1, 2, 3, 4, 5];
const validDate = value => /^\d{4}-\d\d-\d\d$/.test(value) && Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString().startsWith(value);

export function parseProfile(form) {
  const read = key => String(form.get(key) || '').trim();
  const hours = {};
  for (const [i, day] of days.entries()) {
    const mode = read('mode_' + i);
    const start = read('start_' + i);
    const end = read('end_' + i);
    const second = read('second_' + i);
    const finish = read('finish_' + i);
    if (second || finish) {
      if (mode || !time.test(second) || !time.test(finish) || second <= end || finish <= second) {
        return { error: `Enter a separate, later second session on ${day}.` };
      }
    } else if (!mode && !start && !end) continue;
    if (mode === 'closed' || mode === 'arrange') {
      if (start || end) return { error: `Clear the times for ${day} or choose “Set times”.` };
      hours[i] = { mode };
    } else {
      if (mode || !time.test(start) || !time.test(end) || start >= end) {
        return { error: `Enter a start and later end time on ${day}.` };
      }
      hours[i] = { start, end, second, finish };
    }
  }
  if (!Object.values(hours).some(h => h.mode !== 'closed')) {
    return { error: 'Enter at least one opening or meeting time, or choose “By arrangement” for an available day.' };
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
  const facebook = read('facebook_url');
  if (phone && !validPhone(phone)) return { error: 'Enter a public phone number with 7 to 15 digits.' };
  if (facebook && (facebook.length > 500 || !isFacebookUrl(facebook))) return { error: 'Enter a Facebook page or group URL.' };
  const address = read('address');
  const postcode = read('postcode').toUpperCase();
  if (address.length > 250 || postcode.length > 10 || (postcode && !/^[A-Z0-9 ]+$/.test(postcode))) {
    return { error: 'Check the public address and postcode.' };
  }
  const exceptions = [];
  for (const i of specialSlots) {
    const from = read('fromDate_' + i);
    const until = read('toDate_' + i) || from;
    const start = read('specialStart_' + i);
    const end = read('specialEnd_' + i);
    if (!from && !until && !start && !end) continue;
    if (!validDate(from) || !validDate(until) || until < from ||
        exceptions.some(e => from <= e.until && until >= e.from)) {
      return { error: 'Use valid special dates without overlapping ranges.' };
    }
    if ((start || end) && (!time.test(start) || !time.test(end) || start >= end)) {
      return { error: 'Enter both special times in order, or clear both to mark a closure.' };
    }
    exceptions.push({ from, until, start, end });
  }
  return { json: JSON.stringify({ hours, links, instagram, phone, facebook, address, postcode, exceptions }) };
}

export function profileFields(json, form) {
  const { hours, links, instagram, phone, facebook, address, postcode, exceptions = [] } =
    json ? JSON.parse(json) : { hours: {}, links: [] };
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
  return `<fieldset class="profile"><legend>Opening hours or meeting times</legend>
    <p class="muted">Use UK time. Add at least one time or choose “By arrangement”. Leave unlisted days blank.</p>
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
        <label>Until<input type="time" name="end_${i}" value="${esc(h.end || '')}"></label>
      </div>
      <details${value('second_' + i, h.second) || value('finish_' + i, h.finish) ? ' open' : ''}>
        <summary>Second session</summary><div class="slots">
          <label>From<input type="time" name="second_${i}" value="${value('second_' + i, h.second)}"></label>
          <label>Until<input type="time" name="finish_${i}" value="${value('finish_' + i, h.finish)}"></label>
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
        <label>Until<input type="time" name="specialEnd_${i}" value="${value('specialEnd_' + i, exceptions[i]?.end)}"></label></div></fieldset>`).join('')}
    </details>
    <label>Public venue address (optional)<input name="address" maxlength="250" value="${value('address', address)}"></label>
    <label>Public postcode (optional)<input name="postcode" maxlength="10" value="${value('postcode', postcode)}"></label>
    <p class="muted">Only enter a location you have permission to publish.</p>
    <label>Public phone number (optional, visible to everyone)
      <input type="tel" name="phone" maxlength="30" value="${esc((form ? form.get('phone') : phone) || '')}">
    </label>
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
    </div>`).join('')}</details>`;
}

function scheduleAt({ hours, exceptions = [] }, now) {
  const parts = ukParts(now);
  const date = [parts.year, parts.month, parts.day].map(n => String(n).padStart(2, '0')).join('-');
  const upcoming = exceptions.filter(e => e.until >= date).sort((a, b) => a.from.localeCompare(b.from));
  const override = upcoming.find(e => e.from <= date);
  const today = override || hours[days.findIndex(day => day.startsWith(parts.weekday))];
  const local = [parts.hour, parts.minute].map(n => String(n).padStart(2, '0')).join(':');

  const active = (today?.start && today.start <= local && local < today.end) ||
    (today?.second && today.second <= local && local < today.finish);
  return { today, override, upcoming, active, local, date };
}

export function openBusiness(listing, now = Date.now()) {
  return listing.kind === 'business' && !!listing.profile_json &&
    Boolean(scheduleAt(JSON.parse(listing.profile_json), now).active);
}

function nextMeeting(profile, now) {
  // Use UK noon for subsequent calendar days to avoid DST boundary skips.
  const current = scheduleAt(profile, now);
  const noon = Date.parse(current.date + 'T12:00:00Z');
  for (let i = 0; i <= 7; i++) {
    const { today, date } = i ? scheduleAt(profile, noon + i * 86400000) : current;
    const start = [today?.start, today?.second].find(t => t && (i || t > current.local));
    if (start) {
      const label = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'Europe/London' }).format(noon + i * 86400000);
      return `<p>Next scheduled meeting · <time datetime="${esc(date)}T${esc(start)}">${label} at ${esc(start)}</time></p>`;
    }
  }
  return '';
}

export function listingSummary(listing, village, preview = false) {
  const heading = preview ? 'h2' : 'h1';
  return `<span class="category">${listing.kind === 'group' ? 'Group' : 'Business'} in ${esc(village.name)}</span>
    <${heading}>${esc(listing.title)}</${heading}>
    ${listing.description ? `<p>${esc(listing.description)}</p>` : ''}
    ${isHttpUrl(listing.url) ? `<p><a href="${esc(listing.url)}" rel="noopener">Visit website</a></p>` : ''}
    ${publicProfile(listing)}`;
}

export function publicProfile(listing, now = Date.now()) {
  if (!listing.profile_json) return '';
  const profile = JSON.parse(listing.profile_json);
  const { hours, links, instagram, phone, facebook, address, postcode } = profile;
  const place = [address, postcode].filter(Boolean).join(', ');
  const group = listing.kind === 'group';
  const { today, override, upcoming, active } = scheduleAt(profile, now);
  const badge = active ? (group ? 'Meeting now' : 'Open now') :
    override ? (override.start ? 'Special hours today' : 'Closed today') :
    today?.mode === 'arrange' ? 'By arrangement today' : '';
  const rows = Object.entries(hours).map(([i, h]) => {
    const slot = h.mode === 'closed' ? (group ? 'No meeting' : 'Closed') :
      h.mode === 'arrange' ? 'By arrangement' : esc(h.start + '–' + h.end);
    return `<li>${days[i]} · ${slot}${h.second ? ', ' + esc(h.second + '–' + h.finish) : ''}</li>`;
  });
  return `<details class="schedule" open><summary>${group ? 'Meeting times' : 'Opening hours'}${badge ? ' · <strong>' + badge + '</strong>' : ''}</summary>
    ${upcoming.length ? `<h3>Special hours</h3><ul>${upcoming.map(e =>
      `<li>${esc(e.from === e.until ? e.from : e.from + ' to ' + e.until)} · ${e.start ? esc(e.start + '–' + e.end) : 'Closed'}</li>`).join('')}</ul><strong>Regular hours</strong>` : ''}
    ${group ? nextMeeting(profile, now) : ''}
    <ul>${rows.join('')}</ul><small>All times are UK local time.</small></details>
    ${place ? `<p>${esc(place)}<br><a href="https://www.google.com/maps/dir/?api=1&amp;destination=${encodeURIComponent(place)}" rel="noopener noreferrer">Directions in Google Maps ↗</a></p>` : ''}
    ${phone && validPhone(phone) ? `<p>Call <a href="tel:${phone.replace(/[^+0-9]/g, '')}">${esc(phone)}</a></p>` : ''}
    ${isFacebookUrl(facebook) ? `<p><a href="${esc(facebook)}" rel="noopener">Facebook ↗</a></p>` : ''}
    ${isInstagramUrl(instagram) ? `<p><a href="${esc(instagram)}" rel="noopener">Instagram ↗</a></p>` : ''}
    ${links.filter(l => isHttpUrl(l.url)).map(l => `<a href="${esc(l.url)}" rel="noopener">${esc(l.label)}</a>`).join(' · ')}`;
}
