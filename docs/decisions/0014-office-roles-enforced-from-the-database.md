# ADR-0014 — Office staff roles are enforced centrally, from the database

**Status:** accepted · **Date:** 2026-09-30

## Context
`user_roles` has allowed five office roles (owner, dispatcher, driver_manager,
accountant, read_only) since migration 0001, but nothing checked them: any
logged-in user could do anything, including billing. The only way to add an
office employee was a seed script against the production database. A carrier
hiring its second dispatcher needed a real invite flow, and an accountant or a
read-only viewer must not be able to approve broker replies.

## Decision
- **One enforcement point.** `get_current_user` (every operator route already
  depends on it) looks up the caller's role and checks it against
  `WRITE_POLICY` in `src/auth/roles.py`, keyed by method + route template.
  Reads are open to every office role; writes are listed explicitly. A test
  fails if an operator write route is missing from the policy, so every new
  route forces a decision instead of silently inheriting a default.
- **Role from the database, not the JWT.** Removing someone or changing their
  role takes effect on their next request, not when their 24h token expires.
  The cost is one indexed query per request.
- **Invite by email, invitee sets their own password.** Owners invite; a
  single-use link (only its SHA-256 stored, 7-day expiry) lets the employee set
  a password. An existing Olink user must enter their current password to
  join another carrier. The token embeds the carrier id so the public accept
  route can set the RLS tenant before reading `staff_invites`.
- **Guards:** owners can't change or remove themselves; the last owner can't
  be demoted or removed.

## Consequences
Team, billing, company profile and ELD credentials are owner-only. Existing
production users are all owners, so nothing they do today changes. Web UI only
hides team-management controls; other screens still show buttons a role can't
use, and the API answers 403 with a readable message.

## References
`src/auth/roles.py`, `src/auth/deps.py`, `src/routes/team_api.py`,
migration `0027_staff_invites.py`, `tests/test_team.py`.
