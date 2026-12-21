import { escapeHtml as esc } from '../lib/html.js';
import { applyRegistryChange, registryVillage } from '../lib/db.js';
import { isSiteOwner } from '../lib/roles.js';
import { GOVERNANCE_ACTIONS as GA, governanceEvent } from '../lib/governance.js';
import { villageLocationForm } from '../lib/location.js';

const levels = new Map([
  ['approve_all', 'Review all submissions'],
  ['approve_featured_only', 'Review and feature approved listings'],
  ['auto', 'Publish immediately'],
]);

export function registry(rows) {
  return `<section class="card registry" id="registry"><h2>Village registry</h2>
    <p class="muted">Totals include archived listings. Suspension hides the village and pauses changes. Its data stays intact.</p>
    ${rows.map(v => {
      const suspended = v.status === 'suspended';
      const action = '/api/manage/registry/' + encodeURIComponent(v.slug);
      return `<article style="border-top:1px solid #e3ddcf;padding-bottom:1rem;overflow-wrap:anywhere">
        <h3>${esc(v.name)} · ${suspended ? 'Suspended' : 'Active'}</h3>
        <p>${esc(v.slug)} · ${v.members} members · ${v.listings} listings · ${v.posts} posts · ${v.events} events</p>
        <p class="muted">Created ${esc(v.created_at)} UTC<br>Last recorded activity ${esc(v.last_activity)} UTC</p>
        ${suspended ? '' : `<form method="post" action="${action}">
          <label for="level-${v.id}">Listing moderation</label>
          <select name="level" id="level-${v.id}">${[...levels].map(([key, label]) =>
            `<option value="${key}"${v.moderation_level === key ? ' selected' : ''}>${label}</option>`).join('')}</select>
          <button name="action" value="moderation">Save moderation</button></form>${villageLocationForm(v)}`}
        <form method="post" action="${action}">
          ${suspended ? '<button name="action" value="resume">Restore village</button>' :
            `<details style="margin-top:1rem"><summary>Suspend village</summary>
            <p>Visitors will lose access to ${esc(v.name)} until a Site Owner restores it.</p>
            <button class="reject" name="action" value="suspend">Confirm suspension</button></details>`}
        </form>
      </article>`;
    }).join('')}</section>`;
}

export async function registryAction(env, email, slug, form) {
  const reply = (key, msg) => new Response(null, {
    status: 302, headers: { Location: '/manage?' + key + '=' + encodeURIComponent(msg) },
  });
  if (!await isSiteOwner(env, email)) return reply('err', 'Site Owner access required.');
  const village = await registryVillage(env, slug);
  if (!village) return reply('err', 'Unknown village.');
  const action = form.get('action');
  const level = form.get('level');
  let change;
  if (action === 'resume' && village.status === 'suspended') change = { status: 'active' };
  if (action === 'suspend' && village.status === 'active') change = { status: 'suspended' };
  if (action === 'moderation' && village.status === 'active' && levels.has(level)) change = { level };
  if (!change) return reply('err', 'Check the current village status and moderation choice.');
  const detail = change.status || change.level;
  await applyRegistryChange(env, village, change, governanceEvent(env, email, GA.registryChanged, {
    targetType: 'village', targetId: village.id, villageSlug: slug, detail,
  }));
  return reply('ok', slug + ' updated to ' + (levels.get(detail) || detail) + '.');
}
