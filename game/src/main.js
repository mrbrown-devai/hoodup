import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { initAudio, sfx, setMuted } from './audio.js';
import { nextQuestion } from './questions.js';
import { DIFF, genBoard, chainBoard, LIVE_NOTE } from './board.js';
import { Chain, CFG, recheck, bankMult, goalMult, modeIndex, MODES } from './chain.js';

const FILM = __DEV__ && /[?&]film=1/.test(location.search);
const $ = s => document.querySelector(s);
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const ease = x => { x = clamp(x); return x * x * (3 - 2 * x); };
const lerp = (a, b, k) => a + (b - a) * k;
function rng(seed) { let a = seed >>> 0; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const vrand = rng(77);

const Y = 0xFFD208, MINT = 0x48E083, RED = 0xFF4B3A, GOLD = 0xFFB800, TEAL = 0x35d6c0;
const DX = 1.92, DZ = 1.66, HR = 1.0;
let D = DIFF.normal, ROWS = D.rows, COLS = D.cols, MID = (D.cols - 1) / 2;

/* ---------------- renderer ---------------- */
const canvas = $('#gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(FILM ? 1 : Math.min(devicePixelRatio, 1.75));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
const neon = (c, k = 2.2) => new THREE.Color(c).multiplyScalar(k);
const FOGC = new THREE.Color(0x020705);
const scene = new THREE.Scene();
scene.background = FOGC;
scene.fog = new THREE.FogExp2(FOGC, 0.04);
const camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 220);
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(640, 360), 0.62, 0.55, 0.86);
composer.addPass(bloom);
const finalPass = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, uT: { value: 0 }, uFlash: { value: new THREE.Vector3(0, 0, 0) }, uVig: { value: 1 }, uGrain: { value: FILM ? .011 : .03 } },
  vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader: `uniform sampler2D tDiffuse;uniform float uT;uniform vec3 uFlash;uniform float uVig;uniform float uGrain;varying vec2 vUv;
  float h(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
  void main(){vec2 c=vUv-.5;float d=dot(c,c);vec2 o=c*d*.012;
   vec3 col=vec3(texture2D(tDiffuse,vUv+o).r,texture2D(tDiffuse,vUv).g,texture2D(tDiffuse,vUv-o).b);
   col*=mix(1.,smoothstep(.62,.08,d),.75*uVig);
   col+=uFlash*(.35+d*2.2);
   col+=(h(vUv*vec2(1920.,1080.)+fract(uT)*91.7)-.5)*uGrain;
   gl_FragColor=vec4(col,1.);}`
});
composer.addPass(finalPass);
composer.addPass(new OutputPass());
let VW = 1, VH = 1;
function resize() {
  const w = FILM ? 1600 : innerWidth, h = FILM ? 900 : innerHeight; VW = FILM ? 1920 : innerWidth; VH = FILM ? 1080 : innerHeight;
  renderer.setSize(w, h, false); composer.setSize(w, h);
  camera.aspect = w / h; camera.fov = w / h < 0.8 ? 58 : w / h < 1.3 ? 48 : 40; camera.updateProjectionMatrix();
}
addEventListener('resize', resize); resize();

/* ---------------- textures ---------------- */
function tex(w, h, draw) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; }
function hexPath(g, cx, cy, r) { g.beginPath(); for (let i = 0; i < 6; i++) { const a = Math.PI / 6 + i * Math.PI / 3; g[i ? 'lineTo' : 'moveTo'](cx + r * Math.cos(a), cy + r * Math.sin(a)); } g.closePath(); }
function padTex(kind, variant = 0) {
  return tex(256, 256, (g, w) => {
    const C = { fog: ['#050805', '#3d3405', '#6b5a08'], safe: ['#04140b', '#48E083', '#b9ffd6'], watch: ['#1c0503', '#FF4B3A', '#ffb0a6'], sanct: ['#1c1500', '#FFD208', '#fff3b0'], reach: ['#0c0b02', '#FFD208', '#fff3b0'], tech: ['#02161a', '#35d6c0', '#b8fff5'], n1: ['#0f1500', '#B9E62E', '#ecffb0'], n2: ['#1a0d00', '#FF9A1F', '#ffd9a8'], n3: ['#1c0704', '#FF6A3A', '#ffc0ae'], clear: ['#03100a', '#2f9a5c', '#7fd9a8'] }[kind];
    g.fillStyle = '#000'; g.fillRect(0, 0, w, w);
    const rg = g.createRadialGradient(128, 128, 8, 128, 128, 128); rg.addColorStop(0, kind === 'fog' ? '#0b0f08' : C[0]); rg.addColorStop(1, '#010201');
    hexPath(g, 128, 128, 124); g.fillStyle = rg; g.fill();
    g.save(); hexPath(g, 128, 128, 122); g.clip();
    if (kind === 'fog') {
      const r = rng(900 + variant * 31); g.font = '700 17px monospace'; g.textAlign = 'center';
      for (let y = 44; y < 240; y += 30) { g.fillStyle = `rgba(255,210,8,${0.16 + r() * 0.22})`; let s = ''; for (let i = 0; i < 8; i++) s += '0123456789abcdef'[Math.floor(r() * 16)]; g.fillText(s.slice(0, 4) + ' ' + s.slice(4), 128, y); }
    } else {
      g.strokeStyle = C[1]; g.globalAlpha = kind === 'clear' ? .3 : .55; g.lineWidth = 2.2;
      for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6 + .26; g.beginPath(); g.moveTo(128 + 22 * Math.cos(a), 128 + 22 * Math.sin(a)); const m = 70 + (i % 2) * 22; g.lineTo(128 + m * Math.cos(a), 128 + m * Math.sin(a)); g.lineTo(128 + 116 * Math.cos(a + (i % 2 ? .16 : -.16)), 128 + 116 * Math.sin(a + (i % 2 ? .16 : -.16))); g.stroke(); g.beginPath(); g.arc(128 + m * Math.cos(a), 128 + m * Math.sin(a), 3.4, 0, 7); g.fillStyle = C[2]; g.fill(); }
      g.globalAlpha = .9; hexPath(g, 128, 128, 30); g.lineWidth = 3; g.stroke();
    }
    g.restore(); g.globalAlpha = 1;
    hexPath(g, 128, 128, 119); g.lineWidth = kind === 'fog' ? 4 : 7; g.strokeStyle = kind === 'fog' ? 'rgba(255,210,8,.34)' : C[1]; g.stroke();
  });
}
const T = { n1: padTex('n1'), n2: padTex('n2'), n3: padTex('n3'), fog: [0, 1, 2, 3].map(v => padTex('fog', v)), safe: padTex('safe'), watch: padTex('watch'), sanct: padTex('sanct'), reach: padTex('reach'), tech: padTex('tech'), clear: padTex('clear') };
const glowTex = tex(128, 128, (g) => { const r = g.createRadialGradient(64, 64, 0, 64, 64, 64); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(.35, 'rgba(255,255,255,.35)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 128, 128); });
const mistTex = tex(256, 256, (g) => { const r = rng(11); for (let i = 0; i < 26; i++) { const x = 40 + r() * 176, y = 40 + r() * 176, s = 26 + r() * 50; const rg = g.createRadialGradient(x, y, 0, x, y, s); rg.addColorStop(0, 'rgba(255,255,255,.16)'); rg.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = rg; g.fillRect(0, 0, 256, 256); } });
const ledTex = tex(128, 512, (g, w, h) => { g.fillStyle = '#000'; g.fillRect(0, 0, w, h); const r = rng(5); for (let y = 8; y < h - 8; y += 21) { g.fillStyle = '#0d0d0d'; g.fillRect(10, y, w - 20, 16); g.fillStyle = '#FFD208'; g.fillRect(16, y + 6, 8 + r() * 46, 3); for (let i = 0; i < 3; i++) { const v = r(); g.fillStyle = v > .8 ? '#ffffff' : v > .35 ? '#FFD208' : '#3a3000'; g.fillRect(w - 40 + i * 9, y + 5, 5, 5); } } g.fillStyle = '#FFD208'; g.fillRect(3, 0, 2, h); g.fillRect(w - 5, 0, 2, h); });
const beamTex = tex(8, 256, (g, w, h) => { const r = g.createLinearGradient(0, 0, 0, h); r.addColorStop(0, 'rgba(255,255,255,0)'); r.addColorStop(.55, 'rgba(255,255,255,.35)'); r.addColorStop(1, 'rgba(255,255,255,1)'); g.fillStyle = r; g.fillRect(0, 0, w, h); });
const coneTex = tex(8, 128, (g, w, h) => { const r = g.createLinearGradient(0, 0, 0, h); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(1, 'rgba(255,255,255,.08)'); g.fillStyle = r; g.fillRect(0, 0, w, h); });
const gateTex = tex(64, 128, (g, w, h) => { g.clearRect(0, 0, w, h); for (let x = 4; x < w; x += 16) { const r = g.createLinearGradient(0, 0, 0, h); r.addColorStop(0, 'rgba(255,255,255,0)'); r.addColorStop(.5, 'rgba(255,255,255,1)'); r.addColorStop(1, 'rgba(255,255,255,.5)'); g.fillStyle = r; g.fillRect(x, 0, 5, h); } }); gateTex.wrapS = THREE.RepeatWrapping; gateTex.repeat.set(14, 1);
function textSprite(txt, color, size = 150, w = 256, bright = 1.2) {
  const t = tex(w, 256, (g) => { g.font = '700 ' + size + 'px "Space Grotesk",sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.shadowColor = color; g.shadowBlur = 26; g.fillStyle = color; g.fillText(txt, w / 2, 134); g.shadowBlur = 0; g.fillStyle = '#fff'; g.globalAlpha = .3; g.fillText(txt, w / 2, 134); });
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false, depthTest: false, fog: false, color: neon(0xffffff, bright) })); s.renderOrder = 20; s.scale.set(w / 256, 1, 1); return s;
}
const NUMCOL = ['#48E083', '#C9F03C', '#FF9A1F', '#FF4B3A', '#FF4B3A', '#FF4B3A', '#FF4B3A'];
const loader = new THREE.TextureLoader();
function img(id) { const t = loader.load(document.getElementById(id).src); t.colorSpace = THREE.SRGBColorSpace; return t; }
const TX = { gary: img('a-gary'), sit: img('a-sit') };

/* ---------------- world ---------------- */
scene.add(new THREE.AmbientLight(0x7fae98, 0.85));
const moon = new THREE.DirectionalLight(0x9fd8c0, 0.55); moon.position.set(-6, 12, 4); scene.add(moon);
const GOAL = new THREE.Vector3(0, 0, -(ROWS - 1) * DZ - 4.4), START = new THREE.Vector3(0, 0, DZ * 1.55);
const water = new THREE.Mesh(new THREE.PlaneGeometry(320, 320), new THREE.ShaderMaterial({
  uniforms: { uT: { value: 0 }, uCam: { value: new THREE.Vector3() }, uGoal: { value: GOAL }, uFog: { value: FOGC }, uP: { value: new THREE.Vector3() } },
  vertexShader: 'varying vec3 vW;void main(){vec4 w=modelMatrix*vec4(position,1.);vW=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}',
  fragmentShader: `uniform float uT;uniform vec3 uCam;uniform vec3 uGoal;uniform vec3 uFog;uniform vec3 uP;varying vec3 vW;
  float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
  float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
  float fbm(vec2 p){return n(p)*.55+n(p*2.1+3.7)*.3+n(p*4.3+9.1)*.15;}
  void main(){vec2 p=vW.xz;float r=fbm(p*.55+vec2(uT*.11,uT*.07));float r2=fbm(p*1.9-vec2(uT*.16,-uT*.05));
   vec3 col=vec3(.003,.011,.008)+vec3(.0,.02,.015)*r;
   float ahead=smoothstep(uGoal.z-1.,uGoal.z+3.,p.y);
   float streak=exp(-pow((p.x-uGoal.x+(r2-.5)*2.2)/(1.1+(p.y-uGoal.z)*.05),2.))*ahead*exp(-(p.y-uGoal.z)*.045);
   col+=vec3(1.,.80,.03)*streak*(.22+.9*r2*r2);
   float halo=exp(-length(p-uGoal.xz)*.22);col+=vec3(1.,.78,.02)*halo*.20*(.6+.6*r2);
   float pl=exp(-length(p-uP.xz)*.9);col+=vec3(.9,.85,.5)*pl*.06;
   col+=vec3(.5,.7,.6)*smoothstep(.70,.9,r*r2*2.)*.05;
   float d=length(vW-uCam);float f=1.-exp(-d*d*.04*.04);col=mix(col,uFog,f);
   gl_FragColor=vec4(col,1.);}`
}));
water.rotation.x = -Math.PI / 2; water.position.y = -0.05; scene.add(water);

const gBase = new THREE.CylinderGeometry(HR * .95, HR * .78, .26, 6);
const gTop = new THREE.CircleGeometry(HR * .95, 6); gTop.rotateX(-Math.PI / 2); gTop.rotateY(Math.PI / 6);
const gGlow = new THREE.PlaneGeometry(4.2, 4.2); gGlow.rotateX(-Math.PI / 2);
const mBase = new THREE.MeshStandardMaterial({ color: 0x18201b, roughness: .5, metalness: .45 });
const mk = (map, k) => new THREE.MeshBasicMaterial({ map, color: neon(0xffffff, k) });
const mTop = { safe: mk(T.safe, 1.9), watch: mk(T.watch, 2.2), sanct: mk(T.sanct, 1.7), reach: mk(T.reach, 1.8), tech: mk(T.tech, 1.8), clear: mk(T.clear, 1.3), fog: T.fog.map(t => mk(t, 1.5)) };
const glowMat = c => new THREE.MeshBasicMaterial({ map: glowTex, color: c, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, opacity: 0 });
const mWire = { dim: new THREE.MeshBasicMaterial({ color: neon(Y, .8) }), hot: new THREE.MeshBasicMaterial({ color: neon(MINT, 2.0) }) };
const gWire = new THREE.BoxGeometry(.2, .06, 1);
const gWall = new THREE.BoxGeometry(1.15, .36, .16), gWallTop = new THREE.BoxGeometry(1.15, .05, .18), mWall = new THREE.MeshStandardMaterial({ color: 0x0a100d, roughness: .6, metalness: .5 }), mWallTop = new THREE.MeshBasicMaterial({ color: neon(TEAL, 1.5) });
mTop.ghost = T.fog.map(t => mk(t, .42)); mTop.num = [mTop.safe, mk(T.n1, 1.8), mk(T.n2, 1.9), mk(T.n3, 2.0)];
const NUMGLOW = [MINT, 0xB9E62E, 0xFF9A1F, 0xFF6A3A];

const board = new THREE.Group(); scene.add(board);
let cells = [], cellAt = {}, pickables = [], goalMesh = null, wires = [], decor = [], walls = [], patrols = [], B = null;
const cellPos = (r, c) => new THREE.Vector3((c - MID + (r % 2 ? .5 : 0)) * DX, 0, -r * DZ);

const mBark = new THREE.MeshStandardMaterial({ color: 0x070b09, roughness: .9, metalness: .1 }), mRoot = new THREE.MeshStandardMaterial({ color: 0x1b2a22, roughness: .85, metalness: .1 });
function makeTree(h, s = 1) {
  const g = new THREE.Group();
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(.09 * s, .42 * s, h, 7), mBark); trunk.position.y = h / 2 - .2; g.add(trunk);
  for (let i = 0; i < 5; i++) { const a = i * 1.257 + vrand(); const root = new THREE.Mesh(new THREE.ConeGeometry(.16 * s, 1.5 * s, 5), mBark); root.position.set(Math.cos(a) * .5 * s, .35 * s, Math.sin(a) * .5 * s); root.rotation.z = Math.cos(a) * .75; root.rotation.x = -Math.sin(a) * .75; g.add(root); }
  const col = vrand() > .35 ? Y : TEAL;
  const strip = new THREE.Mesh(new THREE.BoxGeometry(.035, h * .5, .035), new THREE.MeshBasicMaterial({ color: neon(col, 2.0) })); strip.position.set(.2 * s, h * .42, .16 * s); g.add(strip);
  for (let i = 0; i < 2; i++) { const a = vrand() * 6.28, L = 1.2 + vrand() * 2.2, bx = Math.cos(a) * 1.3, bz = Math.sin(a) * 1.3, by = h * (.62 + i * .12) + .3; const pts = []; for (let j = 0; j <= 6; j++) pts.push(new THREE.Vector3(bx + Math.sin(j * .7) * .05, by - L * j / 6, bz));
    g.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0x1c2a22 })));
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(.055, 8, 6), new THREE.MeshBasicMaterial({ color: neon(col, 2.6) })); bulb.position.set(bx, by - L, bz); g.add(bulb); }
  return g;
}
function makeClump(R) {                       // mangrove wall piece that fills a gap in the maze
  const g = new THREE.Group(); const n = 2 + Math.floor(R() * 2);
  for (let i = 0; i < n; i++) { const h = .7 + R() * 1.5, a = R() * 6.28, d = R() * .45; const t = new THREE.Mesh(new THREE.CylinderGeometry(.1, .34 + R() * .2, h, 6), mRoot); t.position.set(Math.cos(a) * d, h / 2 - .15, Math.sin(a) * d); t.rotation.set((R() - .5) * .5, 0, (R() - .5) * .5); g.add(t); }
  for (let i = 0; i < 7; i++) { const a = i * .9 + R(); const root = new THREE.Mesh(new THREE.ConeGeometry(.11, 1.5, 5), mRoot); root.position.set(Math.cos(a) * .62, .22, Math.sin(a) * .62); root.rotation.z = Math.cos(a) * 1.05; root.rotation.x = -Math.sin(a) * 1.05; g.add(root); }
  const col = R() > .5 ? TEAL : Y; const lamp = new THREE.Mesh(new THREE.SphereGeometry(.06, 8, 6), new THREE.MeshBasicMaterial({ color: neon(col, 2.4) })); lamp.position.set((R() - .5) * .5, 1.0 + R() * .9, (R() - .5) * .5); g.add(lamp);
  if (R() > .62) { const m = new THREE.Mesh(new THREE.BoxGeometry(.5, 1.5, .4), new THREE.MeshStandardMaterial({ color: 0x080808, metalness: .8, roughness: .4, emissive: col, emissiveMap: ledTex, emissiveIntensity: 1.1 })); m.position.set((R() - .5) * .7, .35, (R() - .5) * .7); m.rotation.set((R() - .5) * .9, R() * 3, (R() - .5) * .9); g.add(m); }
  return g;
}
const scenery = new THREE.Group(); scene.add(scenery);
for (let i = 0; i < 80; i++) { const side = i % 2 ? 1 : -1; const t = makeTree(7 + vrand() * 9, 1 + vrand() * .8); t.position.set(side * (12.5 + vrand() * 26), 0, 9 - vrand() * 70); scenery.add(t); }
for (let i = 0; i < 9; i++) { const m = new THREE.Mesh(new THREE.BoxGeometry(1.1, 3.4, .8), new THREE.MeshStandardMaterial({ color: 0x080808, metalness: .8, roughness: .4, emissive: i % 3 ? TEAL : Y, emissiveMap: ledTex, emissiveIntensity: 1.3 })); const side = i % 2 ? 1 : -1; m.position.set(side * (11.5 + vrand() * 7), .5 + vrand() * .5, 3 - vrand() * 28); m.rotation.set((vrand() - .5) * .6, vrand() * 3, (vrand() - .5) * .9); scenery.add(m); }
const mists = []; for (let i = 0; i < 9; i++) { const m = new THREE.Mesh(new THREE.PlaneGeometry(26, 26).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: mistTex, color: i % 2 ? 0x8fe9d0 : 0xd8c860, transparent: true, opacity: .085, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })); m.position.set((vrand() - .5) * 26, .5 + vrand() * .5, 4 - i * 3.4); m.userData = { x: m.position.x, s: .12 + vrand() * .2, p: vrand() * 6 }; scene.add(m); mists.push(m); }

