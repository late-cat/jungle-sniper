#!/usr/bin/env node
// Sketchfab search and download for Jungle Sniper.
//   node tools/sketchfab.mjs search <role> "<query>" [--animated] [--count 24]
//        -> assets-src/sketchfab/search/<role>.json + thumbnails in assets-src/thumbs/<role>/
//   node tools/sketchfab.mjs info <uid>
//   node tools/sketchfab.mjs download <uid> <name>   -> assets-src/sketchfab/<name>.glb + licence record
// The token is read from SKETCHFAB_API_TOKEN in ../.env.local (workspace root) and never printed.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WS = path.resolve(ROOT, '..');
const API = 'https://api.sketchfab.com/v3';
const OUT = path.join(ROOT, 'assets-src/sketchfab');
const LICENCES = path.join(OUT, 'licences.json');

function token() {
  if (process.env.SKETCHFAB_API_TOKEN) return process.env.SKETCHFAB_API_TOKEN;
  const env = fs.readFileSync(path.join(WS, '.env.local'), 'utf8');
  const m = env.match(/^SKETCHFAB_API_TOKEN=(.+)$/m);
  if (!m) throw new Error('SKETCHFAB_API_TOKEN missing in .env.local');
  return m[1].trim().replace(/^["']|["']$/g, '');
}
const TOKEN = token();
const readJSON = (p, d) => (fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : d);

async function get(url, auth = true) {
  for (let i = 1; ; i++) {
    const res = await fetch(url.startsWith('http') ? url : API + url, {
      headers: auth ? { Authorization: `Token ${TOKEN}` } : {},
      signal: AbortSignal.timeout(60000),
    }).catch(e => ({ ok: false, status: 0, text: async () => String(e) }));
    if (res.ok) return res.json();
    if ((res.status === 429 || res.status >= 500 || res.status === 0) && i < 5) { await new Promise(r => setTimeout(r, 3000 * i)); continue; }
    throw new Error(`GET ${url.split('?')[0]} -> ${res.status}: ${(await res.text()).slice(0, 200)}`);
  }
}

async function save(url, file) {
  const res = await fetch(url, { signal: AbortSignal.timeout(600000) });
  if (!res.ok) throw new Error(`download ${res.status}`);
  fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
  return fs.statSync(file).size;
}

function summary(m) {
  const glb = m.archives?.glb || {};
  const gltf = m.archives?.gltf || {};
  return {
    uid: m.uid, name: m.name, user: m.user?.username, likes: m.likeCount, views: m.viewCount,
    faces: m.faceCount, animations: m.animationCount, staffpick: !!m.staffpickedAt,
    licence: m.license?.label || m.license || null,
    glb_mb: glb.size ? +(glb.size / 1e6).toFixed(1) : null,
    tex_max: glb.textureMaxResolution || gltf.textureMaxResolution || null,
    tex_count: glb.textureCount || gltf.textureCount || null,
    url: m.viewerUrl, embed: m.embedUrl,
    thumb: (m.thumbnails?.images || []).filter(t => t.width >= 400).sort((a, b) => a.width - b.width)[0]?.url
      || m.thumbnails?.images?.[0]?.url,
  };
}

const [cmd, ...args] = process.argv.slice(2);
if (cmd === 'search') {
  const [role, q] = args;
  const animated = args.includes('--animated');
  const ci = args.indexOf('--count');
  const count = ci > 0 ? Number(args[ci + 1]) : 24;
  const p = new URLSearchParams({ type: 'models', q, downloadable: 'true', sort_by: '-likeCount', count: String(count) });
  if (animated) p.set('animated', 'true');
  const data = await get(`/search?${p}`);
  const list = (data.results || []).map(summary);
  fs.mkdirSync(path.join(OUT, 'search'), { recursive: true });
  const tdir = path.join(ROOT, 'assets-src/thumbs', role);
  fs.rmSync(tdir, { recursive: true, force: true });
  fs.mkdirSync(tdir, { recursive: true });
  await Promise.all(list.map((m, i) => m.thumb && save(m.thumb, path.join(tdir, `${String(i).padStart(2, '0')}_${m.uid}.jpg`)).catch(() => {})));
  fs.writeFileSync(path.join(OUT, 'search', `${role}.json`), JSON.stringify({ q, animated, list }, null, 2));
  list.forEach((m, i) => console.log(`${String(i).padStart(2)} ${m.uid} | ${m.name.slice(0, 40).padEnd(40)} | ${String(m.user).slice(0, 16).padEnd(16)} | ${m.licence ?? '?'} | likes ${m.likes} | faces ${m.faces} | anim ${m.animations} | glb ${m.glb_mb}MB | tex ${m.tex_max}`));
} else if (cmd === 'user') {
  const [username] = args;
  let url = `/models?${new URLSearchParams({ user: username, downloadable: 'true', sort_by: '-likeCount', count: '24' })}`;
  const list = [];
  while (url && list.length < 72) { const d = await get(url); list.push(...(d.results || []).map(summary)); url = d.next; }
  list.forEach((m, i) => console.log(`${String(i).padStart(2)} ${m.uid} | ${m.name.slice(0, 44).padEnd(44)} | ${m.licence ?? '?'} | likes ${m.likes} | faces ${m.faces} | anim ${m.animations} | glb ${m.glb_mb}MB | tex ${m.tex_max}`));
} else if (cmd === 'info') {
  console.log(JSON.stringify(summary(await get(`/models/${args[0]}`)), null, 2));
} else if (cmd === 'download') {
  const [uid, name] = args;
  const m = await get(`/models/${uid}`);
  const d = await get(`/models/${uid}/download`);
  const link = d.glb?.url;
  if (!link) throw new Error(`no GLB offered for ${uid} (formats: ${Object.keys(d)})`);
  fs.mkdirSync(OUT, { recursive: true });
  const size = await save(link, path.join(OUT, `${name}.glb`));
  const lic = readJSON(LICENCES, {});
  lic[name] = { uid, title: m.name, author: m.user?.username, author_url: m.user?.profileUrl, licence: m.license?.label, licence_url: m.license?.url, source: m.viewerUrl, downloaded: new Date().toISOString(), faces: m.faceCount, animations: m.animationCount };
  fs.writeFileSync(LICENCES, JSON.stringify(lic, null, 2));
  console.log(`${name}: ${(size / 1e6).toFixed(1)} MB -> assets-src/sketchfab/${name}.glb (${m.license?.label}, by ${m.user?.username})`);
} else if (cmd === 'links') { // signed one-time GLB links (no token inside) so another machine can fetch: links <uid:name> ... -> JSON on stdout
  const out = [];
  for (const a of args) { const [uid, name] = a.split(':'); const m = await get(`/models/${uid}`); const d = await get(`/models/${uid}/download`);
    const lic = readJSON(LICENCES, {}); lic[name] = { uid, title: m.name, author: m.user?.username, author_url: m.user?.profileUrl, licence: m.license?.label, licence_url: m.license?.url, source: m.viewerUrl, downloaded: new Date().toISOString(), faces: m.faceCount, animations: m.animationCount };
    fs.writeFileSync(LICENCES, JSON.stringify(lic, null, 2)); out.push({ name, url: d.glb?.url, mb: d.glb?.size / 1e6 }); }
  process.stdout.write(JSON.stringify(out));
} else {
  console.log('usage: sketchfab.mjs search <role> "<query>" [--animated] | info <uid> | download <uid> <name>');
}
