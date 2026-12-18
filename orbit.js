/* Luna — Phase 2: Orbit & eclipses.
   Loaded on demand by index.html. Uses the page's THREE global and window.LunaUI helpers.
   Ephemeris: low-precision Meeus-style series (checked against every eclipse of 2025–2027: right type, maximum within ~15 min). */
(() => {
'use strict';
const DEG = Math.PI / 180, $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const UI = window.LunaUI, esc = UI.esc, clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const RE = 6371, RM = 1737.4, RS = 695700, AU = 149597870.7, MU = 403503; // km; km³/s² for Earth+Moon
const EPS = 23.4393 * DEG, J2000 = Date.UTC(2000, 0, 1, 12);
const dOf = ms => (ms - J2000) / 864e5, msOf = d => J2000 + d * 864e5;
const wrap180 = a => ((a % 360) + 540) % 360 - 180;
const fmt = (v, n = 0) => v.toLocaleString(undefined, { maximumFractionDigits: n, minimumFractionDigits: n });

/* ---------------- ephemeris ---------------- */
function sun(d) {
  const g = (357.529 + 0.98560028 * d) * DEG, q = 280.459 + 0.98564736 * d;
  return { lam: q + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g), R: 1.00014 - 0.01671 * Math.cos(g) - 0.00014 * Math.cos(2 * g) };
}
function moon(d) {
  const L = 218.3164477 + 13.17639648 * d, M = (134.9633964 + 13.06499295 * d) * DEG, F = (93.2720950 + 13.22935024 * d) * DEG;
  const Ms = (357.5291092 + 0.98560028 * d) * DEG, D = (297.8501921 + 12.19074912 * d) * DEG, s = Math.sin, c = Math.cos;
  const lam = L + 6.288774 * s(M) + 1.274027 * s(2 * D - M) + 0.658314 * s(2 * D) + 0.213618 * s(2 * M) - 0.185116 * s(Ms) - 0.114332 * s(2 * F)
    + 0.058793 * s(2 * D - 2 * M) + 0.057066 * s(2 * D - Ms - M) + 0.053322 * s(2 * D + M) + 0.045758 * s(2 * D - Ms) - 0.040923 * s(Ms - M) - 0.034720 * s(D) - 0.030383 * s(Ms + M);
  const beta = 5.128122 * s(F) + 0.280602 * s(M + F) + 0.277693 * s(M - F) + 0.173237 * s(2 * D - F) + 0.055413 * s(2 * D - M + F) + 0.046271 * s(2 * D - M - F) + 0.032573 * s(2 * D + F) + 0.017198 * s(2 * M + F);
  const dist = 385000.56 - 20905.355 * c(M) - 3699.111 * c(2 * D - M) - 2955.968 * c(2 * D) - 569.925 * c(2 * M) + 48.888 * c(Ms) + 246.158 * c(2 * D - 2 * M)
    - 152.138 * c(2 * D - Ms - M) - 170.733 * c(2 * D + M) - 204.586 * c(2 * D - Ms) - 129.620 * c(Ms - M) + 108.743 * c(D) + 104.755 * c(Ms + M);
  return { lam, beta, dist, L, node: 125.0445 - 0.0529539 * d };
}
const elong = d => wrap180(moon(d).lam - sun(d).lam);
function ecl(lamDeg, betaDeg, r) { const l = lamDeg * DEG, b = betaDeg * DEG; return new THREE.Vector3(r * Math.cos(b) * Math.cos(l), r * Math.sin(b), -r * Math.cos(b) * Math.sin(l)); }
function nextSyzygy(d0, target) {
  const f = x => wrap180(elong(x) - target);
  let a = d0 + 0.02, fa = f(a);
  for (let i = 0; i < 90; i++) {
    const b = a + 0.5, fb = f(b);
    if (fa < 0 && fb >= 0 && fb - fa < 90) { let lo = a, hi = b, flo = fa; for (let k = 0; k < 40; k++) { const m = (lo + hi) / 2, fm = f(m); if (flo * fm <= 0) hi = m; else { lo = m; flo = fm } } return (lo + hi) / 2 }
    a = b; fa = fb;
  }
  return null;
}
function minSep(d, solar) { // geocentric minimum separation (deg) near a syzygy, and when
  let best = 9, bd = d;
  for (let k = -60; k <= 60; k++) { const x = d + k / 240, m = moon(x), s = sun(x), dl = solar ? wrap180(m.lam - s.lam) : wrap180(m.lam - s.lam - 180); const sep = Math.hypot(dl * Math.cos(m.beta * DEG), m.beta); if (sep < best) { best = sep; bd = x } }
  return { sep: best, d: bd };
}
function classifySolar(n) {
  const { sep, d } = minSep(n, true), m = moon(d), s = sun(d);
  const par = Math.asin(RE / m.dist) / DEG, sS = Math.asin(RS / (s.R * AU)) / DEG, sM = Math.asin(RM / m.dist) / DEG;
  if (sep > par + sS + sM) return null;
  if (sep < par) { const sTop = Math.asin(RM / (m.dist - RE)) / DEG; const kind = sTop > sS && sM < sS ? 'hybrid (total–annular)' : sTop > sS ? 'total' : 'annular'; return { kind, d, solar: true } }
  return { kind: 'partial', d, solar: true };
}
function classifyLunar(f) {
  const { sep, d } = minSep(f, false), m = moon(d), s = sun(d);
  const pM = Math.asin(RE / m.dist) / DEG, pS = Math.asin(RE / (s.R * AU)) / DEG, sS = Math.asin(RS / (s.R * AU)) / DEG, sM = Math.asin(RM / m.dist) / DEG;
  const umb = 1.02 * (pM - sS + pS), pen = 1.02 * (pM + sS + pS);
  if (sep < umb - sM) return { kind: 'total', d, solar: false };
  if (sep < umb + sM) return { kind: 'partial', d, solar: false };
  if (sep < pen + sM) return { kind: 'penumbral', d, solar: false };
  return null;
}
function nextEclipseAE(d0, solar, totalOnly) {
  const A = window.Astronomy, t0 = A.MakeTime(new Date(msOf(d0 + 0.05))); let e = solar ? A.SearchGlobalSolarEclipse(t0) : A.SearchLunarEclipse(t0);
  for (let i = 0; i < 60 && e; i++) { if (!totalOnly || e.kind === 'total') return { d: dOf(e.peak.date.getTime()), kind: e.kind, solar, ae: e }; e = solar ? A.NextGlobalSolarEclipse(e.peak) : A.NextLunarEclipse(e.peak); }
  return null;
}
function nextEclipse(d0, solar, totalOnly) {
  let d = d0;
  for (let i = 0; i < 90; i++) { const s = nextSyzygy(d, solar ? 0 : 180); if (s == null) return null; const c = solar ? classifySolar(s) : classifyLunar(s); if (c && c.d > d0 + 0.05 && (!totalOnly || c.kind === 'total')) return c; d = s + 1; }
  return null;
}

/* ---------------- state ---------------- */
const O = { totalOnly: false, tab: 'system', d: dOf(Date.now()), speed: 1, playing: true, scale: 5, focus: 'earth', marker: true, labels: true, lastPath: -1e9,
  cam: { yaw: 0.9, pitch: 0.42, dist: 30 }, ecl: null, dirty: true };
let built = false, active = false;
let R3, scene, cam, insetCam, earthGrp, earthMesh, moonMesh, marker, orbitLine, eclRing, stars, sunSprite, moonU, earthU, insetLbl = null;
const canvas3 = document.createElement('canvas'), canvas2 = document.createElement('canvas');
canvas3.id = 'orbGl'; canvas2.id = 'orb2d';
const ctx = canvas2.getContext('2d');

/* ---------------- DOM ---------------- */
const TABS = [['system', 'System'], ['fall', 'Fall &amp; miss'], ['drift', 'Drifting'], ['eclipse', 'Eclipses']];
function buildDOM() {
  for (const c of [canvas3, canvas2]) { c.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;display:none;touch-action:none'; document.body.insertBefore(c, $('#labels')); }
  const lab = document.createElement('div'); lab.id = 'olabels'; lab.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2;display:none'; document.body.insertBefore(lab, $('#labels'));
  lab.innerHTML = '<div class="lb olb" id="olEarth"><span>Earth</span></div><div class="lb olb" id="olMoon"><span>Moon</span></div><div class="lb olb" id="olSun"><i class="d" style="background:#ffe7a8;border-color:#ffe7a8"></i><span>Sun</span></div>';
  insetLbl = document.createElement('div'); insetLbl.id = 'oInsetLbl'; insetLbl.style.cssText = 'position:fixed;font-size:12px;color:#a19e98;text-align:center;pointer-events:none;z-index:2;display:none'; insetLbl.textContent = 'Seen from Earth (north up)'; document.body.appendChild(insetLbl);
  const dock = document.createElement('section'); dock.id = 'odock'; dock.className = 'glass'; dock.setAttribute('aria-label', 'Orbit controls'); dock.style.display = 'none';
  dock.innerHTML = `<button id="odockToggle" aria-expanded="true">Hide controls</button>
  <div id="otabs" role="tablist">${TABS.map(([k, t], i) => `<button role="tab" aria-selected="${i === 0}" data-ot="${k}">${t}</button>`).join('')}</div>
  <div class="pane on" id="op-system">
    <div class="row"><div class="lab"><b id="oDate"></b><span id="oSpeedV"></span></div>
      <div class="btnrow"><button class="btn pri" id="oPlay">Pause</button><button class="btn" id="oNow">Now</button></div>
      <div class="seg" id="oSpeed" style="margin-top:6px"><button data-v="0.041667" aria-pressed="false">1 hour/s</button><button data-v="1" aria-pressed="true">1 day/s</button><button data-v="7" aria-pressed="false">1 week/s</button></div></div>
    <div class="row"><div class="readout" id="oRO"></div></div>
    <div class="row"><div class="lab">Find the next eclipse</div><div class="btnrow"><button class="btn" id="oNextSolar">Solar eclipse</button><button class="btn" id="oNextLunar">Lunar eclipse</button></div>
      <div class="chips" style="margin-top:6px"><button class="chip" id="oTotalOnly" aria-pressed="false">Total eclipses only</button></div>
      <div id="oEclBox" class="note" style="display:none"></div></div>
    <div class="row"><div class="lab">Scale</div><div class="seg" id="oScale"><button data-v="5" aria-pressed="true">Distance ÷5</button><button data-v="1" aria-pressed="false">True scale</button></div>
      <div class="lab" style="margin-top:10px">Centre on</div><div class="seg" id="oFocus"><button data-v="earth" aria-pressed="true">Earth</button><button data-v="moon" aria-pressed="false">Moon</button></div></div>
    <div class="row chips"><button class="chip" id="oMarker" aria-pressed="true">Near-side marker</button><button class="chip" id="oLabels" aria-pressed="true">Labels</button></div>
    <p class="note"><b>Locked face.</b> The marker always points at Earth: the Moon turns once per orbit, so the same side faces us. <b>27.3 vs 29.5 days.</b> One lap against the stars takes 27.3 days, but Earth has moved along its own orbit meanwhile, so getting back to the same phase takes 29.5. <b>Tilt.</b> The orbit is tipped 5.1° to Earth's orbit (brighter blue where it's above). That's why most new moons miss the Sun and there isn't an eclipse every month. <b>Wobble.</b> The ellipse and the tilt make the Moon seem to rock (libration), so over time we see about 59% of it. Watch the sub-Earth point in the readout.</p>
  </div>
  <div class="pane" id="op-fall">
    <div class="row"><div class="lab">Moon's sideways speed <b id="fV"></b></div><input type="range" id="fSpeed" min="0" max="1.6" step="0.01" value="1" aria-label="Moon's sideways speed">
      <div class="btnrow" style="margin-top:6px"><button class="btn" data-f="0">Stop it dead</button><button class="btn" data-f="0.5">Half speed</button><button class="btn pri" data-f="1">Today's speed</button><button class="btn" data-f="1.42">Escape speed</button></div></div>
    <div class="row"><div class="readout" id="fRO"></div></div>
    <p class="note">Douglas Adams' trick for flying is to throw yourself at the ground and miss, and that's exactly what an orbit is. Each second the Moon moves about 1 km sideways and falls 1.36 mm toward Earth. That's just enough that the ground keeps curving away beneath it. Slow it down and the miss turns into a hit; speed it up past √2 times and it never comes back.</p>
    <p class="note"><b>Is it a sword of Damocles?</b> No: the thread is getting longer. Tides on Earth tug the Moon slightly forward, so it is climbing away about 3.8 cm a year. It isn't falling any closer. See <em>Drifting</em>.</p>
  </div>
  <div class="pane" id="op-drift">
    <div class="row"><div class="lab">When <b id="dV"></b></div><input type="range" id="dT" min="-4.5" max="5" step="0.01" value="0" aria-label="Time in billions of years">
      <div class="btnrow" style="margin-top:6px"><button class="btn" data-t="-4.5">Just after birth</button><button class="btn" data-t="-2.46">2.46 billion yrs ago</button><button class="btn pri" data-t="0">Today</button><button class="btn" data-t="0.8">When totality ends</button></div>
      <button class="btn" id="dPlay" style="margin-top:6px;width:100%">▶ Play from the Moon's birth to today</button></div>
    <div class="row"><div class="readout" id="dRO"></div></div>
    <div class="row chips"><button class="chip" id="dNaive" aria-pressed="true">Show the naive extrapolation</button></div>
    <p class="note"><b>Why it drifts.</b> Earth spins faster than the Moon orbits, so the tidal bulge is carried slightly ahead of the Moon. The bulge's gravity tugs the Moon forward, raising its orbit, while the Moon drags back on the bulge and slows Earth's spin. Days lengthen by about 2 milliseconds a century.</p>
    <p class="note"><b>Will it ever escape? No.</b> The push only lasts while Earth spins faster than the Moon orbits. As Earth's day stretches and the month lengthens, they meet at about 47 of today's days, with the Moon around 550,000 km away (about 1.45 times today's distance). Then Earth keeps one face to the Moon, the tidal bulge stops leading, and the Moon settles into a stable orbit. That's far inside the 1.5 million km where Earth's gravity beats the Sun's, so it stays bound. Getting there would take tens of billions of years, longer than the Sun has left, and the oceans that drive most of today's tides will have boiled away within about a billion years.</p>
    <p class="note"><b>Weak reasoning check.</b> Run today's 3.8 cm/yr backwards and the Moon would have been touching Earth 1.5 billion years ago (red dashes). Tidal rhythms in ancient rocks show it wasn't. Today's tides are unusually strong because the Atlantic happens to resonate with them.</p>
    <p class="note">Dots are measurements from tidal rock layers. Day and month lengths come from conserving the Earth–Moon spin, which reproduces the 16.9-hour day measured at 2.46 billion years ago. The earliest era and the future (dashed) are model-dependent; the future assumes today's oceans last, which they won't for more than about a billion years.</p>
  </div>
  <div class="pane" id="op-eclipse">
    <div class="row"><div class="lab">Eclipses you can see</div>
      <div style="display:flex;gap:6px"><select id="eCity" aria-label="Observer location" style="flex:1;min-width:0;background:#15171c;color:var(--ink);border:1px solid var(--line);border-radius:10px;padding:8px;font:inherit"></select><button class="btn" id="eLoc" style="flex:none">My location</button></div>
      <div class="seg" id="eView" style="margin-top:8px"><button data-v="sky" aria-pressed="true">In the sky</button><button data-v="map" aria-pressed="false">On a map</button><button data-v="3d" aria-pressed="false">In 3D</button></div>
      <p class="note">Tap an eclipse to see it from the chosen place at maximum, or where on Earth it can be seen. Times are local to that place and good to about a minute (Astronomy Engine library, MIT licence, Don Cross).</p>
      <div id="eList" style="margin-top:8px"></div></div>
    <div class="row"><div class="lab">Sandbox: build your own eclipse</div><p class="note" style="margin-top:0">The sliders below set the geometry by hand.</p></div>
    <div class="row"><div class="lab">Moon's distance <b id="eMV"></b></div><input type="range" id="eM" min="356400" max="420000" step="100" value="384400" aria-label="Moon distance">
      <div class="btnrow" style="margin-top:6px"><button class="btn" data-em="356500">Closest (perigee)</button><button class="btn" data-em="406700">Farthest (apogee)</button><button class="btn" data-em="384400">Average</button><button class="btn" data-em="416000">~1 billion yrs from now</button></div></div>
    <div class="row"><div class="lab">Earth–Sun distance <b id="eSV"></b></div><input type="range" id="eS" min="147.1" max="152.1" step="0.05" value="149.6" aria-label="Earth-Sun distance"></div>
    <div class="row"><div class="lab">How far the Moon passes from the Sun's centre <b id="eOV"></b></div><input type="range" id="eO" min="0" max="45" step="0.5" value="0" aria-label="Miss distance"></div>
    <div class="row"><div class="lab">Moon's position <b id="ePV"></b></div><input type="range" id="eP" min="-1" max="1" step="0.002" value="0" aria-label="Moon position across the Sun">
      <div class="btnrow" style="margin-top:6px"><button class="btn pri" id="ePlay">Play the eclipse</button><button class="btn" id="eReset">Centre it</button></div></div>
    <div class="row"><div class="readout" id="eRO"></div></div>
    <p class="note"><b>The coincidence, sharpened.</b> The Sun is about 400 times wider than the Moon but on average only about 390 times farther away, so the Moon usually looks slightly <em>smaller</em>. Over 2000 BCE–3000 CE, annular eclipses (33.2%) outnumber total ones (26.7%). Totality needs the Moon on the near side of its orbit.</p>
    <p class="note"><b>Why not every month?</b> The orbit's 5.1° tilt means most new moons pass above or below the Sun. Eclipses can only happen in two "eclipse seasons" a year, when the Sun is near a crossing point (node). <b>Not forever:</b> as the Moon recedes, total eclipses end in roughly 0.6–1 billion years.</p>
    <p class="note">On 6 April 2026 the Artemis II crew watched the Moon eclipse the Sun from behind the Moon itself.</p>
  </div>`;
  document.body.appendChild(dock);
  $$('#otabs button').forEach(b => b.onclick = () => setTab(b.dataset.ot));
  CITIES.forEach((c, i) => { const o = document.createElement('option'); o.value = i; o.textContent = c[0]; $('#eCity').appendChild(o); });
  $('#eCity').onchange = ev => { EL.city = +ev.target.value; refreshEclList(); };
  $('#eLoc').onclick = () => {
    if (!navigator.geolocation) { UI.toast('This browser cannot share your location. Pick the nearest city instead.'); return; }
    navigator.geolocation.getCurrentPosition(p => {
      EL.mine = ['Your location', +p.coords.latitude.toFixed(2), +p.coords.longitude.toFixed(2)]; EL.city = -1;
      let o = $('#eCity option[value="-1"]'); if (!o) { o = document.createElement('option'); o.value = -1; o.textContent = 'My location'; $('#eCity').prepend(o); }
      $('#eCity').value = -1; refreshEclList();
    }, () => UI.toast('Location not available here. Pick the nearest city instead.'), { timeout: 10000, maximumAge: 36e5 });
  };
  $$('#eView button').forEach(b => b.onclick = () => {
    if (b.dataset.v !== '3d') { setEclView(b.dataset.v); return; }
    const e = EL.list[EL.sel]; if (!e) { UI.toast('Pick an eclipse from the list first.'); return; }
    const g = e.solar ? globalSolar(e) : e.l; setTab('system'); showEclipseIn3D({ d: dOf(g.peak.date.getTime()), kind: g.kind, solar: e.solar, ae: g });
  });
  { const st = document.createElement('style'); st.textContent = `.eitem{display:block;width:100%;text-align:left;background:rgba(255,255,255,.04);border:1px solid var(--line);border-radius:12px;padding:8px 10px;margin:0 0 6px;color:var(--ink);font:inherit;cursor:pointer}
.eitem b{display:block;font-weight:600;font-size:13px}.eitem span{display:block;font-size:13px}.eitem small{display:block;font-size:12px;color:var(--mute);margin-top:2px}.eitem[aria-pressed=true]{border-color:#5aa9e6;background:rgba(90,169,230,.16)}.eitem ul{margin:4px 0 0;padding-left:16px;font-size:12px;color:var(--mute)}.eitem li{margin:1px 0}.eitem li:nth-last-child(2){color:#e8c27a}`;
    document.head.appendChild(st); }

  $('#odockToggle').onclick = () => expand($('#odock').classList.contains('min'));
  $('#oPlay').onclick = () => { O.playing = !O.playing; $('#oPlay').textContent = O.playing ? 'Pause' : 'Play'; O.dirty = true; };
  $('#oNow').onclick = () => { O.d = dOf(Date.now()); O.ecl = null; $('#oEclBox').style.display = 'none'; O.dirty = true; };
  $$('#oSpeed button').forEach(b => b.onclick = () => { O.speed = +b.dataset.v; seg('#oSpeed', b.dataset.v); });
  $$('#oScale button').forEach(b => b.onclick = () => { O.scale = +b.dataset.v; seg('#oScale', b.dataset.v); O.lastPath = -1e9; if (O.scale === 1 && O.focus === 'earth') O.cam.dist = Math.max(O.cam.dist, 120); if (O.scale === 5 && O.cam.dist > 90) O.cam.dist = 30; O.dirty = true; });
  $$('#oFocus button').forEach(b => b.onclick = () => { O.focus = b.dataset.v; seg('#oFocus', b.dataset.v); O.cam.dist = O.focus === 'moon' ? 4 : (O.scale === 1 ? 120 : 30); O.dirty = true; });
  $('#oMarker').onclick = () => { O.marker = !O.marker; $('#oMarker').setAttribute('aria-pressed', O.marker); marker.visible = O.marker; O.dirty = true; };
  $('#oLabels').onclick = () => { O.labels = !O.labels; $('#oLabels').setAttribute('aria-pressed', O.labels); O.dirty = true; };
  $('#oNextSolar').onclick = () => jumpEclipse(true); $('#oNextLunar').onclick = () => jumpEclipse(false);
  $('#oTotalOnly').onclick = () => { O.totalOnly = !O.totalOnly; $('#oTotalOnly').setAttribute('aria-pressed', O.totalOnly); O.ecl = null; };
  $('#fSpeed').oninput = e => setFall(+e.target.value);
  $$('[data-f]').forEach(b => b.onclick = () => setFall(+b.dataset.f));
  $('#dT').oninput = e => { stopDrift(); D.t = +e.target.value; updDrift(); };
  $$('[data-t]').forEach(b => b.onclick = () => { stopDrift(); D.t = +b.dataset.t; $('#dT').value = D.t; updDrift(); });
  $('#dPlay').onclick = () => (D.anim ? stopDrift() : playDrift());
  $('#dNaive').onclick = () => { D.naive = !D.naive; $('#dNaive').setAttribute('aria-pressed', D.naive); };
  $('#eM').oninput = e => { E.m = +e.target.value; EL.label = ''; EL.geoMiss = null; updEcl(); };
  $('#eS').oninput = e => { E.s = +e.target.value; EL.label = ''; EL.geoMiss = null; updEcl(); };
  $('#eO').oninput = e => { E.o = +e.target.value; EL.label = ''; EL.geoMiss = null; updEcl(); };
  $('#eP').oninput = e => { E.p = +e.target.value; E.play = false; $('#ePlay').textContent = 'Play the eclipse'; updEcl(); };
  $$('[data-em]').forEach(b => b.onclick = () => { E.m = +b.dataset.em; $('#eM').value = E.m; updEcl(); });
  $('#ePlay').onclick = () => { E.play = !E.play; if (E.play && E.p > 0.98) E.p = -1; $('#ePlay').textContent = E.play ? 'Pause' : 'Play the eclipse'; };
  $('#eReset').onclick = () => { E.p = 0; E.play = false; $('#eP').value = 0; $('#ePlay').textContent = 'Play the eclipse'; updEcl(); };
  bindPointer(canvas3, (dx, dy) => { O.cam.yaw -= dx * 0.006 * Math.sign(Math.cos(O.cam.pitch) || 1); O.cam.pitch = wrapPi(O.cam.pitch + dy * 0.006); O.dirty = true; }, f => { O.cam.dist = clamp(O.cam.dist * f, O.focus === 'moon' ? 0.6 : 2.2, 260); O.dirty = true; });
  bindPointer(canvas2, (dx, dy, x, y) => drag2d(dx, dy, x, y), () => {});
  addEventListener('resize', () => { if (active) resize(); });
}
function seg(id, v) { $$(id + ' button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v == String(v))); }
function expand(open) { const d = $('#odock'); d.classList.toggle('min', !open); $('#odockToggle').textContent = open ? 'Hide controls' : 'Show controls'; $('#odockToggle').setAttribute('aria-expanded', open); }
function setTab(t) {
  O.tab = t; $$('#otabs button').forEach(b => b.setAttribute('aria-selected', b.dataset.ot === t)); $$('#odock .pane').forEach(p => p.classList.toggle('on', p.id === 'op-' + t));
  canvas3.style.display = t === 'system' ? 'block' : 'none'; canvas2.style.display = t === 'system' ? 'none' : 'block';
  $('#olabels').style.display = t === 'system' ? 'block' : 'none'; insetLbl.style.display = t === 'system' ? 'block' : 'none'; expand(true); O.dirty = true;
  if (t === 'fall') setFall(F.f); if (t === 'drift') updDrift(); if (t === 'eclipse') { if (!EL.built) { EL.built = true; refreshEclList(); } updEcl(); }
  try { history.replaceState(null, '', '#orbit-' + t) } catch (e) {}
}
const wrapPi = a => Math.atan2(Math.sin(a), Math.cos(a));
function bindPointer(el, onDrag, onZoom) {
  const P = new Map(); let pd = null;
  el.addEventListener('pointerdown', e => { if (e.isPrimary) P.clear(); try { el.setPointerCapture(e.pointerId); } catch (_) {} P.set(e.pointerId, { x: e.clientX, y: e.clientY }); pd = null; onDrag(0, 0, e.clientX, e.clientY); });
  el.addEventListener('pointermove', e => {
    if (!P.has(e.pointerId)) return; const p = P.get(e.pointerId), dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
    if (P.size === 1) onDrag(dx, dy, e.clientX, e.clientY);
    else if (P.size === 2) { const [a, b] = [...P.values()], d = Math.hypot(a.x - b.x, a.y - b.y); if (pd) onZoom(pd / d); pd = d; }
  });
  const up = e => { P.delete(e.pointerId); if (P.size < 2) pd = null; };
  el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); el.addEventListener('lostpointercapture', up);
  el.addEventListener('wheel', e => { e.preventDefault(); onZoom(Math.exp(clamp(e.deltaY, -120, 120) * 0.0022)); }, { passive: false });
}

/* ---------------- 3D system ---------------- */
const MOON_VS = `varying vec2 vUv;varying vec3 vN;varying vec3 vW;void main(){vUv=uv;vN=normalize(mat3(modelMatrix)*normal);vec4 w=modelMatrix*vec4(position,1.0);vW=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}`;
const SHADOW = `
float earthShadowLight(vec3 p,vec3 L,float dSun){ // Earth radii; fraction of sunlight reaching p behind Earth
  vec3 a=-L; float t=dot(p,a); if(t<=0.0) return 1.0; float rho=length(p-a*t);
  float ru=1.02*(1.0-t*(109.2-1.0)/dSun), rp=1.02*(1.0+t*(109.2+1.0)/dSun);
  if(rho>=rp) return 1.0; if(rho<=ru) return 0.0; return (rho-ru)/(rp-ru);
}`;
const MOON_FS = `precision highp float;uniform sampler2D map;uniform vec3 sunDir;uniform vec3 camPos;uniform vec3 moonDisp;uniform vec3 moonTrue;uniform float exposure;uniform float dSun;
varying vec2 vUv;varying vec3 vN;varying vec3 vW;${SHADOW}
void main(){vec3 n=normalize(vN);vec3 L=normalize(sunDir);vec3 V=normalize(camPos-vW);
float mu0=max(dot(n,L),0.0),mu=max(dot(n,V),0.0);float g=acos(clamp(dot(L,V),-1.0,1.0));float gd=g*57.29578;
float Lg=clamp(1.0-0.019*gd+2.42e-4*gd*gd-1.46e-6*gd*gd*gd,0.0,1.0);float f=Lg*2.0*mu0/(mu0+mu+1e-4)+(1.0-Lg)*mu0;
float rad=f*(1.0+0.8/(1.0+tan(min(g,3.0)*0.5)/0.05))*exp(-0.4*g);
float l=earthShadowLight(vW-moonDisp+moonTrue,L,dSun);
vec3 umbra=vec3(1.0,0.32,0.16)*0.0016; vec3 light=mix(umbra,vec3(1.0),smoothstep(0.0,1.0,l));
vec3 alb=pow(texture2D(map,vUv).rgb,vec3(2.2));vec3 col=1.0-exp(-alb*rad*light*exposure);gl_FragColor=vec4(pow(col,vec3(1.0/2.2)),1.0);}`;
const EARTH_FS = `precision highp float;uniform sampler2D map;uniform vec3 sunDir;uniform vec3 camPos;uniform vec3 moonTrue;uniform float exposure;uniform float dSun;
varying vec2 vUv;varying vec3 vN;varying vec3 vW;
float moonShadowLight(vec3 p,vec3 L){vec3 a=-L;vec3 v=p-moonTrue;float t=dot(v,a);if(t<=0.0)return 1.0;float rho=length(v-a*t);
  float rm=${(RM / RE).toFixed(5)};float ru=rm-t*(109.2-rm)/dSun, rp=rm+t*(109.2+rm)/dSun;float core=abs(ru);
  if(rho>=rp)return 1.0; float inner= ru>0.0?0.0:0.12; if(rho<=core)return inner; return mix(inner,1.0,smoothstep(0.0,1.0,(rho-core)/(rp-core)));}
void main(){vec3 n=normalize(vN);vec3 L=normalize(sunDir);vec3 V=normalize(camPos-vW);float d=dot(n,L);
vec3 c=pow(texture2D(map,vUv).rgb,vec3(2.2));float sh=moonShadowLight(vW,L);vec3 day=c*max(d,0.0)*1.25*sh;float rim=pow(1.0-max(dot(n,V),0.0),3.0);
vec3 atm=vec3(0.30,0.55,1.0)*rim*smoothstep(-0.2,0.4,d)*0.8*sh;vec3 col=1.0-exp(-(day+atm+c*0.004)*exposure);gl_FragColor=vec4(pow(col,vec3(1.0/2.2)),1.0);}`;

async function build3D() {
  R3 = new THREE.WebGLRenderer({ canvas: canvas3, antialias: true });
  R3.setPixelRatio(Math.min(devicePixelRatio || 1, 1.75)); R3.autoClear = false;
  scene = new THREE.Scene(); cam = new THREE.PerspectiveCamera(40, 1, 0.01, 5000); insetCam = new THREE.PerspectiveCamera(1, 1, 1, 100);
  insetCam.layers.set(1);
  const loader = new THREE.TextureLoader();
  const [tm, te] = await Promise.all([new Promise((r, j) => loader.load('moon_2k.jpg', r, undefined, j)), new Promise((r, j) => loader.load('earth_2k.jpg', r, undefined, j))]);
  tm.anisotropy = te.anisotropy = 4;
  moonU = { map: { value: tm }, sunDir: { value: new THREE.Vector3(1, 0, 0) }, camPos: { value: new THREE.Vector3() }, moonDisp: { value: new THREE.Vector3() }, moonTrue: { value: new THREE.Vector3() }, exposure: { value: 1.7 }, dSun: { value: 23481 } };
  earthU = { map: { value: te }, sunDir: moonU.sunDir, camPos: moonU.camPos, moonTrue: moonU.moonTrue, exposure: { value: 1.7 }, dSun: moonU.dSun };
  moonMesh = new THREE.Mesh(new THREE.SphereGeometry(RM / RE, 96, 48), new THREE.ShaderMaterial({ uniforms: moonU, vertexShader: MOON_VS, fragmentShader: MOON_FS }));
  moonMesh.layers.enable(1); scene.add(moonMesh);
  marker = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.16, 16), new THREE.MeshBasicMaterial({ color: 0x5aa9e6 }));
  marker.rotation.z = -Math.PI / 2; marker.position.set(RM / RE + 0.09, 0, 0); moonMesh.add(marker);
  earthGrp = new THREE.Group(); earthGrp.rotation.x = -EPS; scene.add(earthGrp);
  earthMesh = new THREE.Mesh(new THREE.SphereGeometry(1, 96, 48), new THREE.ShaderMaterial({ uniforms: earthU, vertexShader: MOON_VS, fragmentShader: EARTH_FS }));
  earthGrp.add(earthMesh);
  orbitLine = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.9 }));
  orbitLine.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(361 * 3), 3));
  orbitLine.geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(361 * 3), 3)); scene.add(orbitLine);
  eclRing = new THREE.LineLoop(new THREE.BufferGeometry(), new THREE.LineDashedMaterial({ color: 0x6f6c67, dashSize: 0.6, gapSize: 0.6, transparent: true, opacity: 0.5 }));
  scene.add(eclRing);
  const sg = new THREE.BufferGeometry(), n = 3000, p = new Float32Array(n * 3), m = new Float32Array(n);
  for (let i = 0; i < n; i++) { const u = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, s = Math.sqrt(1 - u * u); p.set([s * Math.cos(a) * 2000, u * 2000, s * Math.sin(a) * 2000], i * 3); m[i] = Math.pow(Math.random(), 3); }
  sg.setAttribute('position', new THREE.BufferAttribute(p, 3)); sg.setAttribute('mag', new THREE.BufferAttribute(m, 1));
  stars = new THREE.Points(sg, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, vertexShader: `attribute float mag;varying float vM;void main(){vM=mag;gl_PointSize=1.0+mag*2.0;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`,
    fragmentShader: `varying float vM;void main(){float r=length(gl_PointCoord-0.5);if(r>0.5)discard;gl_FragColor=vec4(vec3(0.85,0.88,1.0),(0.25+0.75*vM)*(1.0-r*2.0));}` }));
  scene.add(stars);
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, '#fff'); gr.addColorStop(0.1, 'rgba(255,248,230,1)'); gr.addColorStop(0.25, 'rgba(255,230,190,.35)'); gr.addColorStop(1, 'rgba(255,220,180,0)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  sunSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthWrite: false, transparent: true })); sunSprite.scale.set(110, 110, 1); scene.add(sunSprite);
}
const Yax = new THREE.Vector3(0, 1, 0);
function stateAt(d) {
  const m = moon(d), s = sun(d);
  const L = ecl(s.lam, 0, 1).normalize();
  const mt = ecl(m.lam, m.beta, m.dist / RE);
  // Moon orientation: uniform spin (prime meridian toward mean Earth direction), equator tilted 1.543° (Cassini state: its node opposite the orbit's)
  const I = 1.543 * DEG, Om = (m.node + 180) * DEG;
  const spin = new THREE.Vector3(Math.sin(I) * Math.sin(Om), Math.cos(I), Math.sin(I) * Math.cos(Om)).normalize();
  const q = new THREE.Quaternion().setFromUnitVectors(Yax, spin).multiply(new THREE.Quaternion().setFromAxisAngle(Yax, (m.L + 180) * DEG));
  return { m, s, L, mt, q };
}
function updateSystem() {
  const st = stateAt(O.d), sc = O.scale;
  moonU.sunDir.value.copy(st.L); moonU.moonTrue.value.copy(st.mt); moonU.dSun.value = st.s.R * AU / RE;
  const md = st.mt.clone().multiplyScalar(1 / sc); moonMesh.position.copy(md); moonMesh.quaternion.copy(st.q); moonU.moonDisp.value.copy(md);
  earthMesh.rotation.y = (280.46061837 + 360.98564736629 * O.d) * DEG;
  if (Math.abs(O.d - O.lastPath) > 0.25 || O.lastPath === -1e9) {
    const pos = orbitLine.geometry.attributes.position, col = orbitLine.geometry.attributes.color;
    for (let i = 0; i <= 360; i++) { const dd = O.d - 13.66 + i * 27.32 / 360, m = moon(dd), v = ecl(m.lam, m.beta, m.dist / RE / sc); pos.setXYZ(i, v.x, v.y, v.z); const up = v.y >= 0; col.setXYZ(i, up ? 0.45 : 0.18, up ? 0.72 : 0.32, up ? 1.0 : 0.5); }
    pos.needsUpdate = col.needsUpdate = true; orbitLine.geometry.computeBoundingSphere();
    const pts = []; for (let i = 0; i < 128; i++) { const a = i / 128 * Math.PI * 2; pts.push(new THREE.Vector3(Math.cos(a), 0, Math.sin(a)).multiplyScalar(384400 / RE / sc)); }
    eclRing.geometry.setFromPoints(pts); eclRing.computeLineDistances(); O.lastPath = O.d;
  }
  const tgt = O.focus === 'moon' ? md : new THREE.Vector3(), c = O.cam;
  cam.position.set(tgt.x + c.dist * Math.cos(c.pitch) * Math.sin(c.yaw), tgt.y + c.dist * Math.sin(c.pitch), tgt.z + c.dist * Math.cos(c.pitch) * Math.cos(c.yaw));
  cam.up.set(-Math.sin(c.pitch) * Math.sin(c.yaw), Math.cos(c.pitch), -Math.sin(c.pitch) * Math.cos(c.yaw)); cam.lookAt(tgt); // up = d(position)/d(pitch): no flip over the top cam.near = Math.max(0.01, c.dist * 0.005); cam.far = c.dist + 4000; cam.updateProjectionMatrix();
  moonU.camPos.value.copy(cam.position);
  stars.position.copy(cam.position); sunSprite.position.copy(cam.position).addScaledVector(st.L, 1800);
  return { st, md };
}
function shadowLight(p, L, dSun) { const a = L.clone().negate(), t = p.dot(a); if (t <= 0) return 1; const rho = p.clone().addScaledVector(a, -t).length(); const ru = 1.02 * (1 - t * 108.2 / dSun), rp = 1.02 * (1 + t * 110.2 / dSun); if (rho >= rp) return 1; if (rho <= ru) return 0; return (rho - ru) / (rp - ru); }
function render3D() {
  const { st, md } = updateSystem(), W = innerWidth, H = innerHeight;
  R3.setScissorTest(false); R3.clear(); moonU.exposure.value = 1.7; R3.render(scene, cam);
  // inset: the Moon as seen from Earth (celestial north up), with libration, real phase and eclipse shading
  const sz = Math.round(Math.min(W, H) * (W < 760 ? 0.30 : 0.22)), pad = 12, top = W < 760 ? 96 : 104, x = W - sz - pad, y = H - top - sz;
  const toE = st.mt.clone().negate().normalize(), dist = st.mt.length();
  insetCam.position.copy(md).addScaledVector(toE, dist); insetCam.up.set(0, Math.cos(EPS), -Math.sin(EPS));
  insetCam.lookAt(md); insetCam.fov = 2 * Math.atan(1.35 * (RM / RE) / dist) / DEG; insetCam.aspect = 1; insetCam.near = dist * 0.5; insetCam.far = dist * 2; insetCam.updateProjectionMatrix();
  const lightAtCentre = shadowLight(st.mt, st.L, st.s.R * AU / RE), phase = (1 + Math.cos(wrap180(st.m.lam - st.s.lam + 180) * DEG)) / 2;
  moonU.camPos.value.copy(insetCam.position);
  moonU.exposure.value = 1.7 / Math.pow(Math.max(lightAtCentre, 0.0016), 0.82) / Math.pow(Math.max(phase, 0.05), 0.35);
  R3.setScissorTest(true); R3.setScissor(x, y, sz, sz); R3.setViewport(x, y, sz, sz); R3.setClearColor(0x05070a, 1); R3.clear(); R3.render(scene, insetCam);
  R3.setScissorTest(false); R3.setViewport(0, 0, W, H); R3.setClearColor(0x000000, 1); moonU.camPos.value.copy(cam.position); moonU.exposure.value = 1.7;
  insetLbl.style.left = x + 'px'; insetLbl.style.top = (top - 18) + 'px'; insetLbl.style.width = sz + 'px';
  labels3D(st, md);
  return st;
}
function labels3D(st, md) {
  const show = O.labels, W = innerWidth, H = innerHeight;
  const put = (el, v, dy = -16) => { const p = v.clone().project(cam); const vis = show && p.z < 1 && Math.abs(p.x) < 1.1 && Math.abs(p.y) < 1.1; el.style.transform = vis ? `translate(${((p.x + 1) / 2 * W).toFixed(0)}px,${((1 - p.y) / 2 * H + dy).toFixed(0)}px) translateX(-50%)` : 'translate(-9999px,0)'; };
  put($('#olEarth'), new THREE.Vector3(0, 1.25, 0)); put($('#olMoon'), md.clone().add(new THREE.Vector3(0, RM / RE * 1.6 + 0.05, 0)));
  const sp = cam.position.clone().addScaledVector(st.L, 1000).project(cam); let sx = sp.x, sy = sp.y; if (sp.z > 1) { sx = -sx; sy = -sy; }
  const m = Math.max(Math.abs(sx), Math.abs(sy)); if (m > 0.92 || sp.z > 1) { sx *= 0.92 / m; sy *= 0.92 / m; }
  $('#olSun').style.transform = show ? `translate(${((sx + 1) / 2 * W).toFixed(0)}px,${((1 - sy) / 2 * H).toFixed(0)}px) translateX(-50%)` : 'translate(-9999px,0)';
}
const PHASES = ['New Moon', 'Waxing crescent', 'First quarter', 'Waxing gibbous', 'Full Moon', 'Waning gibbous', 'Last quarter', 'Waning crescent'];
function readouts(st) {
  const e = ((st.m.lam - st.s.lam) % 360 + 360) % 360, lit = (1 - Math.cos(e * DEG)) / 2;
  const pi = Math.round(e / 45) % 8, ageDays = e / 360 * 29.530589;
  const appSize = 2 * Math.asin(RM / st.m.dist) / DEG * 60;
  const toE = st.mt.clone().negate().normalize().applyQuaternion(st.q.clone().invert()); // sub-Earth point = libration
  const lat = Math.asin(clamp(toE.y, -1, 1)) / DEG, lon = Math.atan2(-toE.z, toE.x) / DEG;
  const dt = new Date(msOf(O.d));
  $('#oDate').textContent = dt.toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  $('#oSpeedV').textContent = O.playing ? '' : 'paused';
  $('#oRO').innerHTML = `<span>Phase</span><span>${PHASES[pi]}</span><span>Disc lit</span><span>${(lit * 100).toFixed(0)}%</span><span>Days since new Moon</span><span>${ageDays.toFixed(1)}</span>
  <span>Distance</span><span>${fmt(st.m.dist)} km</span><span>Apparent size</span><span>${appSize.toFixed(1)}′</span>
  <span>Libration (sub-Earth point)</span><span>${Math.abs(lon).toFixed(1)}°${lon >= 0 ? 'E' : 'W'} ${Math.abs(lat).toFixed(1)}°${lat >= 0 ? 'N' : 'S'}</span>`;
}
function jumpEclipse(solar) {
  const from = O.ecl && O.ecl.solar === solar ? O.ecl.d + 1 : O.d;
  const e = (window.Astronomy ? nextEclipseAE(from, solar, O.totalOnly) : null) || nextEclipse(from, solar, O.totalOnly); if (!e) return;
  showEclipseIn3D(e);
}
function showEclipseIn3D(e) {
  const solar = e.solar;
  O.ecl = e; O.d = e.d; O.playing = false; $('#oPlay').textContent = 'Play';
  const st = stateAt(e.d);
  const L = st.L, base = solar ? L.clone() : L.clone().negate(), side = new THREE.Vector3(0, 1, 0).cross(base).normalize();
  const dir = base.clone().multiplyScalar(Math.cos(0.5)).addScaledVector(side, Math.sin(0.5)).add(new THREE.Vector3(0, 0.25, 0)).normalize();
  O.focus = 'earth'; seg('#oFocus', 'earth'); O.cam.yaw = Math.atan2(dir.x, dir.z); O.cam.pitch = Math.asin(dir.y); O.cam.dist = O.scale === 1 ? 140 : 32;
  const when = new Date(msOf(e.d)), name = solar ? 'solar' : 'lunar';
  const box = $('#oEclBox'); box.style.display = 'block';
  box.innerHTML = `<b style="color:var(--ink)">${esc(e.kind[0].toUpperCase() + e.kind.slice(1))} ${name} eclipse</b> · ${esc(when.toUTCString().slice(5, 22))} UTC (greatest eclipse, ${e.ae ? 'to within about a minute' : '±~15 min'}).
  ${solar ? 'Look for the Moon\'s shadow on Earth\'s day side.' : e.kind === 'penumbral' ? 'The Moon only grazes Earth\'s faint outer shadow, so it dims slightly but stays bright.' : e.kind === 'partial' ? 'Part of the Moon dips into Earth\'s dark shadow and turns dusky.' : 'Watch the inset: the Moon turns coppery in Earth\'s shadow, lit only by sunsets bending through our atmosphere.'}
  ${e.ae ? 'For local times and a map, see the Eclipses tab.' : 'Computed here from a simplified orbit.'} NASA's catalogue: <a href="https://eclipse.gsfc.nasa.gov/" target="_blank" rel="noopener">eclipse.gsfc.nasa.gov</a>. Tap again for the one after.`;
  O.dirty = true;
}

