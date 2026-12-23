/* Luna — "Why two faces?": an illustrated cutaway of four proposed explanations for the Moon's lopsided crust.
   Loaded on demand (Learn › Why the two sides look so different; Origin, once the Moon is finished).
   It is a drawing, not a simulation: every shape below is a hand-set function of the slider position t (0–1),
   and nothing here feeds the Origin or deep-time models. Sources: VALIDATION.md, "Two faces". */
(() => {
'use strict';
const TAU = Math.PI * 2, clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x)), mix = (a, b, k) => a + (b - a) * k;
const ss = (a, b, x) => { const k = clamp((x - a) / (b - a)); return k * k * (3 - 2 * k); };
const rgb = (a, b, k) => `rgb(${a.map((v, i) => Math.round(mix(v, b[i], k))).join(',')})`;
const farness = a => ss(0, 1, (1 + Math.cos(a)) / 2);          // 1 at the far side (right), 0 at the near side (left)
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const SPA = 56 * Math.PI / 180;                                 // far side, 56° south (south is down)

const IDEAS = {
  glow: { tab: 'Earth\'s glow', title: 'Baked by a glowing Earth',
    steps: [[0, 'A molten Moon, already keeping one side toward an Earth that is still glowing hot from the collision.'],
      [.16, 'Earth\'s heat keeps the near side hot. Surface magma flows toward the cooler far side, sinks there and returns deep down.'],
      [.36, 'Pale, light crystals form and float. The currents carry many of them to the far side, where more freeze out. Its crust thickens faster.'],
      [.72, 'The far side freezes first. The last melt, rich in heat-producing elements (KREEP), is left under the near side.'],
      [.9, 'Much later, that buried heat melts rock again. Lava breaks through the thin near-side crust and makes the dark seas.']],
    ex: ['Yes', 'Yes'],
    pro: 'The young Moon was very close and quickly locked one face to Earth, so uneven heating is hard to avoid. The idea was published in a peer-reviewed paper in 2014, and newer models of the molten Moon find that uneven heating can drive this kind of current.',
    con: 'Timing. Earth\'s surface may have cooled within a few million years, while the Moon\'s crust may have needed ten million or more. The newest work is a preprint and a conference talk, and the preprint holds Earth\'s heating fixed for a billion years.',
    links: [['Roy et al. 2014', 'https://arxiv.org/abs/1406.2020'], ['Liu 2026 (preprint)', 'https://arxiv.org/abs/2509.11199']] },
  tide: { tab: 'Tides', title: 'Kneaded by Earth\'s tides',
    steps: [[0, 'A molten Moon close to Earth. Earth\'s gravity stretches it along the line between them.'],
      [.16, 'The stretching keeps the magma warm and stirs it. In one model, hot rock rises on the near and far sides and sinks in between.'],
      [.4, 'Earth pulls harder on the near side, so the two halves don\'t match. The far side runs slightly cooler, and its crust forms sooner.'],
      [.74, 'The far side freezes first, leaving the last KREEP-rich melt under the near side.'],
      [.9, 'Much later, lava breaks through the thin near-side crust and makes the dark seas.']],
    ex: ['Yes', 'Yes'],
    pro: 'Tides last far longer than Earth\'s glow and need no glowing Earth. One 2025 model finds a far side 20–60\u00a0°C cooler for 10–100 million years, just as the last magma was freezing.',
    con: 'The two newest tidal models are a preprint and a conference talk, and they describe different processes. How much heat tides made depends on how fast the Moon moved away and how stiff its insides were, and neither is well known.',
    links: [['Zhao et al. 2025 (preprint)', 'https://arxiv.org/abs/2511.19946'], ['Astudillo et al. 2026 (talk)', 'https://meetingorganizer.copernicus.org/EGU26/EGU26-7700.html']] },
  moon2: { tab: 'Second moon', title: 'A slow crash with a second moon',
    steps: [[0, 'The collision that made the Moon also makes a smaller one, about 1,200 km across, sharing its orbit. The Moon already has an even crust.'],
      [.22, 'The small moon drifts in and strikes slowly, by the standards of space collisions.'],
      [.42, 'Too slow to dig a crater, it piles up instead: a thick pancake of rock on what becomes the far side.'],
      [.62, 'The extra weight squeezes the last KREEP-rich melt round to the near side.'],
      [.88, 'Much later, lava breaks through the thin near-side crust and makes the dark seas.']],
    ex: ['Yes', 'Yes'],
    pro: 'Simulations of the debris disk often make more than one moon, and a slow collision really does add material rather than dig it out. Published in Nature in 2011.',
    con: 'It needs one particular companion, surviving tens of millions of years and then hitting at the right speed. No rock has yet been identified as a piece of it.',
    links: [['Jutzi & Asphaug 2011', 'https://ui.adsabs.harvard.edu/abs/2011Natur.476...69J/abstract']] },
  spa: { tab: 'Giant impact', title: 'The South Pole–Aitken impact',
    steps: [[0, 'A nearly solid Moon with KREEP spread evenly under the crust. The far-side crust is already thicker: this idea doesn\'t explain why.'],
      [.2, 'An enormous impact blasts out the South Pole–Aitken basin, low on the far side.'],
      [.36, 'Its heat spreads through the mantle and sets the whole interior slowly moving.'],
      [.56, 'Over a few hundred million years, the flow gathers the KREEP layer under the near side.'],
      [.86, 'The buried heat melts rock, and lava floods the near side.']],
    ex: ['No', 'Yes'],
    pro: 'The basin is really there: you can see it in Luna\'s Topography view. A peer-reviewed 2022 study found its heat could gather the heat-producing elements on the near side.',
    con: 'It explains the chemistry and the lava, not the thicker far-side crust. It would have to work together with one of the other ideas.',
    links: [['Jones et al. 2022', 'https://doi.org/10.1126/sciadv.abm8475']] }
};

