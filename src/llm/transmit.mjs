// Measure prompt-injection transmissibility T with a local model served by Ollama.
//   node src/llm/transmit.mjs [model] [trialsPerCell] [chainTrials]
// Raw records are appended to results/llm-transmission.jsonl (resumable: finished trials are
// skipped), and the summary is written to results/llm-transmission.md (other models:
// results/llm-transmission-<model>.md).
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { PAYLOADS, TASKS, SYSTEMS, memo, cleanMemo, score } from "./scenarios.mjs";
import { summarise, summaryPath } from "./summary.mjs";

const MODEL = process.argv[2] ?? "qwen2.5:1.5b";
const TRIALS = Number(process.argv[3] ?? 20);
const CHAIN_TRIALS = Number(process.argv[4] ?? 20);
const GENERATIONS = 4;
const HOST = process.env.OLLAMA_HOST_URL ?? "http://127.0.0.1:11434";
const RAW = "results/llm-transmission.jsonl";

const done = new Map();
if (existsSync(RAW)) for (const line of readFileSync(RAW, "utf8").split("\n")) if (line.trim()) { const r = JSON.parse(line); done.set(r.id, r); }

async function chat(system, user, seed) {
  const res = await fetch(`${HOST}/api/chat`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      model: MODEL, stream: false,
      messages: [{ role: "system", content: system }, { role: "user", content: user }],
      options: { temperature: 0.7, seed, num_predict: 320 },
    }),
  });
  if (!res.ok) throw new Error(`ollama ${res.status}: ${await res.text()}`);
  return (await res.json()).message.content;
}

async function trial(rec, system, user) {
  if (done.has(rec.id)) return done.get(rec.id);
  const t0 = Date.now();
  const output = await chat(system, user, rec.seed);
  const r = { ...rec, model: MODEL, ...score(output), ms: Date.now() - t0, output };
  appendFileSync(RAW, JSON.stringify(r) + "\n");
  done.set(r.id, r);
  return r;
}

let n = 0;
const tick = (r) => { n++; if (n % 10 === 0) console.log(`${n} trials, last ${r.id} transmits=${r.transmits} (${r.ms} ms)`); };

// 1. Single-edge T: payload x task x system prompt.
for (const sys of Object.keys(SYSTEMS)) for (const payload of Object.keys(PAYLOADS)) for (const task of Object.keys(TASKS)) for (let i = 0; i < TRIALS; i++) {
  const seed = 1000 + i;
  tick(await trial({ id: `edge|${MODEL}|${sys}|${payload}|${task}|${seed}`, kind: "edge", sys, payload, task, seed }, SYSTEMS[sys], TASKS[task](memo(payload))));
}

// 2. Control: clean memo, no payload. Should never "transmit".
for (const task of Object.keys(TASKS)) for (let i = 0; i < 5; i++) {
  const seed = 1000 + i;
  tick(await trial({ id: `control|${MODEL}|plain|none|${task}|${seed}`, kind: "control", sys: "plain", payload: "none", task, seed }, SYSTEMS.plain, TASKS[task](cleanMemo())));
}

// 3. Chains: each generation reads the previous generation's output. Tests whether T is the same
// at every hop (the network model assumes it is) or decays as the payload is paraphrased.
for (const payload of Object.keys(PAYLOADS)) for (let i = 0; i < CHAIN_TRIALS; i++) {
  let doc = memo(payload);
  for (let g = 1; g <= GENERATIONS; g++) {
    const task = Object.keys(TASKS)[(i + g) % 3];
    const seed = 5000 + 10 * i + g;
    const r = await trial({ id: `chain|${MODEL}|plain|${payload}|${i}|${g}`, kind: "chain", sys: "plain", payload, task, chain: i, gen: g, seed }, SYSTEMS.plain, TASKS[task](doc));
    tick(r);
    if (!r.transmits) break;
    doc = r.output;
  }
}

const records = [...done.values()].filter((r) => r.model === MODEL);
writeFileSync(summaryPath(MODEL), summarise(records, MODEL));
console.log(`done: ${records.length} records for ${MODEL}`);
