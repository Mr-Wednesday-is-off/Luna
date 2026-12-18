/* Luna — surface observer.
   Stand anywhere on the Moon and watch Earth, the Sun and the stars from there.

   Positions come from the same lunar theory as Tonight's Moon (Meeus-style series; libration and sub-solar point
   after Meeus ch. 53). The skyline is computed from LOLA laser heights (the 1440x720 grid, about 7.6 km per sample),
   so large mountains and crater rims are real and small hills are not. The ground near your feet is generated
   texture, not data, in the old painted view; the 3D ground (ground.js) builds on the same heights. Stars: HYG v4.1 to magnitude 7.5 (CC BY-SA 4.0). Milky Way glow: NASA SVS Deep Star Maps 2020.
   Zodiacal light and the outer corona: a simplified model that follows the trends in published measurements
   (Leinert et al. 1998), in S10 units (one 10th-magnitude star per square degree). Planets: Astronomy Engine, seen from the Moon. */
(function () {
'use strict';
const DEG = Math.PI / 180, R_M = 1737400, EYE = 1.7;
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = a => { const n = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / n, a[1] / n, a[2] / n]; };
const sv = (lon, lat) => [Math.cos(lat * DEG) * Math.cos(lon * DEG), Math.cos(lat * DEG) * Math.sin(lon * DEG), Math.sin(lat * DEG)];
const w180 = a => ((a % 360) + 540) % 360 - 180;

let A = null, active = false, built = false, raf = 0, lastT = 0, STARS = null;
const O = { lat: 0, lon: 0, name: '', ms: Date.now(), speed: 3600, playing: true, yaw: 0, pitch: 20 * DEG, fov: 70,
  showEarthPath: true, showSunPath: true, dayStars: false, labels: true, hor: null, frame: null, g: null, pathAt: -1e15, ro: 0, ev: null };

/* ---------- geometry ---------- */
function frameAt(lat, lon) {
  const f = lat * DEG, l = lon * DEG;
  return { U: [Math.cos(f) * Math.cos(l), Math.cos(f) * Math.sin(l), Math.sin(f)], E: [-Math.sin(l), Math.cos(l), 0],
    N: [-Math.sin(f) * Math.cos(l), -Math.sin(f) * Math.sin(l), Math.cos(f)] };
}
// selenographic vector -> scene coordinates at the observer: x = east, y = up, z = south (camera looks along -z = north)
const toLocal = (d, F) => [dot(d, F.E), dot(d, F.U), -dot(d, F.N)];
const altAz = v => ({ alt: Math.asin(clamp(v[1], -1, 1)) / DEG, az: (Math.atan2(v[0], -v[2]) / DEG + 360) % 360 });
const fromAltAz = (alt, az) => [Math.sin(az * DEG) * Math.cos(alt * DEG), Math.sin(alt * DEG), -Math.cos(az * DEG) * Math.cos(alt * DEG)];

// Where everything is at time ms. The sub-point formula maps "direction from a body to the Moon" to the
// selenographic point facing that body, so a direction d seen from the Moon maps through -d.
function geom(ms) {
  const e = A.ephem(ms), subE = A.seleno(e.lam, e.beta, e.node, e.F);
  const ratio = e.dist / (e.sunR * 149597870.7);
  const lamH = e.sunLam + 180 + ratio * 57.296 * Math.cos(e.beta * DEG) * Math.sin((e.sunLam - e.lam) * DEG), betaH = ratio * e.beta;
  const subS = A.seleno(lamH, betaH, e.node, e.F);
  const sel = v => { const p = A.seleno(Math.atan2(-v[1], -v[0]) / DEG, Math.asin(clamp(-v[2], -1, 1)) / DEG, e.node, e.F); return sv(p.lon, p.lat); };
  return { e, subE, subS, sel, sun: sv(subS.lon, subS.lat), earth: sv(subE.lon, subE.lat), earthR: Math.asin(6371 / e.dist) / DEG };
}
// Earth seen from your spot rather than from the Moon's centre: you stand 1,737 km off-centre, which shifts Earth by up to 0.26°
// (enough to decide whether an eclipse is total where you are)
function topo(g) { const U = O.frame.U, R = 1737.4 + (O.hor ? O.hor.elev / 1000 : 0); g.earth = norm([g.earth[0] * g.e.dist - U[0] * R, g.earth[1] * g.e.dist - U[1] * R, g.earth[2] * g.e.dist - U[2] * R]); return g; }
function skyAt(ms) { const g = topo(geom(ms)), F = O.frame; return { g, sun: altAz(toLocal(g.sun, F)), earth: altAz(toLocal(g.earth, F)) }; }

/* ---------- skyline from LOLA heights ---------- */
const NAZ = 720;
/* Finer terrain, loaded on demand: 30° tiles at 16 px/degree (about 1.9 km) round wherever you stand, and the full
   64 px/degree (about 474 m) inside six hand-picked regions. Without them (offline single file) it falls back to the
   Atlas's 7.6 km grid. */
const TT = {}; let REGS = null, REG = null, REGL = [], loadTok = 0;
async function greyPixels(url) {
  const r = await fetch(url); if (!r.ok) throw new Error(url);
  const bmp = await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none' }), cv = document.createElement('canvas'); cv.width = bmp.width; cv.height = bmp.height;
  const cx = cv.getContext('2d', { willReadFrequently: true }); cx.drawImage(bmp, 0, 0); const d = cx.getImageData(0, 0, bmp.width, bmp.height).data, g = new Uint8Array(bmp.width * bmp.height);
  for (let i = 0; i < g.length; i++) g[i] = d[i * 4]; return { w: bmp.width, h: bmp.height, g };
}
// Ground brightness: the globe's 2.7 km colour map, times the region's finer WAC brightness ratio where there is one
// (stored as ratio x 127.5; Hapke-normalised, so it carries no shading of its own to double up with the 3D lighting).
function albAt(lat, lon) {
  let a = A.albedoAt(lat, lon);
  for (const r of REGL) { const im = r.imgData; if (!im) continue;
    const x = w180(lon - r.lon[0]) * im.w / (r.lon[1] - r.lon[0]) - 0.5, y = (r.lat[1] - lat) * im.h / (r.lat[1] - r.lat[0]) - 0.5;
    if (x >= 0 && y >= 0 && x < im.w - 1 && y < im.h - 1) { const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j, g = im.g, W = im.w;
      const v = (g[j * W + i] * (1 - fx) + g[j * W + i + 1] * fx) * (1 - fy) + (g[(j + 1) * W + i] * (1 - fx) + g[(j + 1) * W + i + 1] * fx) * fy;
      a *= clamp(v / 127.5, 0.5, 1.8); } break; }
  return a;
}
// Most terrain files store whole metres; the 5 m Apollo 17 core stores tenths of a metre about a base height.
const unscale = (rg, h) => { if (!rg.scale) return h; const f = new Float32Array(h.length); for (let i = 0; i < h.length; i++) f[i] = h[i] * rg.scale + rg.base; return f; };
async function loadTerrain(lat, lon, tok) {
  const keys = new Set(), lat0 = Math.max(-90, lat - 15), lat1 = Math.min(90, lat + 15), span = Math.abs(lat) + 15 > 80 ? 180 : Math.min(180, 15 / Math.cos(lat * DEG));
  for (let la = Math.floor((lat0 + 90) / 30) * 30 - 90; la < lat1; la += 30)
    for (let lo = lon - span; lo < lon + span + 30; lo += 30) keys.add(`${la}_${Math.floor((((lo % 360) + 360) % 360) / 30) * 30 % 360}`);
  const get = async (url) => { const r = await fetch(url); if (!r.ok) throw new Error(url); return A.decodeHeights(await r.arrayBuffer()); };
  await Promise.all([...keys].filter(k => !(k in TT)).map(k => get(`terrain/t16/${k}.png`).then(h => TT[k] = h, () => TT[k] = null)));
  if (tok !== loadTok) return false;   // a newer "Stand here" started while this one was loading
  // keep memory bounded: drop 1.9 km tiles this spot doesn't need once more than 24 are held (about 11 MB)
  const held = Object.keys(TT); if (held.length > 24) for (const k of held) if (!keys.has(k)) delete TT[k];
  for (const rg of REGS || []) if (rg.data && !(lat > rg.lat[0] - 1 && lat < rg.lat[1] + 1 && Math.abs(w180(lon - (rg.lon[0] + rg.lon[1]) / 2)) < Math.abs(w180(rg.lon[1] - rg.lon[0])) / 2 + 1)) rg.data = null;
  let regl = [];
  try {
    if (!REGS) REGS = (await (await fetch('terrain/regions.json')).json()).regions;
    // every region you're inside, finest first (the 25 m Taurus-Littrow close-up sits inside the 474 m Apollo 17 region)
    const inside = REGS.filter(r => lat > r.lat[0] + 0.05 && lat < r.lat[1] - 0.05 && w180(lon - r.lon[0]) > 0.05 && w180(lon - r.lon[1]) < -0.05)
      .sort((a, b) => (a.lat[1] - a.lat[0]) * (a.lon[1] - a.lon[0]) - (b.lat[1] - b.lat[0]) * (b.lon[1] - b.lon[0]));
    for (const rg of inside) { if (!rg.data) rg.data = unscale(rg, await get('terrain/' + rg.file)); regl.push(rg); }
    // the region's photometrically normalised WAC brightness (about 400 m), for the ground's albedo; optional
    const top = inside.find(r => !r.parent && r.img && r.img.m_per_px >= 100);
    if (top && !top.imgData) try { top.imgData = await greyPixels('terrain/' + top.img.file); } catch (_) {}
  } catch (_) {}
  if (tok !== loadTok) return false;
  REGL = regl; REG = regl[0] || null; return true;
}
function hT16(lat, lon) {
  const x = (((lon % 360) + 360) % 360) * 16 - 0.5, y = clamp((90 - lat) * 16 - 0.5, 0, 2878.999), X = Math.floor(x), Y = Math.floor(y), fx = x - X, fy = y - Y;
  const v = (xx, yy) => { xx = ((xx % 5760) + 5760) % 5760; const b = Math.floor(yy / 480), tile = TT[`${60 - b * 30}_${Math.floor(xx / 480) * 30}`]; return tile ? tile[(yy % 480) * 480 + xx % 480] : NaN; };
  return (v(X, Y) * (1 - fx) + v(X + 1, Y) * fx) * (1 - fy) + (v(X, Y + 1) * (1 - fx) + v(X + 1, Y + 1) * fx) * fy;
}
function hBest(lat, lon) {
  for (const r of REGL) { const x = w180(lon - r.lon[0]) * r.w / (r.lon[1] - r.lon[0]) - 0.5, y = (r.lat[1] - lat) * r.h / (r.lat[1] - r.lat[0]) - 0.5;
    if (x >= 0 && y >= 0 && x < r.w - 1 && y < r.h - 1) { const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j, h = r.data, W = r.w;
      return (h[j * W + i] * (1 - fx) + h[j * W + i + 1] * fx) * (1 - fy) + (h[(j + 1) * W + i] * (1 - fx) + h[(j + 1) * W + i + 1] * fx) * fy; } }
  const t = hT16(lat, lon); return Number.isFinite(t) ? t : hCoarse(lat, lon);
}
const hAt = hBest;
// Smooth (Catmull-Rom) heights for the 3D ground. Straight-line interpolation leaves slope creases along the data grid,
// which low sunlight turns into visible bands; this also feathers each region's edge into the coarser data around it.
const crs = (a, b, c, d, t) => b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
function bicubic(get, x, y) { const X = Math.floor(x), Y = Math.floor(y), fx = x - X, fy = y - Y, row = j => crs(get(X - 1, j), get(X, j), get(X + 1, j), get(X + 2, j), fx); return crs(row(Y - 1), row(Y), row(Y + 1), row(Y + 2), fy); }
function hSmooth(lat, lon, from = 0) {
  for (let k = from; k < REGL.length; k++) { const r = REGL[k], x = w180(lon - r.lon[0]) * r.w / (r.lon[1] - r.lon[0]) - 0.5, y = (r.lat[1] - lat) * r.h / (r.lat[1] - r.lat[0]) - 0.5;
    if (x >= 1 && y >= 1 && x < r.w - 2 && y < r.h - 2) { const h = r.data, W = r.w, v = bicubic((i, j) => h[j * W + i], x, y), w = clamp(Math.min(x - 1, y - 1, r.w - 2 - x, r.h - 2 - y) / 6, 0, 1);
      return w >= 1 ? v : v * w + hSmooth(lat, lon, k + 1) * (1 - w); } }
  const tx = (((lon % 360) + 360) % 360) * 16 - 0.5, ty = clamp((90 - lat) * 16 - 0.5, 1, 2877.999);
  const tv = (xx, yy) => { xx = ((xx % 5760) + 5760) % 5760; yy = clamp(yy, 0, 2879); const b = Math.floor(yy / 480), tile = TT[`${60 - b * 30}_${Math.floor(xx / 480) * 30}`]; return tile ? tile[(yy % 480) * 480 + xx % 480] : NaN; };
  const ts = bicubic(tv, tx, ty); if (Number.isFinite(ts)) return ts;
  const gx = (lon + 180) / 360 * 1440 - 0.5, gy = clamp((90 - lat) / 180 * 720 - 0.5, 1, 717.999);
  return bicubic((i, j) => A.heightAt(90 - (clamp(j, 0, 719) + 0.5) / 4, (i + 0.5) / 4 - 180), gx, gy);
}
function resAt(lat, lon) { // sample spacing of the finest data covering a point, in metres
  for (const r of REGL) if (lat > r.lat[0] && lat < r.lat[1] && w180(lon - r.lon[0]) > 0 && w180(lon - r.lon[1]) < 0) return r.m_per_px || 474;
  return Number.isFinite(hT16(lat, lon)) ? 1900 : 7600;
}
// The coarse grid's top and bottom rows each describe a single point (the pole), so blend toward their mean there
let polarMean = null;
function hCoarse(lat, lon) {
  if (!polarMean) { polarMean = [0, 0]; for (let k = 0; k < 144; k++) { polarMean[0] += A.heightAt(89.8, k * 2.5 - 180) / 144; polarMean[1] += A.heightAt(-89.8, k * 2.5 - 180) / 144; } }
  const h = A.heightAt(lat, lon), a = Math.abs(lat); if (a < 89.2) return h;
  return h + (polarMean[lat > 0 ? 0 : 1] - h) * Math.min((a - 89.2) / 0.6, 1);
}
function computeHorizon(lat0, lon0) {
  const f1 = lat0 * DEG, l1 = lon0 * DEG, h0 = hAt(lat0, lon0) + EYE;
  const hor = new Float32Array(NAZ), dist = new Float32Array(NAZ), nrm = new Float32Array(NAZ * 4), alb = new Float32Array(NAZ * 4);
  const steps = [], r0 = resAt(lat0, lon0); for (let s = Math.max(60, r0 * 3); s < 420000; s *= 1.05) steps.push(s);
  const F0 = frameAt(lat0, lon0);
  for (let i = 0; i < NAZ; i++) {
    const th = i / NAZ * 2 * Math.PI; let best = -1e9, bd = steps[0], bl = lat0, bo = lon0;
    for (const s of steps) {
      const d = s / R_M, la = Math.asin(Math.sin(f1) * Math.cos(d) + Math.cos(f1) * Math.sin(d) * Math.cos(th));
      const lo = l1 + Math.atan2(Math.sin(th) * Math.sin(d) * Math.cos(f1), Math.cos(d) - Math.sin(f1) * Math.sin(la));
      const h = hAt(la / DEG, lo / DEG), a = Math.atan2((R_M + h) * Math.cos(d) - (R_M + h0), (R_M + h) * Math.sin(d));
      if (a > best) { best = a; bd = s; bl = la / DEG; bo = lo / DEG; }
    }
    hor[i] = best / DEG; dist[i] = bd;
    // terrain normal at the skyline point, expressed in the observer's frame (for sunlit / shadowed slopes)
    const [dx, dy] = slopeAt(bl, bo, Math.max(3 * resAt(bl, bo), 75)), P = frameAt(bl, bo), n = norm([-dx, -dy, 1]);
    const ns = [n[0] * P.E[0] + n[1] * P.N[0] + n[2] * P.U[0], n[0] * P.E[1] + n[1] * P.N[1] + n[2] * P.U[1], n[0] * P.E[2] + n[1] * P.N[2] + n[2] * P.U[2]];
    const nl = toLocal(ns, F0); nrm.set([nl[0], nl[1], nl[2], 0], i * 4);
    alb.set([albAt(bl, bo), bd / R_M / DEG, best / DEG, 0], i * 4);
  }
  const [gx, gy] = slopeAt(lat0, lon0, Math.max(2 * r0, 50)), ln = norm([-gx, 1, gy]); // local ground normal in scene coords (x east, y up, z south)
  // smooth the per-azimuth normals and albedo over about ±2° so neighbouring columns don't band
  const sm = (src, w) => { const out = new Float32Array(src.length); for (let i = 0; i < NAZ; i++) for (let c = 0; c < 4; c++) { let s = 0; for (let j = -w; j <= w; j++) s += src[((i + j + NAZ) % NAZ) * 4 + c]; out[i * 4 + c] = s / (2 * w + 1); } return out; };
  return { hor, dist, nrm: sm(nrm, 4), alb: sm(alb, 4), ground: ln, alb0: albAt(lat0, lon0), elev: h0 - EYE };
}
function destPt(lat, lon, bearing, dist) {
  const f1 = lat * DEG, d = dist / R_M, la = Math.asin(Math.sin(f1) * Math.cos(d) + Math.cos(f1) * Math.sin(d) * Math.cos(bearing));
  return [la / DEG, lon + Math.atan2(Math.sin(bearing) * Math.sin(d) * Math.cos(f1), Math.cos(d) - Math.sin(f1) * Math.sin(la)) / DEG];
}
function slopeAt(lat, lon, s) { // east and north slope (dh/dx, dh/dy) from heights a distance s either side
  const h = (b) => { const p = destPt(lat, lon, b, s); return hAt(p[0], p[1]); };
  return [(h(Math.PI / 2) - h(-Math.PI / 2)) / (2 * s), (h(0) - h(Math.PI)) / (2 * s)];
}
function horAt(az) { const H = O.hor.hor, x = ((az % 360) + 360) % 360 / 360 * NAZ, i = Math.floor(x), f = x - i; return H[i % NAZ] * (1 - f) + H[(i + 1) % NAZ] * f; }
function sunClear(sky) { return clamp((sky.sun.alt - horAt(sky.sun.az) + 0.267) / 0.534, 0, 1); }

/* ---------- three.js scene ---------- */
let scene, cam, starPts, starMat, sunCore, sunGlare, earthMesh, earthMat, groundMesh, groundMat, earthPath, sunPath, nowDot, nrmTex, albTex, skyMat, skyMesh, earthGlare, planetPts;
const EPS0 = 23.4392911 * DEG, GAL_C = [266.405, -28.936];   // J2000 obliquity; galactic centre RA, Dec
const PLANETS = [['Mercury', 5200], ['Venus', 6400], ['Mars', 3600], ['Jupiter', 5000], ['Saturn', 4600], ['Uranus', 9000]];   // name, colour temperature for the dot
function sprite(stops, size) {
  const c = document.createElement('canvas'); c.width = c.height = size; const g = c.getContext('2d'), gr = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [o, col] of stops) gr.addColorStop(o, col); g.fillStyle = gr; g.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c); return new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, depthWrite: false, transparent: true }));
}
function kelvinRGB(K) { // approximate black-body colour, toned down so stars stay near white
  const t = K / 100; let r, g, b;
  r = t <= 66 ? 255 : 329.7 * Math.pow(t - 60, -0.1332); g = t <= 66 ? 99.47 * Math.log(t) - 161.1 : 288.1 * Math.pow(t - 60, -0.0755);
  b = t >= 66 ? 255 : t <= 19 ? 0 : 138.5 * Math.log(t - 10) - 305.0;
  const c = [r, g, b].map(v => clamp(v, 0, 255) / 255); return c.map(v => 0.4 + 0.6 * v);
}
const eqToEcl0 = (ra, de) => { const x = Math.cos(de * DEG) * Math.cos(ra * DEG), y = Math.cos(de * DEG) * Math.sin(ra * DEG), z = Math.sin(de * DEG);
  return [x, Math.cos(EPS0) * y + Math.sin(EPS0) * z, -Math.sin(EPS0) * y + Math.cos(EPS0) * z]; };
