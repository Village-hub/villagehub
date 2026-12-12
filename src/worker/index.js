/**
 * Village Hub — Worker entry point.
 *
 * Routing note (Cloudflare default with static assets): files in ./public are
 * served automatically WITHOUT invoking this script; only requests that match
 * no asset reach here. Phase 4 adds village subdomain routing
 * (<slug>.villagehub.uk -> D1 lookup) on top of this.
 */
import { handleRequestLink, handleVerify, handleLogout } from './routes/auth.js';
import { handleManage } from './routes/manage.js';
import { handleAdminAction } from './routes/admin.js';
import { handleVillageRequestPage, handleVillageRequestCreate } from './routes/village-requests.js';
import { handleVillageHost } from './routes/village.js';
import { handleDirectory } from './routes/directory.js';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    // Phase 3: magic-link auth + gated management section.
    if (path === '/api/auth/request-link') return handleRequestLink(request, env);
    if (path === '/api/auth/verify') return handleVerify(request, env);
    if (path === '/api/auth/logout') return handleLogout(request, env);
    if (path === '/manage' || path === '/manage/') return handleManage(request, env);

    // Phase 6: public new-village request form (approval matrix: "Anyone (public form)").
    if (path === '/request-village' || path === '/request-village/') return handleVillageRequestPage(request, env);
    if (path === '/api/village-requests') return handleVillageRequestCreate(request, env);

    // Phase 5: Site Owner / Village Owner governance endpoints (POST-redirect-GET).
    if (path.startsWith('/api/manage/')) return handleAdminAction(request, env);

    // Future API routes.
    if (path.startsWith('/api/')) {
      return Response.json({ error: 'Not implemented yet' }, { status: 501 });
    }

    // Phase 4: village subdomains (<slug>.villagehub.uk). Pure string logic — no CF APIs.
    const villageResponse = await handleVillageHost(request, env);
    if (villageResponse) return villageResponse;

    // Phase 6: the apex landing is Worker-rendered now (routes/directory.js — D1 village
    // directory + ?q= search), replacing the former static public/index.html. Only non-village
    // hosts reach here, so '/' always means the apex landing on this branch.
    if (path === '/' || path === '' || path === '/index.html') return handleDirectory(request, env);

    // Delegate everything else to the static assets in ./public.
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }
    return new Response('Not found', { status: 404 });
  },
};