const S = { open: false, idea: 'glow', t: 0, play: true, last: 0, raf: 0, back: null };
let root, cv, g, W = 0, H = 0, D = 1;

/* ---------------- shapes: fractions of the Moon's radius, by angle a and slider t ---------------- */
function crust(a, t) {
  const f = farness(a);
  if (S.idea === 'glow') return mix(.10 * ss(.3, .9, t), .17 * ss(.17, .8, t), f);
  if (S.idea === 'tide') return mix(.10 * ss(.3, .9, t), .17 * ss(.2, .82, t), f);
  if (S.idea === 'moon2') return .10 + .07 * ss(.34, .52, t) * ss(1.65, .7, Math.abs(wrap(a)));
  return mix(.10, .17, f) - .09 * basin(a, t);
}
function basin(a, t) { return S.idea === 'spa' ? ss(.2, .28, t) * ss(.44, .12, Math.abs(wrap(a - SPA))) : 0; }
function outer(a, t) {
  if (S.idea === 'tide') return 1 + .035 * (1 - ss(.55, .9, t)) * Math.cos(2 * a) * (1 + .35 * Math.sin(t * 90));
  if (S.idea === 'moon2') return 1 + .03 * ss(.34, .5, t) * ss(1.5, .6, Math.abs(wrap(a)));
  return 1 - .05 * basin(a, t);
}
function melt(a, t) { // thickness of the liquid layer under the crust
  const f = farness(a), near = .035 * Math.pow(1 - f, 1.5);
  if (S.idea === 'glow' || S.idea === 'tide') return .66 * (1 - ss(-.12, mix(.94, .76, f), t)) + near;
  const k = S.idea === 'moon2' ? ss(.45, .8, t) : ss(.42, .84, t);
  return mix(.022, near * 1.15, k);
}
const isOcean = () => S.idea === 'glow' || S.idea === 'tide';

