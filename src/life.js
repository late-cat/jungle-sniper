// Background life and light: shafts of sun through the canopy, butterflies round the hide, egrets and crows
// crossing the valley, and fish rising in the water. Built with each map, under the map's root, so it goes with it.
import * as THREE from 'three';
import { rand } from './engine.js';
import { groundAt, pondD, pondPoint, WATER_Y, HIDE } from './world.js';
import { ZONES } from './data.js';

const UP = new THREE.Vector3(0, 1, 0);
// how strongly each light shows the shafts; how many butterflies are out; which birds cross
const MOOD = {
  dawn:    { shafts: 1.0, flies: 1.0, birds: 'egret', every: [22, 40] },
  noon:    { shafts: 0.3, flies: 1.0, birds: 'crow', every: [30, 55] },
  dusk:    { shafts: 0.75, flies: 0.4, birds: 'crow', every: [25, 45] },
  monsoon: { shafts: 0, flies: 0, birds: 'egret', every: [45, 80] },
  night:   { shafts: 0, flies: 0, birds: null, every: [999, 999] },
  legend:  { shafts: 1.0, flies: 0.7, birds: 'egret', every: [25, 45] },
};

export class Life {
  constructor(world) {
    this.w = world; this.root = new THREE.Group(); world.scene.add(this.root); this.t = 0;
    this.buildShafts(); this.buildFlies(); this.buildFlock(); if (world.map.pond) this.buildFish();
  }
  // Light shafts: soft additive cards hanging from the canopy down along the sun, turned about their long axis to the eye.
  buildShafts() {
    const W = this.w, spots = [], HX = W.hx, Z1 = W.z1;
    const trees = W.trees.filter(t => t.r < 1.5 && t.z > 35 && t.z < Z1 + 20 && Math.abs(t.x) < HX + 10);
    for (let i = 0; i < 400 && spots.length < 70; i++) {
      let x, z;
      if (trees.length && Math.random() < 0.7) { const t = trees[Math.floor(Math.random() * trees.length)], a = rand(0, 6.283), r = rand(3, 9); x = t.x + Math.cos(a) * r; z = t.z + Math.sin(a) * r; }
      else { x = (Math.random() < 0.5 ? -1 : 1) * rand(HX - 40, HX - 5); z = rand(40, Z1); } // the forest edge
      if (Math.hypot(x, z) < 35) continue;
      spots.push([x, Math.max(groundAt(x, z), WATER_Y), z, rand(17, 24), rand(6, 12), Math.random()]); // from the ground up to the canopy, where the leaves hide the top
    }
    const base = new THREE.PlaneGeometry(1, 1, 1, 6); base.translate(0, 0.5, 0);
    const g = new THREE.InstancedBufferGeometry(); g.index = base.index; g.setAttribute('position', base.attributes.position); g.setAttribute('uv', base.attributes.uv);
    g.setAttribute('iBase', new THREE.InstancedBufferAttribute(new Float32Array(spots.flatMap(s => [s[0], s[1], s[2]])), 3));
    g.setAttribute('iSize', new THREE.InstancedBufferAttribute(new Float32Array(spots.flatMap(s => [s[3], s[4], s[5]])), 3));
    g.instanceCount = spots.length;
    this.shaftU = { uAxis: { value: new THREE.Vector3(0, 1, 0) }, uCol: { value: new THREE.Color(1, 0.85, 0.6) }, uI: { value: 0 }, uTime: { value: 0 }, uFogD: { value: 0.002 } };
    const m = new THREE.ShaderMaterial({ uniforms: this.shaftU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      vertexShader: `attribute vec3 iBase, iSize; uniform vec3 uAxis; varying vec2 vUv; varying float vD, vSeed;
        void main() { vec3 p0 = iBase + uAxis * (position.y * iSize.x);
          vec3 toEye = normalize(cameraPosition - p0), side = normalize(cross(uAxis, toEye));
          vec3 p = p0 + side * position.x * iSize.y * (1.15 - 0.35 * position.y); // a broad pool of light below, narrower at the gap in the leaves
          vUv = uv; vSeed = iSize.z; vD = distance(cameraPosition, p); gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); }`,
      fragmentShader: `uniform vec3 uCol; uniform float uI, uTime, uFogD; varying vec2 vUv; varying float vD, vSeed;
        void main() { float across = pow(sin(3.14159 * vUv.x), 3.0), along = smoothstep(0.0, 0.55, vUv.y) * (1.0 - smoothstep(0.85, 1.0, vUv.y)); // brightest high up, thinning to nothing on the ground
          float dust = 0.75 + 0.25 * sin(vUv.y * 17.0 + vUv.x * 5.0 - uTime * 0.4 + vSeed * 40.0);
          float breath = 0.65 + 0.35 * sin(uTime * 0.13 + vSeed * 30.0); // clouds pass over the sun now and then
          float k = across * along * dust * breath * smoothstep(12.0, 40.0, vD) * exp(-pow(uFogD * vD * 0.6, 2.0));
          gl_FragColor = vec4(uCol * k * uI, 1.0); }` });
    this.shafts = new THREE.Mesh(g, m); this.shafts.frustumCulled = false; this.shafts.renderOrder = 2; this.root.add(this.shafts);
  }
  // Butterflies: two hinged wings on a thin body, flapping in the vertex shader; each wanders round its own flower patch.
  buildFlies() {
    const c = document.createElement('canvas'); c.width = 128; c.height = 64; const x = c.getContext('2d');
    for (const s of [-1, 1]) { x.save(); x.translate(64, 32); x.scale(s, 1);
      x.fillStyle = '#fff'; x.beginPath(); x.moveTo(2, -2); x.bezierCurveTo(30, -34, 62, -30, 56, -6); x.bezierCurveTo(52, 6, 30, 4, 2, 2); x.bezierCurveTo(26, 8, 44, 26, 28, 30); x.bezierCurveTo(16, 32, 6, 18, 2, 4); x.fill();
      x.strokeStyle = 'rgba(20,14,10,0.95)'; x.lineWidth = 4; x.stroke(); x.fillStyle = 'rgba(20,14,10,0.9)'; x.beginPath(); x.arc(46, -14, 4, 0, 7); x.arc(36, -20, 2.5, 0, 7); x.fill(); x.restore(); }
    x.fillStyle = '#1a120c'; x.fillRect(62, 20, 4, 28);
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; this.w.ownTex.push(tex);
    const g = new THREE.PlaneGeometry(0.11, 0.055, 2, 1); g.rotateX(-Math.PI / 2);
    const m = new THREE.MeshLambertMaterial({ map: tex, alphaTest: 0.5, side: THREE.DoubleSide });
    m.onBeforeCompile = sh => { sh.uniforms.uTime = this.flyT = { value: 0 };
      sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        float fa = sin(uTime * 26.0 + float(gl_InstanceID) * 2.3) * 1.15; float ax = abs(position.x);
        transformed.x = sign(position.x) * ax * cos(fa); transformed.y += ax * sin(fa);`); };
    const N = 36; this.flies = new THREE.InstancedMesh(g, m, N); this.flies.frustumCulled = false; this.flies.castShadow = false;
    const cols = [0xf0a030, 0xf3d64a, 0x6fa8e8, 0xf6f1e4, 0xe0602a];
    this.fly = [];
    for (let i = 0; i < N; i++) {
      const near = i < 22, a = near ? rand(-1.3, 1.3) : rand(0, 6.283), r = near ? rand(4, 26) : rand(0, 1); let cx, cz;
      if (near) { cx = Math.sin(a) * r * 1.3; cz = Math.cos(a) * r + 2; } else { const zs = Object.values(ZONES), zn = zs[i % zs.length]; cx = zn.x + rand(-zn.r, zn.r); cz = zn.z + rand(-zn.r, zn.r); }
      this.fly.push({ c: new THREE.Vector3(cx, 0, cz), p: new THREE.Vector3(cx, groundAt(cx, cz) + 1, cz), ph: rand(0, 100), sp: rand(0.6, 1.2), r: rand(1.5, 4), h: 0 });
      this.flies.setColorAt(i, new THREE.Color(cols[i % cols.length]).multiplyScalar(1.15));
    }
    this.root.add(this.flies);
  }
  // A flock crossing the valley now and then: egrets in a loose line at dawn and in the rain, crows by day.
  buildFlock() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, -0.04, 0, 0, 0.14, 0, 0, -0.12, 0.5, 0, -0.04, 0, 0, 0.14, 0, 0, -0.12, 0, 0.02, 0.32, 0.03, 0, 0, -0.03, 0, 0, 0, 0.02, -0.28, 0.06, 0, 0, -0.06, 0, 0], 3));
    g.setAttribute('wing', new THREE.Float32BufferAttribute([1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0], 1)); g.computeVertexNormals();
    this.flockMat = new THREE.MeshLambertMaterial({ color: 0xf2f0ea, side: THREE.DoubleSide });
    this.flockMat.onBeforeCompile = sh => { sh.uniforms.uTime = this.flockT = { value: 0 };
      sh.vertexShader = 'uniform float uTime; attribute float wing;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        float ph = uTime * 4.2 + float(gl_InstanceID) * 0.9; float glide = smoothstep(-0.2, 0.6, sin(uTime * 0.5 + float(gl_InstanceID))); transformed.y += wing * sin(ph) * 0.35 * (1.0 - glide * 0.85);`); };
    this.flock = new THREE.InstancedMesh(g, this.flockMat, 14); this.flock.frustumCulled = false; this.root.add(this.flock);
    this.fb = []; this.flockWait = rand(8, 18); this.flockOn = false;
  }
  launchFlock() {
    const W = this.w, dir = Math.random() < 0.5 ? 1 : -1, z0 = rand(45, Math.min(170, W.z1 - 20)), n = this.kind === 'egret' ? Math.floor(rand(5, 10)) : Math.floor(rand(3, 7)), s = this.kind === 'egret' ? 2.2 : 1.5;
    const y0 = Math.max(groundAt(-dir * (W.hx + 160), z0), 0) + 20, ang = rand(-0.35, 0.35);
    this.fb = []; for (let i = 0; i < 14; i++) this.fb.push(i < n ? { alt: rand(14, 24) + i * 0.4, p: new THREE.Vector3(-dir * (W.hx + 160) - dir * i * rand(3, 6), y0 + rand(-2, 2) + i * 0.4, z0 + rand(-4, 4) + i * (this.kind === 'egret' ? 2.2 : rand(-3, 3))), v: new THREE.Vector3(dir * Math.cos(ang), 0, Math.sin(ang)).multiplyScalar(rand(8.5, 10.5)), s: s * rand(0.9, 1.1) } : null);
    this.flockOn = true;
  }
  // A fish rises: a silver body arcs out of the water and an expanding ring spreads where it went back in.
  buildFish() {
    const body = new THREE.SphereGeometry(0.5, 10, 6); body.scale(0.16, 0.13, 0.75); /* a big mahseer, so it reads at 80–100 m */
    this.fish = new THREE.Mesh(body, new THREE.MeshStandardMaterial({ color: 0xb8bcb4, metalness: 0.7, roughness: 0.3 })); this.fish.visible = false; this.root.add(this.fish);
    const ring = new THREE.RingGeometry(0.85, 1, 40); ring.rotateX(-Math.PI / 2);
    this.rings = [0, 1, 2].map(() => { const r = new THREE.Mesh(ring, new THREE.MeshBasicMaterial({ color: 0xdfe6e0, transparent: true, opacity: 0, depthWrite: false, fog: true })); r.visible = false; this.root.add(r); return { m: r, age: 9 }; });
    this.fishWait = rand(4, 10); this.jump = null;
  }
  setPreset(p, hunt, sunDir) {
    const md = MOOD[hunt?.preset] || MOOD.dawn; this.md = md;
    const ax = (sunDir || new THREE.Vector3(0.5, 0.5, -0.5)).clone(), el = Math.asin(Math.max(-1, Math.min(1, ax.y))), e = Math.max(el, 0.62); // drawn steeper than a low sun and leaning across the view (the hide looks along +z), so they read as shafts
    ax.set(Math.sign(ax.x || 1), 0, ax.z * 0.3).normalize().multiplyScalar(Math.cos(e)).addScaledVector(UP, Math.sin(e));
    this.shaftU.uAxis.value.copy(ax); this.shaftU.uCol.value.set(p.sun).lerp(new THREE.Color(1, 1, 1), 0.15);
    this.shaftI = this.shaftU.uI.value = md.shafts * (hunt?.preset === 'dawn' ? 0.16 : 0.11); this.shafts.visible = md.shafts > 0;
    this.flies.count = Math.round(36 * md.flies); this.flies.visible = md.flies > 0;
    this.kind = md.birds; this.flockMat.color.set(md.birds === 'crow' ? 0x16140f : 0xf2f0ea); this.flockMat.emissive.set(md.birds === 'crow' ? 0x000000 : 0x5a5a56); // egrets stay white seen from below this.flockOn = false; this.flock.visible = !!md.birds; this.flockWait = rand(6, 14);
  }
  update(dt, t, camera, fogD) {
    this.t += dt; const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), e = new THREE.Euler();
    this.shaftU.uTime.value = t; this.shaftU.uFogD.value = fogD || 0.002;
    this.shaftU.uI.value = (this.shaftI || 0) * (1 - 0.9 * (this.w.scopeDim || 0)); /* shafts are a wide-view effect: magnified they become flat milky sheets */
    if (this.flyT) this.flyT.value = t; if (this.flockT) this.flockT.value = t;
    if (this.flies.visible) for (let i = 0; i < this.flies.count; i++) {
      const f = this.fly[i], k = t * f.sp + f.ph;
      const x = f.c.x + Math.sin(k * 0.7) * f.r + Math.sin(k * 2.3) * 0.4, z = f.c.z + Math.cos(k * 0.53) * f.r + Math.sin(k * 1.9) * 0.4;
      const y = groundAt(x, z) + 0.45 + 0.6 * (0.5 + 0.5 * Math.sin(k * 0.9)) + Math.abs(Math.sin(k * 6)) * 0.12; // a bobbing flight a little above the grass
      const yaw = Math.atan2(x - f.p.x, z - f.p.z); f.p.set(x, y, z);
      m.compose(f.p, q.setFromEuler(e.set(0, yaw, 0)), s.setScalar(1.3)); this.flies.setMatrixAt(i, m);
    }
    this.flies.instanceMatrix.needsUpdate = true;
    // the flock
    if (this.kind) {
      if (!this.flockOn) { this.flockWait -= dt; if (this.flockWait <= 0) this.launchFlock(); }
      let any = false;
      this.fb.forEach((b, i) => { if (!b) { this.flock.setMatrixAt(i, m.makeScale(0, 0, 0)); return; }
        b.p.addScaledVector(b.v, dt); b.p.y += (Math.max(groundAt(b.p.x, b.p.z), 0) + b.alt - b.p.y) * Math.min(1, dt * 0.8) + Math.sin(t * 0.7 + i) * dt * 0.4; // rises over the valley walls if (Math.abs(b.p.x) < this.w.hx + 260) any = true;
        m.compose(b.p, q.setFromUnitVectors(new THREE.Vector3(0, 0, 1), s.copy(b.v).normalize()), s.setScalar(b.s)); this.flock.setMatrixAt(i, m); });
      for (let i = this.fb.length; i < 14; i++) this.flock.setMatrixAt(i, m.makeScale(0, 0, 0));
      this.flock.instanceMatrix.needsUpdate = true;
      if (this.flockOn && !any) { this.flockOn = false; this.flockWait = rand(...this.md.every); }
    }
    // fish
    if (this.fish) {
      if (!this.jump) { this.fishWait -= dt; if (this.fishWait <= 0) { let p = null; for (let k = 0; k < 20 && !p; k++) { const c = pondPoint(rand(0, 6.283), -rand(3, 14)); if (pondD(c.x, c.z) < -2 && c.distanceTo(HIDE) < 260) p = c; }
        if (p) { const h = rand(0, 6.283); this.jump = { p, d: new THREE.Vector3(Math.sin(h), 0, Math.cos(h)), age: 0, T: rand(0.55, 0.8), H: rand(0.5, 0.9) }; this.ripple(p, 0.6); }
        this.fishWait = rand(5, 14); } }
      else { const J = this.jump; J.age += dt; const u = J.age / J.T;
        if (u >= 1) { this.fish.visible = false; this.ripple(J.p.clone().addScaledVector(J.d, 1.6), 1); this.jump = null; }
        else { this.fish.visible = true; this.fish.position.copy(J.p).addScaledVector(J.d, u * 1.6); this.fish.position.y = WATER_Y + Math.sin(u * Math.PI) * J.H; this.fish.lookAt(this.fish.position.clone().add(J.d).setY(this.fish.position.y + Math.cos(u * Math.PI) * 1.2)); } }
      for (const r of this.rings) { if (r.age > 3) { r.m.visible = false; continue; } r.age += dt; const k = r.age / 3; r.m.visible = true; r.m.scale.setScalar(0.25 + k * 2.6 * r.k); r.m.material.opacity = (1 - k) * 0.55; }
    }
  }
  ripple(p, k) { const r = this.rings.reduce((a, b) => (b.age > a.age ? b : a)); r.age = 0; r.k = k; r.m.position.set(p.x, WATER_Y + 0.02, p.z); }
}
