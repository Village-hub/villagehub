# Tideswell beta

Village Hub is already publicly readable. After v0.10.0 ships, invite a small group of friends to try the live site. Invitations identify who we ask for feedback. They do not restrict who can see listings or posts.

## Before inviting friends

Run `node scripts/check-beta.mjs 0.10.0` after promotion. This reads public production pages without credentials. It checks both versions, canonical and social tags, security headers, search, one listing, RSS and the sitemap. A failure returns a nonzero exit code after the other probes finish. Record the time and release alongside the manual checks below. CI uses fake responses only.

- Verify the signed-off v0.10.0 build on [Village Hub](https://villagehub.uk/) and [Tideswell](https://tideswell.villagehub.uk/). Check sign-in, sign-out, privacy, public attribution and the backup and recovery procedure. Confirm who monitors feedback and handles corrections.
- Use the live site for real businesses. Keep invented listings, destructive tests and simulated identities in isolated UAT. Never share the UAT display-link environment with beta participants.
- In **Manage → Village administration**, choose Tideswell and **Add an unclaimed business or group**. Use accurate, publicly shareable details. Check category, website, opening hours and claim status while signed out. Keep a listing unclaimed until the business confirms who should manage it.

## Ask friends to try

1. Find Tideswell from the homepage on a phone or computer. Find a café by name and another business by category. Check hours and follow a website link.
2. Find the next event and a useful local resource. Open a listing and return to the village. Note anything hard to find.
3. If comfortable, sign in from the village, check where you land and sign out. Suggest a missing real listing only if you have accurate details. Leave it unclaimed unless you represent the business.
4. Tell us what you tried, what you expected, what happened, your device and browser, and what would make you use the site again.

Use the contact on the [privacy page](https://villagehub.uk/privacy) for private feedback. Contributors can file [public issues](https://github.com/Village-hub/villagehub/issues/new/choose) with anonymised steps. Remove personal data, inbox screenshots and sign-in links. Follow the [security policy](../SECURITY.md) for vulnerabilities.

## During beta

Develop v0.11.0 and subsequent 0.x releases during beta. Record each finding with the affected version, impact, reproducible steps and a retest outcome. Prioritise privacy, access, data loss and incorrect business information. Ask the reporter to retry changes where practical. Keep the [normal release process](DEPLOYMENT.md) for each increment.

## Deciding on v1.0.0

Review feedback with the maintainer after a round of real use. Check that ordinary visitors can find businesses and events, owners can update listings, and moderation and recovery work. Resolve launch blockers, document remaining issues and confirm support, privacy and monitoring responsibilities. Record an explicit decision to end beta before tagging or announcing v1.0.0. Continue with 0.x releases if more testing is needed. There is no fixed launch date.
