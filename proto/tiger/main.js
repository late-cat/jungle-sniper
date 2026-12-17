// Jungle Sniper: hero tiger test. One clearing at misty dawn, the fur tiger with its own clips plus
// procedural emotion (head look, snarl from the roar's face, eyes closing, death fall), and a sniper scope.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

const A = '/assets-src/';
const $ = s => document.querySelector(s);
const rand = (a, b) => a + Math.random() * (b - a);
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const damp = (cur, target, rate, dt) => cur + (target - cur) * (1 - Math.exp(-rate * dt));

// ---------- renderer, scene, post ----------
const canvas = $('#c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.AgXToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;

const scene = new THREE.Scene();
const FOG = new THREE.Color(0xa7b6a6);
scene.fog = new THREE.FogExp2(FOG, 0.0125);
const camera = new THREE.PerspectiveCamera(42, innerWidth / innerHeight, 0.05, 900);
camera.position.set(4.5, 1.5, 5.5);

const rt = new THREE.WebGLRenderTarget(innerWidth, innerHeight, { type: THREE.HalfFloatType, samples: 4 });
const composer = new EffectComposer(renderer, rt);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.22, 0.65, 0.92);
const bokeh = new BokehPass(scene, camera, { focus: 1.3, aperture: 0.0016, maxblur: 0.006 }); bokeh.enabled = false;
composer.addPass(bokeh);
composer.addPass(bloom);
composer.addPass(new OutputPass());
const finish = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uVig: { value: 0.32 }, uTexel: { value: new THREE.Vector2(1 / innerWidth, 1 / innerHeight) } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uTime, uVig; uniform vec2 uTexel; varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233)) + uTime*7.0) * 43758.5453); }
    void main(){ vec4 c = texture2D(tDiffuse, vUv); vec2 d = vUv - 0.5;
      vec3 blur = (texture2D(tDiffuse, vUv + vec2(uTexel.x, 0.0)).rgb + texture2D(tDiffuse, vUv - vec2(uTexel.x, 0.0)).rgb
                 + texture2D(tDiffuse, vUv + vec2(0.0, uTexel.y)).rgb + texture2D(tDiffuse, vUv - vec2(0.0, uTexel.y)).rgb) * 0.25;
      c.rgb = clamp(c.rgb + (c.rgb - blur) * 0.35, 0.0, 1.0);                // light sharpening for crisp fur and leaves
      float l = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
      c.rgb = mix(vec3(l), c.rgb, 1.07);                                      // a touch more colour
      c.rgb = c.rgb * c.rgb * (3.0 - 2.0 * c.rgb) * 0.35 + c.rgb * 0.65;     // gentle filmic S-curve
      c.rgb *= mix(vec3(0.98, 1.0, 1.03), vec3(1.03, 1.0, 0.95), l);          // cool shadows, warm highlights
      c.rgb *= 1.0 - uVig * dot(d, d) * 2.2;                 // soft vignette
      c.rgb += (h(vUv * 1000.0) - 0.5) * 0.018;              // fine film grain
      gl_FragColor = c; }`,
});
composer.addPass(finish);

// ---------- lighting ----------
const sun = new THREE.DirectionalLight(0xffd6a0, 3.4);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
Object.assign(sun.shadow.camera, { left: -22, right: 22, top: 22, bottom: -22, near: 1, far: 140 });
sun.shadow.bias = -0.0002; sun.shadow.normalBias = 0.025; sun.shadow.radius = 2.5;
scene.add(sun, sun.target);
const fill = new THREE.HemisphereLight(0xcfe0d2, 0x2b2619, 0.35);
scene.add(fill);
function placeSun(elevDeg) {
  const az = THREE.MathUtils.degToRad(215), el = THREE.MathUtils.degToRad(elevDeg);
  sun.position.set(Math.cos(el) * Math.sin(az) * 70, Math.sin(el) * 70, Math.cos(el) * Math.cos(az) * 70);
  sun.target.position.set(0, 0, 0);
  const warm = smooth(4, 40, elevDeg);
  sun.color.setRGB(1.0, 0.72 + 0.2 * warm, 0.48 + 0.4 * warm);
  sun.intensity = 2.2 + 1.8 * smooth(3, 25, elevDeg);
}
placeSun(16);

// ---------- loading ----------
const manager = new THREE.LoadingManager();
manager.onProgress = (url, done, total) => { $('#bar').style.width = `${(done / total) * 100}%`; $('#loadtxt').textContent = `loading the jungle… ${done}/${total}`; };
const gltfLoader = new GLTFLoader(manager).setMeshoptDecoder(MeshoptDecoder);
const texLoader = new THREE.TextureLoader(manager);
const loadGLTF = url => new Promise((res, rej) => gltfLoader.load(url, res, undefined, rej));
const maxAniso = renderer.capabilities.getMaxAnisotropy();
function tex(url, srgb, rep) {
  const t = texLoader.load(url); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = maxAniso;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace; if (rep) t.repeat.set(rep, rep); return t;
}

new HDRLoader(manager).load(A + 'polyhaven/hdri/kloofendal_misty_morning_puresky_2k.hdr', t => {
  t.mapping = THREE.EquirectangularReflectionMapping;
  scene.background = t; scene.backgroundIntensity = 0.85;
  scene.environment = t; scene.environmentIntensity = 0.55;
  scene.backgroundRotation.y = scene.environmentRotation.y = 1.1;
});

// ---------- terrain ----------
const CAM_ANGLE = Math.PI; // direction of the hide (scope camera) from the clearing centre
function groundH(x, z) {
  const r = Math.hypot(x, z);
  const n = Math.sin(x * 0.11) * Math.cos(z * 0.13) * 0.9 + Math.sin(x * 0.031 + z * 0.047) * 1.6 + Math.sin(z * 0.21 + x * 0.05) * 0.25;
  return smooth(14, 70, r) * (n + 1.2) + smooth(40, 100, r) * 4.5 + Math.sin(x * 0.7) * Math.sin(z * 0.6) * 0.04;
}
{
  const g = new THREE.PlaneGeometry(320, 320, 320, 320); g.rotateX(-Math.PI / 2);
  const p = g.attributes.position; const col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i); p.setY(i, groundH(x, z));
    const v = 0.78 + 0.22 * (0.5 + 0.5 * Math.sin(x * 0.37 + Math.sin(z * 0.23) * 2.0)) * (0.5 + 0.5 * Math.cos(z * 0.29));
    col[i * 3] = v; col[i * 3 + 1] = v; col[i * 3 + 2] = v * 0.97;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.computeVertexNormals();
  const base = A + 'polyhaven/tex/forest_leaves_02/';
  const mat = new THREE.MeshStandardMaterial({
    map: tex(base + 'diff.jpg', true, 110), normalMap: tex(base + 'nor_gl.jpg', false, 110), roughnessMap: tex(base + 'rough.jpg', false, 110),
    aoMap: tex(base + 'ao.jpg', false, 110), vertexColors: true, normalScale: new THREE.Vector2(1.2, 1.2),
  });
  const ground = new THREE.Mesh(g, mat); ground.receiveShadow = true; scene.add(ground);
}

// ---------- wind shared by grass and plants ----------
const uTime = { value: 0 };
function addWind(material, strength, mode) {
  material.onBeforeCompile = sh => {
    sh.uniforms.uTime = uTime;
    sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
        vec3 ip = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
      #else
        vec3 ip = vec3(0.0);
      #endif
      float hgt = ${mode === 'grass' ? 'uv.y * uv.y' : 'max(position.y, 0.0) * 0.35'};
      float w = sin(uTime * 1.7 + ip.x * 0.35 + ip.z * 0.27) * 0.6 + sin(uTime * 3.1 + ip.x * 1.3 + ip.z * 0.9) * 0.25 + sin(uTime*0.45 + ip.x*0.05)*0.5;
      transformed.x += w * ${strength.toFixed(3)} * hgt;
      transformed.z += w * ${(strength * 0.5).toFixed(3)} * hgt;`);
  };
  return material;
}

