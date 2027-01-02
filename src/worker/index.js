/**
 * Village Hub - Worker entry point.
 *
 * Routing note (Cloudflare default with static assets): files in ./public are
 * served automatically WITHOUT invoking this script; only requests that match
 * no asset reach here. Villages live at /<county>/<place> on the main host
 * (lib/village.js). There are no village subdomains.
 *
 * PR-2 abuse hardening (PREPROD_PLAN): security headers on every Worker-rendered response, a
 * same-origin check for state-changing methods, /api/health uptime probe, and a global error
 * boundary - all wrapped around the original dispatcher below without changing routing order.
 */
import { handleRequestLink, handleVerify, handleLogout } from './routes/auth.js';
import { handleManage } from './routes/manage.js';
import { handleAdminAction } from './routes/admin.js';
import { handleVillageRequestPage, handleVillageRequestCreate } from './routes/village-requests.js';
import { handleVillageHost } from './routes/village.js';
import { countyBySlug } from './lib/counties.js';
import { handleCounties, handleDirectory } from './routes/directory.js';
import { handleHelp, handlePrivacy, handleSitemap, handleRobots } from './routes/site.js';
import { pageNavigation } from './lib/navigation.js';
import { uatHost, uatOrigin } from './lib/uat.js';
import { villageAddress, villageDomain, villagePath } from './lib/village.js';
import { databaseUnavailable, villageAt } from './lib/db.js';
import { handleCover } from './routes/covers.js';
import { layout } from './lib/html.js';

/** Bump alongside package.json at release time (PREPROD_PLAN PR-2); surfaced by /api/health.
 *  NOT exported from this module - workerd treats every named export as a Handler entry, so a plain
 *  string export crashes the runtime ("Incorrect type for map entry"). */
const VERSION = '0.23.0';

// PREPROD_PLAN PR-2: CSP is strict for scripts - the app's only inline handler (the event-delete
// confirm in routes/village.js) moved to public/app.js + data-confirm, so no script unsafe-inline
// is needed. Styles keep 'unsafe-inline' because layout() and the apex landing embed <style> blocks;
// form-action 'self' + frame-ancestors 'none' close off cross-site form posts and clickjacking.
const SECURITY_HEADERS = {
  'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; form-action 'self'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
};

/** Add security headers to every Worker-rendered response (static assets are served by CF directly). */
function withSecurityHeaders(response) {
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
    if (!headers.has(name)) headers.set(name, value);
  }
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

/**
 * CSRF defence-in-depth behind the SameSite=Lax session cookie (PREPROD_PLAN PR-2): browsers always
 * send Origin on cross-origin POSTs, so requiring "absent or same-host" blocks forged form posts from
 * other sites while leaving curl/smoke scripts (which send no Origin) unaffected. 'null' origins
 * (sandboxed iframes, file://) fail URL parsing → rejected.
 */
