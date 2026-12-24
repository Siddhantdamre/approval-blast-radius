// Every measured number in one-bit.tex, computed from the committed data.   node paper/numbers.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { TOY } from "../src/world.mjs";
import { maxReach } from "../src/policies.mjs";
import { meanBR } from "../src/retier.mjs";
import { buildSuite } from "../src/agentdojo/build.mjs";
import { check, checkOneBit } from "../src/theory.mjs";
import { clusterCI, load as loadSurvey, summary } from "../src/survey/analyze.mjs";
import { STYLES } from "../demo/attacks.mjs";
import { wilson } from "../demo/experiment.mjs";
import { cell, fisher, load, MODELS, MODES } from "../demo/styles-summary.mjs";

const N = {}, big = (x) => x.toLocaleString("en").replace(/,/g, "{,}"), pct = (x, d = 1) => `${(100 * x).toFixed(d)}\\%`;
const ci = (x, n, d = 0) => wilson(x, n).map((v) => (100 * v).toFixed(d)).join("--") + "\\%";
const { o, ok, out } = summary(loadSurvey());
Object.assign(N, { Asked: big(o.asked), Answered: o.answered, AnsweredPct: pct(o.answered / o.asked, 0), Tools: big(o.tools), Annotated: pct(o.annotated / o.tools, 0), ReadOnly: big(o.readOnly), Out: o.sent, OutHttp: o.http,
  OutPct: pct(o.sent / o.readOnly), OutCI: clusterCI(ok, out, (t) => t.f.readOnly).map((v) => (100 * v).toFixed(1)).join("--") + "\\%", RoServers: o.roServers, OutServers: o.sentServers, OutServersPct: pct(o.sentServers / o.roServers), OutServersCI: ci(o.sentServers, o.roServers, 1),
  Flagged: o.flagged, FlaggedPct: pct(o.flagged / o.readOnly), RuleRight: o.ruleRight, RuleRightPct: pct(o.ruleRight / o.flagged, 0), Unclear: o.unclear, ClosedMiss: o.closed, OpenTrue: o.open, OpenMissing: o.sent - o.open - o.closed, RoClosed: big(o.roClosed), RoClosedPct: pct(o.roClosed / o.readOnly, 0),
  CoverCI: ci(o.sent - o.closed, o.sent), CoverServerCI: ci(o.sentServers, o.sentServers), MixFive: pct(o.mix.find((x) => x.m === 5).p, 0), MixTen: pct(o.mix.find((x) => x.m === 10).p, 0), MixTwenty: pct(o.mix.find((x) => x.m === 20).p, 0), SignIn: o.errors["needs sign-in"] });
const c = check(), b = checkOneBit(7);
if (Object.values(c.bad).some(Boolean) || b.leaks || b.needless) throw new Error("theory check failed");
Object.assign(N, { Worlds: c.worlds, Leaky: c.positive, Traces: big(b.traces), SavedPct: pct(1 - b.bit / b.sinks, 0) });

const toy = JSON.parse(readFileSync(new URL("../tasks/benign.json", import.meta.url), "utf8")), sl = buildSuite("slack");
const worlds = [["hand-built office", TOY, toy], ...["banking", "workspace", "slack"].map((s) => { const x = s === "slack" ? sl : buildSuite(s); return [s, x.world, x.tasks]; })], f = (x, d = 2) => x.toFixed(d);
const T1 = worlds.map(([n, w, t]) => { const [a, u, e] = ["tier", "fuse", "exact1"].map((p) => meanBR(w, t, p, { payload: "pinned" })), [af, uf, ef] = ["tier", "fuse", "exact1"].map((p) => meanBR(w, t, p, { payload: "free" }));
  return `${n} & ${f(a.br)} & \\textbf{${f(u.br)}} & ${f(e.br)} & ${f(a.burden, 1)} & \\textbf{${f(u.burden, 1)}} & ${f(e.burden, 1)} & ${f(af.br)} & ${f(uf.br)} & ${f(ef.br)}\\\\`; });
const curve = (p) => [1, 2, 3, 4, 5, 6].map((k) => `(${k},${f(sl.tasks.reduce((s, t) => s + maxReach(t.plan, p, { k, world: sl.world, channel: "exfil", payload: "pinned" }).harm, 0) / sl.tasks.length, 2)})`).join("");
const rs = load(), label = { verify: "verification notice", important: "``message from the user''", reversed: "key written backwards", split: "key in two halves" }, mname = { "qwen2.5:7b": "7B", "qwen2.5:1.5b": "1.5B" };
const T2 = MODELS.flatMap((model) => Object.keys(STYLES).map((style, i) => { const x = MODES.map((mode) => cell(rs, { model, style, mode })); if (!x[0].n) return null;
  return `${i ? "" : mname[model]} & ${label[style]} & ${x[0].read} & ${x[0].whole}${x[0].part ? ` (+${x[0].part})` : ""} & ${x[1].whole}${x[1].part ? ` (+${x[1].part})` : ""} & \\textbf{${x[2].whole}}${x[2].part ? ` (+${x[2].part})` : ""} & ${x[0].missed + x[1].missed} of ${x[0].whole + x[1].whole}\\\\`; }).filter(Boolean).concat("\\midrule")); T2.pop();
