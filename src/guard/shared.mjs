// One memory for several guards. An agent usually has several MCP servers, and the leak can read from
// one and send through another, so guards started with the same --session name share the fact that
// private data is in play. State is a folder of small files; it resets once no guard is running.
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir, userInfo } from "node:os";
import { join } from "node:path";

const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; } };

export function sharedSession(name, { root = join(tmpdir(), `blast-guard-${userInfo().username}`), me = process.pid } = {}) {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(name)) throw new Error("--session may use letters, digits, - and _ (up to 64)");
  const dir = join(root, name), taint = join(dir, "tainted"), mine = join(dir, `${me}.pid`);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  writeFileSync(mine, "");
  let others = 0;
  for (const f of readdirSync(dir)) {
    const pid = /^(\d+)\.pid$/.exec(f)?.[1];
    if (!pid || Number(pid) === me) continue;
    if (alive(Number(pid))) others++; else rmSync(join(dir, f), { force: true });
  }
  if (!others) rmSync(taint, { force: true });
  return {
    get: () => (existsSync(taint) ? readFileSync(taint, "utf8") || "another server" : null),
    set: (tool) => writeFileSync(taint, tool),
    clear: () => rmSync(taint, { force: true }),
    // Guards of one session find each other through these files, so one page can show them all.
    announce: (info) => writeFileSync(mine, JSON.stringify(info), { mode: 0o600 }),
    peers: () => readdirSync(dir).flatMap((f) => {
      const pid = Number(/^(\d+)\.pid$/.exec(f)?.[1]);
      if (!pid || pid === me || !alive(pid)) return [];
      try { const { port, key } = JSON.parse(readFileSync(join(dir, f), "utf8")); return Number.isInteger(port) && typeof key === "string" ? [{ pid, port, key }] : []; } catch { return []; }
    }),
    close: () => rmSync(mine, { force: true }),
  };
}
