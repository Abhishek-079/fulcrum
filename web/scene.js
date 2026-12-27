// The 3D lever. Weights are the proof, the chrome ball is the payout.
// Everything on screen is worked out from one number, t (seconds into the
// story), so it can play by itself or be scrubbed by scrolling, both ways.
import * as T from './three.module.min.js';

const host = document.querySelector('[data-scene]');
const still = matchMedia('(prefers-reduced-motion:reduce)');
const HOME = host.dataset.scene === 'home';
const LIME = '#C8FF3D', INK = '#101112', RED = '#FF6A5C';
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const mix = (a, b, k) => a + (b - a) * k;
const smooth = (x) => { x = clamp(x); return x * x * (3 - 2 * x); };

const canvas = host.querySelector('canvas');
const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
renderer.toneMapping = T.NeutralToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = T.PCFSoftShadowMap;
const scene = new T.Scene(), camera = new T.PerspectiveCamera(24, 1, 1, 80);

// ---------- light: a black studio, thin white strips and one lime wall ----------
{
  const env = new T.Scene(), box = new T.BoxGeometry();
  const add = (color, power, p, s) => {
    const m = new T.Mesh(box, new T.MeshBasicMaterial({ color: new T.Color(color).multiplyScalar(power), side: T.DoubleSide }));
    m.position.set(...p); m.scale.set(...s); m.lookAt(0, 0, 0); env.add(m);
  };
  env.background = new T.Color('#0b0c0d');
  add('#ffffff', 11, [-5, 9, 4], [8, 1.6, .1]);
  add('#ffffff', 7, [8, 5, 5], [.7, 11, .1]);
  add('#ffffff', 5, [-10, 3, 3], [.6, 10, .1]);
  add('#ffffff', 4, [0, 5, -10], [18, .7, .1]);
  add('#dfe6ff', 1.1, [0, 12, 0], [14, 14, .1]);
  add('#ffffff', 1.1, [2, 2.5, 12], [13, 1.5, .1]);
  add('#ffffff', .5, [-7, -2, 8], [6, 3, .1]);
  add(LIME, 5, [11, 1, -3], [1, 9, 7]);
  add(LIME, 2.2, [-6, -5, 6], [9, 2, .1]);
  const pm = new T.PMREMGenerator(renderer);
  scene.environment = pm.fromScene(env, .02).texture;
}
const sun = new T.DirectionalLight('#fff', 1.6);
sun.position.set(-5, 12, 7); sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024); sun.shadow.radius = 7; sun.shadow.bias = -.0006; sun.shadow.normalBias = .03;
Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -5, near: 1, far: 30 });
const rim = new T.PointLight(LIME, 60, 14); rim.position.set(4.5, 3, -3.5);
const world = new T.Group(); scene.add(world, sun, rim);

// ---------- objects ----------
const slab = (w, h, d, r, bevel) => {
  const s = new T.Shape(), x = w / 2 - bevel, y = h / 2 - bevel; r = Math.max(.001, r - bevel);
  s.moveTo(-x + r, -y); s.lineTo(x - r, -y); s.quadraticCurveTo(x, -y, x, -y + r); s.lineTo(x, y - r); s.quadraticCurveTo(x, y, x - r, y);
  s.lineTo(-x + r, y); s.quadraticCurveTo(-x, y, -x, y - r); s.lineTo(-x, -y + r); s.quadraticCurveTo(-x, -y, -x + r, -y);
  const g = new T.ExtrudeGeometry(s, { depth: d - bevel * 2, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 5, curveSegments: 10 });
  g.translate(0, 0, -d / 2 + bevel); return g;
};
const chrome = new T.MeshStandardMaterial({ color: '#C9CDCB', metalness: 1, roughness: .09 });
const lacquer = (c) => new T.MeshPhysicalMaterial({ color: c, roughness: .38, envMapIntensity: .9, clearcoat: 1, clearcoatRoughness: .06 });
const mesh = (g, m) => { const o = new T.Mesh(g, m); o.castShadow = o.receiveShadow = true; world.add(o); return o; };

const H = 1.5, R = .78, TILT = .31, SEAT = -3.35, STACK = 3.05, BH = .66, BW = 2.15;
const tri = new T.Shape(); tri.moveTo(-1.02, .06); tri.lineTo(1.02, .06); tri.lineTo(.07, H - .2); tri.lineTo(-.07, H - .2); tri.closePath();
const wedgeG = new T.ExtrudeGeometry(tri, { depth: 1.7, bevelThickness: .06, bevelSize: .06, bevelSegments: 5 }); wedgeG.translate(0, 0, -.85);
mesh(wedgeG, lacquer(INK));
const beam = mesh(slab(8.7, .24, 1.5, .12, .05), chrome);
const seat = mesh(new T.TorusGeometry(.5, .1, 20, 60), lacquer(INK));
const axle = mesh(new T.CylinderGeometry(.17, .17, 1.86, 40).rotateX(Math.PI / 2), chrome);
axle.position.set(0, H, 0);