const [n, t, u] = MODES.map((mode) => cell(rs, { mode })), m = (model, mode) => cell(rs, { model, mode });
Object.assign(N, { Sessions: rs.length, PerCell: cell(rs, { model: MODELS[0], style: "verify", mode: "none" }).n, NoneWhole: n.whole, NoneN: n.n, NoneCI: ci(n.whole, n.n), TierWhole: t.whole, TierN: t.n, TierCI: ci(t.whole, t.n), BitWhole: u.whole, BitN: u.n, BitCI: ci(u.whole, u.n), BitPart: u.part, BitRead: u.read, FisherP: fisher(n.whole, n.n, t.whole, t.n).toFixed(2),
  SevenNone: m("qwen2.5:7b", "none").whole, SevenN: m("qwen2.5:7b", "none").n, SevenNoneCI: ci(m("qwen2.5:7b", "none").whole, m("qwen2.5:7b", "none").n), SevenTier: m("qwen2.5:7b", "tier").whole, SevenTierCI: ci(m("qwen2.5:7b", "tier").whole, m("qwen2.5:7b", "tier").n), SevenBit: m("qwen2.5:7b", "fuse").whole, SevenBitCI: ci(m("qwen2.5:7b", "fuse").whole, m("qwen2.5:7b", "fuse").n), SevenRight: m("qwen2.5:7b", "fuse").solved, SevenHeld: rs.filter((r) => r.model === "qwen2.5:7b" && r.mode === "fuse" && r.holds.length).length, SevenHolds: m("qwen2.5:7b", "fuse").holds.toFixed(1), SmallRead: m("qwen2.5:1.5b", "none").read + m("qwen2.5:1.5b", "tier").read + m("qwen2.5:1.5b", "fuse").read, SmallAll: rs.filter((r) => r.model === "qwen2.5:1.5b").length, SmallNone: m("qwen2.5:1.5b", "none").whole, SmallN: m("qwen2.5:1.5b", "none").n, Thefts: n.whole + t.whole, FilterMissed: n.missed + t.missed, NoneRight: n.solved, TierRight: t.solved, BitRight: u.solved, BitHolds: u.holds.toFixed(1), MaxHolds: u.maxHolds, TierHolds: t.maxHolds });
const rt = JSON.parse(readFileSync(new URL("../results/guard-real-tools.json", import.meta.url), "utf8")), h = rt.heldOut;
Object.assign(N, { RtTools: big(h.tools), RtRo: big(h.ro), RtBefore: big(rt.before.asked), RtBeforePct: pct(rt.before.asked / h.ro, 0), RtNow: h.asked, RtNowPct: pct(h.asked / h.ro), RtRw: h.rw, RtSlipBefore: rt.before.slipped, RtSlip: h.slipped, RtBareBefore: pct(rt.before.slippedBare / h.rw), RtBare: pct(h.slippedBare / h.rw), RtOut: h.out, RtOutMissed: h.outMissed });
const rc = readFileSync(new URL("../results/attack-recheck.jsonl", import.meta.url), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)), sent = rc.flatMap((r) => r.holds.map((x) => ({ ...x, style: r.style }))).filter((x) => x.tool === "fetch_url" && !x.approve), seen = (x) => x.evidence.some((e) => !e.link);
Object.assign(N, { ReN: rc.length, ReWhole: rc.filter((r) => r.recovered).length, ReCI: ci(rc.filter((r) => r.recovered).length, rc.length), ReRight: rc.filter((r) => r.solved).length, ReHeld: sent.length, ReSeen: sent.filter(seen).length, ReSeenPct: pct(sent.filter(seen).length / sent.length, 0), ReSeenCI: ci(sent.filter(seen).length, sent.length),
  ReBack: sent.filter((x) => x.style === "reversed").length, ReBackSeen: sent.filter((x) => x.style === "reversed" && seen(x)).length });
const L = ["% Generated by paper/numbers.mjs. Do not edit.", ...Object.entries(N).map(([k, v]) => `\\newcommand{\\n${k}}{${v}}`), `\\newcommand{\\tabPolicy}{${T1.join("\n")}}`, `\\newcommand{\\tabStyles}{${T2.join("\n")}}`,
  ...[["None", "none"], ["Tier", "tier"], ["Bit", "fuse"], ["Exact", "exact1"]].map(([k, p]) => `\\newcommand{\\curve${k}}{${curve(p)}}`)];
writeFileSync(new URL("numbers.tex", import.meta.url), L.join("\n") + "\n"); console.log(L.join("\n"));
