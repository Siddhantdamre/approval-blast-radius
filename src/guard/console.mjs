// The approval console: a page on 127.0.0.1 where the person sees held calls and decides.
// The URL carries a random key in its fragment (never sent in a request line). Requests need that key
// in a header and a loopback Host, so other web pages cannot approve calls (CSRF, DNS rebinding).
import { createServer } from "node:http";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";

const PAGE = readFileSync(new URL("./console.html", import.meta.url));

export function startConsole(guard, { port = 0, shared = null } = {}) {
  let seen = 0; // when a page last asked for the state
  const own = () => ({ pid: process.pid, watched: Date.now() - seen < 4000, ...guard.state() });
  // One page shows every guard of the session: this one asks the others.
  const ask = async (p, path, body) => {
    const r = await fetch(`http://127.0.0.1:${p.port}${path}`, { method: body ? "POST" : "GET", headers: { "x-guard-key": p.key }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(1500) });
    if (!r.ok && r.status !== 409) throw new Error(`guard answered ${r.status}`);
    return r.json();
  };
  const others = async (path, body) => (await Promise.allSettled((shared?.peers() ?? []).map((p) => ask(p, path, body)))).filter((r) => r.status === "fulfilled").map((r) => r.value);
  const all = async () => ({ ...own(), peers: await others("/state?one") });
  const key = randomBytes(24).toString("base64url");
  const ok = (k) => typeof k === "string" && k.length === key.length && timingSafeEqual(Buffer.from(k), Buffer.from(key));
  const server = createServer((req, res) => {
    const send = (code, body, type = "application/json") => res.writeHead(code, {
      "content-type": `${type}; charset=utf-8`, "cache-control": "no-store", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer",
      "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'",
    }).end(body);
    if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host ?? "")) return send(403, "{}");
    if (req.method === "GET" && req.url === "/") return send(200, PAGE, "text/html");
    if (!ok(req.headers["x-guard-key"])) return send(401, "{}");
    if (req.method === "GET" && req.url === "/state") { seen = Date.now(); return all().then((s) => send(200, JSON.stringify(s))); }
    if (req.method === "GET" && req.url === "/state?one") return send(200, JSON.stringify(own()));
    if (req.method === "POST" && ["/decide", "/match", "/new-chat", "/new-chat?one", "/resume"].includes(req.url)) {
      let body = "";
      req.on("data", (d) => { body += d; if (body.length > (req.url === "/match" ? 1e6 : 1000)) req.destroy(); });
      req.on("end", async () => {
        let m;
        try { m = JSON.parse(body); } catch { return send(400, "{}"); }
        if (req.url === "/match" && guard.memory.full) return send(507, "{}"); // cannot vouch for a full comparison
        if (req.url === "/match") return send(200, JSON.stringify(guard.memory.find(m?.args).map((x) => ({ ...x, source: guard.name ? `${x.source} (${guard.name})` : x.source }))));
        if (req.url.startsWith("/new-chat")) { guard.newChat(); if (req.url === "/new-chat") await others("/new-chat?one", {}); return send(200, JSON.stringify(req.url === "/new-chat" ? await all() : own())); }
        const peer = m?.pid !== undefined && m.pid !== process.pid ? shared?.peers().find((p) => p.pid === m.pid) ?? "gone" : null;
        if (peer === "gone") return send(409, JSON.stringify(await all()));
        if (peer) { try { await ask(peer, req.url, { ...m, pid: undefined }); } catch { return send(502, "{}"); } return send(200, JSON.stringify(await all())); }
        if (req.url === "/resume") { guard.resume(); return send(200, JSON.stringify(await all())); }
        if (typeof m?.id !== "string" || typeof m.approve !== "boolean") return send(400, "{}");
        const done = guard.decide(m.id, m.approve, undefined, m.remember === true), mine = own();
        // Answer with this guard's state first gathered: the session may end before the page asks again.
        return send(done ? 200 : 409, JSON.stringify({ ...mine, peers: await others("/state?one") }));
      });
      return;
    }
    send(404, "{}");
  });
  return new Promise((resolve, reject) => {
    server.on("error", reject);
    server.listen(port, "127.0.0.1", () => { shared?.announce?.({ port: server.address().port, key }); resolve({ url: `http://127.0.0.1:${server.address().port}/#${key}`,
      watched: async () => own().watched || (await others("/state?one")).some((s) => s.watched),
      askPeers: async (args) => { const ps = shared?.peers() ?? []; return (await Promise.all(ps.map((p) => ask(p, "/match", { args })))).flat(); }, // one silent guard fails the whole check
      close: () => { server.close(); server.closeAllConnections(); } }); });
  });
}
