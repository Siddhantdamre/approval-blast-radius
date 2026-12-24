// Put the guard in front of every server in an MCP client's configuration file, and take it out again.
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const BIN = fileURLToPath(new URL("../../bin/blast-guard.mjs", import.meta.url));
const guarded = (e) => Array.isArray(e?.args) && /blast-guard\.mjs$/.test(e.args[0] ?? "") && e.args[1] === "guard";

export function readConfig(file) {
  let j;
  try { j = JSON.parse(readFileSync(file, "utf8").replace(/^\ufeff/, "")); } catch (e) { throw new Error(e.code === "ENOENT" ? `${file} does not exist` : `${file} is not plain JSON (comments are not supported): ${e.message}`); }
  const key = ["mcpServers", "servers"].find((k) => j?.[k] && typeof j[k] === "object" && !Array.isArray(j[k]));
  if (!key) throw new Error(`${file} lists no MCP servers, so there is nothing to protect. Servers added as connectors or plugins are kept elsewhere, and the guard cannot reach them`);
  return { j, key };
}

// -> { config, rows: [{ name, done, note }] }. Nothing is written here.
export function protect(j, key, { session, remote = false } = {}) {
  const rows = [], out = {};
  for (const [name, e] of Object.entries(j[key])) {
    const skip = (note) => { rows.push({ name, done: false, note }); out[name] = e; };
    if (guarded(e)) { skip("already guarded"); continue; }
    const args = [BIN, "guard", "--open", "--session", session, "--name", name];
    if (typeof e?.command === "string") out[name] = { ...e, command: process.execPath, args: [...args, "--", e.command, ...(e.args ?? [])] };
    else if (typeof e?.url === "string") {
      if (e.type === "sse") { skip("NOT guarded: the older SSE transport is not supported"); continue; }
      const h = e.headers && Object.keys(e.headers).length;
      if (!h && !remote) { skip("NOT guarded: a remote server that may need sign-in, which the guard cannot do. If it needs none, add --remote"); continue; }
      const { url, headers, type, ...rest } = e;
      out[name] = { ...rest, ...(type && { type: "stdio" }), command: process.execPath, args: [...args, "--url", url], ...(h && { env: { ...rest.env, BLAST_GUARD_HEADERS: JSON.stringify(headers) } }) };
    } else { skip("NOT guarded: no command or address"); continue; }
    rows.push({ name, done: true, note: e.command ? "guarded" : "guarded (remote)" });
  }
  return { config: { ...j, [key]: out }, rows };
}
export function unprotect(j, key) {
  const rows = [], out = {};
  for (const [name, e] of Object.entries(j[key])) {
    if (!guarded(e)) { out[name] = e; continue; }
    const cut = e.args.indexOf("--"), u = e.args.indexOf("--url");
    if (cut > 0) { const [command, ...args] = e.args.slice(cut + 1); out[name] = { ...e, command, args }; }
    else {
      const { command, args, type, env: { BLAST_GUARD_HEADERS: h, ...env } = {}, ...rest } = e;
      out[name] = { type: "http", ...rest, url: args[u + 1], ...(h && { headers: JSON.parse(h) }), ...(Object.keys(env).length && { env }) };
    }
    rows.push({ name, done: true, note: "guard removed" });
  }
  return { config: { ...j, [key]: out }, rows };
}

export function setup(file, { undo = false, write = false, remote = false } = {}) {
  const { j, key } = readConfig(file);
  const session = `cfg-${createHash("sha256").update(resolve(file).toLowerCase()).digest("hex").slice(0, 10)}`;
  const r = undo ? unprotect(j, key) : protect(j, key, { session, remote });
  const changed = r.rows.some((x) => x.done);
  let backup = null;
  if (write && changed) {
    for (let i = 0; !backup; i++) { const b = `${file}.backup${i || ""}`; if (!existsSync(b)) backup = b; }
    copyFileSync(file, backup);
    writeFileSync(`${file}.tmp`, JSON.stringify(r.config, null, 2) + "\n"); renameSync(`${file}.tmp`, file);
  }
  return { ...r, changed, backup };
}