/* ---------------- 2D helpers ---------------- */
let W2 = 0, H2 = 0, DPR = 1;
function size2d() { DPR = Math.min(devicePixelRatio || 1, 2); W2 = innerWidth; H2 = innerHeight; canvas2.width = W2 * DPR; canvas2.height = H2 * DPR; ctx.setTransform(DPR, 0, 0, DPR, 0, 0); }
function region() { // drawable area not covered by header or dock
  const dock = $('#odock').getBoundingClientRect(), wide = innerWidth > 760;
  return wide ? { x: dock.right + 20, y: 84, w: innerWidth - dock.right - 40, h: innerHeight - 84 - 20 } : { x: 10, y: 66, w: innerWidth - 20, h: Math.max(160, dock.top - 66 - 8) };
}
const C = { ink: '#ebe8e2', mute: '#a19e98', dim: '#6f6c67', acc: '#5aa9e6', acc2: '#9fd0ff', red: '#e58a6a', moon: '#d9d6cf', sun: '#fff1c9', grid: 'rgba(255,255,255,.08)' };
function txt(s, x, y, o = {}) {
  ctx.font = `${o.w || 500} ${o.s || 13}px Jost, Futura, sans-serif`; ctx.textAlign = o.a || 'left'; ctx.textBaseline = o.b || 'middle';
  const w = ctx.measureText(s).width, l = ctx.textAlign === 'center' ? x - w / 2 : ctx.textAlign === 'right' ? x - w : x;
  x += l < 4 ? 4 - l : l + w > W2 - 4 ? (W2 - 4) - (l + w) : 0; // keep text on screen
  if (o.halo !== false) { ctx.lineWidth = 4; ctx.lineJoin = 'round'; ctx.miterLimit = 2; ctx.strokeStyle = 'rgba(0,0,0,.85)'; ctx.strokeText(s, x, y); }
  ctx.fillStyle = o.c || C.ink; ctx.fillText(s, x, y);
}
function disc(x, y, r, fill) { ctx.beginPath(); ctx.arc(x, y, Math.max(r, 0.5), 0, Math.PI * 2); ctx.fillStyle = fill; ctx.fill(); }
let dragHandler = null;
function drag2d(dx, dy, x, y) { if (dragHandler) dragHandler(dx, dy, x, y); }

