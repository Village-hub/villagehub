/**
 * Village Hub — Worker entry point.
 *
 * Routing note (Cloudflare default with static assets): files in ./public are
 * served automatically WITHOUT invoking this script; only requests that match
 * no asset reach here. Phase 4 will add village subdomain routing
 * (<slug>.villagehub.uk -> D1 lookup) on top of this.
 */
import { handleRequestLink, handleVerify, handleLogout } from './routes/auth.js';
import { handleManage } from './routes/manage.js';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    // Phase 3: magic-link auth + gated management section.
    if (path === '/api/auth/request-link') return handleRequestLink(request, env);
    if (path === '/api/auth/verify') return handleVerify(request, env);
    if (path === '/api/auth/logout') return handleLogout(request, env);
    if (path === '/manage' || path === '/manage/') return handleManage(request, env);

    // Future API routes.
    if (path.startsWith('/api/')) {
      return Response.json({ error: 'Not implemented yet' }, { status: 501 });
    }

    // Delegate everything else to the static assets in ./public.
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }
    return new Response('Not found', { status: 404 });
  },
};