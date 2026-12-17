// Renderer, post-processing, sky and light presets for each hunt.
import * as THREE from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { TAAPass } from './taa.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { NightSky } from './sky.js';

export const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export const damp = (c, t, r, dt) => c + (t - c) * (1 - Math.exp(-r * dt));
export const rand = (a, b) => a + Math.random() * (b - a);

// Height fog for every material: exponential with distance, thinning with altitude (thick in the valley,
// clear on the ridges), integrated along the view ray so near ground haze and far ridges both read.
THREE.ShaderChunk.fog_pars_vertex = '#ifdef USE_FOG\n varying float vFogDepth; varying float vFogY; varying vec3 vFogV;\n#endif';
THREE.ShaderChunk.fog_vertex = '#ifdef USE_FOG\n vFogV = mvPosition.xyz; vFogDepth = length(mvPosition.xyz); vFogY = (transpose(mat3(viewMatrix)) * (mvPosition.xyz - viewMatrix[3].xyz)).y;\n#endif';
THREE.ShaderChunk.fog_pars_fragment = '#ifdef USE_FOG\n uniform vec3 fogColor; varying float vFogDepth; varying float vFogY; varying vec3 vFogV;\n #ifdef FOG_EXP2\n uniform float fogDensity;\n #else\n uniform float fogNear; uniform float fogFar;\n #endif\n#endif';
THREE.ShaderChunk.fog_fragment = `#ifdef USE_FOG
  #ifdef FOG_EXP2
    float fk = 0.032, fy0 = max(cameraPosition.y, -20.0), fy1 = max(vFogY, -20.0), fdy = fy1 - fy0;
    float fe0 = exp(-fk * fy0), fe1 = exp(-fk * fy1), favg = abs(fdy) > 0.05 ? (fe0 - fe1) / (fk * fdy) : fe0;
    // R2 "uniform mist": layered, by distance. The first 30 m stay clear (the haze builds behind the near trees, not on them)
    float fogFactor = 1.0 - exp(-fogDensity * max(vFogDepth - 30.0, 0.0) * 1.08 * favg);
    #ifdef FOG_K
      fogFactor *= FOG_K;
    #endif
  #else
    float fogFactor = smoothstep(fogNear, fogFar, vFogDepth);
  #endif
  vec3 fogC = fogColor;
  #ifdef FOG_SUN
    // light scattered in the haze: warm and bright toward the sun (or moon), cooler and bluer away from it, so depth reads as layers of light
    vec3 fsc = directionalLights[ 0 ].color; fsc /= max(max(fsc.r, fsc.g), max(fsc.b, 1e-4));
    float fmu = dot(normalize(vFogV), directionalLights[ 0 ].direction), ffw = pow(max(fmu, 0.0), 5.0);
    fogC *= mix(vec3(1.0), fsc * 1.3, ffw * 0.6) * mix(vec3(1.0), vec3(0.9, 0.96, 1.06), max(-fmu, 0.0) * 0.45);
  #endif
  gl_FragColor.rgb = mix(gl_FragColor.rgb, fogC, clamp(fogFactor, 0.0, 1.0));
#endif`;
// lit materials know the sun (light 0): the fog above uses its direction and colour
THREE.ShaderChunk.lights_pars_begin += '\n#if NUM_DIR_LIGHTS > 0\n#define FOG_SUN\n#endif\n';

// Two sun shadows (reviewer R2: "weak shadow definition", "lighting appears uniform"): the sun's own map is sharp but covers only
// about 55 m round where you look; a second, whole-map shadow (engine.sunFar, drawn once per hunt: the sun stands still in a hunt)
// takes over past it, so trees across the river and on the hills cast shadows too. sunFar gives no light of its own (intensity 0).
THREE.ShaderChunk.lights_fragment_begin = THREE.ShaderChunk.lights_fragment_begin.replace(
  'directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;',
  `#if ( UNROLLED_LOOP_INDEX == 0 ) && ( NUM_DIR_LIGHT_SHADOWS > 1 )
    if ( directLight.visible && receiveShadow ) {
      vec4 sc0 = vDirectionalShadowCoord[ 0 ]; vec2 e0 = abs( sc0.xy / sc0.w - 0.5 ) * 2.0; float wN = 1.0 - smoothstep( 0.8, 0.97, max( e0.x, e0.y ) );
      float sN = wN > 0.001 ? getShadow( directionalShadowMap[ 0 ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, sc0 ) : 1.0;
      float sF = wN < 0.999 ? getShadow( directionalShadowMap[ 1 ], directionalLightShadows[ 1 ].shadowMapSize, directionalLightShadows[ 1 ].shadowIntensity, directionalLightShadows[ 1 ].shadowBias, directionalLightShadows[ 1 ].shadowRadius, vDirectionalShadowCoord[ 1 ] ) : 1.0;
      directLight.color *= mix( sF, sN, wN );
    }
    #elif ( UNROLLED_LOOP_INDEX == 1 ) && ( NUM_DIR_LIGHT_SHADOWS > 1 )
    directLight.color *= 0.0;
    #else
    directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;
    #endif`);