function build() {
  scene = new THREE.Scene(); cam = new THREE.PerspectiveCamera(O.fov, 1, 0.1, 5000);
  // stars: J2000 ecliptic unit vectors; one matrix per frame turns them into the local sky
  const n = STARS.n, d = STARS.d, pos = new Float32Array(n * 3), mag = new Float32Array(n), col = new Float32Array(n * 3), eps = 23.4392911 * DEG;
  for (let i = 0; i < n; i++) {
    const ra = d[4 * i] * DEG, de = d[4 * i + 1] * DEG, x = Math.cos(de) * Math.cos(ra), y = Math.cos(de) * Math.sin(ra), z = Math.sin(de);
    pos.set([x, Math.cos(eps) * y + Math.sin(eps) * z, -Math.sin(eps) * y + Math.cos(eps) * z], i * 3); mag[i] = d[4 * i + 2]; col.set(kelvinRGB(d[4 * i + 3] * 100), i * 3);
  }
  const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(pos, 3)); sg.setAttribute('mag', new THREE.BufferAttribute(mag, 1)); sg.setAttribute('scol', new THREE.BufferAttribute(col, 3));
  // stars: brightness follows flux (perceived roughly as its 0.45 power); stars fainter than the current limiting
  // magnitude fade out, so glare from daylight or a bright Earth hides the faint ones first
  starMat = new THREE.ShaderMaterial({ transparent: true, depthTest: false, depthWrite: false, uniforms: { M: { value: new THREE.Matrix3() }, ps: { value: 1 }, dim: { value: 1 }, lim: { value: 7.3 }, sat: { value: 1 } },
    vertexShader: `attribute float mag;attribute vec3 scol;uniform mat3 M;uniform float ps,dim,lim,sat;varying vec3 vC;varying float vA,vH;
      void main(){vec3 d=M*position;gl_Position=projectionMatrix*viewMatrix*vec4(d*1000.0,1.0);
      float f=pow(10.0,-0.4*(mag-1.0)),b=pow(f,0.33);
      gl_PointSize=clamp(1.9+2.4*pow(f,0.3),1.9,9.0)*ps;vH=clamp((1.5-mag)/3.0,0.0,1.0);
      vA=clamp(0.18+0.82*b,0.0,1.0)*dim*smoothstep(lim+0.35,lim-0.9,mag);vC=mix(vec3(1.0),scol,sat);}`,
    fragmentShader: `varying vec3 vC;varying float vA,vH;void main(){vec2 q=gl_PointCoord-0.5;float r2=dot(q,q)*4.0;if(r2>1.0)discard;
      float i=exp(-r2*3.5)*(1.0-vH*0.4)+vH*(exp(-r2*9.0)+0.3*exp(-r2*2.0)*(1.0-r2));gl_FragColor=vec4(vC,clamp(vA*i*1.15,0.0,1.0));}` });
  starPts = new THREE.Points(sg, starMat); starPts.frustumCulled = false; starPts.renderOrder = 0; scene.add(starPts);
  // planets: the same kind of dots, positions refreshed from Astronomy Engine (see planetsUpdate)
  const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(PLANETS.length * 3), 3));
  pg.setAttribute('mag', new THREE.BufferAttribute(new Float32Array(PLANETS.length).fill(99), 1));
  pg.setAttribute('scol', new THREE.BufferAttribute(new Float32Array(PLANETS.flatMap(([, K]) => kelvinRGB(K))), 3));
  planetPts = new THREE.Points(pg, starMat); planetPts.frustumCulled = false; planetPts.renderOrder = 0.5; scene.add(planetPts);
  // the sky itself: the Milky Way (NASA's map of the light of stars too faint to draw one by one), the zodiacal light
  // and gegenschein (sunlight scattered by dust between the planets) and, close to the Sun, the corona.
  // Everything is worked out in S10 brightness units and then put through one gentle tone curve.
  const mwTex = new THREE.TextureLoader().load('milkyway_4k.webp', () => { O.redraw = (O.redraw || 0) + 1; });
  mwTex.wrapS = THREE.RepeatWrapping; mwTex.minFilter = THREE.LinearMipmapLinearFilter; mwTex.anisotropy = 4;
  skyMat = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, side: THREE.BackSide,
    uniforms: { mw: { value: mwTex }, Mi: { value: new THREE.Matrix3() }, sunD: { value: new THREE.Vector3(0, 1, 0) }, pole: { value: new THREE.Vector3(0, 1, 0) },
      gMW: { value: 0 }, gZL: { value: 0 }, k: { value: 4.7e-5 }, thr: { value: 215 }, mwK: { value: 4000 }, cA: { value: 0 } },
    vertexShader: `varying vec3 vD;void main(){vD=position;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.0);}`,
    fragmentShader: `precision highp float;uniform sampler2D mw;uniform mat3 Mi;uniform vec3 sunD,pole;uniform float gMW,gZL,k,thr,mwK,cA;varying vec3 vD;
      const float EPS=0.40909280;
      // zodiacal light (S10) by helio-ecliptic longitude dl and latitude b, both in degrees: simplified, after the trends in Leinert et al. 1998
      float zodi(float dl,float b){dl=max(dl,12.0);float Ie=60.0+2400.0*pow(30.0/dl,2.3);
        float w=clamp(17.0+(dl-30.0)*0.33,10.0,55.0);return 70.0+(Ie-70.0)*exp(-abs(b)/w);}
      void main(){vec3 d=normalize(vD);
        // Milky Way: local direction -> J2000 ecliptic -> J2000 equatorial -> the map (RA 0h at the centre, RA increasing leftward)
        vec3 e=Mi*d;vec3 q=vec3(e.x,cos(EPS)*e.y-sin(EPS)*e.z,sin(EPS)*e.y+cos(EPS)*e.z);
        vec2 uv=vec2(fract(0.5-atan(q.y,q.x)/6.2831853),0.5+asin(clamp(q.z,-1.0,1.0))/3.1415927);
        vec2 gx=dFdx(uv),gy=dFdy(uv);gx.x-=floor(gx.x+0.5);gy.x-=floor(gy.x+0.5);
        vec3 mc=pow(textureGrad(mw,uv,gx,gy).rgb,vec3(2.2))*0.6;float ml=dot(mc,vec3(0.3,0.5,0.2));vec3 mcol=mc/max(ml,1e-5);
        ml=0.1*pow(ml/0.1,1.25);   // a little extra contrast: deeper dust lanes, darker gaps (the eye sees the bright clouds, not the faint wash)
        float sMW=ml*mwK*gMW;
        // zodiacal light, gegenschein, and the F and K corona inside about 12 degrees of the Sun
        float el=degrees(acos(clamp(dot(d,sunD),-1.0,1.0))),b=degrees(asin(clamp(dot(d,pole),-1.0,1.0)));
        vec3 dp=d-pole*dot(d,pole),sp=sunD-pole*dot(sunD,pole);float dl=degrees(acos(clamp(dot(normalize(dp+1e-6),normalize(sp+1e-6)),-1.0,1.0)));
        float zl=(zodi(dl,b)+60.0*exp(-pow((180.0-el)/11.0,2.0)))*0.55;
        float inner=6500.0*pow(15.0/max(el,0.27),2.4);
        vec3 ax=normalize(pole-sunD*dot(pole,sunD)),ay=cross(sunD,ax);vec3 r=d-sunD*dot(d,sunD);float th=atan(dot(r,ay),dot(r,ax));
        inner*=1.0+cA*smoothstep(5.0,0.6,el)*(0.55+0.45*cos(2.0*th))*(0.75+0.25*sin(5.0*th+1.7));   // brighter along the Sun's equator, with streamers
        zl=mix(zl,inner,1.0-smoothstep(10.0,16.0,el));
        float sZL=zl*gZL,s=sMW+sZL;
        float c=k*600.0*log(1.0+max(s-thr,0.0)/600.0);
        vec3 col=c*(mcol*sMW+vec3(1.0,0.94,0.84)*sZL)/max(s,1e-3);
        col=1.0-exp(-col*2.2);gl_FragColor=vec4(pow(col,vec3(1.0/2.2)),1.0);}` });
  skyMesh = new THREE.Mesh(new THREE.SphereGeometry(1500, 96, 48), skyMat); skyMesh.renderOrder = -1; skyMesh.frustumCulled = false; scene.add(skyMesh);
  sunGlare = sprite([[0, 'rgba(255,248,230,0.55)'], [0.1, 'rgba(255,240,215,0.22)'], [0.35, 'rgba(255,230,200,0.06)'], [1, 'rgba(255,220,190,0)']], 256); sunGlare.renderOrder = 1; scene.add(sunGlare);
  sunCore = sprite([[0, 'rgba(255,255,255,1)'], [0.42, 'rgba(255,253,245,1)'], [0.5, 'rgba(255,245,225,0.9)'], [0.56, 'rgba(255,240,215,0)'], [1, 'rgba(0,0,0,0)']], 128); sunCore.renderOrder = 2; scene.add(sunCore);
  earthMat = new THREE.ShaderMaterial({ transparent: true, depthTest: false, depthWrite: false,
    uniforms: { map: { value: A.earthTex }, sunL: { value: new THREE.Vector3() }, ex: { value: new THREE.Vector3() }, ey: { value: new THREE.Vector3() }, ez: { value: new THREE.Vector3() }, viewD: { value: new THREE.Vector3() }, ecl: { value: 0 } },
    vertexShader: `varying vec3 vN;void main(){vN=normalize(mat3(modelMatrix)*normal);gl_Position=projectionMatrix*viewMatrix*modelMatrix*vec4(position,1.0);}`,
    fragmentShader: `precision highp float;uniform sampler2D map;uniform vec3 sunL,ex,ey,ez,viewD;uniform float ecl;varying vec3 vN;
      void main(){vec3 n=normalize(vN);vec3 f=vec3(dot(n,ex),dot(n,ey),dot(n,ez));
      vec2 uv=vec2(atan(f.y,f.x)/6.2831853+0.5,asin(clamp(f.z,-1.0,1.0))/3.1415927+0.5);
      vec2 g=vec2(min(fwidth(uv.x),fwidth(fract(uv.x+0.5))),fwidth(uv.y));float lod=max(log2(max(g.x*2048.0,g.y*1024.0)),0.0);
      vec3 c=pow(textureLod(map,uv,lod).rgb,vec3(2.2));float d=dot(n,sunL),mu=max(dot(n,-viewD),0.0);
      vec3 day=c*max(d,0.0)*1.5;float rim=pow(1.0-mu,2.5);vec3 atm=vec3(0.3,0.55,1.0)*rim*smoothstep(-0.15,0.35,d)*0.8;
      vec3 red=vec3(1.0,0.32,0.08)*pow(1.0-mu,5.0)*ecl*1.8;vec3 col=1.0-exp(-(day+atm+red)*1.6);gl_FragColor=vec4(pow(col,vec3(1.0/2.2)),1.0);}` });
  earthMesh = new THREE.Mesh(new THREE.SphereGeometry(1, 96, 48), earthMat); earthMesh.renderOrder = 3; earthMesh.frustumCulled = false; scene.add(earthMesh);
  earthGlare = sprite([[0, 'rgba(200,220,255,0.30)'], [0.12, 'rgba(190,212,255,0.12)'], [0.4, 'rgba(180,205,255,0.03)'], [1, 'rgba(170,200,255,0)']], 256); earthGlare.renderOrder = 2.8; scene.add(earthGlare);
  const lineMat = (c, o) => new THREE.LineDashedMaterial({ color: c, transparent: true, opacity: o, dashSize: 6, gapSize: 6, depthTest: false, depthWrite: false });
  earthPath = new THREE.Line(new THREE.BufferGeometry(), lineMat(0x7fb8ff, 0.75)); earthPath.renderOrder = 2.5; earthPath.frustumCulled = false; scene.add(earthPath);
  sunPath = new THREE.Line(new THREE.BufferGeometry(), lineMat(0xffd27f, 0.55)); sunPath.renderOrder = 2.5; sunPath.frustumCulled = false; scene.add(sunPath);
  // ground: one column per skyline azimuth, from the skyline down to the nadir
  const rows = [0, 0.004, 0.012, 0.03, 0.06, 0.1, 0.16, 0.25, 0.38, 0.55, 0.75, 1], C = NAZ + 1, R = rows.length;
  const gp = new Float32Array(C * R * 3), gu = new Float32Array(C * R * 2), idx = [];
  for (let i = 0; i < C; i++) for (let j = 0; j < R; j++) { gu.set([i / NAZ, rows[j]], (i * R + j) * 2); }
  for (let i = 0; i < NAZ; i++) for (let j = 0; j < R - 1; j++) { const a = i * R + j, b = (i + 1) * R + j; idx.push(a, b, a + 1, b, b + 1, a + 1); }
  const gg = new THREE.BufferGeometry(); gg.setAttribute('position', new THREE.BufferAttribute(gp, 3)); gg.setAttribute('uv', new THREE.BufferAttribute(gu, 2)); gg.setIndex(idx);
  nrmTex = new THREE.DataTexture(new Float32Array(NAZ * 4), NAZ, 1, THREE.RGBAFormat, THREE.FloatType); nrmTex.wrapS = THREE.RepeatWrapping; nrmTex.magFilter = nrmTex.minFilter = THREE.NearestFilter;
  albTex = new THREE.DataTexture(new Float32Array(NAZ * 4), NAZ, 1, THREE.RGBAFormat, THREE.FloatType); albTex.wrapS = THREE.RepeatWrapping; albTex.magFilter = albTex.minFilter = THREE.NearestFilter;
  groundMat = new THREE.ShaderMaterial({ transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide,
    uniforms: { nrmT: { value: nrmTex }, albT: { value: albTex }, sunL: { value: new THREE.Vector3() }, sunAlt: { value: 0 }, sunVis: { value: 1 }, earthL: { value: new THREE.Vector3() }, earthLit: { value: 0 },
      gN: { value: new THREE.Vector3(0, 1, 0) }, alb0: { value: 1 } },
    vertexShader: `varying vec3 vD;varying vec2 vU;void main(){vD=position;vU=uv;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.0);}`,
    fragmentShader: `precision highp float;uniform sampler2D nrmT,albT;uniform vec3 sunL,earthL,gN;uniform float sunAlt,sunVis,earthLit,alb0;varying vec3 vD;varying vec2 vU;
      float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
      vec2 h22(vec2 p){float n=h21(p);return vec2(n,h21(p+n+17.1));}
      float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*f*(f*(f*6.0-15.0)+10.0);return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}
      // small craters on one cell grid: returns slope (dh/dx, dh/dz) and an albedo nudge; old craters are shallow, fresh ones steep and bright
      vec3 crat(vec2 p,float cell,float dens,float w){if(w<0.01)return vec3(0.0);vec2 g=p/cell,i=floor(g);vec3 s=vec3(0.0);
        for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){vec2 c=i+vec2(float(x),float(y));vec2 h=h22(c);if(h.x>dens)continue;
          vec2 ctr=(c+0.15+0.7*h22(c+3.7))*cell;float r=cell*(0.08+0.32*h.y*h.y*h.y);vec2 d=p-ctr;float q=length(d)/r;if(q>1.6||q<1e-4)continue;
          float fresh=h21(c+9.1);fresh*=fresh*fresh;float dep=mix(0.12,0.75,fresh);
          float sl=q<1.0?dep*q:-dep*0.45*exp(-pow((q-1.0)/0.25,2.0))*(q-1.0)*8.0;s.xy+=normalize(d)*sl;s.z+=(q<1.25?0.18*fresh:0.0);}
        return s*w;}
      void main(){vec3 d=normalize(vD);vec3 V=-d;
        // far terrain: the slope that makes the skyline in this direction, lit if the Sun clears its own horizon
        float xi=vU.x*720.0-0.5,xf=fract(xi),x0=(floor(xi)+0.5)/720.0,x1=x0+1.0/720.0;
        vec4 nr=mix(texture2D(nrmT,vec2(x0,0.5)),texture2D(nrmT,vec2(x1,0.5)),xf);vec4 al=mix(texture2D(albT,vec2(x0,0.5)),texture2D(albT,vec2(x1,0.5)),xf);
        float hz=asin(clamp(d.y,-1.0,1.0)),az=atan(d.x,-d.z);float skyA=max(radians(al.z),0.004);
        vec2 q=vec2(az*45.0,hz*45.0);float qw=length(fwidth(q));float rk=(vn(q)-0.5)*0.65+(vn(q*2.6+3.1)-0.5)*0.35*(1.0-smoothstep(0.3,0.9,qw*2.6));
        vec3 nf=normalize(mix(gN,normalize(nr.xyz),smoothstep(0.0,0.7,hz/skyA))+vec3(rk*0.08,0.0,rk*0.05));
        float dip=al.y;float farSun=smoothstep(-dip-0.6,-dip+0.4,sunAlt);
        float mu0f=max(dot(nf,sunL),0.0),muf=max(dot(nf,V),0.05);float ff=(0.6*2.0*mu0f/(mu0f+muf)+0.4*mu0f)*farSun;
        vec3 far=vec3(0.95,0.93,0.9)*al.x*(1.0+rk*0.3)*(ff+0.05*farSun*clamp(sunAlt/12.0,0.0,1.0))*0.16;
        // near ground: a flat plane 1.7 m below your eye, with invented regolith texture (labelled as such in the UI)
        vec3 near=vec3(0.0);
        if(d.y<0.02){float s=1.7/max(-d.y,0.0015);vec2 p=d.xz*s;float fw=length(fwidth(p));
          vec3 c1=crat(p,1.4,0.5,1.0-smoothstep(0.04,0.25,fw)),c2=crat(p,6.0,0.45,1.0-smoothstep(0.18,1.0,fw)),c3=crat(p,26.0,0.35,1.0-smoothstep(0.8,4.5,fw));
          float gw=1.0-smoothstep(0.01,0.06,fw),g1=vn(p*7.0)-0.5,g2=vn(p*7.0+vec2(0.37,0.11))-0.5;
          vec2 sl=c1.xy+c2.xy+c3.xy+vec2(g1,g2)*0.12*gw;
          vec3 n=normalize(gN+vec3(-sl.x,0.0,-sl.y));
          float mu0=max(dot(n,sunL),0.0),mu=max(dot(n,V),0.05);float f=0.6*2.0*mu0/(mu0+mu)+0.4*mu0;
          vec2 pr=mat2(0.866,0.5,-0.5,0.866)*p;float mott=((vn(pr*0.31)-0.5)*0.7+(vn(pr*0.83+5.3)-0.5)*0.3)*0.12*(1.0-smoothstep(1.0,6.0,fw));
          float a=alb0*(1.0+c1.z+c2.z+c3.z+mott);
          float fill=0.06*clamp(sunAlt/12.0,0.0,1.0)*sunVis; // light bounced from the sunlit ground around you
          near=vec3(0.95,0.93,0.9)*a*(f*sunVis+fill)*0.16;
          near+=vec3(0.55,0.65,0.85)*a*earthLit*max(dot(n,earthL),0.0)*0.03;}
        far+=vec3(0.55,0.65,0.85)*al.x*earthLit*max(dot(nf,earthL),0.0)*0.03;
        vec3 col=mix(near,far,smoothstep(-0.03,0.01,d.y));
        col+=vec3(0.0011,0.0012,0.0015); // not physical: a faint floor so the skyline shows against the stars on moonless far-side nights
        col=1.0-exp(-col*2.2);gl_FragColor=vec4(pow(col,vec3(1.0/2.2)),1.0);}` });
  groundMesh = new THREE.Mesh(gg, groundMat); groundMesh.renderOrder = 10; groundMesh.frustumCulled = false; scene.add(groundMesh);
  built = true;
}
function placeGround() {
  const H = O.hor, g = groundMesh.geometry, pos = g.attributes.position, uv = g.attributes.uv, R = pos.count / (NAZ + 1);
  for (let i = 0; i <= NAZ; i++) {
    const az = i / NAZ * 360, top = H.hor[i % NAZ];
    for (let j = 0; j < R; j++) { const t = uv.getY(i * R + j), alt = top - t * (top + 89.9), v = fromAltAz(alt, az); pos.setXYZ(i * R + j, v[0] * 100, v[1] * 100, v[2] * 100); }
  }
  pos.needsUpdate = true;
  nrmTex.image.data.set(H.nrm); nrmTex.needsUpdate = true; albTex.image.data.set(H.alb); albTex.needsUpdate = true;
  groundMat.uniforms.gN.value.set(H.ground[0], H.ground[1], H.ground[2]); groundMat.uniforms.alb0.value = H.alb0;
}