// FROG Mark 1 and its gate
const mark = new THREE.Group(); mark.position.copy(GOAL); scene.add(mark);
let gate;
{
  const plat = new THREE.Mesh(new THREE.CylinderGeometry(2.7, 2.4, .34, 6), mBase); plat.position.y = .02; mark.add(plat);
  const ptop = new THREE.Mesh(new THREE.CircleGeometry(2.7, 6).rotateX(-Math.PI / 2).rotateY(Math.PI / 6), mk(T.sanct, 1.8)); ptop.position.y = .2; mark.add(ptop); ptop.userData.goal = true; goalMesh = ptop;
  const rackMat = new THREE.MeshStandardMaterial({ color: 0x050505, metalness: .85, roughness: .32, emissive: Y, emissiveMap: ledTex, emissiveIntensity: 1.45 });
  [[-2.5, 8.4, -3.2, .22], [0, 10.6, -3.9, 0], [2.5, 8.4, -3.2, -.22]].forEach(([x, h, z, ry]) => { const r = new THREE.Mesh(new THREE.BoxGeometry(2.1, h, 1.5), rackMat); r.position.set(x, h / 2, z); r.rotation.y = ry; mark.add(r); const cap = new THREE.Mesh(new THREE.BoxGeometry(2.2, .12, 1.6), new THREE.MeshBasicMaterial({ color: neon(Y, 2.4) })); cap.position.set(x, h + .06, z); cap.rotation.y = ry; mark.add(cap); });
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(.35, 1.5, 70, 20, 1, true), new THREE.MeshBasicMaterial({ map: beamTex, color: Y, transparent: true, opacity: .5, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false })); beam.position.set(0, 45, -3.9); mark.add(beam); mark.userData.beam = beam;
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: Y, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: .3, fog: false })); halo.scale.set(26, 26, 1); halo.position.set(0, 7, -5); mark.add(halo); mark.userData.halo = halo;
  const pl = new THREE.PointLight(Y, 60, 34, 1.6); pl.position.set(0, 4.5, -.5); mark.add(pl);
  for (let i = 0; i < 6; i++) { const a = -1.1 + i * .44; const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(Math.sin(a) * 1.2, 2.2, -3), new THREE.Vector3(Math.sin(a) * 3.2, .5, -1 + Math.cos(a)), new THREE.Vector3(Math.sin(a) * 5.5, -.15, 2.5 + i * .3), new THREE.Vector3(Math.sin(a) * 7, -.6, 6)]); mark.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 20, .07, 6), new THREE.MeshStandardMaterial({ color: 0x0b0b0b, roughness: .5, metalness: .6 }))); }
  gate = new THREE.Mesh(new THREE.CylinderGeometry(3.25, 3.25, 2.6, 6, 1, true), new THREE.MeshBasicMaterial({ map: gateTex, color: neon(RED, 1.6), transparent: true, opacity: .8, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })); gate.position.y = 1.4; mark.add(gate);
}
const dock = new THREE.Group(); dock.position.copy(START); scene.add(dock);
{ const d = new THREE.Mesh(new THREE.CylinderGeometry(1.25, 1.05, .26, 6), mBase); dock.add(d); const t = new THREE.Mesh(new THREE.CircleGeometry(1.25, 6).rotateX(-Math.PI / 2).rotateY(Math.PI / 6), mTop.safe); t.position.y = .135; dock.add(t); }
const titleCam = (t, p, l) => { p.set(-4.2 + Math.sin(t * .12) * 1.2, 3.1, START.z + 6.5); l.set(1.6, 4.2, GOAL.z); };

function makeSwarm(gold) { const n = gold ? 26 : 14, pos = new Float32Array(n * 3); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); const p = new THREE.Points(g, new THREE.PointsMaterial({ map: glowTex, color: neon(gold ? 0xffc21a : 0xfff1a0, gold ? 2.8 : 2), size: gold ? .24 : .17, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })); p.userData.ph = Array.from({ length: n }, () => [vrand() * 6.28, vrand() * 6.28, .6 + vrand() * 1.6, .2 + vrand() * .32]); p.userData.k = 1; return p; }
function animSwarm(p, t) { const a = p.geometry.attributes.position, k = p.userData.k; p.userData.ph.forEach((h, i) => { a.setXYZ(i, Math.cos(t * h[2] + h[0]) * h[3] * 1.5 * k, Math.sin(t * h[2] * 1.7 + h[1]) * .22 * k, Math.sin(t * h[2] * .9 + h[1]) * h[3] * 1.5 * k); }); a.needsUpdate = true; }
const flies = (() => { const n = 460, pos = new Float32Array(n * 3), ph = []; for (let i = 0; i < n; i++) { pos[i * 3] = (vrand() - .5) * 64; pos[i * 3 + 1] = .3 + vrand() * 6; pos[i * 3 + 2] = 12 - vrand() * 70; ph.push(vrand() * 6.28); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); const p = new THREE.Points(g, new THREE.PointsMaterial({ map: glowTex, color: neon(0xd9c95a, 1.8), size: .12, transparent: true, opacity: .8, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })); p.userData = { base: pos.slice(), ph }; scene.add(p); return p; })();
function makeDrone(H = 4.0, R = 1.5) {
  const g = new THREE.Group();
  g.add(new THREE.Mesh(new THREE.SphereGeometry(.34, 16, 12), new THREE.MeshStandardMaterial({ color: 0x0b0b0b, metalness: .9, roughness: .3 })));
  const eye = new THREE.Mesh(new THREE.SphereGeometry(.15, 12, 10), new THREE.MeshBasicMaterial({ color: neon(RED, 3) })); eye.position.y = -.26; g.add(eye);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(.5, .025, 6, 28), new THREE.MeshBasicMaterial({ color: neon(RED, 2.4) })); ring.rotation.x = Math.PI / 2; g.add(ring); g.userData.ring = ring;
  const cone = new THREE.Mesh(new THREE.ConeGeometry(R, H, 28, 1, true), new THREE.MeshBasicMaterial({ map: coneTex, color: RED, transparent: true, opacity: .15, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false })); cone.position.y = -H / 2 - .2; g.add(cone); g.userData.cone = cone;
  const spot = new THREE.Mesh(new THREE.CircleGeometry(R, 28).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: glowTex, color: RED, transparent: true, opacity: .5, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })); spot.position.y = -H - .1; g.add(spot); g.userData.spot = spot;
  return g;
}
const drones = [0, 1, 2].map(i => { const d = makeDrone(); d.userData.i = i; scene.add(d); return d; });
const hunter = makeDrone(); hunter.visible = false; scene.add(hunter);
const hunterLight = new THREE.PointLight(RED, 0, 12, 1.5); scene.add(hunterLight);