if (!THREE.ShaderChunk.lights_fragment_begin.includes('NUM_DIR_LIGHT_SHADOWS > 1')) console.warn('far shadow patch did not apply');

// Quality: high for desktop graphics cards, medium for laptop chips (Apple M-series, Intel), low as a fallback.
export const QUALITY = {
  // pr: the screen's real resolution (a Retina Mac has 2 pixels per point); dynamic resolution steps down only below 45 fps (reviewer R1: "blurred")
  high:   { pr: () => Math.min(devicePixelRatio, 2), samples: 0, shadow: 4096, bloom: true, density: 1 },
  medium: { pr: () => Math.min(devicePixelRatio, 2), samples: 0, shadow: 2048, bloom: false, density: 0.4 },
  low:    { pr: () => Math.min(devicePixelRatio, 0.75), samples: 0, shadow: 1024, bloom: false, density: 0.22 },
};
export function detectQuality(renderer) {
  const gl = renderer.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info'), name = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : '';
  return /NVIDIA|Radeon RX|RTX|GTX/i.test(name) && !/Apple|Intel/i.test(name) ? 'high' : 'medium';
}

// Colour grades (reviewer R1: "too grey", "more vibrant, not too much"). 0 is the look up to v0.8. Picked from the comparison page.
// tm: tone mapping; exp: exposure factor; sat: saturation; vib: extra saturation for dull colours only; curve: S-curve strength;
// cas: edge-aware sharpening (0 = the old unsharp mask); clar: local contrast over about 6 px (depth and texture); fog: fog density factor; fogSat: fog colour saturation factor
export const GRADES = [
  { tm: 'agx', exp: 1, sat: 1.06, vib: 0, curve: 0.3, cas: 0, clar: 0, fog: 1, fogSat: 1 },
  { tm: 'neutral', exp: 0.96, sat: 1.03, vib: 0.06, curve: 0.32, cas: 0.5, clar: 0.18, fog: 0.85, fogSat: 1.15 },
  { tm: 'neutral', exp: 0.96, sat: 1.07, vib: 0.12, curve: 0.36, cas: 0.6, clar: 0.28, fog: 0.72, fogSat: 1.3 },
  { tm: 'neutral', exp: 0.94, sat: 1.12, vib: 0.18, curve: 0.4, cas: 0.7, clar: 0.38, fog: 0.6, fogSat: 1.45 },
];
const TM = { agx: THREE.AgXToneMapping, neutral: THREE.NeutralToneMapping, aces: THREE.ACESFilmicToneMapping };

