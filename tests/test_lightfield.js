// test_lightfield.js —— 3D 全空间光磁力线纯数学验收（A2 / A6）
const P = Object.assign(require('../src/physics.js'), require('../src/lightfield_math.js'));
let failed = 0, pass = 0;
function assert(cond, msg, extra) {
  if (cond) { pass++; console.log('PASS:', msg, extra !== undefined ? JSON.stringify(extra) : ''); }
  else { failed++; console.error('FAIL:', msg, extra !== undefined ? JSON.stringify(extra) : ''); }
}

function checkTangentAlignment(lines, cfg, label) {
  let sumCos = 0, n = 0, nonFinite = 0;
  for (const ln of lines) {
    for (let k = 0; k < ln.length; k++) {
      for (let j = 0; j < 4; j++) if (!Number.isFinite(ln[k][j])) nonFinite++;
    }
    for (let k = 1; k < ln.length - 1; k += 2) {
      const p0 = ln[k - 1], p1 = ln[k + 1];
      const dx = p1[0] - p0[0], dy = p1[1] - p0[1], dz = p1[2] - p0[2];
      const L = Math.hypot(dx, dy, dz) || 1e-9;
      const b = P.bLocal((p0[0]+p1[0])/2, (p0[1]+p1[1])/2, (p0[2]+p1[2])/2, cfg);
      const bm = Math.hypot(b.x, b.y, b.z) || 1e-9;
      sumCos += (dx * b.x + dy * b.y + dz * b.z) / (L * bm);
      n++;
    }
  }
  const meanCos = sumCos / Math.max(1, n);
  assert(nonFinite === 0 && n > 500 && meanCos > 0.985,
    label + '：3D 光线切向严格沿真实 B=−∇Φ（平均夹角余弦 >0.985，0 NaN）', { meanCos: +meanCos.toFixed(5), samples: n, nonFinite });
  return meanCos;
}

// 1. 条形磁铁 3D 经纬光网（默认参数）
const cfgBar = { type: 'bar', half: 1.4, M: 2.2, soft: 0.28, glowAz: 28, glowRim: 3.2 };
const dBar = P.buildLightFieldData(cfgBar);
assert(dBar.fullLines.length >= 150 && dBar.canopyLines.length >= 150 && dBar.rings.length >= 14 && dBar.rings.length <= 60,
  '条形磁铁 3D 全空间光线 + 经纬穹顶数量充足（非平面切片）', dBar.stats);
checkTangentAlignment(dBar.fullLines, cfgBar, '条形全空间闭合光线');

// 经线切向对齐检验（canopyLines 也是真实磁力线）
checkTangentAlignment(dBar.canopyLines, cfgBar, '条形穹顶经线');
let maxEndDrop = 0, maxEndRho = 0;
for (const ln of dBar.canopyLines) {
  const e = ln[ln.length - 1];
  maxEndDrop = Math.max(maxEndDrop, 1.372 - e[0]);
  maxEndRho = Math.max(maxEndRho, Math.hypot(e[1], e[2]));
}
assert(maxEndDrop < 1.0 && maxEndRho <= 3.2 + 0.01, '穹顶经线全部在上方水平截平面收边（无下探 S 极裙边、无外缘尖刺）', { maxEndDrop: +maxEndDrop.toFixed(3), maxEndRho: +maxEndRho.toFixed(3) });

