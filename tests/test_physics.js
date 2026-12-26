// Node 单元测试：B=-∇Φ 精确解析一致性、磁力线方向与闭合率
const P = require('../src/physics.js');
let failed = 0;
function assert(cond, msg) {
  if (!cond) { failed++; console.error('FAIL:', msg); }
  else console.log('PASS:', msg);
}

// 1. B = -∇Φ 数值微分 vs 解析场（条形 + 环形均测）
for (const cfg of [{ type: 'bar', half: 1.4, M: 2.2, soft: 0.28 }, { type: 'ring', R: 1.3, M: 2.2, soft: 0.3 }]) {
  let maxRel = 0;
  for (const pt of [[1.9, 0.4, 0.2], [0.5, 1.1, -0.3], [-2.2, 0.8, 0.5], [0.3, 2.0, 1.1]]) {
    const e = 1e-4, an = P.bLocal(pt[0], pt[1], pt[2], cfg);
    const gx = -(P.phiLocal(pt[0] + e, pt[1], pt[2], cfg) - P.phiLocal(pt[0] - e, pt[1], pt[2], cfg)) / (2 * e);
    const gy = -(P.phiLocal(pt[0], pt[1] + e, pt[2], cfg) - P.phiLocal(pt[0], pt[1] - e, pt[2], cfg)) / (2 * e);
    const gz = -(P.phiLocal(pt[0], pt[1], pt[2] + e, cfg) - P.phiLocal(pt[0], pt[1], pt[2] - e, cfg)) / (2 * e);
    const rel = Math.hypot(an.x - gx, an.y - gy, an.z - gz) / Math.hypot(an.x, an.y, an.z);
    maxRel = Math.max(maxRel, rel);
  }
  assert(maxRel < 1e-3, cfg.type + ' 解析 B 与 -∇Φ 数值梯度一致 (<1e-3, max=' + maxRel.toExponential(2) + ')');
}

// 2. 场方向自检：右外侧 Bx>0(出N)、左外侧 Bx>0(入S回流)、上方中垂线 Bx<0(N→S)
const cfgB = { type: 'bar', half: 1.4, M: 2.2, soft: 0.28 };
const bn = P.bLocal(1.8, 0, 0, cfgB), bs = P.bLocal(-1.8, 0, 0, cfgB), bt = P.bLocal(0, 1.0, 0, cfgB);
assert(bn.x > 0 && bs.x > 0 && bt.x < 0,
  '场方向自洽：右外 Bx=' + bn.x.toFixed(3) + '(>0), 左外 Bx=' + bs.x.toFixed(3) + '(>0), 上方中垂 Bx=' + bt.x.toFixed(3) + '(<0)');

// 3. 磁力线闭合率：≥80% 磁力线在有限步内回到 S 侧（x<0）
const lines = P.traceLines({ type: 'bar', half: 1.4, M: 2.2, soft: 0.28, density: 18, steps: 400 }, 6.0);
const reached = lines.filter(ln => ln[ln.length - 1].x < 0).length;
assert(lines.length >= 16 && reached / lines.length >= 0.8,
  '条形磁力线闭合率 ≥80% (' + reached + '/' + lines.length + ')');

// 4. 磁力线切向与 -∇Φ 同向（Φ 沿线下降）
let minDotCos = 1, minRatio = 99, maxRatio = 0, cnt = 0;
const ln0 = lines[0];
for (let i = 3; i < Math.min(40, ln0.length - 1); i++) {
  const p0 = ln0[i], p1 = ln0[i + 1];
  const dx = p1.x - p0.x, dy = p1.y - p0.y, dz = p1.z - p0.z, ds = Math.hypot(dx, dy, dz);
  const b = P.bLocal(p0.x, p0.y, p0.z, cfgB), bm = Math.hypot(b.x, b.y, b.z);
  const dotCos = (dx * b.x + dy * b.y + dz * b.z) / (ds * bm);
  const dPhi = P.phiLocal(p1.x, p1.y, p1.z, cfgB) - P.phiLocal(p0.x, p0.y, p0.z, cfgB);
  const ratio = (-dPhi / ds) / bm;
  minDotCos = Math.min(minDotCos, dotCos);
  minRatio = Math.min(minRatio, ratio); maxRatio = Math.max(maxRatio, ratio);
  cnt++;
}
assert(cnt > 15 && minDotCos > 0.98 && minRatio > 0.9 && maxRatio < 1.1,
  '磁力线切向与 -∇Φ 同向且等势面正交 (minCos=' + minDotCos.toFixed(4) + ', dΦ/s比=[' + minRatio.toFixed(3) + ',' + maxRatio.toFixed(3) + '])');

console.log(failed === 0 ? '\nALL_TESTS_PASSED' : ('\nTESTS_FAILED=' + failed));
process.exit(failed === 0 ? 0 : 1);