/* ---------- per-frame sky ---------- */
const V3 = (a, s = 1) => new THREE.Vector3(a[0] * s, a[1] * s, a[2] * s);
function overlapFrac(sep, rs, re) { // fraction of the Sun's disc covered by Earth's disc (angles in degrees)
  if (sep >= rs + re) return 0; if (sep <= re - rs) return 1; if (sep <= rs - re) return (re * re) / (rs * rs);
  const r1 = rs, r2 = re, d = sep, a1 = Math.acos(clamp((d * d + r1 * r1 - r2 * r2) / (2 * d * r1), -1, 1)), a2 = Math.acos(clamp((d * d + r2 * r2 - r1 * r1) / (2 * d * r2), -1, 1));
  return (r1 * r1 * (a1 - Math.sin(2 * a1) / 2) + r2 * r2 * (a2 - Math.sin(2 * a2) / 2)) / (Math.PI * r1 * r1);
}
function update() {
  const F = O.frame, g = topo(geom(O.ms)); O.g = g;
  const sunL = toLocal(g.sun, F), earthL = toLocal(g.earth, F), sunAA = altAz(sunL), earthAA = altAz(earthL);
  // star matrix: J2000 ecliptic -> ecliptic of date (precession in longitude) -> selenographic -> local
  const yrs = (O.ms - Date.UTC(2000, 0, 1, 12)) / 3.15576e10, p = 50.29 / 3600 * yrs * DEG, cp = Math.cos(p), sp = Math.sin(p);
  const cols = [[cp, sp, 0], [-sp, cp, 0], [0, 0, 1]].map(v => toLocal(g.sel(v), F));
  starMat.uniforms.M.value.set(cols[0][0], cols[1][0], cols[2][0], cols[0][1], cols[1][1], cols[2][1], cols[0][2], cols[1][2], cols[2][2]);
  skyMat.uniforms.Mi.value.set(cols[0][0], cols[0][1], cols[0][2], cols[1][0], cols[1][1], cols[1][2], cols[2][0], cols[2][1], cols[2][2]);
  skyMat.uniforms.pole.value.copy(V3(cols[2])); skyMat.uniforms.sunD.value.copy(V3(sunL));
  // Sun
  const sep = Math.acos(clamp(dot(g.sun, g.earth), -1, 1)) / DEG, cover = overlapFrac(sep, 0.267, g.earthR);
  const clear = sunClear({ sun: sunAA }), vis = (1 - cover) * clear;
  const sd = 900; sunCore.position.copy(V3(sunL, sd)); const cs = 2 * sd * Math.tan(0.267 * DEG) / 0.5; sunCore.scale.set(cs, cs, 1);
  sunGlare.position.copy(V3(sunL, sd)); const gsz = 2 * sd * Math.tan(9 * DEG); sunGlare.scale.set(gsz, gsz, 1); sunGlare.material.opacity = vis;
  sunCore.visible = cover < 0.999;
  // Earth, with its own day side, continents turned the right way, and a red ring of sunsets during an eclipse
  const ed = 500, er = ed * Math.tan(g.earthR * DEG); earthMesh.position.copy(V3(earthL, ed)); earthMesh.scale.setScalar(er);
  const e = g.e, eps = (23.4393 - 4e-7 * e.d) * DEG, th = (280.46061837 + 360.98564736629 * e.d) * DEG, ce = Math.cos(eps), se = Math.sin(eps);
  const eqToEcl = v => [v[0], ce * v[1] + se * v[2], -se * v[1] + ce * v[2]];
  const ax = [[Math.cos(th), Math.sin(th), 0], [-Math.sin(th), Math.cos(th), 0], [0, 0, 1]].map(v => toLocal(g.sel(eqToEcl(v)), F));
  const u = earthMat.uniforms; u.sunL.value.copy(V3(sunL)); u.ex.value.copy(V3(ax[0])); u.ey.value.copy(V3(ax[1])); u.ez.value.copy(V3(ax[2])); u.viewD.value.copy(V3(earthL));
  u.ecl.value = 1 - clamp((sep - g.earthR + 0.1) / (0.267 * 2 + 0.4), 0, 1);
  // ground light: direct sunlight, plus earthshine from however much of Earth's day side faces us
  const earthLit = (1 - dot(g.sun, g.earth)) / 2 * clamp((earthAA.alt + g.earthR) / (2 * g.earthR), 0, 1);
  const gu = groundMat.uniforms; gu.sunL.value.copy(V3(sunL)); gu.sunAlt.value = sunAA.alt; gu.sunVis.value = vis; gu.earthL.value.copy(V3(earthL)); gu.earthLit.value = earthLit;
  // stars fade to nothing in daylight unless asked for: glare from sunlit ground hides them from eyes and cameras
  const day = sunAA.alt > -1 ? clamp((sunAA.alt + 1) / 3, 0, 1) * Math.max(vis, 0.15) : 0;
  // A bright Earth up at night: the sky stays black (no air to scatter Earthlight), but Earth and the ground it lights
  // keep your eyes from fully dark-adapting, so faint stars and the Milky Way fade somewhat. An estimate, not a measurement.
  const eUp = clamp((earthAA.alt - horAt(earthAA.az) + g.earthR) / (2 * g.earthR), 0, 1), eFrac = (1 - dot(g.sun, g.earth)) / 2, eGlare = eFrac * eUp * (1 - day);
  const adapt = (1 - day) * (1 - day) * (1 - 0.35 * eGlare);
  skyMat.uniforms.gMW.value = O.dayStars ? Math.max(adapt, 1 - 0.35 * eGlare) : adapt; skyMat.uniforms.gZL.value = adapt; skyMat.uniforms.cA.value = 1;
  starMat.uniforms.lim.value = O.dayStars ? 7.3 : 7.3 - 3.5 * day - 1.2 * eGlare;
  earthGlare.position.copy(V3(earthL, 490)); const egs = 2 * 490 * Math.tan(14 * DEG); earthGlare.scale.set(egs, egs, 1);
  earthGlare.material.opacity = Math.pow(eFrac, 1.5) * eUp * (1 - 0.7 * day); earthGlare.visible = earthGlare.material.opacity > 0.01;
  planetsUpdate();
  if (G3 && O.g3) LunaGround.frame(G3, { sunL: V3(sunL), earthL: V3(earthL), sunVis: 1 - cover, earthLit: eFrac * eUp, steps: innerWidth < 760 ? 30 : 44, face: [Math.sin(O.yaw), -Math.cos(O.yaw)] });
  starMat.uniforms.dim.value = O.dayStars ? 1 : (1 - 0.93 * day) * (1 - 0.25 * eGlare);
  starMat.uniforms.ps.value = A.renderer.getPixelRatio() * Math.min(Math.sqrt(70 / O.fov), 2.2);
  O.now = { sunAA, earthAA, sep, cover, clear, vis, earthLit, earthFrac: eFrac, eGlare, adapt };
  if (Math.abs(O.ms - O.pathAt) > 12 * 36e5) buildPaths();
}
// Planets as seen from the Moon (Moon-centred, so even Venus at its closest is in the right place), refreshed every
// few simulated hours. Needs Astronomy Engine, which loads in the background; until then there are simply no planets.
function planetsUpdate() {
  const Ast = window.Astronomy; if (!Ast || !planetPts || Math.abs(O.ms - (O.plAt || -1e15)) < 3 * 36e5) return;
  O.plAt = O.ms;
  try {
    const tm = Ast.MakeTime(new Date(O.ms)), moon = Ast.GeoMoon(tm), pos = planetPts.geometry.attributes.position, mag = planetPts.geometry.attributes.mag, ce = Math.cos(EPS0), se = Math.sin(EPS0);
    O.planets = PLANETS.map(([nm], i) => {
      const v = Ast.GeoVector(nm, tm, true), x = v.x - moon.x, y = v.y - moon.y, z = v.z - moon.z, r = Math.hypot(x, y, z);
      const p = [x / r, (ce * y + se * z) / r, (-se * y + ce * z) / r], m = Ast.Illumination(nm, tm).mag;
      pos.setXYZ(i, p[0], p[1], p[2]); mag.setX(i, m); return { nm, p, mag: m };
    });
    pos.needsUpdate = true; mag.needsUpdate = true;
  } catch (e) { O.planets = null; }
}
function buildPaths() {
  O.pathAt = O.ms; const F = O.frame, ep = [], spt = []; let emin = 90, emax = -90, lmin = 1e9, lmax = -1e9, bmin = 1e9, bmax = -1e9, nv = 0, nt = 0;
  for (let h = -14 * 24; h <= 14 * 24; h += 2) {
    const g = topo(geom(O.ms + h * 36e5)), el = toLocal(g.earth, F), a = altAz(el); ep.push(V3(el, 950)); emin = Math.min(emin, a.alt); emax = Math.max(emax, a.alt);
    nt++; if (a.alt > horAt(a.az) - g.earthR) nv++;
    lmin = Math.min(lmin, g.subE.lon); lmax = Math.max(lmax, g.subE.lon); bmin = Math.min(bmin, g.subE.lat); bmax = Math.max(bmax, g.subE.lat);
    if (h % 4 === 0) spt.push(V3(toLocal(g.sun, F), 950));
  }
  earthPath.geometry.setFromPoints(ep); earthPath.computeLineDistances(); sunPath.geometry.setFromPoints(spt); sunPath.computeLineDistances();
  O.month = { emin, emax, lon: [lmin, lmax], lat: [bmin, bmax], visFrac: nv / nt };
}

