// Splits the Remington 700 BDL download (modelled with its bolt drawn open and a loose cartridge) into a rifle with a separate,
// closed bolt node, so the game can work the bolt in the side-view reload.
//   node tools/rifle-bolt.mjs [--print]   assets-src/sketchfab/rifle_r700bdl.glb -> assets-src/sketchfab/rifle_r700_split.glb
// Bolt parts are whole geometry islands of the main mesh (welded by position) lying behind the bolt face and above the trigger group.
// The bolt node's extras carry the pivot (bolt axis x, y), the travel and the lift angle the game uses to open it again.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune } from '@gltf-transform/functions';
import * as THREE from 'three';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'assets-src/sketchfab/rifle_r700bdl.glb'), OUT = path.join(ROOT, 'assets-src/sketchfab/rifle_r700_split.glb');
const PRINT = process.argv.includes('--print');
const TRAVEL = +(process.env.TRAVEL || 0.7), CLOSED_ANGLE = +(process.env.CLOSED || -0.6); // radians, handle direction from the bolt axis when closed (0 = straight out to the right)

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(SRC);
const root = doc.getRoot();

// islands of one primitive: triangle lists grouped by welded connectivity, with boxes (in node space)
function islands(prim, W) {
  const pos = prim.getAttribute('POSITION'), I = prim.getIndices().getArray(), n = pos.getCount(), v = [0, 0, 0], t3 = new THREE.Vector3();
  const P = new Float32Array(n * 3); for (let i = 0; i < n; i++) { pos.getElement(i, v); t3.fromArray(v).applyMatrix4(W); P.set([t3.x, t3.y, t3.z], i * 3); }
  const map = new Map(), wid = new Int32Array(n);
  for (let i = 0; i < n; i++) { const k = `${Math.round(P[i * 3] * 2000)},${Math.round(P[i * 3 + 1] * 2000)},${Math.round(P[i * 3 + 2] * 2000)}`; if (!map.has(k)) map.set(k, map.size); wid[i] = map.get(k); }
  const par = Int32Array.from({ length: map.size }, (_, i) => i), find = a => { while (par[a] !== a) { par[a] = par[par[a]]; a = par[a]; } return a; };
  for (let t = 0; t < I.length; t += 3) { const a = find(wid[I[t]]); par[find(wid[I[t + 1]])] = a; par[find(wid[I[t + 2]])] = a; }
  const comps = new Map();
  for (let t = 0; t < I.length; t += 3) {
    const r = find(wid[I[t]]); if (!comps.has(r)) comps.set(r, { tris: [], min: [1e9, 1e9, 1e9], max: [-1e9, -1e9, -1e9] }); const c = comps.get(r);
    c.tris.push(t); for (let k = 0; k < 3; k++) for (let a = 0; a < 3; a++) { const x = P[I[t + k] * 3 + a]; c.min[a] = Math.min(c.min[a], x); c.max[a] = Math.max(c.max[a], x); }
  }
  return { P, I, list: [...comps.values()] };
}
const nodeBy = name => root.listNodes().find(n => n.getName() === name);

// --- the bolt, from the main mesh
const main = nodeBy('Object_2'), prim = main.getMesh().listPrimitives()[0];
// selection and pivot in world (scene) space; moved vertices go back to the node's own space
const W = new THREE.Matrix4().fromArray(main.getWorldMatrix()), Wi = W.clone().invert(), Wn = new THREE.Matrix3().getNormalMatrix(W), Wni = Wn.clone().invert();
const { P, I, list } = islands(prim, W);
const isBolt = c => c.min[2] > 1.4 && c.min[1] > 0.05 && c.max[1] < 0.7;
const bolt = list.filter(isBolt), rest = list.filter(c => !isBolt(c));
if (PRINT) for (const c of bolt) console.log('bolt island', c.tris.length, 'min', c.min.map(x => x.toFixed(2)).join(' '), 'max', c.max.map(x => x.toFixed(2)).join(' '));
// bolt axis: the long body island (most extended in z); its cross-section centre
const body = bolt.reduce((a, c) => (c.max[2] - c.min[2] > a.max[2] - a.min[2] ? c : a));
let sx = 0, sy = 0, sn = 0; const zMid = (body.min[2] + body.max[2]) / 2;
for (const t of body.tris) for (let k = 0; k < 3; k++) { const i = I[t + k]; if (Math.abs(P[i * 3 + 2] - zMid) < 0.3) { sx += P[i * 3]; sy += P[i * 3 + 1]; sn++; } }
const ax = (body.min[0] + body.max[0]) / 2, ay = body.min[1] + (body.max[0] - body.min[0]) / 2; // a round body: its width is its diameter (the box is taller because the raised handle root sits on top)
// handle angle now: the farthest bolt vertex from the axis (the knob)
let far = 0, ang = 0;
for (const c of bolt) for (const t of c.tris) for (let k = 0; k < 3; k++) { const i = I[t + k], dx = P[i * 3] - ax, dy = P[i * 3 + 1] - ay, d = Math.hypot(dx, dy); if (d > far) { far = d; ang = Math.atan2(dy, dx); } }
const lift = ang - CLOSED_ANGLE;
console.log(`bolt: ${bolt.length} islands, ${bolt.reduce((a, c) => a + c.tris.length, 0)} tris; axis x ${ax.toFixed(3)} y ${ay.toFixed(3)} (centroid ${(sx / sn).toFixed(3)}, ${(sy / sn).toFixed(3)}); knob at ${far.toFixed(2)} angle ${ang.toFixed(2)} -> lift ${lift.toFixed(2)} rad, travel ${TRAVEL}`);

