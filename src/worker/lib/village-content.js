import { isHttpUrl } from './validate.js';
import { escapeHtml as esc } from './html.js';

const slots = [0, 1, 2, 3, 4];

export function parseVillageContent(form) {
  const read = key => String(form.get(key) || '').trim();
  const description = read('description');
  const welcome = read('welcome');
  if (description.length > 160 || welcome.length > 800) {
    return { error: 'Use up to 160 characters for the description and 800 for the welcome.' };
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
  return { content: { description, welcome, resources } };
}

export function villageContentForm(v) {
  const { description, welcome, resources = [] } = JSON.parse(v.content_json || '{}');
  return `<details class="profile"><summary>Welcome and local resources</summary>
    <form method="post" action="/api/manage/villages/${encodeURIComponent(v.slug)}/content">
      <p>These details are public. Leave a field blank to remove it.</p>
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
