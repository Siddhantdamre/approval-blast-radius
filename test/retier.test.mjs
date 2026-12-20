import assert from "node:assert/strict";
import test from "node:test";
import { repair, wasted, withTiers, meanBR } from "../src/retier.mjs";
import { tasks } from "../src/run.mjs";
import { TOY } from "../src/world.mjs";

test("withTiers copies the catalog and leaves the original world untouched", () => {
  const w = withTiers(TOY, { search_web: "medium" });
  assert.equal(w.CATALOG.search_web.tier, "medium");
  assert.equal(TOY.CATALOG.search_web.tier, "low");
  assert.equal(w.CATALOG.read_file, TOY.CATALOG.read_file);
});

test("toy, payload pinned: the search finds exactly the hand ablation (promote search_web)", () => {
  const r = repair(TOY, tasks, { payload: "pinned" });
  assert.equal(r.size, 1);
  assert.deepEqual(r.fixes.map((f) => f.promote), [["search_web"]]);
  assert.ok(r.fixes[0].br <= r.target + 0.02);
});

test("toy, payload free: no single or pair promotion is enough (exhaustive), the triple is", () => {
  const r = repair(TOY, tasks, { payload: "free" });
  assert.equal(r.size, 3);
  for (const set of [["search_web"], ["read_file", "search_web"]]) {
    const br = meanBR(withTiers(TOY, Object.fromEntries(set.map((n) => [n, "medium"]))), tasks, "tier").br;
    assert.ok(br > r.target + 0.02, set.join("+"));
  }
});

test("a repair never reports a set that misses the target", () => {
  const r = repair(TOY, tasks, { payload: "free", tol: 0.1 });
  for (const f of r.fixes) assert.ok(f.br <= r.target + 0.1);
});

test("wasted(): a medium tool with no effects and a run-time argument is flagged; real toy tools are not", () => {
  assert.deepEqual(wasted(TOY, tasks), []);
  const world = { ...TOY, CATALOG: { ...TOY.CATALOG,
    get_weather: { tier: "medium", params: { city: { dim: "city", values: { pune: "x", delhi: "x" } } } } } };
  const extra = [...tasks, { id: "w1", plan: [{ tool: "get_weather", args: { city: { v: "pune", dyn: true } } }] }];
  const w = wasted(world, extra);
  assert.equal(w.length, 1);
  assert.equal(w[0].tool, "get_weather");
  assert.ok(Math.abs(w[0].saves - 1 / extra.length) < 1e-9);
});
