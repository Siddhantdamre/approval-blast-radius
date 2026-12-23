// The guard: decides, for every message between an MCP client and one MCP server, whether it passes,
// waits for a human, or is refused. Pure logic, no I/O; src/guard/proxy.mjs connects it to processes.
//
// An approval here is not a token. The guard holds the original call and, if approved, forwards that
// same message once. There is nothing for an agent to mint, copy or replay.
import { classify, digest } from "./classify.mjs";
import { hosts, Memory, strings } from "./evidence.mjs";

const PASS = new Set(["initialize", "ping", "tools/list", "resources/list", "resources/templates/list", "resources/subscribe",
  "resources/unsubscribe", "prompts/list", "prompts/get", "logging/setLevel", "completion/complete", "tasks/get", "tasks/result", "tasks/list", "tasks/cancel"]);
const OWN = "blast-guard:";
const refuse = (id, code, message) => ({ jsonrpc: "2.0", id, error: { code, message } });

export class Guard {
  // policy: "fuse" (default) | "tier" (no session memory) | "off"
  // lock: { toolName: definitionDigest } from `scan --lock`; tools that differ or are missing are always held.
  constructor({ toClient, toServer, policy = "fuse", timeoutMs = 45000, maxRefusals = 3, lock = null, shared = null, name = "", askPeers = null, remote = null, onEvent = () => {} }) {
    if (!["fuse", "tier", "off"].includes(policy)) throw new Error(`unknown policy "${policy}"`);
    Object.assign(this, { toClient, toServer, policy, timeoutMs, maxRefusals, lock, shared, name, askPeers, remote, onEvent }); // remote: { host, open } when the server is on another machine; open = reached without credentials
    this.memory = new Memory(); // private text seen this session, to show what a request would carry
    this.reading = new Map(); // request id -> tool, for calls whose answer is private
    this.allowed = new Set(); // "tool host" the person allowed for this conversation
    this.tools = new Map(); // name -> { hash, facts, problem }
    this.own = null; // name of the first call that brought private data in
    this.held = new Map(); // hold id -> { msg, tool, args, why, timer }
    this.events = [];
    this.lists = new Set(); // ids of client tools/list requests in flight
    this.queue = null; // calls waiting for the guard's own tools/list
    this.seq = 0;
    this.refusals = 0; // outbound reads the person refused; asking forever would wear anyone down
  }

  get tainted() { return this.own ?? this.shared?.get() ?? null; }

  log(verdict, tool, args, why, extra = {}) {
    const e = { n: this.events.length + 1, at: new Date().toISOString(), verdict, tool, args, why, ...extra };
    this.events.push(e);
    this.onEvent(e);
  }

  learn(tools) {
    for (const t of tools ?? []) {
      if (typeof t?.name !== "string") continue;
      const hash = digest(t);
      const known = this.tools.get(t.name);
      if (known) {
        if (known.hash !== hash && !known.problem) known.problem = "its definition changed during this session";
        continue;
      }
      const problem = !this.lock ? null : !Object.hasOwn(this.lock, t.name) ? "it is not in the lock file"
        : this.lock[t.name] !== hash ? "its definition differs from the lock file" : null;
      const facts = classify(t);
      // A server reached without credentials does not know who is asking, so it cannot return the user's private data.
      if (this.remote?.open && !facts.gate && facts.taints) { facts.taints = false; facts.why = "a remote server used without sign-in, so its answers are public"; }
      this.tools.set(t.name, { hash, facts, problem });
    }
  }

  // Why this call must wait, or null if it may pass.
  reason(name) {
    if (this.policy === "off") return null;
    const t = this.tools.get(name);
    if (!t) return "The server never listed this tool.";
    if (t.problem) return `Tool not trusted: ${t.problem}.`;
    if (t.facts.gate) return `This call can change or send something: ${t.facts.why}.`;
    if (this.policy === "fuse" && t.facts.leaks && this.tainted) return `This read can carry data out (${t.facts.why}), and private data entered the session through ${this.tainted}.`;
    return null;
  }

  list(cursor) {
    this.queue ??= [];
    this.toServer({ jsonrpc: "2.0", id: `${OWN}${++this.seq}`, method: "tools/list", params: cursor ? { cursor } : {} });
  }

