import { contributionStats, beginGithubLink, claimGithubLink, saveGithubStats, unlinkGithub } from '../lib/db.js';
import { sha256Hex, bytesToB64Url } from '../lib/auth.js';
import { escapeHtml as esc } from '../lib/html.js';
import { formatUkDateTime } from '../lib/dates.js';
import { villageDomain, villageHref } from '../lib/village.js';

const page = '/manage?contributions=1';
const callback = '/manage?github_callback=1';
const messages = {
  saved: 'GitHub contributions updated.',
  unlinked: 'GitHub unlinked. Its counts have been removed.',
  busy: 'Please wait a minute before trying again.',
  failed: 'GitHub could not be verified or refreshed. Your previous counts have not changed. Please try again later.',
  conflict: 'This GitHub account cannot be linked. Check which account you authorised.',
};
function back(status) {
  return new Response(null, { status: 303, headers: { Location: page + '&result=' + status, 'Cache-Control': 'no-store' } });
}

function enabled(env) {
  return !!(env.GITHUB_OAUTH_CLIENT_ID && env.GITHUB_OAUTH_CLIENT_SECRET && !env.DISPLAY_MAGIC_LINKS);
}
const origin = env => 'https://' + villageDomain(env);

function githubPanel(env, url, c) {
  const here = url.origin === origin(env);
  const linked = c.login ? `<p>Linked to <strong>${esc(c.login)}</strong>. Last updated ${esc(formatUkDateTime(c.synced_at))}.</p>
    <ul><li>${c.merged} merged pull requests</li><li>${c.issues} issues opened</li>
    <li>${c.reviewed} other people's pull requests reviewed</li></ul>
    <form method="post" action="${page}"><button name="action" value="unlink">Unlink GitHub</button></form>` : '';
  if (!enabled(env)) return linked + '<p>GitHub linking is currently unavailable. This does not affect your village contributions.</p>';
  if (!here) return linked + `<p><a href="${esc(origin(env))}${page}">Manage the GitHub link on Village Hub</a></p>`;
  return linked + `<p>Optional. Authorise GitHub to count public activity in Village-hub/villagehub. We save your GitHub ID, username and counts, never your access token. Each refresh replaces the last count.</p>
    <p>We count merged pull requests, issues opened and other people’s pull requests you reviewed once each. Individual commits and repeat reviews do not count.</p>
    <form method="post" action="${page}"><button name="action" value="link">${c.login ? 'Refresh from GitHub' : 'Link GitHub'}</button></form>`;
}

function localMilestones(counts, env) {
  const goals = [
    [counts.written, 'Local reviewer', 'Share a first-hand review of a place you know.'],
    [counts.published_businesses, 'Business finder', 'Suggest a local business missing from the directory.'],
    [counts.published_groups, 'Group finder', 'Suggest a club or community group that others could join.'],
  ];
  const earned = goals.filter(([count]) => count > 0).length;
  return `<section class="card">
    <h2>Local milestones</h2>
    <p><strong>${earned} of ${goals.length} earned</strong> · Only you can see these milestones.</p>
    <progress aria-label="Local milestones earned" value="${earned}" max="${goals.length}"></progress>
    <ul>${goals.map(([count, name, hint]) => `<li><strong>${name}</strong> - ${count ? 'Earned' : hint}</li>`).join('')}</ul>
    <p>Each milestone counts once while at least one matching review or suggestion is public. Pending suggestions and edits do not earn extra credit.</p>
    ${earned === goals.length ? '<p>Thank you for helping neighbours find places and groups.</p>' : `<a class="back-link" href="https://${esc(villageDomain(env))}/#villages">Explore the directory</a>`}
  </section>`;
}