// player, shield, fx
const player = new THREE.Sprite(new THREE.SpriteMaterial({ map: TX.gary, transparent: true, alphaTest: .08, color: 0xd8d8d8 }));
player.center.set(.52, .02); const PH = 1.95; player.scale.set(PH * .602, PH, 1); scene.add(player);
const pShadow = new THREE.Mesh(new THREE.CircleGeometry(.5, 20).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: .55, depthWrite: false })); scene.add(pShadow);
const pLight = new THREE.PointLight(0xfff0b0, 5, 7, 1.6); scene.add(pLight);
const bubble = new THREE.Mesh(new THREE.IcosahedronGeometry(1.02, 1), new THREE.MeshBasicMaterial({ color: neon(Y, 1.25), wireframe: true, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false })); scene.add(bubble);
const bubbleIn = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: Y, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0, toneMapped: false })); scene.add(bubbleIn);
const ringGeo = new THREE.RingGeometry(.82, 1.0, 6).rotateX(-Math.PI / 2).rotateY(Math.PI / 6);
const fx = [];
function ripple(pos, color, dur = .7, s0 = .6, s1 = 2.4, bright = 1.15) { const m = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: neon(color, bright), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })); m.position.copy(pos); m.position.y = .2; scene.add(m); fx.push({ m, t: 0, dur, s0, s1 }); }
function orb(from, toFn, color, dur, done) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: neon(color, 2.6), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })); s.scale.set(1.1, 1.1, 1); s.position.copy(from); scene.add(s); fx.push({ m: s, t: 0, dur, orb: true, from: from.clone(), toFn, done }); }
function floatText(txt, pos, color, w = 768) { const s = textSprite(txt, color, 66, w); s.scale.set(w / 256 * 1.2, 1.2, 1); s.position.copy(pos).setY(2.3); scene.add(s); fx.push({ m: s, t: 0, dur: 1.5, float: true }); }
const shardGeo = new THREE.OctahedronGeometry(.3), shardMat = new THREE.MeshBasicMaterial({ color: neon(Y, 2.4) });

/* ---------------- game state ---------------- */
const G = { t: 0, phase: 'title', diff: 'normal', bal: 1000, stake: 50, jackpot: 48210, season: 0, runs: 0, cur: null, pos: START.clone(), hop: null, maxRow: -1, bonus: 0, boost: 0, shields: 0, shieldVis: 0, bubbleKick: 0, shards: 0, flash: new THREE.Vector3(), shake: 0, pending: null, seed: 20261120, qi: 0, camMode: 'follow', introT: 0, hunterT: -1, lockInput: false, warpT: -1, gateK: 1, holdT: -1 };
window.G = G;
try { const s = JSON.parse(localStorage.getItem('hoodup2') || 'null'); if (s && !FILM) { G.bal = s.bal; G.season = s.season; G.runs = s.runs; if (DIFF[s.diff]) G.diff = s.diff; } } catch (e) { }
function save() { try { localStorage.setItem('hoodup2', JSON.stringify({ bal: G.bal, season: G.season, runs: G.runs, diff: G.diff })); } catch (e) { } }
let LIVE = false;                               // true once the contract is known: every marsh is then played onchain with Zama FHE
const ON = () => LIVE;
const MI = () => modeIndex(G.diff);
const padOf = c => c.r * COLS + c.c;
const cellOfPad = p => cellAt[Math.floor(p / COLS) + ',' + (p % COLS)];
const progress = () => !B ? 0 : ON() ? Math.min(1, (bankMult(MI(), G.risked || 0) - 100) / (MODES[MI()].cap - 100)) : Math.min(1, G.opened / (B.par + 5));
const markPays = (n = G.shards) => ON() ? goalMult(MI(), n) / 100 : D.goal * (.5 + .5 * n / D.shards) + G.boost;
const mult = () => ON() ? (G.cur === 'M' ? goalMult(MI(), G.shards) : bankMult(MI(), G.risked || 0)) / 100 : G.cur === 'M' ? markPays() : 1 + (D.goal * .45 - 1) * Math.pow(progress(), 1.15) + G.boost;
const payout = () => ON() ? Math.floor(G.stake * Math.round(mult() * 100) / 100) : Math.floor(G.stake * mult()) + G.bonus;
const fmt = n => Math.floor(n).toLocaleString('en-US');
function hx(n) { let s = ''; let a = (n * 2654435761) >>> 0; for (let i = 0; i < 4; i++) { s += '0123456789abcdef'[a & 15]; a >>>= 4; } return s; }
function log(txt, cls = '') { const el = document.createElement('div'); el.className = cls; el.textContent = '> ' + txt; const c = $('#log'); c.appendChild(el); while (c.children.length > 5) c.removeChild(c.firstChild); }
const gateOpen = () => G.shards >= D.shards;
const CH = { connected: false, sess: null, busy: false, bal: null, stage: null, stageAt: 0, toastAt: 0, profile: null, last: null };
try { const r = new URLSearchParams(location.search).get('ref'); if (r && /^[A-Za-z0-9_]{3,16}$/.test(r)) localStorage.setItem('hoodup-ref', r); } catch (e) { }
function toast(msg) { const e = $('#toast'); e.textContent = msg; e.classList.add('on'); CH.toastAt = performance.now(); }
function chainFail(e, what) { console.error(e); CH.busy = false; CH.stage = null; const m = (e && (e.shortMessage || e.reason || e.message)) || String(e); toast(what + ': ' + m.slice(0, 160)); ui(); }
Chain.onStage = s => { CH.stage = s; CH.stageAt = performance.now(); ui(); };
function reachable() {
  if (G.phase !== 'run' || G.hop || G.lockInput) return [];
  if (G.cur === 'S') return B.starts.map(k => cellAt[k]);
  if (G.cur === 'M' || !G.cur) return [];
  return G.cur.links.filter(n => n.known !== 'watch');
}
const atGoalCell = () => G.cur && G.cur !== 'S' && G.cur !== 'M' && B.goals.includes(G.cur.k);
const canGoal = () => G.phase === 'run' && !G.hop && !G.lockInput && atGoalCell();

function setDiff(key) { G.diff = key; D = DIFF[key]; ROWS = D.rows; COLS = D.cols; MID = (COLS - 1) / 2; GOAL.set(0, 0, -(ROWS - 1) * DZ - 4.4); mark.position.copy(GOAL); }
const ICON = { shard: Y, beacon: TEAL, warp: TEAL, mystery: Y };
function buildBoard() {
  while (board.children.length) board.remove(board.children[0]);
  patrols.forEach(p => { scene.remove(p.obj); scene.remove(p.next); }); patrols = [];
  cells = []; cellAt = {}; pickables = []; wires = []; decor = [];
  const R = rng(G.seed + 5);
  B.cells.forEach(k => {
    const [r, c] = k.split(',').map(Number), p = cellPos(r, c);
    const g = new THREE.Group(); g.position.copy(p); g.scale.setScalar(.78); g.position.y = -.1; const ex = new THREE.Group(); ex.visible = false; g.add(ex);
    const base = new THREE.Mesh(gBase, mBase); g.add(base);
    const top = new THREE.Mesh(gTop, mTop.ghost[(r * 3 + c) % 4]); top.position.y = .135; g.add(top);
    const glow = new THREE.Mesh(gGlow, glowMat(Y)); glow.position.y = -.02; g.add(glow);
    board.add(g);
    const cell = { r, c, k, p, g, top, glow, watch: B.watch.has(k), type: B.special[k] || 'norm', swarm: B.swarm[k] || null, seen: false, visited: false, revealed: false, known: null, used: false, asked: false, flag: false, pop: 0, appear: 1, ex, links: [] };
    top.userData.cell = cell; pickables.push(top);
    if (cell.type === 'sanct') {
      const z = new THREE.Sprite(new THREE.SpriteMaterial({ map: TX.sit, transparent: true, alphaTest: .08, color: 0xe6e6e6 })); z.center.set(.36, .04); z.scale.set(1.75 * 1.49, 1.75, 1); z.position.set(-.1, .12, -.3); ex.add(z); cell.zf = z;
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: GOLD, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: .16 })); halo.scale.set(4.4, 4.4, 1); halo.position.set(0, 1.2, -.4); ex.add(halo);
    } else if (cell.type === 'shard') { const m = new THREE.Mesh(shardGeo, shardMat); m.position.y = 1.05; ex.add(m); cell.icon = m; }
    else if (cell.type === 'beacon') { const m = new THREE.Group(); const mast = new THREE.Mesh(new THREE.CylinderGeometry(.03, .06, 1.1, 6), mBark); mast.position.y = .65; m.add(mast); const tip = new THREE.Mesh(new THREE.SphereGeometry(.13, 10, 8), new THREE.MeshBasicMaterial({ color: neon(TEAL, 2.8) })); tip.position.y = 1.25; m.add(tip); const rg = new THREE.Mesh(new THREE.TorusGeometry(.42, .02, 6, 28).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: neon(TEAL, 2.2), transparent: true })); rg.position.y = 1.25; m.add(rg); m.userData.rg = rg; ex.add(m); cell.icon = m; }
    else if (cell.type === 'warp') { const m = new THREE.Mesh(new THREE.TorusGeometry(.5, .05, 8, 30), new THREE.MeshBasicMaterial({ color: neon(TEAL, 2.4) })); m.position.y = .85; ex.add(m); cell.icon = m; const core = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: neon(TEAL, 1.6), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: .7 })); core.scale.set(1.2, 1.2, 1); core.position.y = .85; ex.add(core); }
    else if (cell.type === 'mystery') { const s = textSprite('?', '#FFD208', 170); s.position.y = 1.05; ex.add(s); cell.icon = s; }
    if (cell.swarm) { cell.swarmObj = makeSwarm(cell.swarm === 'gold'); cell.swarmObj.position.y = .95; ex.add(cell.swarmObj); }
    cells.push(cell); cellAt[k] = cell;
  });
  B.edges.forEach(e => { const [a, b] = e.split('|').map(k => cellAt[k]); a.links.push(b); b.links.push(a); });
  walls = [];
  const clumpAt = (r, c) => { const g = makeClump(R); g.position.copy(cellPos(r, c)); g.rotation.y = R() * 6; board.add(g); decor.push(g); };
  B.holes.forEach(k => { const [r, c] = k.split(',').map(Number); clumpAt(r, c); });
  for (let r = 0; r < ROWS; r++) { clumpAt(r, -1); clumpAt(r, COLS - (r % 2 ? 1 : 0)); }
  B.patrols.forEach(path => {
    const obj = makeDrone(3.0, 1.2); obj.scale.setScalar(.72); obj.userData.cone.material.opacity = .22; scene.add(obj);
    const next = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: neon(RED, 1.8), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })); next.position.y = .2; scene.add(next);
    const pc = path.map(k => cellAt[k]); const pt = { path: pc, i: 0, dir: 1, obj, next, from: pc[1].p.clone(), to: pc[1].p.clone(), t: 1 }; obj.position.copy(pc[1].p).setY(2.5); patrols.push(pt);
  });
  cells.forEach(c => { c.seen = true; c.appear = 1; c.ex.visible = true; c.top.material = mTop.fog[(c.r * 3 + c.c) % 4]; c.g.scale.setScalar(1); c.g.position.y = 0; c.ph = R() * 6.28; });
  G.gateK = 0;
}
function see(cell) { if (cell.seen) return; cell.seen = true; cell.appear = 0; cell.ex.visible = true; cell.top.material = mTop.fog[0]; decor.forEach(d => { if (!d.visible && d.position.distanceToSquared(cell.p) < 11) d.visible = true; }); }
function patrolNextIdx(p) { let d = p.dir, n = p.i + d; if (n < 0 || n >= p.path.length) { d = -d; n = p.i + d; } return [n, d]; }

