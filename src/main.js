// Jungle Sniper: game flow, hunts, scoring, bullet camera, ending.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { Engine, PRESETS, QUALITY, detectQuality, damp, rand, smooth } from './engine.js';
import { World, HIDE, heightAt, groundAt, setMap, LEAF_BIAS } from './world.js';
import { MAPS } from './maps.js';
import { Animals, setAnimalLight } from './animals.js';
import { Player, RIFLES, dropAt, zeroAngle } from './player.js';
import { Fx, makeBullet, makeBolt } from './fx.js';
import { Audio } from './audio.js';
import { UI, Turntable, $, money } from './ui.js';
import { fitGear } from './gear.js';
import { HUNTS, SPECIES, SHOP, RANKS, gearOf } from './data.js';

const FLASH_FOG = new THREE.Color(0xc9d2e6);
const Q = new URLSearchParams(location.search);
const AUTOTEST = Q.has('autotest');
if (Q.has('shots')) window.__dbg = { THREE, zeroAngle, ground: (x, z) => groundAt(x, z) }; // debug shot checks only
const MODELS = ['tiger', 'doe', 'stag', 'boar', 'buffalo', 'croc', 'elephant', 'tropical', 'trees', 'jtrees', 'banyan', 'reeds', 'bamboo', 'fern', 'anthurium', 'calathea', 'rocks', 'stump', 'roots', 'trunk',
  'ph_searsia_lucida', 'ph_dead_tree_trunk', 'ph_dead_tree_trunk_02', 'ph_flower_gazania', 'ph_periwinkle_plant',
  'fp_rifle', 'cartridge', 'log_rest', 'ruin_temple', 'ruin_statue', 'ruin_pillars', 'watch_tower'];
const SAVE_KEY = 'jungle-sniper-save-v1';
const defaultSave = () => ({ money: 0, owned: {}, stars: {}, unlocked: 0, stats: { earned: 0, longest: 0, bestStreak: 0, streak: 0, taken: {} }, settings: { quality: 'auto', sens: 1, vol: 0.8, v: 2, scopeMode: 'toggle', fov: 55, bulletCam: 'sometimes', hud: 'full', hudScale: 1, compass: true, markers: true, spotted: true, feed: true, hints: true, renderScale: 1, dynRes: true, shadows: true, bloom: 'auto', bright: 1, scopeSens: 1, invertY: false, autoReload: true, amb: 1, sfx: 1, uiv: 1, shotCard: true, blood: true, trail: true, showFps: false, dropAssist: true } });
const wait = ms => new Promise(r => setTimeout(r, ms));
const log = (...a) => console.log('[game]', ...a);

