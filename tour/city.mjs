// The skyline is data: one building per agent, height from how many others it writes to.
import * as THREE from "three";
import { rng } from "../src/network/graphs.mjs";
import { makeNetwork } from "./worm.mjs";

const CELL = 15, GEN = 0.55; // metres per block, seconds per hop of the worm
const PLAIN = new THREE.Color(0xa39b8b), GATED = new THREE.Color(0x1f6fe0), HIT = new THREE.Color(0xe23d28), STOPPED = new THREE.Color(0xffc21a);

export function buildCity() {
  const root = new THREE.Group(), cells = [];
  for (let i = -21; i <= 21; i++) for (let j = -21; j <= 21; j++) { const x = i * CELL, z = j * CELL; if (Math.abs(x) > 50 || Math.abs(z) > 34) cells.push([x, z]); }
  const N = cells.length, adj = makeNetwork(N), r = rng(3);
  for (let i = N - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [cells[i], cells[j]] = [cells[j], cells[i]]; }

  const ground = new THREE.Mesh(new THREE.PlaneGeometry(3000, 3000), new THREE.MeshStandardMaterial({ color: 0x55595c, roughness: 1 })); ground.rotation.x = -Math.PI / 2; ground.position.y = -0.25; ground.receiveShadow = true; root.add(ground);
  const pads = new THREE.InstancedMesh(new THREE.BoxGeometry(CELL - 4, 0.3, CELL - 4), new THREE.MeshStandardMaterial({ color: 0x7c7f73, roughness: 1 }), N);

  const uniforms = { uNight: { value: 0 } };
  const facade = new THREE.MeshStandardMaterial({ roughness: 0.75 });
  // Windows are drawn in the shader from world position, so every building gets real floors for free.
  facade.onBeforeCompile = (s) => {
    s.uniforms.uNight = uniforms.uNight;
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vW; varying vec3 vN; varying float vId;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvec4 ww = modelMatrix * instanceMatrix * vec4(position, 1.0); vW = ww.xyz; vN = normal; vId = float(gl_InstanceID);");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 vW; varying vec3 vN; varying float vId; uniform float uNight; float hash(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }")
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
        if (abs(vN.y) < 0.5) {
          vec2 q = vec2(abs(vN.x) > 0.5 ? vW.z : vW.x, vW.y) / vec2(1.7, 2.3);
          vec2 f = fract(q), w = fwidth(q);
          float win = smoothstep(0.2 - w.x, 0.2 + w.x, f.x) * smoothstep(0.8 + w.x, 0.8 - w.x, f.x) * smoothstep(0.28 - w.y, 0.28 + w.y, f.y) * smoothstep(0.82 + w.y, 0.82 - w.y, f.y);
          win = mix(win, 0.32, clamp(max(w.x, w.y) * 1.4 - 0.4, 0.0, 1.0));
          float lit = step(0.62, hash(vec3(floor(q), floor(vId + 0.5) * 1.37)));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.10, 0.15, 0.18), win * 0.8);
          totalEmissiveRadiance += vec3(1.0, 0.72, 0.38) * win * lit * uNight * 0.75;
        }`);
  };
  const block = new THREE.BoxGeometry(1, 1, 1); block.translate(0, 0.5, 0);
  const towers = new THREE.InstancedMesh(block, facade, N), roofs = new THREE.InstancedMesh(block, new THREE.MeshBasicMaterial({ toneMapped: false }), N);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), tops = [];
  cells.forEach(([x, z], i) => {
    const k = adj[i].length, h = 3 + 3.1 * Math.pow(k, 0.78), w = Math.min(10, 5.5 + Math.sqrt(k) * 0.75), d = w * (0.85 + r() * 0.15);
    pads.setMatrixAt(i, m.makeTranslation(x, -0.13, z));
    towers.setMatrixAt(i, m.compose(new THREE.Vector3(x, 0, z), q, new THREE.Vector3(w, h, d)));
    roofs.setMatrixAt(i, m.compose(new THREE.Vector3(x, h, z), q, new THREE.Vector3(w * 1.02, 0.7, d * 1.02)));
    tops.push(new THREE.Vector3(x, h + 0.7, z));
  });
  root.add(pads, towers, roofs);
  towers.computeBoundingSphere(); roofs.computeBoundingSphere();

  // Messages in flight: one arc per infection, drawn when that hop happens.
  const SEG = 14, pos = new Float32Array(N * SEG * 2 * 3), birth = new Float32Array(N * SEG * 2), along = new Float32Array(N * SEG * 2);
  const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.BufferAttribute(pos, 3)); geo.setAttribute("birth", new THREE.BufferAttribute(birth, 1)); geo.setAttribute("along", new THREE.BufferAttribute(along, 1));
  const arcMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { t: { value: 0 } },
    vertexShader: "attribute float birth; attribute float along; varying float b; varying float a; void main(){ b=birth; a=along; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }",
    fragmentShader: `uniform float t; varying float b; varying float a; void main(){ float u=(t-b)/${GEN.toFixed(2)}; if(u<a) discard; float o=max(0.22, 1.0-(u-a)*0.8); gl_FragColor=vec4(mix(vec3(1.0,0.36,0.22),vec3(1.0,0.85,0.6),smoothstep(0.25,0.0,u-a)),o); }` });
  const arcs = new THREE.LineSegments(geo, arcMat); arcs.frustumCulled = false; geo.setDrawRange(0, 0); root.add(arcs);

  let gate = new Uint8Array(N), run = null, painted = -2;
  const c = new THREE.Color();
  function paint(gen) {
    for (let i = 0; i < N; i++) {
      const hit = run && run.generation[i] >= 0 && run.generation[i] <= gen;
      towers.setColorAt(i, c.copy(PLAIN).offsetHSL(0, 0, ((i * 37) % 17) / 170 - 0.05).lerp(hit ? HIT : gate[i] ? GATED : PLAIN, hit ? 0.75 : gate[i] ? 0.55 : 0));
      roofs.setColorAt(i, hit ? (gate[i] ? STOPPED : HIT) : gate[i] ? GATED : c.setHex(0x86827a));
    }
    towers.instanceColor.needsUpdate = roofs.instanceColor.needsUpdate = true;
  }
  paint(-1);
  return {
    root, adj, N, tops, towers,
    setNight(v) { uniforms.uNight.value = v; roofs.material.color.setScalar(1 - v * 0.25); },
    setGate(g) { gate = g; run = null; painted = -2; geo.setDrawRange(0, 0); paint(-1); },
    start(tr) {
      run = tr; painted = -2;
      const a = new THREE.Vector3(), b = new THREE.Vector3();
      tr.links.forEach(([u, v], i) => {
        const p = tops[u], n = tops[v], lift = 8 + p.distanceTo(n) * 0.22;
        const at = (o, s) => o.lerpVectors(p, n, s).setY(p.y + (n.y - p.y) * s + Math.sin(s * Math.PI) * lift);
        for (let k = 0; k < SEG; k++) { at(a, k / SEG); at(b, (k + 1) / SEG); const o = (i * SEG + k) * 2; a.toArray(pos, o * 3); b.toArray(pos, o * 3 + 3); birth[o] = birth[o + 1] = tr.generation[u] * GEN; along[o] = k / SEG; along[o + 1] = (k + 1) / SEG; }
      });
      for (const k of ["position", "birth", "along"]) geo.attributes[k].needsUpdate = true;
      geo.setDrawRange(0, tr.links.length * SEG * 2);
    },
    // Returns how many agents the worm has reached so far.
    tick(t) {
      arcMat.uniforms.t.value = t;
      if (!run) return 0;
      const gen = Math.min(run.last, Math.floor(t / GEN));
      if (gen !== painted) { painted = gen; paint(gen); }
      let n = 0; for (const g of run.generation) if (g >= 0 && g <= gen) n++;
      return n;
    },
    done: (t) => !run || t > (run.last + 1.5) * GEN,
  };
}
