# Workers performance and page speed backlog

[Release checklist](ROADMAP.md) · UAT source `386e01f` · 20 December 2026

**Free plan headroom is unverified.** [Cloudflare’s Workers limits](https://developers.cloudflare.com/workers/platform/limits/#cpu-time) specify 10 ms of CPU time per HTTP request. Time waiting for database or network responses is excluded. Local elapsed times below include local SQLite and runtime overhead. They identify where work grows. They cannot establish a Cloudflare pass or failure.

## What was measured

Node 24.15 on Windows, Worker fetch handler and in-memory SQLite using migrations through 0022 and the production seed rehearsal adapter. No live data. Each case used five warm-ups and 30 sequential requests, timing request creation through reading the response body. All sampled requests returned 200. Statements count adapter prepares, not D1 rows read. Sizes are uncompressed response bytes. Percentiles are indicative, especially in the tail.

| Route and isolated fixture | Statements | Bytes | Median ms | p95 ms |
| --- | ---: | ---: | ---: | ---: |
| Village home, 5 businesses | 7 | 7,182 | 1.63 | 2.82 |
| Village home, 500 businesses | 7 | 194,990 | 7.66 | 10.18 |
| No match, 500 businesses | 7 | 5,294 | 2.20 | 2.98 |
| Open now, 100 businesses | 7 | 43,044 | 9.59 | 19.19 |
| Open now, 500 businesses | 7 | 195,044 | 43.00 | 60.79 |
| One business, small directory | 3 | 12,649 | 0.75 | 1.80 |
| Village home, 200 events | 7 | 21,774 | 12.21 | 21.14 |
| Month view, 200 events | 3 | 90,318 | 13.18 | 20.84 |
| Calendar download, 200 events | 2 | 68,150 | 2.68 | 4.73 |
| Apex, 500 villages | 1 | 125,814 | 2.12 | 4.38 |
| Sitemap, 500 villages | 1 | 39,576 | 0.72 | 1.11 |
| Site Owner dashboard, 5 villages | 13 | 24,978 | 0.81 | 1.27 |
| Site Owner dashboard, 500 villages | 13 | 949,162 | 12.37 | 15.36 |

For reproduction, use separate fixtures. Give each published business a 190-character description and daily 00:00–23:59 hours. Place events on the same upcoming day of the current month. For dashboard tests create unowned villages and a signed-in Site Owner without the cover binding. Other rows are anonymous. Synthetic repeated text compresses unusually well. These are growth scenarios, not estimates of current traffic.

**Experiment in a disposable copy.** Reusing both London date formatters reduced median time for 500 Open now results from 43.00 to 7.81 ms (p95 8.96), the 200-event month from 13.18 to 3.01 ms and the corresponding home from 12.21 to 2.80 ms. Output lengths matched. Full semantic parity and deployed CPU need separate tests. No runtime changes were shipped.

**Browser checks.** Local Wrangler with seeded D1 and headless Edge at 320, 390, 768 and 1366 CSS pixels. Apex, village home, events, suggestion, signed-out management and village request pages all returned 200, with one main heading, no page-level horizontal overflow and no observed script or HTTP errors. Local load events ranged from 23 to 165 ms. These checks do not cover all interactions.

At 390px with 100 ms simulated latency, 1.6 Mbps download and 4× CPU slowdown, a single cold visit per host gave the following results. Both pages recorded zero layout shift during the observed load. Repeat visits reused the logo after revalidation.

| Page | Cold transfer in width sweep | Cold largest contentful paint | Cold load | Repeat load |
| --- | ---: | ---: | ---: | ---: |
| Apex | 506,517 B | 1.20 s | 2.81 s | 0.29 s |
| Village | 510,334 B | 0.62 s | 2.83 s | 0.30 s |

An 84 × 84 palette PNG generated in memory was 5,363 bytes. Substituting it in the browser gave cold transfers of about 109 KB and 113 KB. Browser interception changes network timing, so repeat with a real asset before claiming a speedup. No asset was replaced.

**Correctness checks.** 28 of 29 local smoke suites passed in the disposable checkout. The covers suite looked for the WebP decoder at a checkout-relative node_modules path while dependencies were in the parent project. It passed when rerun with the installed decoder from the project root. The combined run therefore had one setup failure. The navigation state issue in P07 is outside those assertions.

## Highest priority

- [ ] **P01 · Prove headroom.** Use [Workers metrics](https://developers.cloudflare.com/workers/observability/metrics-and-analytics/) and available invocation diagnostics for the exact UAT build. Separate CPU from wall time, cold starts and D1 latency. Record sample size, route, role, data volume, p50/p95/p99 CPU, peak and exceededCpu outcomes. Use isolated journeys if route breakdown is unavailable. Proposed targets are p95 ≤5 ms, p99 ≤7 ms, no observed request at or above 10 ms and no CPU errors. Include production-equivalent village routing, login, publishing, moderation, saves, RSS, ICS and upload paths. Report missing coverage explicitly. Use existing free facilities and omit identities, query strings and tokens.
- [ ] **P02 · Reuse date work.** In `src/worker/lib/dates.js:38,68`, construct fixed Intl formatters once after timezone initialisation. In `lib/profile.js:198–225` compute the current London date, weekday and minute once per request for all businesses. Never cache the current time across requests. Compare output for split hours, overrides, midnight, both clock changes and subsequent requests crossing closing time.
- [ ] **P03 · Bound directory work.** `routes/village.js:117–151` reads all published profiles even for a failed search. Apply cheap filters before parsing hours. Fetch only needed fields and page results in stable order via `lib/db.js`. Keep categories and pins independent of the current page. Apply Open now before final pagination, testing sparse matches beyond page one. Preserve literal search, archived exclusions, privacy and empty states. Measure rows read and returned at 5, 100 and 500 listings.
- [ ] **P04 · Bound calendar work.** `routes/village-events.js:30–61,107–157` and `lib/db.js:599` retrieve and format the entire month. Use compact day counts and a short upcoming list on home, with a paged agenda for busy days. Preserve working day anchors and full month access. Verify London day boundaries, identical start times, cancellations, organiser filters and both ICS outputs including UTF-8 line folding.
- [ ] **P05 · Check upload CPU separately.** `lib/cover-image.js:21` validates by decoding WebP. With 640 × 360 random RGB images encoded by Sharp, 35 runs per image including five warm-ups, local validation alone took median/p95 7.10/7.81 ms at 136 KB and 9.48/10.71 ms at 195 KB. Test complete authorised requests with real photos, noisy images and invalid files up to the existing limit. If necessary trial smaller client output dimensions with compatible validation for existing covers. Preserve full server decode, metadata rejection, permissions and budgets. Check cold startup of the decoder in `entry.js` separately.

## Page speed and correctness

- [ ] **P06 · Shrink the logo.** `routes/directory.js:112` and `routes/village.js:162` display a 409,608-byte PNG at 28 × 28. It accounts for about 80% of cold transfer on both hosts. Produce a small high-density derivative, retain explicit dimensions and check sharpness. Aim for ≤10 KB for the mark and ≤150 KB cold transfer on each seeded home. Keep the 90 KB WebP hero under review. Verify repeat caching and avoid shared caching of personal pages.
- [ ] **P07 · Keep filters when changing feed.** Reproduced with `/?open=1&q=abc` and a populated feed. `routes/village-content.js:34–42` preserves q but drops open from all feed and paging links. Carry the validated flag through. Test the checked box, results, Back and Clear filters. Check month navigation and directory submissions for other unintended resets.
- [ ] **P08 · Limit owner and discovery pages.** `routes/manage.js` renders large administrative sections even when collapsed. Load queues and registry pages on demand with server-rendered links and counts. Page the apex list in `routes/directory.js:44` as it grows. Verify a Site Owner can reach the last village, stale decisions remain safe and ordinary residents receive no admin data. Keep sitemap discovery complete.
- [ ] **P09 · Reduce database waits.** Trace the seven home statements and 13 dashboard statements separately. Inspect query plans and D1 rows read for listing counts, month ranges and the ranked feed in `lib/db.js:159` with long histories and deep pages. Compare batching or overlapping independent reads after access checks. Accept changes only with lower measured latency or reads, unchanged authorisation and consistent sort order. Avoid speculative indexes and extra writes.
- [ ] **P10 · Keep regression evidence.** Repeat the matrix on a quiet machine and UAT. Include slow mobile, enlarged text, authenticated dashboards, long names, dense feeds, covers and no JavaScript. Exercise search, paging, save, sign-in and form errors. Record interaction latency and layout shift as well as initial paint. Proposed field targets at the 75th percentile are LCP ≤2.5 s, INP ≤200 ms and CLS ≤0.1. Keep noisy timing comparisons outside pass/fail CI. Add deterministic checks for query growth, asset sizes and navigation state. Link focused PRs and smoke results here.
