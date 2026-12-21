// The shooter: look from the hide, scope and binoculars, sway and breath, the rifle view model, and real ballistics.
import * as THREE from 'three';
import { damp, rand } from './engine.js';
import { HIDE, groundAt, WATER_Y, pondD, LAYER_VIEW } from './world.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { fitGear, SUP_LEN } from './gear.js';

export const RIFLES = {
  light: { id: 'light', model: 'fp_rifle', v0: 850, k: 0.00067, sway: 1, name: '.308 Hunter', mag: 4 },
  heavy: { id: 'heavy', model: 'fp_rifle', v0: 760, k: 0.0008, sway: 1.25, name: '.375 H&H Magnum', mag: 3, tint: 0x9a8a78 },
};
const G = 9.81, WINDK = 0.9, H = 1 / 600, V = () => new THREE.Vector3();
const HIP_FOV = 55, BINO_ZOOM = 7;

function step(p, v, w, r, h) {
  const s = v.length();
  v.x += (-r.k * s * v.x + w.x * WINDK) * h; v.y += (-r.k * s * v.y - G) * h; v.z += (-r.k * s * v.z + w.z * WINDK) * h;
  p.addScaledVector(v, h);
}
const zeroCache = {};
export const ZEROS = [100, 200, 300];
export function zeroAngle(r, dist = 100) {
  const key = r.id + dist; if (zeroCache[key]) return zeroCache[key];
  const sim = th => { const p = V(), v = V().set(Math.cos(th), Math.sin(th), 0).multiplyScalar(r.v0); while (p.x < dist) step(p, v, { x: 0, z: 0 }, r, H); return p.y; };
  let lo = 0, hi = 0.01; for (let i = 0; i < 32; i++) { const m = (lo + hi) / 2; if (sim(m) < 0) lo = m; else hi = m; }
  return (zeroCache[key] = (lo + hi) / 2);
}
export function dropAt(r, d, zero = 100) { // angle below the line of sight to hold for distance d (for drop marks)
  const th = zeroAngle(r, zero), p = V(), v = V().set(Math.cos(th), Math.sin(th), 0).multiplyScalar(r.v0);
  while (p.x < d) step(p, v, { x: 0, z: 0 }, r, H);
  return -Math.atan2(p.y, d);
}

// The view model is "sniper animated" by bumstrum (Sketchfab, CC-BY): gloved arms and a scoped wooden rifle with one hand-made clip
// (allanims, 6.83 s). Its parts, measured from the hands and rifle motion: 0-0.4 s the shot's recoil, 0.4-2.0 the bolt worked,
// 2.0-3.5 the magazine pulled and a full one pushed in, 3.5-4.1 a tilt to check it, 4.1-5.5 a round chambered; 2.0 is the rest pose.
const ANIM = { rest: 2.0, shot: [0, 2.0], reload: [2.0, 5.5], skip: [3.5, 4.1] }; // the reload leaves out the tilt (its forearm sweeps across the view)
const SHOT_SPEED = 1.4, RELOAD_SPEED = 1.15;
// Bolt cycle after a shot, in game seconds (the clip's times / SHOT_SPEED): handle up, back (the case ejects), forward, down, done.
const BOLT = { up: [0.64, 0.71], back: [0.71, 0.86], fwd: [0.98, 1.06], down: [1.06, 1.14], end: ANIM.shot[1] / SHOT_SPEED };
// Reload events, in clip seconds
const RLE = { magOut: 2.3, magIn: 3.2, boltUp: 4.42, boltBack: 4.6, boltFwd: 4.95, boltDown: 5.05, end: ANIM.reload[1] };
const RL_TOTAL = (ANIM.reload[1] - ANIM.reload[0] - (ANIM.skip[1] - ANIM.skip[0])) / RELOAD_SPEED;
// where the eye sits in the rig (cm; the rig looks along +z) and how far it looks down (radians): at the hip, through the scope,
// and during a reload: looking down at the rifle, and further down while the magazine is out (2.2-3.2 s in the clip). The eye stays close:
// further back, or looking down later than that, shows the cut ends of the sleeves.
const AX_X = new THREE.Vector3(1, 0, 0), AIM_D = 50;
const VM = { hip: [9, 21, -27], hipLook: 0.2, ads: [0, 11.6, -4], rl: [8, 26, -29], rlLook: 0.45, magLook: 0.75 };
const ease = x => x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x);
const seg = (t, [a, b]) => ease((t - a) / (b - a));

