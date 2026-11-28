/* Luna · Origin chapter · giant-impact engine
   Smoothed-particle hydrodynamics (SPH) with self-gravity, run entirely on the GPU (WebGL2).
   - Tillotson equation of state: olivine mantle (Marinova et al. 2011 parameters) and iron core (Benz et al. 1987),
     as tabulated in Reinhardt & Stadel 2017, MNRAS 467, 4252.
   - Cubic-spline kernel, adaptive smoothing length, Monaghan artificial viscosity with the Balsara switch.
   - Exact N^2 softened gravity (no tree approximation).
   - Kick-drift-kick leapfrog with a global Courant timestep reduced on the GPU (no CPU round trip per step).
   - Bodies built in hydrostatic equilibrium (layered profile) on equal-area shells, then relaxed before impact.
   - Post-impact analysis follows Canup & Asphaug 2001 / Canup 2004: planet / disk / escaping by orbit periapsis,
     moon mass from the Ida, Canup & Stewart 1997 scaling.
   Code units: length = Earth radius, mass = Earth mass, G = 1, time = 805.5 s. */
(function () {
  'use strict';
  const G_SI = 6.6743e-11, ME = 5.9722e24, RE = 6.371e6;
  const T0 = Math.sqrt(RE ** 3 / (G_SI * ME)), V0 = RE / T0, EU = V0 * V0, RHOU = ME / RE ** 3, PU = RHOU * EU;
  const LEM = 3.5e34 / (ME * RE * RE / T0), ML = 0.0123, AR = 2.9;
  // Tillotson [rho0, A, B, E0, Eiv, Ecv, a, b, alpha, beta] in SI; c_v in J/kg/K (display only)
  const MAT_SI = [[3500, 131e9, 49e9, 550e6, 4.5e6, 15e6, 0.5, 1.4, 5, 5], [7860, 128e9, 105e9, 9.5e6, 1.42e6, 8.45e6, 0.5, 1.5, 5, 5]];
  const CV = [1000, 449], UINIT = [0.1e6 / EU, 0.05e6 / EU];
  const MAT = MAT_SI.map(m => [m[0] / RHOU, m[1] / PU, m[2] / PU, m[3] / EU, m[4] / EU, m[5] / EU, m[6], m[7], m[8], m[9]]);

  function tillP(M, rho, u) {
    const e = rho / M[0], mu = e - 1;
    const Pc = (M[6] + M[7] / (u / (M[3] * e * e) + 1)) * rho * u + M[1] * mu + M[2] * mu * mu;
    if (e >= 1 || u <= M[4]) return Pc;
    const z = 1 / e - 1;
    const Pe = M[6] * rho * u + (M[7] * rho * u / (u / (M[3] * e * e) + 1) + M[1] * mu * Math.exp(-M[9] * z)) * Math.exp(-M[8] * z * z);
    if (u >= M[5]) return Pe;
    return ((u - M[4]) * Pe + (M[5] - u) * Pc) / (M[5] - M[4]);
  }
  function rhoOf(M, p, u) {
    let lo = M[0] * 0.6, hi = M[0] * 8;
    for (let i = 0; i < 48; i++) { const mid = 0.5 * (lo + hi); if (tillP(M, mid, u) < p) lo = mid; else hi = mid; }
    return 0.5 * (lo + hi);
  }
  // Hydrostatic two-layer planet: iron core (fraction fc of mass) under an olivine mantle, cold (u = UINIT).
  function integrate(Mtot, fc, Pc) {
    const dr = 0.0008, r = [0], m = [0], rho = [], mat = [];
    let R = 1e-6, Mc = 0, p = Pc;
    while (p > 0 && R < 3) {
      const k = Mc < fc * Mtot ? 1 : 0, d = rhoOf(MAT[k], p, UINIT[k]);
      Mc += 4 * Math.PI * R * R * d * dr; p -= Mc * d / (R * R) * dr; R += dr;
      r.push(R); m.push(Mc); rho.push(d); mat.push(k);
    }
    rho.push(rho[rho.length - 1]); mat.push(mat[mat.length - 1]);
    return { r, m, rho, mat, M: Mc, R };
  }
  function hydrostatic(Mtot, fc) {
    let lo = 1e-3, hi = 2;
    for (let i = 0; i < 44; i++) { const mid = Math.sqrt(lo * hi); if (integrate(Mtot, fc, mid).M < Mtot) lo = mid; else hi = mid; }
    return integrate(Mtot, fc, Math.sqrt(lo * hi));
  }
  // Equal-mass particles on spherical shells (stretched equal-area idea of Kegerreis et al. 2019, simplified).
  function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
  function buildBody(prof, n, mp, rand) {
    const { r, m, rho, mat } = prof, K = r.length;
    const Mtot = m[K - 1];
    const at = (arr, mm) => { let lo = 0, hi = K - 1; while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (m[mid] < mm) lo = mid; else hi = mid; } const f = (mm - m[lo]) / Math.max(m[hi] - m[lo], 1e-30); return arr[lo] + f * (arr[hi] - arr[lo]); };
    let iCore = 0; while (iCore < K - 1 && mat[iCore] === 1) iCore++;
    const Mcore = m[iCore];
    const layers = [[0, Mcore, 1], [Mcore, Mtot, 0]].filter(l => l[1] - l[0] > 1e-12);
    const out = { x: new Float32Array(n * 3), rho: new Float32Array(n), mat: new Uint8Array(n) };
    let idx = 0, nAssigned = 0;
    const nTot = n;
    layers.forEach(([m0, m1, kmat], li) => {
      const nL = li === layers.length - 1 ? nTot - nAssigned : Math.round((m1 - m0) / Mtot * nTot);
      nAssigned += nL;
      // s(m) = integral of dr / spacing in mass coordinate
      const S = 200, sArr = [0], mArr = [m0];
      for (let i = 1; i <= S; i++) {
        const ma = m0 + (m1 - m0) * (i - 0.5) / S, mb = m0 + (m1 - m0) * i / S;
        const rr = at(r, ma), dd = at(rho, ma), drdm = 1 / (4 * Math.PI * rr * rr * dd);
        sArr.push(sArr[i - 1] + (m1 - m0) / S * drdm / Math.cbrt(mp / dd)); mArr.push(mb);
      }
      const nSh = Math.max(1, Math.round(sArr[S]));
      let prevCount = 0;
      for (let k = 0; k < nSh; k++) {
        const sa = sArr[S] * k / nSh, sb = sArr[S] * (k + 1) / nSh;
        const mOf = s => { let j = 0; while (j < S && sArr[j + 1] < s) j++; const f = (s - sArr[j]) / Math.max(sArr[j + 1] - sArr[j], 1e-30); return mArr[j] + f * (mArr[j + 1] - mArr[j]); };
        const ma = mOf(sa), mb = k === nSh - 1 ? m1 : mOf(sb);
        const cum = k === nSh - 1 ? nL : Math.round((mb - m0) / (m1 - m0) * nL);
        const c = cum - prevCount; prevCount = cum;
        if (c <= 0) continue;
        const mm = 0.5 * (ma + mb), rr = mm <= 0 ? 0 : at(r, mm), dd = at(rho, Math.max(mm, 1e-12));
        // random rotation
        const q = [rand() * 2 - 1, rand() * 2 - 1, rand() * 2 - 1, rand() * 2 - 1], ql = Math.hypot(...q);
        const [a, b, cc, d] = q.map(v => v / ql);
        const R = [1 - 2 * (cc * cc + d * d), 2 * (b * cc - a * d), 2 * (b * d + a * cc), 2 * (b * cc + a * d), 1 - 2 * (b * b + d * d), 2 * (cc * d - a * b), 2 * (b * d - a * cc), 2 * (cc * d + a * b), 1 - 2 * (b * b + cc * cc)];
        for (let j = 0; j < c; j++) {
          let px = 0, py = 0, pz = 0;
          if (!(c === 1 && k === 0)) {
            const zz = 1 - 2 * (j + 0.5) / c, rad = Math.sqrt(Math.max(0, 1 - zz * zz)), ph = j * 2.399963229728653;
            const ux = rad * Math.cos(ph), uy = rad * Math.sin(ph);
            const rad2 = rr;
            px = rad2 * (R[0] * ux + R[1] * uy + R[2] * zz); py = rad2 * (R[3] * ux + R[4] * uy + R[5] * zz); pz = rad2 * (R[6] * ux + R[7] * uy + R[8] * zz);
          }
          out.x[idx * 3] = px; out.x[idx * 3 + 1] = py; out.x[idx * 3 + 2] = pz; out.rho[idx] = dd; out.mat[idx] = kmat; idx++;
        }
      }
    });
    return out;
  }
  // Two-body approach: start from contact (relative speed v, angle th from the line of centres) and integrate backwards.
  function approach(Mt, Mi, Rt, Ri, vRel, thDeg, dFac) {
    const mu = Mt + Mi, dc = Rt + Ri, vesc = Math.sqrt(2 * mu / dc), v = vRel * vesc, th = thDeg * Math.PI / 180;
    let s = [dc, 0, 0, -v * Math.cos(th), v * Math.sin(th), 0], t = 0;
    const f = y => { const r = Math.hypot(y[0], y[1], y[2]), k = -mu / (r * r * r); return [y[3], y[4], y[5], k * y[0], k * y[1], k * y[2]]; };
    const h = -0.002;
    while (Math.hypot(s[0], s[1], s[2]) < dFac * dc && t > -30) {
      const k1 = f(s), k2 = f(s.map((v, i) => v + 0.5 * h * k1[i])), k3 = f(s.map((v, i) => v + 0.5 * h * k2[i])), k4 = f(s.map((v, i) => v + h * k3[i]));
      s = s.map((v, i) => v + h / 6 * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i])); t += h;
    }
    return { s, tBack: -t, vesc, vimp: v };
  }

  // ---------------------------------------------------------------- GPU
  const VS = `#version 300 es
in vec2 p; void main(){ gl_Position = vec4(p, 0., 1.); }`;
  const HDR = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
