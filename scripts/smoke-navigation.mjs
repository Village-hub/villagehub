import assert from 'node:assert/strict';
import { layout } from '../src/worker/lib/html.js';
import { pageNavigation, PageTemplate } from '../src/worker/lib/navigation.js';

const home = await pageNavigation(new PageTemplate(`<a href="/events">Events</a>
  <form method="get" action="/#directory"></form>
  <a href="https://villagehub.uk/">Home</a><a href="//example.org/">External</a>
  <link rel="stylesheet" href="/village.css">`),
  new URL('https://village-hub.askewholdings.workers.dev/'), { previewPrefix: '/hill' });
assert.equal(home.headers.get('cache-control'), 'no-store');
assert.match(home.headers.get('content-type'), /^text\/html/);
const preview = await home.text();
assert.ok(preview.includes('href="/hill/events"') && preview.includes('action="/hill/#directory"'));
assert.ok(preview.includes('href="/">Home') && preview.includes('href="/village.css"'));
assert.ok(preview.includes('target="_blank" rel="noopener" href="//example.org/"'));

async function render(url, env = {}) {
  const body = `<a href="#section">Jump</a><a href="mailto:user@example.org">Email</a>
    <a href="https://example.org/" rel="noopener noreferrer">Website</a>
    <a href="/manage">Manage</a><a href="?month=2027-01">Next</a>
    <a href="tel:01234567890">Call</a>
    <a href="https://tideswell.villagehub.uk/listings/1">Listing</a>
    <a href="https://villagehub.uk/">Main</a>
    <a href="https://villagehub.uk.example.org/">Lookalike</a>
    <a href="//facebook.com/groups/test" rel="noopener">Facebook</a>
    <a href="https://hill.example.net/">Custom village</a>
    <form method="post"></form>`;
  const page = new Response(layout({ title: 'Manage', body }), {
    status: 404, headers: { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' },
  });
  const result = await pageNavigation(page, new URL(url), env);
  assert.equal(result.status, 404);
  assert.equal(result.headers.get('Cache-Control'), 'no-store');
  return result.text();
}

const inVillage = { previewSlug: 'tideswell', previewPrefix: '/derbyshire/tideswell' };
const html = await render('http://localhost:8787/events/manage', inVillage);
assert.ok(html.includes('href="/">Village Hub home'));
assert.ok(html.includes('href="/derbyshire/tideswell/">View village'));
assert.ok(html.includes('<a href="#section">') && html.includes('<a href="mailto:user@example.org">'));
assert.ok(html.includes('<form method="post">'));
assert.ok(html.includes('rel="noopener noreferrer" target="_blank"'));
assert.ok(html.includes('<a href="/">Village Hub home'));
const village = await render('https://villagehub.uk/events', { previewSlug: 'hill', previewPrefix: '/v/hill' });
for (const href of ['/v/hill/manage', '?month=2027-01', 'tel:01234567890',
  '/', 'https://tideswell.villagehub.uk/listings/1']) {
  assert.ok(village.includes(`<a href="${href}">`), href);
}
assert.ok(village.includes('target="_blank" rel="noopener" href="https://villagehub.uk.example.org/"'));
assert.ok(village.includes('href="//facebook.com/groups/test" rel="noopener" target="_blank"'));
assert.ok((await render('https://example.net/', { VILLAGE_DOMAIN: 'example.net' }))
  .includes('<a href="https://hill.example.net/">'));
assert.ok((await render('https://villagehub.uk/manage?listings=tideswell&edit=2'))
  .includes('href="/v/tideswell/">View village'));
assert.ok((await render('https://villagehub.uk/manage?listings=bad.example'))
  .includes('href="/#villages">Find a village'));
console.log('Navigation checks passed.');
