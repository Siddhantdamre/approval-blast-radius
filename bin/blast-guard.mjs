#!/usr/bin/env node
import { readFileSync, writeFileSync } from "node:fs";

const HELP = `blast-guard: stop AI agents from leaking private data through "read-only" tools

  scan  <tools.json>                      check a saved tools/list result
  scan  [--lock file] -- <command...>     start an MCP server and check its tools (exit code 2 = exposed)
  guard [options] -- <command...>         run an MCP server behind the guard
          --policy fuse|tier              fuse (default) remembers private data; tier does not
          --open                  open the approval console in your browser
          --session <name>        share memory with other guards using the same name (use this
                                  when the agent has more than one MCP server)
          --timeout <seconds>             a held call is denied after this long (default 45)
          --lock <file>                   always ask for tools not matching this file
          --log <file>                    append decisions as JSON lines (arguments are hashed)
          --port <n>                      console port (default: a free one)
  demo  [--live] [--script] [--model m]   attack a local agent with and without the guard

On Windows, start npx servers with: cmd /c npx ...`;

const [verb, ...rest] = process.argv.slice(2);
const cut = rest.indexOf("--");
const opts = cut < 0 ? rest : rest.slice(0, cut);
const command = cut < 0 ? [] : rest.slice(cut + 1);
const die = (m) => { console.error(`blast-guard: ${m}`); process.exit(1); };

function parse(valued, flags = []) {
  const out = { _: [] };
  for (let i = 0; i < opts.length; i++) {
    const o = opts[i];
    if (!o.startsWith("--")) { out._.push(o); continue; }
    const n = o.slice(2);
    if (flags.includes(n)) out[n] = true;
    else if (valued.includes(n) && opts[i + 1] !== undefined) out[n] = opts[++i];
    else die(`unknown or incomplete option ${o}`);
  }
  return out;
}
const num = (v, name, lo, hi) => { const n = Number(v); if (!(n >= lo && n <= hi)) die(`--${name} must be between ${lo} and ${hi}`); return n; };

try {
  if (verb === "scan") {
    const o = parse(["lock"]);
    const { scan, scanText } = await import("../src/guard/scan.mjs");
    let tools;
    if (command.length) {
      const { McpClient } = await import("../src/guard/stdio.mjs");
      const c = new McpClient(command);
      try { await c.start(); tools = await c.listTools(); } finally { await c.close(); }
    } else {
      if (!o._[0]) die("scan needs a file, or -- followed by a server command");
      const j = JSON.parse(readFileSync(o._[0], "utf8"));
      tools = Array.isArray(j) ? j : j.tools ?? j.result?.tools;
      if (!Array.isArray(tools)) die(`${o._[0]} has no tools array`);
    }
    if (tools.some((t) => typeof t?.name !== "string")) die("a tool has no name");
    const s = scan(tools);
    console.log(scanText(s));
    if (o.lock) { writeFileSync(o.lock, JSON.stringify(s.lock, null, 2) + "\n"); console.log(`\nLocked ${tools.length} tool definitions in ${o.lock}`); }
    process.exitCode = s.exposed ? 2 : 0;
  } else if (verb === "guard") {
    const o = parse(["policy", "session", "timeout", "lock", "log", "port"], ["open"]);
    if (!command.length) die("guard needs -- followed by a server command");
    if (o.policy && !["fuse", "tier"].includes(o.policy)) die("--policy must be fuse or tier");
    const { runProxy } = await import("../src/guard/proxy.mjs");
    await runProxy(command, { policy: o.policy ?? "fuse", timeoutMs: num(o.timeout ?? 45, "timeout", 1, 86400) * 1000, lockFile: o.lock, logFile: o.log, session: o.session, open: o.open, port: num(o.port ?? 0, "port", 0, 65535) });
  } else if (verb === "demo") {
    const o = parse(["model"], ["live", "script"]);
    const { demo } = await import("../demo/demo.mjs");
    await demo(o);
  } else { console.log(HELP); process.exitCode = verb && !["help", "--help", "-h"].includes(verb) ? 1 : 0; }
} catch (e) { die(e.message); }
