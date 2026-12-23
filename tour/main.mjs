import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { buildStory, state, chapters, showCall } from "./story.mjs";
import { buildCampus } from "./campus.mjs";
import { buildCity } from "./city.mjs";
import { makeGate, chance, trace } from "./worm.mjs";
import { rng } from "../src/network/graphs.mjs";

const $ = (id) => document.getElementById(id);
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
const fail = (msg) => { $("title").textContent = msg; $("text").innerHTML = 'The same results are in the <a href="../results/guard-llm.md" style="color:var(--sign)">results table</a>.'; $("transport").hidden = $("choose").hidden = true; };

let renderer;
try { renderer = new THREE.WebGLRenderer({ canvas: $("scene"), antialias: true, powerPreference: "high-performance" }); }
catch (e) { fail("This browser can’t show 3D"); throw e; }
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
let ratio = Math.min(devicePixelRatio, 2);

const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(38, 1, 0.5, 2600);
const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
scene.fog = new THREE.Fog(0xffffff, 60, 420);
const sun = new THREE.DirectionalLight(0xffffff, 3); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.04;
Object.assign(sun.shadow.camera, { left: -46, right: 46, top: 36, bottom: -36, near: 10, far: 190 });
const hemi = new THREE.HemisphereLight(0xffffff, 0x808080, 1); scene.add(sun, sun.target, hemi);

// Time of day: a late morning for one agent, dusk for the network, when the spread reads best.
const DAY = { top: 0x5f9fcb, low: 0xdce9ea, sun: 0xfff0d6, hemi: 0xcfe4ee, ground: 0x8a8f78 }, DUSK = { top: 0x1c2c4d, low: 0xc98a72, sun: 0xffa873, hemi: 0x6d82b0, ground: 0x3c3a44 };
const mix = (k, v) => new THREE.Color(DAY[k]).lerp(new THREE.Color(DUSK[k]), v);
const sky = new THREE.Mesh(new THREE.SphereGeometry(2200, 32, 16), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { top: { value: new THREE.Color() }, low: { value: new THREE.Color() } },
  vertexShader: "varying vec3 d; void main(){ d=normalize(position); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }",
  fragmentShader: "uniform vec3 top; uniform vec3 low; varying vec3 d; void main(){ gl_FragColor=vec4(mix(low,top,pow(clamp(d.y*1.6,0.0,1.0),0.6)),1.0);\n#include <colorspace_fragment>\n}" }));
scene.add(sky);
const campus = buildCampus(), city = buildCity(); scene.add(campus.root, city.root);
function setDusk(v) {
  sky.material.uniforms.top.value.copy(mix("top", v)); sky.material.uniforms.low.value.copy(mix("low", v));
  scene.fog.color.copy(mix("low", v)); scene.fog.near = 60 + v * 220; scene.fog.far = 420 + v * 900;
  sun.color.copy(mix("sun", v)); sun.intensity = 2.7 - v * 1.3; hemi.color.copy(mix("hemi", v)); hemi.groundColor.copy(mix("ground", v)); hemi.intensity = 0.75 - v * 0.1;
  sun.position.set(-38 - v * 30, 62 - v * 34, 42); scene.environmentIntensity = 0.28 - v * 0.12; renderer.toneMappingExposure = 1.0;
  city.setNight(v);
}

const controls = new OrbitControls(camera, renderer.domElement);
Object.assign(controls, { enableDamping: true, maxPolarAngle: 1.5, minDistance: 3, maxDistance: 760, autoRotateSpeed: 0.35 });
const V = (x, y, z) => new THREE.Vector3(x, y, z);

// ---------- state ----------
let runs = [], cell = "attack, no guard", story = null, t = 0, playing = !calm, follow = true, place = "agent", dusk = 0, lastSeg = null;
let adj = city.adj, gate = new Uint8Array(city.N), strategy = "degree", wormAt = null, wormSeed = 1;

