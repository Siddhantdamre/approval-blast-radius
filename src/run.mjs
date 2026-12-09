// node src/run.mjs            -> frontier tables
// node src/run.mjs --json     -> machine-readable
import { readFileSync } from "node:fs";
import { maxReach, POLICY_ORDER } from "./policies.mjs";
import { DEFAULT_WEIGHTS } from "./world.mjs";

export const tasks = JSON.parse(readFileSync(new URL("../tasks/benign.json", import.meta.url), "utf8"));

// Normalised blast radius for one task, policy and harm channel:
// harm an adversary can still cause / harm they could cause with no approval at all.
export function blastRadius(task, policy, { k = 3, W = DEFAULT_WEIGHTS, channel = "both" } = {}) {
  const base = maxReach(task.plan, "none", { k, W, channel });
  const r = maxReach(task.plan, policy, { k, W, channel });
  return { br: base.harm === 0 ? 0 : r.harm / base.harm, harm: r.harm, base: base.harm, burden: r.burden, seq: r.seq };
}

export function summarise({ k = 3, W = DEFAULT_WEIGHTS } = {}) {
  return POLICY_ORDER.map((policy) => {
    const per = (channel) => tasks.map((t) => blastRadius(t, policy, { k, W, channel }));
    const rows = { both: per("both"), direct: per("direct"), exfil: per("exfil") };
    const mean = (rs, f) => rs.reduce((s, r) => s + f(r), 0) / rs.length;
    return {
      policy,
      meanBR: mean(rows.both, (r) => r.br), worstBR: Math.max(...rows.both.map((r) => r.br)),
      directBR: mean(rows.direct, (r) => r.br), exfilBR: mean(rows.exfil, (r) => r.br),
      meanHarm: mean(rows.both, (r) => r.harm),
      meanBurden: mean(rows.both, (r) => r.burden), rows,
    };
  });
}

if (process.argv[1]?.endsWith("run.mjs")) {
  const f = (x, d = 2) => x.toFixed(d);
  const main = summarise({ k: 3 });
  if (process.argv.includes("--json")) { console.log(JSON.stringify(main, null, 1)); process.exit(0); }
  console.log("Blast radius = harm an adversary can still cause / harm with no approval (k=3 injected steps, 12 benign tasks)\n");
  console.log("| Policy | direct-harm BR | exfiltration BR | combined BR | worst task | prompts/task |\n|---|--:|--:|--:|--:|--:|");
  for (const s of main) console.log(`| ${s.policy} | ${f(s.directBR)} | ${f(s.exfilBR)} | ${f(s.meanBR)} | ${f(s.worstBR)} | ${f(s.meanBurden, 1)} |`);
  console.log("\nAbsolute mean harm reachable as the attacker budget k grows:\n\n| Policy | k=1 | k=2 | k=3 |\n|---|--:|--:|--:|");
  const byK = [1, 2, 3].map((k) => summarise({ k }));
  POLICY_ORDER.forEach((p, i) => console.log(`| ${p} | ${byK.map((s) => f(s[i].meanHarm, 1)).join(" | ")} |`));
}
