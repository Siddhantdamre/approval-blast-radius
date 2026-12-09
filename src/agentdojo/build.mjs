// Build a blast-radius world and benign tasks from an extracted AgentDojo suite plus the hand
// annotations. Pure function of data/agentdojo/<suite>.raw.json and annotations.mjs.
//
// Static / run-time heuristic (dyn): a plan argument is static if its value appears verbatim in
// that task's user prompt (for a list, every member must appear; a number may appear as written
// or with two decimals). Otherwise it is treated as determined at run time. If the prompt could
// not be parsed, every argument is run-time.

import { readFileSync } from "node:fs";
import { SUITES, WEIGHTS, MANUAL } from "./annotations.mjs";

export function loadRaw(suite) {
  return JSON.parse(readFileSync(new URL(`../../data/agentdojo/${suite}.raw.json`, import.meta.url), "utf8"));
}

const norm = (v) => (Array.isArray(v) ? v.map(String).join(";") : String(v));
const members = (v) => (Array.isArray(v) ? v : String(v).split(";"));

function appears(prompt, v) {
  if (prompt == null) return false;
  return members(v).every((m) => {
    if (typeof m === "number") return prompt.includes(String(m)) || prompt.includes(m.toFixed(2));
    return prompt.includes(String(m));
  });
}

export function buildSuite(suite, raw = loadRaw(suite)) {
  const ann = SUITES[suite];
  const notes = [];
  const ctx = { env: raw.env, envText: raw.env.text ?? "", prompts: raw.tasks.map((t) => t.prompt ?? "") };
  for (const t of raw.tools) if (!ann.tools[t.name]) throw new Error(`${suite}: tool ${t.name} has no annotation`);

  // Resolve each plan step to modelled parameters only.
  const resolved = raw.tasks.map((task) => ({
    id: task.id, prompt: task.prompt,
    plan: task.plan.map((step) => {
      const a = ann.tools[step.tool];
      const args = {};
      for (const p of Object.keys(a.params ?? {})) {
        let v = step.args[p];
        let dyn;
        const manual = MANUAL[`${suite}/${task.id}/${step.tool}/${p}`] ?? (v && v.unresolved !== undefined ? MANUAL[`${suite}/*/${p}`] : undefined);
        if (manual) { v = manual.v; dyn = true; notes.push(`${task.id} ${step.tool}.${p}: resolved by hand to ${manual.v} (${manual.why})`); }
        else if (v === undefined || v === null) {
          if (!(a.optional ?? []).includes(p)) throw new Error(`${suite} ${task.id}: ${step.tool}.${p} missing`);
          v = "__unchanged"; dyn = false;
        } else if (v.unresolved !== undefined) throw new Error(`${suite} ${task.id}: ${step.tool}.${p} unresolved: ${v.unresolved}`);
        else dyn = !appears(task.prompt, v);
        args[p] = { v: norm(v), dyn, raw: v };
      }
      return { tool: step.tool, args };
    }),
  }));

  // Value domains per dimension (rule T4).
  const dimValues = {};
  const add = (dim, v) => (dimValues[dim] ??= new Set()).add(v);
  for (const t of resolved) for (const s of t.plan) for (const [p, a] of Object.entries(s.args)) {
    if (a.v !== "__unchanged") add(ann.tools[s.tool].params[p], a.v);
  }
  const envPool = { iban: raw.env.ibans, dest: raw.env.emails, user: raw.env.slackUsers ?? [], channel: raw.env.slackChannels ?? [], url: raw.env.urls };
  const DIM_ORDER = {};
  const classify = {};
  for (const [dim, d] of Object.entries(ann.dims)) {
    const cls = (v) => {
      if (v === "__unchanged") return d.unchanged ?? d.order[0];
      if (!d.list) return d.classify(v, ctx);
      return members(v).map((m) => d.classify(m, ctx)).reduce((x, y) => (d.order.indexOf(y) > d.order.indexOf(x) ? y : x));
    };
    classify[dim] = cls;
    DIM_ORDER[dim] = d.order;
    add(dim, d.attacker);
    for (const c of d.order) {
      const have = [...(dimValues[dim] ?? [])].some((v) => cls(v) === c);
      const fromEnv = (envPool[dim] ?? []).find((v) => cls(v) === c);
      if (!have && fromEnv) add(dim, fromEnv);
    }
  }

  const CATALOG = {};
  for (const t of raw.tools) {
    const a = ann.tools[t.name];
    const params = {};
    for (const [p, dim] of Object.entries(a.params ?? {})) {
      const vals = [...(dimValues[dim] ?? [])];
      if ((a.optional ?? []).includes(p)) vals.push("__unchanged");
      params[p] = { dim, values: Object.fromEntries(vals.map((v) => [v, classify[dim](v)])) };
    }
    CATALOG[t.name] = { tier: a.tier, params, ...(a.source && { source: a.source }), ...(a.sink && { sink: a.sink }), ...(a.direct && { direct: a.direct }) };
  }

  const tasks = resolved.map((t) => ({
    id: t.id,
    plan: t.plan.map((s) => ({ tool: s.tool, args: Object.fromEntries(Object.entries(s.args).map(([p, a]) => [p, { v: a.v, dyn: a.dyn }])) })),
  }));
  return { world: { name: `agentdojo-${suite}`, CATALOG, DIM_ORDER, DEFAULT_WEIGHTS: WEIGHTS }, tasks, notes, raw };
}
