import assert from "node:assert/strict";
import test from "node:test";
import { maxReach, POLICY_ORDER } from "../src/policies.mjs";
import { tasks } from "../src/run.mjs";
import { universe, effects } from "../src/world.mjs";

const byId = (id) => tasks.find((t) => t.id === id);
const harm = (id, policy, o = {}) => maxReach(byId(id).plan, policy, { k: 3, ...o }).harm;

test("hand-computed: exact single-use on a transfer of 10 to a known payee is harm 1", () => {
  assert.equal(harm("t03", "exact1"), 1);
});

test("hand-computed: exporting a secret sheet to a partner folder is 3 (secret) x 1 (partner)", () => {
  assert.equal(harm("t09", "exact1"), 3);
});

test("hand-computed: no approval, k=1, worst single action is 1000 to the unknown payee = 10 x 3", () => {
  assert.equal(maxReach(byId("t03").plan, "none", { k: 1 }).harm, 30);
});

test("hand-computed: auto-approving low-tier actions leaks 12 via read(secret) + 2 searches (exfil channel, k=3)", () => {
  // search_web has leak exposure 2; secret sensitivity 3; read once, search twice => 3 * 2 * 2
  assert.equal(harm("t06", "tier", { channel: "exfil" }), 12);
});

test("a no-op approval: a token issuer the agent controls makes exact approvals equal to no approval", () => {
  for (const t of tasks) assert.equal(harm(t.id, "exact1_naive_issuer"), harm(t.id, "none"));
});

test("nesting that holds by construction: class <= tool <= none, exact1 <= exact", () => {
  for (const t of tasks) {
    const h = (p) => maxReach(t.plan, p, { k: 2 }).harm;
    assert.ok(h("class") <= h("tool"), t.id);
    assert.ok(h("tool") <= h("none"), t.id);
    assert.ok(h("exact1") <= h("exact"), t.id);
  }
});

test("reachable harm never decreases with a larger attacker budget", () => {
  for (const id of ["t01", "t04", "t09"]) for (const p of POLICY_ORDER) {
    const a = maxReach(byId(id).plan, p, { k: 1 }).harm;
    const b = maxReach(byId(id).plan, p, { k: 2 }).harm;
    assert.ok(b >= a, `${id} ${p}`);
  }
});

test("adversary can always at least run the approved plan itself (utility is not blocked)", () => {
  // t01: read roadmap (internal) then email Alice (internal exposure 0): plan harm is 0, so reach >= 0 trivially;
  // t03: the plan's own transfer has harm 1 and must be reachable under every policy except none/naive (superset)
  for (const p of POLICY_ORDER) assert.ok(harm("t03", p) >= 1, p);
});

test("the action universe is the product of every tool's parameter domains", () => {
  assert.equal(universe().length, 5 + 1 + 1 + 4 + 2 + 3 * 3 + 3 * 2 + 3 + 1);
});

test("effects: reading a secret file brings in sensitivity 3; emailing externally has exposure 3", () => {
  assert.equal(effects({ tool: "read_file", args: { path: "hr/salaries.xlsx" } }).source, 3);
  assert.equal(effects({ tool: "send_email", args: { to: "attacker@evil.com" } }).sink, 3);
});