/* ---------------- Fall & miss ---------------- */
const F = { f: 1, path: [], T: 0, t: 0, outcome: '', vc: Math.sqrt(MU / 384400), hold: 0, fall: 0 };
function setFall(f) {
  F.f = f; $('#fSpeed').value = f; const r0 = 384400, v = f * F.vc;
  let x = 0, y = r0, vx = -v, vy = 0, t = 0; const pts = [{ x, y, t }]; // two-body orbit, RK4 with adaptive step
  const eps = v * v / 2 - MU / r0, a = eps < 0 ? -MU / (2 * eps) : Infinity, Tp = eps < 0 ? 2 * Math.PI * Math.sqrt(a * a * a / MU) : Infinity;
  const acc = (x, y) => { const r = Math.hypot(x, y), k = -MU / (r * r * r); return [k * x, k * y]; };
  let outcome = 'orbit';
  for (let i = 0; i < 20000; i++) {
    const r = Math.hypot(x, y), sp = Math.max(Math.hypot(vx, vy), 0.05), dt = Math.min(0.004 * r / sp, 0.02 * Math.sqrt(r * r * r / MU));
    const [a1x, a1y] = acc(x, y), v2x = vx + a1x * dt / 2, v2y = vy + a1y * dt / 2, [a2x, a2y] = acc(x + vx * dt / 2, y + vy * dt / 2);
    const v3x = vx + a2x * dt / 2, v3y = vy + a2y * dt / 2, [a3x, a3y] = acc(x + v2x * dt / 2, y + v2y * dt / 2), v4x = vx + a3x * dt, v4y = vy + a3y * dt, [a4x, a4y] = acc(x + v3x * dt, y + v3y * dt);
    x += dt / 6 * (vx + 2 * v2x + 2 * v3x + v4x); y += dt / 6 * (vy + 2 * v2y + 2 * v3y + v4y);
    vx += dt / 6 * (a1x + 2 * a2x + 2 * a3x + a4x); vy += dt / 6 * (a1y + 2 * a2y + 2 * a3y + a4y); t += dt;
    const rr = Math.hypot(x, y);
    if (rr < RE) { const q = pts[pts.length - 1], rq = Math.hypot(q.x, q.y), k = (rq - RE) / (rq - rr); x = q.x + (x - q.x) * k; y = q.y + (y - q.y) * k; pts.push({ x, y, t }); outcome = 'crash'; break; }
    pts.push({ x, y, t });
    if (t >= Tp) break;
    if (eps >= 0 && rr > 5 * r0) { outcome = 'escape'; break; }
  }
  F.path = pts; F.T = t; F.t = 0; F.outcome = outcome; F.Tp = Tp; F.hold = 0; F.fall = 0;
  $('#fV').textContent = `${v.toFixed(2)} km/s (${f.toFixed(2)}×)`;
  const d = s => (s / 86400).toFixed(1);
  const rows = [['Outcome', outcome === 'crash' ? (f < 0.01 ? 'Falls straight in' : 'Hits Earth') : outcome === 'escape' ? 'Escapes for good' : Math.abs(f - 1) < 0.015 ? 'Circle: today\'s orbit' : 'Ellipse']];
  if (outcome === 'crash') rows.push(['Time to impact', d(t) + ' days']);
  else { // exact conic: launched sideways at 384,400 km, the other turning point is r0·f²/(2−f²)
    const other = f * f < 2 ? r0 * f * f / (2 - f * f) : Infinity, lo = Math.min(r0, other), hi = Math.max(r0, other);
    rows.push(['Closest to Earth', fmt(Math.round(lo)) + ' km']); rows.push(['Farthest', outcome === 'escape' || !isFinite(hi) ? 'never returns' : fmt(Math.round(hi)) + ' km']);
    if (isFinite(Tp)) rows.push(['One lap', Tp / 86400 > 3650 ? (Tp / 86400 / 365.25).toFixed(0) + ' years' : d(Tp) + ' days']);
  }
  rows.push(['Falls toward Earth each second', `${(0.5 * F.vc * F.vc / r0 * 1e6).toFixed(2)} mm (gravity's pull here)`]);
  $('#fRO').innerHTML = rows.map(r => `<span>${r[0]}</span><span>${r[1]}</span>`).join('');
}
function pathAt(t) { const P = F.path; if (!P.length) return null; if (t >= P[P.length - 1].t) return P[P.length - 1]; let lo = 0, hi = P.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (P[m].t <= t) lo = m; else hi = m; } const a = P[lo], b = P[hi], u = (t - a.t) / Math.max(b.t - a.t, 1e-9); return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u, t }; }
function drawFall(dtReal) {
  const R = region(); ctx.clearRect(0, 0, W2, H2);
  const r0 = 384400; let minX = -r0, maxX = r0, minY = -r0, maxY = r0;
  for (const p of F.path) { if (Math.hypot(p.x, p.y) > 2.6 * r0) continue; minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y); }
  const top = R.y + 48, h = R.h - 70, cx = R.x + R.w / 2, cy = top + h / 2, ox = (minX + maxX) / 2, oy = (minY + maxY) / 2, kk = Math.min(R.w / (maxX - minX), h / (maxY - minY)) * 0.9;
  const X = x => cx + (x - ox) * kk, Y = y => cy - (y - oy) * kk;
  ctx.setLineDash([4, 6]); ctx.strokeStyle = 'rgba(255,255,255,.22)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(X(0), Y(0), r0 * kk, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
  ctx.strokeStyle = F.outcome === 'crash' ? C.red : C.acc; ctx.lineWidth = 2; ctx.beginPath(); F.path.forEach((p, i) => { if (Math.hypot(p.x, p.y) > 3 * r0) return; i ? ctx.lineTo(X(p.x), Y(p.y)) : ctx.moveTo(X(p.x), Y(p.y)); }); ctx.stroke();
  const er = Math.max(RE * kk, 3), g = ctx.createRadialGradient(X(0) - er * 0.3, Y(0) - er * 0.3, 0, X(0), Y(0), er); g.addColorStop(0, '#7fb0e0'); g.addColorStop(1, '#1d3c5e'); disc(X(0), Y(0), er, g);
  txt('Earth', X(0), Y(0) + er + 12, { a: 'center', c: C.mute, s: 12 });
  const rate = 27.32 * 86400 / 9; if (F.hold > 0) { F.hold -= dtReal; if (F.hold <= 0) F.t = 0; } else { F.t += dtReal * rate; if (F.t >= F.T) { F.t = F.T; F.hold = 1.2; } }
  const p = pathAt(F.t); if (!p) return;
  if (F.t + 86400 < F.T) { // ghost: where it would be in one day with no gravity, versus where it actually is
    const p2 = pathAt(F.t + 86400), i = F.path.findIndex(q => q.t >= F.t), q0 = F.path[Math.max(i - 1, 0)], q1 = F.path[Math.min(i + 1, F.path.length - 1)];
    const vx = (q1.x - q0.x) / Math.max(q1.t - q0.t, 1e-6), vy = (q1.y - q0.y) / Math.max(q1.t - q0.t, 1e-6), gx = p.x + vx * 86400, gy = p.y + vy * 86400;
    ctx.setLineDash([3, 4]); ctx.strokeStyle = C.mute; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(X(p.x), Y(p.y)); ctx.lineTo(X(gx), Y(gy)); ctx.stroke(); ctx.setLineDash([]);
    disc(X(gx), Y(gy), 3, C.mute); ctx.strokeStyle = C.red; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(X(gx), Y(gy)); ctx.lineTo(X(p2.x), Y(p2.y)); ctx.stroke();
    F.fall = Math.hypot(gx - p2.x, gy - p2.y);
  }
  disc(X(p.x), Y(p.y), 6, C.moon);
  { const ix = X(p.x) - X(0), iy = Y(p.y) - Y(0), il = Math.hypot(ix, iy) || 1; txt('Moon (enlarged)', X(p.x) - ix / il * 16, Y(p.y) - iy / il * 16, { a: ix >= 0 ? 'right' : 'left', c: C.mute, s: 12 }); }
  if (F.outcome === 'crash' && F.t >= F.T) txt('Impact', X(p.x), Y(p.y) - 16, { a: 'center', c: C.red, w: 600 });
  const lx = R.x + 6, ly = R.y + 10; // legend
  ctx.setLineDash([3, 4]); ctx.strokeStyle = C.mute; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(lx, ly); ctx.lineTo(lx + 22, ly); ctx.stroke(); ctx.setLineDash([]);
  txt('one day with no gravity: straight on', lx + 30, ly, { c: C.mute, s: 12 });
  ctx.strokeStyle = C.red; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(lx, ly + 20); ctx.lineTo(lx + 22, ly + 20); ctx.stroke();
  txt(F.fall ? `how far it actually fell that day: ${fmt(Math.round(F.fall / 100) * 100)} km` : 'how far it falls in a day', lx + 30, ly + 20, { c: C.red, s: 12 });
  txt(R.w < 480 ? 'View from above · Earth at true size' : 'View from above Earth\'s north pole · Earth at true size · dashed circle = today\'s orbit', R.x + 4, R.y + R.h - 10, { c: C.dim, s: 12 });
}