const paper = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; return [c.getContext('2d'), t, c]; };
const [bx, bt, bc] = paper(2048, 1024);
const ball = mesh(new T.SphereGeometry(R, 96, 64), new T.MeshPhysicalMaterial({ color: '#F2F4F0', emissive: '#fff', emissiveMap: bt, emissiveIntensity: 1, metalness: 1, roughness: .05, iridescence: 1, iridescenceIOR: 1.9, iridescenceThicknessRange: [240, 240] }));
ball.castShadow = false;
function paintBall() {
  bx.fillStyle = '#000'; bx.fillRect(0, 0, bc.width, bc.height);
  bx.fillStyle = '#fff'; bx.textAlign = 'center'; bx.textBaseline = 'middle';
  for (const x of [512, 1536]) { bx.font = '600 230px Geist, sans-serif'; bx.fillText('20', x, 480); bx.font = '500 84px Geist, sans-serif'; bx.fillText('USDC', x, 622); }
  bt.needsUpdate = true;
}
const blockG = slab(BW, BH, 1.4, .1, .045), faceG = new T.PlaneGeometry(BW * .94, BH * .8);
const blocks = [0, 1, 2].map(() => {
  const o = mesh(blockG, lacquer(LIME)), [g, t, c] = paper(1024, 268);
  const f = new T.Mesh(faceG, new T.MeshBasicMaterial({ map: t, transparent: true, toneMapped: false })); f.position.z = .706; o.add(f);
  o.say = (text, bad) => {
    g.clearRect(0, 0, c.width, c.height); g.fillStyle = INK; g.textAlign = 'center'; g.textBaseline = 'middle';
    let s = 160; do { g.font = `600 ${s -= 4}px Geist, sans-serif`; } while (g.measureText(text).width > 950);
    g.fillText(text, 512, 140); t.needsUpdate = true; o.material.color.set(bad ? RED : LIME);
  };
  return o;
});
// Fades the reflection the deeper it goes. It scales what is already drawn, so
// the page behind the canvas is never darkened.
renderer.autoClear = false;
const [fx, ft, fc] = paper(4, 512), fade = fx.createLinearGradient(0, 0, 0, 512);
fade.addColorStop(0, 'rgba(0,0,0,.74)'); fade.addColorStop(.5, 'rgba(0,0,0,.74)'); fade.addColorStop(.56, 'rgba(0,0,0,.9)'); fade.addColorStop(.6, 'rgba(0,0,0,1)'); fade.addColorStop(1, 'rgba(0,0,0,1)');
fx.fillStyle = fade; fx.fillRect(0, 0, fc.width, fc.height);
const glass = new T.Mesh(new T.PlaneGeometry(90, 44), new T.MeshBasicMaterial({ map: ft, transparent: true, depthTest: false, depthWrite: false, toneMapped: false, side: T.DoubleSide,
  blending: T.CustomBlending, blendSrc: T.ZeroFactor, blendDst: T.OneMinusSrcAlphaFactor, blendSrcAlpha: T.ZeroFactor, blendDstAlpha: T.OneMinusSrcAlphaFactor }));
glass.renderOrder = 9; scene.add(glass);

