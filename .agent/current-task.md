# Claude token accounts and compact status line

- Outcome: watch several Claude subscriptions through long-lived `claude setup-token` tokens
  (no saved login needed) and shrink the tab-bar line.
- Owner: PR author (Claude Code), for the owner.
- State: implemented on `feature/claude-token-accounts`; PR to `main` under review.
- Blockers: none.
- Next action: review, merge, then bump the agent-config pin (`deployment/herdr-quota/source.json`).

## Decision

The owner chose (2026-12-02) to read quota for setup-tokens from the
`anthropic-ratelimit-unified-*` headers of a one-token Haiku request, reversing the
documentation-only choice of PR #1. Setup-tokens are inference-only and get 403
(`user:profile`) from /api/oauth/usage; the saved-login path stays the default when
`[claude_tokens]` is empty. The status line uses configurable labels and a one-character
quarter-fill gauge (○ ◔ ◑ ◕ ●); Herdr strips ANSI colour, so the line has none.
