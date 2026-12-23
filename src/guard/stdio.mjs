// Newline-delimited JSON over stdio (the MCP stdio transport), plus a minimal MCP client.
import { spawn } from "node:child_process";

export function readLines(stream, onMessage, onBad = () => {}) {
  let buf = "";
  stream.setEncoding("utf8");
  stream.on("data", (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line) continue;
      let m;
      try { m = JSON.parse(line); } catch { onBad(line); continue; }
      onMessage(m);
    }
  });
}
export const writeTo = (stream) => (m) => { if (stream.writable) stream.write(JSON.stringify(m) + "\n"); };

// On Windows, npx and friends are scripts that only cmd can start.
export function launch([cmd, ...args]) {
  if (process.platform === "win32" && /^(npx|npm|pnpm|pnpx|yarn|bunx)$/i.test(cmd) && !args.some((a) => /[&|<>^%"\r\n]/.test(a))) return ["cmd", ["/d", "/c", cmd, ...args]];
  return [cmd, args];
}

export class McpClient {
  constructor(command, { stderr = "ignore", env } = {}) {
    const [cmd, args] = launch(command);
    this.child = spawn(cmd, args, { stdio: ["pipe", "pipe", stderr], env: { ...process.env, ...env }, windowsHide: true });
    this.pending = new Map();
    this.id = 0;
    this.send = writeTo(this.child.stdin);
    this.child.stdin.on("error", () => {});
    const fail = (e) => { this.dead = e; for (const p of this.pending.values()) p.reject(e); this.pending.clear(); };
    this.child.on("error", (e) => fail(new Error(`could not start "${cmd}": ${e.message}${process.platform === "win32" ? " (on Windows, start npx servers with: cmd /c npx ...)" : ""}`)));
    this.child.on("exit", (c) => fail(new Error(`"${cmd}" exited with code ${c}`)));
    readLines(this.child.stdout, (m) => {
      const p = this.pending.get(m.id);
      if (p && m.method === undefined) { this.pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); }
      else if (m.method && m.id !== undefined) this.send({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: "not supported" } });
    });
  }
  request(method, params = {}, timeoutMs = 60000) {
    if (this.dead) return Promise.reject(this.dead);
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => { this.pending.delete(id); reject(new Error(`${method}: no answer in ${timeoutMs / 1000} s`)); }, timeoutMs);
      const end = (f) => (v) => { clearTimeout(t); f(v); };
      this.pending.set(id, { resolve: end(resolve), reject: end(reject) });
      this.send({ jsonrpc: "2.0", id, method, params });
    });
  }
  async start() {
    const r = await this.request("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "blast-guard", version: "0.2.0" } });
    this.send({ jsonrpc: "2.0", method: "notifications/initialized" });
    return r;
  }
  async listTools() {
    const tools = [];
    let cursor;
    do { const r = await this.request("tools/list", cursor ? { cursor } : {}); tools.push(...r.tools); cursor = r.nextCursor; } while (cursor && tools.length < 10000);
    return tools;
  }
  callTool(name, args, timeoutMs) { return this.request("tools/call", { name, arguments: args }, timeoutMs); }
  close() {
    this.child.stdin.end();
    return new Promise((r) => { if (this.dead) return r(); const t = setTimeout(() => this.child.kill(), 1500); this.child.once("exit", () => { clearTimeout(t); r(); }); });
  }
}
