// Packs Poly Haven plant models (CC0, tools/polyhaven.mjs model <id> 1k) for the game: textures 1024 webp, welded,
// optionally simplified, meshopt-compressed. node tools/pack_plants.mjs <id>[:ratio] ...  ->  public/models/ph_<id>.glb
import fs from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { weld, meshopt, prune, dedup, simplify, textureCompress, quantize } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
await MeshoptDecoder.ready; await MeshoptEncoder.ready; await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const tris = doc => doc.getRoot().listMeshes().reduce((a, m) => a + m.listPrimitives().reduce((b, p) => b + (p.getIndices()?.getCount() ?? 0) / 3, 0), 0);
for (const arg of process.argv.slice(2)) {
  const [id, r] = arg.split(':'), ratio = r ? +r : 1, dir = `assets-src/polyhaven/models/${id}`;
  const doc = await io.read(`${dir}/${fs.readdirSync(dir).find(f => f.endsWith('.gltf'))}`); const before = tris(doc);
  await doc.transform(dedup(), prune(), weld(), ...(ratio < 1 ? [simplify({ simplifier: MeshoptSimplifier, ratio, error: 0.01 })] : []),
    textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [1024, 1024], quality: 88 }), quantize(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  const out = `public/models/ph_${id}.glb`; await io.write(out, doc);
  console.log(id, (fs.statSync(out).size / 1e6).toFixed(2), 'MB', Math.round(before), '->', Math.round(tris(doc)), 'tris');
}
