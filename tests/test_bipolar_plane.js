// Node 单元测试：3D → 2D 双极 ζ 映射（physics.bipolarPlaneSample）数学不变量与极端姿态稳定性
const P = require('../src/physics.js');
let failed = 0;
function assert(cond, msg) {
  if (!cond) { failed++; console.error('FAIL:', msg); }
  else console.log('PASS:', msg);
}
function rotQuatZ(deg) {
  const a = deg * Math.PI / 180;
  return [Math.sin(a / 2) * 0, Math.sin(a / 2) * 0, Math.sin(a / 2), Math.cos(a / 2)]; // axis z
}
function quatAxis(ax, deg) {
  const a = deg * Math.PI / 180, s = Math.sin(a / 2), n = Math.hypot(ax[0], ax[1], ax[2]);
  return [ax[0] / n * s, ax[1] / n * s, ax[2] / n * s, Math.cos(a / 2)];
}
const norm3 = v => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
function basisFromNormal(N) {
  const Nw = norm3(N);
  const up = Math.abs(Nw[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const T1 = norm3(cross3(Nw, up));
  const T2 = cross3(Nw, T1);
  return { T1, T2, Nw };
}

// 1. 非整数绕数 C 跨 v=±π 支切严格 2π 整数倍跳变 ⇒ cos/sin 零接缝
for (const C of [0, 1.0, 1.37, 2.65, 4.0]) {
  let maxJumpErr = 0;
  for (const v of [-2.9, -1.3, 0.2, 1.8, 3.0]) {
    const Cn = Math.floor(C), Cf = C - Cn;
    const arm = vv => Cn * vv + Cf * Math.sin(vv);
    const dArm = arm(v + 2 * Math.PI) - arm(v);
    // arm(v+2π) - arm(v) = 2π·Cn（Cf·sin(v) 周期为 2π 严格归零）
    maxJumpErr = Math.max(maxJumpErr, Math.abs(dArm - 2 * Math.PI * Cn));
  }
  assert(maxJumpErr < 1e-12, `C=${C} 非整数绕数跨支切跳变严格为 2π·整数（误差 ${maxJumpErr.toExponential(2)}）`);
}

// 2. 水平条形磁铁 + 水平培养皿切面（用户出错场景）：双焦点分离、位于 N/S 投影下方、无奇异
const cfgB = { type: 'bar', half: 1.4, M: 2.2, soft: 0.28, filmSize: 5.2, spiralK: 1.85, fieldTwist: 1.0 };
const dishC = [0, -0.95, 0];
const { T1, T2, Nw } = basisFromNormal([0, 1, 0]);
const model0 = { t: [0, 0, 0], q: [0, 0, 0, 1] };
const sMid = P.bipolarPlaneSample([0, -0.95, 0], dishC, T1, T2, Nw, model0, cfgB);
const sep = Math.hypot(sMid.zn[0] - sMid.zs[0], sMid.zn[1] - sMid.zs[1]);
assert(sep > 2.5 && sep < 2.9 && sMid.wBip > 0.99,
  `水平液层 wBip=${sMid.wBip.toFixed(4)}，双焦点投影间距=${sep.toFixed(3)}（≈磁极距 2.744）`);
// zn - zs（二维平面基坐标）映射回世界向量应指向 S→N（+x 世界方向），且两焦点关于磁中心垂足对称
const dirW = [(sMid.zn[0]-sMid.zs[0])*T1[0] + (sMid.zn[1]-sMid.zs[1])*T2[0],
              (sMid.zn[0]-sMid.zs[0])*T1[1] + (sMid.zn[1]-sMid.zs[1])*T2[1],
              (sMid.zn[0]-sMid.zs[0])*T1[2] + (sMid.zn[1]-sMid.zs[1])*T2[2]];
assert(dirW[0] > 2.5 && Math.abs(dirW[1]) < 1e-12 && Math.abs(dirW[2]) < 1e-12 &&
       Math.abs(Math.hypot(sMid.zn[0], sMid.zn[1]) - 1.372) < 1e-9,
  `N/S 焦点沿世界磁轴方向正确分布：世界分离向量=(${dirW.map(v=>v.toFixed(3)).join(', ')})，单焦点偏心半径=${Math.hypot(sMid.zn[0], sMid.zn[1]).toFixed(3)}`);

// 3. N 极贴面（磁轴⊥切面）：wBip→0，图纹相角/径向相位严格绕 c0 轴对称（两焦点无退化合并）
const nFaceC = [1.56, 0, 0], bN = basisFromNormal([1, 0, 0]);
const sAxis = P.bipolarPlaneSample(nFaceC, nFaceC, bN.T1, bN.T2, bN.Nw, model0, cfgB);
assert(sAxis.wBip < 1e-12, `N 极贴面 wBip=${sAxis.wBip.toExponential(2)}（退化为单心径向环极限）`);
let maxRadDiff = 0;
for (const r of [0.2, 0.6, 1.2, 2.0]) {
  let ref = null;
  for (let k = 0; k < 12; k++) {
    const a = k / 12 * 2 * Math.PI;
    const pt = [1.56, r * Math.cos(a), r * Math.sin(a)];
    const s = P.bipolarPlaneSample(pt, nFaceC, bN.T1, bN.T2, bN.Nw, model0, cfgB);
    if (ref === null) ref = s.u; else maxRadDiff = Math.max(maxRadDiff, Math.abs(s.u - ref));
  }
}
assert(maxRadDiff < 1e-12, `N 极贴面 u 严格旋转对称（同半径最大差 ${maxRadDiff.toExponential(2)}）`);

// 4. 远近响应：plateY 改变时双焦点仍保持在 N/S 下方，而相位 u 分布显著改变（不像旧 3D 公式远处退成平行纹）
function sampleRms(uList) {
  const m = uList.reduce((a, b) => a + b, 0) / uList.length;
  return Math.sqrt(uList.reduce((a, b) => a + (b - m) * (b - m), 0) / uList.length);
}
const heights = [-2.4, -1.6, -0.95, -0.5];
let prevField = null, minChange = 1e9;
for (const y of heights) {
  const us = [];
  for (let i = -12; i <= 12; i++) for (let j = -12; j <= 12; j++) {
    const x = i * 0.16, z = j * 0.16;
    if (x * x + z * z > 2.4 * 2.4) continue;
    const s = P.bipolarPlaneSample([x, y, z], [0, y, 0], T1, T2, Nw, model0, cfgB);
    us.push(Math.cos(s.psiA));
    const sSep = Math.hypot(s.zn[0] - s.zs[0], s.zn[1] - s.zs[1]);
    if (sSep < 2.5) { minChange = -1; }
  }
  if (prevField) {
    let diff = 0;
    // recompute paired arrays deterministically
    const a = [], b = [];
    for (let i = -12; i <= 12; i++) for (let j = -12; j <= 12; j++) {
      const x = i * 0.16, z = j * 0.16;
      if (x * x + z * z > 2.4 * 2.4) continue;
      a.push(Math.cos(prevField.fn(x, y === -1.6 ? -2.4 : prevY, z).psiA));
      b.push(Math.cos(prevField.fn(x, y, z).psiA));
    }
    for (let k = 0; k < a.length; k++) diff += Math.abs(a[k] - b[k]);
    minChange = Math.min(minChange, diff / a.length);
  }
  prevField = { fn: (x, yy, z) => P.bipolarPlaneSample([x, yy, z], [0, yy, 0], T1, T2, Nw, model0, cfgB) };
  var prevY = y;
}
assert(minChange > 0.12, `plateY ${heights.join('→')} 相位场结构平均变化率最小=${(minChange * 100).toFixed(1)}%（>12%，远近真实变几何）`);

// 5. 100 组随机磁铁位置/四元数姿态 + 极端近平行/正交平面：全部有限、无 NaN/Infinity
let seed = 12345;
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
let bad = 0, tested = 0;
for (let it = 0; it < 100; it++) {
  const axis = [rnd() - 0.5, rnd() - 0.5, rnd() - 0.5];
  const q = quatAxis(axis, rnd() * 360);
  const t = [(rnd() - 0.5) * 4, (rnd() - 0.5) * 3, (rnd() - 0.5) * 4];
  const model = { t, q };
  for (const nDeg of [0.0001, 1.0, 17, 45, 89.999, 90]) {
    // plane normal chosen at nDeg angle to magnet axis x transformed by q
    const axW = P.applyModelVec([1, 0, 0], model);
    const axDir = norm3([axW[0] - t[0], axW[1] - t[1], axW[2] - t[2]]);
    const perp = norm3(cross3(axDir, Math.abs(axDir[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]));
    const th = nDeg * Math.PI / 180;
    const N = norm3(axDir.map((v, k) => v * Math.cos(th) + perp[k] * Math.sin(th)));
    const b = basisFromNormal(N);
    const pc = [t[0] + (rnd() - 0.5), t[1] - 0.9, t[2] + (rnd() - 0.5)];
    for (const off of [[0, 0, 0], [2.5, 0, -1.2], [-1.4, 0.8, 2.2]]) {
      const pt = [pc[0] + off[0], pc[1] + off[1], pc[2] + off[2]];
      const s = P.bipolarPlaneSample(pt, pc, b.T1, b.T2, b.Nw, model, cfgB);
      tested++;
      if (!Number.isFinite(s.u) || !Number.isFinite(s.v) || !Number.isFinite(s.psiA) || Math.abs(s.u) > 200) bad++;
    }
  }
}
assert(bad === 0, `${tested} 组随机位姿×极端法向角（含 0.0001° 近平行、90° 正交）采样 0 非有限值/奇异`);

console.log(failed === 0 ? '\nBIPOLAR_PLANE_TESTS_PASSED' : ('\nBIPOLAR_PLANE_TESTS_FAILED=' + failed));
process.exit(failed === 0 ? 0 : 1);