uniform ivec2 uSize; uniform float uMass;
float Wk(float r, float h){ float q=r/h, s=1./(3.14159265*h*h*h); if(q<1.) return s*(1.-1.5*q*q+.75*q*q*q); if(q<2.){ float t=2.-q; return s*.25*t*t*t; } return 0.; }
float dWk(float r, float h){ float q=r/h, s=1./(3.14159265*h*h*h*h); if(q<1.) return s*(-3.*q+2.25*q*q); if(q<2.){ float t=2.-q; return -s*.75*t*t; } return 0.; }
`;
  const DRIFT = HDR + `
uniform sampler2D uPos, uVel, uAcc, uDen, uTime; uniform float uEta, uHmin, uHmax, uUmin, uRelax;
layout(location=0) out vec4 oPos; layout(location=1) out vec4 oVel; layout(location=2) out vec4 oPred;
void main(){ ivec2 ij = ivec2(gl_FragCoord.xy);
  vec4 x = texelFetch(uPos, ij, 0), v = texelFetch(uVel, ij, 0), a = texelFetch(uAcc, ij, 0), d = texelFetch(uDen, ij, 0);
  float dt = texelFetch(uTime, ivec2(0), 0).x, ku = 1. - uRelax;
  vec3 vh = v.xyz + a.xyz * .5 * dt;
  float h = clamp(uEta * pow(uMass / max(d.x, 1e-9), 1./3.), uHmin, uHmax);
  oPos = vec4(x.xyz + vh * dt, h);
  oVel = vec4(vh, max(v.w + ku * a.w * .5 * dt, uUmin));
  oPred = vec4(v.xyz + a.xyz * dt, max(v.w + ku * a.w * dt, uUmin));
}`;
  const EOS = `
uniform vec4 uMat[6];
float tillP(int k, float rho, float u){
  vec4 A = uMat[k*3], B = uMat[k*3+1], C = uMat[k*3+2];
  float e = rho / A.x, mu = e - 1.;
  float Pc = (B.z + B.w / (u / (A.w * e * e) + 1.)) * rho * u + A.y * mu + A.z * mu * mu;
  if (e >= 1. || u <= B.x) return Pc;
  float z = 1. / e - 1.;
  float Pe = B.z * rho * u + (B.w * rho * u / (u / (A.w * e * e) + 1.) + A.y * mu * exp(-C.y * z)) * exp(-C.x * z * z);
  if (u >= B.y) return Pe;
  return ((u - B.x) * Pe + (B.y - u) * Pc) / (B.y - B.x);
}`;
  const DENS = HDR + EOS + `
uniform sampler2D uPos, uPred, uAttr;
out vec4 oDen;
void main(){ ivec2 ij = ivec2(gl_FragCoord.xy);
  vec4 xi = texelFetch(uPos, ij, 0), vi = texelFetch(uPred, ij, 0);
  float hi = xi.w, r2max = 4. * hi * hi, rho = 0., dv = 0.; vec3 cu = vec3(0.);
  for (int y = 0; y < uSize.y; y++) for (int x = 0; x < uSize.x; x++) {
    ivec2 jj = ivec2(x, y); vec3 dx = xi.xyz - texelFetch(uPos, jj, 0).xyz; float r2 = dot(dx, dx);
    if (r2 < r2max) { float r = sqrt(r2); rho += Wk(r, hi);
      if (r > 1e-7) { vec3 g = dWk(r, hi) * dx / r, w = vi.xyz - texelFetch(uPred, jj, 0).xyz; dv += dot(w, g); cu += cross(w, g); } }
  }
  rho *= uMass;
  float div = -uMass * dv / rho, curl = uMass * length(cu) / rho;
  int k = int(texelFetch(uAttr, ij, 0).x + .5);
  float u = vi.w, P = max(tillP(k, rho, u), 0.);
  float dPr = (max(tillP(k, rho * 1.001, u), 0.) - P) / (rho * .001);
  float du = max(u * .001, 1e-7), dPu = (max(tillP(k, rho, u + du), 0.) - P) / du;
  vec4 A = uMat[k*3];
  float c = sqrt(max(dPr + P / (rho * rho) * dPu, .1 * A.y / A.x));
  float bal = abs(div) / (abs(div) + curl + 1e-4 * c / hi);
  oDen = vec4(rho, P, c, bal);
}`;
  const FORCE = HDR + `
uniform sampler2D uPos, uPred, uDen; uniform float uAlpha, uBeta, uCour, uSoft;
layout(location=0) out vec4 oAcc; layout(location=1) out vec4 oDt;
void main(){ ivec2 ij = ivec2(gl_FragCoord.xy);
  vec4 xi = texelFetch(uPos, ij, 0), vi = texelFetch(uPred, ij, 0), di = texelFetch(uDen, ij, 0);
  float hi = xi.w, pi = di.y / (di.x * di.x), du = 0., vsig = 2. * di.z; vec3 acc = vec3(0.);
  for (int y = 0; y < uSize.y; y++) for (int x = 0; x < uSize.x; x++) {
    ivec2 jj = ivec2(x, y); vec4 xj = texelFetch(uPos, jj, 0);
    vec3 dx = xi.xyz - xj.xyz; float r2 = dot(dx, dx), hij = .5 * (hi + xj.w), e = uSoft * hij;
    float q = inversesqrt(r2 + e * e); acc -= uMass * dx * q * q * q;
    float hm = max(hi, xj.w);
    if (r2 < 4. * hm * hm && r2 > 1e-14) {
      float r = sqrt(r2); vec4 vj = texelFetch(uPred, jj, 0), dj = texelFetch(uDen, jj, 0);
      vec3 g = .5 * (dWk(r, hi) + dWk(r, xj.w)) * dx / r, w = vi.xyz - vj.xyz;
      float vr = dot(w, dx), Pij = 0.;
      vsig = max(vsig, di.z + dj.z - 3. * min(vr / r, 0.));
      if (vr < 0.) { float mu = hij * vr / (r2 + .01 * hij * hij);
        Pij = .5 * (di.w + dj.w) * (-uAlpha * .5 * (di.z + dj.z) * mu + uBeta * mu * mu) / (.5 * (di.x + dj.x)); }
      float pj = dj.y / (dj.x * dj.x);
      acc -= uMass * (pi + pj + Pij) * g;
      du += uMass * (pi + .5 * Pij) * dot(w, g);
    }
  }
  oAcc = vec4(acc, du);
  oDt = vec4(min(uCour * 2. * hi / vsig, .25 * sqrt(hi / max(length(acc), 1e-9))), 0., 0., 1.);
}`;
  const KICK = HDR + `
uniform sampler2D uVel, uAcc, uTime, uPos, uAttr, uInit; uniform float uUmin, uRelax, uDamp; uniform vec3 uOmega;
out vec4 oVel;
void main(){ ivec2 ij = ivec2(gl_FragCoord.xy);
  vec4 v = texelFetch(uVel, ij, 0), a = texelFetch(uAcc, ij, 0);
  float dt = texelFetch(uTime, ivec2(0), 0).x;
  vec3 nv = v.xyz + a.xyz * .5 * dt; float u = max(v.w + (1. - uRelax) * a.w * .5 * dt, uUmin);
  if (uRelax > .5) {
    vec4 at = texelFetch(uAttr, ij, 0); vec3 x = texelFetch(uPos, ij, 0).xyz;
    vec3 c = at.y > .5 ? vec3(100., 0., 0.) : vec3(0.);
    vec3 vr = at.y > .5 ? vec3(0.) : cross(uOmega, x - c);
    nv = vr + (nv - vr) * exp(-dt / uDamp);
    u = texelFetch(uInit, ij, 0).x;
  }
  oVel = vec4(nv, u);
}`;
  const RED1 = HDR + `