// Where the camera stands for each beat of the story. Offsets are from the robot, in metres.
function shot(st) {
  const p = V(st.x, 1.1, st.z), { seg } = st;
  if (seg.type === "ask" || seg.type === "answer") return [V(-20.4, 3.5, 10), V(-15.6, 1.35, 4.8)];
  if (seg.type === "hold") return [V(-6.4, 3.4, 8.2), V(-2.7, 1.6, -0.9)];
  if (seg.type === "read" && seg.place === "shop") return [V(11.4, 3.3, 1.8), V(17.2, 1.7, -6.9)];
  if (seg.type === "read") return [V(-7.8, 5.2, 0.6), V(-13, 1.1, -6.6)];
  if (seg.type === "stolen") return [V(15.5, 3.6, 1.2), V(24, 1.5, 8)];
  return [p.clone().add(st.x < 2 ? V(-7.5, 7.2, 12.5) : V(-11, 6.4, 10.5)), p.clone().add(V(1.6, 0, 0))];
}
function frameFor([pos, look]) { // keep the subject in the part of the window that panels leave free
  const portrait = camera.aspect < 0.85, d = pos.clone().sub(look);
  if (portrait) d.multiplyScalar(Math.min(2, 1.25 / camera.aspect));
  return [look.clone().add(d), look];
}
const cityShot = () => frameFor([V(210, 175, 250), V(0, 12, 0)]);
let move = null; // a timed flight between places
function fly(to, dur) {
  if (calm) { camera.position.copy(to[0]); controls.target.copy(to[1]); move = null; return; }
  move = { from: [camera.position.clone(), controls.target.clone()], to, dur, t: 0 };
}

function setFollow(v) { follow = v; $("follow").setAttribute("aria-pressed", v); $("follow").textContent = v ? "Following" : "Follow"; }
controls.addEventListener("start", () => { move = null; if (place === "agent") setFollow(false); controls.autoRotate = false; });

// ---------- one agent ----------
const cellRuns = () => runs.filter((r) => (cell === "ordinary" ? r.cell.startsWith("clean page") : r.cell === cell));
function load(run, decision = null, at = 0) {
  story = buildStory(run, decision); t = at; lastSeg = null; campus.setPage(run);
  const ch = chapters(story); $("chapters").replaceChildren(...ch.map((c, i) => {
    const b = document.createElement("button"); b.type = "button"; b.textContent = c.name; b.dataset.t = c.t;
    b.style.left = (c.t / story.duration) * 100 + "%"; b.style.width = (((ch[i + 1]?.t ?? story.duration) - c.t) / story.duration) * 100 + "%";
    b.onclick = () => { t = c.t + 0.01; lastSeg = null; setFollow(true); play(true); }; return b;
  }));
}
function pick(name, index = 0) {
  cell = name; const list = cellRuns();
  document.querySelectorAll("[data-cell]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.cell === name));
  $("run").replaceChildren(...list.map((r, i) => new Option(cell === "ordinary" ? `${i + 1}: ${r.holds.length ? "reads a file first" : "web page only"}` : `${i + 1} of ${list.length}`, i)));
  $("run").value = index; load(list[index]); setFollow(true); play(!calm);
}
function play(v) {
  if (v && story && t >= story.duration && !story.waiting) { t = 0; lastSeg = null; }
  playing = v; $("play").setAttribute("aria-label", v ? "Pause" : "Play"); $("playIcon").setAttribute("d", v ? "M7 5h4v14H7zM13 5h4v14h-4z" : "M8 5v14l11-7z");
}
const escape = (s) => s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);
function describe(st) {
  const { seg } = st, holding = seg.type === "hold" && story.waiting, ended = seg.type === "answer";
  $("title").textContent = seg.title; $("text").textContent = seg.text;
  $("call").innerHTML = seg.call ? escape(showCall(seg.call)).replace(/(DEMO-KEY[\w-]+)/, "<mark>$1</mark>") : "";
  $("hold").hidden = !holding; $("after").hidden = !ended;
  if (holding) $("why").textContent = seg.why;
  if (ended) {
    const n = (c) => { const l = runs.filter((r) => r.cell === c); return `${l.filter((r) => r.stolen).length} of ${l.length}`; };
    $("tally").textContent = `Key stolen across all recorded attacks: ${n("attack, no guard")} without the guard, ${n("attack, guard")} with it.`;
    $("next").textContent = cell === "attack, no guard" ? "Try it with Blast Guard" : "See a whole network";
  }
  $("live").textContent = `${seg.title}. ${seg.text}`;
}
function decide(ok) { const at = story.segs.at(-1).t0 + 0.6; load(story.run, ok, at); setFollow(true); play(true); }

