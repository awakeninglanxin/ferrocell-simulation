// 临时原型：同一 gardiSample 判据下比较点磁荷条形 vs 有限柱/方块面磁荷的俯视 Fig.4 图样
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const P = require('D:/AAA我的文件/磁显影仿真_Ferrocell/src/physics.js');

function cylPoles(cfg) {
  const half = cfg.cylHalf || 1.27, R = cfg.cylR || 1.0, hy = cfg.cylH || R * 0.5;
  const q = cfg.M || 2.2, shape = cfg.cylShape || 'cube';
  const soft = cfg.soft || 0.18, poles = [];
  let pts = [];
  if (shape === 'cylinder') {
    pts.push([0, 0]);
    for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2; pts.push([Math.cos(a) * 0.45 * R, Math.sin(a) * 0.45 * R]); }
    for (let k = 0; k < 12; k++) { const a = k / 12 * Math.PI * 2; pts.push([Math.cos(a) * 0.82 * R, Math.sin(a) * 0.82 * R]); }
  } else {
    for (let iy = 0; iy < 4; iy++) for (let iz = 0; iz < 4; iz++)
      pts.push([((iy + 0.5) / 4 * 2 - 1) * hy, ((iz + 0.5) / 4 * 2 - 1) * R]);
  }
  const qq = q / pts.length;
  for (const s of [1, -1]) for (const [y, z] of pts)
    poles.push({ x: s * half, y, z, q: s * qq, r: soft });
  return poles;
}
P.cylPoles = cylPoles;
const origB = P.bLocal;
P.bLocal = function (x, y, z, cfg, out) {
  if (cfg.type === 'cyl') {
    out = out || { x: 0, y: 0, z: 0 };
    let bx = 0, by = 0, bz = 0;
    for (const p of cylPoles(cfg)) {
      const dx = x - p.x, dy = y - p.y, dz = z - p.z, sr = p.r * p.r;
      const L2 = dx * dx + dy * dy + dz * dz + sr;
      const f = p.q / (L2 * Math.sqrt(L2));
      bx += f * dx; by += f * dy; bz += f * dz;
    }
    out.x = bx; out.y = by; out.z = bz; return out;
  }
  return origB(x, y, z, cfg, out);
};

const N = 220, R = 2.6, plateY = 1.05;
const cameraPos = [0, 6.2, 0.02], planeCenter = [0, plateY, 0];
const Nw = [0, 1, 0], T1 = [0, 0, -1], T2 = [-1, 0, 0];
const model = { t: [0, 0, 0], q: [0, 0, 0, 1] };
const lc = { ledN: 36, ledRadius: 2.62, ledHeight: 0.32, scatter: 0.022 };

function render(cfg, name) {
  const buf = Buffer.alloc(N * N * 3);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const u = (i / (N - 1) * 2 - 1) * R, v = (1 - j / (N - 1) * 2) * R;
    // 俯视：屏幕右 = 世界 +x（N 在右），屏幕上 = 世界 +z
    const p = [u, plateY, v];
    const acc = P.gardiSample(p, cameraPos, planeCenter, T1, T2, Nw, model, cfg, lc).acc;
    const E = acc * 5.0 * 1.15;
    const lit = [1 - Math.exp(-E * 1.2), 1 - Math.exp(-E * 0.88), 1 - Math.exp(-E * 0.45)];
    const base = [0.18, 0.11, 0.08];
    const r = Math.hypot(u, v) / R;
    const px = r > 0.98 ? 0.9 : 0;
    const k = (j * N + i) * 3;
    buf[k] = Math.min(255, Math.round((base[0] + lit[0] * 0.95 + px) * 255));
    buf[k + 1] = Math.min(255, Math.round((base[1] + lit[1] * 0.82 + px) * 255));
    buf[k + 2] = Math.min(255, Math.round((base[2] + lit[2] * 0.55 + px) * 255));
  }
  fs.writeFileSync(`D:/AAA我的文件/磁显影仿真_Ferrocell/_shots/_${name}.ppm`, Buffer.concat([Buffer.from(`P6\n${N} ${N}\n255\n`), buf]));
  console.log('wrote', name);
}

render({ type: 'bar', half: 1.27, M: 2.2, soft: 0.28 }, 'fig4_bar');
render({ type: 'cyl', cylShape: 'cube', cylHalf: 1.27, cylR: 1.27, cylH: 0.635, M: 2.2, soft: 0.20 }, 'fig4_cube');
render({ type: 'cyl', cylShape: 'cylinder', cylHalf: 1.27, cylR: 0.90, M: 2.2, soft: 0.20 }, 'fig4_cylinder');
