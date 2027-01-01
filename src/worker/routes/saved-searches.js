import { searchVillages, searchMatches, savedSearches, savedSearch, saveSearch, reviewSearch, deleteSearch } from '../lib/db.js';
import { directorySelection } from '../lib/directory-selection.js';
import { facilities } from '../lib/listing-features.js';
import { scheduleClock } from '../lib/profile.js';
import { escapeHtml as esc, formProblem, layout, redirect } from '../lib/html.js';
import { villageHref } from '../lib/village.js';

const back = '/manage?saved=1#searches';
const endpoint = '/api/manage/residents/search';
const checked = on => on ? ' checked' : '';

function selection(params) {
  const { query, kind, onlyOpen, selected } = directorySelection(params);
  const category = (params.get('category') || '').trim().slice(0, 100);
  const ids = [...new Set(params.getAll('village').map(Number))].sort((a,b) => a-b);
  return { query, kind, onlyOpen, category, facilities: selected.map(([key]) => key), ids };
}

function description(filters, villages) {
  const { query, kind, onlyOpen, category, ids } = filters;
  const locations = villages.filter(v => ids.includes(v.id)).map(v => v.name);
  return esc([query, kind === 'group' ? 'Groups' : kind ? 'Businesses' : '', category,
    ...facilities.filter(([key]) => filters.facilities.includes(key)).map(([,label]) => label),
    onlyOpen && 'Open now', locations.join(', ') || 'Villages unavailable'].filter(Boolean).join(' · '));
}

export function searchBuilder(env, params) {
  return searchForm(env, selection(params));
}

function cancelRefinement(id) {
  return `<a class="back-link" href="/manage?saved=1&amp;results=${id}">Cancel and return to original results</a>`;
}

async function searchForm(env, f, { id, problem, villageError } = {}) {
  const villages = await searchVillages(env);
  const missing = id && f.ids.some(key => !villages.some(v => v.id === key));
  return `<h1>${id ? 'Refine this search' : 'Save a directory search'}</h1>
    ${id ? '<p>Your original search and its match history will stay unchanged.</p>' : ''}
    <p>Only you can see your searches. Save up to 10 and check for new matches whenever you like.</p>
    ${missing && !villageError ? '<p>Some villages are unavailable. Only available villages are shown below.</p>' : ''}
    ${villageError ? formProblem(problem, 'search-villages') : problem ?
      `<div class="banner err" role="alert" tabindex="-1" autofocus>
        <p>${esc(problem)}</p><a href="${back}">Review your saved searches</a></div>` : ''}
    <form class="card" method="post" action="${endpoint}/${id ? 'preview/' + id : 'save'}">
      <fieldset id="search-villages" tabindex="-1"${villageError ? ' aria-describedby="village-error" aria-invalid="true"' : ''}>
        <legend>Choose 1 to 5 villages</legend>
        ${villageError ? `<p id="village-error">${esc(problem)}</p>` : ''}
        ${villages.map(v => `<label><input name="village" type="checkbox" value="${v.id}"${checked(f.ids.includes(v.id))}> ${esc(v.name)}${v.county ? ' · ' + esc(v.county) : ''}</label>`).join('')}
      </fieldset>
      <label>Name or keyword<input type="search" name="q" maxlength="100" value="${esc(f.query)}"></label>
      <label>Listing type<select name="kind"><option value="">All types</option>
        <option value="business"${f.kind === 'business' ? ' selected' : ''}>Businesses</option>
        <option value="group"${f.kind === 'group' ? ' selected' : ''}>Groups</option></select></label>
      ${f.category ? `<label><input type="checkbox" name="category" value="${esc(f.category)}" checked> Only in ${esc(f.category)}</label>` : ''}
      <fieldset><legend>Must have all selected facilities</legend>
        ${facilities.map(([key,label]) => `<label><input type="checkbox" name="facility" value="${key}"${checked(f.facilities.includes(key))}> ${esc(label)}</label>`).join('')}
      </fieldset>
      <label><input type="checkbox" name="open" value="1"${checked(f.onlyOpen)}> Businesses open now (ignored for groups)</label>
      <button class="btn btn-green">${id ? 'Preview matches' : 'Save and view matches'}</button>
    </form>${id ? cancelRefinement(id) : `<a href="${back}">Back to saved searches</a>`}`;
}

export async function searchList(env, searches) {
  const villages = searches.length ? await searchVillages(env) : [];
  return `<section class="card" id="searches" tabindex="-1" aria-labelledby="searches-heading">
    <p class="saved-feedback" id="search-removed" tabindex="-1" role="status">Search and match history deleted.</p>
    <h2 id="searches-heading">Saved searches (${searches.length})</h2>
    ${searches.length ? '' : '<p>No saved searches yet. Save a search to check for new matches later.</p>'}
    ${searches.map(row => {
      const label = description(JSON.parse(row.filters), villages);
      return `<div class="resident-row">
        <form method="post" action="${endpoint}/open/${row.id}">
          <button class="btn btn-green">${label}</button>
        </form>
        <details>
          <summary>Delete<span class="sr-only"> search for ${label}</span></summary>
          <p>Delete this search and its match history? Your favourites and saved events will stay.</p>
          <form method="post" action="${endpoint}/delete/${row.id}">
            <button name="confirm" value="delete">Delete search<span class="sr-only"> for ${label}</span></button>
          </form>
        </details>
      </div>`;
    }).join('')}
    ${searches.length < 10 ? '<a href="/manage?saved=1&amp;create=1">Save a directory search</a>' : '<p>Delete a search to save another.</p>'}
  </section>`;
}

