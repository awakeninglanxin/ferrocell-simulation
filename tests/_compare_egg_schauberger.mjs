// 数值比较：单灯 Gardi 蛋形 vs Schauberger 单参数双曲锥斜切蛋形（含最优化拟合与交集判定）
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const P = require('D:/AAA我的文件/磁显影仿真_Ferrocell/src/physics.js');

const cfg = { type: 'bar', half: 1.4, M: 2.2, R: 1.3, soft: 0.28 };
const model = { t: [0, 0, 0], q: [0, 0, 0, 1] };
const Nw = [1, 0, 0], T1 = [0, 0, 1], T2 = [0, -1, 0], C = [1.56, 0, 0];
const Dcam = 2.6 / Math.tan(24 * Math.PI / 180) * 1.14, cam = [C[0] + Dcam, 0, 0];
function sVal(u, v, R, h = 0.55) {
  const p = [C[0] + u * T1[0] + v * T2[0], C[1] + u * T1[1] + v * T2[1], C[2] + u * T1[2] + v * T2[2]];
  return P.gardiSample(p, cam, C, T1, T2, Nw, model, cfg, { ledN: 1, ledRadius: R, ledHeight: h, scatter: 0.018 }).s;
}
function root(th, R) {
  let lo = 1e-3, hi = 4.5, slo = sVal(lo * Math.cos(th), lo * Math.sin(th), R);
  for (let it = 0; it < 70; it++) {
    const m = (lo + hi) / 2, sm = sVal(m * Math.cos(th), m * Math.sin(th), R);
    if (sm * slo <= 0) hi = m; else { lo = m; slo = sm; }
  }
  return (lo + hi) / 2;
}
function gardi(R) {
  const N = 720, pts = [];
  for (let k = 0; k < N; k++) { const th = k / N * Math.PI * 2, r = root(th, R); pts.push([r * Math.cos(th), r * Math.sin(th)]); }
  const umax = Math.max(...pts.map(p => p[0])), umin = Math.min(...pts.map(p => p[0]));
  const L = umax - umin;
  const w = new Array(201).fill(0);
  for (const [u, v] of pts) { const i = Math.round((u - umin) / L * 200); if (i >= 0 && i <= 200) w[i] = Math.max(w[i], Math.abs(v) / L); }
  for (let i = 1; i < 201; i++) w[i] = Math.max(w[i], w[i - 1]);
  // 精确端点曲率半径（极坐标）：ρ_c = r²/|r − r''|，κ = 1/ρ_c
  const e = 0.002;
  const kOf = th => {
    const r = root(th, R), rp = root(th + e, R), rm = root(th - e, R);
    const rpp = (rp - 2 * r + rm) / (e * e);
    return Math.abs(r - rpp) / (r * r);
  };
  const kTip = kOf(0), kBlunt = kOf(Math.PI);
  return { w, SI: 2 * Math.max(...w), kTip, kBlunt, kRatio: kTip / kBlunt, L, umin, umax };
}

