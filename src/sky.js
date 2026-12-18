// A drawn night sky for the night hunt, in place of a night photo (photos are grainy once brightened and carry their
// own trees on the horizon): a deep blue dome with a faint airglow at the horizon and a soft Milky Way band, crisp
// point stars that stay one or two pixels at any zoom, and the moon with a halo, placed where the moonlight comes from.
import * as THREE from 'three';

const R = 2400;
export class NightSky {
  constructor() {
    this.group = new THREE.Group(); this.group.renderOrder = -10; this.group.frustumCulled = false;
    this.u = { uMoon: { value: new THREE.Vector3(0, 1, 0) }, uPR: { value: 1 }, uTime: { value: 0 }, uFog: { value: new THREE.Color(0x0f1620) } };
    // dome
    const dome = new THREE.Mesh(new THREE.SphereGeometry(R, 48, 24), new THREE.ShaderMaterial({
      uniforms: this.u, side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
      vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform vec3 uMoon, uFog; uniform float uTime; varying vec3 vD;
        float h(vec3 p){ p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); } // no sine: sin() of the large lattice sums broke into flat cells (a pale trapezoid by the moon, R2)
        float n3(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
          return mix(mix(mix(h(i), h(i+vec3(1,0,0)), f.x), mix(h(i+vec3(0,1,0)), h(i+vec3(1,1,0)), f.x), f.y),
                     mix(mix(h(i+vec3(0,0,1)), h(i+vec3(1,0,1)), f.x), mix(h(i+vec3(0,1,1)), h(i+vec3(1,1,1)), f.x), f.y), f.z); }
        float fbm(vec3 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++) { s += a * n3(p); p *= 2.03; a *= 0.5; } return s; }
        // thin cloud wisps drifting slowly across the night sky (about 25% cover), thinning towards the zenith
        float cloud(vec3 d, float t){ vec3 q = d * vec3(2.6, 6.0, 2.6) + vec3(t * 0.006, 0.0, t * 0.0035); float c = fbm(q) * 0.75 + fbm(q * 2.7 + 4.1) * 0.35;
          return smoothstep(0.55, 0.82, c) * smoothstep(-0.02, 0.12, d.y) * (1.0 - 0.45 * smoothstep(0.6, 1.0, d.y)); }
        void main(){
          vec3 d = normalize(vD); float y = max(d.y, 0.0);
          vec3 zen = vec3(0.004, 0.008, 0.022), hor = vec3(0.022, 0.032, 0.052);
          vec3 c = mix(hor, zen, pow(y, 0.45));
          c += vec3(0.012, 0.014, 0.012) * exp(-y * 14.0);                         // airglow just above the trees
          float m = max(dot(d, normalize(uMoon)), 0.0);
          c += vec3(0.05, 0.065, 0.09) * pow(m, 18.0) + vec3(0.012, 0.017, 0.026) * pow(m, 3.0); // moon glow
          vec3 ax = normalize(vec3(0.35, 0.55, 0.76));                                      // the Milky Way: a soft band of dust and glow
          float band = exp(-pow(dot(d, ax) / 0.2, 2.0));
          float dust = fbm(d * 7.0), fine = fbm(d * 22.0);
          c += vec3(0.020, 0.021, 0.024) * band * smoothstep(0.35, 0.8, dust) * (0.6 + 0.6 * fine) * (1.0 - pow(m, 4.0));
          c -= vec3(0.008) * band * smoothstep(0.55, 0.75, fine) * smoothstep(0.4, 0.7, dust); // dark lanes
          float cl = cloud(d, uTime);                                                    // moonlit wisps: grey-blue, silver near the moon, hiding the glow behind
          c = mix(c, vec3(0.016, 0.02, 0.03) + vec3(0.07, 0.08, 0.1) * pow(m, 6.0) + vec3(0.012, 0.014, 0.018) * pow(m, 1.5), cl * 0.85);
          c = mix(uFog, c, smoothstep(0.0, 0.16, d.y)); // the horizon melts into the night haze, as the far ridges do
          c *= smoothstep(-0.12, 0.02, d.y) * 0.85 + 0.15;
          gl_FragColor = vec4(max(c, 0.0), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    dome.frustumCulled = false; dome.renderOrder = -10; this.group.add(dome);
    // stars: brightness follows a steep power law (a few bright, many faint); more of them along the Milky Way
    const N = 5200, pos = new Float32Array(N * 3), mag = new Float32Array(N), col = new Float32Array(N * 3), tw = new Float32Array(N);
    const ax = new THREE.Vector3(0.35, 0.55, 0.76).normalize(), v = new THREE.Vector3(); let i = 0;
    while (i < N) {
      v.set(Math.random() * 2 - 1, Math.random() * 1.05 - 0.05, Math.random() * 2 - 1); const l = v.length(); if (l > 1 || l < 0.2) continue; v.divideScalar(l);
      const inBand = Math.exp(-((v.dot(ax) / 0.2) ** 2)); if (Math.random() > 0.35 + 0.65 * inBand) continue;
      pos.set([v.x * R * 0.98, v.y * R * 0.98, v.z * R * 0.98], i * 3);
      mag[i] = Math.pow(Math.random(), 6.0); tw[i] = Math.random() * 6.283;
      const t = Math.random(); const c = t < 0.15 ? [1, 0.82, 0.62] : t < 0.35 ? [0.75, 0.85, 1] : [0.95, 0.96, 1]; col.set(c, i * 3); i++;
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('mag', new THREE.BufferAttribute(mag, 1));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('tw', new THREE.BufferAttribute(tw, 1));
    const stars = new THREE.Points(g, new THREE.ShaderMaterial({
      uniforms: this.u, depthWrite: false, depthTest: false, transparent: false, fog: false, // drawn in the opaque pass before the scene, so trees cover them
      // additive colour; the alpha written marks the star for TAA as a fast-changing pixel, so the twinkle is not averaged away
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
      vertexShader: `uniform float uPR, uTime; attribute float mag, tw; attribute vec3 color; varying vec3 vC; varying float vA;
        float h(vec3 p){ p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); } // no sine: sin() of the large lattice sums broke into flat cells (a pale trapezoid by the moon, R2)
        float n3(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
          return mix(mix(mix(h(i), h(i+vec3(1,0,0)), f.x), mix(h(i+vec3(0,1,0)), h(i+vec3(1,1,0)), f.x), f.y),
                     mix(mix(h(i+vec3(0,0,1)), h(i+vec3(1,0,1)), f.x), mix(h(i+vec3(0,1,1)), h(i+vec3(1,1,1)), f.x), f.y), f.z); }
        float fbm(vec3 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++) { s += a * n3(p); p *= 2.03; a *= 0.5; } return s; }
        // thin cloud wisps drifting slowly across the night sky (about 25% cover), thinning towards the zenith
        float cloud(vec3 d, float t){ vec3 q = d * vec3(2.6, 6.0, 2.6) + vec3(t * 0.006, 0.0, t * 0.0035); float c = fbm(q) * 0.75 + fbm(q * 2.7 + 4.1) * 0.35;
          return smoothstep(0.55, 0.82, c) * smoothstep(-0.02, 0.12, d.y) * (1.0 - 0.45 * smoothstep(0.6, 1.0, d.y)); }
        void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv;
          vec3 d = normalize(mat3(modelMatrix) * position);
          // scintillation: the air bends starlight, so each star flickers on its own uneven rhythm, more near the horizon (more air)
          float amp = mix(0.6, 0.22, smoothstep(0.05, 0.7, d.y));
          float s1 = sin(uTime * (2.3 + tw * 1.7) + tw * 13.0), s2 = sin(uTime * (5.3 + tw * 2.9) + tw * 7.0), s3 = sin(uTime * (0.8 + tw * 0.5) + tw * 3.0);
          float twk = max(0.15, 1.0 + amp * (0.45 * s1 + 0.35 * s2 + 0.3 * s3));
          gl_PointSize = (1.4 + mag * 2.6) * uPR; vA = (0.16 + mag * 1.6) * twk;
          vC = color * (1.0 + vec3(0.18 * s2, 0.06 * s1, -0.16 * s2) * amp * mag * 2.0);  // bright stars flash faintly red and blue
          vA *= smoothstep(-0.02, 0.08, d.y) * (1.0 - 0.9 * cloud(d, uTime)); }`,   // behind a passing cloud a star fades out
      fragmentShader: `varying vec3 vC; varying float vA;
        void main(){ vec2 q = gl_PointCoord - 0.5; float r = length(q) * 2.0; float a = smoothstep(1.0, 0.0, r); a *= a;
          gl_FragColor = vec4(vC * vA * a, clamp(a * 0.4, 0.0, 0.4));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    stars.frustumCulled = false; stars.renderOrder = -9; this.group.add(stars); this.stars = stars;
    this.pole = new THREE.Vector3(0.2, 0.55, 0.81).normalize(); // the sky turns about the celestial pole (a little faster than real, so it is felt)
    // shooting stars: a bright head and a fading train along a short arc, every 7-20 s, mostly where the player is looking
    const MN = 96, mg = new THREE.BufferGeometry(); mg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MN * 3), 3)); mg.setAttribute('br', new THREE.BufferAttribute(new Float32Array(MN), 1));
    this.meteor = new THREE.Points(mg, new THREE.ShaderMaterial({ uniforms: this.u, depthWrite: false, depthTest: false, transparent: false, fog: false,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
      vertexShader: 'uniform float uPR; attribute float br; varying float vB; void main(){ gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); vB = br; gl_PointSize = (1.3 + 2.4 * br) * uPR; }',
      fragmentShader: `varying float vB; void main(){ vec2 q = gl_PointCoord - 0.5; float a = smoothstep(1.0, 0.0, length(q) * 2.0); if (vB < 0.003) discard;
          gl_FragColor = vec4(vec3(0.9, 0.95, 1.0) * vB * a * 2.6, clamp(a * 0.6, 0.0, 0.6));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }` }));
    this.meteor.frustumCulled = false; this.meteor.renderOrder = -8.8; this.meteor.visible = false; this.group.add(this.meteor); this.metNext = 4 + Math.random() * 8; this.met = null;
    // the moon: a lit disc with soft maria, and a halo
    const moonTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d');
      const gr = x.createRadialGradient(128, 128, 0, 128, 128, 128); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.92, 'rgba(235,238,245,1)'); gr.addColorStop(1, 'rgba(235,238,245,0)');
      x.fillStyle = gr; x.beginPath(); x.arc(128, 128, 126, 0, 7); x.fill();
      x.globalCompositeOperation = 'source-atop';
      for (const [px, py, pr, a] of [[96, 92, 34, 0.18], [150, 80, 22, 0.14], [160, 140, 40, 0.16], [100, 160, 26, 0.12], [130, 120, 16, 0.1], [70, 130, 18, 0.1]]) {
        const m = x.createRadialGradient(px, py, 0, px, py, pr); m.addColorStop(0, `rgba(120,125,140,${a})`); m.addColorStop(1, 'rgba(120,125,140,0)'); x.fillStyle = m; x.beginPath(); x.arc(px, py, pr, 0, 7); x.fill(); }
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; })();
    this.moon = new THREE.Sprite(new THREE.SpriteMaterial({ map: moonTex, color: new THREE.Color(1.6, 1.62, 1.7), depthWrite: false, depthTest: false, fog: false, transparent: false, blending: THREE.AdditiveBlending }));
    this.moon.scale.setScalar(R * 0.022); this.moon.renderOrder = -8; this.moon.frustumCulled = false; this.group.add(this.moon);
    const haloTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
      const gr = x.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, 'rgba(160,180,215,0.5)'); gr.addColorStop(0.25, 'rgba(120,140,180,0.16)'); gr.addColorStop(1, 'rgba(90,110,150,0)');
      x.fillStyle = gr; x.fillRect(0, 0, 128, 128); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; })();
    this.halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTex, depthWrite: false, depthTest: false, fog: false, blending: THREE.AdditiveBlending, transparent: false }));
    this.halo.scale.setScalar(R * 0.16); this.halo.renderOrder = -8.5; this.halo.frustumCulled = false; this.group.add(this.halo);
    this.group.traverse(o => o.layers.enable(3)); // the pool's mirror shows it too (LAYER_REFL)
    this.group.visible = false;
  }
  set(moonDir) {
    // the moon sits a little lower than the light comes from, so it shows above the tree line from the hide
    const d = moonDir.clone(); d.y = Math.min(d.y, 0.32); d.normalize(); this.u.uMoon.value.copy(d);
    this.moon.position.copy(d).multiplyScalar(R * 0.9); this.halo.position.copy(d).multiplyScalar(R * 0.91);
  }
  update(camera, t, pr, fog) {
    this.group.position.copy(camera.position); this.u.uTime.value = t; this.u.uPR.value = pr; if (fog) this.u.uFog.value.copy(fog.color);
    this.stars.quaternion.setFromAxisAngle(this.pole, t * 0.0003);
    this.updateMeteor(camera, t);
  }
  updateMeteor(camera, t) {
    const M = this.meteor, pos = M.geometry.attributes.position, br = M.geometry.attributes.br, N = br.count;
    if (!this.met) { if (t < this.metNext) return;
      // start somewhere up in the sky, most often within the view, and fall along a short great-circle arc
      const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion), fEl = Math.asin(Math.max(-1, Math.min(1, fwd.y))); fwd.y = 0; fwd.normalize();
      const inView = Math.random() < 0.75, half = THREE.MathUtils.degToRad(camera.fov) * 0.5;
      const yaw = Math.atan2(fwd.x, fwd.z) + (inView ? (Math.random() - 0.5) * half * 2 * camera.aspect * 0.8 : (Math.random() - 0.5) * 5);
      const el = inView ? Math.max(0.2, Math.min(1.25, fEl + half * (0.2 + Math.random() * 0.7))) : 0.35 + Math.random() * 0.75;
      const a = new THREE.Vector3(Math.sin(yaw) * Math.cos(el), Math.sin(el), Math.cos(yaw) * Math.cos(el));
      const side = new THREE.Vector3().crossVectors(a, new THREE.Vector3(0, 1, 0)).normalize(), down = new THREE.Vector3().crossVectors(side, a).negate();
      const ang = Math.random() * 1.6 - 0.8, ax = new THREE.Vector3().crossVectors(a, side.multiplyScalar(Math.cos(ang)).addScaledVector(down, Math.sin(ang) - 0.4).normalize()).normalize();
      this.met = { t0: t, dur: 0.45 + Math.random() * 0.6, a, ax, len: 0.1 + Math.random() * 0.16, bright: 0.6 + Math.random() * 0.5 }; M.visible = true; }
    const m = this.met, k = (t - m.t0) / m.dur;
    if (k >= 1.25) { this.met = null; M.visible = false; this.metNext = t + 7 + Math.random() * 13; return; }
    const head = Math.min(1, k) * m.len, fade = k < 0.15 ? k / 0.15 : k > 1 ? 1 - (k - 1) / 0.25 : 1, train = m.len * 0.55, v = new THREE.Vector3();
    for (let i = 0; i < N; i++) { const s = i / (N - 1), at = head - s * train; v.copy(m.a).applyAxisAngle(m.ax, Math.max(0, at)).multiplyScalar(R * 0.97);
      pos.setXYZ(i, v.x, v.y, v.z); br.setX(i, at < 0 ? 0 : Math.pow(1 - s, 2.2) * fade * m.bright * (k > 1 ? 1 - s * 0.5 : 1)); }
    pos.needsUpdate = br.needsUpdate = true;
  }
}
