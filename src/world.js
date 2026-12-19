// The valley of Tiger Ridge: terrain, river, grass, jungle, ruins, birds, rain, fireflies.
// The hide sits on a ridge at the origin looking towards +z over a terai valley (tall grass, scattered trees, river).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { smooth, rand } from './engine.js';
import { ZONES } from './data.js';
import { MAPS } from './maps.js';
import { Life } from './life.js';
import { markReactive } from './taa.js';

// Terrain of one map as pure functions (the hunt map screen draws every map from these).
// pondD(x, z) is the distance in metres outside the water's edge (negative over the water); without water it is huge.
const FAR_POND = { x: 0, z: -9000, ax: 10, az: 10, k: 0 };
const n2 = (x, z) => Math.sin(x * 0.043) * Math.cos(z * 0.051) + Math.sin(x * 0.017 + z * 0.023) * 1.3 + Math.sin(z * 0.09 + x * 0.031) * 0.35;
export function terrainFor(map) {
  const P = { ...FAR_POND, ...(map.pond || {}) }, T = map.terrain, W = P.w || [0.1, 0.06, 0.035], wet = !!map.pond, Z = Object.values(map.zones);
  const pondD = (x, z) => {
    const dx = x - P.x, dz = z - P.z - P.k * dx * dx, u = dx / P.ax, v = dz / P.az, th = Math.atan2(v, u);
    return (Math.hypot(u, v) / (1 + W[0] * Math.sin(3 * th + 1.2) + W[1] * Math.sin(5 * th + 0.4) + W[2] * Math.sin(9 * th + 2.1)) - 1) * P.az;
  };
  // the point at angle th round the water's middle that lies d metres outside its edge (d < 0: over the water)
  const pondPoint = (th, d = 0) => {
    const ux = Math.cos(th) * P.ax, uz = Math.sin(th) * P.az; let lo = 0, hi = 3;
    const at = r => { const x = P.x + ux * r; return [x, P.z + uz * r + P.k * (x - P.x) ** 2]; };
    for (let i = 0; i < 28; i++) { const m = (lo + hi) / 2, [x, z] = at(m); if (pondD(x, z) < d) lo = m; else hi = m; }
    const [x, z] = at((lo + hi) / 2); return new THREE.Vector3(x, 0, z);
  };
  const pondAngle = (x, z) => { const dx = x - P.x; return Math.atan2((z - P.z - P.k * dx * dx) / P.az, dx / P.ax); };
  const KN = []; { // knolls: [x, z, radius, height], from a seed per map
    let sd = [...map.id].reduce((a, c) => a * 31 + c.charCodeAt(0), 7) >>> 0; const rnd = () => ((sd = (sd * 1664525 + 1013904223) >>> 0) / 4294967296);
    const HX = map.floor.hx, Z1 = map.floor.z1, segD = (px, pz, bx, bz) => { const L = Math.hypot(bx, bz), t = Math.max(0, Math.min(1, (px * bx + pz * bz) / (L * L))); return Math.hypot(px - bx * t, pz - bz * t); };
    for (let tries = 0; KN.length < (T.knolls ?? 7) && tries < 400; tries++) {
      const x = (rnd() * 2 - 1) * HX * 0.9, z = 70 + rnd() * (Z1 - 60), r = 14 + rnd() * 16, hh = 1.6 + rnd() * 2.6;
      if (wet && pondD(x, z) < r + 25) continue;
      if (Z.some(zn => Math.hypot(x - zn.x, z - zn.z) < zn.r + r + 12 || (zn.z > z && segD(x, z, zn.x, zn.z) < r + 10))) continue;
      if (KN.some(k => Math.hypot(x - k[0], z - k[1]) < r + k[2] + 15)) continue;
      KN.push([x, z, r, hh]);
    }
  }
  const baseH = (x, z) => {
    const ax = Math.abs(x);
    let h = T.ridge * (1 - smooth(-8, 48, z)) * (1 - smooth(60, 160, ax) * 0.5); // the hide ridge
    h += smooth(T.wall[0], T.wall[1], ax) * T.wall[2] + smooth(T.back[0], T.back[1], z) * T.back[2] + smooth(-40, -140, z) * 30; // valley walls
    h += n2(x, z) * T.noise * smooth(30, 70, z) + Math.sin(x * 0.6) * Math.sin(z * 0.55) * 0.05;
    if (T.extra) h += T.extra(x, z);
    // R2 "terrain looks flat": rolling ground (about 75 m swells, up to 2-3 m) and a few low knolls on the valley floor; the long, low
    // relief above was too gentle to read. Knolls keep off the habitats, the water and the line from the hide to each habitat.
    h += ((Math.sin(x * 0.083 + 1.7) * Math.cos(z * 0.097 - 0.4) + 0.6 * Math.sin(x * 0.051 - z * 0.067 + 0.8) + 0.3 * Math.sin(x * 0.16 + z * 0.13 + 2.2)) * (T.roll ?? 1.2)) * smooth(30, 75, z) * (1 - smooth(T.wall[0] - 40, T.wall[0] + 10, ax));
    for (const k of KN) { const dd = (x - k[0]) ** 2 + (z - k[1]) ** 2; if (dd < k[2] * k[2]) { const u = 1 - dd / (k[2] * k[2]); h += k[3] * u * u; } }
    const d = wet ? pondD(x, z) : 1e9;
    if (d < 45) { // a level meadow round the water, a soft muddy lip, then a shelving bed about two metres deep
      h += (0.35 - h) * (1 - smooth(5, 45, d));
      h -= d < 0 ? 1.6 + 1.9 * smooth(0, -16, d) + Math.sin(x * 0.21 + z * 0.17) * 0.12 * smooth(0, -4, d) : 1.6 * (1 - smooth(0, 6, d));
    }
    if (d > 8 && h < 0.3) { const lo = -0.7, k = 1, e = h - lo; if (e < k) h = lo + (e > -k ? (e + k) * (e + k) / (4 * k) : 0); } // no dry hollow sinks to the water line: it would read wet
    return h;
  };
  const zb = Z.map(zn => Math.max(baseH(zn.x, zn.z), 0.1));
  const heightAt = (x, z) => {
    let h = baseH(x, z);
    for (let i = 0; i < Z.length; i++) { const zn = Z[i], dd = Math.hypot(x - zn.x, z - zn.z); if (dd < zn.r * 1.4) h = h - (h - zb[i]) * 0.6 * (1 - smooth(zn.r * 0.6, zn.r * 1.4, dd)) * (wet ? smooth(2, 10, pondD(x, z)) : 1); } // never over the water
    return h;
  };
  return { P, wet, pondD, pondPoint, pondAngle, baseH, heightAt, bank: T.bank };
}
// The current map: these live exports follow setMap, so animals, player and world all read the same ground.
let CUR = null;
export let MAP = null;
export const POND = {};
export const pondD = (x, z) => CUR.pondD(x, z);
export const pondPoint = (th, d = 0) => CUR.pondPoint(th, d);
export const pondAngle = (x, z) => CUR.pondAngle(x, z);
export const heightAt = (x, z) => CUR.heightAt(x, z);
export const WATER_Y = -1.25;
// The height of the terrain mesh as drawn (its triangles), so grass, plants and animals sit exactly on it.
export let groundAt = heightAt;
// Layers: 0 everything, 1 grass and small plants (left out of the river reflection), 2 the rifle view model.
// The hide's shooting lane: a wide fan in front kept to short grass, so nothing tall sits between the eye and the valley.
export const inLane = (x, z, r = 26) => z > -1 && Math.hypot(x, z) < r && Math.abs(Math.atan2(x, z)) < 1.25;
export const LAYER_SMALL = 1, LAYER_VIEW = 2, LAYER_REFL = 3; // 3: what the river mirror draws (terrain, ridges, tree impostors)
export const HIDE = new THREE.Vector3();
export function setMap(i) {
  MAP = MAPS[i]; CUR = terrainFor(MAP); groundAt = heightAt;
  for (const k of Object.keys(POND)) delete POND[k]; Object.assign(POND, CUR.P);
  for (const k of Object.keys(ZONES)) delete ZONES[k]; Object.assign(ZONES, MAP.zones);
  HIDE.set(0, heightAt(0, 0) + 1.35, 0);
}
setMap(0);