/* ---------- rendering and view ---------- */
function look() {
  cam.fov = O.fov; cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix();
  cam.position.set(0, 0, 0); const d = fromAltAz(O.pitch / DEG, O.yaw / DEG); cam.up.set(0, 1, 0); cam.lookAt(d[0], d[1], d[2]);
  earthPath.visible = O.showEarthPath; sunPath.visible = O.showSunPath;
}
function frame(now) {
  if (!active) return;
  const dt = Math.max(0, Math.min(now - lastT, 100)); lastT = now;   // a frame's timestamp can precede the last clock reading after long work: never run time backwards
  // keep the 3D ground smooth: lower the drawing resolution after sustained slow frames, raise it back when there's headroom
  if (O.g3 && O.playing && !document.hidden) {
    O.slow = dt > 45 ? (O.slow || 0) + 1 : 0;
    O.fast = dt < 21 ? (O.fast || 0) + 1 : 0;
    if (O.slow >= 25 || O.fast >= 160) {
      const ratio = A.renderer.getPixelRatio(), target = Math.min(O.originalRatio, Math.max(.65, ratio * (O.slow ? .82 : 1.1)));
      if(Math.abs(target-ratio)>.01) A.renderer.setPixelRatio(target);
      O.slow=O.fast=0;
    }
  }
  if (O.playing) O.ms += dt * O.speed; // O.ms is in milliseconds and O.speed is simulated seconds per real second, so real ms × speed = simulated ms
  const key = [O.ms, O.yaw, O.pitch, O.fov, innerWidth, innerHeight, O.showEarthPath, O.showSunPath, O.labels, ($('#sdock') || {}).className, O.redraw].join();
  if (O.playing || key !== O.lastKey || now - O.lastDraw > 1000) {
    O.lastKey = key; O.lastDraw = now; O._vr = null;
    update(); look();
    const r = A.renderer; r.setRenderTarget(null); r.clear(); r.render(scene, cam);
    if (G3 && O.g3) LunaGround.render(G3, r, cam);
    labels();
  }
  if (now - O.ro > 250) { O.ro = now; readout(); }
  raf = requestAnimationFrame(frame);
}
const _p = new THREE.Vector3();
function place(el, v, show) {
  if (!show) { el.style.transform = 'translate(-9999px,0)'; return; }
  _p.copy(v).project(cam); if (_p.z > 1 || Math.abs(_p.x) > 1.1 || Math.abs(_p.y) > 1.1) { el.style.transform = 'translate(-9999px,0)'; return; }
  el.style.transform = `translate(${((_p.x + 1) / 2 * innerWidth).toFixed(1)}px,${((1 - _p.y) / 2 * innerHeight).toFixed(1)}px)`;
}
// The part of the screen not covered by controls: the dock on the left (desktop) and the time bar at the bottom.
function visRect() {
  if (O._vr) return O._vr;
  const bar = $('#obsbar'), dock = $('#sdock'), wide = innerWidth >= 760;
  const left = wide && dock && !dock.classList.contains('min') ? dock.getBoundingClientRect().right + 12 : 12;
  const bottom = bar && bar.offsetHeight ? bar.getBoundingClientRect().top - 10 : innerHeight - 16;
  return (O._vr = { left, right: innerWidth - 12, top: 70, bottom: Math.max(bottom, 270) });
}
// Face azimuth az with the skyline about a quarter of the way up from the bottom of the clear area, so you always
// start with the ground in view and the sky above it.
function frameHorizon(az, fov) {
  if (fov) O.fov = fov;
  const r = visRect(), y = r.top + 0.74 * (r.bottom - r.top), ndc = 1 - 2 * y / innerHeight, h = Math.max(horAt(az), 0);
  O.yaw = az * DEG; O.pitch = clamp(h * DEG - Math.atan(ndc * Math.tan(O.fov * DEG / 2)), -80 * DEG, 80 * DEG);
}
// Opening view: the skyline in the lower part of the screen and, if it can be done with a field of view up to 90°,
// the target (Earth or the Sun) in the same frame. Otherwise the edge chip points to it.
function frameStart(az, alt, fov0) {
  frameHorizon(az, fov0);
  if (alt == null) return;
  const r = visRect(), h = Math.max(horAt(az), 0) * DEG, a = alt * DEG, nd = y => 1 - 2 * y / innerHeight;
  const nTop = nd(r.top + 46), nBot = nd(r.top + 0.9 * (r.bottom - r.top)), n74 = nd(r.top + 0.74 * (r.bottom - r.top));
  for (let f = fov0; f <= 90; f += 5) {
    const T = Math.tan(f * DEG / 2), pMin = a - Math.atan(nTop * T), pMax = h - Math.atan(nBot * T), p74 = h - Math.atan(n74 * T);
    if (pMin <= pMax) { O.fov = f; O.pitch = Math.max(pMin, p74); return; }
  }
}
// When Earth or the Sun is up but off screen, a chip at the edge points to it; tap it to look there.
const _q = new THREE.Vector3();
function edgeChip(el, obj, up, avoid) {
  if (!up) { el.style.transform = 'translate(-9999px,0)'; return null; }
  _p.copy(obj.position).project(cam); const vr = visRect(), sx = (_p.x + 1) / 2 * innerWidth, sy = (1 - _p.y) / 2 * innerHeight;
  if (_p.z < 1 && sx > vr.left + 8 && sx < vr.right - 8 && sy > vr.top + 8 && sy < vr.bottom - 8) { el.style.transform = 'translate(-9999px,0)'; return null; }   // in the clear area, not behind a panel
  _q.copy(obj.position).applyMatrix4(cam.matrixWorldInverse); let dx = _q.x, dy = _q.y;
  if (_q.z > 0) { dx = dx < 0 ? -1 : 1; dy = clamp(dy / (Math.abs(_q.x) + Math.abs(dy) + 1e-9), -0.3, 0.3); }   // behind you: point left or right, the way to turn
  if (Math.hypot(dx, dy) < 1e-6) dy = 1;
  const r = visRect(), cx = (r.left + r.right) / 2, cy = (r.top + r.bottom) / 2, ang = Math.atan2(dy, dx), ux = Math.cos(ang), uy = -Math.sin(ang);
  const w = el.offsetWidth || 90, h = el.offsetHeight || 32, hx = (r.right - r.left) / 2 - w / 2 - 6, hy = (r.bottom - r.top) / 2 - h / 2 - 6;
  const s = Math.min(Math.abs(ux) > 1e-6 ? hx / Math.abs(ux) : 1e9, Math.abs(uy) > 1e-6 ? hy / Math.abs(uy) : 1e9);
  let x = cx + ux * s - w / 2, y = cy + uy * s - h / 2;
  if (avoid && x < avoid.x + avoid.w + 6 && avoid.x < x + w + 6 && y < avoid.y + avoid.h + 6 && avoid.y < y + h + 6) {   // don't sit on the other chip
    if (Math.abs(uy * hx) > Math.abs(ux * hy)) x = x + w / 2 < avoid.x + avoid.w / 2 ? avoid.x - w - 8 : avoid.x + avoid.w + 8;
    else y = y + h / 2 < avoid.y + avoid.h / 2 ? avoid.y - h - 8 : avoid.y + avoid.h + 8;
    x = clamp(x, r.left + 4, r.right - w - 4); y = clamp(y, r.top + 4, r.bottom - h - 4);   // stay inside the clear area
  }
  el.querySelector('i').style.transform = `rotate(${(-ang / DEG).toFixed(0)}deg)`;
  el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`;
  return { x, y, w, h };
}
function labels() {
  const n = O.now, F = O.frame, g = O.g, show = O.labels;
  const eUp = n.earthAA.alt > horAt(n.earthAA.az) - g.earthR, sUp = n.sunAA.alt > horAt(n.sunAA.az) - 0.3;
  place($('#slEarth'), earthMesh.position, show && eUp);
  place($('#slSun'), sunCore.position, show && sUp);
  edgeChip($('#slSunArrow'), sunCore, sUp, edgeChip($('#slEarthArrow'), earthMesh, eUp));
  for (const [i, az] of [[0, 0], [1, 90], [2, 180], [3, 270]]) place($('#slC' + i), V3(fromAltAz(Math.max(horAt(az), 0) + 1.2, az), 100), true);
  const M = starMat.uniforms.M.value.elements, dimmed = starMat.uniforms.dim.value < 0.5;
  const mv = p => [M[0] * p[0] + M[3] * p[1] + M[6] * p[2], M[1] * p[0] + M[4] * p[1] + M[7] * p[2], M[2] * p[0] + M[5] * p[1] + M[8] * p[2]];
  const upBy = (v, m) => { const a = altAz(v); return a.alt > horAt(a.az) + m; };
  for (const L of O.starLbl) { const v = mv(L.p); place(L.el, V3(v, 1000), show && !dimmed && O.fov < 80 && upBy(v, 0.5)); }
  const lim = starMat.uniforms.lim.value, gz = skyMat.uniforms.gZL.value, sunDown = n.clear < 0.02 && n.cover < 0.98, S = O.g ? toLocal(O.g.sun, F) : [0, 1, 0];
  PLANETS.forEach((_, i) => { const P = O.planets && O.planets[i], v = P && mv(P.p); place($('#slP' + i), v ? V3(v, 1000) : null, !!(show && P && P.mag < lim - 0.6 && upBy(v, 0.3))); });
  const gc = mv(O.galC); place($('#slMW'), V3(gc, 1000), show && skyMat.uniforms.gMW.value > 0.45 && upBy(gc, 3));
  const P = [M[6], M[7], M[8]], X = norm([P[1] * S[2] - P[2] * S[1], P[2] * S[0] - P[0] * S[2], P[0] * S[1] - P[1] * S[0]]), c25 = Math.cos(25 * DEG), s25 = Math.sin(25 * DEG);
  const z1 = S.map((s, k) => c25 * s + s25 * X[k]), z2 = S.map((s, k) => c25 * s - s25 * X[k]), zl = z1[1] > z2[1] ? z1 : z2;
  place($('#slZL'), V3(zl, 1000), show && sunDown && gz > 0.4 && n.sunAA.alt > horAt(n.sunAA.az) - 18 && upBy(zl, 3));
  const anti = S.map(s => -s); place($('#slGS'), V3(anti, 1000), show && sunDown && gz > 0.6 && upBy(anti, 6));
}
const fmtDur = h => h >= 48 ? `${Math.floor(Math.round(h) / 24)} days ${Math.round(h) % 24} h` : h >= 1.5 ? `${Math.round(h)} hours` : `${Math.max(1, Math.round(h * 60))} minutes`;
const dirName = az => ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'][Math.round(az / 45) % 8];
function nextSunEvent(rise, from = O.ms) { // first time the Sun's centre crosses the computed skyline
  const f = t => { const s = skyAt(t).sun; return s.alt - horAt(s.az); };
  let t0 = from, v0 = f(t0); const step = 36e5;
  for (let k = 0; k < 24 * 33; k++) {
    const t1 = t0 + step, v1 = f(t1);
    if (rise ? v0 < 0 && v1 >= 0 : v0 >= 0 && v1 < 0) { let a = t0, b = t1; for (let j = 0; j < 14; j++) { const m = (a + b) / 2, vm = f(m); if (rise ? vm < 0 : vm >= 0) a = m; else b = m; } return b; }
    t0 = t1; v0 = v1;
  }
  return null;
}
function readout() {
  const n = O.now, g = O.g, when = new Date(O.ms);
  $('#obTime').textContent = when.toLocaleString([], { timeZoneName: 'short', weekday: 'short', month: 'short', day: 'numeric', year: when.getFullYear() !== new Date().getFullYear() ? 'numeric' : undefined, hour: 'numeric', minute: '2-digit' });
  const lt = ((12 + w180(O.lon - g.subS.lon) / 15) % 24 + 24) % 24, ltS = `${Math.floor(lt)}:${String(Math.floor(lt % 1 * 60)).padStart(2, '0')}`;
  if (!O.ev || O.ms < O.ev.at || (O.ev.t ? O.ms > O.ev.t : O.ms - O.ev.at > 24 * 36e5)) {
    const up = n.clear > 0.5; const t = nextSunEvent(!up); O.ev = { at: O.ms, up, t };
  }
  const ev = O.ev, sunTxt = n.cover > 0.02 ? `${Math.round(n.cover * 100)}% hidden behind Earth` : (ev.up ? (n.sunAA.alt >= 0.5 ? `Up, ${n.sunAA.alt.toFixed(1)}° high` : 'On the skyline') : (n.sunAA.alt > 0 ? 'Hidden behind the skyline' : 'Below the horizon'));
  const evTxt = ev.t ? `${ev.up ? 'Sets' : 'Rises'} in ${fmtDur((ev.t - O.ms) / 36e5)}` : (ev.up ? 'Does not set this month' : 'Does not rise this month');
  const eUp = n.earthAA.alt > horAt(n.earthAA.az) - g.earthR, m = O.month;
  const earthTxt = eUp ? `${n.earthAA.alt.toFixed(1)}° up in the ${dirName(n.earthAA.az)}, ${Math.round(n.earthFrac * 100)}% lit` : (m.emax < -g.earthR ? 'Never visible from here' : m.visFrac === 0 ? 'Hidden by the terrain all month' : n.earthAA.alt > 0 ? 'Behind the skyline' : 'Below the horizon');
  $('#obRO').innerHTML = `<span>Sun</span><span>${sunTxt}<br><small>${evTxt}</small></span><span>Earth</span><span>${earthTxt}</span>` +
    `<span>Lunar time</span><span>${ltS} <small>(a lunar day lasts 29.5 Earth days)</small></span>` +
    (m.emax > -g.earthR ? `<span>Earth this month</span><span>stays between ${m.emin.toFixed(1)}° and ${m.emax.toFixed(1)}° high</span>` : '') +
    (O.skyOpen ? `<span>Open sky</span><span>${Math.round(O.skyOpen * 100)}%<br><small>space radiation about ${(Math.round(1369 * O.skyOpen / 10) * 10).toLocaleString()} μSv a day</small></span>` : '');
  $('#obSpeedV').textContent = O.playing ? SPEEDS.find(s => s[0] === O.speed)[1] : 'paused';
  $('#obPlay').textContent = O.playing ? 'Pause' : 'Play';
  $('#obBarPlay').textContent = O.playing ? '❚❚' : '▶';
  $('#obBarTime').innerHTML = `${when.toLocaleDateString([], { month: 'short', day: 'numeric' })} ${when.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}<small>${O.playing ? SPEEDS.find(s => s[0] === O.speed)[1] : 'paused'}</small>`;
  explain();
}
function explain() {
  const m = O.month, g = O.g, n = O.now; let t;
  if (m.emax >= -g.earthR && m.visFrac === 0) t = `<b>Earth is hidden here.</b> It's above the flat horizon for part of the month, but the surrounding mountains or crater walls block it the whole time.`;
  else if (m.emax < -g.earthR) t = `<b>Earth never rises here.</b> This is the far side, which always faces away from Earth because the Moon turns exactly once per orbit. It isn't dark, though: it gets the same two weeks of sunshine and two weeks of night as the near side.`;
  else if (m.visFrac === 1) t = `<b>Earth never moves far.</b> The Moon turns once per orbit, so from here Earth hangs in the same part of the sky. It never rises or sets; it only traces the small loop shown by the blue dashes over a month. That wobble (libration) comes from the Moon's tilted, slightly oval orbit. Meanwhile the Sun crawls across the sky: two weeks of daylight, two weeks of night.`;
  else t = `<b>Earth rises and sets once a month here.</b> You're near the edge of the side that faces Earth, and the monthly wobble (libration, the blue loop) carries Earth up over your horizon and back down again.`;
  if (O.ev && !O.ev.t && !O.ev.up) t += Math.abs(O.lat) > 75 ? ` <b>No sunrise this month.</b> Near the poles the Sun skims along the horizon, and here the skyline hides it completely. Permanently shadowed crater floors like this are among the coldest places known in the solar system and can trap water ice.` : ` <b>No sunrise this month:</b> the skyline hides the Sun the whole time.`;
  else if (O.ev && !O.ev.t && O.ev.up) t += ` <b>No sunset this month.</b> Near the poles some high ground stays sunlit for most of the year.`;
  const below = horAt(n.sunAA.az) - n.sunAA.alt;
  if (n.clear < 0.02 && n.cover < 0.98) {
    if (below < 12) t += ` <b>The glow on the horizon.</b> The Sun is just below the skyline. With no air in the way, its outer atmosphere (the corona) and the zodiacal light, sunlight scattered by dust between the planets, rise from the horizon before every lunar sunrise and linger after every sunset. Apollo crews photographed them from lunar orbit.`;
    else if (n.eGlare > 0.35) t += ` <b>Night under a bright Earth.</b> The sky stays black, since there's no air to scatter Earthlight, and the stars don't twinkle. But Earth is the brightest thing in the sky and lights up the ground, so your eyes can't fully adjust: the faintest stars and the Milky Way fade a little.`;
    else t += ` <b>A truly dark night.</b> No air, so the stars are steady points that don't twinkle, and there's no airglow or light pollution. ${m.emax < -g.earthR ? 'With Earth never in the sky, this' : 'With Earth dim or out of sight, this'} is one of the darkest skies you could stand under anywhere near Earth. Look for the dark dust lanes in the Milky Way, and the faint gegenschein: sunlight reflected straight back by dust on the far side of us from the Sun.`;
  }
  if (n.cover > 0.02) t += ` <b>Eclipse.</b> Earth is passing in front of the Sun. On Earth this is a lunar eclipse, and the red ring is every sunrise and sunset on Earth at once, lighting the Moon red.`;
  $('#obExplain').innerHTML = t;
}

