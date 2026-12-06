# herdr-quota-sidebar

Herdr plugin that shows the weekly quota of one or more **Claude** subscriptions and **Codex**, plus optional
**Kataleptic** spend for the day, in Herdr's tab bar, once, regardless of which workspace is active:

```
  1   2   quota-sidebar   +                                   🦀1 ◑45% 5d  🦀2 ◕70% 6d  🤖 ○10% 7d  🄺 $0.27
```

Each entry is a label (the provider or account name unless you set one under `[labels]`), a
one-character gauge of the weekly window used (○ ◔ ◑ ◕ ●, in quarters), percent used, and time
until the window resets. Kataleptic is dollars spent so far in the current UTC day (it
resets at 00:00 UTC), summed over every key on the account. Results are cached between refreshes.

## Why the tab bar, not the sidebar

Herdr's plugin API v1 cannot inject a sidebar section. Sidebar rows exist only per workspace or per
agent pane, so quota there is repeated or tied to one workspace. The tab bar's right-hand status
area (`ui.tab_bar_right`) can run a command on an interval and show its output, which is the one
global spot stock Herdr lets you configure. A real quotas section between Spaces and Agents needs a
fork of Herdr (`src/ui/sidebar.rs::expanded_sidebar_sections` hard-codes two sections); see
[`docs/upstream-notes.md`](docs/upstream-notes.md). Herdr strips ANSI colour from status output, so
the line has no colour.

## Install

```sh
herdr plugin install cduguet/herdr-quota-sidebar
```

For local development: `herdr plugin link /absolute/path/to/herdr-quota-sidebar`.

Requires `bun` and Herdr >= 0.7.0.

## Tab bar setup

Herdr does not let a plugin edit `config.toml`, so add the entry yourself in
`~/.config/herdr/config.toml` (use the absolute paths of `bun` and this plugin):

```toml
[ui]
tab_bar_right = [
  { type = "command", command = "/opt/homebrew/bin/bun run /path/to/herdr-quota-sidebar/src/main.ts line", interval_seconds = 60, timeout_seconds = 30 },
]
```

Then `herdr server reload-config`. Herdr runs `line` every `interval_seconds`; `line` refreshes the
cache only when it is older than `refresh_minutes`, then prints one line (Herdr truncates status
text at 80 characters and hides it when the tab row is too narrow). Other entries such as
`{ type = "datetime" }` can sit alongside it, separated by `tab_bar_right_separator`.

Commands:

| Command | What it does |
| --- | --- |
| `line` | refresh if stale, print the status line (what the tab bar runs) |
| `refresh` | force a refresh and print each provider's windows (`herdr plugin action invoke refresh --plugin community.quota-sidebar`) |
| `show` | print the cached snapshot (`prefix+shift+q`) |
| `dash` | full-screen dashboard that keeps itself up to date (`r` refreshes now, `q` quits) |

## Dashboard

The tab bar is hidden on narrow screens, so on a phone you can't see it. `dash` is a full-screen
view to leave running in a Herdr tab and open from any client, phone included:

```sh
bun run /path/to/herdr-quota-sidebar/src/main.ts dash
```

It shows every window of every account (the tab bar shows only the weekly one) as a bar with its
reset time, today's Kataleptic spend, the agents Herdr has detected with their status and title,
and your workspaces. It is laid out for a screen about 40 columns wide and redraws every
10 seconds. Quota comes from the same cache as the tab bar, so it adds no requests of its own: it
refetches only when the cache is older than `refresh_minutes`, or when you press `r`. Agent and
workspace data come from `herdr agent list` and `herdr workspace list`; without a running Herdr
server that section says so and the rest still updates. Set `NO_COLOR` for a plain view.

## Configuration

Optional. The plugin reads `config.toml` from its config dir
(`herdr plugin list` prints the path, usually `~/.config/herdr/plugins/config/community.quota-sidebar/`).
When Herdr runs the tab-bar command directly it uses `~/.config/herdr/quota-sidebar.toml` instead:

