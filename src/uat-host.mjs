import { uatHost, uatOrigin } from './worker/lib/uat.js';

// Optional front door in the DNS account. No bindings or application secrets.
export async function forward(request, send = fetch) {
  const url = new URL(request.url);
  if (url.origin !== uatOrigin) return new Response(null, { status: 403 });
  const headers = new Headers({ 'X-Village-UAT': '1' });
  for (const key of ['Accept', 'Content-Type', 'If-None-Match', 'Range']) {
    if (request.headers.has(key)) headers.set(key, request.headers.get(key));
  }
  const origin = request.headers.get('Origin');
  if (origin !== null && origin !== uatOrigin) return new Response(null, { status: 403 });
  if (!['GET', 'HEAD'].includes(request.method)) {
    if (request.method !== 'POST' || !origin) return new Response(null, { status: 403 });
    headers.set('Origin', 'https://' + uatHost);
  }
  // Never send a legacy domain-wide production cookie to the test account.
  const session = request.headers.get('Cookie')?.split(';').map(s => s.trim())
    .find(s => s.startsWith('__Host-vh_uat='));
  if (session) headers.set('Cookie', 'vh_session=' + session.slice('__Host-vh_uat='.length));
  url.hostname = uatHost;
  const upstream = await send(new Request(url, {
    method: request.method, headers, body: request.body, duplex: 'half', redirect: 'manual',
  }));
  const result = new Response(upstream.body, upstream);
  result.headers.delete('Set-Cookie');
  const cookie = upstream.headers.get('Set-Cookie');
  if (cookie?.startsWith('vh_session=') && !/;\s*domain=/i.test(cookie)) {
    result.headers.set('Set-Cookie', cookie.replace(/^vh_session=/, '__Host-vh_uat='));
  }
  result.headers.set('X-Robots-Tag', 'noindex, nofollow');
  result.headers.set('Cache-Control', 'no-store');
  return result;
}

export default { fetch: request => forward(request) };