// R2 (L1.12 "rifle and scope materials"): the rifle is one material over one texture with no metal map, so its tan paint and its
// steel shared one gloss and the tan glowed cream in a low sun. Split them by colour: the tan is a matte painted finish, darker; the
// grey-blue parts are blued steel (metal, sharper). The scope (its own mesh) is black anodised.
function steelAndWalnut(m, scope = false) {
  const prev = m.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => { prev?.(sh, r);
    sh.fragmentShader = sh.fragmentShader.replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
      float rSat = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)) - min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b));
      float rMet = 1.0 - smoothstep(0.05, 0.14, rSat);
      metalnessFactor = mix(0.0, 0.9, rMet); roughnessFactor = mix(0.78, 0.3, rMet);
      diffuseColor.rgb = mix(diffuseColor.rgb * vec3(0.66, 0.62, 0.56), diffuseColor.rgb * vec3(0.8, 0.84, 0.9), rMet);${scope ? `
      diffuseColor.rgb = diffuseColor.rgb * 0.16 + 0.012; metalnessFactor = 0.25; roughnessFactor = 0.48;` : ''}`);
  };
  m.customProgramCacheKey = () => 'steel-paint' + (scope ? '-scope' : ''); m.needsUpdate = true;
}
// R2 (L2.7 "vegetation and weapon clipping"): the rifle and arms are packed into the nearest 5 % of the depth range, so a plant or the
// log rest a few centimetres from the eye can never cut through them (their own order is kept)
function viewModel(o) {
  for (const m of [].concat(o.material || [])) { if (!m || m.userData.viewDepth) continue; m.userData.viewDepth = true;
    const prev = m.onBeforeCompile, prevKey = m.customProgramCacheKey?.bind(m);
    m.onBeforeCompile = (sh, r) => { prev?.(sh, r); sh.vertexShader = sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n#ifdef USE_REVERSED_DEPTH_BUFFER\ngl_Position.z = (1.0 - (1.0 - gl_Position.z / gl_Position.w) * 0.05) * gl_Position.w;\n#else\ngl_Position.z = (gl_Position.z / gl_Position.w * 0.05 - 0.95) * gl_Position.w;\n#endif'); /* the nearest slice of depth, in either depth convention */
      sh.fragmentShader = sh.fragmentShader.replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directDiffuse *= 0.65; reflectedLight.directSpecular *= 0.5;'); }; // a low sun straight on the gun bleached the paint and the scope: direct light softened, sky light kept
    const base = prevKey ? prevKey() : ''; m.customProgramCacheKey = () => base + '|vm'; m.needsUpdate = true; }
}
export class Player {
  constructor(engine, models, fx, world, animals) {
    Object.assign(this, { engine, models, fx, world, animals });
    this.cam = engine.camera; engine.scene.add(this.cam);
    this.cam.rotation.order = 'YXZ';
    this.yaw = 0; this.pitch = -0.05; this.ads = 0; this.scoped = false; this.binos = false; this.bino = 0;
    this.zoomMax = 4; this.zoom = 4; this.zoomTarget = 4; this.zeroIdx = 0; this.illum = false; this.range = 0;
    this.breath = 1; this.holding = false; this.exhaust = 0; this.holdF = 1;
    this.kick = 0; this.bolt = 0; this.boltT = -1; this.reloadT = 0; this.rl = null; this.dip = 0; this.roll = 0;
    this.handle = { r: 0, s: 0 }; this.bullets = []; this.sens = 1; this.owned = {}; this.wind = V(); this.thermalOn = false;
    this.view = new THREE.Group(); this.cam.add(this.view);
    this.rifles = {};
    for (const [k, r] of Object.entries(RIFLES)) this.rifles[k] = this.buildRifle(r);
    this.round = this.buildRound(); this.view.add(this.round);
    this.view.traverse(o => { o.layers.set(LAYER_VIEW); viewModel(o); }); // kept out of the river's mirror image; drawn in front of the world
    this.setRifle('light');
  }
  get zero() { return ZEROS[this.zeroIdx]; }
  get busy() { return this.boltT >= 0 || !!this.rl; }
  // Rifle view model: the animated arms-and-rifle rig (cloned per rifle, its own mixer), driven by setting the clip time each frame.
  // holder (looks down at the hip) > inner (turns +z to the camera's -z, cm to m, the eye at the origin) > rig.
  buildRifle(r) {
    const src = this.models[r.model]; const g = new THREE.Group(); g.visible = false; this.view.add(g); if (!src) return g;
    const rig = SkeletonUtils.clone(src.scene), holder = new THREE.Group(), inner = new THREE.Group();
    inner.rotation.y = Math.PI; inner.scale.setScalar(0.01); inner.add(rig); holder.add(inner); g.add(holder);
    rig.traverse(m => { if (!m.isMesh) return; m.frustumCulled = false; m.castShadow = false; m.receiveShadow = false;
      const mt = m.material = m.material.clone(); mt.envMapIntensity = 1.0; if (mt.name === 'sniper') steelAndWalnut(mt, /^scope/.test(m.name)); if (mt.map) mt.map.anisotropy = 8; if (r.tint && mt.name === 'sniper') mt.color.multiply(new THREE.Color(r.tint)); });
    const mixer = new THREE.AnimationMixer(rig), action = mixer.clipAction(src.animations[0]); action.play(); mixer.setTime(ANIM.rest);
    const find = n => { let f = null; rig.traverse(o => { if (!f && o.name === n) f = o; }); return f; };
    const base = find('base_sniper_0'), bolt = find('bolt') || find('bolt_sniper_0');
    // the muzzle, in the rifle body's own space (it moves with the animation): the front of the barrel
    let muzzleLocal = null, tipR = null, backR = null;
    if (base) { rig.updateMatrixWorld(true); const a = base.geometry.attributes.position, v = V(); let zmax = -Infinity; const pts = [];
      const toRig = rig.matrixWorld.clone().invert().multiply(base.matrixWorld);
      for (let i = 0; i < a.count; i++) { v.fromBufferAttribute(a, i).applyMatrix4(toRig); pts.push(v.clone()); zmax = Math.max(zmax, v.z); }
      const tip = pts.filter(p => p.z > zmax - 1.5), c = V(); tip.forEach(p => c.add(p)); c.multiplyScalar(1 / Math.max(1, tip.length)); c.z = zmax + 1;
      // the bore line at rest (rig cm): the barrel's centre (box middle of its ring 9-11 cm back; the tip ring includes the front sight)
      // runs along the rig's +z there, so the line is that centre at the muzzle and 20 cm behind it
      const ring = pts.filter(p => p.z > zmax - 11 && p.z < zmax - 9);
      if (ring.length) { const bb = new THREE.Box3().setFromPoints(ring), cc = bb.getCenter(V()); tipR = V().set(cc.x, cc.y, zmax); backR = V().set(cc.x, cc.y, zmax - 20); }
      muzzleLocal = c.applyMatrix4(rig.matrixWorld).applyMatrix4(base.matrixWorld.clone().invert()); }
    const baseInv = base ? base.matrixWorld.clone().invert().multiply(rig.matrixWorld) : null; // rig space (cm) into the rifle body's space: the gear is fitted in it
    const muzzleSup = tipR ? V().set(tipR.x, tipR.y, tipR.z + SUP_LEN).applyMatrix4(baseInv) : muzzleLocal; // the suppressor's front end
    g.vm = { rig, holder, inner, mixer, action, base, bolt, muzzleLocal, muzzle0: muzzleLocal, muzzleSup, baseInv, tipR, backR }; // not userData: the river mirror clones the camera, and userData is copied as JSON
    this.placeRig(g, 0);
    return g;
  }
  // put the eye at the origin: a = 0 at the hip, 1 through the scope; r = 1 in the reload view
  placeRig(g, a, r = 0, m = 0) {
    const u = g.vm; if (!u?.inner) return; const c = this.vmc || VM;
    const e = c.hip.map((h, i) => (h + (c.ads[i] - h) * a) * (1 - r) + c.rl[i] * r);
    u.inner.position.set(e[0] * 0.01, -e[1] * 0.01, e[2] * 0.01); // the turn about y maps (x, y, z) to (-x, y, -z)
    const look = c.hipLook * (1 - a) * (1 - r) + (c.rlLook + (c.magLook - c.rlLook) * m) * r;
    u.holder.quaternion.setFromAxisAngle(AX_X, look);
    // at the hip the barrel points at the aim dot (the bullet flies from the eye through it), meeting the view's centre line AIM_D ahead
    const w = (1 - a) * (1 - r);
    if (w > 0 && u.tipR) {
      const qx = new THREE.Quaternion().setFromAxisAngle(AX_X, c.hipLook), at = new THREE.Vector3(c.hip[0] * 0.01, -c.hip[1] * 0.01, c.hip[2] * 0.01);
      const toCam = p => new THREE.Vector3(-p.x, p.y, -p.z).multiplyScalar(0.01).add(at).applyQuaternion(qx);
      const mz = toCam(u.tipR), bore = mz.clone().sub(toCam(u.backR)).normalize(), want = new THREE.Vector3(0, 0, -AIM_D).sub(mz).normalize();
      u.holder.quaternion.premultiply(new THREE.Quaternion().slerp(new THREE.Quaternion().setFromUnitVectors(bore, want), w));
    }
  }
  buildRound() { // cartridge model, scaled to a .308 round (71 mm), long axis on z, tip forward
    const src = this.models.cartridge, g = new THREE.Group(); g.visible = false; if (!src) return g;
    const o = src.scene.clone(true), b = new THREE.Box3().setFromObject(o), sz = b.getSize(V()), c = b.getCenter(V());
    const ax = sz.x >= sz.y && sz.x >= sz.z ? 'x' : sz.y >= sz.z ? 'y' : 'z', s = 0.071 / sz[ax];
    const inner = new THREE.Group(); inner.add(o); o.position.copy(c).multiplyScalar(-1);
    if (ax === 'x') inner.rotation.y = Math.PI / 2; else if (ax === 'y') inner.rotation.x = Math.PI / 2;
    inner.scale.setScalar(s); o.traverse(m => { if (m.isMesh) { m.castShadow = false; m.material = m.material.clone(); m.material.metalness = 0.85; m.material.roughness = 0.25; m.material.envMapIntensity = 1.5; } });
    g.add(inner); return g;
  }
  setRifle(kind) {
    this.rifleKind = kind; this.rifle = RIFLES[kind];
    for (const [k, g] of Object.entries(this.rifles)) g.visible = k === kind;
  }
  setOwned(owned) { // owned: the gear equipped at the outfitter
    this.owned = owned;
    for (const g of Object.values(this.rifles)) if (g.vm?.baseInv) { const root = fitGear(g.vm, owned); root.traverse(o => { o.layers.set(LAYER_VIEW); viewModel(o); }); g.vm.muzzleLocal = owned.suppressor ? g.vm.muzzleSup : g.vm.muzzle0; }
    this.zoomMax = owned.scope12 ? 12 : owned.scope8 ? 8 : 4;
    this.zoomTarget = Math.min(this.zoomTarget, this.zoomMax); this.zoom = this.zoomTarget;
    this.setRifle(owned.heavy ? 'heavy' : 'light');
  }
  startHunt(hunt, owned) {
    this.setOwned(owned); this.hunt = hunt;
    this.ammo = hunt.ammo; this.mag = Math.min(this.rifle.mag, this.ammo); this.fired = 0; this.hits = 0; this.misses = 0;
    this.yaw = 0; this.pitch = -0.06; this.scoped = false; this.binos = false; this.ads = 0; this.bino = 0; this.breath = 1; this.exhaust = 0; this.kick = 0;
    this.bolt = 0; this.boltT = -1; this.reloadT = 0; this.rl = null; this.boltOpen = false; this.round.visible = false;
    this.bullets.length = 0; this.thermalOn = !!hunt.thermal; this.illum = !!(hunt.preset === 'night' || hunt.preset === 'dusk');
    const ang = (Math.random() < 0.5 ? 0 : Math.PI) + rand(-0.6, 0.6); this.windDir = ang; this.windBase = hunt.wind[0]; this.windGust = hunt.wind[1];
  }
  look(dx, dy) {
    const z = this.ads > 0.5 ? this.zoom : this.binos ? BINO_ZOOM : 1, k = 0.0022 * this.sens / z * (this.ads > 0.5 || this.binos ? (this.scopeSens || 1) : 1);
    this.yaw = Math.max(-1.3, Math.min(1.3, this.yaw - dx * k)); this.pitch = Math.max(-0.6, Math.min(0.35, this.pitch - dy * k * (this.invertY ? -1 : 1)));
  }
  setScope(on) { if (this.rl && on) { this.interruptReload(); this.wantScope = true; return false; } this.scoped = on; if (on) this.binos = false; return true; }
  setBinos(on) { this.binos = on; if (on) this.scoped = false; }
  zoomBy(dir) { // smooth variable power: each wheel notch is about 15 %
    if (this.binos) return false; const t = Math.max(2.5, Math.min(this.zoomMax, this.zoomTarget * Math.pow(1.15, dir)));
    const changed = Math.abs(t - this.zoomTarget) > 1e-3; this.zoomTarget = t; return changed;
  }
  zeroStep(d) { const i = Math.max(0, Math.min(ZEROS.length - 1, this.zeroIdx + d)); const ch = i !== this.zeroIdx; this.zeroIdx = i; return ch; }
  setHold(on) { this.holding = on && this.exhaust <= 0 && this.breath > 0.05; }
  get canFire() { return this.mag > 0 && !this.busy && !this.binos; }
  // Reload: a magazine change (tops up to capacity), then a round chambered. Fire or scope cancels it only before the magazine comes out.
  reload() {
    if (this.rl || this.boltT >= 0) return false; this.boltOpen = false;
    const want = Math.min(this.rifle.mag, this.ammo) - this.mag; if (want <= 0) return false;
    this.rl = { t: 0, want, fired: {} };
    this.scoped = false; this.holding = false; this.sound('rifleUp'); return true;
  }
  get rlAnim() { if (!this.rl) return 0; const k = ANIM.reload[0] + this.rl.t * RELOAD_SPEED; return k > ANIM.skip[0] ? k + ANIM.skip[1] - ANIM.skip[0] : k; }
  interruptReload() { if (this.rl && this.rlAnim < RLE.magOut) { this.rl = null; this.reloadT = 0; } }
  sound(n) { this.onSound?.(n); }
  windAt(t) { // wind speed varies with slow gusts; direction wanders a little
    const s = Math.max(0, this.windBase + this.windGust * (Math.sin(t * 0.21) * 0.6 + Math.sin(t * 0.53 + 1.3) * 0.4));
    const a = this.windDir + Math.sin(t * 0.07) * 0.25; return this.wind.set(Math.cos(a) * s, 0, Math.sin(a) * s);
  }
  aimDir() { return V().set(0, 0, -1).applyQuaternion(this.cam.quaternion); }
  muzzle() { const ud = (this.rifles[this.rifleKind].vm || {}); return this.ads < 0.5 && ud.muzzleLocal ? ud.base.localToWorld(ud.muzzleLocal.clone()) : this.cam.localToWorld(V().set(0, -0.04, -1.05)); }
  // Fire: create the projectile and predict where it goes (for the bullet camera).
  fire(t) {
    if (!this.canFire) return null;
    this.mag--; this.ammo--; this.fired++;
    this.kick = 1; this.boltT = 0; this.bolt = BOLT.end; this.ejected = false;
    const dir = this.aimDir(), r = this.rifle, up = V().set(0, 1, 0).applyQuaternion(this.cam.quaternion);
    // Drop correction (Settings, on by default): the scope ranges what is under the reticle and zeroes for it, so the bullet lands on the reticle.
    const zr = this.dropAssist !== false ? Math.max(25, Math.min(600, this.measureRange() || this.zero)) : this.zero;
    const v = dir.clone().applyAxisAngle(V().crossVectors(dir, up).normalize(), zeroAngle(r, zr)).multiplyScalar(r.v0);
    const p = this.cam.position.clone();
    const far = p.clone().addScaledVector(dir, 900); const trees = this.world.treesNear(p, far, 1.5);
    const b = { p, v, t: 0, r, trees, path: [p.clone()], done: false, origin: p.clone(), wind: this.windAt(t).clone() };
    this.animals.snapshot(); b.pred = this.trace(b.p.clone(), b.v.clone(), b, true);
    this.bullets.push(b);
    return b;
  }
  // Integrate a bullet path until it hits something. predict: animals move by their velocity.
  trace(p, v, b, predict, maxT = 2.4, from = 0) {
    let t = from; const q = V();
    while (t < maxT) {
      q.copy(p); step(p, v, b.wind, b.r, H); t += H;
      const hit = this.collide(q, p, b, predict ? t : 0);
      if (hit) return { ...hit, t, dist: hit.point.distanceTo(b.origin) };
    }
    return { kind: 'none', t, point: p.clone(), dist: p.distanceTo(b.origin) };
  }
  collide(q, p, b, shift) {
    const a = this.animals.hitTest(q, p, shift);
    if (a) return { kind: 'animal', animal: a.animal, zone: a.zone, point: a.point };
    const gh = groundAt(p.x, p.z);
    if (p.y < WATER_Y && gh < WATER_Y && pondD(p.x, p.z) < 4) return { kind: 'water', point: p.clone().setY(WATER_Y) };
    if (p.y < gh) return { kind: 'ground', point: p.clone().setY(gh) };
    for (const tr of b.trees) if (Math.hypot(p.x - tr.x, p.z - tr.z) < tr.r * 0.55 && p.y - groundAt(tr.x, tr.z) < 9) return { kind: 'wood', point: p.clone() };
    return null;
  }
  updateBullets(dt, onImpact) {
    if (!this.bullets.length) return;
    this.animals.snapshot();
    for (const b of this.bullets) {
      if (b.done) continue;
      let left = dt; const q = V();
      while (left > 0 && !b.done) {
        q.copy(b.p); step(b.p, b.v, b.wind, b.r, H); b.t += H; left -= H;
        const hit = this.collide(q, b.p, b, 0);
        if (hit) { b.done = true; b.hit = { ...hit, dist: hit.point.distanceTo(b.origin), t: b.t }; b.path.push(hit.point.clone()); onImpact(b, b.hit); }
        else if (b.t > 2.4) { b.done = true; b.hit = { kind: 'none', point: b.p.clone(), dist: 900 }; onImpact(b, b.hit); }
      }
      if (!b.done && b.path.length < 200) b.path.push(b.p.clone());
    }
    this.bullets = this.bullets.filter(b => !b.done);
  }
  // Laser rangefinder: distance to the animal or ground under the crosshair.
  measureRange() {
    const o = this.cam.position, d = this.aimDir(); let best = 0;
    for (const a of this.animals.list) { if (!a.visible || a.state === 'gone') continue; const c = V().copy(a.pos); c.y += a.sp.height * 0.5; const t = c.clone().sub(o).dot(d); if (t < 0) continue; if (c.distanceTo(V().copy(o).addScaledVector(d, t)) < Math.max(0.6, a.sp.height * 0.55) && (!best || t < best)) best = t; }
    if (best) return best;
    const p = V(); let prev = 0;
    for (let t = 2; t < 900; t += t < 100 ? 1 : 2.5) { p.copy(o).addScaledVector(d, t); if (p.y < Math.max(groundAt(p.x, p.z), pondD(p.x, p.z) < 4 ? WATER_Y : -99)) { let lo = prev, hi = t; for (let i = 0; i < 8; i++) { const m = (lo + hi) / 2; p.copy(o).addScaledVector(d, m); if (p.y < groundAt(p.x, p.z)) hi = m; else lo = m; } return hi; } prev = t; }
    return 0;
  }
  updateBolt(dt) {
    if (this.boltT < 0) return;
    const t = (this.boltT += dt);
    if (t >= BOLT.up[0] && !this.sUp) { this.sUp = true; this.sound('boltUp'); }
    if (t >= BOLT.back[0] && !this.sBack) { this.sBack = true; this.sound('boltBack'); }
    if (t >= BOLT.back[1] - 0.04 && !this.ejected) { this.ejected = true; this.eject(); }
    if (t >= BOLT.fwd[0] && !this.sFwd) { this.sFwd = true; this.sound('boltFwd'); }
    if (t >= BOLT.down[0] && !this.sDown) { this.sDown = true; this.sound('boltDown'); }
    this.bolt = Math.max(0, BOLT.end - t);
    this.dip = Math.sin(Math.min(1, Math.max(0, (t - BOLT.up[0] + 0.1) / (BOLT.down[1] - BOLT.up[0] + 0.2))) * Math.PI); // the eye leaves the scope a little while the hand works the bolt
    if (t >= BOLT.end) { this.boltT = -1; this.bolt = 0; this.dip = 0; this.sUp = this.sBack = this.sFwd = this.sDown = false;
      if (this.mag === 0 && this.ammo > 0 && this.autoReload !== false) this.reload(); } // last round: the reload follows
  }
  eject() {
    const ud = (this.rifles[this.rifleKind].vm || {});
    const right = V().set(1, 0, 0).applyQuaternion(this.cam.quaternion), up = V().set(0, 1, 0).applyQuaternion(this.cam.quaternion);
    const at = this.ads > 0.5 || !ud.bolt ? this.cam.localToWorld(V().set(0.07, -0.09, -0.3)) : ud.bolt.getWorldPosition(V());
    this.fx.ejectBrass(at, right, up);
  }
  updateReload(dt) {
    const r = this.rl; if (!r) return; r.t += dt; const k = this.rlAnim;
    const ev = (n, s, f) => { if (k >= RLE[n] && !r.fired[n]) { r.fired[n] = true; if (s) this.sound(s); f?.(); } };
    ev('magOut', 'magOut'); ev('magIn', 'magIn', () => { this.mag = Math.min(this.rifle.mag, this.ammo); });
    ev('boltUp', 'boltUp'); ev('boltBack', 'boltBack'); ev('boltFwd', 'boltFwd'); ev('boltDown', 'boltDown');
    if (k >= RLE.end) { this.rl = null; this.reloadT = 0; this.onReloaded?.(); if (this.wantScope) { this.wantScope = false; this.setScope(true); } return; }
    this.reloadT = Math.max(0.01, RL_TOTAL - r.t);
  }
  get rlProgress() { return this.rl ? Math.min(1, this.rl.t / RL_TOTAL) : 0; }
  update(dt, t, rdt) {
    // breath: hold for ~4 s, then it gets worse for 3 s
    if (this.holding) { this.breath -= dt / 4; if (this.breath <= 0) { this.holding = false; this.exhaust = 3; } }
    else { this.breath = Math.min(1, this.breath + dt / 5); if (this.exhaust > 0) this.exhaust -= dt; }
    this.holdF = damp(this.holdF, this.holding ? 0.15 : this.exhaust > 0 ? 2.0 : 1, 5, dt);
    this.updateBolt(dt); this.updateReload(dt);
    // sway: slow figure-eight plus a heartbeat pulse
    const amp = 0.0019 * this.rifle.sway * (this.owned.stock ? 0.6 : 1) * this.holdF * (this.scoped ? 1 : 0.5);
    const sx = (Math.sin(t * 0.83) + Math.sin(t * 1.91 + 0.7) * 0.35) * amp, sy = (Math.sin(t * 1.66 + 1.1) * 0.6 + Math.sin(t * 0.47) * 0.4) * amp;
    const beat = Math.pow(Math.max(0, Math.sin(t * 7.3)), 12) * 0.00025 * (this.exhaust > 0 ? 2.5 : 1);
    this.kick = damp(this.kick, 0, 6.5, dt);
    const kickP = this.kick * (this.scoped ? 0.045 : 0.06), dipP = this.dip * (this.ads > 0.5 ? 0.012 : 0.004);
    this.cam.position.copy(HIDE); this.cam.position.y += Math.sin(t * 0.9) * 0.004;
    this.cam.rotation.set(this.pitch + sy + beat + kickP - dipP, Math.PI + this.yaw + sx, this.kick * 0.01 * Math.sin(t * 40) + this.dip * 0.012 * (this.ads > 0.5 ? 1 : 0));
    // view model, iris-in scope and zoom
    const ud = (this.rifles[this.rifleKind].vm || {});
    const wantAds = this.scoped && !this.rl ? 1 : 0; this.ads = damp(this.ads, wantAds, 11, rdt); if (Math.abs(this.ads - wantAds) < 0.004) this.ads = wantAds;
    this.bino = damp(this.bino, this.binos ? 1 : 0, 14, rdt);
    this.zoom = damp(this.zoom, this.zoomTarget, 12, rdt);
    const a = ease(this.ads), v = this.view;
    // the hands and rifle: the clip time for what is happening (a reload, the shot and bolt, or the rest pose)
    const clipT = this.rl ? this.rlAnim : this.boltT >= 0 ? Math.min(ANIM.shot[1], this.boltT * SHOT_SPEED) : ANIM.rest;
    if (ud.mixer && ud.lastT !== clipT) { ud.mixer.setTime(clipT); ud.lastT = clipT; }
    // into the reload view as the reload starts, back out as the rifle returns to rest at its end
    const rlK = this.rl ? this.rlAnim : 0, rv = this.rl ? Math.min(1, (rlK - ANIM.reload[0]) / 0.25, (RLE.end - rlK) / 0.35) : 0;
    this.rlv = this.rlForce ?? ease(Math.max(0, rv));
    const mg = this.rl ? ease(Math.max(0, Math.min(1, (rlK - 2.0) / 0.3, (3.4 - rlK) / 0.3))) : 0;
    this.placeRig(this.rifles[this.rifleKind], a, this.rlv, mg);
    // breathing, the binoculars taking the hands, and a little extra kick through the scope (the clip carries the hip recoil)
    v.rotation.set(this.kick * 0.04 * a, 0, 0);
    v.position.set(Math.sin(t * 0.83) * 0.002 * (1 - a), Math.sin(t * 1.4) * 0.0015 * (1 - a) - this.bino * 0.3, this.kick * 0.03 * a);
    v.visible = this.ads < 0.53 && this.bino < 0.9; // hidden as the scope ring closes in (main.js uScope from ads 0.5, ring dark by 0.55); later its own scope glass filled the iris
    // field of view: blends with the raise; the scope lens carries the magnification
    const zoomNow = Math.exp(Math.log(this.zoom) * ease((this.ads - 0.35) / 0.65)) * (this.holding && this.ads > 0.9 ? 1.03 : 1);
    const z = this.bino > 0.6 ? BINO_ZOOM : zoomNow;
    const fov = 2 * THREE.MathUtils.radToDeg(Math.atan(Math.tan(THREE.MathUtils.degToRad((this.hipFov || HIP_FOV) / 2)) / z));
    if (Math.abs(this.cam.fov - fov) > 0.001) { this.cam.fov = fov; this.cam.updateProjectionMatrix(); }
    // rangefinder, a few times a second
    if (this.owned.rangefinder && this.ads > 0.9) { this.rangeT = (this.rangeT || 0) - rdt; if (this.rangeT <= 0) { this.rangeT = 0.15; this.range = this.measureRange(); } }
  }
  get fovZoom() { return this.cam.fov; }
}
