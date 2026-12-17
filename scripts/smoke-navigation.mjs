import assert from 'node:assert/strict';
import { layout } from '../src/worker/lib/html.js';
import { pageNavigation } from '../src/worker/lib/navigation.js';

async function render(url) {
  const body = `<a href="#section">Jump</a><a href="mailto:user@example.org">Email</a>
    <a href="https://example.org/" rel="noopener noreferrer">Website</a>
    <form method="post"></form>`;
  const page = new Response(layout({ title: 'Manage', body }), {
    status: 404, headers: { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' },
  });
  const result = await pageNavigation(page, new URL(url), {});
  assert.equal(result.status, 404);
  assert.equal(result.headers.get('Cache-Control'), 'no-store');
  return result.text();
}

const html = await render('http://tideswell.localhost:8787/events/manage');
assert.ok(html.includes('href="http://localhost:8787/">Village Hub home'));
assert.ok(html.includes('href="http://tideswell.localhost:8787/">View village'));
assert.ok(html.includes('<a href="#section">') && html.includes('<a href="mailto:user@example.org">'));
assert.ok(html.includes('<form method="post">'));
assert.ok(html.includes('rel="noopener noreferrer" target="_blank"'));
assert.ok(html.includes('target="_blank" rel="noopener" href="http://localhost:8787/"'));
assert.ok((await render('https://villagehub.uk/manage?listings=tideswell&edit=2'))
  .includes('href="https://tideswell.villagehub.uk/">View village'));
assert.ok((await render('https://villagehub.uk/manage?listings=bad.example'))
  .includes('href="/#villages">Find a village'));
console.log('Navigation checks passed.');
