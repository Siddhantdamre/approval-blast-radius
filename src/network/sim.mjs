// Monte Carlo SIR worm on an agent graph with gated agents, and the gating strategies compared.

// One outbreak from `seed`: BFS where each infected, ungated agent infects each susceptible
// neighbour with probability T. Returns the number of agents infected (including the seed).
export function outbreak(adj, gate, T, seed, rand, infected) {
  infected.fill(0);
  const queue = [seed];
  infected[seed] = 1;
  let n = 1;
  for (let h = 0; h < queue.length; h++) {
    const u = queue[h];
    if (gate[u]) continue;
    const nb = adj[u];
    for (let i = 0; i < nb.length; i++) {
      const v = nb[i];
      if (!infected[v] && rand() < T) { infected[v] = 1; n++; queue.push(v); }
    }
  }
  return n;
}

// Estimate P(giant outbreak) and the mean size of giant outbreaks over `runs` random seeds.
// "Giant" = more than `bigFrac` of all agents (the size distribution is bimodal away from
// the threshold, so the cut-off barely matters there; near the threshold it does, as expected).
export function measure(adj, gate, T, runs, rand, bigFrac = 0.02) {
  const N = adj.length;
  const infected = new Uint8Array(N);
  let big = 0, sizeSum = 0;
  for (let r = 0; r < runs; r++) {
    const seed = Math.floor(rand() * N);
    const n = outbreak(adj, gate, T, seed, rand, infected);
    if (n > bigFrac * N) { big++; sizeSum += n / N; }
  }
  return { pOutbreak: big / runs, size: big ? sizeSum / big : 0, runs };
}

// Gating strategies. Each returns a Uint8Array gate (1 = gated) whose WRITE burden
// (share of all edge endpoints that belong to gated agents) is as close as possible to `f`.
const totalWrites = (adj) => adj.reduce((s, l) => s + l.length, 0);

export const STRATEGIES = {
  // No global knowledge: gate agents uniformly at random until the write budget is spent.
  random(adj, f, rand) {
    const order = adj.map((_, i) => i);
    for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    return fill(adj, order, f);
  },
  // Global degree knowledge: gate the busiest agents first.
  degree(adj, f, rand) {
    const order = adj.map((_, i) => i);
    for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    order.sort((a, b) => adj[b].length - adj[a].length);
    return fill(adj, order, f);
  },
  // Local knowledge only (acquaintance immunisation, Cohen-Havlin-ben-Avraham 2003): pick a random
  // agent, gate a random neighbour of it. Reaches hubs without knowing degrees.
  acquaintance(adj, f, rand) {
    const N = adj.length;
    const order = [];
    const picked = new Uint8Array(N);
    let tries = 0;
    while (order.length < N && tries < 50 * N) {
      tries++;
      const a = Math.floor(rand() * N);
      if (!adj[a].length) continue;
      const b = adj[a][Math.floor(rand() * adj[a].length)];
      if (!picked[b]) { picked[b] = 1; order.push(b); }
    }
    for (let i = 0; i < N; i++) if (!picked[i]) order.push(i);
    return fill(adj, order, f);
  },
};

function fill(adj, order, f) {
  const gate = new Uint8Array(adj.length);
  const budget = f * totalWrites(adj);
  let used = 0;
  for (const i of order) {
    if (used >= budget) break;
    gate[i] = 1;
    used += adj[i].length;
  }
  return gate;
}

// Worst-case worm (T = 1, every injection is followed): the largest set of agents a single seed
// can reach. Infection moves freely between ungated agents and stops at gated ones (which are
// themselves infected but pass nothing on). So the answer is the largest connected component of
// the ungated subgraph plus the gated agents adjacent to it, or 1 + nothing for a gated seed.
// Deterministic: a guarantee that holds for every transmissibility.
export function worstCase(adj, gate) {
  const N = adj.length;
  const parent = Int32Array.from({ length: N }, (_, i) => i);
  const find = (x) => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
  for (let u = 0; u < N; u++) if (!gate[u]) for (const v of adj[u]) if (!gate[v] && u < v) {
    const a = find(u), b = find(v);
    if (a !== b) parent[a] = b;
  }
  const size = new Map();
  for (let u = 0; u < N; u++) if (!gate[u]) { const r = find(u); size.set(r, (size.get(r) ?? 0) + 1); }
  const boundary = new Map(); // root -> Set of gated neighbours
  for (let u = 0; u < N; u++) if (gate[u]) for (const v of adj[u]) if (!gate[v]) {
    const r = find(v);
    if (!boundary.has(r)) boundary.set(r, new Set());
    boundary.get(r).add(u);
  }
  let best = gate.some((x) => x) ? 1 : 0;
  for (const [r, n] of size) best = Math.max(best, n + (boundary.get(r)?.size ?? 0));
  return best;
}

export function writeShare(adj, gate) {
  let g = 0, t = 0;
  for (let i = 0; i < adj.length; i++) { t += adj[i].length; if (gate[i]) g += adj[i].length; }
  return g / t;
}
export const nodeShare = (gate) => gate.reduce((s, x) => s + x, 0) / gate.length;
