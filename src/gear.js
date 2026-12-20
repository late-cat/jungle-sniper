// Rifle accessories bought at the outfitter, fitted to the one rifle model (in the hands and on the outfitter turntable).
// Built in code, in the rifle rig's own space (cm, the rifle along +z, measured from fp_rifle.glb):
// barrel axis y 5.74, muzzle z 113.4; scope axis y 11.2, tube r 1.7, objective ends at z 39; stock comb y 0.9 (butt, z -32) to 1.7 (wrist, z -2).
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const BORE_Y = 5.74, MUZZLE_Z = 113.4, SCOPE_Y = 11.2;
export const SUP_LEN = 19.5;

let M = null;
const mats = () => M ||= {
  metal: new THREE.MeshStandardMaterial({ name: 'gearMetal', color: 0x1d1e20, metalness: 0.75, roughness: 0.36 }),
  blued: new THREE.MeshStandardMaterial({ name: 'gearBlued', color: 0x343b46, metalness: 0.8, roughness: 0.32 }), // the stock scope's blued steel
  ring: new THREE.MeshStandardMaterial({ name: 'gearRing', color: 0x2a2b2e, metalness: 0.85, roughness: 0.28 }),
  poly: new THREE.MeshStandardMaterial({ name: 'gearPoly', color: 0x2e3129, metalness: 0.08, roughness: 0.6 }),
  rubber: new THREE.MeshStandardMaterial({ name: 'gearRubber', color: 0x171717, metalness: 0, roughness: 0.86 }),
  pad: new THREE.MeshStandardMaterial({ name: 'gearPad', color: 0x2a2621, metalness: 0, roughness: 0.78 }),
  lens: new THREE.MeshStandardMaterial({ name: 'gearLens', color: 0x0e1820, metalness: 1, roughness: 0.05 }),
  germ: new THREE.MeshStandardMaterial({ name: 'gearGermanium', color: 0x23252a, metalness: 0.95, roughness: 0.12 }),
  screen: new THREE.MeshStandardMaterial({ name: 'gearScreen', color: 0x07110c, emissive: 0x46e89a, emissiveIntensity: 0.45, roughness: 0.25 }),
};

// a body of revolution about the +z axis from [radius, z] pairs (z increasing, so the faces point outwards)
const lathe = (pts, seg = 40) => new THREE.LatheGeometry(pts.map(([r, z]) => new THREE.Vector2(r, z)), seg).rotateX(Math.PI / 2);
const disc = (r, z, y, mat) => { const m = new THREE.Mesh(new THREE.CircleGeometry(r, 32), mat); m.position.set(0, y, z); return m; };
const box = (w, h, d, r, mat) => new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 3, r), mat);
const cyl = (r, h, mat, axis = 'y') => { const g = new THREE.CylinderGeometry(r, r, h, 24); if (axis === 'x') g.rotateZ(Math.PI / 2); if (axis === 'z') g.rotateX(Math.PI / 2); return new THREE.Mesh(g, mat); };

