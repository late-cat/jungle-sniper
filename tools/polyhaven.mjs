#!/usr/bin/env node
// Poly Haven (CC0) downloader for Jungle Sniper.
//   node tools/polyhaven.mjs hdri <id> [2k]        -> assets-src/polyhaven/hdri/<id>_<res>.hdr
//   node tools/polyhaven.mjs texture <id> [2k]     -> assets-src/polyhaven/tex/<id>/{diff,nor_gl,rough,ao}.jpg
//   node tools/polyhaven.mjs model <id> [1k]       -> assets-src/polyhaven/models/<id>/<id>.gltf (+ bin, textures)
// Every download is recorded in assets-src/polyhaven/licences.json (all CC0).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'assets-src/polyhaven');
const UA = { 'User-Agent': 'jungle-sniper-asset-tool/1.0' };
const get = async u => { const r = await fetch(u, { headers: UA }); if (!r.ok) throw new Error(`${r.status} ${u}`); return r; };
async function save(url, file) { fs.mkdirSync(path.dirname(file), { recursive: true }); const r = await get(url); fs.writeFileSync(file, Buffer.from(await r.arrayBuffer())); return fs.statSync(file).size; }
function log(id, type, files) {
  const p = path.join(OUT, 'licences.json'); const l = fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : {};
  l[id] = { type, licence: 'CC0', source: `https://polyhaven.com/a/${id}`, downloaded: new Date().toISOString(), files }; fs.writeFileSync(p, JSON.stringify(l, null, 2));
}
const [type, id, res0] = process.argv.slice(2);
const files = await (await get(`https://api.polyhaven.com/files/${id}`)).json();
if (type === 'hdri') {
  const res = res0 || '2k'; const u = files.hdri[res].hdr.url; const f = path.join(OUT, 'hdri', `${id}_${res}.hdr`);
  console.log(`${id}: ${(await save(u, f) / 1e6).toFixed(1)} MB`); log(id, 'hdri', [path.relative(ROOT, f)]);
} else if (type === 'texture') {
  const res = res0 || '2k'; const out = [];
  const map = { Diffuse: 'diff', nor_gl: 'nor_gl', Rough: 'rough', AO: 'ao', arm: 'arm' };
  for (const [k, short] of Object.entries(map)) { const e = files[k]?.[res]?.jpg; if (!e) continue; const f = path.join(OUT, 'tex', id, `${short}.jpg`); await save(e.url, f); out.push(path.relative(ROOT, f)); }
  console.log(`${id}: ${out.length} maps`); log(id, 'texture', out);
} else if (type === 'model') {
  const res = res0 || '1k'; const g = files.gltf[res].gltf; const dir = path.join(OUT, 'models', id); const out = [];
  await save(g.url, path.join(dir, `${id}.gltf`)); out.push(`${id}.gltf`);
  for (const [rel, e] of Object.entries(g.include || {})) { await save(e.url, path.join(dir, rel)); out.push(rel); }
  console.log(`${id}: ${out.length} files`); log(id, 'model', out.map(f => path.relative(ROOT, path.join(dir, f))));
} else console.log('usage: polyhaven.mjs hdri|texture|model <id> [res]');