/* ---------- input ---------- */
const ptrs = new Map(); let g2 = null, downAt = null;
function onDown(e) { if (!active) return; e.stopImmediatePropagation(); try { A.canvas.setPointerCapture(e.pointerId); } catch (_) {} ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY }); g2 = null; downAt = { x: e.clientX, y: e.clientY, t: performance.now() }; }
function onMove(e) {
  if (!active || !ptrs.has(e.pointerId)) return; e.stopImmediatePropagation();
  const p = ptrs.get(e.pointerId), dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
  if (ptrs.size === 1) { const k = O.fov * DEG / innerHeight; O.yaw -= dx * k; O.pitch = clamp(O.pitch + dy * k, -89 * DEG, 89 * DEG); }
  else if (ptrs.size === 2) { const [a, b] = [...ptrs.values()], d = Math.hypot(a.x - b.x, a.y - b.y); if (g2) zoomBy(g2 / d); g2 = d; }
}
function onUp(e) {
  if (!active) return; e.stopImmediatePropagation(); ptrs.delete(e.pointerId); if (ptrs.size < 2) g2 = null;
  if (downAt && e.type === 'pointerup' && Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) < 8) tap(e.clientX, e.clientY); downAt = null;
}
function onWheel(e) { if (!active) return; e.preventDefault(); e.stopImmediatePropagation(); zoomBy(Math.exp(clamp(e.deltaY, -120, 120) * 0.0022)); }
function zoomBy(f) { O.fov = clamp(O.fov * f, 1.2, 100); }
function tap(x, y) { // tapping Earth or the Sun centres on it
  for (const [obj, fn] of [[earthMesh, lookEarth], [sunCore, lookSun]]) { _p.copy(obj.position).project(cam); const sx = (_p.x + 1) / 2 * innerWidth, sy = (1 - _p.y) / 2 * innerHeight; if (_p.z < 1 && Math.hypot(sx - x, sy - y) < 30) { fn(); return; } }
}
function lookAt(aa, fov) { O.yaw = aa.az * DEG; O.pitch = clamp(aa.alt, -89, 89) * DEG; if (fov) O.fov = fov; }
function lookEarth(close) { const n = O.now; if (O.month.emax < -O.g.earthR) { A.ui.toast('Earth is never visible from here: this is the far side.'); return; } lookAt(n.earthAA, close ? 5 : null); }
function lookSun() { lookAt(O.now.sunAA); }

