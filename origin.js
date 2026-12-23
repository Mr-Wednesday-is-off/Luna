/* Luna — Phase 3: Origin.
   Loaded on demand by index.html after impact.js. Uses window.LunaImpact (GPU SPH engine) and window.LunaUI helpers. */
(() => {
'use strict';
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const UI = window.LunaUI, LI = window.LunaImpact, clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const fmt = (v, n = 0) => Number.isFinite(v) ? v.toLocaleString(undefined, { maximumFractionDigits: n, minimumFractionDigits: n }) : '–';
const H_PER_T = LI.T0 / 3600;

/* ---------------- scenarios ---------------- */
const PRESETS = {
  canonical: { name: 'Canonical', Mt: 0.90, Mi: 0.11, v: 1.0, angle: 45, spinH: 0, src: 'Canup &amp; Asphaug 2001; Canup 2004',
    blurb: 'A Mars-sized Theia, about 11% of Earth\'s mass, hits at 45°, barely faster than the two bodies\' mutual escape speed. This is the textbook version.' },
  halfearths: { name: 'Half-Earths', Mt: 0.55, Mi: 0.49, v: 1.2, angle: 33, spinH: 0, src: 'Canup 2012',
    blurb: 'Two bodies of roughly half an Earth each. The near-symmetry mixes them so well that disk and planet come out alike, but the system ends up spinning two to three times as fast as the real one.' },
  fastspin: { name: 'Fast-spinning Earth', Mt: 1.0, Mi: 0.05, v: 2.0, angle: -10, spinH: 2.3, src: 'Ćuk &amp; Stewart 2012',
    blurb: 'An impactor of half a Mars mass hits at about 20 km/s, slightly against the spin of a proto-Earth already turning every 2.3 hours. The disk is mostly Earth\'s own mantle. A later resonance with the Sun has to drain the extra spin.' },
  hitrun: { name: 'Hit-and-run', Mt: 0.90, Mi: 0.20, v: 1.3, angle: 34, spinH: 0, src: 'Reufer et al. 2012',
    blurb: 'A bigger, faster Theia grazes Earth, and much of it carries on into space. That leaves a disk with more Earth material in it.' },
  small: { name: 'One of many', Mt: 0.95, Mi: 0.05, v: 2.0, angle: 30, spinH: 0, src: 'illustrative, after Rufu et al. 2017',
    blurb: 'One small, fast hit out of the 20 or so the multiple-impact idea needs. Each impact makes a moonlet, and the moonlets later merge.' }
};
const RES = [[4096, 'Quick'], [8192, 'Standard'], [16384, 'Fine']];
const lowEnd = innerWidth < 760 || (navigator.deviceMemory && navigator.deviceMemory <= 4);
const qN = +new URLSearchParams(location.search).get('n'), qT = +new URLSearchParams(location.search).get('tend'), qR = +new URLSearchParams(location.search).get('reps'), qP = +new URLSearchParams(location.search).get('pace'); // test hooks: particle count, run length (h), number of error-bar repeats

const S = {
  tab: 'impact', preset: 'canonical', p: { ...PRESETS.canonical }, N: [4096, 8192, 16384].includes(qN) ? qN : lowEnd ? 4096 : 8192, mode: 'look', cut: false, labels: true, smooth: false, haze: true, speed: 1,
  run: 'idle', spf: 2, frames: 0, steps: 0, lastSync: 0, hours: -1, tEnd: qT > 0 && qT < 24 ? qT : 24, moonState: 'idle', snaps: [], nextSnap: -1e9, stats: null,
  replay: null, playReplay: false, cam: { yaw: -0.55, pitch: 1.0, dist: 9 }, err: null, built: false, dirty: true
};
let active = false, raf = 0, sim = null, gl = null, R = null, last = 0;
const canvas = document.createElement('canvas'), c2 = document.createElement('canvas');
canvas.id = 'oriGl'; c2.id = 'ori2d';
const ctx = c2.getContext('2d');

/* ---------------- DOM ---------------- */
const TABS = [['impact', 'Impact'], ['challenge', 'Challenges'], ['time', 'Timescales'], ['evidence', 'Evidence']];
function buildDOM() {
  for (const c of [canvas, c2]) { c.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;display:none;touch-action:none'; document.body.insertBefore(c, $('#labels')); }
  const lab = document.createElement('div'); lab.id = 'ilabels'; lab.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2;display:none'; document.body.insertBefore(lab, $('#labels'));
  lab.innerHTML = ['iEarth', 'iTheia', 'iRoche', 'iClump'].map(id => `<div class="lb" id="${id}"><span></span></div>`).join('');
  const hud = document.createElement('div'); hud.id = 'ihud'; hud.className = 'glass'; hud.style.display = 'none'; document.body.appendChild(hud);
  // stage 4 overlays: the era banner and the frame around the Moon close-up
  const dh = document.createElement('div'); dh.id = 'ideepHud'; dh.style.cssText = 'position:fixed;left:50%;top:76px;transform:translateX(-50%);z-index:3;display:none;text-align:center;pointer-events:none;background:rgba(8,12,20,.66);border-radius:12px;padding:8px 16px;max-width:min(560px,86vw)'; document.body.appendChild(dh);
  const di = document.createElement('div'); di.id = 'ideepInset'; di.style.cssText = 'position:fixed;z-index:3;display:none;pointer-events:none;border:1px solid rgba(160,190,230,.35);border-radius:10px'; di.innerHTML = '<span style="position:absolute;left:0;right:0;bottom:-20px;text-align:center;font-size:12px;color:var(--mute);text-shadow:0 0 4px #000">The Moon, close up</span>'; document.body.appendChild(di);
  const dock = document.createElement('section'); dock.id = 'idock'; dock.className = 'glass'; dock.setAttribute('aria-label', 'Origin controls'); dock.style.display = 'none';
  dock.innerHTML = `<button id="idockToggle" aria-expanded="true">Hide controls</button>
  <div id="itabs" role="tablist">${TABS.map(([k, t], i) => `<button role="tab" aria-selected="${i === 0}" data-it="${k}">${t}</button>`).join('')}</div>
  <div class="pane on" id="ip-impact">
    <div id="iChal"></div>
    <div class="row"><div class="lab">Scenario</div><div class="chips" id="iPreset">${Object.entries(PRESETS).map(([k, p]) => `<button class="chip" data-p="${k}" aria-pressed="${k === 'canonical'}">${p.name}</button>`).join('')}</div>
      <p class="note" id="iBlurb"></p></div>
    <div class="row"><div class="btnrow"><button class="btn pri" id="iRun">Pause</button><button class="btn" id="iRestart">Run again</button></div>
      <div class="lab" style="margin-top:10px"><span>Replay</span><b id="iTimeV"></b></div>
      <input type="range" id="iTime" min="0" max="1000" step="1" value="0" aria-label="Replay time" disabled></div>
    <div class="row" id="iSpeedRow" hidden><div class="lab"><span>Speed</span><b id="iSpeedV"></b></div>
      <div class="seg" id="iSpeed"><button data-v="1" aria-pressed="true">1×</button><button data-v="2" aria-pressed="false">2×</button><button data-v="4" aria-pressed="false">4×</button><button data-v="fast" aria-pressed="false">Fast-forward</button></div></div>
    <div class="row" id="iDeepRow" hidden><div class="lab"><span>Deep time</span><b id="iDeepV"></b></div>
      <input type="range" id="iDeep" min="0" max="1000" step="1" value="0" aria-label="Time since the impact, by era">
      <div class="chips" id="iEras" style="margin-top:8px"></div></div>
    <div class="row" id="iCentRow" hidden><div class="lab"><span>The first centuries</span><b id="iCentV"></b></div>
      <input type="range" id="iCent" min="0" max="1000" step="1" value="0" aria-label="Time after the impact">
      <canvas id="iChart" style="display:block;width:100%;height:150px;margin-top:8px" role="img" aria-label="Chart of the Moon's mass and distance, and the inner disk's mass, over time"></canvas></div>
    <div class="row"><p class="note" id="iStatus" style="margin:0 0 6px"></p><div class="readout" id="iRO"></div><div id="iScore" style="margin-top:8px"></div><div id="iEns" style="margin-top:8px"></div></div>
    <div class="row"><div class="lab">Colour by</div><div class="seg" id="iMode"><button data-v="look" aria-pressed="true">Glow</button><button data-v="origin" aria-pressed="false">Origin</button><button data-v="heat" aria-pressed="false">Heat</button><button data-v="fate" aria-pressed="false">Fate</button></div>
      <div id="iLegend" class="note"></div>
      <div class="chips" style="margin-top:8px"><button class="chip" id="iSmooth" aria-pressed="false">Smooth surface</button><button class="chip" id="iHaze" aria-pressed="true">Glowing vapour</button><button class="chip" id="iCut" aria-pressed="false">Cut in half</button><button class="chip" id="iLabels" aria-pressed="true">Labels</button><button class="chip" id="iTop">View from above</button></div></div>
    <details id="iAdjust"><summary>Change the collision</summary>
      <div class="row"><div class="lab">Theia's mass <b id="iMiV"></b></div><input type="range" id="iMi" min="0.02" max="0.5" step="0.01" aria-label="Theia mass"></div>
      <div class="row"><div class="lab">Impact angle <b id="iAngV"></b></div><input type="range" id="iAng" min="-40" max="75" step="1" aria-label="Impact angle"></div>
      <div class="row"><div class="lab">Impact speed <b id="iVV"></b></div><input type="range" id="iV" min="1" max="2.5" step="0.05" aria-label="Impact speed"></div>
      <div class="row"><div class="lab">Proto-Earth's spin before the hit</div><div class="seg" id="iSpin"><button data-v="0" aria-pressed="true">None</button><button data-v="5" aria-pressed="false">5-hour day</button><button data-v="2.3" aria-pressed="false">2.3-hour day</button></div></div>
      <div class="row"><div class="lab">Particles</div><div class="seg" id="iRes">${RES.map(([n, t]) => `<button data-v="${n}" aria-pressed="false">${t} · ${(n / 1024) | 0}k</button>`).join('')}</div>
        <p class="note">More particles means more detail, and the run takes longer. Each step costs roughly N², so doubling the particles makes it about five times slower.</p></div>
      <div class="btnrow"><button class="btn pri" id="iApply">Run this collision</button><button class="btn" id="iResetP">Back to preset</button></div>
    </details>
    <p class="note" id="iCaveat"></p>
  </div>
  <div class="pane" id="ip-challenge"><div id="chList"></div></div>
  <div class="pane" id="ip-time">
    <div class="row chips"><button class="chip" id="tLog" aria-pressed="true">Log scale</button></div>
    <p class="note"><b>Same impact, four clocks.</b> Every model starts with the same collision, but they disagree by a factor of about a hundred billion on how long the Moon took to assemble: from hours to tens of millions of years. The simulation in this chapter covers the blue band: the impact's first day, then a month of the disk clumping into a moon.</p>
    <p class="note"><b>Direct capture</b> (Kegerreis et al. 2022; Denton et al. 2026). At very high resolution, or once rock strength is included, a Moon-sized clump can be thrown straight into orbit within hours. Denton's team found an intact moon after about 5 hours, and whether Theia survives or shatters depends on how hot, and so how weak, the bodies were.</p>
    <p class="note"><b>Debris disk</b> (Ida et al. 1997; Salmon &amp; Canup 2012). Disk material outside the Roche limit clumps into a proto-Moon holding about 40% of the final mass within months. Material inside the limit has to spread outward first, and that adds the other 60% over roughly a century.</p>
    <p class="note"><b>Synestia</b> (Lock et al. 2018). A high-energy impact vaporises so much rock that Earth becomes a spinning doughnut of vapour. The Moon condenses inside it as it cools over tens of years, which also boils off volatile elements.</p>
    <p class="note"><b>Many impacts</b> (Rufu et al. 2017). About 20 smaller hits, each making a moonlet. The moonlets migrate outward and merge over millions of years between impacts.</p>
    <p class="note"><b>When?</b> Moon zircons say the crust had formed by 4.51 billion years ago (Barboni et al. 2017). Many lunar rocks date to 4.35 billion years. That could mean a young Moon, or a global remelting caused by tides (Nimmo et al. 2024). Ages for the impact itself range from about 10 to 190 million years after the Solar System's first solids.</p>
  </div>
  <div class="pane" id="ip-evidence"><div id="evList"></div></div>`;
  document.body.appendChild(dock);
  $$('#itabs button').forEach(b => b.onclick = () => setTab(b.dataset.it));
  $('#idockToggle').onclick = () => expand($('#idock').classList.contains('min'));
  $$('#iPreset .chip').forEach(b => b.onclick = () => choosePreset(b.dataset.p, true));
  $('#iRun').onclick = togglePause;
  $('#iRestart').onclick = () => start();
  $('#chList').addEventListener('click', ev => { const b = ev.target.closest('button'); if (!b) return;
    if (b.id === 'chReset') { if (b.dataset.arm !== '1') { b.dataset.arm = '1'; b.textContent = 'Tap again to clear all progress'; setTimeout(() => { if (b.isConnected) { b.dataset.arm = ''; b.textContent = 'Clear my progress'; } }, 4000); return; }
      chSave({}); S.chalLast = null; renderChallenges(); updUI(); return; }
    const id = b.dataset.ch; if (!id) return; if (S.chal === id) { setTab('impact'); return; } chalStart(id); });
  $('#iChal').addEventListener('click', ev => { const b = ev.target.closest('button'); if (!b) return;
    if (b.id === 'chLeave') { S.chal = null; renderChallenges(); updUI(); }
    else if (b.id === 'chRun') start();
    else if (b.id === 'chAdjust') { const a = $('#iAdjust'); if (a) { a.open = true; a.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } } });
  renderChallenges();
  $('#iDeep').oninput = e => { if (!S.deep) return; deepJump(e.target.value / 1000 * LunaDeep.TOTAL); S.deep.play = false; updUI(); };
  $('#iCent').oninput = e => { if (!S.cent || !S.cent.ready) return; S.deep = null; S.cent.u = e.target.value / 1000; S.cent.play = false; if (S.replay) leaveReplay(); updUI(); };
  $('#iEns').addEventListener('click', ev => { const id = ev.target && ev.target.id; if (id === 'iEnsGo') ensStart(); else if (id === 'iEnsStop') ensFinish(true); else if (id === 'iEnsClear') { S.ensResult = null; updUI(); } });
  $$('#iMode button').forEach(b => b.onclick = () => { S.mode = b.dataset.v; seg('#iMode', S.mode); legend(); S.dirty = true; });
  $('#iCut').onclick = () => { S.cut = !S.cut; $('#iCut').setAttribute('aria-pressed', S.cut); if (S.cut) S.cam.pitch = 1.5; S.dirty = true; };
  $('#iHaze').onclick = () => { S.haze = !S.haze; $('#iHaze').setAttribute('aria-pressed', S.haze); legend(); S.dirty = true; };
  $$('#iSpeed button').forEach(b => b.onclick = () => { S.speed = b.dataset.v === 'fast' ? 'fast' : +b.dataset.v; $$('#iSpeed button').forEach(x => x.setAttribute('aria-pressed', x === b)); updUI(); });
  $('#iSmooth').onclick = () => { if (R && R.fl === false) return; S.smooth = !S.smooth; $('#iSmooth').setAttribute('aria-pressed', S.smooth); legend(); S.dirty = true; };
  $('#iLabels').onclick = () => { S.labels = !S.labels; $('#iLabels').setAttribute('aria-pressed', S.labels); S.dirty = true; };
  $('#iTop').onclick = () => { S.cam.pitch = 1.5; S.cam.yaw = -Math.PI / 2; S.dirty = true; };
  $('#iTime').oninput = e => scrub(+e.target.value / 1000);
  $('#iMi').oninput = e => { S.p.Mi = +e.target.value; S.p.Mt = +(Math.max(0.5, 1.02 - S.p.Mi)).toFixed(2); custom(); };
  $('#iAng').oninput = e => { S.p.angle = +e.target.value; custom(); };
  $('#iV').oninput = e => { S.p.v = +e.target.value; custom(); };
  $$('#iSpin button').forEach(b => b.onclick = () => { S.p.spinH = +b.dataset.v; custom(); });
  $$('#iRes button').forEach(b => b.onclick = () => { S.N = +b.dataset.v; seg('#iRes', S.N); });
  $('#iApply').onclick = () => { $('#iAdjust').open = false; start(); };
  $('#iResetP').onclick = () => choosePreset(S.preset === 'custom' ? 'canonical' : S.preset, false);
  $('#tLog').onclick = () => { T.log = !T.log; $('#tLog').setAttribute('aria-pressed', T.log); drawTime(); };
  evidence();
  seg('#iRes', S.N);
}
function seg(id, v) { $$(id + ' button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v == String(v))); }
function expand(open) { const d = $('#idock'); d.classList.toggle('min', !open); $('#idockToggle').textContent = open ? 'Hide controls' : 'Show controls'; $('#idockToggle').setAttribute('aria-expanded', open); S.dirty = true; if (S.tab === 'time') requestAnimationFrame(drawTime); }
function setTab(t) {
  S.tab = t; $$('#itabs button').forEach(b => b.setAttribute('aria-selected', b.dataset.it === t)); $$('#idock .pane').forEach(p => p.classList.toggle('on', p.id === 'ip-' + t));
  canvas.style.display = t === 'time' ? 'none' : 'block'; c2.style.display = t === 'time' ? 'block' : 'none'; $('#idock').classList.toggle('short', t === 'time');
  $('#ilabels').style.display = t === 'time' ? 'none' : 'block'; $('#ihud').style.display = t === 'time' ? 'none' : '';
  expand(true); if (t === 'time') drawTime(); S.dirty = true;
  try { history.replaceState(null, '', '#origin-' + t) } catch (e) {}
}
function choosePreset(k, run) {
  S.preset = k; S.p = { ...PRESETS[k] }; $$('#iPreset .chip').forEach(b => b.setAttribute('aria-pressed', b.dataset.p === k));
  sliders(); blurb(); if (run) start();
}
function custom() {
  S.preset = 'custom'; $$('#iPreset .chip').forEach(b => b.setAttribute('aria-pressed', 'false')); sliders(); blurb();
}
function sliders() {
  const p = S.p; $('#iMi').value = p.Mi; $('#iAng').value = p.angle; $('#iV').value = p.v; seg('#iSpin', p.spinH);
  $('#iMiV').textContent = `${fmt(p.Mi, 2)} Earth masses (${fmt(p.Mi / 0.107, 1)}× Mars)`;
  $('#iAngV').textContent = p.angle === 0 ? '0° (head-on)' : p.angle < 0 ? `${-p.angle}° against the spin` : `${p.angle}°${p.angle >= 60 ? ' (grazing)' : ''}`;
  const vesc = Math.sqrt(2 * (p.Mt + p.Mi) / (radiusOf(p.Mt) + radiusOf(p.Mi))) * LI.units.V0 / 1000;
  $('#iVV').textContent = `${fmt(p.v, 2)}× escape speed ≈ ${fmt(p.v * vesc, 1)} km/s`;
}
const radCache = new Map();
function radiusOf(M) { const k = M.toFixed(2); if (!radCache.has(k)) radCache.set(k, LI.hydrostatic(M, 0.3).R); return radCache.get(k); }
function blurb() {
  const p = S.p;
  $('#iBlurb').innerHTML = S.preset === 'custom'
    ? `<b>Custom.</b> Proto-Earth ${fmt(p.Mt, 2)} and Theia ${fmt(p.Mi, 2)} Earth masses, ${p.angle}°, ${fmt(p.v, 2)}× escape speed${p.spinH ? `, proto-Earth day ${p.spinH} h` : ''}. Press <em>Run this collision</em>.`
    : `${PRESETS[S.preset].blurb} <span style="color:var(--dim)">(${PRESETS[S.preset].src})</span>`;
}
function legend() {
  const L = {
    look: 'Molten rock glows as the impact heats it, roughly as it would look.',
    origin: '<i style="background:#5c8cd6"></i> proto-Earth mantle <i style="background:#284a8c"></i> core <i style="background:#e8923a"></i> Theia mantle <i style="background:#9a4f1c"></i> core',
    heat: '<span class="legend" style="background:linear-gradient(90deg,#000004,#420a68,#932667,#dd513a,#fca50a,#fcffa4)"></span><div><span>0</span><span>Heating from the impact</span><span>8,000 K+</span></div>',
    fate: '<i style="background:#808fa8"></i> falls back or stays in Earth <i style="background:#f2c24f"></i> orbiting disk <i style="background:#e5544b"></i> escapes <i style="background:#fff"></i> biggest clump'
  }[S.mode];
  const sm = S.smooth ? '<br><span style="color:var(--dim)">Smooth surface rebuilds the outer boundary of the particles and lights it with the Sun. Turn it off to see the particles the simulation actually computes.</span>' : '<br><span style="color:var(--dim)">You are seeing the raw simulation particles, each a blob of matter several hundred km across.</span>';
  const hz = S.mode === 'look' && S.haze ? '<br><span style="color:var(--dim)">Glowing vapour draws the thin spray and disk as a soft glow, coloured by each particle\'s own temperature from the simulation. It\'s a way of drawing the same particles, not extra physics.</span>' : '';
  $('#iLegend').innerHTML = L.replace(/<i style="background:([^"]+)"><\/i>/g, '<i style="display:inline-block;width:9px;height:9px;border-radius:50%;margin:0 3px 0 8px;background:$1"></i>') + sm + hz;
}

/* ---------------- evidence ---------------- */
const EV = [
  ['Isotopic twins', 'Earth and Moon rocks have the same oxygen isotope fingerprint to within a few parts per million. Titanium and iron match too; tungsten differs only slightly. Rocky bodies that formed in different places almost always differ.',
    'This is the sharpest test. In the canonical impact the disk is 70–80% Theia, so the Moon should carry Theia\'s fingerprint, not Earth\'s. Either Theia formed right next to Earth with the same ingredients, or the impact mixed far more thoroughly than the canonical model does.', 'Young et al. 2016; Canup et al. 2023 review'],
  ['Theia was a neighbour', 'A 2025 iron-isotope study reconstructed Theia\'s ingredients from what it left in Earth\'s mantle. They point to the inner Solar System, possibly closer to the Sun than Earth formed.',
    'An Earth-like Theia would soften the isotope problem for every model. But it is a rescue that depends on luck: it says the impactor happened to be built from the same material.', 'Hopp et al. 2025, Science'],
  ['An iron-poor Moon', 'The Moon\'s metal core is only about 1–1.5% of its mass, against roughly 32% for Earth.',
    'Every successful impact model gets this right: Theia\'s core sinks into Earth\'s, and the disk is built from rocky mantle. It\'s the giant-impact idea\'s oldest win. Watch the iron figure in the readout.', 'Canup et al. 2023 review'],
  ['Baked dry', 'Moon rocks are depleted in volatile elements such as potassium and zinc. What potassium remains is enriched in the heavy isotope, the signature of evaporation.',
    'This points to a hot, high-energy origin, more like a synestia than a gentle disk.', 'Wang &amp; Jacobsen 2016, Nature'],
  ['The spin budget', 'The Earth–Moon system\'s angular momentum fixes how fast the young Earth spun: about a 5-hour day once the Moon formed (see Orbit → Drifting).',
    'The canonical impact matches it naturally. Half-Earths and fast-spin models give about twice as much and need a solar resonance (evection) to drain the excess. Whether that resonance works is still argued.', 'Canup 2012; Ćuk &amp; Stewart 2012'],
  ['Theia may still be inside Earth', 'Two continent-sized, dense blobs sit at the base of Earth\'s mantle under Africa and the Pacific. Simulations show buried slabs of Theia\'s mantle, 2–3.5% denser than Earth\'s, could explain them.',
    'Most of Theia never reached orbit. This is the other half of the story, and a possible test.', 'Yuan et al. 2023, Nature'],
  ['The answer depends on the model', 'Runs with a hundred million particles throw Moon-sized clumps straight into orbit in hours. Lower-resolution runs do not. Adding rock strength changes the result again.',
    'The canonical picture comes partly from what older computers could resolve. This page runs about 4,000–16,000 particles, so treat clumps here as hints, not verdicts.', 'Kegerreis et al. 2022; Denton et al. 2026'],
  ['How old?', 'Zircon grains say the Moon\'s crust existed by 4.51 billion years ago. Many rocks cluster at 4.35 billion years.',
    'Either the Moon is young, about 200 million years after the Solar System formed, or tidal heating remelted it at 4.35 and reset those clocks. The 2024 remelting proposal favours an old Moon.', 'Barboni et al. 2017; Nimmo, Kleine &amp; Morbidelli 2024']
];
const SCORE = [
  ['Canonical', '✗', '✓', '✓', '≤100 yr'], ['Half-Earths', '✓', '✓', '✗*', '≤100 yr'], ['Fast spin', '✓', '✓', '✗*', '≤100 yr'],
  ['Synestia', '✓', '✓', '✗*', 'decades'], ['Hit-and-run', '~', '✓', '~', '≤100 yr'], ['Many impacts', '✓', '~', '~', '10s of Myr'], ['Direct capture', '~', '✓', '✓', 'hours']
];
function evidence() {
  $('#evList').innerHTML = `<p class="note" style="margin-top:0">What the rocks say, and which models survive it.</p>` + EV.map(([h, what, so, src]) =>
    `<details><summary>${h}</summary><p class="note">${what}</p><p class="note"><b>So:</b> ${so}</p><p class="note" style="color:var(--dim)">${src}</p></details>`).join('') +
    `<details open><summary>Scorecard</summary><div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:13px"><tr style="color:var(--mute)"><td>Model</td><td>Isotopes</td><td>Iron-poor</td><td>Spin</td><td>Moon takes</td></tr>${SCORE.map(r => `<tr>${r.map((c, i) => `<td style="padding:5px 4px;border-top:1px solid var(--line);${i ? 'text-align:center' : ''}">${c}</td>`).join('')}</tr>`).join('')}</table></div>
    <p class="note">✓ fits, ✗ fails, ~ partly or depends on details. * Starts with too much spin, which a resonance with the Sun (evection) would have to drain later. Direct capture's outer layers are about 60% proto-Earth, so it narrows the isotope gap without closing it. No model scores ✓ on everything without extra assumptions. The Moon's origin is still an open problem.</p></details>`;
}

/* ---------------- GL rendering ---------------- */
const PVS = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
in vec2 corner;
uniform sampler2D uPos, uVel, uAttr, uFate; uniform ivec2 uSize; uniform mat4 uView, uProj;
uniform float uS0, uSlab, uEU, uRadK, uRadMin, uRadMax, uRadCut; uniform int uCut, uMode, uHide; uniform vec2 uU0, uCv; uniform vec3 uOffT, uOffI;
out vec2 vC; out vec3 vCol; out vec3 vEm; out vec3 vCen; out float vRad; flat out float vVar;
vec3 bb(float T){ float t = clamp(log(max(T, 800.) / 800.) / 3.44, 0., 1.); return mix(mix(vec3(1., .16, .02), vec3(1., .55, .14), smoothstep(0., .38, t)), vec3(1., .93, .78), smoothstep(.38, 1., t)); } // log scale: 800 K red, ~3,500 K orange, ~9,000 K yellow, 25,000 K white
vec3 inferno(float t){ t = clamp(t, 0., 1.);
  vec3 c0 = vec3(.0002189, .0016510, -.0194809), c1 = vec3(.1065134, .5639564, 3.9327123), c2 = vec3(11.6024930, -3.9728531, -15.9423941),
       c3 = vec3(-41.7039961, 17.4363988, 44.3541452), c4 = vec3(77.1629356, -33.4023589, -81.8073092), c5 = vec3(-71.3194282, 32.6260677, 73.2095198), c6 = vec3(25.1311262, -12.2426645, -23.0703250);
  return c0 + t * (c1 + t * (c2 + t * (c3 + t * (c4 + t * (c5 + t * c6))))); }
void main(){
  int id = gl_InstanceID; ivec2 ij = ivec2(id % uSize.x, id / uSize.x);
  vec4 p = texelFetch(uPos, ij, 0); float u = texelFetch(uVel, ij, 0).w; vec4 at = texelFetch(uAttr, ij, 0); float fate = texelFetch(uFate, ij, 0).x * 255.;
  int mat = int(at.x + .5); bool imp = at.y > .5;
  if (uHide == 1 && fate > .5) { gl_Position = vec4(2., 2., 2., 1.); return; }
  p.xyz += imp ? uOffI : uOffT;
  if (uCut == 1 && abs(p.z) > uSlab) { gl_Position = vec4(2., 2., 2., 1.); return; }
  float rad = uCut == 1 ? uRadCut * uS0 : clamp(uRadK * p.w, uRadMin * uS0, uRadMax * uS0);
  vec4 cv = uView * vec4(p.xyz, 1.);
  gl_Position = uProj * vec4(cv.xyz + vec3(corner * rad, 0.), 1.);
  vC = corner; vCen = cv.xyz; vRad = rad; vVar = fract(sin(float(id) * 12.9898 + at.z * .37) * 43758.5453);
  float dT = max(u - (mat == 1 ? uU0.y : uU0.x), 0.) * uEU / (mat == 1 ? uCv.y : uCv.x);
  vEm = vec3(0.);
  if (uMode == 0) { vCol = mat == 1 ? vec3(.46, .46, .50) : imp ? vec3(.43, .36, .30) : vec3(.36, .35, .37); float g = smoothstep(600., 3500., dT); vEm = bb(dT) * g * (.42 + .5 * smoothstep(4000., 16000., dT)); vCol *= 1. - .75 * g; }
  else if (uMode == 1) { vCol = imp ? (mat == 1 ? vec3(.60, .31, .11) : vec3(.91, .57, .23)) : (mat == 1 ? vec3(.16, .29, .55) : vec3(.36, .55, .84)); }
  else if (uMode == 2) { vCol = vec3(.05); vEm = inferno(dT / 8000.) * .95; }
  else { vCol = fate < .5 ? vec3(.50, .56, .66) : fate < 1.5 ? vec3(.95, .76, .31) : fate < 2.5 ? vec3(.90, .33, .29) : vec3(1.); }
}`;
const PFS = `#version 300 es
precision highp float;
in vec2 vC; in vec3 vCol; in vec3 vEm; in vec3 vCen; in float vRad; flat in float vVar;
uniform mat4 uProj; uniform vec3 uLight; out vec4 o;
vec3 tonemap(vec3 c){ float L = dot(c, vec3(.2126, .7152, .0722)); if (L <= 1e-5) return c;
  float Lt = L * (1. + L / 9.) / (1. + L); vec3 o = c * (Lt / L);           // Reinhard on luminance: bright stays orange, not white
  float m = max(o.r, max(o.g, o.b)); if (m > 1.) o = mix(o / m, vec3(1.), clamp((m - 1.) * .35, 0., 1.)); // only truly white-hot goes white
  return o; }
void main(){ float r2 = dot(vC, vC); if (r2 > 1.) discard;
  vec3 n = vec3(vC, sqrt(1. - r2)); float d = max(dot(n, uLight), 0.);
  vec3 col = vCol * (.2 + .8 * d) + vEm * (.75 + .25 * n.z);
  vec4 cl = uProj * vec4(vCen + n * vRad, 1.); gl_FragDepth = clamp(cl.z / cl.w * .5 + .5, 0., 1.);
  o = vec4(tonemap(col), 1.); }`;
// Smooth-surface rendering (screen-space surface reconstruction, as used for SPH fluids):
// 1) particles -> view depth, albedo, glow  2) depth-aware blur that also rounds the outline  3) normals from depth, sunlight, glow + bloom
const FFS = `#version 300 es
precision highp float;
in vec2 vC; in vec3 vCol; in vec3 vEm; in vec3 vCen; in float vRad; flat in float vVar;
uniform mat4 uProj;
layout(location=0) out vec4 oD; layout(location=1) out vec4 oA; layout(location=2) out vec4 oE;
void main(){ float r2 = dot(vC, vC); if (r2 > 1.) discard;
  vec3 pv = vCen + vec3(vC * vRad, sqrt(1. - r2) * vRad);
  vec4 cl = uProj * vec4(pv, 1.); gl_FragDepth = clamp(cl.z / cl.w * .5 + .5, 0., 1.);
  oD = vec4(-pv.z, 0., 0., 1.); oA = vec4(vCol * (.88 + .24 * vVar), 1.); oE = vec4(vEm, 1.); }`;
const QVS = `#version 300 es
in vec2 p; void main(){ gl_Position = vec4(p, 0., 1.); }`;
const BLUR = `#version 300 es
precision highp float; precision highp sampler2D;
uniform sampler2D uD, uA, uE; uniform ivec2 uDir; uniform float uPS, uWR, uSZ, uDcam;
layout(location=0) out vec4 oD; layout(location=1) out vec4 oA; layout(location=2) out vec4 oE;
void main(){ ivec2 p = ivec2(gl_FragCoord.xy), sz = textureSize(uD, 0);
  float d0 = texelFetch(uD, p, 0).x; bool c0 = d0 < 1e3;
  float R = clamp(uWR * uPS / (c0 ? d0 : uDcam), 1., 24.); int n = int(min(ceil(R * .8), 14.)); float stp = R / float(n);
  float sw = 0., cov = 0., wsum = 0., dacc = 0.; vec3 aacc = vec3(0.), eacc = vec3(0.);
  for (int i = -14; i <= 14; i++) { if (i < -n || i > n) continue;
    ivec2 q = clamp(p + uDir * int(floor(float(i) * stp + .5)), ivec2(0), sz - 1);
    float x = float(i) / float(n), ws = exp(-2.5 * x * x);
    vec4 aq = texelFetch(uA, q, 0); float dq = texelFetch(uD, q, 0).x;
    cov += ws * aq.a; sw += ws;
    if (dq < 1e3) { float dz = (dq - d0) / uSZ, w = ws * (c0 ? exp(-dz * dz) : 1.);
      dacc += w * dq; aacc += w * aq.rgb; eacc += w * texelFetch(uE, q, 0).rgb; wsum += w; } }
  float c = cov / sw;
  if (wsum > 0.) { oD = vec4(dacc / wsum, 0., 0., 1.); oA = vec4(aacc / wsum, c); oE = vec4(eacc / wsum, 1.); }
  else { oD = vec4(1e4, 0., 0., 1.); oA = vec4(0., 0., 0., c); oE = vec4(0.); } }`;
const BDOWN = `#version 300 es
precision highp float; uniform sampler2D uE; out vec4 o;
void main(){ ivec2 b = ivec2(gl_FragCoord.xy) * 3, sz = textureSize(uE, 0); vec3 s = vec3(0.);
  for (int y = 0; y < 3; y++) for (int x = 0; x < 3; x++) s += texelFetch(uE, min(b + ivec2(x, y), sz - 1), 0).rgb;
  o = vec4(s / 9., 1.); }`;
const BBLUR = `#version 300 es
precision highp float; uniform sampler2D uS; uniform ivec2 uDir; out vec4 o;
void main(){ ivec2 p = ivec2(gl_FragCoord.xy), sz = textureSize(uS, 0); vec3 s = vec3(0.); float w = 0.;
  for (int i = -8; i <= 8; i++) { float k = exp(-float(i * i) / 18.); s += k * texelFetch(uS, clamp(p + uDir * i, ivec2(0), sz - 1), 0).rgb; w += k; }
  o = vec4(s / w, 1.); }`;
const COMP = `#version 300 es
precision highp float; precision highp sampler2D;
uniform sampler2D uD, uA, uE, uB; uniform vec4 uP; uniform float uP14, uAmb, uSun, uBK; uniform vec3 uL; uniform vec2 uRes; out vec4 o;
vec2 fres;
vec3 tonemap(vec3 c){ float L = dot(c, vec3(.2126, .7152, .0722)); if (L <= 1e-5) return c;
  float Lt = L * (1. + L / 9.) / (1. + L); vec3 o = c * (Lt / L);           // Reinhard on luminance: bright stays orange, not white
  float m = max(o.r, max(o.g, o.b)); if (m > 1.) o = mix(o / m, vec3(1.), clamp((m - 1.) * .35, 0., 1.)); // only truly white-hot goes white
  return o; }
// bilinear depth from the half-resolution buffer, ignoring empty texels
float depthAt(vec2 frag){ vec2 t = frag / uRes * fres - .5; ivec2 i = ivec2(floor(t)); vec2 f = t - vec2(i); ivec2 m = ivec2(fres) - 1;
  float d00 = texelFetch(uD, clamp(i, ivec2(0), m), 0).x, d10 = texelFetch(uD, clamp(i + ivec2(1, 0), ivec2(0), m), 0).x,
        d01 = texelFetch(uD, clamp(i + ivec2(0, 1), ivec2(0), m), 0).x, d11 = texelFetch(uD, clamp(i + ivec2(1, 1), ivec2(0), m), 0).x;
  vec4 w = vec4((1. - f.x) * (1. - f.y), f.x * (1. - f.y), (1. - f.x) * f.y, f.x * f.y);
  vec4 v = vec4(d00 < 1e3, d10 < 1e3, d01 < 1e3, d11 < 1e3); w *= v; float ws = dot(w, vec4(1.));
  return ws > 1e-4 ? dot(w, vec4(d00, d10, d01, d11)) / ws : 1e4; }
vec3 at(vec2 frag, float d){ vec2 ndc = frag / uRes * 2. - 1.; return vec3(ndc.x * d / uP.x, (ndc.y + uP.z) * d / uP.y, -d); }
void main(){ vec2 fc = gl_FragCoord.xy; fres = vec2(textureSize(uD, 0)); vec2 uv = fc / uRes;
  vec3 bloom = texture(uB, uv).rgb * uBK;
  vec4 A = texture(uA, uv); float d = depthAt(fc);
  float a = smoothstep(.38, .62, A.a);
  if (a <= 0. || d > 1e3) { gl_FragDepth = 1.; o = vec4(tonemap(bloom), 0.); return; }
  vec3 P = at(fc, d); float k = 1.5;
  float dl = depthAt(fc - vec2(k, 0.)), dr = depthAt(fc + vec2(k, 0.)), db = depthAt(fc - vec2(0., k)), dt = depthAt(fc + vec2(0., k));
  vec3 ex = (dr < 1e3 && (abs(dr - d) < abs(d - dl) || dl > 1e3)) ? at(fc + vec2(k, 0.), dr) - P : (dl < 1e3 ? P - at(fc - vec2(k, 0.), dl) : vec3(1., 0., 0.));
  vec3 ey = (dt < 1e3 && (abs(dt - d) < abs(d - db) || db > 1e3)) ? at(fc + vec2(0., k), dt) - P : (db < 1e3 ? P - at(fc - vec2(0., k), db) : vec3(0., 1., 0.));
  vec3 n = normalize(cross(ex, ey)); if (n.z < 0.) n = -n;
  vec3 V = normalize(-P), H = normalize(uL + V);
  float dif = max(dot(n, uL), 0.), wrap = max(dot(n, uL) * .5 + .5, 0.);
  vec3 E = texture(uE, uv).rgb;
  float rim = pow(1. - max(dot(n, V), 0.), 3.) * smoothstep(-.1, .4, dot(n, uL));
  vec3 col = A.rgb * (uAmb + uSun * mix(dif, wrap * wrap, .15)) + E + rim * .16 * vec3(.7, .8, 1.) * uSun
           + pow(max(dot(n, H), 0.), 60.) * .12 * uSun * (.3 + length(E)) + bloom;
  col = tonemap(col);
  float zc = -d; gl_FragDepth = clamp((uP.w * zc + uP14) / (-zc) * .5 + .5, 0., 1.);
  o = vec4(col * a + tonemap(bloom) * (1. - a), a); }`;   // the edge keeps the bloom behind it, so no dark rim
// Hot vapour and debris haze: every particle also drawn as a large, faint, soft splat, added up like an optically
// thin glowing cloud. Weighted toward low-density material (large smoothing length), so the planets stay solid and the
// spray, plume and disk read as glowing gas and dust; colour is the same blackbody emission as the particles, plus a
// little sunlit dust. uFade > 0 draws all particles as haze (the debris cloud dissolving as the moonlets form).
const HVS = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
in vec2 corner;
uniform sampler2D uPos, uVel, uAttr; uniform ivec2 uSize; uniform mat4 uView, uProj;
uniform float uS0, uEU, uHK, uFade, uHmax, uPR; uniform vec2 uU0, uCv; uniform vec3 uOffT, uOffI, uPC;
out vec2 vC; out vec3 vCol;
vec3 bb(float T){ float t = clamp(log(max(T, 800.) / 800.) / 3.44, 0., 1.); return mix(mix(vec3(1., .16, .02), vec3(1., .55, .14), smoothstep(0., .38, t)), vec3(1., .93, .78), smoothstep(.38, 1., t)); } // log scale: 800 K red, ~3,500 K orange, ~9,000 K yellow, 25,000 K white
void main(){
  int id = gl_InstanceID; ivec2 ij = ivec2(id % uSize.x, id / uSize.x);
  vec4 p = texelFetch(uPos, ij, 0); float u = texelFetch(uVel, ij, 0).w; vec4 at = texelFetch(uAttr, ij, 0);
  int mat = int(at.x + .5); bool imp = at.y > .5; p.xyz += imp ? uOffI : uOffT;
  float dT = max(u - (mat == 1 ? uU0.y : uU0.x), 0.) * uEU / (mat == 1 ? uCv.y : uCv.x);
  float w = max(smoothstep(1.3 * uS0, min(1.9 * uS0, .95 * uHmax), p.w), uFade);   // low density (spray, disk) -> haze; the planets stay solid
  if (uPR > 0.) w *= smoothstep(1.1 * uPR, 1.7 * uPR, length(p.xyz - uPC));         // not over the new Earth itself, where it would wash it out
  float g = smoothstep(500., 3000., dT);
  vCol = (bb(dT) * g * 1.25 + vec3(.55, .53, .5) * .12 * (1. - g)) * w * uHK;
  if (w < .02) { gl_Position = vec4(2., 2., 2., 1.); return; }
  float rad = 3.2 * max(p.w, uS0);
  vec4 cv = uView * vec4(p.xyz, 1.);
  gl_Position = uProj * vec4(cv.xyz + vec3(corner * rad, 0.), 1.); vC = corner; }`;
const HFS = `#version 300 es
precision highp float; in vec2 vC; in vec3 vCol; out vec4 o;
void main(){ float r2 = dot(vC, vC); if (r2 > 1.) discard; float k = exp(-4.5 * r2) - .011; o = vec4(vCol * max(k, 0.), 0.); }`;
// a soft limb glow around the young Earth: the hot rock-vapour atmosphere over its magma ocean
const GVS = `#version 300 es
in vec2 corner; uniform mat4 uView, uProj; uniform vec3 uCen; uniform float uR; out vec2 vC;
void main(){ vec4 cv = uView * vec4(uCen, 1.); gl_Position = uProj * vec4(cv.xyz + vec3(corner * uR * 1.6, 0.), 1.); vC = corner * 1.6; }`;
const GFS = `#version 300 es
precision highp float; in vec2 vC; uniform vec3 uCol; uniform float uK; out vec4 o;
void main(){ float r = length(vC); if (r > 1.6) discard;
  float halo = r < 1. ? .35 * pow(r, 6.) : exp(-pow((r - 1.) / .17, 2.)) + .25 * exp(-(r - 1.) / .3) * (1. - (r - 1.) / .6);
  o = vec4(uCol * max(halo, 0.) * uK, 0.); }`;
// stage 2 moonlets: instanced spheres from a small dynamic buffer (x, y, z, radius | Theia fraction, flag)
const MVS = `#version 300 es
precision highp float; precision highp int;
in vec2 corner; in vec4 aB; in vec2 aC;
uniform mat4 uView, uProj; uniform vec3 uOff; uniform float uPS, uGrow, uCool; uniform int uMode;
out vec2 vC; out vec3 vCol; out vec3 vEm; out vec3 vCen; out float vRad; flat out float vFlag;
void main(){ vec4 cv = uView * vec4(aB.xyz + uOff, 1.); float rad = max(aB.w, 1.6 * -cv.z / uPS) * (aC.y > 2.5 ? 1. : uGrow); vFlag = aC.y;
  gl_Position = uProj * vec4(cv.xyz + vec3(corner * rad, 0.), 1.); vC = corner; vCen = cv.xyz; vRad = rad;
  vEm = vec3(0.);
  if (uMode == 1) vCol = mix(vec3(.36, .55, .84), vec3(.91, .57, .23), aC.x);
  else if (uMode == 3) vCol = aC.y > 1.5 ? vec3(1.) : aC.y > .5 ? vec3(.95, .76, .31) : vec3(.95, .6, .3);
  else { vCol = vec3(.52, .5, .47); vEm = vec3(1., .42, .12) * (aC.y > 1.5 ? .10 : .22) * uCool; }
  if (aC.y > 2.5) { vCol = uMode == 1 ? vec3(.36, .55, .84) : uMode == 3 ? vec3(.5, .56, .66) : vec3(.2, .15, .13); vEm = vec3(0.); } }`;
const MFS = `#version 300 es
precision highp float; precision highp int;
in vec2 vC; in vec3 vCol; in vec3 vEm; in vec3 vCen; in float vRad; flat in float vFlag;
uniform mat4 uProj, uView; uniform vec3 uL; uniform float uAmb, uSun, uHot, uT; uniform int uMode; out vec4 o;
float hsh(vec3 p){ p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float vn(vec3 x){ vec3 i = floor(x), f = fract(x); f = f * f * (3. - 2. * f);
  return mix(mix(mix(hsh(i), hsh(i + vec3(1, 0, 0)), f.x), mix(hsh(i + vec3(0, 1, 0)), hsh(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(hsh(i + vec3(0, 0, 1)), hsh(i + vec3(1, 0, 1)), f.x), mix(hsh(i + vec3(0, 1, 1)), hsh(i + vec3(1, 1, 1)), f.x), f.y), f.z); }
float fbm(vec3 p){ float a = .5, s = 0.; for (int i = 0; i < 5; i++) { s += a * vn(p); p = p * 2.03 + vec3(1.7, 9.2, 3.1); a *= .5; } return s; }
void main(){ float r2 = dot(vC, vC); if (r2 > 1.) discard; vec3 n = vec3(vC, sqrt(1. - r2));
  vec4 cl = uProj * vec4(vCen + n * vRad, 1.); gl_FragDepth = clamp(cl.z / cl.w * .5 + .5, 0., 1.);
  vec3 em = vEm;
  if (vFlag > 2.5 && uMode != 1 && uMode != 3) { // young Earth after the impact: a magma ocean under a thin, cracking crust
    vec3 w = transpose(mat3(uView)) * n, q = w * 3.2 + vec3(0., uT * .015, 0.);
    float plates = fbm(q), ridge = 1. - abs(2. * vn(q * 2.6 + 4.) - 1.), ridge2 = 1. - abs(2. * vn(q * 6.1 - 2.) - 1.);
    float cracks = pow(ridge, 10.) + .55 * pow(ridge2, 14.);           // glowing seams between crust plates
    float pools = smoothstep(.58, .72, plates);                          // open patches of magma
    float melt = clamp(cracks * 1.25 + pools * .9 + .12, 0., 1.6) * uHot;
    vec3 hot = mix(vec3(1., .22, .04), vec3(1., .62, .2), clamp(pools + cracks * .5, 0., 1.));
    em = hot * melt * (.6 + .4 * n.z);
    o = vec4(vec3(.16, .13, .12) * (1. - .5 * pools) * (uAmb + uSun * max(dot(n, uL), 0.)) + em, 1.); return; }
  o = vec4(vCol * (uAmb + uSun * max(dot(n, uL), 0.)) + em, 1.); }`;
// inner fluid disk: a flat glowing annulus in the orbital plane
const DVS = `#version 300 es
in vec3 p; uniform mat4 uView, uProj; uniform vec3 uOff; uniform float uR0, uR1; out float vR; out vec2 vP;
void main(){ float r = mix(uR0, uR1, p.z); vR = p.z; vP = p.xy; gl_Position = uProj * uView * vec4(vec3(p.xy * r, 0.) + uOff, 1.); }`;
const DFS = `#version 300 es
precision highp float; precision highp int; in float vR; in vec2 vP; uniform float uB, uT, uTh, uR0, uR1; uniform int uMode; out vec4 o;
float hsh(vec3 p){ p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float vn(vec3 x){ vec3 i = floor(x), f = fract(x); f = f * f * (3. - 2. * f);
  return mix(mix(mix(hsh(i), hsh(i + vec3(1, 0, 0)), f.x), mix(hsh(i + vec3(0, 1, 0)), hsh(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(hsh(i + vec3(0, 0, 1)), hsh(i + vec3(1, 0, 1)), f.x), mix(hsh(i + vec3(0, 1, 1)), hsh(i + vec3(1, 1, 1)), f.x), f.y), f.z); }
float fbm(vec3 p){ float a = .5, s = 0.; for (int i = 0; i < 5; i++) { s += a * vn(p); p = p * 2.03 + vec3(1.7, 9.2, 3.1); a *= .5; } return s; }
void main(){ float edge = smoothstep(0., .07, vR) * smoothstep(1., .72, vR), vA = atan(vP.y, vP.x), r = mix(uR0, uR1, vR);
  // material orbits faster inside, so the pattern winds into trailing spirals; clumps from noise in the disk plane
  vec2 q = vP * r; float spin = uT * .25 / pow(r, 1.5);
  float arms = .5 + .5 * sin(2. * vA - 9. * log(r) + spin * 3.);
  float clump = fbm(vec3(cos(vA + spin) * r * 2.2, sin(vA + spin) * r * 2.2, vR * 3.));
  float dens = edge * (.35 + .3 * arms + .55 * smoothstep(.35, .8, clump)) * (1.15 - .55 * vR);
  vec3 c = uMode == 1 ? mix(vec3(.36, .55, .84), vec3(.91, .57, .23), uTh) * .8 : mix(vec3(1., .78, .42), vec3(.8, .22, .06), smoothstep(0., 1., vR));
  o = vec4(c * uB * dens, 0.); }`;
const LVS = `#version 300 es
in vec3 p; uniform mat4 uView, uProj; uniform vec3 uOff; uniform float uScale;
void main(){ gl_Position = uProj * uView * vec4(p * uScale + uOff, 1.); gl_PointSize = 1.6; }`;
const LFS = `#version 300 es
precision highp float; uniform vec4 uColor; out vec4 o; void main(){ o = uColor; }`;
const SVS = `#version 300 es
in vec4 p; uniform mat4 uRot, uProj; out float vB;
void main(){ vec4 c = uProj * vec4(mat3(uRot) * p.xyz, 1.); gl_Position = c.xyww; gl_PointSize = p.w > .97 ? 2. : 1.3; vB = p.w; }`;
const SFS = `#version 300 es
precision highp float; in float vB; out vec4 o; void main(){ o = vec4(vec3(.25 + .55 * vB), 1.); }`;

function prog(vs, fs) {
  const mk = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); return o; };
  const p = gl.createProgram(); gl.attachShader(p, mk(gl.VERTEX_SHADER, vs)); gl.attachShader(p, mk(gl.FRAGMENT_SHADER, fs)); gl.bindAttribLocation(p, 0, 'corner'); gl.bindAttribLocation(p, 0, 'p'); gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const u = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(p, i); u[a.name] = gl.getUniformLocation(p, a.name); }
  return { p, u };
}
function initGL() {
  gl = canvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance' });
  if (!gl) throw new Error('WebGL 2 is not available in this browser.');
  sim = new LI.ImpactSim(gl);
  R = null;
  R = { pts: prog(PVS, PFS), line: prog(LVS, LFS), star: prog(SVS, SFS), fp: prog(PVS, FFS), blur: prog(QVS, BLUR), bdown: prog(QVS, BDOWN), bblur: prog(QVS, BBLUR), comp: prog(QVS, COMP), moon: prog(MVS, MFS), dk: prog(DVS, DFS), haze: prog(HVS, HFS), glow: prog(GVS, GFS) };
  R.tri = gl.createVertexArray(); gl.bindVertexArray(R.tri);
  const tb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, tb); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  R.fl = null;
  R.quad = gl.createVertexArray(); gl.bindVertexArray(R.quad);
  const qb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, qb); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  R.mvao = gl.createVertexArray(); gl.bindVertexArray(R.mvao);
  gl.bindBuffer(gl.ARRAY_BUFFER, qb); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  R.mbuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, R.mbuf); gl.bufferData(gl.ARRAY_BUFFER, 4096 * 24, gl.DYNAMIC_DRAW);
  const lB = gl.getAttribLocation(R.moon.p, 'aB'), lC = gl.getAttribLocation(R.moon.p, 'aC');
  gl.enableVertexAttribArray(lB); gl.vertexAttribPointer(lB, 4, gl.FLOAT, false, 24, 0); gl.vertexAttribDivisor(lB, 1);
  gl.enableVertexAttribArray(lC); gl.vertexAttribPointer(lC, 2, gl.FLOAT, false, 24, 16); gl.vertexAttribDivisor(lC, 1);
  gl.bindVertexArray(null);
  // annulus for the inner disk (inner and outer vertex per angle)
  R.disk = gl.createVertexArray(); gl.bindVertexArray(R.disk);
  const an = []; for (let i = 0; i <= 128; i++) { const a = i / 128 * 2 * Math.PI; an.push(Math.cos(a), Math.sin(a), 0, Math.cos(a), Math.sin(a), 1); }
  const ab = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, ab); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(an), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
  // unit circle for rings
  R.ring = gl.createVertexArray(); gl.bindVertexArray(R.ring);
  const ring = []; for (let i = 0; i < 128; i++) { const a = i / 128 * 2 * Math.PI; ring.push(Math.cos(a), Math.sin(a), 0); }
  const rb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, rb); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(ring), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
  // stars
  R.stars = gl.createVertexArray(); gl.bindVertexArray(R.stars);
  let s = 12345; const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296), st = [];
  for (let i = 0; i < 1400; i++) { const z = rnd() * 2 - 1, a = rnd() * 2 * Math.PI, r = Math.sqrt(1 - z * z); st.push(r * Math.cos(a), r * Math.sin(a), z, Math.pow(rnd(), 6)); }
  const sb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, sb); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(st), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null);
  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); S.run = 'lost'; S.err = 'The graphics processor was reset (this can happen if the phone runs short of memory). Press Run again to restart.'; updUI(); });
  canvas.addEventListener('webglcontextrestored', () => { try { initGL(); S.err = null; updUI(); } catch (e) { S.err = e.message; updUI(); } });
}
function makeAux() {
  const W = sim.W, H = sim.H;
  const mk = (fmt, ifmt, type) => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, ifmt, W, H, 0, fmt, type, null); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST); return t; };
  if (R.aux) { gl.deleteTexture(R.aux.fate); gl.deleteTexture(R.aux.rpos); gl.deleteTexture(R.aux.rvel); }
  R.aux = { fate: mk(gl.RED, gl.R8, gl.UNSIGNED_BYTE), rpos: mk(gl.RGBA, gl.RGBA32F, gl.FLOAT), rvel: mk(gl.RGBA, gl.RGBA32F, gl.FLOAT), W, H };
  setFate(new Uint8Array(W * H));
}
function makeFluid(w, h) {
  if (R.fl && R.fl.w === w && R.fl.h === h) return R.fl;
  if (R.fl) { R.fl.tex.forEach(t => gl.deleteTexture(t)); R.fl.fbo.forEach(f => gl.deleteFramebuffer(f)); gl.deleteRenderbuffer(R.fl.rb); }
  const T = (ww, hh, ifmt, fmt, type, lin) => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, ifmt, ww, hh, 0, fmt, type, null);
    const f = lin ? gl.LINEAR : gl.NEAREST; gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, f); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); return t; };
  const set = () => [T(w, h, gl.R32F, gl.RED, gl.FLOAT), T(w, h, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, true), T(w, h, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, true)];
  const A = set(), B = set(), qw = Math.ceil(w / 3), qh = Math.ceil(h / 3);
  const Q = [T(qw, qh, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, true), T(qw, qh, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, true)];
  const rb = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, rb); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
  const F = (texs, depth) => { const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); texs.forEach((t, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0));
    if (depth) gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rb);
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE; gl.bindFramebuffer(gl.FRAMEBUFFER, null); if (!ok) throw new Error('smooth-surface buffers unsupported'); return f; };
  R.fl = { w, h, qw, qh, A, B, Q, rb, fA: F(A, true), fB: F(B, false), fQ0: F([Q[0]]), fQ1: F([Q[1]]), tex: [...A, ...B, ...Q] };
  R.fl.fbo = [R.fl.fA, R.fl.fB, R.fl.fQ0, R.fl.fQ1];
  return R.fl;
}
function fsPass(prog, fbo, w, h, texs, setU, nOut) {
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.viewport(0, 0, w, h);
  if (fbo) gl.drawBuffers(Array.from({ length: nOut || 1 }, (_, i) => gl.COLOR_ATTACHMENT0 + i));
  gl.useProgram(prog.p);
  texs.forEach(([n, t], i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(prog.u[n], i); });
  if (setU) setU(prog.u);
  gl.bindVertexArray(R.tri); gl.drawArrays(gl.TRIANGLES, 0, 3);
  for (let i = 0; i < texs.length; i++) { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, null); }
}
function setFate(arr) { gl.bindTexture(gl.TEXTURE_2D, R.aux.fate); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, R.aux.W, R.aux.H, gl.RED, gl.UNSIGNED_BYTE, arr); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4); }