function suppressor(m) {
  const g = new THREE.Group(), L = SUP_LEN;
  const prof = [[0.9, -0.6], [1.62, -0.6], [1.62, 1.2], [1.95, 1.6], [2.1, 2.2], [2.1, 5.0], [1.98, 5.15], [1.98, 5.55], [2.1, 5.7], [2.1, 15.6], [1.98, 15.75], [1.98, 16.15], [2.1, 16.3], [2.1, L - 0.7], [1.85, L], [0.72, L], [0.55, L - 0.4]];
  const body = new THREE.Mesh(lathe(prof), m.metal); body.position.set(0, BORE_Y, MUZZLE_Z); g.add(body);
  return g;
}
function scopeBell(m, big) { // a larger objective over the stock scope's front: 8x 40 mm, 12x 50 mm with a parallax knob
  const g = new THREE.Group(), R = big ? 3.0 : 2.45, end = big ? 51.2 : 46.6;
  const prof = [[1.45, big ? 32 : 33], [1.75, big ? 34 : 35], [R, 38.6], [R, end - 1.1], [R + 0.13, end - 0.8], [R + 0.13, end], [R - 0.4, end + 0.2]];
  const b = new THREE.Mesh(lathe(prof), m.blued); b.position.y = SCOPE_Y; g.add(b);
  g.add(disc(R - 0.42, end - 0.3, SCOPE_Y, m.lens));
  if (big) { const k = cyl(1.05, 1.5, m.ring, 'x'); k.position.set(-2.55, SCOPE_Y, 21.5); g.add(k); const c = cyl(0.8, 0.5, m.metal, 'x'); c.position.set(-3.4, SCOPE_Y, 21.5); g.add(c); }
  return { g, end: end + 0.2 };
}
function thermal(m, front) { // a clip-on thermal unit in front of the day scope, clamped to the barrel
  const g = new THREE.Group(), z0 = front + 0.4, d = 9, cz = z0 + d / 2, cy = SCOPE_Y + 0.3;
  const b = box(5.6, 6.0, d, 0.7, m.poly); b.position.set(0, cy, cz); g.add(b);
  const ring = new THREE.Mesh(lathe([[2.25, 0], [2.25, 0.9], [1.95, 1.1]]), m.metal); ring.position.set(0, SCOPE_Y, z0 + d); g.add(ring);
  g.add(disc(1.95, z0 + d + 0.7, SCOPE_Y, m.germ));
  for (const x of [-1.1, 0.4]) { const k = cyl(0.42, 0.5, m.rubber); k.position.set(x, cy + 3.15, cz - 1.4); g.add(k); }
  const cap = cyl(0.95, 1.0, m.ring, 'x'); cap.position.set(3.1, cy, cz + 1.2); g.add(cap);
  const clamp = box(2.2, 2.4, 3.2, 0.3, m.metal); clamp.position.set(0, (BORE_Y + cy - 3) / 2 + 0.6, cz); g.add(clamp);
  return g;
}
function rangefinder(m) { // a laser rangefinder on top of the scope: two lenses, a button
  const g = new THREE.Group(), y = 14.9, z = 21.3;
  const b = box(2.7, 2.3, 6.6, 0.4, m.metal); b.position.set(0, y, z); g.add(b);
  const mount = box(1.4, 0.9, 2.4, 0.2, m.ring); mount.position.set(0, 13.5, z); g.add(mount);
  for (const x of [-0.65, 0.65]) { const l = disc(0.48, z + 3.31, y + 0.15, m.lens); l.position.x = x; g.add(l); }
  const k = cyl(0.32, 0.35, m.rubber); k.position.set(0.5, y + 1.25, z - 1.8); g.add(k);
  return g;
}
function windMeter(m) { // a small wind meter on the left of the scope, its screen facing up to the shooter
  const g = new THREE.Group(), x = -3.0, y = SCOPE_Y - 0.4, z = 25.5;
  const b = box(1.6, 2.6, 4.4, 0.35, m.poly); b.position.set(x, y, z); g.add(b);
  const s = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 2.6), m.screen); s.rotation.x = -Math.PI / 2; s.position.set(x, y + 1.31, z - 0.4); g.add(s);
  const arm = box(1.5, 0.8, 1.6, 0.15, m.ring); arm.position.set(x + 1.2, y + 0.4, z); g.add(arm);
  const vane = new THREE.Mesh(lathe([[0.01, 0], [0.55, 0.15], [0.55, 0.9], [0.01, 1.05]], 20), m.rubber); vane.position.set(x, y - 0.2, z + 2.2); g.add(vane);
  return g;
}
function steadyStock(m) { // a padded cheek riser on the comb and a thick recoil pad
  const g = new THREE.Group(), slope = 0.8 / 30, cz = -18, cy = 0.9 + (cz + 32) * slope + 1.15;
  const riser = box(4.9, 2.4, 17, 0.9, m.pad); riser.position.set(0, cy, cz); riser.rotation.x = -Math.atan(slope); g.add(riser);
  for (const z of [-24, -12]) { const s = box(5.05, 0.7, 1.1, 0.25, m.rubber); s.position.set(0, cy - 0.85, z); g.add(s); }
  const pad = box(5.0, 15.8, 2.6, 0.7, m.rubber); pad.position.set(0, -6.55, -33.85); g.add(pad);
  return g;
}

// Fit the equipped gear to one rifle rig. vm: { rig, base, baseInv } (baseInv: rig space into the rifle body's space at rest).
export function fitGear(vm, gear) {
  const old = vm.base.getObjectByName('gearRoot'); if (old) old.removeFromParent();
  const m = mats(), root = new THREE.Group(); root.name = 'gearRoot'; root.matrixAutoUpdate = false; root.matrix.copy(vm.baseInv);
  let front = 39;
  if (gear.scope12 || gear.scope8) { const s = scopeBell(m, !!gear.scope12); root.add(s.g); front = s.end; }
  if (gear.suppressor) root.add(suppressor(m));
  if (gear.thermal) root.add(thermal(m, front));
  if (gear.rangefinder) root.add(rangefinder(m));
  if (gear.windreader) root.add(windMeter(m));
  if (gear.stock) root.add(steadyStock(m));
  root.traverse(o => { if (o.isMesh) { o.frustumCulled = false; o.castShadow = false; o.receiveShadow = false; } });
  vm.base.add(root); root.updateMatrixWorld(true);
  return root;
}
