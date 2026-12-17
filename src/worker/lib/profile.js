import { ukParts } from './dates.js';
import { escapeHtml as esc } from './html.js';
import { isHttpUrl, isInstagramUrl, isFacebookUrl } from './validate.js';

const validPhone = value => /^\+?[0-9 ()-]{7,30}$/.test(value) && /^\d{7,15}$/.test(value.replace(/\D/g, ''));

const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const time = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const linkSlots = [0, 1, 2, 3, 4];

export function parseProfile(form) {
  const read = key => String(form.get(key) || '').trim();
  const hours = {};
  for (const [i, day] of days.entries()) {
    const mode = read('mode_' + i);
    const start = read('start_' + i);
    const end = read('end_' + i);
    if (!mode && !start && !end) continue;
    if (mode === 'closed' || mode === 'arrange') {
      if (start || end) return { error: `Clear the times for ${day} or choose “Set times”.` };
      hours[i] = { mode };
    } else {
      if (mode || !time.test(start) || !time.test(end) || start >= end) {
        return { error: `Enter a start and later end time on ${day}.` };
      }
      hours[i] = { start, end };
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
  return { json: JSON.stringify({ hours, links, instagram, phone, facebook }) };
}

export function profileFields(json, form) {
  const { hours, links, instagram, phone, facebook } = json ? JSON.parse(json) : { hours: {}, links: [] };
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
      return `<fieldset><legend>${day}</legend><div class="slots">
        <label>Availability<select name="mode_${i}">
          <option value="">Set times</option>
          <option value="closed"${h.mode === 'closed' ? ' selected' : ''}>Closed</option>
          <option value="arrange"${h.mode === 'arrange' ? ' selected' : ''}>By arrangement</option>
        </select></label>
        <label>From<input type="time" name="start_${i}" value="${esc(h.start || '')}"></label>
        <label>Until<input type="time" name="end_${i}" value="${esc(h.end || '')}"></label>
      </div></fieldset>`;
    }).join('')}
    </fieldset>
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

export function publicProfile(listing, now = Date.now()) {
  if (!listing.profile_json) return '';
  const { hours, links, instagram, phone, facebook } = JSON.parse(listing.profile_json);
  const parts = ukParts(now);
  const today = hours[days.findIndex(day => day.startsWith(parts.weekday))];
  const local = [parts.hour, parts.minute].map(n => String(n).padStart(2, '0')).join(':');
  const group = listing.kind === 'group';
  const active = today?.start && today.start <= local && local < today.end;
  const badge = active ? (group ? 'Meeting now' : 'Open now') :
    today?.mode === 'arrange' ? 'By arrangement today' : '';
  const rows = Object.entries(hours).map(([i, h]) => {
    const slot = h.mode === 'closed' ? (group ? 'No meeting' : 'Closed') :
      h.mode === 'arrange' ? 'By arrangement' : esc(h.start + '–' + h.end);
    return `<li>${days[i]} · ${slot}</li>`;
  });
  return `<details class="schedule" open><summary>${group ? 'Meeting times' : 'Opening hours'}${badge ? ' · <strong>' + badge + '</strong>' : ''}</summary>
    <ul>${rows.join('')}</ul><small>All times are UK local time.</small></details>
    ${phone && validPhone(phone) ? `<p>Call <a href="tel:${phone.replace(/[^+0-9]/g, '')}">${esc(phone)}</a></p>` : ''}
    ${isFacebookUrl(facebook) ? `<p><a href="${esc(facebook)}" rel="noopener">Facebook ↗</a></p>` : ''}
    ${isInstagramUrl(instagram) ? `<p><a href="${esc(instagram)}" rel="noopener">Instagram ↗</a></p>` : ''}
    ${links.filter(l => isHttpUrl(l.url)).map(l => `<a href="${esc(l.url)}" rel="noopener">${esc(l.label)}</a>`).join(' · ')}`;
}