/* ---------- UI ---------- */
const SPEEDS = [[600, '10 min/s'], [3600, '1 hour/s'], [21600, '6 hours/s'], [86400, '1 day/s']];
function buildUI() {
  const lab = document.createElement('div'); lab.id = 'slabels'; lab.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2;display:none';
  lab.innerHTML = '<div class="lb site" id="slEarth"><i class="d"></i><span>Earth</span></div><div class="lb" id="slSun"><i class="d" style="background:#ffe7a8;border-color:#ffe7a8"></i><span>Sun</span></div>' +
    '<button class="obarrow" id="slEarthArrow" aria-label="Look at Earth"><i>➤</i>Earth</button><button class="obarrow" id="slSunArrow" aria-label="Look at the Sun"><i>➤</i>Sun</button>' +
    ['N', 'E', 'S', 'W'].map((c, i) => `<div class="lb obc" id="slC${i}"><span>${c}</span></div>`).join('') +
    STARS.names.map(([i, nm]) => `<div class="lb obs" data-st="${i}"><span>${A.ui.esc(nm)}</span></div>`).join('') +
    PLANETS.map(([nm], i) => `<div class="lb obs obp" id="slP${i}"><span>${nm}</span></div>`).join('') +
    '<div class="lb obs obk" id="slMW"><span>Milky Way core</span></div><div class="lb obs obk" id="slZL"><span>Zodiacal light</span></div><div class="lb obs obk" id="slGS"><span>Gegenschein</span></div>';
  document.body.insertBefore(lab, $('#labels'));
  $('#slEarthArrow').onclick = () => lookEarth(false); $('#slSunArrow').onclick = lookSun;
  const eps = 23.4392911 * DEG; O.galC = eqToEcl0(GAL_C[0], GAL_C[1]);
  O.starLbl = $$('#slabels [data-st]').map(el => { const i = +el.dataset.st, ra = STARS.d[4 * i] * DEG, de = STARS.d[4 * i + 1] * DEG, x = Math.cos(de) * Math.cos(ra), y = Math.cos(de) * Math.sin(ra), z = Math.sin(de);
    return { el, p: [x, Math.cos(eps) * y + Math.sin(eps) * z, -Math.sin(eps) * y + Math.cos(eps) * z] }; });
  const bar = document.createElement('div'); bar.id = 'obsbar'; bar.className = 'glass'; bar.style.display = 'none';
  bar.innerHTML = '<button class="btn" id="obBarPlay" aria-label="Play or pause">❚❚</button><button class="btn" id="obBarTime" aria-label="Change speed"></button><button class="btn" id="obBarEarth">Earth</button><button class="btn" id="obBarExit">Exit</button>';
  document.body.appendChild(bar);
  const dock = document.createElement('section'); dock.id = 'sdock'; dock.className = 'glass'; dock.setAttribute('aria-label', 'Surface view controls'); dock.style.display = 'none';
  dock.innerHTML = `<button id="sdockToggle" aria-expanded="true">Hide controls</button>
  <div class="pane on" id="sp-main">
    <div class="row"><div class="lab">Standing at <b id="obWhere"></b></div><div class="note" id="obCoords" style="margin-top:2px"></div>
      <div class="btnrow" style="margin-top:8px"><button class="btn" id="obExit" style="grid-column:1/-1">Back to the globe</button></div></div>
    <div class="row"><div class="lab"><b id="obTime"></b><span id="obSpeedV"></span></div>
      <div class="btnrow"><button class="btn pri" id="obPlay">Pause</button><button class="btn" id="obNow">Now</button></div>
      <div class="seg" id="obSpeed" style="margin-top:6px">${SPEEDS.map(([v, t]) => `<button data-v="${v}" aria-pressed="${v === 3600}">${t}</button>`).join('')}</div>
      <div class="btnrow" style="margin-top:6px"><button class="btn" id="obRise">Next sunrise</button><button class="btn" id="obSet">Next sunset</button><button class="btn" id="obEcl" style="grid-column:1/-1">Next eclipse seen from here</button><button class="btn" id="obMW" style="grid-column:1/-1">Find the Milky Way</button></div></div>
    <div class="row"><div class="lab">Look at</div><div class="btnrow"><button class="btn" id="obLookE">Earth</button><button class="btn" id="obLookS">Sun</button><button class="btn" id="obCloseE">Earth close-up</button><button class="btn" id="obLookH">Wide view</button></div></div>
    <div class="row"><div class="lab">Drive <span>the way you're facing</span></div><div class="btnrow" id="obHop"><button class="btn" data-d="100">100 m</button><button class="btn" data-d="1000">1 km</button><button class="btn" data-d="10000">10 km</button><button class="btn" id="obHome" data-d="0" disabled>Back to start</button></div></div>
    <div class="row"><div class="readout" id="obRO"></div></div>
    <div class="row chips"><button class="chip" id="obPathE" aria-pressed="true">Earth's path this month</button><button class="chip" id="obPathS" aria-pressed="true">Sun's path</button><button class="chip" id="obDayStars" aria-pressed="false">Stars in daylight</button><button class="chip" id="obLbl" aria-pressed="true">Labels</button></div>
    <p class="note" id="obExplain"></p>
    <p class="note"><b>Black sky at noon.</b> With no air to scatter sunlight, the sky stays black even when the Sun is up. The stars are still there, but the glare from sunlit ground hides them from eyes and cameras, which is why Apollo photos show none. Turn on "Stars in daylight" to see them anyway.</p>
    <p class="note"><b>Space radiation.</b> With no air and no global magnetic field, cosmic rays reach the ground. China's Chang'e 4 lander measured about 1,369 microsieverts a day on open ground, roughly 200 times Earth's natural background. The Moon itself blocks half the sky; crater walls and mountains block a little more, so the estimate above scales the dose by how much open sky you can see. It's rough: it leaves out particles splashed back up from the soil. Deep pits that open into lava tubes hide most of the sky, and the shaded parts of one in Mare Tranquillitatis stay near 17 °C all lunar day and night, which is why such pits are studied as shelters.</p>
    <p class="note"><b>A different pole star.</b> The Moon's axis is tilted only 1.5° to its orbit around the Sun, so its north pole points into Draco, not at Polaris. The stars circle that point once a month.</p>
    <p class="note"><b>What's real here.</b> Positions of the Sun, Earth and stars come from the same lunar theory as Tonight's Moon, good to a fraction of a degree. The skyline is computed from <span id="obTerrain">LOLA laser heights</span>: mountains and crater rims are real, but anything smaller than that spacing is smoothed away. The ground around you is 3D, built from those same heights. Craters smaller than about twice that spacing, boulders and the soil's texture are generated to match lunar statistics: they look like what's there, but they aren't a map of it. At night with no Earth in the sky the ground is shown a touch brighter than it would really be, so you can see the skyline. Earth's clouds aren't shown. Stars: the HYG catalogue to magnitude 7.5, about the faintest a dark-adapted eye could see with no air. The Milky Way is NASA's map of the light of stars too faint to draw one by one (Deep Star Maps 2020). The zodiacal light and corona follow a simplified model of published measurements, and the fading from Earth's glare is an estimate of how far your eyes could adapt.</p>
  </div>`;
  document.body.appendChild(dock);
  const toggle = open => { dock.classList.toggle('min', !open); $('#sdockToggle').textContent = open ? 'Hide controls' : 'Show controls'; $('#sdockToggle').setAttribute('aria-expanded', open); setH(); };
  $('#sdockToggle').onclick = () => toggle(dock.classList.contains('min'));
  O.toggleDock = toggle;
  const setSpeed = v => { O.speed = v; O.playing = true; $$('#obSpeed button').forEach(b => b.setAttribute('aria-pressed', +b.dataset.v === v)); readout(); };
  $$('#obSpeed button').forEach(b => b.onclick = () => setSpeed(+b.dataset.v));
  $('#obPlay').onclick = $('#obBarPlay').onclick = () => { O.playing = !O.playing; readout(); };
  $('#obBarTime').onclick = () => { const i = SPEEDS.findIndex(s => s[0] === O.speed); setSpeed(SPEEDS[(i + 1) % SPEEDS.length][0]); };
  $('#obNow').onclick = () => { O.ms = Date.now(); O.ev = null; setSpeed(3600); };
  $('#obExit').onclick = $('#obBarExit').onclick = () => exit();
  $('#obBarEarth').onclick = $('#obLookE').onclick = () => lookEarth(false);
  $('#obCloseE').onclick = () => lookEarth(true);
  $('#obLookS').onclick = lookSun;
  $('#obLookH').onclick = () => frameHorizon(((O.yaw / DEG) % 360 + 360) % 360, innerWidth < 760 ? 80 : 70);
  const sunJump = rise => { const t = nextSunEvent(rise); if (!t) { A.ui.toast(rise ? 'The Sun does not rise here within the next month.' : 'The Sun does not set here within the next month.'); return; }
    O.ms = t - 3 * 36e5; O.ev = null; setSpeed(3600); update(); lookAt({ alt: Math.max(horAt(O.now.sunAA.az), 0) + 6, az: O.now.sunAA.az }, Math.min(O.fov, 70));
    A.ui.toast(`${rise ? 'Sunrise' : 'Sunset'} on ${new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric' })}, three hours from now at 1 hour/s`); };
  $('#obRise').onclick = () => sunJump(true); $('#obSet').onclick = () => sunJump(false);
  $('#obEcl').onclick = nextEclipse; $('#obMW').onclick = findMilkyWay;
  $$('#obHop button').forEach(b => b.onclick = () => hop(+b.dataset.d));
  const chip = (id, key) => { const b = $(id); b.onclick = () => { O[key] = !O[key]; b.setAttribute('aria-pressed', O[key]); }; };
  chip('#obPathE', 'showEarthPath'); chip('#obPathS', 'showSunPath'); chip('#obDayStars', 'dayStars'); chip('#obLbl', 'labels');
  const c = A.canvas;
  c.addEventListener('pointerdown', onDown, true); c.addEventListener('pointermove', onMove, true); c.addEventListener('pointerup', onUp, true); c.addEventListener('pointercancel', onUp, true);
  c.addEventListener('wheel', onWheel, { capture: true, passive: false });
  addEventListener('resize', () => { if (active) setH(); });
}
function setH() { document.documentElement.style.setProperty('--sdockH', $('#sdock').offsetHeight + 'px'); }
async function nextEclipse() {
  if (O.month.emax < -O.g.earthR) { A.ui.toast('No eclipses from the far side: Earth is always below your horizon.'); return; }
  try { if (!window.Astronomy) { A.ui.toast('Loading eclipse predictions…', 1200); await A.loadScript('astronomy.min.js'); } } catch (_) {}
  if (!window.Astronomy) { A.ui.toast('Could not load the eclipse predictions. Check your connection.'); return; }
  let ec = Astronomy.SearchLunarEclipse(new Date(O.ms + 6e4));
  for (let k = 0; k < 12; k++) {
    const peak = ec.peak.date.getTime(), cv = [];
    for (let m = -240; m <= 240; m += 5) { const t = peak + m * 6e4, s = skyAt(t), g = s.g, sep = Math.acos(clamp(dot(g.sun, g.earth), -1, 1)) / DEG;
      cv.push([t, s.earth.alt > horAt(s.earth.az) - g.earthR ? overlapFrac(sep, 0.267, g.earthR) : 0]); }
    const best = Math.max(...cv.map(c => c[1])), top = cv.filter(c => c[1] >= best - 0.002), bt = (top[0][0] + top[top.length - 1][0]) / 2; // middle of the deepest stretch
    if (best > 0.02) {
      O.ms = bt - 90 * 6e4; O.ev = null; O.speed = 600; O.playing = true; $$('#obSpeed button').forEach(b => b.setAttribute('aria-pressed', +b.dataset.v === 600));
      update(); lookAt(O.now.earthAA, 6);
      const kind = { total: 'total', partial: 'partial', penumbral: 'penumbral' }[ec.kind] || ec.kind;
      A.ui.toast(`${new Date(bt).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })}: a ${kind} lunar eclipse on Earth. From here Earth covers ${best > 0.995 ? 'the whole Sun' : Math.round(best * 100) + '% of the Sun'}. Playing from 90 minutes before, at 10 min/s.`, 6000);
      return;
    }
    ec = Astronomy.NextLunarEclipse(ec.peak);
  }
  A.ui.toast('No eclipse visible from this spot in the next few years.');
}

