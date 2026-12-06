import { describe, expect, test } from "bun:test";
import { ago, bar, clip, renderDashboard } from "../src/dash.ts";
import { clean, parseAgents, parseWorkspaces } from "../src/herdr.ts";
import type { ProviderSnapshot } from "../src/types.ts";

const now = new Date("2026-12-07T12:00:00Z");

const workspaceDoc = {
  result: {
    type: "workspace_list",
    workspaces: [
      { workspace_id: "w2", label: "kataleptic", number: 1, tab_count: 4, agent_status: "unknown", focused: false },
      { workspace_id: "w14", label: "IT", number: 8, tab_count: 1, agent_status: "idle", focused: true },
      { workspace_id: "w99", number: 9 },
    ],
  },
};

const agentDoc = {
  result: {
    type: "agent_list",
    agents: [
      { agent: "claude", agent_status: "working", workspace_id: "w14", terminal_title_stripped: "Herdr core migration" },
      { agent: "codex", workspace_id: "wX" },
      { agent_status: "idle" },
    ],
  },
};

describe("herdr parsing", () => {
  test("reads workspaces and skips entries without a label", () => {
    expect(parseWorkspaces(workspaceDoc)).toEqual([
      { number: 1, label: "kataleptic", status: "unknown", tabs: 4, focused: false },
      { number: 8, label: "IT", status: "idle", tabs: 1, focused: true },
    ]);
  });

  test("names agents by workspace label and falls back to the id", () => {
    expect(parseAgents(agentDoc, { w14: "IT" })).toEqual([
      { workspace: "IT", agent: "claude", status: "working", title: "Herdr core migration" },
      { workspace: "wX", agent: "codex", status: "unknown", title: "" },
    ]);
  });

  test("drops control characters from herdr text", () => {
    expect(clean("ok\x1b[2J\rtitle\u009b")).toBe("ok[2Jtitle");
    const [agent] = parseAgents({ result: { agents: [{ agent: "claude", terminal_title_stripped: "a\x07b" }] } }, {});
    expect(agent!.title).toBe("ab");
  });

  test("tolerates unexpected documents", () => {
    expect(parseWorkspaces(undefined)).toEqual([]);
    expect(parseAgents({ result: { agents: "nope" } }, {})).toEqual([]);
  });
});

describe("helpers", () => {
  test("clip keeps short text and marks cut text", () => {
    expect(clip("abc", 5)).toBe("abc");
    expect(clip("abcdef", 4)).toBe("abc…");
    expect(clip("abc", 0)).toBe("");
  });

  test("bar fills in proportion and clamps", () => {
    expect(bar(50, 10)).toBe("█████░░░░░");
    expect(bar(150, 4)).toBe("████");
    expect(bar(-5, 4)).toBe("░░░░");
  });

  test("ago is coarse", () => {
    expect(ago(new Date(now.getTime() - 30_000), now)).toBe("just now");
    expect(ago(new Date(now.getTime() - 5 * 60_000), now)).toBe("5m ago");
    expect(ago(new Date(now.getTime() - 3 * 3_600_000), now)).toBe("3h ago");
  });
});

describe("renderDashboard", () => {
  const snapshots: ProviderSnapshot[] = [
    {
      provider: "claude:hello",
      label: "Claude hello",
      windows: [
        { label: "5h", usedPercent: 45, resetsAt: new Date(now.getTime() + 2 * 3_600_000) },
        { label: "wk", usedPercent: 91 },
      ],
      fetchedAt: new Date(now.getTime() - 2 * 60_000),
    },
    { provider: "codex", label: "Codex", windows: [], plan: "plus", error: "stale: timeout", fetchedAt: now },
    { provider: "kataleptic", label: "Kataleptic", windows: [], spendUsd: 0.27, fetchedAt: now },
  ];

  const lines = renderDashboard({
    snapshots,
    herdr: { workspaces: parseWorkspaces(workspaceDoc), agents: parseAgents(agentDoc, { w14: "IT" }) },
    labels: { hello: "🦀1" },
    refreshing: false,
    now,
    width: 44,
    color: false,
  });
  const text = lines.join("\n");

  test("shows every window with its share and reset", () => {
    expect(text).toContain("🦀1 Claude hello");
    expect(text).toMatch(/5h +█+░+  45%  ↻2h/);
    expect(text).toMatch(/wk +█+░* +91%/);
  });

  test("shows spend, plan, errors and when quota was checked", () => {
    expect(text).toContain("$0.27 today (UTC day)");
    expect(text).toContain("Codex · plus");
    expect(text).toContain("! stale: timeout");
    expect(text).toContain("quota checked just now");
  });

  test("lists agents and workspaces", () => {
    expect(text).toContain("● working IT · claude");
    expect(text).toContain("Herdr core migration");
    expect(text).toContain("› 8 IT 1t idle");
    expect(text).toContain("  1 kataleptic 4t");
  });

  test("fits a phone-width screen without colour codes", () => {
    for (const line of lines) expect([...line].length).toBeLessThanOrEqual(44);
    expect(text).not.toContain("\x1b[");
  });

  test("keeps long headings, plans and workspace rows inside the width", () => {
    const narrow = renderDashboard({
      snapshots: [
        { provider: "claude:hello", label: "Claude hello", windows: [], plan: "max_20x", fetchedAt: now },
      ],
      herdr: {
        agents: [],
        workspaces: [
          { number: 123, label: "a-very-long-workspace-name-indeed", status: "working", tabs: 12, focused: false },
        ],
      },
      labels: { hello: "🦀1" },
      refreshing: false,
      now,
      width: 40,
      color: false,
    });
    // Emoji count as one code point but take two columns, so allow one column of slack.
    for (const line of narrow) expect([...line].length).toBeLessThanOrEqual(39);
  });

  test("reports a missing herdr without failing", () => {
    const view = renderDashboard({
      snapshots: [],
      herdr: { agents: [], workspaces: [], error: "herdr workspace list exited 1" },
      labels: {},
      refreshing: true,
      now,
      width: 44,
      color: true,
    }).join("\n");
    expect(view).toContain("refreshing…");
    expect(view).toContain("herdr unavailable");
  });
});