// Schauberger：单参数 k_E 绑定 z₀=(1+k²)/(1+k), tanα=k(k−1)/(k+1)
function schauberger(kE, freeAlpha, freeZ0) {
  const z0 = freeZ0 !== undefined ? freeZ0 : (1 + kE * kE) / (1 + kE);
  const al = freeAlpha !== undefined ? freeAlpha : Math.atan(kE * (kE - 1) / (kE + 1));
  const sa = Math.sin(al), ca = Math.cos(al);
  const A2 = ca * sa, B2 = -ca * z0;
  const roots = [];
  for (const c of [1, -1]) {
    const d = B2 * B2 - 4 * A2 * c;
    if (d < 0) continue;
    roots.push((-B2 + Math.sqrt(d)) / (2 * A2), (-B2 - Math.sqrt(d)) / (2 * A2));
  }
  roots.sort((a, b) => a - b);
  let zl = null, zh = null;
  for (let i = 0; i < roots.length - 1; i++) if (roots[i] <= 0 && roots[i + 1] >= 0) { zl = roots[i]; zh = roots[i + 1]; break; }
  if (zl === null) return null;
  const L = zh - zl;
  const Fp = t => 2 * sa / Math.pow(z0 - t * sa, 3) - 2 * t * ca * ca;
  const kT = 2 / Math.abs(Fp(zh)), kB = 2 / Math.abs(Fp(zl));
  const w = new Array(201).fill(0);
  for (let i = 0; i <= 2000; i++) {
    const t = zl + (zh - zl) * i / 2000, d = z0 - t * sa;
    const v = 1 / (d * d) - (t * ca) * (t * ca);
    if (v <= 0) continue;
    const hw = Math.sqrt(v) / L, k = Math.round((t - zl) / L * 200);
    if (k >= 0 && k <= 200) w[k] = Math.max(w[k], hw);
  }
  for (let i = 1; i < 201; i++) w[i] = Math.max(w[i], w[i - 1]);
  if (kB > kT) for (let i = 0; i < 201; i++) w[i] = w[200 - i]; // 尖端朝 +x
  return { w, SI: 2 * Math.max(...w), kTip: Math.max(kT, kB) * L, kBlunt: Math.min(kT, kB) * L,
           kRatio: Math.max(kT, kB) / Math.min(kT, kB), z0, alDeg: al * 180 / Math.PI, L };
}
function err(w1, w2) {
  let sum = 0, mx = 0;
  for (let i = 0; i < w1.length; i++) { const d = Math.abs(w1[i] - w2[i]); sum += d * d; mx = Math.max(mx, d); }
  return { rms: Math.sqrt(sum / w1.length), linf: mx };
}
function fit(wTarget, mode) {
  let best = null;
  const evalP = (kE, al, z0) => {
    const s = mode === '1p' ? schauberger(kE) : schauberger(kE, al, z0);
    if (!s) return;
    const e = err(wTarget, s.w);
    if (!best || e.rms < best.e.rms) best = { kE, al, z0, e, s };
  };
  if (mode === '1p') for (let k = 1.0001; k <= 8; k += 0.002) evalP(k);
  else for (let al = 5; al <= 70; al += 1) for (let z0 = 1.02; z0 <= 4.0; z0 += 0.04) evalP(1.94, al * Math.PI / 180, z0);
  // 精修
  let p = mode === '1p' ? [best.kE] : [best.al, best.z0];
  for (const st of [0.1, 0.02, 0.004]) {
    for (let da = -3 * st; da <= 3 * st; da += st) for (let dz = -3 * st; dz <= 3 * st; dz += st) {
      if (mode === '1p') evalP(Math.max(1.00001, p[0] + da));
      else evalP(1.94, (p[0] + da) * Math.PI / 180, Math.max(1.001, p[1] + dz));
    }
    p = mode === '1p' ? [best.kE] : [best.al, best.z0];
  }
  return best;
}

console.log('=== Schauberger 黄金极限蛋 (kE=1.937087) ===');
const gold = schauberger(1.937087);
console.log(`alpha=${gold.alDeg.toFixed(4)}° z0=${gold.z0.toFixed(6)} SI=${gold.SI.toFixed(6)} kTip=${gold.kTip.toFixed(4)} kBlunt=${gold.kBlunt.toFixed(4)} kRatio=${gold.kRatio.toFixed(5)}`);
console.log('\n=== 单灯 Gardi 蛋形 vs Schauberger 单参数族 / 双参数放宽 ===');
for (const R of [1.5, 2.62, 3.55, 5.0, 6.0]) {
  const g = gardi(R), b1 = fit(g.w, '1p'), b2 = fit(g.w, '2p');
  console.log(`R=${R.toFixed(2)} Gardi[SI=${g.SI.toFixed(4)} kRatio=${g.kRatio.toFixed(3)}] | 1p: kE=${b1.kE.toFixed(3)} SI=${b1.s.SI.toFixed(4)} kRatio=${b1.s.kRatio.toFixed(3)} RMS=${b1.e.rms.toFixed(5)} L∞=${b1.e.linf.toFixed(5)} | 2p: α=${b2.al.toFixed(2)}° z0=${b2.z0.toFixed(3)} SI=${b2.s.SI.toFixed(4)} kRatio=${b2.s.kRatio.toFixed(3)} RMS=${b2.e.rms.toFixed(5)} L∞=${b2.e.linf.toFixed(5)}`);
}