/* ---------- moving around: hop like a rover ---------- */
// Load the heights around a spot, recompute the skyline and rebuild the 3D ground. Used on arrival and by every hop.
async function setSite(lat, lon, tok) {
  O.lat = lat; O.lon = lon; O.frame = frameAt(lat, lon); O.pathAt = -1e15; O.ev = null;
  if (!(await loadTerrain(lat, lon, tok))) return false;
  O.hor = computeHorizon(lat, lon); placeGround();
  O.g3 = false; groundMesh.visible = true;
  bake3D(tok);
  const fine = Object.values(TT).some(v => v);
  const outer = fine ? '1.9 km' : '7.6 km';   // the 1.9 km tiles may be missing (offline file): name what actually loaded
  const rings = [...REGL.slice(1).map(r => (r.m_per_px || 474) + ' m'), outer], ringTxt = rings.length > 1 ? rings.slice(0, -1).join(', ') + ' and ' + rings[rings.length - 1] : rings[0];
  O.terrainNote = REG ? (REG.m_per_px ? `LROC stereo heights at ${REG.m_per_px} m here (${REG.name}), ${ringTxt} farther out` : `LOLA and Kaguya heights at about 474 m here (${REG.name}), and ${outer} farther out`) : fine ? 'LOLA and Kaguya heights at about 1.9 km' : 'LOLA heights on a grid about 7.6 km apart';
  // Open sky: the share of the overhead hemisphere not hidden by terrain. Each azimuth slice sees the sky from the
  // skyline up to the zenith, a solid angle proportional to 1 - sin(skyline).
  let f = 0; for (let i = 0; i < NAZ; i++) f += 1 - Math.sin(Math.max(0, O.hor.hor[i]) * DEG); O.skyOpen = f / NAZ;   // a skyline below level counts as level: the Moon's own body still hides the lower half
  const b = O.base, d = b ? greatDist(b.lat, b.lon, lat, lon) : 0;
  O.name = !b || d < 1 ? (b ? b.name : '') : `${d < 1000 ? Math.round(d) + ' m' : (d / 1000).toFixed(d < 1e4 ? 1 : 0) + ' km'} ${dirName(bearingDeg(b.lat, b.lon, lat, lon))} of ${b.name || 'where you started'}`;
  $('#obTerrain').textContent = O.terrainNote;
  $('#obWhere').textContent = O.name || 'this spot';
  $('#obCoords').textContent = `${Math.abs(lat).toFixed(3)}°${lat >= 0 ? 'N' : 'S'}, ${Math.abs(lon).toFixed(3)}°${lon >= 0 ? 'E' : 'W'} · elevation ${(O.hor.elev / 1000 >= 0 ? '+' : '−') + Math.abs(O.hor.elev / 1000).toFixed(2)} km`;
  $('#obHome').disabled = !b || d < 1;
  return true;
}
function greatDist(la1, lo1, la2, lo2) { const a = Math.sin((la2 - la1) * DEG / 2) ** 2 + Math.cos(la1 * DEG) * Math.cos(la2 * DEG) * Math.sin((lo2 - lo1) * DEG / 2) ** 2; return 2 * R_M * Math.asin(Math.min(1, Math.sqrt(a))); }
function bearingDeg(la1, lo1, la2, lo2) { const f1 = la1 * DEG, f2 = la2 * DEG, dl = (lo2 - lo1) * DEG;
  return (Math.atan2(Math.sin(dl) * Math.cos(f2), Math.cos(f1) * Math.sin(f2) - Math.sin(f1) * Math.cos(f2) * Math.cos(dl)) / DEG + 360) % 360; }
async function hop(dist) {
  if (O.hopping) return; O.hopping = true; const tok = ++loadTok, az = ((O.yaw / DEG) % 360 + 360) % 360;
  $$('#obHop button').forEach(b => b.disabled = true);
  try {
    const p = dist === 0 ? [O.base.lat, O.base.lon] : destPt(O.lat, O.lon, az * DEG, dist);
    p[0] = clamp(p[0], -89.99, 89.99); p[1] = w180(p[1]);
    A.ui.toast(dist === 0 ? 'Driving back to where you started…' : `Driving ${dist < 1000 ? dist + ' m' : dist / 1000 + ' km'} ${dirName(az)}…`, 1400);
    if (!(await setSite(p[0], p[1], tok))) return;
    update(); readout(); O.redraw = (O.redraw || 0) + 1;
    if (A.onMove) A.onMove(O.lat, O.lon);
  } finally { O.hopping = false; $$('#obHop button').forEach(b => b.disabled = false); $('#obHome').disabled = !O.base || greatDist(O.base.lat, O.base.lon, O.lat, O.lon) < 1; }
}

/* ---------- find the Milky Way ---------- */
// Points along the galactic plane, weighted roughly by how bright that stretch of the Milky Way looks: the core
// (Sagittarius to Scorpius) brightest, then Cygnus and Carina, the anticentre (Auriga) faintest.
const MW_PTS = (() => { const aG = 192.85948 * DEG, dG = 27.12825 * DEG, lN = 122.93192 * DEG, out = [];
  for (let l = 0; l < 360; l += 10) { const L = lN - l * DEG, de = Math.asin(Math.cos(dG) * Math.cos(L)), ra = aG + Math.atan2(Math.sin(L), -Math.sin(dG) * Math.cos(L)), dl = w180(l);
    out.push({ l, p: eqToEcl0(ra / DEG, de / DEG), w: 0.2 + 1.2 * Math.exp(-(((dl + 10) / 35) ** 2)) + 0.35 * Math.exp(-(((l - 80) / 20) ** 2)) + 0.3 * Math.exp(-(((l - 287) / 20) ** 2)) }); }
  return out; })();
