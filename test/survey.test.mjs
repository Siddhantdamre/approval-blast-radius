import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { facts, load, reaches, summary } from "../src/survey/analyze.mjs";
import { sample } from "../src/survey/collect.mjs";
import { fisher } from "../demo/styles-summary.mjs";

const labels = JSON.parse(readFileSync(new URL("../data/registry/address-labels.json", import.meta.url), "utf8"));
test("every labelled tool exists in the data, is read-only, and is labelled once", () => {
  const all = new Map(load().filter((s) => s.ok).flatMap((s) => s.tools.map((t) => [`${s.name} ${t.name}`, t])));
  const ks = [...labels.http, ...labels.dns, ...labels.unclear, ...labels.found_outside_the_rule.http, ...labels.found_outside_the_rule.dns];
  assert.equal(new Set(ks).size, ks.length);
  for (const k of ks) assert.ok(facts(all.get(k)).readOnly, k);
});
test("published data holds one entry per server and no third-party descriptions", () => {
  const s = load(); assert.equal(new Set(s.map((x) => x.name)).size, 1500);
  assert.ok(s.every((x) => !x.ok || x.tools.every((t) => !("description" in t))));
});
test("counts agree with a direct recount", () => {
  let ro = 0, sent = 0, closed = 0;
  for (const s of load()) for (const t of s.tools ?? []) if (t.annotations?.readOnlyHint === true) { ro++; if (["http", "dns"].includes(reaches(s.name, t))) { sent++; if (t.annotations.openWorldHint === false) closed++; } }
  const { o } = summary(load()); assert.deepEqual([o.readOnly, o.sent, o.closed], [ro, sent, closed]);
});
test("sampling: one server per host, skips servers needing headers, repeatable", () => {
  const e = (name, url, extra = {}) => ({ server: { name, remotes: [{ type: "streamable-http", url, ...extra }] }, _meta: { "io.modelcontextprotocol.registry/official": { status: "active" } } });
  const all = [e("a/1", "https://a.com/1"), e("a/2", "https://a.com/2"), e("b/1", "https://b.com/"), e("c/1", "https://c.com/", { headers: [{ isRequired: true }] }), e("d/1", "http://d.com/")];
  const x = sample(all, 10); assert.equal(x.hosts, 2); assert.equal(x.picks.length, 2); assert.deepEqual(x, sample(all, 10));
});
test("Fisher exact test on a known table (8/10 against 1/10)", () => assert.equal(fisher(8, 10, 1, 10).toFixed(4), "0.0055"));