export async function contributionPanel(env, email, url) {
  function cursorFor(key) {
    const n = Number(url.searchParams.get(key));
    return Number.isSafeInteger(n) && n > 0 ? n : null;
  }
  const cursor = cursorFor('before');
  const publishedBefore = cursorFor('publishedBefore');
  const { counts: c, pending, published } = await contributionStats(env, email,
    cursor ?? Number.MAX_SAFE_INTEGER, publishedBefore ?? Number.MAX_SAFE_INTEGER);
  const categories = [
    ['Reviews written', c.written], ['Review updates', c.edits],
    ['Businesses suggested', c.businesses], ['Clubs and community groups suggested', c.groups],
  ];
  if (c.login) categories.push(['GitHub contributions', c.merged + c.issues + c.reviewed]);
  const total = categories.reduce((sum, [, count]) => sum + count, 0);
  const result = url.searchParams.get('result');
  return `<h2>My contributions</h2>
    <p>Only you can see this breakdown.</p>
    ${Object.hasOwn(messages, result) ? `<p role="status">${messages[result]}</p>` : ''}
    ${published.length || publishedBefore ? `<section class="card" id="published-suggestions" tabindex="-1">
      <h2>Your published suggestions</h2>
      ${published.length ? `<p>You helped add these pages to the village directory. Only you can see this list.</p>
        <ul>${published.slice(0,10).map(p => `<li><a class="back-link" href="${esc(villageHref(p, url, env))}/listings/${p.id}">${esc(p.title)} · ${esc(p.name)}</a></li>`).join('')}</ul>` :
        '<p>No older published suggestions.</p>'}
      ${published.length > 10 ? `<a class="back-link" href="${page}&amp;publishedBefore=${published[9].id}#published-suggestions">Older published suggestions</a>` : ''}
      ${publishedBefore ? `<a class="back-link" href="${page}#published-suggestions">Latest published suggestions</a>` : ''}
    </section>` : ''}
    <section class="card"><h2>${total} ${total === 1 ? 'contribution' : 'contributions'} in total</h2>
      <dl class="contribution-counts">${categories.map(([label, count]) =>
        `<div><dt>${label}</dt><dd>${count}</dd></div>`).join('')}
        ${c.login ? '' : `<div><dt>GitHub contributions</dt><dd><a href="#github-counts">${enabled(env) ? 'Not linked' : 'Unavailable'}</a></dd></div>`}
      </dl>
      ${c.login ? '' : '<p>This total excludes GitHub activity. A contributor badge does not link your account.</p>'}
      <p>Pending and published suggestions count once, even if someone else manages the page. Rejected, removed or hidden items and suspended villages do not count.</p>
      <p>We count published reviews and changes you make to them. Suggestion and edit tracking began in v0.15.</p>
    </section>
    ${localMilestones(c, env)}
    <section class="card"><h2>Awaiting approval (${c.pending})</h2>
      ${pending.length ? `<ul>${pending.slice(0,10).map(p => `<li>${esc(p.title)} · ${esc(p.name)} - Pending</li>`).join('')}</ul>` : '<p>No pending suggestions here.</p>'}
      ${pending.length > 10 ? `<a href="${page}&amp;before=${pending[9].id}">Older suggestions</a>` : ''}
      ${cursor ? `<a href="${page}">Latest suggestions</a>` : ''}
    </section>
    <section class="card" id="github-counts" tabindex="-1"><h2>GitHub</h2>${githubPanel(env, url, c)}</section>`;
}

async function githubJson(url, options) {
  const response = await fetch(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw Error('GitHub unavailable');
  return response.json();
}

async function sync(env, email, url, session) {
  const state = url.searchParams.get('state');
  const code = url.searchParams.get('code');
  if (!state || !code) return back('failed');
  const claim = crypto.randomUUID();
  const pending = await claimGithubLink(env, email, await sha256Hex(session + ':' + state), claim);
  if (!pending) return back('failed');
  const token = await githubJson('https://github.com/login/oauth/access_token', {
    method: 'POST', headers: { Accept: 'application/json' },
    body: new URLSearchParams({ client_id: env.GITHUB_OAUTH_CLIENT_ID, client_secret: env.GITHUB_OAUTH_CLIENT_SECRET,
      redirect_uri: origin(env) + callback, code, code_verifier: pending.verifier }),
  });
  if (!token.access_token || token.scope) return back('failed');
  const api = path => githubJson('https://api.github.com' + path, { headers: {
    Authorization: 'Bearer ' + token.access_token, Accept: 'application/vnd.github+json', 'User-Agent': 'VillageHub',
  } });
  const user = await api('/user');
  if (!Number.isSafeInteger(user.id) || !/^[a-z0-9-]+$/i.test(user.login)) return back('failed');
  if (pending.github_id && pending.github_id !== user.id) return back('conflict');
  async function count(query) {
    const params = new URLSearchParams({ q: 'repo:Village-hub/villagehub ' + query, per_page: '1' });
    const data = await api('/search/issues?' + params);
    if (data.incomplete_results !== false || !Number.isSafeInteger(data.total_count) || data.total_count < 0) {
      throw Error('Incomplete search');
    }
    return data.total_count;
  }
  const [merged, issues, reviewed] = await Promise.all([
    count('is:pr is:merged author:' + user.login), count('is:issue author:' + user.login),
    count('is:pr reviewed-by:' + user.login + ' -author:' + user.login),
  ]);
  const result = await saveGithubStats(env, email, claim, user, merged, issues, reviewed);
  return back(result.meta.changes ? 'saved' : 'conflict');
}

export async function contributions(request, env, email, url, session, htmlPage) {
  try {
    if (request.method === 'GET' && enabled(env) && url.origin === origin(env)) {
      return await sync(env, email, url, session);
    }
    if (request.method !== 'POST') return back('failed');
    const action = (await request.formData()).get('action');
    if (action === 'unlink') {
      await unlinkGithub(env, email);
      return back('unlinked');
    }
    if (!enabled(env) || url.origin !== origin(env) || action !== 'link') return back('failed');
    const state = crypto.randomUUID();
    const verifier = bytesToB64Url(crypto.getRandomValues(new Uint8Array(32)));
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
    const attempt = await beginGithubLink(env, email, await sha256Hex(session + ':' + state), verifier);
    if (!attempt.meta.changes) return back('busy');
    const params = new URLSearchParams({ client_id: env.GITHUB_OAUTH_CLIENT_ID, redirect_uri: origin(env) + callback,
      state, code_challenge_method: 'S256', code_challenge: bytesToB64Url(new Uint8Array(digest)), scope: '' });
    return htmlPage('Connect GitHub', `<h1>Connect GitHub</h1><p>Continue with the account you want to link. This request expires in ten minutes.</p>
      <p><a class="page-action" rel="noopener noreferrer" href="https://github.com/login/oauth/authorize?${esc(params.toString())}">Continue to GitHub</a></p>
      <a href="${page}">Back to my contributions</a>`);
  } catch {
    return back('failed');
  }
}