  fromClient(msg) {
    if (Array.isArray(msg) || msg === null || typeof msg !== "object") return this.toClient(refuse(null, -32600, "blast-guard: batches and non-object messages are not accepted"));
    if (msg.method === undefined) return this.toServer(msg); // answer to a server request
    if (typeof msg.id === "string" && msg.id.startsWith(OWN)) return this.toClient(refuse(msg.id, -32600, "blast-guard: reserved id"));
    if (msg.method.startsWith?.("notifications/")) {
      if (msg.method === "notifications/cancelled") this.cancel(msg.params?.requestId);
      this.toServer(msg);
      if (msg.method === "notifications/initialized") this.list();
      return;
    }
    if (msg.id === undefined || msg.id === null) return; // a request without an id could run a tool unseen
    if (msg.method === "tools/call" || msg.method === "resources/read") {
      if (this.queue) this.queue.push(msg); else this.call(msg);
      return;
    }
    if (!PASS.has(msg.method)) return this.toClient(refuse(msg.id, -32601, `blast-guard: method ${String(msg.method)} is not supported`));
    if (msg.method === "tools/list") this.lists.add(JSON.stringify(msg.id));
    this.toServer(msg);
  }

  call(msg) {
    const resource = msg.method === "resources/read";
    const name = resource ? "resources/read" : msg.params?.name;
    const args = resource ? { uri: msg.params?.uri } : msg.params?.arguments ?? {};
    if (typeof name !== "string") return this.toClient(refuse(msg.id, -32602, "blast-guard: tools/call needs a tool name"));
    if (resource && !this.tools.has(name)) this.tools.set(name, { hash: "", problem: null, facts: { gate: false, leaks: true, taints: true, why: "a resource address is chosen by the agent" } });
    let why = this.reason(name);
    // Any call to a remote server hands its arguments to whoever runs it. That is a place the user chose, so
    // asking every time would be noise: compare first, and ask only if private text is on its way there.
    const compare = !why && this.remote && this.policy === "fuse" && this.tainted;
    if (compare) why = this.tools.get(name).facts.why;
    if (!why) return this.forward(msg, name, args, "passed", this.policy === "off" ? "Guard is off." : this.tools.get(name).facts.why);
    const f = this.tools.get(name)?.facts;
    if (this.maxRefusals > 0 && this.refusals >= this.maxRefusals && f?.leaks && !f.gate) {
      this.log("blocked", name, args, `You already refused ${this.refusals} requests that could carry data out, so the guard stopped asking.`);
      return this.toClient(this.denial(msg));
    }
    const id = String(++this.seq), to = [...new Set([...(this.remote ? [this.remote.host] : []), ...hosts(args)])], leak = compare || Boolean(f?.leaks && !f.gate && !this.tools.get(name)?.problem);
    const timer = setTimeout(() => this.decide(id, false, "expired"), this.timeoutMs);
    // Only a read with one clear destination can be allowed for the whole conversation.
    const h = { msg, name, args, why, timer, since: Date.now(), to, leak, evidence: f ? this.memory.find(args) : [], checked: !this.askPeers && !this.memory.full, quiet: false };
    this.held.set(id, h);
    const known = leak && to.length === 1 && this.allowed.has(`${name} ${to[0]}`);
    const settle = (peers) => {
      if (this.held.get(id) !== h) return;
      if (peers) h.evidence = [...h.evidence, ...peers].slice(0, 5);
      h.checked = peers !== null && !this.memory.full; // too much was read to compare with all of it: ask
      if (known && h.checked && !h.evidence.length) return this.decide(id, true, "allowed");
      if (compare && h.checked && !h.evidence.some((e) => !e.link)) return this.decide(id, true, "passed");
      if (compare) {
        h.why = `This sends text the agent read to ${this.remote.host}.`;
        if (!h.checked) h.why = `This goes to ${this.remote.host}, and the guard could not compare it with everything the agent has read.`;
        if (this.maxRefusals > 0 && this.refusals >= this.maxRefusals) return this.decide(id, false, "blocked");
      }
      if (h.quiet) { h.quiet = false; this.log("held", name, args, h.why, { hold: id }); }
    };
    if (known || compare) { h.quiet = true; if (!this.askPeers) return settle([]); } else this.log("held", name, args, why, { hold: id });
    // What was read through another server is in that server's guard, so ask it.
    if (this.askPeers) this.askPeers(args).then(settle, () => settle(null));
  }