// 2. 纬环几何与物理：同轴圆环 + 切向与 B 严格正交 90°
let maxCircleErr = 0, maxOrthoErr = 0, ringSpan = 0;
for (const lp of dBar.rings) {
  const axs = lp.map(p => p[0]), rs = lp.map(p => Math.hypot(p[1], p[2]));
  const meanAx = axs.reduce((a, b) => a + b, 0) / axs.length;
  const meanR = rs.reduce((a, b) => a + b, 0) / rs.length;
  ringSpan = Math.max(ringSpan, meanR);
  for (let i = 0; i < lp.length - 1; i++) {
    maxCircleErr = Math.max(maxCircleErr, Math.abs(axs[i] - meanAx), Math.abs(rs[i] - meanR) / meanR);
    const p = lp[i], q = lp[i + 1];
    const tx = q[0] - p[0], ty = q[1] - p[1], tz = q[2] - p[2], tl = Math.hypot(tx, ty, tz) || 1e-9;
    // 折弦方向与线段中点处的 B 比较（圆周多边形在中点切向精确，端点径向夹角属离散弦效应）
    const b = P.bLocal((p[0]+q[0])/2, (p[1]+q[1])/2, (p[2]+q[2])/2, cfgBar), bm = Math.hypot(b.x, b.y, b.z) || 1e-9;
    maxOrthoErr = Math.max(maxOrthoErr, Math.abs((tx * b.x + ty * b.y + tz * b.z) / (tl * bm)));
  }
}
// 端面 1+6+12 轴对称离散磁荷近场存在约 3e-4 的角向离散纹波（0.02°），远小于弦离散误差；阈值取 5e-4
assert(maxCircleErr < 1e-5 && maxOrthoErr < 5e-4 && ringSpan > 2.0,
  '纬向光环为精确同轴圆且与三维磁力线严格正交 90°', { maxCircleErr: +maxCircleErr.toFixed(6), maxOrthoErr: +maxOrthoErr.toFixed(5), maxRingR: +ringSpan.toFixed(2) });

// 3. 3D 立体性：所有光线簇的三维包围盒三个维度跨度均显著 >0（证明是体分布，不是二维平面）
for (const key of ['fullLines', 'canopyLines']) {
  let mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
  for (const ln of dBar[key]) for (const p of ln) {
    for (let a = 0; a < 3; a++) { mn[a] = Math.min(mn[a], p[a]); mx[a] = Math.max(mx[a], p[a]); }
  }
  const span = [mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]];
  const okSpan = key === 'fullLines' ? Math.min(...span) > 3.0 : (span[0] > 0.4 && span[1] > 5.0 && span[2] > 5.0);
  assert(okSpan, key + (key === 'fullLines' ? ' 在 X/Y/Z 三个维度全部大幅展开（真正三维体积闭合场）' : ' 径向充分展开且具真实拱高（三维曲面光伞）'), span.map(v => +v.toFixed(2)));
}

// 4. 环形磁铁 & 极端参数 & 穹顶半径调节
const dRing = P.buildLightFieldData({ type: 'ring', R: 1.3, M: 2.2, soft: 0.3, glowAz: 20, glowRim: 3.4 });
assert(dRing.fullLines.length > 60 && dRing.canopyLines.length > 100, '环形磁铁同样生成完整 3D 光磁力线', dRing.stats);
let ringNaN = 0;
for (const ln of [...dRing.fullLines, ...dRing.canopyLines]) for (const p of ln) for (let j = 0; j < 4; j++) if (!Number.isFinite(p[j])) ringNaN++;
assert(ringNaN === 0, '环形磁铁 3D 光线 0 非有限值');

const dWide = P.buildLightFieldData({ type: 'bar', half: 1.4, M: 2.2, soft: 0.28, glowAz: 12, glowRim: 4.8 });
const maxRingR = d => Math.max(...d.rings.map(lp => Math.hypot(lp[0][1], lp[0][2])));
assert(dWide.stats.az === 12 && dWide.rings.length >= 20 && maxRingR(dWide) > maxRingR(dBar) * 1.2,
  'glowAz / glowRim 参数真实改变生成几何（外缘半径随 glowRim 放大）', { ...dWide.stats, maxR1: +maxRingR(dBar).toFixed(2), maxR2: +maxRingR(dWide).toFixed(2) });

console.log(failed === 0 ? '\nLIGHTFIELD_MATH_TESTS_PASSED pass=' + pass : '\nTESTS_FAILED=' + failed);
process.exit(failed === 0 ? 0 : 1);