// new primitive for the bolt: own copies of the attributes, only its triangles, moved to the closed position
const boltTris = bolt.flatMap(c => c.tris), restTris = rest.flatMap(c => c.tris);
const used = new Map(), bi = [];
for (const t of boltTris) for (let k = 0; k < 3; k++) { const i = I[t + k]; if (!used.has(i)) used.set(i, used.size); bi.push(used.get(i)); }
const bprim = doc.createPrimitive().setMaterial(prim.getMaterial()).setMode(prim.getMode());
const cs = Math.cos(-lift), sn2 = Math.sin(-lift);
for (const sem of prim.listSemantics()) {
  const a = prim.getAttribute(sem), size = a.getElementSize(), arr = new Float32Array(used.size * size), e = [];
  for (const [i, j] of used) {
    a.getElement(i, e);
    if (sem === 'POSITION') { const w = new THREE.Vector3(e[0], e[1], e[2]).applyMatrix4(W), dx = w.x - ax, dy = w.y - ay; w.set(ax + dx * cs - dy * sn2, ay + dx * sn2 + dy * cs, w.z - TRAVEL).applyMatrix4(Wi); e[0] = w.x; e[1] = w.y; e[2] = w.z; }
    else if (sem === 'NORMAL' || sem === 'TANGENT') { const w = new THREE.Vector3(e[0], e[1], e[2]).applyMatrix3(Wn).normalize(), x = w.x, y = w.y; w.set(x * cs - y * sn2, x * sn2 + y * cs, w.z).applyMatrix3(Wni).normalize(); e[0] = w.x; e[1] = w.y; e[2] = w.z; }
    arr.set(e.slice(0, size), j * size);
  }
  bprim.setAttribute(sem, doc.createAccessor().setType(a.getType()).setArray(arr).setBuffer(a.getBuffer()));
}
bprim.setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(bi)).setBuffer(prim.getIndices().getBuffer()));
prim.setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(restTris.flatMap(t => [I[t], I[t + 1], I[t + 2]]))).setBuffer(prim.getIndices().getBuffer()));
const bnode = doc.createNode('bolt').setMesh(doc.createMesh('bolt').addPrimitive(bprim));
bnode.setExtras({ axis: [ax, ay], travel: TRAVEL, lift });
main.getParentNode().addChild(bnode);
bnode.setMatrix(main.getMatrix());

// --- the loose cartridge floating over the magazine plate
const mag = nodeBy('Object_3'), mprim = mag.getMesh().listPrimitives()[0], m = islands(mprim, new THREE.Matrix4().fromArray(mag.getWorldMatrix()));
const keep = m.list.filter(c => c.max[1] < 0.45 || c.tris.length > 2000);
if (PRINT) for (const c of m.list) console.log('Object_3 island', c.tris.length, 'min', c.min.map(x => x.toFixed(2)).join(' '), 'max', c.max.map(x => x.toFixed(2)).join(' '), keep.includes(c) ? 'keep' : 'drop');
mprim.setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(keep.flatMap(c => c.tris).flatMap(t => [m.I[t], m.I[t + 1], m.I[t + 2]]))).setBuffer(mprim.getIndices().getBuffer()));

await doc.transform(prune());
await io.write(OUT, doc);
console.log('wrote', path.relative(ROOT, OUT));