/* camera maths (column-major) */
function persp(fov, asp, n, f, shift) { const t = 1 / Math.tan(fov / 2); return new Float32Array([t / asp, 0, 0, 0, 0, t, 0, 0, 0, -shift, (f + n) / (n - f), -1, 0, 0, 2 * f * n / (n - f), 0]); }
function lookAt(e, c, up) {
  let z = [e[0] - c[0], e[1] - c[1], e[2] - c[2]]; const zl = Math.hypot(...z); z = z.map(v => v / zl);
  let x = [up[1] * z[2] - up[2] * z[1], up[2] * z[0] - up[0] * z[2], up[0] * z[1] - up[1] * z[0]]; const xl = Math.hypot(...x); x = x.map(v => v / xl);
  const y = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]];
  return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -(x[0] * e[0] + x[1] * e[1] + x[2] * e[2]), -(y[0] * e[0] + y[1] * e[1] + y[2] * e[2]), -(z[0] * e[0] + z[1] * e[1] + z[2] * e[2]), 1]);
}
function mul(a, b) { const o = new Float32Array(16); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + j] * b[i * 4 + k]; o[i * 4 + j] = s; } return o; }
let VIEW = null, PROJ = null, VP = null, CSS = { w: 1, h: 1 };
function camera() {
  const c = S.cam, cp = Math.cos(c.pitch), e = [c.dist * cp * Math.cos(c.yaw), c.dist * cp * Math.sin(c.yaw), c.dist * Math.sin(c.pitch)];
  const up = [-Math.sin(c.pitch) * Math.cos(c.yaw), -Math.sin(c.pitch) * Math.sin(c.yaw), Math.cos(c.pitch)]; // d(eye)/d(pitch): smooth over the poles
  VIEW = lookAt(e, [0, 0, 0], up);
  const W = CSS.w, H = CSS.h, top = 64, dockH = dockOverlap();
  const shift = 2 * ((top - dockH) / 2) / H * -1;
  PROJ = persp(40 * Math.PI / 180, W / H, 0.05, 4000, shift);
  VP = mul(PROJ, VIEW);
}
function startExtent() { const g = sim.geom, mu = sim.Mt + sim.Mi; return Math.hypot(g.s[0], g.s[1], g.s[2]) * sim.Mt / mu + sim.Ri + 0.7; }
function fitDist(E) { const hv = Math.max(200, innerHeight - 64 - dockOverlap()), asp = innerWidth / hv; return clamp(E / (Math.tan(20 * Math.PI / 180) * Math.min(1, asp)), 4, 80); }
// distance that fits extent E into the part of the screen the dock leaves visible (used for the moon stages)
function fitVis(E) { const H = innerHeight, hv = Math.max(200, H - 64 - dockOverlap()); return clamp(E / (Math.tan(20 * Math.PI / 180) * Math.min(hv, innerWidth) / H), 4, 80); }
function dockOverlap() { const d = $('#idock'); if (!d || d.style.display === 'none') return 0; const r = d.getBoundingClientRect(); return innerWidth < 760 ? innerHeight - r.top : 0; }
function project(x, y, z) { const m = VP, cx = m[0] * x + m[4] * y + m[8] * z + m[12], cy = m[1] * x + m[5] * y + m[9] * z + m[13], cw = m[3] * x + m[7] * y + m[11] * z + m[15]; if (cw <= 0) return null; return [(cx / cw * 0.5 + 0.5) * CSS.w, (0.5 - cy / cw * 0.5) * CSS.h]; }