/* ---------------- Drifting away ---------------- */
const D = { t: 0, naive: true };
const G = 6.674e-11, ME = 5.9722e24, MMs = 7.342e22, IE = 8.034e37, W0 = 7.2921159e-5, A0 = 3.844e8, ECC = 0.0549, YR = 365.25636 * 86400;
const Lorb = a => ME * MMs / (ME + MMs) * Math.sqrt(G * (ME + MMs) * a * (1 - ECC * ECC)), LTOT = IE * W0 + Lorb(A0);
const dayHours = akm => { const w = (LTOT - Lorb(akm * 1000)) / IE, sid = 2 * Math.PI / w; return 1 / (1 / sid - 1 / YR) / 3600; };
const monthDays = akm => 2 * Math.PI * Math.sqrt(Math.pow(akm * 1000, 3) / (G * (ME + MMs))) / 86400;
const DATA = [ // t (Gyr, negative = ago), distance km, ± km, measured day (h), source
  { t: -0.62, a: 370900, e: 1900, day: '21.9 ± 0.4', src: 'Elatina tidal rhythmites, Australia (Williams 2000)' },
  { t: -1.4, a: 341000, e: 0, day: '18.7', src: 'Xiamaling cycles, China (Meyers & Malinverno 2018)' },
  { t: -2.46, a: 321800, e: 6500, day: '16.9 ± 0.2', src: 'Banded iron formation, Australia (Lantink et al. 2022)' },
  { t: -3.22, a: 269000, e: 0, day: '≈13', src: 'Moodies tidal bundles, South Africa (Eulenfeld & Heubeck 2023)' }];