const wind = { value: 0 }, gust = { value: 1 };
// Animals moving through the grass and undergrowth (R1, owner: "no effects on the bushes and grass"): up to 16 points, each
// (x, z, radius, strength): every animal near the hide and two points of its wake. Plants bend away from them, press down under
// the body and shiver while an animal pushes through, then spring back as the wake fades. World.setPush fills them each frame.
const PUSH_N = 16, push = { value: Array.from({ length: PUSH_N }, () => new THREE.Vector4(0, 0, 1, 0)) };
function addWind(material, strength, mode, pushable = true) {
  const prev = material.onBeforeCompile, prevKey = material.userData.key || '';
  material.onBeforeCompile = (sh, r) => {
    prev?.(sh, r);
    sh.uniforms.uTime = wind; sh.uniforms.uGust = gust; if (pushable) sh.uniforms.uPush = push;
    sh.vertexShader = 'uniform float uTime; uniform float uGust;\n' + (pushable ? `uniform vec4 uPush[${PUSH_N}];\n` : '') + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
        vec3 ip = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
      #else
        vec3 ip = vec3(0.0);
      #endif
      float hgt = ${mode === 'grass' ? 'uv.y * uv.y' : 'max(position.y, 0.0) * 0.35'};
      float w = sin(uTime * 1.7 + ip.x * 0.35 + ip.z * 0.27) * 0.6 + sin(uTime * 3.1 + ip.x * 1.3 + ip.z * 0.9) * 0.25 + sin(uTime*0.45 + ip.x*0.05)*0.5;
      w *= uGust;
      transformed.x += w * ${strength.toFixed(3)} * hgt; transformed.z += w * ${(strength * 0.5).toFixed(3)} * hgt;` + (pushable ? `
      {
        #ifdef USE_INSTANCING
          mat4 pm = modelMatrix * instanceMatrix;
        #else
          mat4 pm = modelMatrix;
        #endif
        vec3 wp = (pm * vec4(transformed, 1.0)).xyz, base = (pm * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        float up = wp.y - base.y, hw = clamp(up / 1.4, 0.0, 1.0) * (1.0 - smoothstep(2.2, 3.6, up)); // the tops move, the roots stay; tall plants only low down
        vec3 off = vec3(0.0);
        for (int i = 0; i < ${PUSH_N}; i++) { vec4 P = uPush[i]; if (P.w <= 0.0) continue;
          vec2 d = wp.xz - P.xy; float dist = length(d), k = P.w * (1.0 - smoothstep(P.z * 0.35, P.z, dist));
          if (k <= 0.0) continue;
          vec2 dir = d / max(dist, 0.05);
          off.xz += dir * k * 0.6 + vec2(dir.y, -dir.x) * k * 0.09 * sin(uTime * 23.0 + wp.x * 3.1 + wp.z * 2.3); off.y -= k * 0.35; }
        off *= hw; float l = length(off.xz); if (l > 0.75) off.xz *= 0.75 / l;
        mat3 m3 = mat3(pm); transformed += transpose(m3) * off / max(dot(m3[0], m3[0]), 1e-4); // world offset into the plant's own space (turned and scaled evenly)
      }` : ''));
  };
  material.customProgramCacheKey = () => `${prevKey}wind-${mode}-${strength}${pushable ? '-push' : ''}`;
  return material;
}

function templateFrom(root, filter = () => true) {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert(); const parts = [];
  root.traverse(o => { if (o.isMesh && filter(o)) parts.push({ geometry: o.geometry, material: o.material, matrix: new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld) }); });
  const box = new THREE.Box3();
  for (const p of parts) { p.geometry.computeBoundingBox(); box.union(p.geometry.boundingBox.clone().applyMatrix4(p.matrix)); }
  // one part per material: bake each piece's matrix, merge, so a tree is ~6 draws instead of ~11
  const byMat = new Map(); for (const p of parts) (byMat.get(p.material) || byMat.set(p.material, []).get(p.material)).push(p);
  const merged = [];
  for (const [material, ps] of byMat) {
    if (ps.length === 1) { merged.push(ps[0]); continue; }
    const toFloat = a => new THREE.BufferAttribute(Float32Array.from({ length: a.count * a.itemSize }, (_, i) => a.getComponent(Math.floor(i / a.itemSize), i % a.itemSize)), a.itemSize);
    const geos = ps.map(p => { const g = p.geometry.clone(); for (const n of Object.keys(g.attributes)) { const at = g.attributes[n]; if (at.isInterleavedBufferAttribute || at.normalized || !(at.array instanceof Float32Array)) g.setAttribute(n, toFloat(at)); } return g.applyMatrix4(p.matrix); });
    const names = new Set(Object.keys(geos[0].attributes)); for (const g of geos) for (const n of [...names]) if (!g.attributes[n]) names.delete(n);
    for (const g of geos) for (const n of Object.keys(g.attributes)) if (!names.has(n)) g.deleteAttribute(n);
    const m = geos.every(g => g.index) || geos.every(g => !g.index) ? mergeGeometries(geos) : null;
    if (m) merged.push({ geometry: m, material, matrix: new THREE.Matrix4() }); else merged.push(...ps);
  }
  return { parts: merged, box };
}

// Plain float, non-interleaved copy of a (possibly quantized) geometry, so it can be transformed and merged.
function floatGeo(src, keep = null) {
  const g = new THREE.BufferGeometry();
  for (const [n, a] of Object.entries(src.attributes)) { if (keep && !keep.includes(n)) continue;
    g.setAttribute(n, new THREE.BufferAttribute(Float32Array.from({ length: a.count * a.itemSize }, (_, i) => a.getComponent(Math.floor(i / a.itemSize), i % a.itemSize)), a.itemSize)); }
  if (src.index) g.setIndex(Array.from(src.index.array)); return g;
}
// Foliage from packs: alpha-blended leaf cards become alpha-tested with coverage (sorted-free, crisp, cast shadows).
const _fol = new Map();
// Leaf cards keep their coverage in the small mip levels (alpha is raised with the mip level), so far canopies stay
// solid and do not crawl or flicker as the view moves; alpha-to-coverage then gives a soft, stable edge.
// Leaf and grass textures are sampled a little sharper than the GPU's own mip choice (much sharper through the scope),
// so canopies keep their leaf detail instead of smearing into soft patches. main.js sets the bias each frame.
export const LEAF_BIAS = { value: -0.25 };
// Baked grass atlases: per cell the clump's ortho span (the card width, metres in the bake) and its height inside the cell.
// short.webp: 2 x 4 cells of 1024 x 512 (6 green clumps, a mixed one, a dry straw one); tall.webp: 2 x 2 cells of 1024 x 1024.
const HD_SHORT = [[0.3297, 0.147], [0.3521, 0.169], [0.2961, 0.142], [0.3008, 0.145], [0.2921, 0.140], [0.2078, 0.100], [0.5416, 0.260], [0.3735, 0.180]];
const HD_TALL = [[0.3873, 0.372], [0.3849, 0.370], [0.361, 0.347], [0.3651, 0.351]];
function hdTufts(tex, cells, cols, rows, k, n, mix) {
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  const mat = new THREE.MeshStandardMaterial({ map: tex, side: THREE.DoubleSide, alphaTest: 0.38, roughness: 0.92, name: 'grass_hd' }); mat.userData.coverageMips = true;
  const cw = 1 / cols, ch = 1 / rows, out = [];
  const pick = j => { const r = ((j * 0.618034) % 1); const g = Math.min(cells.length, 6); // green cells first, then mixed, then dry
    if (cells.length > 6 && r > mix[0]) return r > mix[0] + mix[1] ? 7 : 6; return Math.floor(Math.random() * g); };
  for (let t = 0; t < n; t++) {
    const pos = [], uv = [], nor = [], idx = [];
    for (let q = 0; q < 3; q++) {
      const c = pick(t * 3 + q), [o, h] = cells[c], cellAsp = (cw * 2048) / (ch * 2048), W = o * k, H = o / cellAsp * k, y0 = -0.01 * h * k;
      const a = q * Math.PI / 3 + Math.random() * 0.3, ca = Math.cos(a), sa = Math.sin(a), u0 = (c % cols) * cw, v1 = 1 - Math.floor(c / cols) * ch, v0 = v1 - ch;
      const b = pos.length / 3;
      for (const [sx, sy] of [[-0.5, 0], [0.5, 0], [0.5, 1], [-0.5, 1]]) { pos.push(sx * W * ca, y0 + sy * H, sx * W * sa); nor.push(-sa, 0, ca); uv.push(u0 + (sx + 0.5) * cw, v0 + sy * ch); }
      idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); out.push(new THREE.Mesh(g, mat));
  }
  return out;
}
export function steadyAlpha(m, key) {
  // No alpha-to-coverage: nothing is multisampled (TAA replaced MSAA), so it smoothed nothing, and it kept three.js from writing
  // alpha 1 for these solid cards. Their soft edge alpha then read as TAA's "reactive" mask (taa.js), which shows the raw jittered
  // frame there: every leaf edge against the sky flickered in a 16-frame cycle (round 9, measured).
  m.alphaToCoverage = false;
  const prev = m.onBeforeCompile, prevKey = m.customProgramCacheKey?.bind(m);
  m.onBeforeCompile = (sh, r) => { prev?.(sh, r); if (!sh.fragmentShader.includes('#include <alphatest_fragment>') || !m.map) return;
    sh.uniforms.uLeafBias = LEAF_BIAS;
    // the sharper sampling only where a texel still covers about a pixel or more; far leaves keep the normal mip, so
    // sub-pixel leaf detail does not sparkle and flicker as the trees sway
    sh.fragmentShader = 'uniform float uLeafBias;\n' + sh.fragmentShader.replace('#include <map_fragment>', `
      vec2 tszL = vec2(textureSize(map, 0)); vec2 dxL = dFdx(vMapUv * tszL), dyL = dFdy(vMapUv * tszL);
      float lodL = 0.5 * log2(max(max(dot(dxL, dxL), dot(dyL, dyL)), 1e-8)), biasL = uLeafBias * (1.0 - smoothstep(0.0, 1.5, lodL));
      ` + THREE.ShaderChunk.map_fragment.replace('texture2D( map, vMapUv )', 'texture2D( map, vMapUv, biasL )'))
      .replace('#include <alphatest_fragment>', `
      { vec2 tsz = vec2(textureSize(map, 0)); vec2 dx = dFdx(vMapUv * tsz), dy = dFdy(vMapUv * tsz);
        float lod = 0.5 * log2(max(max(dot(dx, dx), dot(dy, dy)), 1e-8)); diffuseColor.a *= 1.0 + max(0.0, lod) * ${m.userData.coverageMips ? '0.0' : '0.28'}; }
      #include <alphatest_fragment>`)
      // leaf and grass cards are matte: against a low sun (the dusk Gorge looks into it) their grazing-angle specular turned
      // every crown edge and grass tuft into cream slabs whatever the leaf colour (R1 follow-up, measured: gone with it off)
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n reflectedLight.directSpecular *= 0.1; reflectedLight.indirectSpecular *= 0.35;'); };
  const base = prevKey ? prevKey() : ''; m.customProgramCacheKey = () => base + '|steady-' + key; m.needsUpdate = true; return m;
}
// Real bark on trunks and branches: a CC0 bark photo projected in world space (three planes blended by the normal), so it
// tiles at true scale on every tree whatever the model's UVs; crevices are darkened and the bark is matte.
const _bark = {};
function barkTex(name, kind) { const k = name + kind; if (_bark[k]) return _bark[k]; const t = new THREE.TextureLoader().load(`textures/${name}/${kind}.jpg`); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; if (kind === 'diff') t.colorSpace = THREE.SRGBColorSpace; return (_bark[k] = t); }
const isWood = m => !(m.alphaTest > 0 || m.transparent) && /^branches|material_0|bark|trunk/i.test(m.name || '') && !/^dead_tree/.test(m.name || ''); // the Poly Haven logs keep their own scanned bark
// a Poly Haven plant set: each top-level node is one variant (maxTris leaves out the heavy ones)
function kitOf(gl, maxTris = Infinity) { if (!gl) return []; gl.scene.updateMatrixWorld(true);
  return gl.scene.children.map(c => { const t = templateFrom(c), S = new THREE.Matrix4().compose(new THREE.Vector3(), c.quaternion, c.scale); t.box = new THREE.Box3(); // keep the node's own turn and scale (gazania is 0.07), drop its place in the set
    for (const p of t.parts) { p.matrix = S.clone().multiply(p.matrix); if (!p.geometry.boundingBox) p.geometry.computeBoundingBox(); t.box.union(p.geometry.boundingBox.clone().applyMatrix4(p.matrix)); } t.tris = t.parts.reduce((a, p) => a + (p.geometry.index ? p.geometry.index.count : p.geometry.attributes.position.count) / 3, 0); return t; }).filter(t => t.parts.length && t.tris <= maxTris).sort((a, b) => a.tris - b.tris); } // lightest first: a slice keeps the cheap variants
// R2 (T7, L2.3): crowns of one colour read as one dark mass. Each tree gets its own leaf tint, and a few flower: an instance
// colour above 2 marks a blossom colour (minus 2) laid on the lit outside of the crown in crownShade.
const LEAF_TINTS = [[1, 1, 1, 0.46], [1.1, 1.1, 0.78, 0.17], [0.97, 0.93, 0.68, 0.13], [0.78, 0.9, 0.8, 0.13], [1.16, 0.86, 0.66, 0.06]];
const BLOSSOM = [[3.0, 2.42, 2.12], [2.86, 2.5, 2.9], [3.0, 2.84, 2.22]]; // flame-of-the-forest orange, lilac, cassia yellow
function leafTint(blossom = 0) {
  if (Math.random() < blossom) return new THREE.Color(...BLOSSOM[Math.floor(Math.random() * BLOSSOM.length)]);
  let u = Math.random(), t = LEAF_TINTS[0]; for (const c of LEAF_TINTS) { if (u < c[3]) { t = c; break; } u -= c[3]; }
  const j = 1 + (Math.random() - 0.5) * 0.12; return new THREE.Color(t[0] * j, t[1] * j, t[2] * j);
}
function barkify(m, name = 'chinese_hackberry_bark', scale = 0.8, tint = [0.78, 0.74, 0.68]) {
  const tD = barkTex(name, 'diff'), tR = barkTex(name, 'rough');
  m.color.setRGB(1, 1, 1); m.roughness = 1; m.metalness = 0; m.normalMap = null;
  const prev = m.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => { prev?.(sh, r); sh.uniforms.tBarkD = { value: tD }; sh.uniforms.tBarkR = { value: tR };
    sh.vertexShader = 'varying vec3 vBW; varying vec3 vBN;\n' + sh.vertexShader.replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
      { mat4 bm = modelMatrix;
        #ifdef USE_INSTANCING
          bm = modelMatrix * instanceMatrix;
        #endif
        vBW = (bm * vec4(transformed, 1.0)).xyz; vBN = normalize(mat3(bm) * objectNormal); }`);
    sh.fragmentShader = 'uniform sampler2D tBarkD, tBarkR; varying vec3 vBW; varying vec3 vBN;\n' + sh.fragmentShader
      .replace('#include <map_fragment>', `
        vec3 bw = abs(normalize(vBN)); bw = pow(bw, vec3(4.0)); bw /= (bw.x + bw.y + bw.z);
        vec2 sx = vBW.zy * ${scale.toFixed(3)}, sy = vBW.xz * ${scale.toFixed(3)}, sz = vBW.xy * ${scale.toFixed(3)};
        vec3 bc = texture2D(tBarkD, sx).rgb * bw.x + texture2D(tBarkD, sy).rgb * bw.y + texture2D(tBarkD, sz).rgb * bw.z;
        float bl = dot(bc, vec3(0.333)); bc *= mix(0.6, 1.15, smoothstep(0.03, 0.25, bl)); // deep furrows read darker
        diffuseColor.rgb = bc * vec3(${tint.map(v => v.toFixed(3)).join(', ')});`)
      .replace('#include <roughnessmap_fragment>', `float roughnessFactor = roughness * (0.82 + 0.18 * (texture2D(tBarkR, sx).g * bw.x + texture2D(tBarkR, sy).g * bw.y + texture2D(tBarkR, sz).g * bw.z));`); };
  m.userData.key = 'bark-' + name + '|'; m.customProgramCacheKey = () => m.userData.key; m.needsUpdate = true; return m;
}
// smooth 0..1 patch noise for drifts of grass (cheap sum of sines, stable per map position)
// Ground sets per map (R2): litter under trees, soil in the open (soilK: how much of the open floor is bare soil), meadow under grass, rock.
const GROUND = {
  waterhole: { soilK: 0.45, soilTint: [0.72, 0.66, 0.6] },
  plains: { litter: 'dry_decay_leaves', meadow: 'sparse_grass', soilK: 1, soilTint: [0.8, 0.74, 0.67] },
  gorge: { litter: 'dry_decay_leaves', meadow: 'sparse_grass', soil: 'rocks_ground_05', rock: 'rocks_ground_05', soilK: 0.9, soilTint: [0.78, 0.74, 0.68], rockTint: [0.85, 0.8, 0.74] }, // pale scree: the black panther shows against it
  marsh: { soilK: 0.15, soilTint: [0.6, 0.56, 0.5] },
  hollow: { soilK: 0.35, soilTint: [0.7, 0.64, 0.58] },
};
const noiseP = (x, z) => 0.5 + 0.5 * Math.max(-1, Math.min(1, 0.55 * Math.sin(x * 0.045 + 1.3) * Math.cos(z * 0.052 - 0.7) + 0.35 * Math.sin(x * 0.11 + z * 0.083) + 0.25 * Math.sin(-x * 0.19 + z * 0.23 + 2.1)));
function foliage(m) {
  if (_fol.has(m)) return _fol.get(m);
  const n = m.clone(), leaf = m.transparent || m.alphaTest > 0;
  if (leaf && n.map) { n.transparent = false; n.alphaTest = 0.42; n.alphaToCoverage = true; n.depthWrite = true; n.side = THREE.DoubleSide; n.opacity = 1; }
  // the pack's leaf cards now carry tropical broadleaf clusters baked from Poly Haven island trees (tools/bake_leaves.py): olive in
  // the bake, lifted to a deep monsoon green here
  if (m.name === 'leaves_jt') n.color.multiply(new THREE.Color(1.0, 1.25, 0.86)); // the rebuilt trees' atlas: jacaranda clusters are already deep green
  else if (/^leaves/i.test(m.name)) n.color.multiply(new THREE.Color(0.92, 1.75, 0.74));
  else if (/^branches|material_0/i.test(m.name)) n.color.multiply(new THREE.Color(0.66, 0.58, 0.52));
  if (/BanyanTreeLeaves/i.test(m.name)) n.color.multiply(new THREE.Color(0.85, 0.92, 0.8));
  // bamboo: its leaves are yellow-green with no blue at all and turned cream-tan in low sun (a pale grey patch at range);
  // deeper and cooler, and the culms a darker olive
  if (m.name === 'Tree_1Mat') { n.color.multiply(new THREE.Color(0.42, 0.68, 1)); n.userData.blueLift = 0.36; }
  if (m.name === 'Tree_0Mat') n.color.multiply(new THREE.Color(0.6, 0.66, 0.5));
  n.roughness = Math.max(n.roughness ?? 1, 0.78); n.metalness = 0; if (n.normalMap && leaf) n.normalMap = null;
  if (leaf && n.map) steadyAlpha(n, 'fol');
  _fol.set(m, n); return n;
}
// Leaf cards lit as one rounded crown instead of flat cards: each leaf normal leans out from the crown's centre (and a little
// up), and leaves deep inside the crown or low in it are shaded (aCrown), so a tree reads as a mass of foliage with a lit
// top and a dark heart. Wood keeps its own normals. crownShade() is the matching material change (scatter adds it).
// one crowned template per kit tree for the whole session (map teardown keeps its geometry): the per-vertex work ran on every build
const _crowns = new Map();
function crowned(root, lean = 0.72) {
  const k = _crowns.get(root)?.[lean]; if (k) return k;
  const t = crownTemplate(templateFrom(root), lean); for (const p of t.parts) if (p.geometry.attributes.aCrown) p.geometry.userData.keep = true;
  (_crowns.get(root) || _crowns.set(root, {}).get(root))[lean] = t; return t;
}
function crownTemplate(tpl, lean = 0.72) {
  const isLeaf = p => p.material.alphaTest > 0 && !isWood(p.material);
  const box = new THREE.Box3();
  for (const p of tpl.parts) if (isLeaf(p)) { p.geometry.computeBoundingBox(); box.union(p.geometry.boundingBox.clone().applyMatrix4(p.matrix)); }
  if (box.isEmpty()) return tpl;
  const c = box.getCenter(new THREE.Vector3()), r = box.getSize(new THREE.Vector3()).multiplyScalar(0.5).max(new THREE.Vector3(0.01, 0.01, 0.01));
  c.y -= r.y * 0.12; // crowns are domed: the centre of the rounding sits a little low
  const e = new THREE.Vector3(), n = new THREE.Vector3(), o = new THREE.Vector3(), pt = new THREE.Vector3();
  // the geometry stays in its own space (the wind sways by its own height; baking the part matrix in made trees swing ~20x too
  // far): positions are measured in the template's space, and the crown normal is brought back into the part's own space
  const parts = tpl.parts.map(p => {
    if (!isLeaf(p)) return p;
    const g = floatGeo(p.geometry), M = p.matrix, back = new THREE.Matrix3().setFromMatrix4(M).transpose(); // template -> own space for normals
    const P = g.attributes.position, Nn = g.attributes.normal, occ = new Float32Array(P.count);
    for (let i = 0; i < P.count; i++) {
      pt.set(P.getX(i), P.getY(i), P.getZ(i)).applyMatrix4(M);
      e.set((pt.x - c.x) / r.x, (pt.y - c.y) / r.y, (pt.z - c.z) / r.z);
      const d = e.length(); n.set(e.x / r.x, e.y / r.y + 0.35 / r.y, e.z / r.z).applyMatrix3(back).normalize(); // outward on the crown ellipsoid, leaning up
      if (Nn) { o.set(Nn.getX(i), Nn.getY(i), Nn.getZ(i)).normalize(); if (o.dot(n) < 0) o.negate(); o.lerp(n, lean).normalize(); Nn.setXYZ(i, o.x, o.y, o.z); }
      occ[i] = (0.5 + 0.5 * THREE.MathUtils.smoothstep(d, 0.2, 0.95)) * (0.72 + 0.28 * THREE.MathUtils.smoothstep(e.y, -0.7, 0.5));
    }
    g.setAttribute('aCrown', new THREE.BufferAttribute(occ, 1));
    return { geometry: g, material: p.material, matrix: M };
  });
  return { parts, box: tpl.box };
}
function crownShade(m) {
  const prev = m.onBeforeCompile, prevKey = m.customProgramCacheKey?.bind(m);
  m.onBeforeCompile = (sh, r) => { prev?.(sh, r);
    sh.vertexShader = 'attribute float aCrown;\nvarying float vCrown;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvCrown = aCrown;');
    sh.fragmentShader = 'varying float vCrown;\n' + sh.fragmentShader
      .replace('#include <color_fragment>', '#include <color_fragment>\n#ifdef USE_COLOR\nif (vColor.r > 1.9) { diffuseColor.rgb /= vColor.rgb; float bl = smoothstep(0.8, 0.95, vCrown);\n#ifdef USE_MAP\nbl *= step(0.45, fract(sin(dot(floor(vMapUv * 7.0), vec2(12.9898, 78.233))) * 43758.5453));\n#endif\ndiffuseColor.rgb = mix(diffuseColor.rgb, (vColor.rgb - 2.0) * (0.22 + 1.4 * dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11))), bl); }\n#endif\ndiffuseColor.rgb *= vCrown;' + (m.userData.blueLift ? `\ndiffuseColor.b = max(diffuseColor.b, diffuseColor.g * ${m.userData.blueLift.toFixed(2)});` : ''))
      // both faces of a card take the crown's outward normal (three.js flips it on the back face of double-sided leaves)
      .replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('normal *= faceDirection;', ''));
  };
  const base = prevKey ? prevKey() : ''; m.customProgramCacheKey = () => base + '|crown' + (m.userData.blueLift || ''); m.needsUpdate = true; return m;
}
// A lighter far version of a plant: keep a share of the leaf cards (each card stays whole), drop thin vines.
function thinTemplate(tpl, keep) {
  const parts = [];
  for (const p of tpl.parts) {
    if (/vine/i.test(p.material.name)) continue;
    const g = p.geometry; if (!(p.material.alphaTest > 0) || !g.index) { parts.push(p); continue; }
    const idx = g.index.array, out = [];
    for (let t = 0; t < idx.length / 3; t++) { const card = t >> 1; if (((card * 2654435761) >>> 0) / 4294967296 < keep) out.push(idx[t * 3], idx[t * 3 + 1], idx[t * 3 + 2]); }
    const ng = g.clone(); ng.userData = {}; /* a per-map copy: disposed at teardown even when its source is kept */ ng.setIndex(out); parts.push({ geometry: ng, material: p.material, matrix: p.matrix });
  }
  return { parts, box: tpl.box };
}

// Split instances into 80 m cells so each cell is frustum-culled (main view and shadow pass).
function chunked(group, geometry, material, matrices, { cast = true, receive = true, cell = 120, colors = null, kind = '', layer = 0, refl = false } = {}) {
  const cells = new Map(), v = new THREE.Vector3();
  matrices.forEach((m, i) => { v.setFromMatrixPosition(m); const k = Math.floor(v.x / cell) + ',' + Math.floor(v.z / cell); (cells.get(k) || cells.set(k, []).get(k)).push(i); });
  for (const idx of cells.values()) {
    const im = new THREE.InstancedMesh(geometry, material, idx.length);
    idx.forEach((j, n) => { im.setMatrixAt(n, matrices[j]); if (colors) im.setColorAt(n, colors[j]); });
    im.castShadow = cast; im.receiveShadow = receive; im.userData.kind = kind; if (layer) im.layers.set(layer); if (refl) im.layers.enable(LAYER_REFL); im.computeBoundingSphere(); im.computeBoundingBox?.(); group.add(im);
  }
}

const _kits = new WeakMap(), _imps = new WeakMap();
export class World {
  constructor(engine, models, density = 1) {
    this.D = density; this.engine = engine; this.models = models; this.trees = []; this.reflTrees = []; this.map = MAP; this.mapIdx = MAPS.indexOf(MAP); this.ownTex = []; this.seeZoom = { value: 1 }; /* scope zoom, so detail fades by seen distance */
    this.soakU = { value: 0 }; this.canopyU = { value: null }; this.V = k => this.map.veg[k] ?? 1; const F = this.map.floor; this.hx = F.hx; this.z1 = F.z1;
    this.scene = new THREE.Group(); engine.scene.add(this.scene); // everything this map builds hangs off one root, so the next map can drop it whole
    this.group = new THREE.Group(); this.scene.add(this.group);
    engine.camera.layers.enable(LAYER_SMALL); engine.camera.layers.enable(LAYER_VIEW); engine.sun.shadow.camera.layers.enable(LAYER_SMALL);
    this.buildTerrain(); this.buildGrass(); this.buildJungle(); this.buildCanopy(); if (this.map.pond) this.buildWater(); this.buildRuins(); this.buildHide(); this.buildFar();
    this.buildMist(); this.buildBirds(); this.buildRain(); this.buildFireflies(); this.buildMotes();
    this.life = new Life(this);
  }
  // Free this map's GPU memory: geometries, materials, its own textures and render targets. Cached impostors and
  // pack materials are kept for the next map (a disposed shared material just compiles again when next drawn).
  dispose() {
    this.engine.scene.remove(this.scene);
    const geos = new Set(), mats = new Set();
    this.scene.traverse(o => { if (o.isInstancedMesh) o.dispose(); if (o.geometry && !o.geometry.userData.keep) geos.add(o.geometry); for (const m of [].concat(o.material || [])) if (!m.userData.keep) mats.add(m); });
    geos.forEach(g => g.dispose()); mats.forEach(m => m.dispose()); this.ownTex.forEach(t => t.dispose());
    this.reflRT?.dispose(); if (this.onResize) removeEventListener('resize', this.onResize);
    this.trees = []; this.reflTrees = [];
  }
  // The tree pack split into single trees, plus the banyan; each a group of meshes standing in their pack positions.
  treeKit() {
    if (this._kit) return this._kit;
    if (_kits.has(this.models)) return (this._kit = _kits.get(this.models));
    const grab = (scene, re) => { scene.updateMatrixWorld(true); const g = new THREE.Group(); scene.traverse(o => { if (o.isMesh && re.test(o.name)) { const c = new THREE.Mesh(o.geometry, foliage(o.material)); c.applyMatrix4(o.matrixWorld); g.add(c); } }); return g; };
    const T = this.models.trees.scene, J = this.models.jtrees?.scene, kit = {};
    kit.bush = grab(T, /Bush006/);
    // the canopy trees: Poly Haven trees (CC0) rebuilt in Blender with their real trunks and branches and leaf cards
    // baked from their own leaves (tools/blender/build_trees.py; R1 follow-up: the pack trees read as cotton balls)
    if (J) for (const [k, re] of Object.entries({ large: /^JT_jac_/, large1: /^JT_isl2_/, large9: /^JT_isl1_/, med2: /^JT_slim_/, med10: /^JT_isl1_/, med11: /^JT_isl2_/ })) kit[k] = grab(J, re);
    else for (const [k, re] of Object.entries({ large: /EZTree0Large_/, med10: /Medium010/, med11: /Medium011/, large1: /Large001/, large9: /Large009/, med2: /Medium002/ })) kit[k] = grab(T, re);
    kit.banyan = grab(this.models.banyan.scene, /./); kit.bamboo = grab(this.models.bamboo.scene, /./);
    _kits.set(this.models, kit); return this._kit = kit;
  }
  // Several pieces from a pack merged into one clump at the origin (one geometry per material).
  clump(meshes, n, rad, scale, { up = 0 } = {}) {
    const byMat = new Map();
    for (let i = 0; i < n; i++) {
      const pick = meshes[Math.floor(Math.random() * meshes.length)], list = Array.isArray(pick) ? pick : [pick];
      const s = rand(...scale), sy = s * rand(0.85, 1.2), ry = Math.random() * 6.283, a = Math.random() * 6.283, r = Math.sqrt(Math.random()) * rad;
      let base = null;
      for (const o of list) { o.updateWorldMatrix(true, false); const g = floatGeo(o.geometry, ['position', 'normal', 'uv']); g.applyMatrix4(o.matrixWorld); g.computeBoundingBox(); if (!base) { const b = g.boundingBox, c = b.getCenter(new THREE.Vector3()); base = [c.x, b.min.y, c.z]; }
        g.translate(-base[0], -base[1], -base[2]); g.scale(s, sy, s); g.rotateY(ry); g.translate(Math.cos(a) * r, 0, Math.sin(a) * r);
        if (up) { const nn = g.attributes.normal, v = new THREE.Vector3(); for (let k = 0; k < nn.count; k++) { v.set(nn.getX(k) * (1 - up), 1, nn.getZ(k) * (1 - up)).normalize(); nn.setXYZ(k, v.x, v.y, v.z); } }
        (byMat.get(o.material) || byMat.set(o.material, []).get(o.material)).push(g); }
    }
    return [...byMat].map(([material, geos]) => ({ geometry: mergeGeometries(geos), material }));
  }
  // A baked atlas with its own coverage-preserving mip chain (tools/blender/mips.py): 2048 down to 1, one file a level.
  mipTex(name) {
    const t = new THREE.Texture(); t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = false; t.minFilter = THREE.LinearMipmapLinearFilter;
    t.anisotropy = this.engine.renderer.capabilities.getMaxAnisotropy(); t.userData.coverageMips = true; this.ownTex.push(t);
    const L = new THREE.ImageLoader();
    Promise.all([...Array(12).keys()].map(i => L.loadAsync(`textures/grass_hd/${name}_${i}.webp`))).then(imgs => { t.image = imgs[0]; t.mipmaps = imgs; t.needsUpdate = true; });
    return t;
  }
  tex(path, srgb, rep) {
    const t = new THREE.TextureLoader().load(path); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = this.engine.renderer.capabilities.getMaxAnisotropy();
    if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.repeat.set(rep, rep); this.ownTex.push(t); return t;
  }
  buildTerrain() {
    const SIZE = 1100, SEG = this.D >= 0.9 ? 440 : 300, N = SEG + 1, X0 = -SIZE / 2, Z0 = 230 - SIZE / 2, cs = SIZE / SEG;
    const g = new THREE.PlaneGeometry(SIZE, SIZE, SEG, SEG); g.rotateX(-Math.PI / 2); g.translate(0, 0, 230);
    const p = g.attributes.position, hs = new Float32Array(p.count);
    for (let i = 0; i < p.count; i++) { const h = heightAt(p.getX(i), p.getZ(i)); p.setY(i, h); hs[i] = h; }
    g.computeVertexNormals();
    groundAt = (x, z) => { // same triangles as PlaneGeometry: (a, b, d) and (b, c, d) per cell
      const fx = (x - X0) / cs, fz = (z - Z0) / cs, ix = Math.floor(fx), iz = Math.floor(fz);
      if (ix < 0 || iz < 0 || ix >= SEG || iz >= SEG) return heightAt(x, z);
      const u = fx - ix, v = fz - iz, ha = hs[iz * N + ix], hb = hs[(iz + 1) * N + ix], hc = hs[(iz + 1) * N + ix + 1], hd = hs[iz * N + ix + 1];
      return u + v <= 1 ? ha + (hd - ha) * u + (hb - ha) * v : hc + (hb - hc) * (1 - u) + (hd - hc) * (1 - v);
    };
    // per-vertex layer weights: r variation, g river bank, b rock on slopes, a meadow grass
    const spots = [{ x: 0, z: 13, r: 24 }, ...Object.values(ZONES).map(z => ({ x: z.x, z: z.z, r: z.r * 1.5 }))];
    const nrm = g.attributes.normal, col = new Float32Array(p.count * 4), HX = this.hx, Z1 = this.z1, RK = this.map.rockK || 1, bankAt = CUR.bank;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i);
      const meadow = smooth(30, 70, z) * (1 - smooth(HX - 20, HX + 60, Math.abs(x))) * (1 - smooth(Z1, Z1 + 80, z));
      const bank = Math.max(1 - smooth(0.5, 8, pondD(x, z)), bankAt ? bankAt(x, z) : 0); // a narrow muddy shore round the water (or a dry sandy bed)
      let spot = 0; for (const sp of spots) spot = Math.max(spot, 1 - smooth(sp.r * 0.8, sp.r * 1.6, Math.hypot(x - sp.x, z - sp.z)));
      const open = Math.max(smooth(15, 45, z) * (1 - smooth(HX - 30, HX + 25, Math.abs(x))) * (1 - smooth(Z1 - 5, Z1 + 45, z)), spot); // forest floor outside the open valley lies in canopy shade
      const v = (0.86 + 0.14 * Math.sin(x * 0.21 + Math.sin(z * 0.13) * 2.0) * Math.cos(z * 0.17)) * (0.42 + 0.58 * Math.max(open, bank));
      const grassy = Math.min(1, Math.max(meadow * (0.2 + 0.8 * smooth(0.28, 0.62, noiseP(x * 1.7, z * 1.7))), spot * 0.9)) * (1 - bank * 0.92); // R2: the sward lies where the grass drifts are, so tufts grow from grassy ground, not dotted on bare soil
      const rock = Math.min(1, smooth(0.03, 0.1, 1 - nrm.getY(i)) * (0.5 + 0.5 * Math.sin(x * 0.07 + z * 0.05)) * RK) * (1 - bank);
      col.set([v, bank, rock, grassy], i * 4);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 4));
    // R2 "flat, uniform textures", "repetitive ground": each map has its own ground set (a shader may read only 16 textures on a Mac, so
    // the layers are swapped per map, not stacked): leaf litter under the trees, bare soil in the open (by the canopy cover map), a meadow
    // under the grass, mud and sand banks, rock on slopes (pale scree in the gorge). Every layer is read twice, turned, to break the tiling.
    const G = { litter: 'forest_leaves_02', soil: 'red_laterite_soil_stones', meadow: 'grass_ground', rock: 'mossy_rock', soilK: 0.5, soilTint: [0.9, 0.86, 0.8], ...GROUND[this.map.id] };
    const L = 'textures/' + G.litter + '/', T = n => this.tex('textures/' + n, n.includes('diff'), 1);
    const mat = new THREE.MeshStandardMaterial({ map: this.tex(L + 'diff.jpg', true, 260), normalMap: this.tex(L + 'nor_gl.jpg', false, 260), roughness: 1, vertexColors: true, normalScale: new THREE.Vector2(1.6, 1.6) }); /* stronger relief: low sun picks out the litter */
    const U = { tGrass: T(G.meadow + '/diff.jpg'), tGrassN: T(G.meadow + '/nor_gl.jpg'), tBank: T('brown_mud_leaves_01/diff.jpg'), tBankN: T('brown_mud_leaves_01/nor_gl.jpg'), tRock: T(G.rock + '/diff.jpg'), tRockN: T(G.rock + '/nor_gl.jpg'), tMacro: T('aerial_grass_rock/diff.jpg'), tSoil: T(G.soil + '/diff.jpg'), tSoilN: T(G.soil + '/nor_gl.jpg') };
    mat.onBeforeCompile = sh => { // splat: leaf litter, meadow grass (two scales against tiling), muddy rocky banks, mossy rock on slopes, a large aerial texture for variation, wet edges by the water
      for (const [k, t] of Object.entries(U)) sh.uniforms[k] = { value: t }; sh.uniforms.uSeeZoom = this.seeZoom; sh.uniforms.tCanopy = this.canopyU;
      const dry = this.map.dry || 0; sh.uniforms.uGTint = { value: new THREE.Vector3(0.84 + 0.2 * dry, 1.05 - 0.1 * dry, 0.63 - 0.12 * dry) }; sh.uniforms.uFarG = { value: new THREE.Vector3(0.075 + 0.05 * dry, 0.105 - 0.005 * dry, 0.032) }; sh.uniforms.uWet = { value: this.map.pond ? 1 : 0 }; sh.uniforms.uSoak = this.soakU; sh.uniforms.uSoilK = { value: G.soilK }; sh.uniforms.uTDbg = this.tDbg ||= { value: 0 }; sh.uniforms.uSoilT = { value: new THREE.Vector3(...G.soilTint) }; sh.uniforms.uRockT = { value: new THREE.Vector3(...(G.rockTint || [1, 1, 1])) };
      sh.vertexShader = 'varying vec3 vTW; varying vec3 vTN;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\nvTW = (modelMatrix * vec4(transformed, 1.0)).xyz; vTN = normalize(mat3(modelMatrix) * objectNormal);');
      sh.fragmentShader = 'varying vec3 vTW; varying vec3 vTN;\nuniform vec3 uGTint, uFarG, uSoilT, uRockT; uniform float uWet, uSeeZoom, uSoak, uSoilK, uTDbg; uniform sampler2D tCanopy;\nfloat th21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }\nfloat tn2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(th21(i), th21(i + vec2(1, 0)), f.x), mix(th21(i + vec2(0, 1)), th21(i + vec2(1, 1)), f.x), f.y); }\nvec4 tx2(sampler2D t, vec2 uv) { float k = smoothstep(0.32, 0.68, tn2(uv * 0.21 + 3.7)); vec4 a = texture2D(t, uv), b = texture2D(t, mat2(0.8, -0.6, 0.6, 0.8) * uv * 0.77 + 0.31); return mix(a, b, k); }\nfloat gFk; vec4 txf(sampler2D t, vec2 uv) { vec4 a = gFk < 0.99 ? tx2(t, uv) : vec4(0.0), b = gFk > 0.01 ? tx2(t, uv * 0.22 + 0.5) : vec4(0.0); return mix(a, b, gFk); }\nvec3 capHi(vec3 c) { float l = dot(c, vec3(0.3, 0.59, 0.11)); return c * mix(1.0, min(1.0, 0.42 / max(l, 1e-3)), gFk * 0.75); } /* far away the scree pale stones grew into long pale dashes on the walls (R2) */\nuniform sampler2D ' + Object.keys(U).join(', ') + ';\n' + sh.fragmentShader
        .replace('#include <map_fragment>', `
          vec2 wuv = vec2(vTW.x, -vTW.z);
          gFk = smoothstep(22.0, 85.0, length(vTW - cameraPosition) / uSeeZoom); // far away each layer is read at a 4.5x larger scale: its 3-4 m tile repeated into a lattice across slopes (R2)
          // steep walls take a side projection: projected from above, the litter and rock smeared into stripes down the
          // Gorge's slopes (R1 follow-up)
          vec3 tN = normalize(vTN); float stp = smoothstep(0.42, 0.75, 1.0 - abs(tN.y)); vec2 suv = abs(tN.x) > abs(tN.z) ? vec2(vTW.z, vTW.y) : vec2(vTW.x, vTW.y);
          float wBank = vColor.g, wRock = vColor.b, wGrass = vColor.a, vari = vColor.r;
          vec3 macro = texture2D(tMacro, wuv / 170.0).rgb; float mL = dot(macro, vec3(0.333));
          float wLit = max(0.0, 1.0 - wGrass - wBank), wSum = max(wLit + wGrass + wBank, 1e-3);
          vec3 tcol = vec3(0.0);
          float cv = texture2D(tCanopy, vec2(vTW.x - ${X0.toFixed(1)}, vTW.z - ${Z0.toFixed(1)}) / ${SIZE.toFixed(1)}).r; // canopy cover: litter under trees, soil in the open
          float soilK = uSoilK * (1.0 - smoothstep(0.12, 0.5, cv)) * smoothstep(0.25, 0.6, tn2(wuv * 0.035) * 0.7 + tn2(wuv * 0.12) * 0.3 + 0.12);
          soilK = max(soilK, max(uSoilK, 0.5) * smoothstep(0.06, 0.24, 1.0 - abs(tN.y))); // leaf litter does not stay on a slope: bare soil or scree there (its tile also streaked into scales)
          if (wLit > 0.01) { vec3 cL = txf(map, wuv / 4.2).rgb; if (soilK > 0.01) { float sw = smoothstep(0.2, 0.36, 1.0 - abs(tN.y)); vec3 cSo = sw < 0.99 ? txf(tSoil, wuv / 2.7).rgb : vec3(0.0); if (sw > 0.01) cSo = mix(cSo, txf(tSoil, suv / 3.2).rgb, sw); cL = mix(cL, capHi(cSo) * uSoilT, soilK); } /* side projection from a gentler slope: projected from above, its stones stretched 2.4x downhill */ else if (stp > 0.01) cL = mix(cL, texture2D(map, suv / 4.2).rgb, stp); tcol += cL * wLit; }   // layers with no weight here are not sampled at all
          if (wGrass > 0.01) { vec3 cG = txf(tGrass, wuv / 3.4).rgb; float tm = smoothstep(0.3, 0.7, mL + 0.2 * sin(wuv.x * 0.043 + wuv.y * 0.031));
            if (tm > 0.01) cG = mix(cG, texture2D(tGrass, mat2(0.8, -0.6, 0.6, 0.8) * wuv / 8.9).rgb, tm);
            tcol += cG * uGTint * wGrass; }
          if (wBank > 0.01) tcol += txf(tBank, wuv / 2.6).rgb * vec3(0.62, 0.58, 0.5) * wBank;
          tcol /= wSum;
          if (wRock > 0.01) { vec3 cR = mix(txf(tRock, wuv / 7.0).rgb, texture2D(tRock, mat2(0.6, -0.8, 0.8, 0.6) * wuv / 23.0).rgb, 0.4); if (stp > 0.01) { vec3 cS = mix(txf(tRock, suv / 15.0).rgb, texture2D(tRock, mat2(0.8, -0.6, 0.6, 0.8) * suv / 43.0 + 0.37).rgb, 0.5); cS = mix(cS, txf(map, suv / 5.0).rgb * 0.9, smoothstep(0.35, 0.75, tn2(suv * 0.06))); cR = mix(cR, cS, stp); } // walls: larger scales and patches of litter, so the tile does not read as a pattern
            cR = capHi(cR) * uRockT; cR *= mix(0.68, 1.18, tn2(vec2(wuv.x * 0.05 + wuv.y * 0.03, vTW.y * 0.55))) * mix(0.8, 1.1, tn2(wuv * 0.21)); // strata and broken faces on the walls
            tcol = mix(tcol, cR, wRock); }
          tcol *= (0.72 + 0.56 * mL) * vari;
          // break-up that survives distance and the scope: damp and dry patches, then small stones, twigs and dark litter
          float seeD = length(vTW - cameraPosition) / uSeeZoom;
          vec2 nuv = stp > 0.5 ? suv : wuv; // the break-up noise too, or its specks stretch into dashes down a steep wall
          float pn = tn2(nuv * 0.45) * 0.6 + tn2(nuv * 1.3) * 0.4, dn = tn2(nuv * 3.7);
          tcol *= mix(0.78, 1.14, pn) * mix(0.9, 1.07, dn);
          // specks and pale stones: on a turned, warped lattice and only up close (one dot per noise cell read as a waffle grid in the scope, R2)
          vec2 nuvR = mat2(0.82, -0.57, 0.57, 0.82) * nuv + 0.35 * vec2(tn2(nuv * 0.7), tn2(nuv * 0.7 + 5.2)); float nearK = 1.0 - smoothstep(18.0, 55.0, seeD);
          float speck = smoothstep(0.82, 0.9, tn2(nuvR * 9.0 + 3.1)) * (1.0 - wGrass * 0.6) * nearK, pale = smoothstep(0.86, 0.93, tn2(nuvR * 6.3 + 7.7)) * (1.0 - wGrass) * nearK;
          tcol = mix(tcol, tcol * 0.45, speck * 0.8) + vec3(0.05, 0.045, 0.035) * pale;
          // far meadow: the grass cover the eye can no longer resolve as blades still reads as a green-gold sward (by seen distance, so the scope keeps the detail)
          float farG = smoothstep(35.0, 170.0, seeD) * wGrass * (1.0 - wBank);
          tcol = mix(tcol, uFarG * (0.75 + 0.5 * mL) * (0.85 + 0.3 * sin(wuv.x * 0.02 + wuv.y * 0.017)) * vari, farG * 0.6);
          float wet = (1.0 - smoothstep(${WATER_Y.toFixed(2)} + 0.05, ${WATER_Y.toFixed(2)} + 1.0, vTW.y)) * uWet;
          // reviewer R1 "swamp, marsh": soaked ground in the rains (and always on the marsh): darker, with a wet sheen, standing
          // puddles on flat low ground that mirror the sky, and dark mud round each one
          float flatG = normalize(cross(dFdx(vTW), dFdy(vTW))).y, lowG = 1.0 - smoothstep(${WATER_Y.toFixed(2)} + 0.6, ${WATER_Y.toFixed(2)} + 6.0, vTW.y);
          float pnz = tn2(wuv * 0.085) * 0.6 + tn2(wuv * 0.29 + 4.1) * 0.3 + tn2(wuv * 1.7) * 0.1 + lowG * 0.12;
          float pudOK = uSoak * smoothstep(0.985, 0.997, abs(flatG)) * (1.0 - wRock) * (1.0 - wet);
          float pud = smoothstep(0.66, 0.69, pnz) * pudOK, mudR = smoothstep(0.58, 0.66, pnz) * pudOK * (1.0 - pud);
          wet = max(wet, uSoak * 0.55 + mudR * 0.45);
          diffuseColor.rgb = tcol * (1.0 - wet * 0.42) * (1.0 - mudR * 0.3);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.018, 0.022, 0.016), pud);
          // the river bed under the water: silt-stained, greener and darker with depth
          float under = uWet - uWet * smoothstep(${(WATER_Y - 0.9).toFixed(2)}, ${(WATER_Y + 0.02).toFixed(2)}, vTW.y);
          diffuseColor.rgb *= mix(vec3(1.0), vec3(0.55, 0.6, 0.42), under);
          if ((uTDbg > 0.5 && uTDbg < 1.5) || uTDbg > 2.5) diffuseColor.rgb = vec3(0.5);`)
        .replace('#include <color_fragment>', '')
        .replace('#include <normal_fragment_maps>', THREE.ShaderChunk.normal_fragment_maps).replace('vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;', `vec3 mapN = vec3(0.0);
          if (wLit > 0.01) mapN += mix(txf(normalMap, wuv / 4.2).xyz, stp > 0.5 ? txf(tSoilN, suv / 3.2).xyz : txf(tSoilN, wuv / 2.7).xyz, soilK) * wLit;
          if (wGrass > 0.01) mapN += txf(tGrassN, wuv / 3.4).xyz * wGrass;
          if (wBank > 0.01) mapN += txf(tBankN, wuv / 3.0).xyz * wBank;
          mapN /= wSum; if (wRock > 0.01) mapN = mix(mapN, stp > 0.5 ? txf(tRockN, suv / 15.0).xyz : txf(tRockN, wuv / 7.0).xyz, wRock);
          mapN = mix(mapN, vec3(0.5, 0.5, 1.0), max(stp * 0.8, smoothstep(0.1, 0.42, 1.0 - abs(tN.y)) * 0.85) + gFk * 0.4 * (1.0 - stp)); // projected from above it streaks down sloping walls: the low sun drew it as hatching and long pale dashes (R2). Far away the 4.5x tile makes bumps too big to be real.
          mapN = mapN * 2.0 - 1.0; if (uTDbg > 1.5) mapN = vec3(0.0, 0.0, 1.0);`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = max(mix(roughnessFactor, 0.85, wGrass), 0.72) * roughness; roughnessFactor = mix(roughnessFactor, 0.3, wet * 0.75); roughnessFactor = mix(roughnessFactor, 0.03, pud);')
        .replace('#include <emissivemap_fragment>', 'normal = normalize(mix(normal, normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz), pud)); // puddles lie flat\n#include <emissivemap_fragment>')
        // R2 depth: under the crowns the sky is hidden, so the ground there gets less sky light (canopy cover map, see buildCanopy)
        .replace('#include <aomap_fragment>', `#include <aomap_fragment>\n{ float cAO = 1.0 - 0.6 * cv; reflectedLight.indirectDiffuse *= cAO; reflectedLight.indirectSpecular *= cAO; }`);
    };
    mat.customProgramCacheKey = () => 'terrain-splat';
    this.terrainMat = mat; this.canopyBox = [X0, Z0, SIZE];
    const t = new THREE.Mesh(g, mat); t.receiveShadow = true; t.layers.enable(LAYER_REFL); this.group.add(t); this.terrain = t;
  }
  // The waterhole: still water that mirrors the forest, a faint breeze ripple, a darker deep middle, the bed showing
  // through at the edge, and a soft wet line at the shore. A fan of rings out from the middle to just past the edge.
  buildWater() {
    const pos = [], dep = [], idx = [], NA = 160, NR = 22, c = new THREE.Vector3(POND.x, 0, POND.z + 2);
    for (let i = 0; i <= NA; i++) { const th = i / NA * Math.PI * 2, e = pondPoint(th, 3.5);
      for (let j = 0; j <= NR; j++) { const u = Math.pow(j / NR, 0.7), x = c.x + (e.x - c.x) * u, z = c.z + (e.z - c.z) * u; pos.push(x, -z, 0); dep.push(Math.max(-1, Math.min(4, WATER_Y - groundAt(x, z)))); }
      if (i) { const a0 = (i - 1) * (NR + 1), b0 = i * (NR + 1); for (let j = 0; j < NR; j++) idx.push(a0 + j, b0 + j, a0 + j + 1, a0 + j + 1, b0 + j, b0 + j + 1); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('depth', new THREE.Float32BufferAttribute(dep, 1)); g.setIndex(idx); g.computeVertexNormals();
    const nTex = new THREE.TextureLoader().load('textures/water/normals.jpg'); this.ownTex.push(nTex); nTex.wrapS = nTex.wrapT = THREE.RepeatWrapping;
    const useRefl = this.D >= 0.3, mat = new THREE.MeshStandardMaterial({ roughness: 0.05, metalness: 0, transparent: true, side: THREE.DoubleSide, envMapIntensity: useRefl ? 0.0 : 1.0 });
    let mesh, refl = null;
    if (useRefl) {
      const rs = () => Math.min(devicePixelRatio || 1, 2) * (this.D >= 0.9 ? 0.85 : 0.7), w = () => Math.max(256, Math.round(innerWidth * rs())), h = () => Math.max(144, Math.round(innerHeight * rs())); // R1 water "definition": was half the CSS size (a quarter on Retina)
      mesh = refl = new Reflector(g, { textureWidth: w(), textureHeight: h(), clipBias: 0.003, multisample: 0 });
      const tm = refl.material.uniforms.textureMatrix.value, rt = refl.getRenderTarget(), getCam = refl.getReflectionCamera.bind(refl);
      refl.getReflectionCamera = cam => { const rc = getCam(cam); rc.layers.set(LAYER_REFL); return rc; }; // the mirror draws only terrain, ridges and tree stand-ins: a few dozen draws
      refl.material.dispose(); refl.material = mat; this.reflRT = rt;
      const draw = refl.onBeforeRender; refl.onBeforeRender = (r, sc, cm, ...rest) => { const f = sc.fog, d0 = f?.density; if (f) f.density = d0 * 0.15;
        if (cm.reversedDepth) { // the mirror's clip-plane maths (three's Reflector) is written for the usual depth: hand it the usual projection, then turn its result into reversed depth just before it draws
          const pe = cm.projectionMatrix.elements, keep = pe.slice(), rr = r.render;
          pe[2] = pe[3] - 2 * pe[2]; pe[6] = pe[7] - 2 * pe[6]; pe[10] = pe[11] - 2 * pe[10]; pe[14] = pe[15] - 2 * pe[14];
          r.render = (s, c) => { const e = c.projectionMatrix.elements; e[2] = (e[3] - e[2]) / 2; e[6] = (e[7] - e[6]) / 2; e[10] = (e[11] - e[10]) / 2; e[14] = (e[15] - e[14]) / 2; c._reversedDepth = true; rr.call(r, s, c); };
          try { draw.call(refl, r, sc, cm, ...rest); } finally { r.render = rr; cm.projectionMatrix.fromArray(keep); }
        } else draw.call(refl, r, sc, cm, ...rest);
        if (f) f.density = d0; }; // the mirror camera sits under the water, deep in the height fog
      this.onResize = () => rt.setSize(w(), h()); addEventListener('resize', this.onResize);
      mat.userData.u = { tRefl: { value: rt.texture }, textureMatrix: { value: tm } };
    } else mesh = new THREE.Mesh(g, mat);
    this.waterTint = { value: new THREE.Color(0.075, 0.07, 0.045) };
    // live water: wave time runs faster in wind, waves travel with the wind, rain rings the surface, scope keeps fine ripples
    this.waterU = { uWT: { value: 0 }, uWDir: { value: new THREE.Vector2(1, 0) }, uWStr: { value: 0.3 }, uRain: { value: 0 }, uZoom: { value: 1 } };
    mat.onBeforeCompile = sh => {
      sh.uniforms.uTime = wind; sh.uniforms.tWaterN = { value: nTex }; sh.uniforms.uTint = this.waterTint; Object.assign(sh.uniforms, this.waterU);
      if (useRefl) Object.assign(sh.uniforms, mat.userData.u);
      sh.vertexShader = (useRefl ? '#define USE_REFL\nuniform mat4 textureMatrix; varying vec4 vReflUv;\n' : '') + 'attribute float depth; varying float vDepth; varying vec3 vWPos;\n' + sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
        vDepth = depth; vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        #ifdef USE_REFL
          vReflUv = textureMatrix * vec4(transformed, 1.0);
        #endif`);
      sh.fragmentShader = (useRefl ? '#define USE_REFL\nuniform sampler2D tRefl; varying vec4 vReflUv;\n' : '') + `uniform float uTime, uWT, uWStr, uRain, uZoom; uniform vec2 uWDir; uniform sampler2D tWaterN; uniform vec3 uTint; varying float vDepth; varying vec3 vWPos;
        float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float vnoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
        float gLace = 0.0; vec3 gWn = vec3(0.0, 1.0, 0.0);
        // raindrop rings: four jittered grids of drops (one or two a metre each), each ring expanding to ~35 cm and fading. Returns the normal
        // offset in xy and, in z, a signed light term: the crest facing the camera catches the sky, the trough behind it goes dark (plus the
        // bright point of the drop landing), so the rings read even under a flat grey sky where the tilt alone changes little.
        vec3 rainN(vec2 p, float t) {
          vec3 n = vec3(0.0);
          for (int k = 0; k < 4; k++) {
            vec2 q = p * (1.15 + float(k) * 0.3) + vec2(float(k) * 3.7, float(k) * 1.9); vec2 id = floor(q), f = fract(q);
            float rnd = h21(id + float(k) * 17.0); vec2 c = 0.3 + 0.4 * vec2(h21(id + 5.3), h21(id + 8.9));
            float age = fract(t * (0.8 + 0.6 * rnd) + rnd); vec2 d = f - c; float r = length(d) + 1e-4;
            float x = (r - age * 0.42) * 22.0, env = (1.0 - age) * (1.0 - age) * (1.0 - smoothstep(2.5, 6.3, abs(x)));
            float face = 0.6 + 0.4 * dot(d / r, normalize(vec2(0.3, -1.0)));         // the half of the ring tilted toward the light reads stronger
            n.xy += d / r * sin(x) * env; n.z += cos(x) * env * face * 0.8 + (1.0 - smoothstep(0.0, 0.08, age)) * (1.0 - smoothstep(0.02, 0.09, r)) * 1.6;
          }
          return n;
        }
        float gRain = 0.0;
      ` + sh.fragmentShader
        .replace('#include <map_fragment>', `#include <map_fragment>
          float dep = clamp(vDepth, -1.0, 4.0), camD = length(vWPos - cameraPosition);
          // peat-stained water: the muddy bed shows through at the edge, dark olive-black over the deep middle
          diffuseColor.rgb = mix(uTint * 1.2, vec3(0.008, 0.024, 0.02), smoothstep(0.08, 1.4, dep)); // dark teal-green over the deep water
          diffuseColor.a = smoothstep(0.0, 0.7, dep) * 0.97;`)
        .replace('#include <normal_fragment_maps>', `
          // still water: two slow ripple layers, and cat's-paws where a breath of wind roughens patches of the surface
          vec2 wp = vWPos.xz, wd = uWDir, wc = vec2(-wd.y, wd.x); // wind direction and across it
          vec3 n1 = texture2D(tWaterN, wp * 0.045 + wd * uWT * 0.018).xyz * 2.0 - 1.0;                      // long swell with the wind
          vec3 n2 = texture2D(tWaterN, wp * 0.13 + (wd * 0.8 + wc * 0.6) * uWT * 0.034).xyz * 2.0 - 1.0;   // chop at an angle
          vec3 n3 = texture2D(tWaterN, wp * 0.42 + (wd * 0.7 - wc * 0.7) * uWT * 0.075).xyz * 2.0 - 1.0;  // fine ripples crossing it
          vec3 n4 = texture2D(tWaterN, wp * 0.31 - (wd * 0.5 + wc * 0.85) * uWT * 0.06).xyz * 2.0 - 1.0;  // counter-ripple: the pattern changes instead of sliding
          float paw = smoothstep(0.55 - uWStr * 0.2, 0.85, vnoise(wp * 0.035 + wd * uWT * 0.06));        // cat's-paws running with the gusts
          float eD = camD / uZoom, far = 1.0 - smoothstep(60.0, 260.0, eD); // fine ripples fade out with distance (seen distance, so the scope keeps them)
          vec2 fine = (n3.xy + n4.xy) * 0.5;
          vec2 nf = (n1.xy * 0.22 + n2.xy * (0.12 + uWStr * 0.12) + fine * (0.06 + paw * 0.35 + uWStr * 0.12 + uRain * 0.18) * far) * (0.6 + paw * 0.9);
          if (uRain > 0.0) { float rk = uRain * (1.0 - smoothstep(30.0, 170.0, eD)); vec3 rn = rainN(wp, uTime); nf += rn.xy * 0.6 * rk; gRain = rn.z * rk; nf += fine * 0.25 * uRain; } // rain roughens the whole surface, rings on top
          gWn = normalize(vec3(nf.x, 1.0, nf.y));
          normal = normalize((viewMatrix * vec4(gWn, 0.0)).xyz);
          // a thin broken line of scum and pollen against the mud
          gLace = (1.0 - smoothstep(0.02, 0.12, dep)) * smoothstep(0.0, 0.02, dep) * smoothstep(0.4, 0.7, vnoise(wp * 1.3)) * 0.5;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.42, 0.42, 0.34), gLace);`)
        .replace('#include <opaque_fragment>', `
          vec3 vUp = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
          float fres = 0.02 + 0.98 * pow(1.0 - clamp(dot(normalize(vViewPosition), normalize(mix(normal, vUp, 0.5))), 0.0, 1.0), 5.0);
          #ifdef USE_REFL
            vec3 rc = texture2D(tRefl, vReflUv.xy / vReflUv.w + gWn.xz * ((0.035 + uRain * 0.02) / (1.0 + camD * 0.015))).rgb;
            rc = mix(rc, rc * rc * 1.7, 0.45) * vec3(0.84, 0.92, 0.86); // still water gives back a deeper, greener copy of the bank: the tree line reads in it
            outgoingLight = mix(outgoingLight, rc, clamp(fres, 0.0, 0.92) * (1.0 - gLace) * (1.0 - uRain * 0.25) * smoothstep(0.0, 0.25, dep));
            vec3 skyC = rc;
          #else
            vec3 skyC = vec3(0.4);
          #endif
          // rain: the pelted surface goes matte (a grey sheen instead of a clean mirror), ring crests and landing drops catch the sky, the
          // troughs behind them fall dark
          float wet = uRain * smoothstep(0.0, 0.2, dep);
          outgoingLight = mix(outgoingLight, max(skyC, vec3(0.06)) * 0.55, wet * 0.3 * far);
          outgoingLight = mix(outgoingLight, max(skyC, vec3(0.3)) * 1.25, clamp(gRain, 0.0, 1.0) * 0.7 * wet);
          outgoingLight *= 1.0 - clamp(-gRain, 0.0, 1.0) * 0.55 * wet;
          #if NUM_DIR_LIGHTS > 0
            // R2 "flat water": sun (or moon) glitter on the ripples. The mirror above takes up to 92 % at a low angle and hid the light's own highlight
            vec3 gR = reflect(-normalize(vViewPosition), normal); float gS = max(dot(gR, directionalLights[0].direction), 0.0);
            outgoingLight += directionalLights[0].color * (pow(gS, 700.0) * 5.0 + pow(gS, 48.0) * 0.06) * (1.0 - wet) * smoothstep(0.0, 0.25, dep) * (1.0 - gLace);
          #endif
          #include <opaque_fragment>
`);
    };
    mat.customProgramCacheKey = () => 'pond-' + useRefl;
    mesh.rotation.x = -Math.PI / 2; mesh.position.y = WATER_Y; mesh.receiveShadow = true; this.water = mesh; this.group.add(mesh);
    this.buildSplashes(c);
    // water lilies: pads in loose rafts on the calm side, a few pink flowers
    const pad = new THREE.CircleGeometry(0.42, 14, 0.35, Math.PI * 2 - 0.5); pad.rotateX(-Math.PI / 2);
    const padM = new THREE.MeshStandardMaterial({ color: 0x2f4a1c, roughness: 0.45, metalness: 0, side: THREE.DoubleSide }), pm = [], pc = [];
    for (let r = 0; r < Math.round(9 * this.V('lilies')); r++) { const th = rand(0, 6.283), cpt = pondPoint(th, -rand(3, 10));
      for (let i = 0; i < 26; i++) { const x = cpt.x + rand(-5, 5), z = cpt.z + rand(-3, 3); if (pondD(x, z) > -1.5) continue; const s = rand(0.6, 1.4);
        pm.push(new THREE.Matrix4().compose(new THREE.Vector3(x, WATER_Y + 0.012, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rand(0, 6.283), 0)), new THREE.Vector3(s, 1, s))); pc.push(new THREE.Color().setHSL(rand(0.22, 0.28), rand(0.4, 0.6), rand(0.4, 0.6))); } }
    chunked(this.group, pad, padM, pm, { cast: false, receive: true, cell: 200, colors: pc, kind: 'lily', layer: LAYER_SMALL });
    const fl = new THREE.ConeGeometry(0.09, 0.08, 8, 1, true); fl.translate(0, 0.05, 0); const flM = new THREE.MeshStandardMaterial({ color: 0xf0b0c4, roughness: 0.6, side: THREE.DoubleSide });
    chunked(this.group, fl, flM, pm.filter((_, i) => i % 9 === 0), { cast: false, cell: 200, kind: 'lilyflower', layer: LAYER_SMALL });
  }
  // A tuft: several curved, tapering blades from one root, dark soil-coloured at the base and pale at the tips.
  tuft(blades, h0, h1, spread, w0, base, mid, tip) {
    const P = [], N = [], Uv = [], C = [], I = [];
    for (let b = 0; b < blades; b++) {
      const a = Math.random() * 6.283, r0 = Math.sqrt(Math.random()) * spread, ox = Math.cos(a) * r0, oz = Math.sin(a) * r0;
      const dir = a + rand(-0.6, 0.6), lean = rand(0.12, 0.55), h = rand(h0, h1), face = Math.random() * 3.14, w = w0 * rand(0.7, 1.2), o = P.length / 3;
      for (let j = 0; j <= 4; j++) { const y = j / 4, bend = lean * y * y * h, px = ox + Math.cos(dir) * bend, pz = oz + Math.sin(dir) * bend, py = y * h * (1 - 0.18 * lean * y);
        const ww = w * (j === 4 ? 0.04 : 1 - y * 0.8), sx = -Math.sin(face) * ww, sz = Math.cos(face) * ww;
        P.push(px - sx, py, pz - sz, px + sx, py, pz + sz);
        const n = new THREE.Vector3(Math.cos(dir) * 0.35, 1, Math.sin(dir) * 0.35).normalize(); N.push(n.x, n.y, n.z, n.x, n.y, n.z); Uv.push(0, y, 1, y);
        const c = y < 0.35 ? base.clone().lerp(mid, y / 0.35) : mid.clone().lerp(tip, (y - 0.35) / 0.65); C.push(c.r, c.g, c.b, c.r, c.g, c.b);
        if (j) { const q = o + (j - 1) * 2; I.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); } }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(Uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.setIndex(I); return g;
  }
  buildGrass() {
    const col = (r, g, b) => new THREE.Color(r, g, b), D = this.D, DRY = this.map.dry || 0, HX = this.hx, Z1 = this.z1;
    // grass cards from the pack: lit as a soft mass (normals up, no back-face flip), alpha-tested with coverage, swaying
    const cardMat = (src, key, sway, tint = [0.84, 1.06, 0.66]) => { const m = src.clone(); Object.assign(m, { transparent: false, alphaTest: 0.38, alphaToCoverage: true, depthWrite: true, side: THREE.DoubleSide, normalMap: null, aoMap: null, roughness: 0.92, metalness: 0, vertexColors: false, opacity: 1 });
      m.color.setRGB(...tint); addWind(m, sway, 'plant'); const prev = m.onBeforeCompile; // tint: photoscan olive pulled a little greener (R1 "vibrant"), not lime
      m.onBeforeCompile = (sh, r) => { prev(sh, r); sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('normal *= faceDirection;', ''))
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += diffuseColor.rgb * 0.035;'); }; // a little light through the blades
      m.customProgramCacheKey = () => 'grasscard-' + key; return steadyAlpha(m, 'g'); };
    // reviewer R1 "grass textures": photoscanned Poly Haven clumps baked in Blender into 2K atlases (tools/blender/bake_grass.py),
    // about six times the texels per tuft of the old pack; each tuft is three crossed cards showing three different clumps
    const shortSrc = hdTufts(this.mipTex('short'), HD_SHORT, 2, 4, 1.45, 14, [0.62, 0.22, 0.16]);
    const tallSrc = hdTufts(this.mipTex('tall'), HD_TALL, 2, 2, 2.55, 8, [1, 0, 0]);
    const shortMat = cardMat(shortSrc[0].material, 'short', 0.05, [0.8, 1.0, 0.62]), tallMat = cardMat(tallSrc[0].material, 'tall', 0.06, [0.86, 1.1, 0.66]);
    const short = [0, 1, 2, 3].map(i => this.clump(shortSrc, 3 + i, 0.3 + i * 0.12, [1.5 + i * 0.25, 2.4 + i * 0.3], { up: 0.75 })[0].geometry); // four tuft shapes, not two (R1 follow-up: a carbon-copy carpet)
    const q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(), pos = new THREE.Vector3();
    const put = (lists, x, z, s, sy, tint = 1) => { const h = groundAt(x, z); if (h < WATER_Y + 0.12) return; pos.set(x, h - 0.03, z); q.setFromEuler(e.set(rand(-0.1, 0.1), Math.random() * 6.28, rand(-0.1, 0.1))); sc.set(s, s * sy, s);
      const k = Math.floor(Math.random() * lists.length); lists[k].m.push(new THREE.Matrix4().compose(pos, q, sc)); const dry = Math.min(1, Math.random() * Math.random() + DRY * 0.4), v = rand(0.72, 1.05) * (0.85 + 0.3 * noiseP(x, z)); lists[k].c.push(col((0.8 + dry * 0.16 + DRY * 0.08) * tint * v, (0.94 + dry * 0.03 - DRY * 0.04) * tint * v, (0.8 - dry * 0.16 - DRY * 0.18) * tint * v)); }; // darker and more varied: the pale dry tips read as yellow dots (R1 follow-up)
    const sets = short.map(() => ({ m: [], c: [] }));
    // patches round the hide and every habitat: dense in the middle, thinner and shorter at the edge
    const GD = Math.max(0.75, D), spots = [{ x: 0, z: 13, r: 24, n: 4200, h: 1 }, ...Object.values(ZONES).map(z => ({ x: z.x, z: z.z, r: z.r * 1.5, n: 2200, h: 0.5 }))]; // grazed short where the animals feed, so they stand clear of it
    for (const sp of spots) for (let i = 0; i < sp.n * GD; i++) {
      const r = Math.sqrt(Math.random()) * sp.r, a = Math.random() * 6.283, x = sp.x + Math.cos(a) * r, z = sp.z + Math.sin(a) * r, edge = smooth(sp.r * 0.5, sp.r, r);
      if (Math.random() < edge * 0.75 || (sp.x === 0 && Math.abs(x) < 1.8 && z < 2.6)) continue;
      const lane = sp.x === 0 && inLane(x, z) ? 0.4 : 1;
      put(sets, x, z, rand(0.85, 1.2), (sp.h + (1 - sp.h) * edge) * rand(0.8, 1.2) * lane);
    }
    // cover over the whole valley floor, thinning with distance from the hide, a little larger far away
    for (let i = 0, made = 0; made < 9000 * GD * this.V('short') && i < 400000; i++) {
      const x = rand(-HX - 45, HX + 45), z = rand(22, Z1 + 35), d = Math.hypot(x, z);
      if (Math.random() > Math.min(1, Math.pow(60 / d, 1.2)) || pondD(x, z) < 2 || (CUR.bank && CUR.bank(x, z) > 0.5) || Object.values(ZONES).some(zn => Math.hypot(x - zn.x, z - zn.z) < zn.r * 1.15)) continue;
      if (Math.random() > 0.06 + 0.94 * smooth(0.3, 0.66, noiseP(x * 1.7, z * 1.7))) continue; // in drifts with soft edges (R2 "abrupt transition"), open ground between
      put(sets, x, z, rand(0.75, 1.3) * (1 + d / 900), rand(0.55, 1.1) * (inLane(x, z, 34) ? 0.5 : 1)); made++;
    }
    sets.forEach((st, k) => chunked(this.group, short[k], shortMat, st.m, { cast: false, receive: true, cell: 80, colors: st.c, kind: 'grass', layer: LAYER_SMALL }));
    // terai elephant grass: tall plumed stands in clustered patches
    const tall = [0, 1, 2].map(i => this.clump(tallSrc, 3 + i, 0.55 + i * 0.2, [1.8 + i * 0.2, 2.6 + i * 0.25], { up: 0.6 })[0].geometry);
    const tsets = tall.map(() => ({ m: [], c: [] }));
    const patchCut = this.V('tallPatch') === 1 ? 0.1 : this.map.veg.tallPatch;
    for (let i = 0; i < 8000 * Math.max(0.55, D) * this.V('tall'); i++) {
      const x = rand(-HX - 35, HX + 35), z = rand(30, Z1 + 35); if (pondD(x, z) < 9) continue;
      let inZone = false; for (const zn of Object.values(ZONES)) if (Math.hypot(x - zn.x, z - zn.z) < zn.r * 1.15) inZone = true; if (inZone) continue;
      const patch = Math.sin(x * 0.03) * Math.cos(z * 0.025) + Math.sin(x * 0.011 + z * 0.019) + Math.sin(x * 0.09 + z * 0.07) * 0.3; if (patch < patchCut && Math.random() < 0.9) continue;
      if (CUR.bank && CUR.bank(x, z) > 0.3) continue; // nothing grows on the sandy bed
      put(tsets, x, z, rand(0.7, 1.3), rand(0.7, 1.25), 0.9);
    }
    tsets.forEach((st, k) => chunked(this.group, tall[k], tallMat, st.m, { cell: 90, cast: D >= 0.9, colors: st.c, kind: 'tallgrass', layer: LAYER_SMALL }));
    if (!this.map.pond) return;
    // reeds along both banks: clumps of real reed plants (stem + leaf cards)
    const RS = this.models.reeds.scene; RS.updateMatrixWorld(true); const plants = new Map();
    RS.traverse(o => { if (!o.isMesh) return; const b = new THREE.Box3().setFromObject(o), k = Math.round(b.getCenter(new THREE.Vector3()).x * 4); (plants.get(k) || plants.set(k, []).get(k)).push(o); });
    const reedTpl = this.clump([...plants.values()], 8, 0.7, [1.5, 2.3]).map(p => ({ geometry: p.geometry, material: foliage(p.material) }));
    const rm = [];
    for (let i = 0; i < 1100 * Math.max(0.5, D) * this.V('reeds'); i++) { const th = rand(0, 6.283); if (Math.sin(th * 5 + 1) + Math.sin(th * 13) * 0.5 < -0.35) continue; // beds of reeds with gaps where animals come down to drink
      const pp = pondPoint(th, rand(-2.2, 2.5)), x = pp.x + rand(-1, 1), z = pp.z + rand(-1, 1), h = groundAt(x, z); if (h < WATER_Y - 0.5 || h > WATER_Y + 1.2) continue;
      const s = rand(0.8, 1.25); rm.push(new THREE.Matrix4().compose(new THREE.Vector3(x, h - 0.05, z), q.setFromEuler(e.set(0, Math.random() * 6.28, 0)).clone(), new THREE.Vector3(s, s * rand(0.85, 1.2), s))); }
    for (const p of reedTpl) { const m = p.material.clone(); addWind(m, 0.05, 'plant'); m.customProgramCacheKey = () => 'reed-' + p.material.name; steadyAlpha(m, 'r'); chunked(this.group, p.geometry, m, rm, { cell: 120, cast: false, kind: 'reeds', layer: LAYER_SMALL }); }
  }
  scatter(tpl, placements, { height, shadow = true, wind: w = 0.03, kind = '', layer = 0, cell = 120, blossom = 0 } = {}) {
    if (!placements.length) return;
    const tints = /^(tree-wall|tree-floor|bush)$/.test(kind) ? placements.map(() => leafTint(blossom)) : null; // one tint per plant, on its leaves only
    if (kind === 'tree-wall' || kind === 'tree-floor' || kind === 'Palm') for (const pl of placements) this.reflTrees.push({ m: pl, h: height, palm: kind === 'Palm' });
    const size = tpl.box.getSize(new THREE.Vector3()), centre = tpl.box.getCenter(new THREE.Vector3());
    const norm = new THREE.Matrix4().makeScale(height / size.y, height / size.y, height / size.y).multiply(new THREE.Matrix4().makeTranslation(-centre.x, -tpl.box.min.y, -centre.z));
    for (const part of tpl.parts) {
      const mat = part.material.clone(); if (isWood(mat)) barkify(mat, /bark/i.test(mat.name) ? 'bark_brown_02' : 'chinese_hackberry_bark', /bark/i.test(mat.name) ? 0.6 : 0.8); if (w) addWind(mat, w, 'plant', !/tree|bamboo|Palm|Banana/.test(kind)); if (mat.alphaTest > 0 && mat.map) steadyAlpha(mat, 'sc'); if (part.geometry.attributes.aCrown) crownShade(mat);
      if (mat.map) mat.map.anisotropy = 8;
      if (mat.alphaTest > 0 && !isWood(mat)) { mat.roughness = Math.max(mat.roughness ?? 1, 0.85); mat.metalness = 0; } if (/Palm_B08a|Fern_B05/.test(mat.name)) mat.color.multiply(new THREE.Color(0.66, 0.78, 0.55)); /* their fronds read pale blue-white */ /* the pack's palm, banana and fern leaves were glossy (0.5) and shone silver-white under the sky */
      const mats = placements.map(pl => new THREE.Matrix4().multiplyMatrices(pl, new THREE.Matrix4().multiplyMatrices(norm, part.matrix)));
      chunked(this.group, part.geometry, mat, mats, { cast: shadow, receive: !(mat.alphaTest > 0), kind: kind || mat.name, layer, cell, colors: tints && mat.alphaTest > 0 && !isWood(mat) ? tints : null }); // swaying leaf cards do not take the shadow map onto themselves: no shadow crawl
    }
  }
  // sink: metres (at scale 1) pushed into the ground, so rocks and logs sit in the soil instead of on it; wet: may stand in the water
  // Canopy cover over the terrain (0 open sky .. 1 under a closed crown), 256² over the terrain square, from the placed trees, blurred.
  buildCanopy() {
    const [X0, Z0, S] = this.canopyBox, N = 256, c = S / N, a = new Float32Array(N * N);
    for (const t of this.trees) { const R = Math.max(3, t.r * 9), i0 = Math.floor((t.x - R - X0) / c), i1 = Math.ceil((t.x + R - X0) / c), j0 = Math.floor((t.z - R - Z0) / c), j1 = Math.ceil((t.z + R - Z0) / c);
      for (let j = Math.max(0, j0); j <= Math.min(N - 1, j1); j++) for (let i = Math.max(0, i0); i <= Math.min(N - 1, i1); i++) { const d = Math.hypot(X0 + (i + 0.5) * c - t.x, Z0 + (j + 0.5) * c - t.z) / R; if (d < 1) a[j * N + i] += (1 - d * d) * 0.7; } }
    const b = new Float32Array(N * N); // a 3x3 box blur, twice
    for (let pass = 0; pass < 2; pass++) { const src = pass ? b.slice() : a, dst = b; for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { let s = 0, n = 0; for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) { const ii = i + x, jj = j + y; if (ii < 0 || jj < 0 || ii >= N || jj >= N) continue; s += src[jj * N + ii]; n++; } dst[j * N + i] = Math.min(1, s / n); } }
    const d = new Uint8Array(N * N); for (let k = 0; k < N * N; k++) d[k] = Math.round(b[k] * 255);
    const tex = new THREE.DataTexture(d, N, N, THREE.RedFormat); tex.magFilter = tex.minFilter = THREE.LinearFilter; tex.needsUpdate = true; this.ownTex.push(tex); this.canopyU.value = tex;
  }
  place(n, test, { scale = [0.8, 1.3], tree = 0, sink = 0, wet = false } = {}) {
    const out = [];
    for (let i = 0, tries = 0; out.length < n && tries < n * 30; tries++) {
      const p = test(); if (!p) continue;
      const [x, z] = p, h = groundAt(x, z); if (!wet && h < WATER_Y + 0.3) continue;
      const s = rand(...scale), r0 = tree ? 1.5 : 1, sl = Math.abs(groundAt(x + r0, z) - groundAt(x - r0, z)) + Math.abs(groundAt(x, z + r0) - groundAt(x, z - r0)); // deeper on a slope, so the downhill side never floats
      out.push(new THREE.Matrix4().compose(new THREE.Vector3(x, h - (tree ? 0.25 : 0.08) - sink * s - sl * (sink ? 0.6 * s : 0.5), z), new THREE.Quaternion().setFromEuler(new THREE.Euler(sink ? rand(-0.15, 0.15) : 0, Math.random() * 6.28, sink ? rand(-0.15, 0.15) : 0)), new THREE.Vector3(s, s, s)));
      if (tree) this.trees.push({ x, z, r: tree * s });
    }
    return out;
  }
  buildJungle() {
    const M = this.models;
    if (!M.rocks.userData.tinted) { M.rocks.userData.tinted = true; const seen = new Set(); M.rocks.scene.traverse(o => { if (o.isMesh && !seen.has(o.material)) { seen.add(o.material); o.material.color.multiply(new THREE.Color(0.66, 0.66, 0.62)); } }); } // the scan reads orange under the jungle light
    const clear = (x, z, pad = 0) => { // keep zones, the river and the hide's view open
      if (pondD(x, z) < 5 + pad) return false;
      for (const zn of Object.values(ZONES)) if (Math.hypot(x - zn.x, z - zn.z) < zn.r + 6 + pad) return false;
      return z > 30 || Math.abs(x) > 40;
    };
    // forest: dense on the valley walls and far end, scattered across the floor
    const K = this.treeKit(), hi = this.D >= 0.9, keep = hi ? 0.62 : 0.42, HX = this.hx, Z1 = this.z1, V = this.V, sand = (x, z) => CUR.bank && CUR.bank(x, z) > 0.2;
    // sightlines: on close, wooded maps nothing tall stands between the hide and a habitat
    const ZL = Object.values(ZONES), LK = this.map.lanes ? 1 : 0.6; // R2 (L3.1, L4.2): every map keeps a lane to each habitat (narrower on the open ones); a floor tree filled the Waterhole scope
    const lane = (x, z, k = 1) => { for (const zn of ZL) { const L = Math.hypot(zn.x, zn.z), t = (x * zn.x + z * zn.z) / (L * L); if (t > 0 && t < 1 && Math.abs(x * zn.z - z * zn.x) / L < (zn.r * 0.55 + 5 + t * 4) * k * LK) return true; } return false; };
    const wall = () => { const side = Math.random(); let x, z;
      if (side < 0.38) { x = rand(HX - 20, HX + 160) * (Math.random() < 0.5 ? -1 : 1); z = rand(-40, Z1 + 120); } else if (side < 0.7) { x = rand(-HX - 130, HX + 130); z = rand(Z1, Z1 + 170); } else { x = rand(-HX - 90, HX + 90); z = rand(-60, 10); if (Math.abs(x) < 70) return null; }
      return [x, z]; };
    const floor = () => { const x = rand(-HX, HX), z = rand(50, Z1); return clear(x, z, 11) && /* R2 L1.9: an open bank between the water and the trees */ !sand(x, z) && !lane(x, z) ? [x, z] : null; };
    // the valley walls: broadleaf canopy trees of several kinds and heights (leaf cards thinned a little far away)
    const wallN = Math.round(340 * Math.max(0.3, this.D) * V('wall'));
    for (const [t, share, h, sc] of [[K.large, 0.34, 24, [0.7, 1.35]], [K.large9, 0.2, 18, [0.75, 1.3]], [K.med2, 0.22, 21, [0.7, 1.35]], [K.med11, 0.12, 15, [0.8, 1.3]], [K.med10, 0.12, 16, [0.7, 1.2]]])
      this.scatter(hi || this.models.jtrees ? crowned(t) : thinTemplate(crowned(t), keep), this.place(Math.round(wallN * share), wall, { scale: sc, tree: 0.6 }), { height: h, wind: 0.004, kind: 'tree-wall', shadow: false, cell: 240, blossom: this.map.blossom ?? 0.03 });
    // the valley floor: big shade trees, a few great banyans with hanging roots, bushes at the forest edge
    for (const [t, n, h, sc] of [[K.large, 18, 22, [0.75, 1.25]], [K.large1, 12, 14, [0.8, 1.2]], [K.large9, 14, 17, [0.8, 1.2]], [K.med2, 12, 19, [0.8, 1.2]], [K.banyan, 7, 19, [0.9, 1.25]]])
      this.scatter(hi || (this.models.jtrees && t !== K.banyan) ? crowned(t) : thinTemplate(crowned(t), 0.7), this.place(Math.round(n * Math.max(0.6, this.D) * (t === K.banyan ? V('banyan') : V('floor'))), floor, { scale: sc, tree: t === K.banyan ? 1.1 : 0.6 }), { height: h, wind: 0.004, kind: 'tree-floor', blossom: (this.map.blossom ?? 0.03) * 1.6 });
    // understory: bushes grow in clumps round the foot of the shade trees and in a band along the forest edge, not scattered at random
    const floorTrees = this.trees.filter(t => t.z > 40 && Math.abs(t.x) < HX + 5);
    const underTree = () => { const t = floorTrees[Math.floor(Math.random() * floorTrees.length)]; if (!t) return null; const a = Math.random() * 6.283, r = rand(2.5, 6.5) + t.r, x = t.x + Math.cos(a) * r, z = t.z + Math.sin(a) * r; return clear(x, z, -8) && !inLane(x, z, 40) && !lane(x, z) ? [x, z] : null; };
    const forestEdge = () => { const u = Math.random(); let x, z; if (u < 0.7) { x = (Math.random() < 0.5 ? -1 : 1) * rand(HX - 32, HX - 12) + Math.sin(rand(0, 40)) * 4; z = rand(30, Z1); } else { x = rand(-HX + 20, HX - 20); z = rand(Z1 - 12, Z1 + 5); }
      return clear(x, z, -8) ? [x, z] : null; };
    const bushT = crowned(K.bush, 0.55);
    this.scatter(bushT, [...this.place(Math.round(60 * Math.max(0.5, this.D) * V('bush')), underTree, { scale: [0.6, 1.1] }), ...this.place(Math.round(70 * Math.max(0.5, this.D) * V('bush')), forestEdge, { scale: [0.8, 1.3] })], { height: 4.2, wind: 0.02, kind: 'bush', shadow: hi });
    // the valley walls: bushes and stones on steep ground in view of the hide, so the slopes are not bare earth (R1 follow-up:
    // the Gorge's walls read as bare striped land)
    const slopeAt = (x, z) => Math.hypot(groundAt(x + 1, z) - groundAt(x - 1, z), groundAt(x, z + 1) - groundAt(x, z - 1)) / 2;
    const steep = () => { const x = rand(-HX - 90, HX + 90), z = rand(10, Z1 + 60); return slopeAt(x, z) > 0.22 && clear(x, z, -6) && !lane(x, z) ? [x, z] : null; };
    this.scatter(bushT, this.place(Math.round(160 * Math.max(0.5, this.D) * V('slopeVeg')), steep, { scale: [0.7, 1.4] }), { height: 4.2, wind: 0.02, kind: 'bush', shadow: false });
    this.scatter(crowned(K.med11), this.place(Math.round(22 * Math.max(0.6, this.D) * V('slopeVeg')), steep, { scale: [0.75, 1.2], tree: 0.6 }), { height: 13, wind: 0.004, kind: 'tree-floor', shadow: hi });
    // bamboo groves: clumps in loose stands along the forest edge and the sides of the hide
    const G = this.map.groves, GR = this.map.groveR || 22;
    const grove = () => { const c = G[Math.floor(Math.random() * G.length)], a = Math.random() * 6.28, r = Math.sqrt(Math.random()) * GR, x = c[0] + Math.cos(a) * r, z = c[1] + Math.sin(a) * r;
      return clear(x, z, -4) && !inLane(x, z, 40) && Math.hypot(x, z) > 12 && !lane(x, z, 0.4) ? [x, z] : null; };
    const BH = this.map.bambooH || 11, bambooT = crowned(K.bamboo, 0.5);
    this.scatter(bambooT, this.place(Math.round(110 * Math.max(0.5, this.D) * V('bamboo')), grove, { scale: [0.8, 1.3], tree: 0.4 }), { height: BH, wind: 0.02, kind: 'bamboo', shadow: hi });
    if (this.map.bambooWall) { // great bamboo standing among the trees on the valley sides, seen from the hide as pale feathery walls
      const near = () => { const p = wall(); return p && Math.abs(p[0]) < HX + 70 && p[1] < Z1 + 60 ? p : null; };
      this.scatter(bambooT, this.place(Math.round(wallN * this.map.bambooWall), near, { scale: [0.9, 1.4], tree: 0.4 }), { height: BH * 1.25, wind: 0.015, kind: 'bamboo', shadow: false, cell: 200 });
    }
    // tropical pack plants by kind
    const groups = {}; const nameOf = o => { for (let x = o; x; x = x.parent) if (/(Palm|Banana|Fern|Monstera|Circle_BG)/.test(x.name)) return x.name; return ''; };
    M.tropical.scene.updateMatrixWorld(true);
    M.tropical.scene.traverse(o => { const nm = o.isMesh ? nameOf(o) : ''; if (!nm || /Circle_BG/.test(nm)) return; const k = (nm.match(/(Palm|Banana|Fern|Monstera)/) || [])[1]; const key = nm.replace(/_MI_.*$/, '').replace(/^tree\.?\d+/, ''); ((groups[k] ||= {})[key] ||= []).push(o); });
    const fromMeshes = ms => { const g = new THREE.Group(); for (const m of ms) { const c = new THREE.Mesh(m.geometry, m.material); c.applyMatrix4(m.matrixWorld); g.add(c); } return templateFrom(g); };
    const edge = () => { const x = rand(-HX - 90, HX + 90), z = rand(20, Z1 + 120); return clear(x, z) && !sand(x, z) && !lane(x, z) ? [x, z] : null; };
    const near = () => { if (Math.random() < 0.55) return underTree(); const x = rand(-90, 90), z = rand(-25, 120); return clear(x, z, -3) && Math.hypot(x, z) > 9 && !inLane(x, z, 34) ? [x, z] : null; };
    const nearHide = () => { const a = Math.random() < 0.6 ? (Math.random() < 0.5 ? 1 : -1) * rand(1.4, 1.9) : Math.PI + rand(-1, 1), r = rand(4, 14); const x = Math.sin(a) * r * 1.6, z = Math.cos(a) * r; return Math.hypot(x, z) > 4 && !inLane(x, z, 34) ? [x, z] : null; };
    const kinds = { Palm: [8, 260 * V('palm'), edge, 0.012], Banana: [3.8, 160 * V('banana'), edge, 0.03], Monstera: [2.3, 140 * V('under'), near, 0.03], Fern: [1.1, 220 * V('under'), near, 0.03] };
    for (const [k, [h, n, f, w]] of Object.entries(kinds)) { const vs = Object.values(groups[k] || {}); if (n < 1) continue; vs.forEach(v => this.scatter(fromMeshes(v), this.place(Math.ceil(n * Math.max(0.5, this.D) / vs.length), f, { tree: k === 'Palm' ? 0.25 : 0 }), { height: h, wind: w, kind: k, layer: k === 'Monstera' || k === 'Fern' ? LAYER_SMALL : 0 })); }
    // own: a pack model (or the kit of single rocks) scattered with its own height; sinkK sinks it by that share of its height
    const own = (gl, n, f, sc, w = 0.03, sinkK = 0, wet = false, cell = 120) => { const kit = Array.isArray(gl) ? gl : [templateFrom(gl.scene)];
      for (const t of kit) { const hgt = t.box.getSize(new THREE.Vector3()).y; this.scatter(t, this.place(Math.max(1, Math.round(n * Math.max(0.5, this.D) / kit.length)), f, { scale: sc, sink: hgt * sinkK, wet }), { height: hgt, wind: w, shadow: this.D >= 0.9 || !w, layer: w ? LAYER_SMALL : 0, kind: w ? '' : 'rock', cell }); } };
    // the rock set split into its six single rocks, each placed and bedded on its own
    this.rockKit = []; M.rocks.scene.updateMatrixWorld(true); M.rocks.scene.traverse(o => { if (!o.isMesh) return; const g = new THREE.Group(), c = new THREE.Mesh(o.geometry, o.material); c.applyMatrix4(o.matrixWorld); g.add(c); this.rockKit.push(templateFrom(g)); });
    own(M.fern, 260 * V('under'), near, [0.9, 1.6]); own(M.anthurium, 36, nearHide, [1, 1.6]); own(M.calathea, 70 * V('under'), near, [1.1, 1.9]);
    own(this.rockKit, 30 * V('rocks'), edge, [1.2, 3.2], 0, 0.3); own(this.rockKit, 26 * Math.min(2, V('rocks')), steep, [1.4, 3.6], 0, 0.35); // outcrops on the steep walls
    const flatEdge = () => { const p = edge(); return p && p[1] < Z1 + 25 && Math.abs(p[0]) < HX + 30 && slopeAt(p[0], p[1]) < 0.16 ? p : null; }; // dead wood lies on the floor, not across far walls (pale streaks)
    own(M.stump, 12 * V('logs'), flatEdge, [0.9, 1.4], 0, 0.12); own(M.roots, 5 * V('logs'), flatEdge, [0.9, 1.3], 0, 0.1); own(M.trunk, 9 * V('logs'), flatEdge, [0.9, 1.3], 0, 0.15); // (R2: this line had slipped into the comment above)
    // R2 (T7, L1.2, L2.8): a middle layer between grass and canopy, and colour on the floor. Poly Haven shrubs (searsia),
    // fallen trunks and flowers (CC0), each scattered as its own variants, kept off the lanes and the zones by the same tests.
    for (const k of ['ph_dead_tree_trunk', 'ph_dead_tree_trunk_02']) if (M[k] && !M[k].userData.tinted) { M[k].userData.tinted = true; M[k].scene.traverse(o => { if (o.isMesh) o.material.color.multiply(new THREE.Color(0.62, 0.6, 0.56)); }); } // the scans are bleached grey; weathered wood in shade is darker
    if (M.ph_periwinkle_plant && !M.ph_periwinkle_plant.userData.fixed) { M.ph_periwinkle_plant.userData.fixed = true; M.ph_periwinkle_plant.scene.traverse(o => { if (o.isMesh && o.material.transparent) { o.material.transparent = false; o.material.alphaTest = 0.45; o.material.depthWrite = true; } }); } // blended leaves would sort badly; cut-out instead
    const mid = () => { const p = Math.random() < 0.5 ? underTree() : forestEdge(); return p && !lane(p[0], p[1]) ? p : null; };
    const open = () => { const x = rand(-HX + 8, HX - 8), z = rand(18, Math.min(Z1, 260)); return clear(x, z, -2) && !sand(x, z) && !lane(x, z, 0.6) && !inLane(x, z, 30) ? [x, z] : null; };
    const patch = (cs, R) => () => { const c = cs[Math.floor(Math.random() * cs.length)], a = Math.random() * 6.283, r = Math.sqrt(Math.random()) * R, x = c[0] + Math.cos(a) * r, z = c[1] + Math.sin(a) * r; return clear(x, z, -3) && !sand(x, z) && !inLane(x, z, 30) ? [x, z] : null; };
    const meadows = Array.from({ length: 12 }, () => open()).filter(Boolean);
    const vb = Math.min(1.2, V('bush')); // budget: each variant is a draw per cell (R2 B6: the Gorge went to 7.4 M tris)
    own(kitOf(M.ph_searsia_lucida, 9000).slice(0, 3), 50 * vb, mid, [1.1, 1.7], 0.02, 0, false, 260); // big cells: few draws
    own(kitOf(M.ph_dead_tree_trunk), 4 * V('logs'), flatEdge, [0.8, 1.2], 0, 0.06); own(kitOf(M.ph_dead_tree_trunk_02), 5 * V('logs'), () => Math.random() < 0.5 ? flatEdge() : open(), [0.8, 1.2], 0, 0.08);
    const gaz = kitOf(M.ph_flower_gazania).slice(0, 3);
    if (meadows.length) own(gaz, 240 * (this.map.flowers ?? 1), patch(meadows, 9), [1.3, 2], 0.03, 0, false, 260);
    own(gaz, 40 * (this.map.flowers ?? 1), nearHide, [1.3, 2], 0.03, 0, false, 260);
    own(kitOf(M.ph_periwinkle_plant).slice(0, 3), 70 * (this.map.flowers ?? 1), () => Math.random() < 0.4 ? nearHide() : underTree(), [1, 1.5], 0.03, 0, false, 260);
    if (this.map.rockLine) { own(this.rockKit, 40, this.map.rockLine, [0.5, 1.4], 0, 0.35); own(M.trunk, 5, this.map.rockLine, [0.9, 1.2], 0, 0.15); } // stones and dead wood washed down the dry bed
    if (!this.map.pond) return;
    // a few rocks half sunk in the mud at the shore, two boulders standing in the shallows, driftwood on the mud
    own(this.rockKit, 14, () => { const p = pondPoint(rand(0, 6.283), rand(0.5, 9)); return [p.x, p.z]; }, [1.2, 2.6], 0, 0.3);
    own(this.rockKit, 4, () => { const p = pondPoint(rand(0, 6.283), rand(-3, -0.8)); return [p.x, p.z]; }, [1.8, 2.8], 0, 0.35, true);
    own(M.trunk, 4, () => { const p = pondPoint(rand(0, 6.283), rand(0.5, 3)); return [p.x, p.z]; }, [0.9, 1.3], 0, 0.15);
  }
  buildRuins() {
    const M = this.models; const put = (gl, x, z, height, rotY = 0) => { if (!gl) return; const t = templateFrom(gl.scene); const m = new THREE.Matrix4().compose(new THREE.Vector3(x, groundAt(x, z) - 0.3, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rotY, 0)), new THREE.Vector3(1, 1, 1)); this.scatter(t, [m], { height, wind: 0 }); this.trees.push({ x, z, r: height * 0.35 }); };
    for (const [k, x, z, h, r] of this.map.ruins) put(M[k], x, z, h, r);
  }
  buildHide() { // the foreground of the hide: a mossy log rest bedded into the slope, and an open box of cartridges on the ground
    const M = this.models; const g = new THREE.Group(); this.hide = g; this.scene.add(g);
    if (M.log_rest) { // seat the log on the ground: sunk a little, rolled to follow the slope under its length
      const o = M.log_rest.scene.clone(), b = new THREE.Box3().setFromObject(o), s = b.getSize(new THREE.Vector3()), k = 2.6 / Math.max(s.x, s.z); o.scale.setScalar(k);
      const cx = 0.1, cz = 1.3, hl = groundAt(cx - 1.2, cz), hr = groundAt(cx + 1.2, cz), hm = Math.min(groundAt(cx, cz - 0.3), groundAt(cx, cz + 0.3));
      o.position.set(cx - (b.min.x + b.max.x) / 2 * k, Math.min(hl, hr, hm) - b.min.y * k - 0.12, cz - (b.min.z + b.max.z) / 2 * k); o.rotation.z = Math.atan2(hr - hl, 2.4);
      o.traverse(m => { if (m.isMesh) m.castShadow = m.receiveShadow = true; }); g.add(o);
    }
    g.add(this.cartridgeBox(1.1, 1.3, -0.35)); // on clear ground left of the log, clear of the rifle,, in view when looking down from the rest
  }
  // A cardboard box of twenty .308 rounds, lid folded back, the cartridges standing in their insert.
  cartridgeBox(x, z, rotY) {
    const box = new THREE.Group(), W = 0.135, D = 0.075, H = 0.058, t = 0.0025;
    const card = new THREE.MeshStandardMaterial({ color: 0x3c4630, roughness: 0.85 }), inner = new THREE.MeshStandardMaterial({ color: 0x2a2620, roughness: 0.95 }), band = new THREE.MeshStandardMaterial({ color: 0xb08a3c, roughness: 0.7 });
    const slab = (w, h, d, m, px, py, pz) => { const me = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); me.position.set(px, py, pz); me.castShadow = me.receiveShadow = true; box.add(me); return me; };
    slab(W, t, D, card, 0, t / 2, 0); slab(W, H, t, card, 0, H / 2, D / 2); slab(W, H, t, card, 0, H / 2, -D / 2); slab(t, H, D, card, W / 2, H / 2, 0); slab(t, H, D, card, -W / 2, H / 2, 0);
    slab(W + 0.001, 0.012, t + 0.001, band, 0, H * 0.55, D / 2); slab(W - 0.01, 0.02, D - 0.01, inner, 0, 0.012, 0); // printed band, the insert
    const lid = new THREE.Group(); lid.position.set(0, H, -D / 2); lid.rotation.x = -1.95; box.add(lid);
    const lp = new THREE.Mesh(new THREE.BoxGeometry(W, t, D), card); lp.position.set(0, 0, D / 2); lp.castShadow = true; lid.add(lp);
    const caseG = new THREE.LatheGeometry([[0, 0], [0.006, 0], [0.006, 0.039], [0.0045, 0.043], [0.0044, 0.0512], [0, 0.0512]].map(([r, y]) => new THREE.Vector2(r, y)), 20);
    const tipG = new THREE.LatheGeometry([[0.0039, 0], [0.0039, 0.006], [0.003, 0.012], [0.0015, 0.0175], [0, 0.019]].map(([r, y]) => new THREE.Vector2(r, y)), 20); tipG.translate(0, 0.051, 0);
    const brass = new THREE.MeshStandardMaterial({ color: 0xd2a04c, metalness: 0.9, roughness: 0.28 }), copper = new THREE.MeshStandardMaterial({ color: 0xb8643a, metalness: 0.9, roughness: 0.32 });
    const cs = new THREE.InstancedMesh(caseG, brass, 19), tp = new THREE.InstancedMesh(tipG, copper, 19), m = new THREE.Matrix4(); let n = 0;
    for (let r = 0; r < 2; r++) for (let c = 0; c < 10; c++) { if (r === 1 && c === 9) continue; m.makeTranslation(-W / 2 + 0.0075 + c * 0.0133, 0.004, (r - 0.5) * 0.031); cs.setMatrixAt(n, m); tp.setMatrixAt(n, m); n++; } // one round already taken
    cs.castShadow = tp.castShadow = true; box.add(cs, tp);
    const h = groundAt(x, z), sx = groundAt(x + 0.08, z) - groundAt(x - 0.08, z), sz = groundAt(x, z + 0.05) - groundAt(x, z - 0.05);
    box.position.set(x, h - 0.004, z); box.rotation.set(Math.atan2(sz, 0.1) * 0.9, rotY, -Math.atan2(sx, 0.16) * 0.9, 'YXZ'); box.scale.setScalar(1.6); // a little over life size, so it reads from the eye
    return box;
  }
  // Far scenery: a ring of forested ridges beyond the valley, and thousands of tree impostors (the jungle tree and a palm
  // rendered once into a texture, two crossed cards each) so the valley walls read as dense forest to the horizon.
  buildFar() {
    const R0 = 560, R1 = 1750, AS = 360, RS = 26, pos = [], col = [], uv = [], idx = [];
    const ridge = a => 0.55 + 0.25 * Math.sin(a * 3 + 1.1) + 0.14 * Math.sin(a * 7.3 + 0.4) + 0.08 * Math.abs(Math.sin(a * 17.1)) + 0.05 * Math.sin(a * 31.7);
    const FP = this.map.far?.phase || 0, FH = this.map.far?.h || 1;
    this.mtnH = (x, z) => { const r = Math.hypot(x, z - 150), a = Math.atan2(x, z - 150), k = smooth(R0, R0 + 420, r); return 15 + k * (60 + 230 * FH * ridge(a + FP + r * 0.0007) * (0.6 + 0.4 * smooth(R0 + 300, R1, r))) + Math.sin(r * 0.013 + a * 5) * 18 * k; };
    for (let j = 0; j <= RS; j++) for (let i = 0; i <= AS; i++) {
      const a = i / AS * Math.PI * 2, r = R0 + (R1 - R0) * Math.pow(j / RS, 1.4), x = Math.sin(a) * r, z = 150 + Math.cos(a) * r, h = this.mtnH(x, z);
      pos.push(x, h, z); uv.push(x / 150, z / 150);
      const top = smooth(150, 280, h); col.push(0.42 + top * 0.35, 0.5 + top * 0.2, 0.36 + top * 0.25);
    }
    for (let j = 0; j < RS; j++) for (let i = 0; i < AS; i++) { const a = j * (AS + 1) + i, b = a + AS + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
    const mt = new THREE.MeshLambertMaterial({ map: this.tex('textures/aerial_grass_rock/diff.jpg', true, 1), vertexColors: true, side: THREE.FrontSide });
    const ring = new THREE.Mesh(g, mt); ring.material.side = THREE.DoubleSide; ring.layers.enable(LAYER_REFL); this.group.add(ring); this.ring = ring;
    // impostors
    // impostors of five kinds: three broadleaf canopy trees, the banyan and a palm; each baked from two sides
    const K = this.treeKit(), palm = (() => { let best = null; this.models.tropical?.scene.traverse(o => { if (!best && /Palm/.test(o.name) && o.children.length) best = o; }); return best; })();
    const kinds = [[K.large, 0.2, 1], [K.large9, 0.18, 1.08], [K.large1, 0.14, 1.02], [K.med2, 0.13, 0.8], [K.med10, 0.1, 0.85], [K.med11, 0.08, 0.78], [K.banyan, 0.08, 0.95], [palm, 0.13, 0.55]].filter(k => k[0]);
    const cards = kinds.map(([o]) => _imps.get(o) || _imps.set(o, this.bakeImpostor(o)).get(o)), cum = []; kinds.reduce((a, k, i) => (cum[i] = a + k[1]), 0);
    const pickKind = () => { const r = Math.random() * cum[cum.length - 1]; return cum.findIndex(c => r <= c); };
    const spots = cards.map(() => []), D = Math.max(0.5, this.D), big = this.trees.filter(t => t.r > 1.5); // ruins and the tower stay clear
    const okFloor = (x, z) => { if (pondD(x, z) < 14) return false; for (const zn of Object.values(ZONES)) if (Math.hypot(x - zn.x, z - zn.z) < zn.r + 10) return false; return true; };
    for (let i = 0, n = 0; n < 12500 * D && i < 150000; i++) { // valley walls and the far end, beyond the real trees
      const x = rand(-545, 545), z = rand(-320, 775), d = Math.hypot(x, z); if (d < 200 || big.some(t => Math.hypot(t.x - x, t.z - z) < 22)) continue;
      const wall = Math.abs(x) > this.hx - 15 || z > this.z1 + 10 || z < -25; if (!wall || !okFloor(x, z)) continue;
      if (Math.sin(x * 0.02 + z * 0.013) + Math.sin(x * 0.05 - z * 0.04) * 0.5 < -0.9) continue; // a few clearings
      spots[pickKind()].push([x, groundAt(x, z), z]); n++;
    }
    for (let i = 0, n = 0; n < 11000 * D && i < 120000; i++) { // the slopes of the ridges, thinning towards the tops
      const a = Math.random() * 6.283, r = rand(R0 + 10, R0 + 900), x = Math.sin(a) * r, z = 150 + Math.cos(a) * r; if (Math.abs(x) < 545 && z > -320 && z < 775) continue;
      const h = this.mtnH(x, z); if (h > 320 || Math.random() < smooth(160, 320, h) * 0.8) continue; spots[pickKind()].push([x, h, z]); n++;
    }
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3();
    cards.forEach((c, k) => {
      const ks = kinds[k][2];
      const mats = spots[k].map(([x, y, z]) => { const s = rand(19, 30) * ks * (1 + Math.min(1, Math.hypot(x, z) / 1500) * 0.6) * (Math.random() < 0.07 ? rand(1.4, 1.75) : 1); /* emergents break the skyline */ q.setFromAxisAngle(v.set(0, 1, 0), Math.atan2(-x, -z) + Math.floor(Math.random() * 4) * Math.PI / 2 + rand(-0.3, 0.3)); /* one card faces the hide (either baked view, front or back) */ return m.clone().compose(new THREE.Vector3(x, y - 0.5, z), q, sc.set(s, s * rand(0.9, 1.1), s)); }); // turned half round for variety, not mirrored (a mirrored card's normal map lights from the wrong side)
      const cols = spots[k].map(() => { const u = Math.random(); // a mixed canopy: most crowns green, some yellow-green or deep blue-green, a few bronze with new leaves
        const [h, sat, l] = u < 0.1 ? [rand(0.15, 0.2), rand(0.35, 0.5), rand(0.55, 0.64)] : u < 0.18 ? [rand(0.3, 0.4), rand(0.2, 0.35), rand(0.32, 0.4)] : u < 0.21 ? [rand(0.04, 0.09), rand(0.3, 0.45), rand(0.48, 0.56)] : [rand(0.16, 0.34), rand(0.15, 0.38), rand(0.4, 0.55)];
        return new THREE.Color().setHSL(h, sat, l).multiplyScalar(1.9); });
      chunked(this.group, c.geo, c.mat, mats, { cast: false, receive: false, cell: 800, colors: cols, kind: 'impostor', refl: true });
    });
    // stand-ins for the real trees and palms, seen only by the river mirror
    const palmK = kinds.findIndex(k => k[0] === palm);
    for (const [k, list] of [[0, this.reflTrees.filter(t => !t.palm)], [palmK, this.reflTrees.filter(t => t.palm)]]) {
      if (k < 0 || !list.length) continue; const c = cards[k];
      const near = list.map(t => { const p = new THREE.Vector3().setFromMatrixPosition(t.m), s = t.h * t.m.getMaxScaleOnAxis() * c.k; q.setFromAxisAngle(v.set(0, 1, 0), Math.atan2(-p.x, -p.z)); return m.clone().compose(p, q, sc.set(s, s, s)); });
      chunked(this.group, c.geo, c.mat, near, { cast: false, receive: false, cell: 400, colors: near.map(() => new THREE.Color(1.35, 1.35, 1.35)), kind: 'refl-impostor', layer: LAYER_REFL });
    }
  }
  // Tree stand-ins for the far forest (reviewer R1: the far trees "read as flat card trees"). Each tree is baked from two
  // sides into a colour map (unlit leaf colour, darkened deep inside the canopy) and a normal map (leaf normals blended with
  // a rounded canopy normal), so the cards are lit by each map's own sun and show a lit side and a shaded side.
  bakeImpostor(root) {
    const r = this.engine.renderer, S = this.D >= 0.9 ? 1024 : 768, opt = { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, anisotropy: 4 };
    const rt = new THREE.WebGLRenderTarget(S * 2, S, opt), rtN = new THREE.WebGLRenderTarget(S * 2, S, opt);
    const scn = new THREE.Scene(), o = root.clone(true); o.position.set(0, 0, 0); o.rotation.set(0, 0, 0); o.scale.set(1, 1, 1); o.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(o), size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3()), half = Math.max(size.x, size.z, size.y) / 2 * 1.02;
    const U = { uC: { value: c }, uR: { value: new THREE.Vector3(Math.max(size.x, 0.1) / 2, Math.max(size.y, 0.1) / 2, Math.max(size.z, 0.1) / 2) }, uNormal: { value: 0 } };
    const mats = [];
    o.traverse(m => { if (!m.isMesh) return; const om = m.material, cut = om.alphaTest > 0 || om.transparent, leafy = cut;
      const bm = new THREE.MeshBasicMaterial({ map: om.map, color: om.color, alphaTest: cut ? 0.66 : 0, side: THREE.DoubleSide }); // above the leaf texture's dark edge fringe
      bm.onBeforeCompile = sh => { Object.assign(sh.uniforms, U);
        sh.vertexShader = 'varying vec3 vWP; varying vec3 vVN;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vWP = (modelMatrix * vec4(position, 1.0)).xyz; vVN = normalize(normalMatrix * normal);');
        sh.fragmentShader = 'uniform vec3 uC; uniform vec3 uR; uniform float uNormal; varying vec3 vWP; varying vec3 vVN;\n' + sh.fragmentShader
          .replace('#include <alphatest_fragment>', '#include <alphatest_fragment>\n' + (leafy ? 'diffuseColor.rgb /= max(diffuseColor.a, 0.45);' : '')) // leaf edges carry black from under the cut-out: lift it back
          .replace('#include <opaque_fragment>', `
          vec3 q = (vWP - uC) / uR; float rr = length(q);
          float ao = mix(0.72, 1.0, smoothstep(0.25, 0.95, rr)) * mix(0.88, 1.0, smoothstep(-0.6, 0.6, q.y)); // deep and low in the crown is a little darker (the baked shadows below do most of it)
          vec3 n = normalize(vVN) * (gl_FrontFacing ? 1.0 : -1.0);
          vec3 sN = normalize((viewMatrix * vec4(normalize(q * vec3(1.0, 0.8, 1.0)), 0.0)).xyz + vec3(0.0, 0.0, 0.9)); // a leafy crown's edge is thin and catches light: no dark rim
          n = normalize(mix(n, sN, ${leafy ? '0.65' : '0.35'}));
          outgoingLight = uNormal > 0.5 ? n * 0.5 + 0.5 : outgoingLight * ao;
          #include <opaque_fragment>`); };
      bm.customProgramCacheKey = () => 'impbake-' + (leafy ? 1 : 0); m.material = bm; mats.push(bm); });
    scn.add(o);
    const cam = new THREE.OrthographicCamera(-half, half, half, -half, 0.1, half * 8);
    const prevT = r.getRenderTarget(), prevC = r.getClearColor(new THREE.Color()), prevA = r.getClearAlpha(), prevAC = r.autoClear, prevSh = r.shadowMap.enabled;
    r.shadowMap.enabled = false; r.autoClear = false;
    // view 0 from +z (card facing +z, u along +x); view 1 from -x (card facing -x, u along +z): camera right = card u, so the baked view-space normal is the card's tangent-space normal
    // three.js premultiplies the clear colour by its alpha, so a transparent clear is black whatever colour is asked for: the colour
    // bake's surround is filled from the crown below (composite), and the normal bake is cleared opaque to a flat normal (its alpha is unused)
    for (const [target, isN, clr] of [[rt, 0, 0x000000], [rtN, 1, 0x8080ff]]) {
      U.uNormal.value = isN; r.setRenderTarget(target); r.setClearColor(clr, isN ? 1 : 0); r.clear();
      [[0, 0, 1], [-1, 0, 0]].forEach(([dx, dy, dz], i) => { target.viewport.set(i * S, 0, S, S); target.scissor.set(i * S, 0, S, S); target.scissorTest = true; r.setRenderTarget(target);
        cam.position.set(c.x + dx * half * 4, c.y, c.z + dz * half * 4); cam.up.set(0, 1, 0); cam.lookAt(c.x, c.y, c.z); cam.updateMatrixWorld(); r.render(scn, cam); });
      target.scissorTest = false; target.viewport.set(0, 0, S * 2, S);
    }
    // sky light with real shadows (R1, owner: far trees "still read as flat cards" without the scope): the shade under every
    // clump of leaves is baked into the colour, so a crown keeps its lumps when it is only a few dozen pixels across
    const rtO = new THREE.WebGLRenderTarget(S * 2, S), oScn = new THREE.Scene(), oc = root.clone(true), oMats = [];
    oc.position.set(0, 0, 0); oc.rotation.set(0, 0, 0); oc.scale.set(1, 1, 1); oc.updateMatrixWorld(true);
    oc.traverse(m => { if (!m.isMesh) return; const om = m.material, cut = om.alphaTest > 0 || om.transparent;
      const lm = new THREE.MeshLambertMaterial({ map: om.map, alphaTest: cut ? 0.66 : 0, side: THREE.DoubleSide });
      lm.onBeforeCompile = sh => { sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb = vec3(1.0);'); };
      lm.customProgramCacheKey = () => 'impocc'; m.material = lm; m.castShadow = m.receiveShadow = true; oMats.push(lm); });
    const sun = new THREE.DirectionalLight(0xffffff, 2.6); sun.position.set(c.x + half * 0.7, c.y + half * 3, c.z + half * 0.9); sun.target.position.copy(c);
    sun.castShadow = true; Object.assign(sun.shadow.camera, { left: -half * 1.3, right: half * 1.3, top: half * 1.3, bottom: -half * 1.3, near: 0.1, far: half * 8 });
    sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.02; sun.shadow.radius = 3;
    oScn.add(oc, sun, sun.target, new THREE.AmbientLight(0xffffff, 0.5));
    r.shadowMap.enabled = true; r.shadowMap.needsUpdate = true; r.setRenderTarget(rtO); r.setClearColor(0x000000, 0); r.clear();
    [[0, 0, 1], [-1, 0, 0]].forEach(([dx, dy, dz], i) => { rtO.viewport.set(i * S, 0, S, S); rtO.scissor.set(i * S, 0, S, S); rtO.scissorTest = true; r.setRenderTarget(rtO);
      cam.position.set(c.x + dx * half * 4, c.y, c.z + dz * half * 4); cam.up.set(0, 1, 0); cam.lookAt(c.x, c.y, c.z); cam.updateMatrixWorld(); r.render(oScn, cam); });
    rtO.scissorTest = false; rtO.viewport.set(0, 0, S * 2, S);
    const rtA = new THREE.WebGLRenderTarget(S * 2, S, opt), comp = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      uniforms: { tA: { value: rt.texture }, tO: { value: rtO.texture }, uTx: { value: new THREE.Vector2(1 / (S * 2), 1 / S) } }, depthTest: false, depthWrite: false,
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `uniform sampler2D tA, tO; uniform vec2 uTx; varying vec2 vUv;
        vec3 lit(vec2 uv) { vec4 a = textureLod(tA, uv, 0.0), o = textureLod(tO, uv, 0.0); float occ = o.a > 0.5 ? smoothstep(0.16, 0.8, dot(o.rgb, vec3(0.3333))) : 0.75; return a.rgb * mix(0.42, 1.08, occ); }
        void main() { vec4 a = textureLod(tA, vUv, 0.0);
          if (a.a > 0.5) { gl_FragColor = vec4(lit(vUv), 1.0); return; }
          // outside the crown: the colour of the nearest leaves (rings growing to ~40 texels), so the mip levels blend leaf into leaf
          // instead of leaf into black, which drew a dark ink line round every crown at range
          for (int i = 0; i < 9; i++) { float rad = pow(1.6, float(i)); vec3 s = vec3(0.0); float n = 0.0;
            for (int k = 0; k < 8; k++) { float an = float(k) * 0.7853982 + float(i) * 0.3; vec2 uv = vUv + vec2(cos(an), sin(an)) * rad * uTx;
              if (textureLod(tA, uv, 0.0).a > 0.5) { s += lit(uv); n += 1.0; } }
            if (n > 0.0) { gl_FragColor = vec4(s / n, 0.0); return; } }
          gl_FragColor = vec4(0.03, 0.06, 0.012, 0.0); }` }));
    const cScn = new THREE.Scene(); cScn.add(comp); r.setRenderTarget(rtA); r.setClearColor(0x55703a, 0); r.clear(); r.render(cScn, Object.assign(new THREE.Camera(), { updateProjectionMatrix() {} })); /* the renderer calls this on every camera when the depth is reversed; a bare Camera has none */
    rt.dispose(); rtO.dispose(); comp.geometry.dispose(); comp.material.dispose(); oMats.forEach(m => m.dispose()); sun.shadow.map?.dispose();
    r.setRenderTarget(prevT); r.setClearColor(prevC, prevA); r.autoClear = prevAC; r.shadowMap.enabled = prevSh; r.shadowMap.needsUpdate = true; mats.forEach(m => m.dispose());
    // two crossed cards, base at the ground, height 1; the card's frame spans the tree's bounding square
    const fy0 = (box.min.y - (c.y - half)) / (2 * half), w = 1 / (1 - fy0) / 2, P = [], UV = [], N = [], I = [];
    [[1, 0, [0, 0, 1]], [0, 1, [-1, 0, 0]]].forEach(([ax, az, nn], i) => { const b = P.length / 3, u0 = i * 0.5;
      for (const [px, py, u, vv] of [[-w, 0, u0, fy0], [w, 0, u0 + 0.5, fy0], [w, 1, u0 + 0.5, 1], [-w, 1, u0, 1]]) { P.push(px * ax, py, px * az); UV.push(u, vv); N.push(...nn); }
      I.push(b, b + 1, b + 2, b, b + 2, b + 3); });
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); geo.setIndex(I);
    const mat = new THREE.MeshLambertMaterial({ map: rtA.texture, normalMap: rtN.texture, alphaTest: 0.45, side: THREE.DoubleSide }); mat.userData.rt = rtA; mat.userData.rtN = rtN; // kept for inspecting the bake
    // lighting normal: a rounded crown from the tree's own position, bulging towards the eye, the same on both crossed cards
    // (so no seam where they meet), with the baked leaf normals adding the detail
    mat.onBeforeCompile = sh => {
      sh.vertexShader = 'varying vec3 vSphC; varying vec2 vSphR; varying vec3 vSphP; varying float vCardY;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        vCardY = position.y;
        #ifdef USE_INSTANCING
        { mat4 mi = modelMatrix * instanceMatrix; vSphC = (mi * vec4(0.0, 0.6, 0.0, 1.0)).xyz; vSphP = (mi * vec4(position, 1.0)).xyz;
          vSphR = vec2(length(mi[0].xyz) * ${w.toFixed(4)}, length(mi[1].xyz) * 0.44); }
        #endif`);
      // the offset from the crown centre measured across the view (both cards agree at every pixel), then bulged towards the eye
      sh.fragmentShader = 'varying vec3 vSphC; varying vec2 vSphR; varying vec3 vSphP; varying float vCardY;\n' + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
        diffuseColor.rgb *= mix(0.6, 1.0, smoothstep(0.08, 0.72, vCardY)); // the lower crown and the space under the canopy are in shade`).replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        #ifdef USE_INSTANCING
        { vec3 toC = normalize(cameraPosition - vSphC), off = vSphP - vSphC; off -= dot(off, toC) * toC;
          vec3 e = off / vec3(vSphR.x, vSphR.y, vSphR.x); float rr = min(length(e), 1.0);
          vec3 sn = normalize(e * 0.6 + toC * (0.5 + 0.6 * sqrt(1.0 - rr * rr)) + vec3(0.0, 0.25, 0.0));
          normal = normalize(mix((viewMatrix * vec4(sn, 0.0)).xyz, normal, 0.3)); }
        #endif`).replace('#include <alphatest_fragment>', `diffuseColor.a *= smoothstep(0.2, 0.55, abs(dot(normalize(vNormal), normalize(vViewPosition)))); // the side-on card fades: one clean view, no seam, no pole
        #include <alphatest_fragment>`); };
    mat.customProgramCacheKey = () => 'impsph-' + w.toFixed(3); steadyAlpha(mat, 'imp');
    geo.userData.keep = mat.userData.keep = true; // shared by every map
    return { geo, mat, k: (c.y + half - box.min.y) / size.y };
  }
  buildMist() { // soft low cloud banks over the river and the valley floor (dawn, monsoon, legend)
    const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d');
    for (let i = 0; i < 70; i++) { const px = 128 + rand(-105, 105), py = 140 + rand(-24, 24), r = rand(14, 52); /* R2 "uniform mist": wisps and gaps, not one soft band */ const g = x.createRadialGradient(px, py, 0, px, py, r); g.addColorStop(0, 'rgba(255,255,255,0.10)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 256, 256); }
    const fade = x.createLinearGradient(0, 0, 0, 256); fade.addColorStop(0, 'rgba(0,0,0,1)'); fade.addColorStop(0.35, 'rgba(0,0,0,0)'); fade.addColorStop(0.7, 'rgba(0,0,0,0)'); fade.addColorStop(1, 'rgba(0,0,0,1)');
    x.globalCompositeOperation = 'destination-out'; x.fillStyle = fade; x.fillRect(0, 0, 256, 256);
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; this.ownTex.push(tex);
    this.mist = new THREE.Group(); this.mistMats = []; const wet = !!this.map.pond, HX = this.hx, Z1 = this.z1;
    for (let i = 0; i < 34; i++) {
      const m = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0.5, fog: true, color: 0xffffff });
      const s = new THREE.Sprite(m); const onRiver = wet && i < 8; let px = rand(-HX, HX); let pz = onRiver ? 0 : rand(60, Z1 + 30); if (onRiver) { const pp = pondPoint(rand(0, 6.283), -rand(4, 14)); px = pp.x; pz = pp.z; } else if (pondD(px, pz) < 20) pz += 70;
      const w = onRiver ? rand(30, 80) : rand(50, 110); s.scale.set(w, w * rand(0.14, 0.24), 1); m.userData.k = rand(0.35, 1.15); s.position.set(px, Math.max(heightAt(px, pz), WATER_Y) + w * (onRiver ? 0.09 : 0.06), pz); s.userData.v = rand(0.3, 0.9);
      this.mist.add(s); this.mistMats.push(m);
    }
    this.mist.visible = false; this.scene.add(this.mist);
  }
  buildBirds() { // flocks that burst out of the canopy at a shot
    // a small bird silhouette: diamond body, tail fan, keel, and a jointed wing (elbow + primaries) whose flap grows toward the tip
    const P = [], W = [];
    const tri = (a, b, c) => { P.push(...a, ...b, ...c); W.push(a[3] ?? 0, b[3] ?? 0, c[3] ?? 0); };
    const v = (x, y, z, w = 0) => { const r = [x, y, z]; r[3] = w; return r; };
    const H = v(0, 0.01, 0.2), L = v(-0.035, 0, 0.03), R = v(0.035, 0, 0.03), Tb = v(0, 0, -0.13);
    tri(H, L, R); tri(L, Tb, R); tri(H, v(0, -0.04, 0.03), Tb); tri(Tb, v(-0.075, 0, -0.27), v(0.075, 0, -0.27));
    for (const sx of [1, -1]) {
      const A = v(0.03 * sx, 0, 0.07), B = v(0.03 * sx, 0, -0.06), C = v(0.2 * sx, 0.01, 0.05, 0.45), D = v(0.2 * sx, 0.01, -0.09, 0.45);
      const T1 = v(0.43 * sx, 0, -0.01, 1), T2 = v(0.45 * sx, 0, -0.12, 1);
      tri(A, C, B); tri(B, C, D); tri(C, T1, T2); tri(C, T2, D);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute('wing', new THREE.Float32BufferAttribute(W, 1));
    g.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ color: 0x2e241a, roughness: 0.85, side: THREE.DoubleSide, fog: true });
    mat.onBeforeCompile = sh => { sh.uniforms.uTime = wind; sh.vertexShader = 'uniform float uTime; attribute float wing;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nfloat ph = uTime*14.0 + float(gl_InstanceID)*1.7; transformed.y += wing * sin(ph) * 0.26 + wing * wing * sin(ph - 0.6) * 0.08;'); };
    this.birds = new THREE.InstancedMesh(g, mat, 90); this.birds.frustumCulled = false; this.group.add(this.birds);
    this.flock = []; for (let i = 0; i < 90; i++) this.flock.push({ p: new THREE.Vector3(0, -999, 0), v: new THREE.Vector3(), life: 0 });
  }
  scareBirds(at, n = 30) {
    let k = 0;
    for (const b of this.flock) { if (b.life > 0 || k >= n) continue; k++;
      b.p.set(at.x + rand(-25, 25), heightAt(at.x, at.z) + rand(8, 18), at.z + rand(-25, 25)); b.v.set(rand(-1, 1), rand(0.4, 1.0), rand(-1, 1)).normalize().multiplyScalar(rand(9, 15)); b.life = rand(6, 10); }
  }
  buildRain() {
    // far rain: hairlines in a box centred on the eye (it was 10 m behind to 70 m ahead along one world axis, so facing some ways
    // there was almost none on the player's side); far off they overlap into the grey sheets of a downpour
    // R2 (L4.1, L4.3): thinner and fainter, and none within ~10 m (a hairline next to the eye crossed the whole screen)
    const N = 9000, g = new THREE.BufferGeometry(), p = new Float32Array(N * 6);
    for (let i = 0; i < N; i++) { const x = rand(-45, 45), y = rand(0, 30), z = rand(-45, 45); p.set([x, y, z, x + 0.04, y - 0.7, z], i * 6); }
    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    const m = markReactive(new THREE.ShaderMaterial({ uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uCol: { value: new THREE.Color(0xa4b0b8) }, uOp: { value: 0.16 } }]), transparent: true, depthWrite: false, fog: true,
      vertexShader: `varying float vA;
        #include <fog_pars_vertex>
        void main() { vec4 mvPosition = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mvPosition; vA = smoothstep(6.0, 14.0, length(position.xz));
          #include <fog_vertex>
        }`,
      fragmentShader: `uniform vec3 uCol; uniform float uOp; varying float vA;
        #include <fog_pars_fragment>
        void main() { gl_FragColor = vec4(uCol, uOp * vA);
          #include <fog_fragment>
        }` }));
    this.rain = new THREE.LineSegments(g, m); this.rain.frustumCulled = false; this.rain.visible = false; this.scene.add(this.rain);
    this.buildNearRain(); this.buildGroundSplashes();
  }
  // Near rain: streaks with a real width (4 mm, 55 cm of motion blur) within 12 m of the eye, so close drops look bigger than far ones.
  // Each streak falls through a box that wraps round the eye on the GPU (they stay put in the world as the view sways). Faded out in the
  // scope: a scope focused far away does not show drops a few metres off.
  buildNearRain() {
    const N = this.D >= 0.3 ? 6400 : 3200, cn = new Float32Array(N * 8), sd = new Float32Array(N * 16), idx = new Uint32Array(N * 6);
    for (let i = 0; i < N; i++) { const s4 = [Math.random(), Math.random(), Math.random(), Math.random()];
      cn.set([-1, 0, 1, 0, 1, 1, -1, 1], i * 8); for (let k = 0; k < 4; k++) sd.set(s4, i * 16 + k * 4);
      const o = i * 4; idx.set([o, o + 1, o + 2, o, o + 2, o + 3], i * 6); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 12), 3));
    g.setAttribute('corner', new THREE.BufferAttribute(cn, 2)); g.setAttribute('seed', new THREE.BufferAttribute(sd, 4)); g.setIndex(new THREE.BufferAttribute(idx, 1));
    this.nearRainU = { uTime: wind, uRain: { value: 0 }, uZoom: this.seeZoom, uSlant: { value: new THREE.Vector2(0.08, 0.03) }, uCol: { value: new THREE.Color(0xdfe7ee) } };
    const m = new THREE.ShaderMaterial({ uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {}]), transparent: true, depthWrite: false, fog: true, side: THREE.DoubleSide,
      vertexShader: `attribute vec2 corner; attribute vec4 seed; uniform float uTime, uRain, uZoom; uniform vec2 uSlant; varying float vA; varying vec2 vC;
        #include <fog_pars_vertex>
        void main() {
          vec3 B = vec3(24.0, 16.0, 24.0), ax = normalize(vec3(uSlant.x, -1.0, uSlant.y));
          vec3 q = seed.xyz * B + ax * uTime * (8.0 + seed.w * 2.5);                  // falling at 8-10.5 m/s
          vec3 rel = mod(q - cameraPosition, B) - 0.5 * B; rel.y += 2.0;               // a box round the eye, a little more above than below
          vec3 wp = cameraPosition + rel, side = normalize(cross(ax, rel));
          vec3 v = wp + side * corner.x * 0.002 - ax * corner.y * (0.4 + seed.w * 0.3); // the tail trails up behind the head
          vec4 mvPosition = viewMatrix * vec4(v, 1.0); gl_Position = projectionMatrix * mvPosition;
          float d = length(rel);
          vA = uRain * smoothstep(0.6, 1.6, d) * (1.0 - smoothstep(8.0, 12.0, d)) * (1.0 - smoothstep(1.4, 2.6, uZoom)) * (0.55 + 0.45 * seed.w);
          vC = corner;
          #include <fog_vertex>
        }`,
      fragmentShader: `uniform vec3 uCol; varying float vA; varying vec2 vC;
        #include <fog_pars_fragment>
        void main() { float a = vA * 0.5 * (1.0 - vC.y * 0.8) * (1.0 - vC.x * vC.x); if (a < 0.004) discard;
          gl_FragColor = vec4(uCol, a);
          #include <fog_fragment>
        }` });
    Object.assign(m.uniforms, this.nearRainU); markReactive(m);
    this.nearRain = new THREE.Mesh(g, m); this.nearRain.frustumCulled = false; this.nearRain.visible = false; this.nearRain.renderOrder = 4; this.scene.add(this.nearRain);
  }
  // Drops landing on the ground round the hide (the water has its own): crowns on dry land within 16 m, each hopping to a new spot
  // within 35 cm every cycle. The hide never moves, so the spots are laid on the ground once.
  buildGroundSplashes() {
    this.ensureSplashU();
    const N = this.D >= 0.3 ? 3600 : 1800, pos = new Float32Array(N * 3), seed = new Float32Array(N * 3); let n = 0;
    for (let tries = 0; n < N && tries < N * 4; tries++) {
      const th = Math.random() * Math.PI * 2, r = 1.2 + Math.sqrt(Math.random()) * 15, x = HIDE.x + Math.sin(th) * r, z = HIDE.z + Math.cos(th) * r;
      if (pondD(x, z) < 0.4) continue;
      pos.set([x, groundAt(x, z) + 0.08, z], n * 3); /* above the mesh between its vertices: a point sprite is hidden whole if its centre is under the ground */ seed.set([Math.random() * 10, Math.random(), Math.random()], n * 3); n++; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos.subarray(0, n * 3), 3)); g.setAttribute('seed', new THREE.BufferAttribute(seed.subarray(0, n * 3), 3));
    this.groundSplash = new THREE.Points(g, this.crownMat(0.35, 0.05, 0.8)); /* smaller and fainter than on the water: seen from 2-16 m, not 50-200 */ this.groundSplash.frustumCulled = false; this.groundSplash.visible = false; this.groundSplash.renderOrder = 3; this.group.add(this.groundSplash);
  }
  // Rain on the water: every few hundred milliseconds each of ~7,000 points pops up as a little crown where a drop lands, somewhere new each
  // time (moved by a hash of its cycle), all on the GPU. Only in rain; fades with seen distance and the fog.
  ensureSplashU() { if (!this.splashU) this.splashU = { uTime: wind, uRain: { value: 0 }, uZoom: this.seeZoom, uH: { value: 400 } }; }
  // A drop's crown: each point jumps up and falls back at a new spot (within uJ metres) every cycle. Used on the water and the ground.
  crownMat(jitter, size = 0.09, op = 1) {
    const m = new THREE.ShaderMaterial({ uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {}]), transparent: true, depthWrite: false, fog: true,
      vertexShader: `attribute vec3 seed; uniform float uTime, uRain, uZoom, uH, uJ, uS, uOp; varying float vA;
        #include <fog_pars_vertex>
        void main() {
          float cyc = uTime * (1.3 + seed.y * 1.0) + seed.x, id = floor(cyc), u = fract(cyc) / 0.24;
          vec3 p = position; p.x += (fract(sin(id * 12.9898 + seed.z * 78.233) * 43758.5) - 0.5) * uJ; p.z += (fract(sin(id * 39.346 + seed.z * 11.135) * 24634.6) - 0.5) * uJ;
          p.y += u < 1.0 ? 4.0 * u * (1.0 - u) * (0.05 + seed.y * 0.06) : 0.0;              // the crown jumps up and falls back
          vec4 mvPosition = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mvPosition;
          float d = -mvPosition.z, eD = d / uZoom;
          vA = u < 1.0 ? (1.0 - u * 0.6) * uRain * uOp * (1.0 - smoothstep(90.0, 260.0, eD)) : 0.0;
          gl_PointSize = vA > 0.001 ? max(2.2 * min(1.0, uS / 0.09 + 0.4), uS * projectionMatrix[1][1] * uH / d) : 0.0;
          #include <fog_vertex>
        }`,
      fragmentShader: `varying float vA;
        #include <fog_pars_fragment>
        void main() { vec2 q = gl_PointCoord * 2.0 - 1.0; q.x *= 1.7; float r = dot(q, q); if (r > 1.0) discard;   // a narrow upright splash
          gl_FragColor = vec4(vec3(1.0, 1.02, 1.04), vA * min(1.0, 1.4 * (1.0 - r)));
          #include <fog_fragment>
        }` });
    Object.assign(m.uniforms, this.splashU, { uJ: { value: jitter }, uS: { value: size }, uOp: { value: op } }); return markReactive(m);
  }
  buildSplashes(c) {
    const N = this.D >= 0.3 ? 16000 : 8000, pos = new Float32Array(N * 3), seed = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) { const th = rand(0, Math.PI * 2), e = pondPoint(th, -0.6), u = Math.sqrt(Math.random()); pos.set([c.x + (e.x - c.x) * u, WATER_Y + 0.01, c.z + (e.z - c.z) * u], i * 3); seed.set([Math.random() * 10, Math.random(), Math.random() * 100], i * 3); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('seed', new THREE.BufferAttribute(seed, 3));
    this.ensureSplashU();
    const m = this.crownMat(1.8);
    this.splash = new THREE.Points(g, m); this.splash.frustumCulled = false; this.splash.visible = false; this.splash.renderOrder = 3; this.group.add(this.splash);
    // ...and where each crown fell, a ring spreads out to ~30 cm and fades. Seen from the hide the ring is squashed flat by the low
    // angle (to the sine of the view's dip), so far off it reads as the short bright glint that rain makes on distant water.
    const rm = new THREE.ShaderMaterial({ uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {}]), transparent: true, depthWrite: false, fog: true,
      vertexShader: `attribute vec3 seed; uniform float uTime, uRain, uZoom, uH; varying float vA, vR, vS;
        #include <fog_pars_vertex>
        void main() {
          float cyc = uTime * (1.3 + seed.y * 1.0) + seed.x, id = floor(cyc), u = fract(cyc) / 0.7;
          vec3 p = position; p.x += (fract(sin(id * 12.9898 + seed.z * 78.233) * 43758.5) - 0.5) * 1.8; p.z += (fract(sin(id * 39.346 + seed.z * 11.135) * 24634.6) - 0.5) * 1.8;
          vec4 mvPosition = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mvPosition;
          float d = -mvPosition.z, eD = d / uZoom, rad = 0.04 + 0.26 * sqrt(min(u, 1.0));
          vS = max(0.06, abs(normalize(p - cameraPosition).y));                       // how squashed the ring looks from here
          vR = u;
          vA = u < 1.0 ? (1.0 - u) * (1.0 - u) * uRain * (1.0 - smoothstep(90.0, 300.0, eD)) * (0.6 + 0.4 * seed.y) : 0.0;
          gl_PointSize = vA > 0.002 ? max(3.0, 2.0 * rad * projectionMatrix[1][1] * uH / d) : 0.0;
          #include <fog_vertex>
        }`,
      fragmentShader: `varying float vA, vR, vS;
        #include <fog_pars_fragment>
        void main() { vec2 q = gl_PointCoord * 2.0 - 1.0; q.y /= vS; float r = length(q); if (r > 1.0) discard;
          float band = 1.0 - smoothstep(0.0, 0.22 + vR * 0.1, abs(r - 0.82));            // the bright crest of the ring
          float lit = 0.65 + 0.35 * clamp(-q.y * vS * 3.0, -1.0, 1.0);                 // the near side catches more sky
          gl_FragColor = vec4(vec3(0.92, 0.95, 0.97), vA * band * lit * 1.0);
          #include <fog_fragment>
        }` });
    Object.assign(rm.uniforms, this.splashU); markReactive(rm);
    this.ripples = new THREE.Points(g, rm); this.ripples.frustumCulled = false; this.ripples.renderOrder = 2; this.splash.add(this.ripples);
  }
  buildFireflies() {
    const N = 500, g = new THREE.BufferGeometry(), p = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) { const x = rand(-120, 120), z = rand(30, 260); p.set([x, heightAt(x, z) + rand(0.4, 3), z], i * 3); }
    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    this.fireflies = new THREE.Points(g, new THREE.PointsMaterial({ size: 0.12, color: 0xd8ff8a, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.fireflies.visible = false; this.scene.add(this.fireflies);
  }
  buildMotes() {
    const N = 1600, g = new THREE.BufferGeometry(), p = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) p.set([rand(-30, 30), rand(-2, 12), rand(2, 60)], i * 3);
    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    this.motes = new THREE.Points(g, new THREE.PointsMaterial({ size: 0.03, color: 0xffe2b0, transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.motes.position.copy(HIDE); this.scene.add(this.motes);
  }
  setPreset(p, hunt) {
    if (this.ring) this.ring.material.color.setScalar(p.night ? 0.22 : 1); /* moonlit far ridges stay darker than the night sky */
    this.soakU.value = hunt?.rain ? 1 : this.map.id === 'marsh' ? 0.45 : 0;
    this.rain.visible = !!hunt?.rain; this.fireflies.visible = !!p.night; if (this.waterU) this.waterU.uRain.value = hunt?.rain ? 1 : 0; if (this.splashU) this.splashU.uRain.value = hunt?.rain ? 1 : 0; if (this.splash) this.splash.visible = !!hunt?.rain; if (this.groundSplash) this.groundSplash.visible = !!hunt?.rain; if (this.nearRain) { this.nearRain.visible = !!hunt?.rain; this.nearRainU.uRain.value = hunt?.rain ? 1 : 0; }
    this.mist.visible = ['dawn', 'monsoon', 'legend', 'dusk'].includes(hunt?.preset || ''); const mc = new THREE.Color(p.fog).lerp(new THREE.Color(0xffffff), 0.35);
    this.mistMats.forEach((m, i) => { m.color.copy(mc); m.userData.base = m.opacity = (m.userData.k ?? 1) * (hunt?.preset === 'dusk' ? 0.12 : hunt?.preset === 'monsoon' ? (this.map.pond?.ax > 100 ? 0.22 : 0.36) : 0.2) * (i < 8 && this.map.pond ? 0.45 : 1); }); // thin over the river, so the water shows
    this._mistDim = -1;
    this.motes.visible = false; // the drifting dust read as dots in the sky
    this.terrainMat.roughness = p.wet ? 0.55 : 1; this.terrainMat.needsUpdate = true;
    this.life.setPreset(p, hunt, this.engine.sunDir);
    this.engine.bakeFarShadow(this.scene, new THREE.Vector3(0, 0, 200), 480); // the whole-map sun shadow for this light
  }
  // The animals near the camera push the plants they move through (addWind); a running animal leaves a short wake that springs back,
  // and a fallen body keeps the grass under it pressed flat (so blades do not poke up through it).
  setPush(list, t, cam) {
    const P = push.value, c = cam.position, src = [];
    if (this.noPush) { for (const v of P) v.w = 0; return; } // for comparing captures
    for (const a of list) {
      if (!a.visible || a.state === 'gone' || a.inWater > 0) continue;
      const d = Math.hypot(a.pos.x - c.x, a.pos.z - c.z); if (d > 160) continue;
      const r = Math.max(0.6, (a.tpl.halfWidth || 0.4) * 2.2, a.sp.height * 0.8), run = Math.min(1, a.speed / 6), wk = a._wake ||= [];
      if (!wk.t || t - wk.t > 0.22) { wk.unshift([a.pos.x, a.pos.z, run, t]); wk.length = Math.min(wk.length, 3); wk.t = t; }
      src.push([d, a.pos.x, a.pos.z, r, a.state === 'dead' ? 0.6 : 0.45 + 0.55 * run]);
      for (let i = 1; i < wk.length; i++) { const [x, z, rn, t0] = wk[i], f = rn * Math.max(0, 1 - (t - t0) / 0.9); if (f > 0.05) src.push([d + 1, x, z, r * 0.9, f * 0.8]); }
    }
    src.sort((x, y) => x[0] - y[0]);
    for (let i = 0; i < PUSH_N; i++) { const q = src[i]; if (q) P[i].set(q[1], q[2], q[3], q[4]); else P[i].w = 0; }
  }
  update(dt, t, windStrength, camera, windVec) {
    if (camera?.fov) this.seeZoom.value = Math.max(1, 55 / camera.fov);
    if (this.waterU) { const U = this.waterU, ws = Math.min(1, Math.max(0.12, windStrength / 6)); U.uWStr.value += (ws - U.uWStr.value) * Math.min(1, dt * 0.5); U.uWT.value += dt * (0.6 + U.uWStr.value * 1.6);
      if (windVec && windVec.lengthSq() > 1e-4) { const d = new THREE.Vector2(windVec.x, windVec.z).normalize(); U.uWDir.value.lerp(d, Math.min(1, dt * 0.3)).normalize(); }
      U.uZoom.value = this.seeZoom.value; }
    if (this.splashU) this.splashU.uH.value = (this.pxH || 400);
    wind.value = t; gust.value = 0.6 + windStrength * 0.25; this.life.update(dt, t, camera, this.engine.scene.fog.density);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion();
    this.flock.forEach((b, i) => {
      if (b.life > 0) { b.life -= dt; b.v.y -= dt * 0.3; b.v.x += Math.sin(t * 2 + i) * dt * 2; b.p.addScaledVector(b.v, dt); q.setFromUnitVectors(new THREE.Vector3(0, 0, 1), b.v.clone().normalize()); m.compose(b.p, q, new THREE.Vector3(1, 1, 1)); }
      else m.makeScale(0, 0, 0);
      this.birds.setMatrixAt(i, m);
    });
    this.birds.instanceMatrix.needsUpdate = true;
    if (this.rain.visible) { this.rain.position.set(camera.position.x, camera.position.y - 6, camera.position.z); const p = this.rain.geometry.attributes.position; for (let i = 0; i < p.count; i += 2) { let y = p.getY(i) - dt * 22; if (y < -5) y += 35; p.setY(i, y); p.setY(i + 1, y - 0.7); } p.needsUpdate = true; }
    if (this.fireflies.visible) { this.fireflies.material.opacity = 0.6 + 0.4 * Math.sin(t * 3); this.fireflies.rotation.y = Math.sin(t * 0.05) * 0.02; }
    this.motes.rotation.y = t * 0.008;
    if (this.mist.visible && this.scopeDim !== this._mistDim) { this._mistDim = this.scopeDim || 0; for (const m of this.mistMats) m.opacity = (m.userData.base ?? m.opacity) * (1 - 0.8 * this._mistDim); } /* the scope sees through the ground mist more clearly */
    if (this.mist.visible) for (const s of this.mist.children) { s.position.x += s.userData.v * dt * (0.5 + windStrength * 0.2); if (s.position.x > 250) s.position.x = -250; }
  }
  // Trees near the line of a shot, for bullet blocking.
  treesNear(a, b, pad = 2) {
    const ab = new THREE.Vector2(b.x - a.x, b.z - a.z), L = ab.length(); ab.normalize();
    return this.trees.filter(tr => { const px = tr.x - a.x, pz = tr.z - a.z, s = px * ab.x + pz * ab.y; if (s < 0 || s > L) return false; return Math.abs(px * ab.y - pz * ab.x) < tr.r + pad; });
  }
}
