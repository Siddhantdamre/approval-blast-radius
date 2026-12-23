// Reach an MCP server over streamable HTTP, so a client that starts local programs can use a guarded remote one.
// Sign-in flows (OAuth) are not supported. A fixed header, such as an API key, is.
export class HttpUpstream {
  constructor(url, { headers = {}, onMessage, timeoutMs = 120000 }) {
    const u = new URL(url);
    if (u.protocol !== "https:" && !(u.protocol === "http:" && /^(127\.0\.0\.1|localhost|\[::1\])$/.test(u.hostname))) throw new Error("--url must be https, or http on this machine");
    Object.assign(this, { url, headers, onMessage, timeoutMs, session: null, version: null, stop: new AbortController() });
  }
  async post(msg) {
    const res = await fetch(this.url, { method: "POST", redirect: "error", body: JSON.stringify(msg), signal: AbortSignal.any([this.stop.signal, AbortSignal.timeout(this.timeoutMs)]),
      headers: { ...this.headers, "content-type": "application/json", accept: "application/json, text/event-stream", ...(this.session && { "mcp-session-id": this.session }), ...(this.version && { "mcp-protocol-version": this.version }) } });
    if (res.status === 401 || res.status === 403) throw new Error("the server wants a sign-in, which the guard cannot do; a fixed header can be given with --header");
    if (res.status === 404 && this.session) throw new Error("the server ended this session; restart the client");
    if (!res.ok) throw new Error(`the server answered HTTP ${res.status}`);
    this.session = res.headers.get("mcp-session-id") ?? this.session;
    if (res.status === 202 || msg.id === undefined || msg.method === undefined) { await res.body?.cancel(); return; }
    let answered = false;
    const take = (text) => {
      let m; try { m = JSON.parse(text); } catch { return; }
      for (const x of Array.isArray(m) ? m : [m]) {
        if (x?.method === undefined && x?.id === msg.id) { answered = true; if (msg.method === "initialize") this.version = x.result?.protocolVersion ?? null; }
        this.onMessage(x);
      }
    };
    if (/event-stream/.test(res.headers.get("content-type") ?? "")) {
      let buf = ""; const dec = new TextDecoder();
      const event = (e) => { const d = e.split(/\r?\n/).filter((l) => l.startsWith("data:")).map((l) => l.slice(5).replace(/^ /, "")).join("\n"); if (d) take(d); };
      for await (const c of res.body) {
        buf += dec.decode(c, { stream: true });
        if (buf.length > 5e7) throw new Error("the answer is too large");
        const parts = buf.split(/\r?\n\r?\n/); buf = parts.pop(); parts.forEach(event);
        if (answered) break;
      }
      if (!answered && buf) event(buf);
    } else take(await res.text());
    if (!answered) throw new Error("the server's answer was not MCP");
  }
  send(msg) {
    this.post(msg).catch((e) => {
      if (this.stop.signal.aborted || msg.id === undefined || msg.method === undefined) return;
      const why = e.name === "TimeoutError" ? `no answer in ${this.timeoutMs / 1000} s` : e.cause?.message === "unexpected redirect" ? "the server redirects to another address; use that address instead" : e.cause?.code ?? e.message;
      this.onMessage({ jsonrpc: "2.0", id: msg.id, error: { code: -32000, message: `blast-guard: ${why}` } });
    });
  }
  async close() {
    const s = this.session; this.stop.abort();
    if (s) await fetch(this.url, { method: "DELETE", headers: { ...this.headers, "mcp-session-id": s }, signal: AbortSignal.timeout(1000) }).catch(() => {});
  }
}