/* ---------------- drawing ---------------- */
const seeds = (() => { let s = 7; const r = () => (s = (s * 16807) % 2147483647) / 2147483647; return Array.from({ length: 170 }, () => [r(), r(), r(), r()]); })();
let cx, cy, R;
const px = (a, r) => cx + Math.cos(a) * r * R, py = (a, r) => cy + Math.sin(a) * r * R;
function ring(fn) { g.beginPath(); for (let i = 0; i <= 180; i++) { const a = i / 180 * TAU, r = fn(a); i ? g.lineTo(px(a, r), py(a, r)) : g.moveTo(px(a, r), py(a, r)); } g.closePath(); }
function draw() {
  const t = S.t, ocean = isOcean(); g.setTransform(D, 0, 0, D, 0, 0); g.clearRect(0, 0, W, H);
  const m2 = S.idea === 'moon2'; R = Math.min(W * (m2 ? .27 : .30), H * (m2 ? .29 : .335)); cx = W * (ocean ? .57 : m2 ? .4 : .5); cy = H * .46;
  drawStars(); if (ocean) drawEarth(t);

  // solid interior first, then the liquid layer, then the crust on top
  const hot = ocean ? 1 - ss(.1, .95, t) : .12;
  const O = a => outer(a, t), C = a => outer(a, t) - crust(a, t), M = a => Math.max(.2, C(a) - melt(a, t));
  const deplete = ocean ? ss(.45, .85, t) : 1;                  // the leftover melt turns into KREEP
  ring(O); g.fillStyle = rgb([255, 138, 44], [193, 92, 214], deplete); g.fill();
  if (ocean) { // hotter toward Earth
    const lg = g.createLinearGradient(cx - R, 0, cx + R, 0), k = (1 - deplete) * (S.idea === 'glow' ? 1 : .45);
    lg.addColorStop(0, `rgba(255,236,160,${.75 * k})`); lg.addColorStop(.5, 'rgba(255,150,50,0)'); lg.addColorStop(1, `rgba(120,20,10,${.6 * k})`);
    ring(O); g.fillStyle = lg; g.fill();
  }
  ring(M); g.fillStyle = rgb([88, 82, 74], [176, 74, 34], hot); g.fill();
  if (S.idea === 'spa') plume(t, M);
  g.beginPath(); g.arc(cx, cy, R * .19, 0, TAU); g.fillStyle = rgb([128, 122, 118], [255, 208, 130], hot); g.fill();
  if (ocean) { flow(t, M, C); crystals(t, M, C); }
  else if (S.idea === 'spa') mantleFlow(t);
  g.beginPath(); for (const [fn, dir] of [[O, 1], [C, -1]]) for (let i = 0; i <= 180; i++) { const a = dir * i / 180 * TAU, r = fn(a); i || dir < 0 ? g.lineTo(px(a, r), py(a, r)) : g.moveTo(px(a, r), py(a, r)); }
  g.fillStyle = '#d9d5cb'; g.fill('evenodd');
  lava(t, O, C);
  if (S.idea === 'moon2') smallMoon(t);
  if (S.idea === 'spa') impactor(t);
  labels(t, O, C, M);
}
function drawStars() { g.fillStyle = 'rgba(255,255,255,.35)'; for (let i = 0; i < 70; i++) { const s = seeds[i]; g.fillRect(s[0] * W, s[1] * H, s[2] > .8 ? 1.6 : 1, s[2] > .8 ? 1.6 : 1); } }
function drawEarth(t) {
  const glow = S.idea === 'glow' ? 1 - .92 * ss(.62, .95, t) : .22 * (1 - ss(.2, .8, t)), er = H * .62, ex = -er + W * .13;
  const h = g.createRadialGradient(ex, cy, er * .96, ex, cy, er * 1.5); h.addColorStop(0, `rgba(255,150,60,${.5 * glow})`); h.addColorStop(1, 'rgba(255,120,40,0)');
  g.fillStyle = h; g.fillRect(0, 0, W, H);
  g.beginPath(); g.arc(ex, cy, er, 0, TAU); g.fillStyle = rgb([52, 74, 98], [255, 172, 84], glow); g.fill();
  if (S.idea === 'glow' && glow > .15) { // heat reaching the near side
    g.strokeStyle = `rgba(255,190,110,${.75 * glow})`; g.lineWidth = 2; const x0 = ex + er + 8, x1 = cx - R - 10;
    for (let k = -2; k <= 2; k++) { const y = cy + k * R * .32, xe = x1 + R * (1 - Math.sqrt(1 - Math.min(.9, (k * .32) ** 2))); g.beginPath();
      for (let x = x0; x <= xe - 6; x += 3) { const yy = y + Math.sin((x - x0) * .22 - t * 160) * 3; x === x0 ? g.moveTo(x, yy) : g.lineTo(x, yy); } g.stroke(); head(xe, y, 0, 6); } }
}
function head(x, y, a, s) { g.beginPath(); g.moveTo(x + Math.cos(a) * s, y + Math.sin(a) * s); g.lineTo(x + Math.cos(a + 2.4) * s, y + Math.sin(a + 2.4) * s); g.lineTo(x + Math.cos(a - 2.4) * s, y + Math.sin(a - 2.4) * s); g.closePath(); g.fillStyle = g.strokeStyle; g.fill(); }
// circulation: one loop per half for the glow, one per quarter for the tides. q runs round the loop; its shallow part leaves the hot end.
function loopAt(cell, q, scale, M, C) {
  const u = .5 - .44 * scale * Math.cos(q), v = .5 + .4 * scale * Math.sin(q); let a;
  if (S.idea === 'glow') a = Math.PI * (1 - u) * (cell ? 1 : -1);                                   // near → far at the top
  else { const b = u * Math.PI / 2; a = [b, -b, Math.PI - b, Math.PI + b][cell]; }                   // Earth line → poles at the top
  return [a, mix(M(a), C(a), v)];
}
function flow(t, M, C) {
  const k = ss(.06, .2, t) * (1 - ss(.55, .72, t)); if (k < .01) return; const cells = S.idea === 'glow' ? 2 : 4;
  g.lineCap = 'round'; g.lineWidth = 1.6; g.strokeStyle = `rgba(90,24,6,${.55 * k})`;
  for (let i = 0; i < 110; i++) { const s = seeds[i], c = i % cells, q0 = s[0] * TAU + t * TAU * (S.idea === 'glow' ? 5 : 7), sc = .35 + .65 * s[1]; g.beginPath();
    for (let j = 0; j < 5; j++) { const [a, r] = loopAt(c, q0 + j * .05, sc, M, C); j ? g.lineTo(px(a, r), py(a, r)) : g.moveTo(px(a, r), py(a, r)); } g.stroke(); }
  g.strokeStyle = `rgba(60,12,2,${.9 * k})`; g.lineWidth = 2.6;
  for (let c = 0; c < cells; c++) for (const q of [Math.PI / 2, Math.PI * 1.5]) { let p; g.beginPath();
    for (let j = -5; j <= 5; j++) { const [a, r] = loopAt(c, q + j * .09, .8, M, C), n = [px(a, r), py(a, r)]; if (j > -5) g.lineTo(...n); else g.moveTo(...n); if (j === 4) p = n; if (j === 5) { g.stroke(); head(n[0], n[1], Math.atan2(n[1] - p[1], n[0] - p[0]), 7); } } }
}
function crystals(t, M, C) {
  for (const s of seeds) { const born = .14 + .6 * s[0], k = (t - born) / .13; if (k <= 0 || k >= 1) continue;
    const side = s[3] < .5 ? 1 : -1; let a = S.idea === 'glow' ? Math.PI * s[1] * mix(1, .38, ss(0, 1, k)) : Math.PI * Math.pow(s[1], 1.35); a *= side;
    const r = mix(mix(M(a), C(a), .35 + .3 * s[2]), C(a), ss(0, .55, k)), z = 2 + 1.6 * s[2];
    g.globalAlpha = Math.min(1, k * 6, (1 - k) * 6); g.save(); g.translate(px(a, r), py(a, r)); g.rotate(s[2] * 6); g.fillStyle = '#fff8e8'; g.fillRect(-z, -z * .6, z * 2, z * 1.2); g.restore(); g.globalAlpha = 1; }
}
function plume(t, M) {
  const k = ss(.24, .5, t) * (1 - ss(.7, 1, t)); if (k < .01) return;
  g.save(); ring(M); g.clip(); const d = mix(.75, .35, ss(.25, .7, t)), x = px(SPA, d), y = py(SPA, d), r = R * mix(.35, 1.25, ss(.24, .7, t));
  const h = g.createRadialGradient(x, y, 0, x, y, r); h.addColorStop(0, `rgba(255,150,60,${.85 * k})`); h.addColorStop(1, 'rgba(255,90,30,0)'); g.fillStyle = h; g.fillRect(0, 0, W, H); g.restore();
}
function mantleFlow(t) { // schematic: KREEP moves round under the crust toward the near side
  const k = ss(.42, .52, t) * (1 - ss(.78, .88, t)); if (k < .01) return; g.strokeStyle = `rgba(226,170,240,${.95 * k})`; g.lineWidth = 2.6; g.lineCap = 'round';
  for (const s of [1, -1]) { g.beginPath(); const a0 = s * .75, a1 = s * 2.3; for (let i = 0; i <= 24; i++) { const a = mix(a0, a1, i / 24); i ? g.lineTo(px(a, .69), py(a, .69)) : g.moveTo(px(a, .69), py(a, .69)); } g.stroke(); head(px(a1, .69), py(a1, .69), a1 + s * Math.PI / 2, 7); }
}
const SEAS = [[-.62, .2], [-.12, .3], [.42, .19]];
function lava(t, O, C) {
  const k = ss(.89, .985, t); if (k <= 0) return; g.fillStyle = '#6b6978'; g.strokeStyle = 'rgba(214,92,40,.9)';
  for (const [m, w] of SEAS) { const a0 = Math.PI + m, hw = w * k; g.lineWidth = 2; g.beginPath(); g.moveTo(px(a0, C(a0)), py(a0, C(a0))); g.lineTo(px(a0, mix(C(a0), O(a0), k)), py(a0, mix(C(a0), O(a0), k))); g.stroke();
    g.beginPath(); for (let i = 0; i <= 20; i++) { const a = a0 - hw + 2 * hw * i / 20; g.lineTo(px(a, O(a) + .004), py(a, O(a) + .004)); } for (let i = 20; i >= 0; i--) { const u = i / 20 * 2 - 1, a = a0 + hw * u; g.lineTo(px(a, O(a) - .05 * k * (1 - u * u)), py(a, O(a) - .05 * k * (1 - u * u))); } g.fill(); }
}
const smallAt = t => t < .34 ? mix(1.95, 1.345, Math.pow(t / .34, 1.5)) : mix(1.345, .96, ss(.34, .46, t));   // its centre, in Moon radii
function smallMoon(t) { // 1,200 km across, about a third of the Moon's width
  const k = 1 - ss(.41, .46, t); if (k <= 0) return; const r = .345, fl = ss(.34, .46, t), d = smallAt(t);
  g.save(); g.globalAlpha = k; g.beginPath(); g.ellipse(px(0, d), cy, R * r * (1 - .8 * fl), R * r * (1 + 1.1 * fl), 0, 0, TAU); g.fillStyle = rgb([176, 169, 155], [217, 213, 203], fl); g.fill(); g.restore();
}
function impactor(t) {
  if (t < .2) { const d = mix(2.1, 1, clamp(t / .2)), x = px(SPA, d), y = py(SPA, d); g.beginPath(); g.arc(x, y, R * .07, 0, TAU); g.fillStyle = '#b08a68'; g.fill(); return; }
  const k = 1 - ss(.2, .3, t); if (k <= 0) return; const x = px(SPA, .97), y = py(SPA, .97), r = R * mix(.15, .75, 1 - k), h = g.createRadialGradient(x, y, 0, x, y, r); h.addColorStop(0, `rgba(255,244,210,${k})`); h.addColorStop(1, 'rgba(255,140,50,0)'); g.fillStyle = h; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
}
function text(s, x, y, al = 'center', col = '#ebe8e2', bold) { g.font = `${bold ? 600 : 500} ${W < 520 ? 13 : 15}px Jost,system-ui,sans-serif`; g.textAlign = al; g.textBaseline = 'middle'; g.lineWidth = 4; g.strokeStyle = 'rgba(0,0,0,.8)'; g.lineJoin = 'round'; g.strokeText(s, x, y); g.fillStyle = col; g.fillText(s, x, y); }
function labels(t, O, C, M) {
  const y = cy + R * 1.06 + 20, end = ss(.93, .98, t);
  text('Near side', cx - R * .72, y, 'center', '#fff', true); text('Far side', cx + R * .72, y, 'center', '#fff', true);
  if (end > .5) { text('crust 30–40 km', cx - R * .72, y + 19, 'center', '#a19e98'); text(W < 520 ? '50–60 km' : 'crust 50–60 km', cx + R * .72, y + 19, 'center', '#a19e98'); }
  if (isOcean()) text('Earth', Math.max(26, W * .06), cy, 'center', '#fff', true); else text('← to Earth', 12, W < 520 ? cy - R * .98 : cy, 'left', '#a19e98');
  const top = cy - R * 1.06 - 16, kr = isOcean() ? t > .8 : S.idea === 'moon2' ? t > .6 : t < .18 || t > .58;
  if (kr) { const a = Math.PI + .72, r = (C(a) + M(a)) / 2, x = px(a, r), yy = py(a, r); g.strokeStyle = 'rgba(226,170,240,.9)'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(x, yy); g.lineTo(cx - R * .62, top + 9); g.stroke(); text('KREEP', cx - R * .62, top, 'center', '#e2aaf0'); }
  if (S.idea === 'moon2' && t < .3) text('second moon', Math.min(W - 48, px(0, smallAt(t))), cy - R * .345 - 14);
  if (S.idea === 'spa' && t > .3) text(W < 520 ? 'South Pole–Aitken' : 'South Pole–Aitken basin', Math.min(W - (W < 520 ? 62 : 90), px(SPA, 1.0) + R * .5), py(SPA, .98) - 4);
}

