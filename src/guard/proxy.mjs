// Runs the real MCP server as a child and puts the guard between it and the client on stdin/stdout.
import { spawn } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { Guard } from "./guard.mjs";
import { startConsole } from "./console.mjs";
import { HttpUpstream } from "./http.mjs";
import { launch, readLines, writeTo } from "./stdio.mjs";
import { digest } from "./classify.mjs";
import { sharedSession } from "./shared.mjs";

function openBrowser(url) {
  const [cmd, ...args] = process.platform === "win32" ? ["rundll32", "url.dll,FileProtocolHandler", url] : process.platform === "darwin" ? ["open", url] : ["xdg-open", url];
  spawn(cmd, args, { stdio: "ignore", detached: true }).on("error", () => {}).unref();
}

export async function runProxy(command, { policy, timeoutMs, lockFile, logFile, port, session, open, name, url, headers }) {
  const say = (s) => process.stderr.write(`[blast-guard] ${s}\n`);
  const lock = lockFile ? JSON.parse(readFileSync(lockFile, "utf8")).tools : null;
  if (lockFile && (typeof lock !== "object" || lock === null)) throw new Error(`${lockFile} is not a lock file`);
  const shared = session ? sharedSession(session) : null;
  const { BLAST_GUARD_HEADERS, ...env } = process.env;
  const child = url ? null : spawn(...launch(command), { stdio: ["pipe", "pipe", "inherit"], windowsHide: true, env });
  child?.stdin.on("error", () => {});
  const far = url ? new HttpUpstream(url, { headers, onMessage: (m) => guard.fromServer(m) }) : null;
  let ui, opened = 0;
  // With several servers, only the first one that needs the person opens a page. It shows them all.
  const summon = async () => { if (!open || !ui || Date.now() - opened < 20000 || await ui.watched()) return; opened = Date.now(); openBrowser(ui.url); };
  const address = url && new URL(url);
  // Anything that could identify the user counts as credentials: headers, a login or query in the address, a long
  // unguessable path part, or an address on a private network.
  const noSignIn = address && !Object.keys(headers ?? {}).length && !address.username && !address.search && !address.pathname.split("/").some((p) => p.length >= 20 && /\d/.test(p)) && address.protocol === "https:" && /\.[a-z]{2,}$/i.test(address.hostname) && !/\.(local|internal|lan|corp|home|test)$/i.test(address.hostname);
  const guard = new Guard({
    policy, timeoutMs, lock, shared, remote: address ? { host: address.host, open: Boolean(noSignIn) } : null, toClient: writeTo(process.stdout), toServer: far ? (m) => far.send(m) : writeTo(child.stdin), name, askPeers: shared ? (args) => ui.askPeers(args) : null,
    onEvent: (e) => {
      if (e.verdict === "held") summon().catch(() => {});
      if (!["passed", "allowed"].includes(e.verdict)) say(`${e.verdict}: ${e.tool}. ${e.why}`);
      // The log keeps a fingerprint of the arguments, not the arguments: they may hold the secret.
      if (logFile) appendFileSync(logFile, JSON.stringify({ at: e.at, verdict: e.verdict, tool: e.tool, args: digest(e.args), why: e.why }) + "\n");
    },
  });
  ui = await startConsole(guard, { port, shared });
  say(`approval console: ${ui.url}`);
  readLines(process.stdin, (m) => guard.fromClient(m), () => writeTo(process.stdout)({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "blast-guard: not valid JSON" } }));
  if (child) readLines(child.stdout, (m) => guard.fromServer(m), () => say("dropped a line from the server that was not JSON"));
  const stop = (code) => { guard.close(); ui.close(); shared?.close(); process.exit(code); };
  process.stdin.on("end", () => { if (far) return void far.close().then(() => stop(0)); child.stdin.end(); setTimeout(() => child.kill(), 1500).unref(); });
  child?.on("error", (e) => { say(`could not start "${command[0]}": ${e.message}${process.platform === "win32" ? " (start script commands with: cmd /c ...)" : ""}`); stop(1); });
  child?.on("exit", (c) => stop(c ?? 1));
  for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => { child?.kill(); far?.close(); stop(0); });
}