// ---------- grass ----------
{
  const blade = new THREE.PlaneGeometry(0.06, 1, 1, 4); blade.translate(0, 0.5, 0);
  const bp = blade.attributes.position;
  for (let i = 0; i < bp.count; i++) { const y = bp.getY(i); bp.setX(i, bp.getX(i) * (1 - y * 0.9)); bp.setZ(i, y * y * 0.18); }
  blade.computeVertexNormals();
  const n = blade.attributes.normal; for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0.25); // soft lighting, like real grass
  const cols = new Float32Array(bp.count * 3);
  for (let i = 0; i < bp.count; i++) { const y = bp.getY(i); const c = new THREE.Color().setRGB(0.12 + 0.3 * y, 0.2 + 0.32 * y, 0.06 + 0.1 * y); cols.set([c.r, c.g, c.b], i * 3); }
  blade.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  const mat = addWind(new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.75 }), 0.09, 'grass');
  const COUNT = 140000;
  const grass = new THREE.InstancedMesh(blade, mat, COUNT);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), pos = new THREE.Vector3(), c = new THREE.Color();
  for (let i = 0; i < COUNT; i++) {
    const r = Math.sqrt(Math.random()) * 46, a = Math.random() * Math.PI * 2;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    const tall = 0.25 + smooth(9, 20, r) * 0.55 + Math.random() * 0.35;
    pos.set(x, groundH(x, z) - 0.02, z);
    q.setFromEuler(new THREE.Euler(rand(-0.2, 0.2), Math.random() * Math.PI * 2, rand(-0.2, 0.2)));
    s.set(rand(0.7, 1.4), tall, 1); m.compose(pos, q, s); grass.setMatrixAt(i, m);
    const dry = Math.random(); c.setRGB(0.85 + dry * 0.5, 0.9 + dry * 0.2, 0.7); grass.setColorAt(i, c);
  }
  grass.receiveShadow = true; grass.frustumCulled = false; scene.add(grass);
}

