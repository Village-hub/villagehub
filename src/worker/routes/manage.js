/**
 * /manage — gated management section (Phase 3 skeleton).
 * Listing CRUD, feed posting and the moderation queue arrive in Phase 5;
 * village pages link here from Phase 4.
 */
import { verifySession, parseCookies, SESSION_COOKIE, MAGIC_LINK_TTL_MINUTES } from '../lib/auth.js';
import { layout, escapeHtml } from '../lib/html.js';

export async function handleManage(request, env) {
  const url = new URL(request.url);
  const cookies = parseCookies(request.headers.get('cookie') || '');
  let email = null;
  try {
    email = await verifySession(env, cookies[SESSION_COOKIE]);
  } catch (err) {
    console.error('[manage] session verification failed:', err.message);
  }
  return email ? renderDashboard(email) : renderLogin(url);
}

function htmlPage(title, body) {
  return new Response(layout({ title, body }), { headers: { 'Content-Type': 'application/html; charset=utf-8' } });
}

function renderLogin(url) {
  const sent = url.searchParams.has('sent');
  const error = url.searchParams.get('error');
  const body = `
    <h1>Sign in</h1>
    ${sent ? `<div class="banner ok">Check your inbox — we've emailed you a sign-in link. It works once and expires after ${MAGIC_LINK_TTL_MINUTES} minutes.</div>` : ''}
    ${error ? `<div class="banner err">${escapeHtml(error)}</div>` : ''}
    <div class="card">
      <form method="post" action="/api/auth/request-link">
        <label for="email">Your email</label>
        <input id="email" name="email" type="email" required autocomplete="email" placeholder="you@example.org">
        <button type="submit">Email me a sign-in link</button>
      </form>
      <p class="muted">No passwords, nothing to remember — magic links only. Your email is used solely for sign-in.</p>
    </div>`;
  return htmlPage('Sign in', body);
}

function renderDashboard(email) {
  const body = `
    <h1>Manage</h1>
    <p class="muted">Signed in as <strong>${escapeHtml(email)}</strong></p>
    <form method="post" action="/api/auth/logout"><button type="submit">Sign out</button></form>
    <div class="card">
      <h2 style="margin-top:0">Your villages</h2>
      <p class="muted">Nothing here yet — village memberships, listing management and the events calendar arrive in Phases 4–5.</p>
    </div>`;
  return htmlPage('Manage', body);
}