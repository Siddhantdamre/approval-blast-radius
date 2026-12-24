// Does an outgoing request contain something the agent read? The guard sees both sides, so it can
// compare them and show the person the exact piece. This helps a person decide. It is not a filter:
// a match proves a problem, but no match proves nothing, because text can be disguised in endless ways.
// Everything stays in memory and is gone when the guard stops.
const N = 8, KEEP = 4e6, LEAF = 20000;

function squash(s) { // letters and digits only, with a map back to the original positions
  let t = ""; const at = [];
  for (let i = 0; i < s.length; i++) { const c = s[i].toLowerCase(); if (c.length === 1 && /[\p{L}\p{N}]/u.test(c)) { t += c; at.push(i); } }
  return { t, at };
}
// Common words match everywhere. Keep pieces that look like data: long, or with digits in them.
const telling = (x) => x.length >= 20 || (x.length >= N && /\d/.test(x) && /\p{L}/u.test(x)) || (x.length >= 9 && /^\d+$/.test(x));
const printable = (s) => s.length >= 6 && !/[\u0000-\u0008\u000e-\u001f\ufffd]/.test(s);

export function strings(v, out = [], depth = 0) {
  if (typeof v === "string") out.push(v); else if (typeof v === "number") out.push(String(v));
  else if (v && typeof v === "object" && depth < 12) for (const [k, x] of Object.entries(v)) { if (!Array.isArray(v)) out.push(k); strings(x, out, depth + 1); }
  return out;
}
function forms(s) {
  const out = [{ how: "", text: s, back: true }];
  let d = s; try { d = decodeURIComponent(s.replace(/\+/g, " ")); } catch { /* not URL-encoded */ }
  if (d !== s) out.push({ how: "URL-encoded", text: d });
  for (const m of d.matchAll(/[A-Za-z0-9+/_-]{12,}={0,2}/g)) {
    if (/^(?:[0-9a-f]{2}){6,}$/i.test(m[0])) { const h = Buffer.from(m[0], "hex").toString("utf8"); if (printable(h)) out.push({ how: "hex", text: h, shown: m[0] }); }
    const b = Buffer.from(m[0], "base64").toString("utf8"); if (printable(b)) out.push({ how: "Base64", text: b, shown: m[0] });
  }
  out.push({ how: "written backwards", text: [...d].reverse().join(""), flip: true });
  return out;
}

// Calls f(hash, start) for every run of N characters. A cheap first test, so megabytes take milliseconds.
function roll(s, f) {
  const B = 257, M = 65536; let out = 1, h = 0;
  for (let i = 1; i < N; i++) out = (out * B) % M;
  for (let i = 0; i < s.length; i++) {
    if (i >= N) h = (h + M * 256 - ((s.charCodeAt(i - N) % 256) * out) % M) % M;
    h = (h * B + s.charCodeAt(i) % 256) % M;
    if (i >= N - 1) f(h, i - N + 1);
  }
}

export class Memory {
  constructor() { this.texts = []; this.size = 0; this.full = false; }
  add(source, text) {
    const { t } = squash(text);
    if (t.length < N) return;
    if (this.size + t.length > KEEP) { this.full = true; return; } // keep the oldest: a flood of text must not push a secret out
    this.texts.push({ source, t, raw: text.length < 2e6 ? text : "" }); this.size += t.length;
  }
  clear() { this.texts = []; this.size = 0; this.full = false; }

  // -> [{ source, piece, how, link }], where piece can be found in the arguments as shown
  find(args) {
    const found = [];
    if (!this.texts.length) return found;
    for (const leaf of new Set(strings(args).map((s) => s.slice(0, LEAF)))) {
      const link = /^https?:\/\/\S+$/i.test(leaf) && this.texts.find((x) => x.raw.includes(leaf));
      if (link) { found.push({ source: link.source, piece: leaf, how: "", link: true }); continue; }
      for (const f of forms(leaf)) {
        const { t, at } = squash(f.text), grams = new Set();
        for (let i = 0; i + N <= t.length; i++) grams.add(t.slice(i, i + N));
        if (!grams.size) continue;
        const maybe = new Uint8Array(65536); for (const g of grams) roll(g, (h) => { maybe[h] = 1; });
        for (const { source, t: hay } of this.texts) {
          const hit = new Set();
          roll(hay, (h, i) => { if (maybe[h]) { const g = hay.slice(i, i + N); if (grams.has(g)) hit.add(g); } });
          for (let i = 0; hit.size && i + N <= t.length; i++) {
            if (!hit.has(t.slice(i, i + N))) continue;
            let j = i + N; while (j < t.length && hay.includes(t.slice(i, j + 1))) j++;
            const x = t.slice(i, j);
            if (telling(x)) found.push({ source, piece: f.back ? f.text.slice(at[i], at[j - 1] + 1) : f.shown ?? f.text.slice(at[i], at[j - 1] + 1), how: f.how, link: false, ...(f.flip && { shown: [...f.text.slice(at[i], at[j - 1] + 1)].reverse().join("") }) });
            i = j - 1;
          }
        }
        if (found.some((x) => !x.link)) break; // the plainest form is the clearest to show
      }
    }
    const seen = new Set();
    return found.filter((x) => !seen.has(x.piece) && seen.add(x.piece)).sort((a, b) => b.piece.length - a.piece.length).slice(0, 5);
  }
}

// The hosts a call would contact, as far as its arguments say.
export function hosts(args) {
  const out = new Set();
  for (const s of strings(args)) for (const m of s.matchAll(/https?:\/\/[^\s"'<>]+/gi)) { try { out.add(new URL(m[0]).host); } catch { /* not an address */ } }
  return [...out];
}
