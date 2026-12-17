// Temporal anti-aliasing. Leaves are alpha-tested cards; with the camera always moving through the scope (breath sway,
// the mouse), each frame lands their edges on different pixels and the canopy shimmers. Here every frame is rendered
// with a sub-pixel offset (Halton 2,3), the last result is re-projected to where it now sits on screen (from depth and
// last frame's camera), clamped to the colours around each pixel (so moving animals do not leave trails) and blended in.
// Edges converge to a stable, anti-aliased result over a few frames. Replaces MSAA, so it costs less, not more.
import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

const halton = (i, b) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; };
const VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

export class TAAPass extends Pass {
  constructor(camera) {
    super(); this.camera = camera; this.needsSwap = true; this.frame = 0; this.reset = true; this.cur = 0; this.jitSign = 1;
    const o = { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
    this.hist = [new THREE.WebGLRenderTarget(1, 1, o), new THREE.WebGLRenderTarget(1, 1, o)];
    this.invVP = new THREE.Matrix4(); this.prevVP = new THREE.Matrix4(); this.vp = new THREE.Matrix4(); this.reproj = new THREE.Matrix4();
    this.lastPos = new THREE.Vector3(); this.lastFov = 0; this.size = new THREE.Vector2(1, 1);
    this.mat = new THREE.ShaderMaterial({
      uniforms: { tCur: { value: null }, tDepth: { value: null }, tHist: { value: null }, uReproj: { value: this.reproj }, uTexel: { value: new THREE.Vector2() }, uReset: { value: 1 }, uGamma: { value: 1.25 }, uClamp: { value: 1 }, uJit: { value: new THREE.Vector2() }, uFilt: { value: 1 }, uWMin: { value: 0.08 } },
      vertexShader: VERT, depthTest: false, depthWrite: false,
      fragmentShader: `uniform sampler2D tCur, tDepth, tHist; uniform mat4 uReproj; uniform vec2 uTexel; uniform float uReset, uGamma, uClamp, uFilt, uWMin; uniform vec2 uJit; varying vec2 vUv;
        vec3 tm(vec3 c) { return c / (1.0 + max(c.r, max(c.g, c.b))); }          // blend in a tone-mapped space: no flashing from bright pixels
        vec3 itm(vec3 c) { return c / max(1.0 - max(c.r, max(c.g, c.b)), 1e-3); }
        vec3 hist(vec2 uv) {                                                       // Catmull-Rom in 5 taps: history stays sharp as it is re-projected
          vec2 sp = uv / uTexel, tp = floor(sp - 0.5) + 0.5, f = sp - tp;
          vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f)), w1 = 1.0 + f * f * (-2.5 + 1.5 * f), w2 = f * (0.5 + f * (2.0 - 1.5 * f)), w3 = f * f * (-0.5 + 0.5 * f);
          vec2 w12 = w1 + w2, t0 = (tp - 1.0) * uTexel, t3 = (tp + 2.0) * uTexel, t12 = (tp + w2 / w12) * uTexel;
          vec3 r = texture2D(tHist, vec2(t12.x, t0.y)).rgb * (w12.x * w0.y) + texture2D(tHist, vec2(t0.x, t12.y)).rgb * (w0.x * w12.y) + texture2D(tHist, t12).rgb * (w12.x * w12.y)
                 + texture2D(tHist, vec2(t3.x, t12.y)).rgb * (w3.x * w12.y) + texture2D(tHist, vec2(t12.x, t3.y)).rgb * (w12.x * w3.y);
          return max(r / (w12.x * w0.y + w0.x * w12.y + w12.x * w12.y + w3.x * w12.y + w12.x * w3.y), 0.0);
        }
        void main() {
          vec4 c4 = texture2D(tCur, vUv); vec3 c = tm(c4.rgb);
          // reactive mask: rain streaks and splash crowns draw with a blend that lowers the frame's alpha (see markReactive), so these short
          // bright transients take most of their colour from this frame instead of being averaged away into the history
          float react = clamp((1.0 - c4.a) * 2.5, 0.0, 1.0);
          if (uReset > 0.5) { gl_FragColor = vec4(itm(c), 1.0); return; }
          vec3 mn = c, mx = c, m1 = c, m2 = c * c;                                  // the colours around this pixel bound what history may be
          // and rebuild this frame's colour at the true pixel centre: each of the 9 samples sits at its offset plus this frame's shift
          // (uJit), weighted by a Gaussian. A raw sample swings with the shift on every leaf edge; the rebuilt one barely moves.
          float wc = exp(-2.29 * dot(uJit, uJit)); vec3 cf = c * wc; float wsum = wc;
          for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { if (x == 0 && y == 0) continue;
            vec3 s = tm(texture2D(tCur, vUv + vec2(float(x), float(y)) * uTexel).rgb); mn = min(mn, s); mx = max(mx, s); m1 += s; m2 += s * s;
            vec2 o = vec2(float(x), float(y)) + uJit; float wk = exp(-2.29 * dot(o, o)); cf += s * wk; wsum += wk; }
          c = mix(c, cf / wsum, uFilt);
          m1 /= 9.0; vec3 sd = sqrt(max(m2 / 9.0 - m1 * m1, 0.0)); mn = max(mn, m1 - sd * uGamma); mx = min(mx, m1 + sd * uGamma);
          // where this pixel was last frame. The depth is the nearest in the 3x3: on a leaf edge against the sky the pixel's own depth flips
          // between leaf and sky with each frame's shift, and so did the re-projected spot. The matrix (last view x this view's inverse)
          // is multiplied on the CPU in double precision: built here in float it was off by a fraction of a pixel at sky depth, and the
          // canopy's outline flickered on a still view (round 9).
          float d = texture2D(tDepth, vUv).x;
          #ifdef USE_REVERSED_DEPTH_BUFFER
          // reversed depth: nearest is the largest value, and clip-space depth runs 0..1 (no * 2 - 1)
          for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) d = max(d, texture2D(tDepth, vUv + vec2(float(x), float(y)) * uTexel).x);
          vec4 pp = uReproj * vec4(vUv * 2.0 - 1.0, d, 1.0);
          #else
          for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) d = min(d, texture2D(tDepth, vUv + vec2(float(x), float(y)) * uTexel).x);
          vec4 pp = uReproj * vec4(vUv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
          #endif
          vec2 puv = pp.xy / pp.w * 0.5 + 0.5;
          if (any(lessThan(puv, vec2(0.0))) || any(greaterThan(puv, vec2(1.0)))) { gl_FragColor = vec4(itm(c), 1.0); return; }
          vec3 h0 = tm(hist(puv)), h = mix(h0, clamp(h0, mn, mx), uClamp);
          float mv = length((vUv - puv) / uTexel);                                 // fast motion: trust the new frame more (less smear)
          float w = max(mix(uWMin, 0.3, clamp(mv / 12.0, 0.0, 1.0)), react * 0.85);
          gl_FragColor = vec4(itm(mix(h, c, w)), 1.0);
        }`,
    });
    this.copyMat = new THREE.ShaderMaterial({ uniforms: { t: { value: null } }, vertexShader: VERT, depthTest: false, depthWrite: false,
      fragmentShader: 'uniform sampler2D t; varying vec2 vUv; void main(){ gl_FragColor = texture2D(t, vUv); }' });
    this.quad = new FullScreenQuad(this.mat);
  }
  setSize(w, h) { w = Math.max(1, Math.floor(w)); h = Math.max(1, Math.floor(h)); for (const r of this.hist) r.setSize(w, h); this.size.set(w, h); this.mat.uniforms.uTexel.value.set(1 / w, 1 / h); this.reset = true; }
  // Before the scene is drawn: shift the projection by a sub-pixel amount. Teleports, cuts and big zoom jumps start fresh.
  begin() {
    const cam = this.camera; if (!this.enabled) return;
    if (cam.position.distanceTo(this.lastPos) > 2 || Math.abs(cam.fov - this.lastFov) > cam.fov * 0.25) this.reset = true;
    this.lastPos.copy(cam.position); this.lastFov = cam.fov;
    // re-projection uses the clean (unshifted) projection, so the history stays put: built from the shifted one, the history
    // moved by each frame's offset and every leaf edge jiggled by up to half a pixel, frame after frame (the round-8b flicker)
    cam.updateMatrixWorld(); this.invVP.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse).invert();
    const i = (this.frame++ % 16) + 1, w = this.size.x, h = this.size.y;
    const jx = halton(i, 2) - 0.5, jy = halton(i, 3) - 0.5; this.mat.uniforms.uJit.value.set(jx * this.jitSign, -jy * this.jitSign);
    cam.setViewOffset(w, h, jx, jy, w, h); cam.updateMatrixWorld();
  }
  // After: back to the clean projection (aiming and hit tests never see the offset), and remember it for next frame.
  end() {
    const cam = this.camera; if (!this.enabled) return;
    cam.clearViewOffset(); this.prevVP.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
  }
  render(renderer, writeBuffer, readBuffer) {
    const U = this.mat.uniforms, out = this.hist[this.cur]; this.sceneDepth = readBuffer.depthTexture; // the focus blur reads it too
    this.reproj.multiplyMatrices(this.prevVP, this.invVP);
    U.tCur.value = readBuffer.texture; U.tDepth.value = readBuffer.depthTexture; U.tHist.value = this.hist[1 - this.cur].texture; U.uReset.value = this.reset ? 1 : 0;
    this.quad.material = this.mat; renderer.setRenderTarget(out); this.quad.render(renderer);
    this.copyMat.uniforms.t.value = out.texture; this.quad.material = this.copyMat;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer); this.quad.render(renderer);
    this.cur = 1 - this.cur; this.reset = false;
  }
  dispose() { for (const r of this.hist) r.dispose(); this.mat.dispose(); this.copyMat.dispose(); this.quad.dispose(); }
}

// Draw a transparent material so that, besides its colour, it lowers the alpha of the frame by its own alpha: TAA reads that as
// "this pixel is a fast transient" and trusts the current frame there (rain streaks, splash crowns).
export function markReactive(m) {
  m.blending = THREE.CustomBlending; m.blendEquation = THREE.AddEquation;
  m.blendSrc = THREE.SrcAlphaFactor; m.blendDst = THREE.OneMinusSrcAlphaFactor;
  m.blendSrcAlpha = THREE.ZeroFactor; m.blendDstAlpha = THREE.OneMinusSrcAlphaFactor;
  return m;
}
