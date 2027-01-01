# Workers performance and page speed backlog

## 0.21 monthly challenge reads

Run `node scripts/measure-challenge-reads.mjs` for the local query plan and read budget. Two villages each have 0, 8 or 500 new listings. In non-empty cases the selected village also has an older duplicate with different spacing and case. It prevents one new entry from counting towards the goal.

| New listings per village | Visitor reads | Signed-in reads |
| --- | ---: | ---: |
| 0 | 2 | 2 |
| 8 | 20 | 21 |
| 500 | 1,004 | 1,005 |

Only active challenges request progress. At 500 new listings, 100 signed-in progress queries would read 100,500 rows, excluding other page queries. Check actual query frequency before adding an index. Filtering out older records before grouping would let duplicates advance the goal.

## 0.21 directory and feed reads

Run `node scripts/measure-directory-reads.mjs` for an isolated D1 check with 0, 8 and 500 published listings. Each listing has one post, the same category and the dog-friendly facility. The table shows local rows read for individual statements, excluding unrelated page sections.

| Statement | 8 before | 8 after | 500 before | 500 after |
| --- | ---: | ---: | ---: | ---: |
| First directory page, up to 24 results | 65 | 57 | 3,049 | 2,549 |
| Saved search for dog-friendly listings | 40 | 16 | 2,500 | 1,000 |
| Posts tab, up to 11 results | 50 | 24 | 3,002 | 1,500 |
| Mixed feed with no events | 50 | 50 | 3,002 | 3,002 |

A second fixture gives one favourite listing 0, 8 or 500 posts and an equal number of upcoming events. Limiting each category to five eligible updates before combining them changed reads from 11 to 12, 103 to 65 and 4,039 to 1,049 respectively. The unchanged mixed village feed read 3, 99 and 6,003 rows. Early limits increased reads on small feeds in local trials.

The directory keeps a temporary table for opening hours only when that filter is active. Saved searches skip the separate paging table. The posts tab skips ranking by future and past activity. The mixed feed still needs that ordering. Category counts and pins are measured separately. Compare these local results with actual query insights after deployment.

## 0.21 D1 calendar reads

### Read the daily usage report

For a before and after comparison, append the earlier baseline date. For example, run `node scripts/d1-usage.mjs uat 2026-12-31 2026-12-29` after 31 December ends in UTC. Repeat separately with production credentials and the production environment. Both days must be complete. The report shows each day's headroom and subtracts the baseline from the later day. A negative `readsPerRequestPercent` means fewer reads per Worker request. It is null if either day has no requests or baseline reads are zero.

Run `node scripts/d1-usage.mjs uat YYYY-MM-DD` or `node scripts/d1-usage.mjs production YYYY-MM-DD` from the repository root. Use the selected account's analytics read token in `CLOUDFLARE_API_TOKEN` in a private shell. For production also set the verified `PRODUCTION_ACCOUNT_ID` and `PRODUCTION_DATABASE_ID`. Keep credentials separate. The command requests [aggregate Cloudflare analytics](https://developers.cloudflare.com/d1/observability/metrics-analytics/) without executing D1 queries or writing data.

Use a complete UTC day for comparisons. Today is marked partial and recent analytics may lag. The account totals cover all its databases. The Village Hub ratio divides the selected database's reads by requests to its application Worker, including requests that never touch D1. This is a traffic comparison, not a per-route measurement. Missing data fails the report.