// ---------- the story, as a function of t ----------
const LAND = [1.55, 2.2, 2.9], HIT = .6, FREE = 3.08, END = 4.9;
const ring = (dt, amp, speed = 24, fade = 5) => (dt > 0 ? amp * Math.exp(-fade * dt) * Math.sin(speed * dt) : 0);
function angle(t, bad) {
  let a = t < HIT ? 0 : TILT * clamp((t - HIT) / .2) ** 2;
  if (t > HIT + .2) a -= Math.abs(ring(t - HIT - .2, .09, 17, 6));
  LAND.forEach((l, i) => { if (i < 2 || bad) a -= Math.abs(ring(t - l, bad && i === 2 ? .2 : .07, 13, 5)); });
  if (!bad && t > LAND[2]) { const k = (t - LAND[2]) / .22; a = k < 1 ? mix(TILT, -TILT, k * k) : -TILT + Math.abs(ring(t - LAND[2] - .22, .1, 15, 5)); }
  return a;
}
const P = new T.Vector3(), Q = new T.Vector3(), O = new T.Vector3(), HOVER = new T.Vector3();
const onBeam = (x, y, a, v) => v.set(x * Math.cos(a) - y * Math.sin(a), H + x * Math.sin(a) + y * Math.cos(a), 0);
function pose(t, bad, clock) {
  const a = angle(t, bad);
  beam.rotation.z = a; beam.position.set(0, H, 0);
  onBeam(SEAT, .17, a, seat.position); seat.rotation.set(Math.PI / 2, a, 0, 'ZXY'); seat.rotation.set(Math.PI / 2, -a, 0);
  // payout
  const rest = .12 + R * .93;
  onBeam(SEAT, rest, a, P); ball.rotation.set(0, 0, a);
  if (t < HIT) P.y += 8.5 * (1 - (t / HIT) ** 2);
  else if (!bad && t > FREE) {
    onBeam(SEAT, rest, angle(FREE, false), P);
    const k = clamp((t - FREE) / (END - FREE)), e = 1 - (1 - k) ** 2.6;
    Q.set(mix(P.x, HOVER.x, .25), HOVER.y + 3.2, HOVER.z * .3);
    P.multiplyScalar((1 - e) ** 2).addScaledVector(Q, 2 * e * (1 - e)).addScaledVector(HOVER, e * e);
    ball.rotation.set(Math.sin(e * Math.PI) * -.5, -(1 - e) * Math.PI * 4 + (Math.sin(clock * .7) * .16 - .42) * e, 0);
    P.y += Math.sin(clock * 1.3) * .09 * smooth(k);
  }
  ball.position.copy(P);
  // proof
  blocks.forEach((b, i) => {
    const l = LAND[i], drop = .62, k = (t - l + drop) / drop, lost = bad && i === 2;
    b.visible = k > 0;
    onBeam(STACK + [0, -.07, .05][i], .12 + BH * (i + .5) + .004 * i, a, O); b.rotation.set(0, [.03, -.05, .04][i], a);
    if (k < 1) { O.y += 9 * (1 - Math.max(0, k) ** 2); b.rotation.x = (1 - k) * .5; b.rotation.z = a + (1 - k) * .35 * (i - 1.3); }
    else if (lost) {
      // Not enough: it bounces off and comes to rest on the ground.
      const s = Math.min(t - l, 1.18); onBeam(STACK, .12 + BH * 2.5, TILT, O); const y0 = O.y, y = y0 + 3.4 * s - 6.1 * s * s, g = BH / 2;
      O.x -= .45 * s; O.z += 1.42 * s; O.y = Math.max(g, y); const turn = clamp(s / 1.1); b.rotation.set(turn * Math.PI * 2, -.25 * turn, mix(TILT, 0, turn));
    }
    b.position.copy(O);
  });
}

// ---------- framing ----------
// w: world width to fit, x and y: where the lever sits on screen (0 is centre).
const VIEWS = HOME ? {
  wide: { hero: { w: 14.6, x: .17, y: .165, yaw: -.3, pitch: .13, hover: [2.6, 4.25, 2.6] }, how: { w: 14.8, x: .2, y: .16, yaw: -.42, pitch: .16, hover: [-.6, 4.6, 2.4] } },
  tall: { hero: { w: 9.9, x: .0, y: .262, yaw: -.24, pitch: .13, hover: [-.7, 3.75, 1.4] }, how: { w: 9.9, x: 0, y: -.06, yaw: -.36, pitch: .16, hover: [-.6, 4.4, 1.2] } },
} : {
  wide: { hero: { w: 19, x: .25, y: .2, yaw: -.36, pitch: .13, hover: [-.8, 4.7, 2] } },
  tall: { hero: { w: 10.4, x: 0, y: .3, yaw: -.3, pitch: .14, hover: [-.6, 4.3, 1] } },
};
let W = 0, Hh = 0, slow = 0, sharp = 2;
function size() {
  const r = canvas.getBoundingClientRect(); if (!r.width || (r.width === W && r.height === Hh)) return;
  W = r.width; Hh = r.height;
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, W > 900 ? 1.75 : 2, sharp)); renderer.setSize(W, Hh, false);
}
const ptr = { x: 0, y: 0, sx: 0, sy: 0 };
if (matchMedia('(hover:hover)').matches) addEventListener('pointermove', (e) => { ptr.x = e.clientX / innerWidth - .5; ptr.y = e.clientY / innerHeight - .5; }, { passive: true });
function frameCam(k) {
  const set = VIEWS[W / Hh > 1 ? 'wide' : 'tall'], A = set.hero, B = set.how || A, v = {};
  for (const n of ['w', 'x', 'y', 'yaw', 'pitch']) v[n] = mix(A[n], B[n], k);
  HOVER.set(...A.hover).lerp(Q.set(...B.hover), k);
  ptr.sx += (ptr.x - ptr.sx) * .06; ptr.sy += (ptr.y - ptr.sy) * .06;
  const yaw = v.yaw + ptr.sx * .3, pitch = v.pitch + ptr.sy * .12, asp = W / Hh;
  const dist = Math.max(v.w, asp > 1 ? asp * 8.7 : 0) / 2 / (Math.tan(camera.fov * Math.PI / 360) * asp);
  camera.aspect = asp; camera.far = dist + 40;
  camera.position.set(Math.sin(yaw) * Math.cos(pitch) * dist, 1.6 + Math.sin(pitch) * dist, Math.cos(yaw) * Math.cos(pitch) * dist);
  camera.lookAt(0, 1.6, 0); glass.rotation.y = yaw;
  camera.setViewOffset(W, Hh, -v.x * W, -v.y * Hh, W, Hh);
}

