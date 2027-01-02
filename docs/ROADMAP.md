# Village Hub release checklist

[Project dashboard](../project.md) · [Contributing](../CONTRIBUTING.md) · [Release runbook](DEPLOYMENT.md)

Use one focused PR per task. Link the PR and record test evidence when ticking an item. Use disposable data for reproductions.

## Inclusive design backlog

[Full UI and UX review, task list and beta test plan](UX-BACKLOG.md) · 20 December 2026. Schedule individual tasks during beta. Priorities indicate user impact, without committing a release.

- [ ] **First** — make text and controls easy to see, help people recover from mistakes and get them back to their task after sign-in (UX01–05).
- [ ] **Next** — test a familiar village feed, directory, listing pages, events and saved items with older and less confident users (UX06–12).
- [ ] **Then** — simplify publishing and moderation, apply the review criteria below and trial optional features (UX13–18).

## v0.19.0 - Accessibility and usability

The maintainer signed off [UAT revision 3ff25be](https://github.com/Village-hub/villagehub/actions/runs/52494621608) on 29 December 2026 for v0.19.0 on schema 0032 and approved production promotion. The [UX backlog](UX-BACKLOG.md) covers wider beta testing. The items below record the implementation scope.

- [x] **Reading and navigation (UX01-02)** Keep the focused skip link readable, enlarge listing claim targets and increase category count text (#213-214).
- [x] **Forms and errors (UX03, UX05)** Connect listing suggestion errors to inline corrections and retain safe entries (#215).
- [x] **Sign-in and return (UX04)** Let residents correct an invalid address while preserving the original task (#216).
- [x] **Feed, directory and saved items (UX06-08, UX11)** Restore filters and page numbers, target the original update and jump to a saved item (#217-219).
- [x] **GitHub contributor badge (#220)** Require a GitHub username in Manage > My account to request a badge. A different person with Site Owner access checks account control and a public Village Hub contribution. Approved badges stay hidden until the member chooses to show the label beside their display name on reviews. Let members hide the badge and Site Owners revoke it. Keep usernames private. The badge grants no permissions.

### Private milestones and useful next steps

Judge success by what neighbours can do, such as finding a new club or getting a local business listed. Give published work priority over counts. Keep recognition private by default and make any public credit optional and reversible. Avoid leaderboards, streaks, pressure to return and targets for time spent on the site.

- [x] **Local milestones ([#221](https://github.com/Village-hub/villagehub/pull/221)).** In My contributions, recognise a published review, a published business suggestion and a published group suggestion. Show progress in words and with a labelled progress bar. Count each category once while qualifying content is public. Keep private totals separate from the optional GitHub badge.
- [x] **Help someone get started.** Offer a link to local groups in My villages when a resident has joined an active village and has no saved items. Remember dismissal in this browser for a year.
- [x] **Show the result (#223).** Link published suggestions to their live pages before showing counts. Exclude unavailable pages.

### UAT sign-off

Use [Tideswell on UAT](https://uat.villagehub.uk/derbyshire/tideswell) and synthetic accounts only. The milestone and discovery plan is in #222.

- [ ] Use keyboard navigation, forced colours, 200% zoom and a narrow phone screen to search, filter and correct a form. Repeat the core tasks without JavaScript.
- [ ] Check focus visibility, non-colour current section cues, spacing, touch targets and persistent field labels. Check that error summaries link to corrections and keep safe entries. Review the inbox and replacement link instructions without sending email from UAT.
- [ ] Correct an invalid sign-in address and a rejected listing URL. Try an expired sign-in link, request another and resume the original task. Check that an external return address is rejected.
- [ ] Open an update on page two of the posts feed and a listing with multiple filters. Return using Back and the breadcrumb. Clear an empty search and check that Share omits filters.
- [ ] Check that the village feed follows announcements and pins without recent listing boxes. Check the green New badge on directory cards before 30 days and its absence after 30 days, including after edits.
- [ ] Join a village with a fresh account. In My villages follow Explore groups, then return and choose Hide tip on this browser. Reload to check it stays hidden. Save an item and use View saved items to find it again.
- [ ] Ask older and less confident residents to read an update, return to filtered results and retrieve a saved listing without prompting. Record where they needed help in the beta notes.
- [ ] Request a badge in My account. Check withdrawal, Site Owner approval, hidden default, opt-in on named reviews, hiding and revocation. Confirm that the username stays private, only Site Owners can approve their own badge and management access stays unchanged.
- [ ] Check milestones with two accounts. Try pending, published, edited, hidden and archived contributions. Confirm privacy, keyboard access and progress text with JavaScript disabled.
- [x] Smoke and deployment passed for 3ff25be with migration 0032 applied. Sign-off includes the 30-day New badge and simplified village page (#225). Individual participant checks remain open where evidence is outstanding.

## v0.23.0 - Easier browsing and accessible saved items

### Candidate review

Production remains on 0.22.0. Record the final [UAT revision and sign-off](DEPLOYMENT.md#v0230-release-checks) after the candidate deploys. Use synthetic accounts and leave delivery disabled.

- [ ] Follow Skip to content on the finder, village and Saved items. Open a place from filtered page two and return to its title. Try removing Open now from empty results. Print the filtered village guide and check that only public details appear.
- [ ] Save a search on an account with no other saved items. Broaden it, preview, cancel, then save a separate copy. Check both searches and the original new matches. Remove a muted favourite and use Undo within five minutes.
- [ ] Turn on Recently viewed, visit a listing and event, then check Clear, Turn off and sign-out in the same tab. Confirm withdrawn listings disappear on reopening the list.

Local evidence on 2 January 2027

- The disposable directory benchmark recorded 4, 57 and 2,549 rows read for the page query with 0, 8 and 500 listings respectively. The 500-listing fixture used 1,501 category reads and 501 pin reads separately.
- [Directory recovery](https://github.com/Village-hub/villagehub/pull/274) passed keyboard return at 320, 375, 768 and 1280 CSS pixels in Edge without JavaScript. [Touch target checks](https://github.com/Village-hub/villagehub/pull/275) covered the finder, village and Saved items at those widths with 100%, 150% and 200% text. The sampled standalone controls measured at least 44 by 44 CSS pixels.
- [Print guide](https://github.com/Village-hub/villagehub/pull/273) kept 33 entries intact over four A4 pages. [Skip link checks](https://github.com/Village-hub/villagehub/pull/276) covered normal and forced colours at 320 by 200 and 1280 by 800. The smaller viewport simulates reflow. Actual 400% browser zoom, physical phone, screen reader and beta tester checks remain open.

### Implementation checklist

Help people find a local place, recognise where they are and get back to what they saved. Start with [reading, focus and recovery](UX-BACKLOG.md#first--barriers-to-completing-a-task), then improve [everyday village journeys](UX-BACKLOG.md#next--everyday-village-journeys). Deliver each checklist item as a focused PR.

### 1. Village browsing and mobile layout

- [ ] **Make the next step clear.** On a village page, group the links to the directory, news and events under the village name. Show the current section with text or an underline as well as colour. Give visitors opening a listing or event directly a clear route back to its village. Keep the village and county visible when names are similar.
- [ ] **Improve readability and touch controls.** Review the finder, village directory and Saved items at phone width. Give headings, supporting text and actions consistent spacing. Use at least 1rem for task labels and 44 by 44 CSS pixel targets for standalone controls. Let long names wrap without pushing actions off screen. Keep secondary actions visually distinct from the main action.
- [ ] **Recover from empty results.** Keep the query, selected filters and result count together. When there are no local matches, offer a relevant next step such as removing the opening-time filter while keeping the category. Check that returning from a listing restores the filtered results and reading position.

### 2. Saved items and accessible feedback

- [ ] **Find every saved item.** Give favourites, events and searches consistent section links with counts, including when only searches exist. Show an empty message for the relevant section and a useful link to get started. Never tell a resident with saved searches that they have saved nothing.
- [ ] **Keep your place.** After removing a favourite or event, changing mute status or deleting a search, return to the affected section. Show a short, accessible confirmation. If the focused control disappears, put focus on the next useful item or the section heading. Keep private titles out of redirect URLs.
- [ ] **Make forms easier to correct.** Keep labels visible and give repeated controls distinct accessible names. Link the error summary to the affected field, explain the correction beside it and preserve safe entries. Verify the feedback is announced once with a screen reader, including after a full page reload.

### 3. Refine a saved search

For example, a resident looking for a dog-friendly cafe with parking can drop parking, preview matches and decide whether to save another search. Preserve the original and its new-match history.

- [ ] **Adjust filters.** Offer "Refine this search" on private results, including empty results. Open the existing form with the resident's current choices. Explain unavailable villages without revealing suspended names. Let the resident cancel and return without changing the search.
- [ ] **Preview matches.** Show the revised criteria and published matches before saving. Explain when there are no matches and offer a way to remove a filter. Preserve the draft when returning to the form. Use the existing directory rules for groups, opening times and facilities.
- [ ] **Save separately.** Make "Save as a new search" explicit. Show a useful next step for duplicates and the ten-search limit. Recheck the selected villages and matches on save. Double submission must create at most one copy. Keep editing in place, alerts and sharing private searches out of scope.

### 4. Everyday village tools

- [ ] **Recently viewed.** Offer an optional short list of public listings and events seen in this tab. Provide Clear and a way to turn it off. Exclude private URLs, filters and sign-in links. Clear on sign-out, avoid retaining withdrawn content and keep browsing usable without browser storage.
- [ ] **What's on today.** Link Today, Tomorrow and This weekend from the village homepage to the existing agenda filters. Check London midnight, clock changes, cancellations and days with no events. Avoid loading three agendas on the homepage.
- [ ] **Better listing cards.** Make location, opening status or next meeting and the page link easy to scan. Distinguish missing hours from closed. Use published information only and measure reads with a full page of results.
- [ ] **Report outdated details.** Make the existing Suggest a correction action easy to find beside listing details. Check keyboard access and provide a copyable contact address for people without a configured email app.
- [ ] **Personalised shortcuts.** Reuse the signed-in home links to My villages, Saved items and My weekend. Make them easy to reach from village pages on small screens without crowding public navigation. Keep individual choices private.
- [ ] **Undo removal.** Let a resident restore a just-removed favourite or saved event without JavaScript. Check account ownership and publication status again. Test a muted favourite, repeated Undo and an item withdrawn before restoration. Keep saved search deletion separate.
- [ ] **Print-friendly village guide.** Provide a printable directory and upcoming event list with village, date, venues and public contact details. Label the coverage of filtered or paginated results. Check A4 page breaks, monochrome output and absence of personal controls or private information.

### UAT and accessibility checks

- [ ] **Keyboard and contrast.** With JavaScript disabled, use the skip link, navigate forward and backward through filters and results, expand and close confirmations, and recover from a form error. Check focus is visible and unobscured in normal and forced colours. Target 4.5:1 contrast for ordinary text and 3:1 for large text, controls and focus indicators.
- [ ] **Visual and device review.** Compare before and after screenshots at 320px, 375px and desktop width. Test 200% text sizing and reflow at 400% browser zoom on a 1280px viewport. Check for clipped text, overlapping controls and horizontal scrolling. Record touch emulation, physical phone and screen-reader results separately, including any untested cases.
- [ ] **Resident walkthrough.** Ask a beta tester to find a place, return to the same results, locate a search on an account with no favourites or events, and broaden it without losing the original. Record where they hesitate or need help. Use synthetic data on UAT.

- [ ] Use two synthetic residents. Reject another resident's search ID. Keep filters out of public links and sign-in redirects. Use private, uncached pages and form posts without JavaScript.
- [x] [Private refinement](https://github.com/Village-hub/villagehub/pull/266) passed the local resident suite on 2 January. It covered empty results, one and five villages, suspension between preview and save, duplicates and a full account. Preview preserved both history fields. Saving a separate copy left the original reporting new matches. Check the Cancel journey manually on UAT.
- [ ] Run directory, village, event, resident and location smoke tests. Measure reads on disposable fixtures. Reuse existing search queries and schema 0037. Keep the hosting target at £0/month.

## v0.24.0 - Personalisation and sharing

Build on 0.23 beta feedback. Keep the default interface accessible and core journeys usable without JavaScript.

- [ ] **Accessibility preferences.** Trial larger text, stronger contrast and reduced motion. Respect device settings, explain where preferences are stored and offer a reset. Test zoom, forced colours and shared devices.
- [ ] **Home screen access.** Make it easy to add Village Hub to a phone's home screen. Test launch and fallback instructions on Android and iOS. Start from a public URL and keep private pages and sign-in responses out of persistent caches.
- [ ] **Share an event plan.** Let residents select public events and preview exactly what a signed-out recipient will see. Exclude personal notes, saved status and account identifiers. Check cancellation, withdrawal and native sharing or copy fallback.
- [ ] **Personalisation trials.** Use feedback on the 0.23 shortcuts and recently viewed list to choose one improvement, such as reordering shortcuts. Compare task completion with the default, test reset and avoid collecting browsing histories.

Check privacy, accessibility, D1 usage and the £0/month target before adopting each trial. No push notifications or paid services are planned.

## v0.22.0 - Resident controls and recovery

### UAT sign-off

The maintainer signed off [UAT 2d12759](https://github.com/Village-hub/villagehub/actions/runs/53142844648) on 1 January 2027 and approved [promotion #261](https://github.com/Village-hub/villagehub/pull/261). The [release checks](DEPLOYMENT.md#v0220-release-checks) used synthetic accounts. Both confirmations passed with JavaScript disabled in desktop Edge and touch emulation at 375px. At 320px the panels opened and closed without horizontal overflow. Physical devices and screen readers remain untested.

- [x] **Saved searches ([#253](https://github.com/Village-hub/villagehub/pull/253), [#257](https://github.com/Village-hub/villagehub/pull/257)).** Closing Delete preserved the search. Confirming removed only the selected search. The second search opened and saved events and favourites remained.
- [x] **Leaving a village ([#255](https://github.com/Village-hub/villagehub/pull/255)).** Checked the home warning, cancellation, other membership, retained saves and rejoining without restoring home. Local resident fixtures covered management roles and weekly email cancellation.
- [x] **Returning after sign-in ([#256](https://github.com/Village-hub/villagehub/pull/256)).** Signed-out visits returned to Saved items and My weekend without carrying private filters in sign-in links.
- [x] **GitHub availability ([#259](https://github.com/Village-hub/villagehub/pull/259)).** My contributions showed linking as unavailable on display-link UAT. Local fixtures covered configured OAuth. Live counts still need a consenting linked account in an OAuth-enabled environment.

### Operational follow-up

- [x] [Compared D1 reads and writes](PERFORMANCE.md#29-and-31-december-2026-usage) for 31 and 29 December by environment and recorded deployment times.
- [ ] Compare 1 January with 29 December after the UTC day ends. The calendar fix was live all day, but production changed from 0.21 to 0.22 at about 15:59 UTC. Check account-wide allowances separately.

## v0.21.0 - Beta follow-up

The maintainer signed off [UAT cbc2c50](https://github.com/Village-hub/villagehub/actions/runs/52936687902) on 31 December 2026 and approved [promotion #252](https://github.com/Village-hub/villagehub/pull/252) on schema 0037. Individual checks remain open where evidence is pending.

### UAT sign-off

Use the [release checks](DEPLOYMENT.md#v0210-release-checks) and synthetic accounts. Record the tested revision. Schema stays at 0037.

- [x] Combined #244 through #250 passed all 35 local smoke suites and the calendar, directory and challenge read benchmarks.
- [ ] On desktop and mobile, share a filtered village beside Join village. Confirm the shared link opens the public village without filters. Check sharing again after joining.
- [ ] In My weekend, filter by village and day. Check scheduled and cancelled counts, then show the whole weekend. Confirm saved plans and overlap warnings are intact.
- [ ] Mute and unmute a favourite. Check up to five updates per category and confirm another account cannot see them.

### First priority - keep D1 reads within the free tier

The [29 December investigation and local benchmark](PERFORMANCE.md#021-d1-calendar-reads) identified UAT and two calendar queries. The source of the traffic remains unconfirmed. Compare live usage after the changes reach UAT.

The 29 December 2026 alert reported 78% of the account's daily read allowance, about 3.9 million of 5 million rows. The window ended at 00:00 UTC on 30 December. The alert does not identify a database or establish that Village Hub caused the spike. [Cloudflare counts rows scanned](https://developers.cloudflare.com/d1/platform/pricing/) even when a query returns few results.

- [ ] **Identify the source.** Check [D1 metrics](https://developers.cloudflare.com/d1/observability/metrics-analytics/) for the affected account by database and UTC hour. Separate UAT, production and unrelated databases. Compare the alert day with a typical day and check current usage. If historical detail has expired, record the next representative window. Rank query patterns by total rows read and compare call counts with traffic, crawlers, probes, backups and deployments. Keep account identifiers and raw query values private.
- [ ] **Measure the busiest paths.** Extend [performance check P09](PERFORMANCE.md) with rows read per request and per day. Start with directory counts, village feeds and calendars, challenge totals, favourite updates and saved search comparisons. Include empty and busy villages. Use synthetic fixtures and SQLite query plans locally. Confirm actual D1 reads using aggregate metrics or sampled rows_read metadata without logging search terms or identities.
- [ ] **Reduce confirmed waste.** For the largest contributors, test targeted indexes, tighter filters and removal of repeated lookups. Compare reads, writes and latency before and after on the same data. Preserve immediate moderation, expiry and access checks. Keep personalised results out of shared caches.
- [x] **Protect availability.** [#240](https://github.com/Village-hub/villagehub/pull/240) added calendar read budgets. [#241](https://github.com/Village-hub/villagehub/pull/241) tested simulated quota failures during browsing, session verification and saving. The Worker reports temporary unavailability without replaying writes. Health stays independent of D1.
- [ ] **Review daily usage.** Run the [usage report](PERFORMANCE.md#read-the-daily-usage-report) for the first complete UTC day after #240. Compare both accounts with 29 December, including reads per Worker request. Check the 70% and 90% thresholds separately for reads and writes.
- [ ] **Release evidence.** Record the baseline and post-change totals by environment, the busiest measured day and remaining headroom. Aim for typical daily reads below 70% of the free allowance at comparable traffic. Investigate any shortfall before considering paid capacity. Keep the £0/month target.

### Resident experience

- [ ] **GitHub contribution counts.** In My contributions, verify display-link UAT shows Unavailable for unlinked accounts. Before production sign-off verify both GitHub OAuth settings and the apex callback in the deployment guide. With an authorised account, compare merged PRs, issues opened and other people's PRs reviewed against Village-hub/villagehub. Refresh twice without double counting. Check a linked account with no activity shows zero. Unlink and confirm the private count disappears independently of badge approval.

- [ ] **Help and privacy.** From Help, find My weekend, saved searches and favourite updates. Check the privacy notice explains what is saved and what happens after deleting a search. Find out how to withdraw or report a volunteer request.
- [ ] **Resident testing.** Use the [beta tasks](BETA.md#v0200-beta-checks) to identify the next usability fixes. Keep public recognition subject to the consent checks below.

## v0.20.0 - Local discovery and participation

The maintainer signed off [UAT revision 4ea8af0](https://github.com/Village-hub/villagehub/actions/runs/52592311306) on 30 December 2026 for v0.20.0 on schema 0037 and approved production promotion. [Production PR #238](https://github.com/Village-hub/villagehub/pull/238) merged the same tree into main at 15cc8a7. [Production verification](https://github.com/Village-hub/villagehub/actions/runs/52719543700) passed on schema 0037. Individual beta tasks remain open where no separate evidence was recorded. Use [Tideswell](https://uat.villagehub.uk/derbyshire/tideswell) and synthetic accounts only. Keep UAT email disabled.

### Plan the week

- [ ] **Changes to saved plans.** Show time and venue changes, cancellations and restorations for saved events on the resident homepage. Show the old and new details where available. Let residents dismiss an update. Never expose withdrawn content.
  - UAT check for 0033. With two synthetic accounts, save an event and change its time and venue. Compare the previous and new details. Dismiss the update, check the save remains and try a cancellation and restoration. Confirm the other account cannot see or dismiss the notice. Suspend the village or archive the organiser and check the notice disappears.
- [ ] **My weekend.** Combine events from joined villages in one Europe/London agenda. Filter by village and day, flag clashes between saved events and offer calendar export. Share individual public event links without exposing the private itinerary.
  - UAT check. Join two villages, save overlapping events and filter to one village. Check that the clash remains visible. Share a single event and open its link signed out. Download the weekend calendar and confirm it includes saved events across both villages and excludes cancelled events.
- [ ] **Follow favourites.** Show new posts, closures and upcoming events from favourite businesses and groups. Let residents mute a source without removing it from favourites.
  - UAT check for 0034. Save the same listing with two accounts. In Saved items, expand Updates from favourites and check post, closure and event links. Mute one account's updates, check the favourite remains and verify the second account still sees updates. Unmute and check updates return.

### Discover and contribute

- [ ] **Saved searches.** Reopen a directory search such as dog-friendly places with parking across chosen villages. Show new matches since the last visit and let residents delete searches.
  - UAT check for 0035. Filter by dog friendly and on-site parking, save across two villages and add a matching listing. Reopen from Saved items. Check that refreshing keeps the new match highlighted and reopening clears it. Verify another account cannot view the results. Delete the search.
- [ ] **Village challenges.** Pilot an optional monthly task chosen by a Village Owner, such as filling gaps in the clubs directory. Count distinct published additions, show aggregate progress and thank contributors privately. Avoid public rankings, visit streaks and rewards for high ratings.
  - UAT check for 0036. In Village admin, set a goal of two clubs. Check the progress bar above the village feed on mobile and desktop. Suggest a group as a resident and confirm it counts only after publication. Check the thank-you appears only for the submitter. Archive the group and check the total drops. Turn off the challenge and confirm the indicator disappears.
- [ ] **Ways to help.** Let approved groups post time-limited volunteering requests with a date, commitment and public contact route. Expire them automatically and support reporting.
  - UAT check for 0037. As a published group owner, post a request for today from Ways to help. Check the date, commitment and public link signed out. Preview the report email without sending it. Check a business owner cannot post and a Village Owner can withdraw a request. Confirm requests disappear after their date in London.

- [ ] **GitHub badges.** As a Site Owner, request a badge in My account and approve it in Site admin. Check the panel stays open, the approval is recorded and the badge stays hidden until you select Show badge. Verify a resident cannot approve a request and the username stays private.

### Release verification

- [x] The [UAT workflow](https://github.com/Village-hub/villagehub/actions/runs/52592311306) passed smoke and deployment for [#237](https://github.com/Village-hub/villagehub/pull/237). Health reported 0.20.0. Tideswell and Ways to help returned 200.
- [x] Sign-off and production approval recorded for 4ea8af0 in [#238](https://github.com/Village-hub/villagehub/pull/238).

### Beta checks

- [ ] **Optional local recognition.** Ask contributors and village groups whether a short thank-you on a published listing would help people connect. Trial only with agreement from both sides. Preview the exact display name, allow either side to remove it and keep contact details private. Make clear that suggesting a page gives no ownership or endorsement.

- [ ] Ask residents to spot a changed plan, find a new activity and complete a useful task. Record whether they succeeded unaided and what brought them back. Check empty villages, duplicate submissions, moderation, privacy and account deletion before wider rollout.

## v0.18.0 - Community management

The maintainer signed off [UAT revision 856a5ba](https://github.com/Village-hub/villagehub/actions/runs/52129676889) on 27 December 2026 for v0.18.0 on schema 0031. The [release record](https://github.com/Village-hub/villagehub/releases/tag/v0.18.0) identifies the production commit. Use synthetic data on UAT. Keep mail disabled there. Unchecked items remain useful for hands-on beta testing.

- [ ] Test onboarding, duplicate detection, publishing previews, unsaved edits and moderation on a small screen.
- [ ] Check regular group meetings, exceptions, cancellation notices, calendar subscriptions and printed agendas.
- [ ] Test owner confirmation, listing logos, recent changes and temporary closures. Check visibility after withdrawal, suspension and ownership changes.
- [ ] Rehearse optional digests without sending email. Check sign-up, opt-out and erasure.
- [x] Review [free-tier capacity and restore evidence](PERFORMANCE.md#018-free-tier-review) and [Facebook feasibility](DECISIONS.md#018-community-management).
- [ ] Check shortcuts with a village owner and a listing owner. Check the 30-day reminder, active closure badge, initial fallback and uploaded logo on a phone.
- [ ] Cancel one date, edit the title, check the meeting gap review and restore the date. Refresh a subscribed calendar and confirm only that date changed.
- [x] Recorded maintainer sign-off at 856a5ba. Keep live digest delivery off pending the [operator checks](DEPLOYMENT.md#v0180-release-checks).

Implementation covers versioning (#197), management and publishing (#198), meetings (#199), owner confirmations and closures (#200), logos (#201), release guidance (#202), resident digests (#203), Help (#204), restoration and schedule coverage (#205), directory badges and logos (#206) and dashboard and preview actions (#207), updated Help (#208) and green Share controls (#209). The [owner guide](VILLAGE-OWNERS.md) explains each workflow.

## v0.17.0 - Mobile usability and recovery

The maintainer signed off [UAT revision f3e272e](https://github.com/Village-hub/villagehub/actions/runs/52090110634) on 27 December 2026. The [release record](https://github.com/Village-hub/villagehub/releases/tag/v0.17.0) identifies the main commit. Unticked tasks remain useful for beta testing. No new migration, dependency or paid service. See the [mobile review](UX-BACKLOG.md#v017-mobile-review) and [release checks](DEPLOYMENT.md#v0170-release-checks).

| Change | Evidence | What to try on UAT |
|---|---|---|
| [#175](https://github.com/Village-hub/villagehub/pull/175) - Search and navigation | Edge viewport review and listing feed suite | Search SK17, then try a misspelling. Filter Tideswell by type and keyword. Remove one filter. Groups should ignore business hours. |
| [#176](https://github.com/Village-hub/villagehub/pull/176) - Village requests | Sign-in return and invalid county tests | Start signed out. Sign in from the request page before typing. Check the preview, then try an invalid address and correct it without losing the name. Use synthetic data. |
| [#177](https://github.com/Village-hub/villagehub/pull/177) - Event deletion | Event and recurrence suites | With JavaScript off, review a disposable series, check the affected dates and cancel. Confirm only a disposable occurrence. |
| [#178](https://github.com/Village-hub/villagehub/pull/178) - News, sharing and saves | Resident suite and browser sharing checks | Move through older and newer updates, copy a public link and open it signed out. Save an event and find it in Saved items. |

### Additional 0.17 sign-off tasks

See [county browsing and homepage cards](https://github.com/Village-hub/villagehub/pull/180), [facilities and public contacts](https://github.com/Village-hub/villagehub/pull/181), [events and previews](https://github.com/Village-hub/villagehub/pull/182), [Help and recovery](https://github.com/Village-hub/villagehub/pull/183) and [mobile fixes](https://github.com/Village-hub/villagehub/pull/184). The [expanded review](UX-BACKLOG.md#expanded-review) records the checks already run.

- [ ] Open [Counties](https://uat.villagehub.uk/counties) and Derbyshire. Match each name to its county on the homepage. Check that cards omit descriptions and printed URLs. Open a village to see its description.
- [ ] Combine two facilities, a category and a keyword. Remove one facility. Test a no-match search. Check a published number dials correctly and a private claim contact never appears.
- [ ] Choose Today, Tomorrow and This weekend from a village. Compare a one-off calendar download to the subscription. Open a post, event and listing from a copied URL. Check the preview title and image without sharing private query strings.
- [ ] Follow breadcrumbs from an event, group, post and listing. Check Help, RSS instructions, an expired sign-in link, an empty saved list and missing pages. Complete the [owner walkthrough](VILLAGE-OWNERS.md) on synthetic data.
- [ ] Check #186 and #187 on a new village and a populated one. Confirm the county and published count, including zero. Check that recent listings exclude pins, archived and pending entries.
- [ ] Check #188 and #189 signed out. Open Suggest a correction and check the reference without sending email. Compare split shifts, exceptions and next opening times against the published schedule.
- [ ] Check #190 and #191. Copy the village address from a filtered page and inspect the WhatsApp destination without sending. Follow each listing checklist link as an owner. Confirm the public page omits the checklist.
- [ ] Check the candidate on an actual phone, with keyboard only and with a screen reader. Record device, task and any blocker.
- [x] Recorded UAT sign-off above. #193 keeps village cards to name, county and count. #194 uses one Share button with a copy fallback.

## v0.16.0 - County paths for villages

Agreed on 21 December 2026 ([decision](DECISIONS.md)). Each village gets one address at `villagehub.uk/<county>/<village>`, for example `villagehub.uk/derbyshire/tideswell`. UAT uses county paths (#168, #169) and the dedicated [UAT hostname](https://uat.villagehub.uk/) (#170). Released on 23 December via [#174](https://github.com/Village-hub/villagehub/pull/174) at `d46b502`.

- [x] Protect both permanent branches, allow independent owner merges, require contributor review on UAT and restrict production promotions to organisation owners. See [deployment checks](DEPLOYMENT.md#production-delivery-from-main) and `scripts/smoke-production-deploy.mjs`.
- [x] Verified on UAT after #171. Village admin saved Tideswell at 53.28, -1.77 with SK17 and postcode search returned its card. HTTP /app.js redirected to HTTPS on both UAT and production.
- [x] Fix the county list in `src/worker/lib/counties.js`: the 48 ceremonial counties of England, the 8 preserved counties of Wales, the 33 historic counties of Scotland, such as Perthshire, Ayrshire and Inverness-shire, and the 6 counties of Northern Ireland, with Derry as most residents call it.
- [x] Tell two villages with the same name in one county apart by something nearby in the web address, such as `wootton-woodstock`. The request form says so when the address is taken, and the similar-name check sends the request to a Site Owner.
- [x] Add a county to `villages` and `village_requests` with additive migration 0027. A place is unique within its county and `villages.slug` stays the site-wide key. The request forms ask for a county and the similar-name check compares within it. A Site Owner sets the county of an existing village in Village admin (#171) or the registry.
- [x] Tested #167 and #171 on UAT. A second Tideswell in Cheshire was accepted, its duplicate was rejected and the registry refused a collision with Derbyshire. A Site Owner could change the county in the registry and Village admin.
- [x] Serve villages from paths on the main host, with one routing mode for production, UAT and local runs. County names come from the fixed list, so they cannot clash with routes such as `manage` and `api`. A village with no county yet is served at `/v/<slug>`, which redirects to the county address once one is set.
- [x] Update `villageHref` and every absolute link: emails, RSS, ICS, canonical and Open Graph tags and the sitemap.
- [x] Use a host-only session cookie. A session from before the change still works on the main host, and signing out clears it.
- [x] Switch every village to its new address with no redirect from the old subdomain. The wildcard DNS record was retired, so old village names normally do not resolve.
- [x] Removed wildcard DNS and Worker routing. Verified UAT and the production www redirect with a path and query.
- [ ] Give testers the [Tideswell link](https://villagehub.uk/derbyshire/tideswell).
- [x] Tested #168-171 on UAT. Signed in from Derbyshire Tideswell, checked village and home links, and published in an isolated Cheshire namesake. Checked RSS, the calendar feed and a single event download. Removed the post and event and suspended the test village.
- [x] Update the smoke suites that address villages by host, and the exit plan and deployment guide. The privacy notice needed no change.

### Follow-ups after v0.16.0

- [x] [#180](https://github.com/Village-hub/villagehub/pull/180) adds county pages and a county index. The location suite covers descriptions, active villages and suspension.
- [ ] Split the sitemap by county before it nears 50,000 addresses.

### Facebook Page feeds - backlog only

- [ ] Investigate an opt-in timeline for a business or club that uses a public Facebook Page. Compare [Meta's Page Plugin](https://developers.facebook.com/docs/plugins/page-plugin/) with an authorised import. Verify current support, permissions, review requirements, running cost and how an owner disconnects a Page. Keep this outside 0.17.
- [ ] Review privacy, accessibility, moderation, caching, attribution, edited or deleted posts and the content security policy first. Load no Meta content before the visitor chooses to see it. Keep a normal link and local updates usable without scripts, cookies or a Facebook login.
- [ ] Keep Facebook Groups link-only. [Meta retired the Groups API](https://developers.facebook.com/docs/graph-api/changelog/version19.0/). Do not scrape groups or import private content.

## v0.15.0 — Resident reviews and contributions

Signed off on UAT on 21 December 2026 at `ca3650b`. [Released through #162](https://github.com/Village-hub/villagehub/releases/tag/v0.15.0) after #160 stopped before migrations. Boxes left open below were not recorded individually at sign-off. Carry any that still matter into the beta checks.

### Finding a village and signing in

[PR #157](https://github.com/Village-hub/villagehub/pull/157) · The final code change for v0.15.0. [PR #158](https://github.com/Village-hub/villagehub/pull/158) shares agent guidance between Codex and Claude Code. Apply migration 0026 before the Worker. Local evidence is the full smoke run on Node 24, including `node scripts/smoke-location.mjs`. [PR #156](https://github.com/Village-hub/villagehub/pull/156) replaced long dashes with plain hyphens in site code, tests and seed data.

- [x] Search the directory by village name or postcode district. List nearer villages first while browsing when the host reports a rough location, without storing it.
- [x] Offer Find My Village to signed-in accounts that belong to no village. Choosing a village joins it and makes it home through resident membership.
- [x] Show a person icon on the main page when signed in, with the display name, Manage and Sign out. Never show the email address there.
- [x] Send a sign-in with no claim or task to the display name field in Manage until the account has a name. Start the main Manage panels open.
- [x] Create a signed-in person's requested village straight away and make them its Village Owner. Keep Site Owner review when a similar village exists, the requester is not signed in, or the account already created a village that day.
- [ ] On UAT, set Tideswell's postcode district and centre point as a Site Owner. Search by a full postcode, by `SK17` and by name. Check a postcode with no village shows the hint.
- [ ] On UAT, sign in with a new address. Check it lands on the display name field, the account menu shows the name after saving, and the menu closes on a click elsewhere and on Escape. Repeat without JavaScript.
- [ ] On UAT, use Find My Village to choose, change and remove a home village. Check My villages agrees and no management role is granted.
- [ ] On UAT, request a new village while signed in and check it opens at once with its starter categories and one owner. Request a lookalike name and a second village the same day, and check both wait in Site administration. Request one signed out and check it waits too.
- [ ] Check the Manage panels start open, a closed panel stays closed in that tab and a link to a panel still opens it.

### Easier everyday tasks

[PR #145](https://github.com/Village-hub/villagehub/pull/145) · Implemented larger text and controls, clearer back links, passwordless sign-in guidance, task-specific sign-in returns and linked form errors. Local Edge checks covered eight pages at 320–1366px, keyboard focus and forced colours. UAT confirmed the listing save return, expired-link recovery, visible village search label and retained listing and village-request entries. Complete the following user checks before sign-off.

- [ ] Check larger text, 44px controls, keyboard focus and visible search labels on a phone and at 200% zoom. Try the links back to the directory and calendar.
- [ ] Test sign-in from a review, saved item and event. Check the wrong-address and expired-link paths and confirm that joining returns to the review without granting management access.
- [ ] Check that listing and village request errors link back to the problem and preserve the information entered. Repeat without JavaScript.

### Village directory

- [ ] Verify directory star ratings against published reviews, including hidden and removed ratings. Check paging beyond 24 results, listing contact and save actions, and the village news feed with long posts, sharing and event venues.

- [ ] Check the 44px sheep logo on desktop and mobile and the matching browser icons. Verify private Saved items from My villages, Manage and a saved listing or event, including removal and suspended villages.

- [ ] Verify visible filters, result counts and retention of **Businesses open now** across feed pages on UAT.
- [x] Measure the directory, calendar and cover uploads on UAT after [PR #146](https://github.com/Village-hub/villagehub/pull/146). The [large-village CPU test](PERFORMANCE.md#uat-scale-test--0150) found requests over 10 ms.
- [x] Move directory pagination to D1, bound calendar work, batch listing reads and reduce cover decode size (#148 and #149). [Retested on UAT](PERFORMANCE.md#uat-retest--2503f52).
- [x] Batch sign-in checks, restore 640 × 360 covers and reduce homepage startup work (#150–152). [UAT results](PERFORMANCE.md#uat-retest--cb8e64c).
- [x] Investigate first requests separately from cover uploads (#153–154). [Results and remaining spikes](PERFORMANCE.md#uat-retest--9e2b2b5). Performance testing is paused for small-scale beta.
- [x] Move review navigation into Manage and place one Share control at the top of feed cards and listing pages (#155). Keep flagging separate from moderation.
- [x] Review village routing before wider rollout. Reviewed against a target of 100,000 villages. County paths replace subdomains in [v0.16.0](#v0160---county-paths-for-villages).

- [ ] On UAT, open an event from the phone agenda or desktop calendar. Check that Back to calendar restores the month, organiser and date filter. Try an empty month and add one event to a personal calendar.

### Reviews on business, club and community group pages

- [x] Let signed-in residents of the listing’s village leave a star rating and a short written review. Use a labelled one-to-five-star choice that works with a keyboard and screen reader. Check membership and listing visibility on the server.
- [x] Show the average rating and review count near the page title. Show “No reviews yet” until the first review. At the bottom, show the five latest published reviews, newest first, with author, stars, date and text. Page owners can flag reviews for independent Village Owner or Site Owner decisions.
- [x] Let residents update or remove their own review. An edit replaces the previous rating in the average. Support reporting and moderation. Exclude removed or hidden reviews from the score, count and feed. Test the sixth review, edits, removals and suspended villages.

[PR #138](https://github.com/Village-hub/villagehub/pull/138) · Apply migrations 0023 and 0024 before the Worker. Local evidence includes `node scripts/smoke-reviews.mjs`, keyboard submission without JavaScript at 320–1366px, upgraded local D1 export and SQLite restore. Verify signed-in reporting and the village moderation queue on UAT before release.

### My contributions

- [x] Show the signed-in user a private total for reviews, review edits, business suggestions, group suggestions and optional GitHub activity. Pending and published suggestions count once. Exclude rejected, removed and hidden content and suspended villages. Show pending suggestions by name and village.
- [x] Keep suggestion credit independent of ownership. Include new linked-village submissions, exclude refreshes and anonymous submissions. Count edits to visible reviews separately. Never backfill from ownership or moderation revisions. Remove private attribution on account deletion.
- [x] Use the My account display name for new and edited reviews. Require explicit consent for a public email fallback. Choosing a name replaces previously displayed emails. Apply 0025 before deploying this change.
- [x] Add voluntary GitHub verification, refresh and unlink. Replace the private snapshot of public merged pull requests, authored issues and distinct other people's pull requests reviewed. Never match by email or count commits separately.
- [ ] Verify [optional GitHub setup](DEPLOYMENT.md#optional-github-contribution-counts) with a test account before enabling it. Keep statistics private. Any future public sharing needs a separate decision.

[PR #138](https://github.com/Village-hub/villagehub/pull/138) · Migration 0024. Local evidence includes `node scripts/smoke-contributions.mjs`, simulated GitHub responses, a fresh and upgraded local D1 database, export and restore, and no-script Edge checks at 320–1366px.

## v0.14.0 — Easier business and group management

### Make it clear where you are and how to get back

- [ ] Give public pages a visible trail from **Village Hub** through the named village and its directory to the current business or group. Use real links that also work after opening a shared link directly.
- [ ] Distinguish **Manage** from the public page. Show the village, page name and current task while editing. Make it easy to return to **My businesses and groups**, view the public page or switch to another page without using the browser Back button.
- [ ] Carry that context into posts, events, claims and village administration. Return people to the relevant page after saving or cancelling. Keep links in the correct village on UAT and production.
- [ ] Test a resident finding a group and returning to its village, and an owner switching between two similarly named pages in different villages. Check direct links, signed-out views, keyboard focus, long names, narrow screens and 200% zoom.

### Make everyday tasks easy to find

- [ ] Use familiar Facebook conventions where they help. Give people a clear page name and cover, a visible **About** section, recent **Posts** and upcoming **Events**. Use plain words with icons, readable text, strong contrast and large, well-spaced controls. Keep essential actions visible without opening a menu or hovering.
- [ ] On **Manage**, show **My businesses and groups** prominently to owners. Show each page's name, village and status with **Manage page** and **View public page** side by side. Keep village administration separate. Give owners a **Manage page** shortcut on their public page.
- [ ] Test with older residents and owners who already use Facebook, on phones and computers. Without prompting, ask residents to find a phone number and the next meeting. Ask owners to change a category, update availability, replace a banner and check what visitors see. Record where people hesitate or need help, revise the wording or layout and repeat. Check keyboard use and 200% zoom.

### One management page per business or group

- [x] Let owners tick shared facilities and relevant business services, club activities or community options. Show only selected features on public pages.
- [ ] Put the existing editing tools together. Start with **Page details**, **Cover photo** and either **Opening hours** or **Meetings**. Let owners and co-owners edit the name, category, description, address, directions, public contacts, website, social links and other public details. Keep private claims, permissions and ownership changes separate.
- [ ] Show the page name and village throughout. Provide a public preview, clear **Save changes** and **Cancel** actions, and a confirmation saying whether changes are live or waiting for review. Keep entered values on errors and explain how to correct them beside the relevant field.
- [ ] Move cover upload, crop, description, replacement and removal into management. Show the existing banner there. Keep the public page for viewing, with no upload form. Retain removal for local Village Owners and Site Owners and record moderation actions. Check permissions on every request, including across villages and linked listings.
- [ ] Keep the existing [cover safeguards](IMAGES.md), including one 640 × 360 WebP up to 250 KB, publishing permission, alt text, independent validation and storage limits. Test mobile and keyboard editing, replacement, archive, deletion and recovery. Verify object backup and restore separately from D1.
- [ ] Check decoder CPU and memory with malformed and oversized files. Verify metadata removal, reporting, privacy, separate private buckets and usage monitoring against the £0 monthly target. Keep ordinary profile editing usable without JavaScript.

### Business availability

- [x] Let businesses choose **Regular opening hours**, **Call anytime** or **No fixed hours** without inventing a weekly schedule. Keep existing hours and by-arrangement entries editable. Apply the same choices to new submissions, edits, previews and profile completeness checks.
- [x] For **Call anytime**, show the public phone number as a tap-to-call link. If missing, ask for a public number or offer **No fixed hours**. Never use a private account or claim email. Calling availability does not imply a 24-hour opening or emergency service. Only scheduled opening hours qualify for **Open now**.

### Group meetings as recurring events

- [x] Replace the business hours prompt for groups with **Add a meeting**. Allow no regular meetings, one-off events and repeating meetings. Start with weekly, fortnightly and monthly patterns, including “first Tuesday of the month”. Capture start date, local times, venue and an optional end date.
- [ ] Show the next meeting on the group page and the same occurrences in village events, the calendar and calendar downloads. Keep UK local times across clock changes. Allow changing or cancelling one date or the series. Avoid duplicates and preserve saved events when other dates change.
- [ ] Preserve existing meeting information. Let owners preview and confirm conversion before publishing recurring events. Test groups with no schedule, skipped dates, hidden listings and suspended villages.

### Account display names

- [ ] Let users choose, edit or clear a display name in account settings. Trim, limit length and escape on output. Use “Member” when unset. Never derive names from email addresses.
- [ ] Replace email labels on village pages, dashboard greetings, post attribution and the new village review list. Keep email private for sign-in, account confirmation and restricted administration where required. Preserve explicitly published business contact details.
- [ ] Keep identity and permissions independent of names. Test duplicate names, existing accounts, malicious input, account erasure and missing names across pages and feeds.

### Automatic village approval and retrospective review

- [ ] Route both public and dashboard requests through verified sign-in. Confirm the village with the signed-in requester before publishing immediately. Never grant roles from an unverified contact field. Keep existing pending requests under manual review.
- [ ] Validate names and reserved or duplicate slugs, rate limit creation and atomically create the village, requester Village Owner role, audit entry and outstanding review. Keep listing moderation at `approve_all`. Joining as a resident remains separate.
- [ ] Add **New villages to review** to the Site Owner view of `/manage`. Show name, village link, requester, creation time and note. Offer **Mark reviewed** and **Suspend** with a reason. Record actor and time, preserve history and reuse Site Owner restoration.
- [ ] Test concurrent requests, replay, unauthorised actions, private requester details, suspension across hosts and discovery, and recovery. Verify reviewed villages leave the queue without changing their visibility.

## v0.13.0 — Resident membership and village layout

Includes [listing covers](IMAGES.md) with owner uploads and Village Owner or Site Owner removal. See [#120](https://github.com/Village-hub/villagehub/pull/120), [#121](https://github.com/Village-hub/villagehub/pull/121) and [#122](https://github.com/Village-hub/villagehub/pull/122).

**Primary goal:** A signed-in resident can make Tideswell their home village and keep up with other villages they join. The current “I'm a resident” answer records a preference only. Never enrol existing accounts automatically.

### Join and manage villages

- [ ] Offer **Join village** on each active village page. If sign-in is needed, return to that village to confirm. Joining takes effect immediately without owner approval. Repeated requests must not duplicate membership or inflate counts.
- [ ] Show joined villages on the dashboard, separate from management roles. Support multiple villages, one optional home village, switching home and leaving. Leaving the home village clears that choice. Keep other memberships and permissions intact.
- [ ] Show an aggregate resident count per village. Explain that it counts voluntary joins, not verified addresses. Keep identities, home choices and membership lists private. Never ask for proof of residence.
- [ ] Keep resident data separate from owner/editor grants and listing ownership. Joining alone confers no publishing, moderation or management permissions. Preserve public browsing without sign-in.
- [ ] Scope changes to the signed-in account. Reject joins to suspended villages, hide their updates and allow residents to leave. Update the privacy notice and remove personal membership and saved data on account deletion.

### Resident homepage

- [ ] Give signed-in residents a personalised homepage with their home village and recent public updates from joined villages. Identify the source village on each item and keep the full directory easy to reach. Preserve the existing homepage for visitors and accounts with no memberships.
- [ ] Let residents favourite businesses and clubs and save events privately. Provide remove controls and handle archived listings, cancelled events and suspended villages without exposing hidden content.
- [ ] Test two accounts across two villages, including repeat joins, home changes, leave/rejoin, permission denials, privacy and erasure. Verify users with existing management roles retain them after leaving as residents.

### Wider village directory

- [ ] On desktop, give the village page more usable width. Place the feed and calendar side by side. Put **Local businesses & groups** below both, spanning the full content width. Keep pinned links and announcements above the feed.
- [ ] Let each category use the full row for a responsive card grid. Aim for at least three cards per row where space allows. Keep summaries compact and link to full details. Preserve search, category, type and open-now filters.
- [ ] Check wide monitors, smaller laptops, tablets, phones and 200% zoom. Use long names, many listings and an empty feed. Compare cards visible per row with v0.12.0. Keep the calendar easy to reach on mobile, collapse to one column when needed and avoid horizontal scrolling.

Resident email notifications remain a later opt-in proposal. QR codes remain in the backlog.

## Workers performance and page speed

[Performance review, measurements and acceptance tests](PERFORMANCE.md) · 20 December 2026

- [ ] Verify Free plan CPU headroom on Cloudflare. Prioritise London date formatting, directory filtering, busy calendars and cover decoding (P01–P05).
- [ ] Reduce the 28px logo transfer, preserve filters during feed navigation and bound dashboard growth (P06–P08).
- [ ] Measure D1 reads and latency, then repeat browser and correctness checks on each affected route (P09–P10).

## Codebase maintainability

Keep the Worker easy to navigate as features grow, without adding frameworks or recurring costs:

- [x] **Split `src/worker/routes/village.js` into focused modules** — [PR #124](https://github.com/Village-hub/villagehub/pull/124) separates the 1,072-line file into `village.js` (dispatcher, home page and listing page), `village-events.js` (calendar, event pages, `.ics` feeds and event management), `village-content.js` (feed, RSS, `/submit`, group pages and feed posting) and `village-shared.js` (shared session, access and rendering helpers), with no circular imports or behaviour changes.
- [ ] **Consolidate remaining inline SQL into `src/worker/lib/db.js`** — move existing route-level queries out of `src/worker/routes/admin.js`, `src/worker/routes/manage.js` and the split `village*.js` modules into `lib/db.js` (in focused PRs) so database access stays behind one adapter as described in [EXIT_PLAN.md](../EXIT_PLAN.md).
- [ ] **Review cover-read caching during beta** — keep the publication/current-key checks and atomic D1 budget reservations documented in [IMAGES.md](IMAGES.md) for both environments, and decide whether edge caching or updated `Cache-Control` rules are needed before enabling covers broadly.

## v0.9.0 — Reliable listings and easier browsing

The reports below describe what was observed on v0.8.0. PR #65 improved validation feedback. The exact cause of the original failed edit remains unconfirmed.

### Release evidence

- [v0.9.0](https://github.com/Village-hub/villagehub/releases/tag/v0.9.0) shipped through #75. [CI passed](https://github.com/Village-hub/villagehub/actions/runs/49888168812) on signed-off UAT `c170426`. Main `db24d15` has the same tree. Production backup restored to scratch SQLite before migrations 0013 and 0014. Both hosts reported 0.9.0. Search, public listings, events, sign-in page and privacy returned HTTP 200.
- #68 local browser check with #72 at 360 and 1280 pixels used 36 extra listings, cleared filters, keyboard search and a signed-out business profile. #69 passed owner settings and profile checks. #70 validated local documentation links and test commands. #71 passed roles, organisations, onboarding and account deletion.
- #72 adds optional village content and requires migration `0014`. Local fresh setup, upgrade, restore and public content checks passed. #73 is a local image experiment with no public upload endpoint.
- Keep unverified checks open. Live email delivery, cross-host session and logout were not repeated during this deployment.

### Fix the Tideswell reports first

Merged into UAT at `29b633b`: #64 community files, #65 listing feedback and optional unclaimed suggestions, #66 sign-in returns and #67 homepage discovery. The combined local run passed directory, village, auth and organisation tests. Keep remaining browser and UAT checks open until verified.

- [ ] **Opening hours.** Reproduce The Lounge edit as both a village manager and a listing owner. Trace submitted values through validation, storage, moderation and rendering. Reload the editor and signed-out profile. Confirm approved changes persist, pending edits are explained and the open-now indicator follows UK time.
- [ ] **Website links.** Compare The Lounge (business) with Library of Things (group). Test adding, editing and clearing a website on both types. Check the saved URL and the public link destination after reload. Explain rejected URLs and preserve other form fields.
- [ ] **Unclaimed listings.** Investigate why Library of Things lacks the expected unclaimed label. Compare owner-created listings with signed-in suggestions. Check the primary owner and co-owner records before proposing a correction. Show the label and claim action when no owner exists. Preserve last-owner protections and keep claim contacts private.
- [ ] **Return after sign-in.** A visitor signing in from the directory returns to the homepage. Someone signing in from a village returns to that village. Preserve explicit claim and management journeys. Test emailed links, shared sessions, logout and safe fallback for invalid or external destinations.

### Make the village directory useful at scale

- [x] **Compact directory.** Group listings by category and provide search and business/group filters. Show only name, category, short summary and relevant status on cards. Link to full details. Check uncategorised entries, empty results and a busy village on mobile. Exclude pending, archived and other villages’ records.
- [ ] **Business and group pages.** Match the village design. Put full descriptions, hours or meeting times, public contact links, website, events and claim actions on detail pages. Check both listing types and standalone group pages without signing in.
- [ ] **Social links.** Add a Facebook icon with accessible text to the village group link. Let owners save, change and remove Instagram links for villages, businesses and groups. Validate hosts on input and display. Omit empty links and avoid third-party embeds.
- [ ] **Homepage discovery.** On a small monitor, make the village directory or a clear jump link visible before scrolling. Submit search by keyboard or button and land on the results or empty state below the sticky header. Check without JavaScript.
- [ ] **Hero image.** Compress the 1,278,222-byte village illustration. Compare transferred bytes and visual quality on phone and desktop. Check both homepage and village banner for cropping and layout shifts.
- [ ] **Management and customisation.** Separate personal settings from village administration. Make adding an unclaimed business easy to find. Add village descriptions, welcome text and local resources. Check navigation, keyboard access and touch layouts across public pages and management.

### Make contributing easier

- [x] **Shorten the entry points.** Keep setup and first steps in the README. Replace duplicated role and smoke-test prose with links to a single role table and testing guide. Keep the project dashboard brief, move the Decision Log to a separate file and repair inbound links.
- [ ] **Community files.** Add SECURITY.md with a working private reporting route, a code of conduct with a reporting contact, bug and feature issue templates, and a PR template covering tests, privacy, migrations and documentation. Check the forms from a contributor’s perspective.

## v0.10.0 — Operations and beta readiness

Use the [Tideswell beta guide](BETA.md) after v0.10.0 ships. This release prepares for feedback. The formal launch remains deferred.

### Deployment and diagnostics

UAT includes CI reporting, private diagnostics, beta guidance, feed privacy, gated UAT delivery, monitoring configuration and contact settings (#76–82). Verify deployed behaviour separately before marking operational items complete.

- [ ] **Report all test failures before deployment automation.** Remove the first-failure break in the CI smoke loop. Continue independent cases within suites, preserve sequential fixture isolation and identify dependent checks skipped after setup failures. Summarise every failure and exit unsuccessfully if any failed. Demonstrate two failures and a later passing test. Redact tokens and personal data from diagnostics.
- [ ] **Cloudflare observability.** Enable and verify Worker logs and metrics separately in UAT and production. Track errors, latency, database and mail failures. Test alert delivery and document triage, retention and cost limits. Exclude magic links, cookies, personal addresses and request bodies.
- [ ] **GitHub to UAT.** Run tests on PRs targeting the permanent `uat` branch. After merge, automatically deploy the tested revision to the UAT Worker and check health and a database-backed page. Keep deployment secrets away from untrusted PR code.
- [ ] **GitHub to production.** Test promotion PRs into `main`. After UAT sign-off, merge and explicit production approval, automatically deploy the approved main commit using protected production credentials. Verify account, D1, backup, migrations, both hosts and public listings. Record the revision, tag and release notes. Rehearse rollback and prove failed checks block deployment.

### Support and beta checks

- [ ] **Domain contact.** Inbound delivery to `contact@villagehub.uk` and a threaded Brevo reply passed. Routine replies use Proton. Check a second alias and confirm the new footer and privacy notice after promotion.
- [ ] **Ownership and notifications.** Production sends review alerts to village owners, falling back to site owners for vacancies. The first pending listing or claim in each UTC hour triggers a separate alert for that queue. Later requests remain in Manage without another reminder that hour. Listing owners and selected claimants receive decisions individually. Delivery failures leave decisions intact. UAT sends no mail. When ownership is assigned, other pending claimants receive separate closure notices without owner details. Test invitations, transfer and competing claims on isolated fixtures before sign-off.
- [ ] **Documentation audit.** Review every tracked guide, including README, project plan, CONTRIBUTING, community files, examples, deployment, preproduction and exit plans. Reconcile commands, permissions, branch rules and automation with current code. Have a new contributor follow the instructions from a clean checkout and check links.
- [ ] **Beta rehearsal.** Check SEO and social previews, accessibility, performance, security, feed author email exposure, privacy and ICO decisions. Restore a backup in scratch storage. Verify real sign-in, logout across hosts, moderation and recovery. Record risks and who handles feedback.

## After v0.10.0 — Tideswell beta

- [ ] Add accurate, unclaimed local business listings and verify their public pages on mobile and desktop.
- [ ] Invite friends to try discovery, sign-in and suggestions. Collect feedback in person and record anonymised issues.

## v0.11.0 and later 0.x releases — Active beta

- [ ] Prioritise feedback, ship improvements through UAT and ask participants to retest. Repeat as needed.
- [ ] Review outstanding issues, listing accuracy, support and recovery with the maintainer.

### v0.11.0 candidate checks

- [ ] Run the [beta rehearsal](BETA.md) after merging profile hours and directions (#104), linked organisations (#105), UAT paths (#106), event preview and discovery (#107) and public sharing (#108).
- [ ] Record the exact UAT commit and migration 0017. Confirm the production backup and migration plan before promotion.

### Later backlog

- Village hero uploads, directory thumbnails, galleries and images in feed posts and events.
- A separate village forum needs a moderation plan. Keep public feeds limited to authorised publishers.

## v1.0.0 — Deferred until after beta

- [ ] Record the beta outcome and resolve launch blockers. Obtain separate launch approval before tagging v1.0.0 or making a public announcement.
