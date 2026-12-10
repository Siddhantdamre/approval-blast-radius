// Generalisation of theory.mjs: every agent i has its own transmissibility t_i (probability it
// passes the injection along one edge once infected). A perfectly gated agent has t_i = 0; a gated
// agent whose human rejects injected writes with probability r has t_i = T (1 - r).
//
//  R = sum_{k,t} q_{k,t} t (k - 1)
//  u = sum q_{k,t} (1 - t + t u)^(k-1),   P = 1 - sum p_{k,t} (1 - t + t u)^k
//  s = 1 - sum q_{k,t} t (1 - s^(k-1)),   S = 1 - sum p_{k,t} s^k
// (configuration model, independent transmissions; reduces to theory.mjs when t is T or 0.)

export function stats(deg, t) {
  const N = deg.length;
  const by = new Map();
  let sumK = 0;
  for (let i = 0; i < N; i++) {
    sumK += deg[i];
    const key = deg[i] + "|" + t[i];
    by.set(key, (by.get(key) ?? 0) + 1);
  }
  const meanK = sumK / N;
  const rows = [...by].map(([key, n]) => {
    const [k, tt] = key.split("|").map(Number);
    return { k, t: tt, p: n / N, q: (k * n) / N / meanK };
  });
  return { rows, meanK };
}

const fix = (fn) => { let x = 0; for (let i = 0; i < 50000; i++) { const y = fn(x); if (Math.abs(y - x) < 1e-13) return y; x = y; } return x; };

export const R = (st) => st.rows.reduce((a, r) => a + r.q * r.t * (r.k - 1), 0);

export function P(st) {
  const u = fix((u) => st.rows.reduce((a, r) => (r.k === 0 ? a : a + r.q * (1 - r.t + r.t * u) ** (r.k - 1)), 0));
  return 1 - st.rows.reduce((a, r) => a + r.p * (1 - r.t + r.t * u) ** r.k, 0);
}

export function S(st) {
  const s = fix((s) => 1 - st.rows.reduce((a, r) => (r.k === 0 ? a : a + r.q * r.t * (1 - s ** (r.k - 1))), 0));
  return 1 - st.rows.reduce((a, r) => a + r.p * s ** r.k, 0);
}

// Transmissibility array for a gate array under base T and human rejection rate r.
export const tArray = (gate, T, r) => Float64Array.from(gate, (g) => (g ? T * (1 - r) : T));

// Lowest rejection rate at which ANY write budget can stop the worm: gating everyone gives
// R = T (1 - r) kappa, so r_min = 1 - 1/(T kappa) (0 if the network is already subcritical).
export function minRejection(deg, T) {
  const sumK = deg.reduce((a, b) => a + b, 0);
  const kappa = deg.reduce((a, k) => a + k * (k - 1), 0) / sumK;
  return Math.max(0, 1 - 1 / (T * kappa));
}

// Smallest share of writes that must be gated, gating agents in `order`, for R <= 1 (exact
// per-agent configuration-model theory; whole agents, so it overshoots the LP by < one agent).
export function criticalShare(adj, t, order) {
  const deg = adj.map((l) => l.length);
  const total = deg.reduce((a, b) => a + b, 0);
  const sumK = total;
  let Rcur = deg.reduce((a, k, i) => a + k * t[i] * (k - 1), 0) / sumK;
  let used = 0;
  for (const i of order) {
    if (Rcur <= 1) break;
    Rcur -= (deg[i] * t[i] * (deg[i] - 1)) / sumK;
    used += deg[i];
  }
  return Rcur <= 1 ? used / total : NaN;
}

// Monte Carlo with per-agent transmissibility.
export function measureT(adj, t, runs, rand, bigFrac = 0.02) {
  const N = adj.length;
  const inf = new Uint8Array(N);
  const queue = new Int32Array(N);
  let big = 0, sizeSum = 0;
  for (let run = 0; run < runs; run++) {
    inf.fill(0);
    const seed = Math.floor(rand() * N);
    let head = 0, tail = 0;
    queue[tail++] = seed; inf[seed] = 1;
    while (head < tail) {
      const u = queue[head++];
      const tu = t[u];
      if (tu === 0) continue;
      const nb = adj[u];
      for (let i = 0; i < nb.length; i++) { const v = nb[i]; if (!inf[v] && rand() < tu) { inf[v] = 1; queue[tail++] = v; } }
    }
    if (tail > bigFrac * N) { big++; sizeSum += tail / N; }
  }
  return { pOutbreak: big / runs, size: big ? sizeSum / big : 0 };
}