export const PRESETS = {
  // R2 ("lighting appears uniform", "weak shadows"): the sun moved off the player's back to a raking side light, stronger, with much less
  // sky fill (the sky photo and the hemisphere light gave about 80 % of all light, so shadows had almost nothing to take away). bgRot turns
  // the sky photo by the same angle as the sun (+1 rad of bgRot moves the photo's sun +1 rad of azimuth).
  dawn:    { hdri: 'kloofendal_misty_morning_puresky_2k', sunEl: 16, sunAz: 65, sun: 0xffc98a, sunI: 7.0, env: 0.28, bg: 0.5, fog: 0xa9b8ab, fogD: 0.0018, exp: 1.2, hemi: 0.14, bgRot: 1.24 },
  noon:    { hdri: 'kloofendal_48d_partly_cloudy_puresky_2k', sunEl: 46, sunAz: 245, sun: 0xfff3e0, sunI: 5.5, env: 0.4, bg: 0.8, fog: 0xbfcfd8, fogD: 0.0007, exp: 0.95, hemi: 0.12, bgRot: 1.48 },
  dusk:    { hdri: 'belfast_sunset_puresky_2k', sunEl: 14, sunAz: 290, sun: 0xff9a52, sunI: 5.0, env: 0.5, bg: 0.45, fog: 0xc4906a, fogD: 0.0016, exp: 1.32, hemi: 0.18, bgRot: 4.80, ng: { sun: 0xffb98a, fogSat: 0.9, exp: 1.06 } },
  monsoon: { hdri: 'overcast_soil_puresky_2k', sunEl: 40, sunAz: 150, sun: 0xd6dde0, sunI: 1.4, env: 0.65, bg: 0.7, fog: 0x7f8b88, fogD: 0.0036, exp: 1.0, hemi: 0.3, bgRot: 0, wet: true },
  night:   { hdri: 'satara_night_no_lamps_2k', drawnSky: true, sunEl: 30, sunAz: 300, sun: 0x9fb8ff, sunI: 1.6, env: 0.45, bg: 1.0, fog: 0x1f2d42, fogD: 0.0021, exp: 1.9, hemi: 0.14, bgRot: 1.72, night: true, ng: { exp: 1.45, fogSat: 1 } },
  legend:  { hdri: 'kiara_1_dawn_2k', sunEl: 7, sunAz: 100, sun: 0xffc27a, sunI: 3.4, env: 0.6, bg: 0.95, fog: 0xc7bfa8, fogD: 0.0016, exp: 1.05, hemi: 0.3, bgRot: 1.6 },
};

