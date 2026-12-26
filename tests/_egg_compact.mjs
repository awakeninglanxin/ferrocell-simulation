import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const P = require('D:/AAA我的文件/磁显影仿真_Ferrocell/src/physics.js');
const model = { t: [0, 0, 0], q: [0, 0, 0, 1] };
const Nw = [1, 0, 0], T1 = [0, 0, 1], T2 = [0, -1, 0], C = [1.56, 0, 0];
function gardiUpper(p, N = 80) {
  const { R, h, half, soft, dScale } = p;
  const cfg = { type: 'bar', half, M: 2.2, R: 1.3, soft };
  const Dcam = 2.6 / Math.tan(24 * Math.PI / 180) * 1.14 * dScale, cam = [C[0] + Dcam, 0, 0];
  const sVal = (u, v) => P.gardiSample([C[0] + u*T1[0] + v*T2[0], C[1] + u*T1[1] + v*T2[1], C[2] + u*T1[2] + v*T2[2]],
    cam, C, T1, T2, Nw, model, cfg, { ledN: 1, ledRadius: R, ledHeight: h, scatter: 0.018 }).s;
  const pts = [];
  for (let k = 0; k < N; k++) {
    const th = k / N * Math.PI, ca = Math.cos(th), sa = Math.sin(th);
    let lo = 1e-3, hi = 6.0, slo = sVal(lo*ca, lo*sa);
    if (slo * sVal(hi*ca, hi*sa) > 0) return null;
    for (let it = 0; it < 55; it++) { const m = (lo+hi)/2, sm = sVal(m*ca, m*sa); if (sm*slo<=0) hi=m; else {lo=m; slo=sm;} }
    const r = (lo+hi)/2; pts.push([r*ca, r*sa]);
  }
  return pts;
}
function schUpper(kE, N = 80) {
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
    pts.push([t, v>0 ? Math.sqrt(v) : 0]);
  }
  return pts; // 左钝右尖
}
function norm(pts, x0, y0, W) {
  const xs = pts.map(p=>p[0]), umax=Math.max(...xs), umin=Math.min(...xs), L=umax-umin;
  // 统一长轴 W=330，尖端朝右
  const sc = W/L;
  return pts.map(([u,v]) => [+(x0 + (u-umin)*sc).toFixed(1), +(y0 - v*sc).toFixed(1)]);
}
const sets = {
  g355: norm(gardiUpper({R:3.55,h:0.55,half:1.4,soft:0.28,dScale:1}), 100, 150, 330),
  s172: norm(schUpper(1.720), 100, 150, 330),
  sGold: norm(schUpper(1.937087), 100, 150, 330),
  gFit: norm(gardiUpper({R:4.463,h:0.15,half:1.04,soft:0.621,dScale:0.7}), 100, 150, 330)
};
for (const [k,v] of Object.entries(sets)) console.log(k, JSON.stringify(v));
