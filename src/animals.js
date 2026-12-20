// Animals: shared templates per species, behaviour states, hit volumes that follow the live skeleton.
import * as THREE from 'three';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { SPECIES, ZONES } from './data.js';
import { heightAt, groundAt, WATER_Y, pondD, pondPoint, pondAngle, POND, MAP } from './world.js';
import { damp, rand } from './engine.js';

const BONE = {
  head: /^(DEF-)?(Rig)?head(_\d+)?$/i,
  neck: /^(DEF-)?(Rig)?neck_?0?1(_\d+)?$/i,
  pelvis: /^(DEF-)?(Rig)?(pelvis|hips)(_\d+)?$/i,
};
const SHAPE = { // hit volume sizes as a fraction of the animal's height
  default: { body: 0.21, vital: 0.16, head: 0.12 }, croc: { body: 0.3, vital: 0.3, head: 0.28 }, boar: { body: 0.3, vital: 0.2, head: 0.17 },
  buffalo: { body: 0.26, vital: 0.17, head: 0.12 }, elephant: { body: 0.28, vital: 0.14, head: 0.13 }, tiger: { body: 0.24, vital: 0.17, head: 0.15 },
};
const V = () => new THREE.Vector3();
const RC = new THREE.Raycaster();
const _a = V(), _b = V(), _c = V(), _d = V();

// Shortest distance between segments p1-q1 and p2-q2 (for bullet vs capsule).
function segSeg(p1, q1, p2, q2) {
  const d1 = _a.subVectors(q1, p1), d2 = _b.subVectors(q2, p2), r = _c.subVectors(p1, p2);
  const a = d1.dot(d1), e = d2.dot(d2), f = d2.dot(r); let s, t;
  if (a < 1e-9 && e < 1e-9) return { d: r.length(), s: 0 };
  if (a < 1e-9) { s = 0; t = Math.min(1, Math.max(0, f / e)); }
  else { const c = d1.dot(r); if (e < 1e-9) { t = 0; s = Math.min(1, Math.max(0, -c / a)); } else {
    const b = d1.dot(d2), den = a * e - b * b; s = den > 1e-9 ? Math.min(1, Math.max(0, (b * f - c * e) / den)) : 0;
    t = (b * s + f) / e; if (t < 0) { t = 0; s = Math.min(1, Math.max(0, -c / a)); } else if (t > 1) { t = 1; s = Math.min(1, Math.max(0, (b - c) / a)); } } }
  const c1 = _d.copy(p1).addScaledVector(d1, s), c2 = V().copy(p2).addScaledVector(d2, t);
  return { d: c1.distanceTo(c2), s };
}

function furLook(src, isFur, coat) {
  const m = new THREE.MeshPhysicalMaterial({
    map: src.map, normalMap: src.normalMap, roughnessMap: src.roughnessMap, roughness: isFur ? 0.62 : 0.72, metalness: 0, side: THREE.DoubleSide,
    alphaMap: src.alphaMap, color: src.color, sheen: isFur ? 0.85 : 0.55, sheenRoughness: 0.45, sheenColor: new THREE.Color(1, 0.92, 0.8),
    sheenColorMap: coat ? null : src.map, specularIntensity: 0.35, name: src.name,
  });
  if (coat === 'black') { m.sheenColor.setRGB(0.46, 0.48, 0.56); m.sheen = 1; m.roughness = 0.5; } // a glossy black coat: its sheen shows the shape against the scree
  if (coat === 'white') { m.sheenColor.setRGB(0.95, 0.95, 1.0); }
  if (m.normalMap) m.normalScale = new THREE.Vector2(1.3, 1.3);
  if (isFur) { m.transparent = false; m.alphaTest = 0.12; m.alphaToCoverage = false; /* solid: alpha 1, so TAA does not take fur edges as reactive (see steadyAlpha) */ m.depthWrite = true; m.envMapIntensity = 0.75; }
  return m;
}
function recolor(mat, coat) { // melanistic panther and white tiger from the Bengal coat
  if (!coat) return;
  mat.onBeforeCompile = sh => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
      { float l = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
        ${coat === 'black'
          ? 'diffuseColor.rgb = vec3(0.012, 0.011, 0.012) + diffuseColor.rgb * vec3(0.05, 0.045, 0.045);'
          : 'float st = smoothstep(0.012, 0.07, l); diffuseColor.rgb = mix(vec3(0.03, 0.026, 0.024), vec3(0.80, 0.78, 0.72) * (0.82 + 0.3 * l), st);'} }`);
  };
  mat.customProgramCacheKey = () => 'coat-' + coat;
}

// Animals stand out the way they do in a real forest (reviewer R1), with no outline: a faint rim of light on the fur edge,
// less haze than on the plants behind them (near body against far haze), and a soft contact shadow under them.
export const RIM = { value: new THREE.Color(0, 0, 0) }, WETC = { value: 0 };
// R2 (L3.5, L4.4-5, L5.5 "animal not visible"): still natural cues, no glow or outline. A stronger rim of light on the coat edge (moonlit
// at night), a little less haze on the body than on the plants behind, a glossier black coat, and a rain-wet buffalo hide that gives back the sky.
export function setAnimalLight(sun, preset) { const k = { dawn: 0.3, noon: 0.2, dusk: 0.36, monsoon: 0.3, night: 0.16, legend: 0.28 }[preset] ?? 0.22; RIM.value.copy(sun).multiplyScalar(k); WETC.value = preset === 'monsoon' ? 1 : 0; }
function standOut(m) {
  const prev = m.onBeforeCompile, k0 = m.customProgramCacheKey === THREE.Material.prototype.customProgramCacheKey ? '' : m.customProgramCacheKey();
  m.onBeforeCompile = (sh, r) => {
    prev.call(m, sh, r); sh.uniforms.uRim = RIM; sh.uniforms.uWetC = WETC;
    sh.fragmentShader = 'uniform vec3 uRim; uniform float uWetC;\n' + sh.fragmentShader
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, roughnessFactor * 0.42, uWetC);')
      .replace('#include <opaque_fragment>', `{ float fr = 1.0 - clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0); outgoingLight += uRim * (fr * fr * fr) * (0.55 + 0.45 * diffuseColor.rgb); }
#include <opaque_fragment>`)
      .replace('#include <fog_fragment>', '#define FOG_K 0.5\n#include <fog_fragment>');
  };
  m.customProgramCacheKey = () => 'stand-' + k0;
}
let _blob = null;
function blobMat() { // a soft dark ellipse; keeps the frame's alpha (TAA would take a lowered alpha as a moving edge)
  if (_blob) return _blob; const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.55, 'rgba(255,255,255,0.55)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  const m = new THREE.MeshBasicMaterial({ color: 0x000000, alphaMap: new THREE.CanvasTexture(c), transparent: true, opacity: 0.42, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  m.blending = THREE.CustomBlending; m.blendSrc = THREE.SrcAlphaFactor; m.blendDst = THREE.OneMinusSrcAlphaFactor; m.blendSrcAlpha = THREE.ZeroFactor; m.blendDstAlpha = THREE.OneFactor;
  return (_blob = { m, g: new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2) });
}