function render() {
  if (!gl || !R || !sim || !sim.ready || S.tab === 'time') { const di = $('#ideepInset'); if (di) di.style.display = 'none'; return; }
  const deep = deepOn() && LunaDeep.isReady();
  if (deep) deepCamera(); else { camera(); const di = $('#ideepInset'); if (di) di.style.display = 'none'; }
  gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, canvas.width, canvas.height);
  gl.clearColor(0.004, 0.005, 0.01, 1); gl.clearDepth(1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  // stars
  gl.disable(gl.DEPTH_TEST); gl.useProgram(R.star.p);
  const rot = VIEW.slice(); rot[12] = rot[13] = rot[14] = 0;
  gl.uniformMatrix4fv(R.star.u.uRot, false, rot); gl.uniformMatrix4fv(R.star.u.uProj, false, PROJ);
  gl.bindVertexArray(R.stars); gl.drawArrays(gl.POINTS, 0, 1400);
  if (deep) { ['iEarth', 'iTheia', 'iRoche', 'iClump'].forEach(id => placeLabel(id, null)); renderDeep(); return; }
  const smooth = S.smooth && R.fl !== false && !moonOn();
  if (moonOn()) { gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); }
  else if (smooth) { try { renderSmooth(); } catch (e) { console.error(e); R.fl = false; S.smooth = false; const c = $('#iSmooth'); if (c) c.setAttribute('aria-pressed', 'false'); } }
  if (!smooth && !moonOn()) {
  // raw particles
  gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL);
  const P = R.pts, u = P.u; gl.useProgram(P.p);
  particleUniforms(P, 0.62, 0.3, 0.62, 0.62);
  const L = [0.45, 0.55, 0.7], ll = Math.hypot(...L); gl.uniform3f(u.uLight, L[0] / ll, L[1] / ll, L[2] / ll);
  gl.bindVertexArray(R.quad); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, sim.N);
  for (let i = 0; i < 4; i++) { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, null); }
  }
  if (!moonOn()) drawHaze(0);
  else { const f = 1 - (performance.now() - (S.accT0 || 0)) / 2600; if (f > 0) drawHaze(f); }
  rings();
  drawMoonlets();
}
function moonOn() { return !!S.acc && !S.replay; }
function bodyOffsets(u) {
  if (sim.relax && !S.replay) { const g = sim.geom, mu = sim.Mt + sim.Mi; gl.uniform3f(u.uOffT, -sim.Mi / mu * g.s[0], -sim.Mi / mu * g.s[1], -sim.Mi / mu * g.s[2]); gl.uniform3f(u.uOffI, sim.Mt / mu * g.s[0] - 100, sim.Mt / mu * g.s[1], sim.Mt / mu * g.s[2]); }
  else { gl.uniform3f(u.uOffT, 0, 0, 0); gl.uniform3f(u.uOffI, 0, 0, 0); } }