// ---------- plant scattering (instanced) ----------
function templateFrom(root, filter = () => true) {
  // Bakes every mesh under root into a list of {geometry, material, matrix} relative to the root.
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert(); const parts = [];
  root.traverse(o => { if (o.isMesh && filter(o)) parts.push({ geometry: o.geometry, material: o.material, matrix: new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld) }); });
  const box = new THREE.Box3();
  for (const p of parts) { p.geometry.computeBoundingBox(); box.union(p.geometry.boundingBox.clone().applyMatrix4(p.matrix)); }
  return { parts, box };
}
function scatter(tpl, placements, { height, shadow = true, wind = 0.03 } = {}) {
  const size = tpl.box.getSize(new THREE.Vector3()); const centre = tpl.box.getCenter(new THREE.Vector3());
  const norm = new THREE.Matrix4().makeScale(height / size.y, height / size.y, height / size.y)
    .multiply(new THREE.Matrix4().makeTranslation(-centre.x, -tpl.box.min.y, -centre.z));
  for (const part of tpl.parts) {
    const mat = part.material.clone(); if (wind) addWind(mat, wind, 'plant');
    if (mat.map) mat.map.anisotropy = maxAniso;
    const im = new THREE.InstancedMesh(part.geometry, mat, placements.length);
    placements.forEach((pl, i) => im.setMatrixAt(i, new THREE.Matrix4().multiplyMatrices(pl, new THREE.Matrix4().multiplyMatrices(norm, part.matrix))));
    im.castShadow = shadow; im.receiveShadow = true; im.frustumCulled = false; scene.add(im);
  }
}
function ring(n, rMin, rMax, { scale = [0.8, 1.25], lane = 0.12 } = {}) {
  const out = [];
  for (let i = 0, tries = 0; i < n && tries < n * 20; tries++) {
    const r = rMin + Math.sqrt(Math.random()) * (rMax - rMin), a = Math.random() * Math.PI * 2;
    let da = Math.abs(((a - CAM_ANGLE) % (2 * Math.PI) + 3 * Math.PI) % (2 * Math.PI) - Math.PI);
    if (r > 9 && da < lane) continue; // keep the shooting lane from the hide open
    const x = Math.cos(a) * r, z = Math.sin(a) * r; const s = rand(...scale);
    out.push(new THREE.Matrix4().compose(new THREE.Vector3(x, groundH(x, z) - 0.05, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.random() * 6.28, 0)), new THREE.Vector3(s, s, s)));
    i++;
  }
  return out;
}

async function buildJungle() {
  const ph = id => loadGLTF(`${A}polyhaven/models/${id}/${id}.gltf`);
  const [pack, jtree, fern, anth, cala, rocks, stump, roots, trunk] = await Promise.all([
    loadGLTF(A + 'sketchfab/sf_tropical_pack.glb'), loadGLTF(A + 'sketchfab/sf_jungle_tree.glb'),
    ph('fern_02'), ph('anthurium_botany_01'), ph('calathea_orbifolia_01'), ph('rock_moss_set_01'), ph('tree_stump_01'), ph('root_cluster_01'), ph('dead_tree_trunk')]);
  // Tropical pack: group meshes by plant (name prefix), skip the backdrop disc.
  const groups = {};
  pack.scene.updateMatrixWorld(true);
  const nameOf = o => { for (let x = o; x; x = x.parent) if (/(Palm|Banana|Fern|Monstera|Circle_BG)/.test(x.name)) return x.name; return ''; };
  pack.scene.traverse(o => {
    const nm = o.isMesh ? nameOf(o) : '';
    if (!nm || /Circle_BG/.test(nm)) return;
    const k = (nm.match(/(Palm|Banana|Fern|Monstera)/) || [])[1]; if (!k) return;
    const key = nm.replace(/_MI_.*$/, '').replace(/^tree\.?\d+/, '');
    (groups[k] ||= {}); (groups[k][key] ||= []).push(o);
  });
  const fromMeshes = meshes => { const g = new THREE.Group(); for (const m of meshes) { const c = new THREE.Mesh(m.geometry, m.material); c.applyMatrix4(m.matrixWorld); g.add(c); } return templateFrom(g); };
  const kinds = { Palm: [7, 11, 28, 26, 70], Banana: [3.6, 26, 12, 18, 45], Monstera: [2.2, 40, 9, 15, 40], Fern: [1.1, 60, 6, 9, 38] };
  for (const [k, [h, n, rMin, , rMax]] of Object.entries(kinds)) {
    const variants = Object.values(groups[k] || {}); if (!variants.length) continue;
    variants.forEach(v => scatter(fromMeshes(v), ring(Math.ceil(n / variants.length), rMin, rMax, { scale: [0.75, 1.3] }), { height: h, wind: k === 'Palm' ? 0.012 : 0.03 }));
  }
  // Poly Haven scans: real scale already, so height = their own height times a little variation.
  const own = (gl, n, rMin, rMax, sc, wind = 0.03) => { const t = templateFrom(gl.scene); scatter(t, ring(n, rMin, rMax, { scale: sc }), { height: t.box.getSize(new THREE.Vector3()).y, wind }); };
  own(fern, 90, 6.5, 40, [0.8, 1.5]); own(anth, 40, 7, 30, [0.9, 1.6]); own(cala, 40, 7, 30, [1.0, 1.8]);
  own(rocks, 14, 7, 35, [0.8, 1.6], 0); own(stump, 5, 9, 30, [0.9, 1.3], 0); own(roots, 8, 8, 32, [0.8, 1.4], 0); own(trunk, 4, 10, 30, [0.9, 1.2], 0);
  // Big jungle trees with vines: a broken ring behind the clearing, and a far wall.
  const jt = templateFrom(jtree.scene);
  scatter(jt, ring(18, 22, 45, { scale: [0.85, 1.25], lane: 0.2 }), { height: 21, wind: 0.006 });
  scatter(jt, ring(40, 55, 110, { scale: [0.9, 1.4], lane: 0.05 }), { height: 26, shadow: false, wind: 0.004 });
  // A mossy log near the tiger's path, for scale.
  const log = templateFrom(trunk.scene);
  scatter(log, [new THREE.Matrix4().compose(new THREE.Vector3(3.2, groundH(3.2, 2.5), 2.5), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0.9, 0)), new THREE.Vector3(1, 1, 1))], { height: log.box.getSize(new THREE.Vector3()).y, wind: 0 });
}

