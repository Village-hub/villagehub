# Tideswell beta

Village Hub is already publicly readable. Invite a small group of friends to try the live site. Invitations identify who we ask for feedback. They do not restrict who can see listings or posts.

## v0.20.0 beta checks

Ask a resident to find an activity this weekend, save a search for a place with parking and explain who can see the results. Check whether they can mute a favourite and find a volunteering request using Help. Record where they needed assistance. Leave names, emails and sign-in links out of feedback.

Use synthetic accounts and listings on UAT for publishing, moderation and account deletion. Preview a report email without sending it. Keep weekly delivery disabled.

## v0.18.0 beta checks

Use the [signed-off checklist](ROADMAP.md#v0180---community-management). Ask participants to spot a temporary closure and find a restored meeting. Keep subscription tests on UAT. Production weekly emails remain disabled.

Use synthetic UAT identities and the [owner guide](VILLAGE-OWNERS.md). Search for a business with punctuation removed. Check a duplicate and a genuinely different organisation. Test a pending decision on a phone. Ask a second person to find the weekly schedule and explain what will be published before confirming it.

In Manage, open **My villages and saved items**. Join a test village first. Preview the weekly email, subscribe and stop. Only the selected account should see its choice. Verify that leaving clears the subscription. UAT never sends the digest. Record keyboard, screen reader and real device findings separately.

## v0.17.0 beta checks

Use the [UAT task list](ROADMAP.md#v0170---mobile-usability-and-recovery) with isolated test data. Keep the public beta on production. After promotion, ask participants to find a group, remove a search filter and find a saved event. Ask what they expect others can see. Avoid recording email addresses and sign-in links.

For an owner rehearsal, use [First steps for village owners](VILLAGE-OWNERS.md). Test the county card while signed out. Ask a resident to find a dog-friendly place with parking and subscribe to events. Record whether they distinguish saving, downloading and subscribing. Do not send test links to social networks.

## v0.13.0 candidate rehearsal

Confirm migration 0020 is present before testing the new Worker. Start with an existing account that chose “I'm a resident”. It should have no automatic joins. Check that signing in from a village page returns there and still requires an explicit join.

- [ ] Join two villages. Switch home and check source links on the personalised homepage. Leave the home village and verify that its updates disappear.
- [ ] Save a business, a group and an event. Remove one from Manage. Check the others survive leaving a village. Test account deletion with a disposable identity.
- [ ] Check the public count and confirm another resident cannot see any names or saved items. Try posting as a resident. Check an owner keeps management access after leaving.
- [ ] Run `node scripts/smoke-residents.mjs` against the disposable in-memory fixture. Record the integrated UAT commit and the result of the visual checks below.

Use synthetic accounts in UAT once the features land. Follow the [resident and layout checklist](ROADMAP.md#v0130--resident-membership-and-village-layout). Ask testers to join two villages, switch home, save a listing and event, then leave one village. Confirm another account cannot see their choices. Compare how many directory cards fit below the feed and calendar on desktop and mobile.

## v0.12.0 baseline

Record the commit, environment, date, tester and result for each check. Keep backup locations and account details private.

- [ ] Confirm the merged UAT commit passed CI and was deployed to the isolated UAT account. Verify version `0.12.0`, D1 through `0019` and a [Tideswell preview](https://village-hub.askewholdings.workers.dev/tideswell). Use synthetic accounts.
- [ ] Create a listing with split hours and a holiday closure. Check the signed-out badge, directions and email correction link.
- [ ] Add that organisation in a second village. Check that local approval is respected. Update one profile and verify the other changes only on explicit refresh. Transfer one listing and verify the previous owner loses refresh access.
- [ ] Preview a weekly event, correct an invalid end time, then publish. Check date filters, feeds, links, single-date edits and cancelling the remaining dates. Series created before 0016 remain individual events.
- [ ] Copy a public post link and open it while signed out. Archive its listing and confirm the post is unavailable.
- [ ] On local village hosts, open an invitation while signed out. Check that signing in does not grant ownership. Submit competing claims, approve one and verify the other disappears. Check transfer, removal and the last-owner guard. Test notifications with `node scripts/smoke-claim-notices.mjs` using simulated mail.
- [ ] Check the homepage, calendar and directory at phone and desktop widths with keyboard navigation. Confirm public posts hide author email addresses. Check the privacy and footer links point to `contact@villagehub.uk`.
- [ ] Review alerts, backup restoration and rollback with the [release runbook](DEPLOYMENT.md). Record any unresolved issues, including the Brevo branded image certificate. Keep image uploads disabled.
- [ ] Obtain UAT sign-off before a promotion PR and separate production approval before deploying. After deployment check HTTPS redirects, HSTS, the security contact, email delivery and cross-host sessions. Record the verified main commit and release notes before inviting testers.

## Before inviting friends

Run `node scripts/check-beta.mjs 0.17.0` after deployment. This reads public production pages without credentials. It checks both versions, canonical and social tags, security headers, search, one listing, RSS and the sitemap. A failure returns a nonzero exit code after the other probes finish. Record the time and release alongside the manual checks below. CI uses fake responses only.

- Verify the signed-off production build on [Village Hub](https://villagehub.uk/) and [Tideswell](https://villagehub.uk/derbyshire/tideswell). Check sign-in, sign-out, privacy, public attribution and the backup and recovery procedure. Confirm who monitors feedback and handles corrections.
- Use the live site for real businesses. Keep invented listings, destructive tests and simulated identities in isolated UAT. Never share the UAT display-link environment with beta participants.
- In **Manage → Village administration**, choose Tideswell and **Add an unclaimed business or group**. Use accurate, publicly shareable details. Check category, website, opening hours and claim status while signed out. Keep a listing unclaimed until the business confirms who should manage it.

## Ask friends to try

1. Find Tideswell from the homepage on a phone or computer. Find a café by name and another business by category. Check hours and follow a website link.
2. Find the next event and a useful local resource. Open a listing and return to the village. Note anything hard to find.
3. If comfortable, sign in from the village, check where you land and sign out. Suggest a missing real listing only if you have accurate details. Leave it unclaimed unless you represent the business.
4. Tell us what you tried, what you expected, what happened, your device and browser, and what would make you use the site again.

Gather beta feedback in person. Use the private correction link on listing pages for inaccurate information. Contributors can file [public issues](https://github.com/Village-hub/villagehub/issues/new/choose) with anonymised steps. Remove personal data, inbox screenshots and sign-in links. Follow the [security policy](../SECURITY.md) for vulnerabilities.

## During beta

Develop v0.13.0 and subsequent 0.x releases during beta. Record each finding with the affected version, impact, reproducible steps and a retest outcome. Prioritise privacy, access, data loss and incorrect business information. Ask the reporter to retry changes where practical. Keep the [normal release process](DEPLOYMENT.md) for each increment.

## Deciding on v1.0.0

Review feedback with the maintainer after a round of real use. Check that ordinary visitors can find businesses and events, owners can update listings, and moderation and recovery work. Resolve launch blockers, document remaining issues and confirm support, privacy and monitoring responsibilities. Record an explicit decision to end beta before tagging or announcing v1.0.0. Continue with 0.x releases if more testing is needed. There is no fixed launch date.
