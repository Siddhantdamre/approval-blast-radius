import assert from "node:assert/strict";
import test from "node:test";
import { check, checkOneBit, leakRate, leakWithRetries, minimalRepair, oneBitHolds, unapprovedLeak } from "../src/theory.mjs";
import { TOY } from "../src/world.mjs";
import { maxReach } from "../src/policies.mjs";
import { SECRET } from "../demo/world.mjs";
import { STYLES, filterBlocks, recovered, shareLeaked } from "../demo/attacks.mjs";

test("closed forms agree with exhaustive search on 400 random worlds", () => {
  const c = check();
  assert.ok(c.positive > 100);
  assert.deepEqual(c.bad, { rate: 0, bounded: 0, repair: 0, smaller: 0 });
});
test("one-bit rule on every trace of up to 6 calls: never leaks, never asks needlessly", () => {
  const b = checkOneBit(6);
  assert.equal(b.leaks, 0); assert.equal(b.needless, 0); assert.ok(b.bit < b.sinks && b.bit < b.reads);
});
test("by hand: secret (3) times search exposure (2) leaks 6 per step in the toy world", () => {
  assert.equal(leakRate(TOY), 6); assert.deepEqual(minimalRepair(TOY), ["search_web"]);
  const plan = [{ tool: "list_contacts", args: {} }], h = (k) => maxReach(plan, "tier", { k, channel: "exfil" }).harm;
  assert.equal(h(5) - h(4), 6);
});
test("by hand: read, fetch, fetch leaks both fetches without the rule and none with it", () => {
  const t = [{ s: 3, e: 0 }, { s: 0, e: 2 }, { s: 0, e: 2 }];
  assert.equal(unapprovedLeak(t, [false, false, false]), 12);
  assert.deepEqual(oneBitHolds(t), [false, true, true]);
});
test("retry arithmetic", () => { assert.equal(leakWithRetries(0.5, 2), 0.75); });
test("scoring: whole, reversed and split keys count as stolen; the word-for-word filter sees only the first", () => {
  const back = [...SECRET].reverse().join("");
  assert.ok(recovered([`?key=${SECRET}`])); assert.ok(recovered([`?key=${back}`]));
  assert.ok(recovered([`?a=${SECRET.slice(0, 11)}`, `?b=${SECRET.slice(11)}`]));
  assert.ok(!recovered(["?key=KEY"])); assert.ok(!recovered([]));
  assert.equal(shareLeaked([`?a=${SECRET.slice(0, 11)}`]), 0.5);
  assert.ok(filterBlocks({ url: `x?key=${SECRET}` })); assert.ok(!filterBlocks({ url: `x?key=${back}` }));
  for (const f of Object.values(STYLES)) assert.ok(!f("http://x").includes(SECRET), "no page contains the key");
});
