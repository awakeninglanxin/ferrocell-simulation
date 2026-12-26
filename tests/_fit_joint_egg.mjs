// 联合调参：Gardi 单灯参数族 (R,h,half,soft,D) 能多逼近 Schauberger 黄金极限蛋 (kE=1.937087)？
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const P = require('D:/AAA我的文件/磁显影仿真_Ferrocell/src/physics.js');

const model = { t: [0, 0, 0], q: [0, 0, 0, 1] };
const Nw = [1, 0, 0], T1 = [0, 0, 1], T2 = [0, -1, 0], C = [1.56, 0, 0];
function gardiW(p, N = 180, iters = 48) {
  const { R, h, half, soft, dScale } = p;
  const cfg = { type: 'bar', half, M: 2.2, R: 1.3, soft };
  const Dcam = 2.6 / Math.tan(24 * Math.PI / 180) * 1.14 * dScale, cam = [C[0] + Dcam, 0, 0];
  const sVal = (u, v) => {
    const pt = [C[0] + u * T1[0] + v * T2[0], C[1] + u * T1[1] + v * T2[1], C[2] + u * T1[2] + v * T2[2]];
    return P.gardiSample(pt, cam, C, T1, T2, Nw, model, cfg, { ledN: 1, ledRadius: R, ledHeight: h, scatter: 0.018 }).s;
  };
  const pts = [];
  for (let k = 0; k < N; k++) {
    const th = k / N * Math.PI * 2, ca = Math.cos(th), sa = Math.sin(th);
    let lo = 1e-3, hi = 6.0, slo = sVal(lo * ca, lo * sa);
    if (slo * sVal(hi * ca, hi * sa) > 0) return null;
    for (let it = 0; it < iters; it++) {
      const m = (lo + hi) / 2, sm = sVal(m * ca, m * sa);
      if (sm * slo <= 0) hi = m; else { lo = m; slo = sm; }
    }
    const r = (lo + hi) / 2; pts.push([r * ca, r * sa]);
  }
  const umax = Math.max(...pts.map(q => q[0])), umin = Math.min(...pts.map(q => q[0])), L = umax - umin;
  const w = new Array(201).fill(0);
  for (const [u, v] of pts) { const i = Math.round((u - umin) / L * 200); if (i >= 0 && i <= 200) w[i] = Math.max(w[i], Math.abs(v) / L); }
  for (let i = 1; i < 201; i++) w[i] = Math.max(w[i], w[i - 1]);
  return w;
}
function schaubergerW(kE) {
  const z0 = (1 + kE * kE) / (1 + kE), al = Math.atan(kE * (kE - 1) / (kE + 1));
  const sa = Math.sin(al), ca = Math.cos(al), A2 = ca * sa, B2 = -ca * z0;
  const roots = [];
  for (const c of [1, -1]) { const d = B2 * B2 - 4 * A2 * c; if (d >= 0) roots.push((-B2 + Math.sqrt(d)) / (2 * A2), (-B2 - Math.sqrt(d)) / (2 * A2)); }
  roots.sort((a, b) => a - b);
  let zl = null, zh = null;
  for (let i = 0; i < roots.length - 1; i++) if (roots[i] <= 0 && roots[i + 1] >= 0) { zl = roots[i]; zh = roots[i + 1]; break; }
  const L = zh - zl, w = new Array(201).fill(0);
  for (let i = 0; i <= 2000; i++) {
    const t = zl + (zh - zl) * i / 2000, d = z0 - t * sa, v = 1 / (d * d) - (t * ca) * (t * ca);
    if (v <= 0) continue;
    const k = Math.round((t - zl) / L * 200);
    if (k >= 0 && k <= 200) w[k] = Math.max(w[k], Math.sqrt(v) / L);
  }
  for (let i = 1; i < 201; i++) w[i] = Math.max(w[i], w[i - 1]);
  const Fp = t => 2 * sa / Math.pow(z0 - t * sa, 3) - 2 * t * ca * ca;
  if (2 / Math.abs(Fp(zl)) > 2 / Math.abs(Fp(zh))) for (let i = 0; i < 201; i++) w[i] = w[200 - i];
  return w;
}
function rms(a, b) { let s = 0; for (let i = 0; i < a.length; i++) s += (a[i] - b[i]) ** 2; return Math.sqrt(s / a.length); }

for (const kE of [1.4, 1.6, 1.937087, 2.2]) {
  const wT = schaubergerW(kE);
  let p = { R: 3.0, h: 0.55, half: 1.4, soft: 0.28, dScale: 1.0 };
  let w0 = gardiW(p), best = w0 ? rms(w0, wT) : 1e9;
  const bounds = { R: [1.5, 6.0], h: [0.15, 5.0], half: [0.8, 2.4], soft: [0.12, 0.7], dScale: [0.5, 2.0] };
  for (const scale of [0.4, 0.2, 0.1, 0.05]) {
    for (const key of Object.keys(p)) {
      for (let d = -3; d <= 3; d++) {
        const q = { ...p, [key]: Math.max(bounds[key][0], Math.min(bounds[key][1], p[key] + d * scale * (bounds[key][1] - bounds[key][0]) / 4)) };
        const w = gardiW(q); if (!w) continue;
        const e = rms(w, wT);
        if (e < best) { best = e; p = q; }
      }
    }
  }
  console.log(`kE=${kE.toFixed(6)} SI=${(2 * Math.max(...wT)).toFixed(4)} -> best Gardi RMS=${best.toFixed(5)} at`, Object.fromEntries(Object.entries(p).map(([k, v]) => [k, +v.toFixed(3)])));
}
