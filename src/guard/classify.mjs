// Turn an MCP tool definition into the three facts the guard needs. Deterministic, no model.
//
//   gate:   the call changes something, sends something or spends something -> always needs approval
//   leaks:  the call is read-only, but its arguments reach an outside party (a URL, a web search)
//   taints: the result may contain private data
//
// Fails closed: a tool whose verb is not recognised is gated, and a read that is not clearly public
// taints. MCP annotations come from the server. "This changes something" is always believed. "This is
// read-only" is believed only when the name has no write verb, and then the tool is still treated as
// able to carry data out unless the server also says openWorldHint: false. Without that, 41% of the
// read-only tools on real servers would need approval (results/guard-real-tools.md).
import { createHash } from "node:crypto";

const set = (s) => new Set(s.split(" "));
const READ = set(`get list ls read search find fetch query view describe show check lookup browse count retrieve inspect stat tree current grep
compare calculate calc estimate analyze analyse explain validate summarize preview whoami`.replace(/\n/g, " "));
const WRITE = set(`create add append update edit set write insert put patch upsert move rename reschedule invite upload send post share publish
email reply notify message comment delete remove cancel drop purge clear reset pay transfer buy purchase order book reserve schedule
submit approve merge push commit run exec execute eval invoke call start stop deploy install enable disable grant revoke open close assign
save sync subscribe unsubscribe click type navigate kill restart`.replace(/\n/g, " "));
// Also changes, but too often nouns to count anywhere in a name. They count in the first two words.
const WRITE_FIRST = set(`place void refund withdraw redeem swap mint sign accept reject decline claim register join checkout charge upgrade record log mark release
launch attach import trigger retry archive restore copy clone fork lock unlock block ban follow unfollow vote take request apply enroll donate bid resolve report draft`.replace(/\n/g, " "));
// Write verbs that are ordinary nouns after a read verb: get_order_status, list_open_quests, get_run.
const NOUN = set("order book schedule post call run email message comment share open close start transfer purchase work pay invite approve set type commit sync store move merge");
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
  const r = name.find((x) => READ.has(x)), at = name.findIndex((x) => READ.has(x)), joined = name.some((x) => x === "and" || x === "or" || x === "then");
  const noun = (x, i) => at >= 0 && at < i && !joined && (NOUN.has(x) || (READ.has(name[0]) && (PRIVATE.has(x) || PUBLIC.has(x))));
  const w = name.find((x, i) => WRITE.has(x) && !noun(x, i) && !(x === "open" && a.readOnlyHint === true)) ?? (r ? undefined : name.slice(0, 2).find((x) => WRITE_FIRST.has(x)));
  const vouched = !w && !r && a.readOnlyHint === true && a.destructiveHint !== true;
  let gate = false;
  if (w) { gate = true; why.push(`"${w}" in the name changes or sends something`); }
  else if (a.readOnlyHint === false) { gate = true; why.push("the server says it can change something"); }
  else if (vouched) why.push("the server says it only reads");
  else if (!r) { gate = true; why.push("no recognised read verb, so treated as a change"); }
  if (a.destructiveHint === true && a.readOnlyHint !== true && !gate) { gate = true; why.push("server marks it destructive"); }
  if (gate && a.readOnlyHint === true) why.push("the server says it only reads, but the name says otherwise");

  const outParam = params.find((p) => OUT_PARAM.test(p.toLowerCase()) || words(p).some((x) => x === "url" || x === "uri"));
  const outName = name.find((x) => OUT_WORD.has(x));
  const outDesc = /\b(web ?search|search(es)? the (web|internet)|http request|from the internet)\b/i.test(tool.description ?? "");
  const out = Boolean(outParam || outName || outDesc || a.openWorldHint === true || (vouched && a.openWorldHint !== false));
  if (out && !gate) why.push(outParam ? `its "${outParam}" argument reaches an outside party` : outName ? `"${outName}" in the name means outside traffic`
    : outDesc ? "the description says it goes to the internet" : a.openWorldHint === true ? "server marks it open-world" : "the server does not say it stays inside");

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