function starCols(g, ms) {   // J2000 ecliptic -> local, as in update()
  const yrs = (ms - Date.UTC(2000, 0, 1, 12)) / 3.15576e10, pr = 50.29 / 3600 * yrs * DEG, cp = Math.cos(pr), sp = Math.sin(pr);
  return [[cp, sp, 0], [-sp, cp, 0], [0, 0, 1]].map(v => toLocal(g.sel(v), O.frame));
}
function sunCoreSep(ms) {   // angle between the Sun and the galactic centre, as seen from the Moon
  const g = geom(ms), C = starCols(g, ms), p = O.galC, v = [0, 1, 2].map(i => C[0][i] * p[0] + C[1][i] * p[1] + C[2][i] * p[2]);
  return Math.acos(clamp(dot(norm(v), toLocal(g.sun, O.frame)), -1, 1)) / DEG;
}
function mwScore(ms) {
  const F = O.frame, g = topo(geom(ms)), sun = altAz(toLocal(g.sun, F)), earth = altAz(toLocal(g.earth, F));
  const dark = clamp((horAt(sun.az) - sun.alt - 6) / 12, 0, 1); if (!dark) return { s: 0 };
  const eUp = clamp((earth.alt - horAt(earth.az) + g.earthR) / (2 * g.earthR), 0, 1), eGlare = (1 - dot(g.sun, g.earth)) / 2 * eUp;
  const C = starCols(g, ms);
  let s = 0, core = null;
  for (const m of MW_PTS) { const v = [C[0][0] * m.p[0] + C[1][0] * m.p[1] + C[2][0] * m.p[2], C[0][1] * m.p[0] + C[1][1] * m.p[1] + C[2][1] * m.p[2], C[0][2] * m.p[0] + C[1][2] * m.p[1] + C[2][2] * m.p[2]];
    const aa = altAz(v), up = clamp((aa.alt - horAt(aa.az) - 3) / 25, 0, 1); s += m.w * up; if (m.l === 0) core = aa; }
  return { s: s * dark * (1 - 0.5 * eGlare), core, eGlare };
}
async function findMilkyWay() {
  if (O.mwBusy) return; O.mwBusy = true; A.ui.toast('Searching the next year for the best Milky Way night here…', 1500);
  await new Promise(r => setTimeout(r, 60));   // let the message paint before the search
  try { mwSearch(); } finally { O.mwBusy = false; }
}
function mwSearch() {
  const t0 = O.ms, step = 8 * 36e5, N = Math.round(380 * 24 / 8), sc = new Float32Array(N); let best = 0;
  for (let k = 0; k < N; k++) { sc[k] = mwScore(t0 + k * step).s; if (sc[k] > best) best = sc[k]; }
  if (best < 0.3) { A.ui.toast('The Milky Way never gets clear of the terrain here in the next year. Try a spot with a wider view.', 5000); return; }
  let k = 0; while (sc[k] < 0.85 * best) k++;           // the first night that's nearly as good as the best of the year
  while (k + 1 < N && sc[k + 1] > sc[k]) k++;            // climb to the top of that night
  let bt = t0 + k * step, bs = sc[k];
  for (let m = -8; m <= 8; m++) { const t = t0 + k * step + m * 36e5, v = mwScore(t).s; if (v > bs) { bs = v; bt = t; } }
  const t1 = bt; for (let m = -4; m <= 4; m++) { const t = t1 + m * 15 * 6e4, v = mwScore(t).s; if (v > bs) { bs = v; bt = t; } }
  O.ms = bt; O.ev = null; O.speed = 600; O.playing = true; $$('#obSpeed button').forEach(b => b.setAttribute('aria-pressed', +b.dataset.v === 600));
  if (!O.labels) { O.labels = true; $('#obLbl').setAttribute('aria-pressed', true); }
  update(); const r = mwScore(bt), c = r.core, coreUp = c && c.alt - horAt(c.az) > 5, n = O.now, eUp = n.earthAA.alt > horAt(n.earthAA.az);
  lookAt(coreUp ? { az: c.az, alt: clamp(c.alt - 12, 12, 34) } : { az: (O.yaw / DEG), alt: 30 }, innerWidth < 760 ? 95 : 90);
  const when = new Date(bt).toLocaleDateString([], { month: 'short', day: 'numeric', year: new Date(bt).getFullYear() !== new Date(t0).getFullYear() ? 'numeric' : undefined });
  const days = Math.round((bt - t0) / 864e5);
  A.ui.toast(`${when}${days > 1 ? ` (${days} days ahead)` : ''}: ${coreUp ? `the Milky Way's bright core is ${Math.round(c.alt)}° up in the ${dirName(c.az)}` : 'the Milky Way is high'} on a dark night. ${eUp ? `Earth is up, ${Math.round(n.earthFrac * 100)}% lit${r.eGlare > 0.4 ? ', so the faintest parts fade a little' : ''}.` : 'Earth is below the horizon: the darkest sky.'}${days > 60 && sunCoreSep(t0) < 70 ? ' Nights sooner than that show only fainter parts of the band, because the Sun is in front of the core this time of year.' : ''} Playing at 10 min/s.`, 8000);
}

/* ---------- open / close ---------- */
async function enter(bridge, opts) {
  A = bridge; if (!active) O.originalRatio = A.renderer.getPixelRatio(); const tok = ++loadTok;   // leaving, or a newer Stand here, bumps loadTok and cancels this one
  if (!STARS) STARS = await (await fetch('stars.json')).json();
  if (!window.Astronomy && bridge.loadScript && !O.astLoading) { O.astLoading = true; bridge.loadScript('astronomy.min.js').then(() => { O.plAt = -1e15; }).catch(() => { O.astLoading = false; }); }
  if (tok !== loadTok) return;
  if (!built) { build(); buildUI(); }
  O.ms = opts.ms || Date.now(); O.plAt = -1e15; O.base = { lat: opts.lat, lon: opts.lon, name: opts.name || '' };
  if (!(await setSite(opts.lat, opts.lon, tok))) return;   // superseded by a later call
  for (const el of [$('#slabels'), $('#sdock'), $('#obsbar')]) el.style.display = '';
  if (!O.redrawHook) { O.redrawHook = true; for (const ev of ['pointerup', 'click', 'input', 'change', 'keydown']) addEventListener(ev, () => { O.redraw = (O.redraw || 0) + 1; }, true); }
  active = true; update();
  // Start with the ground in view, turned toward Earth if it's up (otherwise the Sun, otherwise north). If Earth is
  // too high to fit above the skyline, a chip at the top edge points to it.
  O.toggleDock(innerWidth >= 760); setH();
  const n = O.now, t = n.earthAA.alt > horAt(n.earthAA.az) ? n.earthAA : n.sunAA.alt > horAt(n.sunAA.az) ? n.sunAA : { az: 0, alt: null };
  frameStart(t.az, t.alt, innerWidth < 760 ? 80 : 70); if (Number.isFinite(opts.yaw)) { O.yaw = opts.yaw; O.pitch = 0.045; } readout();
  lastT = performance.now(); cancelAnimationFrame(raf); raf = requestAnimationFrame(frame);
}
// The 3D ground (ground.js): measured heights around you, sampled here, with finer craters and boulders generated on the GPU.
let G3 = null;
async function bake3D(tok) {
  try {
    if (!window.LunaGround && A.loadScript) await A.loadScript('ground.js');
    if (tok !== loadTok || !window.LunaGround || !LunaGround.supported(A.renderer)) return;
    if (!G3) G3 = LunaGround.create(A.renderer);
    const lat0 = O.lat, lon0 = O.lon, h0 = O.hor.elev, t0 = performance.now();
    const ok = await LunaGround.bake(G3, { R0: R_M + h0, eye: EYE, offset: [R_M * Math.cos(lat0 * DEG) * lon0 * DEG, R_M * lat0 * DEG], cancelled: () => tok !== loadTok,
      sample: (x, z) => { const s = Math.hypot(x, z), p = s < 0.01 ? [lat0, lon0] : destPt(lat0, lon0, Math.atan2(x, -z), s); return [hSmooth(p[0], p[1]) - h0, albAt(p[0], p[1]), resAt(p[0], p[1])]; } });
    if (!ok || tok !== loadTok) return;
    O.g3 = true; O.g3ms = Math.round(performance.now() - t0); groundMesh.visible = false; O.redraw = (O.redraw || 0) + 1;
  } catch (e) { if (tok !== loadTok) return; console.warn('3D ground unavailable:', e); O.g3 = false; groundMesh.visible = true; }
}
function exit() {
  loadTok++;   // a "Stand here" still loading should not open after you've left
  active = false; if (A && O.originalRatio) A.renderer.setPixelRatio(O.originalRatio); cancelAnimationFrame(raf); ptrs.clear();
  for (const el of [$('#slabels'), $('#sdock'), $('#obsbar')]) if (el) el.style.display = 'none';
  if (A && A.onExit) A.onExit();
}
function about() {
  A.ui.openInfo(`<h2>Standing on the Moon</h2><p class="en">Surface view</p>
  <p>Drag to look around, pinch or scroll to zoom, and tap Earth or the Sun to centre it. Time runs at the speed you pick; at 1 day/s a whole lunar day takes about half a minute.</p>
  <ul><li><b>Tidal locking.</b> From the side facing Earth, Earth barely moves while the stars and the Sun wheel past behind it.</li>
  <li><b>Libration.</b> Over a month Earth traces a small loop, up to about 8° across, because the orbit is slightly oval and tilted.</li>
  <li><b>The long day.</b> A lunar day lasts 29.5 Earth days, about two weeks of sunlight followed by two weeks of night.</li>
  <li><b>Earth's phases.</b> Earth goes through phases opposite to the Moon's: full Earth at lunar midnight on the near side, when Earth is a lunar new Moon.</li>
  <li><b>The night sky.</b> With no air the stars don't twinkle and the sky between them is black. Near-side nights always come with a nearly full Earth overhead, bright enough to light the ground and dim the faintest stars. Far-side nights have no Earth at all: the darkest skies, with the Milky Way's dust lanes, the zodiacal light and the gegenschein.</li>
  <li><b>Your shadow.</b> With the Sun behind you the ground brightens around your shadow's head: the opposition surge, where every grain hides its own shadow. Apollo crews saw it as a glow around their shadows.</li>
  <li><b>Find the Milky Way.</b> Searches the next year for the night when the Milky Way's bright core stands highest above your skyline in a dark sky, and jumps there.</li>
  <li><b>Drive.</b> Move 100 m, 1 km or 10 km the way you're facing; the skyline and the 3D ground are rebuilt at each stop.</li>
  <li><b>Dawn without air.</b> For a day or so before sunrise the Sun's corona and the zodiacal light glow above the horizon where it's about to rise.</li></ul>
  <p class="note">Positions: Meeus-style lunar theory, as in Tonight's Moon. Skyline: ${O.terrainNote || 'LOLA heights'}. Eclipse dates and planets: Astronomy Engine. Stars: HYG v4.1 (CC BY-SA 4.0). Milky Way: NASA Goddard SVS, Deep Star Maps 2020. Zodiacal light: after Leinert et al. (1998). The 3D ground uses the measured heights; craters smaller than about twice the data spacing, boulders and soil texture are generated from lunar statistics.</p>`);
}
// rough memory held by surface-view terrain (for the diagnostics overlay)
function mem() { let tb = 0, tn = 0, rb = 0, rn = 0; for (const k in TT) if (TT[k]) { tb += TT[k].byteLength; tn++; } for (const rg of REGS || []) if (rg.data) { rb += rg.data.byteLength; rn++; }
  return { tiles: tn, tileBytes: tb, regions: rn, regionBytes: rb, note: O.terrainNote || '', active }; }
window.LunaObs = { enter, exit, about, mem, get active() { return active; }, _O: O, _skyAt: ms => skyAt(ms), _horAt: az => horAt(az), _lookAt: (az, alt, fov) => lookAt({ az, alt }, fov),
  _g3: () => ({ ready: !!O.g3, ms: O.g3ms, G: G3 }),
  _radec: (ra, de) => { const p = eqToEcl0(ra, de), M = starMat.uniforms.M.value.elements; return altAz([M[0] * p[0] + M[3] * p[1] + M[6] * p[2], M[1] * p[0] + M[4] * p[1] + M[7] * p[2], M[2] * p[0] + M[5] * p[1] + M[8] * p[2]]); } };
})();
