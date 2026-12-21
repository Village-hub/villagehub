import { isHttpUrl } from './validate.js';
import { escapeHtml as esc } from './html.js';

import { ukParts } from './dates.js';

function announcementHtml(text) {
  const links = /(?<![\w@./-])(?:https?:\/\/|www\.)[^\s<>"'“”‘’]+/gi;
  let html = '';
  let cursor = 0;
  for (const match of text.matchAll(links)) {
    // Leave sentence punctuation outside the link, but keep parentheses in paths.
    let label = match[0].replace(/[.,;:!?\]}]+$/, '');
    while (label.endsWith(')') && label.split(')').length > label.split('(').length) {
      label = label.slice(0, -1);
    }
    const href = /^www\./i.test(label) ? 'https://' + label : label;
    if (!isHttpUrl(href)) continue;
    const url = new URL(href);
    if (url.username || url.password || /^www\.[^.]*$/i.test(url.hostname)) continue;
    html += esc(text.slice(cursor, match.index));
    html += `<a href="${esc(href)}">${esc(label)}</a>`;
    cursor = match.index + label.length;
  }
  return html + esc(text.slice(cursor));
}

export function villageNotice({ announcement, expires }, now = Date.now()) {
  if (!announcement) return '';
  const { year, month, day } = ukParts(now);
  const date = [year, month, day].map(n => String(n).padStart(2, '0')).join('-');
  if (expires && expires < date) return '';
  return `<aside class="card bulletin"><h2>Village announcement</h2><p>${announcementHtml(announcement)}</p>
    ${expires ? `<small>Until ${esc(expires)} inclusive</small>` : ''}</aside>`;
}

const slots = [0, 1, 2, 3, 4];

export function parseVillageContent(form) {
  const read = key => String(form.get(key) || '').trim();
  const description = read('description');
  const welcome = read('welcome');
  if (description.length > 160 || welcome.length > 800) {
    return { error: 'Use up to 160 characters for the description and 800 for the welcome.' };
  }
  const announcement = read('announcement');
  const expires = read('expires');
  if (announcement.length > 400 || (expires && (!/^\d{4}-\d{2}-\d{2}$/.test(expires) ||
      !Number.isFinite(Date.parse(expires)) || new Date(expires).toISOString().slice(0, 10) !== expires))) {
    return { error: 'Use a valid expiry date and up to 400 characters for the announcement.' };
  }
  const resources = [];
  for (const i of slots) {
    const label = read('resource_label_' + i);
    const url = read('resource_url_' + i);
    if (!label && !url) continue;
    if (!label || label.length > 60 || !isHttpUrl(url)) {
      return { error: `Resource ${i + 1} needs a label of up to 60 characters and an HTTP or HTTPS link.` };
    }
    resources.push({ label, url });
  }
  return { content: { description, welcome, resources, announcement, expires } };
}

export function villageContentForm(v) {
  const { description, welcome, announcement, expires, resources = [] } = JSON.parse(v.content_json || '{}');
  return `<details class="profile" id="welcome-${esc(v.slug)}"><summary>Welcome and local resources · Announcement</summary>
    <form method="post" action="/api/manage/villages/${encodeURIComponent(v.slug)}/content">
      <p>These details are public. Leave a field blank to remove it.</p>
      <label>Announcement above the village feed
        <textarea name="announcement" maxlength="400" rows="3">${esc(announcement || '')}</textarea></label>
      <label>Show until the end of this UK date (optional)
        <input type="date" name="expires" value="${esc(expires || '')}"></label>
      <label>Village description (160 characters)
        <input name="description" maxlength="160" value="${esc(description || '')}"></label>
      <label>Welcome message (800 characters)
        <textarea name="welcome" rows="4" maxlength="800">${esc(welcome || '')}</textarea></label>
      <p>Add up to five useful links. Clear both fields to remove a link.</p>
      ${slots.map(i => `<div class="slots">
        <label>Label ${i + 1}<input name="resource_label_${i}" maxlength="60" value="${esc(resources[i]?.label || '')}"></label>
        <label>URL ${i + 1}<input type="url" name="resource_url_${i}" maxlength="500" value="${esc(resources[i]?.url || '')}"></label>
      </div>`).join('')}
      <button type="submit">Save public details</button>
    </form></details>`;
}

export function villageWelcome({ welcome, resources = [] }) {
  const links = resources.filter(r => r.label && isHttpUrl(r.url));
  if (!welcome && !links.length) return '';
  return `<section class="welcome">
    ${welcome ? `<h2>Welcome</h2><p>${esc(welcome)}</p>` : ''}
    ${links.length ? `<h2>Local resources</h2><ul>${links.map(r =>
      `<li><a href="${esc(r.url)}" rel="noopener">${esc(r.label)} ↗</a></li>`).join('')}</ul>` : ''}
  </section>`;
}