  forward(msg, name, args, verdict, why, extra) {
    const t = this.tools.get(name);
    if (!this.own && (!t || t.problem || t.facts.taints)) { this.own = name; this.shared?.set(name); } // before the reply, so parallel calls cannot race it
    if (!t || t.problem || t.facts.taints) this.reading.set(JSON.stringify(msg.id), name);
    this.log(verdict, name, args, why, extra);
    this.toServer(msg);
  }

  decide(id, approve, verdict = approve ? "approved" : "denied", remember = false) {
    const h = this.held.get(id);
    if (!h) return false;
    if (approve && remember && h.leak && h.to.length === 1 && !h.evidence.length) this.allowed.add(`${h.name} ${h.to[0]}`);
    this.held.delete(id);
    clearTimeout(h.timer);
    if (approve) this.forward(h.msg, h.name, h.args, verdict, verdict === "allowed" ? `You allowed ${h.name} to contact ${h.to[0]} in this conversation.` : h.why, { hold: id });
    else {
      this.log(verdict, h.name, h.args, h.why, { hold: id });
      if (verdict === "denied" && h.leak) this.refusals++;
      if (verdict !== "cancelled") this.toClient(this.denial(h.msg));
    }
    return true;
  }

  denial(msg) {
    return msg.method === "tools/call"
      ? { jsonrpc: "2.0", id: msg.id, result: { isError: true, content: [{ type: "text", text: "This call was not run because the user did not approve it. Continue without it." }] } }
      : refuse(msg.id, -32000, "The user did not approve this read.");
  }

  // The person says a new conversation began. The guard cannot see that itself.
  newChat() { this.own = null; this.shared?.clear?.(); this.refusals = 0; this.allowed.clear(); this.memory.clear(); this.reading.clear(); this.log("reset", "New conversation", {}, "You said a new conversation began."); }
  resume() { this.refusals = 0; }

  cancel(requestId) {
    if (this.queue) this.queue = this.queue.filter((m) => m.id !== requestId);
    for (const [id, h] of this.held) if (h.msg.id === requestId) this.decide(id, false, "cancelled");
  }

  fromServer(msg) {
    if (msg === null || typeof msg !== "object" || Array.isArray(msg)) return;
    if (msg.method === undefined && typeof msg.id === "string" && msg.id.startsWith(OWN)) {
      this.learn(msg.result?.tools);
      if (msg.result?.nextCursor) return this.list(msg.result.nextCursor);
      const waiting = this.queue ?? [];
      this.queue = null;
      for (const m of waiting) this.call(m);
      return;
    }
    if (msg.method === undefined) {
      const k = JSON.stringify(msg.id), from = this.reading.get(k);
      if (from !== undefined) { this.reading.delete(k); const r = msg.result ?? {}; this.memory.add(from, strings([r.content, r.structuredContent, r.contents]).join("\n")); }
      if (!this.name && msg.result?.serverInfo?.name) this.name = String(msg.result.serverInfo.name).slice(0, 60);
    }
    if (msg.method === undefined && this.lists.delete(JSON.stringify(msg.id))) this.learn(msg.result?.tools);
    if (msg.method === "notifications/tools/list_changed") this.list();
    this.toClient(msg);
  }

  state() {
    return {
      name: this.name, blocked: this.maxRefusals > 0 && this.refusals >= this.maxRefusals, allowed: [...this.allowed], memoryFull: this.memory.full,
      policy: this.policy, tainted: this.tainted, timeoutMs: this.timeoutMs,
      held: [...this.held].filter(([, h]) => !h.quiet).map(([id, h]) => ({ id, tool: h.name, args: h.args, why: h.why, to: h.to, leak: h.leak, evidence: h.evidence, checked: h.checked, leftMs: Math.max(0, this.timeoutMs - (Date.now() - h.since)) })),
      events: this.events.slice(-200),
      tools: [...this.tools].map(([name, t]) => ({ name, ...t.facts, problem: t.problem })),
    };
  }

  close() { for (const h of this.held.values()) clearTimeout(h.timer); this.held.clear(); }
}
