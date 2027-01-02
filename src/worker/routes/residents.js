import {
  digestChoice, changeResidence, changeSave, isSaved, joinedVillages, residentUpdates,
  savedItems, savedSearches, savedPlanChanges, acknowledgePlan, favouriteUpdates, muteFavourite,
} from '../lib/db.js';
import { escapeHtml as esc, layout, redirect } from '../lib/html.js';
import { createSaveUndo, verifySaveUndo } from '../lib/auth.js';
import { discoveryWindow, formatUkDateTime, utcToUkNaive } from '../lib/dates.js';
import { villageDomain, villageHref } from '../lib/village.js';
import { digestAvailable } from '../lib/digest.js';
import { isVillageSlug } from '../lib/validate.js';
import { searchAction, searchBuilder, searchList, searchResults } from './saved-searches.js';

const manage = '/manage?residents=1#residents';
const savedPath = '/manage?saved=1';
export function residentShortcuts() {
  return `<a href="/manage?weekend=1">My weekend</a> <a href="${savedPath}">Saved items</a> <a href="${manage}">Manage my villages</a>`;
}

const form = (path, label, from = 'page', context = '') =>
  `<form method="post" action="/api/manage/residents/${path}">
    <button class="btn btn-green" name="from" value="${from}">${esc(label)}${context ? `<span class="sr-only"> ${esc(context)}</span>` : ''}</button>
  </form>`;

