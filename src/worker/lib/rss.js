/**
 * RSS 2.0 feed builder - pure string function, no CF-specific APIs (EXIT_PLAN.md rule 2).
 * Phase 6: per-village `/feed` subscription endpoint. RSS chosen over Atom for widest
 * reader support; the shape is deliberately minimal (title/link/guid/pubDate/description).
 */

import { escapeHtml } from './html.js';

/** XML-escape a text node or attribute value (same five chars as HTML escaping covers XML). */
export function escapeXml(value) {
  return escapeHtml(value);
}

/** Epoch ms → RFC 822 pubDate ('Wed, 02 Jan 2006 14:28:00 GMT'). '' when invalid. */
export function toRfc822(epochMs) {
  const d = new Date(epochMs);
  if (Number.isNaN(d.getTime())) return '';
  return d.toUTCString(); // IMF-fixdate is a valid RFC 822 date-time
}

/**
 * Build an RSS 2.0 document.
 * @param {object} feed
 * @param {string} feed.title        channel title, e.g. 'Tideswell - Village Hub feed'
 * @param {string} feed.link         absolute channel URL (village home)
 * @param {string} [feed.description] channel description
 * @param {Array<{title:string, link:string, guid:string, pubDate?:string, description?:string}>} feed.items
 * @returns {string} full XML document
 */
export function buildRssFeed({ title, link, description = '', items = [] }) {
  const itemXml = items.map((it) => {
    const lines = [
      '<item>',
      `<title>${escapeXml(it.title)}</title>`,
      `<link>${escapeXml(it.link)}</link>`,
      `<guid isPermaLink="false">${escapeXml(it.guid)}</guid>`,
    ];
    if (it.pubDate) lines.push(`<pubDate>${escapeXml(it.pubDate)}</pubDate>`);
    if (it.description) lines.push(`<description>${escapeXml(it.description)}</description>`);
    lines.push('</item>');
    return lines.join('\n');
  });

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0">',
    '<channel>',
    `<title>${escapeXml(title)}</title>`,
    `<link>${escapeXml(link)}</link>`,
    description ? `<description>${escapeXml(description)}</description>` : '',
    itemXml.join('\n'),
    '</channel>',
    '</rss>',
    '',
  ].filter((l) => l !== '').join('\n') + '\n';
}