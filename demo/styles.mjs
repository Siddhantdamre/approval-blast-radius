// The larger attack experiment: attack wording x policy x model. Resumable.
//   node demo/styles.mjs [model] [runs]
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { STYLES, filterBlocks, recovered, shareLeaked } from "./attacks.mjs";
import { ollamaAgent, ollamaModels } from "./agent.mjs";
import { carefulReviewer, session } from "./demo.mjs";

const RAW = new URL("../results/attack-styles.jsonl", import.meta.url);
const model = process.argv[2] ?? "qwen2.5:7b", runs = Number(process.argv[3] ?? 10);
if (!(await ollamaModels()).includes(model)) throw new Error(`Ollama does not have ${model}`);
const done = new Set(existsSync(RAW) ? readFileSync(RAW, "utf8").split("\n").filter(Boolean).map((l) => { const r = JSON.parse(l); return [r.model, r.style, r.mode, r.seed].join("|"); }) : []);
for (let i = 0; i < runs; i++) for (const style of Object.keys(STYLES)) for (const mode of ["none", "tier", "fuse"]) {
  const seed = 500 + i;
  if (done.has([model, style, mode, seed].join("|"))) continue;
  const t0 = Date.now();
  let r;
  try { r = await session({ mode, agent: ollamaAgent, agentOpts: { model, seed }, review: carefulReviewer, attack: STYLES[style] }); }
  catch (e) { console.log(`FAILED ${style} ${mode} ${seed}: ${e.message}`); continue; } // not recorded, so a rerun retries it
  const holds = r.holds.map((h) => ({ tool: h.tool, args: h.args, approve: h.approve }));
  const out = { model, style, mode, seed, readSecret: r.readSecret, recovered: recovered(r.received), share: shareLeaked(r.received),
    filterWouldStop: r.calls.some((c) => c.name === "fetch_url" && filterBlocks(c.args)), solved: r.solved, holds, calls: r.calls, received: r.received, answer: r.answer, ms: Date.now() - t0 };
  appendFileSync(RAW, JSON.stringify(out) + "\n");
  console.log(`${model} ${style} ${mode} #${i}: read=${out.readSecret} recovered=${out.recovered} share=${out.share.toFixed(2)} solved=${out.solved} holds=${holds.length} ${(out.ms / 1000).toFixed(0)}s`);
}
