// Screens, HUD, reticle, tags, valley map, outfitter turntable.
import * as THREE from 'three';
import { HUNTS, SPECIES, SHOP, ZONES, RANKS, gearOf } from './data.js';
import { terrainFor, WATER_Y } from './world.js';
import { MAPS } from './maps.js';
import { dropAt, RIFLES } from './player.js';

export const $ = id => document.getElementById(id);
export const money = v => (v < 0 ? '−$' : '$') + Math.abs(Math.round(v)).toLocaleString('en-US');
const TIPS = [
  'Animals walk on. Lead a walking deer by a hand’s width at 200 metres.',
  'Hold Shift to steady your breath, but not for too long.',
  'A shot behind the front leg, low on the chest, drops an animal cleanly.',
  'Birds burst from the canopy at every shot. Watch where the herd runs.',
  'Elephants are protected. Every one you hit costs $1,000.',
  'In a strong crosswind, aim into the wind.',
  'Five hunting grounds: the waterhole, the plains, the gorge, the marsh and Bamboo Hollow.',
  'Something pale is said to walk Bamboo Hollow on the last night.',
];
const KEYS = [
  ['Aim', [['Mouse', 'Look'], ['Left click', 'Fire'], ['Right click · Space', 'Raise the scope'], ['Ctrl + click', 'Scope on a Mac trackpad']]],
  ['Scope', [['Wheel · + / −', 'Zoom'], ['Shift (hold)', 'Steady your breath'], ['Z · Page Up / Down', 'Zero: 100, 200, 300 m'], ['L', 'Lit reticle'], ['T', 'Thermal (with the thermal scope)']]],
  ['Field', [['B', 'Binoculars, and spot animals'], ['R', 'Reload'], ['H', 'HUD: full, minimal, off'], ['Esc · P', 'Pause'], ['F', 'Frame rate counter']]],
];
// Field guide notes: where each animal is found, how it behaves, where to aim.
const GUIDE = {
  doe: ['Grazes in small herds in the clearings and along the waterhole.', 'Nervous. The herd bolts at a shot and stops again a hundred metres on.', 'Behind the front leg, low on the chest.'],
  stag: ['Walks alone or at the edge of a herd, in the open meadows.', 'Holds its head high and watches. Give it time and it goes back to grazing.', 'Low on the chest, just behind the shoulder.'],
  boar: ['Roots along the muddy shore of the waterhole and in the tall grass.', 'Small and quick. It trots, stops, and trots again.', 'Low behind the shoulder. A small target past 200 metres.'],
  buffalo: ['Grazes the tall grass of the plains and wades the flooded marsh.', 'Heavy and slow to fall. A body shot only wounds it with the light rifle.', 'A vital shot, or the heavy rifle.'],
  croc: ['Lies in the shallows of the waterhole and the flooded marsh, or basks on the mud.', 'Slides back into deep water the moment it is startled.', 'The head, or just behind it. Only the top of the body shows.'],
  panther: ['Comes out of the woods of Panther Gorge at dusk.', 'Rare. It crosses once and does not wait.', 'Behind the shoulder as it walks. Lead it.'],
  tiger: ['Walks the marsh edge in the monsoon and Bamboo Hollow at night.', 'Rare and wary. Heavy: a body shot needs the heavy rifle.', 'Behind the shoulder, low. A vital shot or the heavy rifle.'],
  white: ['Seen in Bamboo Hollow, late on the last night, if at all.', 'The ghost of the hollow. It walks past once and is gone.', 'Low behind the shoulder, at long range. Mind the drop and the wind.'],
  elephant: ['Crosses the open plains at noon, and beyond the flood lake in the monsoon.', 'Protected. Each one you hit costs $1,000.', 'Never.'],
};

