// Sound: recorded CC0 field recordings for the beds (jungle by day and night, rain, wind in the trees), thunder, the rifle,
// impacts and peacocks (see docs/ASSETS.md), layered and slowly drifting so the mix never sits still; WebAudio synthesis for the
// rest (bolt, handling, small birds, pain calls, the valley echo). Each recording loads once and is reused.
import { rand } from './engine.js';

const ONESHOTS = ['shot_405', 'shot_sniper', 'shot_sniper2', 'shot_far', 'impact_flesh', 'thunder_1', 'thunder_2', 'thunder_3', 'thunder_4', 'thunder_5', 'peacock_1', 'peacock_2'];

export class Audio {
  constructor() { this.ok = false; this.vol = 0.8; this.busV = { amb: 1, sfx: 1, ui: 1 }; this.bufs = {}; this.dec = {}; }
  start() {
    if (this.ok) { this.ctx.resume(); return; }
    const C = this.ctx = new (window.AudioContext || window.webkitAudioContext)(); this.ok = true;
    this.master = C.createGain(); this.master.gain.value = this.vol;
    const comp = C.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 3;
    this.master.connect(comp).connect(C.destination);
    this.amb = C.createGain(); this.amb.connect(this.master); this.sfx = C.createGain(); this.sfx.connect(this.master); this.uiBus = C.createGain(); this.uiBus.connect(this.master);
    this.amb.gain.value = this.busV.amb; this.sfx.gain.value = this.busV.sfx; this.uiBus.gain.value = this.busV.ui;
    this.duck = C.createGain(); this.duck.connect(this.amb);
    // the valley: discrete echoes off the far walls plus a long diffuse tail
    const len = C.sampleRate * 5, ir = C.createBuffer(2, len, C.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch);
      for (let i = 0; i < len; i++) { const tt = i / C.sampleRate; d[i] = (Math.random() * 2 - 1) * Math.pow(1 - tt / 5, 3.2) * 0.32; }
      for (const [tt, g] of [[0.32, 0.55], [0.71, 0.42], [1.18, 0.33], [1.9, 0.26], [2.6, 0.17], [3.4, 0.1]]) { const at = Math.floor((tt + ch * 0.037 + rand(-0.02, 0.02)) * C.sampleRate); for (let k = 0; k < 2400; k++) d[at + k] += (Math.random() * 2 - 1) * g * Math.exp(-k / 500); }
    }
    this.verb = C.createConvolver(); this.verb.buffer = ir; const vlp = C.createBiquadFilter(); vlp.type = 'lowpass'; vlp.frequency.value = 2600;
    this.verbIn = C.createGain(); this.verbIn.connect(this.verb); this.verb.connect(vlp).connect(this.master);
    const nb = C.createBuffer(1, C.sampleRate * 4, C.sampleRate), nd = nb.getChannelData(0); for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1; this.noise = nb;
    const bb = C.createBuffer(1, C.sampleRate * 6, C.sampleRate), bd = bb.getChannelData(0); let last = 0; for (let i = 0; i < bd.length; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; bd[i] = last * 3.5; } this.brown = bb;
    this.loops = {};
    for (const n of ONESHOTS) this.load(n); // shots, impacts, thunder: ready before the first trigger
  }
  load(name) { // fetch and decode a recording once
    if (!this.ok) return Promise.resolve(null);
    return this.bufs[name] ||= fetch(`audio/${name}.mp3`).then(r => r.ok ? r.arrayBuffer() : Promise.reject(r.status)).then(b => this.ctx.decodeAudioData(b)).then(d => (this.dec[name] = d)).catch(() => null);
  }
  // Play a decoded recording: gain, pitch (rate), filters, pan and a send to the valley echo. Returns false if it is not loaded yet.
  play(name, { at = 0, gain = 1, rate = 1, lp, hp, verb = 0, panX = 0, out = this.sfx, offset = 0 } = {}) {
    const buf = this.dec[name]; if (!this.ok || !buf) return false; const C = this.ctx, t = C.currentTime + at, s = C.createBufferSource(), g = C.createGain(), p = this.pan(panX);
    s.buffer = buf; s.playbackRate.value = rate; g.gain.value = gain; let n = s;
    if (hp) { const f = this.filt('highpass', hp, 0.7); n.connect(f); n = f; } if (lp) { const f = this.filt('lowpass', lp, 0.7); n.connect(f); n = f; }
    n.connect(g).connect(p).connect(out); if (verb) { const vg = C.createGain(); vg.gain.value = verb; p.connect(vg).connect(this.verbIn); }
    s.start(t, offset); return true;
  }
  setVolume(v) { this.vol = v; if (this.ok) this.master.gain.value = v; }
  setBus(k, v) { this.busV[k] = v; if (this.ok) ({ amb: this.amb, sfx: this.sfx, ui: this.uiBus })[k].gain.value = v; } // ambience, effects, menu sounds
  src(buf, loop = false) { const s = this.ctx.createBufferSource(); s.buffer = buf; s.loop = loop; if (loop) s.loopStart = rand(0, 1); return s; }
  filt(type, f, q = 1) { const b = this.ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; }
  env(g, t, a, peak, d) { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + d); }
  pan(x) { const p = this.ctx.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, x)); return p; }
  noiseHit({ type = 'bandpass', f = 1000, q = 1, a = 0.002, peak = 0.5, d = 0.1, at = 0, out = this.sfx, verb = 0, panX = 0, buf }) {
    if (!this.ok) return; const C = this.ctx, t = C.currentTime + at, s = this.src(buf || this.noise), fl = this.filt(type, f, q), g = C.createGain(), p = this.pan(panX);
    this.env(g, t, a, peak, d); s.connect(fl).connect(g).connect(p).connect(out); if (verb) { const vg = C.createGain(); vg.gain.value = verb; p.connect(vg).connect(this.verbIn); }
    s.start(t, rand(0, 2)); s.stop(t + a + d + 0.05);
  }
  tone({ type = 'sine', f = 440, f2, a = 0.005, peak = 0.3, d = 0.2, at = 0, out = this.sfx, verb = 0, panX = 0, filter }) {
    if (!this.ok) return; const C = this.ctx, t = C.currentTime + at, o = C.createOscillator(), g = C.createGain(), p = this.pan(panX);
    o.type = type; o.frequency.setValueAtTime(f, t); if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + a + d);
    this.env(g, t, a, peak, d); let n = o; if (filter) { const fl = this.filt(...filter); o.connect(fl); n = fl; } n.connect(g).connect(p).connect(out);
    if (verb) { const vg = C.createGain(); vg.gain.value = verb; p.connect(vg).connect(this.verbIn); }
    o.start(t); o.stop(t + a + d + 0.05);
  }
  // ----- ambience -----
  ambience(preset, hunt) {
    if (!this.ok) return; this.stopAmb(); const C = this.ctx, L = this.loops = {}, token = this.ambToken = {};
    const synth = (buf, chain, gain) => { const s = this.src(buf, true), g = C.createGain(); g.gain.value = 0; g.gain.linearRampToValueAtTime(gain, C.currentTime + 3); let n = s; for (const f of chain) { n.connect(f); n = f; } n.connect(g).connect(this.duck); s.start(); return { s, g, base: gain }; };
    const bed = (name, gain, key = name) => this.load(name).then(buf => { if (!buf || this.ambToken !== token) return;
      const s = C.createBufferSource(), g = C.createGain(); s.buffer = buf; s.loop = true; g.gain.value = 0; g.gain.linearRampToValueAtTime(gain, C.currentTime + 4);
      s.connect(g).connect(this.duck); s.start(0, Math.random() * buf.duration); L[key] = { s, g, base: gain, drift: key !== 'wind' }; });
    L.rumble = synth(this.brown, [this.filt('lowpass', 260, 0.6)], 0.05); // the low air under everything
    bed('wind_trees', 0.3, 'wind'); // real leaves in the wind; its level follows the wind
    const beds = { dawn: [['amb_dawn', 0.95], ['amb_day', 0.3]], noon: [['amb_day', 0.95], ['amb_dawn', 0.22]], dusk: [['amb_dusk', 0.8], ['amb_day', 0.28]],
      monsoon: [['amb_dusk', 0.32]], night: [['amb_night', 1.0], ['amb_night2', 0.55]], legend: [['amb_night2', 0.7]] }[preset] || [['amb_dawn', 0.7]];
    for (const [n, g] of beds) bed(n, g);
    if (hunt?.rain) { bed('rain_soft', 0.95); bed('rain_heavy', 0.6); }
    this.ambPreset = preset; this.birdT = 3; this.nightT = 2; this.driftT = 2; this.peaT = rand(12, 30);
  }
  stopAmb() { if (!this.ok) return; this.ambToken = null; for (const l of Object.values(this.loops || {})) { try { l.g.gain.cancelScheduledValues(this.ctx.currentTime); l.g.gain.setValueAtTime(l.g.gain.value, this.ctx.currentTime); l.g.gain.linearRampToValueAtTime(0, this.ctx.currentTime + 0.8); l.s.stop(this.ctx.currentTime + 1); l.lfo?.stop(this.ctx.currentTime + 1); } catch (e) { } } this.loops = {}; }
  setWind(s) { if (!this.ok) return; const t = this.ctx.currentTime, L = this.loops;
    if (L.wind) L.wind.g.gain.setTargetAtTime(Math.min(0.75, 0.12 + s * 0.09), t, 0.8); if (L.rumble) L.rumble.g.gain.setTargetAtTime(0.03 + s * 0.012, t, 0.8); }
  setDuck(v) { if (this.ok) this.duck.gain.setTargetAtTime(v, this.ctx.currentTime, 0.15); }
  tick(dt, quietUntil) { // scheduled wildlife calls on top of the recorded beds, and the beds drifting in level so the mix breathes
    if (!this.ok || !this.ambPreset) return; const p = this.ambPreset; const quiet = performance.now() < quietUntil;
    this.birdT -= dt; if (this.birdT <= 0 && !quiet) { this.birdT = rand(3, 9) * (p === 'night' ? 2 : p === 'monsoon' ? 2.5 : 1); p === 'night' ? this.nightCall() : this.bird(); }
    this.driftT -= dt; if (this.driftT <= 0) { this.driftT = rand(3, 7); for (const l of Object.values(this.loops)) if (l.drift) l.g.gain.setTargetAtTime(l.base * rand(0.55, 1.15), this.ctx.currentTime, rand(2, 4)); }
    this.peaT -= dt; if (this.peaT <= 0 && !quiet) { this.peaT = rand(35, 80); if (p !== 'night' && p !== 'legend') { const d = rand(0, 1); this.play(Math.random() < 0.5 ? 'peacock_1' : 'peacock_2', { out: this.duck, gain: 0.32 - d * 0.2, lp: 6500 - d * 3500, verb: 0.35 + d * 0.3, panX: rand(-0.9, 0.9), rate: rand(0.96, 1.04) }); } }
  }
  bird() {
    const r = Math.random(), x = rand(-0.9, 0.9), o = { out: this.duck, verb: 0.25, panX: x };
    if (r < 0.35) { const n = 3 + Math.floor(rand(0, 4)), f = rand(2600, 4200); for (let i = 0; i < n; i++) this.tone({ ...o, f: f * rand(0.95, 1.1), f2: f * rand(1.2, 1.5), a: 0.01, d: 0.07, peak: 0.035, at: i * rand(0.09, 0.14) }); }
    else if (r < 0.55) { for (let i = 0; i < 2; i++) this.tone({ ...o, f: i ? 880 : 660, f2: i ? 990 : 720, a: 0.03, d: 0.32, peak: 0.03, at: i * 0.42 }); } // two-note cuckoo-like call
    else if (r < 0.72) { this.tone({ ...o, f: 420, f2: 380, a: 0.06, d: 0.35, peak: 0.03, filter: ['lowpass', 900] }); this.tone({ ...o, f: 400, f2: 360, a: 0.06, d: 0.5, peak: 0.025, at: 0.45, filter: ['lowpass', 900] }); } // dove
    else { const f = rand(5000, 7000); for (let i = 0; i < 6; i++) this.tone({ ...o, f, f2: f * 0.8, a: 0.004, d: 0.03, peak: 0.02, at: i * 0.05 }); }
  }
  nightCall() { const x = rand(-1, 1); if (Math.random() < 0.5) { for (let i = 0; i < 2; i++) this.tone({ f: 520, f2: 470, a: 0.05, d: 0.25, peak: 0.03, at: i * 0.6, out: this.duck, verb: 0.5, panX: x, filter: ['lowpass', 1200] }); } else for (let i = 0; i < 8; i++) this.tone({ f: 4700, a: 0.003, d: 0.025, peak: 0.012, at: i * 0.06, out: this.duck, panX: x }); }
  // Thunder from a recording matched to the strike: a close one cracks and booms, a far one only rolls, duller and later.
  thunder(delay, close = false) {
    if (!this.ok) return; const set = close ? ['thunder_1', 'thunder_2', 'thunder_3'] : ['thunder_4', 'thunder_5', 'thunder_3'], name = set[Math.floor(Math.random() * set.length)];
    const ok = this.play(name, { at: delay, gain: close ? 1.0 : 0.62, rate: rand(0.86, 1.04), lp: close ? 12000 : 1500, verb: close ? 0.25 : 0.5, panX: rand(-0.6, 0.6) });
    if (close) this.noiseHit({ buf: this.brown, type: 'lowpass', f: 140, a: 0.03, peak: 0.6, d: 2.2, at: delay }); // the boom you feel
    if (!ok) { this.noiseHit({ buf: this.brown, type: 'lowpass', f: 220, a: 0.15, peak: 0.9, d: 3.5, at: delay, verb: 0.6 }); this.noiseHit({ type: 'lowpass', f: 900, a: 0.02, peak: 0.25, d: 0.8, at: delay }); }
  }
  // ----- rifle -----
  shot(heavy, suppressed) {
    if (!this.ok) return; const k = suppressed ? 0.3 : 1;
    const name = heavy ? 'shot_405' : (Math.random() < 0.55 ? 'shot_sniper' : 'shot_sniper2'); // a real rifle report, never quite the same twice
    if (this.play(name, { gain: 0.95 * k, rate: (heavy ? 0.94 : 1) * rand(0.96, 1.04), lp: suppressed ? 2600 : undefined, verb: 0.9 * k })) {
      this.play('shot_far', { at: rand(0.5, 0.8), gain: 0.2 * k, rate: rand(0.88, 1), lp: 1700, panX: rand(-0.7, 0.7) }); // the far side of the valley answers
      this.tone({ f: heavy ? 58 : 68, f2: 30, a: 0.002, peak: 0.55 * k, d: heavy ? 0.45 : 0.32 }); // the punch in the chest
      return;
    }
    this.noiseHit({ type: 'highpass', f: suppressed ? 1800 : 900, a: 0.0008, peak: 0.9 * k, d: suppressed ? 0.05 : 0.09, verb: 0.9 * k });
    this.noiseHit({ type: 'lowpass', f: 700, a: 0.002, peak: 0.85 * k, d: heavy ? 0.6 : 0.42, verb: 1.2 * k });
    this.tone({ f: heavy ? 72 : 85, f2: 32, a: 0.002, peak: 0.9 * k, d: heavy ? 0.5 : 0.35 });
  }
  bolt(at = 0) { this.noiseHit({ f: 3200, q: 4, peak: 0.18, d: 0.02, at }); this.noiseHit({ f: 2200, q: 2, a: 0.01, peak: 0.07, d: 0.09, at: at + 0.06 }); this.noiseHit({ f: 2600, q: 3, peak: 0.12, d: 0.02, at: at + 0.24 }); this.noiseHit({ f: 1800, q: 5, peak: 0.16, d: 0.025, at: at + 0.33 }); this.tone({ f: 2900, a: 0.001, peak: 0.04, d: 0.12, at: at + 0.33 }); }
  reload() { for (const [i, f] of [[0, 2000], [0.4, 2600], [0.75, 2400], [1.1, 2600], [1.5, 2300], [2.0, 1800]]) this.noiseHit({ f, q: 3, peak: 0.12, d: 0.025, at: i }); }
  // Rifle handling: metal-on-metal clicks and slides, each a short filtered noise burst with a ringing tick.
  gun(n) {
    if (!this.ok) return; const N = (f, q, peak, d, at = 0, a = 0.001) => this.noiseHit({ f, q, peak, d, at, a }), T = (f, peak, d, at = 0) => this.tone({ f, a: 0.001, peak, d, at });
    switch (n) {
      case 'boltUp': N(2900, 5, 0.14, 0.018); T(3400, 0.025, 0.06); break;
      case 'boltBack': N(1700, 1.5, 0.06, 0.12, 0, 0.02); N(2500, 4, 0.13, 0.02, 0.12); break;
      case 'boltFwd': N(1500, 1.4, 0.06, 0.1, 0, 0.015); N(2100, 5, 0.17, 0.025, 0.1); T(2600, 0.03, 0.09, 0.1); break;
      case 'boltDown': N(3300, 6, 0.15, 0.015); T(4100, 0.02, 0.05); break;
      case 'magOut': N(1900, 2.5, 0.12, 0.02); N(1200, 1.2, 0.05, 0.12, 0.02, 0.01); break; // the catch, then the box sliding out
      case 'magIn': N(1300, 1.2, 0.05, 0.08, 0, 0.01); N(2600, 4, 0.2, 0.025, 0.08); T(3000, 0.04, 0.08, 0.08); break; // slides in, latches
      case 'roundIn': N(2300, 3, 0.1, 0.03, 0, 0.004); N(3600, 7, 0.12, 0.012, 0.06); T(5200, 0.012, 0.04, 0.06); break;
      case 'rifleUp': N(700, 0.7, 0.04, 0.18, 0, 0.05); break;
      case 'zoom': N(4200, 9, 0.03, 0.008); break;
      case 'zero': N(3900, 8, 0.05, 0.01); N(3900, 8, 0.04, 0.01, 0.045); break;
      case 'illum': N(5200, 10, 0.03, 0.008); break;
      case 'dry': N(2500, 6, 0.14, 0.02); T(3100, 0.03, 0.05); break;
    }
  }
  dry() { this.noiseHit({ f: 2500, q: 6, peak: 0.12, d: 0.02 }); }
  thwack(dist, big) { this.play('impact_flesh', { at: dist / 343, gain: Math.min(0.55, 30 / dist) + 0.05, rate: big ? 0.8 : 0.95, lp: Math.max(1200, 9000 - dist * 25), verb: 0.3 }); this.noiseHit({ type: 'lowpass', f: big ? 260 : 380, a: 0.003, peak: Math.min(0.5, 30 / dist) + 0.05, d: 0.18, at: dist / 343, verb: 0.3 }); }
  impactClose(big) { // the strike heard from right beside the animal, slowed with the picture
    this.play('impact_flesh', { gain: 0.9, rate: big ? 0.48 : 0.58, verb: 0.35 }); this.tone({ f: big ? 48 : 60, f2: 26, a: 0.004, peak: 0.6, d: 0.7 });
  }
  // The flight in slow motion: a deep rush of air and the whirr of the spin, until the strike.
  slowFlight(on) {
    if (!this.ok) return; const C = this.ctx, t = C.currentTime;
    if (!on) { const f = this.flight; if (f) { f.g.gain.cancelScheduledValues(t); f.g.gain.setValueAtTime(f.g.gain.value, t); f.g.gain.linearRampToValueAtTime(0, t + 0.25); f.parts.forEach(n => n.stop(t + 0.3)); this.flight = null; } return; }
    if (this.flight) return; const g = C.createGain(); g.gain.value = 0; g.gain.linearRampToValueAtTime(0.32, t + 0.3); g.connect(this.sfx);
    const air = this.src(this.brown, true), bp = this.filt('bandpass', 380, 0.8); air.connect(bp).connect(g);
    const hiss = this.src(this.noise, true), bp2 = this.filt('bandpass', 1700, 2.5), am = C.createGain(), lfo = C.createOscillator(), lg = C.createGain();
    lfo.frequency.value = 11; lg.gain.value = 0.45; am.gain.value = 0.5; lfo.connect(lg).connect(am.gain); const hg = C.createGain(); hg.gain.value = 0.18; hiss.connect(bp2).connect(am).connect(hg).connect(g);
    bp.frequency.setValueAtTime(300, t); bp.frequency.linearRampToValueAtTime(520, t + 3);
    air.start(); hiss.start(); lfo.start(); this.flight = { g, parts: [air, hiss, lfo] };
  }
  impact(dist) { this.noiseHit({ type: 'bandpass', f: 1400, a: 0.002, peak: Math.min(0.2, 15 / dist), d: 0.08, at: dist / 343, verb: 0.3 }); }
  // ----- body and animals -----
  heartbeat(n = 4, at = 0) { for (let i = 0; i < n; i++) { this.tone({ f: 58, f2: 40, a: 0.01, peak: 0.35, d: 0.14, at: at + i * 0.8 }); this.tone({ f: 50, f2: 36, a: 0.01, peak: 0.22, d: 0.12, at: at + i * 0.8 + 0.22 }); } }
  breath(inhale) { this.noiseHit({ f: inhale ? 1100 : 750, q: 0.7, a: inhale ? 0.25 : 0.05, peak: 0.035, d: inhale ? 0.3 : 0.7 }); }
  roar(dist, panX) { if (!this.ok) return; const g = Math.min(0.5, 40 / dist), at = dist / 343;
    this.tone({ type: 'sawtooth', f: 95, f2: 70, a: 0.25, peak: g, d: 1.8, at, verb: 0.8, panX, filter: ['bandpass', 520, 1.5] });
    this.tone({ type: 'sawtooth', f: 140, f2: 90, a: 0.2, peak: g * 0.5, d: 1.5, at: at + 0.05, verb: 0.8, panX, filter: ['bandpass', 900, 2] });
    this.noiseHit({ type: 'bandpass', f: 600, q: 1.2, a: 0.25, peak: g * 0.6, d: 1.6, at, verb: 0.8, panX }); }
  alarm(panX) { for (let i = 0; i < 3; i++) this.tone({ f: 1250, f2: 820, a: 0.01, d: 0.16, peak: 0.07, at: i * 0.55 + rand(0, 0.1), out: this.duck, verb: 0.6, panX }); }
  trumpet(dist, panX) { this.tone({ type: 'sawtooth', f: 330, f2: 720, a: 0.12, d: 1.3, peak: Math.min(0.35, 60 / dist), at: dist / 343, verb: 0.8, panX, filter: ['bandpass', 1300, 2] }); }
  // Pain calls when an animal is hit: a deer's bleat, a stag's bawl, a boar's squeal, a buffalo's bellow, a big cat's snarl, a croc's hiss.
  pain(kind, dist, panX) {
    if (!this.ok) return; const at = dist / 343, g = Math.min(0.42, 32 / dist), v = rand(0.9, 1.1), T = o => this.tone({ at, verb: 0.65, panX, ...o }), N = o => this.noiseHit({ at, verb: 0.6, panX, ...o });
    ({
      doe: () => { T({ type: 'sawtooth', f: 860 * v, f2: 520 * v, a: 0.03, d: 0.42, peak: g * 0.45, filter: ['bandpass', 1300, 3] }); T({ type: 'sawtooth', f: 1300 * v, f2: 780 * v, a: 0.03, d: 0.36, peak: g * 0.18, filter: ['bandpass', 2500, 4] }); },
      stag: () => { T({ type: 'sawtooth', f: 430 * v, f2: 250 * v, a: 0.05, d: 0.65, peak: g * 0.5, filter: ['bandpass', 820, 2.5] }); N({ f: 1100, q: 1.2, a: 0.04, d: 0.5, peak: g * 0.12 }); },
      boar: () => { T({ type: 'square', f: 1500 * v, f2: 1050 * v, a: 0.02, d: 0.48, peak: g * 0.22, filter: ['bandpass', 1900, 2] }); T({ type: 'sawtooth', f: 170, f2: 110, a: 0.01, d: 0.16, peak: g * 0.35, at: at + 0.5, filter: ['lowpass', 600, 1] }); },
      buffalo: () => { T({ type: 'sawtooth', f: 150 * v, f2: 98 * v, a: 0.09, d: 0.95, peak: g * 0.55, filter: ['lowpass', 650, 1.5] }); N({ type: 'lowpass', f: 420, a: 0.08, d: 0.8, peak: g * 0.25 }); },
      tiger: () => { T({ type: 'sawtooth', f: 170 * v, f2: 92 * v, a: 0.03, d: 0.6, peak: g * 0.5, filter: ['bandpass', 700, 1.5] }); N({ f: 900, q: 0.9, a: 0.02, d: 0.55, peak: g * 0.4 }); },
      croc: () => { N({ type: 'highpass', f: 2600, q: 0.7, a: 0.05, d: 0.7, peak: g * 0.3 }); N({ type: 'lowpass', f: 900, a: 0.01, d: 0.45, peak: g * 0.4 }); },
    }[kind] || (() => {}))();
  }
  bark(dist, panX) { this.tone({ f: 900, f2: 560, a: 0.01, d: 0.14, peak: Math.min(0.3, 40 / dist), at: dist / 343, verb: 0.5, panX }); }
  ui(kind = 'click') { const out = this.uiBus; kind === 'hover' ? this.tone({ f: 1800, a: 0.002, d: 0.04, peak: 0.012, out }) : kind === 'buy' ? (this.tone({ f: 880, a: 0.005, d: 0.2, peak: 0.06, out }), this.tone({ f: 1320, a: 0.005, d: 0.3, peak: 0.05, at: 0.09, out })) : this.tone({ f: 1200, f2: 900, a: 0.002, d: 0.06, peak: 0.05, out }); }
  cash() { [1046, 1318, 1568].forEach((f, i) => this.tone({ f, a: 0.004, d: 0.35, peak: 0.04, at: i * 0.07, verb: 0.2 })); }
  scopeIn() { this.noiseHit({ f: 900, q: 0.8, a: 0.02, peak: 0.05, d: 0.12 }); this.noiseHit({ f: 3000, q: 5, peak: 0.03, d: 0.02, at: 0.12 }); }
}
