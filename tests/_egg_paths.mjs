import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const P = require('D:/AAA我的文件/磁显影仿真_Ferrocell/src/physics.js');
const model = { t: [0, 0, 0], q: [0, 0, 0, 1] };
const Nw = [1, 0, 0], T1 = [0, 0, 1], T2 = [0, -1, 0], C = [1.56, 0, 0];

function gardiPts(p, N = 90) {
  const { R, h, half, soft, dScale } = p;
  const cfg = { type: 'bar', half, M: 2.2, R: 1.3, soft };
  const Dcam = 2.6 / Math.tan(24 * Math.PI / 180) * 1.14 * dScale, cam = [C[0] + Dcam, 0, 0];
  const sVal = (u, v) => P.gardiSample([C[0] + u*T1[0] + v*T2[0], C[1] + u*T1[1] + v*T2[1], C[2] + u*T1[2] + v*T2[2]],
    cam, C, T1, T2, Nw, model, cfg, { ledN: 1, ledRadius: R, ledHeight: h, scatter: 0.018 }).s;
  const pts = [];
  for (let k = 0; k < N; k++) {
    const th = k / N * Math.PI * 2, ca = Math.cos(th), sa = Math.sin(th);
    let lo = 1e-3, hi = 6.0, slo = sVal(lo*ca, lo*sa);
    if (slo * sVal(hi*ca, hi*sa) > 0) return null;
    for (let it = 0; it < 60; it++) { const m = (lo+hi)/2, sm = sVal(m*ca, m*sa); if (sm*slo<=0) hi=m; else {lo=m; slo=sm;} }
    const r = (lo+hi)/2; pts.push([r*ca, r*sa]);
  }
  return pts;
}
function schPts(kE, N = 150) {
  const z0 = (1 + kE*kE)/(1 + kE), al = Math.atan(kE*(kE-1)/(kE+1));
  const sa = Math.sin(al), ca = Math.cos(al), A2 = ca*sa, B2 = -ca*z0;
  const roots = [];
  for (const c of [1,-1]) { const d = B2*B2 - 4*A2*c; if (d>=0) roots.push((-B2+Math.sqrt(d))/(2*A2), (-B2-Math.sqrt(d))/(2*A2)); }
  roots.sort((a,b)=>a-b);
  let zl=null, zh=null;
  for (let i=0;i<roots.length-1;i++) if (roots[i]<=0 && roots[i+1]>=0) { zl=roots[i]; zh=roots[i+1]; break; }
  const pts=[];
  for (let i=0;i<=N;i++){
    const t = zl+(zh-zl)*i/N, d = z0-t*sa, v = 1/(d*d) - (t*ca)*(t*ca);
    const hw = v>0 ? Math.sqrt(v) : 0;
    pts.push([t, hw]);
  }
  // 判断尖端在右还是左：半宽小的一端为尖端
  if (pts[0][1] < pts[N][1]) pts.reverse();
  return pts;
}
function toPath(pts, ox, oy, W, H) {
  // 归一化长轴到 W，高度按同比例；长轴水平，尖端朝右
  const xs = pts.map(p=>p[0]), umax = Math.max(...xs), umin = Math.min(...xs), L = umax-umin;
  const sc = W / L;
  const x0 = ox + (W - L*sc)/2;
  const upper = pts.map(([u,v]) => [x0 + (u-umin)*sc, oy - v*sc]);
  const lower = pts.slice().reverse().map(([u,v]) => [x0 + (u-umin)*sc, oy + v*sc]);
  const all = upper.concat(lower);
  return 'M ' + all.map(([x,y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join(' L ') + ' Z';
}
const out = {};
out.gardi355 = toPath(gardiPts({R:3.55,h:0.55,half:1.4,soft:0.28,dScale:1}), 100, 150, 330);
out.schFit = toPath(schPts(1.720), 100, 150, 330);
out.schGold = toPath(schPts(1.937087), 100, 150, 330);
out.gardiFit = toPath(gardiPts({R:4.463,h:0.15,half:1.04,soft:0.621,dScale:0.7}), 100, 150, 330);
for (const [k,v] of Object.entries(out)) console.log(k, v.length, v.slice(0,120), '...', v.slice(-60));