// glowing vapour and dust (see HVS); fade > 0 dissolves the whole debris cloud as the moonlets condense
function drawHaze(fade) {
  if (S.mode !== 'look' || S.cut || !S.haze || (sim.relax && !S.replay)) return;
  const P = R.haze, u = P.u; gl.useProgram(P.p);
  const rp = S.replay ? R.aux.rpos : sim.tPos[sim.cur], rv = S.replay ? R.aux.rvel : sim.tVel[0];
  [[rp, 'uPos'], [rv, 'uVel'], [sim.tAttr, 'uAttr']].forEach(([tx, n], i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, tx); gl.uniform1i(u[n], i); });
  gl.uniform2i(u.uSize, sim.W, sim.H); gl.uniformMatrix4fv(u.uView, false, VIEW); gl.uniformMatrix4fv(u.uProj, false, PROJ);
  gl.uniform1f(u.uS0, sim.s0); gl.uniform1f(u.uEU, LI.units.EU); gl.uniform1f(u.uHmax, sim.hmax);
  gl.uniform2f(u.uU0, LI.UINIT[0], LI.UINIT[1]); gl.uniform2f(u.uCv, LI.CV[0], LI.CV[1]); bodyOffsets(u);
  // splats overlapping along a line of sight scale with N^(1/3), so brightness per splat scales the other way
  const st = curStats(); if (st && st.centre && st.Rp) { gl.uniform3f(u.uPC, st.centre[0], st.centre[1], st.centre[2]); gl.uniform1f(u.uPR, st.Rp); } else gl.uniform1f(u.uPR, 0);
  gl.uniform1f(u.uHK, 0.2 * Math.cbrt(4096 / sim.N) * (fade > 0 ? fade * fade : 1)); gl.uniform1f(u.uFade, fade > 0 ? 0.55 : 0);
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(false);
  gl.bindVertexArray(R.quad); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, sim.N);
  for (let i = 0; i < 3; i++) { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, null); }
  gl.depthMask(true); gl.disable(gl.BLEND); gl.bindVertexArray(null);
}
// the young Earth's glowing rock-vapour atmosphere, thinning as the month and the centuries pass
function drawEarthGlow(k) {
  if (S.mode !== 'look' || !(k > 0)) return;
  const P = R.glow, u = P.u, c = S.accInfo.centre; gl.useProgram(P.p);
  gl.uniformMatrix4fv(u.uView, false, VIEW); gl.uniformMatrix4fv(u.uProj, false, PROJ); gl.uniform3f(u.uCen, c[0], c[1], c[2]); gl.uniform1f(u.uR, S.accInfo.Rp);
  gl.uniform3f(u.uCol, 1, 0.42, 0.13); gl.uniform1f(u.uK, k);
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(false);
  gl.bindVertexArray(R.quad); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  gl.depthMask(true); gl.disable(gl.BLEND); gl.bindVertexArray(null);
}
// stage 3 (the first centuries): current history entry, and where each body is drawn
const CENT_SECS = 50; // playback length
function centT(u) { const h = S.cent.c.hist, a = Math.max(h[0].t, LI.DAY), b = Math.max(h[h.length - 1].t, 2 * a); return a * Math.pow(b / a, clamp(u, 0, 1)); }
function centNow() {
  if (!S.cent || !S.cent.ready || S.replay) return null;
  const h = S.cent.c.hist, T = centT(S.cent.u); let lo = 0, hi = h.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (h[mid].t <= T) lo = mid; else hi = mid; }
  return h[T >= h[hi].t ? hi : lo];
}
function centPos(e) { // circular orbits in the disk plane; orbits are slowed right down so they can be followed
  const tau = performance.now() / 1000, rho = 3300 / LI.units.RHOU;
  return e.b.map(([m, a, fd, th, id]) => { const ph = 2.39996 * (id ?? 0) + 0.55 * tau * Math.pow(LI.AR / a, 1.5); return { x: a * Math.cos(ph), y: a * Math.sin(ph), z: 0, r: Math.cbrt(3 * m / (4 * Math.PI * rho)), m, a, fd, th }; });
}
function particleUniforms(P, k, rmin, rmax, rcut) {
  const u = P.u;
  const rp = S.replay ? R.aux.rpos : sim.tPos[sim.cur], rv = S.replay ? R.aux.rvel : sim.tVel[0];
  [[rp, 'uPos'], [rv, 'uVel'], [sim.tAttr, 'uAttr'], [R.aux.fate, 'uFate']].forEach(([t, n], i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(u[n], i); });
  gl.uniform2i(u.uSize, sim.W, sim.H); gl.uniformMatrix4fv(u.uView, false, VIEW); gl.uniformMatrix4fv(u.uProj, false, PROJ);
  gl.uniform1f(u.uS0, sim.s0); gl.uniform1f(u.uSlab, 0.9 * sim.s0); gl.uniform1f(u.uEU, LI.units.EU);
  gl.uniform1i(u.uCut, S.cut ? 1 : 0); gl.uniform1i(u.uMode, ['look', 'origin', 'heat', 'fate'].indexOf(S.mode));
  gl.uniform2f(u.uU0, LI.UINIT[0], LI.UINIT[1]); gl.uniform2f(u.uCv, LI.CV[0], LI.CV[1]);
  if (sim.relax && !S.replay) { const g = sim.geom, mu = sim.Mt + sim.Mi; gl.uniform3f(u.uOffT, -sim.Mi / mu * g.s[0], -sim.Mi / mu * g.s[1], -sim.Mi / mu * g.s[2]); gl.uniform3f(u.uOffI, sim.Mt / mu * g.s[0] - 100, sim.Mt / mu * g.s[1], sim.Mt / mu * g.s[2]); }
  else { gl.uniform3f(u.uOffT, 0, 0, 0); gl.uniform3f(u.uOffI, 0, 0, 0); }
  gl.uniform1f(u.uRadK, k); gl.uniform1f(u.uRadMin, rmin); gl.uniform1f(u.uRadMax, rmax); gl.uniform1f(u.uRadCut, rcut);
  gl.uniform1i(u.uHide, moonOn() ? 1 : 0);
}
// world-space sunlight, so the planets have a day side and a night side
const SUN = (() => { const v = [0.95, -0.1, 0.32], l = Math.hypot(...v); return v.map(x => x / l); })();
function renderSmooth() {
  const W = canvas.width, H = canvas.height, fw = Math.ceil(W / 2), fh = Math.ceil(H / 2), F = makeFluid(fw, fh);
  // 1) particles into depth / albedo / glow
  gl.bindFramebuffer(gl.FRAMEBUFFER, F.fA); gl.viewport(0, 0, fw, fh);
  gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1, gl.COLOR_ATTACHMENT2]);
  gl.clearBufferfv(gl.COLOR, 0, [1e4, 0, 0, 1]); gl.clearBufferfv(gl.COLOR, 1, [0, 0, 0, 0]); gl.clearBufferfv(gl.COLOR, 2, [0, 0, 0, 0]); gl.clearBufferfv(gl.DEPTH, 0, [1]);
  gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true);
  const P = R.fp; gl.useProgram(P.p);
  particleUniforms(P, 1.0, 0.5, 0.9, 0.85);
  gl.bindVertexArray(R.quad); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, sim.N);
  for (let i = 0; i < 4; i++) { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, null); }
  gl.disable(gl.DEPTH_TEST);
  // 2) depth-aware blur, horizontal then vertical
  const ps = fh / (2 * Math.tan(20 * Math.PI / 180)), wr = 0.85 * sim.s0, sz = 0.7 * sim.s0;
  const bu = dir => u => { gl.uniform2i(u.uDir, dir[0], dir[1]); gl.uniform1f(u.uPS, ps); gl.uniform1f(u.uWR, wr); gl.uniform1f(u.uSZ, sz); gl.uniform1f(u.uDcam, S.cam.dist); };
  fsPass(R.blur, F.fB, fw, fh, [['uD', F.A[0]], ['uA', F.A[1]], ['uE', F.A[2]]], bu([1, 0]), 3);
  fsPass(R.blur, F.fA, fw, fh, [['uD', F.B[0]], ['uA', F.B[1]], ['uE', F.B[2]]], bu([0, 1]), 3);
  // 3) bloom from the glow channel
  const glow = S.mode === 'look' || S.mode === 'heat';
  if (glow) {
    fsPass(R.bdown, F.fQ0, F.qw, F.qh, [['uE', F.A[2]]]);
    fsPass(R.bblur, F.fQ1, F.qw, F.qh, [['uS', F.Q[0]]], u => gl.uniform2i(u.uDir, 1, 0));
    fsPass(R.bblur, F.fQ0, F.qw, F.qh, [['uS', F.Q[1]]], u => gl.uniform2i(u.uDir, 0, 1));
  }
  // 4) composite over the star field
  gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, H);
  gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.ALWAYS); gl.depthMask(true);
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  const analysis = S.mode === 'origin' || S.mode === 'fate' || S.cut;
  const Lv = [VIEW[0] * SUN[0] + VIEW[4] * SUN[1] + VIEW[8] * SUN[2], VIEW[1] * SUN[0] + VIEW[5] * SUN[1] + VIEW[9] * SUN[2], VIEW[2] * SUN[0] + VIEW[6] * SUN[1] + VIEW[10] * SUN[2]];
  fsPass(R.comp, null, W, H, [['uD', F.A[0]], ['uA', F.A[1]], ['uE', F.A[2]], ['uB', F.Q[0]]], u => {
    gl.uniform4f(u.uP, PROJ[0], PROJ[5], PROJ[9], PROJ[10]); gl.uniform1f(u.uP14, PROJ[14]); gl.uniform2f(u.uRes, W, H);
    gl.uniform3f(u.uL, Lv[0], Lv[1], Lv[2]);
    gl.uniform1f(u.uAmb, analysis ? 0.55 : S.mode === 'heat' ? 0.3 : 0.035); gl.uniform1f(u.uSun, analysis ? 0.6 : S.mode === 'heat' ? 0.45 : 1.3); gl.uniform1f(u.uBK, glow ? 0.6 : 0);
  });
  gl.disable(gl.BLEND); gl.depthFunc(gl.LEQUAL);
}
function drawMoonlets() {
  if (!moonOn()) return;
  const A = S.acc, ce = centNow(), cp = ce ? centPos(ce) : null, n = cp ? cp.length : Math.min(A.n, 4095), buf = new Float32Array((n + 1) * 6), st = S.accStats, big = st ? st.big : -1;
  buf.set([0, 0, 0, S.accInfo.Rp, 0, 3], 0);
  if (cp) cp.forEach((o, i) => buf.set([o.x, o.y, o.z, o.r, o.th, i === 0 ? 2 : 0], (i + 1) * 6));
  else for (let i = 0; i < n; i++) { const R = Math.hypot(A.x[i], A.y[i], A.z[i]);
    buf.set([A.x[i], A.y[i], A.z[i], A.r[i], A.org[i], i === big && R > LI.AR ? 2 : R < LI.AR ? 1 : 0], (i + 1) * 6); }
  gl.bindBuffer(gl.ARRAY_BUFFER, R.mbuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, buf);
  gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true);
  const P = R.moon, u = P.u; gl.useProgram(P.p);
  const c = S.accInfo.centre, Lv = [VIEW[0] * SUN[0] + VIEW[4] * SUN[1] + VIEW[8] * SUN[2], VIEW[1] * SUN[0] + VIEW[5] * SUN[1] + VIEW[9] * SUN[2], VIEW[2] * SUN[0] + VIEW[6] * SUN[1] + VIEW[10] * SUN[2]];
  const analysis = S.mode === 'origin' || S.mode === 'fate';
  gl.uniformMatrix4fv(u.uView, false, VIEW); gl.uniformMatrix4fv(u.uProj, false, PROJ); gl.uniform3f(u.uOff, c[0], c[1], c[2]);
  gl.uniform1f(u.uPS, canvas.height / (2 * Math.tan(20 * Math.PI / 180))); gl.uniform1i(u.uMode, ['look', 'origin', 'heat', 'fate'].indexOf(S.mode));
  gl.uniform3f(u.uL, Lv[0], Lv[1], Lv[2]); gl.uniform1f(u.uAmb, analysis ? 0.55 : 0.05); gl.uniform1f(u.uSun, analysis ? 0.6 : 1.2);
  gl.uniform1f(u.uHot, 1); gl.uniform1f(u.uT, performance.now() / 1000);
  const tg = clamp((performance.now() - (S.accT0 || 0)) / 2600, 0, 1), days = ce ? 1e9 : A.t * LI.T0 / 86400;
  gl.uniform1f(u.uGrow, 1 - Math.pow(1 - tg, 3));                 // moonlets condense out of the fading cloud
  gl.uniform1f(u.uCool, 0.3 + 0.7 * Math.exp(-days / 8));         // and cool over the first weeks
  gl.bindVertexArray(R.mvao); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n + 1); gl.bindVertexArray(null);
  drawEarthGlow(ce ? 0.32 * (1 - 0.6 * clamp(S.cent.u, 0, 1)) : 0.5);
  if (ce) drawDisk(S.accInfo.Rp, ce.rd, ce.Md, ce.thd); else if (A.disk) drawDisk(S.accInfo.Rp, A.disk.rd, A.disk.M, A.disk.th);
}
function drawDisk(r0, r1, Md, th) {
  if (!(Md > 0) || r1 <= r0 * 1.01) return;
  const c = S.accInfo.centre, P = R.dk, u = P.u; gl.useProgram(P.p);
  gl.uniformMatrix4fv(u.uView, false, VIEW); gl.uniformMatrix4fv(u.uProj, false, PROJ); gl.uniform3f(u.uOff, c[0], c[1], c[2]);
  gl.uniform1f(u.uR0, r0 * 1.02); gl.uniform1f(u.uR1, r1); gl.uniform1f(u.uB, 0.06 + 0.6 * Math.sqrt(Math.min(1, Md / LI.ML))); gl.uniform1f(u.uT, performance.now() / 1000);
  gl.uniform1i(u.uMode, ['look', 'origin', 'heat', 'fate'].indexOf(S.mode)); gl.uniform1f(u.uTh, th || 0);
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(false);
  gl.bindVertexArray(R.disk); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 258); gl.bindVertexArray(null);
  gl.depthMask(true); gl.disable(gl.BLEND);
}
function rings() {
  // Roche limit around the planet
  const st = curStats();
  if (st && S.labels) {
    gl.useProgram(R.line.p); gl.uniformMatrix4fv(R.line.u.uView, false, VIEW); gl.uniformMatrix4fv(R.line.u.uProj, false, PROJ);
    gl.uniform3f(R.line.u.uOff, st.centre[0], st.centre[1], st.centre[2]);
    gl.bindVertexArray(R.ring);
    gl.depthMask(false);
    gl.uniform1f(R.line.u.uScale, LI.AR); gl.uniform4f(R.line.u.uColor, 0.62, 0.82, 1, 0.55); gl.drawArrays(gl.LINE_LOOP, 0, 128);
    gl.depthMask(true);
  }
  gl.bindVertexArray(null);
  labels(st);
}
function curStats() { if (S.replay) { const s = S.snaps[S.replay.i0]; return s && s.stats; } return S.stats; }
function placeLabel(id, p, text, cls) {
  const el = $('#' + id); if (!p || !S.labels) { el.style.transform = 'translate(-9999px,0)'; return; }
  el.firstChild.textContent = text; el.className = 'lb ' + (cls || ''); const w = el.offsetWidth || 80, x = Math.min(p[0] + 8, innerWidth - w - 8);
  el.style.transform = `translate(${Math.max(4, x)}px,${p[1] - 12}px)`;
}
function labels(st) {
  const h = S.replay ? S.replay.h : S.hours;
  if (h < -0.05 && sim && S.run !== 'idle') {
    const g = sim.geom, mu = sim.Mt + sim.Mi;
    // body centres from the latest snapshot (or the approach orbit before the first one)
    const cT = S.bodyC ? S.bodyC[0] : [-sim.Mi / mu * g.s[0], -sim.Mi / mu * g.s[1], 0], cI = S.bodyC ? S.bodyC[1] : [sim.Mt / mu * g.s[0], sim.Mt / mu * g.s[1], 0];
    placeLabel('iEarth', project(cT[0], cT[1], cT[2] + sim.Rt), 'Proto-Earth'); placeLabel('iTheia', project(cI[0], cI[1], cI[2] + sim.Ri), 'Theia');
    placeLabel('iRoche', null); placeLabel('iClump', null); return;
  }
  placeLabel('iTheia', null);
  if (!st) { placeLabel('iEarth', null); placeLabel('iRoche', null); placeLabel('iClump', null); return; }
  placeLabel('iEarth', project(st.centre[0], st.centre[1], st.centre[2] + st.Rp), 'Earth');
  placeLabel('iRoche', project(st.centre[0] + LI.AR * Math.cos(-0.9), st.centre[1] + LI.AR * Math.sin(-0.9), st.centre[2]), 'Roche limit', 'cmpl');
  const ce = centNow();
  if (ce) { const cc = S.accInfo.centre, cp = centPos(ce), mo = cp[0];
    if (mo) placeLabel('iClump', project(mo.x + cc[0], mo.y + cc[1], mo.z + cc[2] + mo.r), `Moon · ${fmt(mo.m / LI.ML, 2)} Moons`); else placeLabel('iClump', null);
    if (ce.Md > 0.01 * LI.ML && ce.rd > 1.3) { const r = 0.5 * (S.accInfo.Rp + ce.rd); placeLabel('iTheia', project(cc[0] + r * Math.cos(2.3), cc[1] + r * Math.sin(2.3), cc[2]), 'Inner disk', 'cmpl'); } else placeLabel('iTheia', null);
    return; }
  if (moonOn()) { const mi = moonInfo(), A = S.acc, cc = S.accInfo.centre;
    if (A.disk && A.disk.M > 0.01 * LI.ML) { const r = 0.5 * (S.accInfo.Rp + A.disk.rd); placeLabel('iTheia', project(cc[0] + r * Math.cos(2.3), cc[1] + r * Math.sin(2.3), cc[2]), 'Inner disk', 'cmpl'); }
    if (mi && mi.Mbig > 0.03 && A.n) { const b = mi.n ? S.accStats.big : -1; if (b >= 0) placeLabel('iClump', project(A.x[b] + cc[0], A.y[b] + cc[1], A.z[b] + cc[2] + A.r[b]), `${mi.outside ? 'Moon' : 'Biggest moonlet'} · ${fmt(mi.Mbig, 2)} Moons`); }
    else placeLabel('iClump', null); return; }
  const c = st.clump;
  if (c && c.mass > 0.05) placeLabel('iClump', project(c.pos[0], c.pos[1], c.pos[2]), `${c.bound ? 'Bound clump' : 'Clump'} · ${fmt(c.mass, 2)} Moons`);
  else placeLabel('iClump', null);
}

/* ---------------- run control ---------------- */
function resize() {
  const dpr = Math.min(devicePixelRatio || 1, 2), gdpr = Math.min(devicePixelRatio || 1, 1.5);
  CSS = { w: innerWidth, h: innerHeight };
  canvas.width = Math.round(innerWidth * gdpr); canvas.height = Math.round(innerHeight * gdpr);
  c2.width = Math.round(innerWidth * dpr); c2.height = Math.round(innerHeight * dpr);
  if (S.tab === 'time') drawTime();
  S.dirty = true;
}
const nextFrame = () => new Promise(r => requestAnimationFrame(() => r()));
async function start(opt) {
  if (!gl) return;
  opt = opt && opt.ens ? opt : null; const tok = S.startTok = (S.startTok || 0) + 1;
  if (!opt) { S.ens = null; S.ensResult = null; S.runInfo = { preset: S.preset, p: { ...S.p }, N: S.N }; }
  S.run = 'building'; S.imp0 = null; S.paused = false; S.moonPaused = false; S.stats = null; S.snaps = []; S.replay = null; S.playReplay = false; S.bodyC = null; S.hours = -1; S.err = null; S.acc = null; S.accStats = null; S.moonState = 'idle'; S.cent = null; S.deep = null; S.accHist = [];
  updUI(); await nextFrame(); await nextFrame(); if (tok !== S.startTok) return;
  try { sim.build({ ...(opt ? S.ens.p : S.p), N: S.N, seed: opt ? opt.seed : 7 }); makeAux(); } catch (e) { console.error(e); S.err = e.message; S.run = 'error'; updUI(); return; }
  S.run = 'relax'; S.spf = 2; S.frames = 0; S.steps = 0; S.lastSync = performance.now(); S.nextSnap = -1e9;
  S.cam = { yaw: -0.55, pitch: 1.0, dist: fitDist(startExtent()) }; S.userCam = false;
  updUI();
}
function togglePause() {
  if (S.run === 'idle' || S.run === 'error' || S.run === 'lost') { start(); return; }
  if (S.deep && !S.replay) { if (S.deep.p >= LunaDeep.TOTAL) { S.deep.p = 0; S.deep.play = true; } else S.deep.play = !S.deep.play; updUI(); return; }
  if (S.run === 'done' && S.cent && !S.replay) { if (S.cent.ready && S.cent.u >= 1) S.cent.u = 0; S.cent.play = !S.cent.play; updUI(); return; }
  if (S.run === 'done' && S.moonState === 'run' && !S.replay) { S.moonPaused = !S.moonPaused; updUI(); return; }
  if (S.run === 'done') { if (!S.replay || S.replay.u >= 0.999) scrub(0); S.playReplay = !S.playReplay; updUI(); return; }
  if (S.run === 'run' || S.run === 'relax') { if (S.replay) S.playReplay = !S.playReplay; else S.paused = !S.paused; }
  updUI();
}
function paceCap() { return (S.hours < 0 ? 0.25 : 0.6) * (qP > 0 ? qP : 1); } // hours of simulated time per real second: slower for the approach
function sync(now) {
  const t = sim.clock(), frameMs = (now - S.lastSync) / Math.max(S.frames, 1);
  let spf = clamp(Math.round(S.spf * clamp(30 / Math.max(frameMs, 1), 0.5, 1.5)), 1, 48);
  if (S.run === 'run' && !S.ens) { // steps per frame also limited so the simulated clock doesn't race ahead of the pace
    const hNow = t[1] * H_PER_T, dReal = (now - (S.rateT || now)) / 1000;
    if (dReal > 0.05 && Number.isFinite(S.rateH)) { S.rate = (hNow - S.rateH) / dReal; if (S.rate > paceCap()) spf = Math.min(spf, Math.max(1, Math.floor(S.spf * paceCap() / S.rate))); }
    S.rateH = hNow; S.rateT = now;
  }
  S.spf = spf; S.lastSync = now; S.frames = 0;
  if (S.run === 'relax') {
    if (t[1] >= sim.relaxEnd) { sim.launch(); S.run = 'run'; S.hours = -sim.geom.tBack * H_PER_T; S.paceH = S.hours; S.rateH = NaN; S.rate = NaN; S.nextSnap = -1e9; takeSnap(false); }
    return;
  }
  S.hours = t[1] * H_PER_T;
  if (!S.ens && S.hours >= 0 && !S.imp0) S.imp0 = { t: now, h: S.hours };
  if (S.ens) { if (S.hours >= S.tEnd) ensNext(); else if (now - (S.ensUI || 0) > 1000) { S.ensUI = now; updUI(); } return; } // repeat runs: no replay snapshots, analyse only at the end
  if (S.hours >= S.nextSnap) {
    const post = S.hours >= 0;
    takeSnap(post);
    const big = sim.N >= 16384 ? 2 : 1;
    S.nextSnap = S.hours + (S.hours < 3 ? 0.1 : 0.25) * big;
  }
  if (S.hours >= S.tEnd) {
    if (S.imp0 && now > S.imp0.t + 1000) S.impactRate = clamp((S.hours - S.imp0.h) / ((now - S.imp0.t) / 1000), 0.05, 0.6);
    if (!S.snaps.length || S.snaps[S.snaps.length - 1].h < S.hours - 0.01) takeSnap(true); S.run = 'done'; S.paused = false; startMoon(); updUI(); }
}
/* ---------------- error bars: repeat the same collision with the particles placed differently ----------------
   Low-resolution SPH results scatter with the particle layout. This measures that noise at the chosen resolution.
   It does not measure resolution itself. */