function newRun(diffKey) {
  if (diffKey) setDiff(diffKey); else setDiff(G.diff);
  G.seed += 1013; B = ON() ? chainBoard(D, null) : genBoard(G.seed, D); buildBoard();
  G.cur = 'S'; G.pos.copy(START); G.hop = null; G.maxRow = -1; G.opened = 0; G.risked = 0; G.runToken = (G.runToken || 0) + 1; G.bonus = 0; G.boost = 0; G.shields = D.shield; G.shieldVis = D.shield; G.shards = 0; G.pending = null; G.hunterT = -1; hunter.visible = false; hunterLight.intensity = 0; G.lockInput = false; G.warpT = -1;
  $('#log').innerHTML = ''; log('new marsh: ' + D.name);
  if (ON()) { log('this marsh is encrypted onchain when you seal'); $('#r-verify').innerHTML = ''; }
  else { log('draw encrypted Watchers'); log('map sealed 0x' + hx(G.seed) + '…' + hx(G.seed + 9), 'y'); }
}
function sealStake() {
  if (G.bal < G.stake) G.bal = 1000;
  G.bal -= G.stake; G.phase = 'run'; G.runs++; save();
  log('stake sealed 0x' + hx(G.stake * 977 + G.runs) + '…' + hx(G.runs + 3), 'y'); sfx('seal'); ui();
}
function hopTo(target) {
  if (G.hop || G.phase !== 'run') return;
  const to = target === 'M' ? GOAL.clone().setY(.2) : target.p.clone();
  G.hop = { from: G.pos.clone(), to, t: 0, dur: .46, target, back: false };
  sfx('hop'); log(target === 'M' ? 'hop to FROG Mark 1' : 'hop to ' + 'ABCDEFGHIJKL'[target.r] + (target.c + 1)); ui();
}
function land() {
  const h = G.hop; const tg = h.target; G.hop = null; ripple(G.pos, 0xffffff, .6, .5, 1.9);
  if (h.back) { ui(); return; }
  if (tg === 'M' && ON()) { G.lockInput = true; log('plug-in sent to Sepolia'); ui(); Chain.plugIn().then(() => { G.lockInput = false; G.cur = 'M'; arrive(); }).catch(e => { G.lockInput = false; chainFail(e, 'Plug-in failed'); }); return; }
  if (tg === 'M') { G.cur = 'M'; return arrive(); }
  if (tg.visited) { markWire(G.cur, tg); G.cur = tg; afterMove(); ui(); drawMap(); return; }      // known ground: no question to ask
  G.lockInput = true; G.pending = { cell: tg, t: 0, chain: ON() }; log('watched? asked on ciphertext'); sfx('scan');
  if (ON()) { ui(); Chain.hop(padOf(tg)).then(r => applyHop(tg, r)).catch(e => { G.pending = null; G.lockInput = false; tg.top.material = mTop.fog[0]; const prev = G.cur; G.hop = { from: G.pos.clone(), to: prev === 'S' ? START.clone() : prev.p.clone(), t: 0, dur: .5, target: prev, back: true }; chainFail(e, 'Hop failed. Reload the page to resume the run'); }); }
}
function applyHop(cell, r) { cell.watch = r.watcher; cell.chainCount = r.count; G.pending = null; log('result decrypted, proof sent to the contract', 'y'); resolve(cell); }
function markWire(a, b) { const w = wires.find(w => (w.a === a && w.b === b) || (w.a === b && w.b === a)); if (w && !w.hot) { w.hot = true; w.m.material = mWire.hot; } }
function visit(cell, silent) {
  const first = !cell.visited; if (first) { G.opened++; if (cell.r > 0 && cell.type === 'norm' && !B.goals.includes(cell.k)) G.risked++; } cell.visited = true; cell.revealed = true; cell.known = 'safe'; see(cell); cell.pop = 1;
  cell.count = ON() ? (cell.chainCount || 0) : cell.links.filter(n => n.watch).length;
  cell.links.forEach(l => { see(l); l.links.forEach(see); });
  const ni = Math.min(3, cell.count), tp = cell.type === 'sanct' ? mTop.sanct : (cell.type === 'beacon' || cell.type === 'warp') ? mTop.tech : mTop.num[ni];
  cell.top.material = tp; cell.glow.material.color.set(cell.type === 'sanct' ? GOLD : (cell.type === 'beacon' || cell.type === 'warp') ? TEAL : NUMGLOW[ni]); cell.glow.material.opacity = .3;
  if (!cell.num) { cell.num = textSprite(String(cell.count), NUMCOL[cell.count]); cell.num.scale.set(1.15, 1.15, 1); cell.num.position.set(0, 2.55, 0); cell.g.add(cell.num); }
  if (cell.r > G.maxRow) G.maxRow = cell.r;
  if (!silent && first) { log('opened: safe, ' + cell.count + ' Watcher' + (cell.count === 1 ? '' : 's') + ' touching it', 'g'); sfx('num', cell.count); ripple(cell.p, NUMGLOW[Math.min(3, cell.count)], .8, .9, 2.6); }
  return first;
}
function burn(cell, why) {                    // a shield takes a hit
  G.shields--; G.shieldVis = G.shields; G.bubbleKick = -1; log(why + ', shield burned', 'r'); sfx('shield');
  for (let i = 0; i < 3; i++) ripple(G.pos, Y, .5 + i * .18, .6, 3 + i, 1.6);
}
function resolve(cell) {
  G.lockInput = false; const prev = G.cur;
  if (cell.watch) {
    cell.revealed = true; cell.known = 'watch'; see(cell); cell.top.material = mTop.watch; cell.glow.material.color.set(RED); cell.glow.material.opacity = .42; cell.pop = 1;
    if (cell.swarmObj) { cell.ex.remove(cell.swarmObj); cell.swarmObj = null; }
    G.hunterT = 0; hunter.position.set(cell.p.x, 9, cell.p.z); hunter.visible = true; G.flash.set(.36, .05, .03); G.shake = 1; sfx('alarm');
    if (G.shields > 0) { burn(cell, 'opened: watched');
      const back = prev === 'S' ? START.clone() : prev.p.clone(); G.hop = { from: G.pos.clone(), to: back, t: 0, dur: .5, target: prev, back: true }; stepPatrols();
    } else { log('opened: watched. exposed.', 'r'); G.cur = cell; endRun('exposed'); }
    ui(); return;
  }
  markWire(prev, cell); G.cur = cell; const first = visit(cell);
  if (cell.swarm) takeSwarm(cell);
  if (afterMove()) { ui(); return; }
  if (first) special(cell);
  ui(); drawMap();
}
function afterMove() { stepPatrols(); return G.phase === 'over'; }      // true when the run just ended
function stepPatrols() {
  patrols.forEach(p => { const [n, d] = patrolNextIdx(p); p.i = n; p.dir = d; const [n2] = patrolNextIdx(p); p.from.copy(p.obj.position); p.to.copy(p.path[n2].p); p.t = 0; });
  const hit = patrols.find(p => G.cur && G.cur !== 'S' && G.cur !== 'M' && p.path[p.i] === G.cur);
  if (hit && G.phase === 'run') { G.flash.set(.36, .05, .03); G.shake = 1; sfx('alarm'); if (G.shields > 0) burn(G.cur, 'patrol saw you'); else { log('patrol saw you. exposed.', 'r'); endRun('exposed'); } }
}
function takeSwarm(cell) {
  const gold = cell.swarm === 'gold', v = gold ? 60 : 15; cell.swarm = null; G.bonus += v;
  if (cell.swarmObj) { const o = cell.swarmObj; cell.swarmObj = null; fx.push({ m: o, t: 0, dur: .55, swarm: true, parent: cell.ex }); }
  flyer('+' + v, cell.p, '#bonus', gold ? '#FFC21A' : '#fff1a0'); floatText('+' + v + ' mosquitos', cell.p, gold ? '#FFC21A' : '#fff1a0'); sfx('bug'); log((gold ? 'golden swarm' : 'mosquito swarm') + ': +' + v, 'y');
}
function special(cell) {
  if (cell.type === 'sanct' && !cell.asked) { cell.asked = true; setTimeoutSim(.35, () => ask(cell)); }
  else if (cell.type === 'shard' && !cell.used) {
    cell.used = true; G.shards++; if (cell.icon) { const m = cell.icon; cell.icon = null; fx.push({ m, t: 0, dur: .8, rise: true, parent: cell.ex }); }
    flyer('◆', cell.p, '#shards', '#FFD208'); floatText('KEY SHARD ' + G.shards + '/' + D.shards, cell.p, '#FFD208'); sfx('good'); log('key shard ' + G.shards + ' of ' + D.shards + ': FROG Mark 1 now pays x' + markPays().toFixed(2), 'y'); pulse('#m1pay');
    if (gateOpen()) { setTimeoutSim(.6, () => { log('all key shards: FROG Mark 1 at full power', 'g'); floatText('FULL POWER', G.pos, '#48E083'); sfx('win'); }); }
  }
  else if (cell.type === 'beacon' && !cell.used) {
    cell.used = true; let n = 0; const opts = cell.links.filter(c => !c.revealed && !c.known);
    if (opts.length) { const c = opts[Math.floor(rng(G.seed + cell.r * 17 + cell.c)() * opts.length)]; n = 1; c.pop = 1; if (c.watch) { c.known = 'watch'; c.top.material = mTop.watch; c.glow.material.color.set(RED); c.glow.material.opacity = .34; } else { c.known = 'safe'; c.top.material = mTop.clear; } ripple(c.p, TEAL, .9, .6, 2.2, 1.9); }
    ripple(cell.p, TEAL, .9, .8, 3.2, 1.7);
    floatText(n ? '1 PAD DECRYPTED' : 'NOTHING LEFT TO DECRYPT', cell.p, '#7FE7DA'); sfx('sanct'); log(n ? 'beacon: 1 nearby pad decrypted in public' : 'beacon: nothing left to decrypt', 'g'); if (cell.icon) { cell.ex.remove(cell.icon); cell.icon = null; }
  }
  else if (cell.type === 'warp') { if (!cell.told) { cell.told = true; floatText('DATA TUNNEL', cell.p, '#7FE7DA'); log('data tunnel found: use it or walk on', 'y'); } }
  else if (cell.type === 'mystery_never') {
    const other = null; if (!other || G.warpT >= 0) return;
    G.lockInput = true; G.warpT = 0; G.warpTo = other; sfx('seal'); log('data tunnel to ' + 'ABCDEFGHIJKL'[other.r] + (other.c + 1), 'y'); ripple(cell.p, TEAL, .6, .5, 2.6, 1.8);
  }
  else if (cell.type === 'mystery' && !cell.used) {
    cell.used = true; if (cell.icon) { cell.ex.remove(cell.icon); cell.icon = null; }
    const r = rng(G.seed + cell.r * 31 + cell.c)(); let msg, col = '#FFD208';
    if (r < .4) { G.bonus += 40; msg = '+40 mosquitos'; flyer('+40', cell.p, '#bonus', '#fff1a0'); sfx('bug'); }
    else if (r < .65) { G.boost += .5; msg = 'MULTIPLIER +0.5'; flyer('x+0.5', cell.p, '#mult', '#FFD208'); sfx('good'); }
    else if (r < .8 && G.shields < 1) { G.shields = 1; msg = 'FREE SHIELD'; shieldOrb(cell.p.clone().setY(1.4)); }
    else if (r < .8) { G.bonus += 40; msg = '+40 mosquitos'; flyer('+40', cell.p, '#bonus', '#fff1a0'); sfx('bug'); }
    else if (D.leak) { const lost = Math.floor(G.bonus / 2); G.bonus -= lost; msg = 'LEAK: -' + lost + ' mosquitos'; col = '#FF4B3A'; G.flash.set(.25, .04, .03); sfx('bad'); }
    else { G.bonus += 20; msg = '+20 mosquitos'; flyer('+20', cell.p, '#bonus', '#fff1a0'); sfx('bug'); }
    floatText(msg, cell.p, col); log('mystery pad: ' + msg.toLowerCase(), col === '#FF4B3A' ? 'r' : 'y');
  }
}
function hold() {                              // skip a beat: the patrols move, you do not
  if (G.phase !== 'run' || G.hop || G.lockInput || !G.cur || G.cur === 'S' || G.cur === 'M' || !patrols.length) return;
  log('hold one beat'); sfx('tick'); G.holdT = 0; afterMove(); ui(); drawMap();
}
function useWarp() {
  const cell = G.cur; if (G.phase !== 'run' || G.hop || G.lockInput || !cell || cell === 'S' || cell === 'M' || cell.type !== 'warp' || G.warpT >= 0) return;
  const other = cellAt[B.warp[cell.k]]; if (!other) return;
  G.lockInput = true; G.warpT = 0; G.warpTo = other; sfx('seal'); log('data tunnel to ' + 'ABCDEFGHIJKL'[other.r] + (other.c + 1), 'y'); ripple(cell.p, TEAL, .6, .5, 2.6, 1.8); ui();
}
function shieldOrb(from) { orb(from, () => tmp2.copy(G.pos).setY(1.1), Y, .6, () => { G.shieldVis = G.shields; G.bubbleKick = 1; sfx('shield'); for (let i = 0; i < 2; i++) ripple(G.pos, Y, .6 + i * .2, .5, 2.6 + i, 1.6); pulse('#sh'); ui(); }); }
function ask(cell) {
  if (G.phase !== 'run') return;
  G.phase = 'question'; const q = nextQuestion(); G.q = q; G.qCell = cell; G.qWon = false;
  $('#q-title').textContent = q.q; const box = $('#q-ans'); box.innerHTML = '';
  q.a.forEach((a, i) => { const b = document.createElement('button'); b.className = 'ans'; b.innerHTML = '<span>' + 'ABC'[i] + '</span>' + a; b.onclick = () => answer(i); box.appendChild(b); });
  $('#q-why').textContent = ''; $('#q-go').style.display = 'none'; show('#question', true); sfx('sanct'); ui();
}
function answer(i) {
  const q = G.q; if (!q || q.done) return; q.done = true; const ok = i === q.ok;
  [...$('#q-ans').children].forEach((b, j) => { b.disabled = true; if (j === q.ok) b.classList.add('ok'); else if (j === i) b.classList.add('no'); });
  const had = G.shields >= 1;
  if (ON()) { G.shields = 1; G.qWon = had ? false : 'shield'; log(had ? 'sanctuary: your shield is already up' : 'sanctuary: ZFROG gives you a shield', 'g'); sfx(ok ? 'good' : 'bad'); Chain.lesson(ok); if (ok) log('right answer: +50 Pond XP', 'g'); }
  else if (ok) { G.shields = 1; G.bonus += 25; G.qWon = had ? 'bonus' : 'shield'; log(had ? 'lesson answered: bonus +25 (shield already up)' : 'lesson answered: shield +1, bonus +25', 'g'); sfx('good'); } else { log('lesson missed', 'r'); sfx('bad'); }
  if (ON()) $('#q-why').textContent = (ok ? 'Right, +50 Pond XP. ' : 'Not quite. ') + q.why + (had ? '' : ' The sanctuary shields you either way.');
  else $('#q-why').textContent = (ok ? (had ? 'Right. You already carry a shield, so this one pays 25 mosquitos. ' : 'Right. ') : 'Not quite. ') + q.why; $('#q-go').style.display = 'block';
}
function closeQ() {
  if (G.q) G.q.done = false; show('#question', false); G.phase = 'run';
  if (G.qWon && G.qCell) { const c = G.qCell; if (G.qWon === 'shield') { shieldOrb(c.p.clone().add(tmp2.set(-.25, 1.5, -.3))); floatText('SHIELD +1', c.p, '#FFD208'); } else floatText('+25 mosquitos', c.p, '#fff1a0'); if (!ON()) flyer('+25', c.p, '#bonus', '#fff1a0'); G.qWon = false; }
  ui();
}
function bank() { if (G.phase !== 'run' || G.maxRow < 0 || G.hop || G.lockInput) return;
  if (ON()) { G.lockInput = true; log('bank sent to Sepolia'); ui(); Chain.bank().then(() => { G.lockInput = false; endRun('banked'); }).catch(e => { G.lockInput = false; chainFail(e, 'Bank failed'); }); return; }
  endRun('banked'); }
