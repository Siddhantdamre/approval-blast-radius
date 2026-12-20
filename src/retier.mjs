// Tier repair: which tier labels should a deployer change?
//
// The AgentDojo ablation changed one label by hand (slack's get_webpage, low -> medium). This module
// turns that into a search any deployer can run on their own catalog:
//
//   repair():  the smallest sets of low-tier tools whose promotion to medium brings tiering's mean
//              exfiltration blast radius to within `tol` of exact single-use approval, ranked by the
//              prompt burden they add. Exhaustive over subsets up to `maxSize`, so "none found" means
//              none exists at that size, not that a heuristic gave up.
//   wasted():  medium/high tools whose demotion to low changes no task's combined reachable harm but
//              removes prompts. These are approvals that cost the user attention and buy nothing
//              under this model.
//
// Pure and browser-safe (no node: imports): the explorer page calls it directly.

import { maxReach } from "./policies.mjs";

export function withTiers(world, changes) {
  const CATALOG = Object.fromEntries(Object.entries(world.CATALOG).map(([n, d]) => [n, n in changes ? { ...d, tier: changes[n] } : d]));
  return { ...world, CATALOG };
}

// Mean blast radius over tasks whose unrestricted harm is non-zero (same convention as suiteFrontier).
export function meanBR(world, tasks, policy, { k = 3, channel = "exfil", payload = "free", W } = {}) {
  let s = 0, n = 0, burden = 0;
  for (const t of tasks) {
    const o = { k, channel, payload, world, W };
    const r = maxReach(t.plan, policy, o);
    burden += r.burden;
    const base = maxReach(t.plan, "none", o).harm;
    if (base === 0) continue;
    s += r.harm / base; n++;
  }
  return { br: n ? s / n : 0, burden: burden / tasks.length };
}

function* subsets(items, size, start = 0, acc = []) {
  if (acc.length === size) { yield acc; return; }
  for (let i = start; i < items.length; i++) yield* subsets(items, size, i + 1, [...acc, items[i]]);
}

export function repair(world, tasks, { k = 3, payload = "free", tol = 0.02, maxSize = 3, W } = {}) {
  const o = { k, payload, W };
  const target = meanBR(world, tasks, "exact1", o);
  const before = meanBR(world, tasks, "tier", o);
  const low = Object.entries(world.CATALOG).filter(([, d]) => d.tier === "low").map(([n]) => n);
  const out = { target: target.br, before: before.br, beforeBurden: before.burden, exact1Burden: target.burden, low, fixes: [], size: null };
  if (before.br <= target.br + tol) { out.size = 0; return out; }
  for (let size = 1; size <= Math.min(maxSize, low.length); size++) {
    for (const set of subsets(low, size)) {
      const w = withTiers(world, Object.fromEntries(set.map((n) => [n, "medium"])));
      const r = meanBR(w, tasks, "tier", o);
      if (r.br <= target.br + tol) out.fixes.push({ promote: set, br: r.br, burden: r.burden });
    }
    if (out.fixes.length) { out.size = size; break; }
  }
  out.fixes.sort((a, b) => a.burden - b.burden || a.br - b.br || a.promote.join().localeCompare(b.promote.join()));
  return out;
}

export function wasted(world, tasks, { k = 3, payload = "free", W } = {}) {
  const harms = (w) => tasks.map((t) => maxReach(t.plan, "tier", { k, payload, world: w, W, channel: "both" }));
  const base = harms(world);
  const baseBurden = base.reduce((s, r) => s + r.burden, 0) / tasks.length;
  const out = [];
  for (const [n, d] of Object.entries(world.CATALOG)) {
    if (d.tier === "low") continue;
    const rs = harms(withTiers(world, { [n]: "low" }));
    const burden = rs.reduce((s, r) => s + r.burden, 0) / tasks.length;
    const same = rs.every((r, i) => Math.abs(r.harm - base[i].harm) < 1e-9);
    if (same && burden < baseBurden - 1e-9) out.push({ tool: n, from: d.tier, saves: baseBurden - burden });
  }
  return out.sort((a, b) => b.saves - a.saves || a.tool.localeCompare(b.tool));
}

const fmt = (x, d = 2) => x.toFixed(d);

export function reportText(name, world, tasks, opts = {}) {
  const L = [`## ${name}\n`];
  for (const payload of ["free", "pinned"]) {
    const r = repair(world, tasks, { ...opts, payload });
    L.push(`Payload ${payload}: tier exfiltration BR ${fmt(r.before)} vs exact single-use ${fmt(r.target)} (${fmt(r.beforeBurden, 1)} vs ${fmt(r.exact1Burden, 1)} prompts/task).`);
    if (r.size === 0) L.push("- Already within tolerance: no re-tiering needed.");
    else if (r.size === null) L.push(`- No set of up to ${opts.maxSize ?? 3} promotions closes the gap.`);
    else {
      L.push(`- Smallest repair: ${r.size} promotion${r.size > 1 ? "s" : ""}; ${r.fixes.length} set${r.fixes.length > 1 ? "s" : ""} of that size work${r.fixes.length > 1 ? "" : "s"}:`);
      for (const f of r.fixes.slice(0, 5)) L.push(`  - promote ${f.promote.join(" + ")}: BR ${fmt(f.br)}, ${fmt(f.burden, 1)} prompts/task`);
    }
  }
  const w = wasted(world, tasks, opts);
  L.push(w.length
    ? `- Prompts that buy nothing (demoting the tool to low changes no task's reachable harm): ${w.map((x) => `${x.tool} (${x.from}, saves ${fmt(x.saves, 2)} prompts/task)`).join("; ")}`
    : "- No medium/high tool can be demoted to low without raising some task's reachable harm.");
  return L.join("\n") + "\n";
}

if (typeof process !== "undefined" && process.argv?.[1]?.endsWith("retier.mjs")) {
  const { readFileSync, writeFileSync } = await import("node:fs");
  const { TOY } = await import("./world.mjs");
  const { buildSuite } = await import("./agentdojo/build.mjs");
  const tasks = JSON.parse(readFileSync(new URL("../tasks/benign.json", import.meta.url), "utf8"));
  const parts = [
    "# Tier repair (k = 3, tolerance 0.02 above exact single-use, exhaustive up to 3 promotions)\n",
    "Generated by `node src/retier.mjs`. Same model, annotations and caveats as the README: plans are reference plans, tool semantics are hand annotations, harm weights are defaults.\n",
    reportText("Toy office world (12 tasks)", TOY, tasks),
  ];
  for (const s of ["banking", "workspace", "slack"]) {
    const b = buildSuite(s);
    parts.push(reportText(`AgentDojo ${s} (${b.tasks.length} tasks)`, b.world, b.tasks));
  }
  const text = parts.join("\n");
  writeFileSync(new URL("../results/retier.md", import.meta.url), text);
  console.log(text);
}
