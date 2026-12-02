import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

/** Runs a configured shell command that prints one secret; `what` names it in errors. */
export async function readSecret(command: string, what: string): Promise<string> {
  try {
    const { stdout } = await execFileAsync("/bin/sh", ["-c", command], { timeout: 20000, encoding: "utf8" });
    const secret = stdout.trim();
    if (!secret) throw new Error("empty output");
    return secret;
  } catch (error) {
    // Never include stdout/stderr: they may carry the secret.
    const reason = error instanceof Error && "killed" in error && error.killed ? "timed out" : "failed";
    throw new Error(`${what} ${reason}`);
  }
}