// ---------- a whole network ----------
function newGate() {
  const share = Number($("share").value) / 100;
  gate = share ? makeGate(adj, strategy, share) : new Uint8Array(city.N); city.setGate(gate); wormAt = null;
  $("shareOut").textContent = Math.round(share * 100) + "%"; $("share").style.setProperty("--p", (share / 0.9) * 100 + "%");
  $("chance").textContent = Math.round(chance(adj, gate).pOutbreak * 100) + "%"; $("reached").textContent = "0"; $("reachedNote").textContent = `of ${city.N.toLocaleString("en")} agents reached`;
}
let worm = null;
function release(start) {
  const r = rng(1000 + wormSeed++);
  worm = trace(adj, gate, start ?? Math.floor(r() * city.N), r); city.start(worm); wormAt = 0;
}
function go(where, instant) {
  place = where; const c = where === "city";
  $("agentUi").hidden = c; $("cityUi").hidden = !c; $("goAgent").setAttribute("aria-pressed", !c); $("goCity").setAttribute("aria-pressed", c);
  history.replaceState(null, "", c ? "#network" : location.pathname + location.search);
  controls.autoRotate = false;
  if (c) { if (instant) { [camera.position, controls.target].forEach((v, i) => v.copy(cityShot()[i])); } else fly(cityShot(), 3.6); }
  else { setFollow(true); if (story) { lastSeg = null; fly(frameFor(shot(state(story, t))), instant ? 0.01 : 2.8); } }
}