export async function residentAction(env, email, parts, fields, url, session) {
  const [action, target, key] = parts;
  if (action === 'search') return searchAction(env, email, parts.slice(1), fields, url);
  const dashboard = fields.get('from') === 'dashboard';
  const fail = () => redirect('/manage?err=This+selection+is+unavailable.');
  if (parts.length === 1 && action === 'undo') {
    const receipt = await verifySaveUndo(env, session, fields.get('receipt'));
    if (!receipt) return redirect(savedPath + '#undo-expired');
    const { type, id, previous } = receipt;
    const restored = await changeSave(env, email, type, id, true, previous);
    return redirect(savedPath + (restored.meta.changes ? '#saved-' + type + '-' + id : '#undo-unavailable'));
  }
  if (parts.length === 2 && ['mute', 'unmute'].includes(action) && /^[1-9]\d*$/.test(target) && Number.isSafeInteger(+target)) {
    const result = await muteFavourite(env, email, +target, action === 'mute');
    return result.meta.changes ? redirect(savedPath + '#saved-listing-' + target) : fail();
  }
  if (parts.length === 2 && action === 'acknowledge' && /^[1-9]\d*$/.test(target) && Number.isSafeInteger(+target)) {
    const plan = fields.get('plan');
    if (typeof plan !== 'string') return fail();
    await acknowledgePlan(env, email, +target, plan);
    return redirect('/#saved-plans');
  }
  if (parts.length === 1 && action === 'hide-tip') {
    const response = redirect(manage);
    response.headers.append('Set-Cookie', 'vh_hide_tip=1; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax' +
      (url.protocol === 'https:' ? '; Secure' : ''));
    return response;
  }
  if (parts.length === 2 && ['subscribe','unsubscribe'].includes(action) && isVillageSlug(target)) {
    const on = action === 'subscribe';
    if (on && !digestAvailable(env)) return fail();
    const result = await digestChoice(env, email, target, on);
    if (on && !result.meta.changes) return redirect('/manage?residents=1&err=Check+your+membership+or+try+again+when+a+weekly+email+place+is+available.#residents');
    return redirect(manage);
  }
  if (parts.length === 2 && ['join', 'leave', 'home'].includes(action) && isVillageSlug(target)) {
    if (action === 'leave' && fields.get('confirm') !== target) return redirect(manage);
    const result = await changeResidence(env, email, target, action);
    if (action === 'home' && !result.meta.changes) return fail();
    const review = fields.get('review');
    if (action === 'join' && /^[1-9]\d{0,14}$/.test(review)) return redirect('/listings/' + review + '#reviews');
    return redirect(dashboard ? manage : '/#residency');
  }
  if (parts.length !== 3 || !['save', 'remove'].includes(action) ||
      !['listing', 'event'].includes(target) || !/^[1-9]\d*$/.test(key) || !Number.isSafeInteger(+key)) return fail();
  const result = await changeSave(env, email, target, +key, action === 'save');
  if (fields.get('from') === 'saved') {
    if (action === 'save') return redirect(savedPath);
    const section = target === 'listing' ? 'favourites' : 'saved-events';
    if (!result) return redirect(savedPath + '#' + section);
    // Keep the receipt out of URLs, logs and cookies. Only the removal response offers Undo.
    const receipt = await createSaveUndo(env, session, target, +key, result.previous);
    const body = await savedPage(env, email, new URL(savedPath, url), { type: target, receipt });
    return new Response(layout({ title: 'Saved items', body }), {
      headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }
  return redirect(dashboard ? manage : '/' + target + 's/' + key + '#bookmark');
}

export function joinControl(village, email, { joined, total }, villageUrl) {
  return `<div class="residency" id="residency">
    <span>${total} resident${total === 1 ? '' : 's'} joined</span>
    ${email && !joined ? '<span>Join to see updates on your home page. Only the count is public. Joining gives no management access.</span>' : ''}
    <div class="residency-actions">
      ${!email ? '<a href="/manage?task=join">Sign in to join</a>' :
      joined ? '<strong>Joined</strong>' :
        form('join/' + encodeURIComponent(village.slug), 'Join village')}
      <details class="village-share">
        <summary>Share this village</summary>
        <div class="share-actions">
          <a data-share="village" href="/">Village link</a>
          <a href="https://wa.me/?text=${encodeURIComponent(villageUrl)}" rel="noopener noreferrer">Share on WhatsApp</a>
        </div>
      </details>
    </div>
  </div>`;
}

export async function saveControl(env, email, type, id, knownSaved) {
  if (!email) return `<a id="bookmark" href="/manage?task=${type}-${id}">Sign in to save${type === 'event' ? ' this event' : ''}</a>`;
  const saved = knownSaved ?? await isSaved(env, email, type, id);
  const label = type === 'event' ? (saved ? 'Remove saved event' : 'Save event') :
    (saved ? 'Remove from favourites' : 'Add to favourites');
  return `<div id="bookmark">${form((saved ? 'remove' : 'save') + '/' + type + '/' + id, label)}
    ${saved ? `<strong role="status">Saved privately</strong> <a class="back-link" href="${savedPath}#saved-${type}-${id}">View saved items</a>` :
      type === 'event' ? '<p>Only you can see your saved events. Saving here does not add this to your calendar.</p>' :
        '<p>Only you can see your favourites.</p>'}</div>`;
}

function savedRows(items, url, env, from) {
  return items.map(s => `<div class="resident-row">
    <a id="saved-${s.type}-${s.id}" href="${esc(villageHref(s, url, env))}/${s.type}s/${s.id}">${esc(s.title)} · ${esc(s.name)}${from === 'saved' && s.type === 'listing' ?
      `<span class="update-choice">Updates ${s.muted ? 'muted' : 'on'}</span>` : ''}</a>
    ${s.starts_at ? esc(formatUkDateTime(s.starts_at)) : ''}
    ${from === 'saved' && s.type === 'listing' ? form((s.muted ? 'unmute/' : 'mute/') + s.id,
      s.muted ? 'Unmute updates' : 'Mute updates', from, 'from ' + s.title + ' in ' + s.name) : ''}
    ${form('remove/' + s.type + '/' + s.id, 'Remove', from, s.title + ' in ' + s.name + ' from saved items')}</div>`).join('');
}

async function updatesPanel(env, email, url) {
  const [from, until] = discoveryWindow('upcoming');
  const day = utc => utcToUkNaive(utc).slice(0, 10);
  const date = value => value.split('-').reverse().join('/');
  const updates = await favouriteUpdates(env, email, from, until, day(from), day(until));
  return `<details><summary>Updates from favourites (${updates.length})</summary>
    <p>See posts from the past 30 days and closures and events for the next 30 days. Each category shows up to five items.
    Muting hides updates here and keeps your favourite.</p>
    ${updates.length ? '<ul>' + updates.map(row => {
      const closure = row.category === 'listings';
      const label = closure ? (row.kind === 'group' ? 'No meeting' : 'Closed') : row.label;
      const when = closure ? date(row.stamp) + (row.label === row.stamp ? '' : ' to ' + date(row.label)) : formatUkDateTime(row.stamp);
      return `<li><strong>${esc(row.source)} · ${esc(row.name)}</strong> · ${esc(when)}
        <a href="${esc(villageHref(row, url, env))}/${row.category}/${row.target}">${esc(label)}</a></li>`;
    }).join('') + '</ul>' : '<p>No recent or upcoming updates.</p>'}</details>`;
}

function undoForm(undo, type) {
  if (undo?.type !== type) return '';
  return `<form class="undo-save" method="post" action="/api/manage/residents/undo">
    <p id="removed" tabindex="-1" autofocus>${type === 'listing' ? 'Removed from favourites.' : 'Removed from saved events.'}
      You can undo this here for five minutes.</p>
    <input type="hidden" name="receipt" value="${esc(undo.receipt)}">
    <button aria-describedby="removed">Undo removal</button>
  </form>`;
}

export async function savedPage(env, email, url, undo) {
  if (url.searchParams.get('create') === '1') return searchBuilder(env, url.searchParams);
  const resultId = url.searchParams.get('results');
  if (/^[1-9]\d*$/.test(resultId) && Number.isSafeInteger(+resultId)) return searchResults(env, email, +resultId, url);
  const [saved, searches] = await Promise.all([savedItems(env, email), savedSearches(env, email)]);
  const events = saved.filter(s => s.type === 'event');
  const listings = saved.filter(s => s.type === 'listing');
  const finder = `https://${esc(villageDomain(env))}/#villages`;
  return `<h1>Saved items</h1><p>Only you can see your favourites, saved events and searches.</p>
    <p class="saved-feedback" id="undo-expired" tabindex="-1">Undo has expired or belongs to another session. You can save the item again from its page.</p>
    <p class="saved-feedback" id="undo-unavailable" tabindex="-1">This item is already saved or no longer available.</p>
    ${saved.length ? '<p>Removing a favourite or event leaves it on the village page.</p>' : ''}
    <nav class="manage-nav" aria-label="Saved items">
      <a href="#favourites">Favourites (${listings.length})</a>
      <a href="#saved-events">Events (${events.length})</a>
      <a href="#searches">Searches (${searches.length})</a>
    </nav>
    <section class="card">
      ${undoForm(undo, 'listing')}
      <h2 id="favourites" tabindex="-1">Favourite businesses and groups (${listings.length})</h2>
      ${listings.length ? await updatesPanel(env, email, url) : ''}
      ${savedRows(listings, url, env, 'saved') || `<p>No favourites yet. <a href="${finder}">Find a village</a> and choose “Add to favourites” on a business or group page.</p>`}</section>
    <section class="card">
      ${undoForm(undo, 'event')}
      <h2 id="saved-events" tabindex="-1">Saved events (${events.length})</h2>
      ${savedRows(events, url, env, 'saved') || `<p>No saved events yet. <a href="${finder}">Find a village</a>, open an event and choose “Save event”.</p>`}</section>
    ${await searchList(env, searches)}
    <nav class="manage-nav"><a href="/manage?weekend=1">My weekend</a><a href="${manage}">Manage my villages</a></nav>`;
}

export function digestAction(v, villages) {
  if (v.digest) return form('unsubscribe/' + encodeURIComponent(v.slug), 'Stop weekly emails', 'dashboard');
  if (villages.some(row => row.digest)) return '<p>Stop your current weekly email before choosing another village.</p>';
  return form('subscribe/' + encodeURIComponent(v.slug), 'Subscribe to weekly email', 'dashboard');
}

export async function residentPanel(env, email, url, hideTip) {
  const [villages, saved] = await Promise.all([joinedVillages(env, email), savedItems(env, email)]);
  const directory = 'https://' + villageDomain(env);
  const first = villages.find(v => v.status === 'active');
  return `<div class="card" id="residents">
      <h2>Joined villages</h2>
      ${first && !hideTip && !saved.length ? `<aside aria-label="Village tip">
        <p>Looking for a group? Choose Add to favourites on its page to save it here privately.</p>
        <a class="quick-add" href="${esc(villageHref(first, url, env))}/?kind=group#directory">Explore groups in ${esc(first.name)}</a>
        ${form('hide-tip', 'Hide tip on this browser')}
      </aside>` : ''}
      ${villages.length && digestAvailable(env) ? `<p>Optional weekly email for one joined village. Get recent news and upcoming events on Mondays. Stop here at any time. Limited to ten places.
        ${env.DEPLOYMENT_ENV === 'production' ? '' : 'Test mode. No emails are sent.'}</p>` : ''}
      <p><a href="${esc(directory)}/#villages">Find a village</a> and choose Join village on its page. Only the count is public.</p>
      ${villages.map(v => `<div class="resident-row">
        ${v.status === 'active' ? `<a href="${esc(villageHref(v, url, env))}">${esc(v.name)}</a>
          ${v.is_home ? '<strong>Home village</strong>' : form('home/' + encodeURIComponent(v.slug), 'Make home', 'dashboard')}` :
          `<span>${esc(v.name)} · Unavailable</span>`}
        ${v.status === 'active' && digestAvailable(env) ? `<a href="/manage?digest=${encodeURIComponent(v.slug)}">Preview weekly email<span class="sr-only"> for ${esc(v.name)}</span></a>` : ''}
        ${v.digest ? digestAction(v, villages) : ''}
        <details class="leave-village">
          <summary>Leave village<span class="sr-only">: ${esc(v.name)}</span></summary>
          <p>You will no longer see updates from ${esc(v.name)} on your home page.
            ${v.is_home ? 'Your home village choice will be cleared.' : ''}
            ${v.digest ? 'Weekly emails will stop. Rejoining will not restart them.' : ''}
            You keep your saved items and any management roles.</p>
          <form method="post" action="/api/manage/residents/leave/${encodeURIComponent(v.slug)}">
            <input type="hidden" name="from" value="dashboard">
            <button class="btn btn-green" name="confirm" value="${esc(v.slug)}">Leave ${esc(v.name)}</button>
          </form>
        </details></div>`).join('')}
      <h2>Favourites and saved events</h2><a href="/manage?saved=1">Saved items</a>
      ${savedRows(saved, url, env, 'dashboard') ||
        '<p>Save a business, group or event from its page to find it here.</p>'}
    </div>`;
}

function planNotice(row, href) {
  const previous = JSON.parse(row.seen_plan);
  const current = JSON.parse(row.current_plan);
  const details = ([start, end, venue]) => esc([formatUkDateTime(start),
    end && 'until ' + formatUkDateTime(end), venue || 'Venue to be confirmed'].filter(Boolean).join(' · '));
  const changed = previous.slice(0,3).some((value, i) => value !== current[i]);
  const status = current[3] ? 'Cancelled' : previous[3] || previous[4] !== current[4] ? 'Back on' : 'Updated';
  return `<li><strong>${status}</strong> · <a href="${href}/events/${row.id}">${esc(row.title)} · ${esc(row.name)}</a>
    <div>${details(current)}</div>
    ${changed ? `<div>Previously: ${details(previous)}</div>` : ''}
    <form method="post" action="/api/manage/residents/acknowledge/${row.id}">
      <input type="hidden" name="plan" value="${esc(row.current_plan)}">
      <button class="btn btn-green" aria-label="Dismiss update for ${esc(row.title)}">Dismiss update</button>
    </form></li>`;
}

export async function residentHome(env, email, url) {
  if (!email) return '';
  const villages = (await joinedVillages(env, email)).filter(v => v.status === 'active');
  if (!villages.length) return '';
  const [posts, events, changes] = await Promise.all([
    residentUpdates(env, email, false), residentUpdates(env, email, true), savedPlanChanges(env, email),
  ]);
  const base = v => esc(villageHref(v, url, env));
  const items = (rows, path) => rows.map(r => `<li>
    <small>${esc(r.name)} · ${esc(formatUkDateTime(r.starts_at || r.created_at))}</small>
    <a href="${base(r)}/${path}/${r.id}">${esc(r.title)}</a></li>`).join('');
  return `<section class="resident-home"><div class="wrap">
    <h1>My villages</h1>
    <nav aria-label="Joined villages">${villages.map(v => `<a class="btn btn-green" href="${base(v)}">${esc(v.name)}${v.is_home ? ' · Home' : ''}</a>`).join('')}
      ${residentShortcuts()} <a href="#villages">All villages ↓</a></nav>
    <div id="saved-plans" tabindex="-1">
      ${changes.length ? `<section><h2>Changes to saved events</h2>
        <p>Dismissing an update keeps the event in your saved items.</p>
        <ul>${changes.map(row => planNotice(row, base(row))).join('')}</ul></section>` : ''}
    </div>
    <div class="resident-updates">
      <section><h2>Latest updates</h2><ul>${items(posts, 'posts') || '<li>No updates yet.</li>'}</ul></section>
      <section><h2>Coming up</h2><ul>${items(events, 'events') || '<li>No upcoming events.</li>'}</ul></section>
    </div></div></section>`;
}
