import { isRecord, stringField } from "./guards.ts";
import type { Config } from "./types.ts";
import { DEFAULT_CONFIG } from "./types.ts";

function bool(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function int(value: unknown, fallback: number, min: number, max: number): number {
  const parsed = typeof value === "number" ? value : Number.parseInt(String(value ?? ""), 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(parsed)));
}

/** A `[table]` of string values, in file order; non-string entries are ignored. */
function stringTable(value: unknown): Record<string, string> {
  const table: Record<string, string> = {};
  if (!isRecord(value)) return table;
  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry === "string" && entry.trim()) table[key] = entry.trim();
  }
  return table;
}

export async function loadConfig(path: string): Promise<Config> {
  const config: Config = structuredClone(DEFAULT_CONFIG);
  const file = Bun.file(path);
  if (!(await file.exists())) return config;
  let parsed: Record<string, unknown>;
  try {
    parsed = Bun.TOML.parse(await file.text()) as Record<string, unknown>;
  } catch (error) {
    throw new Error(`invalid TOML in ${path}: ${error instanceof Error ? error.message : String(error)}`);
  }

  const providers = parsed.providers as Record<string, unknown> | undefined;
  if (providers) {
    config.providers.claude = bool(providers.claude, config.providers.claude);
    config.providers.codex = bool(providers.codex, config.providers.codex);
  }
  config.kataleptic.keyCommand = stringField(parsed.kataleptic, "key_command")?.trim() ?? config.kataleptic.keyCommand;
  config.claudeTokens = stringTable(parsed.claude_tokens);
  config.labels = stringTable(parsed.labels);
  config.refreshMinutes = int(parsed.refresh_minutes, config.refreshMinutes, 1, 24 * 60);
  return config;
}

/** TOML lines for a string table; JSON string syntax is valid TOML basic-string syntax. */
function table(entries: Record<string, string>): string[] {
  return Object.entries(entries).map(([key, value]) => {
    const name = /^[A-Za-z0-9_-]+$/.test(key) ? key : JSON.stringify(key);
    return `${name} = ${JSON.stringify(value)}`;
  });
}

export function serializeConfig(config: Config): string {
  return [
    "# Quota Sidebar plugin configuration",
    "# Every value is optional; the plugin falls back to the defaults below.",
    "",
    "# Minutes between quota refreshes (1-1440).",
    `refresh_minutes = ${config.refreshMinutes}`,
    "",
    "# Show today's Kataleptic spend (USD, UTC day). The command must print your API key, e.g.",
    "# key_command = \"qsecret 'kataleptic - beast' credential\"",
    "[kataleptic]",
    `key_command = ${JSON.stringify(config.kataleptic.keyCommand)}`,
    "",
    "[providers]",
    `claude = ${config.providers.claude}`,
    `codex = ${config.providers.codex}`,
    "",
    "# Claude subscriptions via long-lived `claude setup-token` tokens: name = command printing the token.",
    "# When set, these replace the saved Claude Code login.",
    "[claude_tokens]",
    ...table(config.claudeTokens),
    "",
    "# Status-line label per provider or Claude account name.",
    "[labels]",
    ...table(config.labels),
    "",
    "# Show the quota in the Herdr tab bar by adding this to ~/.config/herdr/config.toml:",
    "#",
    "# [ui]",
    '# tab_bar_right = [{ type = "command", command = "bun run <plugin dir>/src/main.ts line", interval_seconds = 60, timeout_seconds = 30 }]',
    "",
  ].join("\n");
}