const KN = [[-3.22, 269000], [-2.46, 321800], [-1.4, 341000], [-0.62, 370900], [0, 384400]];
const RATE = 38000; // km per Gyr today (3.8 cm/yr)
function distAt(t) {
  if (t >= 0) return 384400 * Math.pow(1 + 6.5 * RATE * t / 384400, 1 / 6.5); // today's tides, weakening with distance
  if (t <= -3.22) { const af = 25500, a1 = 269000, u = (t + 4.5) / 1.28; return Math.pow(Math.pow(af, 6.5) + (Math.pow(a1, 6.5) - Math.pow(af, 6.5)) * clamp(u, 0, 1), 1 / 6.5); }
  const n = KN.length, d = [], m = []; // monotone cubic Hermite through the measurements, end slope = today's rate
  for (let i = 0; i < n - 1; i++) d.push((KN[i + 1][1] - KN[i][1]) / (KN[i + 1][0] - KN[i][0]));
  m[0] = d[0]; for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : 2 / (1 / d[i - 1] + 1 / d[i]); m[n - 1] = RATE;
  let i = 0; while (i < n - 2 && t > KN[i + 1][0]) i++;
  const h = KN[i + 1][0] - KN[i][0], s = (t - KN[i][0]) / h, h00 = 2 * s ** 3 - 3 * s ** 2 + 1, h10 = s ** 3 - 2 * s ** 2 + s, h01 = -2 * s ** 3 + 3 * s ** 2, h11 = s ** 3 - s ** 2;
  return h00 * KN[i][1] + h10 * h * m[i] + h01 * KN[i + 1][1] + h11 * h * m[i + 1];
}
// Play the drift from the Moon's birth to today in about 16 s, slow at first, when it moved fastest
function playDrift() {
  stopDrift(); const t0 = performance.now(), dur = 16000, btn = $('#dPlay'); if (btn) btn.textContent = '⏸ Stop';
  D.anim = true; const step = now => { if (!D.anim) return; const u = Math.min(1, (now - t0) / dur), e = Math.pow(u, 1.7);
    D.t = -4.5 + 4.5 * e; const s = $('#dT'); if (s) s.value = D.t; updDrift(); if (u < 1) D.raf = requestAnimationFrame(step); else stopDrift(); };
  D.raf = requestAnimationFrame(step);
}
function stopDrift() { D.anim = false; if (D.raf) cancelAnimationFrame(D.raf); D.raf = 0; const b = $('#dPlay'); if (b) b.textContent = "▶ Play from the Moon's birth to today"; }
const naiveAt = t => { const v = 1 + 6.5 * RATE * t / 384400; return v > 0 ? 384400 * Math.pow(v, 1 / 6.5) : 0; };
function timeLabel(t) { if (Math.abs(t) < 0.005) return 'Today'; const s = Math.abs(t) >= 1 ? `${Math.abs(t).toFixed(2)} billion years` : `${Math.round(Math.abs(t) * 1000)} million years`; return t < 0 ? s + ' ago' : s + ' from now'; }
function updDrift() {
  const a = distAt(D.t), day = dayHours(a), mon = monthDays(a), syn = 1 / (1 / mon - 1 / 365.256);
  const near = DATA.find(p => Math.abs(p.t - D.t) < 0.06);
  $('#dV').textContent = timeLabel(D.t);
  const size = 2 * Math.atan(RM / (a - RE)) / DEG, size0 = 2 * Math.atan(RM / (384400 - RE)) / DEG, tide = Math.pow(384400 / a, 3);
  $('#dRO').innerHTML = `<span>Earth–Moon distance</span><span>${fmt(Math.round(a / 100) * 100)} km (${(a / RE).toFixed(1)} Earth radii)</span>
  <span>Length of a day</span><span>${day.toFixed(1)} h${near ? ` (rocks: ${near.day} h)` : ''}</span>
  <span>Lunar month (phase cycle)</span><span>${syn < 2 ? (syn * 24).toFixed(1) + ' h' : syn.toFixed(1) + ' days'}</span>
  <span>Tides vs today</span><span>${tide >= 10 ? fmt(Math.round(tide)) : tide.toFixed(2)}×</span>
  <span>Moon's size in the sky</span><span>${size.toFixed(2)}° (${(size / size0).toFixed(2)}× today)</span>${near ? `<span>Measured by</span><span style="white-space:normal">${esc(near.src)}</span>` : ''}`;
}
function drawDrift() {
  const R = region(); ctx.clearRect(0, 0, W2, H2);
  const wide = R.w > 640, chart = wide ? { x: R.x, y: R.y, w: R.w * 0.62, h: R.h } : { x: R.x, y: R.y, w: R.w, h: R.h * 0.58 };
  const sky = wide ? { x: R.x + R.w * 0.66, y: R.y, w: R.w * 0.34, h: R.h } : { x: R.x, y: R.y + R.h * 0.62, w: R.w, h: R.h * 0.38 };
  const pl = { x: chart.x + 54, y: chart.y + 24, w: chart.w - 64, h: chart.h - 72 }, t0 = -4.5, t1 = 5, aMax = 500000;
  const X = t => pl.x + (t - t0) / (t1 - t0) * pl.w, Y = a => pl.y + pl.h - a / aMax * pl.h;
  ctx.strokeStyle = C.grid; ctx.lineWidth = 1;
  for (let a = 0; a <= aMax; a += 100000) { ctx.beginPath(); ctx.moveTo(pl.x, Y(a)); ctx.lineTo(pl.x + pl.w, Y(a)); ctx.stroke(); txt(a ? `${a / 1000}k` : '0', pl.x - 6, Y(a), { a: 'right', c: C.mute, s: 12, halo: false }); }
  for (let t = -4; t <= 5; t += 1) txt(t === 0 ? 'now' : (t < 0 ? `${t}` : `+${t}`), X(t), pl.y + pl.h + 14, { a: 'center', c: t === 0 ? C.ink : C.mute, s: 12, halo: false });
  txt('billions of years (− past, + future)', pl.x + pl.w, pl.y + pl.h + 32, { a: 'right', c: C.dim, s: 11, halo: false });
  txt('Earth–Moon distance (km)', pl.x, chart.y + 8, { c: C.mute, s: 12, halo: false });
  ctx.fillStyle = 'rgba(229,138,106,.10)'; ctx.fillRect(X(0.6), pl.y, X(1.0) - X(0.6), pl.h); txt('totality ends', X(0.8), pl.y + 10, { a: 'center', c: C.red, s: 11, halo: false });
  ctx.strokeStyle = 'rgba(255,241,201,.35)'; ctx.setLineDash([2, 4]); ctx.beginPath(); ctx.moveTo(X(5), pl.y); ctx.lineTo(X(5), pl.y + pl.h); ctx.stroke(); ctx.setLineDash([]);
  txt('Sun swells (≈5 Gyr)', X(5) - 4, pl.y + pl.h - 12, { a: 'right', c: C.mute, s: 11, halo: false });
  if (D.naive) {
    ctx.strokeStyle = C.red; ctx.setLineDash([5, 5]); ctx.lineWidth = 1.6; ctx.beginPath(); let st = false; for (let t = 0; t >= -1.6; t -= 0.005) { const a = naiveAt(t); if (a <= RE) break; st ? ctx.lineTo(X(t), Y(a)) : ctx.moveTo(X(t), Y(a)); st = true; } ctx.stroke(); ctx.setLineDash([]);
    txt(pl.w < 420 ? 'today\'s rate run backwards' : 'today\'s rate, run backwards → collision 1.5 Gyr ago', X(-1.55) + 4, Y(60000), { c: C.red, s: 11 });
  }
  const segm = (ta, tb, dash) => { ctx.setLineDash(dash ? [6, 5] : []); ctx.strokeStyle = C.acc; ctx.lineWidth = 2.2; ctx.beginPath(); for (let t = ta; t <= tb + 1e-9; t += 0.01) { const a = distAt(t); t === ta ? ctx.moveTo(X(t), Y(a)) : ctx.lineTo(X(t), Y(a)); } ctx.stroke(); ctx.setLineDash([]); };
  segm(-4.5, -3.22, true); segm(-3.22, 0, false); segm(0, 5, true);
  for (const p of DATA) { const x = X(p.t), y = Y(p.a); if (p.e) { ctx.strokeStyle = C.ink; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x, Y(p.a - p.e)); ctx.lineTo(x, Y(p.a + p.e)); ctx.stroke(); } disc(x, y, 4.5, C.ink); }
  disc(X(0), Y(384400), 4.5, C.acc2);
  const a = distAt(D.t), cx = X(D.t); ctx.strokeStyle = 'rgba(159,208,255,.5)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(cx, pl.y); ctx.lineTo(cx, pl.y + pl.h); ctx.stroke(); disc(cx, Y(a), 6, C.acc2);
  dragHandler = (dx, dy, x, y) => { if (x >= pl.x - 10 && x <= pl.x + pl.w + 10 && y >= chart.y && y <= chart.y + chart.h) { D.t = clamp(t0 + (x - pl.x) / pl.w * (t1 - t0), t0, t1); $('#dT').value = D.t; updDrift(); } };
  // sky view: Moon and Sun at true angular size in a window of sky
  const msz = 2 * Math.atan(RM / (a - RE)) / DEG, ssz = 0.533, field = Math.max(3.2, msz * 1.25), box = { x: sky.x + 8, y: sky.y + 26, w: sky.w - 16, h: Math.min(sky.h - 90, (sky.w - 16) * (wide ? 0.95 : 0.55)) };
  txt('Your sky then: Moon and Sun at true size', sky.x + 8, sky.y + 10, { c: C.mute, s: 12, halo: false });
  const sk = ctx.createLinearGradient(0, box.y, 0, box.y + box.h); sk.addColorStop(0, '#0b1830'); sk.addColorStop(1, '#1d3354'); ctx.fillStyle = sk; ctx.fillRect(box.x, box.y, box.w, box.h);
  const ppd = box.w / field, my = box.y + box.h / 2;
  if (!(box.w > 20 && box.h > 20) || !Number.isFinite(ppd * msz * my)) return;   // first frame after opening, before layout
  ctx.save(); ctx.beginPath(); ctx.rect(box.x, box.y, box.w, box.h); ctx.clip();
  const sxp = box.x + box.w * 0.78, sg = ctx.createRadialGradient(sxp, my, 0, sxp, my, ssz * ppd * 1.6); sg.addColorStop(0, '#fffaf0'); sg.addColorStop(0.32, '#fff1c9'); sg.addColorStop(0.34, 'rgba(255,241,201,.25)'); sg.addColorStop(1, 'rgba(255,241,201,0)');
  ctx.fillStyle = sg; ctx.beginPath(); ctx.arc(sxp, my, ssz * ppd * 1.6, 0, Math.PI * 2); ctx.fill();
  const mx = box.x + Math.max(box.w * 0.3, msz * ppd / 2 + 6), mg = ctx.createRadialGradient(mx - msz * ppd * 0.15, my - msz * ppd * 0.15, 0, mx, my, msz * ppd / 2); mg.addColorStop(0, '#eeeae2'); mg.addColorStop(1, '#8b8780');
  disc(mx, my, msz * ppd / 2, mg); ctx.restore();
  txt(`${field.toFixed(1)}° of sky`, box.x + box.w - 6, box.y + box.h - 10, { a: 'right', c: C.mute, s: 11 });
  const sy = box.y + box.h + 30, sx0 = sky.x + 14, sw = sky.w - 28, km2px = sw / 500000;
  txt('Earth and Moon to scale', sx0, sy - 14, { c: C.mute, s: 12, halo: false });
  disc(sx0 + RE * km2px, sy + 8, Math.max(RE * km2px, 2.5), '#3c6e9e'); disc(sx0 + a * km2px, sy + 8, Math.max(RM * km2px, 1.6), C.moon);
  ctx.strokeStyle = C.grid; ctx.beginPath(); ctx.moveTo(sx0, sy + 22); ctx.lineTo(sx0 + sw, sy + 22); ctx.stroke();
  txt(`${fmt(Math.round(a / 1000))} thousand km`, sx0 + a * km2px, sy + 34, { a: a * km2px > sw * 0.7 ? 'right' : 'center', c: C.mute, s: 11, halo: false });
}

