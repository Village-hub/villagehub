# Roles & permissions

[Project dashboard](../project.md)

Site Owners have platform responsibilities. Village membership and listing ownership are separate grants. Choosing a preference on the dashboard never grants permissions.

For resident reviews, listing owners and co-owners can flag reviews of their own pages. Reports leave the review and score visible. Only Village Owners for that village and Site Owners can decide reports, hide or restore reviews. They cannot decide reviews on pages they own. Editors have no review moderation rights. Authors can still remove their own reviews.

| Role | Scope | How granted | Can do |
|---|---|---|---|
| **Site Owner** | Global (platform) | Bootstrap: `SITE_OWNER_EMAILS` env allowlist checked at sign-in; afterwards existing Site Owners add more via the admin block on `/manage` | Approve/reject new-village requests (`village_requests`) — approval creates the village and makes the requester its Village Owner; manage Site Owners; publishing requires a village or listing role |
| **Village Owner** | Per village | Automatic when a signed-in account requests a village with no similar name, Site Owner approval of any other request, or explicit grant by a Site Owner or existing Village Owner | Publish village announcements and events or select a published listing as organiser. Add co-owners/editors for their village; approve/reject listing applications (`listings.status`) respecting the village's `moderation_level`; set moderation level (settings page) |
| **Village Editor** | Per village | An existing owner of that village granting it from `/manage` — v1 only to emails that already have a `users` row | Moderate existing posts (pin, unpin, delete), create and edit group pages. Governance (role grants, listing review/claims, settings) stays owner-only |
| **Site User** | Global | First verified sign-in | Submit suggestions and request ownership. Read feeds and calendars. No publishing rights by default. |
| **Business/group owner** | Per listing | Signed-in suggestion, verified claim or explicit grant | Manage that listing and its co-owners. Owners and co-owners can post updates and manage events for their own published, active listings. This grants no village role. |

Village membership lives in `village_members`. Listing co-owners live in `listing_owners`. Keep the primary owner in that set, or null when the set is empty.

### Approval matrix

| Action | Requested by | Approved by | Storage |
|---|---|---|---|
| New village / subdomain | Anyone (public form — Phase 6) | Automatic for a signed-in requester when no similar village exists. Otherwise **Site Owner** (admin block on `/manage` — Phase 5) | `village_requests` (table exists; first consumer is the admin queue) |
| Business/group suggestion | Visitor or signed-in user via `/submit` | Automatic publication or Village Owner / Site Owner review according to village settings | `listings.status` |
| New Village Owner for village X | Existing owner of X | Self-service grant — v1 only to emails that already have a `users` row (invitee must have signed in once) | `village_members.role = 'owner'` |
| New Village Editor for village X | Existing owner of X | Self-service grant — same v1 rule; content moderation only, governance stays owner-only | `village_members.role = 'editor'` |
| New Site Owner | Existing Site Owner | Self-service via the admin block | `users.is_site_owner` flag (migration `0004_roles.sql`) |

### Role request at signup / update later

Magic-link auth collects only an email address, so role intent is captured **after** first sign-in by a "What best describes you?" onboarding block on `/manage` (Phase 6): *resident* (records a preference only) · *I'd like to start a village* (creates a `village_requests` row → Site Owner approval queue) · *I run a business or group* (points at the claim-or-create listing flow). The same page lets people update their answer later; privileged roles always require approval by the right authority.

### Resident membership in the v0.13.0 candidate

Joining a village is voluntary and immediate. Residents can join several villages, choose a home village and leave independently of any role. Only the account holder sees their joined villages and saved items. Visitors see a count. Joining grants no publishing, event creation or moderation powers. Leaving as a resident never revokes existing owner, editor or listing permissions. See the [release checklist](ROADMAP.md#v0130--resident-membership-and-village-layout).

### Cross-village businesses & groups

A club that spans multiple villages appears in each of them as **one listing row per village**, linked by `listings.owner_user_id` (migration `0004_roles.sql`, additive only), each approved independently by that village's owners. This satisfies "appears in all its villages" with no new tables and reuses the existing moderation flow. The normalised alternative — a single `entities` source of truth plus an `entity_villages` join so business details aren't duplicated per village — is recorded as an optional Phase 6+ evolution; revisit if duplication becomes a real problem at scale (see Decision Log).

### Inviting a listing owner

For a published unclaimed listing, open Manage → Manage listings, choose the village and expand **Invite someone to claim this listing**. Copy the invitation or open a draft in your mail app. Choose the recipient yourself. The link starts the normal sign-in and claim process. It grants no permissions.

For a published listing you own, open **Your listings → Invite a co-owner**. Verify the person independently after they sign in. Use **Add owner** to share access. Transferring primary ownership removes the former primary from the owner list. UAT shows preview text only. Never share a UAT sign-in link.
