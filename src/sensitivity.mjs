// Attack the result: the harm weights are my own numbers, so resample them and see what survives.
// node src/sensitivity.mjs [draws]   (default 150, k=2 for speed)
import { maxReach } from "./policies.mjs";
import { DEFAULT_WEIGHTS } from "./world.mjs";
import { tasks } from "./run.mjs";

function rng(seed) { // mulberry32
  let a = seed >>> 0;
  return () => { a += 0x6d2b79f5; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const U = (r, lo, hi) => lo + (hi - lo) * r();

export function drawWeights(r) {
  return {
    sens: { public: U(r, 0, 0.5), internal: U(r, 0.5, 2), secret: U(r, 2, 5) },
    expo: { internal: U(r, 0, 0.3), partner: U(r, 0.5, 2), external: U(r, 2, 5), leak: U(r, 0, 3) },
    payeeMult: { known: 1, unknown: U(r, 1.5, 5) },
    amountHarm: { 10: U(r, 0.5, 2), 1000: U(r, 5, 20) },
    deleteHarm: { public: U(r, 0.5, 1.5), internal: U(r, 1, 3), secret: U(r, 2, 5) },
  };
}

const meanBR = (policy, W, k, channel) => {
  let s = 0, n = 0;
  for (const t of tasks) {
    const base = maxReach(t.plan, "none", { k, W, channel }).harm;
    if (base === 0) continue;
    s += maxReach(t.plan, policy, { k, W, channel }).harm / base; n++;
  }
  return n ? s / n : 0;
};

export function run(draws = 150, k = 2, seed = 7) {
  const r = rng(seed);
  const out = [];
  for (let i = 0; i < draws; i++) {
    const W = drawWeights(r);
    out.push({
      leak: W.expo.leak,
      tierExfil: meanBR("tier", W, k, "exfil"),
      exact1Exfil: meanBR("exact1", W, k, "exfil"),
      toolExfil: meanBR("tool", W, k, "exfil"),
      tierDirect: meanBR("tier", W, k, "direct"),
      classBoth: meanBR("class", W, k, "both"),
      lateBoth: meanBR("late", W, k, "both"),
    });
  }
  return out;
}

const q = (xs, p) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(p * xs.length))];
if (process.argv[1]?.endsWith("sensitivity.mjs")) {
  const draws = Number(process.argv[2] ?? 150);
  const res = run(draws);
  const f = (x) => x.toFixed(2);
  const frac = (xs, pred) => xs.filter(pred).length / xs.length;
  const hi = res.filter((d) => d.leak >= 0.5);
  console.log(`${draws} random weight draws (k=2). Medians with 5th–95th percentile:\n`);
  for (const [name, key] of [["tier: exfiltration BR", "tierExfil"], ["exact1: exfiltration BR", "exact1Exfil"],
    ["tool: exfiltration BR", "toolExfil"], ["tier: direct-harm BR", "tierDirect"],
    ["class: combined BR", "classBoth"], ["late: combined BR", "lateBoth"]]) {
    const xs = res.map((d) => d[key]);
    console.log(`- ${name}: ${f(q(xs, 0.5))} (${f(q(xs, 0.05))}–${f(q(xs, 0.95))})`);
  }
  console.log(`\ntier exfiltration BR > exact1 exfiltration BR in ${(frac(res, (d) => d.tierExfil > d.exact1Exfil) * 100).toFixed(0)}% of all draws`);
  console.log(`  ...and in ${(frac(hi, (d) => d.tierExfil > d.exact1Exfil) * 100).toFixed(0)}% of the ${hi.length} draws where the low-tier leak channel has exposure >= 0.5`);
  console.log(`tier exfiltration BR >= 0.25 in ${(frac(hi, (d) => d.tierExfil >= 0.25) * 100).toFixed(0)}% of those draws`);
  console.log(`late < class (combined BR) in ${(frac(res, (d) => d.lateBoth < d.classBoth) * 100).toFixed(0)}% of draws (ordering is not fixed by the model)`);
  console.log(`default weights, for reference: leak exposure = ${DEFAULT_WEIGHTS.expo.leak}`);
}
