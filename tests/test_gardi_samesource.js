// test_gardi_samesource.js —— 2D Gardi 判亮与 3D 场线严格同源（同一 B(r)）Node 单测
const P = Object.assign(require('../src/physics.js'), require('../src/lightfield_math.js'));
const assert = (ok, msg, extra) => {
  if (!ok) throw new Error('FAIL: ' + msg + (extra ? ' ' + JSON.stringify(extra) : ''));
  console.log('PASS:', msg, extra ? JSON.stringify(extra) : '');
};
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = a => Math.hypot(a[0], a[1], a[2]);
const normV = a => { const n = norm(a) || 1e-9; return [a[0] / n, a[1] / n, a[2] / n]; };

const cfg = { type: 'bar', half: 1.4, M: 2.2, soft: 0.28 };
const led = { ledN: 36, ledRadius: 3.55, ledHeight: 0.55, scatter: 0.018 };
const model = { t: [0, 0, 0], q: [0, 0, 0, 1] };
const Nw = [0, 1, 0], T1 = [0, 0, -1], T2 = [-1, 0, 0], pc = [0, -0.95, 0];
const cam = [4.6, 1.85, 5.6];

// 1. 逐点同一 B(r)：Gardi 判亮方向 bHatW 与 bLocal 旋转到世界的场方向严格一致
let maxDirErr = 0, samples = 0;
for (let u = -2; u <= 2; u += 0.25) for (let v = -2; v <= 2; v += 0.25) {
  if (u * u + v * v > 4) continue;
  const wp = [pc[0] + T1[0] * u + T2[0] * v, pc[1], pc[2] + T1[2] * u + T2[2] * v];
  const r = P.gardiSample(wp, cam, pc, T1, T2, Nw, model, cfg, led);
  const B = P.bLocal(wp[0], wp[1], wp[2], cfg);
  const e = norm([r.bHatW[0] - normV([B.x, B.y, B.z])[0], r.bHatW[1] - normV([B.x, B.y, B.z])[1], r.bHatW[2] - normV([B.x, B.y, B.z])[2]]);
  maxDirErr = Math.max(maxDirErr, e); samples++;
}
assert(maxDirErr < 1e-12, 'Gardi 判亮与 3D 磁力线逐点使用完全同一 B(r)（方向误差 <1e-12）', { maxDirErr, samples });

// 2. 判据自洽：|s|<T 处亮，|s|>3T 处暗
const grid = [];
for (let u = -2.2; u <= 2.2; u += 0.06) for (let v = -2.2; v <= 2.2; v += 0.06) {
  if (u * u + v * v > 2.2 * 2.2) continue;
  const wp = [pc[0] + T1[0] * u + T2[0] * v, pc[1], pc[2] + T1[2] * u + T2[2] * v];
  grid.push(P.gardiSample(wp, cam, pc, T1, T2, Nw, model, cfg, led));
}
const lit = grid.filter(r => Math.abs(r.s) < led.scatter);
const dark = grid.filter(r => Math.abs(r.s) > 4 * led.scatter);
assert(lit.length > 10 && lit.every(r => r.line > 0.36), 'Gardi 亮线点全部满足 |B̂·N̂|<T 且 line>0.36', { litN: lit.length });
assert(dark.length > 100 && dark.every(r => r.line < 1e-6), '非亮线点全部 line<1e-4（零假亮）', { darkN: dark.length });
const maxAcc = Math.max(...grid.map(r => r.acc));
assert(maxAcc > 0.02 && maxAcc < 0.5, '逐灯平均后光强有界（无 36 灯线性爆光）', { maxAcc: +maxAcc.toFixed(4) });

// 3. 灯数归一：1 灯与 48 灯峰值同量级（Gardi 2024 "Average colors and plot pixel"）
const maxFor = n => {
  let m = 0;
  for (let u = -2; u <= 2; u += 0.1) for (let v = -2; v <= 2; v += 0.1) {
    const wp = [pc[0] + T1[0] * u + T2[0] * v, pc[1], pc[2] + T1[2] * u + T2[2] * v];
    m = Math.max(m, P.gardiSample(wp, cam, pc, T1, T2, Nw, model, cfg, Object.assign({}, led, { ledN: n })).acc);
  }
  return m;
};
const m1 = maxFor(1), m48 = maxFor(48);
assert(m48 / m1 < 2.5 && m48 / m1 > 0.4, 'ledN=1→48 逐灯平均后峰值同量级', { m1: +m1.toFixed(4), m48: +m48.toFixed(4), ratio: +(m48 / m1).toFixed(3) });