function arrive() { G.flash.set(.6, .5, .1); sfx('win'); log('plugged into FROG Mark 1', 'y'); endRun('arrived'); }
function endRun(kind) {
  G.phase = 'over'; G.result = kind; const pay = kind === 'exposed' ? 0 : payout();
  let jack = 0; if (kind === 'arrived' && !ON()) { const rr = rng((G.seed ^ 0x9e3779b9) >>> 0); rr(); rr(); const r = rr(); if (r < D.jack) { jack = G.jackpot; G.jackpot = 20000; } }
  if (ON()) { CH.last = { kind, pay, marsh: D.name }; setTimeoutSim(9, () => Chain.profile().then(p => { CH.profile = p; ui(); }).catch(() => { })); if (CH.bal !== null) CH.bal += pay; G.season += pay; save(); setTimeoutSim(6, () => Chain.balance().then(v => { if (v !== null) { CH.bal = v; ui(); } }).catch(() => { })); } else { G.jackpot += Math.floor(G.stake * .1); G.bal += pay + jack; G.season += pay + jack; save(); }
  if (kind !== 'exposed') { log('payout computed on ciphertext'); log('decrypted for the player only', 'g'); if (kind === 'banked') sfx('bank'); }
  if (ON()) openMarsh(); else cells.forEach(c => { c.openAt = G.t + .5 + c.r * .1; });
  decor.forEach(d => d.visible = true); wires.forEach(w => w.m.visible = true); walls.forEach(w => w.g.visible = true);
  setTimeoutSim(kind === 'exposed' ? 1.5 : 1.2, () => {
    $('#r-kicker').textContent = kind === 'exposed' ? 'Run over' : kind === 'banked' ? 'Banked' : 'Plugged into FROG Mark 1';
    $('#r-title').textContent = kind === 'exposed' ? 'Exposed.' : '+' + fmt(pay) + ' mosquitos';
    if (ON()) $('#r-sub').textContent = kind === 'exposed' ? 'A Watcher saw you. Your sealed stake is gone.' : 'Sealed stake × ' + mult().toFixed(2) + ', paid into your encrypted balance on Sepolia. Only you can read it.';
    else $('#r-sub').textContent = kind === 'exposed' ? 'A Watcher saw you. Your sealed stake of ' + G.stake + ' is gone. The marsh is now open: check every Watcher.' : (kind === 'arrived' ? (jack ? 'Jackpot draw: you won ' + fmt(jack) + ' more. ' : 'Jackpot draw: not this time. ') : '') + 'Sealed stake × ' + mult().toFixed(2) + ' + ' + G.bonus + ' bonus, decrypted for you alone. The marsh is now open for anyone to verify.';
    $('#result').className = 'modal ' + kind; show('#result', true); ui();
  });
  ui(); drawMap();
}
// Onchain: once the run is over, decrypt the whole marsh, post it with its proof, and recheck the run.
// Every line states only what was actually checked. Built with DOM nodes: nothing from outside is parsed as HTML.
function openMarsh() {
  const box = $('#r-verify'), token = G.runToken, mi = MI();
  const line = (state, txt) => { const d = document.createElement('div'); d.className = 'v ' + state; d.textContent = txt; box.appendChild(d); };
  box.textContent = ''; line('wait', 'Opening the marsh with its KMS proof. This takes about 20 seconds: the proof appears here.'); proofLink(box, Chain.runId, 0);
  const shown = cells.filter(c => c.visited).map(c => ({ pad: padOf(c), count: c.count }));
  Chain.reveal().then(v => {
    if (token !== G.runToken) return;                       // the player already started another run
    const chk = recheck(mi, v.mask, v.opened, v.exposed, v.free); const W = new Set(chk.list);
    // What this screen showed during the run must be exactly what the chain recorded.
    const same = shown.length === v.opened.length && shown.every(s => v.opened.some(o => o.pad === s.pad && o.count === s.count));
    cells.forEach(c => { c.watch = W.has(padOf(c)); c.openAt = G.t + .2 + c.r * .1; });
    box.textContent = '';
    if (v.proven) line('ok', 'Marsh decrypted, KMS signatures checked: ' + chk.count + ' Watcher' + (chk.count === 1 ? ' was' : 's were') + ' hidden in it.');
    else line('bad', 'Simulator: no decryption proof exists for this marsh.');
    const n = v.opened.length;
    line(chk.ok && same ? 'ok' : 'bad', chk.ok && same ? 'Rechecked in your browser: ' + n + ' number' + (n === 1 ? '' : 's') + ', ' + v.exposed.length + ' exposed Watcher' + (v.exposed.length === 1 ? '' : 's') + ' and the safe pads all match.' : 'Recheck in your browser FAILED: ' + (!same ? 'the screen and the chain disagree.' : !chk.numbers ? 'a number is wrong.' : !chk.watchers ? 'an exposed Watcher is missing.' : 'a safe pad holds a Watcher.'));
    line(v.onchain === true ? 'ok' : 'bad', v.onchain === true ? 'Contract verifyRun(' + v.runId + ') returned true.' : v.onchain === false ? 'Contract verifyRun(' + v.runId + ') returned false.' : 'Onchain recheck not confirmed. Anyone can call verifyRun(' + v.runId + ') on the contract.');
    const links = document.createElement('div'); links.className = 'v links';
    const add = (href, txt, title) => { const a = document.createElement('a'); a.target = '_blank'; a.rel = 'noopener'; a.href = href; a.textContent = txt; if (title) a.title = title; links.appendChild(a); };
    proofLink(box, v.runId, v.txs.length);
    add(v.contract, 'Contract'); v.txs.forEach((t, i) => add(t.url, 'tx ' + (i + 1), t.label)); box.appendChild(links);
    log(chk.ok && same ? 'marsh opened and rechecked' : 'marsh opened: recheck failed', chk.ok && same ? 'g' : 'r');
  }).catch(e => { if (token !== G.runToken) return; box.textContent = ''; line('bad', 'Could not open the marsh yet. The run stays verifiable onchain.'); proofLink(box, Chain.runId, 0); console.error(e); });
}
// One clear way out of the result screen to the public proof page of the run: its onchain check and every transaction.
function proofLink(box, runId, n) {
  if (!ON() || !runId) return;
  const a = document.createElement('a'); a.className = 'proof'; a.target = '_blank'; a.rel = 'noopener'; a.href = '/run?id=' + runId;
  a.textContent = 'See the onchain proof of run #' + runId + (n ? ' (' + n + ' transactions on Etherscan)' : '');
  box.appendChild(a);
}
// Onchain: wallet, session and seal, driven by the one main button.
async function chainAction() {
  if (CH.busy || G.phase !== 'stake') return; CH.busy = true; ui();
  try {
    if (!CH.connected && await chainConnect()) { CH.busy = false; ui(); return; }      // an open run was resumed
    if (!CH.profile || !CH.profile.name) { CH.busy = false; openSignup(); ui(); return; }
    if (CH.profile.left <= 0) { CH.busy = false; toast('No runs left today. Share a result on X for 1 free run, or invite a friend for 1 more.'); ui(); return; }
    CH.sess = await Chain.sessionState();
    if (!CH.sess.enough) { log('the game wallet is sending gas to your session'); CH.sess = await Chain.startSession(); log('session fuelled, nothing to sign', 'y'); }
    log('encrypting the stake in your browser'); const run = await Chain.seal(G.stake, MI());
    B = chainBoard(D, run); buildBoard(); drawMap();
    CH.profile.left = Math.max(0, CH.profile.left - 1);
    if (CH.bal !== null) CH.bal -= G.stake; G.phase = 'run'; G.runs++; save(); log('run #' + run.runId + ': ' + D.name + ' marsh encrypted onchain', 'y'); sfx('seal');
    CH.busy = false; ui();
  } catch (e) { if (e && e.topup) { CH.busy = false; CH.stage = null; ui(); openTopup(); } else chainFail(e, 'That did not go through'); }
}
// The frog's gas tank. Built here, not in the page shell, so it stays one piece.
const fmtEth = v => { const n = Number(v); return n === 0 ? '0' : n < 0.000001 ? '< 0.000001' : n.toFixed(6).replace(/0+$/, '').replace(/\.$/, ''); };
// What the frog holds, shown on the link that opens the top-up panel.
function refreshTank() {
  if (!Chain.tank) return;
  Chain.tank().then(t => { $('#btn-topup').textContent = 'Frog wallet: ' + fmtEth(t.balance) + ' Sepolia ETH, enough for ' + (t.games > 999 ? '999+' : t.games) + (t.games === 1 ? ' paid run' : ' paid runs') + '. Top up'; }).catch(() => { });
}
async function openTopup() {
  let box = document.getElementById('topup');
  if (!box) {
    box = document.createElement('div'); box.id = 'topup';
    box.style.cssText = 'position:fixed;inset:0;z-index:30;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.72);padding:18px';
    box.innerHTML = '<div style="max-width:520px;width:100%;background:#12150f;border:1px solid rgba(255,210,8,.6);border-radius:18px;padding:26px;font:400 16px SG;color:#f2efe2">'
      + '<h3 style="font:700 26px SG;margin:0 0 8px">Top up your frog</h3>'
      + '<p style="color:#c9c6b3;margin:0 0 16px;line-height:1.45">Your first run is free. After that each run is paid by your frog, in Sepolia test ETH. To pay, send Sepolia ETH to your frog address from any wallet: there is nothing to connect.</p>'
      + '<div style="font:500 13px SG;color:#96937f">Your frog address</div><div style="display:flex;gap:8px;margin:6px 0 16px"><input id="tu-addr" readonly style="flex:1;min-width:0;padding:11px 12px;background:#0c0f0b;border:1px solid #3a3e30;border-radius:10px;color:#f2efe2;font:400 13px JB"><button id="tu-copy" style="padding:0 16px;border:1px solid rgba(255,210,8,.55);border-radius:10px;color:#FFD208;font:700 14px SG">Copy</button></div>'
      + '<div id="tu-rows" style="border-top:1px solid #2a2e22"></div>'
      + '<p id="tu-tip" style="color:#c9c6b3;margin:16px 0;line-height:1.45"></p>'
      + '<p style="margin:0 0 16px"><a href="https://faucet.quicknode.com/ethereum/sepolia" target="_blank" rel="noopener" style="color:#FFD208">Get free Sepolia ETH from the QuickNode faucet</a></p>'
      + '<div style="display:flex;gap:10px;flex-wrap:wrap"><button id="tu-check" style="padding:13px 22px;background:#FFD208;color:#0b0d0a;border-radius:12px;font:700 16px SG">I sent it, check again</button><button id="tu-close" style="padding:13px 22px;border:1px solid #3a3e30;border-radius:12px;color:#f2efe2;font:700 16px SG">Close</button></div></div>';
    document.body.appendChild(box);
    box.querySelector('#tu-close').onclick = () => { box.style.display = 'none'; };
    box.querySelector('#tu-copy').onclick = async () => { const i = box.querySelector('#tu-addr'); try { await navigator.clipboard.writeText(i.value); box.querySelector('#tu-copy').textContent = 'Copied'; } catch (e) { i.select(); } };
    box.querySelector('#tu-check').onclick = () => fillTopup(true);
  }
  box.style.display = 'flex'; await fillTopup(false);
}
async function fillTopup(closeIfOk) {
  const box = document.getElementById('topup'), rows = box.querySelector('#tu-rows'), tip = box.querySelector('#tu-tip');
  let t; try { t = await Chain.tank(); } catch (e) { tip.textContent = 'Could not read your balance from Sepolia. Try again in a moment.'; return; }
  box.querySelector('#tu-addr').value = t.address;
  const row = (k, v) => '<div style="display:flex;justify-content:space-between;gap:14px;padding:11px 0;border-bottom:1px solid #2a2e22"><span style="color:#c9c6b3">' + k + '</span><b style="font:700 15px JB;color:#FFD208">' + v + '</b></div>';
  rows.innerHTML = row('Your balance', fmtEth(t.balance) + ' ETH') + row('One game costs', fmtEth(t.perGame) + ' ETH') + row('Games you can play now', t.games > 999 ? '999+' : String(t.games));
  tip.textContent = t.games > 0 ? 'Your frog pays ' + fmtEth(t.price) + ' Sepolia ETH by itself each time you seal a run after the first. To add more, send Sepolia ETH to the address above.' : 'Send about ' + fmtEth(t.suggest) + ' Sepolia ETH (ten games) to the address above. It arrives in about 15 seconds. Sepolia ETH is test money with no value.';
  if (closeIfOk && t.games > 0) { box.style.display = 'none'; toast('Frog topped up. Seal your stake to play.'); }
  refreshTank();
}
// The player key is created silently. Returns true when a run left open by a reload was resumed.
async function chainConnect() {
  await Chain.connect(); CH.connected = true; log('player key ' + Chain.short(Chain.account) + ' ready', 'y');
  CH.profile = await Chain.profile().catch(() => null);
  refreshTank();
  const open = await Chain.resume(); if (open) { restoreRun(open); return true; }
  Chain.balance().then(v => { CH.bal = v === null ? 1000 : v; ui(); }).catch(() => { });
  return false;
}
function markWatcher(cell) { cell.watch = true; cell.revealed = true; cell.known = 'watch'; see(cell); cell.top.material = mTop.watch; cell.glow.material.color.set(RED); cell.glow.material.opacity = .42; }
function restoreRun(o) {
  newRun(MODES[o.mode].key); B = chainBoard(D, o); buildBoard();
  log('run #' + o.runId + ' was still open: resumed', 'y'); if (o.stake) G.stake = o.stake;
  let best = null; o.opened.forEach(x => { const c = cellOfPad(x.pad); c.chainCount = x.count; c.used = true; c.asked = true; if (c.icon) { c.ex.remove(c.icon); c.icon = null; } visit(c, true); if (!best || c.r > best.r) best = c; });
  o.watchers.forEach(pd => markWatcher(cellOfPad(pd)));
  G.shards = o.shards; G.risked = o.risked; G.shields = G.shieldVis = o.shield ? 1 : 0; G.cur = best || 'S'; G.pos.copy(best ? best.p : START); G.phase = 'run'; G.camMode = 'follow'; show('#title', false); drawMap();
  if (o.pendingPad !== null) { const c = cellOfPad(o.pendingPad); G.lockInput = true; G.pending = { cell: c, t: 0, chain: true }; Chain.finishPending(o.pendingHandle).then(r => applyHop(c, r)).catch(e => { G.pending = null; G.lockInput = false; chainFail(e, 'Could not finish the pending hop'); }); }
}
// Ladder name and optional X handle, asked once before the first run.
function openSignup() { $('#su-err').textContent = ''; let ref = ''; try { ref = localStorage.getItem('hoodup-ref') || ''; } catch (e) { } $('#su-ref').style.display = ref ? 'block' : 'none'; $('#su-refname').textContent = ref; show('#signup', true); setTimeout(() => $('#su-name').focus(), 50); }
async function signupSubmit() {
  if (CH.busy) return; const name = $('#su-name').value.trim(), handle = $('#su-handle').value.trim().replace(/^@/, '');
  if (!/^[A-Za-z0-9_]{3,16}$/.test(name)) { $('#su-err').textContent = 'Name: 3 to 16 letters, digits or underscores.'; return; }
  if (!/^[A-Za-z0-9_]{0,15}$/.test(handle)) { $('#su-err').textContent = 'X handle: up to 15 letters, digits or underscores, without the @.'; return; }
  CH.busy = true; $('#su-go').disabled = true; $('#su-err').textContent = ''; ui();
  try {
    if (!CH.connected) await chainConnect();
    CH.sess = await Chain.sessionState(); if (!CH.sess.enough) CH.sess = await Chain.startSession();
    let ref = ''; try { ref = localStorage.getItem('hoodup-ref') || ''; } catch (e) { }
    await Chain.register(name, handle, ref); CH.profile = await Chain.profile().catch(() => ({ name, handle, runs: 0, arrivals: 0, xp: 0, left: 5, shared: false }));
    if (!CH.profile.name) CH.profile.name = name;
    show('#signup', false); log('welcome to the Pond, ' + name, 'y'); sfx('good');
  } catch (e) { $('#su-err').textContent = (e && (e.shortMessage || e.message) || 'That did not go through.').slice(0, 140); console.error(e); CH.stage = null; }
  CH.busy = false; $('#su-go').disabled = false; ui();
}
function inviteLink() { return location.origin + location.pathname + (CH.profile && CH.profile.name ? '?ref=' + encodeURIComponent(CH.profile.name) : ''); }
async function copyInvite() { try { await navigator.clipboard.writeText(inviteLink()); toast('Invite link copied. You get 1 free game for each friend who joins and pays for a run.'); } catch (e) { toast(inviteLink()); } }
function shareText() {
  const L = CH.last || { kind: 'banked', pay: 0, marsh: D.name };
  const first = L.kind === 'arrived' ? 'I crossed the ' + L.marsh + ' marsh in Hood Up and plugged into FROG Mark 1: +' + fmt(L.pay) + ' mosquitos.' : L.kind === 'banked' ? 'I banked +' + fmt(L.pay) + ' mosquitos on the ' + L.marsh + ' marsh in Hood Up.' : 'A Watcher caught me on the ' + L.marsh + ' marsh in Hood Up.';
  return first + '\n\nEvery Watcher is encrypted onchain with Zama FHE. Nobody can see the map, not even the team.\n\nFree to play, no wallet. The ZFROG game:\n' + inviteLink() + '\n\n$ZFROG';
}
function shareOnX() {
  window.open('https://x.com/intent/post?text=' + encodeURIComponent(shareText()), '_blank', 'noopener');
  if (ON() && CH.profile && !CH.profile.shared) { CH.profile.shared = true; Chain.share().then(() => { CH.profile.left += 1; toast('Thanks for sharing: 1 free run added.'); ui(); }).catch(() => { }); }
}
async function openLadder() {
  const box = $('#ld-rows'); box.textContent = 'Reading the ladder from the contract…'; show('#ladder', true);
  try {
    const rows = await Chain.ladder(); box.textContent = '';
    if (!rows.length) box.textContent = 'Nobody has finished a run yet. Be the first.';
    rows.slice(0, 100).forEach((r, i) => {
      const row = document.createElement('div'); row.className = 'ld' + (Chain.account && r.player.toLowerCase() === Chain.account.toLowerCase() ? ' me' : '');
      const cell = (cls, txt) => { const e = document.createElement('span'); e.className = cls; e.textContent = txt; row.appendChild(e); return e; };
      cell('rk', String(i + 1)); const nm = cell('nm', ''); const pl = document.createElement('a'); pl.className = 'frog'; pl.href = '/run?player=' + r.player; pl.target = '_blank'; pl.rel = 'noopener'; pl.title = 'Runs and onchain proofs of this frog'; pl.textContent = r.name || Chain.short(r.player); nm.appendChild(pl);
      if (r.handle) { const a = document.createElement('a'); a.href = 'https://x.com/' + encodeURIComponent(r.handle); a.target = '_blank'; a.rel = 'noopener'; a.textContent = '@' + r.handle; a.title = 'X handle as typed by the player, not verified'; nm.appendChild(a); }
      cell('n', String(r.arrivals)); cell('n', String(r.runs)); cell('xp', (r.net > 0 ? '+' : '') + fmt(r.net)); box.appendChild(row);
    });
  } catch (e) { box.textContent = 'Could not read the ladder right now.'; console.error(e); }
}
// Give up a run that is stuck or not worth finishing: the stake is lost, the marsh opens.
function abandonRun() {
  if (!ON() || G.phase !== 'run' || CH.busy) return;
  if (!G.abandonArmed) { G.abandonArmed = true; $('#btn-abandon').textContent = 'Click again to abandon: the stake is lost'; setTimeout(() => { G.abandonArmed = false; $('#btn-abandon').textContent = 'Abandon run'; }, 4000); return; }
  G.abandonArmed = false; G.pending = null; G.lockInput = true; ui();
  Chain.forfeit().then(() => { G.lockInput = false; endRun('exposed'); }).catch(e => { G.lockInput = false; chainFail(e, 'Could not abandon the run'); });
}
async function backupKey() { const k = Chain.exportKey(); if (!k) return toast('Start a run first: your frog has no key yet.'); try { await navigator.clipboard.writeText(k); toast('Frog key copied. Keep it private: whoever has it plays as you. Paste it into Restore on another device.'); } catch (e) { toast('Copy failed. Your browser blocked the clipboard.'); } }
function restoreKey() { const k = window.prompt('Paste your frog key. It replaces the frog in this browser.'); if (!k) return; try { Chain.importKey(k); location.reload(); } catch (e) { toast(e.message); } }
async function chainBalance() { if (!ON() || !CH.connected || CH.busy) return; try { const v = await Chain.balance(); CH.bal = v === null ? 1000 : v; ui(); } catch (e) { chainFail(e, 'Balance not decrypted'); } }
const timers = []; function setTimeoutSim(d, fn) { timers.push({ at: G.t + d, fn }); }
function show(sel, on) { $(sel).classList.toggle('on', on); }
function pulse(sel) { const e = $(sel); if (!e) return; e.classList.remove('pop'); void e.offsetWidth; e.classList.add('pop'); }
const flyers = [], tmpV = new THREE.Vector3(), tmp2 = new THREE.Vector3();
function toScreen(p) { tmpV.copy(p).project(camera); return { x: (tmpV.x + 1) / 2 * VW, y: (1 - tmpV.y) / 2 * VH }; }
function flyer(txt, pos, target, color) {
  const el = document.createElement('div'); el.className = 'flyer'; el.textContent = txt; el.style.color = color; $('#flyers').appendChild(el);
  const a = toScreen(tmp2.copy(pos).setY(1.4)); flyers.push({ el, t: 0, dur: .85, a, target });
}

