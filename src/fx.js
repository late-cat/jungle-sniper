// Small realistic effects: dust and hair puffs, water splashes, muzzle smoke, bullet vapour trail, brass, the bullet itself.
import * as THREE from 'three';
import { rand } from './engine.js';
import { groundAt as heightAt } from './world.js';

function puffTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
  for (let i = 0; i < 22; i++) { const px = 64 + rand(-22, 22), py = 64 + rand(-22, 22), r = rand(16, 40); const g = x.createRadialGradient(px, py, 0, px, py, r); g.addColorStop(0, 'rgba(255,255,255,0.22)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 128, 128); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function speckTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 32; const x = c.getContext('2d');
  const g = x.createRadialGradient(16, 16, 0, 16, 16, 14); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.5, 'rgba(255,255,255,0.6)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 32, 32); const t = new THREE.CanvasTexture(c); return t;
}

// A spitzer bullet and a bottlenecked brass case, turned on a lathe for the bullet camera and the ejected brass.
// The bullet carries the rifling marks of the barrel (so its spin reads on screen), a small light of its own (it shows at night),
// and its wake: a thin tube of disturbed air behind it, a helix of vapour twisting with the spin and widening as it trails off.
function riflingTexture() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64; const x = c.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, 256, 64);
  for (let i = 0; i < 6; i++) { const u = (i + 0.5) / 6 * 256; const g = x.createLinearGradient(u - 7, 0, u + 7, 0); g.addColorStop(0, 'rgba(70,40,25,0)'); g.addColorStop(0.5, 'rgba(70,40,25,0.75)'); g.addColorStop(1, 'rgba(70,40,25,0)'); x.fillStyle = g; x.fillRect(u - 7, 0, 14, 40); }
  for (let i = 0; i < 160; i++) { x.fillStyle = `rgba(255,235,210,${Math.random() * 0.25})`; x.fillRect(Math.random() * 256, Math.random() * 40, Math.random() * 30, 1); } // fine scratches from the bore
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
export function makeBullet() {
  const P = [[0, 0], [0.0039, 0], [0.0039, 0.002], [0.00392, 0.016], [0.0036, 0.022], [0.0028, 0.027], [0.0016, 0.031], [0.0004, 0.0335], [0, 0.0337]].map(([r, y]) => new THREE.Vector2(r, y));
  const g = new THREE.LatheGeometry(P, 64); g.rotateX(-Math.PI / 2); // nose towards -z
  const m = new THREE.MeshPhysicalMaterial({ color: 0xd08250, map: riflingTexture(), metalness: 1, roughness: 0.2, clearcoat: 0.5, clearcoatRoughness: 0.15, envMapIntensity: 1.6 });
  const mesh = new THREE.Mesh(g, m);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.0039, 0.0003, 6, 48), new THREE.MeshStandardMaterial({ color: 0x8a4a2a, metalness: 1, roughness: 0.4 }));
  ring.position.z = -0.012; mesh.add(ring); // cannelure
  m.emissive = new THREE.Color(0x2a1408); // a faint own glow keeps the copper readable at night (a light here made every shader in the scene recompile when the bullet appeared: a 0.7 s freeze)
  const wakeU = { uT: { value: 0 }, uA: { value: 1 } };
  const wg = new THREE.CylinderGeometry(0.05, 0.0042, 2.2, 32, 48, true); wg.rotateX(Math.PI / 2); wg.translate(0, 0, 1.1 + 0.002); // behind the base, opening out
  const wm = new THREE.ShaderMaterial({ uniforms: wakeU, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false,
    vertexShader: 'varying vec2 vUv; varying float vF; void main(){ vUv = uv; vec3 n = normalize(normalMatrix * normal); vec4 mv = modelViewMatrix * vec4(position, 1.0); vF = 1.0 - abs(dot(n, normalize(-mv.xyz))); gl_Position = projectionMatrix * mv; }',
    fragmentShader: `uniform float uT, uA; varying vec2 vUv; varying float vF;
      void main(){ float along = vUv.y;                                        // 0 at the bullet, 1 far behind
        float helix = 0.5 + 0.5 * sin((vUv.x * 2.0 + along * 9.0) * 6.2832 - uT * 3.0); helix = pow(helix, 14.0);   // two thin twisting threads
        float a = (helix * (0.35 + 0.65 * vF)) * pow(1.0 - along, 2.6) * smoothstep(0.0, 0.02, along) * uA;
        gl_FragColor = vec4(vec3(0.92, 0.96, 1.0), a * 0.1); }` });
  const wake = new THREE.Mesh(wg, wm); wake.renderOrder = 5; wake.frustumCulled = false; mesh.add(wake); mesh.userData.wake = wakeU;
  return mesh;
}
// A lightning bolt: a jagged, branching channel from the cloud base to the ground, as camera-facing ribbons with a soft glow.
export function makeBolt(from, to, eye, seed = Math.random()) {
  let rs = seed * 1e4; const R = () => ((rs = (rs * 16807) % 2147483647) / 2147483647);
  const frac = (a, b, levels, rough) => { let pts = [a.clone(), b.clone()]; // midpoint displacement: kinks at every scale, like a real channel
    for (let l = 0; l < levels; l++) { const out = [pts[0]]; for (let i = 1; i < pts.length; i++) { const p = pts[i - 1], q = pts[i], d = p.distanceTo(q), m = p.clone().lerp(q, 0.4 + R() * 0.2);
        m.x += (R() - 0.5) * d * rough; m.z += (R() - 0.5) * d * rough; m.y += (R() - 0.5) * d * rough * 0.3; out.push(m, q); } pts = out; } return pts; };
  const paths = [], main = frac(from, to, 7, 0.55), n = main.length - 1; paths.push({ pts: main, w: 1 });
  for (let b = 0; b < 5; b++) { const i0 = Math.floor(n * (0.12 + R() * 0.55)), s = main[i0], len = from.distanceTo(to) * (0.12 + R() * 0.2), dir = new THREE.Vector3(R() - 0.5, -0.9, R() - 0.5).normalize();
    paths.push({ pts: frac(s, s.clone().addScaledVector(dir, len), 5, 0.6), w: 0.4 + R() * 0.2 }); }
  const ribbon = (pts, width) => { const pos = [], idx = []; pts.forEach((p, i) => { const a = pts[Math.max(0, i - 1)], c = pts[Math.min(pts.length - 1, i + 1)], t = c.clone().sub(a).normalize(), v = eye.clone().sub(p).normalize(), sd = t.clone().cross(v).normalize().multiplyScalar(width * (1 - 0.5 * i / pts.length));
      pos.push(p.x - sd.x, p.y - sd.y, p.z - sd.z, p.x + sd.x, p.y + sd.y, p.z + sd.z); if (i) { const o = (i - 1) * 2; idx.push(o, o + 1, o + 2, o + 1, o + 3, o + 2); } });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); return g; };
  const grp = new THREE.Group(), core = new THREE.MeshBasicMaterial({ color: 0xf4f6ff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }),
    glow = new THREE.MeshBasicMaterial({ color: 0x8aa0ff, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
  const D = eye.distanceTo(to);
  for (const p of paths) { grp.add(new THREE.Mesh(ribbon(p.pts, D * 0.0035 * p.w), core)); grp.add(new THREE.Mesh(ribbon(p.pts, D * 0.028 * p.w), glow)); /* a core of 2-3 pixels in a wide glow */ }
  grp.traverse(o => { o.frustumCulled = false; o.layers.enable(3); }); core.color.multiplyScalar(7); glow.color.multiplyScalar(1.6); grp.userData.mats = [core, glow]; // far brighter than the lit sky behind it
  return grp;
}
export function makeBrass() {
  const P = [[0, 0], [0.0059, 0], [0.006, 0.0012], [0.0052, 0.0016], [0.0052, 0.0028], [0.006, 0.0034], [0.0059, 0.039], [0.0045, 0.043], [0.0044, 0.0512], [0.0041, 0.0514], [0.0041, 0.049]].map(([r, y]) => new THREE.Vector2(r, y));
  const g = new THREE.LatheGeometry(P, 40);
  return new THREE.Mesh(g, new THREE.MeshPhysicalMaterial({ color: 0xd9a54a, metalness: 1, roughness: 0.18, clearcoat: 0.6 }));
}

export class Fx {
  constructor(scene) {
    this.scene = scene; this.puffs = []; this.speckList = []; this.brass = []; this.trails = [];
    this.puffTex = puffTexture(); this.speckTex = speckTexture();
    this.brassTpl = makeBrass();
  }
  puff(p, color, n, size, rise = 0.6, life = 2.2) {
    for (let i = 0; i < n; i++) {
      const m = new THREE.SpriteMaterial({ map: this.puffTex, color, transparent: true, depthWrite: false, opacity: 0, fog: true });
      const s = new THREE.Sprite(m); s.position.copy(p).add(new THREE.Vector3(rand(-0.2, 0.2), rand(0, 0.2), rand(-0.2, 0.2)).multiplyScalar(size));
      s.scale.setScalar(size * rand(0.5, 0.9)); this.scene.add(s);
      this.puffs.push({ s, v: new THREE.Vector3(rand(-0.6, 0.6), rand(0.3, 1) * rise, rand(-0.6, 0.6)).multiplyScalar(size), age: 0, life: life * rand(0.7, 1.2), grow: size * rand(1.2, 2.2), peak: rand(0.45, 0.8) });
    }
  }
  specks(p, color, n, speed, size = 0.04, grav = 9.8) { // dirt clods, hair, droplets
    const g = new THREE.BufferGeometry(), pos = new Float32Array(n * 3), vel = [];
    for (let i = 0; i < n; i++) { pos.set([p.x, p.y, p.z], i * 3); vel.push(new THREE.Vector3(rand(-1, 1), rand(0.6, 1.6), rand(-1, 1)).normalize().multiplyScalar(speed * rand(0.4, 1))); }
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const pts = new THREE.Points(g, new THREE.PointsMaterial({ map: this.speckTex, color, size, transparent: true, depthWrite: false, sizeAttenuation: true, fog: true }));
    pts.frustumCulled = false; this.scene.add(pts); this.speckList.push({ pts, vel, age: 0, life: 1.6, grav });
  }
  impactGround(p, wet) {
    this.puff(p, wet ? 0x5c5a4d : 0x8a7a62, 7, 1.1, 0.8, 2.6); this.specks(p, 0x4a3d2d, 26, 4.5, 0.05);
  }
  impactWater(p) { this.puff(p, 0xe8eef0, 6, 0.9, 1.6, 1.4); this.specks(p, 0xdfe9ef, 40, 6, 0.04, 14); }
  impactWood(p) { this.puff(p, 0x7c6a52, 4, 0.6, 0.3, 1.6); this.specks(p, 0x9b8160, 18, 4, 0.035); }
  impactBlood(p, dir, close = false, through = 0.4) { // where the bullet went through: a red mist and droplets out of the far side, a little spatter and hair back at the entry
    const exit = p.clone().addScaledVector(dir, through);
    this.puff(exit.clone().addScaledVector(dir, 0.08), close ? 0x8a1c14 : 0x8a1810, close ? 6 : 4, close ? 0.3 : 0.55, 0.1, close ? 1.8 : 1.2); this.specks(exit, close ? 0x9a1810 : 0x8a0c08, close ? 70 : 40, 3.6, close ? 0.05 : 0.06);
    if (!close) this.spray(exit, dir, 0x8a0c08, 30, 4.5, 0.07); // a red spray out of the far side, big enough to read at 100 m through the scope
    if (close) { this.spray(exit, dir, 0x9c1a10, 120, 6, 0.08); this.spray(exit, dir, 0x7a0c08, 60, 2.5, 0.12); /* a heavier, slower gout as well */ this.spray(p.clone().addScaledVector(dir, -0.03), dir.clone().negate(), 0x9c1a10, 45, 1.8, 0.05); this.puff(p.clone().addScaledVector(dir, -0.06), 0x8a1c14, 3, 0.16, 0.05, 1.4); this.spray(p.clone().addScaledVector(dir, -0.03), dir.clone().negate(), 0x8a6a48, 30, 2.2, 0.03); }
  }
  spray(p, dir, color, n, speed, size) { // droplets in a cone along a direction
    const g = new THREE.BufferGeometry(), pos = new Float32Array(n * 3), vel = [];
    for (let i = 0; i < n; i++) { pos.set([p.x, p.y, p.z], i * 3); vel.push(dir.clone().add(new THREE.Vector3(rand(-0.45, 0.45), rand(-0.25, 0.45), rand(-0.45, 0.45))).normalize().multiplyScalar(speed * rand(0.35, 1))); }
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const pts = new THREE.Points(g, new THREE.PointsMaterial({ map: this.speckTex, color, size, transparent: true, depthWrite: false, sizeAttenuation: true, fog: true }));
    pts.frustumCulled = false; this.scene.add(pts); this.speckList.push({ pts, vel, age: 0, life: 1.8, grav: 9.8 });
  }
  impactAnimal(p, coat) { this.puff(p, coat === 'black' ? 0x302a26 : 0xa58c6c, 3, 0.45, 0.2, 1.1); this.specks(p, coat === 'white' ? 0xece6da : 0x7a5a3a, 22, 2.5, 0.025); }
  // light: how lit the smoke is (an unlit sprite at night glowed like a lamp, and the thermal scope showed it as a white-hot blob);
  // short: a quicker puff (thermal: the hot gas cools within a moment)
  // scoped: the puff starts further out and much fainter (a metre or two from the eye, the 4x scope blew it up into a white cloud that hid the hit)
  muzzle(p, dir, windV, light = 1, short = 1, scoped = false) {
    const col = new THREE.Color(0xd0ccc4).multiplyScalar(light), n = scoped ? 3 : 5, d0 = scoped ? 1.4 : 0.3;
    for (let i = 0; i < n; i++) this.puff(p.clone().addScaledVector(dir, d0 + i * 0.4), col, 1, (0.16 + i * 0.07) * (0.6 + 0.4 * short), 0.2, 1.6 * short * (scoped ? 0.6 : 1)); // a small, quick muzzle puff carried downrange
    this.puffs.slice(-n).forEach(q => { q.v.addScaledVector(windV, 0.35).addScaledVector(dir, 6); q.peak *= (0.55 + 0.45 * light) * (scoped ? 0.28 : 1); });
  }
  trail(points) { // faint vapour trace of the bullet, seen through the scope in humid air
    const g = new THREE.BufferGeometry().setFromPoints(points);
    const l = new THREE.Line(g, new THREE.LineBasicMaterial({ color: 0xe6ecf0, transparent: true, opacity: 0.22, depthWrite: false, fog: true }));
    l.frustumCulled = false; this.scene.add(l); this.trails.push({ l, age: 0 });
  }
  ejectBrass(pos, right, up, camVel) {
    const b = this.brassTpl.clone(); b.position.copy(pos); b.rotation.set(rand(0, 6), rand(0, 6), 0); this.scene.add(b);
    this.brass.push({ b, v: right.clone().multiplyScalar(rand(2.2, 3)).addScaledVector(up, rand(1.4, 2.2)), w: new THREE.Vector3(rand(-20, 20), rand(-30, 30), rand(-20, 20)), age: 0 });
  }
  update(dt) {
    for (let i = this.puffs.length - 1; i >= 0; i--) {
      const q = this.puffs[i]; q.age += dt; const k = q.age / q.life;
      q.s.position.addScaledVector(q.v, dt); q.v.multiplyScalar(1 - dt * 0.9); q.s.scale.setScalar(q.grow * (0.4 + k * 0.9));
      q.s.material.opacity = (k < 0.1 ? k / 0.1 : 1 - (k - 0.1) / 0.9) * q.peak;
      if (k >= 1) { this.scene.remove(q.s); q.s.material.dispose(); this.puffs.splice(i, 1); }
    }
    for (let i = this.speckList.length - 1; i >= 0; i--) {
      const s = this.speckList[i]; s.age += dt; const p = s.pts.geometry.attributes.position;
      s.vel.forEach((v, j) => { v.y -= s.grav * dt; v.multiplyScalar(1 - dt * 0.8); p.setXYZ(j, p.getX(j) + v.x * dt, p.getY(j) + v.y * dt, p.getZ(j) + v.z * dt); });
      p.needsUpdate = true; s.pts.material.opacity = 1 - s.age / s.life;
      if (s.age > s.life) { this.scene.remove(s.pts); s.pts.geometry.dispose(); this.speckList.splice(i, 1); }
    }
    for (let i = this.brass.length - 1; i >= 0; i--) {
      const c = this.brass[i]; c.age += dt; c.v.y -= 9.8 * dt; c.b.position.addScaledVector(c.v, dt); c.b.rotation.x += c.w.x * dt; c.b.rotation.y += c.w.y * dt;
      const gy = heightAt(c.b.position.x, c.b.position.z) + 0.01; if (c.b.position.y < gy) { c.b.position.y = gy; c.v.multiplyScalar(0.3); c.v.y = Math.abs(c.v.y) * 0.4; c.w.multiplyScalar(0.5); }
      if (c.age > 6) { this.scene.remove(c.b); this.brass.splice(i, 1); }
    }
    for (let i = this.trails.length - 1; i >= 0; i--) {
      const t = this.trails[i]; t.age += dt; t.l.material.opacity = 0.22 * Math.max(0, 1 - t.age / 0.9);
      if (t.age > 0.9) { this.scene.remove(t.l); t.l.geometry.dispose(); this.trails.splice(i, 1); }
    }
  }
}
