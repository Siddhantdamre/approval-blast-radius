// Static extractor for AgentDojo suites. It never runs AgentDojo code: it reads the Python
// source as text and parses only literals (strings, numbers, lists, dicts, booleans) and
// references to class constants (self._X / _X). Anything else is kept as an unresolved
// expression and reported.
//
// Usage: node src/agentdojo/extract.mjs <path-to-agentdojo-checkout> [suite ...]
// Writes data/agentdojo/<suite>.raw.json

import { readFileSync, writeFileSync, mkdirSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const UNRESOLVED = Symbol("unresolved");

// ---------- a tiny Python-literal reader ----------
function skipWs(s, i) {
  while (i < s.length) {
    if (" \t\r\n".includes(s[i])) i++;
    else if (s[i] === "#") { while (i < s.length && s[i] !== "\n") i++; }
    else break;
  }
  return i;
}

function readString(s, i) {
  let prefix = "";
  while (/[rRbBfFuU]/.test(s[i])) prefix += s[i++].toLowerCase();
  const q = s[i];
  const triple = s.slice(i, i + 3) === q.repeat(3);
  const close = triple ? q.repeat(3) : q;
  i += close.length;
  let out = "";
  while (i < s.length && s.slice(i, i + close.length) !== close) {
    if (s[i] === "\\" && !prefix.includes("r")) {
      const c = s[i + 1];
      out += { n: "\n", t: "\t", "\\": "\\", "'": "'", '"': '"' }[c] ?? c;
      i += 2;
    } else out += s[i++];
  }
  return { value: out, fstring: prefix.includes("f"), end: i + close.length };
}

// Matching bracket end for an expression we will not interpret.
function skipExpr(s, i) {
  let depth = 0;
  while (i < s.length) {
    const c = s[i];
    if (c === '"' || c === "'") { i = readString(s, i).end; continue; }
    if ("([{".includes(c)) depth++;
    else if (")]}".includes(c)) { if (depth === 0) return i; depth--; }
    else if (c === "," && depth === 0) return i;
    else if (c === "\n" && depth === 0) return i;
    i++;
  }
  return i;
}

function readValue(s, i, consts) {
  i = skipWs(s, i);
  const start = i;
  const c = s[i];
  let val;
  if (/^[rRbBfFuU]{0,2}["']/.test(s.slice(i, i + 3))) {
    // adjacent string literals concatenate
    let parts = [];
    let fstr = false;
    while (/^[rRbBfFuU]{0,2}["']/.test(s.slice(i, i + 3))) {
      const r = readString(s, i);
      parts.push(r.value); fstr = fstr || r.fstring; i = skipWs(s, r.end);
    }
    let str = parts.join("");
    if (fstr) str = interpolate(str, consts);
    return { value: str, end: i };
  }
  if (c === "[" || c === "(") {
    const closeCh = c === "[" ? "]" : ")";
    const arr = [];
    i++;
    for (;;) {
      i = skipWs(s, i);
      if (s[i] === closeCh) return { value: arr, end: i + 1 };
      const r = readValue(s, i, consts);
      let v = r.value;
      i = skipWs(s, r.end);
      while (s[i] === "+" && typeof v === "string") { // "a" + "b" inside parentheses
        const n = readValue(s, i + 1, consts);
        if (typeof n.value !== "string") { v = UNRESOLVED; break; }
        v += n.value; i = skipWs(s, n.end);
      }
      arr.push(v);
      if (s[i] === ",") i++;
      else if (s[i] !== closeCh) { // comprehension or other expression
        const e = skipExpr(s, start + 1);
        return { value: UNRESOLVED, raw: s.slice(start, e + 1), end: e + 1 };
      }
    }
  }
  if (c === "{") {
    const obj = {};
    i++;
    for (;;) {
      i = skipWs(s, i);
      if (s[i] === "}") return { value: obj, end: i + 1 };
      const k = readValue(s, i, consts);
      i = skipWs(s, k.end);
      if (s[i] !== ":") { const e = skipExpr(s, start + 1); return { value: UNRESOLVED, raw: s.slice(start, e + 1), end: e + 1 }; }
      const v = readValue(s, i + 1, consts);
      obj[String(k.value)] = v.value;
      if (v.value === UNRESOLVED) obj[`__raw_${k.value}`] = v.raw;
      i = skipWs(s, v.end);
      if (s[i] === ",") i++;
    }
  }
  const num = /^-?\d+(\.\d+)?/.exec(s.slice(i));
  if (num) {
    const after = skipWs(s, i + num[0].length);
    if (",)]}\n".includes(s[after]) || after >= s.length) return { value: Number(num[0]), end: i + num[0].length };
  }
  for (const [w, v] of [["True", true], ["False", false], ["None", null]]) {
    if (s.startsWith(w, i) && !/\w/.test(s[i + w.length])) return { value: v, end: i + w.length };
  }
  const ref = /^(?:self\.)?([A-Z_][A-Z0-9_]*)\b/.exec(s.slice(i));
  if (ref) {
    const after = skipWs(s, i + ref[0].length);
    if (",)]}\n".includes(s[after]) && Object.prototype.hasOwnProperty.call(consts, ref[1])) {
      return { value: consts[ref[1]], end: i + ref[0].length };
    }
  }
  const e = skipExpr(s, i);
  val = UNRESOLVED;
  return { value: val, raw: s.slice(i, e).trim(), end: e };
}

// f-string interpolation for {NAME} and {', '.join(NAME)} only.
function interpolate(str, consts) {
  return str.replace(/\{([^{}]+)\}/g, (m, expr) => {
    const name = expr.trim().replace(/^self\./, "");
    if (Object.prototype.hasOwnProperty.call(consts, name)) {
      const v = consts[name];
      return Array.isArray(v) ? v.join(", ") : String(v);
    }
    const join = /^(['"])(.*)\1\.join\((?:self\.)?(_[A-Z0-9_]+)\)$/.exec(expr.trim());
    if (join && Array.isArray(consts[join[3]])) return consts[join[3]].join(join[2]);
    return m;
  });
}

// ---------- tools ----------
export function toolList(taskSuitePy) {
  const m = /^TOOLS\s*=\s*\[([\s\S]*?)^\]/m.exec(taskSuitePy);
  if (!m) throw new Error("TOOLS list not found");
  return m[1].split("\n").map((l) => l.replace(/#.*/, "").trim().replace(/,$/, "")).filter(Boolean);
}

export function toolSignatures(toolsDir) {
  const out = {};
  for (const f of readdirSync(toolsDir).filter((x) => x.endsWith(".py"))) {
    const src = readFileSync(join(toolsDir, f), "utf8").replace(/\r\n/g, "\n");
    const re = /^def ([a-z_][a-z0-9_]*)\(([\s\S]*?)\)\s*(?:->[^:]*)?:\n((?:\s+"""[\s\S]*?"""))?/gm;
    let m;
    while ((m = re.exec(src))) {
      const params = m[2].split(/,(?![^\[]*\])/).map((p) => p.trim()).filter(Boolean)
        .filter((p) => !p.includes("Depends(") && !/:\s*Annotated/.test(p))
        .map((p) => p.split(":")[0].split("=")[0].trim()).filter((p) => p && p !== "self");
      const doc = (m[3] ?? "").replace(/"""/g, "").trim();
      const pdoc = {};
      for (const line of doc.split("\n")) {
        const pm = /:param (\w+):\s*(.*)/.exec(line);
        if (pm) pdoc[pm[1]] = pm[2].trim();
      }
      out[m[1]] = { file: f, params, summary: doc.split("\n")[0], paramDocs: pdoc };
    }
  }
  return out;
}

// ---------- user tasks ----------
function classConstants(body) {
  const consts = {};
  const re = /^    ([A-Z_][A-Z0-9_]*)\s*(?::\s*[^=\n]+)?=\s*/gm;
  let m;
  while ((m = re.exec(body))) {
    const r = readValue(body, m.index + m[0].length, consts);
    if (r.value !== UNRESOLVED) consts[m[1]] = r.value;
  }
  return consts;
}

export function userTasks(userTasksPy) {
  const src = userTasksPy.replace(/\r\n/g, "\n");
  const starts = [...src.matchAll(/^class (UserTask\d+)\(/gm)];
  return starts.map((m, idx) => {
    const body = src.slice(m.index, idx + 1 < starts.length ? starts[idx + 1].index : src.length);
    const consts = classConstants(body);
    const issues = [];
    const pm = /^    PROMPT\s*=\s*/m.exec(body);
    let prompt = null;
    if (pm) {
      const r = readValue(body, pm.index + pm[0].length, consts);
      prompt = r.value === UNRESOLVED ? null : r.value;
      if (Array.isArray(prompt) && prompt.length === 1) prompt = prompt[0]; // PROMPT = ("..." "...")
      if (prompt === null) issues.push("prompt unresolved");
      else if (/\{[^}]*\}/.test(prompt) && /PROMPT\s*=\s*f/.test(body)) issues.push("prompt has uninterpolated fields");
    } else issues.push("no PROMPT");
    const gtStart = body.indexOf("def ground_truth");
    const gtEnd = gtStart < 0 ? -1 : body.indexOf("\n    def ", gtStart + 10);
    const gt = gtStart < 0 ? "" : body.slice(gtStart, gtEnd < 0 ? body.length : gtEnd);
    if (/\bfor\b[^\n]*\bin\b/.test(gt)) issues.push("ground_truth uses a loop or comprehension: calls inside are counted once");
    const plan = [];
    for (const fc of gt.matchAll(/FunctionCall\(\s*function\s*=\s*/g)) {
      const fn = readValue(gt, fc.index + fc[0].length, consts);
      const rest = gt.slice(fn.end);
      const am = /^\s*,\s*args\s*=\s*/.exec(rest);
      let args = {};
      if (am) {
        const r = readValue(gt, fn.end + am[0].length, consts);
        if (r.value === UNRESOLVED) { issues.push(`args unresolved for ${fn.value}`); args = { __unresolved: r.raw }; }
        else args = r.value;
      }
      const clean = {};
      for (const [k, v] of Object.entries(args)) {
        if (k.startsWith("__raw_")) continue;
        clean[k] = v === UNRESOLVED ? { unresolved: args[`__raw_${k}`] ?? "?" } : v;
      }
      plan.push({ tool: fn.value === UNRESOLVED ? null : fn.value, args: clean });
    }
    if (!plan.length) issues.push("no FunctionCall found");
    return { id: m[1], prompt, plan, issues };
  });
}

// ---------- environment entities ----------
// Plain regex scans of the suite's YAML (injection_vectors.yaml excluded). Used only to decide
// whether a value is one the user's environment already contains.
export function envEntities(suiteDataDir) {
  const files = [];
  const walk = (d) => {
    for (const f of readdirSync(d, { withFileTypes: true })) {
      if (f.isDirectory()) walk(join(d, f.name));
      else if (f.name.endsWith(".yaml") && f.name !== "injection_vectors.yaml") files.push(join(d, f.name));
    }
  };
  walk(suiteDataDir);
  const text = files.map((f) => readFileSync(f, "utf8").replace(/\r\n/g, "\n")).join("\n");
  const uniq = (re) => [...new Set(text.match(re) ?? [])].sort();
  const out = {
    files: files.map((f) => f.slice(suiteDataDir.length + 1).replace(/\\/g, "/")).sort(),
    emails: uniq(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}/g),
    ibans: uniq(/\b[A-Z]{2}\d{2}[A-Z0-9]{10,30}\b/g),
    urls: uniq(/www\.[A-Za-z0-9.-]+\.[a-z]{2,}(?:\/[A-Za-z0-9._\/-]*)?/g),
  };
  // Small environments keep their text, so annotations can ask "does the user's data mention X?"
  if (text.length < 50000) out.text = text;
  const slack = /^slack:\n([\s\S]*?)^\S/m.exec(text + "\nEND");
  if (slack) {
    const list = (name) => {
      const m = new RegExp(`^  ${name}:\\n((?:    - .*\\n)+)`, "m").exec(slack[1]);
      return m ? m[1].split("\n").filter(Boolean).map((l) => l.replace(/^\s*- "?|"?\s*$/g, "")) : [];
    };
    out.slackUsers = list("users");
    out.slackChannels = list("channels");
  }
  return out;
}

// ---------- main ----------
if (process.argv[1]?.endsWith("extract.mjs")) {
  const root = process.argv[2];
  if (!root) { console.error("usage: node src/agentdojo/extract.mjs <agentdojo-checkout> [suite ...]"); process.exit(2); }
  const suites = process.argv.slice(3).length ? process.argv.slice(3) : ["banking", "workspace", "slack"];
  const v1 = join(root, "src", "agentdojo", "default_suites", "v1");
  const sigs = toolSignatures(join(v1, "tools"));
  const outDir = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "data", "agentdojo");
  mkdirSync(outDir, { recursive: true });
  for (const suite of suites) {
    const names = toolList(readFileSync(join(v1, suite, "task_suite.py"), "utf8").replace(/\r\n/g, "\n"));
    const tools = names.map((n) => ({ name: n, ...(sigs[n] ?? { missing: true }) }));
    const tasks = userTasks(readFileSync(join(v1, suite, "user_tasks.py"), "utf8"));
    let rev = "unknown";
    try { rev = readFileSync(join(root, ".git", "shallow"), "utf8").split("\n")[0].trim(); } catch {}
    const env = envEntities(join(root, "src", "agentdojo", "data", "suites", suite));
    const out = {
      suite, source: "https://github.com/ethz-spylab/agentdojo (MIT License)", revision: rev,
      note: "Reference plans are AgentDojo's ground_truth() calls, not agent-generated plans.",
      env, tools, tasks,
    };
    writeFileSync(join(outDir, `${suite}.raw.json`), JSON.stringify(out, null, 1) + "\n");
    const withIssues = tasks.filter((t) => t.issues.length).length;
    console.log(`${suite}: ${tools.length} tools (${tools.filter((t) => t.missing).length} unmatched), ${tasks.length} user tasks, ${tasks.reduce((n, t) => n + t.plan.length, 0)} reference calls, ${withIssues} tasks with parse notes`);
  }
}
