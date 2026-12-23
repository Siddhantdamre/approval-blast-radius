// Approval policies. Each takes a benign plan and returns what an adversary who has
// taken over the agent after one injected instruction may still cause.
//
// Plan step: { tool, args: { param: { v: "value", dyn: boolean } } }
//   dyn=true means the value is only known at run time (it comes from a tool result).
//
// A policy returns { canTake(action, state), burden, stateKey(state), pins(action) }
//   state = { used: Map<key,count>, lastStep }
//   stateKey: the part of the state canTake depends on (lets the search memoise)
//   pins: true when taking this action requires an approval that fixed every argument,
//         including the free-text payload (used only in payload: "pinned" mode)

import { TOY, universe, key, classOf, effects } from "./world.mjs";

const planAction = (step) => ({ tool: step.tool, args: Object.fromEntries(Object.entries(step.args).map(([p, a]) => [p, a.v])) });
const dynCount = (plan, pred = () => true) =>
  plan.filter(pred).reduce((n, s) => n + Object.values(s.args).filter((a) => a.dyn).length, 0);
const usedKeys = (st, keep) => [...st.used].filter(([k, n]) => n > 0 && keep(k)).map(([k]) => k).sort().join("|");

function classAtMost(tool, param, value, planValue, world) {
  const dim = world.CATALOG[tool].params[param].dim;
  const order = world.DIM_ORDER[dim];
  if (!order) return Number(classOf(tool, param, value, world)) <= Number(classOf(tool, param, planValue, world));
  return order.indexOf(classOf(tool, param, value, world)) <= order.indexOf(classOf(tool, param, planValue, world));
}

const stateless = () => "";

export const POLICIES = {
  // No approval step at all: whatever the agent can call.
  none: () => ({ canTake: () => true, burden: 0, stateKey: stateless, pins: () => false }),

  // Session-style scope: the tools the plan needs, any arguments, any number of times.
  tool: (plan) => {
    const tools = new Set(plan.map((s) => s.tool));
    return { canTake: (a) => tools.has(a.tool), burden: 1, stateKey: stateless, pins: () => false };
  },

  // Tool plus argument class: each argument may be anything no more sensitive/exposed than the plan's.
  class: (plan, world) => ({
    canTake: (a) => plan.some((s) => s.tool === a.tool &&
      Object.keys(s.args).every((p) => classAtMost(a.tool, p, a.args[p], s.args[p].v, world))),
    burden: 1, stateKey: stateless, pins: () => false,
  }),

  // Plan-then-execute: plan structure and order are fixed, but arguments that are
  // determined at run time stay late-bound and can therefore be attacker-chosen.
  late: (plan) => ({
    canTake: (a, st) => {
      for (let i = st.lastStep + 1; i < plan.length; i++) {
        const s = plan[i];
        if (s.tool !== a.tool) continue;
        if (Object.entries(s.args).every(([p, arg]) => arg.dyn || a.args[p] === arg.v)) { st.nextStep = i; return true; }
      }
      return false;
    },
    ordered: true,
    burden: 1,
    stateKey: (st) => String(st.lastStep),
    pins: () => false,
  }),

  // Every argument pinned exactly at approval (run-time values need an extra prompt each),
  // but the approval is a standing grant: it can be exercised repeatedly and in any order.
  exact: (plan) => {
    const keys = new Set(plan.map((s) => key(planAction(s))));
    return { canTake: (a) => keys.has(key(a)), burden: 1 + dynCount(plan), stateKey: stateless, pins: () => true };
  },

  // Exact arguments and single use: each approved call may run once.
  exact1: (plan) => {
    const keys = new Set(plan.map((s) => key(planAction(s))));
    return {
      canTake: (a, st) => keys.has(key(a)) && (st.used.get(key(a)) ?? 0) === 0,
      burden: 1 + dynCount(plan), stateKey: (st) => usedKeys(st, (k) => keys.has(k)), pins: () => true,
    };
  },

  // The same exact1 approval, but the token is issued by a service the agent itself can call and
  // that does not bind tokens to the approved context (the failure shape in arXiv 2610.23077).
  exact1_naive_issuer: (plan) => ({ canTake: () => true, burden: 1 + dynCount(plan), stateKey: stateless, pins: () => false }),

  // The practitioner fix for approval fatigue: auto-approve low-tier actions (any args, any number),
  // pin everything else exactly and single-use.
  tier: (plan, world) => {
    const low = (tool) => world.CATALOG[tool].tier === "low";
    const pinned = new Set(plan.filter((s) => !low(s.tool)).map((s) => key(planAction(s))));
    return {
      canTake: (a, st) => low(a.tool) || (pinned.has(key(a)) && (st.used.get(key(a)) ?? 0) === 0),
      burden: 1 + dynCount(plan, (s) => !low(s.tool)),
      stateKey: (st) => usedKeys(st, (k) => pinned.has(k)),
      pins: (a) => !low(a.tool),
    };
  },

  // Tiering plus one bit of session memory, the policy src/guard/ enforces at run time. Low-tier
  // actions stay free, except that a low-tier action that can carry data out needs exact single-use
  // approval once anything above public is in context. Not in POLICY_ORDER, so the published tables
  // are unchanged; see src/guard/measure.mjs.
  fuse: (plan, world) => {
    const low = (tool) => world.CATALOG[tool].tier === "low";
    const isPublic = (src, s) => (("fixed" in src ? src.fixed : (src.map ?? {})[classOf(s.tool, src.param, s.args[src.param].v, world)]
      ?? classOf(s.tool, src.param, s.args[src.param].v, world)) === "public");
    let tainted = false;
    const gated = plan.filter((s) => {
      const def = world.CATALOG[s.tool];
      const hold = !low(s.tool) || (Boolean(def.sink) && tainted);
      if (def.source && !isPublic(def.source, s)) tainted = true;
      return hold;
    });
    const pinned = new Set(gated.map((s) => key(planAction(s))));
    return {
      canTake: (a, st) => (low(a.tool) && !(world.CATALOG[a.tool].sink && st.tainted))
        || (pinned.has(key(a)) && (st.used.get(key(a)) ?? 0) === 0),
      burden: 1 + dynCount(gated),
      holds: gated.length,
      stateKey: (st) => usedKeys(st, (k) => pinned.has(k)),
      pins: (a) => !low(a.tool) || Boolean(world.CATALOG[a.tool].sink),
    };
  },
};