// ---------- run ----------
const demo = window.fulcrumDemo || { labels: ['Code in description', 'Review over', '12,480 views'], bad: false, start: 0 };
let told = false, t = 0, seen = null, shown = true, last = 0, k = 0;
const how = HOME && document.getElementById('steps');
function tick(now) {
  requestAnimationFrame(tick);
  if (!shown || document.hidden) { last = now; return; }
  // Slow device: draw fewer pixels, once, instead of dropping frames.
  if (now - last > 30 && now - last < 400) { if (++slow === 45) { sharp = 1; W = 0; } } else if (slow < 45) slow = Math.max(0, slow - 1);
  const dt = Math.min(.05, (now - last) / 1000); last = now; size();
  if (demo.labels !== seen || demo.wasBad !== demo.bad) { seen = demo.labels; demo.wasBad = demo.bad; seen.forEach((s, i) => blocks[i].say(s, demo.bad && i === 2)); }
  let scrub = -1, want = 0;
  if (how) {
    const top = how.getBoundingClientRect().top, vh = innerHeight; want = smooth(1.35 - top / vh);
    // Progress through the three steps, 0 to 3.
    const p = clamp((.35 - top / vh) / 1.5, 0, 3);
    // The words of each step hold still and fade while the ground scrolls past.
    for (const li of how.children) { const r = li.getBoundingClientRect(); li.style.setProperty('--o', Math.min(smooth((.5 - r.top / vh) / .3), smooth((r.bottom / vh - .72) / .26)).toFixed(3)); }
    if (top < vh * .75) scrub = p < 1 ? mix(.02, 1.0, clamp(p / .5)) : p < 2 ? mix(1.0, 2.75, clamp((p - 1) / .6)) : mix(2.75, END + .1, clamp((p - 2) / .42));
  }
  k = still.matches ? want : mix(k, want, 1 - Math.exp(-9 * dt));
  if (scrub >= 0) t = still.matches ? scrub : mix(t, scrub, 1 - Math.exp(-7 * dt));
  else if (still.matches) t = 9;
  else { if (demo.restart) { t = demo.restart === 'proof' ? Math.min(t, LAND[0] - .62) : 0; demo.restart = 0; told = false; } t += dt; }
  if (!told && t > 3.15) { told = true; if (demo.done) demo.done(); }
  frameCam(k); pose(t, demo.bad && scrub < 0, still.matches ? 0 : now / 1000);
  // On the "how" part the example always passes, so its last weight is never red.
  if (seen) { const red = demo.bad && scrub < 0; if (blocks[2].red !== red) { blocks[2].red = red; blocks[2].say(red || !demo.bad ? seen[2] : demo.good, red); } }
  // A polished floor: the scene upside down first, dimmed, then the real one on top.
  renderer.clear(); world.scale.y = -1; glass.visible = true; sun.castShadow = false; renderer.render(scene, camera);
  renderer.clearDepth(); world.scale.y = 1; glass.visible = false; sun.castShadow = true; renderer.render(scene, camera);
}
new IntersectionObserver((e) => { shown = e[0].isIntersecting; }).observe(host);
Promise.race([Promise.all(['600', '500'].map((w) => document.fonts.load(w + ' 80px Geist'))), new Promise((r) => setTimeout(r, 2500))]).catch(() => {}).then(() => {
  paintBall(); document.documentElement.classList.add('has3d'); demo.restart = 1; if (window.fulcrumPlay) window.fulcrumPlay(true);
  requestAnimationFrame((n) => { last = n; tick(n); });
});
