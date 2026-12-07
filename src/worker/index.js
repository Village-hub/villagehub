/**
 * Village Hub — Worker entry point.
 *
 * Routing note (Cloudflare default with static assets): files in ./public are
 * served automatically WITHOUT invoking this script; only requests that match
 * no asset reach here. Phase 1+ will add village subdomain routing
 * (<slug>.villagehub.uk -> D1 lookup) on top of this stub.
 */
export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // Phase 3+: auth (/manage) and API routes will be handled here.
    if (url.pathname.startsWith('/api/')) {
      return Response.json({ error: 'Not implemented yet' }, { status: 501 });
    }

    // Delegate everything else to the static assets in ./public.
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }
    return new Response('Not found', { status: 404 });
  },
};