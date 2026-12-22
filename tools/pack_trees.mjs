// Packs the Blender-built trees (tools/blender/build_trees.py) for the game: the leaf atlas as webp (its clear texels
// already filled by tools/leaf_atlas.py), geometry welded, quantised and meshopt-compressed.
// node tools/pack_trees.mjs <in.glb> <atlas.png> <out.glb>
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { weld, quantize, meshopt, prune, dedup } from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";
import sharp from "sharp";
await MeshoptDecoder.ready; await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder, "meshopt.encoder": MeshoptEncoder });
const [inp, atlas, out] = process.argv.slice(2);
const doc = await io.read(inp);
const webp = await sharp(atlas).webp({ quality: 90, alphaQuality: 100, effort: 6 }).toBuffer();
for (const t of doc.getRoot().listTextures()) { t.setImage(webp).setMimeType("image/webp"); t.setURI("leaves_jt.webp"); }
doc.createExtension(ALL_EXTENSIONS.find(e => e.EXTENSION_NAME === "EXT_texture_webp")).setRequired(true);
await doc.transform(dedup(), prune(), weld(), quantize(), meshopt({ encoder: MeshoptEncoder, level: "medium" }));
await io.write(out, doc);
for (const m of doc.getRoot().listMeshes()) { let t = 0; for (const p of m.listPrimitives()) t += (p.getIndices()?.getCount() ?? 0) / 3; console.log(m.getName(), t); }
