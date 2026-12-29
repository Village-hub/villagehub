import { facilities } from './listing-features.js';

export function directorySelection(params) {
  const kind = ['business', 'group'].find(k => k === params.get('kind'));
  const onlyOpen = kind !== 'group' && params.get('open') === '1';
  const query = (params.get('q') || '').trim().slice(0, 100);
  const requested = new Set(params.getAll('facility'));
  const selected = facilities.filter(([key]) => requested.has(key));
  const rawPage = params.get('directoryPage');
  const requestedPage = /^[1-9]\d{0,5}$/.test(rawPage) ? Number(rawPage) : 1;
  return { kind, onlyOpen, query, selected, requestedPage };
}