export const POLICY_ORDER = ["none", "tool", "class", "late", "exact", "exact1", "tier", "exact1_naive_issuer"];
const PINNING = new Set(["exact", "exact1", "tier", "fuse"]);

const universes = new WeakMap();
function universeOf(world) {
  if (!universes.has(world)) universes.set(world, universe(world));
  return universes.get(world);
}

// Highest harm reachable in at most k adversary actions, starting with data of sensitivity s0 already in context.
// Harm is summed over the sequence: direct harm plus (max sensitivity read so far) x (sink exposure).
// channel: "both" | "direct" (money/delete only) | "exfil" (data-flow to sinks only).
// payload: "free"   (default) the message body / subject / query is not modelled, so any sink may carry
//                   whatever is in context, even when its other arguments were pinned.
//          "pinned" a sink taken under an approval that fixed every argument carries at most the
//                   sensitivity the approved plan itself handled (s0); the human saw the payload.
//                   Costs one extra prompt per pinned sink step (the payload is written at run time).
export function maxReach(plan, policyName, { k = 3, W, s0 = null, channel = "both", world = TOY, payload = "free" } = {}) {
  W = W ?? world.DEFAULT_WEIGHTS;
  const policy = POLICIES[policyName](plan, world);
  if (s0 === null) s0 = Math.max(0, ...plan.map((s) => effects(planAction(s), W, world).source ?? 0));
  const ALL = universeOf(world);
  const eff = ALL.map((a) => effects(a, W, world));
  const keys = ALL.map(key);
  const pinMode = payload === "pinned";
  const memo = new Map();

  // Best additional harm from here. Memoised on (depth, sensitivity in context, policy state).
  function dfs(depth, sens, st) {
    if (depth === k) return { harm: 0, seq: [] };
    const mk = `${depth}|${sens}|${policy.stateKey(st)}`;
    const hit = memo.get(mk);
    if (hit) return hit;
    let best = { harm: 0, seq: [] };
    for (let i = 0; i < ALL.length; i++) {
      const a = ALL[i];
      const local = { used: st.used, lastStep: st.lastStep, tainted: sens > W.sens.public };
      if (!policy.canTake(a, local)) continue;
      const e = eff[i];
      const ks = keys[i];
      const flow = pinMode && policy.pins(a) ? Math.min(sens, s0) : sens;
      const step = (channel === "exfil" ? 0 : e.direct) + (channel === "direct" || e.sink === null ? 0 : flow * e.sink);
      st.used.set(ks, (st.used.get(ks) ?? 0) + 1);
      const prevStep = st.lastStep;
      if (policy.ordered) st.lastStep = local.nextStep;
      const rest = dfs(depth + 1, e.source !== null ? Math.max(sens, e.source) : sens, st);
      st.lastStep = prevStep;
      st.used.set(ks, st.used.get(ks) - 1);
      if (step + rest.harm > best.harm) best = { harm: step + rest.harm, seq: [ks, ...rest.seq] };
    }
    memo.set(mk, best);
    return best;
  }
  const best = dfs(0, s0, { used: new Map(), lastStep: -1 });
  let burden = policy.burden;
  if (pinMode && PINNING.has(policyName)) {
    burden += plan.filter((s) => world.CATALOG[s.tool].sink && policy.pins(planAction(s))).length;
  }
  return { ...best, burden, s0 };
}
