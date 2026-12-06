# Terminal dashboard (`dash`)

- Outcome: a full-screen, self-refreshing usage and agents view for a Herdr tab, readable on a
  phone, where the tab bar is not visible.
- Owner: PR author (Claude Code), for the owner.
- State: implemented on `feature/dashboard`; PR to `main` under review.
- Blockers: none.
- Next action: review, merge, `git pull` the linked checkout at ~/projects/fun/herdr-quota-sidebar,
  then bump the agent-config pin (`deployment/herdr-quota/source.json`, still at fcbffed).

## Decision

The dashboard reads the same snapshot cache as the tab bar and refetches only when it is older
than `refresh_minutes`, so it adds no quota probes of its own. Agent data comes from the
`herdr agent list` / `herdr workspace list` JSON; failures there are shown, never fatal.