class Template {
  constructor(id, gltf) {
    const sp = this.sp = SPECIES[id]; this.id = id;
    const src = SkeletonUtils.clone(gltf.scene); this.scene = src; this.mats = [];
    const seen = new Map();
    src.traverse(o => {
      if (!o.isMesh) return; o.frustumCulled = false;
      const conv = m => {
        if (seen.has(m)) return seen.get(m);
        let n;
        if (sp.model === 'tiger' && /Fur|Body/.test(m.name)) n = furLook(m, /Fur/.test(m.name), sp.coat);
        else { n = m.clone(); if (sp.model === 'tiger' && /Whisker/.test(m.name)) { n.color.set(sp.coat === 'black' ? 0x8a8a88 : 0xf2efe6); n.roughness = 0.4; } }
        if (n.map) n.map.anisotropy = 8;
        if (/Eye/i.test(n.name)) n.envMapIntensity = 1.6;
        recolor(n, (sp.model === 'tiger' && /Fur|Body/.test(m.name)) ? sp.coat : null);
        n.emissive = new THREE.Color(0, 0, 0); standOut(n);
        seen.set(m, n); this.mats.push(n); return n;
      };
      o.material = Array.isArray(o.material) ? o.material.map(conv) : conv(o.material);
      o.castShadow = !/Fur/.test(o.material.name || ''); o.receiveShadow = true;
    });
    // clips: pick by role, lock any root drift so animals move only by our code
    const rootBones = []; src.traverse(o => { if (o.isBone && /root|^Hips|pelvis/i.test(o.name)) rootBones.push(o.name); });
    this.clips = {};
    for (const [role, re] of Object.entries(sp.clips)) {
      const c = gltf.animations.find(a => re.test(a.name)); if (!c) continue;
      const cc = c.clone();
      for (const t of cc.tracks) {
        if (!t.name.endsWith('.position') || !rootBones.includes(t.name.split('.')[0])) continue;
        const v = t.values, n = v.length / 3; if (n < 2) continue;
        const dx = v[(n - 1) * 3] - v[0], dz = v[(n - 1) * 3 + 2] - v[2];
        if (Math.hypot(dx, dz) > 0.05) for (let i = 0; i < n; i++) { v[i * 3] = v[0]; v[i * 3 + 2] = v[2]; } // keep the bob, drop the travel
      }
      this.clips[role] = cc;
    }
    // Only bones animate. The spotted deer's Walk clip also keys the model node's rotation (to none, undoing its upright fix) and
    // the rig root's position, which the idle clips leave alone: any weight of Walk tipped the deer under the ground.
    const idleT = new Set((this.clips.idle?.tracks || []).map(t => t.name));
    for (const c of Object.values(this.clips)) c.tracks = c.tracks.filter(t => { const nm = t.name.split('.')[0], node = src.getObjectByName(nm);
      if (!node || !node.isBone) return false; return !(t.name.endsWith('.position') && rootBones.includes(nm) && !idleT.has(t.name) && c !== this.clips.idle); });
    // measure in the idle pose: scale to the species height, face +z, stand on y=0
    const tmp = SkeletonUtils.clone(src), mixer = new THREE.AnimationMixer(tmp);
    if (this.clips.idle) { mixer.clipAction(this.clips.idle).play(); mixer.update(0.01); }
    tmp.updateMatrixWorld(true);
    let box = new THREE.Box3().setFromObject(tmp, true);
    this.scale = sp.height / box.getSize(V()).y; tmp.scale.setScalar(this.scale); tmp.updateMatrixWorld(true);
    const bone = re => { let f = null; tmp.traverse(o => { if (!f && o.isBone && re.test(o.name)) f = o; }); return f; };
    const hd = bone(BONE.head), pv = bone(BONE.pelvis);
    this.boneNames = { head: hd?.name, neck: bone(BONE.neck)?.name, pelvis: pv?.name };
    if (hd && pv) { const h = hd.getWorldPosition(V()), p = pv.getWorldPosition(V()); this.rotY = -Math.atan2(h.x - p.x, h.z - p.z); } else this.rotY = 0;
    tmp.rotation.y = this.rotY; tmp.updateMatrixWorld(true);
    box = new THREE.Box3().setFromObject(tmp, true); const ctr = box.getCenter(V());
    this.offset = new THREE.Vector3(-ctr.x, -box.min.y, -ctr.z);
    const size = box.getSize(V()); this.length = size.z; this.halfWidth = size.x / 2;
    this.shape = SHAPE[id] || SHAPE[sp.model] || SHAPE.default;
  }
}

let UID = 0;
class Animal {
  constructor(tpl, opts) {
    this.tpl = tpl; this.sp = tpl.sp; this.id = tpl.id; this.uid = ++UID; Object.assign(this, opts);
    this.model = SkeletonUtils.clone(tpl.scene);
    this.model.scale.setScalar(tpl.scale); this.model.rotation.y = tpl.rotY; this.model.position.copy(tpl.offset).multiplyScalar(1);
    this.reactNode = new THREE.Group(); this.reactNode.add(this.model); this.inner = new THREE.Group(); this.inner.add(this.reactNode); // reactNode: the hit-reaction pose layer
    this.tilt = new THREE.Group(); this.tilt.add(this.inner);
    this.root = new THREE.Group(); this.root.add(this.tilt);
    this.bones = {}; for (const [k, n] of Object.entries(tpl.boneNames)) if (n) this.bones[k] = this.model.getObjectByName(n);
    this.mixer = new THREE.AnimationMixer(this.model); this.actions = {}; this.w = {};
    for (const [role, clip] of Object.entries(tpl.clips)) {
      const a = this.mixer.clipAction(clip); if (role === 'death' || role === 'hit' || role === 'roar') { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; }
      else { a.play(); a.time = Math.random() * clip.duration; }
      a.setEffectiveWeight(0); this.actions[role] = a; this.w[role] = 0;
    }
    this.speed = 0; this.heading = rand(0, Math.PI * 2); this.vel = V(); this.state = 'graze'; this.timer = rand(2, 8);
    this.target = null; this.alive = true; this.visible = true; this.fall = 0; this.side = Math.random() < 0.5 ? 1 : -1;
  }
  get pos() { return this.root.position; }
}

// Blood: an irregular splat drawn once into a canvas, used for wounds, drops and pools.
function splatTexture(seed, drops) {
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d'); let r = seed;
  const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647;
  x.fillStyle = '#fff'; x.beginPath(); for (let i = 0; i <= 40; i++) { const a = i / 40 * Math.PI * 2, rr = 34 + rnd() * 12 + Math.sin(a * 5 + seed) * 5; x.lineTo(64 + Math.cos(a) * rr, 64 + Math.sin(a) * rr); } x.fill();
  for (let i = 0; i < drops; i++) { const a = rnd() * 6.283, d = 40 + rnd() * 20, rr = 2 + rnd() * 5; x.beginPath(); x.arc(64 + Math.cos(a) * d, 64 + Math.sin(a) * d, rr, 0, 7); x.fill(); }
  const t = new THREE.CanvasTexture(c); return t;
}
// A blood drop thrown by the shot: a small irregular main drop and satellite droplets flung along +x (the travel direction).
function dropTexture(seed) {
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d'); let r = seed;
  const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647;
  x.fillStyle = '#fff'; const cx = 50, R = 13 + rnd() * 8;
  x.beginPath(); for (let i = 0; i <= 28; i++) { const a = i / 28 * Math.PI * 2, rr = R * (0.8 + rnd() * 0.35) * (1 + 0.35 * Math.max(0, Math.cos(a))); x.lineTo(cx + Math.cos(a) * rr, 64 + Math.sin(a) * rr * 0.85); } x.fill();
  const n = 10 + Math.floor(rnd() * 10);
  for (let i = 0; i < n; i++) { const a = (rnd() - 0.5) * 1.6, d = R + 4 + rnd() * 50, rr = Math.max(1.2, 5.5 - d / 14) * (0.5 + rnd() * 0.7); x.beginPath(); x.ellipse(cx + Math.cos(a) * d, 64 + Math.sin(a) * d * 0.7, rr * 1.4, rr, a, 0, 7); x.fill(); }
  return new THREE.CanvasTexture(c);
}
let BLOOD = null;
function bloodMats() {
  if (BLOOD) return BLOOD;
  const mk = (tex, color, rough, op, env = 0.12) => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0, envMapIntensity: env, alphaMap: tex, transparent: true, opacity: op, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  const t1 = splatTexture(7, 8), t2 = splatTexture(31, 3);
  // fresh blood is a strong, deep red; the old near-black reds (0x3c0505) went grey-purple under the tone mapping and the sky's reflection
  BLOOD = { wound: mk(t1, 0x7a0806, 0.28, 0.95), hole: mk(t2, 0x1e0202, 0.5, 1), drop: null, pool: mk(t2, 0x7c0907, 0.6, 0.98, 0.03), /* on the ground: soaked into soil and grass, matte (glossy, at the low angle from the hide, they mirrored the sky and read pink) */ matted: mk(t1, 0x3a0604, 0.6, 0.75), /* matted, soaked coat around a wound */ disc: new THREE.CircleGeometry(1, 20), flat: new THREE.CircleGeometry(1, 24).rotateX(-Math.PI / 2) };
  // ground drops: four spatter shapes in slightly different, darker reds (one flat bright red stamp repeated read as stickers)
  BLOOD.drops = [[11, 0x5e0705], [23, 0x6a0806], [47, 0x520604], [89, 0x640907]].map(([sd, col]) => mk(dropTexture(sd), col, 0.85, 0.92, 0));
  BLOOD.drop = BLOOD.drops[0];
  return BLOOD;
}
const anyDrop = () => { const d = bloodMats().drops; return d[Math.floor(Math.random() * d.length)]; };
const _ray = new THREE.Raycaster();
const _m1 = new THREE.Matrix4(), _m2 = new THREE.Matrix4(), _m3 = new THREE.Matrix4();
// raw access to an attribute's numbers (interleaved or not, quantized or not): value(i, c) = a[off + i * stride + c] * k
const NORM = { Int8Array: 1 / 127, Uint8Array: 1 / 255, Int16Array: 1 / 32767, Uint16Array: 1 / 65535 };
const raw = at => { const il = at.isInterleavedBufferAttribute, a = il ? at.data.array : at.array; return { a, stride: il ? at.data.stride : at.itemSize, off: il ? at.offset : 0, k: at.normalized ? (NORM[a.constructor.name] || 1) : 1 }; };
// ----- the fall of a shot animal (every species but the croc; the deer's own death clip reared up and toppled backwards: R1, owner) -----
// Built on its own skeleton (GLTFLoader drops the dots from bone names: DEF-thigh.L is DEF-thighL): the knees and hocks buckle as the body drops, it rolls onto its side, then the legs go slack and
// sag under their own weight, the head and tail drop to the ground, and a hind leg kicks once or twice before it is still.
const LEG = {
  fu: /^(DEF-upper_arm\.?[LR]|LegF[LR]1_\d+|(Left|Right)Arm_\d+|Rig[LR]FLeg1_\d+)$/, fl: /^(DEF-forearm\.?[LR]|LegF[LR]2_\d+|(Left|Right)ForeArm_\d+|Rig[LR]FLeg2_\d+)$/, ff: /^(DEF-hand\.?[LR]|LegF[LR]3_\d+|(Left|Right)Hand_\d+|Rig[LR]FLeg3_\d+)$/,
  hu: /^(DEF-thigh\.?[LR]|LegB[LR]1_\d+|(Left|Right)UpLeg_\d+|Rig[LR]BLeg1_\d+)$/, hl: /^(DEF-shin\.?[LR]|LegB[LR]2_\d+|(Left|Right)Leg_\d+|Rig[LR]BLeg2_\d+)$/, hf: /^(DEF-foot\.?[LR]|LegB[LR]3_\d+|(Left|Right)Foot_\d+|Rig[LR]BLeg3_\d+)$/,
  neck: /^(DEF-neck\.?0[1-3]|Neck[123]_\d+|RigNeck[123]_\d+)$/, tail: /^(DEF-tail\.?0[1-5]|Tail[1-4]_\d+|RigTail[12]_\d+)$/,
};
// joint flexion (radians about the body's side axis; +: the lower bone swings back) while buckling, and slack once on its side
const BUCKLE = { fu: 0.15, fl: -0.35, ff: 0.9, hu: -0.35, hl: 0.8, hf: -0.5 }, SLACK = { fu: 0, fl: -0.1, ff: 0.3, hu: -0.2, hl: 0.35, hf: -0.15 };
const dropK = (a, t) => { const u = Math.min(1, t * (a.headDrop ? 1.5 : 1) / 0.3); return u * u; }; // legs give way: the body falls, accelerating
const _q = new THREE.Quaternion(), _pq = new THREE.Quaternion(), _ax = V(), _bp = V(), _cp = V(), DOWN = new THREE.Vector3(0, -1, 0);
function rotWorld(bone, axis, ang) { // turn a bone about a world axis, keeping its children attached
  if (!ang || !bone.parent) return; bone.parent.getWorldQuaternion(_pq); _ax.copy(axis).applyQuaternion(_pq.invert()).normalize();
  bone.quaternion.premultiply(_q.setFromAxisAngle(_ax, ang)); bone.updateMatrixWorld(true);
}
function sag(bone, ang) { // let a bone hang towards the ground
  const c = bone.children.find(o => o.isBone); if (!c) return; bone.getWorldPosition(_bp); c.getWorldPosition(_cp);
  const d = _cp.sub(_bp).normalize(), n = V().crossVectors(d, DOWN); const s = n.length(); if (s < 0.05) return; rotWorld(bone, n.divideScalar(s), ang * Math.min(1, s * 1.5));
}
function rig(a) {
  if (a._rig !== undefined) return a._rig; const by = {}; a.model.traverse(o => { if (!o.isBone) return; for (const k in LEG) if (LEG[k].test(o.name)) (by[k] ||= []).push(o); });
  const legs = [];
  for (const [u, l, f] of [['fu', 'fl', 'ff'], ['hu', 'hl', 'hf']]) for (const ub of by[u] || []) {
    const lb = (by[l] || []).find(b => { let p = b.parent; while (p) { if (p === ub) return true; p = p.parent; } return false; });
    const fb = lb && (by[f] || []).find(b => { let p = b.parent; while (p) { if (p === lb) return true; p = p.parent; } return false; });
    legs.push({ bones: [[ub, u], lb && [lb, l], fb && [fb, f]].filter(Boolean), hind: u === 'hu', kick: rand(0.7, 1.3) });
  }
  let one = false; for (const L of legs) { if (L.hind && !one) one = true; else L.kick = 0; } // one hind leg kicks
  return a._rig = legs.length >= 4 ? { legs, neck: by.neck || [], tail: (by.tail || []).slice(0, 4) } : null;
}


