import { isVillageSlug } from './validate.js';

export const uatHost = 'village-hub.askewholdings.workers.dev';
const reserved = new Set(['api', 'manage', 'privacy', 'request-village', 'img', 'v']);
export const villagePath = slug => (reserved.has(slug) ? '/v/' : '/') + slug;

// Only the isolated Worker uses path routing. Keep the real origin for CSRF,
// authentication and cookies. Never take a destination host from the path.
export function previewRoute(request, url) {
  const [, first, second] = url.pathname.split('/');
  const slug = first === 'v' ? second : first;
  if (!slug || !isVillageSlug(slug) || (reserved.has(first) && first !== 'v')) return null;
  const prefix = first === 'v' ? '/v/' + slug : '/' + slug;
  const inner = new URL(url);
  const path = inner.pathname.slice(prefix.length) || '/';
  if (path.startsWith('//')) return null;
  inner.pathname = path;
  return { slug, prefix, url: inner, request: new Request(inner.href, request) };
}

export function previewHref(href, prefix) {
  if (href.startsWith('/')) {
    if (!prefix || href.startsWith('//') || /^\/(img\/|styles\.css|village\.css|app\.js)/.test(href)) return href;
    return prefix + href;
  }
  const live = href.match(/^https:\/\/(?:([a-z0-9-]+)\.)?villagehub\.uk(?=\/|$)(.*)$/i);
  if (!live) return href;
  const base = live[1] ? villagePath(live[1]) : '';
  return base + (live[2] || (base ? '' : '/'));
}
