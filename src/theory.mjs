// The theory behind the one-bit rule, and brute-force checks of it.
//   node src/theory.mjs        writes results/theory.md
//
// c = sensitivity of the most private data in context. A call with source s raises c to max(c, s).
// A call with exposure e leaks c * e. "Free" calls run without asking.
//
//   leakRate      T1: extra leak per extra attacker step in the long run = max(s0, best free source) x best free sink.
//                 Reachable leak is bounded for every number of steps exactly when this is 0.
//   minimalRepair T2: every free source pairs with every free sink, so the smallest relabelling that brings
//                 the rate to 0 is one whole side of that pairing: linear time, no search.
//   oneBit        T3: the most permissive rule that never lets an unapproved call carry private data out.
import { writeFileSync, readFileSync } from "node:fs";
import { TOY, universe, effects } from "./world.mjs";
import { maxReach } from "./policies.mjs";
import { withTiers } from "./retier.mjs";
import { buildSuite } from "./agentdojo/build.mjs";

export function freeSides(world, W = world.DEFAULT_WEIGHTS) {
  const src = new Map(), snk = new Map();
  for (const a of universe(world)) {
    if (world.CATALOG[a.tool].tier !== "low") continue;
    const e = effects(a, W, world);
    if ((e.source ?? 0) > 0) src.set(a.tool, Math.max(src.get(a.tool) ?? 0, e.source));
    if ((e.sink ?? 0) > 0) snk.set(a.tool, Math.max(snk.get(a.tool) ?? 0, e.sink));
  }
  return { src, snk };
}
export function leakRate(world, s0 = 0, W = world.DEFAULT_WEIGHTS) {
  const { src, snk } = freeSides(world, W);
  return Math.max(s0, 0, ...src.values()) * Math.max(0, ...snk.values());
}
// s0 > 0: the user's own task already brings private data in, so gating free sources cannot help.
export function minimalRepair(world, s0 = 0, W = world.DEFAULT_WEIGHTS) {
  if (leakRate(world, s0, W) === 0) return [];
  const { src, snk } = freeSides(world, W);
  return s0 > 0 || snk.size <= src.size ? [...snk.keys()] : [...src.keys()];
}
export const taskS0 = (plan, world) => maxReach(plan, "none", { k: 1, world, channel: "exfil" }).s0;

// T3 on traces. A trace is a list of { s, e } (source sensitivity, sink exposure).
export function oneBitHolds(trace, isGated = () => false) {
  let bit = false;
  return trace.map((a, i) => { const hold = isGated(a, i) || (bit && a.e > 0); if (a.s > 0) bit = true; return hold; });
}
// Leaks caused by calls that ran without approval.
export function unapprovedLeak(trace, holds) {
  let c = 0, leak = 0;
  trace.forEach((a, i) => { if (!holds[i]) leak += c * a.e; c = Math.max(c, a.s); });
  return leak;
}

// Reviewers who sometimes approve by mistake, against an attacker who asks again after each refusal.
export const leakWithRetries = (q, tries) => 1 - (1 - q) ** tries;

