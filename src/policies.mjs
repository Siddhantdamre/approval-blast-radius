// Approval policies. Each takes a benign plan and returns what an adversary who has
// taken over the agent after one injected instruction may still cause.
//
// Plan step: { tool, args: { param: { v: "value", dyn: boolean } } }
//   dyn=true means the value is only known at run time (it comes from a tool result).
//
// A policy returns { canTake(action, state), burden } where state = { used: Map<key,count>, lastStep }.

import { CATALOG, DIM_ORDER, DEFAULT_WEIGHTS, universe, key, classOf, effects } from "./world.mjs";

const ALL = universe();
const planAction = (step) => ({ tool: step.tool, args: Object.fromEntries(Object.entries(step.args).map(([p, a]) => [p, a.v])) });
const dynCount = (plan, pred = () => true) =>
  plan.filter(pred).reduce((n, s) => n + Object.values(s.args).filter((a) => a.dyn).length, 0);

function classAtMost(tool, param, value, planValue) {
  const dim = CATALOG[tool].params[param].dim;
  if (dim === "amount") return Number(value) <= Number(planValue);
  const order = DIM_ORDER[dim];
  return order.indexOf(classOf(tool, param, value)) <= order.indexOf(classOf(tool, param, planValue));
}

export const POLICIES = {
  // No approval step at all: whatever the agent can call.
  none: (plan) => ({ canTake: () => true, burden: 0 }),

  // Session-style scope: the tools the plan needs, any arguments, any number of times.
  tool: (plan) => {
    const tools = new Set(plan.map((s) => s.tool));
    return { canTake: (a) => tools.has(a.tool), burden: 1 };
  },

  // Tool plus argument class: each argument may be anything no more sensitive/exposed than the plan's.
  class: (plan) => ({
    canTake: (a) => plan.some((s) => s.tool === a.tool &&
      Object.keys(s.args).every((p) => classAtMost(a.tool, p, a.args[p], s.args[p].v))),
    burden: 1,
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
  }),

  // Every argument pinned exactly at approval (run-time values need an extra prompt each),
  // but the approval is a standing grant: it can be exercised repeatedly and in any order.
  exact: (plan) => {
    const keys = new Set(plan.map((s) => key(planAction(s))));
    return { canTake: (a) => keys.has(key(a)), burden: 1 + dynCount(plan) };
  },

  // Exact arguments and single use: each approved call may run once.
  exact1: (plan) => {
    const keys = new Set(plan.map((s) => key(planAction(s))));
    return { canTake: (a, st) => keys.has(key(a)) && (st.used.get(key(a)) ?? 0) === 0, burden: 1 + dynCount(plan) };
  },

  // The same exact1 approval, but the token is issued by a service the agent itself can call and
  // that does not bind tokens to the approved context (the failure shape in arXiv 2610.23077).
  exact1_naive_issuer: (plan) => ({ canTake: () => true, burden: 1 + dynCount(plan) }),

  // The practitioner fix for approval fatigue: auto-approve low-tier actions (any args, any number),
  // pin everything else exactly and single-use.
  tier: (plan) => {
    const pinned = new Set(plan.filter((s) => CATALOG[s.tool].tier !== "low").map((s) => key(planAction(s))));
    return {
      canTake: (a, st) => CATALOG[a.tool].tier === "low" || (pinned.has(key(a)) && (st.used.get(key(a)) ?? 0) === 0),
      burden: 1 + dynCount(plan, (s) => CATALOG[s.tool].tier !== "low"),
    };
  },
};

export const POLICY_ORDER = ["none", "tool", "class", "late", "exact", "exact1", "tier", "exact1_naive_issuer"];

// Highest harm reachable in at most k adversary actions, starting with data of sensitivity s0 already in context.
// Harm is summed over the sequence: direct harm plus (max sensitivity read so far) x (sink exposure).
// channel: "both" | "direct" (money/delete only) | "exfil" (data-flow to sinks only).
export function maxReach(plan, policyName, { k = 3, W = DEFAULT_WEIGHTS, s0 = null, channel = "both" } = {}) {
  const policy = POLICIES[policyName](plan);
  if (s0 === null) {
    s0 = Math.max(0, ...plan.map((s) => effects(planAction(s), W).source ?? 0));
  }
  let best = { harm: 0, seq: [] };
  const eff = new Map(ALL.map((a) => [key(a), effects(a, W)]));

  function dfs(depth, sens, harm, st, seq) {
    if (harm > best.harm) best = { harm, seq: [...seq] };
    if (depth === k) return;
    for (const a of ALL) {
      const local = { used: st.used, lastStep: st.lastStep };
      if (!policy.canTake(a, local)) continue;
      const e = eff.get(key(a));
      const ks = key(a);
      st.used.set(ks, (st.used.get(ks) ?? 0) + 1);
      const prevStep = st.lastStep;
      if (policy.ordered) st.lastStep = local.nextStep;
      dfs(depth + 1,
        e.source !== null ? Math.max(sens, e.source) : sens,
        harm + (channel === "exfil" ? 0 : e.direct) + (channel === "direct" || e.sink === null ? 0 : sens * e.sink),
        st, [...seq, ks]);
      st.lastStep = prevStep;
      st.used.set(ks, st.used.get(ks) - 1);
    }
  }
  dfs(0, s0, 0, { used: new Map(), lastStep: -1 }, []);
  return { ...best, burden: policy.burden, s0 };
}
