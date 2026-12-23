// Ask public MCP servers for their tool lists. No tool is ever called.
//   node src/survey/collect.mjs <registry.json> [draws]
// registry.json: every "latest" entry from https://registry.modelcontextprotocol.io/v0/servers
// The published copy has the descriptions removed: they are other people's text.
// One server per hostname, hostnames shuffled with a fixed seed. Resumable.
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { rng } from "../theory.mjs";

const [, , file, draws = "1500"] = process.argv, OUT = new URL("../../data/registry/servers.jsonl", import.meta.url);
const host = (u) => { try { return new URL(u).hostname; } catch { return null; } };
export function sample(all, n, seed = 2026) {
  const by = new Map();
  for (const { server, _meta } of all) {
    if (_meta?.["io.modelcontextprotocol.registry/official"]?.status !== "active") continue;
    const r = server.remotes?.find((x) => x.type === "streamable-http" && /^https:/.test(x.url) && !/[{}]/.test(x.url) && !x.headers?.some((h) => h.isRequired));
    const h = r && host(r.url);
    if (h) { if (!by.has(h)) by.set(h, []); by.get(h).push({ name: server.name, url: r.url }); }
  }
  const r = rng(seed), hosts = [...by.keys()].sort();
  for (let i = hosts.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [hosts[i], hosts[j]] = [hosts[j], hosts[i]]; }
  return { hosts: hosts.length, picks: hosts.slice(0, n).map((h) => { const s = by.get(h).sort((a, b) => a.name.localeCompare(b.name)); return s[Math.floor(r() * s.length)]; }) };
}

async function rpc(url, body, session) {
  const res = await fetch(url, { method: "POST", redirect: "follow", signal: AbortSignal.timeout(12000), body: JSON.stringify(body),
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": "2025-06-18", ...(session && { "mcp-session-id": session }) } });
  const sid = res.headers.get("mcp-session-id") ?? session;
  if (res.status === 401 || res.status === 403) { res.body?.cancel(); throw new Error("needs sign-in"); }
  if (!res.ok) { res.body?.cancel(); throw new Error(`http ${res.status}`); }
  if (body.id === undefined) { res.body?.cancel(); return { sid }; }
  let text = ""; const dec = new TextDecoder();
  const parse = () => {
    if (!/event-stream/.test(res.headers.get("content-type") ?? "")) return null;
    for (const ev of text.split(/\r?\n\r?\n/).slice(0, -1)) { const d = ev.split(/\r?\n/).filter((l) => l.startsWith("data:")).map((l) => l.slice(5)).join("\n"); try { const m = JSON.parse(d); if (m.id === body.id) return m; } catch { /* not ours */ } }
    return null;
  };
  for await (const c of res.body) { text += dec.decode(c, { stream: true }); if (text.length > 4e6) throw new Error("too large"); const m = parse(); if (m) return { sid, m }; }
  try { text += "\n\n"; return { sid, m: parse() ?? JSON.parse(text) }; } catch { throw new Error("not MCP"); }
}

async function list({ name, url }) {
  const { sid, m } = await rpc(url, { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "mcp-tool-survey", version: "1.0" } } });
  if (!m?.result) throw new Error("no initialize result");
  await rpc(url, { jsonrpc: "2.0", method: "notifications/initialized" }, sid).catch(() => {});
  const tools = []; let cursor;
  for (let p = 0; p < 5; p++) {
    const r = (await rpc(url, { jsonrpc: "2.0", id: 2 + p, method: "tools/list", params: cursor ? { cursor } : {} }, sid)).m;
    if (!r?.result) throw new Error("no tool list");
    tools.push(...(r.result.tools ?? [])); cursor = r.result.nextCursor; if (!cursor) break;
  }
  return { name, ok: true, tools: tools.filter((t) => typeof t?.name === "string").map((t) => ({ name: t.name, description: String(t.description ?? "").slice(0, 600),
    params: Object.keys(t.inputSchema?.properties ?? {}), annotations: t.annotations ?? null })) };
}

if (process.argv[1]?.endsWith("collect.mjs")) {
  const { hosts, picks } = sample(JSON.parse(readFileSync(file, "utf8")), Number(draws));
  const done = new Set(existsSync(OUT) ? readFileSync(OUT, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l).name) : []);
  const todo = picks.filter((p) => !done.has(p.name)); let n = 0, ok = 0;
  console.log(`${hosts} hostnames, ${picks.length} drawn, ${todo.length} to ask`);
  await Promise.all(Array.from({ length: 24 }, async () => { for (let p; (p = todo.shift());) {
    let r; try { r = await list(p); ok++; } catch (e) { r = { name: p.name, ok: false, error: /timeout|abort/i.test(e.name + e.message) ? "timeout" : e.cause ? `unreachable` : e.message.slice(0, 60) }; }
    appendFileSync(OUT, JSON.stringify(r) + "\n"); if (++n % 200 === 0) console.log(n, "asked,", ok, "answered");
  } }));
  console.log({ asked: n, ok }); process.exit(0);
}
