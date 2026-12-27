import { categoryField, profileFields, parseProfile, publicProfile, listingSummary } from '../lib/profile.js';
import { sendMail } from '../lib/mail.js';
import { notifyReviewers, notifyClosedClaims } from '../lib/review-mail.js';
import { invitation } from '../lib/invitations.js';
import * as db from '../lib/db.js';
import { formatUkDateTime } from '../lib/dates.js';
import { escapeHtml as esc, formProblem, layout, redirect } from '../lib/html.js';
import { EMAIL_RE, isHttpUrl } from '../lib/validate.js';
import { isListingOwner, isVillageOwner, isSiteOwner } from '../lib/roles.js';
import { GOVERNANCE_ACTIONS as GA, recordGovernanceEvent } from '../lib/governance.js';
import { pageTrail } from '../lib/navigation.js';
import { villageHref } from '../lib/village.js';
import { listingCover, listingLogo } from './covers.js';

import { sha256Hex } from '../lib/auth.js';

const detailsVersion = l => sha256Hex(JSON.stringify([l.id, l.title, l.description, l.url, l.kind,
  l.profile_json, l.category_id, l.updated_at, l.confirmed_at]));

const panel = slug => '/manage?listings=' + encodeURIComponent(slug);
const endpoint = slug => '/api/manage/villages/' + encodeURIComponent(slug) + '/listings';

const fail = message => redirect('/manage?err=' + encodeURIComponent(message));
const governs = async (env, email, village) =>
  (await isVillageOwner(env, email, village.id)) || (await isSiteOwner(env, email));