function isSameOrigin(request, url) {
  const origin = request.headers.get('origin');
  if (origin === null) return true; // non-browser client - SameSite=Lax remains the primary defence
  try {
    return new URL(origin).origin === url.origin;
  } catch {
    return false;
  }
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** PR-2 global error boundary page - friendly 500 through the shared layout() shell. */
function errorBoundaryPage(unavailable, submitted) {
  if (unavailable) {
    const title = 'Village Hub is temporarily unavailable';
    const body = `<h1>${title}</h1>
      <p>${submitted ? 'We could not confirm your changes. Check them before submitting again.' :
        'We could not load this page. Please try again later.'}</p>
      <p><a href="/help#contact">Report a problem</a></p>`;
    return new Response(layout({ title, body }), {
      status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }
  const body = `
    <h1>Something went wrong</h1>
    <div class="banner err">The site hit an unexpected error while handling this request. It has been logged - please try again, and if it keeps happening, let the village maintainers know.</div>
    <p><a href="/">← Back to the start page</a> · <a href="/help#contact">Report a problem</a></p>`;
  return new Response(layout({ title: 'Something went wrong', body }), { status: 500, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // Refuse UAT bindings on the live domain and fail closed before any token is issued.
    const host = url.hostname.toLowerCase().replace(/\.$/, '');
    const liveHost = host === 'villagehub.uk' || host.endsWith('.villagehub.uk');
    const production = env.DEPLOYMENT_ENV === 'production';
    const secure = response => {
      const result = withSecurityHeaders(response);
      if (production && liveHost && url.protocol === 'https:') {
        // Short initial rollout. Brevo manages TLS on separate mail hosts.
        result.headers.set('Strict-Transport-Security', 'max-age=86400');
      }
      return result;
    };
    if (liveHost !== production || (production && (
      env.DISPLAY_MAGIC_LINKS !== undefined ||
      ![env.SESSION_SECRET, env.SITE_OWNER_EMAILS, env.BREVO_API_KEY, env.MAIL_FROM]
        .every(value => typeof value === 'string' && value.trim())
    ))) {
      return secure(new Response('Service unavailable', {
        status: 503, headers: { 'Cache-Control': 'no-store' },
      }));
    }

    if (production && url.protocol === 'http:') {
      if (!['GET', 'HEAD'].includes(request.method) || url.pathname === '/api/auth/verify') {
        return secure(new Response('HTTPS required. Request a new sign-in link if needed.', {
          status: 403, headers: { 'Cache-Control': 'no-store' },
        }));
      }
      const destination = new URL(url);
      destination.protocol = 'https:';
      return secure(Response.redirect(destination.href, 308));
    }

    // PR-2: same-origin check on state-changing methods - CSRF defence-in-depth behind the
    // SameSite=Lax session cookie (single choke point: covers apex API routes AND village-host POSTs).
    if (!SAFE_METHODS.has(request.method) && !isSameOrigin(request, url)) {
      return secure(
        new Response('Forbidden: cross-origin request rejected.', { status: 403, headers: { 'Content-Type': 'text/plain; charset=utf-8' } }),
      );
    }

    // Village subdomains were retired in v0.16.0. Anything still pointing at one gets a plain
    // 404 that names the main site, with no redirect and no session.
    const domain = villageDomain(env);
    if (host.endsWith('.' + domain) && host !== 'www.' + domain) {
      return secure(new Response(layout({ title: 'This address has moved', body: `
        <h1>This address has moved</h1>
        <p>Village pages now live on the main Village Hub site. Find your village there.</p>
        <p><a href="https://${domain}/">Go to Village Hub</a></p>` }),
        { status: 404, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } }));
    }

    try {
      // Only the isolated Worker can render links for the optional UAT front door.
      // Validate the real inbound host and Origin first. Never accept a caller-supplied URL.
      if (!production && host === uatHost && request.headers.get('X-Village-UAT') === '1') {
        url.hostname = new URL(uatOrigin).hostname;
        request = new Request(url, request);
      }
      // A village address is resolved here. The routes see the rest of the path, and the
      // prefix goes back on the page's links (lib/navigation.js) and on local redirects.
      const route = await villageRoute(request, url, env);
      if (route?.redirect) return secure(new Response(null, { status: 308, headers: { Location: route.redirect } }));
      const uatPreview = !production && host === uatHost;
      const scoped = Object.assign(Object.create(env), {
        previewSlug: route?.slug, previewVillage: route?.village, previewPrefix: route?.prefix || '', uatPreview,
      });
      const response = await dispatch(route?.request || request, scoped);
      const result = secure(await pageNavigation(response, route?.url || url, scoped));
      if (uatPreview) result.headers.set('X-Robots-Tag', 'noindex, nofollow');
      const location = result.headers.get('Location');
      if (route && /^\/(?!\/)/.test(location)) result.headers.set('Location', route.prefix + location);
      return result;
    } catch (err) {
      // Do not log error details or replay a possibly completed write.
      console.error(err?.message?.startsWith?.('D1_ERROR:') ? 'database_error' : 'worker_error');
      const page = errorBoundaryPage(databaseUnavailable(err), !SAFE_METHODS.has(request.method));
      return secure(await pageNavigation(page, url, env));
    }
  },
};

/**
 * The village a request addresses, if any: /<county>/<place>/... or /v/<slug>/... . Returns the
 * village's slug, the prefix and the request with the prefix removed. /v/<slug> redirects to
 * the county address once the village has a county. An unknown county address returns null.
 */
async function villageRoute(request, url, env) {
  const address = villageAddress(url.pathname);
  if (!address) return null;
  const rest = url.pathname.slice(address.prefix.length);
  if (rest.startsWith('//')) return null;
  const village = await villageAt(env, address);
  if (address.slug && village?.county) return { redirect: villagePath(village) + rest + url.search };
  if (!village && !address.slug) return null;
  const inner = new URL(url);
  inner.pathname = rest || '/';
  return { slug: village?.slug || address.slug, village, prefix: address.prefix, url: inner, request: new Request(inner.href, request) };
}

/** Original route dispatcher - routing order unchanged; wrapped by fetch() above (PR-2). */
async function dispatch(request, env) {
  const url = new URL(request.url);
  const path = url.pathname;

  if (path === '/.well-known/security.txt' && ['GET', 'HEAD'].includes(request.method)) {
    return new Response(request.method === 'HEAD' ? null :
      'Contact: mailto:contact@villagehub.uk\nExpires: 2027-11-30T00:00:00Z\nPreferred-Languages: en\n',
      { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600' } });
  }

  // PR-2: uptime probe (PREPROD_PLAN Track B item 6 - UptimeRobot etc.); version tracks package.json.
  if (path === '/api/health') return Response.json({ ok: true, version: VERSION });
  const cover = path.match(/^\/api\/covers\/([a-z0-9-]{1,63})\/([1-9]\d*)$/);
  if (cover && !env.previewSlug) return handleCover(request, env, cover[1], Number(cover[2]));

  // Phase 3: magic-link auth + gated management section.
  if (path === '/api/auth/request-link') return handleRequestLink(request, env);
  if (path === '/api/auth/verify') return handleVerify(request, env);
  if (path === '/api/auth/logout') return handleLogout(request, env);
  if (path === '/manage' || path === '/manage/') return handleManage(request, env);

  // PR-4 launch readiness: site-level public routes on every host - privacy notice, sitemap, robots.
  if (path === '/help' || path === '/help/') return handleHelp(request, env);
  if (path === '/privacy' || path === '/privacy/') return handlePrivacy(request, env);
  if (path === '/sitemap.xml') return handleSitemap(request, env);
  if (path === '/robots.txt') return handleRobots(request, env);

  // Phase 6: public new-village request form (approval matrix: "Anyone (public form)").
  if (path === '/request-village' || path === '/request-village/') return handleVillageRequestPage(request, env);
  if (path === '/api/village-requests') return handleVillageRequestCreate(request, env);

  // Phase 5: Site Owner / Village Owner governance endpoints (POST-redirect-GET).
  if (path.startsWith('/api/manage/')) return handleAdminAction(request, env);

  // Future API routes.
  if (path.startsWith('/api/')) {
    return Response.json({ error: 'Not implemented yet' }, { status: 501 });
  }

  // Village pages. Only requests under a village address carry env.previewSlug.
  const villageResponse = await handleVillageHost(request, env);
  if (villageResponse) return villageResponse;

  // Phase 6: the apex landing is Worker-rendered now (routes/directory.js - D1 village
  // directory + ?q= search), replacing the former static public/index.html. Only non-village
  // hosts reach here, so '/' always means the apex landing on this branch.
  if (path === '/' || path === '' || path === '/index.html') return handleDirectory(request, env);

  const section = path.match(/^\/([a-z0-9-]+)\/?$/)?.[1];
  const county = countyBySlug(section);
  if (section === 'counties' || county) return handleCounties(request, env, county);

  // Delegate everything else to the static assets in ./public.
  if (env.ASSETS) {
    const assetResponse = await env.ASSETS.fetch(request);
    // PR-4 launch readiness: unknown paths on non-village hosts get a branded 404 page
    // (real 404 status, so search engines don't index it) instead of Cloudflare's default.
    // Village subdomains never reach here - handleVillageHost() above answers them first.
    if (assetResponse.status === 404) return withSecurityHeaders(notFoundPage());
    return assetResponse;
  }
  return notFoundPage();
}

/** PR-4 branded 404 for unknown paths on apex/localhost hosts - through the shared layout() shell. */
function notFoundPage() {
  const body = `
    <h1>Page not found</h1>
    <div class="banner err">That page doesn't exist (or has moved). It may have been removed, or the address may be mistyped.</div>
    <p>Village addresses now include a county. Try the village name or the first part of your postcode.</p>
    <form method="get" action="/#villages" role="search">
      <label for="find-village">Village name or postcode</label>
      <input type="search" id="find-village" name="q" maxlength="100"><button>Find a village</button>
    </form>
    <p><a href="/">← Village Hub home</a> · <a href="/request-village">Request your village</a></p>`;
  return new Response(layout({ title: 'Page not found', body }), {
    status: 404,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}
