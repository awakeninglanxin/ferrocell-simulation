// physics.js —— 磁显影统一物理模型（浏览器与 Node 共用同一源码，单一数据源）
// 物理依据（开源永磁仿真常用软化磁荷模型 / magpylib 等效磁荷思想的软化核）：
//  1) 标势：Φ(r) = Σ_k q_k / sqrt(|r - c_k|² + soft²)
//     - soft = 极核软化半径（对应真实磁极有效面半径，消除点磁荷 1/r 奇异与过强近场）
//     - 条形磁铁：N 极核 +q 位于磁轴 +x 端极面处，S 极核 -q 位于 -x 端极面处
//     - 环形磁铁：磁化沿 +y，上端面圆周 N 核环（24 点均布 +q）、下端面圆周 S 核环（24 点均布 -q）
//  2) 磁场由标势精确解析梯度给出：B = -∇Φ = Σ_k q_k · (r - c_k) / (|r - c_k|² + soft²)^(3/2)
//     ⇒ 磁力线切向严格垂直于 Φ 等势面（Ferrocell 官方：field lines ⟂ iso lines 90°）
//     ⇒ CPU 磁力线与 GPU 显影膜使用完全同一个 PhiLocal / BLocal，零两套公式。
(function (root) {
  'use strict';
  const RING_AXIAL_HALF = 0.25; // 环形磁铁轴向半厚
  const RING_N = 24;            // 环形磁铁每侧核环离散点数
  const ARRAY_MAX = 40;         // GLSL/CPU 共用磁极上限（多极阵列论文图 / 有限体圆柱方块面磁荷）

  // 多磁极阵列局部坐标（论文图：外圈 6 大 + 内圈 6 小；或内圈 4 小）
  // 磁极位于局部 xz 平面，法向沿 +y；径向内外极性相反、周向交替 N/S
  function arrayPoles(cfg) {
    const n = cfg.arrayN === 10 ? 10 : 12;
    const R1 = cfg.arrayOuter || 1.72, rBig = cfg.arrayPoleR || 0.44;
    const R2 = cfg.arrayInnerR || 0.80;
    const q = cfg.M || 2.2, poles = [];
    const magic = Math.PI / 2;
    for (let i = 0; i < 6; i++) {
      const a = magic - i * Math.PI / 3; // 顶→右上→右下→底→左下→左上
      const s = (i % 2 === 0) ? -1 : 1;  // 顶 S、右上 N、右下 S、底 N、左下 S、左上 N
      poles.push({ x: Math.cos(a) * R1, y: 0, z: Math.sin(a) * R1, q: s * q, r: rBig });
    }
    if (n === 12) {
      for (let i = 0; i < 6; i++) {
        const a = magic - i * Math.PI / 3;
        const s = (i % 2 === 0) ? 1 : -1; // 与同径向大极反极性
        poles.push({ x: Math.cos(a) * R2, y: 0, z: Math.sin(a) * R2, q: s * q * 0.72, r: rBig * 0.52 });
      }
    } else {
      for (let i = 0; i < 4; i++) {
        const a = Math.PI / 4 + i * Math.PI / 2;
        const s = (i % 2 === 0) ? 1 : -1;
        poles.push({ x: Math.cos(a) * R2, y: 0, z: Math.sin(a) * R2, q: s * q * 0.72, r: rBig * 0.52 });
      }
    }
    return poles;
  }

  // 有限体圆柱/方块磁铁（Gardi 2021 Fig.4：l=2" w=2" h=1" 方块，dipole view；或圆柱 d=20mm h=25mm）
  // 等效面磁荷离散：均匀磁化 M=(M,0,0) ⇒ 体束缚电荷 ρ_m=−∇·M=0，仅两端面 x=±cylHalf 有 σ_m=±M。
  // 每端面按等面积网格离散为 N 个软化磁荷 q_k=±M/N（软化半径≈网格半距，消除 1/r 奇异），
  // 外部场与 Gardi 原式(2) 的 Magpylib 体偶极网格 Σ_i r_i⁻³[μ̂−3(μ̂·r̂_i)r̂_i] 在连续极限严格等价。
  //   - 圆柱：端面圆盘 1 + 6 + 12 = 19 点（共 38 点）
  //   - 方块：端面矩形 4×4 = 16 点（共 32 点），yz 半宽 cylR、半高 cylH
  function cylPoles(cfg) {
    const half = cfg.cylHalf || 1.27, R = cfg.cylR || 1.0, hy = cfg.cylH || R * 0.5;
    const q = cfg.M || 2.2, shape = cfg.cylShape || 'cube';
    const soft = cfg.soft !== undefined ? cfg.soft : 0.20;
    const pts = [];
    if (shape === 'cylinder') {
      pts.push([0, 0]);
      for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2; pts.push([Math.cos(a) * 0.45 * R, Math.sin(a) * 0.45 * R]); }
      for (let k = 0; k < 12; k++) { const a = k / 12 * Math.PI * 2; pts.push([Math.cos(a) * 0.82 * R, Math.sin(a) * 0.82 * R]); }
    } else {
      for (let iy = 0; iy < 4; iy++) for (let iz = 0; iz < 4; iz++)
        pts.push([((iy + 0.5) / 4 * 2 - 1) * hy, ((iz + 0.5) / 4 * 2 - 1) * R]);
    }
    const qq = q / pts.length, poles = [];
    for (const s of [1, -1]) for (const pt of pts) poles.push({ x: s * half, y: pt[0], z: pt[1], q: s * qq, r: soft });
    return poles;
  }

  function softDefault(cfg) {
    return cfg.soft !== undefined ? cfg.soft : 0.28;
  }

  // 局部坐标标势 Φ（未除 4π，所有显色均经归一化映射，比例不影响等势线位置）
  function phiLocal(x, y, z, cfg) {
    const soft = softDefault(cfg), s2 = soft * soft;
    if (cfg.type === 'array' || cfg.type === 'cyl') {
      let phi = 0;
      const poles = cfg.type === 'cyl' ? cylPoles(cfg) : arrayPoles(cfg);
      for (const p of poles) {
        const dx = x - p.x, dy = y - p.y, dz = z - p.z, sr = p.r * p.r;
        phi += p.q / Math.sqrt(dx * dx + dy * dy + dz * dz + sr);
      }
      return phi;
    }
    if (cfg.type === 'ring') {
      const R = cfg.R || 1.3, q = (cfg.M || 2.2) * (R / 1.3) * 0.22;
      const yN = RING_AXIAL_HALF, yS = -RING_AXIAL_HALF;
      let phi = 0;
      for (let i = 0; i < RING_N; i++) {
        const a = i / RING_N * Math.PI * 2;
        const ca = Math.cos(a) * R, sa = Math.sin(a) * R;
        const dx = x - ca, dz = z - sa;
        const dyN = y - yN, dyS = y - yS;
        phi += q / Math.sqrt(dx * dx + dyN * dyN + dz * dz + s2)
             - q / Math.sqrt(dx * dx + dyS * dyS + dz * dz + s2);
      }
      return phi;
    }
    const half = cfg.half || 1.4, q = cfg.M || 2.2;
    const dxN = x - half * 0.98, dxS = x + half * 0.98;
    return q / Math.sqrt(dxN * dxN + y * y + z * z + s2)
         - q / Math.sqrt(dxS * dxS + y * y + z * z + s2);
  }

  // 精确解析场 B = -∇Φ
  function bLocal(x, y, z, cfg, out) {
    out = out || { x: 0, y: 0, z: 0 };
    const soft = softDefault(cfg), s2 = soft * soft;
    if (cfg.type === 'array' || cfg.type === 'cyl') {
      let bx = 0, by = 0, bz = 0;
      const poles = cfg.type === 'cyl' ? cylPoles(cfg) : arrayPoles(cfg);
      for (const p of poles) {
        const dx = x - p.x, dy = y - p.y, dz = z - p.z, sr = p.r * p.r;
        const L2 = dx * dx + dy * dy + dz * dz + sr;
        const f = p.q / (L2 * Math.sqrt(L2));
        bx += f * dx; by += f * dy; bz += f * dz;
      }
      out.x = bx; out.y = by; out.z = bz;
      return out;
    }
    if (cfg.type === 'ring') {
      const R = cfg.R || 1.3, q = (cfg.M || 2.2) * (R / 1.3) * 0.22;
      let bx = 0, by = 0, bz = 0;
      for (let i = 0; i < RING_N; i++) {
        const a = i / RING_N * Math.PI * 2;
        const dx = x - Math.cos(a) * R, dz = z - Math.sin(a) * R;
        for (let side = 0; side < 2; side++) {
          const c = side === 0 ? RING_AXIAL_HALF : -RING_AXIAL_HALF;
          const s = side === 0 ? q : -q;
          const dy = y - c;
          const L2 = dx * dx + dy * dy + dz * dz + s2;
          const invL3 = s / (L2 * Math.sqrt(L2));
          bx += invL3 * dx; by += invL3 * dy; bz += invL3 * dz;
        }
      }
      out.x = bx; out.y = by; out.z = bz;
      return out;
    }
    const half = cfg.half || 1.4, q = cfg.M || 2.2;
    let bx = 0, by = 0, bz = 0;
    for (let side = 0; side < 2; side++) {
      const cx = side === 0 ? half * 0.98 : -half * 0.98;
      const s = side === 0 ? q : -q;
      const dx = x - cx;
      const L2 = dx * dx + y * y + z * z + s2;
      const invL3 = s / (L2 * Math.sqrt(L2));
      bx += invL3 * dx; by += invL3 * y; bz += invL3 * z;
    }
    out.x = bx; out.y = by; out.z = bz;
    return out;
  }

  // 磁力线种子（局部坐标）：N 极外侧一圈按极角均匀分布 → 经 B 积分全部回到 S
  function seedPoints(cfg) {
    const seeds = [];
    const n = Math.max(6, Math.round(cfg.density || 18));
    if (cfg.type === 'array') {
      // 每个 N 极周围按黄金角发射 3 根种子（与同一多极 bLocal 同源）
      const poles = arrayPoles(cfg);
      for (const p of poles) {
        if (p.q <= 0) continue;
        for (let j = 0; j < 3; j++) {
          const az = j * 2.39996323 + p.x * 3.1;
          const r0 = p.r * 0.85;
          seeds.push({ x: p.x + Math.cos(az) * r0, y: p.y + r0 * 0.55, z: p.z + Math.sin(az) * r0 });
        }
      }
    } else if (cfg.type === 'bar' || cfg.type === 'cyl') {
      // 大极角发射（70°~132°）：从 N 极侧缘向外/略向 S 发射，形成紧凑闭合的扇状拱线
      // （小极角 0°~30° 沿轴正前方射出的线在物理上拱高 >10 倍磁体半长，不在近景视野内）
      const xN = cfg.type === 'cyl' ? (cfg.cylHalf || 1.27) : (cfg.half || 1.4) * 0.98;
      const edge = cfg.type === 'cyl' ? (cfg.cylR || 1.0) * 0.88 : 0.34;
      for (let i = 0; i < n; i++) {
        const u = (i + 0.5) / n;
        const polar = 1.22 + u * 1.08;
        const az = i * 2.39996323;
        const r0 = cfg.type === 'cyl' ? (0.25 + 0.55 * u) * edge : 0.34;
        const dirX = Math.cos(polar), dirY = Math.sin(polar) * Math.cos(az), dirZ = Math.sin(polar) * Math.sin(az);
        seeds.push({
          x: xN + dirX * r0,
          y: dirY * r0,
          z: dirZ * r0
        });
      }
    } else {
      const R = cfg.R || 1.3;
      const halfN = Math.max(4, Math.floor(n / 2));
      for (let i = 0; i < halfN; i++) {
        const a = i / halfN * Math.PI * 2;
        // 内环与外环两组种子（覆盖环形磁铁上下贯通磁路）
        for (const rr of [R - 0.32, R + 0.32]) {
          const rSafe = Math.max(0.12, rr);
          seeds.push({ x: Math.cos(a) * rSafe, y: RING_AXIAL_HALF + 0.06, z: Math.sin(a) * rSafe });
        }
      }
    }
    return seeds;
  }

  // RK2 沿 B 积分（纯局部坐标，随磁铁 Group 整体平移旋转，不重建）
  function traceLines(cfg, maxDist) {
    const maxD = maxDist || 5.6;
    const maxSteps = cfg.steps || 200;
    const ds = 0.055;
    const lines = [];
    for (const sp of seedPoints(cfg)) {
      const pts = [];
      let x = sp.x, y = sp.y, z = sp.z;
      const b1 = { x: 0, y: 0, z: 0 }, b2 = { x: 0, y: 0, z: 0 };
      for (let k = 0; k < maxSteps; k++) {
        bLocal(x, y, z, cfg, b1);
        const m1 = Math.hypot(b1.x, b1.y, b1.z);
        if (m1 < 1e-7) break;
        pts.push({ x, y, z, b: m1 });
        const nx = x + (b1.x / m1) * ds, ny = y + (b1.y / m1) * ds, nz = z + (b1.z / m1) * ds;
        bLocal(nx, ny, nz, cfg, b2);
        const m2 = Math.hypot(b2.x, b2.y, b2.z);
        if (m2 < 1e-7) break;
        x += (b2.x / m2) * ds; y += (b2.y / m2) * ds; z += (b2.z / m2) * ds;
        if (Math.hypot(x, y, z) > maxD) break;
        // 回到磁铁本体内部即停
        if (cfg.type === 'array') {
          let caught = false;
          for (const p of arrayPoles(cfg)) {
            if (p.q < 0 && Math.hypot(x - p.x, y - p.y, z - p.z) < p.r * 0.7) { caught = true; break; }
          }
          if (caught && k > 6) break;
        } else if (cfg.type === 'bar' || cfg.type === 'cyl') {
          const half = cfg.type === 'cyl' ? (cfg.cylHalf || 1.27) : (cfg.half || 1.4);
          const rad = cfg.type === 'cyl' ? (cfg.cylR || 1.0) : 0.31;
          const hy = cfg.type === 'cyl' ? (cfg.cylH || rad * 0.5) : 0.31;
          const inside = cfg.type === 'cyl' && cfg.cylShape === 'cylinder'
            ? (Math.abs(y) < rad && Math.abs(z) < rad) : (Math.abs(y) < hy && Math.abs(z) < rad);
          if (Math.abs(x) < half * 0.94 && inside && k > 6) break;
        } else {
          const rr = Math.hypot(x, z);
          if (Math.abs(y) < RING_AXIAL_HALF * 0.92 && rr > (cfg.R - 0.28) && rr < (cfg.R + 0.28) && k > 6) break;
        }
      }
      if (pts.length >= 8) lines.push(pts);
    }
    return lines;
  }


  // 两极核局部坐标（与 GLSL bipolarZeta 内 nL / sL 严格一致）
  function poleLocalPositions(cfg) {
    if (cfg.type === 'ring') return { n: [0, RING_AXIAL_HALF, 0], s: [0, -RING_AXIAL_HALF, 0] };
    const h = cfg.type === 'cyl' ? (cfg.cylHalf || 1.27) : (cfg.half || 1.4) * 0.98;
    return { n: [h, 0, 0], s: [-h, 0, 0] };
  }

  // 四元数旋转向量 [x,y,z] 并加平移 t（model = {t:[x,y,z], q:[x,y,z,w]}）
  function applyModelVec(v, model) {
    const qx = model.q[0], qy = model.q[1], qz = model.q[2], qw = model.q[3];
    const x = v[0], y = v[1], z = v[2];
    // t = 2 * cross(q_vec, v); r = v + qw*t + cross(q_vec, t)
    const tx = 2 * (qy * z - qz * y), ty = 2 * (qz * x - qx * z), tz = 2 * (qx * y - qy * x);
    return [
      x + qw * tx + (qy * tz - qz * ty) + model.t[0],
      y + qw * ty + (qz * tx - qx * tz) + model.t[1],
      z + qw * tz + (qx * ty - qy * tx) + model.t[2]
    ];
  }
  const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

  // 3D → 2D 双极 ζ 映射的 CPU 同源实现（纯函数，供 Node 断言连续性/无奇异/接缝闭合）
  // 返回 { u, v, psiA, psiB, wBip, zn, zs }，其中 zn/zs 为相对磁中心垂足的平面二维焦点偏移
  function bipolarPlaneSample(worldPt, planeCenter, T1, T2, Nw, model, cfg) {
    const nL = poleLocalPositions(cfg);
    const PN = applyModelVec(nL.n, model), PS = applyModelVec(nL.s, model);
    const mc = [(PN[0] + PS[0]) * 0.5, (PN[1] + PS[1]) * 0.5, (PN[2] + PS[2]) * 0.5];
    const dmc = dot3(sub3(mc, planeCenter), Nw);
    const c0W = [mc[0] - Nw[0] * dmc, mc[1] - Nw[1] * dmc, mc[2] - Nw[2] * dmc];
    const dAx = sub3(PN, PS);
    const dLen = Math.hypot(dAx[0], dAx[1], dAx[2]) || 1e-6;
    const axW = [dAx[0] / dLen, dAx[1] / dLen, dAx[2] / dLen];
    const align = Math.abs(dot3(axW, Nw));
    const wBip = Math.max(0, Math.min(1, 1 - align * align));

    const c0v = sub3(c0W, planeCenter);
    const c0 = [dot3(c0v, T1), dot3(c0v, T2)];
    const zn = [dot3(sub3(PN, c0W), T1), dot3(sub3(PN, c0W), T2)];
    const zs = [dot3(sub3(PS, c0W), T1), dot3(sub3(PS, c0W), T2)];

    const core = Math.max(0.14, softDefault(cfg) * 0.85), core2 = core * core;
    // pRel 相对 uCenterWorld 的平面坐标：直接用 worldPt - planeCenter 投影更一致
    const relW = sub3(worldPt, planeCenter);
    const pRel = [dot3(relW, T1), dot3(relW, T2)];
    const pc = [pRel[0] - c0[0], pRel[1] - c0[1]];
    const dn = [pc[0] - zn[0], pc[1] - zn[1]];
    const ds = [pc[0] - zs[0], pc[1] - zs[1]];
    const rN2 = dn[0] * dn[0] + dn[1] * dn[1] + core2;
    const rS2 = ds[0] * ds[0] + ds[1] * ds[1] + core2;
    const u2D = 0.5 * Math.log(rN2 / rS2);
    const relPN = sub3(PN, planeCenter), relPS = sub3(PS, planeCenter);
    const hN = dot3(relPN, Nw), hS = dot3(relPS, Nw);
    const u3D = 0.5 * Math.log((dn[0]*dn[0] + dn[1]*dn[1] + hN * hN + core2) / (ds[0]*ds[0] + ds[1]*ds[1] + hS * hS + core2));
    const rC2 = pc[0] * pc[0] + pc[1] * pc[1] + core2;
    const rC = Math.sqrt(rC2);
    const dishR = Math.max((cfg.filmSize || 5.2) * 0.5, 0.5);
    const uRad = Math.log(rC / (0.42 * dishR));
    const u = wBip * ((1 - 0.35) * u2D + 0.35 * u3D) + (1 - wBip) * uRad;

    const re1 = dn[0] * ds[0] + dn[1] * ds[1], im1 = dn[1] * ds[0] - dn[0] * ds[1];
    const n1 = Math.max(Math.hypot(re1, im1), 1e-6);
    const ex = wBip * (re1 / n1) + (1 - wBip) * (pc[0] / rC);
    const ey = wBip * (im1 / n1) + (1 - wBip) * (pc[1] / rC);
    const v = Math.atan2(ey, ex);

    const pl = applyModelVecInv(worldPt, model);
    const phi = phiLocal(pl[0], pl[1], pl[2], cfg);
    const mgV = bLocal(pl[0], pl[1], pl[2], cfg);
    const mg = Math.hypot(mgV.x, mgV.y, mgV.z);
    const kU = (cfg.spiralK || 1.85) * 15.0 * (0.88 + 0.24 * (mg / (mg + 2.0)));
    const C = (cfg.fieldTwist !== undefined ? cfg.fieldTwist : 1.0);
    const Cn = Math.floor(C), Cf = C - Cn;
    const arm = Cn * v + Cf * Math.sin(v);
    return { u, v, psiA: kU * u + arm, psiB: kU * u - arm, wBip, zn, zs, phi, mg };
  }

  function applyModelVecInv(p, model) {
    // inverse rotation by conjugate quaternion + inverse translation
    const qx = -model.q[0], qy = -model.q[1], qz = -model.q[2], qw = model.q[3];
    const x = p[0] - model.t[0], y = p[1] - model.t[1], z = p[2] - model.t[2];
    const tx = 2 * (qy * z - qz * y), ty = 2 * (qz * x - qx * z), tz = 2 * (qx * y - qy * x);
    return [
      x + qw * tx + (qy * tz - qz * ty),
      y + qw * ty + (qz * tx - qx * tz),
      z + qw * tz + (qx * ty - qy * tx)
    ];
  }



  // Gardi 原论文式(2)(3) CPU 同源判亮（与 src/shader.js gardiFilaments 逐行对应）
  // 返回值 { s, line, acc, bHatW, Nw }；ledCfg 可含 ledN/ledRadius/ledHeight/scatter
  function gardiSample(worldPt, cameraPos, planeCenter, T1, T2, Nw, model, cfg, ledCfg) {
    const lc = ledCfg || {};
    const nL = Math.max(1, Math.min(48, Math.round(lc.ledN !== undefined ? lc.ledN : 36)));
    const ledR = lc.ledRadius !== undefined ? lc.ledRadius : 3.55;
    const ledH = lc.ledHeight !== undefined ? lc.ledHeight : 0.55;
    const T = lc.scatter !== undefined ? lc.scatter : 0.018;
    const pl = applyModelVecInv(worldPt, model);
    const B = bLocal(pl[0], pl[1], pl[2], cfg);
    const mB = Math.hypot(B.x, B.y, B.z) || 1e-9;
    const bWt = applyModelVec([B.x, B.y, B.z], model);
    const bHatW = [(bWt[0] - model.t[0]) / mB, (bWt[1] - model.t[1]) / mB, (bWt[2] - model.t[2]) / mB];
    const Ru = sub3(cameraPos, worldPt), RuL = Math.hypot(Ru[0], Ru[1], Ru[2]) || 1e-9;
    const ru = [Ru[0] / RuL, Ru[1] / RuL, Ru[2] / RuL];
    let acc = 0, sMain = 0, lineMain = 0;
    for (let i = 0; i < nL; i++) {
      const a = i / nL * Math.PI * 2;
      const Lpos = [
        planeCenter[0] + (T1[0] * Math.cos(a) + T2[0] * Math.sin(a)) * ledR + Nw[0] * ledH,
        planeCenter[1] + (T1[1] * Math.cos(a) + T2[1] * Math.sin(a)) * ledR + Nw[1] * ledH,
        planeCenter[2] + (T1[2] * Math.cos(a) + T2[2] * Math.sin(a)) * ledR + Nw[2] * ledH
      ];
      const Iu = sub3(worldPt, Lpos), IuL = Math.hypot(Iu[0], Iu[1], Iu[2]) || 1e-9;
      const iu = [Iu[0] / IuL, Iu[1] / IuL, Iu[2] / IuL];
      const Nn = sub3(ru, iu), nl = Math.max(Math.hypot(Nn[0], Nn[1], Nn[2]), 1e-5);
      const s = dot3(bHatW, Nn) / nl;
      const line = Math.exp(-(s * s) / (T * T));
      const d2 = Iu[0] * Iu[0] + Iu[1] * Iu[1] + Iu[2] * Iu[2];
      const att = (ledR * ledR * 1.35) / (d2 + ledR * ledR * 0.40);
      acc += line * att;
      if (i === 0) { sMain = s; lineMain = line; }
    }
    return { s: sMain, line: lineMain, acc: acc / Math.max(nL, 6), bHatW, Nw };
  }

  const API = { RING_AXIAL_HALF, RING_N, ARRAY_MAX, arrayPoles, cylPoles, phiLocal, bLocal, seedPoints, traceLines, poleLocalPositions, applyModelVec, bipolarPlaneSample, gardiSample };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  root.Physics = API;
})(typeof window !== 'undefined' ? window : globalThis);
