// How the guard's classifier does on real tool definitions.   node src/guard/real-tools.mjs <servers-with-descriptions.jsonl>
// Servers are split in two by a hash of their name. The rules were chosen on one half; the table reports the other.
// Descriptions are needed and are not redistributed, so this cannot be rerun from the repository alone.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { classify } from "./classify.mjs";
import { reaches } from "../survey/analyze.mjs";

export const heldOut = (server) => createHash("sha256").update(server).digest()[0] % 2 === 1;
export const loadTools = (file) => readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((s) => s.ok && s.tools.length)
  .flatMap((s) => s.tools.map((t) => ({ server: s.name, name: t.name, description: t.description, annotations: t.annotations ?? {}, inputSchema: { properties: Object.fromEntries(t.params.map((p) => [p, {}])) } })));

export function score(tools) {
  const c = (t) => classify(t), bare = (t) => classify({ ...t, annotations: undefined });
  const ro = tools.filter((t) => t.annotations.readOnlyHint === true), rw = tools.filter((t) => t.annotations.readOnlyHint === false), out = tools.filter((t) => ["http", "dns"].includes(reaches(t.server, t)));
  return { tools: tools.length, ro: ro.length, asked: ro.filter((t) => c(t).gate).length, rw: rw.length, slipped: rw.filter((t) => !c(t).gate).length, slippedBare: rw.filter((t) => !bare(t).gate).length,
    out: out.length, outMissed: out.filter((t) => !c(t).gate && !c(t).leaks).length, watched: ro.filter((t) => c(t).leaks).length };
}
if (process.argv[1]?.endsWith("real-tools.mjs")) { 
  const T = loadTools(process.argv[2]), r = { tuning: score(T.filter((t) => !heldOut(t.server))), heldOut: score(T.filter((t) => heldOut(t.server))),
    before: { commit: "e595d40", asked: 1508, slipped: 29, slippedBare: 39, outMissed: 0 } }; // the held-out half with the classifier of that commit
  writeFileSync(new URL("../../results/guard-real-tools.json", import.meta.url), JSON.stringify(r, null, 1) + "\n"); console.log(r);
}