function page(title, content, trail = [['/manage', 'Manage']]) {
  const body = `${pageTrail(trail, title)}<h1>${esc(title)}</h1>${content}`;
  const extraHead = `
    .listing-form :is(input:not([type="checkbox"]),textarea,select) { width:100%; font:inherit; padding:.6rem; border:1px solid #85917d; border-radius:6px }
    .listing-actions { display:flex; flex-wrap:wrap; align-items:baseline; gap:.75rem }
    .listing-row { padding:.9rem 0; border-top:1px solid #e3ddcf }
    .listing-row h3 { margin:0 }
    .card { overflow-wrap:anywhere }
  `;
  return new Response(layout({ title, body, extraHead }), {
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

async function claimPage(env, email, id) {
  const l = await db.claimableListing(env, id, email);
  if (!l) return fail('This listing is no longer available to claim.');
  return page('Claim a listing', `<section class="card">
    <h2>${esc(l.title)}</h2><p>${esc(l.name)}</p>
    ${l.requested ? '<p>Your request is awaiting review.</p>' : `
    <p>Signed in as <strong>${esc(email)}</strong>. Only claim a listing if you represent this organisation.</p>
    <p>${env.DISPLAY_MAGIC_LINKS ? 'All claims need approval in this test environment.' :
      'If your verified email matches the private contact, you’ll get access immediately.'}
      A village or site owner can see your email when reviewing a request. <a href="/privacy">Privacy notice</a></p>
    <form method="post" action="${endpoint(l.slug)}/${l.id}/request-claim">
      <button>Claim this listing</button>
    </form>`}
  </section>`);
}

function reviewRow(c, slug) {
  return `<div class="listing-row"><h3>${esc(c.title)}</h3>
    <p>Requested by ${esc(c.email)}</p>
    <form class="listing-actions" method="post" action="${endpoint(slug)}/${c.listing_id}/review-claim">
      <input type="hidden" name="claim_id" value="${c.id}">
      <button name="decision" value="approve">Approve claim</button>
      <button class="reject" name="decision" value="reject">Decline claim</button>
    </form></div>`;
}

function completeness(l, editing = false) {
  const profile = JSON.parse(l.profile_json || '{}');
  const items = [
    ['description', 'description', l.description?.trim()],
    ['public phone number', 'public-phone', profile.phone],
    ['website or social link', 'url', l.url || profile.facebook || profile.instagram || profile.links?.length],
  ];
  if (l.kind === 'business') items.push(['opening hours or availability', 'business-availability',
    ['flexible', 'call'].includes(profile.availability) || Object.keys(profile.hours || {}).length]);
  const missing = items.filter(([, , present]) => !present).map(([label]) => label);
  if (editing) return `<details class="listing-checklist">
    <summary>Listing checklist (${items.length - missing.length} of ${items.length} filled in)</summary>
    <p>Only add details you want to make public. Leave out anything that does not apply.</p>
    <ul>${items.map(([label, field, present]) => `<li>${present ? 'Added' : 'Optional'} · <a href="#${field}">${label}</a></li>`).join('')}</ul>
  </details>`;
  return missing.length ? `<p class="muted">Optional details to add · ${missing.join(' · ')}</p>` : '';
}

function pinOrder(pins, slug) {
  if (pins.length < 2) return '';
  return `<section class="card" id="pins"><h2>Order above the feed</h2>
    ${pins.map((l, i) => `<form class="listing-row listing-actions" action="${endpoint(slug)}/${l.id}/move-pin" method="post">
      <strong>${i+1}. ${esc(l.title)}</strong>
      ${i ? `<button name="move" value="up" aria-label="Move ${esc(l.title)} up">Move up</button>` : ''}
      ${i < pins.length - 1 ? `<button name="move" value="down" aria-label="Move ${esc(l.title)} down">Move down</button>` : ''}
    </form>`).join('')}</section>`;
}

async function activity(env, village) {
  const events = await db.villageActivity(env, village.slug);
  return page('Recent activity in ' + village.name, `
    <a href="${panel(village.slug)}">Back to listings</a>
    <section class="card"><h2>Latest 30 actions</h2>
    ${events.map(e => `<p>${esc(formatUkDateTime(e.created_at))} · ${esc(e.action.replaceAll('_', ' '))}
      ${/^\d+$/.test(e.listing_id) ? `<a href="${panel(village.slug)}&amp;edit=${e.listing_id}">Listing #${e.listing_id}</a>` : ''}</p>`).join('') || 'No activity recorded yet.'}</section>`);
}

async function overview(env, village, params) {
  const [all, claims, categories] = await Promise.all([
    db.villageListings(env, village.id), db.listingClaims(env, village.id), db.listingCategories(env, village.id),
  ]);
  const pins = all.filter(l => l.pinned && !l.archived_at && l.status === 'published')
    .sort((a, b) => a.pin_order - b.pin_order || a.id - b.id);
  const query = (params.get('q') || '').trim().slice(0, 100);
  const select = (key, label, options) => `<label>${label}<select name="${key}"><option value="">All</option>
    ${options.map(([value, text]) => `<option value="${esc(String(value))}"${params.get(key) === String(value) ? ' selected' : ''}>${esc(text)}</option>`).join('')}</select></label>`;
  const matches = (key, value) => !params.get(key) || params.get(key) === String(value);
  const rows = all.filter(l => l.title.toLowerCase().includes(query.toLowerCase()) &&
    matches('kind', l.kind) && matches('category', l.category_id ?? 'other') &&
    matches('status', l.archived_at ? 'archived' : l.status) &&
    matches('ownership', l.owner_user_id ? 'claimed' : 'unclaimed'));
  const pending = rows.filter(l => l.status === 'pending' && !l.archived_at)
    .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id - b.id);
  const published = rows.filter(l => l.status === 'published' && !l.archived_at);
  const hidden = rows.filter(l => l.archived_at || l.status === 'rejected');
  const row = l => `<div class="listing-row">
    <h3><a href="${panel(village.slug)}&amp;edit=${l.id}">${esc(l.title)} · #${l.id}</a></h3>
    <span class="muted">${l.kind === 'group' ? 'Group' : 'Business'} · ${l.archived_at ? 'Archived' : esc(l.status)} · ${l.owner_user_id ? 'Claimed' : 'Unclaimed'}</span>
    ${l.status === 'published' && !l.archived_at ? `
      <form method="post" action="${endpoint(village.slug)}/${l.id}/${l.pinned ? 'unpin' : 'pin'}">
        <button>${l.pinned ? 'Unpin from village page' : 'Pin above village feed'}<span class="sr-only"> · ${esc(l.title)}</span></button>
      </form>` : ''}
    ${l.archived_at ? '' : completeness(l)}
    ${invitation(env, l, true)}
  </div>`;
  return page('Listings in ' + village.name, `
    <p><a href="${panel(village.slug)}&amp;edit=new">Add a business or group</a></p>
    ${pinOrder(pins, village.slug)}
    <form class="card listing-form" action="/manage" method="get">
      <input type="hidden" name="listings" value="${esc(village.slug)}">
      <label>Search by name<input type="search" name="q" maxlength="100" value="${esc(query)}"></label>
      <div class="slots">
        ${select('kind','Type',[['business','Business'],['group','Club or group']])}
        ${select('category','Category',[...categories.map(c => [c.id,c.name]),['other','Other']])}
      </div>
      <div class="slots">
        ${select('ownership','Ownership',[['claimed','Claimed'],['unclaimed','Unclaimed']])}
        ${select('status','Status',['published','pending','rejected','archived'].map(s => [s,s]))}
      </div>
      <button>Filter listings</button> <a href="${panel(village.slug)}">Reset</a>
      <p>${rows.length} of ${all.length} listings</p>
    </form>
    ${pending.length ? `<section class="card"><h2>Pending listings</h2><p>Oldest first. Approve to publish or reject to keep the listing hidden.</p>
      ${pending.map(l => `<article class="listing-row">
        <h3><a href="${panel(village.slug)}&amp;edit=${l.id}">${esc(l.title)} · #${l.id}</a></h3>
        ${l.description ? `<p>${esc(l.description)}</p>` : ''}
        ${isHttpUrl(l.url) ? `<p><a href="${esc(l.url)}" rel="noopener noreferrer">${esc(l.url)}</a></p>` : ''}
        ${publicProfile(l)}
        <p>Submitted ${esc(l.created_at)} UTC</p>
        <div class="listing-actions">
          <form method="post" action="${endpoint(village.slug)}/${l.id}/approve"><button>Approve listing</button></form>
          <form method="post" action="${endpoint(village.slug)}/${l.id}/reject"><button class="reject">Reject listing</button></form>
        </div>
      </article>`).join('')}</section>` : ''}
    ${claims.length ? `<section class="card"><h2>Ownership requests</h2>
      <p>Confirm that each person represents the organisation before granting access.</p>
      ${claims.map(c => reviewRow(c, village.slug)).join('')}</section>` : ''}
    <section class="card"><h2>Published listings</h2>
    ${published.map(row).join('') || '<p>No published listings match this view.</p>'}</section>
    ${hidden.length ? `<details class="card"><summary>Rejected and archived (${hidden.length})</summary>
      <p>These listings are hidden from visitors. Editing one will not update a published listing with the same name.</p>
      ${hidden.map(row).join('')}</details>` : ''}`);
}

function editor(village, l, categories, moderator, form, matches = [], navigation = {}) {
  const base = endpoint(village.slug);
  const back = moderator ? `<p><a href="${panel(village.slug)}">All village listings</a></p>` : '';
  const title = l.id ? 'Manage ' + l.title : 'Add a business or group';
  const action = l.id ? base + '/' + l.id + '/edit' : base + '/create';
  const review = !moderator && (village.moderation_level !== 'auto' || l.status !== 'published');
  const archive = l.id ? `<section class="card"><h2>${l.archived_at ? 'Restore listing' : 'Archive listing'}</h2>
    <p>${l.archived_at ? 'Restoring returns this listing to its previous review status.' :
      'Hide the listing and close outstanding claims. You can restore it later.'}</p>
    <form method="post" action="${base}/${l.id}/${l.archived_at ? 'restore' : 'archive'}">
      <button class="${l.archived_at ? '' : 'reject'}">${l.archived_at ? 'Restore' : 'Archive'} listing</button>
    </form></section>` : '';
  const alternatives = matches.map(other => `<p><a href="${panel(village.slug)}&amp;edit=${other.id}">Edit published listing #${other.id} · ${esc(other.title)}</a></p>`).join('');
  if (l.archived_at) return page(title, back + `<p>Listing #${l.id} is archived and hidden from visitors.</p>` + alternatives + archive, navigation.trail);
  return page(title, `${back}${navigation.links || ''}${l.preview ? `<article class="card public-listing">
    <strong>Public preview · No changes saved</strong>${listingSummary(l, village, true)}</article>` : ''}
    ${l.error ? formProblem(l.error, l.field || 'profile-details') : ''}<section class="card"><h2>${esc(village.name)}</h2>
    ${l.id ? `<p class="muted">Listing #${l.id} · ${esc(l.status)} · ${l.owner_user_id ? 'Claimed' : 'Unclaimed'}</p>` : ''}
    ${l.id && l.status !== 'published' ? `<p class="banner err">Hidden from visitors. Changes here only affect listing #${l.id}.
      ${moderator ? `<a href="${panel(village.slug)}">Check published listings</a> before editing.` : ''}</p>` : ''}
    ${alternatives}
    ${l.id && !l.error ? completeness(l, true) : ''}
    ${!l.id && matches.length ? '<p>Check the existing listing before adding another with the same name.</p>' : ''}
    ${!l.id ? '<p>Publish an unclaimed listing on behalf of a local organisation.</p>' : ''}
    <form class="listing-form" method="post" action="${action}">
      <label for="title">Name</label><input id="title" name="title" required maxlength="200" value="${esc(l.title || '')}">
      <label for="kind">Type</label><select id="kind" name="kind">
        <option value="business">Business</option>
        <option value="group"${l.kind === 'group' ? ' selected' : ''}>Club or group</option>
      </select>
      ${categoryField(categories, l.category_id)}
      <label for="description">Description</label><textarea id="description" name="description" rows="4" maxlength="2000">${esc(l.description || '')}</textarea>
      <label for="url">Website or social link</label><input type="url" id="url" name="url" maxlength="500" placeholder="https://example.org" value="${esc(l.url || '')}">
      ${moderator && !l.owner_user_id ? `<label for="contact">Private claim email (optional)</label>
        <input type="email" id="contact" name="contact_email" autocomplete="off" maxlength="254" value="${esc(l.contact_email || '')}">
        <p class="muted">Use a trusted organisation address. A verified match grants ownership. Leave blank to review every request.</p>` : ''}
      <div id="profile-details" tabindex="-1">${profileFields(form ? null : l.profile_json, form)}</div>
      ${review ? '<p>Saving sends the listing for review. It will be hidden until approved.</p>' : ''}
      ${!l.id && matches.length ? '<label><input type="checkbox" name="distinct" value="yes" required> This is a different organisation</label>' : ''}
      <button>${!l.id ? 'Publish listing' : review ? 'Send for review' : 'Save changes'}</button>
      <button name="preview" value="yes">Preview public details</button>
    </form></section>${archive}`, navigation.trail);
}

export async function listingPage(env, email, params, url) {
  if (params.has('claim')) {
    const id = Number(params.get('claim'));
    return Number.isSafeInteger(id) && id > 0 ? claimPage(env, email, id) : fail('Invalid claim.');
  }
  const village = await db.listingVillage(env, params.get('listings'));
  if (!village) return fail('Village not found.');
  // Reuse this lookup for the View village link in this request.
  env.listingVillage = village;
  const moderator = await governs(env, email, village);
  if (params.has('share')) {
    const id = Number(params.get('share'));
    const source = Number.isSafeInteger(id) && await db.publicListing(env, village.id, id);
    if (!source || !await isListingOwner(env, email, id)) return fail('Listing unavailable.');
    const listing = await db.managedListing(env, village.id, id);
    const destinations = await db.organisationDestinations(env, listing, email);
    return page('Manage other villages', `<h2>${esc(source.title)} · ${esc(village.name)}</h2>
      <p>Copy this public profile to another village you serve. Each village manages its own approval, posts, events and owners. Only you become the new listing’s first owner.</p>
      <p>Changes stay local until you choose to replace another profile. This replaces its name, type, description, website, location, hours and public contacts.</p>
      ${destinations.map(v => `<section class="card"><h3>${esc(v.name)}</h3>
        ${v.id && !v.owned ? '<p>Already linked. Contact the local owner.</p>' :
          v.archived_at ? '<p>Restore this listing before updating it.</p>' :
          `<form method="post" action="${endpoint(village.slug)}/${id}/share">
          <input type="hidden" name="destination" value="${esc(v.slug)}">
          <p>${v.moderation_level === 'auto' ? 'Publishes immediately.' : 'Hidden until approved by this village.'}</p>
          ${v.id ? `<input type="hidden" name="refresh" value="${v.id}">
            <label><input type="checkbox" name="confirm" value="yes" required> Replace the ${esc(v.status)} profile in ${esc(v.name)}</label>` : ''}
          <button>${v.id ? 'Update' : 'Add'} in ${esc(v.name)}</button></form>`}
      </section>`).join('') || '<p>No other villages are available yet.</p>'}`);
  }
  const edit = params.get('edit');
  if (!edit && moderator) return params.has('history') ? activity(env, village) : overview(env, village, params);
  if (edit !== 'new' && !/^[1-9][0-9]{0,15}$/.test(edit)) return fail('Invalid listing.');
  const l = edit === 'new' ? (moderator ? {} : null) : await db.managedListing(env, village.id, Number(edit));
  const ownsPage = Boolean(l?.id && await isListingOwner(env, email, l.id));
  if (!l || (!moderator && !ownsPage)) return fail('Listing unavailable.');
  const home = villageHref(village, url || { hostname: '' }, env);
  const trail = [['/manage', 'Manage']];
  if (ownsPage) trail.push(['/manage?section=business#owned-pages', 'My businesses and groups']);
  trail.push([home + '/', village.name]);
  const published = l.status === 'published' && !l.archived_at;
  const canEditCover = published && ownsPage && env.COVERS && env.decodeCover &&
    (env.DEPLOYMENT_ENV === 'production' || env.uatPreview);
  const manage = home + panel(village.slug) + '&edit=' + l.id;
  const publicLink = published ? `<a href="${esc(home)}/listings/${l.id}">View public page</a>` : '';
  if (params.get('tab') === 'cover') {
    if (!canEditCover || !url || env.previewSlug !== village.slug) {
      return fail('Cover editing unavailable.');
    }
    const cover = await listingCover(env, village, l.id, email, { ownsPage, editing: true });
    if (!cover) return fail('Cover editing unavailable.');
    return page('Cover photo', `<nav class="manage-nav" aria-label="Page management">
      <a href="${esc(manage)}">Back to page details</a>${publicLink}</nav>
      <section class="card"><h2>${esc(l.title)} · ${esc(village.name)}</h2>${listingLogo(l, village.slug, true)}${cover}</section>`,
      [...trail, [manage, l.title]]);
  }
  const links = `<nav class="manage-nav" aria-label="Page management">
    <a href="${esc(home)}/#directory">${esc(village.name)} directory</a>
    ${publicLink}
    ${canEditCover ? `<a class="page-action" href="${esc(manage)}&amp;tab=cover">Cover photo and logo</a>` : ''}
    ${ownsPage && published ? `<a href="${esc(home)}/post?manage=1&amp;listing_id=${l.id}">My posts</a>
      ${l.kind === 'group' ? `<a class="page-action" href="${esc(home)}/events/manage?listing_id=${l.id}#add-event">Add a meeting</a>` : ''}
      <a href="${esc(home)}/events/manage?listing_id=${l.id}">Manage events</a>` : ''}
  </nav>
  ${ownsPage && published ? `<details id="confirm-details" class="card"><summary>Confirm published details</summary>
    <p>Check the public page first. This badge tells visitors an owner checked the saved details. It does not verify identity. It expires after 180 days or when details change.</p>
    ${l.confirmed_at ? `<p>Last confirmed ${esc(formatUkDateTime(l.confirmed_at))}</p>` : ''}
    <form method="post" action="${endpoint(village.slug)}/${l.id}/confirm-details">
      <button name="version" value="${await detailsVersion(l)}">I confirm the published details are correct</button>
    </form></details>` : ''}`;
  const matches = moderator && l.id && (l.archived_at || l.status !== 'published')
    ? await db.publishedNamesakes(env, village.id, l.title) : [];
  return editor(village, l, await db.listingCategories(env, village.id), moderator, null, matches, { trail, links });
}

async function fields(env, village, form, actor) {
  const read = key => String(form.get(key) || '').trim();
  const data = { actor, title: read('title'), description: read('description'), url: read('url'),
    kind: read('kind'), categoryId: read('category_id') ? Number(read('category_id')) : null,
    contact: read('contact_email').toLowerCase() };
  if (!data.title || data.title.length > 200) return { ...data, field: 'title', error: 'Enter a name of up to 200 characters.' };
  if (data.description.length > 2000) return { ...data, field: 'description', error: 'Shorten the description to 2,000 characters or fewer.' };
  if (!['business', 'group'].includes(data.kind)) return { ...data, field: 'kind', error: 'Choose a business or group.' };
  if (data.contact && (data.contact.length > 254 || !EMAIL_RE.test(data.contact))) return { ...data, field: 'contact', error: 'Check the private claim email address.' };
  if (data.categoryId !== null && !(await db.listingCategories(env, village.id)).some(c => c.id === data.categoryId)) return { ...data, field: 'category', error: 'Choose a category from this village.' };
  if (data.url && (data.url.length > 500 || !isHttpUrl(data.url))) {
    return { ...data, field: 'url', error: 'Changes were not saved. Enter a complete website address starting with https:// or http://.' };
  }
  const profile = parseProfile(form);
  return { ...data, profile: profile.json, error: profile.error };
}

export async function listingAction(env, email, form, slug, id, action) {
  const village = await db.listingVillage(env, slug);
  if (!village) return fail('Village not found.');
  const moderator = await governs(env, email, village);
  const section = ['request-claim', 'share'].includes(action) || !moderator ? 'business' : 'village';
  const ok = message => redirect('/manage?ok=' + encodeURIComponent(message) + '&section=' + section);
  const audit = (event, target, detail = '') => recordGovernanceEvent(env, email, event,
    { targetType: 'listing', targetId: target, villageSlug: slug, detail });
  const retry = async (data, listing = {}, matches = []) => editor(village, {
    ...listing, ...data, category_id: data.categoryId, contact_email: data.contact,
  }, await db.listingCategories(env, village.id), moderator, form, matches);
  const invalid = () => fail('Check the name, type, category, description, email and website. Use an http or https website.');
  if (action === 'create') {
    if (!moderator) return fail('Only a village or site owner can publish on behalf of others.');
    const data = await fields(env, village, form, email);
    if (!data) return invalid();
    if (data.error) return retry(data);
    if (form.get('preview') === 'yes') return retry({ ...data, preview: true, profile_json: data.profile });
    const matches = await db.publishedNamesakes(env, village.id, data.title);
    if (matches.length && form.get('distinct') !== 'yes') return retry(data, {}, matches);
    const created = await db.createUnownedListing(env, village.id, data);
    await audit(GA.listingCreated, created);
    return ok('Listing published. The organisation can now claim it.');
  }

  if (!Number.isSafeInteger(id) || id < 1) return fail('Invalid listing.');
  const l = await db.managedListing(env, village.id, id);
  if (!l) return fail('Listing unavailable.');
  if (action === 'confirm-details') {
    if (form.get('version') !== await detailsVersion(l) || !await isListingOwner(env, email, id)) {
      return fail('Open your listing and check the current details first.');
    }
    const result = await db.confirmDetails(env, village.id, l, email);
    if (!result.meta.changes) return fail('Unable to confirm this listing.');
    await audit(GA.listingConfirmed, id);
    return ok('Published details confirmed.');
  }
  if (action === 'move-pin') {
    const move = form.get('move');
    if (!moderator || !['up', 'down'].includes(move)) return fail('Cannot move this pin.');
    const result = await db.movePin(env, village.id, id, move === 'up' ? -1 : 1);
    if (result.meta?.changes !== 2) return fail('Check the current pin order and try again.');
    await audit(GA.pinMoved, id, move);
    return redirect(panel(slug) + '#pins');
  }
  if (action === 'pin' || action === 'unpin') {
    if (!moderator) return fail('Only village or site owners can pin listings.');
    const pinned = action === 'pin';
    const result = await db.setListingPin(env, village.id, id, pinned);
    if (!result.meta?.changes) return fail('Only published listings can be pinned.');
    await audit(pinned ? GA.listingPinned : GA.listingUnpinned, id);
    return redirect(panel(slug));
  }
  if (action === 'share') {
    const destination = await db.listingVillage(env, String(form.get('destination') || ''));
    if (!destination || destination.id === village.id || l.archived_at || l.status !== 'published' ||
        !await isListingOwner(env, email, id)) return fail('Listing unavailable.');
    const refresh = Number(form.get('refresh'));
    if (form.has('refresh') && (!Number.isSafeInteger(refresh) || refresh < 1 || form.get('confirm') !== 'yes')) {
      return fail('Confirm the profile replacement.');
    }
    const result = await db.shareOrganisation(env, l, destination, email, refresh);
    if (!result.meta.changes) return fail('No changes made. Check for an existing listing or ask the destination village owner.');
    await recordGovernanceEvent(env, email, refresh ? GA.listingEdited : GA.listingCreated, {
      targetType: 'listing', targetId: refresh || result.meta.last_row_id,
      villageSlug: destination.slug, detail: 'Shared from listing #' + id,
    });
    if (destination.moderation_level !== 'auto') await notifyReviewers(env, destination, 'listing');
    return ok(destination.moderation_level === 'auto' ? 'Profile published.' : 'Profile sent for village approval.');
  }
  if (action === 'request-claim' || action === 'review-claim') {
    if (l.archived_at || l.owner_user_id || l.status !== 'published') return fail('Listing unavailable to claim.');
    const stale = () => fail('This request is no longer available.');
    if (action === 'request-claim') {
      if (env.DISPLAY_MAGIC_LINKS || l.contact_email !== email) {
        const queued = await db.queueListingClaim(env, l, email);
        if (queued.meta.changes) await notifyReviewers(env, village, 'claim');
        return queued.meta.changes ? ok('Claim sent for review.') : fail('Already requested or no longer available.');
      }
      const assignment = await db.assignFirstOwner(env, l, { email });
      if (!assignment) return stale();
      await audit(GA.listingClaimed, id);
      await notifyClosedClaims(env, id, assignment);
      return ok('You now own this listing.');
    }
    if (!moderator) return fail('Only a village or site owner can review claims.');
    const claimId = Number(form.get('claim_id'));
    const decision = form.get('decision');
    if (!Number.isSafeInteger(claimId) || claimId < 1 || !['approve', 'reject'].includes(decision)) return stale();
    const claimant = await db.claimRecipient(env, id, claimId);
    if (!claimant) return stale();
    let closureConfirmed = true;
    if (decision === 'reject') {
      if (!(await db.declineListingClaim(env, l, claimId)).meta.changes) return stale();
      await audit(GA.claimDeclined, id, 'Request ' + claimId);
    } else {
      const assignment = await db.assignFirstOwner(env, l, { claimId });
      if (!assignment) return stale();
      await audit(GA.claimApproved, id, 'Request ' + claimId);
      closureConfirmed = await notifyClosedClaims(env, id, assignment);
    }
    const outcome = decision === 'approve' ? 'approved' : 'declined';
    const message = decision === 'approve'
      ? 'Claim approved. Other requests for this listing have been closed.' : 'Claim declined.';
    // Only the successful mutation sends. Delivery failure must never undo a decision.
    if (env.DEPLOYMENT_ENV === 'production' && env.DISPLAY_MAGIC_LINKS === undefined) {
      try {
        await sendMail(env, {
          to: claimant.email,
          subject: 'Village Hub listing claim ' + outcome,
          text: `Your claim for listing #${id} was ${outcome}.\n\nView the listing at https://${slug}.villagehub.uk/listings/${id}\n\nQuestions? Email contact@villagehub.uk.`,
        });
      } catch {
        console.error('mail_delivery_failed');
        return ok(message + ' The notification could not be confirmed.');
      }
    }
    return ok(closureConfirmed ? message : message + ' Some notifications could not be confirmed.');
  }

  if (!moderator && !await isListingOwner(env, email, id)) return fail('Listing unavailable.');
  if (action === 'archive' || action === 'restore') {
    const [result] = await db.setListingArchive(env, l, action === 'archive', email, moderator);
    if (!result.meta.changes) return fail('The listing has already changed.');
    await audit(action === 'archive' ? GA.listingArchived : GA.listingRestored, id);
    return ok(action === 'archive' ? 'Listing archived.' : 'Listing restored.');
  }
  if (action !== 'edit' || l.archived_at) return fail('Listing unavailable.');
  const data = await fields(env, village, form, email);
  if (!data || (data.contact && (!moderator || l.owner_user_id))) return invalid();
  if (data.error) return retry(data, l);
  if (form.get('preview') === 'yes') return retry({ ...data, preview: true, profile_json: data.profile }, l);
  if (!(await db.updateListing(env, l, data, moderator)).meta.changes) return fail('The listing has changed.');
  await audit(GA.listingEdited, id);
  const visible = l.status === 'published' && (moderator || village.moderation_level === 'auto');
  if (!visible && !moderator) await notifyReviewers(env, village, 'listing');
  return ok(visible ? 'Listing updated.' : moderator
    ? 'Changes saved. The listing is still ' + l.status + '.'
    : 'Listing sent for review.');
}