/* ---------------- UI ---------------- */
function ui() {
  const on = ON();
  $('#bal').textContent = on ? (CH.bal === null ? 'sealed' : fmt(CH.bal)) : fmt(G.bal); $('#jack').textContent = fmt(G.jackpot); $('#season').textContent = fmt(G.season);
  document.body.classList.toggle('onchain', on);
  $('#mode').textContent = on ? (Chain.kind === 'mock' ? 'chain simulator' : 'live on Sepolia') : 'playable prototype';
  $('#proto').textContent = on ? (Chain.kind === 'mock' ? 'Chain simulator for interface tests: nothing here is encrypted.' : 'Live on Sepolia testnet with Zama FHE. Contract ' + Chain.short(CFG.address) + '. Mosquitos are free in-game points with no value. Not affiliated with Zama.') : 'Practice mode: encryption is simulated in the browser. Mosquitos are free in-game points with no value. Not affiliated with Zama.';
  const sb = $('#btn-seal');
  sb.disabled = on && CH.busy;
  sb.textContent = !on ? 'Seal stake and enter' : CH.busy ? 'Working…' : 'Seal with Zama FHE and enter';
  const pr = CH.profile, cost = !pr || !pr.runs ? 'Your first run is free.' : pr.free > 0 ? 'This run is free: you have ' + pr.free + (pr.free === 1 ? ' free game.' : ' free games.') : pr.price ? 'This run costs ' + pr.price + ' Sepolia ETH, paid by your frog.' : '';
  $('#sealnote').textContent = !on ? 'Practice marsh: nothing leaves your browser.' : cost + ' One click encrypts your stake in the browser and this marsh onchain. No wallet needed.';
  $('#runsleft').textContent = CH.profile ? CH.profile.left : '5'; $('#season').textContent = on ? (CH.profile ? fmt(CH.profile.xp) : '0') : fmt(G.season); $('#seasonlab').textContent = on ? 'Pond XP' : 'Season 1';
  const w = $('#wait'); w.classList.toggle('on', on && !!CH.stage); if (CH.stage) { $('#wait-t').textContent = CH.stage === 'fuel' ? 'The game wallet is fuelling your session' : CH.stage === 'encrypt' ? 'Encrypting your stake in your browser' : CH.stage === 'tx' ? 'Transaction on Sepolia' : 'FROG Mark 1 computed on ciphertext. Decrypting the result'; ['encrypt', 'tx', 'decrypt'].forEach(k => $('#wait-' + k).classList.toggle('on', k === CH.stage || (k === 'encrypt' && CH.stage === 'fuel'))); }
  const run = G.phase === 'run' || G.phase === 'question' || G.phase === 'over';
  show('#stakebox', G.phase === 'stake'); show('#runbox', run); show('#mapbox', run);
  document.querySelectorAll('.chip').forEach(c => c.classList.toggle('on', +c.dataset.v === G.stake));
  document.querySelectorAll('.diff').forEach(c => c.classList.toggle('on', c.dataset.d === G.diff));
  $('#diffnote').textContent = ON() ? LIVE_NOTE[G.diff] : D.note;
  $('#mult').textContent = 'x' + mult().toFixed(2);
  $('#bonus').textContent = '+' + G.bonus; $('#stakev').textContent = G.stake;
  $('#sh').innerHTML = '<i class="' + (G.shieldVis > 0 ? 'on' : '') + '"></i>'; $('#m1pay').textContent = 'x' + markPays().toFixed(2) + (G.shards < D.shards ? ' → x' + markPays(D.shards).toFixed(2) : '');
  $('#shards').innerHTML = Array.from({ length: D.shards }, (_, i) => '<i class="' + (i < G.shards ? 'on' : '') + '"></i>').join('');
  const onWarp = G.phase === 'run' && G.cur && G.cur !== 'S' && G.cur !== 'M' && G.cur.type === 'warp'; $('#btn-warp').style.display = onWarp ? 'block' : 'none'; $('#btn-warp').disabled = !!(G.hop || G.lockInput);
  const canHold = G.phase === 'run' && patrols.length > 0 && G.cur && G.cur !== 'S' && G.cur !== 'M'; $('#btn-hold').style.display = canHold ? 'block' : 'none'; $('#btn-hold').disabled = !!(G.hop || G.lockInput);
  const b = $('#bank'); const can = G.phase === 'run' && G.maxRow >= 0 && !G.hop && !G.lockInput; b.disabled = !can; b.textContent = G.maxRow >= 0 ? 'Bank ' + fmt(payout()) : 'Bank';
  const d = $('#depth'); if (d.children.length !== 11) { d.innerHTML = ''; for (let i = 0; i <= 10; i++) d.appendChild(document.createElement('i')); }
  const pg = Math.floor(progress() * 10 + .001); [...d.children].forEach((e, i) => e.className = (i < pg ? 'on' : '') + (i === 10 ? ' goal' : '') + (G.cur === 'M' && i === 10 ? ' on' : ''));
  const need = D.shards - G.shards;
  $('#hint').textContent = G.phase === 'stake' ? (on ? 'Pick a marsh. Zama FHE encrypts it onchain when you seal.' : 'Pick a marsh, seal a stake, hop in') : G.phase === 'run' ? (G.cur === 'S' ? 'Pick any pad on the shore. Every number counts the Watchers touching that pad.' : atGoalCell() ? (gateOpen() ? 'Bank, or plug into FROG Mark 1 at full power.' : 'Plug in now for x' + markPays().toFixed(2) + ', or fetch ' + need + ' more key shard' + (need > 1 ? 's' : '') + ' for x' + markPays(D.shards).toFixed(2) + '.') : (patrols.length ? 'Never end a hop inside a red cone.' : 'Read the numbers. Bank any time.')) : '';
}
const mapC = $('#map'), mg = mapC.getContext('2d');
function drawMap() {
  if (!B) return; const W = mapC.width, H = mapC.height; mg.clearRect(0, 0, W, H);
  const sx = (W - 24) / (COLS * DX), sy = (H - 50) / ((ROWS - 1) * DZ + 1.6), s = Math.min(sx, sy);
  const X = p => W / 2 + p.x * s, Yy = p => H - 16 + p.z * s;
  const over = G.phase === 'over';
  mg.lineWidth = 2;
  wires.forEach(w => { if (w.a === 'S' || w.b === 'M') return; if (!over && !(w.a.seen || w.b.seen)) return; mg.strokeStyle = w.hot ? '#48E083' : 'rgba(255,210,8,.4)'; mg.beginPath(); mg.moveTo(X(w.a.p), Yy(w.a.p)); mg.lineTo(X(w.b.p), Yy(w.b.p)); mg.stroke(); });
  cells.forEach(c => { if (!c.seen && !over) return; const x = X(c.p), y = Yy(c.p);
    let col = 'rgba(255,210,8,.45)'; if (c.known === 'watch' || (over && c.watch)) col = '#FF4B3A'; else if (c.visited) col = '#48E083'; else if (c.known === 'safe') col = '#2f9a5c';
    if (c.type === 'sanct') col = '#FFB800'; if ((c.type === 'beacon' || c.type === 'warp') && !c.visited) col = '#35d6c0';
    mg.fillStyle = col; mg.beginPath(); mg.arc(x, y, c.type !== 'norm' ? 4.6 : 3.4, 0, 7); mg.fill();
    if (c.type === 'shard' && !c.used) { mg.fillStyle = '#FFD208'; mg.beginPath(); mg.moveTo(x, y - 7); mg.lineTo(x + 5, y); mg.lineTo(x, y + 7); mg.lineTo(x - 5, y); mg.fill(); }
    if (c.type === 'mystery' && !c.used) { mg.fillStyle = '#000'; mg.font = '700 8px sans-serif'; mg.textAlign = 'center'; mg.fillText('?', x, y + 3); } });
  const gp = { x: 0, z: -(ROWS - 1) * DZ - 1.5 }; mg.strokeStyle = '#FFD208'; mg.fillStyle = '#FFD208'; mg.lineWidth = 2; mg.beginPath(); mg.rect(X(gp) - 7, Yy(gp) - 7, 14, 10); mg.fill(); mg.stroke();
  patrols.forEach(p => { const c = p.path[patrolNextIdx(p)[0]]; mg.strokeStyle = '#FF4B3A'; mg.lineWidth = 2; mg.beginPath(); mg.arc(X(c.p), Yy(c.p), 7, 0, 7); mg.stroke(); });
  const pp = G.cur === 'S' ? START : G.cur === 'M' ? gp : G.cur ? G.cur.p : START; mg.fillStyle = '#fff'; mg.beginPath(); mg.arc(X(pp), Math.min(H - 5, Yy(pp)), 4.2, 0, 7); mg.fill(); mg.strokeStyle = '#000'; mg.lineWidth = 1.5; mg.stroke();
}
$('#btn-play').onclick = () => { initAudio(); show('#title', false); G.phase = 'stake'; G.camMode = 'intro'; G.introT = 0; sfx('seal'); ui(); if (ON() && !CH.connected) chainConnect().then(() => ui()).catch(() => { }); };
document.querySelectorAll('.chip').forEach(c => c.onclick = () => { G.stake = +c.dataset.v; sfx('tick'); ui(); });
document.querySelectorAll('.diff').forEach(c => c.onclick = () => { if (G.phase !== 'stake' || c.dataset.d === G.diff || CH.busy) return; newRun(c.dataset.d); G.camMode = 'intro'; G.introT = 1.4; sfx('tick'); save(); ui(); });
$('#btn-seal').onclick = () => { if (G.phase !== 'stake') return; if (ON()) chainAction(); else sealStake(); };
$('#balpill').onclick = chainBalance;
$('#btn-topup').onclick = () => openTopup();
$('#su-go').onclick = signupSubmit; $('#su-name').onkeydown = $('#su-handle').onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter') signupSubmit(); };
$('#btn-abandon').onclick = abandonRun; $('#ld-backup').onclick = backupKey; $('#ld-restore').onclick = restoreKey; $('#su-refclear').onclick = () => { try { localStorage.removeItem('hoodup-ref'); } catch (e) { } $('#su-ref').style.display = 'none'; };
$('#btn-ladder').onclick = openLadder; $('#ld-close').onclick = () => show('#ladder', false); $('#btn-share').onclick = shareOnX; $('#btn-invite').onclick = copyInvite; $('#ld-invite').onclick = copyInvite;
$('#bank').onclick = bank; $('#q-go').onclick = closeQ; $('#btn-warp').onclick = useWarp; $('#btn-hold').onclick = hold; addEventListener('keydown', e => { if (e.code === 'Space' && G.phase === 'run') { e.preventDefault(); hold(); } });
$('#btn-again').onclick = () => { show('#result', false); newRun(); G.phase = 'stake'; G.camMode = 'follow'; ui(); drawMap(); };
$('#btn-mute').onclick = () => { const m = $('#btn-mute').classList.toggle('off'); setMuted(m); };
$('#btn-help').onclick = () => show('#help', true); $('#help-close').onclick = () => show('#help', false);

