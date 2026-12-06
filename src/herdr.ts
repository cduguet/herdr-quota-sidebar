import { booleanField, isRecord, numberField, parseJson, stringField } from "./guards.ts";

export type HerdrAgent = {
  workspace: string;
  agent: string;
  status: string;
  title: string;
};

export type HerdrWorkspace = {
  number: number;
  label: string;
  status: string;
  tabs: number;
  focused: boolean;
};

export type HerdrView = {
  agents: HerdrAgent[];
  workspaces: HerdrWorkspace[];
  error?: string;
};

/** Herdr strings reach the terminal as-is; drop control characters so they can't move the cursor. */
export function clean(text: string): string {
  return text.replace(/[\u0000-\u001f\u007f-\u009f]/g, "");
}

function resultList(document: unknown, key: string): unknown[] {
  if (!isRecord(document) || !isRecord(document.result)) return [];
  const list = document.result[key];
  return Array.isArray(list) ? list : [];
}

/** Workspaces from `herdr workspace list`, in Herdr's order. */
export function parseWorkspaces(document: unknown): HerdrWorkspace[] {
  return resultList(document, "workspaces").flatMap((entry) => {
    const label = stringField(entry, "label");
    if (label === undefined) return [];
    return [
      {
        number: numberField(entry, "number") ?? 0,
        label: clean(label),
        status: clean(stringField(entry, "agent_status") ?? "unknown"),
        tabs: numberField(entry, "tab_count") ?? 0,
        focused: booleanField(entry, "focused") ?? false,
      },
    ];
  });
}

/** Agents from `herdr agent list`, named by their workspace label where it is known. */
export function parseAgents(document: unknown, workspaceIds: Record<string, string>): HerdrAgent[] {
  return resultList(document, "agents").flatMap((entry) => {
    const agent = stringField(entry, "agent");
    if (agent === undefined) return [];
    const workspaceId = stringField(entry, "workspace_id") ?? "";
    return [
      {
        workspace: clean(workspaceIds[workspaceId] ?? workspaceId),
        agent: clean(agent),
        status: clean(stringField(entry, "agent_status") ?? "unknown"),
        title: clean(stringField(entry, "terminal_title_stripped") ?? ""),
      },
    ];
  });
}

async function herdrJson(args: string[]): Promise<unknown> {
  const child = Bun.spawn(["herdr", ...args], { stdout: "pipe", stderr: "ignore", timeout: 5000 });
  const [output, code] = await Promise.all([new Response(child.stdout).text(), child.exited]);
  if (code !== 0) throw new Error(`herdr ${args.join(" ")} exited ${code}`);
  const document = parseJson(output);
  if (document === undefined) throw new Error(`herdr ${args.join(" ")} printed no JSON`);
  return document;
}

/** What the local Herdr server reports; never throws, so the dashboard keeps drawing without it. */
export async function readHerdr(): Promise<HerdrView> {
  const [workspaceResult, agentResult] = await Promise.allSettled([
    herdrJson(["workspace", "list"]),
    herdrJson(["agent", "list"]),
  ]);
  const workspaceDoc = workspaceResult.status === "fulfilled" ? workspaceResult.value : undefined;
  const workspaceIds: Record<string, string> = {};
  for (const entry of resultList(workspaceDoc, "workspaces")) {
    const id = stringField(entry, "workspace_id");
    const label = stringField(entry, "label");
    if (id !== undefined && label !== undefined) workspaceIds[id] = label;
  }
  // Show whichever half worked; report the first failure.
  const failed = [workspaceResult, agentResult].find((result) => result.status === "rejected");
  const reason = failed?.status === "rejected" ? failed.reason : undefined;
  return {
    workspaces: parseWorkspaces(workspaceDoc),
    agents: agentResult.status === "fulfilled" ? parseAgents(agentResult.value, workspaceIds) : [],
    error: reason === undefined ? undefined : reason instanceof Error ? reason.message : String(reason),
  };
}
