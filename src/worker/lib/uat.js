export const uatHost = 'village-hub.askewholdings.workers.dev';

/**
 * Put a page's links on the host that served it. Inside a village, local links gain the
 * village's path prefix. Links written to the main domain become local paths, so one page
 * works on production, localhost and the isolated UAT Worker. Never take a host from a path.
 */
export function localHref(href, prefix, domain) {
  if (href.startsWith('/')) {
    if (!prefix || href.startsWith('//') || /^\/(img\/|styles\.css|village\.css|app\.js)/.test(href)) return href;
    return prefix + href;
  }
  const main = 'https://' + domain;
  if (href !== main && !href.startsWith(main + '/')) return href;
  return href.slice(main.length) || '/';
}

export const uatOrigin = 'https://uat.villagehub.uk';
