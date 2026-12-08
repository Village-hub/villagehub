/** Minimal server-rendered HTML helpers — no framework (project.md principle 4). */

export function escapeHtml(value) {
  return String(value).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]),
  );
}

/** Shared page shell. Self-contained styling; Phase 4 unifies with the landing theme. */
export function layout({ title, body, extraHead = '' }) {
  return `<!doctype html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)} · Village Hub</title>
<link rel="icon" href="/img/favicon.png" type="image/png">
<style>
  :root { --green: #2d4a22; --cream: #faf6ee; --honey: #e8b04b; --ink: #26301f; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: system-ui, -apple-system, "Segoe UI", sans-serif; background: var(--cream); color: var(--ink); line-height: 1.5; }
  header.site { background: var(--green); color: var(--cream); padding: .75rem 1.25rem; display: flex; justify-content: space-between; align-items: center; gap: 1rem; flex-wrap: wrap; }
  header.site a { color: var(--honey); text-decoration: none; font-weight: 700; }
  main { max-width: 44rem; margin: 0 auto; padding: 2rem 1.25rem 4rem; }
  h1 { font-family: Georgia, "Times New Roman", serif; color: var(--green); margin-top: 0; }
  .card { background: #fff; border: 1px solid #e3ddcf; border-radius: 12px; padding: 1.25rem 1.5rem; margin: 1rem 0; box-shadow: 0 1px 3px rgba(38,48,31,.06); }
  .banner { border-radius: 10px; padding: .75rem 1rem; margin: 1rem 0; }
  .banner.ok { background: #eef6e8; border: 1px solid #cfe0c2; }
  .banner.err { background: #fbeeee; border: 1px solid #eecfcf; }
  label { display: block; font-weight: 600; margin: .75rem 0 .25rem; }
  input[type=email] { width: 100%; padding: .6rem .75rem; border: 1px solid #c9c2b0; border-radius: 8px; font-size: 1rem; background: #fff; }
  button { background: var(--green); color: #fff; border: 0; border-radius: 8px; padding: .6rem 1.25rem; font-size: 1rem; cursor: pointer; margin-top: .75rem; }
  button:hover { background: #3d6130; }
  a { color: var(--green); }
  .muted { color: #6b7261; font-size: .9rem; }
${extraHead}
</style>
</head>
<body>
<header class="site"><a href="/">🏡 Village Hub</a><span class="muted" style="color:#d8e2cf">${escapeHtml(title)}</span></header>
<main>${body}</main>
</body>
</html>`;
}