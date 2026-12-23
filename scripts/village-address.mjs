// Smoke suites name a village by its slug, written as '<slug>.localhost' from the days of
// village subdomains. This maps that name to the village's path on the main host. Seeded
// Tideswell has a county. Fixture villages do not, so they are served at /v/<slug>.
export function villagePrefix(host) {
  const slug = String(host).replace(/\.localhost$/, '');
  return slug === 'tideswell' ? '/derbyshire/tideswell' : '/v/' + slug;
}