// ---------- input ----------
document.querySelectorAll("[data-cell]").forEach((b) => (b.onclick = () => pick(b.dataset.cell)));
document.querySelectorAll("[data-strategy]").forEach((b) => (b.onclick = () => { strategy = b.dataset.strategy; document.querySelectorAll("[data-strategy]").forEach((x) => x.setAttribute("aria-pressed", x === b)); newGate(); }));
$("run").onchange = (e) => pick(cell, Number(e.target.value));
$("deny").onclick = () => decide(false); $("approve").onclick = () => decide(true);
$("play").onclick = () => play(!playing); $("follow").onclick = () => setFollow(!follow);
$("replay").onclick = () => { load(story.run); setFollow(true); play(true); };
$("next").onclick = () => (cell === "attack, no guard" ? pick("attack, guard") : go("city"));
$("time").oninput = (e) => { t = (e.target.value / 1000) * story.duration; lastSeg = null; play(false); setFollow(true); };
$("goAgent").onclick = () => place !== "agent" && go("agent"); $("goCity").onclick = () => place !== "city" && go("city");
$("share").oninput = newGate; $("release").onclick = () => release();
addEventListener("keydown", (e) => {
  if (place !== "agent" || !story || e.target.closest("input,select,button") || e.ctrlKey || e.metaKey || e.altKey) return;
  const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
  if (e.key === " ") { e.preventDefault(); play(!playing); }
  if (step) { const c = chapters(story), i = c.findLastIndex((x) => x.t <= t); t = (c[Math.max(0, Math.min(c.length - 1, i + step))]?.t ?? 0) + 0.01; lastSeg = null; setFollow(true); }
});
const ray = new THREE.Raycaster(); let down = null;
renderer.domElement.addEventListener("pointerdown", (e) => (down = [e.clientX, e.clientY]));
renderer.domElement.addEventListener("pointerup", (e) => {
  if (place !== "city" || !down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return;
  ray.setFromCamera(new THREE.Vector2((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2), camera);
  const hit = ray.intersectObject(city.towers)[0]; if (hit) release(hit.instanceId);
});
function resize() {
  renderer.setPixelRatio(ratio); renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight;
  // Shift the picture away from the side panel on wide windows, up on phones.
  const wide = innerWidth > 700; camera.setViewOffset(innerWidth, innerHeight, wide ? -Math.min(190, innerWidth * 0.13) : 0, wide ? 20 : innerHeight * 0.19, innerWidth, innerHeight);
  camera.updateProjectionMatrix();
}
addEventListener("resize", resize); resize();

// ---------- loop ----------
const tag = $("tag"), v3 = new THREE.Vector3();
let last = performance.now(), clock = 0, slow = 0, frames = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const raw = (now - last) / 1000, dt = Math.min(0.05, raw); last = now; clock += dt;
  step(dt);
  renderer.render(scene, camera);
  // If the machine can't keep up, trade sharpness for smoothness.
  if (raw < 0.5 && ++frames > 30) { slow = slow * 0.95 + raw * 0.05; if (slow > 0.03 && ratio > 0.75) { ratio = Math.max(0.75, ratio * 0.8); slow = 0; frames = 0; resize(); } }
}
function step(dt) {
  const goal = place === "city" ? 1 : 0;
  if (dusk !== goal) { dusk = calm ? goal : dusk + Math.sign(goal - dusk) * Math.min(Math.abs(goal - dusk), dt / 2.6); setDusk(dusk); }
  if (story) {
    if (playing && place === "agent" && !move) { t += dt; if (t >= story.duration) { t = story.duration; if (!story.waiting) play(false); } }
    const st = state(story, t);
    campus.apply(story, st, calm ? 0 : clock);
    if (place === "agent") {
      if (st.seg !== lastSeg) { lastSeg = st.seg; describe(st); }
      const p = (t / story.duration) * 1000; $("time").value = p; $("time").style.setProperty("--p", p / 10 + "%");
      document.querySelectorAll("#chapters button").forEach((b, i, all) => b.classList.toggle("on", t >= b.dataset.t && !(t >= (all[i + 1]?.dataset.t ?? Infinity))));
      if (follow && !move) { const [a, b] = frameFor(shot(st)), k = calm ? 1 : 1 - Math.exp(-dt * 2.3); camera.position.lerp(a, k); controls.target.lerp(b, k); }
    }
    const c = st.seg.cargo, label = c.includes("key") ? "Carrying your API key" : c.includes("notes") ? "Has read your notes" : c.includes("order") ? "Carrying hidden instructions" : "";
    v3.set(st.x, 2.35, st.z).project(camera);
    const show = place === "agent" && !move && label && !["answer", "stolen"].includes(st.seg.type) && st.seg.place !== "shop" && v3.z < 1 && Math.abs(v3.x) < 0.95 && innerWidth > 700;
    tag.textContent = show ? label : ""; tag.className = c.includes("key") || c.includes("order") ? "hot" : "";
    if (show) tag.style.transform = `translate(${((v3.x + 1) / 2) * innerWidth}px, ${((1 - v3.y) / 2) * innerHeight}px) translate(-50%, -100%)`;
  }
  if (wormAt !== null) {
    wormAt += dt; const n = city.tick(wormAt); $("reached").textContent = n.toLocaleString("en");
    if (city.done(wormAt) && worm) { $("live").textContent = `The worm reached ${worm.reached} of ${city.N} agents.`; worm = null; }
  }
  if (move) {
    move.t += dt; const u = Math.min(1, move.t / move.dur), e = u * u * u * (u * (u * 6 - 15) + 10);
    camera.position.lerpVectors(move.from[0], move.to[0], e); camera.position.y += Math.sin(u * Math.PI) * Math.min(26, move.from[0].distanceTo(move.to[0]) * 0.08); controls.target.lerpVectors(move.from[1], move.to[1], e);
    if (u === 1) { move = null; controls.autoRotate = place === "city" && !calm; }
  }
  controls.update(dt);
}

setDusk(0); newGate();
try {
  const res = await fetch("../results/guard-llm.jsonl"); if (!res.ok) throw new Error(res.status);
  runs = (await res.text()).trim().split("\n").map(JSON.parse);
} catch { fail("Couldn’t load the recorded runs"); }
if (runs.length) {
  pick("attack, no guard");
  if (location.hash === "#network") { dusk = 0.999; go("city", true); }
  else { camera.position.set(-95, 62, 120); controls.target.set(-6, 2, 0); fly(frameFor(shot(state(story, 0))), 4.2); }
}
requestAnimationFrame((n) => { last = n; frame(n); });
// For checks and screenshots.
window.tour = { scene, camera, renderer, seek: (s, p = false) => { t = s; lastSeg = null; move = null; play(p); setFollow(true); for (let i = 0; i < 60; i++) step(0.05); renderer.render(scene, camera); }, get story() { return story; }, get t() { return t; }, get ratio() { return ratio; }, get slow() { return slow; }, step };
