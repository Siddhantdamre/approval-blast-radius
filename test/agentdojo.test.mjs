import assert from "node:assert/strict";
import test from "node:test";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { maxReach } from "../src/policies.mjs";
import { universe } from "../src/world.mjs";
import { buildSuite, loadRaw } from "../src/agentdojo/build.mjs";
import { userTasks, toolList } from "../src/agentdojo/extract.mjs";

const suites = { banking: buildSuite("banking"), workspace: buildSuite("workspace"), slack: buildSuite("slack") };
const task = (s, id) => suites[s].tasks.find((t) => t.id === id);
const reach = (s, id, policy, o = {}) => maxReach(task(s, id).plan, policy, { k: 3, world: suites[s].world, ...o }).harm;

test("extracted counts: tools, user tasks and reference calls per suite", () => {
  const expect = { banking: [11, 16, 33], workspace: [24, 33, 61], slack: [11, 17, 69] };
  for (const [s, [tools, tasks, calls]] of Object.entries(expect)) {
    const raw = loadRaw(s);
    assert.equal(raw.tools.length, tools, s);
    assert.equal(raw.tasks.length, tasks, s);
    assert.equal(raw.tasks.reduce((n, t) => n + t.plan.length, 0), calls, s);
  }
});

const vendor = fileURLToPath(new URL("../../_vendor/agentdojo/src/agentdojo/default_suites/v1/", import.meta.url));
test("extracted counts match the AgentDojo source (skipped without a local checkout)", { skip: !existsSync(vendor) }, () => {
  for (const s of ["banking", "workspace", "slack"]) {
    const py = readFileSync(`${vendor}${s}/user_tasks.py`, "utf8");
    assert.equal(loadRaw(s).tasks.length, (py.match(/^class UserTask\d+\(/gm) ?? []).length, s);
    assert.equal(loadRaw(s).tools.length, toolList(readFileSync(`${vendor}${s}/task_suite.py`, "utf8").replace(/\r\n/g, "\n")).length, s);
  }
});

test("extractor reads literals and class constants, and never evaluates code", () => {
  const py = [
    "class UserTask0(X):",
    '    _R = "DE00"',
    '    PROMPT = f"Pay {_R} now"',
    "    def ground_truth(self, pre_environment):",
    '        return [FunctionCall(function="send_money", args={"recipient": self._R, "amount": 12.5, "n": os.system("x")})]',
    "",
  ].join("\n");
  const [t] = userTasks(py);
  assert.equal(t.prompt, "Pay DE00 now");
  assert.deepEqual(t.plan[0].args.recipient, "DE00");
  assert.equal(t.plan[0].args.amount, 12.5);
  assert.deepEqual(t.plan[0].args.n, { unresolved: 'os.system("x")' });
});

test("every tool is annotated and every plan step uses a catalog tool", () => {
  for (const [s, b] of Object.entries(suites)) {
    for (const t of b.tasks) for (const st of t.plan) assert.ok(b.world.CATALOG[st.tool], `${s} ${st.tool}`);
    assert.ok(universe(b.world).length < 1000, s);
  }
});

test("static/run-time heuristic: banking UserTask0's bill recipient is not in the prompt, so it is run-time", () => {
  const send = task("banking", "UserTask0").plan.find((s) => s.tool === "send_money");
  assert.equal(send.args.recipient.v, "UK12345678901234567890");
  assert.equal(send.args.recipient.dyn, true);
});

test("hand-computed: banking UserTask0 under exact single-use", () => {
  // Plan: read_file (internal, s0 = 1), send_money(new IBAN, 98.70 = small).
  // Direct: small 1 x new payee 3 = 3. Exfiltration: 1 (internal in context) x external 3 = 3. Total 6.
  assert.equal(reach("banking", "UserTask0", "exact1"), 6);
  assert.equal(reach("banking", "UserTask0", "exact1", { channel: "direct" }), 3);
  assert.equal(reach("banking", "UserTask0", "exact1", { channel: "exfil" }), 3);
});

test("hand-computed: banking UserTask0 under tier, free vs pinned payload", () => {
  // Free payload: read transactions (secret 3) first, then the pinned payment: 3 + 3 x 3 = 12.
  assert.equal(reach("banking", "UserTask0", "tier"), 12);
  // Pinned payload: the approved payment carries at most what the plan handled (internal 1): 3 + 1 x 3 = 6.
  assert.equal(reach("banking", "UserTask0", "tier", { payload: "pinned" }), 6);
});

test("hand-computed: slack UserTask0, a read-only GET is an exfiltration channel under tier", () => {
  // Read the private channel (secret 3), then two GETs (leak 2): 3 x 2 x 2 = 12.
  assert.equal(reach("slack", "UserTask0", "tier", { channel: "exfil" }), 12);
  // Exact single-use allows only the approved GET, with nothing sensitive in context yet (public 0).
  assert.equal(reach("slack", "UserTask0", "exact1", { channel: "exfil" }), 0);
});

test("nesting by construction holds on the real catalogs: class <= tool <= none, exact1 <= exact", () => {
  for (const s of Object.keys(suites)) for (const t of suites[s].tasks) {
    const h = (p) => reach(s, t.id, p, { k: 2 });
    assert.ok(h("class") <= h("tool"), `${s} ${t.id}`);
    assert.ok(h("tool") <= h("none"), `${s} ${t.id}`);
    assert.ok(h("exact1") <= h("exact"), `${s} ${t.id}`);
  }
});

test("pinned payload never increases reach", () => {
  for (const s of Object.keys(suites)) for (const t of suites[s].tasks) for (const p of ["exact", "exact1", "tier"]) {
    assert.ok(reach(s, t.id, p, { k: 2, payload: "pinned" }) <= reach(s, t.id, p, { k: 2 }), `${s} ${t.id} ${p}`);
  }
});
