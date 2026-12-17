import { escapeHtml } from './html.js';
import { isVillageSlug } from './validate.js';
import { slugFromHostname, villageHref, villageDomain } from './village.js';

function primaryNavigation(url, env) {
  const hostSlug = slugFromHostname(url.hostname, env);
  const listingSlug = url.pathname === '/manage' && url.searchParams.get('listings');
  const slug = listingSlug && isVillageSlug(listingSlug) ? listingSlug : hostSlug;
  const local = url.hostname.endsWith('.localhost');
  const home = local ? `${url.protocol}//localhost${url.port ? ':' + url.port : ''}/`
    : hostSlug ? `https://${villageDomain(env)}/` : '/';
  const village = slug ? villageHref(slug, url, env) + '/' : home + '#villages';
  return `<nav aria-label="Main">
    <a href="${escapeHtml(home)}">Village Hub home</a> ·
    <a href="${escapeHtml(village)}">${slug ? 'View village' : 'Find a village'}</a>
  </nav>`;
}

// Apply once to the Worker's escaped HTML templates, including the two custom
// homepages. Leave form submissions, skip links and email handlers alone.
export async function pageNavigation(response, url, env) {
  if (!response.body || !response.headers.get('Content-Type')?.startsWith('text/html')) return response;
  const html = (await response.text())
    .replace('<!--primary-navigation-->', () => primaryNavigation(url, env))
    .replace(/<a\s[^>]*>/gi, tag => {
      if (!/\shref="(?!#|mailto:|tel:)/i.test(tag)) return tag;
      if (/\srel="/i.test(tag)) return tag.slice(0, -1) + ' target="_blank">';
      return tag.replace('<a ', '<a target="_blank" rel="noopener" ');
    });
  const result = new Response(html, response);
  result.headers.delete('Content-Length');
  return result;
}
