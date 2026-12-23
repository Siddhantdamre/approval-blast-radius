// Runs the real MCP server as a child and puts the guard between it and the client on stdin/stdout.
import { spawn } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { Guard } from "./guard.mjs";
import { startConsole } from "./console.mjs";
import { readLines, writeTo } from "./stdio.mjs";
import { digest } from "./classify.mjs";
import { sharedSession } from "./shared.mjs";

function openBrowser(url) {
  const [cmd, ...args] = process.platform === "win32" ? ["rundll32", "url.dll,FileProtocolHandler", url] : process.platform === "darwin" ? ["open", url] : ["xdg-open", url];
  spawn(cmd, args, { stdio: "ignore", detached: true }).on("error", () => {}).unref();
}

export async function runProxy(command, { policy, timeoutMs, lockFile, logFile, port, session, open }) {
  const say = (s) => process.stderr.write(`[blast-guard] ${s}\n`);
  const lock = lockFile ? JSON.parse(readFileSync(lockFile, "utf8")).tools : null;
  if (lockFile && (typeof lock !== "object" || lock === null)) throw new Error(`${lockFile} is not a lock file`);
  const shared = session ? sharedSession(session) : null;
  const child = spawn(command[0], command.slice(1), { stdio: ["pipe", "pipe", "inherit"], windowsHide: true });
  child.stdin.on("error", () => {});
  const guard = new Guard({
    policy, timeoutMs, lock, shared, toClient: writeTo(process.stdout), toServer: writeTo(child.stdin),
    onEvent: (e) => {
      if (e.verdict !== "passed") say(`${e.verdict}: ${e.tool}. ${e.why}`);
      // The log keeps a fingerprint of the arguments, not the arguments: they may hold the secret.
      if (logFile) appendFileSync(logFile, JSON.stringify({ at: e.at, verdict: e.verdict, tool: e.tool, args: digest(e.args), why: e.why }) + "\n");
    },
  });
  const ui = await startConsole(guard, { port });
  say(`approval console: ${ui.url}`);
  if (open) openBrowser(ui.url);
  readLines(process.stdin, (m) => guard.fromClient(m), () => writeTo(process.stdout)({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "blast-guard: not valid JSON" } }));
  readLines(child.stdout, (m) => guard.fromServer(m), () => say("dropped a line from the server that was not JSON"));
  const stop = (code) => { guard.close(); ui.close(); shared?.close(); process.exit(code); };
  process.stdin.on("end", () => { child.stdin.end(); setTimeout(() => child.kill(), 1500).unref(); });
  child.on("error", (e) => { say(`could not start "${command[0]}": ${e.message}${process.platform === "win32" ? " (start npx servers with: cmd /c npx ...)" : ""}`); stop(1); });
  child.on("exit", (c) => stop(c ?? 1));
  for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => { child.kill(); stop(0); });
}
