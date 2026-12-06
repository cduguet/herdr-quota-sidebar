import { readHerdr, type HerdrView } from "./herdr.ts";
import { refresh } from "./refresh.ts";
import { displayName, formatReset, formatUsd } from "./render.ts";
import { loadState, type PluginState } from "./state.ts";
import type { Config, ProviderSnapshot } from "./types.ts";

export type DashInput = {
  snapshots: ProviderSnapshot[];
  herdr: HerdrView;
  labels: Record<string, string>;
  refreshing: boolean;
  now: Date;
  width: number;
  color: boolean;
};

const STATUS_STYLE: Record<string, [glyph: string, code: string]> = {
  working: ["●", "33"],
  blocked: ["●", "31"],
  done: ["●", "32"],
  idle: ["○", "2"],
};

/** Truncates to `max` code points; emoji may still be two columns wide, which only costs a little slack. */
export function clip(text: string, max: number): string {
  const chars = [...text];
  if (max <= 0) return "";
  return chars.length <= max ? text : `${chars.slice(0, max - 1).join("")}…`;
}

export function ago(then: Date, now: Date): string {
  const minutes = Math.floor((now.getTime() - then.getTime()) / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  return `${Math.floor(minutes / 60)}h ago`;
}

export function bar(usedPercent: number, width: number): string {
  const filled = Math.round((Math.max(0, Math.min(100, usedPercent)) / 100) * width);
  return `${"█".repeat(filled)}${"░".repeat(width - filled)}`;
}

function percentCode(usedPercent: number): string {
  if (usedPercent >= 85) return "31";
  if (usedPercent >= 60) return "33";
  return "32";
}

/** The dashboard as lines, narrowest first: it has to read on a phone held upright. */
export function renderDashboard(input: DashInput): string[] {
  const { now, width, labels } = input;
  const paint = (code: string, text: string) => (input.color ? `\x1b[${code}m${text}\x1b[0m` : text);
  const barWidth = Math.max(5, Math.min(40, width - 23));
  const lines: string[] = [];
  const clock = now.toTimeString().slice(0, 5);
  lines.push(`${paint("1", "Usage")} ${paint("2", `· ${clock}${input.refreshing ? " · refreshing…" : ""}`)}`);

  if (input.snapshots.length === 0) lines.push(paint("2", input.refreshing ? "  fetching…" : "  no data yet"));
  for (const snapshot of input.snapshots) {
    const name = displayName(snapshot, labels);
    const head = name === displayName(snapshot, {}) ? snapshot.label : `${name} ${snapshot.label}`;
    // Keep a column or two of slack: emoji labels are two columns wide but count as one here.
    const headText = clip(head, width - 3);
    const room = width - 3 - [...headText].length;
    const plan = snapshot.plan && room > 3 ? paint("2", clip(` · ${snapshot.plan}`, room)) : "";
    lines.push("", `${paint("1", headText)}${plan}`);
    if (snapshot.spendUsd !== undefined) {
      lines.push(`   ${paint("1", formatUsd(snapshot.spendUsd))} ${paint("2", "today (UTC day)")}`);
    }
    for (const window of snapshot.windows) {
      const percent = `${Math.round(window.usedPercent)}%`.padStart(4);
      const reset = formatReset(window.resetsAt, now).trim();
      const code = percentCode(window.usedPercent);
      lines.push(
        `   ${window.label.padEnd(6)} ${paint(code, bar(window.usedPercent, barWidth))} ${paint(code, percent)}` +
          (reset ? paint("2", `  ↻${reset}`) : ""),
      );
    }
    if (snapshot.error) {
      const stale = snapshot.error.startsWith("stale:");
      lines.push(paint(stale ? "33" : "31", `   ! ${clip(snapshot.error, width - 5)}`));
    }
    if (snapshot.detail) lines.push(paint("2", `   ${clip(snapshot.detail, width - 3)}`));
  }
  const newest = input.snapshots.reduce<Date | undefined>(
    (latest, snapshot) => (latest === undefined || snapshot.fetchedAt > latest ? snapshot.fetchedAt : latest),
    undefined,
  );
  if (newest) lines.push("", paint("2", `quota checked ${ago(newest, now)}`));

  lines.push("", paint("1", "Agents"));
  if (input.herdr.error) {
    lines.push(paint("2", `  herdr unavailable: ${clip(input.herdr.error, width - 21)}`));
  } else if (input.herdr.agents.length === 0) {
    lines.push(paint("2", "  none detected"));
  }
  for (const agent of input.herdr.agents) {
    const [glyph, code] = STATUS_STYLE[agent.status] ?? ["·", "2"];
    lines.push(`${paint(code, `${glyph} ${agent.status.padEnd(7)}`)} ${clip(`${agent.workspace} · ${agent.agent}`, width - 10)}`);
    if (agent.title) lines.push(paint("2", `  ${clip(agent.title, width - 2)}`));
  }

  if (input.herdr.workspaces.length > 0) {
    lines.push("", paint("1", "Workspaces"));
    for (const workspace of input.herdr.workspaces) {
      const marker = workspace.focused ? "›" : " ";
      const status = workspace.status === "unknown" ? "" : ` ${workspace.status}`;
      const tail = paint("2", ` ${workspace.tabs}t${status}`);
      lines.push(`${marker}${String(workspace.number).padStart(2)} ${clip(workspace.label, width - 18)}${tail}`);
    }
  }
  lines.push("", paint("2", "r refresh · q quit"));
  return lines;
}

/** Full-screen view that redraws every `intervalMs` and refetches quota when the cache is stale. */
export async function runDashboard(config: Config, statePath: string, intervalMs = 10_000): Promise<never> {
  const out = process.stdout;
  const color = Boolean(out.isTTY) && !process.env.NO_COLOR;
  let state: PluginState = loadState(statePath);
  let herdr: HerdrView = { agents: [], workspaces: [] };
  let refreshing = false;

  const draw = () => {
    const lines = renderDashboard({
      snapshots: state.snapshots,
      herdr,
      labels: config.labels,
      refreshing,
      now: new Date(),
      width: out.columns ?? 80,
      color,
    });
    const rows = out.rows ?? 50;
    const shown = lines.length > rows ? [...lines.slice(0, rows - 1), "…"] : lines;
    // Home, overwrite each line, clear what is left: no full clear, so no flicker.
    out.write(`\x1b[H${shown.map((line) => `${line}\x1b[K`).join("\n")}\x1b[J`);
  };

  let restored = true;
  const restore = () => {
    if (restored) return;
    restored = true;
    if (process.stdin.isTTY) process.stdin.setRawMode(false);
    out.write("\x1b[?25h\x1b[?1049l");
  };
  // Leave the user's terminal usable whatever ends the process.
  process.on("exit", restore);
  const fail = (error: unknown) => {
    restore();
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exit(1);
  };
  const quit = () => process.exit(0);

  const refreshQuota = async (force: boolean) => {
    if (refreshing) return;
    refreshing = true;
    draw();
    try {
      state = await refresh({ config, statePath, force });
    } catch {
      // Providers report their own errors; a failed cache write keeps the last state on screen.
    } finally {
      refreshing = false;
      draw();
    }
  };

  const tick = async () => {
    // Re-read the cache each tick: the tab bar's `line` command may have refreshed it.
    state = loadState(statePath);
    if (Date.now() - state.publishedAt >= config.refreshMinutes * 60_000) refreshQuota(false).catch(fail);
    herdr = await readHerdr();
    draw();
  };

  // The next tick is scheduled only after this one ends, so a slow herdr never overlaps itself.
  const loop = () => {
    tick()
      .then(() => setTimeout(loop, intervalMs))
      .catch(fail);
  };

  try {
    restored = false;
    out.write("\x1b[?1049h\x1b[?25l");
    process.on("SIGINT", quit);
    process.on("SIGTERM", quit);
    process.on("SIGHUP", quit);
    process.on("SIGWINCH", () => {
      try {
        draw();
      } catch (error) {
        fail(error);
      }
    });
    if (process.stdin.isTTY) {
      process.stdin.setRawMode(true);
      process.stdin.resume();
      process.stdin.on("data", (data: Buffer) => {
        // A slow link can deliver several key presses in one chunk.
        for (const key of data.toString()) {
          if (key === "q" || key === "\x03") quit();
          if (key === "r") refreshQuota(true).catch(fail);
        }
      });
    }
  } catch (error) {
    fail(error);
  }
  loop();
  return new Promise<never>(() => {});
}
