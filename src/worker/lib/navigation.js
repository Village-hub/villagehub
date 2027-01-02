import { escapeHtml } from './html.js';
import { countyBySlug } from './counties.js';
import { localHref } from './uat.js';
import { isVillageSlug } from './validate.js';
import { villageHref, villageDomain } from './village.js';

export function hubHome(url, env) {
  return env.previewSlug ? `https://${villageDomain(env)}/` : '/';
}

export function pageTrail(links, current) {
  return `<nav class="page-trail" aria-label="Breadcrumb"><ol>
    ${links.map(([href, label]) => `<li><a href="${escapeHtml(href)}">${escapeHtml(label)}</a><span aria-hidden="true">›</span></li>`).join('')}
    <li aria-current="page">${escapeHtml(current)}</li>
  </ol></nav>`;
}

function primaryNavigation(url, env) {
  const hostSlug = env.previewSlug;
  const listingSlug = url.pathname === '/manage' && url.searchParams.get('listings');
  const slug = listingSlug && isVillageSlug(listingSlug) ? listingSlug : hostSlug;
  const home = hubHome(url, env);
  const destination = env.listingVillage?.slug === slug ? env.listingVillage : slug;
  const village = !slug ? home + '#villages' : slug === hostSlug ? '/' : villageHref(destination, url, env) + '/';
  return `<nav aria-label="Main">
    <a href="${escapeHtml(home)}">Village Hub home</a>
    <a href="${escapeHtml(village)}">${slug ? 'View village' : 'Find a village'}</a>
    ${url.pathname === '/manage' && !url.search ? '<span aria-current="page">Manage</span>' : '<a href="/manage">Manage</a>'}
    <a href="${escapeHtml(home)}help">Help</a>
  </nav>`;
}

export function villageTrail(url, env, village, current, section) {
  const home = hubHome(url, env);
  const links = [[home, 'Village Hub']];
  const county = countyBySlug(village.county);
  if (county) links.push([home + county.slug, county.name]);
  links.push(['/', village.name]);
  if (section) links.push(section);
  return pageTrail(links, current);
}

function isOffsite(href, url, env) {
  // Local paths and fragments dominate directory pages. Keep network paths
  // (including backslash variants) on the URL parser.
  if (/^[#?]|^\/(?![\/\\\t\r\n])/.test(href)) return false;
  let destination;
  try {
    destination = new URL(href, url);
  } catch {
    return false;
  }
  if (!['http:', 'https:'].includes(destination.protocol)) return false;
  const host = destination.hostname.replace(/\.$/, '');
  const domain = villageDomain(env);
  if (host === url.hostname || host === domain || host.endsWith('.' + domain)) return false;
  const local = name => name === 'localhost' || name === '127.0.0.1' || name.endsWith('.localhost');
  return !(local(url.hostname) && local(host));
}

// Keep freshly rendered HTML as text until navigation has been applied. Other
// routes can still supply a Response with custom status, headers or cookies.
export class PageTemplate {
  constructor(html) { this.html = html; }
}

export async function pageNavigation(response, url, env) {
  const fresh = response instanceof PageTemplate;
  if (!fresh && (!response.body || !response.headers.get('Content-Type')?.startsWith('text/html'))) return response;
  const domain = villageDomain(env);
  const template = fresh ? response.html : await response.text();
  const html = template.replace('<!--primary-navigation-->', () => primaryNavigation(url, env))
    .replace(/<(a|form|link)(?=\s)([^>]*?\s)(href|action)="([^"]*)"([^>]*)>/gi,
      (tag, name, before, key, href, after) => {
        // Preserve absolute page identities while adapting navigation and feed links.
        if (name === 'link' && /\srel="canonical"/i.test(tag)) return tag;
        const target = localHref(href, env.previewPrefix, domain);
        if (target !== href) tag = '<' + name + before + key + '="' + target + '"' + after + '>';
        if (name !== 'a' || !target || !isOffsite(target, url, env)) return tag;
        if (/\srel="/i.test(tag)) return tag.slice(0, -1) + ' target="_blank">';
        return tag.replace('<a ', '<a target="_blank" rel="noopener" ');
      });
  if (fresh) return new Response(html, {
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
  });
  const result = new Response(html, response);
  result.headers.delete('Content-Length');
  return result;
}
