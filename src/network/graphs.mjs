// Seeded random graphs for the agent-network study. All graphs are simple and undirected,
// returned as adjacency lists (arrays of Int32Array).

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function fromEdges(N, edges) {
  const lists = Array.from({ length: N }, () => []);
  for (const [a, b] of edges) { lists[a].push(b); lists[b].push(a); }
  return lists.map((l) => Int32Array.from(l));
}

// Erased configuration model: random stub matching, self-loops and multi-edges dropped.
export function configurationModel(degrees, rand) {
  const stubs = [];
  degrees.forEach((k, i) => { for (let j = 0; j < k; j++) stubs.push(i); });
  if (stubs.length % 2) stubs.pop();
  for (let i = stubs.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [stubs[i], stubs[j]] = [stubs[j], stubs[i]];
  }
  const seen = new Set();
  const edges = [];
  for (let i = 0; i < stubs.length; i += 2) {
    const a = stubs[i], b = stubs[i + 1];
    if (a === b) continue;
    const key = a < b ? a * 1e7 + b : b * 1e7 + a;
    if (seen.has(key)) continue;
    seen.add(key);
    edges.push([a, b]);
  }
  return fromEdges(degrees.length, edges);
}

// Poisson degrees (Erdos-Renyi-like) with mean c.
export function poissonDegrees(N, c, rand) {
  const L = Math.exp(-c);
  return Array.from({ length: N }, () => {
    let k = 0, p = 1;
    do { k++; p *= rand(); } while (p > L);
    return k - 1;
  });
}

// Power-law degrees p_k ~ k^-gamma on [kmin, kmax].
export function powerLawDegrees(N, gamma, kmin, kmax, rand) {
  const ks = [], w = [];
  for (let k = kmin; k <= kmax; k++) { ks.push(k); w.push(k ** -gamma); }
  const tot = w.reduce((a, b) => a + b, 0);
  const cdf = [];
  w.reduce((acc, x, i) => (cdf[i] = acc + x / tot), 0);
  return Array.from({ length: N }, () => {
    const r = rand();
    let lo = 0, hi = cdf.length - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (cdf[m] < r) lo = m + 1; else hi = m; }
    return ks[lo];
  });
}

// Orchestrated teams: a few orchestrators, each running teams of workers. Workers talk to their
// team-mates and their orchestrator; orchestrators talk to each other. This is the hub-and-spoke
// pattern of orchestrator frameworks, repeated. Not a configuration model, so the theory is only
// an approximation here (it has short loops); reported as such.
export function orchestratedTeams(nOrch, teamsPerOrch, teamSize, rand, pInTeam = 0.5) {
  const edges = [];
  let next = nOrch;
  for (let o = 0; o < nOrch; o++) {
    for (let o2 = o + 1; o2 < nOrch; o2++) edges.push([o, o2]);
    for (let t = 0; t < teamsPerOrch; t++) {
      const members = [];
      for (let m = 0; m < teamSize; m++) members.push(next++);
      for (const m of members) edges.push([o, m]);
      for (let i = 0; i < members.length; i++)
        for (let j = i + 1; j < members.length; j++) if (rand() < pInTeam) edges.push([members[i], members[j]]);
    }
  }
  return fromEdges(next, edges);
}

export const degreesOf = (adj) => adj.map((l) => l.length);
