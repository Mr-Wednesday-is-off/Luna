/* Luna, Origin chapter, stage 4: deep time.
   From a thousand years after the giant impact to today, era by era: the magma ocean freezes, steam rains out into a
   global ocean, continents rise, oxygen arrives, ice comes and goes, plants turn the land green, and the Moon drifts
   from a few Earth radii to sixty while its dark maria flood with lava.

   What is real and what is illustrative:
   - The Moon's distance, Earth's day and the month come from the tidal model in the Orbit chapter (LunaOrbit.tides),
     which runs through dated tidal records. Era dates and events follow the geological record (see VALIDATION §3e).
   - Continent shapes before the last ~200 million years are invented. The map is today's coastline distance field
     (Natural Earth), shrunk to the land fraction of each era (so the oldest land sits where today's oldest cratons
     are, in continental interiors) and warped by a slowly changing noise field to suggest drift. The Atlantic closes
     back into a Pangaea-like fit over the last 200 million years. Clouds, ocean tints and haze colours are artistic.
*/
(() => {
  const AGE = 4.5e9;            // years from the impact to today, as in the Orbit chapter's drift model
  // [title, short, start (years after impact), end, seconds at 1x, 'log' | 'lin', caption]
  const ERAS = [
    ['The magma ocean freezes', 'Magma ocean', 1e3, 1e7, 30, 'log',
      'The surface is still molten. Within a few thousand years a thin crust forms and cracks. Steam and carbon dioxide boil out of the rock and wrap Earth in a thick, scorching atmosphere. Most of the magma ocean freezes within a few million years, and the Moon\'s own magma ocean begins to crystallise too.'],
    ['Rain for millions of years', 'Water world', 1e7, 3e8, 22, 'log',
      'As the steam cools it falls as rain, and Earth is soon covered by a hot, global ocean under a heavy carbon-dioxide sky. Only volcanic islands break the surface. Tiny zircon crystals from Jack Hills, Australia, show there was liquid water by 4.4 billion years ago.'],
    ['The bombardment', 'Bombardment', 3e8, 7e8, 16, 'lin',
      'Rocks left over from the Solar System\'s birth still strike Earth and the Moon. On the Moon, giant impacts carve basins such as Imbrium, about 3.9 billion years ago. How fierce this era was is still debated.'],
    ['First continents, first life', 'Archean', 7e8, 2.0e9, 30, 'lin',
      'Small continents, the seeds of today\'s oldest rock (the cratons), rise from the sea. By 3.5 billion years ago microbes are building layered mats called stromatolites. On the Moon, lava floods the great basins between about 3.9 and 3.1 billion years ago and paints the dark maria. There is almost no oxygen; the ocean may have looked greenish with dissolved iron, and late in this era an orange haze of methane may have hung over the planet.'],
    ['Oxygen, rust and ice', 'Oxygen', 2.0e9, 2.5e9, 16, 'lin',
      'Microbes that make oxygen win out: in the Great Oxidation Event, about 2.4 billion years ago, oxygen builds up in the air. Iron rusts and the land turns reddish. The warming gas methane collapses and ice spreads far toward the equator (the Huronian glaciation).'],
    ['The boring billion', 'Supercontinents', 2.5e9, 3.78e9, 22, 'lin',
      'For more than a billion years the climate is steady and life stays mostly microscopic. Continents crash together into supercontinents, first Columbia and then Rodinia, and break apart again. The land is bare rock: there are no plants yet.'],
    ['Snowball Earth', 'Snowball', 3.78e9, 3.865e9, 12, 'lin',
      'Twice, between about 717 and 635 million years ago, ice may have covered almost the whole planet, from the poles to the equator, for millions of years at a time. Volcanoes slowly piled up carbon dioxide until the ice melted.'],
    ['Life comes ashore', 'Life on land', 3.865e9, 4.3e9, 22, 'lin',
      'Animals appear in the sea and burst into variety in the Cambrian, about 540 million years ago. Plants reach the land about 470 million years ago, and the first forests grow by about 385 million years ago, turning the continents green. The continents gather into one supercontinent, Pangaea.'],
    ['Today\'s world', 'Today\'s world', 4.3e9, AGE, 22, 'lin',
      'Pangaea splits and the Atlantic Ocean opens. 66 million years ago an asteroid about 10 km wide strikes what is now Mexico and ends the age of the dinosaurs. The continents slide into the places we know, and ice sheets grow on Antarctica and, later, the north.'],
  ];
  // The Moon's distance, Earth's day and the month: the same tidal model as the Orbit chapter's Drifting tab (orbit.js),
  // copied here so this chapter doesn't need that one loaded. It runs through four dated tidal records (Williams 2000;
  // Meyers & Malinverno 2018; Lantink et al. 2022; Eulenfeld & Heubeck 2023) and conserves angular momentum.
  const Gc = 6.674e-11, ME = 5.9722e24, MMs = 7.342e22, IE = 8.034e37, W0 = 7.2921159e-5, A0 = 3.844e8, ECC = 0.0549, YRs = 365.25636 * 86400;
  const Lorb = a => ME * MMs / (ME + MMs) * Math.sqrt(Gc * (ME + MMs) * a * (1 - ECC * ECC)), LTOT = IE * W0 + Lorb(A0);
  const dayHours = akm => { const w = (LTOT - Lorb(akm * 1000)) / IE, sid = 2 * Math.PI / w; return 1 / (1 / sid - 1 / YRs) / 3600; };
  const monthDays = akm => 2 * Math.PI * Math.sqrt(Math.pow(akm * 1000, 3) / (Gc * (ME + MMs))) / 86400;
  const KN = [[-3.22, 269000], [-2.46, 321800], [-1.4, 341000], [-0.62, 370900], [0, 384400]], RATE = 38000;
  function distAt(t) { // t in billions of years from today (negative = ago); km
    if (t >= 0) return 384400 * Math.pow(1 + 6.5 * RATE * t / 384400, 1 / 6.5);
    if (t <= -3.22) { const af = 25500, a1 = 269000, u = (t + 4.5) / 1.28; return Math.pow(Math.pow(af, 6.5) + (Math.pow(a1, 6.5) - Math.pow(af, 6.5)) * Math.max(0, Math.min(1, u)), 1 / 6.5); }
    const n = KN.length, d = [], m = [];
    for (let i = 0; i < n - 1; i++) d.push((KN[i + 1][1] - KN[i][1]) / (KN[i + 1][0] - KN[i][0]));
    m[0] = d[0]; for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : 2 / (1 / d[i - 1] + 1 / d[i]); m[n - 1] = RATE;
    let i = 0; while (i < n - 2 && t > KN[i + 1][0]) i++;
    const h = KN[i + 1][0] - KN[i][0], s = (t - KN[i][0]) / h, h00 = 2 * s ** 3 - 3 * s ** 2 + 1, h10 = s ** 3 - 2 * s ** 2 + s, h01 = -2 * s ** 3 + 3 * s ** 2, h11 = s ** 3 - s ** 2;
    return h00 * KN[i][1] + h10 * h * m[i] + h01 * KN[i + 1][1] + h11 * h * m[i + 1];
  }
  const STARTS = []; let TOTAL = 0; ERAS.forEach(e => { STARTS.push(TOTAL); TOTAL += e[4]; });
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x)), mix = (a, b, t) => a + (b - a) * t;
  const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  function timeAt(p) { // playback seconds -> years after the impact
    p = clamp(p, 0, TOTAL); let i = 0; while (i < ERAS.length - 1 && p >= STARTS[i + 1]) i++;
    const e = ERAS[i], u = (p - STARTS[i]) / e[4];
    return e[5] === 'log' ? e[2] * Math.pow(e[3] / e[2], u) : mix(e[2], e[3], u);
  }
  function posOf(T) { let i = 0; while (i < ERAS.length - 1 && T >= ERAS[i + 1][2]) i++; const e = ERAS[i];
    const u = e[5] === 'log' ? Math.log(T / e[2]) / Math.log(e[3] / e[2]) : (T - e[2]) / (e[3] - e[2]); return STARTS[i] + clamp(u, 0, 1) * e[4]; }
  function eraAt(T) { let i = 0; while (i < ERAS.length - 1 && T >= ERAS[i + 1][2]) i++; return i; }
  // piecewise-linear lookup in billions of years ago
  const lerpTab = (tab, g) => { if (g >= tab[0][0]) return tab[0][1]; for (let i = 1; i < tab.length; i++) if (g >= tab[i][0]) { const [g0, v0] = tab[i - 1], [g1, v1] = tab[i]; return mix(v0, v1, (g0 - g) / (g0 - g1)); } return tab[tab.length - 1][1]; };
  const lerp3 = (tab, g) => [0, 1, 2].map(k => lerpTab(tab.map(r => [r[0], r[1][k]]), g));
  // emergent land as a share of the surface. Crustal growth and especially when land rose above the sea are debated;
  // this follows a middle path (little land before 3 Ga, most of today's by 1 Ga).
  const LAND = [[4.5, 0], [4.4, 0.004], [4.0, 0.012], [3.5, 0.04], [3.0, 0.08], [2.5, 0.14], [2.0, 0.19], [1.0, 0.25], [0.5, 0.28], [0, 0.30]];
  // share of the surface further than x degrees inside today's coastline (Natural Earth 1:50m), x = 0, 0.5, 1 … 16
  const THR = [0.2708, 0.247, 0.2264, 0.2057, 0.1895, 0.1731, 0.1593, 0.1466, 0.1334, 0.1225, 0.1114, 0.1018, 0.0927, 0.0844, 0.0768, 0.069, 0.0623, 0.0556, 0.0497, 0.0439, 0.0387, 0.0342, 0.0298, 0.026, 0.0222, 0.0188, 0.0159, 0.0133, 0.0113, 0.0095, 0.0081, 0.0068, 0.0058];
  function thrFor(f) { if (f >= THR[0]) return -0.6 * (f - THR[0]) / 0.03; for (let i = 1; i < THR.length; i++) if (f >= THR[i]) return 0.5 * (i - 1 + (THR[i - 1] - f) / (THR[i - 1] - THR[i])); return 16 + (0.0058 - f) * 900; }
  const OCEAN = [[4.5, [0.10, 0.15, 0.15]], [4.2, [0.06, 0.17, 0.18]], [3.0, [0.05, 0.20, 0.19]], [2.45, [0.05, 0.19, 0.20]], [2.0, [0.03, 0.12, 0.25]], [1.0, [0.02, 0.09, 0.23]], [0, [0.02, 0.07, 0.20]]];
  const LIMB = [[4.5, [1.0, 0.62, 0.32]], [4.49, [0.95, 0.82, 0.62]], [4.0, [0.85, 0.8, 0.7]], [3.0, [0.55, 0.7, 1.0]], [2.75, [0.6, 0.68, 0.95]], [2.62, [0.95, 0.6, 0.3]], [2.5, [0.9, 0.64, 0.38]], [2.38, [0.5, 0.68, 1.0]], [0, [0.42, 0.64, 1.0]]];
  // Snowball and ice-house episodes: latitude of the ice edge (degrees). 90 = no ice caps worth drawing.
  function iceLat(g) {
    const ep = (a, b, lat, base) => { const e = 0.008; return mix(base, lat, sstep(a + e, a - e, g) * sstep(b - e, b + e, g)); };
    let L = 72;
    if (g < 0.36 && g > 0.034) L = 84;                 // warm Mesozoic and much of the Palaeozoic: small caps at most
    L = Math.min(L, ep(2.40, 2.22, 28, 90));           // Huronian
    L = Math.min(L, ep(0.717, 0.66, 0, 90));           // Sturtian
    L = Math.min(L, ep(0.65, 0.635, 0, 90));           // Marinoan
    L = Math.min(L, ep(0.445, 0.44, 58, 90));          // late Ordovician (Hirnantian)
    L = Math.min(L, ep(0.335, 0.26, 55, 90));          // late Palaeozoic ice age
    return L;
  }
  // everything the shader needs at T years after the impact
  function params(T) {
    const lt = Math.log10(Math.max(T, 1)), g = Math.max(0, (AGE - T) / 1e9);
    const melt = 1 - sstep(3.2, 6.4, lt);
    const steam = 0.93 * sstep(3.6, 5.6, lt) * (1 - sstep(6.2, 7.0, lt));
    const co2 = 0.28 * sstep(6.4, 7.0, lt) * (1 - sstep(8.0, 8.85, lt));   // thick CO2 haze over the Hadean ocean
    const ocean = sstep(6.3, 7.0, lt);
    const land = lerpTab(LAND, g);
    const plant = sstep(0.47, 0.37, g), rust = sstep(2.42, 2.2, g);
    const warp = 0.75 * sstep(0.12, 1.2, g) + 0.18 * sstep(0.0, 0.12, g);  // drift away from today's map, growing with age
    const atl = sstep(0.04, 0.19, g) * (1 - 0.4 * sstep(0.34, 0.6, g));    // close the Atlantic back to Pangaea
    const ice = iceLat(g), ice34 = sstep(0.036, 0.03, g);                  // Antarctic ice sheet from ~34 Ma
    const snow = ice < 5 ? 1 : 0;
    return { T, g, lt, melt, steam: Math.max(steam, co2), ocean, land, thr: thrFor(land), plant, rust, warp, atl, ice, ice34,
      oc: lerp3(OCEAN, g), limb: lerp3(LIMB, g), cloud: snow ? 0.26 : lt < 7.5 ? 0.52 : 0.42, sun: 0.72 + 0.28 * (1 - g / 4.5),
      mare: sstep(3.95, 3.15, g), lunarHot: 1 - sstep(5.0, 7.6, lt), islands: ocean * (1 - sstep(3.0, 2.0, g)),
      bomb: sstep(4.47, 4.42, g) * sstep(3.75, 3.85, g) };
  }

  /* -------------------- rendering: one full-screen ray-traced pass -------------------- */
  const VS = `#version 300 es
in vec2 corner; out vec2 vP; void main(){ vP = corner; gl_Position = vec4(corner, 0., 1.); }`;
  const FS = `#version 300 es
precision highp float; in vec2 vP; out vec4 o;
uniform mat4 uInv; uniform vec3 uEye, uSun, uMoon; uniform float uMoonR, uPix, uTime;
uniform mat3 uEarthM, uMoonM;           // world -> body-fixed frames
uniform sampler2D uEarthTex, uMoonTex, uSdf;
uniform float uMelt, uSteam, uOcean, uThr, uWarp, uAtl, uIce, uIce34, uPlant, uRust, uCloud, uSunK, uMare, uLunarHot, uIslands, uAge, uOnlyMoon;
uniform vec3 uOceanCol, uLimb; uniform vec4 uImp[4];
const float PI = 3.14159265;
float hsh(vec3 p){ p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float vn(vec3 x){ vec3 i = floor(x), f = fract(x); f = f * f * (3. - 2. * f);
  return mix(mix(mix(hsh(i), hsh(i + vec3(1, 0, 0)), f.x), mix(hsh(i + vec3(0, 1, 0)), hsh(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(hsh(i + vec3(0, 0, 1)), hsh(i + vec3(1, 0, 1)), f.x), mix(hsh(i + vec3(0, 1, 1)), hsh(i + vec3(1, 1, 1)), f.x), f.y), f.z); }
float fbm(vec3 p){ float a = .5, s = 0.; for (int i = 0; i < 5; i++) { s += a * vn(p); p = p * 2.03 + vec3(1.7, 9.2, 3.1); a *= .5; } return s; }
float fbm3(vec3 p){ float a = .5, s = 0.; for (int i = 0; i < 3; i++) { s += a * vn(p); p = p * 2.07 + vec3(4.1, 1.3, 7.7); a *= .5; } return s; }
vec2 ll(vec3 p){ return vec2(atan(p.y, p.x), asin(clamp(p.z, -1., 1.))); }
vec2 equi(vec3 p){ vec2 a = ll(p); return vec2(a.x / (2. * PI) + .5, .5 - a.y / PI); }
vec3 rotZ(vec3 p, float a){ float c = cos(a), s = sin(a); return vec3(c * p.x - s * p.y, s * p.x + c * p.y, p.z); }
bool sph(vec3 ro, vec3 rd, vec3 c, float r, out float t){ vec3 oc = ro - c; float b = dot(oc, rd), q = dot(oc, oc) - r * r, h = b * b - q; if (h < 0.) return false; h = sqrt(h); t = -b - h; if (t < 0.) t = -b + h; return t > 0.; }
// where a point on the ancient Earth sits on today's map (the inverse drift)
vec3 toToday(vec3 p){
  if (uAtl > 0.) { float lon = degrees(atan(p.y, p.x)); float w = smoothstep(-4., -22., lon) * (1. - smoothstep(-140., -170., lon)) * smoothstep(-80., -40., degrees(asin(p.z)));
    p = rotZ(p, -radians(38.) * uAtl * w); }
  if (uWarp > 0.) { vec3 s = vec3(uAge * .9, uAge * .7 + 3.1, uAge * .8 + 7.3);
    vec3 d = vec3(fbm3(p * 1.25 + s.x), fbm3(p * 1.25 + s.y), fbm3(p * 1.25 + s.z)) - .5; p = normalize(p + d * 2.4 * uWarp); }
  return p; }
vec3 earthSurface(vec3 n, vec3 nw, vec3 L, vec3 V, out float spec){
  spec = 0.;
  vec3 q = toToday(n); vec2 uvq = equi(q);
  float sd = (texture(uSdf, uvq).r * 255. - 128.) / 4.;                       // degrees inside (+) or outside (-) today's coast
  float isl = uIslands * smoothstep(.83, .87, vn(n * 23. + 5.)) * smoothstep(.45, .7, fbm3(n * 3.));
  float land = max(smoothstep(uThr - .35, uThr + .35, sd), isl);
  float lat = degrees(asin(n.z));
  // rock: dark basalt and grey granite, rusting after oxygen arrives; plants then today's colours
  vec3 tex = pow(texture(uEarthTex, uvq).rgb, vec3(2.2));
  float whiteT = smoothstep(.45, .75, dot(tex, vec3(.33))) * (1. - smoothstep(.04, .12, max(max(tex.r, tex.g), tex.b) - min(min(tex.r, tex.g), tex.b)));
  vec3 rock = mix(vec3(.11, .10, .095), vec3(.2, .13, .085), uRust) * (.75 + .5 * fbm3(n * 9.));
  vec3 green = mix(tex, mix(vec3(.08, .12, .05), vec3(.22, .2, .12), smoothstep(.2, .6, fbm3(n * 4.))), whiteT * (1. - uIce34));   // no ice sheets before ~34 Ma
  green = mix(green, vec3(.13, .14, .08), smoothstep(.0, .06, tex.b - max(tex.r, tex.g)));   // land where the photo shows sea (small islands, warped coasts)
  vec3 lc = mix(rock, green, uPlant);
  float coast = smoothstep(-2.5, 0., sd) * (1. - land);
  vec3 oc = uOceanCol * (1. + .45 * coast);
  vec3 c = mix(rock * .6, mix(oc, lc, land), uOcean);
  // ice: caps beyond the ice-edge latitude, or the whole planet during a snowball
  float ice = max(smoothstep(uIce + 3., uIce + 9., abs(lat) + 4. * (fbm3(n * 6.) - .5)), 1. - smoothstep(0., 3., uIce));   // ice edge at the equator = a snowball
  c = mix(c, vec3(.78, .82, .86), ice * uOcean);
  // the glint of sunlight on open water
  vec3 h = normalize(L + V); spec = pow(max(dot(nw, h), 0.), 90.) * .55 * uOcean * (1. - land) * (1. - ice);
  return c; }
vec3 magma(vec3 n, out vec3 em){
  vec3 q = n * 3.2 + vec3(0., uTime * .015, 0.);
  float plates = fbm(q), ridge = 1. - abs(2. * vn(q * 2.6 + 4.) - 1.), ridge2 = 1. - abs(2. * vn(q * 6.1 - 2.) - 1.);
  float cracks = pow(ridge, 10.) + .55 * pow(ridge2, 14.), pools = smoothstep(.58, .72, plates);
  float melt = clamp(cracks * 1.25 + pools * .9 + .12, 0., 1.6);
  em = mix(vec3(1., .22, .04), vec3(1., .62, .2), clamp(pools + cracks * .5, 0., 1.)) * melt;
  return vec3(.16, .13, .12) * (1. - .5 * pools); }
vec3 shadeEarth(vec3 pw, vec3 V, vec3 L){
  vec3 nw = normalize(pw), n = uEarthM * nw;
  float mu0 = dot(nw, L), day = smoothstep(-.08, .12, mu0), lit = max(mu0, 0.) * uSunK;
  float spec; vec3 surf = earthSurface(n, nw, L, V, spec);
  vec3 emM; vec3 mg = magma(n, emM);
  surf = mix(surf, mg, uMelt);
  vec3 col = surf * (lit * 1.25 + .006) + vec3(1., .95, .85) * spec * lit;
  col += emM * uMelt * .9;
  // impacts: a white flash, then a glowing scar
  for (int i = 0; i < 4; i++) { vec4 im = uImp[i]; if (im.w < 0.) continue; float d = acos(clamp(dot(n, im.xyz), -1., 1.));
    col += vec3(1., .9, .7) * exp(-d * d / .0009) * 6. * exp(-im.w * 7.) + vec3(1., .4, .1) * exp(-d * d / .002) * exp(-im.w * .8) * 1.2
         + vec3(1., .7, .4) * exp(-pow((d - im.w * .06) / .012, 2.)) * exp(-im.w * 2.) * .6; }
  // clouds
  float lat = degrees(asin(clamp(n.z, -1., 1.)));
  vec3 cp = rotZ(n, uTime * .012); vec3 cq = cp * vec3(1., 1., 1.8);   // stretched east-west, as winds shear them
  float cl = fbm(cq * 5.4 + vec3(0., 0., uTime * .004) + fbm3(cp * 1.9) * 1.5);
  float al = abs(lat), cov = uCloud + .1 * exp(-pow(lat / 9., 2.)) - .13 * exp(-pow((al - 25.) / 10., 2.)) + .08 * exp(-pow((al - 55.) / 13., 2.));   // wet tropics and storm belts, dry subtropics
  float ca = smoothstep(1. - cov - .07, 1. - cov + .14, cl) * uOcean;
  col = mix(col, vec3(.95) * (lit * 1.3 + .004), ca * .92);
  // steam and the hot early atmosphere: lit from above by the Sun, glowing from below while the rock is molten
  vec3 steamCol = vec3(.95, .9, .82) * (lit * 1.25 + .01) + vec3(1., .45, .14) * uMelt * .55 * (1. - .5 * day);
  col = mix(col, steamCol, uSteam * (.75 + .25 * fbm3(n * 5. + uTime * .01)));
  return col; }
vec3 shadeMoon(vec3 pw, vec3 L){
  vec3 nw = normalize(pw - uMoon), n = uMoonM * nw;
  vec2 a = vec2(atan(n.y, n.x), asin(clamp(n.z, -1., 1.)));
  vec3 tex = pow(texture(uMoonTex, vec2(a.x / (2. * PI) + .5, .5 - a.y / PI)).rgb, vec3(2.2));
  float lum = dot(tex, vec3(.3, .59, .11));
  // before the maria flood, the basins are pale like the highlands; they darken as lava fills them, unevenly
  float mareMask = smoothstep(.16, .07, lum), fill = smoothstep(.0, .25, uMare * 1.25 - vn(n * 7.) * .3);
  vec3 alb = mix(tex * (1. + 2.2 * mareMask), tex, fill);
  float mu0 = max(dot(nw, L), 0.);
  vec3 col = alb * mu0 * 1.7 * uSunK;
  if (uLunarHot > 0.) { float r = 1. - abs(2. * vn(n * 9.) - 1.); col += vec3(1., .3, .06) * pow(r, 12.) * uLunarHot * .8; }
  return col; }
void main(){
  vec4 a = uInv * vec4(vP, 1., 1.), b = uInv * vec4(vP, -1., 1.); vec3 rd = normalize(a.xyz / a.w - b.xyz / b.w), ro = uEye;
  vec3 L = normalize(uSun); vec3 col = vec3(0.); float al = 0.; float tE = 1e9, tM = 1e9, t;
  if (uOnlyMoon < .5 && sph(ro, rd, vec3(0.), 1., t)) tE = t;
  if (sph(ro, rd, uMoon, uMoonR, t)) tM = t;
  if (tM < tE) { col = shadeMoon(ro + rd * tM, L); al = 1.; }
  else if (tE < 1e8) { vec3 p = ro + rd * tE; col = shadeEarth(p, -rd, L); al = 1.;
    float mu = max(dot(normalize(p), -rd), 0.), sl = dot(normalize(p), L);
    col += uLimb * pow(1. - mu, 2.6) * .55 * smoothstep(-.25, .35, sl) * (1. - .6 * uSteam); }
  else {
    // a dot for a Moon too small to resolve, so it never vanishes
    vec3 mc = uMoon - ro; float dm = length(mc), ang = acos(clamp(dot(rd, mc / dm), -1., 1.)), ar = uMoonR / dm;
    if (uOnlyMoon < .5) { float k = smoothstep(uPix * 1.6, 0., ang - ar); col += vec3(.75) * k * max(dot(normalize(-mc), L) * .5 + .5, .15) * step(ar, uPix * 1.5); al = max(al, k * .8); }
  }
  // atmosphere glow around the limb
  if (uOnlyMoon < .5 && tE > 1e8) { float bb = dot(-ro, rd), dmin = sqrt(max(dot(ro, ro) - bb * bb, 0.)), h = dmin - 1.;
    if (bb > 0. && h < .09) { vec3 cp = normalize(ro + rd * bb); float sl = dot(cp, L);
      vec3 g = uLimb * exp(-h / .018) * .7 * smoothstep(-.3, .3, sl) + vec3(1., .45, .15) * exp(-h / .03) * uMelt * .5;
      col += g * (1. - al); al = max(al, clamp(dot(g, vec3(.33)), 0., 1.)); } }
  col = 1. - exp(-col * 1.15);
  o = vec4(pow(col, vec3(1. / 2.2)), al); }`;

  let G = null, P = null, VAO = null, TX = {}, ready = false, loading = false;
  function init(gl, prog, quadVAO) {
    if (G === gl && P) return; G = gl; P = prog(VS, FS); VAO = quadVAO; ready = false; loading = false; TX = {};
  }
  async function bitmap(url) { const r = await fetch(url); if (!r.ok) throw new Error(url); return createImageBitmap(await r.blob(), { colorSpaceConversion: 'none' }); }
  function tex(setup) { const gl = G, t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); setup(gl);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); gl.bindTexture(gl.TEXTURE_2D, null); return t; }
  const colourTex = bmp => tex(gl => { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bmp); gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR); });
  const greyTex = bmp => { const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(bmp, 0, 0);
    const d = x.getImageData(0, 0, c.width, c.height).data, g = new Uint8Array(c.width * c.height); for (let i = 0; i < g.length; i++) g[i] = d[i * 4];
    return tex(gl => { gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, c.width, c.height, 0, gl.RED, gl.UNSIGNED_BYTE, g); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR); }); };
  async function load() {
    if (ready || loading || !G) return ready; loading = true;
    try { const [e, m, d] = await Promise.all(['earth_2k.jpg', 'moon_2k.jpg', 'earth_sdf.png'].map(bitmap));
      TX.earth = colourTex(e); TX.moon = colourTex(m); TX.sdf = greyTex(d); ready = true; }
    catch (err) { console.warn('deep time maps', err); }
    loading = false; return ready;
  }
  // body frames: Earth tilted 23.4 degrees and spinning; the Moon keeps its near side toward Earth
  function earthM(spin) { const t = 23.4 * Math.PI / 180, ct = Math.cos(t), st = Math.sin(t), c = Math.cos(-spin), s = Math.sin(-spin);
    // q = Rz(-spin) * Rx(-tilt) * p, written column-major for GLSL
    const rx = [[1, 0, 0], [0, ct, st], [0, -st, ct]], rz = [[c, -s, 0], [s, c, 0], [0, 0, 1]];
    const m = [[0, 0, 0], [0, 0, 0], [0, 0, 0]]; for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) m[i][j] += rz[i][k] * rx[k][j];
    return new Float32Array([m[0][0], m[1][0], m[2][0], m[0][1], m[1][1], m[2][1], m[0][2], m[1][2], m[2][2]]); }
  function moonM(dM) { // rows: toward Earth (lon 0), east as seen from Earth, north
    const f = [-dM[0], -dM[1], -dM[2]], up = [0, 0, 1], r = [dM[1] * up[2] - dM[2] * up[1], dM[2] * up[0] - dM[0] * up[2], dM[0] * up[1] - dM[1] * up[0]];
    const rl = Math.hypot(...r); r.forEach((v, i) => r[i] = v / rl); const n = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
    return new Float32Array([f[0], r[0], n[0], f[1], r[1], n[1], f[2], r[2], n[2]]); }
  // o: { inv, eye, sun, moon (pos), moonR, pix, time, spin, dM, T, imp: [[x,y,z,age]…], onlyMoon, viewport: [x,y,w,h] }
  function render(o) {
    if (!ready || !P) return false; const gl = G, u = P.u, k = params(o.T);
    gl.useProgram(P.p);
    gl.uniformMatrix4fv(u.uInv, false, o.inv); gl.uniform3fv(u.uEye, o.eye); gl.uniform3fv(u.uSun, o.sun); gl.uniform3fv(u.uMoon, o.moon);
    gl.uniform1f(u.uMoonR, o.moonR); gl.uniform1f(u.uPix, o.pix); gl.uniform1f(u.uTime, o.time);
    gl.uniformMatrix3fv(u.uEarthM, false, earthM(o.spin)); gl.uniformMatrix3fv(u.uMoonM, false, moonM(o.dM));
    [[TX.earth, 'uEarthTex'], [TX.moon, 'uMoonTex'], [TX.sdf, 'uSdf']].forEach(([t, n], i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(u[n], i); });
    const f = (n, v) => { if (u[n]) gl.uniform1f(u[n], v); };
    f('uMelt', k.melt); f('uSteam', k.steam); f('uOcean', k.ocean); f('uThr', k.thr); f('uWarp', k.warp); f('uAtl', k.atl); f('uIce', k.ice); f('uIce34', k.ice34);
    f('uPlant', k.plant); f('uRust', k.rust); f('uCloud', k.cloud); f('uSunK', k.sun); f('uMare', k.mare); f('uLunarHot', k.lunarHot); f('uIslands', k.islands); f('uAge', k.g); f('uOnlyMoon', o.onlyMoon ? 1 : 0);
    gl.uniform3fv(u.uOceanCol, k.oc); gl.uniform3fv(u.uLimb, k.limb);
    const im = new Float32Array(16).fill(0); for (let i = 0; i < 4; i++) { const a = o.imp && o.imp[i]; if (a) im.set(a, i * 4); else im[i * 4 + 3] = -1; }
    gl.uniform4fv(u['uImp[0]'] || u.uImp, im);
    gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.bindVertexArray(VAO); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); gl.bindVertexArray(null);
    gl.disable(gl.BLEND);
    for (let i = 0; i < 3; i++) { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, null); }
    return true;
  }
  window.LunaDeep = { ERAS, AGE, TOTAL, STARTS, timeAt, posOf, eraAt, params, init, load, render, isReady: () => ready, tides: { distAt, dayHours, monthDays } };
})();