const ENS_KEYS = [['Md', 'Orbiting disk', 'Moons', 2, 1], ['Mmoon', 'Moon it could build', 'Moons', 2, 1], ['theiaDisk', 'Disk made of Theia', '%', 0, 100],
  ['dfT', 'Composition gap (δf<sub>T</sub>)', '%', 0, 1], ['ironFrac', 'Iron in the disk', '%', 1, 100], ['L', 'System spin', '× today', 2, 1], ['dayH', 'Earth\'s day, once settled', 'h', 1, 1], ['Mesc', 'Escaped to space', 'Moons', 2, 1]];
function ensPick(st) { const o = {}; ENS_KEYS.forEach(([k]) => { o[k] = st[k]; }); return o; }
function ensStart() {
  if (S.ens || S.run !== 'done' || !['done', 'skip'].includes(S.moonState)) return;
  const last = [...S.snaps].reverse().find(r => r.stats); if (!last) return;
  S.ens = { seeds: [8, 9, 10].slice(0, qR >= 1 && qR <= 3 ? qR : 3), i: 0, res: [ensPick(last.stats)], p: { ...S.p }, preset: S.preset, N: S.N,
    saved: { snaps: S.snaps, stats: S.stats, acc: S.acc, accStats: S.accStats, accInfo: S.accInfo, moonState: S.moonState, bodyC: S.bodyC, hours: S.hours, cent: S.cent, accHist: S.accHist } };
  if (S.cent) S.cent.play = false;
  S.ensResult = null; start({ ens: true, seed: 8 });
}
function ensNext() {
  const E = S.ens, sn = sim.snapshot(), st = sim.analyse(sn); E.res.push(ensPick(st)); E.i++;
  if (E.i < E.seeds.length) start({ ens: true, seed: E.seeds[E.i] }); else ensFinish(false);
}
function ensFinish(stopped) {
  const E = S.ens; if (!E) return; S.startTok = (S.startTok || 0) + 1; // cancels a run that is still being built
  Object.assign(S, E.saved, { run: 'done', replay: null, playReplay: false, paused: false, ens: null });
  const n = E.res.length, rows = ENS_KEYS.map(([k, lab, unit, dp, sc]) => {
    const v = E.res.map(r => r[k] * sc).filter(Number.isFinite), m = v.reduce((a, b) => a + b, 0) / (v.length || 1);
    const sd = v.length > 1 ? Math.sqrt(v.reduce((a, b) => a + (b - m) * (b - m), 0) / (v.length - 1)) : NaN;
    return { k, lab, unit, dp, m, sd, lo: Math.min(...v), hi: Math.max(...v), n: v.length };
  });
  S.ensResult = n >= 2 ? { n, rows, stopped, N: E.N, name: E.preset === 'custom' ? 'your collision' : PRESETS[E.preset].name } : null;
  if (n < 2) UI.toast('Stopped before a repeat finished, so there are no error bars yet.');
  const lf = [...S.snaps].reverse().find(r => r.fate); if (lf) setFate(lf.fate);
  if (!S.acc && S.snaps.length > 1) scrub(0.9999); // no moonlets to show: show the original run's last frame
  updUI();
}
function ensHTML() {
  if (S.ens) return `<p class="note" style="margin:0"><b>Checking the error bars: repeat ${S.ens.i + 1} of ${S.ens.seeds.length}.</b> Same collision, particles placed differently. Your first run's numbers are kept above. <button class="btn" id="iEnsStop" style="margin-top:6px;width:100%">Stop the repeats</button></p>`;
  const R = S.ensResult;
  if (R) {
    const f = (v, dp) => Number.isFinite(v) ? fmt(v, dp) : '–';
    const body = R.rows.map(r => `<span>${r.lab}</span><span>${f(r.m, r.dp)} ± ${f(r.sd, r.dp)}${r.unit === '%' ? '%' : ' ' + r.unit} <small style="color:var(--dim)">(${f(r.lo, r.dp)} to ${f(r.hi, r.dp)})</small></span>`).join('');
    return `<div class="lab" style="margin:0 0 4px">Error bars: ${R.n} runs of ${UI.esc(R.name)}${R.stopped ? ' (stopped early)' : ''}</div><div class="readout">${body}</div>
      <p class="note" style="margin-top:6px">Average ± typical scatter between runs, with the lowest and highest in brackets. This is the noise from where the ${R.N.toLocaleString()} particles happen to sit. Research codes also check resolution (more particles can shift disk masses by tens of percent) and the uncertain physics, which this doesn't capture.</p>
      <button class="btn" id="iEnsClear" style="width:100%">Hide error bars</button>`;
  }
  if (S.run === 'done' && ['done', 'skip'].includes(S.moonState))
    return `<button class="btn" id="iEnsGo" style="width:100%">How solid are these numbers? Repeat ×3</button><p class="note" style="margin-top:4px">Runs the same collision three more times with the particles placed differently, then shows the spread. Takes about three times as long as the first run.</p>`;
  return '';
}
// float16 packing for replay storage
const f32 = new Float32Array(1), u32 = new Uint32Array(f32.buffer);
function toHalf(v) { f32[0] = v; const x = u32[0], s = (x >>> 16) & 0x8000; let e = ((x >>> 23) & 0xff) - 112, m = x & 0x7fffff; if (e <= 0) return s; if (e > 30) return s | 0x7bff; return s | (e << 10) | (m >>> 13); }
function fromHalf(h) { const s = h & 0x8000 ? -1 : 1, e = (h >>> 10) & 31, m = h & 1023; return e === 0 ? s * m * 5.960464477539063e-8 : s * Math.pow(2, e - 15) * (1 + m / 1024); }
function takeSnap(analyse) {
  const sn = sim.snapshot(), N = sim.N, pos = new Float32Array(N * 3), hv = new Uint16Array(N * 5);
  for (let k = 0; k < N; k++) {
    pos[k * 3] = sn.pos[k * 4]; pos[k * 3 + 1] = sn.pos[k * 4 + 1]; pos[k * 3 + 2] = sn.pos[k * 4 + 2];
    hv[k * 5] = toHalf(sn.vel[k * 4]); hv[k * 5 + 1] = toHalf(sn.vel[k * 4 + 1]); hv[k * 5 + 2] = toHalf(sn.vel[k * 4 + 2]); hv[k * 5 + 3] = toHalf(sn.pos[k * 4 + 3]); hv[k * 5 + 4] = toHalf(sn.vel[k * 4 + 3]);
  }
  const rec = { h: S.hours, pos, hv, fate: null, stats: null };
  // body centres for pre-contact labels
  if (S.hours < 0) { const c = [[0, 0, 0], [0, 0, 0]]; for (let k = 0; k < N; k++) { const b = k >= sim.nt ? 1 : 0; for (let j = 0; j < 3; j++) c[b][j] += sn.pos[k * 4 + j]; } c[0] = c[0].map(v => v / sim.nt); c[1] = c[1].map(v => v / sim.ni); S.bodyC = c; rec.bodyC = c; }
  if (analyse) {
    const st = sim.analyse(sn), fate = st.cls;
    if (st.clump) { const m = st.clump.members; let c = [0, 0, 0]; m.forEach(k => { for (let j = 0; j < 3; j++) c[j] += sn.pos[k * 4 + j]; }); st.clump.pos = c.map(v => v / m.length); m.forEach(k => fate[k] = 3); delete st.clump.members; }
    delete st.cls; rec.fate = fate; rec.stats = st; S.stats = st; setFate(fate);
  }
  S.snaps.push(rec);
  updUI();
}
// Stage 2: hand the orbiting disk to an N-body accretion run (Ida, Canup & Stewart 1997; Kokubo, Ida & Makino 2000)
const MOON_DAYS = 30;
function startMoon() {
  const last = [...S.snaps].reverse().find(r => r.stats && r.fate); if (!last) return;
  const st = last.stats, bodies = LI.moonlets(sim, sim.snapshot(), st, last.fate, sim.N >= 8192 ? 400 : 300);
  if (!bodies) { S.moonState = 'skip'; return; }
  S.acc = new LI.Accretion(bodies, st.Mp, st.Rp, { fluid: true }); S.accStats = S.acc.stats(); S.accHist = [];
  S.accInfo = { centre: st.centre, pred: st.Mmoon, Md: st.Md, n0: S.acc.n, disk0: S.acc.disk ? S.acc.disk.M / LI.ML : 0, Rp: st.Rp, mantle: st.theiaMantle };
  S.moonState = 'run'; S.moonPaused = false; S.accLastUI = 0; S.accT0 = performance.now(); S.accPrev = 0;
}
// Stage 2 pace. By default it carries on at the impact's own pace (measured while the collision ran, typically about
// 0.6 simulated hours per real second), so the moonlets orbit at a speed you can follow; 2x and 4x double it once or twice.
// Fast-forward is the earlier ramp: 0.2 days per second just after the impact, 0.6 from day 2.
const moonRate = days => S.speed === 'fast' ? 0.2 + 0.4 * clamp((days - 0.3) / 1.7, 0, 1) : (S.impactRate || 0.5) / 24 * (+S.speed || 1);   // simulated days per real second
function moonStep(now) {
  const A = S.acc, t0 = performance.now(), budget = innerWidth < 760 ? 8 : 11, end = MOON_DAYS * 86400 / LI.T0;
  const dtr = clamp((now - (S.accPrev || now)) / 1000, 0, 0.1); S.accPrev = now;
  const stop = Math.min(end, A.t + moonRate(A.t * LI.T0 / 86400) * dtr * 86400 / LI.T0);
  const fin = () => A.t >= end || (!A.disk && A.n <= 1); // with the fluid disk, the month runs in full even with few moonlets
  while (performance.now() - t0 < budget && A.t < stop && !fin()) A.step(A.n > 1 ? 4 : 25);
  if (now - S.accLastUI > 250 || fin()) { const s = S.accStats = A.stats(); S.accLastUI = now; S.accHist.push({ t: s.t, M: s.Mbig, a: s.a, Md: s.Md }); updUI(); }
  if (fin()) { S.moonState = 'done'; S.accStats = A.stats(); if (A.disk) S.cent = { c: A.toCentury({ seed: 7 }), ready: false, u: 0, play: true }; updUI(); }
}
// stage 3 summary for the readouts
function centInfo() {
  const e = centNow(); if (!e) return null;
  const c = S.cent.c, mo = e.moon, th0 = c.d.th0 ?? 0, mix = mo ? mo.th + mo.fd * ((S.accInfo.mantle ?? 0) - th0) : NaN;
  return { yr: e.t / LI.YR, M: mo ? mo.m / LI.ML : 0, a: mo ? mo.a : NaN, fd: mo ? mo.fd : 0, th: mo ? mo.th : NaN, mix, Md: e.Md / LI.ML, rd: e.rd, n: e.n,
    fell: (S.accStats ? S.accStats.Mfell - S.acc.disk.toPlanet : 0) / LI.ML + e.toPlanet / LI.ML, ph: S.cent.ph, end: S.cent.u >= 1, e };
}
function moonInfo() {
  const st = S.accStats; if (!st) return null;
  const A = S.acc, big = st.big, Rb = big >= 0 ? Math.hypot(A.x[big], A.y[big], A.z[big]) : 0;
  return { days: st.t * LI.T0 / 86400, n: st.n, Mbig: st.Mbig / LI.ML, a: st.a, outside: st.a > LI.AR, Min: st.Min / LI.ML, fell: st.Mfell / LI.ML, theia: st.theia, Rb };
}
function scrub(u) {
  if (!S.snaps.length) return;
  if (S.run === 'run' || S.run === 'relax') S.paused = true;
  const h0 = S.snaps[0].h, h1 = S.snaps[S.snaps.length - 1].h, h = h0 + (h1 - h0) * clamp(u, 0, 1);
  let i = 0; while (i < S.snaps.length - 2 && S.snaps[i + 1].h <= h) i++;
  const A = S.snaps[i], B = S.snaps[Math.min(i + 1, S.snaps.length - 1)], dh = B.h - A.h, f = dh > 0 ? clamp((h - A.h) / dh, 0, 1) : 0;
  const N = sim.N, rp = new Float32Array(N * 4), rv = new Float32Array(N * 4), Tsec = dh / H_PER_T;
  const f2 = f * f, f3 = f2 * f, h00 = 2 * f3 - 3 * f2 + 1, h10 = f3 - 2 * f2 + f, h01 = -2 * f3 + 3 * f2, h11 = f3 - f2;
  for (let k = 0; k < N; k++) {
    for (let j = 0; j < 3; j++) {
      const p0 = A.pos[k * 3 + j], p1 = B.pos[k * 3 + j], v0 = fromHalf(A.hv[k * 5 + j]), v1 = fromHalf(B.hv[k * 5 + j]);
      rp[k * 4 + j] = h00 * p0 + h10 * Tsec * v0 + h01 * p1 + h11 * Tsec * v1;
    }
    rp[k * 4 + 3] = fromHalf(A.hv[k * 5 + 3]) * (1 - f) + fromHalf(B.hv[k * 5 + 3]) * f;
    rv[k * 4 + 3] = fromHalf(A.hv[k * 5 + 4]) * (1 - f) + fromHalf(B.hv[k * 5 + 4]) * f;
  }
  gl.bindTexture(gl.TEXTURE_2D, R.aux.rpos); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, sim.W, sim.H, gl.RGBA, gl.FLOAT, rp);
  gl.bindTexture(gl.TEXTURE_2D, R.aux.rvel); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, sim.W, sim.H, gl.RGBA, gl.FLOAT, rv);
  let fi = i; while (fi > 0 && !S.snaps[fi].fate) fi--;
  setFate(S.snaps[fi].fate || new Uint8Array(N));
  if (A.bodyC) S.bodyC = A.bodyC;
  S.replay = { u, h, i0: fi };
  if (u >= 0.999 && (S.run !== 'done' || S.acc)) { S.replay = null; const lf = [...S.snaps].reverse().find(r => r.fate); setFate(lf ? lf.fate : new Uint8Array(N)); }
  updUI();
}
function leaveReplay() { if (!S.replay) return; S.replay = null; const l = [...S.snaps].reverse().find(s => s.fate); setFate(l ? l.fate : new Uint8Array(sim.N)); }

/* ---------------- stage 4: deep time (deep.js) ---------------- */
// After the first thousand years the run carries on, era by era, to today. Earth sits at the origin (1 = its radius);
// the Moon stays in one direction, at the distance the tidal model gives for that time.
const DM = (() => { const v = [-0.5, -0.866, -0.05], l = Math.hypot(...v); return v.map(x => x / l); })(), MOON_RE = 0.2727;   // gibbous from Earth
function deepOn() { return !!(S.deep && !S.replay && window.LunaDeep); }
function deepDefaultCam() { const port = innerWidth < innerHeight, a = S.deep ? moonDist(LunaDeep.timeAt(S.deep.p)) : 5; S.cam = { yaw: Math.atan2(-DM[1], -DM[0]) + (port ? 0.22 : 0.32) + (port ? 0.35 : 0.5) * clamp((16 - a) / 10, 0, 1), pitch: 0.16, dist: port ? 6.4 : 4.6 }; }
function deepStart() {
  if (!window.LunaDeep || !gl) return;
  LunaDeep.init(gl, prog, R.quad); LunaDeep.load().then(() => updUI());
  const ph = S.cent && S.cent.ph; S.deep = { p: 0, play: true, spin: 0, a0: ph && ph.af > 1 ? ph.af : 4, imp: [], nextImp: 0, last: -1, fade: performance.now() };
  S.userCam = false; deepDefaultCam();   // a new scene: start from its own framing
  buildEras(); updUI();
}
function buildEras() {
  const box = $('#iEras'); if (!box || box.dataset.built) return; box.dataset.built = 1;
  box.innerHTML = LunaDeep.ERAS.map((e, i) => `<button class="chip" data-era="${i}" aria-pressed="false">${e[1]}</button>`).join('');
  $$('#iEras .chip').forEach(b => b.onclick = () => { if (!S.deep) return; deepJump(LunaDeep.STARTS[+b.dataset.era] + 0.01); S.deep.play = true; updUI(); });
}
function deepJump(p) { const D = S.deep; D.p = clamp(p, 0, LunaDeep.TOTAL); D.imp = []; D.last = -1; D.chicx = 0; }   // no impact flashes for skipped time
function deepTides() { return LunaDeep.tides; }
function moonDist(T) { // Earth radii: continue from where stage 3 left the Moon, along the Orbit chapter's tidal history
  const td = deepTides(), g = -(LunaDeep.AGE - T) / 1e9, a0 = S.deep.a0;
  const A = t => td ? td.distAt(t) / 6.371e3 : 4 + 56.3 * Math.pow(clamp((t + 4.5) / 4.5, 0, 1), 0.33);
  const k = Math.pow(a0, 6.5) + Math.max(0, Math.pow(A(g), 6.5) - Math.pow(A(-4.5 + 1e-6), 6.5));
  return Math.pow(k, 1 / 6.5);
}
function deepCamera() {
  const c = S.cam, cp = Math.cos(c.pitch), e = [c.dist * cp * Math.cos(c.yaw), c.dist * cp * Math.sin(c.yaw), c.dist * Math.sin(c.pitch)];
  const up = [-Math.sin(c.pitch) * Math.cos(c.yaw), -Math.sin(c.pitch) * Math.sin(c.yaw), Math.cos(c.pitch)];
  // aim between Earth and the Moon when the Moon is ahead, so both stay in the picture
  const a = S.deep ? moonDist(LunaDeep.timeAt(S.deep.p)) : 60, m = DM.map((v, i) => v * a - e[i]), ml = Math.hypot(...m), dMo = m.map(v => v / ml);
  const en = e.map(v => -v / c.dist), ahead = en[0] * dMo[0] + en[1] * dMo[1] + en[2] * dMo[2];
  const w = (innerWidth < innerHeight ? 0.06 : 0.62) * clamp(ahead * 1.6, 0, 1) * clamp((c.dist - 1.4) / 1.5, 0, 1) * clamp(14 / c.dist, 0, 1);
  let d = [en[0] + w * dMo[0], en[1] + w * dMo[1], en[2] + w * dMo[2]]; const dl = Math.hypot(...d); d = d.map(v => v / dl);
  VIEW = lookAt(e, [e[0] + d[0], e[1] + d[1], e[2] + d[2]], up);
  const W = CSS.w, H = CSS.h, dockH = dockOverlap(), shift = 2 * ((64 - dockH) / 2) / H * -1;
  PROJ = persp(40 * Math.PI / 180, W / H, 0.01, 2000, shift);
  const dk = $('#idock'), dr = dk && dk.style.display !== 'none' && W >= 760 && !dk.classList.contains('min') ? dk.getBoundingClientRect().right : 0; PROJ[8] = -dr / W;   // centre the view in the space right of the dock
  VP = mul(PROJ, VIEW); S.deepEye = e;
}
function inv4(m) { // general 4x4 inverse (column-major)
  const a = m, o = new Float32Array(16);
  const b00 = a[0] * a[5] - a[1] * a[4], b01 = a[0] * a[6] - a[2] * a[4], b02 = a[0] * a[7] - a[3] * a[4], b03 = a[1] * a[6] - a[2] * a[5], b04 = a[1] * a[7] - a[3] * a[5], b05 = a[2] * a[7] - a[3] * a[6];
  const b06 = a[8] * a[13] - a[9] * a[12], b07 = a[8] * a[14] - a[10] * a[12], b08 = a[8] * a[15] - a[11] * a[12], b09 = a[9] * a[14] - a[10] * a[13], b10 = a[9] * a[15] - a[11] * a[13], b11 = a[10] * a[15] - a[11] * a[14];
  const det = 1 / (b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06);
  o[0] = (a[5] * b11 - a[6] * b10 + a[7] * b09) * det; o[1] = (a[2] * b10 - a[1] * b11 - a[3] * b09) * det; o[2] = (a[13] * b05 - a[14] * b04 + a[15] * b03) * det; o[3] = (a[10] * b04 - a[9] * b05 - a[11] * b03) * det;
  o[4] = (a[6] * b08 - a[4] * b11 - a[7] * b07) * det; o[5] = (a[0] * b11 - a[2] * b08 + a[3] * b07) * det; o[6] = (a[14] * b02 - a[12] * b05 - a[15] * b01) * det; o[7] = (a[8] * b05 - a[10] * b02 + a[11] * b01) * det;
  o[8] = (a[4] * b10 - a[5] * b08 + a[7] * b06) * det; o[9] = (a[1] * b08 - a[0] * b10 - a[3] * b06) * det; o[10] = (a[12] * b04 - a[13] * b02 + a[15] * b00) * det; o[11] = (a[9] * b02 - a[8] * b04 - a[11] * b00) * det;
  o[12] = (a[5] * b07 - a[4] * b09 - a[6] * b06) * det; o[13] = (a[0] * b09 - a[1] * b07 + a[2] * b06) * det; o[14] = (a[13] * b01 - a[12] * b03 - a[14] * b00) * det; o[15] = (a[8] * b03 - a[9] * b01 + a[10] * b00) * det;
  return o;
}
// advance deep time: playback, Earth's spin (shown slowed right down, faster when the day was shorter) and impacts
function deepStep(dt) {
  const D = S.deep, sp = S.speed === 'fast' ? 8 : (+S.speed || 1);
  if (D.play) { D.p = Math.min(LunaDeep.TOTAL, D.p + dt * sp); if (D.p >= LunaDeep.TOTAL) D.play = false; }
  const T = LunaDeep.timeAt(D.p), a = moonDist(T), td = deepTides(), dayH = td ? td.dayHours(a * 6371) : 24;
  D.spin += dt * 2 * Math.PI / (14 * clamp(dayH / 24, 0.2, 1.2));
  // while the Moon is close it would hide behind Earth from the usual viewpoint, so swing the camera round a little
  if (!S.userCam) { const port = innerWidth < innerHeight, want = Math.atan2(-DM[1], -DM[0]) + (port ? 0.22 : 0.32) + (port ? 0.35 : 0.5) * clamp((16 - a) / 10, 0, 1);
    S.cam.yaw += (want - S.cam.yaw) * Math.min(1, dt * 1.2); }
  D.imp.forEach(m => m[3] += dt); D.imp = D.imp.filter(m => m[3] < 5);
  const k = LunaDeep.params(T);
  if (D.play && k.bomb > 0 && performance.now() > D.nextImp) { const z = Math.random() * 2 - 1, ph = Math.random() * 2 * Math.PI, r = Math.sqrt(1 - z * z);
    D.imp.push([r * Math.cos(ph), r * Math.sin(ph), z, 0]); if (D.imp.length > 4) D.imp.shift(); D.nextImp = performance.now() + (600 + Math.random() * 2400) / (k.bomb * sp); }
  // the dinosaur-killer: 66 million years ago, Chicxulub (21.3 N, 89.5 W)
  const gNow = (LunaDeep.AGE - T) / 1e9, gPrev = D.last >= 0 ? D.last : gNow;
  if (gPrev > 0.066 && gNow <= 0.066) { const la = 21.3 * Math.PI / 180, lo = -89.5 * Math.PI / 180; D.imp.push([Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la), 0]); if (D.imp.length > 4) D.imp.shift(); D.chicx = performance.now(); }
  D.last = gNow;
}
function renderDeep() {
  const D = S.deep, T = LunaDeep.timeAt(D.p), a = moonDist(T), moon = DM.map(v => v * a), now = performance.now() / 1000;
  const o = { inv: inv4(VP), eye: S.deepEye, sun: SUN, moon, moonR: MOON_RE, pix: (40 * Math.PI / 180) / canvas.height, time: now, spin: D.spin, dM: DM, T, imp: D.imp };
  if (!LunaDeep.render(o)) return;
  // the Moon close up, as seen from Earth, in a corner
  const dpr = canvas.width / CSS.w, port = CSS.w < CSS.h, sz = Math.round(clamp(Math.min(CSS.w, CSS.h) * (port ? 0.26 : 0.2), 90, 170)), hb = $('#ideepHud').getBoundingClientRect(), top = port ? Math.max(80, hb.bottom + 10) : 80, x = CSS.w - sz - (port ? 10 : 16);
  const el = $('#ideepInset'); el.style.cssText += `;display:block;left:${x}px;top:${top}px;width:${sz}px;height:${sz}px`;
  const eyeI = moon.map((v, i) => v - DM[i] * MOON_RE * 3.4), VI = lookAt(eyeI, moon, [0, 0, 1]), PI_ = persp(40 * Math.PI / 180, 1, 0.001, 20, 0);
  const vx = Math.round(x * dpr), vy = Math.round(canvas.height - (top + sz) * dpr), vs = Math.round(sz * dpr);
  gl.enable(gl.SCISSOR_TEST); gl.scissor(vx, vy, vs, vs); gl.viewport(vx, vy, vs, vs); gl.clearColor(0.006, 0.008, 0.016, 1); gl.clear(gl.COLOR_BUFFER_BIT);
  LunaDeep.render({ ...o, inv: inv4(mul(PI_, VI)), eye: eyeI, pix: (40 * Math.PI / 180) / vs, onlyMoon: true });
  gl.disable(gl.SCISSOR_TEST); gl.viewport(0, 0, canvas.width, canvas.height);
}
function deepInfo() {
  const D = S.deep, T = LunaDeep.timeAt(D.p), a = moonDist(T), td = deepTides(), i = LunaDeep.eraAt(T), e = LunaDeep.ERAS[i], g = (LunaDeep.AGE - T) / 1e9;
  const ago = g < 0.0005 ? 'today' : g >= 1 ? `${fmt(g, 2)} billion years ago` : g >= 0.001 ? `${fmt(g * 1000, 0)} million years ago` : `${fmt(g * 1e6, 0)} thousand years ago`;
  const since = T < 1e6 ? `${fmt(T / 1e3, 0)} thousand years after the impact` : T < 1e9 ? `${fmt(T / 1e6, 0)} million years after the impact` : `${fmt(T / 1e9, 2)} billion years after the impact`;
  return { T, a, g, i, e, ago, since, dayH: td ? td.dayHours(a * 6371) : NaN, monD: td ? td.monthDays(a * 6371) : NaN, done: D.p >= LunaDeep.TOTAL };
}
function deepUI() {
  const row = $('#iDeepRow'), hudEl = $('#ideepHud'), inset = $('#ideepInset'), on = deepOn();
  if (row) row.hidden = !S.deep; if (hudEl) hudEl.style.display = on && S.tab !== 'time' ? '' : 'none'; if (inset && !on) inset.style.display = 'none';
  if (!S.deep) return null;
  const di = deepInfo();
  $('#iDeepV').textContent = di.done ? 'today' : di.ago; $('#iDeep').value = Math.round(S.deep.p / LunaDeep.TOTAL * 1000);
  $$('#iEras .chip').forEach(b => b.setAttribute('aria-pressed', +b.dataset.era === di.i));
  const chic = S.deep.chicx && performance.now() - S.deep.chicx < 6000;
  const h = `<b style="font-size:16px">${di.done ? 'Today' : di.e[0]}</b><br><span style="color:var(--mute);font-size:13px">${di.done ? '4.5 billion years after the impact' : di.ago}${chic ? ' · <b style="color:#ffb27a">Chicxulub impact: the dinosaurs die out</b>' : ''}</span><br><span style="font-size:12.5px;color:var(--mute)">Day ${Number.isFinite(di.dayH) ? fmt(di.dayH, 1) + ' h' : '–'} · Moon ${fmt(Math.round(di.a * 6371 / 100) * 100)} km (${fmt(di.a, 1)} Earth radii)</span>`;
  if (hudEl.dataset.h !== h) { hudEl.innerHTML = h; hudEl.dataset.h = h; }
  return di;
}

