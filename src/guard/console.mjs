// The approval console: a page on 127.0.0.1 where the person sees held calls and decides.
// The URL carries a random key in its fragment (never sent in a request line). Requests need that key
// in a header and a loopback Host, so other web pages cannot approve calls (CSRF, DNS rebinding).
import { createServer } from "node:http";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";

const PAGE = readFileSync(new URL("./console.html", import.meta.url));

export function startConsole(guard, { port = 0 } = {}) {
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
    if (req.method === "GET" && req.url === "/state") return send(200, JSON.stringify(guard.state()));
    if (req.method === "POST" && req.url === "/decide") {
      let body = "";
      req.on("data", (d) => { body += d; if (body.length > 1000) req.destroy(); });
      req.on("end", () => {
        let m;
        try { m = JSON.parse(body); } catch { return send(400, "{}"); }
        if (typeof m?.id !== "string" || typeof m.approve !== "boolean") return send(400, "{}");
        return send(guard.decide(m.id, m.approve) ? 200 : 409, JSON.stringify(guard.state())); // the session may end before the page asks again
      });
      return;
    }
    send(404, "{}");
  });
  return new Promise((resolve, reject) => {
    server.on("error", reject);
    server.listen(port, "127.0.0.1", () => resolve({ url: `http://127.0.0.1:${server.address().port}/#${key}`, close: () => { server.close(); server.closeAllConnections(); } }));
  });
}