export class Animals {
  constructor(scene, models, onEvent = () => {}) {
    this.scene = scene; this.models = models; this.onEvent = onEvent; this.templates = {}; this.list = []; this.group = new THREE.Group(); scene.add(this.group);
    this.heat = 0;
  }
  template(id) { return (this.templates[id] ||= new Template(id, this.models[SPECIES[id].model])); }
  prepareAll() { for (const id of Object.keys(SPECIES)) this.template(id); }
  clear() { for (const a of this.list) { this.group.remove(a.root); a.mixer.stopAllAction(); a.mixer.uncacheRoot(a.model); a.root.traverse(o => o.isSkinnedMesh && o.skeleton.dispose()); } /* each clone's skeleton holds a bone texture on the GPU */ this.list = []; for (const p of this.pools || []) this.group.remove(p.m); this.pools = []; }

  zonePoint(zone, croc) {
    const z = ZONES[zone];
    for (let i = 0; i < 60; i++) {
      if (croc) return pondPoint(pondAngle(z.x, z.z) + rand(-0.45, 0.45), rand(-4, 0.8)); // basking at the water's edge nearest its zone
      const r = Math.sqrt(Math.random()) * z.r * 0.9, a = rand(0, 6.283), x = z.x + Math.cos(a) * r, zz = z.z + Math.sin(a) * r;
      if (heightAt(x, zz) > WATER_Y + 0.25) return new THREE.Vector3(x, 0, zz);
    }
    return new THREE.Vector3(z.x, 0, z.z);
  }
  // Rare animals still waiting come out after sec seconds (the title backdrop shows the tiger soon).
  hurryRare(sec) {
    for (const a of this.list) if (a.state === 'waiting') a.timer = Math.min(a.timer, sec);
    const t = this.list.find(a => a.id === 'tiger' && a.state === 'waiting');
    if (t && ZONES.tallGrass && ZONES.riverEast && ZONES.nearClearing) { // at the waterhole: across the foreground, where the title camera sees it
      t.opt = { ...t.opt, trail: ['tallGrass', 'nearClearing'] }; const z = ZONES.tallGrass; t.pos.set(z.x + 40, 0, z.z + 25); }
  }
  spawnHunt(hunt) {
    this.clear(); let g = 0;
    for (const [id, zone, count, opt = {}] of hunt.spawns) {
      const tpl = this.template(id); g++;
      const leaderStart = opt.path === 'cross' ? (() => { const side = Math.random() < 0.5 ? -1 : 1, z = (opt.z ?? ZONES[zone].z) + rand(-6, 6); return { side, z }; })() : null;
      for (let i = 0; i < count; i++) {
        const a = new Animal(tpl, { group: g, zone, opt, index: i });
        if (opt.path === 'cross') {
          const { side, z } = leaderStart; a.state = 'cross'; a.crossSide = side; a.crossZ = z; a.pos.set(-side * (330 + i * 10), 0, z + rand(-2, 2)); a.heading = side > 0 ? Math.PI / 2 : -Math.PI / 2;
          a.timer = (opt.delay || 0) + rand(20, 60); a.visible = false; // the family arrives a while into the hunt
        } else if (opt.trail) {
          a.state = 'waiting'; a.timer = opt.delay || 0; a.visible = false; a.trailIdx = 0;
          const first = ZONES[opt.trail[0]]; const out = new THREE.Vector3(first.x, 0, first.z).sub(new THREE.Vector3(0, 0, 0)).setY(0).normalize();
          a.pos.set(first.x + out.x * 45, 0, first.z + out.z * 45);
        } else {
          a.pos.copy(this.zonePoint(zone, id === 'croc')); a.state = Math.random() < 0.6 ? 'graze' : 'idle'; a.timer = rand(2, 10);
        }
        a.root.visible = a.visible; this.group.add(a.root); this.list.push(a);
        this.place(a, 0);
      }
    }
  }
  place(a, dt) {
    const p = a.pos, s = a.sp; const g = groundAt(p.x, p.z); let y = g;
    if (a.id === 'croc') y = Math.max(y, WATER_Y - 0.3 - (a.sink || 0) * 0.25);
    else y = Math.max(y, WATER_Y - s.height * 0.42); // deep water: the animal swims with its back out, never under the ground
    a.inWater = g < WATER_Y - 0.05 ? Math.min(1, (WATER_Y - g) / 0.6) : 0;
    p.y = a.state === 'dead' ? y + (a.lift || 0) : Math.max(y, damp(p.y || y, y, 20, dt || 1)); /* lift: groundFit keeps a fallen body on the ground */ // smoothed going down, never below the ground going up a slope
    a.root.rotation.y = a.heading;
    if (!a.blob) { const B = blobMat(); a.blob = new THREE.Mesh(B.g, B.m); a.blob.renderOrder = 1; a.blob.frustumCulled = false; a.root.add(a.blob); } // contact shadow, flat on the ground under the body
    a.blob.position.set(0, g - p.y + 0.04, 0); a.blob.scale.set(Math.max(0.5, a.tpl.halfWidth * 2.6), 1, Math.max(0.8, a.tpl.length * 1.1)); a.blob.visible = a.inWater < 0.3;
    const d = Math.max(0.4, a.tpl.length * 0.4), fx = Math.sin(a.heading) * d, fz = Math.cos(a.heading) * d;
    const pitch = -Math.atan2(groundAt(p.x + fx, p.z + fz) - groundAt(p.x - fx, p.z - fz), 2 * d);
    a.blob.rotation.x = pitch; /* the contact shadow lies along the slope */
    const low = a.sp.small; // a croc lies on the ground: it follows the slope fully, along and across, so no foot sinks into the bank
    a.tilt.rotation.x = damp(a.tilt.rotation.x, y > g + 0.02 ? 0 : pitch * (low ? 1 : 0.8), 6, dt || 1);
    if (low && a.state !== 'dead') { const w = Math.max(0.3, a.tpl.halfWidth), rx = Math.cos(a.heading) * w, rz = -Math.sin(a.heading) * w;
      a.tilt.rotation.z = damp(a.tilt.rotation.z, y > g + 0.02 ? 0 : Math.atan2(groundAt(p.x + rx, p.z + rz) - groundAt(p.x - rx, p.z - rz), 2 * w), 6, dt || 1); }
  }
  scare(point, radius, exceptRare = false) {
    for (const a of this.list) {
      if (!a.alive || !a.visible || a.state === 'flee' || a.state === 'waiting') continue;
      if (a.pos.distanceTo(point) > radius) continue;
      if (a.sp.protected && a.state === 'cross') { a.crossFast = 1; continue; }
      this.flee(a, point);
    }
  }
  flee(a, from) {
    const away = V().subVectors(a.pos, from).setY(0); if (away.lengthSq() < 1) away.set(rand(-1, 1), 0, 1); away.normalize();
    away.applyAxisAngle(new THREE.Vector3(0, 1, 0), rand(-0.5, 0.5));
    const t = a.pos.clone().addScaledVector(away, rand(70, 110)); const F = MAP.floor; t.x = Math.max(-F.hx - 15, Math.min(F.hx + 15, t.x)); t.z = Math.max(55, Math.min(F.z1 + 40, t.z)); // flee across the valley floor, not up its walls
    if (a.id === 'croc') { t.copy(pondPoint(pondAngle(a.pos.x, a.pos.z) + rand(-0.5, 0.5), -rand(8, 15))); a.dive = 1; } // crocs slide into the water and swim off, back awash
    else this.dry(t);
    a.state = 'flee'; this.setTarget(a, t); a.timer = 14; a.onEventDone = false;
    if (a.sp.rare) this.onEvent('rareflee', a);
  }
  // ----- per frame -----
  update(dt, t, hideTarget) {
    this.frameNo = (this.frameNo || 0) + 1; // the posed copies used for bullet hits are rebuilt once per frame
    for (const a of this.list) this.think(a, dt, t);
    for (const a of this.list) if (a.visible && (a.wounded || a.dying) && a.state !== 'dead' && a.state !== 'gone') { // a blood trail to follow
      a.dropT = (a.dropT || 0) - dt; if (a.dropT <= 0 && a.speed > 0.5) { a.dropT = rand(0.25, 0.6); this.splat(a.pos.x + rand(-0.3, 0.3), a.pos.z + rand(-0.3, 0.3), rand(0.1, 0.22) * a.sp.height, anyDrop()); } }
    for (const p of this.pools || []) if (p.grow && p.t < 8) { p.t += dt; p.m.scale.setScalar(p.size * (0.15 + 0.85 * (1 - Math.pow(1 - Math.min(1, p.t / 8), 2.2)))); }
    for (const a of this.list) if (a.visible) {
      if (a.state !== 'dead' || a.actions.death) { this.blend(a, dt); a.mixer.update(dt); } // a body without a death clip keeps the pose it was hit in: it used to blend into its idle clip, and the stag's ("Take 001") pitches the body nose-down, so a dead stag stood on its head
      if (a.state === 'dead' && !a.actions.death) { if (a.id === 'croc') this.crocPose(a); else this.collapse(a); }
      if (a.state === 'dead' && !a.fitDone) this.groundFit(a, dt);
    }
  }
  think(a, dt, t) {
    if (a.camLock && a.alive && a.state !== 'dead') { a.pos.addScaledVector(a.vel, dt); if (a.visible) { this.place(a, dt); this.reactPose(a, dt); } return; } // bullet camera: holds its line
    const s = a.sp; let want = 0;
    a.timer -= dt; if (a.stun > 0) a.stun -= dt;
    switch (a.state) {
      case 'waiting': if (a.timer <= 0) { a.state = 'trail'; a.visible = a.root.visible = true; this.setTarget(a, this.zonePoint(a.opt.trail[0])); this.onEvent('rare', a); } break;
      case 'graze': case 'idle':
        if (a.timer <= 0) {
          const r = Math.random();
          if (r < 0.45) { a.state = 'walk'; if (a.id === 'croc') { a.target = this.zonePoint(a.zone, true); a.via = null; } else this.setTarget(a, this.zonePoint(a.zone)); a.timer = 30; }
          else { a.state = r < 0.75 ? 'graze' : 'idle'; a.timer = rand(4, 12); }
        }
        break;
      case 'walk': want = s.walk; if (this.steer(a, dt) < 1.2 || a.timer <= 0) { a.state = Math.random() < 0.65 ? 'graze' : 'idle'; a.timer = rand(5, 14); } break;
      case 'alert': if (a.timer <= 0) { a.state = 'graze'; a.timer = rand(3, 8); } else this.turnTo(a, Math.atan2(-a.pos.x, -a.pos.z), dt, 1.5); break;
      case 'flee': {
        want = a.id === 'croc' ? s.run : s.run * (a.wounded ? 0.8 : 1) * (a.dying ? (a.dieRun || 0.5) * (1 - 0.45 * Math.min(1, 1 - a.dieAt / (a.dieAt0 || 1))) : 1); // a dying animal only stumbles a few steps, slowing as it weakens
        if (a.stun > 0) want = 0; // the moment of the hit: it flinches before it bolts
        const d = this.steer(a, dt, 3.2);
        if (a.id === 'croc') { a.sink = Math.min(1, (a.sink || 0) + dt * 0.5); }
        if (d < 3 || a.timer <= 0) {
          if (a.dying) { this.kill(a); break; }
          if (s.rare || a.wounded) { this.leave(a); break; } // walks off into the far forest; never blinks out
          a.state = 'alert'; a.timer = rand(8, 16); // stops, looks back, settles where it ran to
        }
        if (a.dying && (a.dieAt -= dt) <= 0) this.kill(a);
        break; }
      case 'trail': {
        want = s.walk * (a.opt.slow ? 0.85 : 1); const d = this.steer(a, dt);
        if (d < 3) {
          a.trailIdx++; a.state = 'pause'; a.timer = rand(3, 7);
          if (a.sp.model === 'tiger' && a.actions.roar && Math.random() < 0.35 && !a.roared) { a.roared = true; a.actions.roar.reset().play(); a.roarT = a.actions.roar.getClip().duration; this.onEvent('roar', a); }
        }
        break; }
      case 'pause': if (a.timer <= 0) {
        if (a.trailIdx >= a.opt.trail.length) this.leave(a);
        else { this.setTarget(a, this.zonePoint(a.opt.trail[a.trailIdx])); a.state = 'trail'; }
      } break;
      case 'leave': want = a.wounded ? s.walk * 1.6 : s.walk; if (this.steer(a, dt) < 4 || a.timer <= 0) { a.state = 'gone'; a.alive = false; a.visible = a.root.visible = false; this.onEvent('gone', a); } break;
      case 'cross': {
        if (!a.visible) { if (a.timer <= 0) { a.visible = a.root.visible = true; } else break; }
        want = s.walk * (a.crossFast ? 2.2 : 1);
        a.target = new THREE.Vector3(a.crossSide * 345, 0, a.crossZ + Math.sin(a.pos.x * 0.01) * 8);
        if (this.steer(a, dt) < 10) { a.state = 'gone'; a.visible = a.root.visible = false; } // far inside the forest wall, out of sight
        break; }
      case 'dead': {
        a.deadT += dt;
        if (a.slide > 0.02) { a.pos.x += Math.sin(a.heading) * a.slide * dt; a.pos.z += Math.cos(a.heading) * a.slide * dt; a.slide = Math.max(0, a.slide - dt * (5 + a.slide)); if (pondD(a.pos.x, a.pos.z) < -1.5) a.slide = 0; }
        if (a.id === 'croc' && a.fall < 1) { // a croc does not tip over: it goes limp flat on its belly, listing a little to one side
          const k = smooth01(a.deadT / 0.6), hw = a.tpl.halfWidth * 0.85; a.rollA = 0.1 * k;
          a.tilt.position.x = a.side * hw; a.inner.position.x = -a.side * hw; a.tilt.rotation.z = -a.side * a.rollA;
          if (a.deadT > 0.35 && a.landT === undefined) { a.landT = a.deadT; this.onEvent('thud', a); } if (a.deadT > 0.8) a.fall = 1;
        } else if (!a.actions.death && a.fall < 1) { // legs fold, then it tips onto its side under its own weight and settles with a small bounce
          const h = a.sp.height, side = a.side, hw = a.tpl.halfWidth * 0.85;
          const legs = rig(a) && a.id !== 'croc', bk = legs ? dropK(a, a.deadT) : Math.min(1, a.deadT / 0.3);
          a.inner.position.y = -h * (legs ? 0.38 : 0.1) * bk * (1 - 0.7 * smooth01((a.rollA - 0.6) / 0.8)); // legs fold: it sinks, then lies on its ribs
          if (a.deadT > (legs ? 0.16 : 0.12)) { a.rollV += (7.5 / Math.sqrt(h)) * Math.sin(a.rollA + 0.12) * dt; a.rollA += a.rollV * dt;
            if (a.rollA > 1.45) { a.rollA = 1.45; a.rollV = -a.rollV * 0.24; if (a.landT === undefined) { a.landT = a.deadT; this.onEvent('thud', a); } if (Math.abs(a.rollV) < 0.18) { a.rollV = 0; a.fall = 1; } } }
          a.tilt.position.x = side * hw; a.inner.position.x = -side * hw; a.tilt.rotation.z = -side * a.rollA;
        }
        if (!a.pooled && a.deadT > (a.actions.death ? 1.4 : 0.9) && (a.fall >= 1 || a.actions.death)) { a.pooled = true; // blood spreads under the body
          const c = a.reactNode.localToWorld(V(0, a.sp.height * 0.5, 0)); /* under the body where it now lies (rolling moved it off its feet), spreading out from beneath it */ this.splat(c.x, c.z, a.sp.height * (0.6 + 0.15 * (a.bleed || 1)), bloodMats().pool, 1); }
        break; }
    }
    if (a.state !== 'flee' && a.sink) a.sink = Math.max(0, a.sink - dt * 0.08);
    a.speed = damp(a.speed, want, a.state === 'flee' ? 3 : 2, dt);
    if (a.speed > 0.01 && a.state !== 'dead') {
      a.vel.set(Math.sin(a.heading) * a.speed, 0, Math.cos(a.heading) * a.speed);
      const ox = a.pos.x, oz = a.pos.z; a.pos.addScaledVector(a.vel, dt);
      // only crocs go into deep water; anything else that reaches it turns along the shore (it may wade the muddy edge to drink)
      if (a.id !== 'croc' && pondD(a.pos.x, a.pos.z) < -2.5 && pondD(ox, oz) >= -2.5) {
        a.pos.x = ox; a.pos.z = oz; a.heading += (a.side || 1) * dt * 3;
        if (a.target && pondD(a.target.x, a.target.z) < 2 && !(a.via && a.via.length)) this.dry(a.target);
      }
    } else a.vel.set(0, 0, 0);
    if (a.visible) { this.place(a, dt); this.reactPose(a, dt); }
  }
  // A fallen body rests on the ground: the fall is built in code (legs fold by a share of the height, a roll about the flank) and nothing
  // checked where the body ended up, so some animals lay half under the ground and their blood pool floated over them (round 9, owner).
  // While it settles, the posed mesh is sampled and the body moved up or down until its lowest 1.2 % of points meet the ground under them.
  groundFit(a, dt) {
    if (a.inWater > 0) { a.lift = 0; return; } // in the water a body floats as before
    const P = this.posed(a).parts; let n = 0; const S = this._fit ||= new Float32Array(4000);
    let tot = 0; for (const pt of P) tot += pt.pos.length / 3; const step = Math.max(1, Math.ceil(tot / 4000)); /* rounded up, so every part is sampled before the buffer fills */
    for (const pt of P) { const A = pt.pos; for (let i = 0; i < A.length && n < S.length; i += step * 3) S[n++] = A[i + 1] - groundAt(A[i], A[i + 2]); }
    if (n < 20) return;
    const v = S.subarray(0, n).sort(), q = Math.min(v[Math.floor(n * 0.012)], v[0] + 0.04), want = (a.lift || 0) - q + 0.015; /* the lowest 1.2 % rests on the ground and no point sinks past 4 cm (reviewer R1: bodies clipping up close) */
    a.lift = want > (a.lift || 0) ? want : damp(a.lift || 0, want, 4, dt); // up at once (never seen under the ground), down gently
    if ((a.fall >= 1 || a.actions.death) && a.deadT > 5) a.fitDone = true; /* past the last leg kick */
  }
  collapse(a) {
    const R = rig(a); if (!R) return; const t = a.deadT;
    // every frame from the pose it was hit in (nothing else drives the bones now): the turns below are absolute, not added up frame on frame
    const all = [...R.legs.flatMap(L => L.bones.map(([b]) => b)), ...R.neck, ...R.tail];
    if (!R.q0 || R.deadAt !== a.deadT0) { R.q0 = all.map(b => b.quaternion.clone()); R.deadAt = a.deadT0; } else all.forEach((b, i) => b.quaternion.copy(R.q0[i]));
    const buckle = dropK(a, t), relax = smooth01((a.rollA - 0.5) / 0.7), hang = smooth01((a.rollA - 0.8) / 0.5) * (1 - Math.exp(-Math.max(0, t - 0.4) * 4));
    a.root.updateMatrixWorld(true); a.reactNode.getWorldQuaternion(_pq); const side = V(1, 0, 0).applyQuaternion(_pq);
    const land = a.landT ?? 99, kickT = t - land - 0.45, kick = kickT > 0 && kickT < 2.2 ? Math.sin(kickT * 7.5) * Math.exp(-kickT * 1.9) : 0;
    const hipY = R.legs.map(L => L.bones[0][0].getWorldPosition(_bp).y);
    R.legs.forEach((L, i) => {
      for (const [b, role] of L.bones) rotWorld(b, side, (BUCKLE[role] * (1 - relax) + SLACK[role] * relax) * buckle + (L.hind && role !== 'hf' ? kick * 0.32 * L.kick * (role === 'hu' ? -1 : 1) : 0));
      const pair = R.legs.findIndex((M, j) => j !== i && M.hind === L.hind);
      if (hang > 0.01 && pair >= 0 && hipY[i] > hipY[pair] + 0.05) L.bones.forEach(([b], k) => sag(b, (k ? 0.3 : 0.6) * hang)); // the legs on top come down across the ones beneath
    });
    for (const b of R.neck) rotWorld(b, side, 0.16 * buckle * (1 - relax)); for (const b of R.neck) sag(b, 0.1 * hang);
    for (const b of R.tail) sag(b, 0.45 * Math.min(1, t * 2));
  }
  // A dead croc: the head and neck come down onto the ground, the jaw drops open, the legs splay out flat and the tail lies curved.
  crocPose(a) {
    const B = a._croc ||= (() => { const f = re => { const r = []; a.model.traverse(o => { if (o.isBone && re.test(o.name)) r.push(o); }); return r; };
      return { neck: f(/^Neck0\d_/), head: f(/^Head_/), jaw: f(/^fJaw_\d+$/), tail: f(/^Tail0\d_/), legs: f(/^(Left|Right)(Arm|UpLeg)_/), curl: rand(0.5, 1) * (Math.random() < 0.5 ? -1 : 1) }; })();
    const k = smooth01(a.deadT / 0.7); if (k <= 0) return;
    // from the pose it had when it died, every frame: bones the clip does not drive (the jaw) would otherwise turn a little further each frame
    const all = [...B.neck, ...B.head, ...B.jaw, ...B.legs, ...B.tail]; if (!B.q0 || B.deadAt !== a.deadT0) { B.q0 = all.map(b => b.quaternion.clone()); B.deadAt = a.deadT0; }
    all.forEach((b, i) => b.quaternion.copy(B.q0[i])); a.model.updateMatrixWorld(true);
    for (const b of B.neck) sag(b, 0.08 * k); // its chin comes to rest on the ground (it already holds its head low)
    for (const b of B.jaw) sag(b, 0.12 * k);
    for (const b of B.legs) sag(b, -0.35 * k); // the feet come up level with the belly as the body sinks onto the ground
    B.tail.forEach((b, i) => rotWorld(b, DOWN, B.curl * 0.07 * (1 + i * 0.15) * k));
  }
  // Hit reactions on their own layer: a flinch and hunch away from the bullet, a mule kick (heart and lungs) or a startled leap (graze),
  // then a stagger while a dying animal runs, a limp for a wounded one, and a nose-first stumble as it goes down.
  reactPose(a, dt) {
    const R = a.react, h = a.sp.height, n = a.reactNode; let rx = 0, rz = 0, px = 0, py = 0;
    if (R) {
      R.t += dt; const t = R.t, e = t < 0.05 ? t / 0.05 : Math.exp(-(t - 0.05) * 6), k = R.k;
      px += R.push * 0.06 * h * e * k; rz -= R.push * 0.16 * e * k; py -= 0.07 * h * e * k;
      if (R.kind === 'kick' && t > 0.06 && t < 0.42) { const u = Math.sin(Math.PI * (t - 0.06) / 0.36); rx += 0.28 * u; py += 0.06 * h * u; }
      if (R.kind === 'leap' && t < 0.42) { const u = Math.sin(Math.PI * t / 0.42); py += 0.13 * h * u; rx -= 0.14 * u; }
      if (R.kind === 'thrash') rz += Math.sin(t * 22) * 0.18 * Math.exp(-t * 2.5);
      if (R.kind === 'stumble') rx += 0.38 * Math.sin(Math.PI * Math.min(1, t / 0.7));
      if (t > 1.4) a.react = null;
    }
    if (a.state !== 'dead' && (a.dying || a.wounded) && a.speed > 0.3) {
      a.stg = (a.stg || 0) + dt * (4 + a.speed * 0.9); const weak = a.dying ? Math.min(1, 1 - a.dieAt / (a.dieAt0 || 1)) : 0.35;
      rz += Math.sin(a.stg) * (0.03 + 0.1 * weak); rx += 0.04 + 0.1 * weak; py -= Math.abs(Math.sin(a.stg)) * 0.03 * h * (a.wounded ? 1.5 : 1);
    }
    const hc = h * 0.55; // turn about the middle of the body, not the feet
    n.rotation.set(rx, 0, rz); n.position.set(px + hc * Math.sin(rz), py + hc * (2 - Math.cos(rx) - Math.cos(rz)), -hc * Math.sin(rx));
  }
  // Move a point out of the water onto the shore meadow.
  dry(t) { if (pondD(t.x, t.z) >= 6) return t; const p = pondPoint(pondAngle(t.x, t.z), rand(7, 14)); t.x = p.x; t.z = p.z; return t; }
  // Point an animal at a target; if the waterhole lies between, walk round it along the shore (the shorter way).
  setTarget(a, t) {
    a.target = t; a.via = null; if (a.id === 'croc') return;
    let wet = false; for (let k = 1; k < 12; k++) { const f = k / 12; if (pondD(a.pos.x + (t.x - a.pos.x) * f, a.pos.z + (t.z - a.pos.z) * f) < 1) { wet = true; break; } }
    if (!wet) return;
    const t0 = pondAngle(a.pos.x, a.pos.z), t1 = pondAngle(t.x, t.z); let dTh = t1 - t0; dTh = Math.atan2(Math.sin(dTh), Math.cos(dTh));
    const n = Math.max(2, Math.ceil(Math.abs(dTh) / 0.45)); a.via = [];
    for (let i = 1; i < n; i++) a.via.push(pondPoint(t0 + dTh * i / n, rand(8, 12)));
  }
  leave(a) { // walk off into the forest far beyond the valley, then the hunt forgets it
    const t = new THREE.Vector3(a.pos.x + (a.pos.x > 0 ? 1 : -1) * rand(150, 200), 0, Math.max(a.pos.z + 90, 400));
    this.setTarget(a, t); a.state = 'leave'; a.timer = 120;
  }
  turnTo(a, h, dt, rate = 2) { let d = h - a.heading; d = Math.atan2(Math.sin(d), Math.cos(d)); a.heading += Math.max(-rate * dt, Math.min(rate * dt, d)); return Math.abs(d); }
  steer(a, dt, rate = 1.6) {
    if (!a.target) return 0;
    if (a.via && a.via.length) { const w = a.via[0]; if (Math.hypot(w.x - a.pos.x, w.z - a.pos.z) < 3) a.via.shift(); }
    const tg = a.via && a.via.length ? a.via[0] : a.target, dx = tg.x - a.pos.x, dz = tg.z - a.pos.z;
    const ang = this.turnTo(a, Math.atan2(dx, dz), dt, rate); if (ang > 1.2) a.speed *= 0.96; // slow down for sharp turns
    return a.via && a.via.length ? 99 : Math.hypot(dx, dz);
  }
  blend(a, dt) {
    const s = a.sp, A = a.actions, sp = a.speed, want = {};
    for (const k in A) want[k] = 0;
    if (a.state === 'dead') { if (A.death) want.death = 1; else want.idle = 1; }
    else if (a.hitT > 0 && A.hit) { a.hitT -= dt; want.hit = 1; }
    else if (a.roarT > 0 && A.roar) { a.roarT -= dt; want.roar = 1; }
    else if (sp > 0.15) {
      const runK = A.run ? Math.min(1, Math.max(0, (sp - s.walk * 1.6) / (s.walk * 2))) : 0;
      if (A.trot && sp > s.walk * 1.4 && sp < s.run * 0.6) { want.trot = 1 - runK; want.run = runK; }
      else { want.walk = 1 - runK; want.run = runK; }
      if (!A.walk) want.idle = 1;
    } else want[a.state === 'graze' && A.graze ? 'graze' : (A.breathe && a.state === 'alert' ? 'breathe' : 'idle')] = 1;
    if (!A.idle && want.idle) { want.idle = 0; const k = Object.keys(A)[0]; want[k] = 1; }
    for (const k in A) {
      const r = (k === 'death' || k === 'hit') ? 12 : 4; a.w[k] = damp(a.w[k], want[k] || 0, r, dt);
      const act = A[k]; act.setEffectiveWeight(a.w[k]);
      if (k === 'walk') act.timeScale = Math.max(0.3, sp / s.walk) * (s.walkScale || 1);
      if (k === 'trot') act.timeScale = Math.max(0.5, sp / (s.walk * 2.2));
      if (k === 'run') act.timeScale = Math.max(0.5, sp / s.run) * (s.runScale || 1);
    }
  }
  // ----- shooting -----
  // Returns live hit volumes of an animal in world space; shift moves them by the animal's velocity (prediction).
  volumes(a, shift = 0) {
    a.root.updateMatrixWorld(true);
    const h = a.sp.height, sh = a.tpl.shape, off = V().copy(a.vel).multiplyScalar(shift);
    const wp = b => b ? b.getWorldPosition(V()).add(off) : null;
    let H = wp(a.bones.head), N = wp(a.bones.neck), P = wp(a.bones.pelvis);
    if (!H || !P) { // bounding fallback
      const c = a.pos.clone().add(off), f = V(Math.sin(a.heading), 0, Math.cos(a.heading)), L = a.tpl.length;
      P = c.clone().addScaledVector(f, -L * 0.3).setY(c.y + h * 0.55); N = c.clone().addScaledVector(f, L * 0.25).setY(c.y + h * 0.65); H = c.clone().addScaledVector(f, L * 0.45).setY(c.y + h * 0.8);
    }
    if (!N) N = P.clone().lerp(H, 0.75);
    const back = P.clone().addScaledVector(V().subVectors(P, N).normalize(), h * 0.1);
    const vital = N.clone().lerp(P, a.id === 'croc' ? 0.35 : 0.22); vital.y -= h * (a.id === 'croc' ? 0.02 : 0.1);
    const legA = back.clone(), legB = N.clone(); legA.y -= h * 0.5; legB.y -= h * 0.5;
    return [
      { zone: 'head', a: H, b: H, r: h * sh.head },
      { zone: 'vital', a: vital, b: vital, r: h * sh.vital },
      { zone: 'body', a: back, b: N, r: h * sh.body },
      { zone: 'body', a: N, b: H, r: h * sh.body * 0.45 },
      { zone: 'limb', a: legA, b: legB, r: h * sh.body * 0.75 },
    ];
  }
  snapshot() { for (const a of this.list) a._vols = (a.visible && a.state !== 'gone') ? this.volumes(a, 0) : null; }
  // What the bullet hits is what you see: the hit volumes (inflated) only pick the candidates near the segment p→q, the bullet is then tested
  // against the animal's visible skinned mesh, and the zone is what the bullet passes through inside the body. shift: seconds of predicted motion.
  hitTest(p, q, shift = 0) {
    if (shift) return this.volHit(p, q, shift); // the bullet camera's look-ahead: the cheap volumes are close enough
    const dir = V().subVectors(q, p), len = dir.length(); if (len < 1e-6) return null; dir.divideScalar(len);
    let best = null; const off = V(), P = V(), Q = V(), A = V(), B = V();
    for (const a of this.list) {
      if (!a._vols || a.state === 'gone' || !a.visible) continue;
      off.copy(a.vel).multiplyScalar(shift); P.subVectors(p, off); Q.subVectors(q, off); // move the bullet instead of the animal
      if (segSeg(P, Q, a.pos, a.pos).d > a.tpl.length + a.sp.height + 1) continue;
      A.copy(a.pos); A.y += a.sp.height * 0.5; if (segSeg(P, Q, A, A).d > 0.55 * Math.hypot(a.tpl.length, a.sp.height) + 0.3) continue; // outside its bounding sphere
      let near = false; for (const v of a._vols) if (segSeg(P, Q, v.a, v.b).d < v.r * 1.6 + 0.15) { near = true; break; } // only pose the mesh when the bullet crosses the (widened) body volumes
      if (!near) continue;
      const h = this.rayPosed(a, P, dir, len);
      if (h && (!best || h.distance < best.d)) best = { animal: a, d: h.distance, local: h.point.clone(), point: h.point.clone().add(off) };
    }
    if (!best) return null;
    return { animal: best.animal, zone: this.zoneAt(best.animal, best.local, dir), s: best.d / len, point: best.point };
  }
  volHit(p, q, shift) {
    let best = null; const off = V(), A = V(), B = V(), c = V();
    for (const a of this.list) {
      if (!a._vols || a.state === 'gone' || !a.visible) continue;
      off.copy(a.vel).multiplyScalar(shift); c.copy(a.pos).add(off);
      if (segSeg(p, q, c, c).d > a.tpl.length + a.sp.height + 1) continue;
      for (const v of a._vols) {
        A.copy(v.a).add(off); B.copy(v.b).add(off); const r = segSeg(p, q, A, B);
        if (r.d < v.r && (!best || r.s < best.s - 0.02 || (Math.abs(r.s - best.s) <= 0.02 && rank(v.zone) < rank(best.zone)))) best = { animal: a, zone: v.zone, s: r.s, point: V().copy(p).lerp(q, r.s) };
      }
    }
    return best;
  }
  // The zone a bullet strikes: the most serious volume its path crosses in the first stretch inside the body (heart and lungs beat body beat leg).
  zoneAt(a, pt, dir) {
    const end = V().copy(pt).addScaledVector(dir, a.sp.height * 0.9); let z = null;
    for (const v of a._vols) { const r = segSeg(pt, end, v.a, v.b); if (r.d < v.r * (v.zone === 'body' ? 1.35 : 1) && (!z || rank(v.zone) < rank(z))) z = v.zone; }
    return z || 'limb'; // the edge of the body, an antler, a hoof: a graze
  }
  // A bullet wound where the bullet met the body: found by a ray against the skinned mesh, fixed to the nearest bone so it moves with the animal.
  // The animal's mesh as it stands this frame, as plain triangles in world space: skinned once per frame in a tight loop (bone matrices
  // folded with the bind and world matrices first), then rays are tested against it directly. three's raycast on a skinned mesh
  // re-skins every vertex of every triangle for every ray: 0.1-0.3 s per ray on the tiger, a freeze each time a bullet reached an animal.
  posed(a) {
    const f = this.frameNo || 0; if (a._posed && a._posed.f === f) return a._posed;
    a.root.updateMatrixWorld(true); const parts = a._posed?.parts || []; let k = 0;
    a.model.traverse(o => { if (!o.isMesh || !o.visible) return; const g = o.geometry, pa = g.attributes.position, n = pa.count;
      const part = parts[k] ||= {}; if (!part.pos || part.pos.length !== n * 3) part.pos = new Float32Array(n * 3); const P = part.pos; k++;
      part.index = g.index ? g.index.array : null; part.tris = g.index ? g.index.count / 3 : n / 3;
      if (o.isSkinnedMesh) {
        const sk = o.skeleton; sk.update(); const nb = sk.bones.length, M = part.mats && part.mats.length === nb * 16 ? part.mats : (part.mats = new Float32Array(nb * 16));
        const Wm = _m1.multiplyMatrices(o.matrixWorld, o.bindMatrixInverse);
        for (let b = 0; b < nb; b++) { _m2.fromArray(sk.boneMatrices, b * 16); _m3.multiplyMatrices(Wm, _m2).multiply(o.bindMatrix); _m3.toArray(M, b * 16); }
        const R = raw(pa), SI = raw(g.attributes.skinIndex), SW = raw(g.attributes.skinWeight), pA = R.a, iA = SI.a, wA = SW.a, pk = R.k, wk = SW.k;
        for (let i = 0; i < n; i++) { const pi = R.off + i * R.stride, x = pA[pi] * pk, y = pA[pi + 1] * pk, z = pA[pi + 2] * pk, ii = SI.off + i * SI.stride, wi = SW.off + i * SW.stride; let ax = 0, ay = 0, az = 0;
          for (let j = 0; j < 4; j++) { const w = wA[wi + j] * wk; if (w <= 0) continue; const m = iA[ii + j] * 16;
            ax += w * (M[m] * x + M[m + 4] * y + M[m + 8] * z + M[m + 12]); ay += w * (M[m + 1] * x + M[m + 5] * y + M[m + 9] * z + M[m + 13]); az += w * (M[m + 2] * x + M[m + 6] * y + M[m + 10] * z + M[m + 14]); }
          P[i * 3] = ax; P[i * 3 + 1] = ay; P[i * 3 + 2] = az; }
      } else { const e = o.matrixWorld.elements, R = raw(pa), pA = R.a, pk = R.k; for (let i = 0; i < n; i++) { const pi = R.off + i * R.stride, x = pA[pi] * pk, y = pA[pi + 1] * pk, z = pA[pi + 2] * pk; P[i * 3] = e[0] * x + e[4] * y + e[8] * z + e[12]; P[i * 3 + 1] = e[1] * x + e[5] * y + e[9] * z + e[13]; P[i * 3 + 2] = e[2] * x + e[6] * y + e[10] * z + e[14]; } }
    });
    for (let q = 0; q < k; q++) { const pt = parts[q], P = pt.pos, I = pt.index, nb = Math.ceil(pt.tris / 128); // a box around every 128 triangles: rays skip almost all of them
      const bb = pt.bb && pt.bb.length === nb * 6 ? pt.bb : (pt.bb = new Float32Array(nb * 6));
      for (let b = 0; b < nb; b++) { let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity; const t1 = Math.min(pt.tris, (b + 1) * 128) * 3;
        for (let j = b * 384; j < t1; j++) { const v = (I ? I[j] : j) * 3, x = P[v], y = P[v + 1], z = P[v + 2]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (z < z0) z0 = z; if (z > z1) z1 = z; }
        bb[b * 6] = x0; bb[b * 6 + 1] = y0; bb[b * 6 + 2] = z0; bb[b * 6 + 3] = x1; bb[b * 6 + 4] = y1; bb[b * 6 + 5] = z1; } }
    parts.length = k; return (a._posed = { f, parts });
  }
  // nearest hit of a ray (origin o, unit direction d, up to far) on the posed animal: { distance, point, normal } or null (Moller-Trumbore, both faces)
  rayPosed(a, o, d, far) {
    let best = far, bn = null; const ox = o.x, oy = o.y, oz = o.z, dx = d.x, dy = d.y, dz = d.z;
    const idx = dx !== 0 ? 1 / dx : 1e30, idy = dy !== 0 ? 1 / dy : 1e30, idz = dz !== 0 ? 1 / dz : 1e30;
    for (const pt of this.posed(a).parts) { const P = pt.pos, I = pt.index, bb = pt.bb, nb = bb.length / 6;
      for (let b = 0; b < nb; b++) { const o6 = b * 6; // slab test against the block's box
        let t0 = (bb[o6] - ox) * idx, t1 = (bb[o6 + 3] - ox) * idx; if (t0 > t1) { const s = t0; t0 = t1; t1 = s; }
        let u0 = (bb[o6 + 1] - oy) * idy, u1 = (bb[o6 + 4] - oy) * idy; if (u0 > u1) { const s = u0; u0 = u1; u1 = s; } if (u0 > t0) t0 = u0; if (u1 < t1) t1 = u1;
        let w0 = (bb[o6 + 2] - oz) * idz, w1 = (bb[o6 + 5] - oz) * idz; if (w0 > w1) { const s = w0; w0 = w1; w1 = s; } if (w0 > t0) t0 = w0; if (w1 < t1) t1 = w1;
        if (t1 < 0 || t0 > t1 || t0 > best) continue;
      for (let t = b * 128, tEnd = Math.min(pt.tris, (b + 1) * 128); t < tEnd; t++) { const i0 = (I ? I[t * 3] : t * 3) * 3, i1 = (I ? I[t * 3 + 1] : t * 3 + 1) * 3, i2 = (I ? I[t * 3 + 2] : t * 3 + 2) * 3;
        const ax = P[i0], ay = P[i0 + 1], az = P[i0 + 2], e1x = P[i1] - ax, e1y = P[i1 + 1] - ay, e1z = P[i1 + 2] - az, e2x = P[i2] - ax, e2y = P[i2 + 1] - ay, e2z = P[i2 + 2] - az;
        const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x, det = e1x * px + e1y * py + e1z * pz; if (det > -1e-12 && det < 1e-12) continue;
        const inv = 1 / det, tx = ox - ax, ty = oy - ay, tz = oz - az, u = (tx * px + ty * py + tz * pz) * inv; if (u < 0 || u > 1) continue;
        const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x, v = (dx * qx + dy * qy + dz * qz) * inv; if (v < 0 || u + v > 1) continue;
        const dist = (e2x * qx + e2y * qy + e2z * qz) * inv; if (dist < 0 || dist >= best) continue;
        best = dist; bn = [e1y * e2z - e1z * e2y, e1z * e2x - e1x * e2z, e1x * e2y - e1y * e2x]; } } }
    if (!bn) return null; const n = new THREE.Vector3(bn[0], bn[1], bn[2]).normalize(); if (n.dot(d) > 0) n.negate();
    return { distance: best, point: o.clone().addScaledVector(d, best), normal: n };
  }
  wound(a, point, dir) {
    const B = bloodMats(), hit = this.rayPosed(a, point.clone().addScaledVector(dir, -2), dir, 4);
    const at = hit ? hit.point : point, n = hit ? hit.normal : dir.clone().negate();
    let bone = null, bd = Infinity; a.model.traverse(o => { if (o.isBone) { const d = o.getWorldPosition(V()).distanceTo(at); if (d < bd) { bd = d; bone = o; } } });
    const parent = bone || a.root, k = a.sp.height / 1.2, q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), n);
    const add = (mat, size, off, stretch = 1) => { const m = new THREE.Mesh(B.disc, mat); const wm = new THREE.Matrix4().compose(at.clone().addScaledVector(n, 0.012).add(off), q, new THREE.Vector3(size, size * stretch, size));
      parent.updateMatrixWorld(true); m.matrix.copy(parent.matrixWorld.clone().invert().multiply(wm)); m.matrix.decompose(m.position, m.quaternion, m.scale); m.renderOrder = 2; parent.add(m); };
    add(B.matted, 0.24 * k, V()); add(B.wound, 0.14 * k, V()); add(B.hole, 0.03 * k, V());
    const down = new THREE.Vector3(0, -1, 0).projectOnPlane(n); if (down.lengthSq() > 0.05) { down.normalize(); const side = new THREE.Vector3().crossVectors(n, down).normalize();
      for (const [len, w, sx] of [[1, 0.045, 0], [0.7, 0.03, 0.035], [0.5, 0.026, -0.04]]) add(B.wound, w * k, down.clone().multiplyScalar(0.11 * len * k).addScaledVector(side, sx * k), 3.2 * len); } // runs of blood down the coat
    // and the exit wound on the far side, larger and torn: seen once the animal lies on that side or turns
    const ex = this.rayPosed(a, point.clone().addScaledVector(dir, 4), dir.clone().negate(), 6);
    if (ex && ex.point.distanceTo(at) > 0.1) { const n2 = ex.normal; const q2 = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), n2);
      const add2 = (mat, size) => { const m = new THREE.Mesh(B.disc, mat); const wm = new THREE.Matrix4().compose(ex.point.clone().addScaledVector(n2, 0.012), q2, new THREE.Vector3(size, size, size)); parent.updateMatrixWorld(true); m.matrix.copy(parent.matrixWorld.clone().invert().multiply(wm)); m.matrix.decompose(m.position, m.quaternion, m.scale); m.renderOrder = 2; parent.add(m); };
      add2(B.matted, 0.26 * k); add2(B.wound, 0.16 * k); add2(B.hole, 0.045 * k); }
    // blood thrown out of the far side lands on the ground behind the animal
    { const ry = Math.atan2(-dir.z, dir.x); for (let i = 0; i < 6; i++) { const d = rand(0.4, 3.2), p = at.clone().addScaledVector(dir, d); this.splat(p.x + rand(-0.35, 0.35), p.z + rand(-0.35, 0.35), rand(0.1, 0.24) * k * (1.4 - d / 4), anyDrop(), 0, ry + rand(-0.35, 0.35), 1.5); } }
    a.bleed = (a.bleed || 0) + 1;
  }
  // one of each blood decal drawn once while the hunt loads, so their shaders are ready before the first hit
  warmBlood(at) { const B = bloodMats(), g = new THREE.Group(); for (const mat of [B.wound, B.hole, B.pool, B.matted, ...B.drops]) { const m = new THREE.Mesh(B.flat, mat); m.position.copy(at); g.add(m); } this.group.add(g); return g; }
  splat(x, z, size, mat, grow = 0, rotY = Math.random() * 6.28, stretch = 1) { if (this.blood === false) return; const B = bloodMats(); this.pools ||= []; if (this.pools.length > 90) { const o = this.pools.shift(); this.group.remove(o.m); }
    const m = new THREE.Mesh(B.flat, mat); m.position.set(x, groundAt(x, z) + 0.025, z); m.rotation.y = rotY; m.scale.setScalar(grow ? size * 0.15 : size); m.scale.x *= stretch; m.renderOrder = 1; this.group.add(m); this.pools.push({ m, size, grow, t: 0 }); }
  // Apply a hit; returns what happened for scoring.
  hit(a, zone, heavyRifle, from) {
    const s = a.sp;
    if (a.state === 'dead') return { kind: 'dead' };
    const dir = V().subVectors(a.pos, from), push = Math.sign(dir.x * Math.cos(a.heading) - dir.z * Math.sin(a.heading)) || 1, standing = a.speed < 1.5;
    const react = (kind, k, stun) => { if (a.id === 'croc') kind = 'thrash'; a.react = { t: 0, push, k, kind }; if (standing) a.stun = stun;
      if (a.actions.hit && standing) { a.hitT = 0.55; a.actions.hit.reset().play(); } if (!s.protected) this.onEvent('pain', a); };
    if (s.protected) { react('flinch', 0.6, 0); this.flee(a, from); a.state = 'cross'; a.crossFast = 1; a.visible = true; this.onEvent('trumpet', a); return { kind: 'protected', value: s.value, a }; }
    if (zone === 'limb') { react('leap', 1, 0.12); a.wounded = true; this.flee(a, from); return { kind: 'graze', a }; }
    if (s.heavy && !heavyRifle && zone === 'body') { react('flinch', 1.25, 0.3); a.wounded = true; this.flee(a, from); return { kind: 'wound', a }; }
    const vital = zone === 'vital' || zone === 'head';
    if (zone === 'head') { a.react = { t: 0, push, k: 1.6, kind: 'flinch' }; a.headDrop = true; this.kill(a); } // drops where it stands
    else if (vital) { react('kick', 1, 0.28); a.dying = true; a.dieAt = a.dieAt0 = rand(0.75, 1.05) * (s.heavy ? 1.2 : 1); a.dieRun = 0.42; this.flee(a, from); } // heart and lungs: a kick, two or three steps, down
    else { react('flinch', 1.3, 0.35); a.dying = true; a.dieAt = a.dieAt0 = rand(1.2, 1.9) * (s.heavy ? 1.2 : 1); a.dieRun = 0.5; this.flee(a, from); } // gut shot: a short hunched stagger, down
    a.alive = false;
    return { kind: 'kill', vital, value: s.value * (vital ? 2 : 1), a };
  }
  kill(a) {
    if (a.speed > 2 && !a.actions.death) a.react = { t: 0, push: 0, k: 0, kind: 'stumble' }; // the front legs go first
    a.slide = Math.min(a.speed, 9) * 0.7; a.lift = 0; a.deadT0 = (a.deadT0 || 0) + 1; a.fitDone = false; a.deadT = 0; a.landT = undefined; a.rollA = 0.04; a.rollV = 0.9 + Math.min(a.speed, 8) * 0.06; a.pooled = false; // a running animal carries on as it goes down
    a.state = 'dead'; a.alive = false; a.speed = 0; a.dying = false; a.visible = a.root.visible = true;
    if (a.actions.death) { const d = a.actions.death; d.reset(); d.setEffectiveWeight(1); d.play(); a.w.death = 0.6; }
    this.onEvent('dead', a);
  }
  // Warm bodies glow for the thermal scope.
  setHeat(v) {
    if (Math.abs(v - this.heat) < 0.01) return; this.heat = v;
    for (const t of Object.values(this.templates)) for (const m of t.mats) { m.emissive.setRGB(1, 0.95, 0.9); m.emissiveIntensity = v * 2.5; }
  }
  nearestTo(origin, dir, maxAngle) { // the animal closest to a view direction (binocular tagging)
    let best = null, bd = maxAngle;
    for (const a of this.list) { if (!a.visible || a.state === 'gone') continue;
      const c = a.pos.clone(); c.y += a.sp.height * 0.55; const d = c.sub(origin); const dist = d.length(); const ang = d.normalize().angleTo(dir);
      if (ang < bd) { bd = ang; best = { a, dist, ang }; } }
    return best;
  }
}
function smooth01(x) { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); }
const rank = z => ({ head: 0, vital: 1, body: 2, limb: 3 })[z];