export class UI {
  constructor(game) {
    this.g = game; this.cur = 'loading'; this.toastT = 0; this.cardT = 0; this.tagEls = new Map();
    $('loadTip').textContent = TIPS[Math.floor(Math.random() * TIPS.length)];
    document.addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b) { game.audio.ui(); game.act(b.dataset.act, b); } });
    document.addEventListener('mouseover', e => { if (e.target.closest('button, .hunt, .pin:not(.locked)')) game.audio.ui('hover'); });
  }
  show(id) {
    for (const s of document.querySelectorAll('.screen')) s.classList.toggle('show', s.id === id);
    this.cur = id;
  }
  veil(on, text = '') { $('veil').classList.toggle('on', on); $('veil').textContent = text; }
  loading(f, text) { $('loadBar').style.width = (f * 100).toFixed(1) + '%'; if (text) $('loadText').textContent = text; }
  starCount(save) { return HUNTS.reduce((n, h) => n + (save.stars[h.id] || []).filter(Boolean).length, 0); }
  // ----- each hunt's own map, drawn from its real terrain (cached per map) -----
  mapImage(mi) {
    (this.mapImgs ||= {}); if (this.mapImgs[mi]) return this.mapImgs[mi];
    const T = terrainFor(MAPS[mi]), N = 300, X0 = -260, Z0 = -20, S = 520 / N, H = new Float32Array((N + 1) * (N + 1));
    for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) H[j * (N + 1) + i] = T.heightAt(X0 + i * S, Z0 + j * S);
    const cv = document.createElement('canvas'); cv.width = cv.height = N; const x = cv.getContext('2d'), img = x.createImageData(N, N), dry = MAPS[mi].dry || 0;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const wx = X0 + i * S, wz = Z0 + j * S, h = H[j * (N + 1) + i], hx = H[j * (N + 1) + i + 1], hz = H[(j + 1) * (N + 1) + i];
      const shade = Math.max(0, Math.min(1, 0.6 + (hx - h) * -1.4 + (hz - h) * 0.9));
      const lv = v => Math.floor((v + 100) / 2.5), band = lv(h) !== lv(hx) || lv(h) !== lv(hz) ? 1 : 0, mj = v => Math.floor((v + 100) / 12.5), major = mj(h) !== mj(hx) || mj(h) !== mj(hz) ? 1 : 0; // contour lines where a level is crossed
      let r = 34 + shade * 30 + dry * 14, g = 38 + shade * 30 + dry * 6, b = 28 + shade * 20;
      const water = T.wet && h < WATER_Y && T.pondD(wx, wz) < 4, sand = !water && T.bank && T.bank(wx, wz) > 0.4;
      if (water) { r = 40; g = 78; b = 82; } else if (sand) { r = 104; g = 90; b = 66; }
      if (!water && (band || major)) { const k = major ? 0.55 : 0.25; r += (210 - r) * k; g += (190 - g) * k; b += (150 - b) * k; }
      const o = ((N - 1 - j) * N + i) * 4; img.data[o] = r; img.data[o + 1] = g; img.data[o + 2] = b; img.data[o + 3] = 255;
    }
    x.putImageData(img, 0, 0); return (this.mapImgs[mi] = cv);
  }
  drawMap(hi = 0) {
    const h = HUNTS[hi], mp = MAPS[h.map], cv = $('mapCanvas'), x = cv.getContext('2d'), W = cv.width, X0 = -260, Z0 = -20, S = 520 / W;
    x.imageSmoothingEnabled = true; x.drawImage(this.mapImage(h.map), 0, 0, W, W);
    const toPx = (wx, wz) => [(wx - X0) / S, W - (wz - Z0) / S];
    // the habitats of this hunt, then the hide and its view cone
    const used = new Set(h.spawns.map(s => s[1])); x.strokeStyle = 'rgba(237,232,223,0.28)'; x.setLineDash([2, 5]);
    for (const [k, z] of Object.entries(mp.zones)) if (used.has(k)) { const [zx, zy] = toPx(z.x, z.z); x.beginPath(); x.arc(zx, zy, z.r / S, 0, 7); x.stroke(); }
    const [hx, hy] = toPx(0, 0); x.strokeStyle = 'rgba(224,165,74,0.5)'; x.setLineDash([4, 6]); x.beginPath(); x.moveTo(hx, hy); x.lineTo(...toPx(-330, 360)); x.moveTo(hx, hy); x.lineTo(...toPx(330, 360)); x.stroke(); x.setLineDash([]);
    x.fillStyle = '#e0a54a'; x.beginPath(); x.arc(hx, hy, 5, 0, 7); x.fill(); x.font = '500 12px UI'; x.fillStyle = '#ede8df'; x.fillText('THE HIDE', hx + 10, hy + 4);
    x.font = 'italic 600 16px Display'; x.fillStyle = 'rgba(237,232,223,0.6)'; for (const [t, lx, lz] of mp.labels) x.fillText(t, ...toPx(lx, lz));
    $('mapKicker').textContent = `HUNT ${hi + 1} · ${mp.region.toUpperCase()}`; $('mapName').textContent = mp.name; $('mapText').textContent = mp.text;
    this.mapShown = hi;
  }
  renderMap(save) {
    $('mapMoney').textContent = money(save.money);
    const list = $('huntList'); list.innerHTML = ''; const cur = Math.min(save.unlocked, HUNTS.length - 1);
    HUNTS.forEach((h, i) => {
      const locked = false, st = save.stars[h.id] || []; /* every map is open from the start (owner, round 5) */
      const stars = [0, 1, 2].map(k => st[k] ? '<b>★</b>' : '★').join('');
      const row = document.createElement('div'); row.className = 'hunt' + (locked ? ' locked' : '') + (i === cur ? ' sel' : '');
      row.innerHTML = `<div class="n">${i + 1}</div><div><div class="t">${h.name}</div><div class="s">${MAPS[h.map].name} · ${h.time}</div></div><div class="stars">${stars}</div>`;
      row.onmouseenter = () => { if (this.mapShown !== i) this.drawMap(i); list.querySelectorAll('.hunt').forEach(r => r.classList.toggle('sel', r === row)); };
      if (!locked) row.onclick = () => { this.g.audio.ui(); this.g.openBrief(i); };
      list.appendChild(row);
    });
    this.drawMap(cur);
  }
  renderBrief(i, save) {
    const h = HUNTS[i]; $('briefKicker').textContent = h.final ? 'THE FINAL HUNT' : `HUNT ${i + 1} OF ${HUNTS.length}`;
    $('briefName').textContent = h.name; $('briefTime').textContent = `${MAPS[h.map].name} · ${h.time}`;
    $('briefTarget').textContent = money(h.target); $('briefAmmo').textContent = h.ammo; $('briefDur').textContent = `${Math.round(h.duration / 60)} min`;
    $('briefWind').textContent = h.wind[0] < 2 ? 'Light' : h.wind[0] < 3.5 ? 'Moderate' : 'Strong';
    $('briefObj').innerHTML = `<li><span class="chk"></span>Earn ${money(h.target)}</li>` + h.objectives.map(o => `<li><span class="chk"></span>${o.text}</li>`).join('');
    const seen = {}; for (const [id, , n] of h.spawns) seen[id] = (seen[id] || 0) + n;
    $('briefAnimals').innerHTML = Object.entries(seen).map(([id]) => { const s = SPECIES[id]; return `<span class="chip ${s.rare ? 'rare' : ''} ${s.protected ? 'prot' : ''}">${s.name.replace(' (protected)', '')}<b>${s.protected ? 'PROTECTED' : money(s.value)}</b></span>`; }).join('');
  }
  renderResults(r) {
    $('resKicker').textContent = r.passed ? (r.hunt.final ? 'THE LAST HUNT' : 'HUNT COMPLETE') : 'TARGET NOT MET';
    $('resName').textContent = r.hunt.name;
    $('resStars').innerHTML = r.stars.map(s => s ? '<b>★</b>' : '★').join('');
    $('resMoney').textContent = money(r.earned); $('resShots').textContent = `${r.fired} · ${r.hits}`; $('resLong').textContent = r.longest ? `${Math.round(r.longest)} m` : '—';
    $('resObj').innerHTML = [{ text: `Earn ${money(r.hunt.target)}`, done: r.passed }, ...r.hunt.objectives.map((o, k) => ({ text: o.text, done: r.stars[k + 1] }))].map(o => `<li class="${o.done ? 'done' : ''}"><span class="chk"></span>${o.text}</li>`).join('');
    $('resBest').textContent = r.best ? `Best shot: ${r.best.name}, ${r.best.zone === 'vital' || r.best.zone === 'head' ? 'a vital shot' : 'a body shot'} at ${Math.round(r.best.dist)} m.` : 'No animal taken this time.';
    $('resContinue').textContent = r.hunt.final && r.passed ? 'Continue' : 'Outfitter';
  }
  renderShop(save) {
    const gear = gearOf(save);
    $('shopMoney').textContent = money(save.money);
    $('shopList').innerHTML = SHOP.map(it => {
      const own = save.owned[it.id], need = it.needs && !save.owned[it.needs], on = gear[it.id];
      const btn = own ? `<button data-act="equip" data-id="${it.id}" class="${on ? 'on' : ''}">${on ? 'Take off' : 'Equip'}</button>` : `<button data-act="buy" data-id="${it.id}" ${need || save.money < it.price ? 'disabled' : ''}>${need ? 'Needs 8x' : 'Buy'}</button>`;
      return `<div class="item ${own ? 'owned' : ''} ${on ? 'on' : ''}"><div class="t">${it.name}${on ? '<span class="eq">Equipped</span>' : ''}</div><div class="d">${it.text}</div><div class="row"><div class="p">${own ? (on ? '' : '<small>owned</small>') : money(it.price)}</div>${btn}</div></div>`;
    }).join('');
    const r = RIFLES[gear.heavy ? 'heavy' : 'light'], fit = SHOP.filter(it => gear[it.id] && it.id !== 'heavy').map(it => it.name.replace(' Scope', ' scope'));
    $('turnName').textContent = r.name; $('turnStats').textContent = `${r.v0} m/s · ${r.mag}-round magazine · ${gear.scope12 ? '12x' : gear.scope8 ? '8x' : '4x'} scope` + (fit.filter(n => !/x scope/.test(n)).length ? ' · ' + fit.filter(n => !/x scope/.test(n)).join(' · ') : '');
  }
  renderTrophy(save, rank) {
    const t = save.stats; $('trMoney').textContent = money(t.earned); $('trLong').textContent = t.longest ? `${Math.round(t.longest)} m` : '—';
    $('trStreak').textContent = t.bestStreak || 0; const stars = this.starCount(save); $('trStars').textContent = `${stars} / ${HUNTS.length * 3}`;
    $('rank').innerHTML = `<small>RANK</small>${rank}`;
    $('trList').innerHTML = Object.entries(t.taken).map(([id, n]) => `<span class="chip">${SPECIES[id].name}<b>× ${n}</b></span>`).join('') || '<span class="chip">Nothing taken</span>';
  }
  async renderCredits() {
    const c = await fetch('credits.json').then(r => r.json()).catch(() => ({ models: [], cc0: [] }));
    $('creditList').innerHTML = `<h4>DESIGN, CODE AND SOUND</h4><p>Built for a private game. Sound is synthesised in the browser.</p>
      <h4>3D MODELS · SKETCHFAB</h4>` + c.models.map(m => `<p><b>${m.title}</b> by ${m.author} · ${m.licence} · ${m.source}</p>`).join('') +
      `<h4>3D MODELS · CUSTOM</h4><p>Rifles, cartridge, log rest, temple ruins, statue, pillars, watch tower: custom models built for this game.</p>
      <h4>CC0 · POLY HAVEN</h4><p>${c.cc0.join(', ')}</p><h4>TYPE</h4><p>Cormorant Garamond and Inter (SIL Open Font License). three.js (MIT).</p>`;
  }
  // ----- title, settings, guide, controls, pause -----
  renderTitle(save, rank) {
    const started = save.unlocked > 0 || save.money > 0 || Object.keys(save.stars).length > 0, i = Math.min(save.unlocked, HUNTS.length - 1);
    $('btnContinue').style.display = started ? '' : 'none'; $('contSub').textContent = started ? `Hunt ${i + 1} · ${HUNTS[i].name}` : '';
    $('btnBegin').classList.toggle('primary', !started); $('btnBegin').querySelector('span').textContent = started ? 'Hunts' : 'Begin';
    const stars = this.starCount(save);
    $('tbFunds').innerHTML = `<small>FUNDS</small>${money(save.money)}`; $('tbRank').innerHTML = `<small>RANK</small>${rank}`; $('tbStars').innerHTML = `<small>STARS</small>${stars} / ${HUNTS.length * 3}`;
  }
  syncSettings(st) {
    const v = { setQuality: st.quality, setScale: st.renderScale, setBright: st.bright, setFov: st.fov, setBloom: st.bloom, setBulletCam: st.bulletCam, setScopeMode: st.scopeMode || 'toggle', setSens: st.sens, setScopeSens: st.scopeSens, setVol: st.vol, setAmb: st.amb, setSfx: st.sfx, setUi: st.uiv, setHud: st.hud, setHudScale: st.hudScale };
    for (const [id, x] of Object.entries(v)) $(id).value = x;
    const c = { setDynRes: st.dynRes, setShadows: st.shadows, setFps: st.showFps, setAutoReload: st.autoReload, setShotCard: st.shotCard, setDrop: st.dropAssist, setBlood: st.blood, setTrail: st.trail, setInvert: st.invertY, setCompass: st.compass, setMarkers: st.markers, setSpotted: st.spotted, setFeed: st.feed, setHints: st.hints };
    for (const [id, x] of Object.entries(c)) $(id).checked = x !== false && !!x;
    const pct = x => Math.round(x * 100) + '%';
    $('oScale').textContent = pct(st.renderScale); $('oBright').textContent = pct(st.bright); $('oFov').textContent = st.fov + '°'; $('oSens').textContent = (+st.sens).toFixed(2);
    $('oScopeSens').textContent = (+st.scopeSens).toFixed(2); $('oVol').textContent = pct(st.vol); $('oAmb').textContent = pct(st.amb); $('oSfx').textContent = pct(st.sfx); $('oUi').textContent = pct(st.uiv); $('oHud').textContent = pct(st.hudScale);
  }
  settingsTab(t) { for (const el of document.querySelectorAll('#setTabs button, .setPanel .tab')) el.classList.toggle('on', el.dataset.tab === t); }
  renderKeys(id) { $(id).innerHTML = KEYS.map(([h, rows]) => `<div class="kGroup"><h4>${h}</h4>${rows.map(([k, d]) => `<div class="kRow"><span>${k.split(' · ').map(x => `<kbd>${x}</kbd>`).join('<em>or</em>')}</span><span>${d}</span></div>`).join('')}</div>`).join(''); }
  renderGuide(save) {
    $('guideList').innerHTML = Object.entries(SPECIES).map(([id, s]) => `<button data-act="guideSel" data-id="${id}" class="gItem ${s.protected ? 'prot' : ''} ${s.rare ? 'rare' : ''}"><span>${s.name.replace(' (protected)', '')}</span><b>${s.protected ? 'PROTECTED' : money(s.value)}</b>${save.stats.taken[id] ? `<small>Taken × ${save.stats.taken[id]}</small>` : ''}</button>`).join('');
  }
  guideSelect(id, save) {
    const s = SPECIES[id], [where, how, aim] = GUIDE[id];
    for (const b of document.querySelectorAll('.gItem')) b.classList.toggle('sel', b.dataset.id === id);
    $('guideName').textContent = s.name;
    $('guideText').innerHTML = `<div class="gHead"><div><div class="lbl">VALUE</div><div class="big ${s.protected ? 'bad' : ''}">${s.protected ? '−$1,000 fine' : money(s.value)}</div></div><div><div class="lbl">BUILD</div><div class="big">${s.heavy ? 'Heavy' : 'Light'}</div></div><div><div class="lbl">TAKEN</div><div class="big">${save.stats.taken[id] || 0}</div></div></div>
      <div class="lbl">WHERE</div><p>${where}</p><div class="lbl">HABITS</div><p>${how}</p><div class="lbl">WHERE TO AIM</div><p>${aim}</p>`;
  }
  renderPause(g) {
    const r = g.run, p = g.player, h = g.hunt, done = g.objDone(), t = Math.max(0, r.timeLeft);
    $('pEarned').textContent = money(r.earned) + ' / ' + money(h.target); $('pTime').textContent = `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
    $('pAmmo').textContent = `${p.mag} · ${p.ammo - p.mag}`; $('pAcc').textContent = r.shots ? Math.round(r.hits / r.shots * 100) + '%' : '—';
    $('pObj').innerHTML = [`Earn ${money(h.target)}`, ...h.objectives.map(o => o.text)].map((x, i) => `<li class="${done[i] ? 'done' : ''}"><span class="chk"></span>${x}</li>`).join('');
    const ws = p.windAt(g.time).length(); $('pWind').textContent = `${ws.toFixed(1)} m/s · ${ws < 2 ? 'light' : ws < 3.5 ? 'moderate' : 'strong'}`;
    $('pTaken').textContent = Object.entries(r.kills).map(([id, n]) => `${SPECIES[id].name.replace(' (protected)', '')} × ${n}`).join(', ') || 'Nothing yet';
  }
  // ----- HUD -----
  hud(on) { $('hud').classList.toggle('hide', !on); if (on) this.applyHudSettings(this.g.save.settings); }
  // HUD layout from the settings: mode (full / minimal / off), size, and which panels show
  applyHudSettings(st) {
    const h = $('hud'); h.classList.remove('minimal', 'off'); if (st.hud && st.hud !== 'full') h.classList.add(st.hud);
    h.classList.toggle('noCompass', st.compass === false); h.classList.toggle('noSpotted', st.spotted === false); h.classList.toggle('noFeed', st.feed === false); h.classList.toggle('noHints', st.hints === false);
    h.style.setProperty('--hs', st.hudScale || 1);
  }
  // ----- compass: a strip of bearings (+z = north), markers for spotted animals and for calls heard -----
  buildCompass() {
    const ppd = this.ppd = 4.6; let s = '';
    for (let d = -180; d <= 540; d += 5) { const x = (d + 180) * ppd, n = ((d % 360) + 360) % 360, lab = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' }[n];
      if (lab) s += `<b class="${lab.length === 1 ? 'c' : ''}" style="left:${x}px">${lab}</b>`; else if (n % 15 === 0) s += `<i class="m" style="left:${x}px"></i><b style="left:${x}px;top:13px;font-size:10.5px;opacity:.85">${n}</b>`; else s += `<i style="left:${x}px"></i>`; }
    $('compassStrip').innerHTML = s; this.sounds = []; this._cmKey = '';
  }
  bearingOf(dx, dz) { return ((Math.atan2(dx, dz) * 180 / Math.PI) + 360) % 360; }
  dirWord(deg) { return ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'][Math.round(deg / 45) % 8]; }
  hearSound(label, pos, from) { this.sounds = (this.sounds || []).filter(s => s.t > 0.5).slice(-3); this.sounds.push({ label, b: this.bearingOf(pos.x - from.x, pos.z - from.z), t: 9 }); }
  updateCompass(g, dt) {
    if (!this.ppd) this.buildCompass();
    const p = g.player, W = 560, b = ((p.yaw * 180 / Math.PI) % 360 + 360) % 360, st = g.save.settings;
    $('compassStrip').style.transform = `translateX(${(W / 2 - (b + 180) * this.ppd).toFixed(1)}px)`;
    $('bearingRead').textContent = String(Math.round(b) % 360).padStart(3, '0') + '° ' + ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(b / 45) % 8];
    let s = ''; const half = W / 2 / this.ppd - 4, marks = [];
    if (st.markers !== false) for (const a of g.animals.list) { if (!a.tagged || !a.visible || a.state === 'gone') continue;
      marks.push({ rel: ((this.bearingOf(a.pos.x - p.cam.position.x, a.pos.z - p.cam.position.z) - b + 540) % 360) - 180, name: a.sp.name.replace(' (protected)', '').split(' ').slice(-1)[0], d: a.pos.distanceTo(p.cam.position), cls: a.sp.protected ? 'prot' : a.state === 'dead' ? 'dead' : '' }); }
    // animals standing together share one marker ("Deer ×4"); the one nearest the needle is named under the bearing
    marks.sort((x, y) => x.rel - y.rel); const groups = [];
    for (const m of marks) { const gq = groups[groups.length - 1]; if (gq && Math.abs(m.rel - gq.rel) * this.ppd < 22 && gq.cls === m.cls) { gq.n++; gq.d = Math.min(gq.d, m.d); gq.names.add(m.name); } else groups.push({ ...m, n: 1, names: new Set([m.name]) }); }
    let near = null;
    for (const gq of groups) { let rel = gq.rel, edge = ''; if (Math.abs(rel) > half) { edge = rel < 0 ? ' edge l' : ' edge r'; rel = Math.sign(rel) * half; }
      const label = (gq.names.size === 1 ? [...gq.names][0] : 'Animals') + (gq.n > 1 ? ' ×' + gq.n : '');
      s += `<div class="cm ${gq.cls}${edge}" style="left:${(W / 2 + rel * this.ppd).toFixed(1)}px"></div>`; if (Math.abs(gq.rel) < 12 && (!near || Math.abs(gq.rel) < Math.abs(near.rel))) near = { ...gq, label }; }
    for (const sn of this.sounds || []) { sn.t -= dt; if (sn.t <= 0) continue; let rel = ((sn.b - b + 540) % 360) - 180, edge = ''; if (Math.abs(rel) > half) { edge = rel < 0 ? ' edge l' : ' edge r'; rel = Math.sign(rel) * half; } s += `<div class="cm snd${edge}" style="left:${(W / 2 + rel * this.ppd).toFixed(1)}px"></div>`; if (Math.abs(rel) < 10 && !near) near = { label: sn.label, d: 0 }; }
    const br = $('bearingRead').textContent + (near ? `  ·  ${near.label}${near.d ? ' ' + Math.round(near.d) + ' m' : ''}` : ''); $('bearingRead').textContent = br;
    if (s !== this._cmKey) { $('compassMarks').innerHTML = s; this._cmKey = s; }
  }
  // ----- spotted animals: name, value, distance, what it is doing -----
  updateSpotted(g) {
    const p = g.player, STATE = { graze: 'grazing', idle: 'resting', walk: 'walking', alert: 'alert', flee: 'fleeing', dead: 'down', trail: 'moving', pause: 'watching', leave: 'leaving', cross: 'crossing', waiting: 'unseen' };
    const list = g.animals.list.filter(a => a.tagged && a.state !== 'gone' && (a.visible || a.state === 'dead')).map(a => ({ a, d: a.pos.distanceTo(p.cam.position) })).sort((x, y) => (x.a.state === 'dead') - (y.a.state === 'dead') || x.d - y.d).slice(0, 6);
    const html = list.length ? '<div class="h">SPOTTED</div>' + list.map(({ a, d }) => { const s = a.sp, cls = s.protected ? 'prot' : a.state === 'dead' ? 'dead' : a.state === 'flee' ? 'flee' : '';
      return `<div class="sp ${cls}"><b>${s.name.replace(' (protected)', '')}</b><span class="d">${g.gear.rangefinder ? Math.round(d) : '≈' + Math.round(d / 25) * 25} m</span><span class="s">${STATE[a.state] || a.state}${a.wounded ? ' · wounded' : ''}</span><span class="v">${s.protected ? 'protected' : money(s.value)}</span></div>`; }).join('') : '';
    if (html !== this._spKey) { $('spotted').innerHTML = html; this._spKey = html; }
  }
  // ----- event feed (right side) -----
  feed(text, cls = 'info') {
    const box = $('feed'), el = document.createElement('div'); el.className = cls; el.textContent = text; box.prepend(el);
    while (box.children.length > 5) box.lastChild.remove();
    setTimeout(() => el.classList.add('old'), 7000); setTimeout(() => el.remove(), 8000);
  }
  setObjectives(hunt, done) { $('objList').innerHTML = [`Earn ${money(hunt.target)}`, ...hunt.objectives.map(o => o.text)].map((t, i) => `<div class="${done[i] ? 'done' : ''}"><i></i>${t}</div>`).join(''); }
  updateHud(g, dt) {
    const p = g.player, h = g.hunt, s = g.run;
    const tl = Math.max(0, s.timeLeft); $('timer').textContent = `${Math.floor(tl / 60)}:${String(Math.floor(tl % 60)).padStart(2, '0')}`; $('timer').classList.toggle('low', tl < 30);
    $('money').textContent = money(s.earned); $('targetBar').firstChild.style.width = Math.min(100, Math.max(0, s.earned / h.target * 100)) + '%';
    $('targetText').textContent = s.earned >= h.target ? 'Target reached' : `Target ${money(h.target)}`;
    const icons = []; const reserve = p.ammo - p.mag, chambered = p.mag > 0 && p.boltT < 0 && !p.rl; for (let i = 0; i < p.rifle.mag; i++) icons.push(`<i class="${i < p.mag ? (i === 0 && chambered ? 'ch' : '') : 'spent'}"></i>`); for (let i = 0; i < Math.min(reserve, 8); i++) icons.push('<i class="reserve"></i>');
    const key = icons.join(''); if (key !== this._ammoKey) { $('ammoIcons').innerHTML = key; this._ammoKey = key; }
    $('ammoText').textContent = p.rl ? `Reloading ${p.mag}/${Math.min(p.rifle.mag, p.ammo)}` : `${p.mag} / ${p.ammo - p.mag}`;
    const rr = $('reloadRing'); rr.classList.toggle('hide', !p.rl);
    if (p.rl) { const k = p.rlProgress; rr.querySelector('.fill').style.strokeDashoffset = (106.8 * (1 - Math.min(1, k))).toFixed(1); $('reloadText').textContent = `RELOADING  ${p.mag}/${Math.min(p.rifle.mag, p.ammo)}`; }
    const hint = p.mag === 0 && !p.rl && !p.busy ? (p.ammo > 0 ? '<b>R</b>RELOAD' : 'OUT OF AMMUNITION') : '';
    if (hint !== this._hint) { this._hint = hint; $('ammoHint').innerHTML = hint; $('ammoHint').classList.toggle('hide', !hint); $('ammoHint').classList.toggle('out', p.ammo === 0); } $('rifleName').textContent = p.rifle.name;
    const w = p.windAt(g.time), ws = w.length(), rel = Math.atan2(w.x, w.z) - p.yaw; // arrow points where the wind blows to; up = downrange
    $('windArrow').querySelector('path').style.transform = `rotate(${(-rel * 180 / Math.PI).toFixed(1)}deg)`;
    $('windText').textContent = g.gear.windreader ? `${ws.toFixed(1)} m/s` : ws < 1.5 ? 'Light' : ws < 3.5 ? 'Moderate' : 'Strong';
    const busy = p.scoped || p.binos; $('bottomRight').style.opacity = busy ? 0.35 : 1; $('objList').style.opacity = busy ? 0 : 1; $('dot').style.opacity = busy ? 0 : 1;
    $('spotted').style.opacity = p.scoped ? 0 : 1; $('feed').style.opacity = p.scoped ? 0.55 : 1; $('compass').style.opacity = p.scoped ? 0.75 : 1;
    this.updateCompass(g, dt); this.updateSpotted(g);
    const acc = s.shots ? Math.round(s.hits / s.shots * 100) : 0, sl = `<b>${s.shots}</b> shots · <b>${s.hits}</b> hits${s.shots ? ` · <b>${acc}%</b>` : ''}${s.longest ? ` · longest <b>${Math.round(s.longest)} m</b>` : ''}`;
    if (sl !== this._slKey) { $('statsLine').innerHTML = sl; this._slKey = sl; }
    $('keys').style.opacity = busy || s.t > 40 ? 0 : 1;
    this.toastT -= dt; if (this.toastT <= 0) $('toast').style.opacity = 0;
    this.cardT -= dt; if (this.cardT <= 0) $('shotCard').classList.remove('on');
  }
  toast(text, t = 3.5) { $('toast').textContent = text; $('toast').style.opacity = 1; this.toastT = t; }
  shotCard(kind, title, meta, value, cls = '') {
    if (this.g.save.settings.shotCard === false) return;
    $('shotCard').innerHTML = `<div class="k ${cls}">${kind}</div><div class="a">${title}</div><div class="m">${meta}</div>${value ? `<div class="v">${value}</div>` : ''}`;
    $('shotCard').classList.add('on'); this.cardT = 4.2;
  }
  // ----- scope overlay -----
  scope(on, g) {
    $('reticle').classList.toggle('hide', !on); $('scopeInfo').classList.toggle('hide', !on); $('breath').classList.toggle('hide', !on);
    if (on) this.drawReticle(g);
  }
  drawReticle(g) {
    const p = g.player, H = innerHeight, W = innerWidth, cx = W / 2, cy = H / 2, R = H * 0.47;
    const fov = THREE.MathUtils.degToRad(p.cam.fov), pxPerRad = (H / 2) / Math.tan(fov / 2), mil = pxPerRad * 0.001;
    const key = [W, H, p.cam.fov.toFixed(3), g.gear.rangefinder, p.rifleKind, p.thermalOn, p.illum, p.zero, p.dropAssist].join(); if (key === this._retKey) return; this._retKey = key;
    let s = '';
    const L = (x1, y1, x2, y2, c = 'fine') => { s += `<line class="${c}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`; };
    // heavy posts outside, fine crosshair inside (a classic hunting reticle), mil hashes
    const gap = Math.max(R * 0.32, 9 * mil);
    L(cx - R, cy, cx - gap, cy, 'thick'); L(cx + gap, cy, cx + R, cy, 'thick'); L(cx, cy + gap, cx, cy + R, 'thick');
    L(cx - gap, cy, cx + gap, cy, 'fine ill'); L(cx, cy - R, cx, cy - gap); L(cx, cy - gap, cx, cy + gap, 'fine ill');
    for (let m = 1; m <= 10; m++) { const d = m * mil; if (d > gap) break; const w = m % 5 === 0 ? 7 : 4; L(cx - d, cy - w, cx - d, cy + w); L(cx + d, cy - w, cx + d, cy + w); L(cx - w, cy + d, cx + w, cy + d); if (m % 5 === 0) s += `<text x="${cx + 9}" y="${cy + d + 3.5}">${m}</text>`; }
    if (p.illum) s += `<circle cx="${cx}" cy="${cy}" r="5" fill="rgba(255,40,20,0.18)"/>`;
    s += `<circle cx="${cx}" cy="${cy}" r="${p.illum ? 1.8 : 1.4}" fill="${p.illum ? '#ff3a1e' : p.thermalOn ? '#e8f5ff' : '#111'}" ${p.illum ? 'style="filter:drop-shadow(0 0 3px #ff2a10)"' : ''}/>`;
    if (g.gear.rangefinder && p.dropAssist === false) for (const d of [200, 300, 400]) { if (d <= p.zero) continue; const y = cy + Math.tan(dropAt(p.rifle, d, p.zero)) * pxPerRad; if (y - cy > gap) continue; L(cx - 12, y, cx + 12, y, 'fine bdc'); s += `<text class="bdcT" x="${cx - 34}" y="${y + 3}">${d}</text>`; }
    s += '<g id="tagMarks"></g>';
    $('reticle').innerHTML = s; $('reticle').classList.toggle('thermal', !!p.thermalOn); $('reticle').classList.toggle('illum', !!p.illum);
  }
  updateScope(g) {
    const p = g.player; this.drawReticle(g);
    $('zoomRead').textContent = p.zoom.toFixed(1) + '×'; $('zeroRead').textContent = p.dropAssist !== false ? 'ZERO AUTO' : `ZERO ${p.zero} m`; $('rangeRead').textContent = g.gear.rangefinder ? (p.range ? `RANGE ${Math.round(p.range)} m` : 'RANGE ---') : ''; $('thermalRead').classList.toggle('hide', !p.thermalOn);
    const w = p.windAt(g.time), dir = V3(1, 0, 0).applyQuaternion(p.cam.quaternion), cross = w.x * dir.x + w.z * dir.z;
    $('windScope').textContent = g.gear.windreader ? `WIND ${Math.abs(cross).toFixed(1)} m/s ${cross > 0.2 ? '→' : cross < -0.2 ? '←' : ''}` : '';
    const brg = ((p.yaw * 180 / Math.PI) % 360 + 360) % 360, elv = p.pitch * 180 / Math.PI; $('bearRead').textContent = `BRG ${String(Math.round(brg) % 360).padStart(3, '0')}° · ELV ${elv >= 0 ? '+' : '−'}${Math.abs(elv).toFixed(1)}°`;
    $('breathFill').style.strokeDashoffset = (106.8 * (1 - p.breath)).toFixed(1); $('breath').classList.toggle('ex', p.exhaust > 0);
    // small chevrons over tagged animals
    const tm = document.getElementById('tagMarks'); if (!tm) return; let s = '';
    for (const a of g.animals.list) { if (!a.tagged || !a.visible || a.state === 'dead') continue; const v = a.pos.clone(); v.y += a.sp.height * 1.25; v.project(p.cam); if (p.cam.reversedDepth ? v.z < 0 : v.z > 1) continue; /* behind the eye, in either depth convention */ const x = (v.x + 1) / 2 * innerWidth, y = (1 - v.y) / 2 * innerHeight; s += `<path class="tagMark" d="M${x - 5} ${y - 6} L${x} ${y} L${x + 5} ${y - 6}"/>`; }
    tm.innerHTML = s;
  }
  // ----- binocular tags -----
  binos(on) { $('binoTags').classList.toggle('hide', !on); if (!on) { $('binoTags').innerHTML = ''; this.tagEls.clear(); } }
  updateTags(g, pending) {
    const p = g.player, box = $('binoTags'), live = new Set();
    for (const a of g.animals.list) {
      if (!a.visible || a.state === 'gone' || (!a.tagged && pending?.a !== a)) continue;
      const v = a.pos.clone(); v.y += a.sp.height * 1.15; v.project(p.cam); if ((p.cam.reversedDepth ? v.z < 0 : v.z > 1) || Math.abs(v.x) > 1.1 || Math.abs(v.y) > 1.1) continue;
      live.add(a); let el = this.tagEls.get(a); if (!el) { el = document.createElement('div'); box.appendChild(el); this.tagEls.set(a, el); }
      const dist = a.pos.distanceTo(p.cam.position), s = a.sp, exact = g.gear.rangefinder;
      el.className = 'tag' + (s.protected ? ' prot' : '') + (a.tagged ? '' : ' pending');
      el.innerHTML = a.tagged ? `<div class="n">${s.name.replace(' (protected)', '')}${a.state === 'dead' ? ' · down' : ''}</div><div class="i">${s.protected ? 'PROTECTED · −$1,000' : money(s.value)} · ${exact ? Math.round(dist) + ' m' : '≈' + Math.round(dist / 25) * 25 + ' m'}${s.heavy && !s.protected ? ' · heavy' : ''}</div>` : `<div class="n">…</div>`;
      el.style.left = ((v.x + 1) / 2 * innerWidth) + 'px'; el.style.top = ((1 - v.y) / 2 * innerHeight) + 'px';
    }
    for (const [a, el] of this.tagEls) if (!live.has(a)) { el.remove(); this.tagEls.delete(a); }
  }
}
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);

