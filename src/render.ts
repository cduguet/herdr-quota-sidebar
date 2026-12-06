import { CLAUDE_ACCOUNT_PREFIX } from "./providers/claude.ts";
import type { ProviderSnapshot, Window } from "./types.ts";

/** The only window shown. Both providers' weekly windows are labelled this. */
const WEEKLY_LABEL = "wk";

export function formatReset(resetsAt: Date | undefined, now: Date): string {
  if (!resetsAt) return "";
  const minutes = Math.round((resetsAt.getTime() - now.getTime()) / 60000);
  if (minutes <= 0) return " now";
  if (minutes < 60) return ` ${minutes}m`;
  if (minutes < 60 * 48) return ` ${Math.round(minutes / 60)}h`;
  return ` ${Math.round(minutes / (60 * 24))}d`;
}

export function formatWindow(window: Window, now: Date): string {
  return `${window.label} ${Math.round(window.usedPercent)}%${formatReset(window.resetsAt, now)}`;
}

const FILL_GLYPHS = ["○", "◔", "◑", "◕", "●"];

/** One-character gauge of quota used, in quarters: ○ ◔ ◑ ◕ ●. */
export function fillGlyph(usedPercent: number): string {
  const step = Math.round((Math.max(0, Math.min(100, usedPercent)) / 100) * (FILL_GLYPHS.length - 1));
  return FILL_GLYPHS[step]!;
}

export function formatUsd(amount: number): string {
  return amount < 10 ? `$${amount.toFixed(2)}` : `$${Math.round(amount)}`;
}

/** Highest-pressure window, used for the compact one-line variant. */
export function headroom(snapshot: ProviderSnapshot): Window | undefined {
  return snapshot.windows.reduce<Window | undefined>(
    (worst, window) => (worst === undefined || window.usedPercent > worst.usedPercent ? window : worst),
    undefined,
  );
}

/** The provider or Claude account name, renamed by `labels` when it has an entry. */
export function displayName(snapshot: ProviderSnapshot, labels: Record<string, string>): string {
  const name = snapshot.provider.startsWith(CLAUDE_ACCOUNT_PREFIX)
    ? snapshot.provider.slice(CLAUDE_ACCOUNT_PREFIX.length)
    : snapshot.provider;
  return Object.hasOwn(labels, name) ? labels[name]! : name;
}

/** `claude ◑46% 3d`, `kataleptic $271`, or `<label> n/a`; `labels` renames providers and accounts. */
function formatProvider(snapshot: ProviderSnapshot, now: Date, labels: Record<string, string>): string {
  const label = displayName(snapshot, labels);
  if (snapshot.provider === "kataleptic") {
    return snapshot.spendUsd === undefined ? `${label} n/a` : `${label} ${formatUsd(snapshot.spendUsd)}`;
  }
  const weekly = snapshot.windows.find((window) => window.label === WEEKLY_LABEL);
  if (!weekly) return `${label} n/a`;
  return `${label} ${fillGlyph(weekly.usedPercent)}${Math.round(weekly.usedPercent)}%${formatReset(weekly.resetsAt, now)}`;
}

/** One status line with every provider's weekly quota; Herdr shows only the last line of output. */
export function statusLine(snapshots: ProviderSnapshot[], now: Date, labels: Record<string, string> = {}): string {
  if (snapshots.length === 0) return "quota n/a";
  return snapshots.map((snapshot) => formatProvider(snapshot, now, labels)).join("  ");
}