/* ---------------- readouts ---------------- */
const FACES_BTN = `<button class="btn" id="iFaces" style="display:block;margin-top:8px">Why does the Moon have two faces? →</button>`;   // opens twofaces.js, an illustration that feeds nothing back
function speedUI() {
  const row = $('#iSpeedRow'); if (!row) return; const on = !!(S.acc && S.moonState === 'run' && !S.replay) || deepOn(); row.hidden = !on; if (!on) return;
  if (deepOn()) { const sp = S.speed === 'fast' ? 8 : (+S.speed || 1), left = (LunaDeep.TOTAL - S.deep.p) / sp;
    $('#iSpeedV').textContent = left > 1 ? `today in ${left > 90 ? Math.round(left / 60) + ' min' : Math.round(left) + ' s'}` : 'reached today'; return; }
  const d = S.acc.t * LI.T0 / 86400, r = moonRate(d), left = Math.max(0, MOON_DAYS - d) / r;
  $('#iSpeedV').textContent = (S.speed === 'fast' ? `${fmt(r, 1)} days per second` : `${fmt(r * 24, 2)} hours per second`) + (left > 5 ? ` · month done in ${left > 90 ? Math.round(left / 60) + ' min' : Math.round(left) + ' s'}` : '');
}
function updUI() {
  if (!$('#iRO')) return; speedUI();
  const run = S.run, st = S.ens ? S.ens.saved.stats : curStats(), h = S.replay ? S.replay.h : S.hours;
  const eh = ensHTML(); if ($('#iEns').dataset.h !== eh) { $('#iEns').innerHTML = eh; $('#iEns').dataset.h = eh; }
  const btn = $('#iRun');
  btn.textContent = S.deep && !S.replay ? (S.deep.play ? 'Pause' : S.deep.p >= LunaDeep.TOTAL ? 'Play deep time again' : 'Play') : run === 'done' && S.cent && !S.replay ? (!S.cent.ready ? (S.cent.play ? 'Working… (tap to hold)' : 'Working… (held)') : S.cent.play ? 'Pause' : S.cent.u >= 1 ? 'Play again' : 'Play') : run === 'done' && S.moonState === 'run' && !S.replay ? (S.moonPaused ? 'Resume' : 'Pause') : run === 'done' ? (S.playReplay ? 'Pause replay' : 'Play replay') : (run === 'run' || run === 'relax') ? (S.paused ? (S.replay ? 'Play' : 'Resume') : 'Pause') : 'Run';
  btn.disabled = run === 'building';
  const tl = $('#iTime'); tl.disabled = S.snaps.length < 2;
  if (!S.replay && S.snaps.length > 1) tl.value = 1000;
  $('#iTimeV').textContent = run === 'relax' ? 'settling the planets…' : run === 'building' ? 'building…' : h < 0 ? `${fmt(-h, 1)} h before impact` : run === 'idle' ? '' : `${fmt(h, 1)} h after impact`;
  let status = S.err ? `<span style="color:var(--crash)">${S.err}</span>` :
    run === 'building' ? 'Building both planets in hydrostatic balance…' :
    run === 'relax' ? 'Letting the planets settle before the collision…' :
    run === 'run' ? (S.paused ? 'Paused.' : h < 0 ? 'Approaching…' : `Simulating the first ${S.tEnd} hours…`) :
    run === 'done' ? `Done: ${S.tEnd} hours simulated. Drag Replay to scrub.` : '';
  const rows = [];
  const tx = (k, v) => rows.push(`<span>${k}</span><span>${v}</span>`);
  if (st && (h >= 0 || S.ens)) {
    tx('Orbiting disk', `${fmt(st.Md, 2)} Moon masses`);
    tx('Moon it could build', `≈ ${fmt(st.Mmoon, 2)} Moon masses`);
    tx('Iron in the disk', `${fmt(100 * st.ironFrac, 1)}%`);
    tx('Disk made of Theia', Number.isFinite(st.theiaDisk) ? `${fmt(100 * st.theiaDisk, 0)}%` : '–');
    tx('Earth\'s mantle made of Theia', `${fmt(100 * st.theiaMantle, 0)}%`);
    tx('Composition gap (δf<sub>T</sub>)', Number.isFinite(st.dfT) ? `${st.dfT > 0 ? '+' : ''}${fmt(st.dfT, 0)}%` : '–');
    tx('Earth\'s day, once settled', Number.isFinite(st.dayH) && st.dayH < 200 ? `≈ ${fmt(st.dayH, 1)} h` : '–');
    tx('System spin', `${fmt(st.L, 2)} × today's`);
    tx('Vapour in the disk', `${fmt(100 * st.vapour, 0)}%`);
    tx('Escaped to space', `${fmt(st.Mesc, 2)} Moon masses`);
    if (st.clump) tx('Biggest clump', `${fmt(st.clump.mass, 2)} Moons at ${fmt(st.clump.dist, 1)} Earth radii ${st.clump.bound ? '(bound)' : '(loose)'}`);
  }
  const mi = S.acc && !S.replay ? moonInfo() : null, ci = centInfo();
  if (S.moonState === 'skip' && run === 'done') status = 'Done: 24 hours simulated. Too little material reached orbit to build a moon.';
  if (mi) status = S.moonState === 'done'
    ? (mi.outside ? `<b>Moon assembled.</b> After ${fmt(mi.days, 0)} days the disk has become a moon of ${fmt(mi.Mbig, 2)} Moon masses orbiting at ${fmt(mi.a, 1)} Earth radii. The stage-1 scaling predicted ${fmt(S.accInfo.pred, 2)}.`
      : `<b>A month in.</b> The biggest moonlet (${fmt(mi.Mbig, 2)} Moon masses) sits inside the Roche limit at ${fmt(mi.a, 1)} Earth radii, where tides would keep it from holding together. In reality the disk keeps evolving for about a century before the Moon settles outside the limit.`)
    : `<b>Stage 2: building the Moon.</b> Beyond the Roche limit, ${S.accInfo.n0} moonlets collide and merge (the N-body method of Ida et al. 1997). Inside it, tides keep tearing clumps apart, so that material is a hot fluid disk, the glowing ring, holding ${fmt(S.accInfo.disk0, 2)} Moon masses (Salmon & Canup 2012). After a month the model switches to a faster method for the following centuries.${S.moonPaused ? ' Paused.' : ''}`;
  if (S.cent && !S.replay) {
    if (!S.cent.ready) status = '<b>Working out the next thousand years…</b>';
    else if (ci) { const ph = ci.ph, y = ci.yr;
      status = !(ph.mf > 0) ? '<b>No moon formed.</b> Too little material reached orbit beyond the Roche limit, and the inner disk drained onto Earth.' : ci.end || y >= ph.t99 / LI.YR
        ? `<b>The Moon is finished.</b> It reached ${fmt(ph.mf / LI.ML, 2)} Moon masses about ${fmtY(ph.t99 / LI.YR)} after the impact and orbits ${fmt(ph.af, 1)} Earth radii out (${fmt(Math.round(ph.af * 6.371) * 1000)} km; today it's 60 Earth radii). ${fmt(100 * ph.fdf, 0)}% of it came through the inner disk, and ${fmt(ci.fell, 2)} Moon masses rained onto Earth. Salmon & Canup's full simulations (2012) found 0.6–1.1 Moon masses at about 6 Earth radii; this simplified version tends to leave the Moon a little closer. From here, tides raised on Earth carry it outward over billions of years (Orbit → Drifting).`
        : !(ci.M > 0) ? `<b>A disk, but no moon yet.</b> Everything that reached orbit is inside the Roche limit, where tides stop it clumping. The hot disk spreads slowly and part of it drains onto Earth; a moon can only start once it spreads past the limit.`
        : !(y >= ph.tBack / LI.YR)
          ? `<b>The disk creeps back.</b> The Moon's gravity holds the hot inner disk inside the Roche limit. The disk slowly spreads: part of it drains onto Earth, and its push moves the Moon outward through resonances.`
          : `<b>Feeding the Moon.</b> The disk has spread back to the Roche limit. Material that crosses it clumps into moonlets, which ride the disk's resonances out to the Moon and are either swallowed or flung back into the disk.`; }
  }
  if (ci && ci.ph.mf > 0 && (ci.end || ci.yr >= ci.ph.t99 / LI.YR) && !S.ens)
    status += ` <br><b>What happens next.</b> The Moon keeps spiralling outward, pushed by the tides it raises on Earth, while Earth's day lengthens from a few hours toward 24. Today it's 60 Earth radii away and still leaving at 3.8 cm a year, but it will never escape: the drift stops when Earth's day has slowed to match the month. <button class="btn" id="iDrift" style="margin-top:6px">Watch it drift out to today →</button> ${FACES_BTN}`;
  const di = deepUI();
  if (di && !S.ens) status = di.done
    ? `<b>Everything has settled.</b> 4.5 billion years after the impact the Moon is ${fmt(Math.round(di.a * 6371 / 100) * 100)} km away and still drifting out by about 3.8 cm a year, and a day lasts ${fmt(di.dayH, 1)} hours. The scene keeps running: drag to look around, scroll or pinch to zoom out and see the Moon's whole orbit. <button class="btn" id="iDrift" style="margin-top:8px;width:100%">Watch the Moon's drift in the Orbit chapter →</button>`
    : `<b>${di.e[0]}.</b> ${di.e[6]}` + (di.i === 0 ? ` ${FACES_BTN}` : '') + (LunaDeep.isReady() ? '' : ' <i>(loading maps…)</i>');
  if (S.ens) status = `Error-bar check, repeat ${S.ens.i + 1} of ${S.ens.seeds.length}: ${run === 'building' || run === 'relax' ? 'settling the planets' : h < 0 ? 'approaching' : `${fmt(h, 1)} of ${S.tEnd} hours`}…${S.paused ? ' Paused.' : ''}`;
  if ($('#iStatus').dataset.h !== status) { $('#iStatus').innerHTML = status; $('#iStatus').dataset.h = status;
    const fb = $('#iFaces'); if (fb) fb.onclick = () => window.openFaces && window.openFaces('glow');
    const dr = $('#iDrift'); if (dr) dr.onclick = async () => { if (window.setChapter) { await window.setChapter('orbit', 'drift'); if (window.LunaOrbit && LunaOrbit.playDrift) LunaOrbit.playDrift(); } }; }
  if (di) { const mr = [], k = LunaDeep.params(di.T); const tm = (a, v) => mr.push(`<span>${a}</span><span>${v}</span>`);
    tm('When', di.done ? 'today' : di.ago); tm('Since the impact', di.done ? '4.5 billion years' : di.since.replace(' after the impact', ''));
    tm('Earth\'s day', Number.isFinite(di.dayH) ? `${fmt(di.dayH, 1)} hours` : '–'); tm('Month', Number.isFinite(di.monD) ? `${fmt(di.monD, 1)} days` : '–');
    tm('The Moon', `${fmt(Math.round(di.a * 6371 / 100) * 100)} km (${fmt(di.a, 1)} Earth radii)`);
    tm('Dry land', k.ocean < 0.5 ? 'no oceans yet' : `about ${fmt(100 * k.land, 0)}% of the surface`);
    tm('Sun\'s brightness', `${fmt(100 * k.sun, 0)}% of today's`);
    $('#iRO').innerHTML = mr.join('') + `<span style="grid-column:1/-1;color:var(--dim);margin-top:4px">At ${S.tEnd} hours (end of the impact)</span><span hidden></span>` + rows.join('');
    $('#iRO').style.display = ''; }
  else if (ci) { const mr = []; const tm = (k, v) => mr.push(`<span>${k}</span><span>${v}</span>`);
    tm('Time since impact', fmtY(ci.yr));
    tm('The Moon', `${fmt(ci.M, 2)} Moon masses at ${fmt(ci.a, 1)} Earth radii`);
    tm('Came through the inner disk', `${fmt(100 * ci.fd, 0)}%`);
    tm('Moon made of Theia', Number.isFinite(ci.th) ? `${fmt(100 * ci.th, 0)}%${ci.fd > 0.02 && Number.isFinite(ci.mix) ? ` (${fmt(100 * clamp(ci.mix, 0, 1), 0)}% if the inner disk mixed with Earth's mantle)` : ''}` : '–');
    tm('Inner disk left', `${fmt(ci.Md, ci.Md < 0.1 ? 3 : 2)} Moon masses`); tm('Rained onto Earth', `${fmt(ci.fell, 2)} Moon masses`); tm('Moonlets', fmt(ci.n));
    $('#iRO').innerHTML = mr.join('') + `<span style="grid-column:1/-1;color:var(--dim);margin-top:4px">At ${S.tEnd} hours (end of the impact)</span><span hidden></span>` + rows.join('');
    $('#iRO').style.display = ''; }
  else if (mi) { const mr = []; const tm = (k, v) => mr.push(`<span>${k}</span><span>${v}</span>`);
    tm('Days since impact', fmt(mi.days, 1)); tm('Moonlets left', `${mi.n} of ${S.accInfo.n0}`);
    tm(mi.outside ? 'The Moon' : 'Biggest moonlet', `${fmt(mi.Mbig, 2)} Moon masses at ${fmt(mi.a, 1)} Earth radii`);
    tm('Moon made of Theia', Number.isFinite(mi.theia) ? `${fmt(100 * mi.theia, 0)}%` : '–');
    tm('Inner disk', `${fmt(mi.Min, 2)} Moon masses`); tm('Rained back onto Earth', `${fmt(mi.fell, 2)} Moon masses`);
    $('#iRO').innerHTML = mr.join('') + `<span style="grid-column:1/-1;color:var(--dim);margin-top:4px">At ${S.tEnd} hours (end of the impact)</span><span hidden></span>` + rows.join('');
    $('#iRO').style.display = ''; }
  else {
  $('#iRO').innerHTML = rows.join('');
  $('#iRO').style.display = rows.length ? '' : 'none'; }
  $('#iCentRow').hidden = !S.cent;
  if (S.cent) { $('#iCentV').textContent = !S.cent.ready ? 'working…' : ci ? fmtY(ci.yr) : 'replaying the impact'; $('#iCent').disabled = !S.cent.ready; if (S.cent.ready) $('#iCent').value = Math.round(S.cent.u * 1000); drawCentChart(); }
  // scorecard against the real Moon
  if (st && (h >= 3 || S.ens)) {
    const chk = (ok, warn) => ok ? '<b style="color:#8fd18f">✓</b>' : warn ? '<b style="color:#e6c46a">~</b>' : '<b style="color:#e5786b">✗</b>';
    const gap = Math.abs(st.dfT), mm = ci ? ci.M : mi && mi.outside ? mi.Mbig : st.Mmoon, mlab = ci || (mi && mi.outside) ? 'Moon built' : 'Moon-sized?';
    $('#iScore').innerHTML = `<div class="readout" style="grid-template-columns:auto 1fr">
      <span>${chk(mm >= 0.8 && mm <= 1.3, mm >= 0.5)}</span><span>${mlab}: ${fmt(mm, 2)} vs 1.00</span>
      <span>${chk(st.ironFrac < 0.03, st.ironFrac < 0.06)}</span><span>Iron-poor? ${fmt(100 * st.ironFrac, 1)}% (real core ≈1–1.5%)</span>
      <span>${chk(gap <= 15, gap <= 35)}</span><span>Earth-like composition? gap ${fmt(gap, 0)}% (needs ≈0 unless Theia matched Earth)</span>
      <span>${chk(st.L >= 0.85 && st.L <= 1.25, st.L <= 2.8)}</span><span>Right spin? ${fmt(st.L, 2)}× today's${st.L > 1.25 ? ' (excess must be shed)' : ''}</span></div>
      <p class="note" style="margin-top:6px">Until about 10–20 hours the numbers are still moving, because clumps fall back and the disk sorts itself out. Moon mass uses the Ida et al. 1997 scaling and assumes 5% of the disk escapes.</p>`;
  } else $('#iScore').innerHTML = '';
  $('#iCaveat').innerHTML = sim && sim.ready ? `This run uses ${sim.N.toLocaleString()} particles, each a lump of rock about ${fmt(Math.cbrt(sim.mp * 5.9722e24 / 3500) / 1000, 0)} km across. Research runs use 100,000 to 100 million. In the early 1990s a 10,000-particle impact took about a year of computing; here it runs on your graphics chip while you watch.` : '';
  hud(S.ens ? null : st, h);
  chalUI();
}
function hud(st, h) {
  const el = $('#ihud'); if (!el) return; if (deepOn()) { el.style.visibility = 'hidden'; return; }
  const run = S.run;
  let html = '';
  if (run === 'idle') html = '';
  else if (run === 'building' || run === 'relax') html = `<b>Settling planets</b><br><span>${run === 'relax' ? 'hydrostatic balance' : 'building'}</span>`;
  else {
    html = `<b>${h < 0 ? `${fmt(-h, 1)} h to impact` : `+${fmt(h, 1)} h`}</b>`;
    const slow = run === 'run' && !S.paused && !S.replay && S.rate > 0 && S.rate < 0.5 * paceCap();
    const mi = S.acc && !S.replay ? moonInfo() : null, ci = centInfo();
    if (S.cent && !S.cent.ready && !S.replay) html = '<b>The first centuries</b><br><span>working them out…</span>';
    else if (ci) html = `<b>${fmtY(ci.yr)} after impact</b><br><span>Moon ${fmt(ci.M, 2)} M☾ at ${fmt(ci.a, 1)} Earth radii · inner disk ${fmt(ci.Md, 2)} M☾</span>`;
    else if (mi) html = `<b>Day ${fmt(mi.days, 1)}</b><br><span>${mi.outside ? 'Moon' : 'Biggest moonlet'} ${fmt(mi.Mbig, 2)} M☾ at ${fmt(mi.a, 1)} Earth radii · ${mi.n} moonlets</span>`;
    else if (st && h >= 0) html += `<br><span>Disk ${fmt(st.Md, 2)} M☾ · Moon ≈ ${fmt(st.Mmoon, 2)} · ${fmt(100 * st.theiaDisk, 0)}% Theia</span>`;
    if (slow && !mi && !ci) html += `<br><span style="color:var(--dim)">${h < 0 ? 'Running as fast as this device allows' : 'Slower here: hot, fast-moving material needs tiny time steps'}</span>`;
  }
  el.innerHTML = html; el.style.visibility = html ? 'visible' : 'hidden';
}

function fmtY(y) { return y < 1 ? `${fmt(y * 365.25, 0)} days` : y < 10 ? `${fmt(y, 1)} years` : `${fmt(y, 0)} years`; }
// the Moon's mass and distance and the inner disk's mass, from the impact to the end of stage 3, on a log time axis
function drawCentChart() {
  const cv = $('#iChart'); if (!cv || !S.cent || cv.offsetParent === null) return;
  const dpr = Math.min(2, devicePixelRatio || 1), W = cv.clientWidth, H = cv.clientHeight; if (!W) return;
  if (cv.width !== Math.round(W * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
  const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
  const yr = LI.YR, ML = LI.ML, h = S.cent.ready ? S.cent.c.hist : [], tEnd = h.length ? h[h.length - 1].t / yr : 1000;
  const L = 30, Rr = 22, T = 20, B = H - 18, x0 = Math.log10(1 / 365.25), x1 = Math.log10(Math.max(tEnd, 10));
  const X = t => L + (W - L - Rr) * (Math.log10(Math.max(t, 1 / 365.25)) - x0) / (x1 - x0);
  const pts = [...(S.accHist || []).map(r => [r.t / yr, r.M / ML, r.a, r.Md / ML]), ...h.map(r => [r.t / yr, r.moon ? r.moon.m / ML : 0, r.moon ? r.moon.a : NaN, r.Md / ML])];
  const mMax = Math.max(1.2, ...pts.map(p => Math.max(p[1], p[3]))) * 1.05, Ym = v => B - (B - T) * v / mMax, Ya = a => B - (B - T) * a / 8;
  g.font = '10.5px Jost, system-ui, sans-serif'; g.textBaseline = 'middle'; g.lineWidth = 1;
  g.strokeStyle = 'rgba(255,255,255,.12)'; g.fillStyle = 'rgba(235,232,226,.6)'; g.textAlign = 'center';
  for (const [t, lab] of [[1 / 365.25, '1 day'], [1 / 12, '1 month'], [1, '1 yr'], [10, '10'], [100, '100'], [1000, '1,000 yr']]) if (t <= Math.max(tEnd, 10) * 1.01) { const x = X(t); g.beginPath(); g.moveTo(x, T); g.lineTo(x, B); g.stroke(); g.fillText(lab, x, H - 8); }
  g.textAlign = 'right'; for (let v = 0; v <= mMax; v += 0.5) g.fillText(fmt(v, 1), L - 4, Ym(v));
  g.textAlign = 'left'; g.fillStyle = 'rgba(127,178,230,.8)'; for (let a = 0; a <= 8; a += 2) g.fillText(String(a), W - Rr + 4, Ya(a));
  const ph = S.cent.ph; g.setLineDash([3, 3]); g.strokeStyle = 'rgba(255,255,255,.3)';
  for (const t of [ph && ph.tBack / yr, ph && ph.t99 / yr]) if (Number.isFinite(t)) { const x = X(t); g.beginPath(); g.moveTo(x, T); g.lineTo(x, B); g.stroke(); }
  g.setLineDash([]);
  const line = (k, Y, col) => { g.strokeStyle = col; g.lineWidth = 1.8; g.beginPath(); let on = false; for (const p of pts) { if (!Number.isFinite(p[k])) { on = false; continue; } const x = X(p[0]), y = Y(p[k]); if (on) g.lineTo(x, y); else g.moveTo(x, y); on = true; } g.stroke(); };
  line(3, Ym, '#e8913a'); line(2, Ya, '#7fb2e6'); line(1, Ym, '#ebe8e2');
  const ce = centNow(); if (ce) { const x = X(ce.t / yr); g.strokeStyle = 'rgba(255,255,255,.85)'; g.lineWidth = 1; g.beginPath(); g.moveTo(x, T - 2); g.lineTo(x, B); g.stroke(); }
  g.textAlign = 'left'; let lx = L; for (const [lab, col] of [['Moon mass', '#ebe8e2'], ['inner disk', '#e8913a'], ['distance, Earth radii (right)', '#7fb2e6']]) { g.fillStyle = col; g.fillRect(lx, 6, 10, 2.5); g.fillStyle = 'rgba(235,232,226,.8)'; g.fillText(lab, lx + 13, 7); lx += g.measureText(lab).width + 22; }
  g.fillStyle = 'rgba(235,232,226,.6)'; g.save(); g.translate(8, (T + B) / 2); g.rotate(-Math.PI / 2); g.textAlign = 'center'; g.fillText('Moon masses', 0, 0); g.restore();
}
/* ---------------- challenges ----------------
   Each one is judged on the run's final numbers: 24 hours after impact, or after the first thousand years for the
   whole-Moon challenge. Progress is kept in this browser only. */
const GOALS = {
  disk: x => ({ label: 'Orbiting disk', target: `at least ${fmt(x, 1)} Moon masses`, get: st => st.Md, pass: v => v >= x, show: v => `${fmt(v, 2)} Moon masses` }),
  iron: x => ({ label: 'Iron in the disk', target: `under ${x}%`, get: st => 100 * st.ironFrac, pass: v => v < x, show: v => `${fmt(v, 1)}%` }),
  spin: () => ({ label: 'System spin', target: '0.85–1.25× today\'s', get: st => st.L, pass: v => v >= 0.85 && v <= 1.25, show: v => `${fmt(v, 2)}× today's` }),
  gap: x => ({ label: 'Composition gap', target: `within ±${x}%`, get: st => Math.abs(st.dfT), pass: v => v <= x, show: v => `${fmt(v, 0)}%` }),
  moon: x => ({ label: 'Moon after 1,000 years', target: `at least ${fmt(x, 1)} Moon masses`, late: true, get: () => S.moonState === 'skip' && S.run === 'done' ? 0 : S.cent && S.cent.ready ? S.cent.ph.mf / LI.ML : NaN, pass: v => v >= x, show: v => `${fmt(v, 2)} Moon masses` })
};
const CHALLENGES = [
  { id: 'warmup', title: 'A Moon\'s worth', start: 'canonical', auto: true, goals: [GOALS.disk(1.0)],
    text: 'Run the textbook collision and see whether at least one Moon\'s worth of rock is still in orbit a day later. Most of what gets thrown up falls straight back.',
    hints: ['If it falls short, open "Change the collision" and give Theia a little more mass.', 'Low-resolution runs scatter by 10–20%, so a near miss can pass on the next try with slightly different settings.'] },
  { id: 'iron', title: 'Big disk, small core', start: 'canonical', goals: [GOALS.disk(1.5), GOALS.iron(2)],
    text: 'The Moon has a tiny iron core, only 1–2% of its mass, so the disk that made it must have been short of iron. Get at least 1.5 Moon masses into orbit while keeping the iron below 2%.',
    hints: ['A heavier or faster Theia throws more rock into orbit. Hit too hard or too squarely, though, and Theia\'s iron core is shredded into the disk too.', 'Try raising Theia\'s mass a step at a time, keeping the angle near 45° and the speed close to escape speed.'] },
  { id: 'spin', title: 'Slow it down', start: 'halfearths', goals: [GOALS.disk(1.0), GOALS.spin()],
    text: 'Two half-Earths mix so well that the disk matches the planet, but they leave the system spinning two to three times as fast as the real one. Change the collision until its spin matches today\'s, with at least one Moon\'s worth still in orbit.',
    hints: ['The spin comes from how fast and how off-centre the hit is. Try a smaller angle or a slower hit.', 'The textbook collision gets the spin right. Try it and see what it gives up on the Composition gap.'] },
  { id: 'isotopes', title: 'The isotope puzzle', start: 'canonical', goals: [GOALS.disk(1.0), GOALS.gap(15)],
    text: 'Moon rocks are isotopically almost identical to Earth\'s mantle, yet in the textbook collision most of the disk is Theia. Find a collision whose disk matches Earth\'s mantle to within 15%, with at least one Moon\'s worth in orbit.',
    hints: ['Make the two bodies more alike in size, so they mix thoroughly.', 'Or set the proto-Earth spinning fast and hit it with something small and fast, so the disk is mostly Earth\'s own mantle. Both published answers are in the scenario list. Can you find one of your own?'] },
  { id: 'all', title: 'Everything at once', start: 'canonical', goals: [GOALS.disk(1.0), GOALS.iron(3), GOALS.gap(15), GOALS.spin()],
    text: 'Now all four at once: an iron-poor disk big enough for the Moon that matches Earth\'s mantle, made by a system spinning like today\'s. This is the real puzzle. The published collisions that fix the composition all leave too much spin, which something has to remove later. It may not be possible.',
    hints: ['Compare the presets on the scorecard: each one fails a different goal.', 'If a run passes, press "Repeat ×3" to check that it holds up once the noise is averaged out.'] },
  { id: 'moon', title: 'Build the whole Moon', start: 'canonical', goals: [GOALS.moon(0.8)],
    text: 'Follow it all the way. After the first thousand years, end up with a Moon of at least 0.8 Moon masses. At this resolution the textbook collision builds only about two-thirds of one.',
    hints: ['A bigger disk builds a bigger Moon, but only about half of the disk ends up in it. The rest rains onto Earth.', 'Try a heavier Theia or a slightly faster hit, then let the run play through the centuries.'] }
];
const CH_KEY = 'luna-challenges-v1';
function chLoad() { try { return JSON.parse(localStorage.getItem(CH_KEY) || '{}') || {}; } catch (_) { return {}; } }
function chSave(d) { try { localStorage.setItem(CH_KEY, JSON.stringify(d)); } catch (_) {} }
function recipe(info) {
  if (!info) return '';
  const p = info.p, spin = p.spinH ? `, proto-Earth spinning every ${p.spinH} h` : '';
  const how = `Theia ${fmt(p.Mi, 2)} Earth masses hitting a ${fmt(p.Mt, 2)} Earth-mass proto-Earth at ${p.angle}°, ${fmt(p.v, 2)}× escape speed${spin}`;
  return info.preset === 'custom' ? `${how} (your own recipe)` : `${PRESETS[info.preset] ? PRESETS[info.preset].name : ''} preset: ${how}`;
}
function finalStats() { const r = [...S.snaps].reverse().find(x => x.stats); return r ? r.stats : null; }
// live check of the active challenge: each goal passes, fails, or is still settling
function chalEval() {
  const C = CHALLENGES.find(c => c.id === S.chal); if (!C) return null;
  if (S.ens) return { C, goals: [], final: false, pass: false, ens: true };
  if ((S.startTok || 0) <= (S.chalFrom || 0)) return { C, goals: C.goals.map(g => ({ ...g, v: NaN, state: 'wait', settled: false })), final: false, pass: false, fresh: true };
  const done = S.run === 'done', st = done ? finalStats() : curStats(), h = S.replay ? S.replay.h : S.hours;
  const needLate = C.goals.some(g => g.late), lateReady = !needLate || (S.cent && S.cent.ready) || (done && S.moonState === 'skip');
  const goals = C.goals.map(g => {
    const v = st ? g.get(st) : NaN, known = Number.isFinite(v);
    const state = !known ? 'wait' : g.pass(v) ? 'pass' : 'fail';
    return { ...g, v, state, settled: g.late ? lateReady && done : done };
  });
  const final = done && lateReady && goals.every(g => Number.isFinite(g.v));
  return { C, goals, final, pass: final && goals.every(g => g.state === 'pass') };
}
// record a finished attempt once per run
function chalRecord(ev) {
  if (!ev.final || S.chalSeen === S.startTok) return;
  S.chalSeen = S.startTok;
  const d = chLoad(), r = d[ev.C.id] || { tries: 0 }; r.tries++;
  if (ev.pass) { r.done = true; r.when = new Date().toISOString().slice(0, 10); r.recipe = recipe(S.runInfo); r.own = !!(S.runInfo && S.runInfo.preset === 'custom'); }
  d[ev.C.id] = r; chSave(d); S.chalLast = { pass: ev.pass, tries: r.tries }; renderChallenges();
}
function chalUI() {
  const box = $('#iChal'); if (!box) return;
  const ev = S.chal ? chalEval() : null;
  if (!ev) { if (box.dataset.h !== '') { box.innerHTML = ''; box.dataset.h = ''; } return; }
  if (ev.ens) { const html = `<div class="chal"><div class="lab" style="margin:0"><span>Challenge: ${ev.C.title}</span></div><p class="note" style="margin:4px 0 0">The repeats are running. The challenge verdict comes back when they finish.</p></div>`; if (box.dataset.h !== html) { box.innerHTML = html; box.dataset.h = html; } return; }
  chalRecord(ev);
  const r = chLoad()[ev.C.id] || { tries: 0 }, icon = g => !g.settled && g.state !== 'pass' && g.state !== 'fail' ? '<b style="color:var(--dim)">…</b>' : g.state === 'pass' ? `<b style="color:${g.settled ? '#8fd18f' : '#b9d8b9'}">✓</b>` : g.state === 'fail' ? `<b style="color:${g.settled ? '#e5786b' : '#d9aaa4'}">✗</b>` : '<b style="color:var(--dim)">…</b>';
  const rows = ev.goals.map(g => `<span>${icon(g)}</span><span>${g.label}: ${Number.isFinite(g.v) ? g.show(g.v) : '–'} <small style="color:var(--dim)">(${g.target})</small></span>`).join('');
  let verdict = '';
  if (ev.final && ev.pass) verdict = `<p class="note" style="margin:6px 0 0;color:#8fd18f"><b>Solved!</b> ${S.runInfo && S.runInfo.preset === 'custom' ? 'And with a collision of your own design.' : 'Now try it with a collision of your own design.'}${ev.C.id === 'all' ? ' Press "Repeat ×3" below to see if it survives the noise.' : ''}</p>`;
  else if (ev.final) { const k = Math.min(ev.C.hints.length, r.tries || 1); verdict = `<p class="note" style="margin:6px 0 0"><b>Not yet</b>: ${ev.goals.filter(g => g.state === 'pass').length} of ${ev.goals.length} goals met. Hint: ${ev.C.hints.slice(0, k).join(' ')}</p>`; }
  else if (ev.goals.some(g => g.late) && S.run === 'done') verdict = '<p class="note" style="margin:6px 0 0">Waiting for the first thousand years to be worked out…</p>';
  else if (ev.fresh) verdict = `<p class="note" style="margin:6px 0 0">Start with ${PRESETS[ev.C.start].name === 'Canonical' ? 'the textbook collision' : `the ${PRESETS[ev.C.start].name} collision`}, or open "Change the collision" and design your own, then run it.</p><button class="btn pri" id="chRun" style="width:100%;margin-top:8px">Run this collision</button>`;
  else if (S.run !== 'idle') verdict = `<p class="note" style="margin:6px 0 0">${S.hours >= 0 ? 'The numbers keep moving until near the end, as clumps fall back and the disk sorts itself out. ' : ''}The verdict comes at ${S.tEnd} hours.</p>`;
  const conf = ev.C.id === 'all' && ev.pass && S.ensResult && S.ensResult.n >= 2 ? (() => { const m = k => (S.ensResult.rows.find(x => x.k === k) || {}).m, ok = m('Md') >= 1 && m('ironFrac') < 3 && Math.abs(m('dfT')) <= 15 && m('L') >= 0.85 && m('L') <= 1.25;
    if (ok) { const d = chLoad(); if (!(d.all && d.all.confirmed)) { d.all = { ...(d.all || {}), confirmed: true }; chSave(d); renderChallenges(); } }
    return `<p class="note" style="margin:4px 0 0">${ok ? '<b style="color:#8fd18f">Confirmed:</b> the average of the repeats passes too.' : '<b>Not confirmed:</b> averaged over the repeats, at least one goal fails, so the pass was partly luck.'}</p>`; })() : '';
  const html = `<div class="chal"><div class="lab" style="margin:0 0 4px"><span>Challenge: ${ev.C.title}</span><b>${r.done ? 'solved ✓' : r.tries ? `${r.tries} ${r.tries === 1 ? 'try' : 'tries'}` : ''}</b></div>
    <div class="readout" style="grid-template-columns:auto 1fr">${rows}</div>${verdict}${conf}
    <div class="btnrow" style="margin-top:8px"><button class="btn" id="chAdjust">Change the collision</button><button class="btn" id="chLeave">Leave challenge</button></div></div>`;
  if (box.dataset.h !== html) { box.innerHTML = html; box.dataset.h = html; }
}
function renderChallenges() {
  const box = $('#chList'); if (!box) return;
  const d = chLoad(), n = CHALLENGES.filter(c => d[c.id] && d[c.id].done).length;
  box.innerHTML = `<div class="row"><p class="note" style="margin-top:0">Each challenge is judged on the numbers 24 hours after impact (the last one after the first thousand years). With a few thousand particles, results scatter by roughly 10–20% between runs, so a narrow pass may not repeat. Solved <b>${n} of ${CHALLENGES.length}</b>.</p></div>` +
    CHALLENGES.map((c, i) => { const r = d[c.id] || {};
      return `<div class="row chcard"><div class="lab"><span>${i + 1}. ${c.title}</span><b>${r.done ? (r.own ? 'solved ✓ · own recipe' : 'solved ✓') + (r.confirmed ? ' · confirmed' : '') : r.tries ? `${r.tries} ${r.tries === 1 ? 'try' : 'tries'}` : ''}</b></div>
        <p class="note" style="margin:2px 0 6px">${c.text}</p><p class="note" style="margin:0 0 6px;color:var(--dim)">Goals: ${c.goals.map(g => `${g.label.toLowerCase()} ${g.target}`).join('; ')}.</p>
        ${r.recipe ? `<p class="note" style="margin:0 0 6px">Solved with: ${UI.esc(r.recipe)}</p>` : ''}
        <button class="btn${S.chal === c.id ? '' : ' pri'}" data-ch="${c.id}" style="width:100%">${S.chal === c.id ? 'In progress: go to it' : r.done ? 'Play again' : 'Start'}</button></div>`; }).join('') +
    `<div class="row"><button class="btn" id="chReset" style="width:100%">Clear my progress</button></div>`;
}
function chalStart(id) {
  const C = CHALLENGES.find(c => c.id === id); if (!C) return;
  S.chal = id; S.chalSeen = null; S.chalFrom = S.startTok || 0; choosePreset(C.start, false); setTab('impact');
  if (C.auto) start(); else { const a = $('#iAdjust'); if (a) a.open = true; }
  renderChallenges(); updUI();
  const b = $('#iChal'); if (b) b.scrollIntoView({ block: 'nearest' });
}
/* ---------------- timescales chart ---------------- */
const T = { log: true };
function drawTime() {
  const dpr = c2.width / innerWidth, W = innerWidth, H = innerHeight;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H); ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
  const phone = W < 760, top = 70, bottom = phone ? Math.max(H - dockOverlap() - 16, 300) : H - 20, tight = bottom - top < 470;
  const left = phone ? 16 : 420, right = W - (phone ? 16 : 30);
  const usable = bottom - top, split = top + usable * 0.6;
  ctx.font = `${phone ? 12 : 13}px Jost, system-ui, sans-serif`; ctx.textBaseline = 'middle';
  // panel A: assembly time (log hours)
  const HR = 1, DAY = 24, YR = 8766, KYR = YR * 1e3, MYR = YR * 1e6;
  const lo = 1, hi = 3e8 * YR / YR * YR / 1; // up to 300 Myr
  const xA = h => left + (right - left) * (T.log ? (Math.log10(h) - Math.log10(lo)) / (Math.log10(3e8 * YR) - Math.log10(lo)) : h / (3e8 * YR));
  void hi;
  ctx.fillStyle = '#ebe8e2'; ctx.textAlign = 'left'; ctx.font = `600 ${phone ? 14 : 16}px Jost, system-ui, sans-serif`; ctx.fillText('How long the Moon took to assemble', left, top);
  ctx.font = `${phone ? 11.5 : 13}px Jost, system-ui, sans-serif`;
  const axisY = split - 26;
  const ticks = [[1, '1 h'], [DAY, '1 day'], [30 * DAY, '1 month'], [YR, '1 yr'], [100 * YR, '100 yr'], [KYR * 10, '10 kyr'], [MYR, '1 Myr'], [100 * MYR, '100 Myr']];
  ctx.strokeStyle = 'rgba(255,255,255,.12)'; ctx.fillStyle = '#a19e98'; ctx.textAlign = 'center';
  ticks.forEach(([h, t]) => { const x = xA(h); if (x < left - 1 || x > right + 1) return; ctx.beginPath(); ctx.moveTo(x, top + 18); ctx.lineTo(x, axisY); ctx.stroke(); if (!phone || (t !== '1 month' && t !== '10 kyr')) ctx.fillText(t, x, axisY + 12); });
  // simulation band (first day)
  ctx.fillStyle = 'rgba(90,169,230,.16)'; ctx.fillRect(xA(1), top + 18, xA(30 * DAY) - xA(1), axisY - top - 18);
  ctx.fillStyle = '#9fd0ff'; ctx.textAlign = 'left'; ctx.fillText('this chapter\'s simulation', xA(1) + 4, top + 30);
  const rows = [
    ['Direct capture', [[3, 12, '#f2c24f']], '≈5 h', 'Kegerreis 2022; Denton 2026'],
    ['Debris disk', [[2 * 7 * DAY, 120 * DAY, '#e8923a'], [120 * DAY, 100 * YR, 'rgba(232,146,58,.55)']], '40% within months, the rest over ≈100 yr', 'Ida 1997; Salmon & Canup 2012'],
    ['Synestia', [[0.5 * YR, 50 * YR, '#e5544b']], 'tens of years', 'Lock et al. 2018'],
    ['Many impacts', [[1 * MYR, 100 * MYR, '#b48cf2']], '≈20 hits, Myr apart', 'Rufu et al. 2017']
  ];
  const rh = (axisY - top - 40) / rows.length;
  rows.forEach(([name, bars, lab, src], i) => {
    const y = top + 40 + rh * (i + 0.5) + 14;
    bars.forEach(([a, b, col]) => { ctx.fillStyle = col; const x0 = xA(a), x1 = xA(b); ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x0, y - 7, Math.max(x1 - x0, 4), 14, 7) : ctx.rect(x0, y - 7, Math.max(x1 - x0, 4), 14); ctx.fill(); });
    const xEnd = xA(bars[bars.length - 1][1]), xStart = xA(bars[0][0]);
    const line1 = tight ? `${name} · ${lab}` : name, line2 = phone ? lab : `${lab} · ${src}`;
    ctx.font = `500 ${phone ? 12.5 : 14}px Jost, system-ui, sans-serif`; const w1 = ctx.measureText(line1).width;
    ctx.font = `${phone ? 11.5 : 13}px Jost, system-ui, sans-serif`; const w2 = ctx.measureText(line2).width;
    const wMax = Math.max(w1, w2), tx = clamp(xStart, left, right - wMax);
    ctx.textAlign = 'left';
    ctx.font = `500 ${phone ? 12.5 : 14}px Jost, system-ui, sans-serif`; ctx.fillStyle = '#ebe8e2';
    if (tight) { const t1 = line1; ctx.fillText(t1, clamp(xStart, left, right - ctx.measureText(t1).width), y - 16); }
    else { ctx.fillText(line1, tx, y - 30); ctx.font = `${phone ? 11.5 : 13}px Jost, system-ui, sans-serif`; ctx.fillStyle = '#a19e98'; ctx.fillText(line2, tx, y - 15); }
    void xEnd;
  });
  // panel B: absolute ages
  const yB = split + 20, ax2 = bottom - 30;
  ctx.fillStyle = '#ebe8e2'; ctx.textAlign = 'left'; ctx.font = `600 ${phone ? 14 : 16}px Jost, system-ui, sans-serif`; ctx.fillText('When it happened (billions of years ago)', left, yB);
  ctx.font = `${phone ? 11.5 : 13}px Jost, system-ui, sans-serif`;
  const g0 = 4.58, g1 = 4.30, xB = g => left + (right - left) * (g0 - g) / (g0 - g1);
  ctx.strokeStyle = 'rgba(255,255,255,.25)'; ctx.beginPath(); ctx.moveTo(xB(g0), ax2); ctx.lineTo(xB(g1), ax2); ctx.stroke();
  ctx.fillStyle = '#a19e98'; ctx.textAlign = 'center';
  [4.55, 4.5, 4.45, 4.4, 4.35, 4.3].forEach(g => { const x = xB(g); ctx.beginPath(); ctx.moveTo(x, ax2 - 4); ctx.lineTo(x, ax2 + 4); ctx.stroke(); ctx.fillText(g.toFixed(2), x, ax2 + 14); });
  // impact window 10–190 Myr after 4.567
  const s0 = 4.567;
  ctx.fillStyle = 'rgba(232,146,58,.18)'; ctx.fillRect(xB(s0 - 0.010), yB + 18, xB(s0 - 0.190) - xB(s0 - 0.010), ax2 - yB - 26);
  ctx.fillStyle = '#e8923a'; ctx.textAlign = 'left'; ctx.fillText('impact window, 10–190 Myr after first solids', xB(s0 - 0.010) + 4, yB + 30);
  const marks = [[s0, 'First solids', '4.567', '#ebe8e2'], [4.51, 'Zircons: crust by 4.51', 'Barboni 2017', '#f2c24f'], [4.35, 'Rock ages cluster', 'young Moon, or tidal remelting (Nimmo 2024)', '#e5544b']];
  marks.forEach(([g, t, sub, col], i) => {
    const gap = clamp((ax2 - 24 - (yB + 46)) / 3, 14, 34), x = xB(g), y = yB + 46 + i * gap;
    ctx.strokeStyle = col; ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(x, y + 8); ctx.lineTo(x, ax2 - 4); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = col; ctx.beginPath(); ctx.arc(x, ax2, 4, 0, 7); ctx.fill();
    const showSub = gap >= 28, w = Math.max(ctx.measureText(t).width, showSub ? ctx.measureText(sub).width : 0), alignRight = x + w + 8 > right;
    ctx.textAlign = alignRight ? 'right' : 'left'; const tx = alignRight ? x - 6 : x + 6;
    ctx.fillStyle = col; ctx.fillText(t, tx, y); if (showSub) { ctx.fillStyle = '#a19e98'; ctx.fillText(sub, tx, y + 15); }
  });
  ctx.textAlign = 'left';
}

/* ---------------- input ---------------- */
function bindPointer() {
  const P = new Map(); let pinch = null;
  canvas.addEventListener('pointerdown', e => { if (e.isPrimary) P.clear(); try { canvas.setPointerCapture(e.pointerId); } catch (_) {} P.set(e.pointerId, { x: e.clientX, y: e.clientY }); pinch = null; });
  canvas.addEventListener('pointermove', e => {
    if (!P.has(e.pointerId)) return; const p = P.get(e.pointerId), dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
    if (P.size === 1) { S.cam.yaw -= dx * 0.006 * Math.sign(Math.cos(S.cam.pitch) || 1); S.cam.pitch = Math.atan2(Math.sin(S.cam.pitch + dy * 0.006), Math.cos(S.cam.pitch + dy * 0.006)); S.userCam = true; S.dirty = true; }
    else if (P.size === 2) { const [a, b] = [...P.values()], d = Math.hypot(a.x - b.x, a.y - b.y); if (pinch) S.cam.dist = clamp(S.cam.dist * pinch / d, 1.5, S.deep ? 300 : 80); pinch = d; S.userCam = true; S.dirty = true; }
  });
  const up = e => { P.delete(e.pointerId); pinch = null; };
  canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up); canvas.addEventListener('lostpointercapture', up);
  canvas.addEventListener('wheel', e => { e.preventDefault(); S.cam.dist = clamp(S.cam.dist * Math.exp(e.deltaY * 0.0012), 1.5, S.deep ? 300 : 80); S.userCam = true; S.dirty = true; }, { passive: false });
  canvas.addEventListener('dblclick', () => { if (S.deep) { deepDefaultCam(); S.userCam = false; S.dirty = true; return; } S.cam = { yaw: -0.55, pitch: 1.0, dist: sim && sim.ready ? fitDist(S.hours > 2 ? 6 : startExtent()) : 12 }; S.userCam = false; S.dirty = true; });
}

/* ---------------- loop ---------------- */
function frame(now) {
  if (!active) return;
  raf = requestAnimationFrame(frame);
  const dt = Math.max(0, Math.min(0.1, (now - last) / 1000)); last = now;
  if (window.LunaFaces && LunaFaces.isOpen) { S.lastSync += dt * 1000; return; } // the "two faces" cutaway covers the screen: hold still
  if (sim && sim.ready && (S.run === 'run' || S.run === 'relax') && !S.paused) {
    if (S.replay) leaveReplay();
    // pacing: simulated time is never shown faster than paceCap() hours per real second. When the physics needs tiny
    // steps (hot, fast material) the computer sets the pace instead, and the HUD says so.
    const paced = S.run === 'run' && !S.ens;
    if (paced) S.paceH = Math.min((S.paceH ?? S.hours) + paceCap() * dt, S.hours + paceCap() * 0.3);
    if (!paced || S.hours <= S.paceH) {
      for (let i = 0; i < S.spf; i++) sim.step();
      S.frames++; S.steps += S.spf;
      if (S.steps >= 8) { S.steps = 0; sync(now); }
    } else { S.lastSync += dt * 1000; } // waiting for the clock: don't let the frame-time controller read this as a fast frame
  }
  if (S.acc && S.moonState === 'run' && !S.moonPaused && !S.replay) moonStep(now);
  if (S.cent && !S.cent.ready) { if (S.cent.c.advance(innerWidth < 760 ? 10 : 14)) { S.cent.ready = true; S.cent.ph = S.cent.c.phases(); S.centUI = 0; updUI(); } }
  else if (S.cent && S.cent.play && !S.replay) { S.cent.u = Math.min(1, S.cent.u + dt / CENT_SECS); if (S.cent.u >= 1) S.cent.play = false; if (now - (S.centUI || 0) > 200 || !S.cent.play) { S.centUI = now; updUI(); } }
  // when the first thousand years end, carry on into deep time (not during error-bar repeats)
  if (S.cent && S.cent.ready && !S.cent.play && S.cent.u >= 1 && !S.deep && !S.ens && !S.replay && S.cent.ph && S.cent.ph.mf > 0 && window.LunaDeep) deepStart();
  if (deepOn()) { deepStep(dt); if (now - (S.deepUI || 0) > 250) { S.deepUI = now; updUI(); } }
  if (!S.userCam && S.acc && !S.replay && !S.deep) { const ce = centNow(), want = fitVis(ce && ce.moon ? Math.max(4.6, ce.moon.a * 1.2) : 4.6); S.cam.dist += (want - S.cam.dist) * Math.min(1, dt * 0.8); }
  if (!S.userCam && S.run === 'run' && S.hours > 0.3) { const want = fitDist(Math.min(6.5, Math.max(3.2, startExtent() * 0.8) + S.hours * 0.6)); S.cam.dist += (want - S.cam.dist) * Math.min(1, dt * 0.8); }
  if (S.playReplay && S.replay) {
    const h0 = S.snaps[0].h, h1 = S.snaps[S.snaps.length - 1].h, du = dt * 1.6 / Math.max(h1 - h0, 1);
    const u = S.replay.u + du; if (u >= 1) { S.playReplay = false; scrub(1); if (S.run !== 'done') S.paused = false; } else scrub(u);
    $('#iTime').value = Math.round(S.replay ? S.replay.u * 1000 : 1000);
  }
  render();
}
async function open(tab) {
  if (!S.built) {
    buildDOM(); bindPointer(); sliders(); blurb(); legend(); S.built = true;
    addEventListener('resize', () => { if (active) resize(); });
    try { initGL(); } catch (e) { console.error(e); S.err = `${e.message} The Timescales and Evidence tabs still work.`; }
  }
  active = true; $('#idock').style.display = ''; resize(); setTab(tab && TABS.some(t => t[0] === tab) ? tab : S.tab);
  if (innerWidth < 760) expand(false);
  updUI();
  last = performance.now(); cancelAnimationFrame(raf); raf = requestAnimationFrame(frame);
  if (gl && S.run === 'idle') start();
}
function close() {
  active = false; cancelAnimationFrame(raf);
  for (const el of [canvas, c2, $('#ilabels'), $('#idock'), $('#ihud'), $('#ideepHud'), $('#ideepInset')]) if (el) el.style.display = 'none';
}
function about() {
  UI.openInfo(`<h2>Origin</h2><p class="en">How a collision made the Moon</p>
  <p>The Impact tab runs a real hydrodynamics simulation on your graphics chip, the same method (smoothed-particle hydrodynamics) used in the research papers, at lower resolution. Each particle carries mass, velocity and heat. Gravity is computed exactly between every pair of particles, and pressure comes from the Tillotson equation of state for rock (olivine) and iron.</p>
  <h3>How the result is read</h3><p>After the collision, each particle's orbit around the new Earth is worked out. If its closest approach clears the planet it belongs to the disk; if it's moving faster than escape speed it is lost; otherwise it falls back. This follows Canup &amp; Asphaug (2001). The Moon that a disk can build comes from the scaling of Ida, Canup &amp; Stewart (1997). The composition gap δf<sub>T</sub> compares how much Earth material is in the disk with how much is in the planet's mantle. Zero means identical, and −100% means the disk is all Theia.</p>
  <h3>Checked against the literature</h3><p>Canonical preset, 4,096 particles, 24 simulated hours:</p><ul><li>The disk peaks near 2 Moon masses 2–4 hours after impact. It ends the day at about 1.1, because low-resolution disks slowly leak inward.</li><li>The disk is about 79% Theia, against 9% for Earth's mantle (δf<sub>T</sub> ≈ −77%).</li><li>Under 1% iron, about 17% vapour, and angular momentum within 2% of today's Earth–Moon value.</li></ul><p>For comparison, published canonical runs give disks that are 70–80% Theia, δf<sub>T</sub> between −90% and −70%, and 10–20% vapour. A Moon-sized moon needs a disk of about 1.3–3 Moon masses, so at this resolution the disk comes out a little light. Six hours in, Earth's settled day comes out at about 5.8 hours.</p><p>The other presets reproduce their papers' main results too. Half-Earths gives a composition gap of about +7%, so disk and planet are nearly identical, but 2.7× today's angular momentum. In the fast-spinning Earth, the disk is almost entirely Earth's own mantle (gap about +4%), and the impactor is mostly vaporised or lost to space.</p>
  <h3>Stage 2: the first month</h3><p>At 24 hours the disk is split in two, following the hybrid model of Salmon &amp; Canup (2012). Material whose orbit would settle beyond the Roche limit becomes a few hundred moonlets in an N-body run: they feel the gravity of Earth and of each other, and merge when they touch (the method of Ida, Canup &amp; Stewart 1997 and Kokubo, Ida &amp; Makino 2000). Material that would settle inside the limit can't hold together, because tides keep shearing clumps apart. It's treated as a hot fluid disk, the glowing ring, that spreads only as fast as it can radiate its heat away from a surface at about 2,000 K (Thompson &amp; Stevenson 1988). The disk pushes on the moonlets through orbital resonances and they push back, so a growing Moon holds the disk inside the limit. Moonlets that stray within 2 Earth radii are torn apart and join the disk.</p><p>With the fluid disk turned off, this engine reproduces the classic N-body result to within about 6% (0.56 against 0.54, 0.50 against 0.53, and 0.88 against 0.90 Moon masses on standard test disks).</p>
  <h3>Stage 3: the first centuries</h3><p>After a month the model switches to an orbit-averaged version of the same physics, which is fast enough to follow a thousand years. The inner disk drains onto Earth at its inner edge while spreading outward. Once it reaches the Roche limit again, the material that crosses it clumps into moonlets the size Goldreich &amp; Ward (1973) predict. They ride the disk's resonances outward until they reach the Moon. Neighbours closer than about 3½ Hill radii (the zone each body's gravity controls) can't stay apart: they merge, with a chance of about √(radius ÷ Hill radius), or the smaller one is flung a few Hill radii away and the Moon recoils.</p><h3>Stage 4: deep time</h3><p>When the first thousand years are done the run keeps going, era by era, to today: the magma ocean freezes, steam rains out into a global ocean, continents rise, oxygen arrives, ice comes and goes, plants turn the land green, and the Moon drifts out from a few Earth radii to sixty while its maria flood with lava. The Moon's distance and the length of the day come from the same tidal model as the Orbit chapter. The dates follow the geological record; the shapes of the ancient continents are invented (today's map shrunk and warped), and the colours of oceans, haze and clouds are artistic. VALIDATION §4b has the details.</p><p>Checked against Salmon &amp; Canup's published runs, the model matches several of their results. The disk spreads back to the Roche limit after several decades. The Moon takes a few hundred years to finish, and 9–46% of it comes through the inner disk (they found 5–65%). It's a little more efficient than their full simulations, putting 43–58% of the disk into the Moon against their 20–50%. It also leaves the Moon closer: about 1.6–1.8 times the Roche limit, against their 2.15. Both differences come from treating close encounters on average rather than one by one. Tides raised on Earth, which push the Moon outward afterwards, aren't included at this stage.</p>
  <h3>Challenges</h3><p>The Challenges tab turns the scorecard into six puzzles, from getting a Moon's worth of rock into orbit to matching every property of the real Moon at once. Each is judged on the run's final numbers. The fifth, "Everything at once", is an open research problem: the published collisions that match the Moon's composition leave the Earth–Moon system spinning too fast, and something such as a resonance with the Sun has to drain the excess later (Ćuk &amp; Stewart 2012). Progress is saved in your browser only.</p>
  <h3>Simplifications</h3><ul><li>Single runs are noisy. After a run, "Repeat ×3" reruns the same collision with the particles placed differently and shows the spread.</li><li>4,000–16,000 particles, against 10⁵–10⁸ in research runs. Kegerreis et al. (2022) showed that resolution can change whether a Moon forms directly.</li><li>The Tillotson equation of state handles shocks and compression well but treats vaporisation crudely. Iron is too compressible at core pressures, so the simulated cores are a little small. There's no rock strength, which Denton et al. (2026) found can matter.</li><li>Temperatures shown are the heating from the impact (energy ÷ heat capacity), ignoring melting and vaporisation energy.</li><li>The hydrodynamics covers the first day, the N-body stage the first month, and the orbit-averaged stage the next thousand years. Synestia cooling, Earth's tides and moonlet mergers between separate impacts aren't simulated; the Timescales tab shows them from published models.</li></ul>
  <h3>Sources</h3><ul>
  <li>Canup &amp; Asphaug 2001, Nature 412, 708 · Canup 2004, Icarus 168, 433 · Canup 2012, Science 338, 1052</li>
  <li>Ćuk &amp; Stewart 2012, Science 338, 1047 · Reufer et al. 2012, Icarus · Rufu, Aharonson &amp; Perets 2017, Nature Geoscience 10, 89</li>
  <li>Lock et al. 2018, JGR Planets 123, 910 · Kegerreis et al. 2022, ApJL 937, L40 · Denton et al. 2026, ApJL (doi 10.3847/2041-8213/ae91e9)</li>
  <li>Ida, Canup &amp; Stewart 1997, Nature 389, 353 · Kokubo, Ida &amp; Makino 2000, Icarus 148, 419 · Salmon &amp; Canup 2012, ApJ 760, 83 · Thompson &amp; Stevenson 1988, ApJ 333, 452 · Ward &amp; Cameron 1978, LPSC 9 · Goldreich &amp; Ward 1973, ApJ 183, 1051 · Goldreich &amp; Tremaine 1980, ApJ 241, 425 · Gladman 1993, Icarus 106, 247 · Canup et al. 2023, "Origin of the Moon" (New Views of the Moon II)</li>
  <li>Young et al. 2016, Science 351, 493 · Hopp et al. 2025, Science 390, 819 · Wang &amp; Jacobsen 2016, Nature 538, 487 · Yuan et al. 2023, Nature 623, 95</li>
  <li>Barboni et al. 2017, Science Advances 3, e1602365 · Nimmo, Kleine &amp; Morbidelli 2024, Nature 636, 598</li>
  <li>Tillotson parameters: Reinhardt &amp; Stadel 2017, MNRAS 467, 4252 (olivine from Marinova et al. 2011; iron from Benz et al. 1987)</li></ul>`);
}
window.LunaOrigin = { open, close, about };
// development hook (?dev=1 only): load recorded snapshots and scrub through them with the real renderer
if (/[?&]dev=1\b/.test(location.search)) window.LunaOriginDev = {
  S, scrub, sim: () => sim,
  inject(snaps) { const N = sim.N; S.paused = true; if (S.run === 'relax' || S.run === 'building') S.run = 'run';
    S.snaps = snaps.map(s => { const pos = new Float32Array(N * 3), hv = new Uint16Array(N * 5);
      for (let k = 0; k < N; k++) { for (let j = 0; j < 3; j++) { pos[k * 3 + j] = s.pos[k * 4 + j]; hv[k * 5 + j] = toHalf(s.vel[k * 4 + j]); } hv[k * 5 + 3] = toHalf(s.pos[k * 4 + 3]); hv[k * 5 + 4] = toHalf(s.vel[k * 4 + 3]); }
      let fate = null, stats = null;
      if (s.h > 0) { const st = sim.analyse({ pos: new Float32Array(s.pos), vel: new Float32Array(s.vel) }); fate = st.cls; if (st.clump) { const m = st.clump.members, c = [0, 0, 0]; m.forEach(k => { fate[k] = 3; for (let j = 0; j < 3; j++) c[j] += s.pos[k * 4 + j]; }); st.clump.pos = c.map(v => v / m.length); delete st.clump.members; } delete st.cls; stats = st; }
      return { h: s.h, pos, hv, fate, stats }; }); },
  // put the last injected snapshot into the simulation itself, analyse it and start the moonlet stage, as at the end of a run
  finish(s) { sim.relax = false; sim.upload(sim.tPos[sim.cur], new Float32Array(s.pos)); sim.upload(sim.tVel[0], new Float32Array(s.vel));
    S.replay = null; S.hours = s.h; takeSnap(true); S.run = 'done'; S.paused = false; startMoon(); updUI(); } };
})();