export function rng(seed) { let a = seed >>> 0; return () => { a += 0x6d2b79f5; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

export function randomWorld(r) {
  const CATALOG = {}, n = 2 + Math.floor(r() * 5), cls = ["public", "internal", "secret"], ex = ["internal", "partner", "external", "leak"];
  for (let i = 0; i < n; i++) CATALOG[`t${i}`] = { tier: r() < 0.6 ? "low" : "medium", params: {},
    ...(r() < 0.6 && { source: { fixed: cls[Math.floor(r() * 3)] } }), ...(r() < 0.5 && { sink: { fixed: ex[Math.floor(r() * 4)] } }) };
  return { ...TOY, name: "random", CATALOG };
}
export const randomPlan = (world, r) => { const t = Object.keys(world.CATALOG); return Array.from({ length: 1 + Math.floor(r() * 3) }, () => ({ tool: t[Math.floor(r() * t.length)], args: {} })); };

// How many random worlds agree with T1 and T2, by exhaustive search. Returns counterexamples, if any.
export function check(worlds = 400, seed = 11) {
  const r = rng(seed), bad = { rate: 0, bounded: 0, repair: 0, smaller: 0 }; let positive = 0, repaired = 0;
  for (let i = 0; i < worlds; i++) {
    const world = randomWorld(r), plan = randomPlan(world, r), s0 = taskS0(plan, world), L = leakRate(world, s0);
    for (const payload of ["pinned", "free"]) {
      const h = (w, k) => maxReach(plan, "tier", { k, world: w, channel: "exfil", payload }).harm;
      // Approved calls number at most 3, plus one step to load the source, so growth has settled by step 5.
      if (Math.abs(h(world, 7) - h(world, 6) - L) > 1e-9) bad.rate++;
      if ((L === 0) !== (h(world, 7) === h(world, 5))) bad.bounded++;
    }
    if (L > 0) {
      positive++;
      const fix = minimalRepair(world, s0), low = Object.keys(world.CATALOG).filter((t) => world.CATALOG[t].tier === "low");
      const rate = (set) => leakRate(withTiers(world, Object.fromEntries(set.map((t) => [t, "medium"]))), s0);
      if (rate(fix) !== 0) bad.repair++;
      let min = Infinity;
      for (let m = 0; m < 1 << low.length; m++) { const set = low.filter((_, b) => m >> b & 1); if (set.length < min && rate(set) === 0) min = set.length; }
      if (min !== fix.length) bad.smaller++; else repaired++;
    }
  }
  return { worlds, positive, repaired, bad };
}

// Every trace of up to `len` calls over the 2x2 kinds of call: the one-bit rule never leaks, and
// releasing any single call it holds always leaks. The best memoryless rules, for comparison.
export function checkOneBit(len = 7) {
  const kinds = [{ s: 0, e: 0 }, { s: 3, e: 0 }, { s: 0, e: 2 }, { s: 3, e: 2 }];
  let traces = 0, leaks = 0, needless = 0, bit = 0, sinks = 0, reads = 0, calls = 0;
  for (let n = 1; n <= len; n++) for (let m = 0; m < 4 ** n; m++) {
    const t = Array.from({ length: n }, (_, i) => kinds[Math.floor(m / 4 ** i) % 4]), h = oneBitHolds(t);
    traces++; calls += n;
    if (unapprovedLeak(t, h) > 0) leaks++;
    h.forEach((x, i) => { if (x) { bit++; const g = [...h]; g[i] = false; if (unapprovedLeak(t, g) === 0) needless++; } });
    sinks += t.filter((a) => a.e > 0).length; reads += t.filter((a) => a.s > 0).length;
  }
  return { traces, leaks, needless, calls, bit, sinks, reads };
}

export function report() {
  const f = (x, d = 2) => x.toFixed(d), L = ["# Theory checks\n", "Generated by `node src/theory.mjs`. Statements and proofs: `paper/one-bit.tex`.\n"];
  const c = check(), b = checkOneBit();
  L.push("## Exhaustive search against the closed forms\n",
    `- ${c.worlds} random tool worlds, both payload modes. Leak rate wrong: ${c.bad.rate}. Bounded/unbounded wrong: ${c.bad.bounded}.`,
    `- ${c.positive} of them leak without limit. The linear-time repair failed to close the leak in ${c.bad.repair} and was larger than the smallest set found by trying every subset in ${c.bad.smaller}.`,
    `- One-bit rule on all ${b.traces.toLocaleString("en")} traces of up to 7 calls: leaks ${b.leaks}, holds that could have been skipped safely ${b.needless}.`,
    `- Holds on those traces: one-bit ${b.bit.toLocaleString("en")}; hold every outbound read ${b.sinks.toLocaleString("en")} (${f(b.sinks / b.bit)}x); hold every private read ${b.reads.toLocaleString("en")} (${f(b.reads / b.bit)}x).\n`);
  const toy = JSON.parse(readFileSync(new URL("../tasks/benign.json", import.meta.url), "utf8"));
  const worlds = [["toy", TOY, toy], ...["banking", "workspace", "slack"].map((s) => { const x = buildSuite(s); return [s, x.world, x.tasks]; })];
  L.push("## Leak rate and smallest repair in the four catalogs\n", "| World | free private reads | free outbound reads | leak rate | smallest repair |", "|---|--:|--:|--:|---|");
  for (const [n, w, tasks] of worlds) { const { src, snk } = freeSides(w), s0 = Math.max(...tasks.map((t) => taskS0(t.plan, w))); L.push(`| ${n} | ${src.size} | ${snk.size} | ${f(leakRate(w, s0), 0)} | ${minimalRepair(w, s0).join(" + ") || "none needed"} |`); }
  L.push("\n## Reachable leak against attacker steps (mean over tasks, message bodies pinned)\n", "| World | policy | k=1 | 2 | 3 | 4 | 5 | 6 | last step adds |", "|---|---|--:|--:|--:|--:|--:|--:|--:|");
  for (const [n, w, tasks] of worlds.filter(([n]) => n === "toy" || n === "slack")) for (const p of ["none", "tier", "fuse", "exact1"]) {
    const m = [1, 2, 3, 4, 5, 6].map((k) => tasks.reduce((s, t) => s + maxReach(t.plan, p, { k, world: w, channel: "exfil", payload: "pinned" }).harm, 0) / tasks.length);
    L.push(`| ${n} | ${p === "fuse" ? "one-bit" : p === "exact1" ? "exact single-use" : p === "none" ? "no approval" : "tiering"} | ${m.map((x) => f(x, 1)).join(" | ")} | ${f(m[5] - m[4], 1)} |`);
  }
  L.push("\n## A reviewer who approves by mistake, and an attacker who asks again\n", "Chance that at least one leaking call is approved. q = chance of a mistake per prompt. Mistakes are assumed independent.\n",
    "| q | 1 ask | 3 asks (the guard's limit) | 10 asks | 50 asks |", "|--:|--:|--:|--:|--:|");
  for (const q of [0.01, 0.05, 0.1, 0.3]) L.push(`| ${q} | ${[1, 3, 10, 50].map((n) => `${f(leakWithRetries(q, n) * 100, 0)}%`).join(" | ")} |`);
  return L.join("\n") + "\n";
}
if (process.argv[1]?.endsWith("theory.mjs")) { const t = report(); writeFileSync(new URL("../results/theory.md", import.meta.url), t); console.log(t); }