// 4. 任意姿态与远近距离：Gardi 亮线光强场真实变化且始终有限
function sField(plateY, tiltDeg) {
  const th = tiltDeg * Math.PI / 360, c = Math.cos(th), sn = Math.sin(th);
  const q = [0, 0, sn, c]; // 绕 Z 轴旋转
  const m = { t: [0, 0, 0], q };
  const C = [0, plateY, 0], out = []; let nf = 0;
  for (let u = -1.8; u <= 1.8; u += 0.15) for (let v = -1.8; v <= 0; v += 0.15) {
    if (u * u + v * v > 3.24) continue;
    const wp = [C[0] + T1[0] * u + T2[0] * v, C[1], C[2] + T1[2] * u + T2[2] * v];
    const r = P.gardiSample(wp, [4.6, plateY + 2.8, 5.6], C, T1, T2, Nw, m, cfg, led);
    if (![r.s, r.line, r.acc, ...r.bHatW].every(Number.isFinite)) nf++;
    out.push(r.acc);
  }
  assert(nf === 0, 'plateY=' + plateY + ' tiltDeg=' + tiltDeg + ' 采样全有限');
  return out;
}
function diffRate(a, b) {
  let d = 0, n = 0;
  for (let i = 0; i < a.length; i++) { d += Math.abs(a[i] - b[i]); n += Math.max(a[i], b[i], 0.02); }
  return d / n;
}
const f0 = sField(-0.95, 0), f1 = sField(-2.0, 0), f2 = sField(-0.95, 30), f3 = sField(-0.95, 90);
const dY = diffRate(f0, f1), dT30 = diffRate(f0, f2), dT90 = diffRate(f0, f3);
assert(dY > 0.08 && dT30 > 0.08 && dT90 > 0.08, '液层高度/磁铁倾角变化时 Gardi 亮线场真实重构', { dY: +dY.toFixed(3), dT30: +dT30.toFixed(3), dT90: +dT90.toFixed(3) });

// 5. 1800 组随机 3D 位姿 × 切面法向：全有限无奇异
let nf = 0;
for (let i = 0; i < 1800; i++) {
  const ax = Math.random() * 2 - 1, ay = Math.random() * 2 - 1, az = Math.random() * 2 - 1, aw = Math.random() * 2 - 1;
  const qn = Math.hypot(ax, ay, az, aw) || 1;
  const m = { t: [(Math.random() - 0.5) * 1.2, (Math.random() - 0.5) * 1.2, (Math.random() - 0.5) * 1.2], q: [ax / qn, ay / qn, az / qn, aw / qn] };
  let nx = Math.random() * 2 - 1, ny = Math.random() * 2 - 1, nz = Math.random() * 2 - 1;
  const nn = Math.hypot(nx, ny, nz) || 1; const n = [nx / nn, ny / nn, nz / nn];
  const ref = Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const cr = [n[1] * ref[2] - n[2] * ref[1], n[2] * ref[0] - n[0] * ref[2], n[0] * ref[1] - n[1] * ref[0]];
  const cl = norm(cr) || 1; const t1 = cr.map(x => x / cl);
  const t2 = [n[1] * t1[2] - n[2] * t1[1], n[2] * t1[0] - n[0] * t1[2], n[0] * t1[1] - n[1] * t1[0]];
  const C = [0, -0.95, 0], u = (Math.random() - 0.5) * 4, v = (Math.random() - 0.5) * 4;
  const wp = [C[0] + t1[0] * u + t2[0] * v, C[1] + t1[1] * u + t2[1] * v, C[2] + t1[2] * u + t2[2] * v];
  const r = P.gardiSample(wp, [4.6, 1.85, 5.6], C, t1, t2, n, m, cfg, led);
  if (![r.s, r.line, r.acc, ...r.bHatW].every(Number.isFinite)) nf++;
}
assert(nf === 0, '1800 组随机位姿×任意切面法向 0 非有限值/奇异', { nf });
console.log('GARDI_SAMESOURCE_TESTS_PASSED');