function page(body) {
  return new Response(layout({ title: 'Saved search', body }), {
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

function findMatches(env, villages, filters) {
  return searchMatches(env, villages, {
    ...filters, query: filters.query.toLowerCase(), clock: filters.onlyOpen ? scheduleClock(Date.now()) : null,
  });
}

function matchList(rows, env, url) {
  return `<ul>${rows.map(row => `<li><a href="${esc(villageHref(row.village,url,env))}/listings/${row.id}">${esc(row.title)} · ${esc(row.village.name)}</a></li>`).join('')}</ul>`;
}

function preview(env, url, id, filters, villages, matches) {
  const hidden = (name, value) => `<input type="hidden" name="${name}" value="${esc(value)}">`;
  return page(`<h1>Preview matches (${matches.length})</h1>
    <p>${description(filters, villages)}</p>
    <p>Nothing has been saved yet. Your original search and its match history will stay unchanged.</p>
    ${matches.length ? matchList(matches, env, url) :
      '<p>No matches right now. Change filters to remove a requirement or try another village.</p>'}
    <form method="post" action="${endpoint}/edit/${id}">
      ${filters.ids.map(key => hidden('village', key)).join('')}
      ${hidden('q', filters.query)}${hidden('kind', filters.kind || '')}${hidden('category', filters.category)}
      ${filters.facilities.map(key => hidden('facility', key)).join('')}
      ${filters.onlyOpen ? hidden('open', '1') : ''}
      <button>Change filters</button>
      <button class="btn btn-green" formaction="${endpoint}/copy/${id}">Save as a new search</button>
    </form>${cancelRefinement(id)}`);
}

export async function searchAction(env, email, parts, fields, url) {
  const [action, id] = parts;
  const creating = action === 'save' && parts.length === 1;
  if (!creating && (parts.length !== 2 || !['open','delete','refine','edit','preview','copy'].includes(action) ||
      !/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(+id))) return redirect(back);
  if (action === 'delete') {
    if (fields.get('confirm') !== 'delete') return redirect(back);
    const result = await deleteSearch(env, email, +id);
    return redirect(result.meta.changes ? '/manage?saved=1#search-removed' : back);
  }
  const previous = creating ? null : await savedSearch(env, email, +id);
  if (!creating && !previous) return redirect(back);
  if ([...fields.values()].some(value => typeof value !== 'string')) return redirect(back);
  const filters = action === 'open' || action === 'refine' ? JSON.parse(previous.filters) : selection(fields);
  if (action === 'refine' || action === 'edit') return page(await searchForm(env, filters, { id }));
  const { ids } = filters;
  const villages = ids.length && ids.length <= 5 && ids.every(n => Number.isSafeInteger(n) && n > 0)
    ? await searchVillages(env, ids) : [];
  if (action !== 'open' && (!villages.length || villages.length !== ids.length)) {
    const message = !ids.length ? 'Choose at least one village.' :
      ids.length > 5 ? 'Choose up to five villages. Uncheck the extra villages.' :
      'A village is unavailable. Check your selection and choose from the villages below.';
    return page(await searchForm(env, filters, { id, problem: message, villageError: true }));
  }
  const matches = await findMatches(env, villages, filters);
  if (action === 'preview') return preview(env, url, id, filters, villages, matches);
  const seen = JSON.stringify(matches.map(row => row.id));
  if (creating || action === 'copy') {
    const criteria = JSON.stringify(filters);
    const result = await saveSearch(env, email, criteria, seen);
    if (!result) {
      // Only read the resident's existing searches after the guarded insert declines.
      const existing = await savedSearches(env, email);
      const message = existing.some(row => row.filters === criteria) ?
        'This search is already saved. Open it from Saved items or change the filters below.' :
        existing.length >= 10 ? 'You have 10 saved searches. Delete one before saving another.' :
        'The search could not be saved. Check your saved searches and try again.';
      return page(await searchForm(env, filters, { id, problem: message }));
    }
    return redirect('/manage?saved=1&results=' + result.id);
  }
  await reviewSearch(env, email, +id, seen);
  return redirect('/manage?saved=1&results=' + id);
}

export async function searchResults(env, email, id, url) {
  const row = await savedSearch(env, email, id);
  if (!row) return `<h1>Search unavailable</h1><a href="${back}">Back to saved searches</a>`;
  const filters = JSON.parse(row.filters);
  const { ids } = filters;
  const villages = await searchVillages(env, ids);
  const matches = await findMatches(env, villages, filters);
  const creating = row.previous_seen === null;
  const known = new Set(creating ? matches.map(row => row.id) : JSON.parse(row.previous_seen));
  const fresh = matches.filter(row => !known.has(row.id));
  const list = rows => matchList(rows, env, url);
  return `<h1>${description(filters, villages)}</h1>
    <form method="post" action="${endpoint}/refine/${id}"><button>Refine this search</button></form>
    ${creating ? '<p>Search saved. Open it again to see new matches.</p>' : `<h2>New since your last visit (${fresh.length})</h2>${list(fresh)}`}
    ${ids.length !== villages.length ? '<p>Some villages are unavailable.</p>' : ''}
    ${matches.length > fresh.length ? `<h2>${fresh.length ? 'Other matches' : 'Matches'}</h2>${list(matches.filter(row => known.has(row.id)))}` : ''}
    ${!matches.length ? '<p>No matches right now.</p>' : ''}
    <a href="${back}">Back to saved searches</a>`;
}
