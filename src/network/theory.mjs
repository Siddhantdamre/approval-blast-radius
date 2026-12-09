// Percolation theory for a prompt-injection worm on a network of agents, where some agents are
// "gated": every write they make needs a human approval, and the human rejects injected content.
//
// Model (SIR on a configuration-model graph, see docs/NETWORK.md for the derivation):
//  - an infected, ungated agent passes the injection along each edge independently with
//    probability T (transmissibility);
//  - a gated agent can be infected but transmits nothing (its outgoing writes are reviewed);
//  - the cost of gating is counted in PROMPTS, i.e. per write, and an agent of degree k makes
//    writes in proportion to k. So the approval burden is the fraction of all writes gated:
//        f = sum_k q_k g_k,   q_k = k p_k / <k>   (edge-biased degree distribution)
//    whereas classic vaccination counts nodes:  n = sum_k p_k g_k.
//
// Inputs are given per node (degree array + gate array) so the theory is evaluated on exactly
// the graph the simulation runs on.

// Group per-node degrees and gates into { k: { p, g } } with g = mean gate value at that degree.
export function degreeStats(deg, gate) {
  const N = deg.length;
  const by = new Map();
  let sumK = 0;
  for (let i = 0; i < N; i++) {
    const k = deg[i];
    sumK += k;
    const e = by.get(k) ?? { n: 0, gated: 0 };
    e.n++;
    e.gated += gate ? (gate[i] ? 1 : 0) : 0;
    by.set(k, e);
  }
  const meanK = sumK / N;
  const rows = [...by].map(([k, e]) => ({ k, p: e.n / N, q: (k * e.n) / N / meanK, g: e.gated / e.n }));
  return { rows, meanK };
}

// Reproduction number of the edge process: R = T * sum_k q_k (1 - g_k) (k - 1). Outbreak iff R > 1.
export function R(stats, T) {
  return T * stats.rows.reduce((s, r) => s + r.q * (1 - r.g) * (r.k - 1), 0);
}

// Approval burden: fraction of writes gated, and fraction of agents gated.
export function burden(stats) {
  return {
    writes: stats.rows.reduce((s, r) => s + r.q * r.g, 0),
    nodes: stats.rows.reduce((s, r) => s + r.p * r.g, 0),
  };
}

function fixedPoint(fn, x0 = 0.5) {
  let x = x0;
  for (let i = 0; i < 20000; i++) {
    const y = fn(x);
    if (Math.abs(y - x) < 1e-13) return y;
    x = y;
  }
  return x;
}

// Degree-0 agents have q_k = 0 and are skipped in edge sums (otherwise 0 * 0^-1 = NaN).
// Probability that a single random seed starts a giant outbreak.
//  u = P(an edge followed to a node does not lead to a giant outbreak)
//    = sum_k q_k [ g_k + (1-g_k)(1 - T + T u)^(k-1) ]
//  P = 1 - sum_k p_k [ g_k + (1-g_k)(1 - T + T u)^k ]
export function outbreakProbability(stats, T) {
  const u = fixedPoint((u) => stats.rows.reduce((s, r) => (r.k === 0 ? s : s + r.q * (r.g + (1 - r.g) * (1 - T + T * u) ** (r.k - 1))), 0), 0);
  return 1 - stats.rows.reduce((s, r) => s + r.p * (r.g + (1 - r.g) * (1 - T + T * u) ** r.k), 0);
}

// Expected final size (fraction of agents infected) of a giant outbreak.
//  s = P(an edge does not deliver the infection to the node at its end)
//    = 1 - T * sum_k q_k (1-g_k) (1 - s^(k-1))
//  S = 1 - sum_k p_k s^k
export function finalSize(stats, T) {
  const s = fixedPoint((s) => 1 - T * stats.rows.reduce((a, r) => (r.k === 0 ? a : a + r.q * (1 - r.g) * (1 - s ** (r.k - 1))), 0), 0);
  return 1 - stats.rows.reduce((a, r) => a + r.p * s ** r.k, 0);
}

// Critical write-burden for the two pure strategies, from the degree distribution alone.
//  random gating (every agent gated with the same probability g): R = T (1-g) kappa,
//    kappa = <k(k-1)>/<k>, so f*_random = max(0, 1 - 1/(T kappa)).
//  degree-targeted (gate highest degree first): the LP  min sum q_k g_k  s.t.  R <= 1  is solved
//    greedily by benefit/cost = T(k-1) per unit of q_k g_k, i.e. highest degree first.
export function criticalBurden(stats, T) {
  const kappa = stats.rows.reduce((s, r) => s + r.q * (r.k - 1), 0);
  const random = Math.max(0, 1 - 1 / (T * kappa));
  const rows = [...stats.rows].sort((a, b) => b.k - a.k);
  let Rcur = T * kappa;
  let writes = 0, nodes = 0;
  for (const r of rows) {
    if (Rcur <= 1) break;
    const full = T * r.q * (r.k - 1);
    if (Rcur - full >= 1) { Rcur -= full; writes += r.q; nodes += r.p; continue; }
    const frac = (Rcur - 1) / full; // gate a fraction of this degree class
    writes += r.q * frac; nodes += r.p * frac; Rcur = 1; break;
  }
  return { kappa, R0: T * kappa, random: { writes: random, nodes: random }, targeted: { writes, nodes } };
}
