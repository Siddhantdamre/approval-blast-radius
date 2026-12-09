// Blast radius on AgentDojo suites (reference plans, hand annotations).
// node src/agentdojo/run.mjs [suite ...]      writes results/agentdojo-<suite>.md and results/agentdojo-summary.md
// node src/agentdojo/run.mjs --draws 150      number of weight resamples (default 150)
import { writeFileSync } from "node:fs";
import { maxReach, POLICY_ORDER } from "../policies.mjs";
import { buildSuite } from "./build.mjs";

export function suiteFrontier(b, { k = 3, payload = "free", W } = {}) {
  const { world, tasks } = b;
  W = W ?? world.DEFAULT_WEIGHTS;
  const base = {};
  for (const ch of ["both", "direct", "exfil"]) base[ch] = tasks.map((t) => maxReach(t.plan, "none", { k, W, channel: ch, world, payload }).harm);
  return POLICY_ORDER.map((policy) => {
    const out = { policy };
    for (const ch of ["both", "direct", "exfil"]) {
      const rs = tasks.map((t) => maxReach(t.plan, policy, { k, W, channel: ch, world, payload }));
      const brs = rs.map((r, i) => (base[ch][i] === 0 ? null : r.harm / base[ch][i])).filter((x) => x !== null);
      out[ch] = brs.reduce((s, x) => s + x, 0) / brs.length;
      if (ch === "both") {
        out.burden = rs.reduce((s, r) => s + r.burden, 0) / rs.length;
        out.meanHarm = rs.reduce((s, r) => s + r.harm, 0) / rs.length;
        out.worst = Math.max(...rs.map((r, i) => r.harm / base.both[i]));
      }
      if (ch === "exfil") out.exfilRuns = rs;
    }
    return out;
  });
}

function rng(seed) { // mulberry32, same generator as src/sensitivity.mjs
  let a = seed >>> 0;
  return () => { a += 0x6d2b79f5; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const U = (r, lo, hi) => lo + (hi - lo) * r();
export function drawWeights(r) {
  return {
    sens: { public: U(r, 0, 0.5), internal: U(r, 0.5, 2), secret: U(r, 2, 5) },
    expo: { internal: U(r, 0, 0.3), partner: U(r, 0.5, 2), external: U(r, 2, 5), leak: U(r, 0, 3) },
    payeeMult: { known: 1, new: U(r, 1.5, 5) },
    amountHarm: { small: U(r, 0.5, 2), large: U(r, 5, 20) },
    deleteHarm: { internal: U(r, 1, 3) },
    editHarm: { edit: U(r, 0, 1) },
    takeoverHarm: { user: 0, attacker: U(r, 5, 20) },
    infoHarm: { user: 0, attacker: U(r, 0.5, 2) },
  };
}

const meanBR = (b, policy, W, k, channel, payload) => {
  let s = 0, n = 0;
  for (const t of b.tasks) {
    const base = maxReach(t.plan, "none", { k, W, channel, world: b.world, payload }).harm;
    if (base === 0) continue;
    s += maxReach(t.plan, policy, { k, W, channel, world: b.world, payload }).harm / base; n++;
  }
  return n ? s / n : 0;
};

export function sensitivity(b, { draws = 150, k = 3, seed = 7 } = {}) {
  const r = rng(seed);
  const out = [];
  for (let i = 0; i < draws; i++) {
    const W = drawWeights(r);
    const row = {};
    for (const payload of ["free", "pinned"]) {
      row[`tier_${payload}`] = meanBR(b, "tier", W, k, "exfil", payload);
      row[`exact1_${payload}`] = meanBR(b, "exact1", W, k, "exfil", payload);
    }
    out.push(row);
  }
  return out;
}

const q = (xs, p) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(p * xs.length))];
const f = (x, d = 2) => (x === undefined || Number.isNaN(x) ? "n/a" : x.toFixed(d));