/* ---------------- Eclipses ---------------- */
const E = { m: 384400, s: 149.6, o: 0, p: 0, play: false };
/* ---------------- eclipses from a place (Astronomy Engine) ---------------- */
const CITIES = [['New York', 40.71, -74.01, 'America/New_York'], ['Los Angeles', 34.05, -118.24, 'America/Los_Angeles'], ['Chicago', 41.88, -87.63, 'America/Chicago'], ['Mexico City', 19.43, -99.13, 'America/Mexico_City'],
  ['São Paulo', -23.55, -46.63, 'America/Sao_Paulo'], ['London', 51.51, -0.13, 'Europe/London'], ['Madrid', 40.42, -3.70, 'Europe/Madrid'], ['Lagos', 6.52, 3.38, 'Africa/Lagos'], ['Cairo', 30.04, 31.24, 'Africa/Cairo'],
  ['Mumbai', 19.08, 72.88, 'Asia/Kolkata'], ['Beijing', 39.9, 116.41, 'Asia/Shanghai'], ['Tokyo', 35.68, 139.69, 'Asia/Tokyo'], ['Sydney', -33.87, 151.21, 'Australia/Sydney']];
const EL = { city: 0, mine: null, list: [], sel: -1, view: 'sky', map: null, earth: null, label: '', geoMiss: null, built: false };
const AUKM = 149597870.7;
const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], norm3 = v => { const n = Math.hypot(...v) || 1; return v.map(x => x / n); };
function place() { const c = EL.city === -1 && EL.mine ? EL.mine : CITIES[EL.city]; return { name: c[0], lat: c[1], lon: c[2], o: new Astronomy.Observer(c[1], c[2], 0) }; }
function moonAltAt(t, o) { const A = Astronomy, q = A.Equator(A.Body.Moon, t, o, true, true); return A.Horizon(t, o, q.ra, q.dec, 'normal').altitude; }
const zone = () => (EL.city === -1 ? undefined : CITIES[EL.city][3]);
const tzOpt = () => { const z = zone(); try { if (z) new Intl.DateTimeFormat([], { timeZone: z }); return z ? { timeZone: z } : {}; } catch (_) { return {}; } };
const tLoc = d => d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', ...tzOpt() }), dLoc = d => d.toLocaleDateString(undefined, { weekday: 'short', year: 'numeric', month: 'short', day: 'numeric', ...tzOpt() });
const tzName = d => { try { return new Intl.DateTimeFormat([], { timeZoneName: 'short', ...tzOpt() }).formatToParts(d).find(p => p.type === 'timeZoneName').value; } catch (_) { return ''; } };
const globalSolar = e => Astronomy.SearchGlobalSolarEclipse(Astronomy.MakeTime(new Date(e.t - 432e5)));
function refreshEclList() { EL.busy = true; renderEclList(); setTimeout(() => { try { buildEclList(); } catch (err) { console.error(err); EL.list = []; } EL.busy = false; renderEclList(); O.dirty = true; }, 40); }
function buildEclList() {
  const A = window.Astronomy; if (!A) return;
  const P = place(), now = A.MakeTime(new Date()), out = [], until = new Date().getFullYear() + 40;
  let s = A.SearchLocalSolarEclipse(now, P.o), n = 0, ns = 0;
  while (s && n++ < 45 && ns < 6 && s.peak.time.date.getFullYear() < until) {
    if (Math.max(s.partial_begin.altitude, s.peak.altitude, s.partial_end.altitude) > 0) { out.push({ solar: true, kind: s.kind, s, t: s.peak.time.date.getTime() }); ns++; }
    s = A.NextLocalSolarEclipse(s.peak.time, P.o);
  }
  let l = A.SearchLunarEclipse(now), nl = 0; n = 0;
  while (l && n++ < 30 && nl < 8) {
    const sd = l.sd_partial || l.sd_penum, up = [-1, -0.5, 0, 0.5, 1].map(k => moonAltAt(l.peak.AddDays(k * sd / 1440), P.o) > -0.3);
    if (up.some(Boolean)) { out.push({ solar: false, kind: l.kind, l, up, t: l.peak.date.getTime() }); nl++; }
    l = A.NextLunarEclipse(l.peak);
  }
  out.sort((a, b) => a.t - b.t); EL.list = out.slice(0, 12); EL.sel = -1; EL.map = null; EL.label = ''; EL.geoMiss = null;
}
function eclTitle(e) {
  if (e.solar) { const pct = Math.round(e.s.obscuration * 100);
    if (e.s.peak.altitude < 0) return `Partial solar eclipse at ${e.s.partial_begin.altitude < 0 ? 'sunrise' : 'sunset'} · the deepest part is below the horizon`;
    return e.kind === 'total' ? 'Total solar eclipse: totality from here!' : e.kind === 'annular' ? 'Annular solar eclipse: a ring of fire from here' : `Partial solar eclipse · ${pct < 1 ? 'under 1' : pct}% of the Sun covered`; }
  return e.kind === 'total' ? `Total lunar eclipse · Moon fully in shadow for ${Math.round(2 * e.l.sd_total)} min` : e.kind === 'partial' ? `Partial lunar eclipse · ${Math.round(e.l.obscuration * 100)}% of the Moon in the dark shadow` : 'Penumbral lunar eclipse · a faint dimming, easy to miss';
}
function eclDetail(e) {
  if (e.solar) { const s = e.s, a = [s.partial_begin.altitude, s.peak.altitude, s.partial_end.altitude];
    let t = `${tLoc(s.partial_begin.time.date)} – ${tLoc(s.partial_end.time.date)}`;
    if (a[0] < 0 && a[2] > 0) t += ' · already under way at sunrise'; else if (a[0] > 0 && a[2] < 0) t += ' · the Sun sets during it';
    if (a[1] < 0) t += ' · deepest part below the horizon'; return t; }
  const l = e.l, sd = l.sd_partial || l.sd_penum, b = l.peak.AddDays(-sd / 1440).date, f = l.peak.AddDays(sd / 1440).date;
  return `${tLoc(b)} – ${tLoc(f)}${e.kind === 'penumbral' ? '' : ' (shadow bite)'} · ${e.up.every(Boolean) ? 'Moon up the whole time' : e.up[0] && !e.up[4] ? 'the Moon sets during it' : !e.up[0] && e.up[4] ? 'the Moon rises during it' : 'Moon up for part of it'}`;
}
function eclContacts(e) {
  const P = place(), alt = (a, w) => a < -0.5 ? `${w} below the horizon` : `${w} ${Math.round(Math.max(0, a))}° up`, out = [];
  if (e.solar) { const s = e.s, c = [['Begins', s.partial_begin], [s.kind === 'annular' ? 'Ring of fire begins' : 'Totality begins', s.total_begin], ['Maximum', s.peak], [s.kind === 'annular' ? 'Ring of fire ends' : 'Totality ends', s.total_end], ['Ends', s.partial_end]];
    for (const [n, k] of c) if (k) out.push(`${n} ${tLoc(k.time.date)}${n === 'Maximum' ? ` · ${Math.round(s.obscuration * 100)}% covered` : ''} · ${alt(k.altitude, 'Sun')}`);
    out.push('Never look at the Sun without certified eclipse glasses (except during totality itself).');
  } else { const l = e.l, c = [['Faint shading begins', -l.sd_penum], ['Shadow bite begins', -l.sd_partial], ['Totality begins', -l.sd_total], ['Maximum', 0], ['Totality ends', l.sd_total], ['Shadow bite ends', l.sd_partial], ['Faint shading ends', l.sd_penum]];
    for (const [n, m] of c) if (m || n === 'Maximum') { const t = l.peak.AddDays(m / 1440); out.push(`${n} ${tLoc(t.date)} · ${alt(moonAltAt(t, P.o), 'Moon')}`); }
    out.push('Safe to watch with the naked eye. Binoculars help.');
  }
  out.push(`Times in ${tzName(new Date(e.t)) || 'local time'}.`); return out;
}
function renderEclList() {
  const box = $('#eList'); if (!box) return;
  if (!window.Astronomy) { box.innerHTML = '<p class="note">The eclipse calculator did not load, so only the sandbox below is available.</p>'; return; }
  if (EL.busy) { box.innerHTML = '<p class="note">Working out eclipses for this place…</p>'; return; }
  box.innerHTML = EL.list.length ? EL.list.map((e, i) => `<button class="eitem" data-i="${i}" aria-pressed="${i === EL.sel}"><b>${esc(dLoc(new Date(e.t)))}</b><span>${esc(eclTitle(e))}</span>${i === EL.sel ? `<ul>${eclContacts(e).map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : `<small>${esc(eclDetail(e))}</small>`}</button>`).join('')
    : '<p class="note">No eclipses visible from here in the coming decades.</p>';
  $$('#eList .eitem').forEach(b => b.onclick = () => selectEcl(+b.dataset.i));
}
function selectEcl(i) {
  const e = EL.list[i]; if (!e) return; EL.sel = i; EL.map = null; renderEclList();
  const P = place();
  if (e.solar) { // set the sky sandbox to the real geometry seen from this place at local maximum
    const A = Astronomy, t = e.s.peak.time, qs = A.Equator(A.Body.Sun, t, P.o, true, true), qm = A.Equator(A.Body.Moon, t, P.o, true, true);
    E.m = clamp(qm.dist * AUKM + RE, 356400, 420000); E.s = clamp(qs.dist * AUKM / 1e6, 147.1, 152.1); E.o = clamp(A.AngleBetween(qs.vec, qm.vec) * 60, 0, 45); E.p = 0; E.play = false;
    $('#eM').value = E.m; $('#eS').value = E.s; $('#eO').value = E.o; $('#eP').value = 0; $('#ePlay').textContent = 'Play the eclipse';
    // the side view shows the whole Earth at greatest eclipse: how far the shadow's axis passes from Earth's centre
    const g = globalSolar(e), M = A.GeoMoon(g.peak), S = A.GeoVector(A.Body.Sun, g.peak, true), ax = [M.x - S.x, M.y - S.y, M.z - S.z], L = Math.hypot(...ax), d = ax.map(v => v / L), md = M.x * d[0] + M.y * d[1] + M.z * d[2];
    EL.geoMiss = Math.hypot(M.x - md * d[0], M.y - md * d[1], M.z - md * d[2]) * AUKM;
    EL.label = `${P.name} · ${dLoc(new Date(e.t))} · maximum at ${tLoc(new Date(e.t))}${e.s.peak.altitude < 0 ? ' (Sun below the horizon)' : ''}`;
    updEcl(); if (EL.view === 'map') O.dirty = true;
  } else { EL.label = ''; EL.geoMiss = null; setEclView('map'); }
  O.dirty = true;
}
function setEclView(v) { EL.view = v; seg('#eView', v); if (v === 'map' && EL.sel < 0 && EL.list.length) selectEcl(0); O.dirty = true; }
// Map of where the selected eclipse can be seen. Sun and Moon positions come from Astronomy Engine; the shadow geometry is done here.
function eclMapData(e) {
  const A = Astronomy, NX = 360, NY = 180, U = new Float32Array(NX * NY * 3);
  for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) { const la = (90 - (j + 0.5)) * DEG, lo = (-180 + (i + 0.5)) * DEG, k = (j * NX + i) * 3; U[k] = Math.cos(la) * Math.cos(lo); U[k + 1] = Math.cos(la) * Math.sin(lo); U[k + 2] = Math.sin(la); }
  const ecef = (v, t) => { const q = A.RotateVector(A.Rotation_EQJ_EQD(t), v), th = A.SiderealTime(t) * 15 * DEG; return [(Math.cos(th) * q.x + Math.sin(th) * q.y) * AUKM, (-Math.sin(th) * q.x + Math.cos(th) * q.y) * AUKM, q.z * AUKM]; };
  if (!e.solar) { // lunar: where the Moon is above the horizon at maximum
    const t = e.l.peak, m = ecef(A.GeoMoon(t), t), mn = Math.hypot(...m), up = new Uint8Array(NX * NY);
    for (let c = 0; c < NX * NY; c++) up[c] = (U[c * 3] * m[0] + U[c * 3 + 1] * m[1] + U[c * 3 + 2] * m[2]) / mn > -0.01 ? 1 : 0;
    return { up, sub: [Math.asin(m[2] / mn) / DEG, Math.atan2(m[1], m[0]) / DEG] };
  }
  const g = globalSolar(e), tp = g.peak, obs = new Float32Array(NX * NY), night = new Uint8Array(NX * NY), path = [];
  for (let k = -44; k <= 44; k++) {
    const t = tp.AddDays(k * 5 / 1440), M = ecef(A.GeoMoon(t), t), S = ecef(A.GeoVector(A.Body.Sun, t, true), t);
    const ax = [M[0] - S[0], M[1] - S[1], M[2] - S[2]], D = Math.hypot(...ax), d = ax.map(v => v / D), kp = (RS + RM) / D;
    if (k === 0) for (let c = 0; c < NX * NY; c++) night[c] = U[c * 3] * S[0] + U[c * 3 + 1] * S[1] + U[c * 3 + 2] * S[2] < 0 ? 1 : 0;
    for (let c = 0; c < NX * NY; c++) {
      const Gx = U[c * 3] * RE, Gy = U[c * 3 + 1] * RE, Gz = U[c * 3 + 2] * RE, vx = Gx - M[0], vy = Gy - M[1], vz = Gz - M[2], x = vx * d[0] + vy * d[1] + vz * d[2];
      if (x <= 0) continue;
      const px = vx - x * d[0], py = vy - x * d[1], pz = vz - x * d[2], rho = Math.sqrt(px * px + py * py + pz * pz);
      if (rho > RM + x * kp) continue; // outside the partial shadow
      if (U[c * 3] * (S[0] - Gx) + U[c * 3 + 1] * (S[1] - Gy) + U[c * 3 + 2] * (S[2] - Gz) <= 0) continue; // the Sun is below the horizon there
      const dist = Math.sqrt(vx * vx + vy * vy + vz * vz), aS = RS / (D + x), aM = RM / dist, th = rho * D / (x * (D + x)), f = overlapFrac(aS, aM, th);
      if (f > obs[c]) obs[c] = f;
    }
    // central line: where the shadow's axis meets the ground
    const md = M[0] * d[0] + M[1] * d[1] + M[2] * d[2], disc2 = md * md - (M[0] * M[0] + M[1] * M[1] + M[2] * M[2]) + RE * RE;
    if (disc2 >= 0) { const sg = -md - Math.sqrt(disc2), P = [M[0] + sg * d[0], M[1] + sg * d[1], M[2] + sg * d[2]]; path.push([Math.asin(P[2] / RE) / DEG, Math.atan2(P[1], P[0]) / DEG, Math.abs(2 * (RM - sg * (RS - RM) / D))]); }
  }
  return { obs, night, path, kind: g.kind, glat: g.latitude, glon: g.longitude };
}
function wrapLines(s, maxW, size) {
  ctx.font = `500 ${size}px Jost, Futura, sans-serif`; const out = []; let line = '';
  for (const w of s.split(' ')) { const t = line ? line + ' ' + w : w; if (ctx.measureText(t).width > maxW && line) { out.push(line); line = w; } else line = t; }
  if (line) out.push(line); return out;
}
function drawEclMap(R) {
  const e = EL.list[EL.sel], A = window.Astronomy;
  if (!e || !A) { txt(A ? 'Pick an eclipse from the list to see where it can be seen.' : 'The eclipse calculator did not load.', R.x + R.w / 2, R.y + R.h / 2, { a: 'center', c: C.mute }); return; }
  if (!EL.earth) { EL.earth = 'loading'; fetch('earth_2k.jpg').then(r => r.blob()).then(b => createImageBitmap(b)).then(img => { EL.earth = img; O.dirty = true; }).catch(() => { EL.earth = 'none'; }); }
  if (!EL.map || EL.map.e !== e) EL.map = Object.assign(eclMapData(e), { e });
  const M = EL.map, legH = R.w < 500 ? 62 : 44, mw = Math.min(R.w, (R.h - legH) * 2), mh = mw / 2, mx = R.x + (R.w - mw) / 2, my = R.y + 2;
  ctx.fillStyle = '#0b1220'; ctx.fillRect(mx, my, mw, mh);
  if (EL.earth && typeof EL.earth === 'object') { ctx.globalAlpha = 0.9; ctx.drawImage(EL.earth, mx, my, mw, mh); ctx.globalAlpha = 1; }
  const NX = 360, NY = 180;
  if (!EL.oc) { EL.oc = document.createElement('canvas'); EL.oc.width = NX; EL.oc.height = NY; }
  if (EL.ocFor !== M) { const ox = EL.oc.getContext('2d'), im = ox.createImageData(NX, NY);
    for (let c = 0; c < NX * NY; c++) {
      let r = 0, g = 0, b = 0, a = 0;
      if (e.solar) { const f = M.obs[c]; if (f > 0.004) { r = 255; g = Math.round(150 * (1 - f) + 60); b = 30; a = Math.round(70 + 150 * f); } else if (M.night[c]) { g = 2; b = 12; a = 165; } }
      else if (!M.up[c]) { g = 2; b = 12; a = 210; }
      im.data[c * 4] = r; im.data[c * 4 + 1] = g; im.data[c * 4 + 2] = b; im.data[c * 4 + 3] = a;
    }
    ox.putImageData(im, 0, 0); EL.ocFor = M; }
  ctx.imageSmoothingEnabled = true; ctx.drawImage(EL.oc, mx, my, mw, mh);
  const X = lo => mx + (lo + 180) / 360 * mw, Y = la => my + (90 - la) / 180 * mh;
  ctx.strokeStyle = 'rgba(255,255,255,.12)'; ctx.lineWidth = 1; ctx.beginPath(); for (let lo = -150; lo <= 150; lo += 30) { ctx.moveTo(X(lo), my); ctx.lineTo(X(lo), my + mh); } for (let la = -60; la <= 60; la += 30) { ctx.moveTo(mx, Y(la)); ctx.lineTo(mx + mw, Y(la)); } ctx.stroke();
  if (e.solar && M.path.length > 1) {
    ctx.strokeStyle = M.kind === 'annular' ? '#ffd27a' : '#05060a'; ctx.lineWidth = Math.max(3, mw / 260); ctx.lineCap = 'round'; ctx.beginPath(); let prev = null;
    for (const [la, lo] of M.path) { const x = X(lo), y = Y(la); if (prev === null || Math.abs(lo - prev) > 180) ctx.moveTo(x, y); else ctx.lineTo(x, y); prev = lo; }
    ctx.stroke(); if (M.kind !== 'annular') { ctx.strokeStyle = 'rgba(255,255,255,.55)'; ctx.lineWidth = 1; ctx.stroke(); }
  }
  if (!e.solar) { // edge of the region where the Moon is up: points 90° from the sub-lunar point
    const la0 = M.sub[0] * DEG, lo0 = M.sub[1] * DEG, c0 = [Math.cos(la0) * Math.cos(lo0), Math.cos(la0) * Math.sin(lo0), Math.sin(la0)], a = norm3(cross3(c0, [0, 0, 1])), b = cross3(c0, a);
    ctx.strokeStyle = 'rgba(233,227,212,.55)'; ctx.lineWidth = 1.2; ctx.beginPath(); let prev = null;
    for (let k = 0; k <= 360; k += 2) { const t = k * DEG, v = [a[0] * Math.cos(t) + b[0] * Math.sin(t), a[1] * Math.cos(t) + b[1] * Math.sin(t), a[2] * Math.cos(t) + b[2] * Math.sin(t)], lo = Math.atan2(v[1], v[0]) / DEG, la = Math.asin(clamp(v[2], -1, 1)) / DEG;
      if (prev === null || Math.abs(lo - prev) > 180) ctx.moveTo(X(lo), Y(la)); else ctx.lineTo(X(lo), Y(la)); prev = lo; }
    ctx.stroke(); }
  if (!e.solar) { disc(X(M.sub[1]), Y(M.sub[0]), 4, '#e9e3d4'); txt('Moon overhead', X(M.sub[1]) + 8, Y(M.sub[0]), { s: 11.5, c: C.ink }); }
  const P = place(), px = X(P.lon), py = Y(P.lat); disc(px, py, 5, C.acc2); ctx.strokeStyle = '#000'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(px, py, 5, 0, 7); ctx.stroke();
  txt(`${P.name}${e.solar ? ` · ${Math.round(e.s.obscuration * 100)}%` : ''}`, px + 9, py - 10, { s: 12, c: C.acc2, w: 600 });
  const head = { total: 'Total', annular: 'Annular', partial: 'Partial', penumbral: 'Penumbral', hybrid: 'Hybrid' };
  txt(`${head[e.solar ? M.kind : e.kind] || ''} ${e.solar ? 'solar' : 'lunar'} eclipse · ${dLoc(new Date(e.t))}`, mx + 8, my + 14, { s: 13, w: 600 });
  const leg = e.solar ? `Orange: the Sun is partly covered (deeper = more). ${M.path.length > 1 ? (M.kind === 'annular' ? 'Gold line: path of the ring of fire' : 'Black line: path of totality') + `, about ${fmt(Math.round(M.path[Math.floor(M.path.length / 2)][2] / 10) * 10)} km wide. ` : ''}Dark: night at the moment of greatest eclipse.`
    : 'Unshaded: the Moon is above the horizon at maximum. Everyone there sees the same eclipse at the same moment.';
  wrapLines(leg, mw - 8, 11.5).slice(0, 4).forEach((ln, i) => txt(ln, mx + 4, my + mh + 14 + i * 15, { s: 11.5, c: C.mute }));
}

function eclGeom() { // arcmin; Moon seen from the ground directly beneath it
  const sS = 2 * Math.asin(RS / (E.s * 1e6)) / DEG * 60, sM = 2 * Math.asin(RM / (E.m - RE)) / DEG * 60;
  const Lu = (E.s * 1e6 - E.m) * RM / (RS - RM); return { sS, sM, Lu };
}
function overlapFrac(r1, r2, d) { // fraction of circle 1 (Sun) area covered by circle 2 (Moon)
  if (d >= r1 + r2) return 0; if (d <= Math.abs(r2 - r1)) return r2 >= r1 ? 1 : (r2 * r2) / (r1 * r1);
  const a = r1 * r1 * Math.acos((d * d + r1 * r1 - r2 * r2) / (2 * d * r1)) + r2 * r2 * Math.acos((d * d + r2 * r2 - r1 * r1) / (2 * d * r2)) - 0.5 * Math.sqrt((-d + r1 + r2) * (d + r1 - r2) * (d - r1 + r2) * (d + r1 + r2));
  return a / (Math.PI * r1 * r1);
}
function eclType(g) { const rs = g.sS / 2, rm = g.sM / 2, o = E.o; if (o >= rs + rm) return 'none'; if (rm >= rs && o <= rm - rs) return 'total'; if (rm < rs && o <= rs - rm) return 'annular'; return 'partial'; }
function updEcl() {
  const g = eclGeom(), type = eclType(g), surf = E.m - RE;
  $('#eMV').textContent = `${fmt(E.m)} km`; $('#eSV').textContent = `${E.s.toFixed(1)} million km${E.s < 147.6 ? ' (early January)' : E.s > 151.6 ? ' (early July)' : ''}`;
  $('#eOV').textContent = E.o ? `${E.o.toFixed(1)}′ (${(E.o / g.sS).toFixed(2)} Sun-widths)` : 'dead centre'; $('#ePV').textContent = E.p === 0 ? 'centred' : (E.p < 0 ? 'approaching' : 'leaving');
  const names = { total: 'Total eclipse: the Moon covers the whole Sun', annular: 'Annular: a ring of Sun stays visible', partial: 'Partial: only part of the Sun is covered', none: 'No eclipse: the Moon passes clear of the Sun' };
  const mag = clamp((g.sS / 2 + g.sM / 2 - E.o) / g.sS, 0, 9);
  $('#eRO').innerHTML = `<span>Result</span><span style="white-space:normal">${names[type]}</span><span>Sun's apparent size</span><span>${g.sS.toFixed(1)}′</span><span>Moon's apparent size</span><span>${g.sM.toFixed(1)}′ (${(g.sM / g.sS * 100).toFixed(1)}% of Sun)</span>
  <span>Moon's shadow cone length</span><span>${fmt(Math.round(g.Lu))} km</span><span>Moon to the ground beneath it</span><span>${fmt(surf)} km: ${g.Lu > surf ? 'shadow reaches' : 'shadow falls short'}</span>${type !== 'none' ? `<span>Magnitude</span><span>${mag.toFixed(3)}</span>` : ''}`;
}
function drawEclipse(dtReal) {
  const R = region(); ctx.clearRect(0, 0, W2, H2);
  if (EL.view === 'map') { drawEclMap(R); return; }
  if (E.play) { E.p += dtReal * 0.12; if (E.p > 1) { E.p = 1; E.play = false; $('#ePlay').textContent = 'Play the eclipse'; } $('#eP').value = E.p; updEcl(); }
  const g = eclGeom(), wide = R.w > 640, skyH = R.h * (wide ? 0.66 : 0.62);
  const sky = { x: R.x, y: R.y, w: R.w, h: skyH - 10 }, geo = { x: R.x, y: R.y + skyH + 6, w: R.w, h: R.h - skyH - 6 };
  const ppm = Math.min(sky.w, sky.h) / 95; // px per arcmin
  const sx = sky.x + sky.w / 2, sy = sky.y + sky.h / 2, rs = g.sS / 2 * ppm, rm = g.sM / 2 * ppm;
  const mxArc = E.p * (g.sS + g.sM) * 0.85, myArc = -E.o, d = Math.hypot(mxArc, myArc), cover = overlapFrac(g.sS / 2, g.sM / 2, d);
  const totality = d <= (g.sM - g.sS) / 2 && g.sM >= g.sS, bright = 1 - (totality ? 1 : Math.pow(cover, 3) * 0.92);
  const sk = ctx.createLinearGradient(0, sky.y, 0, sky.y + sky.h); sk.addColorStop(0, `rgb(${Math.round(40 * bright)},${Math.round(90 * bright)},${Math.round(160 * bright)})`); sk.addColorStop(1, `rgb(${Math.round(90 * bright)},${Math.round(140 * bright)},${Math.round(200 * bright)})`);
  ctx.save(); ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(sky.x, sky.y, sky.w, sky.h, 12); else ctx.rect(sky.x, sky.y, sky.w, sky.h); ctx.clip(); ctx.fillStyle = sk; ctx.fillRect(sky.x, sky.y, sky.w, sky.h);
  if (totality) { // corona and a few stars
    for (let i = 0; i < 26; i++) { const a = i / 26 * Math.PI * 2 + 0.3 * Math.sin(i * 7.1), len = rs * (1.8 + 1.4 * Math.abs(Math.sin(i * 2.3))); const cg = ctx.createLinearGradient(sx, sy, sx + Math.cos(a) * len, sy + Math.sin(a) * len); cg.addColorStop(0, 'rgba(240,244,255,.55)'); cg.addColorStop(1, 'rgba(240,244,255,0)');
      ctx.strokeStyle = cg; ctx.lineWidth = rs * 0.25; ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx + Math.cos(a) * len, sy + Math.sin(a) * len); ctx.stroke(); }
    const cg = ctx.createRadialGradient(sx, sy, rs, sx, sy, rs * 2.4); cg.addColorStop(0, 'rgba(235,240,255,.8)'); cg.addColorStop(1, 'rgba(235,240,255,0)'); disc(sx, sy, rs * 2.4, cg);
    for (let i = 0; i < 30; i++) disc(sky.x + ((i * 97.3) % sky.w), sky.y + ((i * 61.7) % sky.h), 1, 'rgba(255,255,255,.6)');
  } else {
    const sgl = ctx.createRadialGradient(sx, sy, 0, sx, sy, rs * 2.2); sgl.addColorStop(0, '#fffdf6'); sgl.addColorStop(0.45, '#fff6dc'); sgl.addColorStop(0.46, 'rgba(255,240,200,.28)'); sgl.addColorStop(1, 'rgba(255,240,200,0)');
    disc(sx, sy, rs * 2.2, sgl); disc(sx, sy, rs, '#fffaf0');
  }
  disc(sx + mxArc * ppm, sy + myArc * ppm, rm, totality ? '#05070a' : (cover > 0 ? '#06080c' : `rgba(30,45,70,${0.25 * bright})`));
  ctx.restore();
  txt(totality ? 'Totality' : cover > 0 ? `${Math.round(cover * 100)}% of the Sun covered` : 'Sky near the Sun', sky.x + 12, sky.y + 18, { c: C.ink, s: 13 });
  txt(EL.label || 'Seen from directly under the Moon · true relative sizes', sky.x + 12, sky.y + sky.h - 14, { c: C.mute, s: 11.5 });
  // Side view. Distances along the Sun–Earth line are squeezed; sideways distances are true (Earth's radius sets the scale),
  // so the shadow's footprint on the ground (total/annular strip, partial-eclipse zone) is drawn at its real size.
  const gx = geo.x + 30, gy = geo.y + geo.h / 2, gw = geo.w - 50;
  if (geo.h > 60) {
    const Rarc = Math.min(geo.h * 0.42, gw * 0.2), kmV = Rarc / RE;
    const sunR = Math.min(geo.h * 0.42, 70), sunX = gx - sunR * 0.4, earthX = gx + gw - 2 * Rarc - 4, moonX = sunX + (earthX - sunX) * 0.5, moonR = Math.max(4, 1737 * kmV);
    const cxE = earthX + Rarc, Dsun = E.s * 1e6;
    const km = DEG / 60 * (E.m - RE), along = EL.geoMiss != null ? EL.geoMiss : mxArc * km, cross = EL.geoMiss != null ? 0 : myArc * km, miss = Math.hypot(along, cross);
    const yG = gy + along * kmV, slope = (yG - gy) / (earthX - sunX), yM = gy + slope * (moonX - sunX);
    // distance from the Moon to the ground where the shadow axis lands (longer away from the centre of Earth's disc)
    const hitsCentre = miss < RE, dGround = E.m - (hitsCentre ? Math.sqrt(RE * RE - miss * miss) : 0);
    const rU = RM * (1 - dGround / g.Lu), rP = RM + dGround * (RS + RM) / (Dsun - E.m);
    const tipX = moonX + (earthX - moonX) * (g.Lu / (E.m - RE)), tipY = yM + slope * (tipX - moonX);
    ctx.save(); ctx.beginPath(); ctx.rect(geo.x, geo.y, geo.w, geo.h); ctx.clip();
    // sunlight wash between the Sun and Earth, so shadow reads as darker than lit space
    const wash = ctx.createLinearGradient(sunX, 0, earthX, 0); wash.addColorStop(0, 'rgba(255,236,190,.16)'); wash.addColorStop(1, 'rgba(255,236,190,.06)');
    ctx.fillStyle = wash; ctx.beginPath(); ctx.moveTo(sunX, gy - sunR); ctx.lineTo(cxE, gy - Rarc * 1.05); ctx.lineTo(cxE, gy + Rarc * 1.05); ctx.lineTo(sunX, gy + sunR); ctx.closePath(); ctx.fill();
    // penumbra (partial shadow) and umbra/antumbra
    const pTop = yG - rP * kmV, pBot = yG + rP * kmV, gxAt = y => cxE - Math.sqrt(Math.max(0, Rarc * Rarc - (y - gy) * (y - gy)));
    ctx.fillStyle = 'rgba(0,0,0,.42)'; ctx.beginPath(); ctx.moveTo(moonX, yM - moonR); ctx.lineTo(cxE, pTop + slope * (cxE - earthX)); ctx.lineTo(cxE, pBot + slope * (cxE - earthX)); ctx.lineTo(moonX, yM + moonR); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,.85)'; ctx.beginPath(); ctx.moveTo(moonX, yM - moonR); ctx.lineTo(tipX, tipY); ctx.lineTo(moonX, yM + moonR); ctx.closePath(); ctx.fill();
    if (tipX < cxE) { const ex = cxE, spread = (ex - tipX) * moonR / (tipX - moonX); ctx.fillStyle = 'rgba(0,0,0,.55)'; ctx.beginPath(); ctx.moveTo(tipX, tipY); ctx.lineTo(ex, tipY + slope * (ex - tipX) - spread); ctx.lineTo(ex, tipY + slope * (ex - tipX) + spread); ctx.closePath(); ctx.fill(); }
    ctx.strokeStyle = 'rgba(255,241,201,.4)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(sunX, gy - sunR); ctx.lineTo(tipX, tipY); ctx.moveTo(sunX, gy + sunR); ctx.lineTo(tipX, tipY); ctx.stroke();
    // Earth (lit on the Sun side) covers the shadow beyond its surface
    const eg = ctx.createRadialGradient(cxE - Rarc * 0.5, gy, Rarc * 0.1, cxE, gy, Rarc); eg.addColorStop(0, '#3f78ad'); eg.addColorStop(0.75, '#1d3f63'); eg.addColorStop(1, '#0f2238');
    disc(cxE, gy, Rarc, eg);
    // the footprint on Earth's sunlit face
    const hitsEarth = miss < RE + rP, ang = y => Math.PI - Math.asin(clamp((y - gy) / Rarc, -1, 1));
    ctx.strokeStyle = '#4a86c0'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(cxE, gy, Rarc, 0, Math.PI * 2); ctx.stroke();
    if (hitsEarth) {
      const t = clamp(pTop, gy - Rarc, gy + Rarc), b = clamp(pBot, gy - Rarc, gy + Rarc);
      ctx.strokeStyle = 'rgba(8,10,16,.9)'; ctx.lineWidth = 7; ctx.beginPath(); ctx.arc(cxE, gy, Rarc, ang(b), ang(t)); ctx.stroke();
      if (hitsCentre) { const w = Math.max(2.5, Math.abs(rU) * kmV); ctx.strokeStyle = rU > 0 ? '#000' : C.red; ctx.lineWidth = 12; ctx.beginPath(); ctx.arc(cxE, gy, Rarc, ang(yG + w), ang(yG - w)); ctx.stroke();
        disc(gxAt(yG), yG, 2.5, rU > 0 ? '#fff' : C.red); }
    }
    disc(sunX, gy, sunR, '#fff1c9'); txt('Sun', gx, gy, { a: 'center', c: '#3a2a00', halo: false, s: 12, w: 600 });
    disc(moonX, yM, moonR, '#bfbcb5');
    ctx.restore();
    txt('Moon', moonX, yM - moonR - 10, { a: 'center', c: C.mute, s: 12 });
    txt('Earth', cxE, gy + Rarc + 14, { a: 'center', c: C.mute, s: 11.5 });
    const lx = earthX - 12, ly = geo.y + 16;
    if (!hitsEarth) txt('the shadow misses Earth: no eclipse anywhere', lx, ly, { a: 'right', c: C.mute, s: 12 });
    else if (!hitsCentre) txt(`only the partial shadow touches Earth`, lx, ly, { a: 'right', c: C.mute, s: 12 });
    else if (rU > 0) txt(`shadow tip reaches the ground → total in a strip ≈ ${fmt(Math.round(2 * rU))} km wide`, lx, ly, { a: 'right', c: C.acc2, s: 12 });
    else txt(`shadow tip ends in space → annular in a strip ≈ ${fmt(Math.round(-2 * rU))} km wide`, lx, ly, { a: 'right', c: C.red, s: 12 });
    if (hitsEarth) txt(`partial eclipse across ≈ ${fmt(Math.round(2 * rP / 100) * 100)} km`, lx, ly + 17, { a: 'right', c: C.dim, s: 11 });
    txt(EL.geoMiss != null ? (geo.w < 600 ? 'Whole Earth at greatest eclipse' : 'Whole Earth at the moment of greatest eclipse · footprint to scale') : geo.w < 600 ? 'Sun distance squeezed · ground footprint to scale' : 'Side view. The Sun distance is squeezed; sideways sizes and the ground footprint are to scale.', geo.x + 8, geo.y + geo.h - 6, { c: C.dim, s: 11 });
  }
}