/* ---------------- panel ---------------- */
const CSS = `#faces{position:fixed;inset:0;z-index:40;background:#05060a;display:none;grid-template-columns:minmax(0,1fr) 400px}#faces.on{display:grid}
#fStage{position:relative;min-height:0;overflow:hidden}#fCv{position:absolute;inset:0;width:100%;height:100%}
#fTag{position:absolute;left:16px;top:max(14px,env(safe-area-inset-top));margin:0;padding:6px 12px;border-radius:999px;border:1px solid rgba(232,177,90,.6);background:rgba(30,20,4,.75);color:#f3cf90;font-size:13.5px}
#fCap{position:absolute;left:50%;bottom:16px;transform:translateX(-50%);width:min(600px,calc(100% - 32px));margin:0;text-align:center;font-size:17px;line-height:1.4;text-shadow:0 1px 6px #000,0 0 3px #000;min-height:2.8em;text-wrap:balance}
#fSide{overflow:auto;border-left:1px solid var(--line);background:#0c0d10;padding:16px 18px max(18px,env(safe-area-inset-bottom))}
#fSide h2{margin:0 52px 4px 0;font-size:24px;line-height:1.12;font-weight:600;text-wrap:balance}#fSide h3{margin:16px 0 6px;font-size:17px;font-weight:600}#fSide p{margin:0 0 10px;line-height:1.5}#fSide a{color:var(--acc2)}
#fX{position:absolute;right:max(14px,env(safe-area-inset-right));top:max(12px,env(safe-area-inset-top));width:44px;height:44px;border-radius:10px;border:1px solid var(--line);background:#1a1c21;font-size:20px;line-height:1;z-index:2}
#fTabs{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin:12px 0}#fTabs .chip{justify-content:center;border-radius:10px;min-height:44px}
#fPlay{display:grid;grid-template-columns:92px 1fr;gap:12px;align-items:center}
#fEx{display:grid;grid-template-columns:1fr auto;gap:4px 12px;padding:10px 12px;border-radius:10px;background:var(--panel2)}#fEx b{font-weight:600}
#fKey{display:flex;flex-wrap:wrap;gap:4px 14px;margin:12px 0 0;font-size:13.5px;color:var(--mute)}#fKey i{display:inline-block;width:12px;height:12px;border-radius:3px;margin-right:6px;vertical-align:-1px}
@media (max-width:760px){#faces{grid-template-columns:minmax(0,1fr);grid-template-rows:minmax(300px,50vh) minmax(0,1fr)}#fSide{border-left:0;border-top:1px solid var(--line);padding-top:12px}#fSide h2{margin-right:0;font-size:21px}#fCap{font-size:14.5px;bottom:8px;line-height:1.35}#fTag{left:12px;font-size:12px;padding:5px 10px;max-width:calc(100% - 84px)}}`;
function build() {
  const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
  root = document.createElement('section'); root.id = 'faces'; root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-labelledby', 'fH');
  root.innerHTML = `<div id="fStage"><canvas id="fCv" role="img"></canvas><p id="fTag">Proposed, not settled. Illustration, not simulation.</p><p id="fCap" aria-live="off"></p></div>
  <button id="fX" aria-label="Close">✕</button>
  <div id="fSide"><h2 id="fH">Why does the Moon have two faces?</h2><p class="note">Nobody knows for sure. Here are four ideas. Compare what each one explains.</p>
    <div id="fTabs">${Object.entries(IDEAS).map(([k, v]) => `<button class="chip" data-f="${k}">${v.tab}</button>`).join('')}</div>
    <div id="fPlay"><button class="btn pri" id="fGo"></button><input type="range" id="fT" min="0" max="1000" step="1" aria-label="Position in the story"></div>
    <div id="fText"></div>
    <div id="fKey"><span><i style="background:#ff8a2c"></i>Molten rock</span><span><i style="background:#d9d5cb"></i>Pale crust</span><span><i style="background:#c15cd6"></i>KREEP</span><span><i style="background:#6b6978"></i>Lava seas</span></div>
    <p class="note">KREEP is the last melt to freeze, rich in heat-producing elements. The crust is drawn about five times too thick so you can see it. Sizes, distances and times aren't to scale.</p>
    <h3>What isn't in doubt</h3><p>The far-side crust is thicker, about 50–60 km against 30–40 km. About a third of the near side is dark lava, but only 1–2% of the far side is. The first far-side samples (Chang'e 6) came from rock about 100\u00a0°C cooler than near-side samples did. All four ideas try to explain those facts, and more than one could be right.</p>
    <p class="note">Far-side temperature: <a href="https://doi.org/10.1038/s41561-025-01815-z" target="_blank" rel="noopener">He et al. 2025</a></p></div>`;
  document.body.appendChild(root); cv = root.querySelector('#fCv'); g = cv.getContext('2d');
  root.querySelectorAll('[data-f]').forEach(b => b.onclick = () => pick(b.dataset.f));
  root.querySelector('#fX').onclick = close;
  root.querySelector('#fGo').onclick = () => { if (S.t >= 1) S.t = 0, S.play = true; else S.play = !S.play; ui(); };
  root.querySelector('#fT').oninput = e => { S.t = e.target.value / 1000; S.play = false; ui(); draw(); };
  root.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Escape') { close(); return; }
    if (e.key === 'Tab') { const f = [...root.querySelectorAll('button,input,a[href]')], i = f.indexOf(document.activeElement); if (e.shiftKey ? i <= 0 : i === f.length - 1) { e.preventDefault(); f[e.shiftKey ? f.length - 1 : 0].focus(); } } });
  addEventListener('resize', () => { if (S.open) { size(); draw(); } });
}
function size() { const r = cv.parentNode.getBoundingClientRect(); D = Math.min(2, devicePixelRatio || 1); W = r.width; H = r.height; cv.width = Math.round(W * D); cv.height = Math.round(H * D); }
function pick(k) {
  S.idea = IDEAS[k] ? k : 'glow'; S.t = 0; S.play = !matchMedia('(prefers-reduced-motion:reduce)').matches; if (!S.play) S.t = 1;
  const v = IDEAS[S.idea]; root.querySelectorAll('[data-f]').forEach(b => b.setAttribute('aria-pressed', b.dataset.f === S.idea));
  root.querySelector('#fText').innerHTML = `<h3>${v.title}</h3><div id="fEx"><span>Explains the thicker far-side crust?</span><b>${v.ex[0]}</b><span>Explains the near side's KREEP and lava?</span><b>${v.ex[1]}</b></div>
    <p style="margin-top:10px"><b>For.</b> ${v.pro}</p><p><b>Against.</b> ${v.con}</p><p class="note">Read more: ${v.links.map(l => `<a href="${l[1]}" target="_blank" rel="noopener">${l[0].replace('&', '&amp;')}</a>`).join(' · ')}</p>`;
  ui(); draw();
}
function ui() {
  const v = IDEAS[S.idea], cap = v.steps.filter(s => S.t >= s[0]).pop()[1], c = root.querySelector('#fCap'); if (c.textContent !== cap) { c.textContent = cap; cv.setAttribute('aria-label', `Cutaway of the Moon, Earth to the left. ${cap}`); }
  root.querySelector('#fGo').textContent = S.t >= 1 ? 'Replay' : S.play ? 'Pause' : 'Play'; root.querySelector('#fT').value = Math.round(S.t * 1000);
}
function frame(now) {
  if (!S.open) return; S.raf = requestAnimationFrame(frame); const dt = clamp((now - S.last) / 1000, 0, .1); S.last = now;
  if (S.play && S.t < 1) { S.t = Math.min(1, S.t + dt / 30); if (S.t >= 1) S.play = false; ui(); draw(); }
}
function open(idea) {
  if (!root) build(); S.back = document.activeElement; S.open = true; root.classList.add('on'); size(); pick(idea || 'glow');
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => S.open && draw());
  root.querySelector('#fX').focus({ preventScroll: true }); S.last = performance.now(); cancelAnimationFrame(S.raf); S.raf = requestAnimationFrame(frame);
}
function close() { S.open = false; cancelAnimationFrame(S.raf); root.classList.remove('on'); if (S.back && S.back.isConnected) S.back.focus({ preventScroll: true }); }
window.LunaFaces = { open, close, get isOpen() { return S.open; }, _set(idea, t) { pick(idea); S.t = t; S.play = false; ui(); draw(); } };
})();
