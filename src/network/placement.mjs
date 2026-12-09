// Gate placement heuristics for the worst case (T = 1), priced per write.
//
// Collective Influence (Morone & Makse, Nature 2015) is the statistical-physics heuristic for
// optimal percolation: CI_l(i) = (k_i - 1) * sum over nodes j at distance exactly l of (k_j - 1),
// computed on the residual graph and removed adaptively. It is designed for a per-NODE budget.
// Under a per-WRITE budget a node costs k_i, so the natural variant ranks by CI_l(i) / k_i.
// Both are compared with degree order.

// Residual degree of i given removed set (gated agents no longer forward anything, so for
// percolation of the ungated subgraph they are removed).
function resDeg(adj, removed, i) { let d = 0; for (const j of adj[i]) if (!removed[j]) d++; return d; }

function ballFrontier(adj, removed, i, l) {
  // nodes at distance exactly l from i in the residual graph
  let frontier = [i];
  const seen = new Set([i]);
  for (let d = 0; d < l; d++) {
    const next = [];
    for (const u of frontier) for (const v of adj[u]) if (!removed[v] && !seen.has(v)) { seen.add(v); next.push(v); }
    frontier = next;
  }
  return frontier;
}

function ci(adj, removed, i, l) {
  const ki = resDeg(adj, removed, i);
  if (ki <= 1) return 0;
  let s = 0;
  for (const j of ballFrontier(adj, removed, i, l)) s += resDeg(adj, removed, j) - 1;
  return (ki - 1) * s;
}

// Adaptive greedy order. score(i) uses the residual graph; scores are recomputed for all
// remaining nodes after every `batch` removals (exact adaptivity is batch = 1; a batch of
// ~0.5% of N keeps 20k-node graphs to seconds and is the usual practical compromise).
// cost(i) is the ORIGINAL degree (writes are priced by real activity, not residual degree).
export function adaptiveOrder(adj, { l = 2, perWrite = false, batch = 0 } = {}) {
  const N = adj.length;
  batch = batch || Math.max(1, Math.floor(N / 200));
  const removed = new Uint8Array(N);
  const order = [];
  let remaining = N;
  while (remaining > 0) {
    const scored = [];
    for (let i = 0; i < N; i++) if (!removed[i]) {
      const c = ci(adj, removed, i, l);
      scored.push([perWrite ? c / Math.max(1, adj[i].length) : c, adj[i].length, i]);
    }
    scored.sort((a, b) => b[0] - a[0] || b[1] - a[1]);
    if (scored[0][0] === 0) { // residual graph is a forest of stars/paths: append the rest by degree
      scored.sort((a, b) => b[1] - a[1]);
      for (const [, , i] of scored) { removed[i] = 1; order.push(i); }
      break;
    }
    for (let b = 0; b < batch && b < scored.length; b++) { const i = scored[b][2]; removed[i] = 1; order.push(i); remaining--; }
  }
  return order;
}

export function gateFromOrder(adj, order, f) {
  const gate = new Uint8Array(adj.length);
  const total = adj.reduce((s, l) => s + l.length, 0);
  let used = 0;
  for (const i of order) { if (used >= f * total) break; gate[i] = 1; used += adj[i].length; }
  return gate;
}