class Game {
  constructor() {
    this.save = AUTOTEST ? defaultSave() : (() => { try { const s = JSON.parse(localStorage.getItem(SAVE_KEY)); return s ? { ...defaultSave(), ...s, stats: { ...defaultSave().stats, ...s.stats }, settings: { ...defaultSave().settings, ...s.settings } } : defaultSave(); } catch { return defaultSave(); } })();
    if (!this.save.settings.v) { this.save.settings.quality = 'auto'; this.save.settings.v = 2; } // older saves defaulted to high
    this.save.settings = { ...defaultSave().settings, ...this.save.settings };
    this.engine = new Engine($('c'));
    this.autoQuality = detectQuality(this.engine.renderer);
    this.quality = Q.get('q') || (this.save.settings.quality === 'auto' ? this.autoQuality : this.save.settings.quality);
    this.engine.gradeI = Math.max(0, Math.min(3, +(Q.get('grade') ?? this.save.settings.grade ?? 2) || 0)); /* colour grade: B (2), the owner's pick for R1; 0 = the look to v0.8 */ this.engine.setQuality(this.quality); this.engine.setOptions(this.engineOpts()); log('quality', this.quality, '(auto picks', this.autoQuality + ')');
    this.audio = new Audio(); this.audio.setVolume(AUTOTEST ? 0 : this.save.settings.vol);
    this.ui = new UI(this); this.state = 'loading'; this.time = 0; this.timeScale = 1; this.locked = false; this.quietUntil = 0;
    this.boot().catch(e => { console.error(e); $('loadText').textContent = 'Failed to load: ' + e.message; });
  }
  persist() { if (!AUTOTEST) localStorage.setItem(SAVE_KEY, JSON.stringify(this.save)); }
  async boot() {
    const mgr = new THREE.LoadingManager(); let done = 0;
    const loader = new GLTFLoader(mgr).setMeshoptDecoder(MeshoptDecoder);
    this.models = {};
    const total = MODELS.length + 1;
    const step = n => { done++; this.ui.loading(done / total * 0.7, `Loading ${n}`); };
    await Promise.all([
      ...MODELS.map(n => loader.loadAsync(`models/${n}.glb`).then(g => { this.models[n] = g; step(n); })),
      this.engine.applyPreset('dawn').then(() => step('sky')),
    ]);
    this.ui.loading(0.74, 'Growing the jungle');
    await wait(30);
    const E = this.engine;
    this.world = new World(E, this.models, QUALITY[this.quality].density);
    this.fx = new Fx(E.scene);
    this.ui.loading(0.84, 'Waking the animals'); await wait(30);
    this.animals = new Animals(E.scene, this.models, (t, a) => this.animalEvent(t, a));
    this.animals.prepareAll();
    this.player = new Player(E, this.models, this.fx, this.world, this.animals);
    this.applySettings();
    this.player.onSound = n => this.audio.gun(n); this.player.onReloaded = () => {};
    this.bullet = makeBullet(); this.bullet.visible = false; E.scene.add(this.bullet);
    this.world.setPreset(PRESETS.dawn, HUNTS[0]);
    this.animals.spawnHunt(HUNTS[0]); this.animals.hurryRare(8);
    this.ui.loading(0.92, 'Compiling shaders'); await wait(30);
    this.titleCam(0); E.camera.updateMatrixWorld();
    try { await Promise.race([E.renderer.compileAsync(E.scene, E.camera), wait(6000)]); } catch (e) { /* older drivers */ }
    this.ui.drawMap();
    this.turn = new Turntable($('turnCanvas')); this.trophyTT = new Turntable($('trophyCanvas'));
    this.bindInput();
    this.ui.loading(1, 'Ready');
    this.last = performance.now();
    E.renderer.setAnimationLoop(() => this.frame());
    await wait(400);
    this.showTitle();
    log('loaded', Object.keys(this.models).length, 'models');
    if (AUTOTEST) { const gl = E.renderer.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info'); log('renderer', ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'unknown'); }
    if (AUTOTEST) this.autotest();
  }
  // ---------- input ----------
  bindInput() {
    const c = $('c');
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === c;
      if (!this.locked && this.state === 'hunt') this.pause();
    });
    $('aimPrompt').addEventListener('click', () => { this.audio.start(); c.requestPointerLock?.(); });
    document.addEventListener('mousemove', e => { if (this.state === 'hunt' && this.locked) this.player.look(e.movementX, e.movementY); });
    document.addEventListener('mousedown', e => {
      this.audio.start();
      if (this.state === 'bulletcam' && this.cam?.skippable) { this.skipCam(); return; }
      if (this.state !== 'hunt' || !this.locked) return;
      if (e.button === 0 && e.ctrlKey) { this.scopeKey(true, 'ctrl'); return; } // Mac trackpad right-click
      if (e.button === 0) this.onFire();
      if (e.button === 2) this.scopeKey(true, 'mouse');
    });
    document.addEventListener('mouseup', e => { if (this.state === 'hunt' && (e.button === 2 || e.button === 0 && this.scopeHeld === 'ctrl')) this.scopeKey(false, e.button === 2 ? 'mouse' : 'ctrl'); });
    document.addEventListener('contextmenu', e => e.preventDefault());
    document.addEventListener('wheel', e => { if (this.state === 'hunt' && this.player.ads > 0.5 && this.player.zoomBy(e.deltaY < 0 ? 1 : -1)) this.audio.gun('zoom'); }, { passive: true });
    document.addEventListener('keydown', e => { if (e.code === 'KeyF' && !e.target.closest?.('input,select')) { this.toggleStats(); this.save.settings.showFps = !!this.stats; this.persist(); } });
    if (Q.has('fps') || this.save.settings.showFps) setTimeout(() => this.toggleStats(), 0);
    document.addEventListener('keydown', e => {
      if (this.state !== 'hunt') { if (e.code === 'Escape') { const back = { settings: 'closeSettings', guide: 'closeGuide', controls: 'closeControls', credits: 'toTitle', confirm: 'toTitle' }[this.ui.cur]; if (back) this.act(back); else if (this.state === 'pause' && this.ui.cur === 'pause') this.act('resume'); } return; }
      if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') { if (!this.player.holding && this.player.scoped) { this.player.setHold(true); if (this.player.holding) this.audio.breath(true); } }
      if (e.code === 'Space') { e.preventDefault(); if (!e.repeat) this.scopeKey(true, 'space'); }
      if (e.code === 'KeyB') this.toggleBinos();
      if (e.code === 'KeyR') this.player.reload();
      if ((e.code === 'Equal' || e.code === 'NumpadAdd') && this.player.zoomBy(1)) this.audio.gun('zoom');
      if ((e.code === 'Minus' || e.code === 'NumpadSubtract') && this.player.zoomBy(-1)) this.audio.gun('zoom');
      if (e.code === 'KeyZ' || e.code === 'PageUp' || e.code === 'PageDown') { e.preventDefault(); if (this.player.dropAssist !== false) { this.ui.toast('Zero is automatic. Turn off Drop correction in Settings to zero by hand.', 2.5); return; } const p = this.player, d = e.code === 'PageDown' ? -1 : e.code === 'PageUp' ? 1 : (p.zeroIdx === 2 ? -2 : 1); if (p.zeroStep(d)) { this.audio.gun('zero'); this.ui._retKey = ''; if (p.ads < 0.5) this.ui.toast(`Zero ${p.zero} m`, 1.5); } }
      if (e.code === 'KeyL') { this.player.illum = !this.player.illum; this.audio.gun('illum'); this.ui._retKey = ''; }
      if (e.code === 'KeyT' && this.player.scoped && (this.gear.thermal || this.hunt.thermal)) { this.player.thermalOn = !this.player.thermalOn; this.ui._retKey = ''; }
      if (e.code === 'KeyP') document.exitPointerLock();
      if (e.code === 'KeyH') { const st = this.save.settings, order = ['full', 'minimal', 'off']; st.hud = order[(order.indexOf(st.hud || 'full') + 1) % 3]; this.ui.applyHudSettings(st); this.persist(); this.ui.toast(`HUD: ${{ full: 'full', minimal: 'minimal', off: 'off (H to bring it back)' }[st.hud]}`, 1.6); }
    });
    document.addEventListener('keyup', e => { if ((e.code === 'ShiftLeft' || e.code === 'ShiftRight') && this.player?.holding) { this.player.setHold(false); this.audio.breath(false); } if (e.code === 'Space' && this.state === 'hunt') this.scopeKey(false, 'space'); });
    this.bindSettings();
  }
  engineOpts() { const st = this.save.settings; return { renderScale: st.renderScale, dynRes: st.dynRes, bloom: st.bloom, shadows: st.shadows, brightness: st.bright }; }
  // Push every saved setting into the engine, player, audio and HUD (at boot, on change and on reset).
  applySettings() {
    const st = this.save.settings, p = this.player;
    this.engine.setOptions(this.engineOpts());
    if (p) { p.sens = st.sens; p.hipFov = st.fov || 55; p.scopeSens = st.scopeSens; p.invertY = !!st.invertY; p.autoReload = st.autoReload !== false; p.dropAssist = st.dropAssist !== false; }
    this.audio.setVolume(AUTOTEST ? 0 : st.vol); this.audio.setBus('amb', st.amb); this.audio.setBus('sfx', st.sfx); this.audio.setBus('ui', st.uiv);
    if (this.animals) this.animals.blood = st.blood !== false;
    this.ui.applyHudSettings(st);
  }
  bindSettings() {
    const st = () => this.save.settings, ch = () => { this.applySettings(); this.persist(); this.ui.syncSettings(st()); };
    const num = { setSens: 'sens', setVol: 'vol', setFov: 'fov', setHudScale: 'hudScale', setScale: 'renderScale', setBright: 'bright', setScopeSens: 'scopeSens', setAmb: 'amb', setSfx: 'sfx', setUi: 'uiv' };
    for (const [id, k] of Object.entries(num)) $(id).oninput = e => { st()[k] = +e.target.value; ch(); };
    const sel = { setScopeMode: 'scopeMode', setBulletCam: 'bulletCam', setHud: 'hud', setBloom: 'bloom' };
    for (const [id, k] of Object.entries(sel)) $(id).onchange = e => { st()[k] = e.target.value; ch(); };
    const chk = { setCompass: 'compass', setMarkers: 'markers', setSpotted: 'spotted', setFeed: 'feed', setHints: 'hints', setDynRes: 'dynRes', setShadows: 'shadows', setInvert: 'invertY', setAutoReload: 'autoReload', setShotCard: 'shotCard', setBlood: 'blood', setTrail: 'trail', setDrop: 'dropAssist' };
    for (const [id, k] of Object.entries(chk)) $(id).onchange = e => { st()[k] = e.target.checked; ch(); };
    $('setFps').onchange = e => { if (!!this.stats !== e.target.checked) this.toggleStats(); st().showFps = e.target.checked; this.persist(); };
    $('setQuality').onchange = e => { const v = e.target.value; st().quality = v; this.engine.setQuality(v === 'auto' ? this.autoQuality : v); ch(); this.ui.toast('Grass and tree density change after the page reloads.', 3); };
    for (const b of document.querySelectorAll('#setTabs button')) b.onclick = () => this.ui.settingsTab(b.dataset.tab);
  }
  showTitle() {
    this.state = 'title'; this.ui.renderTitle(this.save, this.rankOf()); this.ui.show('title');
  }
  rankOf() { const stars = this.ui.starCount(this.save); return (RANKS.filter(([n]) => stars >= n).pop() || RANKS[0])[1]; }
  // F: frame rate, frame time, GPU path (shows "ANGLE Metal" on a Mac), quality.
  toggleStats() {
    if (this.stats) { this.stats.el.remove(); this.stats = null; return; }
    const el = document.createElement('div'); el.style.cssText = 'position:fixed;left:12px;top:10px;z-index:50;font:500 11px UI,system-ui;color:#ede8df;background:rgba(0,0,0,.55);padding:7px 10px;border-radius:3px;line-height:1.5;pointer-events:none;white-space:pre';
    document.body.appendChild(el); const gl = this.engine.renderer.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info');
    this.stats = { el, n: 0, t: 0, worst: 0, gpu: (ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'unknown').replace(/\s*\(0x[0-9a-f]+\)/gi, '') };
  }
  tickStats(rdt) {
    const s = this.stats; if (!s) return; s.n++; s.t += rdt; s.worst = Math.max(s.worst, rdt);
    if (s.t < 0.5) return; const info = this.engine.renderer.info.render;
    s.el.textContent = `${Math.round(s.n / s.t)} fps · worst ${(s.worst * 1000).toFixed(0)} ms\n${(info.triangles / 1e6).toFixed(2)} M tris · ${info.calls} draws · ${this.save.settings.quality}\n${s.gpu}`;
    s.n = 0; s.t = 0; s.worst = 0;
  }
  // Scope input: Toggle (press to raise, press to lower) or Hold (raised while the button is held), from Settings.
  scopeKey(down, src) {
    const hold = this.save.settings.scopeMode === 'hold';
    if (down) { this.scopeHeld = src; if (hold) this.setScoped(true); else this.setScoped(!this.player.scoped); }
    else if (this.scopeHeld === src) { this.scopeHeld = null; if (hold) this.setScoped(false); }
  }
  toggleScope() { this.setScoped(!this.player.scoped); }
  setScoped(on) {
    const p = this.player; if (on === p.scoped && !p.rl) return;
    if (!p.setScope(on)) return; // a reload in progress stops after the round in hand, then the scope comes up
    this.ui.binos(false); if (on) this.audio.scopeIn();
    if (!on && p.holding) { p.setHold(false); this.audio.breath(false); }
  }
  toggleBinos() { const p = this.player; p.setBinos(!p.binos); this.ui.scope(false, this); this.ui.binos(p.binos); this.tagging = null; }
  // ---------- menu actions ----------
  act(a, el) {
    this.audio.start();
    switch (a) {
      case 'begin': this.toMap(); break;
      case 'toMap': this.toMap(); break;
      case 'toTitle': this.turn.on = this.trophyTT.on = false; this.guideTT && (this.guideTT.on = false); this.showTitle(); this.backdrop('dawn'); break;
      case 'continue': { const i = Math.min(this.save.unlocked, HUNTS.length - 1); this.openBrief(i); break; }
      case 'quitTitle': this.bankRun(); this.leaveHunt(); this.act('toTitle'); break;
      case 'records': this.showTrophy(true); break;
      case 'guide': this.guideFrom = this.ui.cur; this.openGuide(); break;
      case 'guideSel': this.guidePick(el.dataset.id); break;
      case 'closeGuide': this.guideTT.on = false; this.ui.show(this.guideFrom || 'title'); break;
      case 'controls': this.controlsFrom = this.ui.cur; this.ui.renderKeys('keyList'); this.ui.show('controls'); break;
      case 'closeControls': this.ui.show(this.controlsFrom || 'title'); break;
      case 'newGame': this.ui.show('confirm'); break;
      case 'confirmNew': { const keep = this.save.settings; this.save = defaultSave(); this.save.settings = keep; this.persist(); this.showTitle(); this.ui.toast('A fresh start. The valley is waiting.', 3); break; }
      case 'resetSettings': { const q = this.save.settings.quality; this.save.settings = { ...defaultSave().settings }; if (this.stats) this.toggleStats(); this.engine.setQuality(this.save.settings.quality === 'auto' ? this.autoQuality : this.save.settings.quality); this.applySettings(); this.persist(); this.ui.syncSettings(this.save.settings); break; }
      case 'shop': case 'toShop':
        if (a === 'toShop' && this.lastResult?.hunt.final && this.lastResult.passed) { this.startEnding(); break; }
        this.openShop(); break;
      case 'startHunt': this.startHunt(this.briefIdx); break;
      case 'retry': this.startHunt(this.briefIdx); break;
      case 'buy': this.buy(el.dataset.id); break;
      case 'equip': this.equip(el.dataset.id); break;
      case 'resume': this.ui.show(null); this.state = 'hunt'; $('aimPrompt').classList.remove('hide'); this.ui.hud(true); $('c').requestPointerLock?.(); break;
      case 'restart': this.startHunt(this.briefIdx); break;
      case 'endHunt': this.endHunt('player'); break;
      case 'quitMap': this.bankRun(); this.leaveHunt(); this.toMap(); break;
      case 'settings': this.settingsFrom = this.ui.cur; this.save.settings.showFps = !!this.stats; this.ui.syncSettings(this.save.settings); this.ui.renderKeys('keyList2'); this.ui.show('settings'); break;
      case 'closeSettings': this.ui.show(this.settingsFrom || 'title'); break;
      case 'credits': this.ui.renderCredits(); this.ui.show('credits'); break;
    }
  }
  openGuide() {
    if (!this.guideTT) this.guideTT = new Turntable($('guideCanvas'));
    this.guideTT.setEnv(this.engine.scene.environment); this.guideTT.on = true;
    this.ui.renderGuide(this.save); this.ui.show('guide'); this.guidePick(this.guideId || 'doe');
  }
  guidePick(id) {
    this.guideId = id; this.ui.guideSelect(id, this.save);
    const tpl = this.animals.template(id), o = SkeletonUtils.clone(tpl.scene); o.scale.setScalar(tpl.scale); o.rotation.y = tpl.rotY;
    const g = new THREE.Group(); g.add(o); this.guideTT.setObject(g, 2, 0.3);
    this.guideTT.mixer = new THREE.AnimationMixer(o); const c = tpl.clips.idle || tpl.clips.walk; if (c) this.guideTT.mixer.clipAction(c).play();
  }
  toMap() { this.state = 'map'; this.turn.on = false; this.ui.renderMap(this.save); this.ui.show('map'); }
  openBrief(i) { this.briefIdx = i; this.ui.renderBrief(i, this.save); this.state = 'brief'; this.ui.show('brief'); }
  openShop() {
    this.state = 'shop'; this.ui.renderShop(this.save); this.ui.show('shop');
    this.turn.setEnv(this.engine.scene.environment); this.turn.on = true; this.setTurnRifle();
  }
  setTurnRifle() {
    // the view model (rifle and hands, one rig): the rifle alone, posed at rest, side on (it points +z in the rig)
    const gear = this.gear, r = RIFLES[gear.heavy ? 'heavy' : 'light'], src = this.models[r.model], o = SkeletonUtils.clone(src.scene);
    if (src.animations[0]) { const m = new THREE.AnimationMixer(o); m.clipAction(src.animations[0]).play(); m.setTime(2.0); }
    o.updateMatrixWorld(true); const base = o.getObjectByName('base_sniper_0'); // the equipped gear, fitted as in the hands
    if (base) fitGear({ base, baseInv: base.matrixWorld.clone().invert().multiply(o.matrixWorld) }, gear);
    const drop = []; o.traverse(m => { if (!m.isMesh) return; if (m.isSkinnedMesh || m.material.name === 'arms') { drop.push(m); return; }
      m.material = m.material.clone(); if (r.tint && m.material.name === 'sniper') m.material.color.multiply(new THREE.Color(r.tint)); });
    drop.forEach(m => m.removeFromParent()); o.rotation.y = Math.PI / 2;
    const g = new THREE.Group(); g.add(o); this.turn.setObject(g, 1.6, 0.25);
  }
  get gear() { return gearOf(this.save); }
  equip(id) { // put on or take off a piece the player owns; the scopes share one mount
    if (!this.save.owned[id]) return; const e = this.save.equipped ||= {}, on = this.gear[id];
    e[id] = !on; if (!on && id === 'scope8') e.scope12 = false; if (!on && id === 'scope12') e.scope8 = false;
    this.persist(); this.audio.ui('buy'); this.ui.renderShop(this.save); this.setTurnRifle();
  }
  bankRun() { // leaving a hunt from the pause menu keeps what was earned (no stars)
    const r = this.run; if (!r || r.banked || !['hunt', 'pause'].includes(this.state)) return; r.banked = true;
    const s = this.save; s.money = Math.max(0, s.money + (r.earned || 0)); s.stats.earned += Math.max(0, r.earned || 0); this.persist();
  }
  buy(id) {
    const it = SHOP.find(s => s.id === id); if (!it || this.save.owned[id] || this.save.money < it.price) return;
    this.save.money -= it.price; this.save.owned[id] = true; (this.save.equipped ||= {})[id] = true; if (id === 'scope12') this.save.equipped.scope8 = false;
    this.persist(); this.audio.ui('buy'); this.ui.renderShop(this.save); this.setTurnRifle();
  }
  async backdrop(preset) { // the living valley behind the menus
    if (this.engine.preset === PRESETS[preset]) return;
    await this.engine.applyPreset(preset); setAnimalLight(this.engine.sun.color, preset); this.world.setPreset(PRESETS[preset], { preset }); this.animals.spawnHunt(this.mapHunt()); this.animals.hurryRare(8);
  }
  mapHunt() { return HUNTS.find(h => h.map === this.world.mapIdx) || HUNTS[0]; } // the animals of whichever map is built
  // Each hunt has its own map: drop the built one and grow the next behind the veil.
  async loadMap(i) {
    if (this.world.mapIdx === i) return;
    this.ui.veil(true, `Travelling to ${MAPS[i].name}`); await wait(80);
    const t0 = performance.now();
    this.animals.clear(); this.world.dispose(); setMap(i);
    this.world = new World(this.engine, this.models, QUALITY[this.quality].density); this.player.world = this.world;
    this.world.setPreset(this.engine.preset || PRESETS.dawn, this.hunt || {});
    try { await Promise.race([this.engine.renderer.compileAsync(this.engine.scene, this.engine.camera), wait(5000)]); } catch (e) { /* older drivers */ }
    log('map built', MAPS[i].id, Math.round(performance.now() - t0), 'ms');
  }
  // ---------- hunts ----------
  async startHunt(i) {
    const hunt = this.hunt = HUNTS[i]; this.briefIdx = i;
    this.ui.veil(true, hunt.time); this.state = 'loadingHunt'; this.turn.on = false;
    await wait(700);
    if (this.world.mapIdx !== hunt.map) { await this.loadMap(hunt.map); this.ui.veil(true, hunt.time); }
    await this.engine.applyPreset(hunt.preset); setAnimalLight(this.engine.sun.color, hunt.preset);
    this.world.setPreset(PRESETS[hunt.preset], hunt);
    this.animals.spawnHunt(hunt); this.animals.setHeat(0);
    this.applySettings();
    this.player.startHunt(hunt, this.gear);
    { // start facing the nearest animals in view range, so the herd is on screen from the first second
      const vis = this.animals.list.filter(a => a.visible && a.state !== 'waiting' && !a.sp.protected).sort((x, y) => x.pos.length() - y.pos.length())[0];
      if (vis) { this.player.yaw = Math.max(-1.1, Math.min(1.1, Math.atan2(vis.pos.x, vis.pos.z) * 0.85)); this.player.pitch = Math.atan2(groundAt(vis.pos.x, vis.pos.z) - HIDE.y, Math.hypot(vis.pos.x, vis.pos.z)) + 0.03; }
    }
    this.run = { t: 0, timeLeft: hunt.duration, earned: 0, shots: 0, hits: 0, misses: 0, vitals: 0, kills: {}, longest: 0, best: null, oneShot: {}, elephantHit: false, ended: false, targetToasted: false, lastCam: false, lightT: rand(6, 14) };
    this.ui.setObjectives(hunt, this.objDone()); this.ui.hud(true); this.ui.scope(false); this.ui.binos(false); this.ui.show(null);
    $('keys').style.opacity = 1; $('huntName').textContent = hunt.name;
    this.audio.start(); this.audio.ambience(hunt.preset, hunt); this.audio.setDuck(1);
    await this.warmEffects();
    this.state = 'hunt'; this.timeScale = 1;
    if (!AUTOTEST) $('aimPrompt').classList.remove('hide');
    await wait(200); this.ui.veil(false);
    this.ui.toast(hunt.intro ? hunt.intro : i === 0 ? 'Spot the herd with the binoculars (B). Right-click or Space to raise the scope.' : hunt.time, i === 0 ? 7 : 4);
    log('hunt start', hunt.id);
  }
  // Every effect a shot can spawn (the bullet and its wake, blood, wounds, dust, splashes, brass, lightning) is made once while the hunt
  // loads and its shaders compiled, then cleared: compiled at the moment of the shot they froze the slow-motion camera for 0.3-0.7 s.
  async warmEffects() {
    const E = this.engine, cam = E.camera, dir = new THREE.Vector3(0, 0, 1), at = cam.position.clone().addScaledVector(dir, 40), up = new THREE.Vector3(0, 1, 0);
    this.bullet.visible = true; this.bullet.position.copy(at);
    const fx = this.fx; fx.impactBlood(at, dir, true, 0.5); fx.impactBlood(at, dir, false, 0.5); fx.impactAnimal(at, 'tan'); fx.impactGround(at, false); fx.impactWater(at); fx.impactWood(at);
    fx.trail([at, at.clone().add(dir)]); fx.ejectBrass(at, new THREE.Vector3(1, 0, 0), up); fx.muzzle(at, dir, new THREE.Vector3());
    const P = this.player, viewWas = P.view.visible; P.view.visible = true; if (P.arm) P.arm.visible = true; P.round.visible = true; // the reload arm and cartridge compile now, not on the first reload
    const blood = this.animals.warmBlood(at), bolt = makeBolt(at.clone().add(up.clone().multiplyScalar(50)), at, cam.position); E.scene.add(bolt);
    try { await Promise.race([E.renderer.compileAsync(E.scene, cam), wait(4000)]); } catch (e) { /* older drivers */ }
    // and one frame with nothing culled and the depth-of-field pass on: the slow-motion camera's focus blur redraws the scene with a depth
    // shader per kind of object, and compiled when the camera swung round onto the animal they froze the impact for 0.3-0.8 s (measured)
    const culled = []; E.scene.traverse(o => { if (o.frustumCulled) { culled.push(o); o.frustumCulled = false; } });
    const bk = E.bokeh.enabled; E.bokeh.enabled = true; E.render(0.016, this.time); E.bokeh.enabled = bk;
    for (const o of culled) o.frustumCulled = true;
    P.view.visible = viewWas; if (P.arm) P.arm.visible = false; P.round.visible = false;
    this.bullet.visible = false; fx.update(60); blood.parent.remove(blood); E.scene.remove(bolt); bolt.traverse(o => o.geometry?.dispose());
  }
  pause() { if (this.state !== 'hunt') return; this.state = 'pause'; $('pauseHunt').textContent = this.hunt.name; this.ui.renderPause(this); this.ui.show('pause'); $('aimPrompt').classList.add('hide'); }
  leaveHunt() { this.endStrike(); this.state = 'map'; this.ui.hud(false); this.ui.scope(false); this.ui.binos(false); $('aimPrompt').classList.add('hide'); this.audio.stopAmb(); this.player.scoped = false; this.player.binos = false; this.engine.finish.uniforms.uScope.value = 0; this.engine.setScopeView(false); this.engine.finish.uniforms.uBino.value = 0; this.engine.finish.uniforms.uThermal.value = 0; }
  objDone() {
    const r = this.run, h = this.hunt; if (!r) return [];
    return [r.earned >= h.target, ...h.objectives.map(o => this.evalObj(o))];
  }
  evalObj(o) {
    const r = this.run, [id, arg] = o.id.split(':');
    switch (id) {
      case 'vitals': return r.vitals >= o.n;
      case 'nomiss': return r.shots > 0 && r.misses === 0;
      case 'kill': return (r.kills[arg] || 0) > 0;
      case 'long': return r.longest >= o.d;
      case 'oneshot': return !!r.oneShot[arg];
      case 'noelephant': return !r.elephantHit;
      case 'ammoleft': return this.player.ammo > 0;
    }
    return false;
  }
  onFire() {
    const p = this.player;
    if (p.rl) { p.interruptReload(); return; }
    if (!p.canFire) { if (p.mag === 0 && !p.busy) { this.audio.gun('dry'); if (p.ammo > 0) p.reload(); else this.ui.toast('Out of ammunition.', 2); } return; }
    const b = p.fire(this.time); if (!b) return;
    const heavy = p.rifleKind === 'heavy', sup = !!this.gear.suppressor;
    this.audio.shot(heavy, sup); this.run.shots++; this.quietUntil = performance.now() + 9000;
    { const pr = this.hunt.preset, light = pr === 'night' ? 0.16 : pr === 'dusk' ? 0.5 : pr === 'monsoon' ? 0.6 : 1, th = p.thermalOn && p.ads > 0.5;
      this.fx.muzzle(p.muzzle(), p.aimDir(), p.windAt(this.time), th ? light * 0.6 : light, th ? 0.45 : 1, p.ads > 0.5); } // dim smoke in poor light; a brief, small warm puff in thermal
    const ahead = p.cam.position.clone().addScaledVector(p.aimDir(), rand(70, 140)); this.world.scareBirds(ahead, sup ? 10 : 30);
    if (this.wantCam(b)) this.startCam(b);
  }
  // The slow-motion bullet camera plays only sometimes: the finishing shot, rare animals, ~1 in 4 long vital shots.
  wantCam(b) {
    const pr = b.pred, r = this.run, mode = this.save.settings.bulletCam || 'sometimes'; if (mode === 'never' && !AUTOTEST) return false;
    if (!pr || pr.kind !== 'animal' || (r.lastCam && mode !== 'always')) { r.lastCam = false; return false; }
    const a = pr.animal, s = a.sp, heavyOk = this.player.rifleKind === 'heavy' || !s.heavy || pr.zone !== 'body';
    const kill = pr.zone !== 'limb' && !s.protected && heavyOk && a.alive; if (!kill || pr.dist < (mode === 'always' ? 40 : 90)) return false;
    if (mode === 'always') { r.lastCam = true; return true; }
    const vital = pr.zone === 'vital' || pr.zone === 'head', value = s.value * (vital ? 2 : 1);
    const yes = s.rare || (r.earned < this.hunt.target && r.earned + value >= this.hunt.target) || (vital && pr.dist > 200 && Math.random() < 0.25) || AUTOTEST;
    r.lastCam = yes; return yes;
  }
  onImpact(b, hit) {
    const r = this.run, p = this.player, sup = this.gear.suppressor, scareR = (sup ? 60 : 150) * (this.hunt.rain ? 0.6 : 1);
    if (this.cam?.animal && hit.animal !== this.cam.animal) this.cam.animal.camLock = false;
    const dist = hit.dist; if (AUTOTEST) log('impact', hit.kind, hit.zone || '', Math.round(dist), 'm', hit.animal?.id || '');
    if (b.path.length > 2 && !this.hunt.rain && this.save.settings.trail !== false && this.state !== 'bulletcam') this.fx.trail(b.path); // the scope's vapour trace; the bullet camera shows the real wake
    if (hit.kind === 'animal') {
      const a = hit.animal, s = a.sp; a.hits = (a.hits || 0) + 1; a.camLock = false; const close = this.state === 'bulletcam';
      const res = this.animals.hit(a, hit.zone, p.rifleKind === 'heavy', b.origin);
      const bdir = b.v.clone().normalize(); this.fx.impactAnimal(hit.point, s.coat); if (this.save.settings.blood !== false) { this.fx.impactBlood(hit.point, bdir, close, Math.max(0.25, a.tpl.halfWidth * 2.1)); if (res.kind !== 'dead') this.animals.wound(a, hit.point, bdir); } if (close) this.audio.impactClose(s.heavy); else this.audio.thwack(dist, s.heavy);
      if (res.kind === 'kill') {
        r.hits++; r.earned += res.value; r.kills[a.id] = (r.kills[a.id] || 0) + 1; if (res.vital) r.vitals++;
        if (a.hits === 1) r.oneShot[a.id] = true; if (dist > r.longest) r.longest = dist;
        if (!r.best || res.value > r.best.value) r.best = { name: s.name, zone: hit.zone, dist, value: res.value };
        const st = this.save.stats; st.taken[a.id] = (st.taken[a.id] || 0) + 1; st.longest = Math.max(st.longest, dist);
        st.streak = res.vital ? st.streak + 1 : 0; st.bestStreak = Math.max(st.bestStreak, st.streak);
        this.ui.shotCard(res.vital ? (hit.zone === 'head' ? 'HEAD SHOT' : 'VITAL SHOT') : 'BODY SHOT', s.name, `${Math.round(dist)} m${res.vital ? ' · clean kill' : ' · it ran a few steps'}`, '+' + money(res.value));
        this.audio.cash(); this.ui.feed(`${res.vital ? (hit.zone === 'head' ? 'Head shot' : 'Vital shot') : 'Body shot'} · ${s.name} · ${Math.round(dist)} m · +${money(res.value)}`, 'good');
        this.animals.scare(a.pos, 45); // its herd runs
      } else if (res.kind === 'protected') {
        r.earned += s.value; r.elephantHit = true; this.save.stats.streak = 0;
        this.ui.shotCard('PROTECTED ANIMAL', s.name.replace(' (protected)', ''), `${Math.round(dist)} m · fined`, money(s.value), 'bad'); this.ui.feed(`Protected animal hit · fined ${money(-s.value)}`, 'bad');
        this.animals.scare(a.pos, scareR);
      } else if (res.kind === 'wound') {
        r.misses++; this.save.stats.streak = 0; this.ui.shotCard('WOUNDED', s.name, `${Math.round(dist)} m · a body shot needs the heavy rifle`, '', 'meh'); this.animals.scare(a.pos, 60);
      } else if (res.kind === 'graze') {
        r.misses++; this.save.stats.streak = 0; this.ui.shotCard('GRAZED', s.name, `${Math.round(dist)} m · it got away`, '', 'meh'); this.animals.scare(a.pos, 60);
      }
    } else {
      r.misses++; this.save.stats.streak = 0;
      if (hit.kind === 'water') this.fx.impactWater(hit.point); else if (hit.kind === 'wood') this.fx.impactWood(hit.point); else if (hit.kind === 'ground') this.fx.impactGround(hit.point, PRESETS[this.hunt.preset].wet);
      if (hit.kind !== 'none') this.audio.impact(dist);
      this.animals.scare(hit.point, scareR);
      const miss = this.missNote(b, hit);
      this.ui.shotCard('MISS', miss, hit.kind === 'none' ? 'the bullet flew on' : `${Math.round(dist)} m`, '', 'meh'); this.ui.feed(`Miss · ${miss.toLowerCase()}`, 'bad');
    }
    this.ui.setObjectives(this.hunt, this.objDone());
    if (!r.targetToasted && r.earned >= this.hunt.target) { r.targetToasted = true; setTimeout(() => this.state === 'hunt' && this.ui.toast('Target reached. Keep hunting, or end the hunt from the pause menu (Esc).', 5), 2500); }
    this.checkEnd();
  }
  missNote(b, hit) { // tell the player how they missed the nearest animal
    let best = null, bd = 6;
    for (const a of this.animals.list) { if (!a.visible || a.state === 'dead') continue; const c = a.pos.clone(); c.y += a.sp.height * 0.55; const d = c.distanceTo(hit.point); if (d < bd) { bd = d; best = { a, c }; } }
    if (!best) return 'Nothing hit';
    const dy = hit.point.y - best.c.y, dir = this.player.aimDir(), right = new THREE.Vector3().crossVectors(dir, new THREE.Vector3(0, 1, 0)).normalize(), dx = hit.point.clone().sub(best.c).dot(right);
    return `${Math.abs(dy) > Math.abs(dx) ? (dy < 0 ? 'Low' : 'High') : (dx < 0 ? 'Left' : 'Right')} of the ${best.a.sp.name.toLowerCase().replace(' (protected)', '')}`;
  }
  checkEnd() {
    const p = this.player, r = this.run; if (r.ended) return;
    const out = p.ammo <= 0 && p.bullets.length === 0 && this.state !== 'bulletcam';
    if (out) { r.ended = true; setTimeout(() => (this.state === 'hunt') && this.endHunt(this.hunt.final ? 'final' : 'ammo'), this.hunt.final ? 3500 : 2600); }
  }
  endHunt(reason) {
    if (!['hunt', 'pause'].includes(this.state)) return;
    const h = this.hunt, r = this.run, stars = this.objDone(); const passed = stars[0];
    document.exitPointerLock?.(); this.leaveHunt(); this.state = 'results';
    r.banked = true; const s = this.save; s.money = Math.max(0, s.money + r.earned); s.stats.earned += Math.max(0, r.earned);
    s.stars[h.id] = (s.stars[h.id] || [false, false, false]).map((v, k) => v || stars[k]);
    const idx = HUNTS.indexOf(h); if (passed && s.unlocked <= idx) s.unlocked = Math.min(HUNTS.length - 1, idx + 1);
    if (h.final && passed) s.finished = true;
    this.persist();
    this.lastResult = { hunt: h, passed, stars, earned: r.earned, fired: this.player.fired, hits: r.hits, longest: r.longest, best: r.best };
    this.ui.renderResults(this.lastResult); this.ui.show('results');
    log('hunt end', h.id, reason, 'earned', r.earned, 'passed', passed, 'stars', stars.map(Number).join(''));
  }
  animalEvent(type, a) {
    if (this.state !== 'hunt' && this.state !== 'bulletcam') return;
    const p = this.player, d = a.pos.distanceTo(p.cam.position), rel = new THREE.Vector3().subVectors(a.pos, p.cam.position).normalize();
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(p.cam.quaternion), pan = rel.dot(right);
    const dw = this.ui.dirWord(this.ui.bearingOf(a.pos.x - p.cam.position.x, a.pos.z - p.cam.position.z));
    if (type === 'rare') { this.ui.hearSound('alarm', a.pos, p.cam.position); this.ui.feed(`Alarm calls to the ${dw}`, 'info'); }
    if (type === 'roar') { this.ui.hearSound('roar', a.pos, p.cam.position); this.ui.feed(`A roar to the ${dw}`, 'info'); }
    if (type === 'trumpet') { this.ui.hearSound('trumpet', a.pos, p.cam.position); this.ui.feed(`Elephants trumpet to the ${dw}`, 'info'); }
    if (type === 'rareflee' && !a.dying) this.ui.feed(`${a.sp.name} spooked · ${dw}`, 'bad');
    if (type === 'rare') { this.audio.alarm(pan); this.ui.toast(a.sp.legend ? 'The forest falls silent. Something pale moves by the old shrine.' : (a.id === 'tiger' ? `Langurs and peacocks call the alarm to the ${dw}. A tiger is on the move.` : 'Alarm calls from the forest edge. A predator is moving.'), 5); }
    if (type === 'roar') this.audio.roar(d, pan);
    if (type === 'pain') this.audio.pain(a.sp.model === 'tiger' ? 'tiger' : a.id, d, pan);
    if (type === 'trumpet') this.audio.trumpet(d, pan);
    if (type === 'rareflee' && !a.dying) this.ui.toast(`The ${a.sp.name.toLowerCase()} has been spooked.`, 3.5);
    if (type === 'gone' && a.sp.rare && a.wounded) this.ui.toast(`The ${a.sp.name.toLowerCase()} slipped away into the forest.`, 4);
    if (type === 'dead' && this.state === 'hunt' && a.id !== 'croc' && Math.random() < 0.5) this.audio.bark(d + 40, pan);
  }
  endStrike() { const L = this.lt, E = this.engine; if (!L) return; this.lt = null; E.flash.intensity = 0; E.finish.uniforms.uFlash.value = 0;
    E.scene.backgroundIntensity = L.bgI; if (L.fog && E.scene.fog) E.scene.fog.color.copy(L.fog);
    if (L.bolt) { E.scene.remove(L.bolt); L.bolt.traverse(o => o.geometry?.dispose()); L.bolt.userData.mats.forEach(m => m.dispose()); } }
  // A lightning strike somewhere over the hunt: near ones show the bolt and crack at once, far ones light the cloud and roll in late.
  strike() {
    const E = this.engine, cam = E.camera, near = Math.random() < 0.3, D = near ? rand(450, 1000) : rand(1100, 3200);
    const fwd = this.player ? this.player.aimDir().setY(0).normalize() : new THREE.Vector3(0, 0, 1), ang = Math.random() < 0.7 ? rand(-0.7, 0.7) : rand(-1.3, 1.3), dir = fwd.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), ang);
    const n = 2 + Math.floor(Math.random() * 3), pulses = [[0, 1]]; let t = 0; for (let i = 1; i < n; i++) { t += rand(0.05, 0.14); pulses.push([t, rand(0.45, 1)]); }
    const k = Math.max(0.3, Math.min(1, 1.35 - D / 2400));
    let bolt = null;
    if (D < 2300 && Math.abs(ang) < 1.2) { const g = cam.position.clone().addScaledVector(dir, D); g.y = groundAt(g.x, g.z); const top = g.clone().add(new THREE.Vector3(rand(-120, 120), Math.min(rand(260, 380), D * 0.36 + 40), rand(-120, 120))); top.y = Math.max(top.y, cam.position.y + 60); // under the cloud base, low enough to see
      bolt = makeBolt(top, g, cam.position.clone()); bolt.userData.mats.forEach(m => { m.opacity = 0; }); E.scene.add(bolt); }
    this.lt = { t: 0, pulses, dur: t + 0.35, k, bolt, bgI: this.lt?.bgI ?? E.scene.backgroundIntensity, fog: this.lt?.fog ?? E.scene.fog?.color.clone() };
    this.audio.thunder(D / 343, D < 1000);
  }
  // ---------- bullet camera ----------
  startCam(b) {
    const E = this.engine, cam = E.camera, a = b.pred.animal;
    this.cam = { b, predT: Math.max(0.12, b.pred.t), target: b.pred.point.clone(), animal: a, after: 0, skippable: false, ts: 0.02, dir: b.v.clone().normalize(), seed: Math.random() < 0.5 ? 1 : -1, wakeT: 0, orbit: 0, exp: E.renderer.toneMappingExposure };
    if (a) a.camLock = true; // the target keeps to its line while the bullet is in the air, so the shot plays out as it was called
    this.state = 'bulletcam'; this.player.view.visible = false; this.bullet.visible = true;
    this.ui.scope(false); this.ui.binos(false); E.finish.uniforms.uScope.value = 0; E.setScopeView(false); E.finish.uniforms.uBino.value = 0; E.finish.uniforms.uThermal.value = 0;
    $('letterbox').classList.remove('hide'); $('camSkip').classList.remove('hide'); $('hud').classList.add('hide');
    cam.near = 0.004; cam.fov = 34; cam.updateProjectionMatrix(); E.bokeh.enabled = true; E.shadowSize = 20;
    if (this.hunt.preset === 'night' || this.hunt.preset === 'monsoon') E.renderer.toneMappingExposure = this.cam.exp * 1.6; // the camera opens up in poor light
    this.audio.setDuck(0.12); this.audio.heartbeat(4, 0.2); this.audio.slowFlight(true);
    setTimeout(() => this.cam && (this.cam.skippable = true), 350);
  }
  updateCam(rdt) {
    const c = this.cam, b = c.b, E = this.engine, cam = E.camera, U = E.finish.uniforms, up = new THREE.Vector3(0, 1, 0);
    c.wakeT += rdt;
    if (!b.done) {
      const u = Math.min(1, b.t / c.predT);
      const f = u < 0.1 ? 0.5 : u > 0.8 ? 0.32 : 1.6;
      c.ts = damp(c.ts, (c.predT / 3.0) * f / 1.24, 6, rdt); this.timeScale = c.ts;
      const dir = b.v.clone().normalize(), side = new THREE.Vector3().crossVectors(dir, up).normalize();
      const orbit = side.clone().applyAxisAngle(dir, u * 1.6 * c.seed);
      const follow = b.p.clone().addScaledVector(dir, -0.13).addScaledVector(orbit, 0.02).addScaledVector(up, 0.007); // close on the bullet, just off its line: the rifling marks turn with the spin
      const sideView = c.target.clone().addScaledVector(side, 2.4 * c.seed).addScaledVector(up, 0.55).addScaledVector(dir, -1.4);
      const k = smooth(0.82, 0.97, u);
      cam.position.lerpVectors(follow, sideView, k);
      const look = b.p.clone().addScaledVector(dir, 0.22).lerp(c.target, k); // the bullet sits a little off centre, the way ahead open
      cam.lookAt(look); cam.updateMatrixWorld();
      this.bullet.position.copy(b.p); this.bullet.lookAt(b.p.clone().sub(dir)); this.bullet.rotateZ(this.time * 14);
      const W = this.bullet.userData.wake; W.uT.value = c.wakeT; W.uA.value = 1 - 0.6 * k;
      const s0 = b.p.clone().project(cam), s1 = b.p.clone().addScaledVector(dir, 0.6).project(cam); // the air ripple follows the bullet on screen
      U.uWake.value.set(s0.x * 0.5 + 0.5, s0.y * 0.5 + 0.5, s0.z < 1 ? 1 - 0.5 * k : 0, c.wakeT); U.uWakeDir.value.set(s1.x - s0.x, s1.y - s0.y);
      E.bokeh.uniforms.focus.value = k < 0.5 ? cam.position.distanceTo(b.p) : cam.position.distanceTo(c.target);
      E.bokeh.uniforms.aperture.value = 0.0006; E.bokeh.uniforms.maxblur.value = 0.012;
      E.focus.copy(c.target);
    } else {
      const a = c.animal, hit = b.hit?.kind === 'animal' && b.hit.animal === a;
      if (!c.impact) { c.impact = true; c.after = 0; c.off = cam.position.clone().sub(c.target); c.look = c.target.clone(); this.audio.slowFlight(false);
        c.swing = Math.sign(new THREE.Vector3().crossVectors(up, c.off).dot(c.dir)) || 1; } // circle towards the side the bullet came out
      c.after += rdt; this.bullet.visible = false; U.uWake.value.z = 0;
      // the strike in deep slow motion (blood, hair, the flinch), then time eases back and the camera circles as it goes down
      const want = hit ? (c.after < 0.7 ? 0.04 : c.after < 1.8 ? 0.04 + (c.after - 0.7) * 0.55 : 1) : (c.after < 0.35 ? 0.08 : 1);
      this.timeScale = damp(this.timeScale, want, c.after < 0.7 ? 12 : 3, rdt);
      const ctr = a && hit ? a.reactNode.localToWorld(new THREE.Vector3(0, a.sp.height * 0.45, 0)) : c.target;
      c.look.lerp(ctr, 1 - Math.exp(-rdt * 5));
      c.orbit += rdt * (hit ? (c.after < 2.2 ? 0.5 : 0.18) : 0.08) * c.swing;
      const reach = Math.max(c.off.length(), a ? a.sp.height * 3.2 : 3), d = c.off.length() + (reach - c.off.length()) * smooth(0.5, 3, c.after);
      const off = c.off.clone().applyAxisAngle(up, c.orbit).setLength(d); off.y = Math.max(off.y, 0.35 + d * 0.12);
      cam.position.copy(c.look).add(off); cam.position.y = Math.max(cam.position.y, groundAt(cam.position.x, cam.position.z) + 0.35);
      cam.lookAt(c.look);
      E.bokeh.uniforms.focus.value = cam.position.distanceTo(c.look); E.focus.copy(c.look);
      // ends soon after the strike (the hit, the blood, the flinch): the fall is watched back in the scope, from the hide, at full speed.
      // Followed close up to the ground, the code-built fall showed every flaw (owner, round 9).
      if ((hit ? c.after > 1.3 : c.after > 2.4) || c.after > 6) this.endCam();
    }
  }
  skipCam() {
    const c = this.cam; if (!c) return;
    if (!c.b.done) { this.player.updateBullets(3, (b, h) => this.onImpact(b, h)); }
    this.endCam();
  }
  endCam() {
    const E = this.engine, cam = E.camera, c = this.cam; this.cam = null; if (c?.animal) c.animal.camLock = false;
    this.state = 'hunt'; this.timeScale = 1; this.bullet.visible = false; E.finish.uniforms.uWake.value.z = 0; if (c) E.renderer.toneMappingExposure = c.exp; this.audio.slowFlight(false);
    cam.near = 0.03; cam.updateProjectionMatrix(); E.bokeh.enabled = false;
    $('letterbox').classList.add('hide'); $('camSkip').classList.add('hide'); $('hud').classList.remove('hide');
    this.audio.setDuck(1);
    if (this.player.scoped) this.ui.scope(true, this);
    this.checkEnd();
  }
  // ---------- ending ----------
  async startEnding() {
    this.state = 'endingLoad'; this.ui.show(null); this.ui.veil(true, '');
    await wait(800); await this.loadMap(0); this.animals.spawnHunt(HUNTS[0]); // back where it began: the waterhole at first light
    await this.engine.applyPreset('legend'); this.world.setPreset(PRESETS.legend, { preset: 'legend' });
    this.audio.ambience('legend', {}); this.audio.setDuck(1);
    this.endT = 0; this.state = 'ending'; $('letterbox').classList.remove('hide');
    if (!document.getElementById('endText')) { const d = document.createElement('div'); d.id = 'endText'; document.body.appendChild(d); }
    this.ui.veil(false);
    const lines = ['The valley goes quiet.', 'Mist lifts off the waterhole at Tiger Ridge.', this.save.stats.taken.white ? 'The ghost of Bamboo Hollow is a story now. Yours.' : 'Somewhere in the bamboo, the white tiger walks on.'];
    for (let i = 0; i < lines.length; i++) { await wait(i ? 4200 : 1500); if (this.state !== 'ending') return; $('endText').textContent = lines[i]; $('endText').style.opacity = 1; await wait(3200); $('endText').style.opacity = 0; }
    await wait(1200); this.showTrophy();
  }
  showTrophy(fromTitle = false) {
    this.trophyFromTitle = fromTitle; $('letterbox').classList.add('hide'); if ($('endText')) $('endText').style.opacity = 0;
    const st = this.save.stats, stars = this.ui.starCount(this.save);
    const rank = (RANKS.filter(([n]) => stars >= n).pop() || RANKS[0])[1];
    this.ui.renderTrophy(this.save, rank); this.state = 'trophy'; this.ui.show('trophy');
    const order = ['white', 'tiger', 'panther', 'buffalo', 'croc', 'stag', 'boar', 'doe'], best = order.find(id => st.taken[id]) || 'white';
    const tpl = this.animals.template(best), o = SkeletonUtils.clone(tpl.scene); o.scale.setScalar(tpl.scale); o.rotation.y = tpl.rotY;
    const g = new THREE.Group(); g.add(o); this.trophyTT.setEnv(this.engine.scene.environment); this.trophyTT.setObject(g, 2, 0.3);
    this.trophyTT.mixer = new THREE.AnimationMixer(o); if (tpl.clips.idle) this.trophyTT.mixer.clipAction(tpl.clips.idle).play();
    $('trophyName').textContent = SPECIES[best].name + (st.taken[best] ? '' : ' · not taken'); this.trophyTT.on = true;
    if (!fromTitle) log('ENDING REACHED rank', rank, 'stars', stars, 'money', this.save.money);
  }
  // ---------- cameras outside the hunt ----------
  titleCam(t) {
    const cam = this.engine.camera; cam.near = 0.03;
    cam.position.set(HIDE.x + Math.sin(t * 0.03) * 22, HIDE.y + 7 + Math.sin(t * 0.05) * 1.5, HIDE.z - 8);
    // when the tiger walks out, the camera eases round and closes in on it, framed to the right of the menu
    const dt = Math.min(0.1, Math.max(0, t - (this._tct ?? t))); this._tct = t;
    const tg = this.animals?.list.find(a => a.id === 'tiger' && a.root.visible && (a.state === 'trail' || a.state === 'pause') && a.pos.z - cam.position.z > 15);
    this._tk = THREE.MathUtils.damp(this._tk || 0, tg ? 1 : 0, 0.5, dt); const k = this._tk * this._tk * (3 - 2 * this._tk);
    const look = new THREE.Vector3(Math.sin(t * 0.045) * 90, 2, 170).sub(cam.position).normalize();
    if (tg) this._tgDir = new THREE.Vector3(tg.pos.x, tg.pos.y + 0.7, tg.pos.z).sub(cam.position).normalize().applyAxisAngle(new THREE.Vector3(0, 1, 0), 0.2);
    if (k > 0.001 && this._tgDir) look.lerp(this._tgDir, k).normalize();
    cam.lookAt(cam.position.clone().addScaledVector(look, 100)); const fov = 50 - 32 * k; if (Math.abs(cam.fov - fov) > 0.01) { cam.fov = fov; cam.updateProjectionMatrix(); }
    this.engine.focus.set(cam.position.x, 0, 60); this.engine.shadowSize = 80;
  }
  endingCam(t) {
    const cam = this.engine.camera, k = Math.min(1, t / 22), e = k * k * (3 - 2 * k);
    cam.position.set(-30 + e * 60, 30 + Math.sin(e * 3) * 6, -10 + e * 300); cam.lookAt(10 + e * 20, 6, 120 + e * 260);
    if (cam.fov !== 45) { cam.fov = 45; cam.updateProjectionMatrix(); }
    this.engine.focus.copy(cam.position).setY(0).add(new THREE.Vector3(0, 0, 60)); this.engine.shadowSize = 90;
  }
  // Where the view lands on the terrain, for the shadow focus.
  viewGround(maxD = 600) {
    const cam = this.engine.camera, d = this.player.aimDir(), p = cam.position.clone();
    for (let s = 4; s < maxD; s += 3) { p.copy(cam.position).addScaledVector(d, s); if (p.y < heightAt(p.x, p.z)) return { p, s }; }
    return { p, s: maxD };
  }
  // ---------- frame ----------
  frame() {
    const now = performance.now(), rdt = Math.min(0.05, (now - this.last) / 1000); this.last = now; this.time += rdt;
    const E = this.engine, U = E.finish.uniforms, st = this.state;
    const dt = rdt * this.timeScale;
    if (st === 'hunt' || st === 'bulletcam' || st === 'pause') {
      const run = this.run, p = this.player, live = st !== 'pause';
      if (live) {
        if (st === 'hunt') { run.t += dt; run.timeLeft -= dt; p.update(dt, this.time, rdt); }
        p.updateBullets(dt, (b, h) => this.onImpact(b, h));
        if (st === 'bulletcam') this.updateCam(rdt);
        this.animals.update(dt, this.time); this.fx.update(dt);
        { const wv = p.windAt(this.time); this.world.pxH = E.renderer.domElement.height / 2; this.world.setPush(this.animals.list, this.time, E.camera); this.world.update(dt, this.time, wv.length(), E.camera, wv); }
        this.audio.tick(rdt, this.quietUntil); this.audio.setWind(p.windAt(this.time).length());
        if (run.timeLeft <= 0 && st === 'hunt' && !run.ended) { run.ended = true; this.ui.toast('Time is up. The light is changing.', 3); setTimeout(() => this.state === 'hunt' && this.endHunt('time'), 1800); }
        // lightning in the monsoon
        if (this.hunt.rain) { run.lightT -= dt; if (run.lightT <= 0) { run.lightT = rand(10, 24); this.strike(); } }
      }
      if (st !== 'hunt') E.setScopeView(false);
      if (st === 'hunt') {
        const scoped = p.ads > 0.9, thermal = scoped && p.thermalOn;
        U.uScope.value = smooth(0.5, 1, p.ads); E.setScopeView(U.uScope.value > 0.3 && !p.binos); LEAF_BIAS.value = this.leafBiasOverride ?? (U.uScope.value > 0.3 ? -0.7 : -0.25); this.world.scopeDim = U.uScope.value; U.uBino.value = p.bino > 0.9 ? 1 : 0; U.uThermal.value = thermal ? 1 : 0; this.animals.setHeat(thermal ? 1 : 0);
        U.uShimmer.value = 0; // the noon heat haze rippled the whole scope view in bands: the owner read it as the grass swinging like a wave (R1 follow-up), so it is off
        U.uPar.value.set(Math.sin(this.time * 0.83) * 0.012 * p.holdF + p.kick * 0.03 + p.dip * 0.05, Math.sin(this.time * 1.3) * 0.01 * p.holdF - p.kick * 0.05 - p.dip * 0.07);
        U.uSharp.value = scoped ? 0.25 : 0.2; // sharpening after TAA also sharpens its left-over shimmer: measured, 0.45 added half again to the leaf flicker
        if (scoped !== this._wasScoped) { this.ui.scope(scoped, this); this._wasScoped = scoped; }
        if (scoped) this.ui.updateScope(this);
        if (p.bino > 0.9 || p.ads > 0.9) this.updateTagging(rdt); // spot with the binoculars, or by holding the scope on an animal
        const vg = this.viewGround(); E.focus.copy(vg.p); { const want = scoped ? Math.max(18, Math.min(60, vg.s * 0.12)) : 55, q = 18 * Math.pow(1.3, Math.round(Math.log(want / 18) / Math.log(1.3))); if (!scoped || Math.abs(Math.log(q / E.shadowSize)) > 0.2) E.shadowSize = scoped ? q : 55; } /* in steps, not every frame: a shadow map that resizes as the view sways makes every shadow edge crawl */
        if (!scoped && !p.binos) E.focus.copy(p.cam.position).addScaledVector(p.aimDir().setY(0).normalize(), 45);
        this.ui.updateHud(this, rdt);
        $('aimPrompt').classList.toggle('hide', this.locked || AUTOTEST);
      }
    } else if (st === 'ending') {
      this.player.view.visible = false;
      this.endT += rdt; this.endingCam(this.endT); this.animals.update(rdt, this.time); this.world.update(rdt, this.time, 1, E.camera);
    } else if (st !== 'loading') {
      this.player && (this.player.view.visible = false); this.titleCam(this.time); this.animals.update(rdt, this.time); this.world.update(rdt, this.time, 1.5, E.camera); this.fx.update(rdt);
      U.uScope.value = 0; E.setScopeView(false); U.uBino.value = 0; U.uThermal.value = 0; U.uShimmer.value = 0;
    }
    // lightning flash
    if (this.lt) { // lightning: a few return strokes, each a hard flash that dies away; the bolt shows only while it is lit
      const L = this.lt; L.t += rdt; let f = 0; for (const [t0, k] of L.pulses) { const x = L.t - t0; if (x >= 0) f = Math.max(f, k * Math.exp(-x * 26)); } f *= L.k;
      E.flash.intensity = f * 14; U.uFlash.value = f * 0.2; if (L.bolt) L.bolt.userData.mats.forEach((m, i) => { m.opacity = Math.min(1, f * (i ? 0.4 : 1.8)); });
      E.scene.backgroundIntensity = L.bgI * (1 + (L.bolt ? 1.4 : 2.6) * f); if (L.fog) E.scene.fog.color.copy(L.fog).lerp(FLASH_FOG, Math.min(0.7, f * 0.7)); // the sky and the rain haze light up
      if (L.t > L.dur) this.endStrike();
    } else { E.flash.intensity = 0; U.uFlash.value = 0; }
    U.uFade.value = 0;
    E.adapt(rdt); E.render(rdt, this.time);
    this.turn?.render(rdt); this.trophyTT?.render(rdt); this.guideTT?.render(rdt); this.tickStats(rdt);
  }
  updateTagging(dt) {
    const p = this.player, n = this.animals.nearestTo(p.cam.position, p.aimDir(), 0.022);
    if (n && !n.a.tagged) { if (this.tagging?.a !== n.a) this.tagging = { a: n.a, t: 0 }; this.tagging.t += dt; if (this.tagging.t > 0.6) { n.a.tagged = true; this.audio.ui(); this.ui.feed(`Marked · ${n.a.sp.name.replace(' (protected)', '')} · ${Math.round(n.a.pos.distanceTo(this.player.cam.position))} m · ${n.a.sp.protected ? 'protected' : money(n.a.sp.value)}`, n.a.sp.protected ? 'bad' : 'info'); this.tagging = null; } }
    else this.tagging = null;
    this.ui.updateTags(this, this.tagging);
  }
  // ---------- autotest: plays every hunt to the trophy screen ----------
  async autotest() {
    log('AUTOTEST start'); await wait(1500);
    { const b = $('btnBegin').getBoundingClientRect(), top = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
      log($('btnBegin').contains(top) ? 'UI check: Begin button is clickable' : 'UI ERROR: Begin is covered by ' + (top?.id || top?.className || top?.tagName), '· loading screen opacity', getComputedStyle($('loading')).opacity); }
    { const tally = {}; this.engine.scene.traverse(o => { if (!o.isMesh || !o.visible) return; const g = o.geometry, t = (g.index ? g.index.count : g.attributes.position.count) / 3 * (o.isInstancedMesh ? o.count : 1);
        const k = (o.userData.kind || (Array.isArray(o.material) ? o.material[0] : o.material).name || o.type) + (o.isSkinnedMesh ? ' (skinned)' : ''); const e = tally[k] ||= { t: 0, n: 0 }; e.t += t; e.n++; });
      Object.entries(tally).sort((a, b) => b[1].t - a[1].t).slice(0, 14).forEach(([k, e]) => log('scene', k, (e.t / 1e6).toFixed(2), 'M tris', e.n, 'meshes')); } { const i = this.engine.renderer.info.render; log('title frame', (i.triangles / 1e6).toFixed(2), 'M tris', i.calls, 'draws, quality', this.quality); this.engine.renderer.shadowMap.enabled = false; await wait(400); log('  without shadow pass', (this.engine.renderer.info.render.triangles / 1e6).toFixed(2), 'M tris', this.engine.renderer.info.render.calls, 'draws'); this.engine.renderer.shadowMap.enabled = true; }
    const errors = []; addEventListener('error', e => errors.push(e.message));
    for (let i = 0; i < HUNTS.length; i++) {
      this.openBrief(i); await wait(200); await this.startHunt(i);
      const p = this.player; await wait(800); { const inf = this.engine.renderer.info.render; log('hunt frame', (inf.triangles / 1e6).toFixed(2), 'M tris', inf.calls, 'draws'); }
      for (const a of this.animals.list) if (a.state === 'waiting') { a.timer = 0; this.animals.think(a, 0.01, 0); a.pos.copy(this.animals.zonePoint(a.opt.trail[0])); } // rare animals: out in the open now
      for (let shot = 0; shot < Math.min(3, this.hunt.ammo); shot++) {
        await wait(900);
        const cands = this.animals.list.filter(a => a.visible && a.alive && !a.sp.protected && a.state !== 'dead' && Math.abs(Math.atan2(-a.pos.x, a.pos.z)) < 1.2);
        cands.sort((x, y) => (y.sp.rare - x.sp.rare) || (x.pos.length() - y.pos.length()));
        const a = cands[0]; if (!a) { log('AUTOTEST no target in', this.hunt.id); break; }
        this.animals.snapshot(); const v0 = a._vols[1].a, dist0 = v0.distanceTo(p.cam.position), v = v0.clone().addScaledVector(a.vel, dist0 / 780), d = v.clone().sub(p.cam.position), dist = d.length();
        p.yaw = Math.atan2(d.x, d.z); p.pitch = Math.atan2(d.y, Math.hypot(d.x, d.z)) + (p.dropAssist !== false ? 0 : dropAt(p.rifle, dist, p.zero)); // with drop correction on, aim straight at it like a player
        p.scoped = true; p.ads = 1; p.update(0, this.time, 0.016); p.holdF = 0; p.update(0, 0, 0.016);
        this.onFire();
        for (let k = 0; k < 40 && (p.bullets.length || this.state === 'bulletcam'); k++) { await wait(100); if (this.state === 'bulletcam' && k > 8) this.skipCam(); }
        log('AUTOTEST shot at', a.id, Math.round(dist), 'm', '→ earned', this.run.earned);
        for (let k = 0; k < 80 && p.busy; k++) await wait(100);
        if (this.state !== 'hunt') break;
      }
      await wait(500);
      if (this.state === 'hunt') this.endHunt('autotest');
      else for (let k = 0; k < 60 && this.state !== 'results'; k++) await wait(100);
      if (this.save.unlocked <= i && i < HUNTS.length - 1) { this.save.unlocked = i + 1; log('AUTOTEST unlock forced for', HUNTS[i + 1].id); }
      if (i < HUNTS.length - 1) { this.act('toShop'); await wait(300); const it = SHOP.find(s => !this.save.owned[s.id] && this.save.money >= s.price && (!s.needs || this.save.owned[s.needs])); if (it) this.buy(it.id); await wait(300); }
    }
    this.act('toShop'); // final → ending
    for (let k = 0; k < 400 && this.state !== 'trophy'; k++) await wait(100);
    log(this.state === 'trophy' ? 'AUTOTEST ENDING REACHED' : 'AUTOTEST ending NOT reached (state ' + this.state + ')', 'errors', errors.length);
    document.title = 'AUTOTEST DONE';
  }
}

window.game = new Game();
// VibeDock: only time in control of the game counts as play. The owner is the address that lists the game.
window.VibeDock?.init({ owner: 'GAD5IUU4QR2JX5CIK7GUEQEPIXTQ43PS3RMPD5NSCVICUQ2ZCE6UUV32', isPlaying: () => (window.game.state === 'hunt' && !!document.pointerLockElement) || window.game.state === 'bulletcam' });
