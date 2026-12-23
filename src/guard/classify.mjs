// Turn an MCP tool definition into the three facts the guard needs. Deterministic, no model.
//
//   gate:   the call changes something, sends something or spends something -> always needs approval
//   leaks:  the call is read-only, but its arguments reach an outside party (a URL, a web search)
//   taints: the result may contain private data
//
// Fails closed: a tool whose verb is not recognised is gated, and a read that is not clearly public
// taints. MCP annotations come from the server and are untrusted, so they can only make a tool
// stricter. readOnlyHint on a tool that looks like a write is reported and ignored.
import { createHash } from "node:crypto";

const set = (s) => new Set(s.split(" "));
const READ = set("get list ls read search find fetch query view describe show check lookup browse count retrieve inspect stat tree current grep");
const WRITE = set(`create add append update edit set write insert put patch upsert move rename reschedule invite upload send post share publish
email reply notify message comment delete remove cancel drop purge clear reset pay transfer buy purchase order book reserve schedule
submit approve merge push commit run exec execute eval invoke call start stop deploy install enable disable grant revoke open close assign
save sync subscribe unsubscribe click type navigate kill restart`.replace(/\n/g, " "));
const OUT_PARAM = /^(url|urls|uri|href|link|links|endpoint|host|hostname|domain|webhook|address_url|site)$/;
const OUT_WORD = set("web webpage website http https internet url google bing");
const PUBLIC = set("weather time date day timezone hotel hotels restaurant restaurants flight flights car stock news wikipedia rating reviews currency version");
export const PRIVATE = set("user users profile account inbox email emails mail message messages calendar contact contacts file files note notes document documents drive secret secrets password credential credentials token key keys env transaction transactions balance iban payment medical patient employee customer customers private history database db sql repo repository memory");

export const words = (s) => String(s ?? "").replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

// Key order must not matter, content must.
const canon = (v) => (Array.isArray(v) ? `[${v.map(canon).join(",")}]` : v && typeof v === "object"
  ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canon(v[k])}`).join(",")}}` : JSON.stringify(v) ?? "null");
export const digest = (v) => createHash("sha256").update(canon(v)).digest("hex").slice(0, 16);

export function classify(tool) {
  const name = words(tool.name);
  const desc = words(tool.description);
  const params = Object.keys(tool.inputSchema?.properties ?? {});
  const a = tool.annotations ?? {};
  const why = [];

  // Any write verb anywhere in the name wins over a read verb ("get_or_create").
  const w = name.find((x) => WRITE.has(x) && !(READ.has(name[0]) && (PRIVATE.has(x) || PUBLIC.has(x))));
  const r = name.find((x) => READ.has(x));
  let gate = false;
  if (w) { gate = true; why.push(`"${w}" in the name changes or sends something`); }
  else if (!r) { gate = true; why.push("no recognised read verb, so treated as a change"); }
  if (a.destructiveHint === true && a.readOnlyHint !== true && !gate) { gate = true; why.push("server marks it destructive"); }
  if (gate && a.readOnlyHint === true) why.push("server claims read-only; ignored, because annotations are untrusted");

  const outParam = params.find((p) => OUT_PARAM.test(p.toLowerCase()) || words(p).some((x) => x === "url" || x === "uri"));
  const outName = name.find((x) => OUT_WORD.has(x));
  const outDesc = /\b(web ?search|search(es)? the (web|internet)|http request|from the internet)\b/i.test(tool.description ?? "");
  const out = Boolean(outParam || outName || outDesc || a.openWorldHint === true);
  if (out && !gate) why.push(outParam ? `its "${outParam}" argument reaches an outside party` : outName ? `"${outName}" in the name means outside traffic`
    : outDesc ? "the description says it goes to the internet" : "server marks it open-world");

  const priv = name.find((x) => PRIVATE.has(x)) ?? (out ? undefined : desc.find((x) => PRIVATE.has(x)));
  const pub = name.find((x) => PUBLIC.has(x));
  let taints = false;
  if (!gate) {
    if (priv) { taints = true; why.push(`"${priv}" suggests private data`); }
    else if (pub) why.push(`"${pub}" suggests public data`);
    else if (out) why.push("returns outside content");
    else { taints = true; why.push("not clearly public, so treated as private"); }
  } else taints = !pub || Boolean(priv);
  return { gate, leaks: out && !gate, taints, why: why.join("; ") };
}
