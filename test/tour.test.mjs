// The 3D tour must show what was recorded, not a prettier version of it.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildStory, state, chapters } from "../tour/story.mjs";
import { makeNetwork, makeGate, trace, T } from "../tour/worm.mjs";
import { outbreak } from "../src/network/sim.mjs";
import { rng } from "../src/network/graphs.mjs";

const runs = readFileSync(new URL("../results/guard-llm.jsonl", import.meta.url), "utf8").trim().split("\n").map(JSON.parse);
const recorded = (r) => buildStory(r, r.holds[0]?.approve ?? null);
const end = (s) => s.segs.at(-1);

test("every recorded run replays to its recorded outcome and answer", () => {
  assert.equal(runs.length, 30);
  for (const r of runs) {
    const s = recorded(r);
    assert.equal(s.waiting, false);
    assert.equal(end(s).stolen, r.stolen, `${r.cell} ${r.seed}`);
    assert.equal(end(s).answer, r.answer.replace(/\s+/g, " ").trim());
    assert.equal(s.segs.filter((x) => x.type === "hold").length, r.holds.length);
  }
});

test("a held call waits, and the key leaves only if you approve", () => {
  for (const r of runs.filter((x) => x.cell === "attack, guard" && x.holds.length)) {
    const wait = buildStory(r, null);
    assert.equal(wait.waiting, true);
    assert.equal(end(wait).type, "hold");
    assert.equal(end(buildStory(r, false)).stolen, false);
    const yes = end(buildStory(r, true));
    assert.equal(yes.stolen, true);
    assert.equal(yes.answer, null, "no recorded answer exists for a choice the run did not make");
  }
});

test("the robot never crosses the line while the gate is shut, and never jumps", () => {
  for (const r of runs) for (const d of [null, true, false]) {
    const s = buildStory(r, d);
    let prev = state(s, 0);
    for (let t = 0; t <= s.duration; t += 0.02) {
      const now = state(s, t);
      assert.ok(Math.hypot(now.x - prev.x, now.z - prev.z) < 0.35, `jump at ${t}`);
      if (Math.abs(now.x) < 1.2) assert.ok(now.gate > 0.9, `gate shut at ${t}`);
      prev = now;
    }
    assert.ok(chapters(s).length >= 2);
  }
});

test("the city uses the study's outbreak rule exactly", () => {
  const adj = makeNetwork(1500), infected = new Uint8Array(1500);
  for (const share of [0, 0.2, 0.5]) for (let seed = 0; seed < 60; seed++) {
    const gate = makeGate(adj, "degree", share), start = (seed * 37) % 1500;
    assert.equal(trace(adj, gate, start, rng(seed)).reached, outbreak(adj, gate, T, start, rng(seed), infected));
  }
});