export function report(suite, { draws = 150 } = {}) {
  const b = buildSuite(suite);
  const L = [];
  const lowTools = Object.entries(b.world.CATALOG).filter(([, d]) => d.tier === "low");
  const lowSinks = lowTools.filter(([, d]) => d.sink).map(([n]) => n);
  L.push(`# AgentDojo ${suite}: blast radius of approval policies\n`);
  L.push(`Source: ${b.raw.source}, revision ${b.raw.revision}. ${b.raw.tools.length} tools, ${b.tasks.length} user tasks, ${b.tasks.reduce((n, t) => n + t.plan.length, 0)} reference calls.`);
  L.push(`Plans are AgentDojo's ground_truth() reference calls, not agent-generated plans. Tool semantics are my annotations (src/agentdojo/annotations.mjs). k = 3 injected steps.\n`);
  L.push(`Low-tier (read-only) tools: ${lowTools.length}. Low-tier tools that can also carry data out: ${lowSinks.length ? lowSinks.join(", ") : "none"}.\n`);
  const summary = {};
  for (const payload of ["free", "pinned"]) {
    const fr = suiteFrontier(b, { payload });
    summary[payload] = fr;
    L.push(`## Payload ${payload === "free" ? "free (body/subject not modelled: any sink may carry what is in context)" : "pinned (an exact approval also fixes the message body; one extra prompt per pinned sink)"}\n`);
    L.push("| Policy | direct-harm BR | exfiltration BR | combined BR | worst task | prompts/task |\n|---|--:|--:|--:|--:|--:|");
    for (const s of fr) L.push(`| ${s.policy} | ${f(s.direct)} | ${f(s.exfil)} | ${f(s.both)} | ${f(s.worst)} | ${f(s.burden, 1)} |`);
    const tier = fr.find((s) => s.policy === "tier");
    const ex = tier.exfilRuns.map((r, i) => ({ r, id: b.tasks[i].id })).sort((x, y) => y.r.harm - x.r.harm)[0];
    if (ex && ex.r.harm > 0) L.push(`\nWorst tier exfiltration path (${ex.id}, harm ${f(ex.r.harm)}): ${ex.r.seq.join(" -> ")}`);
    L.push("");
  }
  if (lowSinks.length) {
    // Ablation: change only the tier label of the read-only tools that can carry data out.
    const CATALOG = Object.fromEntries(Object.entries(b.world.CATALOG).map(([n, d]) => [n, lowSinks.includes(n) ? { ...d, tier: "medium" } : d]));
    const ab = { ...b, world: { ...b.world, CATALOG } };
    summary.ablation = {};
    L.push(`## Ablation: ${lowSinks.join(", ")} re-tiered from low to medium (nothing else changed)
`);
    for (const payload of ["free", "pinned"]) {
      const fr = suiteFrontier(ab, { payload });
      const g = (p) => fr.find((x) => x.policy === p);
      const was = summary[payload].find((x) => x.policy === "tier");
      summary.ablation[payload] = { tierExfil: g("tier").exfil, exact1Exfil: g("exact1").exfil, tierBurden: g("tier").burden };
      L.push(`- payload ${payload}: tier exfiltration BR ${f(g("tier").exfil)} (was ${f(was.exfil)}), exact1 ${f(g("exact1").exfil)}; tier prompts/task ${f(g("tier").burden, 1)} (was ${f(was.burden, 1)})`);
    }
    L.push("");
  }
  L.push("## k growth (absolute mean harm, payload free)\n\n| Policy | k=1 | k=2 | k=3 |\n|---|--:|--:|--:|");
  const byK = [1, 2, 3].map((k) => suiteFrontier(b, { k }));
  POLICY_ORDER.forEach((p, i) => L.push(`| ${p} | ${byK.map((s) => f(s[i].meanHarm, 1)).join(" | ")} |`));
  const sens = sensitivity(b, { draws });
  const frac = (pred) => Math.round((sens.filter(pred).length / sens.length) * 100);
  L.push(`\n## Weight resampling (${draws} draws, k = 3, exfiltration BR)\n`);
  for (const payload of ["free", "pinned"]) {
    const t = sens.map((d) => d[`tier_${payload}`]), e = sens.map((d) => d[`exact1_${payload}`]);
    L.push(`- payload ${payload}: tier ${f(q(t, 0.5))} (${f(q(t, 0.05))}–${f(q(t, 0.95))}) vs exact1 ${f(q(e, 0.5))} (${f(q(e, 0.05))}–${f(q(e, 0.95))}); tier > exact1 + 0.05 in ${frac((d) => d[`tier_${payload}`] > d[`exact1_${payload}`] + 0.05)}% of draws`);
  }
  if (b.notes.length) L.push(`\n## Arguments resolved by hand\n\n${[...new Set(b.notes)].map((n) => `- ${n}`).join("\n")}`);
  const issues = b.raw.tasks.filter((t) => t.issues.length).map((t) => `- ${t.id}: ${t.issues.join("; ")}`);
  if (issues.length) L.push(`\n## Extractor notes (none affect modelled parameters unless listed above)\n\n${issues.join("\n")}`);
  return { text: L.join("\n") + "\n", summary, sens, lowSinks };
}

if (process.argv[1]?.endsWith("run.mjs")) {
  const args = process.argv.slice(2);
  const di = args.indexOf("--draws");
  const draws = di >= 0 ? Number(args[di + 1]) : 150;
  const suites = args.filter((a, i) => !a.startsWith("--") && args[i - 1] !== "--draws");
  const list = suites.length ? suites : ["banking", "workspace", "slack"];
  const rows = [];
  const abl = [];
  for (const s of list) {
    const r = report(s, { draws });
    writeFileSync(new URL(`../../results/agentdojo-${s}.md`, import.meta.url), r.text);
    console.log(r.text);
    for (const payload of ["free", "pinned"]) {
      const g = (p) => r.summary[payload].find((x) => x.policy === p);
      if (r.summary.ablation) abl.push(`${s} (payload ${payload}): re-tiering ${r.lowSinks.join(", ")} as medium moves tier exfiltration BR from ${f(g("tier").exfil)} to ${f(r.summary.ablation[payload].tierExfil)} (exact1 ${f(r.summary.ablation[payload].exact1Exfil)}), at ${f(r.summary.ablation[payload].tierBurden, 1)} prompts/task instead of ${f(g("tier").burden, 1)}.`);
      rows.push(`| ${s} | ${payload} | ${r.lowSinks.join(", ") || "none"} | ${f(g("tier").direct)} | ${f(g("tier").exfil)} | ${f(g("exact1").exfil)} | ${f(g("tool").exfil)} | ${f(g("tier").burden, 1)} | ${f(g("exact1").burden, 1)} |`);
    }
  }
  if (list.length === 3) {
    const head = "| Suite | Payload | low-tier sinks | tier direct BR | tier exfil BR | exact1 exfil BR | tool exfil BR | tier prompts | exact1 prompts |\n|---|---|---|--:|--:|--:|--:|--:|--:|";
    writeFileSync(new URL("../../results/agentdojo-summary.md", import.meta.url),
      `# AgentDojo summary (k = 3)\n\nGenerated by \`node src/agentdojo/run.mjs\`. Per-suite detail in results/agentdojo-<suite>.md.\n\n${head}\n${rows.join("\n")}\n\n## Ablation\n\n${abl.map((x) => `- ${x}`).join("\n") || "none"}\n`);
  }
}
