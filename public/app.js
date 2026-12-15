/* Village Hub — progressive-enhancement helpers (PREPROD_PLAN PR-2 CSP hardening).
 *
 * Deliberately tiny: the app's only client JS is the delete confirmation dialog, moved here from an
 * inline onsubmit= attribute so Content-Security-Policy can stay strict for scripts (default-src 'self').
 * Server-rendered forms opt in with a data-confirm="message" attribute; everything works without JS —
 * this just adds the confirm() step. Loaded defer from layout()'s shell (src/worker/lib/html.js). */
document.addEventListener('submit', (event) => {
  const form = event.target;
  if (!form || typeof form.getAttribute !== 'function') return;
  const message = form.getAttribute('data-confirm');
  if (message && !window.confirm(message)) event.preventDefault();
});