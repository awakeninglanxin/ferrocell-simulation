// lightfield_math.js —— 3D 全空间光磁力线纯数学积分（与 physics.js 共用同一 bLocal 场源，独立成模块保证单文件 <20KB）
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = factory(require('./physics.js'));
  } else {
    root.LightFieldMath = factory(root.Physics);
    Object.assign(root.Physics, root.LightFieldMath);
  }
})(typeof window !== 'undefined' ? window : globalThis, function (Core) {
  'use strict';
  const { bLocal, RING_AXIAL_HALF } = Core;

  // ================= 3D 全空间光磁力线（非 2D 投影） =================
  // 规范坐标：(a = 沿磁轴相对磁铁中心坐标, r = 离磁轴径向距离, az = 方位角)
  //   条形磁轴为局部 x：local = (a, r·cos az, r·sin az)；环形磁轴为局部 y：local = (r·cos az, a, r·sin az)
  function canoToLocal(a, r, az, type) {
    const c = Math.cos(az), s = Math.sin(az);
    return type === 'ring' ? [r * c, a, r * s] : [a, r * c, r * s];
  }

  function bCano(a, r, cfg) {
    if (cfg.type === 'ring') {
      const b = bLocal(r, a, 0, cfg);
      return [b.y, b.x]; // b_a = B_y，b_r = B_x
    }
    const b = bLocal(a, r, 0, cfg);
    return [b.x, b.y];
  }

  // 单条基准子午线沿真实 B 做 RK2 积分；mode='canopy' 截成伞面壳（r<=rRim, a<=aCeil, a>=aFloor），mode='full' 追踪完整闭合回路
  // 单条基准子午线沿真实 B 做归一化 RK2 积分。
  // 终止判据（物理严谨，杜绝极核/鞍点附近数值空转）：
  //  ① S 极核捕获：条形距 (-aN,0) < 0.15；环形距下环面环核 (-0.25,R) < 0.12
  //  ② 磁体实体内部（条形 |a|<half 且 r<0.33，覆盖到端面；环形实体环带内）
  //  ③ 磁场零点/鞍点趋近（相邻 RK 步方向点积 < 0.3·m1·m2 急转折返，退半步即停；环形场在 a≈-0.396,r≈1.256 有真实 B=0 鞍点）
  //  ④ mode='canopy' 到达伞盖外缘 r=rRim 或上下包络面 aCeil/aFloor 时做精确线性边界截断（外缘精确落在 r=rRim 同轴圆上）
  function traceMeridian(cfg, thetaDeg, mode, opts) {
    opts = opts || {};
    const half = cfg.half || 1.4, R = cfg.R || 1.3, isBar = cfg.type !== 'ring';
    const aN = isBar ? half * 0.98 : RING_AXIAL_HALF;
    const r0 = opts.r0 !== undefined ? opts.r0 : 0.34, th = thetaDeg * Math.PI / 180;
    const ds = opts.ds || 0.03, maxSteps = opts.maxSteps || 3000, maxR = opts.maxR || 10.5;
    const rRim = opts.rRim || 3.2, aCeil = opts.aCeil !== undefined ? opts.aCeil : aN + 3.0;
    const aFloor = opts.aFloor !== undefined ? opts.aFloor : aN - 2.0;
    let a, r;
    if (isBar) {
      a = aN + r0 * Math.cos(th); r = Math.max(0.025, r0 * Math.sin(th));
    } else {
      const cr = opts.seedCr !== undefined ? opts.seedCr : r0;
      a = 0.25 + (opts.seedCa !== undefined ? opts.seedCa : 0.2) * Math.cos(th);
      r = cr + r0 * Math.sin(th);
      if (opts.seedDirect) { a = opts.seedA; r = opts.seedR; }
    }
    const raw = [{ a, r, b: 0, s: 0 }];
    let hitDomeCut = false;
    let s = 0, maxRho = r;
    for (let k = 0; k < maxSteps; k++) {
      const b1 = bCano(a, r, cfg), m1 = Math.hypot(b1[0], b1[1]);
      if (m1 < 1e-6) break;
      if (k === 0) raw[0].b = m1;
      const ma = a + (b1[0] / m1) * ds, mr = r + (b1[1] / m1) * ds;
      const b2 = bCano(ma, mr, cfg), m2 = Math.hypot(b2[0], b2[1]);
      if (m2 < 1e-6) break;
      if ((b1[0] * b2[0] + b1[1] * b2[1]) < 0.3 * m1 * m2) {
        a += (b1[0] / m1) * ds * 0.5; r += (b1[1] / m1) * ds * 0.5; s += ds * 0.5;
        raw.push({ a, r, b: m1, s }); break;
      }
      const pa = a, pr = r;
      a += (b2[0] / m2) * ds; r += (b2[1] / m2) * ds;
      s += Math.hypot(a - pa, r - pr);
      if (r > maxRho) maxRho = r;
      raw.push({ a, r, b: m2, s });
      if (Math.hypot(a, r) > maxR || r > maxR) break;
      if (isBar) {
        if (Math.abs(a) < half && r < 0.33 && k > 15) break;
        if (a < 0 && Math.hypot(a + aN, r) < 0.15) break;
      } else {
        if (Math.abs(a) < RING_AXIAL_HALF && r > R - 0.3 && r < R + 0.3 && k > 15) break;
        if (a < 0.05 && Math.hypot(a + RING_AXIAL_HALF, r - R) < 0.12) break;
      }
      if (mode === 'dome') {
        // 水平基准面 a=aFloor 截断：必须在下降段（b_a<0）穿过平面，保证线头朝下自然收边无外伸尖刺
        if (k > 12 && a <= aFloor && b1[0] < 0 && pa >= aFloor - 1e-9) {
          const f = Math.max(0, Math.min(1, (pa - aFloor) / Math.max(1e-9, pa - a)));
          const fa = aFloor, fr = pr + (r - pr) * f;
          const last = raw[raw.length - 1], prev = raw[raw.length - 2];
          last.a = fa; last.r = fr; last.s = prev.s + Math.hypot(fa - prev.a, fr - prev.r);
          hitDomeCut = true;
          break;
        }
      } else if (mode === 'canopy') {
        let hit = false, fa = a, fr = r;
        if (r >= rRim) {
          const f = pr < rRim && r > pr ? (rRim - pr) / (r - pr) : 1;
          fa = pa + (a - pa) * f; fr = rRim; hit = true;
        } else if (a <= aFloor || a >= aCeil) {
          const lim = a <= aFloor ? aFloor : aCeil;
          const f = (a !== pa) ? Math.max(0, Math.min(1, (lim - pa) / (a - pa))) : 1;
          fa = lim; fr = pr + (r - pr) * f; hit = true;
        }
        if (hit) {
          const last = raw[raw.length - 1], prev = raw[raw.length - 2];
          last.a = fa; last.r = fr; last.s = prev.s + Math.hypot(fa - prev.a, fr - prev.r);
          a = fa; r = fr;
          break;
        }
      }
    }
    const cumL = raw[raw.length - 1].s;
    if (raw.length < 12 || cumL < 0.55) return null;
    if (mode === 'canopy' && maxRho < rRim * 0.42) return null;
    if (mode === 'dome' && (!hitDomeCut || cumL < 0.5 || maxRho < 0.2)) return null;

    // 按真实弧长等距重采样：固定间距 <=0.05 保证折弦切向与真实 B 夹角余弦 >0.999
    const stepOut = opts.stepOut || 0.05;
    const outN = Math.max(64, Math.min(380, Math.ceil(cumL / stepOut) + 1));
    const out = [];
    let j = 0;
    for (let q = 0; q < outN; q++) {
      const st = cumL * q / (outN - 1);
      while (j < raw.length - 2 && raw[j + 1].s < st) j++;
      const p0 = raw[j], p1 = raw[j + 1];
      const u = Math.max(0, Math.min(1, (st - p0.s) / Math.max(p1.s - p0.s, 1e-9)));
      const aa = p0.a + (p1.a - p0.a) * u, rr = p0.r + (p1.r - p0.r) * u, bb = p0.b + (p1.b - p0.b) * u;
      const lp = canoToLocal(aa, rr, opts.az || 0, cfg.type);
      out.push([lp[0], lp[1], lp[2], bb, aa, rr]);
    }
    return out;
  }

  // 生成 3D 光磁力线数据（全部在磁铁局部坐标系，作为 magnetObj 子物体整体随动）
  function buildLightFieldData(cfg) {
    if (cfg.type === 'array') {
      // 多极阵列无轴对称穹顶：沿同一多极 bLocal 在 3D 空间做「N 极球面种子 + 外空间双向积分」，
      // 生成完整包裹阵列的全空间 N→S 闭合回流光线笼（无 2D 投影、无假经纬环）。
      const poles = Core.arrayPoles(cfg);
      const ds = 0.025, maxSteps = 1600, maxR = 8.5, captureK = 0.55;
      const fullLines = [];

      // 沿 sign·B 做归一化 RK2；停于异号极核捕获域 / 磁场零点 / 远场边界
      function traceDir(x, y, z, sign) {
        const raw = [];
        let s = 0, end = 'steps';
        for (let k = 0; k < maxSteps; k++) {
          const b1 = bLocal(x, y, z, cfg), m1 = Math.hypot(b1.x, b1.y, b1.z);
          if (m1 < 1e-8) { end = 'zero'; break; }
          raw.push([x, y, z, s]);
          const nx = x + sign * b1.x / m1 * ds, ny = y + sign * b1.y / m1 * ds, nz = z + sign * b1.z / m1 * ds;
          const b2 = bLocal(nx, ny, nz, cfg), m2 = Math.hypot(b2.x, b2.y, b2.z);
          if (m2 < 1e-8) { end = 'zero'; break; }
          if ((b1.x * b2.x + b1.y * b2.y + b1.z * b2.z) < 0.2 * m1 * m2) { end = 'turn'; break; }
          x = nx; y = ny; z = nz; s += ds;
          if (Math.hypot(x, y, z) > maxR) { end = 'far'; break; }
          let caught = false;
          for (const q of poles) {
            if (q.q * sign < 0 && Math.hypot(x - q.x, y - q.y, z - q.z) < q.r * captureK) { caught = true; break; }
          }
          if (caught && k > 5) { end = sign > 0 ? 'S' : 'N'; break; }
        }
        return { raw, s, end };
      }
      const addLine = (raw) => {
        if (raw.length < 24) return;
        let mr = 0;
        for (const pt of raw) { const r = Math.hypot(pt[0], pt[1], pt[2]); if (r > mr) mr = r; }
        if (mr > 4.2) return; // 只保留在阵列邻近完整闭合的回流线，避免极少数远逸长弧破坏整体包裹形态
        fullLines.push(raw.filter((_, i) => i % 2 === 0));
      };

      // 1) 每个 N 极球面多方位 × 多仰角种子：从极核出发直达 S 极（局部 N→S 弧 + 中程弧）
      for (const p of poles) {
        if (p.q <= 0) continue;
        for (let j = 0; j < 10; j++) {
          const az = j / 10 * Math.PI * 2;
          for (const el of [0.20, 0.55, 0.95, 1.25]) {
            const rad = p.r * 0.95;
            const x = p.x + Math.cos(az) * rad * Math.cos(el);
            const y = p.y + rad * Math.sin(el);
            const z = p.z + Math.sin(az) * rad * Math.cos(el);
            const f = traceDir(x, y, z, 1);
            if (f.end !== 'S') continue;
            addLine(f.raw);
          }
        }
      }

      // 2) 外空间对称双层球壳种子（严格随阵列 6 重旋转对称）：沿 +B 到 S、沿 −B 到 N，
      //    拼接成穿过外空间的完整 N→S 长回流线，形成与环形磁铁同量级的 3D 全空间包裹穹笼
      for (const Rsh of [2.15, 2.85]) {
        for (const elDeg of [-75, -45, -15, 15, 45, 75]) {
          const ce = elDeg * Math.PI / 180, rr = Rsh * Math.cos(ce), yy = Rsh * Math.sin(ce);
          for (let j = 0; j < 12; j++) {
            const a = j / 12 * Math.PI * 2;
            const x = Math.cos(a) * rr, z = Math.sin(a) * rr;
            const f = traceDir(x, yy, z, 1), b = traceDir(x, yy, z, -1);
            if (f.end !== 'S' || b.end !== 'N') continue;
            const sN = b.s;
            const raw = [];
            for (let k = b.raw.length - 1; k >= 0; k--) {
              const pt = b.raw[k]; raw.push([pt[0], pt[1], pt[2], sN - pt[3]]);
            }
            for (let k = 1; k < f.raw.length; k++) {
              const pt = f.raw[k]; raw.push([pt[0], pt[1], pt[2], sN + pt[3]]);
            }
            addLine(raw);
          }
        }
      }
      return { canopyLines: [], rings: [], fullLines, stats: { az: 0, canopy: 0, rings: 0, full: fullLines.length } };
    }
    const nAz = Math.max(8, Math.min(48, Math.round(cfg.glowAz || 28)));
    const rRim = cfg.glowRim || 3.2;
    const isBar = cfg.type !== 'ring';
    const aN = isBar ? (cfg.half || 1.4) * 0.98 : RING_AXIAL_HALF, R = cfg.R || 1.3;

    // 1) 经纬编织穹顶经线：从 N 极上方穹顶射出的真实三维磁力线簇（含外伞盖与内侧帘幕）
    // bar 壳层解算器：二分反解极角 θ* 使拱线下降支在水平面 aCut 的交点半径精确等于 targetR
    function solveDomeCurve(aCut, targetR) {
      const evalC = (th) => traceMeridian(cfg, th, 'dome', { ds: 0.025, maxSteps: 2400, aFloor: aCut, r0: 0.34, stepOut: 0.04 });
      // 极角 θ 越大轨迹越扁：rc 随 θ 单调递减；c=null 表示 θ 过大过早折返磁体未到截平面，应收窄上界 hi
      let lo = 45, hi = 102, best = null, bestErr = 1e9;
      for (let it = 0; it < 22; it++) {
        const mid = (lo + hi) * 0.5, c = evalC(mid);
        if (!c) { hi = mid; continue; }
        const rc = c[c.length - 1][5], err = Math.abs(rc - targetR);
        if (err < bestErr) { bestErr = err; best = c; }
        if (rc > targetR) lo = mid; else hi = mid;
      }
      return best;
    }
    const refShells = []; // 每项 {curve, kCount}
    const refCanon = [];
    if (isBar) {
      // 三层嵌套扁伞壳：外主伞（全宽 rRim）+ 中层 + 内冠层，层叠同心环与参考图一致
      const aCutCommon = aN - 0.16 * rRim; // 三壳共用同一水平底平面 → 平底伞盖外缘干净无下垂洋葱裙
      const defsS = [
        { aCut: aCutCommon, rT: rRim, k: 14 },
        { aCut: aCutCommon, rT: 0.64 * rRim, k: 9 },
        { aCut: aCutCommon, rT: 0.32 * rRim, k: 6 }
      ];
      for (const d of defsS) {
        const c = solveDomeCurve(d.aCut, d.rT);
        if (c) { refShells.push({ curve: c, kCount: d.k }); refCanon.push(c); }
      }
    } else {
      const aCeil = 0.80 * rRim, aFloor = -0.21 * rRim;
      for (const deg of [-30, -15, 0, 15, 30, 45]) {
        const c = traceMeridian(cfg, deg, 'canopy', { ds: 0.025, maxSteps: 2500, rRim, aCeil, aFloor, r0: 0.2, seedCr: 1.3, stepOut: 0.05 });
        if (c) { refCanon.push(c); refShells.push({ curve: c, kCount: 4 }); }
      }
      for (const sr of [0.4, 0.8, 1.2, 1.6]) {
        const c = traceMeridian(cfg, 0, 'canopy', { ds: 0.025, maxSteps: 2500, rRim, aCeil, aFloor, seedDirect: true, seedA: 0.33, seedR: sr, stepOut: 0.05 });
        if (c) { refCanon.push(c); refShells.push({ curve: c, kCount: 3 }); }
      }
    }
    const canopyLines = [];
    for (const rc of refCanon) {
      // bar 每个壳层额外补充对称半相位子经线使网格更细密（仍严格由真实磁力线绕轴旋转生成）
      const sub = isBar ? 2 : 1;
      for (let subK = 0; subK < sub; subK++) {
        for (let j = 0; j < nAz; j++) {
          const az = (j + subK / sub) / nAz * Math.PI * 2;
          canopyLines.push(rc.map(p => {
            const q = canoToLocal(p[4], p[5], az, cfg.type);
            return [q[0], q[1], q[2], p[3]];
          }));
        }
      }
    }

    // 2) 纬向光环：从代表性主子午线上取点绕轴生成的精确同轴圆环（去重避免多壳层叠圆），与所有经线磁力线正交 90°
    const rings = [];
    const nSeg = Math.max(96, nAz * 4);
    if (refShells.length) {
      const chosen = [];
      const addFromCurve = (rc, kCount, f0, f1) => {
        for (let k = 0; k < kCount; k++) {
          const idxF = (f0 + (k / Math.max(1, kCount - 1)) * (f1 - f0)) * (rc.length - 1);
          const i0 = Math.min(rc.length - 2, Math.max(0, Math.floor(idxF))), u = idxF - i0;
          const aa = rc[i0][4] + (rc[i0 + 1][4] - rc[i0][4]) * u;
          const rr = rc[i0][5] + (rc[i0 + 1][5] - rc[i0][5]) * u;
          const bb = rc[i0][3] + (rc[i0 + 1][3] - rc[i0][3]) * u;
          if (rr < 0.08) continue;
          let dup = false;
          for (const cc of chosen) if (Math.abs(cc[0] - aa) < 0.09 && Math.abs(cc[1] - rr) < 0.09) { dup = true; break; }
          if (dup) continue;
          chosen.push([aa, rr]);
          const loop = [];
          for (let s = 0; s <= nSeg; s++) {
            const lp = canoToLocal(aa, rr, (s % nSeg) / nSeg * Math.PI * 2, cfg.type);
            loop.push([lp[0], lp[1], lp[2], bb]);
          }
          rings.push(loop);
        }
      };
      for (const sh of refShells) addFromCurve(sh.curve, sh.kCount, 0.10, 1.0);
    }

    // 3) 全空间闭合光磁力线束：真实从 N 极出发回到 S 极捕获域的完整三维闭合磁力线笼（无截断断头）
    const fullLines = [];
    if (isBar) {
      const nRefF = 10;
      for (let i = 0; i < nRefF; i++) {
        const th = 58 + (i / (nRefF - 1)) * 58; // 58°~116° 均在视野内完整闭合 N→S
        const base = traceMeridian(cfg, th, 'full', { ds: 0.03, maxSteps: 3000, maxR: 10.5, r0: 0.38, stepOut: 0.05 });
        if (!base) continue;
        for (let j = 0; j < nAz; j++) {
          const az = j / nAz * Math.PI * 2;
          fullLines.push(base.map(p => {
            const q = canoToLocal(p[4], p[5], az, cfg.type);
            return [q[0], q[1], q[2], p[3]];
          }));
        }
      }
    } else {
      const defs = [];
      for (const deg of [-45, -30, -15, 0, 15, 30]) defs.push({ deg, r0: 0.2, cr: R });
      for (const sr of [0.2, 0.4, 0.6]) defs.push({ direct: true, a: 0.33, r: sr });
      for (const d of defs) {
        const base = traceMeridian(cfg, d.deg || 0, 'full', {
          ds: 0.025, maxSteps: 3200, maxR: 10.5, stepOut: 0.05,
          r0: d.r0 !== undefined ? d.r0 : 0.2, seedCr: d.cr,
          seedDirect: !!d.direct, seedA: d.a, seedR: d.r
        });
        if (!base) continue;
        for (let j = 0; j < nAz; j++) {
          const az = j / nAz * Math.PI * 2;
          fullLines.push(base.map(p => {
            const q = canoToLocal(p[4], p[5], az, cfg.type);
            return [q[0], q[1], q[2], p[3]];
          }));
        }
      }
    }
    return { canopyLines, rings, fullLines, stats: { az: nAz, canopy: canopyLines.length, rings: rings.length, full: fullLines.length } };
  }


  return { canoToLocal, bCano, traceMeridian, buildLightFieldData };
});