const ray = new THREE.Raycaster(), mouse = new THREE.Vector2();
function pick(ev) { const r = canvas.getBoundingClientRect(); mouse.set((ev.clientX - r.left) / r.width * 2 - 1, -(ev.clientY - r.top) / r.height * 2 + 1); ray.setFromCamera(mouse, camera); const hit = ray.intersectObjects([...pickables.filter(p => p.userData.cell.seen), goalMesh], false)[0]; return hit ? (hit.object.userData.goal ? 'M' : hit.object.userData.cell) : null; }
canvas.addEventListener('pointermove', ev => { const h = pick(ev); const ok = h && (h === 'M' ? canGoal() : reachable().includes(h)); canvas.style.cursor = ok ? 'pointer' : 'default'; });
canvas.addEventListener('pointerdown', ev => {
  if (ev.button === 2) return; const c = pick(ev); if (!c) return;
  if (c === 'M') { if (canGoal()) hopTo('M'); return; }
  if (c === G.cur && c.type === 'warp') { useWarp(); return; }
  if (c === G.cur) { hold(); return; }
  if (reachable().includes(c)) hopTo(c);
});
canvas.addEventListener('contextmenu', ev => { ev.preventDefault(); const c = pick(ev); if (c && c !== 'M' && !c.revealed && c.type === 'norm') { c.flag = !c.flag; if (c.flag && !c.flagObj) { c.flagObj = textSprite('!', '#FF4B3A', 150); c.flagObj.position.y = .9; c.g.add(c.flagObj); } if (c.flagObj) c.flagObj.visible = c.flag; sfx('tick'); } });

