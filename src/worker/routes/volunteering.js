import { volunteerGroups, volunteerRequests, publishVolunteerRequest, withdrawVolunteerRequest } from '../lib/db.js';
import { contactAddress, escapeHtml as esc, redirect } from '../lib/html.js';
import { formatUkDate, ukLocalToUtc } from '../lib/dates.js';
import { scheduleClock } from '../lib/profile.js';
import { isVillageOwner, isSiteOwner } from '../lib/roles.js';
import { isHttpUrl } from '../lib/validate.js';
import { villageTrail } from '../lib/navigation.js';
import { villageHref } from '../lib/village.js';
import { htmlPage, organiserSelect } from './village-shared.js';

function contactUrl(value) {
  if (!isHttpUrl(value)) return false;
  const url = new URL(value);
  return !url.username && !url.password;
}

function requestCard(row, env, village, url, canRemove) {
  const subject = encodeURIComponent(`Volunteer request in ${village.slug} - ${row.reference}`);
  const link = encodeURIComponent(`${villageHref(village, url, env)}/volunteer#group-${row.listing_id}\n\n`);
  const group = esc(row.title);
  return `<article class="card" id="group-${row.listing_id}" tabindex="-1">
    <h2><a href="/listings/${row.listing_id}">${group}</a></h2>
    <p><time datetime="${row.help_date}">${esc(formatUkDate(ukLocalToUtc(row.help_date + 'T12:00')))}</time> · ${esc(row.commitment)}</p>
    <p>${esc(row.task)}</p>
    ${contactUrl(row.contact_url) ? `<p><a href="${esc(row.contact_url)}">Contact ${group} at ${esc(new URL(row.contact_url).hostname)}</a></p>` : ''}
    <p><a href="mailto:${contactAddress(env)}?subject=${subject}&amp;body=${link}">Report this request by email<span class="sr-only"> for ${group}</span></a></p>
    ${canRemove ? `<form method="post" action="/volunteer">
      <input type="hidden" name="reference" value="${row.reference}">
      <button name="action" value="withdraw">Withdraw request<span class="sr-only"> for ${group}</span></button>
    </form>` : ''}
  </article>`;
}

export async function volunteerPage(request, env, village, email, url) {
  const today = scheduleClock(Date.now()).date;
  const last = new Date(Date.parse(today) + 90 * 86400000).toISOString().slice(0, 10);
  const moderator = Boolean(email && (await isVillageOwner(env, email, village.id) || await isSiteOwner(env, email)));
  let problem = '';
  let draft;
  if (request.method === 'POST') {
    if (!email) return new Response('Sign in to manage requests.', { status: 403 });
    draft = await request.formData().catch(() => null);
    if (!draft || [...draft.values()].some(value => typeof value !== 'string')) return new Response('Invalid form', { status: 400 });
    if (draft.get('action') === 'withdraw') {
      await withdrawVolunteerRequest(env, village.id, email, draft.get('reference') || '', moderator);
      return redirect('/volunteer');
    }
    const listing = Number(draft.get('listing_id'));
    const task = (draft.get('task') || '').trim();
    const commitment = (draft.get('commitment') || '').trim();
    const date = draft.get('date') || '';
    const contact = (draft.get('contact') || '').trim();
    if (draft.get('action') !== 'publish' || !Number.isSafeInteger(listing) || listing < 1) {
      return new Response('Invalid request', { status: 400 });
    }
    if (!task || task.length > 300) problem = 'Describe the task in 1 to 300 characters.';
    else if (!commitment || commitment.length > 100) problem = 'Give the time commitment in 1 to 100 characters.';
    else if (!ukLocalToUtc(date + 'T12:00') || date < today || date > last) problem = 'Choose today or a date within the next 90 days.';
    else if (!contactUrl(contact)) problem = 'Enter a public HTTP or HTTPS contact link without sign-in details.';
    else {
      const result = await publishVolunteerRequest(env, village.id, email, listing, { task, commitment, date, contact }, today);
      if (result.meta.changes) return redirect('/volunteer#group-' + listing);
      problem = 'This group is unavailable or already has a request.';
    }
  }

  const [groups, rows] = await Promise.all([
    email ? volunteerGroups(env, village.id, email) : [], volunteerRequests(env, village.id, today),
  ]);
  const available = groups.filter(g => !rows.some(row => row.listing_id === g.id));
  const selected = Number((draft || url.searchParams).get('listing_id'));
  const value = key => esc(draft?.get(key) || '');
  return htmlPage('Ways to help', `
    ${villageTrail(url, env, village, 'Ways to help')}
    <h1>Ways to help in ${esc(village.name)}</h1>
    <p>Contact the group directly to volunteer. Requests disappear after the date shown.</p>
    ${problem ? `<p role="alert" class="banner err">${esc(problem)}</p>` : ''}
    ${rows.length ? rows.map(row => requestCard(row, env, village, url, moderator || groups.some(g => g.id === row.listing_id))).join('') :
      '<p>No volunteering requests at the moment. <a href="/?kind=group#directory">Explore local groups</a></p>'}
    ${available.length ? `<section class="card"><h2>Ask for volunteers</h2>
      <p>One active request per group. Everything you enter is public. Use the group’s contact page and leave out private details.</p>
      <form method="post" action="/volunteer">
        ${organiserSelect(available, selected)}
        <label>What help do you need?<textarea name="task" required maxlength="300">${value('task')}</textarea></label>
        <label>Date within the next 90 days<input name="date" type="date" required min="${today}" max="${last}" value="${value('date')}"></label>
        <label>Time commitment, for example 10am to noon<input name="commitment" required maxlength="100" value="${value('commitment')}"></label>
        <label>Public contact link<input type="url" name="contact" required maxlength="500" value="${value('contact')}"></label>
        <button class="btn btn-green" name="action" value="publish">Publish request</button>
      </form></section>` : ''}
    <a href="/">Back to ${esc(village.name)}</a>`);
}
