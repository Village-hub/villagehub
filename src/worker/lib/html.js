/** Minimal server-rendered HTML helpers - no framework (project.md principle 4). */

export function redirect(location) {
  return new Response(null, { status: 302, headers: { Location: location } });
}

export function escapeHtml(value) {
  return String(value).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]),
  );
}

export function formProblem(message, field) {
  return `<div class="banner err form-problem" role="alert" tabindex="-1" autofocus>
    <strong>Check your details</strong><p>${escapeHtml(message)}</p>
    <a href="#${escapeHtml(field)}">Go to the field to fix it</a></div>`;
}

/** Shared page shell for app pages (village pages, manage, auth). Self-contained styling; the apex landing renders its own warm-theme document in routes/directory.js + public/styles.css. */
export function layout({ title, body, extraHead = '', feedHref = '', headMeta = '' }) {
  return `<!doctype html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="theme-color" content="#2d4a22">
${headMeta}
<title>${escapeHtml(title)} · Village Hub</title>
<link rel="icon" href="/img/favicon.png" type="image/png">
<link rel="apple-touch-icon" href="/img/apple-touch-icon.png">
${feedHref ? `<link rel="alternate" type="application/rss+xml" title="${escapeHtml(title)} feed" href="${escapeHtml(feedHref)}">` : ''}
<style>
  :root { --green: #2d4a22; --cream: #faf6ee; --honey: #e8b04b; --ink: #26301f; }
  * { box-sizing: border-box; }
  body { font-size:1.125rem; margin: 0; font-family: system-ui, -apple-system, "Segoe UI", sans-serif; background: var(--cream); color: var(--ink); line-height: 1.5; }
  header.site { background: var(--green); color: var(--cream); padding: .75rem 1.25rem; display: flex; justify-content: space-between; align-items: center; gap: 1rem; flex-wrap: wrap; }
  header.site a { color: var(--honey); text-decoration: none; font-weight: 700; }
  header.site nav, .page-trail ol, .page-trail li { display:flex; align-items:center; flex-wrap:wrap; }
  header.site nav { gap:0 1.25rem; }
  header.site nav > a:first-child::before { content:""; width:44px; height:44px; flex:none; margin-right:.625rem; border-radius:10px; background:url(/img/logo-mark.png) center/cover; }
  header.site nav a, .page-trail a { min-width:44px; display:inline-flex; align-items:center; min-height:44px; }
  header.site nav a:hover { text-decoration:underline; }
  .page-trail ol { list-style:none; padding:0; margin:0 0 1rem; line-height:1.35; }
  .page-trail li { max-width:100%; font-weight:650; }
  .page-trail a { min-width:0; text-underline-offset:.2em; }
  .page-trail span { margin:0 .65rem; color:#767365; font-size:1.35rem; }
  .page-trail [aria-current] { padding-block:.5rem; }
  a.page-action { display:inline-flex; align-items:center; min-height:44px; background:var(--green); color:white; font-weight:700; padding:.5rem 1rem; border-radius:8px; text-decoration:none; }
  a.page-action:hover { text-decoration:underline; }
  .owner-pages { list-style:none; padding:0; }
  .owner-pages > li { border-top:1px solid #e3ddcf; padding-block:1rem; }
  .owner-pages h3 { margin:0; }
  .owner-pages .manage-nav { margin-top:.5rem; border-top:0; }
  #owned-pages { scroll-margin-top:1rem; }
  main { max-width: 44rem; margin: 0 auto; padding: 2rem 1.25rem 4rem; }
  h1, h2, h3 { text-wrap: balance; }
  h1 { font-family: Georgia, "Times New Roman", serif; color: var(--green); margin-top: 0; }
  .card { background: #fff; border: 1px solid #e3ddcf; border-radius: 12px; padding: 1.25rem 1.5rem; margin: 1rem 0; box-shadow: 0 1px 3px rgba(38,48,31,.06); }
  .banner { border-radius: 10px; padding: .75rem 1rem; margin: 1rem 0; }
  .banner.ok { background: #eef6e8; border: 1px solid #cfe0c2; }
  .banner.err { background: #fbeeee; border: 1px solid #eecfcf; }
  label { display: block; font-weight: 600; margin: .75rem 0 .25rem; }
  #display-name { width: 100%; padding: .65rem; font: inherit; border: 1px solid #887e68; border-radius: 8px; }
  .contribution-counts div { display:flex; align-items:center; gap:1rem; padding-block:.75rem; border-bottom:1px solid #e3ddcf; }
  .contribution-counts dd { margin-left:auto; font-size:1.25rem; font-weight:bold; font-variant-numeric:tabular-nums; }
  .contribution-counts dd a { font-size:1rem; overflow-wrap:anywhere; }
  input[type=email] { width: 100%; padding: .6rem .75rem; border: 1px solid #c9c2b0; border-radius: 8px; font-size: 1rem; background: #fff; }
  button { background: var(--green); color: #fff; border: 0; border-radius: 8px; padding: .6rem 1.25rem; font-size: 1rem; cursor: pointer; margin-top: .75rem; }
  button:hover { background: #3d6130; }
  a { color: var(--green); }
  .muted { color: #535b4b; font-size: 1rem; }
.skip-link { position: absolute; left: -9999px; top: 0; z-index: 100; background: var(--green); color: #fff; padding: .6rem 1.25rem; border-radius: 0 0 8px 0; font-weight: 700; text-decoration: none; }
.skip-link:focus { left: 0; }
/* PR-4 a11y: visible keyboard focus everywhere (WCAG 2.4.7). Dual-tone ring - dark green outline + light honey halo - guarantees >=3:1 contrast on both light and dark surfaces. */
:focus-visible { outline: 3px solid #ffd76b; box-shadow: 0 0 0 6px #1f3d2b; }
header.site a:focus-visible, .skip-link:focus-visible { outline-color: #ffd76b; }
.sr-only { position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0; }
.profile, .schedule { margin: 1rem 0; }
.listing-contacts h3 { margin:1rem 0 .35rem; font-size:1.1rem; }
.listing-contacts div { display:flex; flex-wrap:wrap; gap:.25rem 1rem; align-items:center; }
.listing-contacts a { display:inline-block; padding:.65rem 0; overflow-wrap:anywhere; font-weight:600; }
.business-hours select, .group-meetings select { display:block; width:100%; padding:.65rem; font:inherit; background:white; border:1px solid #85917d; border-radius:6px; }
.feature-grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%,15rem),1fr)); gap:.5rem; }
.feature-grid label { display:flex; align-items:center; gap:.65rem; margin:0; padding:.6rem; min-height:46px; cursor:pointer; border:1px solid #c9c2b0; border-radius:8px; }
.feature-grid input[type=checkbox] { flex:none; width:1.25rem; height:1.25rem; margin:0; accent-color:var(--green); }
.feature-grid label:has(:checked) { background:#eef6e8; border-color:var(--green); }
.feature-grid label:focus-within { outline:2px solid var(--green); outline-offset:2px; }
.feature-editor legend { padding-bottom:.5rem; }
.listing-features { margin:1rem 0; padding:1rem; background:#f3f6ee; border-radius:8px; }
.listing-features h3 { margin:0 0 .6rem; font-size:1.1rem; }
.listing-features ul { margin:0; padding:0; list-style:none; }
.listing-features span { color:var(--green); font-weight:bold; margin-right:.35rem; }
form:has([name=kind] option[value=group]:checked) .features-business,
form:has([name=kind] option[value=business]:checked) .features-group,
form:has([name=kind] option[value=group]:checked) .business-hours,
form:has([name=kind] option[value=business]:checked) .group-meetings,
form:has([name=kind] option[value=group]:checked):has([name=group_schedule] option[value=events]:checked) .weekly-times,
form:has([name=kind] option[value=business]:checked):has([name=availability] option:not([value=regular]):checked) .weekly-times,
form:has([name=kind] option[value=group]:checked):has([name=group_schedule] option[value=regular]:checked) .schedule-warning,
form:has([name=kind] option[value=business]:checked):has([name=availability] option[value=regular]:checked) .schedule-warning { display:none; }
.profile, .profile fieldset, .slots > * { min-width: 0; }
.profile legend, .profile summary { font-weight: 650; color: var(--green); }
.profile fieldset { margin-top: .85rem; border-top: 1px solid #e3ddcf; }
.slots { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0,1fr); gap: .65rem; }
.slots label { font-size: .9rem; margin-top: .3rem; }
.slots :is(input,select), .organiser, .registry select { display:block; width:100%; min-width:0; font:inherit; padding:.6rem; background:white; border:1px solid #85917d; border-radius:6px; }
summary { cursor:pointer; }
.resident-row { display:flex; flex-wrap:wrap; gap:.5rem 1rem; align-items:center; padding-block:.75rem; border-top:1px solid #e3ddcf; overflow-wrap:anywhere; }
.resident-row a { margin-right:auto; font-weight:650; }
.resident-row a, #searches > a, #favourites ~ details li a {
  display:inline-flex; align-items:center; min-height:44px; min-width:44px; max-width:100%;
}
.resident-row a:target { outline:3px solid currentColor; outline-offset:3px; }
.saved-feedback:not(:target), .resident-row a:not(:target) .update-choice { display:none; }
.saved-feedback:target, .update-choice { padding:.5rem; background:#e5f1e6; color:#1f3d2b; font-weight:600; }
.undo-save { background:#edf3ea; padding:1rem; border-radius:.5rem; }
.undo-save p { margin:0; }
.resident-row a:target:has(.update-choice) { flex-wrap:wrap; gap:.5rem; }
.contributor-badge { display:inline-block; padding:.2rem .6rem; border-radius:.5rem; background:#e5f1e6; color:#1f3d2b; font:600 1rem/1.5 system-ui; }
.resident-row button { min-height:44px; margin:0; }
#searches .resident-row form, .leave-village form { margin:0; max-width:100%; }
#searches .resident-row summary, .leave-village summary { min-height:44px; padding-block:.65rem; font-weight:650; }
.weekend-filters select { display:block; width:100%; padding:.5rem; font:inherit; border:1px solid #887e68; border-radius:6px; background:white; }
.weekend-day { overflow-wrap:anywhere; }
.weekend-day article { padding-block:.75rem; border-top:1px solid #e3ddcf; }
.weekend-day :is(h2,h3,p) { margin:0 0 .5rem; }
.weekend-day a { display:inline-flex; align-items:center; min-height:44px; max-width:100%; }
.weekend-day strong { display:block; margin-bottom:.5rem; }
main:has(.settings-layout) { max-width:62rem; }
.settings-row { border-top:1px solid #e3ddcf; padding-block:.35rem; }
.settings-row > summary { padding:.65rem 0; font-weight:700; color:var(--green); }
.settings-header { display:flex; align-items:center; justify-content:space-between; gap:.75rem; flex-wrap:wrap; margin-bottom:1.5rem; }
.settings-header :is(h1,button) { margin:0; }
.settings-layout { display:grid; grid-template-columns:15rem minmax(0,1fr); gap:2rem; align-items:start; }
.settings-layout > nav { display:grid; gap:.35rem; }
.settings-layout > nav a { display:flex; align-items:center; min-height:44px; padding:.65rem .9rem; border-radius:8px; font-weight:600; text-decoration:none; background:#eeeadd; }
.settings-layout > nav a:hover { text-decoration:underline; }
.settings-layout > nav a[aria-current] { background:var(--green); color:white; box-shadow:inset 4px 0 var(--honey); }
.manage-sections .card > h2:first-child { margin-top:0; }
.manage-sections { min-width:0; overflow-wrap:anywhere; }
.manage-sections > :first-child, #my-account > :first-child { margin-top:0; }
@media(max-width:52rem) {
  .settings-layout { grid-template-columns:minmax(0,1fr); gap:1rem; }
  .settings-layout > nav { grid-template-columns:repeat(auto-fit,minmax(min(100%,9rem),1fr)); }
  .settings-layout > nav a { justify-content:center; text-align:center; padding:.5rem; }
}
.manage-sections > details { background:white; border:1px solid #e3ddcf; border-radius:12px; margin-bottom:.6rem; }
.manage-sections > details > summary { padding:1rem; color:var(--green); font-weight:700; overflow-wrap:anywhere; }
.manage-sections > details[open] > summary { background:#edf3ea; border-radius:12px 12px 0 0; }
.manage-sections > details > .card { margin:0; border:0; box-shadow:none; }
.manage-sections summary:focus-visible { outline:3px solid var(--green); }
@media(max-width:560px) {
  .manage-sections :is(input,select,textarea,button), .listing-form :is(input,select,textarea,button) { max-width:100%; min-width:0; font-size:1rem; }
  .manage-sections button, .listing-form button, .listing-row button { min-height:44px; white-space:normal; }
  .manage-sections .card { padding:1rem; overflow-wrap:anywhere; }
  .manage-sections fieldset { min-width:0; }
}
.suggestion > :is(input,select), input[type=datetime-local] {
  width:100%; padding:.6rem; border:1px solid #85917d; border-radius:6px; background:white; font:inherit;
}
.manage-nav { display:flex; flex-wrap:wrap; align-items:center; gap:.5rem 1rem; border-block:1px solid #e3ddcf; padding:.75rem 0; }
.manage-nav button { margin:0; }
.manage-nav a, .quick-add { display:inline-flex; align-items:center; min-height:44px; font-weight:600; text-underline-offset:.2em; }
.quick-add { padding:.25rem .8rem; border-radius:8px; background:#fbe6bf; }
#my-account, #residents { scroll-margin-top:1rem; }
.month-nav { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:.75rem; margin:1rem 0; }
#agenda { scroll-margin-top:6rem; }
.calendar-event { display:block; margin-top:.25rem; padding:.35rem; background:#eef6e8; color:#2d4a22; border-radius:4px; overflow-wrap:anywhere; }
.event-summary { overflow-wrap:anywhere; }
.event-summary h3, .event-summary p { margin:.25rem 0; }
.event-summary a, .month-nav a { display:flex; align-items:center; min-height:44px; }
.month-nav a { justify-content:center; gap:.3rem; }
@media(max-width: 760px) {
  .calendar-grid { display:none; }
  .month-nav strong { order:-1; width:100%; text-align:center; }
  .month-nav a { text-align:center; flex:1; }
}
.village-guide article { padding-block: .55rem; border-bottom: 1px solid currentColor; break-inside: avoid; }
.village-guide article :is(h3,p) { margin: .15rem 0; }
@media print {
  body:has(.village-guide) { background: white; color: black; }
  body:has(.village-guide) :is(header.site,.skip-link,.print-help) { display: none; }
  main:has(.village-guide) { max-width: none; padding: 0; }
  .village-guide * { color: black; background: transparent; }
  .village-guide :is(h1,h2,h2 + p) { break-after: avoid; }
  body:has(#agenda) { background:white; color:black; }
  body:has(#agenda) :is(header.site,nav,form,.calendar-grid,.back-link,.print-help,#subscription,.skip-link,main > p) { display:none; }
  main:has(#agenda) { max-width:none; padding:0; }
  .event-summary { break-inside:avoid; box-shadow:none; padding:.4rem; border:0; border-bottom:1px solid; }
  .event-summary :is(h3,p) { margin:.25rem 0; }
}
.table-scroll { overflow:auto; overflow-wrap:anywhere; }
header.site, main { overflow-wrap:anywhere; }
form, fieldset, input, select, textarea { min-width:0; max-width:100%; }
@media(max-width:560px) {
  main { padding:1.25rem .85rem 3rem; }
  .card { padding:1rem; }
  input:not([type=radio]):not([type=checkbox]), select, textarea { font-size:1rem !important; }
  .table-scroll button, .table-scroll a, .manage-nav a { display:inline-flex; align-items:center; min-height:44px; }
  .event-list :is(table,tbody,tr,td) { display:block; width:100%; white-space:normal !important; }
  .event-list thead { position:absolute; width:1px; height:1px; overflow:hidden; clip-path:inset(50%); }
  .event-list td:last-child { text-align:left !important; }
  .event-list select, input[type="datetime-local"] { width:100%; }
  .event-editor button { width:100%; margin-top:.75rem; min-height:44px; }
  .event-editor select { display:block; max-width:100%; padding:.6rem; }
}
.share-actions { display:inline-flex; align-items:center; flex-wrap:wrap; gap:.6rem; }
.share-actions button { background:var(--green); color:white; border:1px solid transparent; margin:0; padding:.4rem .75rem; min-height:44px; font-weight:700; }
.share-actions button:hover { background:#203819; }
.schedule strong { color:var(--green); }
@media(max-width: 560px) {
  .slots { grid-auto-flow:row; grid-template-columns:repeat(2,minmax(0,1fr)); }
  .slots > :first-child, details .slots > * { grid-column:1/-1; }
}
fieldset { border: 0; padding: 0; margin: 0; }
button.reject { background: #8f3a2e; }
button.reject:hover { background: #7c2f24; }
${extraHead}
button, select, input:not([type=checkbox]):not([type=radio]):not([type=hidden]), summary { min-height:44px; }
button, select, textarea, input { max-width:100%; }
button, summary, .back-link, #bookmark { scroll-margin-block:6rem 2rem; }
.back-link, .form-problem a, a#bookmark { display:inline-flex; align-items:center; min-height:44px; font-weight:650; text-underline-offset:.2em; }
.back-link { padding:.35rem .9rem; margin:.4rem 0; border:1px solid currentColor; border-radius:.65rem; }
.form-problem { border-left:5px solid #9d301c; }
.form-problem a { color:inherit; }
:target, :focus-visible { scroll-margin-block:6rem 2rem; }
:is(input,select,textarea,fieldset):target { outline:3px solid #9d301c; outline-offset:3px; }
.village-stats { display:grid; gap:.65rem; grid-template-columns:repeat(auto-fit,minmax(min(100%,9rem),1fr)); }
.village-stats div { background:#eef4ec; border-radius:.65rem; padding:.8rem; overflow-wrap:anywhere; }
.village-stats dd { margin:0; font-size:1.65rem; font-weight:bold; color:var(--green); }
.settings-row summary, .listing-checklist summary, .event-list summary, [data-logo] summary, #listings summary { padding-block:.8rem; cursor:pointer; overflow-wrap:anywhere; }
@media(max-width:560px) {
  .settings-row a, .listing-checklist a { display:inline-flex; align-items:center; min-height:44px; overflow-wrap:anywhere; }
  .listing-actions { gap:.8rem; flex-wrap:wrap; }
  .event-list button, .resident-row button, [data-logo] button { white-space:normal; overflow-wrap:anywhere; max-width:100%; }
  .manage-sections :is(summary,li,p,form), .event-editor { overflow-wrap:anywhere; min-width:0; }
}
@media (forced-colors:active) { :focus-visible { outline:3px solid Highlight; } }
</style>
</head>
<body>
<a class="skip-link" href="#main">Skip to content</a>
<header class="site"><!--primary-navigation--><span class="muted" style="color:#d8e2cf">${escapeHtml(title)}</span></header>
<main id="main" tabindex="-1">${body}</main>
<!-- PR-2 CSP hardening: progressive-enhancement helpers live in /app.js - no inline handlers anywhere. -->
<script src="/app.js" defer></script>
</body>
</html>`;
}

/** Public enquiry address, independent of the transactional mail sender. */
export function contactAddress(env) {
  const configured = String(env.CONTACT_EMAIL || "").trim();
  const email = /^[a-z0-9._+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(configured)
    ? configured : "contact@villagehub.uk";
  return email;
}

export function contactLink(env) {
  const email = contactAddress(env);
  return `<a href="mailto:${email}">${email}</a>`;
}