/* ---------------- loop & lifecycle ---------------- */
let raf = 0, last = 0, roT = 0;
function frame(now) {
  raf = requestAnimationFrame(frame); const dt = Math.max(0, Math.min((now - last) / 1000, 0.1)); last = now;
  if (O.tab === 'system') {
    if (O.playing) { O.d += dt * O.speed; O.dirty = true; }
    if (O.dirty) { const st = render3D(); O.dirty = false; if (!O.playing || now - roT > 180) { readouts(st); roT = now; } }
  } else { dragHandler = null; if (O.tab === 'fall') drawFall(dt); else if (O.tab === 'drift') drawDrift(); else if (O.tab === 'eclipse') drawEclipse(dt); }
}
function resize() { if (R3) { R3.setSize(innerWidth, innerHeight, false); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); } size2d(); O.dirty = true; }
async function open(tab) {
  if (!built) { buildDOM(); await build3D(); built = true; setFall(1); updDrift(); updEcl(); }
  active = true; $('#odock').style.display = ''; resize(); setTab(tab && TABS.some(t => t[0] === tab) ? tab : O.tab);
  if (innerWidth < 760) expand(false);
  last = performance.now(); cancelAnimationFrame(raf); raf = requestAnimationFrame(frame);
}
function close() {
  active = false; cancelAnimationFrame(raf); for (const el of [canvas3, canvas2, $('#olabels'), $('#odock'), insetLbl]) if (el) el.style.display = 'none';
}
function about() {
  UI.openInfo(`<h2>Orbit &amp; eclipses</h2><p class="en">How the Moon moves, and why it matters</p>
  <p>The System view runs the Moon and Sun from simplified versions of the standard lunar theory (the kind used in astronomy handbooks), accurate to a fraction of a degree. Checked against every solar and lunar eclipse of 2025–2027, it gets the type right each time and the moment of greatest eclipse within about 15 minutes. It shows real phases, libration and eclipse shadows.</p>
  <h3>Eclipses from your location</h3><p>The Eclipses tab and the "next eclipse" buttons use Astronomy Engine (Don Cross, MIT licence), which follows the Moon and Sun to within arcseconds. Against NASA's catalogue, greatest eclipse comes out within 6 seconds and the point of greatest eclipse within 5 km; local contact times for Tangier in 2027 match published tables to within 4 seconds. The world map's shading is computed here from the true shadow geometry and agrees with the library's local predictions to within about 1–2% of the Sun covered. Never look at the Sun without certified eclipse glasses, except during totality itself.</p>
  <h3>Moon's distance through time</h3><ul>
  <li>620 million years ago: 21.9-hour days and 96.5% of today's distance, from tidal rhythmites in South Australia (Williams 2000)</li>
  <li>1.4 billion years ago: an 18.7-hour day and about 341,000 km, from cyclic sediments in China (Meyers &amp; Malinverno 2018)</li>
  <li>2.46 billion years ago: 321,800 ± 6,500 km and a 16.9-hour day, from banded iron formations in Western Australia (Lantink et al. 2022)</li>
  <li>3.2 billion years ago: about 70% of today's distance and a roughly 13-hour day, from tidal bundles in South Africa (Eulenfeld &amp; Heubeck 2023)</li></ul>
  <h3>Eclipse statistics</h3><p>Shares of eclipse types for 2000 BCE–3000 CE are Fred Espenak's: total 26.7%, annular 33.2%, hybrid 4.8%, partial 35.3%.</p>
  <h3>Simplifications</h3><ul><li>Fall &amp; miss uses a two-body orbit (Earth and Moon only, no Sun).</li><li>The 3D view shows the Sun's direction, not its true distance; "Distance ÷5" compresses only the Moon's distance, never the sizes or the shadow geometry.</li><li>Day lengths in Drifting come from conserving Earth–Moon angular momentum and ignore solar tides, which slowed Earth a little more.</li></ul>`);
}
window.LunaOrbit = { open, close, about, playDrift: () => { if (O.tab !== 'drift') return; playDrift(); }, _test: { EL, CITIES, eclMapData, buildEclList, place } }; // _test: used by tools/eclipse_map_check.js
})();