/* ---------------- simulation ---------------- */
const camPos = new THREE.Vector3(0, 9, 12), camLook = new THREE.Vector3(0, 0, -3), tmp = new THREE.Vector3();
const film = { cam: null };
function step(dt) {
  G.t += dt; const t = G.t;
  if (CH.stage) $('#wait-s').textContent = Math.floor((performance.now() - CH.stageAt) / 1000) + 's';
  if (CH.toastAt && performance.now() - CH.toastAt > 7000) { CH.toastAt = 0; $('#toast').classList.remove('on'); }
  for (let i = timers.length - 1; i >= 0; i--) if (t >= timers[i].at) { const f = timers[i].fn; timers.splice(i, 1); f(); }
  let py = 0, sq = 1, pscale = 1;
  if (G.hop) { const h = G.hop; h.t += dt; const k = clamp(h.t / h.dur), e = ease(k); G.pos.lerpVectors(h.from, h.to, e); py = Math.sin(Math.PI * k) * 1.25; sq = 1 + Math.sin(Math.PI * k) * .12; if (k >= 1) { G.pos.copy(h.to); land(); } }
  if (G.pending) { G.pending.t += dt; const c = G.pending.cell; c.top.material = (Math.floor(t * 16) % 2) ? mTop.reach : mTop.fog[0]; if (G.pending.t > .34 && !G.pending.chain) { const cc = G.pending.cell; G.pending = null; resolve(cc); } }
  if (G.warpT >= 0) { G.warpT += dt; const k = G.warpT / .7; pscale = k < .5 ? 1 - k * 2 : (k - .5) * 2; if (k >= .5 && G.warpTo) { const o = G.warpTo; G.warpTo = null; G.cur = o; G.pos.copy(o.p); visit(o, true); ripple(o.p, TEAL, .7, .5, 2.8, 1.8); if (o.swarm) takeSwarm(o); const dz = o.p.z - (camLook.z + 4.6), dx = (o.p.x - camLook.x / .9) * .8; camPos.z += dz; camLook.z += dz; camPos.x += dx; camLook.x += dx; } if (k >= 1) { G.warpT = -1; G.lockInput = false; pscale = 1; afterMove(); ui(); drawMap(); } }
  if (G.holdT >= 0) { G.holdT += dt; py += Math.sin(Math.PI * clamp(G.holdT / .28)) * .28; if (G.holdT > .28) G.holdT = -1; }
  const idle = Math.sin(t * 3.1) * .03;
  player.position.set(G.pos.x, .13 + py + idle * .5, G.pos.z + .05); player.scale.set(PH * .602 * (2 - sq) * pscale, PH * (sq + idle) * pscale, 1);
  pShadow.position.set(G.pos.x, .15, G.pos.z); pShadow.scale.setScalar(1 - py * .35); pShadow.material.opacity = .55 - py * .25;
  pLight.position.set(G.pos.x, 2.2 + py, G.pos.z + 1.2);
  // shield bubble
  if (G.bubbleKick !== 0) G.bubbleKick *= Math.pow(.02, dt); if (Math.abs(G.bubbleKick) < .01) G.bubbleKick = 0;
  const bo = G.shieldVis > 0 ? .2 + Math.sin(t * 3) * .05 + (G.shieldVis > 1 ? .14 : 0) : 0;
  bubble.material.opacity = lerp(bubble.material.opacity, bo + Math.max(0, G.bubbleKick) * .6, clamp(dt * 9)); bubble.position.set(G.pos.x, 1.1 + py, G.pos.z); bubble.rotation.y = t * .6; bubble.rotation.x = t * .23; bubble.scale.setScalar(1 + Math.abs(G.bubbleKick) * .7);
  bubbleIn.material.opacity = bubble.material.opacity * .22; bubbleIn.position.copy(bubble.position); bubbleIn.scale.setScalar(3.4 * bubble.scale.x);
  // cells
  const reach = reachable();
  cells.forEach(c => {
    if (c.openAt && t >= c.openAt) { c.openAt = 0; see(c); if (!c.revealed) { c.revealed = true; if (c.watch) { c.top.material = mTop.watch; c.glow.material.color.set(RED); c.glow.material.opacity = .5; c.pop = 1; if (c.swarmObj) { c.ex.remove(c.swarmObj); c.swarmObj = null; } } else if (c.type === 'norm') { c.top.material = mTop.clear; } } }
    if (!c.seen) return;
    if (c.appear < 1) { c.appear = Math.min(1, c.appear + dt * 3.2); const k = c.appear; c.g.scale.setScalar(k < 1 ? lerp(.78, 1, ease(k)) * (1 + Math.sin(k * Math.PI) * .14) : 1); }
    if (c.pop > 0) c.pop = Math.max(0, c.pop - dt * 2.6);
    const isR = reach.includes(c); const lift = isR ? .06 + Math.sin(t * 4 + c.r) * .03 : 0; c.g.position.y = lerp(c.g.position.y, lift + Math.sin(c.pop * Math.PI) * .22 + Math.sin(t * 1.1 + (c.ph || 0)) * .028, clamp(dt * 10)); c.g.rotation.z = Math.sin(t * .9 + (c.ph || 0)) * .012;
    if (!c.revealed && !c.known && !(G.pending && G.pending.cell === c)) {
      const sp = c.type === 'sanct' ? mTop.sanct : (c.type === 'beacon' || c.type === 'warp') ? mTop.tech : null;
      c.top.material = isR ? mTop.reach : (sp || mTop.fog[Math.abs(c.r * 3 + c.c + Math.floor(t * 1.6 + c.c * .37)) % 4]);
      c.glow.material.color.set(c.type === 'sanct' ? GOLD : sp ? TEAL : Y); c.glow.material.opacity = lerp(c.glow.material.opacity, isR ? .34 + Math.sin(t * 5) * .1 : (sp || c.type === 'sanct' ? .22 : .03), clamp(dt * 8));
    } else if (c.known === 'safe' && !c.visited) { c.top.material = isR ? mTop.reach : mTop.clear; c.glow.material.color.set(isR ? Y : MINT); c.glow.material.opacity = lerp(c.glow.material.opacity, isR ? .34 : .08, clamp(dt * 8)); }
    if (c.swarmObj) animSwarm(c.swarmObj, t + c.r);
    if (c.zf) c.zf.position.y = .12 + Math.sin(t * 1.4 + c.r) * .025;
    if (c.icon) { if (c.type === 'shard') { c.icon.rotation.y = t * 1.6; c.icon.position.y = 1.05 + Math.sin(t * 2 + c.c) * .08; } else if (c.type === 'warp') { c.icon.rotation.x = Math.PI / 2 + Math.sin(t * 1.3) * .5; c.icon.rotation.z = t * 2; } else if (c.type === 'beacon') { const k = (t * .8 + c.c * .3) % 1; c.icon.userData.rg.scale.setScalar(.4 + k * 1.8); c.icon.userData.rg.material.opacity = 1 - k; } else if (c.type === 'mystery') { c.icon.position.y = 1.05 + Math.sin(t * 2.4) * .08; c.icon.position.x = (Math.floor(t * 9) % 7 === 0) ? .06 : 0; } }
    if (c.num) { const on = G.cur === c || (G.hop && G.hop.target === c); c.num.position.y = lerp(c.num.position.y, (on ? 2.55 : .8) + Math.sin(t * 2 + c.c) * .04, clamp(dt * 9)); c.num.position.z = on ? 0 : .1; }
  });
  wires.forEach(w => { if (!w.m.visible) { const a = w.a === 'S' || w.a.seen, b = w.b === 'M' ? w.a.seen : w.b.seen; if (a || b) w.m.visible = true; } });
  walls.forEach(w => { if (!w.g.visible && (w.a.seen || w.b.seen)) w.g.visible = true; });
  // gate
  if (G.gateK < 1 && G.gateK > 0) { G.gateK = Math.max(0, G.gateK - dt * .8); }
  gate.visible = G.gateK > 0; gate.material.opacity = (.55 + Math.sin(t * 5) * .12) * G.gateK; gate.position.y = 1.4 - (1 - G.gateK) * 2; gateTex.offset.x = t * .04;
  // patrols
  patrols.forEach((p, i) => { p.t = Math.min(1, p.t + dt * 2.6); const k = ease(p.t); p.obj.position.set(lerp(p.from.x, p.to.x, k), 2.5 + Math.sin(t * 1.3 + i) * .1, lerp(p.from.z, p.to.z, k)); p.obj.userData.ring.rotation.z = t * 3; p.obj.userData.cone.material.opacity = .2 + Math.sin(t * 4 + i) * .04; p.next.position.set(p.to.x, .22, p.to.z); p.next.scale.setScalar(1.02 + Math.sin(t * 6) * .06); p.next.material.opacity = G.phase === 'run' ? .6 + Math.sin(t * 6) * .3 : 0; });
  drones.forEach(d => { const i = d.userData.i, a = t * (.13 + i * .03) + i * 2.1; d.position.set(Math.sin(a) * (17 + i * 3), 5.6 + Math.sin(t * .7 + i) * .25, -ROWS * DZ * .5 + Math.cos(a * 1.31 + i) * 13); d.userData.ring.rotation.z = t * 2; d.userData.cone.material.opacity = .1; });
  if (G.hunterT >= 0) { G.hunterT += dt; const k = ease(G.hunterT / .35); hunter.position.y = lerp(9, 4.1, k); hunter.userData.cone.material.opacity = .3; hunter.userData.spot.material.opacity = .95; hunter.userData.ring.rotation.z = t * 9; hunterLight.position.set(hunter.position.x, 2, hunter.position.z); hunterLight.intensity = 13 * (0.6 + .4 * Math.sin(t * 22));
    if (G.hunterT > 2.2 && G.phase !== 'over') { hunter.position.y = lerp(4.1, 14, ease((G.hunterT - 2.2) / .6)); hunterLight.intensity = 0; if (G.hunterT > 2.8) { G.hunterT = -1; hunter.visible = false; } } }
  // fx
  for (let i = fx.length - 1; i >= 0; i--) { const f = fx[i]; f.t += dt; const k = clamp(f.t / f.dur);
    if (f.float) { f.m.position.y += dt * .9; f.m.material.opacity = 1 - k * k * k; }
    else if (f.orb) { const to = f.toFn(); f.m.position.lerpVectors(f.from, to, ease(k)); f.m.position.y += Math.sin(Math.PI * k) * 1.4; f.m.scale.setScalar(1.1 + Math.sin(k * 20) * .15); }
    else if (f.swarm) { f.m.userData.k = 1 - ease(k); f.m.position.y = lerp(.95, 1.0, k); animSwarm(f.m, t * 3); }
    else if (f.rise) { f.m.position.y += dt * 3.2; f.m.rotation.y += dt * 14; f.m.scale.setScalar(1 - k * .7); }
    else { const s = lerp(f.s0, f.s1, ease(k)); f.m.scale.setScalar(s); f.m.material.opacity = 1 - k; }
    if (k >= 1) { (f.parent || scene).remove(f.m); fx.splice(i, 1); if (f.done) f.done(); } }
  for (let i = flyers.length - 1; i >= 0; i--) { const f = flyers[i]; f.t += dt; const k = clamp(f.t / f.dur), e = ease(clamp((k - .25) / .75)); const r = $(f.target).getBoundingClientRect(); const bx = r.left + r.width / 2, by = r.top + r.height / 2; const x = lerp(f.a.x, bx, e), y = lerp(f.a.y - 40 * Math.min(1, k * 4), by, e) - Math.sin(e * Math.PI) * 60; f.el.style.transform = 'translate(' + x + 'px,' + y + 'px) translate(-50%,-50%) scale(' + (1.25 - e * .45) + ')'; f.el.style.opacity = k < .9 ? 1 : (1 - k) * 10; if (k >= 1) { f.el.remove(); flyers.splice(i, 1); pulse(f.target); } }
  const fa = flies.geometry.attributes.position, fb = flies.userData.base; for (let i = 0; i < fa.count; i++) { const p = flies.userData.ph[i]; fa.setXYZ(i, fb[i * 3] + Math.sin(t * .4 + p) * .8, fb[i * 3 + 1] + Math.sin(t * .6 + p * 2) * .4, fb[i * 3 + 2] + Math.cos(t * .33 + p) * .8); } fa.needsUpdate = true;
  mists.forEach(m => { m.position.x = m.userData.x + Math.sin(t * m.userData.s * .3 + m.userData.p) * 5; m.rotation.y = t * .01 * (m.userData.s > .2 ? 1 : -1) + m.userData.p; });
  mark.userData.beam.material.opacity = .55 + Math.sin(t * 2.2) * .08; mark.userData.halo.material.opacity = .26 + Math.sin(t * 1.3) * .05;
  G.flash.multiplyScalar(Math.pow(.012, dt)); G.shake *= Math.pow(.02, dt);
  // camera
  if (film.cam) { film.cam(t, camPos, camLook); camera.position.copy(camPos); }
  else if (G.phase === 'title') { titleCam(t, camPos, camLook); camera.position.copy(camPos); }
  else {
    const portrait = camera.aspect < .8, ch = portrait ? 15.5 : 9.9, cb = portrait ? 9.8 : 8.9;
    if (G.camMode === 'intro') { G.introT += dt; const k = ease(G.introT / 3.2); camPos.set(lerp(7, 0, k), lerp(5, ch, k), lerp(GOAL.z + 16, START.z + cb, k)); camLook.set(0, lerp(4, .3, k), lerp(GOAL.z, START.z - 4.6, k)); if (G.introT > 3.2) G.camMode = 'follow'; }
    else { tmp.set(G.pos.x * .8, ch, G.pos.z + cb + (portrait ? 6 : 0)); camPos.lerp(tmp, clamp(dt * 2.6)); tmp.set(G.pos.x * .9, .3, G.pos.z - (portrait ? -2.4 : 4.3)); camLook.lerp(tmp, clamp(dt * 2.6)); }
    camera.position.copy(camPos);
  }
  if (G.shake > .01) { camera.position.x += Math.sin(t * 71) * .12 * G.shake; camera.position.y += Math.cos(t * 83) * .1 * G.shake; }
  camera.lookAt(camLook);
  water.material.uniforms.uT.value = t; water.material.uniforms.uCam.value.copy(camera.position); water.material.uniforms.uP.value.copy(G.pos);
  finalPass.uniforms.uT.value = t; finalPass.uniforms.uFlash.value.copy(G.flash);
  if (patrols.length && Math.floor(t * 4) !== Math.floor((t - dt) * 4)) drawMap();
}
function render() { composer.render(); }

newRun(G.diff); ui(); drawMap();
const API = { CH, Chain, chainAction, signupSubmit, openLadder, shareText,  useWarp, hold, G, step, render, newRun, sealStake, hopTo, bank, answer, closeQ, ask, visit, cellAt: k => cellAt[k], cells: () => cells, board: () => B, patrols: () => patrols, film, show, ui, camera, scene, bloom, finalPass, GOAL, START, sfx, player, hunter, payout, mult, fmt, gateOpen, reachable, canGoal, DIFF };
// Signed in or not, for the title screen link.
if (location.protocol.startsWith('http')) fetch('/api/auth', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'me' }) }).then(r => r.json()).then(m => { if (m && m.email) $('#t-signin').textContent = 'My profile'; }).catch(() => { });
if (__DEV__) window.HOODUP = API;            // debug handle: never in a production build
if (!FILM) { let last = performance.now(); (function loop(now) { const dt = Math.max(0, Math.min(.05, (now - last) / 1000)); last = now; step(dt); render(); requestAnimationFrame(loop); })(last); }
Chain.init().then(ok => {
  LIVE = ok && !FILM && !/[?&]practice=1/.test(location.search);
  // Arriving from the profile page to choose a name: skip the title screen and open the name form straight away.
  const naming = LIVE && G.phase === 'title' && new URLSearchParams(location.search).get('name') === '1';
  if (naming) { show('#title', false); G.phase = 'stake'; G.camMode = 'intro'; G.introT = 0; }
  if (LIVE && (G.phase === 'title' || G.phase === 'stake')) { newRun(G.diff); drawMap(); if (G.phase === 'stake') chainConnect().then(resumed => { ui(); if (naming && !resumed && CH.profile && !CH.profile.name) openSignup(); }).catch(() => { }); }
  ui();
});
window.READY = true;