```toml
refresh_minutes = 5        # 1-1440, minimum age of the cache before a new fetch

[providers]
claude = true
codex = true

# Kataleptic spend is off until you give a command that prints your API key.
[kataleptic]
key_command = "qsecret 'kataleptic - beast' credential"

# Optional: Claude subscriptions read with long-lived tokens (see below), in display order.
[claude_tokens]
hello = "qsecret 'Claude Oauth token - hello@example.com' credential"
second = "qsecret 'Claude Oauth token - second@example.com' credential"

# Optional: status-line labels per provider (claude, codex, kataleptic) or Claude account name.
[labels]
hello = "🦀1"
second = "🦀2"
codex = "🤖"
kataleptic = "🄺"
```

[`config.example.toml`](config.example.toml) is a fully commented copy.

## Credentials

| Provider | Source |
| --- | --- |
| Claude, `[claude_tokens]` set | each command's output: a long-lived `claude setup-token` token |
| Claude, otherwise | the saved Claude Code login: macOS Keychain (`Claude Code-credentials`), else `$CLAUDE_CONFIG_DIR/.credentials.json` or `~/.claude/.credentials.json` |
| Codex | `$CODEX_HOME/auth.json` or `~/.codex/auth.json` |
| Kataleptic | the output of `[kataleptic] key_command` |

The plugin never writes to any credential store and never prints a token; command failures report
only the entry name.

### Long-lived Claude tokens

`[claude_tokens]` lets you watch several Claude subscriptions without being logged in to any of
them. Each entry is a name and a shell command that prints that subscription's `claude setup-token`
token, for example from a password manager. Tokens are read on every refresh and kept only in memory.
`[labels]` entries match account names; `labels.claude` applies only to the saved-login entry.

These tokens are inference-only: Anthropic's
[authentication documentation](https://code.claude.com/docs/en/authentication#generate-a-long-lived-token)
says they can only make model requests, so they get HTTP 403 ("OAuth token does not meet scope
requirement user:profile") from the usage endpoint the saved-login path uses. Instead, the plugin
sends a one-token request to the smallest model (`claude-haiku-4-5`) and reads the subscription's
`anthropic-ratelimit-unified-*` response headers, the same figures Claude Code shows in `/usage`.
That request is counted against the subscription it measures, a negligible amount once per
`refresh_minutes` per account; raise `refresh_minutes` to probe less often.

### Saved Claude login

Without `[claude_tokens]` the plugin reads the saved Claude Code login, as `claude` stores it.
Expired access tokens are refreshed in memory with the stored refresh token; the refreshed token is
not persisted, so the CLI remains the owner of that file. If the saved login cannot refresh, renew it
with `claude auth login --claudeai`, then run
`herdr plugin action invoke refresh --plugin community.quota-sidebar`, which prints each provider's
result or error.

## Limitations

- Kataleptic's `GET /v1/billing/usage` returns spend in UTC calendar-day buckets only, so a rolling
  24-hour figure is not available; the plugin shows the current UTC day.
- The usage endpoints and the rate-limit headers are **undocumented and may change without notice**; the exact request and
  response shapes the plugin relies on are recorded in
  [`docs/upstream-notes.md`](docs/upstream-notes.md).
- Claude shows only the windows its endpoint or headers return, which vary by plan and feature flags.
- Codex labels windows from `limit_window_seconds`, so the names depend on your plan
  (the weekly window is the one shown).
- Headroom is a percentage of quota, not a message count.
- An initial refresh failure may reuse the previous good values, but repeated failures can
  produce `n/a`. Cached usage is not proof that authentication is working; `refresh` or `show`
  reports the underlying error.

## Development

```sh
bun install
bun test          # unit tests for parsing, rendering, config, state, refresh
bunx tsc --noEmit # typecheck
bun run src/main.ts refresh   # fetch and print the current snapshot
```

## License

MIT.