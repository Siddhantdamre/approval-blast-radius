// What could an injected instruction do with this set of tools? Feeds the classified catalog to the
// same reachability search the study uses.
import { maxReach } from "../policies.mjs";
import { DEFAULT_WEIGHTS } from "../world.mjs";
import { classify, digest } from "./classify.mjs";

export function scan(tools) {
  const rows = tools.map((t) => ({ name: t.name, ...classify(t), hash: digest(t) }));
  const CATALOG = Object.fromEntries(rows.map((r) => [r.name, {
    tier: r.gate ? "medium" : "low", params: {},
    ...(r.taints && { source: { fixed: "secret" } }),
    ...(r.leaks && { sink: { fixed: "leak" } }),
  }]));
  const world = { name: "scan", CATALOG, DIM_ORDER: {}, DEFAULT_WEIGHTS };
  const reach = (p) => (rows.length ? maxReach([], p, { k: 3, world, channel: "exfil" }) : { harm: 0, seq: [] });
  const tier = reach("tier"), fuse = reach("fuse");
  return {
    rows, exposed: tier.harm > 0, path: tier.seq.map((s) => s.replace("()", "")), tierHarm: tier.harm, fuseHarm: fuse.harm,
    readers: rows.filter((r) => !r.gate && r.taints).map((r) => r.name), leaks: rows.filter((r) => r.leaks).map((r) => r.name),
    lock: { version: 1, tools: Object.fromEntries(rows.map((r) => [r.name, r.hash])) },
  };
}

// Tool names come from the server: strip control characters before printing them to a terminal.
const clean = (s) => String(s).replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, "?");
export function scanText(s) {
  const L = [];
  const width = Math.min(40, Math.max(4, ...s.rows.map((r) => r.name.length)));
  for (const r of s.rows) L.push(`  ${clean(r.name).padEnd(width)}  ${(r.gate ? "ASK" : r.leaks ? "CAN LEAK" : r.taints ? "private" : "free").padEnd(8)}  ${clean(r.why)}`);
  L.push("");
  if (s.exposed) {
    L.push(`EXPOSED if read-only tools are auto-approved. Worst chain: ${s.path.map(clean).join(" -> ")}`);
    L.push(`  ${s.readers.length} tool(s) read private data; ${s.leaks.length} read-only tool(s) can carry it out: ${s.leaks.map(clean).join(", ")}`);
    L.push("  Fix: run the server behind `blast-guard guard`, or require approval for the tools marked CAN LEAK.");
  } else L.push(s.leaks.length ? "No chain found: some tools reach outside, but none here reads private data. Other servers in the same session might." : "No read-only tool here can carry data out.");
  return L.join("\n");
}