// ---------- dust motes in the sun ----------
const motes = (() => {
  const N = 1400, g = new THREE.BufferGeometry(), p = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) { p[i * 3] = rand(-14, 14); p[i * 3 + 1] = rand(0.2, 6); p[i * 3 + 2] = rand(-14, 14); }
  g.setAttribute('position', new THREE.BufferAttribute(p, 3));
  const m = new THREE.PointsMaterial({ size: 0.035, color: 0xffe2b0, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending, fog: true });
  const pts = new THREE.Points(g, m); scene.add(pts); return pts;
})();

// ---------- tiger ----------
const T = { root: new THREE.Group(), roll: new THREE.Group(), model: null, mixer: null, actions: {}, bones: {}, rest: {}, speed: {}, mode: 'calm', u: 0, look: 0, snarlUser: 0, snarl: 0, eyes: 0, dead: 0, deadT: 0, roarT: 0, alertT: 0, lookTarget: new THREE.Vector3(), nextGlance: 3, flinch: 0 };
scene.add(T.root); T.root.add(T.roll);
{ // soft contact shadow that grounds the tiger
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
  const gr = g.createRadialGradient(64, 64, 4, 64, 64, 64); gr.addColorStop(0, 'rgba(0,0,0,0.75)'); gr.addColorStop(0.55, 'rgba(0,0,0,0.35)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  const blob = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 2.3), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, opacity: 0.6 }));
  blob.rotation.x = -Math.PI / 2; blob.position.y = 0.015; blob.renderOrder = 1; T.root.add(blob); T.blob = blob;
}
const rim = new THREE.DirectionalLight(0xc4d8ff, 0.7); rim.position.set(-30, 18, 40); scene.add(rim); // cool sky light from behind outlines the fur
const PATH = new THREE.CatmullRomCurve3([[-7, 0, -3], [-3, 0, -7.5], [4, 0, -6.5], [8, 0, -1], [6, 0, 5.5], [-1, 0, 7.5], [-7.5, 0, 4]].map(p => new THREE.Vector3(...p)), true, 'centripetal');
const PATH_LEN = PATH.getLength();

// Soft fur lighting: a sheen lobe tinted by the coat itself (stripes stay dark), slightly deeper surface detail.
function furLook(src, isFur) {
  const m = new THREE.MeshPhysicalMaterial({
    map: src.map, normalMap: src.normalMap, roughnessMap: src.roughnessMap, metalnessMap: src.metalnessMap,
    roughness: isFur ? 0.62 : 0.72, metalness: 0, side: THREE.DoubleSide, alphaMap: src.alphaMap, color: src.color,
    sheen: isFur ? 0.85 : 0.55, sheenRoughness: 0.45, sheenColor: new THREE.Color(1, 0.92, 0.8), sheenColorMap: src.map,
    specularIntensity: 0.35, name: src.name,
  });
  if (m.normalMap) m.normalScale = new THREE.Vector2(1.3, 1.3);
  return m;
}

async function buildTiger() {
  const g = await loadGLTF(A + 'sketchfab/sf_tiger_fur_4k.glb');
  const model = g.scene; T.model = model;
  model.traverse(o => {
    if (o.isBone) { T.rest[o.name] = { q: o.quaternion.clone(), p: o.position.clone() }; }
    if (!o.isMesh) return;
    o.frustumCulled = false; o.receiveShadow = true;
    const name = o.material.name || '';
    for (const k of ['map', 'normalMap']) if (o.material[k]) o.material[k].anisotropy = maxAniso;
    if (/Fur|Body/.test(name)) o.material = furLook(o.material, /Fur/.test(name));
    if (/Fur/.test(name)) { // shell fur: alpha-to-coverage with MSAA, no sorting artefacts between the layers
      o.material.transparent = false; o.material.alphaTest = 0.12; o.material.alphaToCoverage = true; o.material.depthWrite = true;
      o.material.envMapIntensity = 0.75; o.castShadow = false;
    } else if (/Body/.test(name)) { o.castShadow = true; o.material.envMapIntensity = 0.85; }
    else if (/Eye/.test(name)) { o.material.envMapIntensity = 1.6; }
    else if (/Whisker/.test(name)) { o.material.color?.set(0xf2efe6); o.material.roughness = 0.4; }
  });
  const bone = re => { let f = null; model.traverse(o => { if (!f && o.isBone && re.test(o.name)) f = o; }); return f; };
  T.bones = { pelvis: bone(/^DEF-pelvis/), neck1: bone(/^DEF-neck01/), neck2: bone(/^DEF-neck02/), neck3: bone(/^DEF-neck03/), head: bone(/^DEF-head(_\d+)?$/), nose: bone(/^DEF-nose(_\d+)?$/), footL: bone(/^DEF-footL(_\d+)?$/), handL: bone(/^DEF-handL(_\d+)?$/) };

  // Scale to a real male Bengal tiger: about 1.05 m to the top of the head in the idle pose.
  T.roll.add(model);
  const box = new THREE.Box3().setFromObject(model); const size = box.getSize(new THREE.Vector3());
  model.scale.setScalar(1.05 / size.y);
  model.updateMatrixWorld(true);
  // Face +Z: measure from pelvis to head.
  const pv = T.bones.pelvis.getWorldPosition(new THREE.Vector3()), hd = T.bones.head.getWorldPosition(new THREE.Vector3());
  model.rotation.y = -Math.atan2(hd.x - pv.x, hd.z - pv.z) + model.rotation.y;
  model.updateMatrixWorld(true);
  const b2 = new THREE.Box3().setFromObject(model); model.position.y -= b2.min.y;
  const c2 = b2.getCenter(new THREE.Vector3()); model.position.x -= c2.x; model.position.z -= c2.z;
  T.halfWidth = (b2.max.x - b2.min.x) * 0.5;

  // Base clips
  T.mixer = new THREE.AnimationMixer(model);
  const clip = n => g.animations.find(a => a.name.toLowerCase().includes(n));
  for (const [k, n] of Object.entries({ idle: 'idle', walk: 'walk', trot: 'trot', gallop: 'gallop', roar: 'roar' })) {
    const a = T.mixer.clipAction(clip(n)); a.enabled = true; a.setEffectiveWeight(0); a.play(); T.actions[k] = a;
  }
  T.actions.roar.setLoop(THREE.LoopOnce, 1); T.actions.roar.clampWhenFinished = true; T.actions.roar.stop();
  T.actions.idle.setEffectiveWeight(1);

  // Additive face poses taken from the tiger's own clips (no guessing of bone axes).
  const FACE = /DEF-(jaw|lip|cheek|brow|nose|nostril|muzzle|lid|ear|mus_|tongue|chin)/;
  const poseAt = (src, time, filter) => {
    const tracks = src.tracks.filter(t => filter.test(t.name) && t.name.endsWith('.quaternion')).map(t => {
      const v = t.createInterpolant().evaluate(time).slice(); return new THREE.QuaternionKeyframeTrack(t.name, [0], v);
    });
    const ref = tracks.map(t => { const bn = t.name.split('.')[0]; const r = T.rest[bn]; return new THREE.QuaternionKeyframeTrack(t.name, [0], r ? r.q.toArray() : [0, 0, 0, 1]); });
    const c = new THREE.AnimationClip('pose', 0, tracks); THREE.AnimationUtils.makeClipAdditive(c, 0, new THREE.AnimationClip('ref', 0, ref));
    const a = T.mixer.clipAction(c); a.blendMode = THREE.AdditiveAnimationBlendMode; a.setEffectiveWeight(0); a.play(); return a;
  };
  const angleOf = (src, re) => { const t = src.tracks.find(x => re.test(x.name) && x.name.endsWith('.quaternion')); if (!t) return { time: 0 };
    const bn = t.name.split('.')[0], r = new THREE.Quaternion().copy(T.rest[bn]?.q || new THREE.Quaternion()); let best = 0, time = 0;
    for (let i = 0; i < t.times.length; i++) { const q = new THREE.Quaternion().fromArray(t.values, i * 4); const ang = q.angleTo(r); if (ang > best) { best = ang; time = t.times[i]; } }
    return { time, best }; };
  const roarPeak = angleOf(clip('roar'), /DEF-jaw(_\d+)?\./).time;
  T.snarlAct = poseAt(clip('roar'), roarPeak, FACE);
  T.eyesAct = poseAt(clip('idle'), angleOf(clip('idle'), /DEF-lidupperL/).time, /DEF-lid/);

  // Speed for each gait from the clip itself: how far a front paw travels backwards relative to the body.
  for (const k of ['walk', 'trot', 'gallop']) {
    const c = clip(k), a = T.mixer.clipAction(c);
    Object.values(T.actions).forEach(x => x.setEffectiveWeight(0)); a.setEffectiveWeight(1); a.play();
    let min = 1e9, max = -1e9;
    for (let i = 0; i <= 40; i++) { a.time = (i / 40) * c.duration; T.mixer.update(0); model.updateMatrixWorld(true);
      const p = T.root.worldToLocal(T.bones.handL.getWorldPosition(new THREE.Vector3())); min = Math.min(min, p.z); max = Math.max(max, p.z); }
    const duty = { walk: 0.62, trot: 0.48, gallop: 0.32 }[k];
    T.speed[k] = ((max - min) / (duty * c.duration));
    a.time = 0;
  }
  Object.values(T.actions).forEach(x => x.setEffectiveWeight(0)); T.actions.idle.setEffectiveWeight(1);
  placeOnPath(0.15); T.root.position.set(0.5, 0, 0.5); T.root.rotation.y = 0.6;
  console.info(`gait speeds from the clips: walk ${T.speed.walk.toFixed(2)} · trot ${T.speed.trot.toFixed(2)} · gallop ${T.speed.gallop.toFixed(2)} m/s`);
  setState('drag to orbit · scroll to zoom · keys 1–7, R reset, S scope');
}
function placeOnPath(u) {
  const p = PATH.getPointAt(u), t = PATH.getTangentAt(u);
  T.root.position.set(p.x, groundH(p.x, p.z), p.z);
  return Math.atan2(t.x, t.z);
}

// ---------- behaviour ----------
const GAIT = { calm: 'idle', alert: 'idle', roar: 'roar', prowl: 'walk', trot: 'trot', charge: 'gallop', shot: 'idle', dead: 'idle' };
let weights = { idle: 1, walk: 0, trot: 0, gallop: 0, roar: 0 };
function setMode(m) {
  if (m === 'reset') { Object.assign(T, { dead: 0, deadT: 0, flinch: 0 }); T.roll.rotation.set(0, 0, 0); T.roll.position.set(0, 0, 0); T.blob.scale.x = 1; T.blob.position.x = 0; T.model.position.x = T.model.userData.x0 ?? T.model.position.x; Object.values(T.actions).forEach(a => a.timeScale = 1); m = 'calm'; }
  if (T.mode === 'dead' && m !== 'calm') return;
  if (m === 'roar') { const a = T.actions.roar; a.reset(); a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; a.play(); T.roarT = a.getClip().duration; }
  if (m === 'alert') T.alertT = 6;
  if (m === 'shot') { T.flinch = 1; T.deadT = 0; }
  if (['prowl', 'trot', 'charge'].includes(m)) { let best = 0, bd = 1e9; for (let i = 0; i < 200; i++) { const p = PATH.getPointAt(i / 200); const d = p.distanceTo(T.root.position); if (d < bd) { bd = d; best = i / 200; } } T.u = best; }
  T.mode = m;
  document.querySelectorAll('[data-b]').forEach(b => b.classList.toggle('on', b.dataset.b === (m === 'dead' ? 'shot' : m)));
}

const tmpV = new THREE.Vector3(), tmpV2 = new THREE.Vector3(), tmpQ = new THREE.Quaternion(), tmpQ2 = new THREE.Quaternion(), ident = new THREE.Quaternion();
function lookAtTarget(weight) {
  if (weight < 0.01) return;
  const { head, nose, neck1, neck2 } = T.bones;
  const hp = head.getWorldPosition(new THREE.Vector3()); const fwd = nose.getWorldPosition(new THREE.Vector3()).sub(hp).normalize();
  const want = tmpV.copy(T.lookTarget).sub(hp).normalize();
  const full = new THREE.Quaternion().setFromUnitVectors(fwd, want);
  const ang = 2 * Math.acos(Math.min(1, Math.abs(full.w))); const lim = THREE.MathUtils.degToRad(75);
  if (ang > lim) full.slerpQuaternions(ident, full, lim / ang);
  for (const [b, f] of [[neck1, 0.25], [neck2, 0.25], [head, 0.5]]) {
    if (!b) continue;
    const part = tmpQ.copy(ident).slerp(full, f * weight);
    const bw = b.getWorldQuaternion(tmpQ2); const pw = b.parent.getWorldQuaternion(new THREE.Quaternion()).invert();
    b.quaternion.copy(pw.multiply(part.multiply(bw))); b.updateMatrixWorld(true);
  }
}

function update(dt, t) {
  if (!T.mixer) return;
  const m = T.mode;
  // gait weights
  let gait = GAIT[m] || 'idle';
  if (m === 'roar' && T.roarT <= 0) { setMode('calm'); gait = 'idle'; }
  if (m === 'alert' && (T.alertT -= dt) <= 0) setMode('calm');
  if (m === 'roar') T.roarT -= dt;
  for (const k of Object.keys(weights)) { weights[k] = damp(weights[k], k === gait ? 1 : 0, k === 'roar' ? 9 : 5, dt); T.actions[k].setEffectiveWeight(weights[k]); }
  // movement along the path
  const moveSpeed = (T.speed.walk * weights.walk + T.speed.trot * weights.trot + T.speed.gallop * weights.gallop) * (T.dead ? 0 : 1);
  if (moveSpeed > 0.02) {
    T.u = (T.u + moveSpeed * dt / PATH_LEN) % 1; const p = PATH.getPointAt(T.u), tg = PATH.getTangentAt(T.u);
    T.root.position.x = damp(T.root.position.x, p.x, 6, dt); T.root.position.z = damp(T.root.position.z, p.z, 6, dt);
    let target = Math.atan2(tg.x, tg.z), cur = T.root.rotation.y; let d = ((target - cur + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
    T.root.rotation.y = cur + d * (1 - Math.exp(-4 * dt));
  }
  T.root.position.y = damp(T.root.position.y, groundH(T.root.position.x, T.root.position.z), 10, dt);

  // emotion layers
  const toCam = camera.position.clone();
  let lookW = 0, snarlAuto = 0, eyesW = 0;
  if (m === 'calm') { // calm: glances around, sometimes at you
    if ((T.nextGlance -= dt) <= 0) { T.nextGlance = rand(2.5, 6); T.glance = Math.random() < 0.45 ? 'cam' : new THREE.Vector3(rand(-20, 20), rand(0, 2), rand(-20, 20)); }
    if (T.glance) { T.lookTarget.lerp(T.glance === 'cam' ? toCam : T.glance, 1 - Math.exp(-3 * dt)); lookW = 0.85; }
  }
  if (m === 'alert') { T.lookTarget.lerp(toCam, 1 - Math.exp(-8 * dt)); lookW = 1; snarlAuto = 0.22 + 0.06 * Math.sin(t * 1.3); }
  if (m === 'roar') { T.lookTarget.lerp(toCam, 1 - Math.exp(-6 * dt)); lookW = 0.6; }
  if (m === 'prowl') { T.lookTarget.lerp(toCam, 1 - Math.exp(-2 * dt)); lookW = 0.35; }
  if (m === 'shot' || m === 'dead') {
    T.deadT += dt; T.flinch = Math.max(0, T.flinch - dt * 2.5);
    snarlAuto = Math.max(T.flinch * 0.9, 0.12);
    T.actions.idle.timeScale = damp(T.actions.idle.timeScale, 0, 2, dt);
    const f = smooth(0.18, 1.05, T.deadT); const fall = f * f; // gravity: slow start, fast end
    T.roll.position.x = T.halfWidth * 0.8; T.model.userData.x0 ??= T.model.position.x; T.model.position.x = T.model.userData.x0 - T.halfWidth * 0.8;
    T.roll.rotation.z = -fall * THREE.MathUtils.degToRad(86) + Math.sin(T.deadT * 18) * 0.04 * T.flinch;
    T.roll.position.y = -fall * 0.06;
    eyesW = smooth(0.9, 2.6, T.deadT) * 0.75; T.blob.scale.x = 1 + fall * 0.9; T.blob.position.x = fall * 0.45;
    if (T.deadT > 1.1 && m === 'shot') { T.mode = 'dead'; T.dead = 1; }
  }
  T.look = damp(T.look, lookW, 3, dt);
  T.snarl = damp(T.snarl, Math.max(T.snarlUser, snarlAuto), 6, dt);
  T.eyes = damp(T.eyes, eyesW, 3, dt);
  T.snarlAct.setEffectiveWeight(T.snarl);
  T.eyesAct.setEffectiveWeight(T.eyes);

  for (const b of [T.bones.neck1, T.bones.neck2, T.bones.head]) if (b && T.rest[b.name]) b.quaternion.copy(T.rest[b.name].q);
  T.mixer.update(dt);
  T.root.updateMatrixWorld(true);
  lookAtTarget(T.look);
}

// ---------- cameras ----------
const orbit = new OrbitControls(camera, canvas);
orbit.enableDamping = true; orbit.minDistance = 1.3; orbit.maxDistance = 30; orbit.maxPolarAngle = Math.PI * 0.495; orbit.target.set(0.5, 0.6, 0.5);
let camMode = 'orbit', zoom = 8, scopeSway = new THREE.Vector2(), breath = 0;
const hidePos = new THREE.Vector3(Math.cos(CAM_ANGLE) * 92, 0, Math.sin(CAM_ANGLE) * 92); hidePos.y = groundH(hidePos.x, hidePos.z) + 5.5; // a raised hide on the ridge
function setCam(m) {
  camMode = m; $('#scope').classList.toggle('hidden', m !== 'scope');
  orbit.enabled = m === 'orbit'; bokeh.enabled = m === 'face';
  camera.fov = m === 'scope' ? 2 * THREE.MathUtils.radToDeg(Math.atan(Math.tan(THREE.MathUtils.degToRad(21)) / zoom)) : 42; camera.updateProjectionMatrix();
  finish.uniforms.uVig.value = m === 'scope' ? 0 : 0.32;
  document.querySelectorAll('[data-c]').forEach(b => b.classList.toggle('on', b.dataset.c === m));
  if (m === 'orbit') { const tp = T.root.position; camera.position.set(tp.x + 4, tp.y + 1.4, tp.z + 4.5); }
}
const keys = {};
addEventListener('keydown', e => { keys[e.key] = true; const map = { 1: 'calm', 2: 'prowl', 3: 'trot', 4: 'charge', 5: 'alert', 6: 'roar', 7: 'shot', r: 'reset', R: 'reset' }; if (map[e.key]) setMode(map[e.key]); if (e.key === 's' || e.key === 'S') setCam(camMode === 'scope' ? 'orbit' : 'scope'); });
addEventListener('keyup', e => { keys[e.key] = false; });
addEventListener('wheel', e => { if (camMode !== 'scope') return; zoom = THREE.MathUtils.clamp(zoom * (e.deltaY > 0 ? 0.9 : 1.1), 4, 16); setCam('scope'); $('#zoomv').textContent = `${zoom.toFixed(0)}x`; }, { passive: true });

const chest = new THREE.Vector3();
function updateCamera(dt, t) {
  const tp = T.root.position; chest.set(tp.x, tp.y + 0.6, tp.z);
  if (camMode === 'orbit') { orbit.target.lerp(chest, 1 - Math.exp(-4 * dt)); orbit.update(); }
  if (camMode === 'face' && T.bones.head) {
    const hp = T.bones.head.getWorldPosition(new THREE.Vector3()); const np = T.bones.nose.getWorldPosition(new THREE.Vector3());
    const dir = np.clone().sub(hp).setY(0).normalize(); const side = new THREE.Vector3(-dir.z, 0, dir.x);
    const want = hp.clone().addScaledVector(dir, 1.25).addScaledVector(side, 0.45).add(new THREE.Vector3(0, 0.06, 0));
    camera.position.lerp(want, 1 - Math.exp(-3 * dt)); camera.lookAt(hp.clone().addScaledVector(dir, 0.12));
    bokeh.uniforms.focus.value = camera.position.distanceTo(hp);
  }
  if (camMode === 'follow') {
    const back = new THREE.Vector3(Math.sin(T.root.rotation.y), 0, Math.cos(T.root.rotation.y));
    const want = chest.clone().addScaledVector(back, -4.2).add(new THREE.Vector3(back.z * 1.6, 0.9, -back.x * 1.6));
    camera.position.lerp(want, 1 - Math.exp(-3.5 * dt)); camera.lookAt(chest);
  }
  if (camMode === 'scope') {
    breath = damp(breath, keys.Shift ? 0.15 : 1, 3, dt);
    scopeSway.set(Math.sin(t * 0.9) * 0.6 + Math.sin(t * 2.3) * 0.25, Math.sin(t * 1.4 + 1) * 0.45 + Math.cos(t * 0.6) * 0.3).multiplyScalar(0.0011 * breath * 8 / zoom * (zoom / 8));
    camera.position.copy(hidePos);
    camera.lookAt(chest); camera.rotateY(scopeSway.x); camera.rotateX(scopeSway.y);
    $('#rangev').textContent = `${Math.round(hidePos.distanceTo(chest))} m`;
  }
}

// ---------- UI ----------
document.querySelectorAll('[data-b]').forEach(b => b.onclick = () => setMode(b.dataset.b));
document.querySelectorAll('[data-c]').forEach(b => b.onclick = () => setCam(b.dataset.c));
$('#snarl').oninput = e => { T.snarlUser = +e.target.value; };
$('#sun').oninput = e => placeSun(+e.target.value);
function setState(s) { $('#state').textContent = s; }
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight); composer.setSize(innerWidth, innerHeight); bloom.setSize(innerWidth, innerHeight);
  finish.uniforms.uTexel.value.set(1 / innerWidth, 1 / innerHeight); bokeh.setSize?.(innerWidth, innerHeight);
});

// ---------- go ----------
const timer = new THREE.Timer(); timer.connect(document);
let ready = false;
Promise.all([buildTiger(), buildJungle()]).then(() => {
  ready = true; $('#load').style.opacity = 0; setTimeout(() => $('#load').remove(), 1300);
}).catch(e => { console.error(e); $('#loadtxt').textContent = 'load failed: ' + e.message; });

renderer.setAnimationLoop(() => {
  timer.update(); const dt = Math.min(timer.getDelta(), 0.05), t = timer.getElapsed();
  uTime.value = t; finish.uniforms.uTime.value = t;
  motes.rotation.y = t * 0.01; motes.position.y = Math.sin(t * 0.2) * 0.2;
  if (ready) { update(dt, t); updateCamera(dt, t); }
  composer.render(dt);
});
