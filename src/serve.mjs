// Zero-dependency static server for the explorer page (ES modules need http, not file://).
// npm run explore   ->   http://localhost:8137/explorer/
// npm run tour      ->   http://localhost:8137/tour/
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const TYPES = { ".mjs": "text/javascript", ".js": "text/javascript", ".json": "application/json", ".css": "text/css", ".md": "text/plain; charset=utf-8", ".jsonl": "text/plain; charset=utf-8", ".html": "text/html; charset=utf-8" };
const port = Number(process.env.PORT ?? 8137);

createServer(async (req, res) => {
  let path = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (path.endsWith("/")) path += "index.html";
  const file = normalize(join(root, path));
  if (!file.startsWith(root.endsWith(sep) ? root : root + sep)) { res.writeHead(403).end(); return; }
  try {
    const body = await readFile(file);
    res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" }).end(body);
  } catch { res.writeHead(404).end("not found"); }
}).listen(port, "127.0.0.1", () => console.log(`3D tour:  http://localhost:${port}/tour/\nexplorer: http://localhost:${port}/explorer/`));