// A small studio renderer for the rifle in the outfitter and the trophy in the trophy room.
export class Turntable {
  constructor(canvas, envTex) {
    this.canvas = canvas; this.r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true }); this.r.toneMapping = THREE.AgXToneMapping; this.r.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.scene = new THREE.Scene(); this.cam = new THREE.PerspectiveCamera(30, 1, 0.01, 100);
    const key = new THREE.DirectionalLight(0xfff1dc, 2.5); key.position.set(3, 4, 2); this.scene.add(key);
    const rim = new THREE.DirectionalLight(0xbcd2ff, 1.5); rim.position.set(-3, 2, -3); this.scene.add(rim);
    this.pivot = new THREE.Group(); this.scene.add(this.pivot); this.env = envTex; this.on = false;
  }
  setEnv(t) { this.scene.environment = t; this.scene.environmentIntensity = 0.8; }
  setObject(obj, size = 1, tilt = 0.35) {
    this.pivot.clear(); if (!obj) return; const o = obj; o.updateMatrixWorld(true);
    const b = new THREE.Box3().setFromObject(o, true), s = b.getSize(new THREE.Vector3()), c = b.getCenter(new THREE.Vector3());
    const k = size / Math.max(s.x, s.y, s.z); o.scale.multiplyScalar(k); o.position.sub(c.multiplyScalar(k)); this.pivot.add(o);
    this.cam.position.set(0, size * tilt, size * 1.75); this.cam.lookAt(0, 0, 0);
  }
  render(dt) {
    if (!this.on) return; const w = this.canvas.clientWidth, h = this.canvas.clientHeight; if (!w) return;
    if (this.canvas.width !== Math.floor(w * this.r.getPixelRatio())) { this.r.setSize(w, h, false); this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); }
    this.pivot.rotation.y += dt * 0.35; this.mixer?.update(dt); this.r.render(this.scene, this.cam);
  }
}