export class Engine {
  constructor(canvas) {
    // Reversed depth with a 32-bit float depth buffer. The rifle needs a 3 cm near plane, and with the usual depth that leaves steps of
    // ~0.5 m at 480 m and metres on the far ridges: overlapping far tree cards and leaf cards swapped front and back from frame to frame,
    // so card-sized patches of the far jungle flashed light and dark (owner: "like flipping a shiny card in the light"), scoped and not.
    // Reversed float depth resolves well under a millimetre at those ranges. Without EXT_clip_control three falls back to the old depth;
    // ?zrev=0 forces the old depth for A/B checks.
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', reversedDepthBuffer: !/[?&]zrev=0/.test(location.search) });
    const depthTex = () => new THREE.DepthTexture(innerWidth, innerHeight, r.capabilities.reversedDepthBuffer ? THREE.FloatType : THREE.UnsignedIntType); // float: the reversed range only pays off in floating point
    r.setPixelRatio(Math.min(devicePixelRatio, 2)); r.setSize(innerWidth, innerHeight);
    r.toneMapping = THREE.AgXToneMapping; r.info.autoReset = false; r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap;
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0xa9b8ab, 0.004);
    this.camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.03, 3000);
    this.hdr = new HDRLoader().setDataType(THREE.FloatType); this.hdrCache = {}; // full float so the hot sun disc can be clamped below half-float range

    const sun = this.sun = new THREE.DirectionalLight(0xffffff, 3);
    sun.castShadow = true; sun.shadow.mapSize.set(4096, 4096); sun.shadow.bias = -0.0002; sun.shadow.normalBias = 0.03; sun.shadow.radius = 2;
    this.scene.add(sun, sun.target);
    const far = this.sunFar = new THREE.DirectionalLight(0xffffff, 0); // the whole-map shadow (see lights_fragment_begin above); added after the sun so it is light 1
    far.castShadow = true; far.shadow.autoUpdate = false; far.shadow.mapSize.set(4096, 4096); far.shadow.bias = -0.0008; far.shadow.normalBias = 0.35; far.shadow.radius = 1.5;
    this.scene.add(far, far.target);
    this.hemi = new THREE.HemisphereLight(0xcfe0d2, 0x2b2619, 0.3); this.scene.add(this.hemi);
    this.flash = new THREE.HemisphereLight(0xdfe8ff, 0x445566, 0); this.scene.add(this.flash); // lightning
    this.nightSky = new NightSky(); this.scene.add(this.nightSky.group);

    // No MSAA: temporal anti-aliasing (taa.js) smooths edges instead, and needs the scene's depth to re-project history.
    const rt = new THREE.WebGLRenderTarget(innerWidth, innerHeight, { type: THREE.HalfFloatType, samples: 0, depthTexture: depthTex() });
    const c = this.composer = new EffectComposer(r, rt);
    if (!c.renderTarget2.depthTexture || c.renderTarget2.depthTexture === rt.depthTexture) c.renderTarget2.depthTexture = depthTex();
    c.addPass(new RenderPass(this.scene, this.camera));
    c.addPass(this.taa = new TAAPass(this.camera));
    this.bokeh = new BokehPass(this.scene, this.camera, { focus: 100, aperture: 0.0002, maxblur: 0.006 }); this.bokeh.enabled = false; c.addPass(this.bokeh);
    { // the focus blur reads the scene's own depth (kept for TAA) instead of drawing the whole scene again with a depth material: that
      // second draw cost a frame's worth of time and compiled a depth shader per kind of object the first time each came into the
      // slow-motion camera's view (0.3-0.9 s freezes at the impact, measured)
      const B = this.bokeh, br = B.render.bind(B), mb = B.materialBokeh; mb.defines.DEPTH_PACKING = 0; mb.needsUpdate = true;
      B.render = (renderer, writeBuffer, readBuffer, ...a) => {
        const d = this.taa.enabled && this.taa.sceneDepth; if (!d) { if (mb.defines.DEPTH_PACKING !== 1) { mb.defines.DEPTH_PACKING = 1; mb.needsUpdate = true; B.uniforms.tDepth.value = B._renderTargetDepth.texture; } return br(renderer, writeBuffer, readBuffer, ...a); }
        if (mb.defines.DEPTH_PACKING !== 0) { mb.defines.DEPTH_PACKING = 0; mb.needsUpdate = true; }
        B.uniforms.tDepth.value = d; B.uniforms.tColor.value = readBuffer.texture; B.uniforms.nearClip.value = this.camera.near; B.uniforms.farClip.value = this.camera.far;
        // drawn into the pass's own buffer first: the target it hands on may be the one that owns the depth being read (a feedback loop: black)
        renderer.setRenderTarget(B._renderTargetDepth); B._fsQuad.render(renderer);
        copyQ.material.uniforms.t.value = B._renderTargetDepth.texture; renderer.setRenderTarget(B.renderToScreen ? null : writeBuffer); copyQ.render(renderer);
      };
      const copyQ = new FullScreenQuad(new THREE.ShaderMaterial({ uniforms: { t: { value: null } }, depthTest: false, depthWrite: false,
        vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: 'uniform sampler2D t; varying vec2 vUv; void main(){ gl_FragColor = texture2D(t, vUv); }' }));
    }
    this.bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.2, 0.6, 0.93); c.addPass(this.bloom);
    c.addPass(new OutputPass());
    this.finish = new ShaderPass({
      uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uVig: { value: 0.3 }, uTexel: { value: new THREE.Vector2(1 / innerWidth, 1 / innerHeight) }, uThermal: { value: 0 }, uFlash: { value: 0 }, uWake: { value: new THREE.Vector4() }, uWakeDir: { value: new THREE.Vector2(1, 0) }, uFade: { value: 0 }, uShimmer: { value: 0 }, uScope: { value: 0 }, uBino: { value: 0 }, uPar: { value: new THREE.Vector2() }, uAspect: { value: innerWidth / innerHeight }, uSharp: { value: 0.08 }, uSat: { value: 1.06 }, uVib: { value: 0 }, uCurve: { value: 0.3 }, uCas: { value: 0 }, uClar: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `uniform sampler2D tDiffuse; uniform float uTime, uVig, uThermal, uFlash, uFade, uShimmer, uScope, uBino, uAspect, uSharp, uSat, uVib, uCurve, uCas, uClar; uniform vec2 uTexel, uPar, uWakeDir; uniform vec4 uWake; varying vec2 vUv;
        float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233)) + uTime*7.0) * 43758.5453); }
        vec3 thermal(float t){ t = clamp(t,0.0,1.0);
          vec3 a = mix(vec3(0.02,0.0,0.08), vec3(0.35,0.02,0.45), smoothstep(0.0,0.3,t));
          a = mix(a, vec3(0.9,0.25,0.05), smoothstep(0.3,0.6,t)); a = mix(a, vec3(1.0,0.85,0.2), smoothstep(0.6,0.85,t));
          return mix(a, vec3(1.0), smoothstep(0.85,1.0,t)); }
        void main(){
          vec2 uv = vUv;
          uv.x += sin(uv.y * 160.0 + uTime * 6.0) * 0.0007 * uShimmer;              // heat haze through the scope
          if (uWake.z > 0.0) {                                                       // bullet camera: the air the bullet pushes aside ripples the view
            vec2 p = (vUv - uWake.xy) * vec2(uAspect, 1.0); float r = length(p) + 1e-4; vec2 dir = normalize(uWakeDir * vec2(uAspect, 1.0) + 1e-5), nrm = vec2(-dir.y, dir.x);
            float ring = sin(r * 210.0 - uWake.w * 9.0) * exp(-r * 9.0) * smoothstep(0.004, 0.02, r);       // the shock cone, seen around the bullet
            float behind = max(0.0, -dot(p, dir)), across = dot(p, nrm), wid = 0.006 + behind * 0.14;
            float trail = exp(-pow(across / wid, 2.0)) * exp(-behind * 3.0) * smoothstep(0.0, 0.012, behind) * sin(behind * 160.0 - uWake.w * 6.0 + across * 90.0);
            uv += (p / r * ring * 0.0045 + nrm * trail * 0.004) * uWake.z / vec2(uAspect, 1.0);
          }
          vec2 q = (vUv - 0.5) * vec2(uAspect, 1.0); float R = 0.47 * mix(0.34, 1.0, uScope * uScope * (3.0 - 2.0 * uScope)), r = length(q); // the lens opens like an iris as the eye meets the eyepiece
          if (uScope > 0.0) { // lens: slight barrel distortion and colour fringe at the rim
            float e = smoothstep(R * 0.55, R, r); uv = 0.5 + (uv - 0.5) * (1.0 - e * e * 0.035 * uScope);
          }
          vec4 c = texture2D(tDiffuse, uv); vec2 d = vUv - 0.5;
          if (uScope > 0.0) { float e = smoothstep(R * 0.7, R, r) * uScope; vec2 dir = (vUv - 0.5) * 0.0012 * e; c.r = texture2D(tDiffuse, uv + dir).r; c.b = texture2D(tDiffuse, uv - dir).b; }
          vec3 bl = (texture2D(tDiffuse, uv + vec2(uTexel.x,0.)).rgb + texture2D(tDiffuse, uv - vec2(uTexel.x,0.)).rgb
                   + texture2D(tDiffuse, uv + vec2(0.,uTexel.y)).rgb + texture2D(tDiffuse, uv - vec2(0.,uTexel.y)).rgb) * 0.25;
          if (uCas > 0.0) { // edge-aware sharpening (after AMD's CAS): strong where local contrast is low (fur, bark, grass detail), weak on hard edges, so no halos and less shimmer
            vec3 sn = texture2D(tDiffuse, uv + vec2(0.,uTexel.y)).rgb, ss = texture2D(tDiffuse, uv - vec2(0.,uTexel.y)).rgb, se = texture2D(tDiffuse, uv + vec2(uTexel.x,0.)).rgb, sw = texture2D(tDiffuse, uv - vec2(uTexel.x,0.)).rgb;
            vec3 mn = min(c.rgb, min(min(sn, ss), min(se, sw))), mx = max(c.rgb, max(max(sn, ss), max(se, sw)));
            vec3 amp = sqrt(clamp(min(mn, 1.0 - mx) / max(mx, 1e-4), 0.0, 1.0)), w = amp * (-1.0 / mix(8.0, 4.5, uCas));
            c.rgb = clamp((c.rgb + (sn + ss + se + sw) * w) / (1.0 + 4.0 * w), 0.0, 1.0);
          } else c.rgb = clamp(c.rgb + (c.rgb - bl) * uSharp, 0.0, 1.0);
          float l = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
          if (uClar > 0.0) { // clarity: lift the brightness difference from the surroundings (8 taps on a 6 px ring), mostly in the mid-tones
            vec3 L3 = vec3(0.2126, 0.7152, 0.0722); vec2 o = uTexel * 6.0; float lb = 0.0;
            for (int i = 0; i < 8; i++) { float a = float(i) * 0.785398; lb += dot(texture2D(tDiffuse, uv + vec2(cos(a), sin(a)) * o).rgb, L3); }
            lb *= 0.125; float dl = clamp(l - lb, -0.25, 0.25) * uClar * (4.0 * l * (1.0 - l));
            c.rgb = max(c.rgb + dl, 0.0); l += dl;
          }
          float sat0 = max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b));               // vibrance: dull colours gain more than vivid ones (skin of blood, sky stay sane)
          c.rgb = max(mix(vec3(l), c.rgb, uSat * (1.0 + uVib * (1.0 - smoothstep(0.0, 0.6, sat0)))), 0.0);
          c.rgb = c.rgb * c.rgb * (3.0 - 2.0 * c.rgb) * uCurve + c.rgb * (1.0 - uCurve);
          c.rgb *= mix(vec3(0.98,1.0,1.03), vec3(1.03,1.0,0.96), l);
          if (uThermal > 0.0) { float tl = dot(c.rgb, vec3(0.3,0.59,0.11)); c.rgb = mix(c.rgb, (tl < 0.6 ? thermal(0.3 * sqrt(tl / 0.6)) : thermal(0.3 + (tl - 0.6) * 1.75)), uThermal); } /* R2 L5.5: moonlit ground read orange-warm round the tiger; the cool world is pushed down so only the bodies run hot */
          c.rgb += uFlash;
          if (uScope > 0.0) { // eyepiece: crescent shadow that moves with the eye, black tube outside the lens
            float rs = length(q - uPar), soft = mix(0.05, 0.006, uScope), lens = 1.0 - smoothstep(R - soft, R + 0.002, r);
            float sh = smoothstep(R * 0.66, R * 1.04, rs); vec3 inLens = c.rgb * (1.0 - sh * sh * 0.78) * (1.0 - smoothstep(R*0.9, R, r) * 0.25) * mix(0.6, 1.0, uScope);
            vec3 ring = vec3(0.012, 0.012, 0.011) + c.rgb * 0.015 * (1.0 - smoothstep(R, R + 0.05, r));
            c.rgb = mix(c.rgb, mix(ring, inLens, lens), smoothstep(0.0, 0.03, uScope)); // quick: the rifle hides at ads 0.53, so the ring must cover at once
          }
          if (uBino > 0.0) { // binoculars: two overlapping circles
            float o = 0.25, Rb = 0.43; float m1 = length(q - vec2(-o, 0.0)), m2 = length(q - vec2(o, 0.0));
            float lens = max(1.0 - smoothstep(Rb - 0.03, Rb, m1), 1.0 - smoothstep(Rb - 0.03, Rb, m2));
            float edge = min(m1, m2) / Rb; vec3 inL = c.rgb * (1.0 - smoothstep(0.6, 1.0, edge) * 0.5);
            c.rgb = mix(c.rgb, mix(vec3(0.01), inL, lens), uBino);
          }
          c.rgb *= 1.0 - uVig * dot(d, d) * 2.2;
          c.rgb += (h(vUv * 1000.0) - 0.5) * 0.016;
          c.rgb *= 1.0 - uFade;
          gl_FragColor = c; }`,
    });
    c.addPass(this.finish);
    addEventListener('resize', () => this.resize());
    this.presets = PRESETS; /* the live presets, for look tests (a dynamic import gets a second copy of this module) */ this.focus = new THREE.Vector3(0, 0, 80); this.shadowSize = 60; this.scopeBoost = 1.5;
  }
  setQuality(q) {
    const Qd = QUALITY[q] || QUALITY.medium; this.quality = q; this.Q = Qd; this.prBase = Qd.pr(); this.prScale = 1;
    this.applyPR();
    if (this.sun.shadow.mapSize.x !== Qd.shadow) { this.sun.shadow.mapSize.set(Qd.shadow, Qd.shadow); this.sun.shadow.map?.dispose(); this.sun.shadow.map = null; }
    this.bloom.enabled = this.bloomUser === 'on' ? true : this.bloomUser === 'off' ? false : Qd.bloom;
    this.resize();
  }
  // Player options from Settings: render resolution, bloom, shadows, brightness, dynamic resolution.
  setOptions(o) {
    this.userScale = o.renderScale ?? 1; this.dynRes = o.dynRes !== false; this.bloomUser = o.bloom || 'auto'; this.brightness = o.brightness ?? 1;
    if (!this.dynRes) this.prScale = 1;
    this.bloom.enabled = this.bloomUser === 'on' ? true : this.bloomUser === 'off' ? false : !!this.Q?.bloom;
    this.sun.castShadow = this.sunFar.castShadow = o.shadows !== false; if (this.preset) this.renderer.toneMappingExposure = this.preset.exp * (this.gExp ?? 1) * this.brightness;
    this.applyPR(); this.resize();
  }
  // Render resolution. Through the scope only the lens square is drawn (scissor), so it may get a little more resolution
  // for about the same pixel count; scopeBoost is that factor. Toggling the scope never changes MSAA (there is none).
  applyPR() { const boost = this.scopeView ? (this.scopeBoost ?? 1) : 1; this.pr = Math.min(this.prBase * boost, Math.max(devicePixelRatio, this.prBase)) * this.prScale * (this.userScale || 1); this.renderer.setPixelRatio(this.pr); }
  setScopeView(on) { on = !!on; if (on === !!this.scopeView) return; this.scopeView = on;
    // Through the scope the near plane moves out from 3 cm to 25 cm. At 3 cm the depth buffer resolves only ~0.5 m at 480 m, so overlapping
    // far foliage (tree cards, leaf cards) swapped front and back from frame to frame: patches of the far tree wall blinked at 4x. Measured:
    // 230 constantly flipping pixels in a 400 px patch at 3 cm, 0-2 at 25 cm. Safe: the rifle and hands hide before the scope view starts
    // (ads 0.53 against 0.68), and nothing in the world is nearer than 0.5 m to the eye on any map.
    this.camera.near = on ? 0.25 : 0.03; this.camera.updateProjectionMatrix();
    if ((this.scopeBoost ?? 1) !== 1) { this.applyPR(); this.resize(); } else this.scopeScissor(); }
  scopeScissor() {
    for (const rt of [this.composer.renderTarget1, this.composer.renderTarget2]) {
      const W = rt.width, H = rt.height, half = Math.min(H * 0.53, W / 2), x = Math.max(0, Math.floor(W / 2 - half)), y = Math.max(0, Math.floor(H / 2 - half));
      rt.scissor.set(x, y, Math.min(W - x, Math.ceil(half * 2)), Math.min(H - y, Math.ceil(half * 2))); rt.scissorTest = !!this.scopeView;
    }
  }
  // Dynamic resolution: if frames get slow, render fewer pixels so the machine never bogs down.
  // The old version waited for frames under 14.5 ms to raise resolution again, which a 60 Hz screen (16.7 ms a frame)
  // never gives: one slow patch cut resolution for good. Now: learn the screen's frame interval from the fastest frames,
  // raise again when frames keep up with it, drop only after two slow seconds, never below 75%.
  adapt(rdt) {
    if (this.dynRes === false) return; const a = this.ad ||= { t: 0, n: 0, good: 0, bad: 0, fs: [], vs: 0, hold: 0, sinceUp: 99 };
    a.t += rdt; a.n++; a.fs.push(rdt); if (a.t < 1) return;
    const avg = a.t / a.n, s = a.fs.sort((x, y) => x - y), p10 = s[Math.floor(s.length * 0.1)]; a.t = 0; a.n = 0; a.fs.length = 0;
    a.vs = a.vs ? Math.min(p10, a.vs * 1.01) : p10; a.sinceUp++; if (a.hold > 0) a.hold--;
    const set = k => { this.prScale = k; this.applyPR(); this.resize(); };
    // below 45 fps for 2 s: a step down (to 60 % at most, 1.2 pixels per point on a Retina screen); back up after 3 s comfortably above 55 fps
    if (avg > 1 / 45) { a.good = 0; if (++a.bad >= 2 && this.prScale > 0.6) { a.bad = 0; if (a.sinceUp <= 3) a.hold = 20; set(Math.max(0.6, this.prScale * 0.88)); } }
    else if (avg < 1 / 55) { a.bad = 0; if (++a.good >= 3 && this.prScale < 1 && !a.hold) { a.good = 0; a.sinceUp = 0; set(Math.min(1, this.prScale / 0.88)); } }
    else { a.good = 0; a.bad = 0; }
  }
  resize() {
    this.camera.aspect = innerWidth / innerHeight; this.camera.updateProjectionMatrix();
    // Whole-pixel buffers: the canvas, the composer and the TAA history all share one integer size.
    this.renderer.setSize(innerWidth, innerHeight); const D = this.renderer.getDrawingBufferSize(new THREE.Vector2()), W = D.x, H = D.y;
    this.composer.setPixelRatio(1); this.composer.setSize(W, H); this.bloom.setSize(innerWidth, innerHeight); this.scopeScissor();
    this.finish.uniforms.uTexel.value.set(1 / W, 1 / H); this.finish.uniforms.uAspect.value = innerWidth / innerHeight;
  }
  loadHDR(name) {
    if (!this.hdrCache[name]) this.hdrCache[name] = new Promise((res, rej) => this.hdr.load(`hdri/${name}.hdr`, t => { t.mapping = THREE.EquirectangularReflectionMapping; const d = t.image.data; if (d instanceof Float32Array) for (let i = 0; i < d.length; i++) if (!(d[i] < 900)) d[i] = d[i] > 0 ? 900 : 0; t.needsUpdate = true; res(t); }, undefined, rej));
    return this.hdrCache[name];
  }
  setGrade(i) { this.gradeI = Math.max(0, Math.min(GRADES.length - 1, i | 0)); this.applyGrade(); }
  applyGrade() { // tone mapping, exposure, fog and the finishing grade for the current hunt's light
    const g = GRADES[this.gradeI || 0], p = this.preset, U = this.finish.uniforms;
    this.renderer.toneMapping = TM[g.tm]; U.uSat.value = g.sat; U.uVib.value = g.vib; U.uCurve.value = g.curve; U.uCas.value = g.cas; U.uClar.value = g.clar;
    if (!p) return; const s = this.scene, hsl = {};
    const ng = g.tm !== 'agx' && p.ng || {}; // per-light adjustments for the colour-keeping tone mapping (dusk's orange and night's dark come out stronger)
    s.fog.color.set(p.fog).getHSL(hsl); s.fog.color.setHSL(hsl.h, Math.min(1, hsl.s * (ng.fogSat ?? g.fogSat)), hsl.l); s.fog.density = p.fogD * g.fog; this.baseFog = s.fog.density;
    this.sun.color.set(ng.sun ?? p.sun); this.gExp = g.exp * (ng.exp ?? 1); this.renderer.toneMappingExposure = p.exp * this.gExp * (this.brightness || 1);
  }
  async applyPreset(id) {
    const p = this.preset = PRESETS[id];
    const t = await this.loadHDR(p.hdri);
    const s = this.scene;
    s.background = t; s.environment = t; s.backgroundIntensity = p.bg; s.environmentIntensity = p.env;
    s.backgroundRotation.y = s.environmentRotation.y = p.bgRot;
    this.applyGrade();
    this.sun.intensity = p.sunI; this.hemi.intensity = p.hemi; /* the sun colour is set with the grade */
    const az = THREE.MathUtils.degToRad(p.sunAz), el = THREE.MathUtils.degToRad(p.sunEl);
    this.sunDir = new THREE.Vector3(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az));
    // night: the photo lights the scene, a drawn sky is what you see (the photo is grainy once brightened and has its own trees)
    this.nightSky.group.visible = !!p.drawnSky; if (p.drawnSky) { s.background = null; this.nightSky.set(this.sunDir); }
  }
  // The whole-map shadow, drawn on the next frame: grass is left out (too fine at 25 cm a texel) and the forest wall, which skips
  // the near shadow for speed, is put in. R: half the square it covers, centred on c.
  bakeFarShadow(root, c = new THREE.Vector3(0, 0, 220), R = 480) {
    const f = this.sunFar; f.castShadow = this.sun.castShadow;
    f.target.position.copy(c); f.position.copy(c).addScaledVector(this.sunDir, 950); f.target.updateMatrixWorld(); f.updateMatrixWorld();
    Object.assign(f.shadow.camera, { left: -R, right: R, top: R, bottom: -R, near: 20, far: 2000 }); f.shadow.camera.updateProjectionMatrix();
    this._farBake = root; f.shadow.needsUpdate = true;
  }
  // The near sun shadow follows what the player is looking at, sized to the view.
  updateShadow() {
    const s = this.sun, f = this.focus, size = this.shadowSize;
    const texel = (size * 2) / s.shadow.mapSize.x;
    const fx = Math.round(f.x / texel) * texel, fz = Math.round(f.z / texel) * texel;
    s.target.position.set(fx, f.y, fz); s.position.set(fx, f.y, fz).addScaledVector(this.sunDir, 140);
    const cam = s.shadow.camera;
    if (cam.right !== size) { Object.assign(cam, { left: -size, right: size, top: size, bottom: -size, near: 10, far: 260 }); cam.updateProjectionMatrix(); }
  }
  render(dt, t) { if (this.nightSky.group.visible) this.nightSky.update(this.camera, t, this.pr || 1, this.scene.fog); this.renderer.info.reset(); this.finish.uniforms.uTime.value = t; this.updateShadow();
    const bake = this._farBake, flip = []; if (bake) { this._farBake = null; bake.traverse(o => { if (!o.isMesh) return; const k = o.userData.kind || '', want = /grass|reed/i.test(k) ? false : /tree-wall|bamboo|bush/.test(k) ? true : o.castShadow; if (want !== o.castShadow) { flip.push(o); o.castShadow = want; } }); }
    this.taa.begin(); this.composer.render(dt); this.taa.end();
    for (const o of flip) o.castShadow = !o.castShadow; }
}