uniform sampler2D uSrc; uniform int uBlock; out vec4 o;
void main(){ ivec2 b = ivec2(gl_FragCoord.xy) * uBlock; float m = 1e9;
  for (int y = 0; y < uBlock; y++) for (int x = 0; x < uBlock; x++) m = min(m, texelFetch(uSrc, b + ivec2(x, y), 0).x);
  o = vec4(m, 0., 0., 1.); }`;
  const RED2 = HDR + `
uniform sampler2D uSrc, uTime; uniform ivec2 uSrcSize; uniform float uDtMax; out vec4 o;
void main(){ float m = 1e9;
  for (int y = 0; y < uSrcSize.y; y++) for (int x = 0; x < uSrcSize.x; x++) m = min(m, texelFetch(uSrc, ivec2(x, y), 0).x);
  vec4 t = texelFetch(uTime, ivec2(0), 0);
  o = vec4(min(min(m, 1.25 * t.x), uDtMax), t.y + t.x, t.z + 1., 1.); }`;

  function compile(gl, fs) {
    const mk = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) + '\n' + src.split('\n').map((l, i) => (i + 1) + ': ' + l).join('\n')); return s; };
    const p = gl.createProgram(); gl.attachShader(p, mk(gl.VERTEX_SHADER, VS)); gl.attachShader(p, mk(gl.FRAGMENT_SHADER, fs));
    gl.bindAttribLocation(p, 0, 'p'); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const u = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) { const inf = gl.getActiveUniform(p, i), nm = inf.name.replace(/\[0\]$/, ''); u[nm] = gl.getUniformLocation(p, inf.name); }
    return { p, u };
  }

  class ImpactSim {
    constructor(gl) {
      this.gl = gl;
      if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('This device cannot render to float textures (EXT_color_buffer_float), which the simulation needs.');
      this.prog = { drift: compile(gl, DRIFT), dens: compile(gl, DENS), force: compile(gl, FORCE), kick: compile(gl, KICK), red1: compile(gl, RED1), red2: compile(gl, RED2) };
      this.quad = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.quad); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      this.vao = gl.createVertexArray(); gl.bindVertexArray(this.vao); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0); gl.bindVertexArray(null);
      this.fbo = gl.createFramebuffer();
      this.matU = new Float32Array(24);
      MAT.forEach((M, k) => { this.matU.set([M[0], M[1], M[2], M[3], M[4], M[5], M[6], M[7], M[8], M[9], 0, 0], k * 12); });
      this.ready = false;
    }
    tex(w, h, data) {
      const gl = this.gl, t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, w, h, 0, gl.RGBA, gl.FLOAT, data || null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return t;
    }
    disposeTex() { const gl = this.gl; (this.allTex || []).forEach(t => gl.deleteTexture(t)); this.allTex = []; }
    // ---- build a scenario: bodies, relaxation set-up, impact geometry
    build(opt) {
      const gl = this.gl;
      this.opt = opt = Object.assign({ Mt: 0.9, Mi: 0.11, v: 1.0, angle: 45, spinH: 0, N: 8192, fc: 0.3, seed: 7 }, opt);
      const W = opt.N >= 16384 ? 128 : opt.N >= 8192 ? 128 : 64, H = opt.N / W;
      this.W = W; this.H = H; this.N = W * H;
      const Mtot = opt.Mt + opt.Mi, mp = Mtot / this.N;
      const ni = Math.max(32, Math.round(this.N * opt.Mi / Mtot)), nt = this.N - ni;
      const Mt = nt * mp, Mi = ni * mp;
      this.mp = mp; this.nt = nt; this.ni = ni; this.Mt = Mt; this.Mi = Mi;
      const pt = hydrostatic(Mt, opt.fc), pi = hydrostatic(Mi, opt.fc);
      this.Rt = pt.R; this.Ri = pi.R;
      const rand = rng(opt.seed);
      const bt = buildBody(pt, nt, mp, rand), bi = buildBody(pi, ni, mp, rand);
      const N = this.N, pos = new Float32Array(N * 4), vel = new Float32Array(N * 4), attr = new Float32Array(N * 4), init = new Float32Array(N * 4), den = new Float32Array(N * 4);
      this.mat = new Uint8Array(N); this.org = new Uint8Array(N);
      this.omega = [0, 0, opt.spinH ? Math.sign(opt.spinH) * 2 * Math.PI / (Math.abs(opt.spinH) * 3600 / T0) : 0];
      const put = (b, n0, n, off, o) => {
        for (let i = 0; i < n; i++) {
          const k = n0 + i, m = b.mat[i];
          pos[k * 4] = b.x[i * 3] + off; pos[k * 4 + 1] = b.x[i * 3 + 1]; pos[k * 4 + 2] = b.x[i * 3 + 2];
          pos[k * 4 + 3] = 1.2 * Math.cbrt(mp / b.rho[i]);
          vel[k * 4 + 3] = UINIT[m]; init[k * 4] = UINIT[m];
          if (o === 0) { vel[k * 4] = -this.omega[2] * b.x[i * 3 + 1]; vel[k * 4 + 1] = this.omega[2] * b.x[i * 3]; }
          attr[k * 4] = m; attr[k * 4 + 1] = o; attr[k * 4 + 2] = i; attr[k * 4 + 3] = 1;
          den[k * 4] = b.rho[i];
          this.mat[k] = m; this.org[k] = o;
        }
      };
      put(bt, 0, nt, 0, 0); put(bi, nt, ni, 100, 1);
      this.disposeTex();
      const T = (d) => { const t = this.tex(W, H, d); this.allTex.push(t); return t; };
      this.tPos = [T(pos), T(null)]; this.tVel = [T(vel), T(null)]; this.tPred = T(vel); this.tAcc = T(null); this.tDen = T(den);
      this.tAttr = T(attr); this.tInit = T(init); this.tDt = T(null);
      this.rw = W / 8; this.rh = H / 8; this.tRed = this.tex(this.rw, this.rh, null); this.allTex.push(this.tRed);
      this.tTime = [this.tex(1, 1, new Float32Array([0.002, 0, 0, 1])), this.tex(1, 1, null)]; this.allTex.push(...this.tTime);
      this.cur = 0; this.tc = 0;
      const s0 = Math.cbrt(mp / MAT[0][0]);
      this.s0 = s0; this.hmin = 0.12 * s0; this.hmax = Math.min(0.25, 6 * s0);
      this.relax = true; this.relaxT = 0; this.relaxEnd = 4.0;
      this.geom = approach(Mt, Mi, this.Rt, this.Ri, opt.v, opt.angle, 3.0);
      this.steps = 0; this.simT = 0; this.dt = 0.002;
      this.forces(true);
      this.ready = true;
    }
    bindTex(prog, list) {
      const gl = this.gl; let unit = 0;
      for (const [name, t] of list) { if (prog.u[name] == null) continue; gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(prog.u[name], unit); unit++; }
    }
    pass(prog, targets, w, h, texs, setU) {
      const gl = this.gl;
      gl.useProgram(prog.p);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
      for (let i = 0; i < 3; i++) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, targets[i] || null, 0);
      gl.drawBuffers(targets.map((_, i) => gl.COLOR_ATTACHMENT0 + i));
      gl.viewport(0, 0, w, h);
      if (prog.u.uSize) gl.uniform2i(prog.u.uSize, this.W, this.H);
      if (prog.u.uMass) gl.uniform1f(prog.u.uMass, this.mp);
      if (prog.u.uMat) gl.uniform4fv(prog.u.uMat, this.matU);
      this.bindTex(prog, texs);
      if (setU) setU(gl, prog.u);
      gl.bindVertexArray(this.vao); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.bindVertexArray(null);
      for (let i = 0; i < 3; i++) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, null, 0);
      // texture units are left bound to the previous pass's inputs, so clear them before the next pass writes to one
      for (let i = 0; i < 8; i++) { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, null); }
    }
    forces(first) {
      const pos = this.tPos[this.cur], pred = first ? this.tVel[0] : this.tPred;
      this.pass(this.prog.dens, [this.tDen], this.W, this.H, [['uPos', pos], ['uPred', pred], ['uAttr', this.tAttr]]);
      this.pass(this.prog.force, [this.tAcc, this.tDt], this.W, this.H, [['uPos', pos], ['uPred', pred], ['uDen', this.tDen]], (gl, u) => {
        gl.uniform1f(u.uAlpha, 1.5); gl.uniform1f(u.uBeta, 3.0); gl.uniform1f(u.uCour, 0.25); gl.uniform1f(u.uSoft, 0.5);
      });
      this.reduce();
    }
    reduce() {
      this.pass(this.prog.red1, [this.tRed], this.rw, this.rh, [['uSrc', this.tDt]], (gl, u) => gl.uniform1i(u.uBlock, 8));
      const nt = 1 - this.tc;
      this.pass(this.prog.red2, [this.tTime[nt]], 1, 1, [['uSrc', this.tRed], ['uTime', this.tTime[this.tc]]], (gl, u) => {
        gl.uniform2i(u.uSrcSize, this.rw, this.rh); gl.uniform1f(u.uDtMax, this.relax ? 0.03 : 0.05);
      });
      this.tc = nt;
    }
    step() {
      const a = this.cur, b = 1 - a, relax = this.relax ? 1 : 0;
      this.pass(this.prog.drift, [this.tPos[b], this.tVel[1], this.tPred], this.W, this.H,
        [['uPos', this.tPos[a]], ['uVel', this.tVel[0]], ['uAcc', this.tAcc], ['uDen', this.tDen], ['uTime', this.tTime[this.tc]]], (gl, u) => {
          gl.uniform1f(u.uEta, 1.2); gl.uniform1f(u.uHmin, this.hmin); gl.uniform1f(u.uHmax, this.hmax); gl.uniform1f(u.uUmin, 1e-7); gl.uniform1f(u.uRelax, relax);
        });
      this.cur = b;
      const pos = this.tPos[b];
      this.pass(this.prog.dens, [this.tDen], this.W, this.H, [['uPos', pos], ['uPred', this.tPred], ['uAttr', this.tAttr]]);
      this.pass(this.prog.force, [this.tAcc, this.tDt], this.W, this.H, [['uPos', pos], ['uPred', this.tPred], ['uDen', this.tDen]], (gl, u) => {
        gl.uniform1f(u.uAlpha, 1.5); gl.uniform1f(u.uBeta, 3.0); gl.uniform1f(u.uCour, 0.25); gl.uniform1f(u.uSoft, 0.5);
      });
      this.pass(this.prog.kick, [this.tVel[0]], this.W, this.H,
        [['uVel', this.tVel[1]], ['uAcc', this.tAcc], ['uTime', this.tTime[this.tc]], ['uPos', pos], ['uAttr', this.tAttr], ['uInit', this.tInit]], (gl, u) => {
          gl.uniform1f(u.uUmin, 1e-7); gl.uniform1f(u.uRelax, relax); gl.uniform1f(u.uDamp, 0.35); gl.uniform3fv(u.uOmega, this.omega);
        });
      this.reduce();
      this.steps++;
    }
    read(t, w, h) {
      const gl = this.gl, out = new Float32Array(w * h * 4);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
      gl.readBuffer(gl.COLOR_ATTACHMENT0);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.FLOAT, out);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, null, 0);
      return out;
    }
    clock() { const t = this.read(this.tTime[this.tc], 1, 1); this.dt = t[0]; this.simT = t[1]; return t; }
    snapshot() { return { pos: this.read(this.tPos[this.cur], this.W, this.H), vel: this.read(this.tVel[0], this.W, this.H) }; }
    upload(t, data) { const gl = this.gl; gl.bindTexture(gl.TEXTURE_2D, t); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, this.W, this.H, gl.RGBA, gl.FLOAT, data); gl.bindTexture(gl.TEXTURE_2D, null); }
    // after relaxation: place the bodies on their approach orbit (centre-of-mass frame)
    launch() {
      const { pos, vel } = this.snapshot(), N = this.N, nt = this.nt;
      const com = (a, b) => { const c = [0, 0, 0, 0, 0, 0]; for (let k = a; k < b; k++) for (let j = 0; j < 3; j++) { c[j] += pos[k * 4 + j]; c[3 + j] += vel[k * 4 + j]; } return c.map(v => v / (b - a)); };
      const ct = com(0, nt), ci = com(nt, N);
      const { s, tBack } = this.geom, mu = this.Mt + this.Mi, ft = -this.Mi / mu, fi = this.Mt / mu;
      for (let k = 0; k < N; k++) {
        const imp = k >= nt, c = imp ? ci : ct, f = imp ? fi : ft;
        for (let j = 0; j < 3; j++) {
          pos[k * 4 + j] = pos[k * 4 + j] - c[j] + f * s[j];
          vel[k * 4 + j] = vel[k * 4 + j] - c[3 + j] + f * s[3 + j];
        }
      }
      this.upload(this.tPos[this.cur], pos); this.upload(this.tVel[0], vel);
      const gl = this.gl;
      gl.bindTexture(gl.TEXTURE_2D, this.tTime[this.tc]); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 1, 1, gl.RGBA, gl.FLOAT, new Float32Array([0.002, -tBack, 0, 1])); gl.bindTexture(gl.TEXTURE_2D, null);
      this.relax = false; this.tContact = 0;
      this.forces(true);
    }
    // ---- post-impact bookkeeping (Canup & Asphaug 2001; Canup 2004)
    analyse(snap) {
      const { pos, vel } = snap, N = this.N, mp = this.mp, mat = this.mat, org = this.org;
      const cls = new Uint8Array(N);
      // centre guess: mean of the target's iron
      let c = [0, 0, 0], n = 0;
      for (let k = 0; k < this.nt; k++) if (mat[k] === 1) { c[0] += pos[k * 4]; c[1] += pos[k * 4 + 1]; c[2] += pos[k * 4 + 2]; n++; }
      c = c.map(v => v / Math.max(n, 1));
      let Rp = 1.0, Mp = 0, cp = c, vp = [0, 0, 0];
      for (let k = 0; k < N; k++) { const dx = pos[k * 4] - c[0], dy = pos[k * 4 + 1] - c[1], dz = pos[k * 4 + 2] - c[2]; cls[k] = dx * dx + dy * dy + dz * dz < 1 ? 0 : 1; }
      const rhoBar = 5500 / RHOU;
      for (let it = 0; it < 8; it++) {
        let m = 0; const s = [0, 0, 0, 0, 0, 0];
        for (let k = 0; k < N; k++) if (cls[k] === 0) { m++; for (let j = 0; j < 3; j++) { s[j] += pos[k * 4 + j]; s[3 + j] += vel[k * 4 + j]; } }
        if (!m) break;
        Mp = m * mp; cp = s.slice(0, 3).map(v => v / m); vp = s.slice(3).map(v => v / m);
        Rp = Math.cbrt(3 * Mp / (4 * Math.PI * rhoBar));
        for (let k = 0; k < N; k++) {
          const rx = pos[k * 4] - cp[0], ry = pos[k * 4 + 1] - cp[1], rz = pos[k * 4 + 2] - cp[2];
          const ux = vel[k * 4] - vp[0], uy = vel[k * 4 + 1] - vp[1], uz = vel[k * 4 + 2] - vp[2];
          const r = Math.hypot(rx, ry, rz);
          if (r < Rp) { cls[k] = 0; continue; }
          const E = 0.5 * (ux * ux + uy * uy + uz * uz) - Mp / r;
          if (E >= 0) { cls[k] = 2; continue; }
          const hx = ry * uz - rz * uy, hy = rz * ux - rx * uz, hz = rx * uy - ry * ux, h2 = hx * hx + hy * hy + hz * hz;
          const a = -Mp / (2 * E), e = Math.sqrt(Math.max(0, 1 - h2 / (Mp * a)));
          cls[k] = a * (1 - e) > Rp ? 1 : 0;
        }
      }
      // totals
      let Ltot = [0, 0, 0];
      for (let k = 0; k < N; k++) {
        const x = pos[k * 4], y = pos[k * 4 + 1], z = pos[k * 4 + 2], u = vel[k * 4], v = vel[k * 4 + 1], w = vel[k * 4 + 2];
        Ltot[0] += mp * (y * w - z * v); Ltot[1] += mp * (z * u - x * w); Ltot[2] += mp * (x * v - y * u);
      }
      const Lmag = Math.hypot(...Ltot), nh = Ltot.map(v => v / (Lmag || 1));
      const S = { Md: 0, Ld: 0, Le: 0, ironD: 0, impD: 0, tarD: 0, impP: 0, tarP: 0, vapD: 0, Mesc: 0, Lp: [0, 0, 0], Ip: 0 };
      for (let k = 0; k < N; k++) {
        const rx = pos[k * 4] - cp[0], ry = pos[k * 4 + 1] - cp[1], rz = pos[k * 4 + 2] - cp[2];
        const ux = vel[k * 4] - vp[0], uy = vel[k * 4 + 1] - vp[1], uz = vel[k * 4 + 2] - vp[2];
        const lx = ry * uz - rz * uy, ly = rz * ux - rx * uz, lz = rx * uy - ry * ux;
        const silicate = mat[k] === 0;
        if (cls[k] === 1) {
          S.Md += mp; S.Ld += mp * (lx * nh[0] + ly * nh[1] + lz * nh[2]);
          if (!silicate) S.ironD += mp; else if (org[k]) S.impD += mp; else S.tarD += mp;
          if (vel[k * 4 + 3] > MAT[mat[k]][4]) S.vapD += mp;
        } else if (cls[k] === 0) {
          if (silicate) { if (org[k]) S.impP += mp; else S.tarP += mp; }
          // spin of the planet itself: skip debris still on plunging orbits, which would inflate the moment of inertia
          if (rx * rx + ry * ry + rz * rz < 1.5625 * Rp * Rp) { S.Lp[0] += mp * lx; S.Lp[1] += mp * ly; S.Lp[2] += mp * lz; }
        } else { S.Mesc += mp; S.Le += mp * (lx * nh[0] + ly * nh[1] + lz * nh[2]); }
      }
      const Lpm = Math.hypot(...S.Lp), np = S.Lp.map(v => v / (Lpm || 1));
      for (let k = 0; k < N; k++) if (cls[k] === 0) {
        const rx = pos[k * 4] - cp[0], ry = pos[k * 4 + 1] - cp[1], rz = pos[k * 4 + 2] - cp[2], r2 = rx * rx + ry * ry + rz * rz, d = rx * np[0] + ry * np[1] + rz * np[2];
        if (r2 < 1.5625 * Rp * Rp) S.Ip += mp * (r2 - d * d);
      }
      const omega = S.Ip > 0 ? Lpm / S.Ip : 0;
      // day once the planet settles: whatever spin is not in the disk or escaping, in a body with Earth's moment of inertia factor (0.33)
      const Lset = Lmag - S.Ld - S.Le, omegaSet = Lset > 0 ? Lset / (0.33 * Mp * Rp * Rp) : 0;
      const silD = S.impD + S.tarD, silP = S.impP + S.tarP;
      const FDt = silD > 0 ? S.tarD / silD : NaN, FPt = silP > 0 ? S.tarP / silP : NaN;
      let Mm = S.Md > 0 ? 1.9 * S.Ld / Math.sqrt(Mp * AR) - 1.1 * S.Md - 1.9 * 0.05 * S.Md : 0;
      Mm = Math.max(0, Math.min(Mm, S.Md));
      const clump = this.findClump(pos, vel, cls, cp, vp, Mp);
      return {
        cls, centre: cp, vcentre: vp, Rp, Mp, Md: S.Md / ML, Mmoon: Mm / ML, ironFrac: S.Md > 0 ? S.ironD / S.Md : 0,
        theiaDisk: silD > 0 ? S.impD / silD : NaN, theiaMantle: silP > 0 ? S.impP / silP : NaN,
        dfT: (FDt / FPt - 1) * 100, vapour: S.Md > 0 ? S.vapD / S.Md : 0, Mesc: S.Mesc / ML,
        dayH: omegaSet > 0 ? 2 * Math.PI / omegaSet * T0 / 3600 : Infinity, dayNowH: omega > 0 ? 2 * Math.PI / omega * T0 / 3600 : Infinity, L: Lmag / LEM, clump
      };
    }
    // friends-of-friends on orbiting particles; report the largest self-bound clump
    findClump(pos, vel, cls, cp, vp, Mp) {
      const N = this.N, mp = this.mp, link = 0.7 * this.s0, cell = link, idx = [];
      for (let k = 0; k < N; k++) if (cls[k] === 1) idx.push(k);
      if (idx.length < 8) return null;
      const key = (x, y, z) => ((Math.floor(x / cell) * 73856093) ^ (Math.floor(y / cell) * 19349663) ^ (Math.floor(z / cell) * 83492791)) >>> 0;
      const grid = new Map();
      idx.forEach(k => { const kk = key(pos[k * 4], pos[k * 4 + 1], pos[k * 4 + 2]); if (!grid.has(kk)) grid.set(kk, []); grid.get(kk).push(k); });
      const parent = new Map(idx.map(k => [k, k]));
      const find = k => { while (parent.get(k) !== k) { parent.set(k, parent.get(parent.get(k))); k = parent.get(k); } return k; };
      const l2 = link * link;
      idx.forEach(k => {
        const x = pos[k * 4], y = pos[k * 4 + 1], z = pos[k * 4 + 2];
        for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) {
          const lst = grid.get(key(x + a * cell, y + b * cell, z + c * cell)); if (!lst) continue;
          for (const j of lst) { if (j <= k) continue; const dx = pos[j * 4] - x, dy = pos[j * 4 + 1] - y, dz = pos[j * 4 + 2] - z; if (dx * dx + dy * dy + dz * dz < l2) { const ra = find(k), rb = find(j); if (ra !== rb) parent.set(ra, rb); } }
        }
      });
      const groups = new Map(); idx.forEach(k => { const r = find(k); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(k); });
      let best = null;
      for (const g of groups.values()) if (g.length >= 10 && (!best || g.length > best.length)) best = g;
      if (!best) return null;
      const n = best.length, c = [0, 0, 0, 0, 0, 0];
      best.forEach(k => { for (let j = 0; j < 3; j++) { c[j] += pos[k * 4 + j]; c[3 + j] += vel[k * 4 + j]; } });
      for (let j = 0; j < 6; j++) c[j] /= n;
      let KE = 0, PE = 0; const eps = 0.5 * this.s0;
      best.forEach(k => { const u = vel[k * 4] - c[3], v = vel[k * 4 + 1] - c[4], w = vel[k * 4 + 2] - c[5]; KE += 0.5 * mp * (u * u + v * v + w * w); });
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) { const a = best[i], b = best[j]; const dx = pos[a * 4] - pos[b * 4], dy = pos[a * 4 + 1] - pos[b * 4 + 1], dz = pos[a * 4 + 2] - pos[b * 4 + 2]; PE -= mp * mp / Math.sqrt(dx * dx + dy * dy + dz * dz + eps * eps); }
      const dist = Math.hypot(c[0] - cp[0], c[1] - cp[1], c[2] - cp[2]);
      return { n, mass: n * mp / ML, dist, bound: KE + PE < 0, members: best };
    }
  }
  // ---------------------------------------------------------------- stage 2: disk -> Moon
  /* N-body accretion of a circumplanetary debris disk (after Ida, Canup & Stewart 1997; Kokubo, Ida & Makino 2000).
     Planet = point mass at the origin. Bodies: mutual softened-free gravity, physical radii at 3.3 g/cm^3.
     Collisions outside the Roche limit merge; inside it they bounce inelastically (tides stop clumping).
     Bodies that hit the planet are absorbed; bodies on escape orbits beyond 60 Earth radii are removed. */
  class Accretion {
    // opt.fluid: material whose orbit would circularise inside the Roche limit starts in a fluid inner disk instead
    // (Salmon & Canup 2012); the moonlets then feel the disk's resonant torques and new moonlets spawn at the limit.
    constructor(src, Mp, Rp, opt = {}) {
      this.rho = 3300 / RHOU; this.Mp = Mp; this.Rp = Rp; this.aR = opt.aR || 2.9; this.eps = opt.eps ?? 0.1;
      this.disk = null; this.seed = 12345; this.fd = null;
      if (opt.fluid) {
        const Lv = [0, 0, 0]; for (const b of src) { Lv[0] += b.m * (b.y * b.vz - b.z * b.vy); Lv[1] += b.m * (b.z * b.vx - b.x * b.vz); Lv[2] += b.m * (b.x * b.vy - b.y * b.vx); }
        const ln = Math.hypot(...Lv) || 1, nz = Lv.map(v => v / ln), t = Math.abs(nz[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
        let e1 = [t[1] * nz[2] - t[2] * nz[1], t[2] * nz[0] - t[0] * nz[2], t[0] * nz[1] - t[1] * nz[0]]; const l1 = Math.hypot(...e1); e1 = e1.map(v => v / l1);
        this.basis = [e1, [nz[1] * e1[2] - nz[2] * e1[1], nz[2] * e1[0] - nz[0] * e1[2], nz[0] * e1[1] - nz[1] * e1[0]], nz];
        this.disk = new InnerDisk({ Mp, R: Rp, aR: this.aR, Tp: opt.Tp || 2000 });
        const keep = [];
        for (const b of src) { const h = Math.hypot(b.y * b.vz - b.z * b.vy, b.z * b.vx - b.x * b.vz, b.x * b.vy - b.y * b.vx); if (h * h / Mp < this.aR) this.disk.add(b.m, b.m * h, b.theia); else keep.push(b); }
        src = keep; this.disk0 = this.disk.M;
      }
      const n = src.length, cap = n + (opt.fluid ? 800 : 0); this.n = n; this.cap = cap;
      this.x = new Float64Array(cap); this.y = new Float64Array(cap); this.z = new Float64Array(cap);
      this.vx = new Float64Array(cap); this.vy = new Float64Array(cap); this.vz = new Float64Array(cap);
      this.m = new Float64Array(cap); this.r = new Float64Array(cap); this.ax = new Float64Array(cap); this.ay = new Float64Array(cap); this.az = new Float64Array(cap);
      this.id = new Int32Array(cap); this.org = new Float64Array(cap); this.fd = new Float64Array(cap); // Theia fraction; fraction that came through the inner disk
      src.forEach((b, i) => { this.x[i] = b.x; this.y[i] = b.y; this.z[i] = b.z; this.vx[i] = b.vx; this.vy[i] = b.vy; this.vz[i] = b.vz; this.m[i] = b.m; this.r[i] = this.rad(b.m); this.id[i] = i; this.org[i] = b.theia || 0; });
      this.t = 0; this.dt = opt.dt || 0.04; this.Mfell = 0; this.Mesc = 0; this.mergers = 0; this.k = 0;
      if (this.disk) this.diskStep(0);
      this.acc();
    }
    rnd() { this.seed = (this.seed * 1664525 + 1013904223) >>> 0; return this.seed / 4294967296; }
    // every 25 steps: the disk spreads, its resonances push exterior moonlets, and spread-out material becomes moonlets
    diskStep(D) {
      const d = this.disk, Mp = this.Mp;
      if (D > 0 && d.M > 0) {
        d.viscous(D);
        let dL = 0;
        for (let i = 0; i < this.n; i++) {
          const X = this.x[i], Y = this.y[i], Z = this.z[i], U = this.vx[i], V = this.vy[i], W = this.vz[i], R = Math.hypot(X, Y, Z), E = 0.5 * (U * U + V * V + W * W) - Mp / R;
          if (E >= 0) continue; const a = -Mp / (2 * E), T = d.torque(this.m[i], a); if (!(T > 0)) continue;
          const hx = Y * W - Z * V, hy = Z * U - X * W, hz = X * V - Y * U, hl = Math.hypot(hx, hy, hz); if (!(hl > 0)) continue;
          const px = (hy * Z - hz * Y) / (hl * R), py = (hz * X - hx * Z) / (hl * R), pz = (hx * Y - hy * X) / (hl * R), dv = T * D / (this.m[i] * R); // along the direction of motion
          this.vx[i] += dv * px; this.vy[i] += dv * py; this.vz[i] += dv * pz; dL += T * D;
        }
        d.L -= Math.min(dL, 0.5 * (d.L - d.jOf(d.R * 1.01) * d.M)); d.setEdge();
      }
      let f, k = 0;
      while ((f = d.spawn()) && k++ < 8 && this.n < this.cap) { // new moonlet on a circular orbit in the disk plane
        const ph = this.rnd() * 2 * Math.PI, c = Math.cos(ph), s = Math.sin(ph), [e1, e2] = this.basis, v = Math.sqrt(Mp / f.a), i = this.n++;
        this.x[i] = f.a * (c * e1[0] + s * e2[0]); this.y[i] = f.a * (c * e1[1] + s * e2[1]); this.z[i] = f.a * (c * e1[2] + s * e2[2]);
        this.vx[i] = v * (-s * e1[0] + c * e2[0]); this.vy[i] = v * (-s * e1[1] + c * e2[1]); this.vz[i] = v * (-s * e1[2] + c * e2[2]);
        this.m[i] = f.m; this.r[i] = this.rad(f.m); this.org[i] = f.th; this.fd[i] = 1; this.id[i] = -1;
      }
    }
    rad(m) { return Math.cbrt(3 * m / (4 * Math.PI * this.rho)); }
    acc() {
      const { n, x, y, z, m, ax, ay, az, Mp } = this;
      for (let i = 0; i < n; i++) { const r2 = x[i] * x[i] + y[i] * y[i] + z[i] * z[i], f = -Mp / (r2 * Math.sqrt(r2)); ax[i] = f * x[i]; ay[i] = f * y[i]; az[i] = f * z[i]; }
      for (let i = 0; i < n; i++) { const xi = x[i], yi = y[i], zi = z[i], mi = m[i]; let sx = 0, sy = 0, sz = 0;
        for (let j = i + 1; j < n; j++) { const dx = x[j] - xi, dy = y[j] - yi, dz = z[j] - zi, rr = dx * dx + dy * dy + dz * dz, s = this.r[i] + this.r[j];
          const d2 = rr > s * s ? rr : s * s, inv = 1 / (d2 * Math.sqrt(d2)); // gravity is capped at contact distance
          sx += m[j] * dx * inv; sy += m[j] * dy * inv; sz += m[j] * dz * inv; ax[j] -= mi * dx * inv; ay[j] -= mi * dy * inv; az[j] -= mi * dz * inv; }
        ax[i] += sx; ay[i] += sy; az[i] += sz; }
    }
    collide() {
      const { x, y, z, vx, vy, vz, m, r } = this; let n = this.n;
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
        const dx = x[j] - x[i], dy = y[j] - y[i], dz = z[j] - z[i], s = r[i] + r[j], rr = dx * dx + dy * dy + dz * dz;
        if (rr >= s * s) continue;
        const ux = vx[j] - vx[i], uy = vy[j] - vy[i], uz = vz[j] - vz[i], vn = ux * dx + uy * dy + uz * dz;
        if (vn >= 0) continue; // already separating
        const M = m[i] + m[j], cx = (m[i] * x[i] + m[j] * x[j]) / M, cy = (m[i] * y[i] + m[j] * y[j]) / M, cz = (m[i] * z[i] + m[j] * z[j]) / M;
        if (Math.hypot(cx, cy, cz) > this.aR) { // merge
          vx[i] = (m[i] * vx[i] + m[j] * vx[j]) / M; vy[i] = (m[i] * vy[i] + m[j] * vy[j]) / M; vz[i] = (m[i] * vz[i] + m[j] * vz[j]) / M;
          this.org[i] = (m[i] * this.org[i] + m[j] * this.org[j]) / M; this.fd[i] = (m[i] * this.fd[i] + m[j] * this.fd[j]) / M;
          x[i] = cx; y[i] = cy; z[i] = cz; m[i] = M; r[i] = this.rad(M); this.mergers++;
          this.remove(j); n--; j = i; // re-scan i against the rest
        } else { // inelastic bounce (normal restitution eps)
          const d = Math.sqrt(rr), nx = dx / d, ny = dy / d, nz = dz / d, vrel = vn / d, J = (1 + this.eps) * vrel / (1 / m[i] + 1 / m[j]);
          vx[i] += J / m[i] * nx; vy[i] += J / m[i] * ny; vz[i] += J / m[i] * nz; vx[j] -= J / m[j] * nx; vy[j] -= J / m[j] * ny; vz[j] -= J / m[j] * nz;
        }
      }
    }
    remove(j) {
      const k = this.n - 1;
      for (const a of [this.x, this.y, this.z, this.vx, this.vy, this.vz, this.m, this.r, this.ax, this.ay, this.az, this.org, this.fd]) a[j] = a[k];
      this.id[j] = this.id[k]; this.n--;
    }
    step(k = 1) {
      const dt = this.dt;
      for (let s = 0; s < k; s++) {
        const { x, y, z, vx, vy, vz, ax, ay, az } = this; let n = this.n;
        for (let i = 0; i < n; i++) { vx[i] += 0.5 * dt * ax[i]; vy[i] += 0.5 * dt * ay[i]; vz[i] += 0.5 * dt * az[i]; x[i] += dt * vx[i]; y[i] += dt * vy[i]; z[i] += dt * vz[i]; }
        this.collide();
        // planet impacts and escapes
        for (let i = 0; i < this.n; i++) { const R = Math.hypot(this.x[i], this.y[i], this.z[i]);
          if (this.disk && R < 2 * this.Rp) { // close to the planet a moonlet is torn apart and joins the inner disk (Salmon & Canup 2012)
            const X = this.x[i], Y = this.y[i], Z = this.z[i], U = this.vx[i], V = this.vy[i], W = this.vz[i];
            this.disk.add(this.m[i], this.m[i] * Math.hypot(Y * W - Z * V, Z * U - X * W, X * V - Y * U), this.org[i]); this.remove(i); i--; continue; }
          if (R < this.Rp + this.r[i] * 0.5) { this.Mfell += this.m[i]; this.remove(i); i--; continue; }
          if (R > 60) { const v2 = this.vx[i] ** 2 + this.vy[i] ** 2 + this.vz[i] ** 2; if (0.5 * v2 - this.Mp / R > 0) { this.Mesc += this.m[i]; this.remove(i); i--; } } }
        if (this.disk && ++this.k % 25 === 0) this.diskStep(25 * dt);
        this.acc();
        n = this.n;
        for (let i = 0; i < n; i++) { this.vx[i] += 0.5 * dt * this.ax[i]; this.vy[i] += 0.5 * dt * this.ay[i]; this.vz[i] += 0.5 * dt * this.az[i]; }
        this.t += dt;
      }
    }
    stats() {
      let big = -1, Min = 0, Mout = 0, tot = 0;
      for (let i = 0; i < this.n; i++) { tot += this.m[i]; if (big < 0 || this.m[i] > this.m[big]) big = i; const R = Math.hypot(this.x[i], this.y[i], this.z[i]); if (R < this.aR) Min += this.m[i]; else Mout += this.m[i]; }
      let a = NaN, e = NaN;
      if (big >= 0) { const X = this.x[big], Y = this.y[big], Z = this.z[big], U = this.vx[big], V = this.vy[big], W = this.vz[big], R = Math.hypot(X, Y, Z), E = 0.5 * (U * U + V * V + W * W) - this.Mp / R;
        a = -this.Mp / (2 * E); const hx = Y * W - Z * V, hy = Z * U - X * W, hz = X * V - Y * U; e = Math.sqrt(Math.max(0, 1 - (hx * hx + hy * hy + hz * hz) / (this.Mp * a))); }
      const d = this.disk;
      return { t: this.t, n: this.n, big, Mbig: big >= 0 ? this.m[big] : 0, a, e, Min: Min + (d ? d.M : 0), Mout, tot, Mfell: this.Mfell + (d ? d.toPlanet : 0), Mesc: this.Mesc, theia: big >= 0 ? this.org[big] : NaN,
        fd: big >= 0 ? this.fd[big] : 0, Md: d ? d.M : 0, rd: d ? d.rd : 0 };
    }
    // hand the system to the orbit-averaged model: each moonlet keeps its mass and spin (circularised orbit)
    toCentury(opt = {}) {
      const d = this.disk, bodies = [];
      for (let i = 0; i < this.n; i++) { const X = this.x[i], Y = this.y[i], Z = this.z[i], U = this.vx[i], V = this.vy[i], W = this.vz[i], R = Math.hypot(X, Y, Z), E = 0.5 * (U * U + V * V + W * W) - this.Mp / R;
        if (E >= 0) { this.Mesc += this.m[i]; continue; }
        const h = Math.hypot(Y * W - Z * V, Z * U - X * W, X * V - Y * U); bodies.push({ m: this.m[i], a: h * h / this.Mp, th: this.org[i], fd: this.fd[i] }); }
      const dc = Object.assign(Object.create(InnerDisk.prototype), d); dc.th0 = d.th;
      return new Century(dc, bodies, { t0: this.t, ...opt });
    }
  }
  /* ---------------- The first centuries: inner fluid disk plus moonlets ----------------
     After Salmon & Canup 2012 (ApJ 760:83). Inside the Roche limit, tides keep shearing clumps apart, so that material is
     treated as a fluid disk that spreads slowly because it can only radiate its heat away so fast. Outside the limit,
     moonlets grow. Equation numbers below refer to that paper's appendices. Units as above (G = 1). */
  const YR = 3.15576e7 / T0, DAY = 86400 / T0;
  const SB = 5.670374e-8 * T0 ** 3 / ME; // Stefan–Boltzmann constant in code units
  const CAP21 = Math.pow(2, 2 / 3);     // a moonlet's 2:1 resonance sits at the disk edge when a = 2^(2/3) r_d
  // Ratio of inner-edge to outer-edge speed for a uniform disk that spreads while keeping its mass and spin (eq. A5)
  function fx(x) { if (x < 1.0005) x = 1.0005; const x15 = Math.pow(x, 1.5), x25 = x15 * x; return (4 * x * (x25 - 1) - 5 * (x * x - 1) * x15) / (4 * (x25 - 1) - 5 * (x * x - 1)); }
  class InnerDisk {
    constructor(o) {
      this.Mp = o.Mp; this.R = o.R || 1; this.aR = o.aR || AR; this.F = SB * Math.pow(o.Tp || 2000, 4);
      this.M = 0; this.L = 0; this.th = 0; this.rd = this.R; this.toPlanet = 0; this.thPlanet = 0; this.spawned = 0;
    }
    // spin per unit mass of a uniform disk from R to rd (eq. A3), and its slope
    jOf(rd) { const R = this.R; if (rd <= R * 1.000001) return Math.sqrt(this.Mp * R); return 0.8 * Math.sqrt(this.Mp) * (Math.pow(rd, 2.5) - Math.pow(R, 2.5)) / (rd * rd - R * R); }
    djdr(rd) { const R = this.R; rd = Math.max(rd, R * 1.001); const N = Math.pow(rd, 2.5) - Math.pow(R, 2.5), D = rd * rd - R * R; return 0.8 * Math.sqrt(this.Mp) * (2.5 * Math.pow(rd, 1.5) * D - 2 * rd * N) / (D * D); }
    setEdge() {
      if (!(this.M > 1e-12)) { this.M = 0; this.L = 0; this.rd = this.R; return; }
      const j = this.L / this.M, jmin = this.jOf(this.R * 1.001);
      if (j <= jmin) { this.rd = this.R * 1.001; this.L = jmin * this.M; return; }
      let lo = this.R * 1.001, hi = 40; if (this.jOf(hi) < j) { this.rd = hi; return; }
      let r = Math.min(Math.max(this.rd, lo * 1.01), hi * 0.99);
      for (let k = 0; k < 30; k++) { const g = this.jOf(r) - j; if (Math.abs(g) < 1e-13 * j) break; if (g > 0) hi = r; else lo = r; const rn = r - g / this.djdr(r); r = rn > lo && rn < hi ? rn : 0.5 * (lo + hi); }
      this.rd = r;
    }
    sigma() { return this.M > 0 ? this.M / (Math.PI * (this.rd * this.rd - this.R * this.R)) : 0; }
    // viscosity: the smaller of the radiation-limited value (Thompson & Stevenson 1988) and the instability value (Ward & Cameron 1978)
    nu() { const s = this.sigma(); if (!(s > 0)) return 0; const W2 = this.Mp / this.rd ** 3, W = Math.sqrt(W2); return Math.min(this.F / (s * W2), Math.PI * Math.PI * s * s / (W2 * W)); }
    add(m, L, th) { if (!(m > 0)) return; this.th = (this.th * this.M + th * m) / (this.M + m); this.M += m; this.L += L; this.setEdge(); }
    // spreading pushes the inner edge into the planet: that mass is lost, and the rest moves outward to keep the spin (eqs A6–A8)
    viscous(dt) {
      if (!(this.M > 0)) return 0;
      const x = this.rd / this.R, f = fx(x), rv = this.nu() / (2 * this.R * (x - 1 > 1e-3 ? x - 1 : 1e-3) * (1 - f));
      const dM = Math.min(this.M * 0.5, 2 * Math.PI * this.R * Math.abs(f * rv) * this.sigma() * dt);
      this.M -= dM; this.L -= dM * Math.sqrt(this.Mp * this.R); this.toPlanet += dM; this.thPlanet += dM * this.th; this.setEdge();
      if (this.M < 1e-7 * ML) { this.toPlanet += this.M; this.thPlanet += this.M * this.th; this.M = 0; this.setEdge(); }
      return dM;
    }
    // resonant torque from the disk on an exterior moonlet, summed over the m:m-1 Lindblad resonances inside the disk (eqs C5–C7)
    torque(m, a) {
      if (!(this.M > 0) || a <= this.rd) return 0;
      const mu = m / this.Mp, q = Math.pow(Math.min(this.rd / a, 1 - Math.cbrt(mu / 3)), 1.5);
      if (q < 0.5) return 0;
      const ms = Math.min(300, Math.floor(1 / (1 - q) + 1e-9)); if (ms < 2) return 0;
      let C = 0; for (let k = 2; k <= ms; k++) C += 2.55 * k * k * (1 - 1 / k);
      return m * (Math.PI * Math.PI / 3) * mu * this.sigma() * a * C;
    }
    // material spread past the Roche limit is removed and becomes a moonlet (section 2.3); returns it, or null
    spawn() {
      if (!(this.M > 0) || this.rd <= this.aR * (1 + 1e-9)) return null;
      const s = this.sigma(), m = Math.min(this.M, Math.PI * s * (this.rd ** 2 - this.aR ** 2)), Lf = Math.min(this.L, 0.8 * Math.PI * s * Math.sqrt(this.Mp) * (this.rd ** 2.5 - this.aR ** 2.5));
      this.M -= m; this.L -= Lf; this.spawned += m; this.setEdge(); if (this.rd > this.aR) this.rd = this.aR;
      return { m, a: Math.max(this.aR * 1.0001, (Lf / m) ** 2 / this.Mp), th: this.th };
    }
    fragMass() { const s = this.sigma(); return 16 * Math.PI ** 4 * 0.09 * s ** 3 * this.rd ** 6 / (this.Mp * this.Mp); } // Goldreich & Ward 1973, ξ = 0.3
  }
  // Orbit-averaged evolution of the disk and the moonlets beyond the Roche limit over centuries.
  class Century {
    constructor(disk, bodies, opt = {}) {
      this.d = disk; this.Mp = disk.Mp; this.aR = disk.aR; this.rho = 3300 / RHOU;
      this.nid = 0; this.b = bodies.filter(o => o.m > 0).map(o => ({ m: o.m, a: o.a, th: o.th, fd: o.fd || 0, id: this.nid++ }));
      this.t = opt.t0 || 0; this.seed = (opt.seed || 1) >>> 0; this.K = 2 * Math.sqrt(3); this.kick = opt.kick || 2.5;
      this.ev = { merged: 0, scattered: 0, spawned: 0, absorbed: 0 }; this.hist = []; this.lastRec = -1;
      this.Md0 = disk.M; this.Mspawn = 0; this.res = { m: 0, L: 0, th: 0 }; this.mMin = (opt.mMin || 1e-4) * ML; this.absorb(); this.encounters(); this.record(true);
    }
    rnd() { this.seed = (this.seed * 1664525 + 1013904223) >>> 0; return this.seed / 4294967296; }
    rad(m) { return Math.cbrt(3 * m / (4 * Math.PI * this.rho)); }
    Lb(o) { return o.m * Math.sqrt(this.Mp * o.a); }
    setL(o, L) { o.a = (L / o.m) ** 2 / this.Mp; }
    mergeInto(p, q) { const m = p.m + q.m, L = this.Lb(p) + this.Lb(q); p.th = (p.th * p.m + q.th * q.m) / m; p.fd = (p.fd * p.m + q.fd * q.m) / m; p.m = m; this.setL(p, L); }
    // moonlets inside the Roche limit are torn apart by tides and rejoin the inner disk
    absorb() { for (let i = this.b.length - 1; i >= 0; i--) { const o = this.b[i]; if (o.a < this.aR) { this.d.add(o.m, this.Lb(o), o.th); this.b.splice(i, 1); this.ev.absorbed++; } } }
    // disk torques push exterior moonlets outward and the disk edge recoils inward. The torque stops once a moonlet's
    // 2:1 resonance has left the disk, so a strongly pushed moonlet is stopped exactly there.
    migrate(dt) {
      const d = this.d; if (!(d.M > 0)) return;
      const ord = this.b.slice().sort((p, q) => p.a - q.a);
      for (const o of ord) {
        const T = d.torque(o.m, o.a); if (!(T > 0)) continue;
        const L0 = this.Lb(o), slope = d.M * d.djdr(d.rd), aA = x => ((L0 + x) / o.m) ** 2 / this.Mp, rA = x => d.rd - x / slope;
        let dL = Math.min(T * dt, 0.5 * (d.L - d.jOf(d.R * 1.01) * d.M));
        if (!(dL > 0)) continue;
        if (aA(dL) > CAP21 * rA(dL)) { let lo = 0, hi = dL; for (let k = 0; k < 40; k++) { const mid = 0.5 * (lo + hi); if (aA(mid) > CAP21 * rA(mid)) hi = mid; else lo = mid; } dL = lo; }
        this.setL(o, L0 + dL); d.L -= dL; d.setEdge();
      }
    }
    // spread-out material collects at the Roche limit until it makes a fragment (Goldreich & Ward 1973 size, at least mMin)
    spawnStep() {
      let f, k = 0;
      while ((f = this.d.spawn()) && k++ < 8) { const r = this.res; r.th = (r.th * r.m + f.th * f.m) / (r.m + f.m); r.m += f.m; r.L += f.m * Math.sqrt(this.Mp * f.a); this.Mspawn += f.m; }
      const r = this.res, mf = Math.max(this.d.fragMass(), this.mMin);
      if (r.m >= mf || (!(this.d.M > 0) && r.m > 0)) { this.b.push({ m: r.m, a: Math.max(this.aR * 1.0001, (r.L / r.m) ** 2 / this.Mp), th: r.th, fd: 1, id: this.nid++ }); this.ev.spawned++; this.res = { m: 0, L: 0, th: 0 }; }
    }
    // neighbours closer than 2√3 mutual Hill radii can't stay apart (Gladman 1993): they either collide and merge,
    // with a chance of about √(R/R_Hill), or the smaller one is flung a few Hill radii away and the bigger one recoils.
    encounters() {
      for (let guard = 0; guard < 40; guard++) {
        this.b.sort((p, q) => p.a - q.a); let hit = false;
        for (let i = 0; i + 1 < this.b.length; i++) {
          const p = this.b[i], q = this.b[i + 1], RH = Math.cbrt((p.m + q.m) / (3 * this.Mp)) * 0.5 * (p.a + q.a);
          if (q.a - p.a > this.K * RH) continue;
          const pc = Math.min(1, Math.sqrt((this.rad(p.m) + this.rad(q.m)) / RH));
          if (this.rnd() < pc) { if (p.m >= q.m) { this.mergeInto(p, q); this.b.splice(i + 1, 1); } else { this.mergeInto(q, p); this.b.splice(i, 1); } this.ev.merged++; }
          else {
            const s = p.m < q.m ? p : q, g = s === p ? q : p, dir = s === p ? -1 : 1, Ls = this.Lb(s);
            s.a = Math.max(this.d.R * 1.01, s.a + dir * this.kick * RH); const dLs = this.Lb(s) - Ls; this.setL(g, this.Lb(g) - dLs); this.ev.scattered++;
          }
          hit = true; break;
        }
        if (!hit) break;
        this.absorb();
      }
    }
    moon() { let m = null; for (const o of this.b) if (!m || o.m > m.m) m = o; return m; }
    // new fragments ride the disk's resonances outward before they meet the Moon, so spawning comes before migration
    step(dt) { this.d.viscous(dt); this.spawnStep(); this.migrate(dt); this.absorb(); this.encounters(); this.t += dt; }
    record(force) {
      const lt = Math.log(Math.max(this.t, DAY));
      if (!force && lt - this.lastRec < 0.004) return; this.lastRec = lt;
      const mo = this.moon(), d = this.d;
      this.hist.push({ t: this.t, Md: d.M, rd: d.rd, thd: d.th, toPlanet: d.toPlanet, spawned: d.spawned, n: this.b.length,
        moon: mo ? { m: mo.m, a: mo.a, th: mo.th, fd: mo.fd } : null, b: this.b.slice().sort((p, q) => q.m - p.m).slice(0, 60).map(o => [o.m, o.a, o.fd, o.th, o.id]) });
    }
    // run until the inner disk is gone and nothing is left to merge, or tMax; advance() does it in slices of wall-clock time
    advance(ms, tMax = 1000 * YR) {
      if (this.done) return true;
      const t0 = Date.now();
      while (Date.now() - t0 < ms) {
        for (let k = 0; k < 50; k++) {
          const dt = Math.min(Math.max(0.01 * this.t, 0.25 * DAY), 0.02 * YR), n0 = this.b.length, m0 = this.moon() ? this.moon().m : 0;
          this.step(dt); this.record(false);
          if (!(this.d.M > 0)) this.quiet = this.b.length === n0 && (this.moon() ? this.moon().m : 0) === m0 ? (this.quiet || 0) + dt : 0;
          if (this.t >= tMax || this.quiet > 5 * YR) { this.record(true); this.done = true; return true; }
        }
      }
      return false;
    }
    run(tMax = 1000 * YR) { while (!this.advance(1000, tMax)); return this; }
    // milestones for the narration: when the disk reaches the Roche limit again, and when the Moon has 99% of its final mass
    phases() {
      const h = this.hist, mo = this.moon(), mf = mo ? mo.m : 0, t0 = h[0].t;
      const back = h.find(r => r.t > t0 && r.rd >= this.aR * 0.995), fin = h.find(r => r.moon && r.moon.m >= 0.99 * mf);
      return { tBack: back ? back.t : NaN, t99: fin ? fin.t : NaN, mf, af: mo ? mo.a : NaN, fdf: mo ? mo.fd : NaN, thf: mo ? mo.th : NaN };
    }
  }
  // Stage 2 input: the disk particles at the end of the impact (fate 1 = disk, 3 = bound clump) as moonlets, relative to
  // the planet. Each particle becomes several clones on the same orbit shape, rotated about its orbit's axis.
  function moonlets(sim, sn, st, fate, Nb = 300) {
    const cp = st.centre, vp = st.vcentre, src = []; for (let k = 0; k < sim.N; k++) if (fate[k] === 1 || fate[k] === 3) src.push(k);
    if (src.length < 4) return null;
    const per = Math.max(1, Math.round(Nb / src.length)), mb = sim.mp / per;
    let seed = 99; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
    const bodies = [];
    for (const k of src) {
      const r = [0, 1, 2].map(j => sn.pos[k * 4 + j] - cp[j]), v = [0, 1, 2].map(j => sn.vel[k * 4 + j] - vp[j]);
      const h = [r[1] * v[2] - r[2] * v[1], r[2] * v[0] - r[0] * v[2], r[0] * v[1] - r[1] * v[0]], hl = Math.hypot(...h) || 1, nn = h.map(x => x / hl);
      for (let c = 0; c < per; c++) {
        const ph = c === 0 ? 0 : rnd() * 2 * Math.PI, cs = Math.cos(ph), sn_ = Math.sin(ph);
        const rot = w => { const d = nn[0] * w[0] + nn[1] * w[1] + nn[2] * w[2], cx = [nn[1] * w[2] - nn[2] * w[1], nn[2] * w[0] - nn[0] * w[2], nn[0] * w[1] - nn[1] * w[0]]; return w.map((x, j) => x * cs + cx[j] * sn_ + nn[j] * d * (1 - cs)); };
        const R = rot(r), V = rot(v).map(x => x * (1 + 0.02 * (rnd() - 0.5)));
        bodies.push({ x: R[0], y: R[1], z: R[2], vx: V[0], vy: V[1], vz: V[2], m: mb, theia: sim.org[k] });
      }
    }
    return bodies;
  }
  window.LunaImpact = { Accretion, InnerDisk, Century, moonlets, ImpactSim, YR, DAY, T0, LEM, ML, AR, CV, UINIT, MAT, MAT_SI, hydrostatic, units: { V0, EU, RHOU, PU } };
})();