The report checks [free plan limits](https://developers.cloudflare.com/d1/platform/pricing/) for reads and writes separately. At 70% review hourly traffic and expensive queries. At 90% pause nonessential load tests and investigate before running more. At the limit check a database-backed page separately from Worker health. The report runs on demand and sends no alerts.

### 31 December 2026 deployment times

The successful deployment logs show when Wrangler reported each Worker upload. Traffic may have switched slightly later.

| UTC | Environment | Revision | Change |
| --- | --- | --- | --- |
| 09:06:19 | UAT | [24eeedc](https://github.com/Village-hub/villagehub/actions/runs/52935109866) | Includes activity and challenge read changes |
| 09:12:58 | UAT | [cbc2c50](https://github.com/Village-hub/villagehub/actions/runs/52936687902) | 0.21 release candidate |
| 09:30:28 | Production | [e7e6728](https://github.com/Village-hub/villagehub/actions/runs/52939108297) | 0.21 promotion |
| 09:58:21 | UAT | [8849aaf](https://github.com/Village-hub/villagehub/actions/runs/52942175997) | Includes saved search deletion confirmation |

### 29 and 31 December 2026 usage

Cloudflare dashboard figures checked on 1 January 2027 for complete UTC days. Each row pairs the D1 database with its bound application Worker. Counts are rounded and exclude other databases and the UAT host proxy.

| Environment | December UTC | Rows read | Rows written | Worker invocations | Reads per invocation |
| --- | --- | ---: | ---: | ---: | ---: |
| UAT | 29 | 4,590,000 | 33 | 47,160 | 97.3 |
| UAT | 31 | 2,540 | 0 | 532 | 4.8 |
| Production | 29 | 197,320 | 8 | 1,800 | 109.6 |
| Production | 31 | 4,870 | 0 | 382 | 12.7 |

The UAT baseline now shows 4.59 million reads, compared with 4.53 million in the earlier check below. That database alone used about 92% of the daily account read allowance. On 31 December each database used less than 0.1% of its account's read allowance. Writes stayed below 0.1% on both days. Check account totals separately.

Reads per invocation fell by about 95% on UAT and 88% on production. Traffic also fell sharply and both environments ran multiple revisions on 31 December. These figures cannot isolate the effect of the calendar changes.

The [0.22 production upload](https://github.com/Village-hub/villagehub/actions/runs/53161594462) completed at 15:59:05 UTC on 1 January 2027. Production had no complete UTC day exclusively on 0.21. Compare 1 January with 29 December as the first complete day with the calendar fix and label it as mixed.

### Baseline and local checks

On 29 December 2026 UTC the alert came from UAT. Cloudflare D1 Analytics reported 4.53 million rows read on UAT against 0.20 million on production. UAT recorded 115,000 to 232,000 reads each hour. This was sustained traffic. The analytics do not identify the caller. UAT had about 47,000 Worker requests compared with 1,800 on production.

The two largest [D1 query insights](https://developers.cloudflare.com/d1/observability/metrics-analytics/) groups were calendar day counts (2.55 million rows read) and organiser choices (0.97 million). Together they account for about 78% of UAT reads. These were also the top two on production. Query insights and database totals are separate aggregates. Treat attribution as approximate.

Run `node scripts/measure-calendar-reads.mjs` with Node 24 and the locked Wrangler version. The disposable fixture has eight or 500 published listings, four organisers when events exist, and one month of hourly events. The table shows local D1 rows read per statement with eight listings.

| Events | Day counts before | Day counts after | Organisers before | Organisers after |
| ---: | ---: | ---: | ---: | ---: |
| 0 | 194 | 2 | 9 | 9 |
| 12 | 216 | 24 | 24 | 16 |
| 500 | 1,192 | 1,000 | 512 | 16 |

One indexed month range replaces the generated day table. Bound London midnights preserve daylight saving changes. Organiser choices check for the first matching event using the existing listing index. With 500 listings and 500 events the organiser query dropped from 1,004 reads to 508. UAT also asks cooperative crawlers to stay out. This provides no access control.

After deployment compare a full UTC day with the baseline by environment, normalising for traffic and checking both queries. Check the hourly profile, writes, latency and daily headroom. Local measurements are not a forecast of live savings.

[Release checklist](ROADMAP.md) · [Baseline deployment 1429dc1](https://github.com/Village-hub/villagehub/actions/runs/50690554092) · 20 December 2026

**The large-village test missed the CPU target.** [Cloudflare’s Workers limits](https://developers.cloudflare.com/workers/platform/limits/#cpu-time) specify 10 ms of CPU time per HTTP request. Occasional overruns can succeed. Time waiting for database or network responses is excluded.

## UAT retest · 9e2b2b5

**Testing paused for small-scale beta.** [#153](https://github.com/Village-hub/villagehub/pull/153) combined the anonymous homepage reads and checked the signed account ID at upload admission and publication. [#154](https://github.com/Village-hub/villagehub/pull/154) batched write reservations and audited removals. The [last measured deployment](https://github.com/Village-hub/villagehub/actions/runs/50786118158) used schema 0025, Worker 580871d3-afdb-4c47-8afe-ce517a0e4f04. The UI changes in #155 came later.

### First requests

With #153, 111 large-village requests peaked at 7 ms. In three smaller-calendar comparisons (40 requests each), the first route was calendar, home and Open now for 5, 100 and 500 businesses respectively. Those first requests took 10, 6 and 3 ms. The spike can occur on a different first route. Neither isolate state nor the cause was established.

With #154, the fixture setup was interrupted and the run resumed against the same verified 500 businesses, 1,000 reviews, 100 events and 50 initial posts. The 111 completed requests all matched their expected HTTP outcomes and traces. The first measured homepage reached 10 ms. All remaining requests took at most 5 ms.

| CPU ms | n | p50 | p95 | Peak |
|---|---:|---:|---:|---:|
| Home | 20 | 1 | 3 | 10 |
| Open now | 20 | 2 | 4 | 5 |
| Calendar | 20 | 1 | 3 | 4 |
| Empty search | 20 | 1 | 2 | 3 |
| Signed-in home | 5 | 2 | 3 | 3 |
| Last page | 5 | 2 | 3 | 3 |

### Uploads and removals

Two #153 cover runs peaked at 14 ms for uploads and 12 ms for removal. Two #154 runs produced 38 of 42 traces, missing one login, one simple upload and two reads. The 640 × 360 village photo took 2 and 5 ms. Two high-entropy uploads reached 12 and 14 ms on the repeat. The other measured uploads took at most 9 ms. Removal peaked at 7 ms. Full validation stayed enabled. All 12 final downloads matched their submitted WebP bytes, invalid uploads returned 400 and temporary data was removed.

Across the final 153 completed requests, 146 of 149 available traces were below 10 ms. If testing resumes, compare first-hit behaviour across locations and isolate upload validation from storage costs. Do not infer capacity for 100,000 villages from a single-village fixture.

## UAT retest · cb8e64c

[UAT deployment](https://github.com/Village-hub/villagehub/actions/runs/50771293441) on schema 0025, Worker 11b64b0c-707e-4962-8966-3e8ef5fcddc3. The same large village and three lighter comparisons produced 231 matched CPU traces with the expected HTTP responses. Timing includes first hits with no warm-up. **Two first homepage requests still reached the limit or higher.** All other 229 requests in these runs took 7 ms or less.

| Large village, CPU ms | Requests | p50 | p95 | Peak |
|---|---:|---:|---:|---:|
| Home | 20 | 2 | 5 | 10 |
| Open now | 20 | 2 | 4 | 5 |
| Calendar | 20 | 2 | 3 | 4 |
| No matches | 20 | 2 | 3 | 4 |
| Signed-in home | 5 | 3 | 3 | 3 |
| Last page | 5 | 2 | 4 | 4 |

Requesting a link, opening confirmation and signing in took 3, 1 and 2 ms. The UAT display-link path does not test production email delivery. The three lighter comparisons peaked at 7, 14 and 5 ms with 5, 100 and 500 businesses respectively. The first homepage hit was 3 ms in that last comparison. Isolate state was unknown. A smaller bundle and fewer date and D1 operations did not reliably eliminate first-hit spikes.

### Cover quality and CPU

[PR #150](https://github.com/Village-hub/villagehub/pull/150) replaced Worker WASM decoding with Cloudflare Images and restored up to 640 × 360 and 250 KB. The full PNG validation result still produced a 10 ms first upload. [PR #151](https://github.com/Village-hub/villagehub/pull/151) reduced the disposable result to 16 × 9. Its first upload measured 9 ms. All five WebPs in each intermediate run were byte-identical on retrieval. [PR #152](https://github.com/Village-hub/villagehub/pull/152) reduced the uncompressed Worker bundle from 357 to 261 KiB.

Two upload runs on cb8e64c returned all 12 valid files byte-for-byte unchanged. Both invalid requests returned 400. CPU ms for the simple, noisy (60 and 85 quality), smaller noisy, repeated simple and village hero crops were 11/17/8/7/6/7 and 8/8/7/6/5/6. Byte comparison starts after client cropping and WebP compression. Both 640 × 360 hero crops were 28,810 bytes.

Of 273 completed test requests, 271 had matching traces. The first upload run lacked a verification trace and the second lacked a deletion trace. Four measured requests reached or exceeded 10 ms. Sign-in steps peaked at 7 ms among available traces. A separate rate-limited link request before the hourly reset was excluded. All temporary covers were deleted and D1 cleanup verified.

### Remaining checks

- [ ] Profile the first anonymous render and D1 calls independently. Compare across locations and record first hits separately from repeated requests. Avoid caching private data or delaying moderation.
- [ ] Profile upload admission, validation and storage independently. Repeat with ordinary photos and high-entropy images. Keep byte equality and server validation.
- [ ] Check production email CPU, account-wide Images usage and real phone photo quality before promotion. The 150 daily attempts allow at most 4,650 binding transformations per 31 UTC days for this application. Other usage shares the [account allowance](https://developers.cloudflare.com/images/pricing/).

## UAT retest · 2503f52

[Deployment](https://github.com/Village-hub/villagehub/actions/runs/50760575341) after [#148](https://github.com/Village-hub/villagehub/pull/148) and [#149](https://github.com/Village-hub/villagehub/pull/149), Worker 46ee9e67-e84b-4e71-9e09-3c329ee3f9f8, schema 0025. Same pacing and fixtures as the baseline below, with smaller valid uploads. All 244 traces matched. Five reached or exceeded 10 ms. All requests returned expected results. Cleanup verified in D1.

| Large village, CPU ms | Requests | p50 | p95 | Peak |
|---|---:|---:|---:|---:|
| Home | 20 | 2 | 4 | 13 |
| Open now | 20 | 2 | 4 | 4 |
| Calendar | 20 | 2 | 4 | 4 |
| No matches | 20 | 2 | 4 | 4 |
| Last page | 5 | 3 | 3 | 3 |
| Signed-in home | 5 | 3 | 5 | 5 |

The other 21 large-village requests peaked at 4 ms, including the first listing, moderation, saves and feeds. Only the first homepage hit exceeded budget in this 111-request run. In the 120 smaller-calendar requests the peaks were 11, 6 and 7 ms for 5, 100 and 500 businesses respectively. The 11 ms hit was also the first homepage request. Isolate startup was not independently measured.

The separate 13-request cover journey included a sign-in request at 11 ms. Five valid uploads took 18, 10, 7, 4 and 5 ms in order. The same simple image took 18 then 5 ms. Invalid input returned 400 at 7 ms and five deletions peaked at 6 ms. At this revision new WebP covers were limited to 192 × 108 and 22,000 bytes, down from 640 × 360. Existing covers remain unchanged. This changes the workload and can reduce sharpness. The intermediate 256 × 144 build also missed the target.

## UAT scale test · 0.15.0

Cloudflare Worker version `0e67e467-1c7a-4a9f-a612-cf2a4999ccc7`, schema 0025. Tagged requests on the isolated workers.dev preview were matched to live Worker traces. Requests ran sequentially about 1.2 seconds apart. Values are CPU milliseconds, including first hits, with nearest-rank percentiles. The first hit may reach an existing isolate. These sample sizes make p99 equal to the peak.

The temporary village had 500 published businesses, all open, two visible reviews each, 100 events in the current month and 50 initial posts. Each directory page displays at most 24 businesses. The last page showed 481–500. All 111 requests had the expected result. Thirteen reached or exceeded 10 ms. No trace reported `exceededCpu`.

| Journey | Requests | p50 | p95 | Peak | ≥10 ms |
|---|---:|---:|---:|---:|---:|
| Public village home | 20 | 6 | 9 | 19 | 1 |
| Public Open now | 20 | 7 | 10 | 10 | 3 |
| Public calendar | 20 | 7 | 11 | 15 | 4 |
| Public search with no match | 20 | 6 | 8 | 11 | 1 |
| Village Owner home | 5 | 7 | 17 | 17 | 1 |
| Village Owner last Open now page | 5 | 9 | 13 | 13 | 2 |
| RSS | 5 | 3 | 6 | 6 | 0 |
| Calendar download | 5 | 3 | 6 | 6 | 0 |

The other 11 requests tested a Village Owner journey. Requesting a link, confirming and signing in used 8, 3 and 4 ms. Sign-in returned to the intended listing. Opening it took 14 ms, saving took 4 ms, reopening took 7 ms and removing the favourite took 2 ms. Publishing took 6 ms. Hiding a review, checking the queue and restoring it used 5, 4 and 7 ms.

### Smaller calendar comparison

With five monthly events, 50 posts and two reviews per listing, the following figures show p50 / peak CPU in ms. Each cell represents ten requests, so p95 and p99 both equal the peak.

| Listings | Public home | Open now | Calendar | No-match search |
|---:|---:|---:|---:|---:|
| 5 | 2 / 7 | 2 / 4 | 3 / 6 | 2 / 7 |
| 100 | 4 / 16 | 6 / 8 | 5 / 11 | 4 / 6 |
| 500 | 3 / 10 | 3 / 5 | 2 / 4 | 2 / 4 |

Three of these 120 requests reached 10 ms or more, all on first hits. The runs varied even with the same event count. Use the larger-calendar result to prioritise work and repeat the measurements before assigning a causal share to each component.

### Cover uploads

A separate temporary listing-owner test captured 13 invocations. Requesting a link and signing in used 10 and 5 ms. An invalid file was rejected with HTTP 400 at 16 ms. Two solid-colour 640 × 360 WebPs took 18 and 14 ms. Noisy 640 × 360 WebPs of 130,498 and 175,074 bytes took 22 and 40 ms. One noisy 320 × 180 WebP took 9 ms. Five successful uploads and five deletions returned 204. Deletions used 2–3 ms. These are synthetic inputs and a single small upload cannot establish safe dimensions.

Across all three exercises, 22 of 244 traced requests reached or exceeded 10 ms. All returned expected HTTP statuses. No CPU termination was observed. Temporary villages, accounts, listings and covers were removed. Governance audit entries were retained.

### Follow-up before wider rollout

- [x] Apply directory filters and pagination in D1, bound homepage events and paginate agendas. Retest listing and signed-in paths.
- [ ] Profile first homepage and sign-in hits separately from repeated requests. Repeat across isolates.
- [ ] Profile upload authorisation and decoding separately. Keep full server validation, permission and metadata checks. Retest with ordinary photos and noisy images and check desktop sharpness before release.
- [ ] Repeat on the candidate build before release. This exercise measured paced requests on UAT. Production hostname routing, guaranteed cold starts, concurrency, browser paint times and individual D1 timings remain unverified.

## Earlier local measurements · 386e01f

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

## 0.18 free tier review

Reviewed 27 December 2026. These are plan ceilings and application controls. Check actual account usage in each dashboard before expanding the pilot.

| Resource | Free allowance | 0.18 control |
|---|---|---|
| [Workers](https://developers.cloudflare.com/workers/platform/limits/) | 100,000 requests/day and 10 ms CPU per HTTP request | Generate meetings only on review and confirmation. Process at most one digest per scheduled invocation. Watch CPU errors and cold requests. |
| [D1](https://developers.cloudflare.com/d1/platform/pricing/) | 5 million rows read and 100,000 written daily, 5 GB total, [500 MB per database](https://developers.cloudflare.com/d1/platform/limits/) | Index recent edits. A meeting action expands at most 28 days with two sessions per day. Check rows read, index writes and storage. |
| [Standard R2](https://developers.cloudflare.com/r2/pricing/) | 10 GB-month, 1 million Class A and 10 million Class B requests per month | Covers and logos share existing cumulative reservations of 5 GB, 500,000 writes and 5 million reads. Logo uploads are limited to 32 KB. Other account usage can consume the same allowance. |
| [Images](https://developers.cloudflare.com/images/pricing/) | 5,000 unique transformations per month | Shared limit of 150 upload attempts/day allows at most 4,650 validations in 31 days. Keep the remaining allowance for other uses. |
| [Brevo](https://help.brevo.com/hc/en-us/articles/208580669-FAQs-What-are-the-limits-of-the-Free-plan) | 300 sends/day | Up to 10 digest attempts on Monday. With 200 sign-in requests that leaves at most 90 for alerts and other sends. Check actual use and leave delivery disabled if headroom is uncertain. |

Local Edge review used synthetic accounts on seven management and calendar screens, five widths from 320 to 1366 CSS pixels and 100%, 150% and 200% text. No page overflow was observed with details open. Checked post preview, unsaved changes, print styles and focus. Physical devices and screen readers still need participant testing.

A local Wrangler sample with five warm requests per route measured median elapsed times of 8 ms for the homepage, 10 ms for Tideswell, 8 ms for upcoming events and 5 ms for sign-in. These include local I/O and do not measure deployed CPU. The earlier large-village CPU risk remains open.

The 0.18 rehearsal upgraded an isolated seeded local database from 0027 through 0031. A local D1 SQL export restored to plain SQLite. Integrity, foreign keys, Tideswell and listing ownership passed. This exercises the SQL recovery path only. It does not test production decryption or recovery of R2 objects.

Directory cards lazy-load the existing 32 KB maximum logo at 40 CSS pixels. Each visible logo can add a Worker request and a guarded object read. Missing logos use a text initial with no image request. Watch Worker, D1 and R2 usage during beta and revert to initials if traffic approaches the shared allowance. No image transformation runs on card views.

The final 0.18 local Edge rehearsal used a disposable signed-in account at 320, 375, 568, 768 and 1366 CSS pixels with 100%, 150% and 200% text. Ten pages, including the weekly preview and expanded event controls, had no horizontal page overflow. Keyboard restoration produced a confirmed calendar download. This does not cover physical devices or screen reader output.

On 27 December 2026 the release rehearsal verified the encrypted production snapshot from 10:15 UTC in memory. No event titles matched the legacy cancellation prefix. Applying 0028 through 0031 to the restored copy passed SQLite integrity and foreign key checks. The release workflow still takes a fresh encrypted backup before changing production.
