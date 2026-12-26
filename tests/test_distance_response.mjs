// test_distance_response.mjs —— 实证「磁铁离显影切面距离」变化时图纹是否真实自动变化（A2 / A14 / A18）
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const SHOTS = path.join(ROOT, '_shots');
fs.mkdirSync(SHOTS, { recursive: true });

const chromePath = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe'
].find(p => fs.existsSync(p));
const port = 19200 + Math.floor(Math.random() * 500);
const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'ferro-dist-'));
const proc = spawn(chromePath, [
  '--headless=new', '--no-first-run', '--no-default-browser-check', '--no-sandbox',
  '--enable-unsafe-swiftshader', '--use-angle=swiftshader',
  '--window-size=1440,900', '--user-data-dir=' + prof, '--remote-debugging-port=' + port, 'about:blank'
], { stdio: 'ignore' });

const sleep = ms => new Promise(r => setTimeout(r, ms));
let target = null;
for (let i = 0; i < 60; i++) {
  try { target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(t => t.type === 'page'); if (target) break; } catch (_) {}
  await sleep(250);
}
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r));
let seq = 0; const pend = new Map();
const consoleErrs = [];
ws.addEventListener('message', ev => {
  const m = JSON.parse(ev.data);
  if (m.id && pend.has(m.id)) { pend.get(m.id)(m.result || m.error); pend.delete(m.id); }
  else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
    consoleErrs.push(m.params.args.map(a => a.value || a.description || '').join(' ').slice(0, 200));
  }
});
const send = (method, params = {}) => new Promise(r => { const id = ++seq; pend.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
const evaluate = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails || r.error) throw new Error('EVAL_FAIL: ' + JSON.stringify(r.exceptionDetails || r.error).slice(0, 500));
  return r.result?.value;
};

await send('Runtime.enable'); await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url: 'file:///' + path.join(ROOT, '磁显影仿真_桌面版.html').replace(/\\/g, '/') });
for (let i = 0; i < 60; i++) { if (await evaluate('!!window.__ready')) break; await sleep(250); }
await sleep(600);

// 在浏览器里重绘当前帧并采样像素统计（2D 画布 drawImage 直读，无外部依赖）
await evaluate(`window.__measure = function(){
  const V = window.__app.V;
  V.applyFilm();
  V.controls.update();
  V.renderer.render(V.scene, V.camera);
  const glc = document.querySelector('#app canvas');
  const W = 480, H = 480;
  let c2 = window.__c2;
  if (!c2) { c2 = window.__c2 = document.createElement('canvas'); c2.width = W; c2.height = H; }
  const ctx = c2.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(glc, 0, 0, W, H);
  const d = ctx.getImageData(0, 0, W, H).data;
  // 膜心磁场强度（JS Physics 与 GPU 同源公式）
  const wp = new THREE.Vector3(); V.activeFilm.getWorldPosition(wp);
  const lp = wp.clone().applyMatrix4(new THREE.Matrix4().copy(V.magnetObj.matrixWorld).invert());
  const bv = Physics.bLocal(lp.x, lp.y, lp.z, V.cfg);
  const bmag = Math.sqrt(bv.x*bv.x + bv.y*bv.y + bv.z*bv.z);
  // 膜中心投影到 NDC（验证相机跟随，不跑出视口）
  const ndc = wp.clone().project(V.camera);
  // 亮纹质心半径与亮度分布（相对暗底提亮像素）
  let sumW = 0, sumR = 0, sumLum = 0;
  const arr = new Array(d.length / 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y*W+x)*4;
    const lum = (d[i]+d[i+1]+d[i+2])/3;
    arr[y*W+x] = [d[i], d[i+1], d[i+2]];
    const r = Math.hypot(x-W/2, y-H/2);
    const w = Math.max(0, lum - 100);
    sumW += w; sumR += w*r; sumLum += lum;
  }
  window.__prevArr = window.__prevArr || null;
  let changed = 0, rms = 0;
  if (window.__prevArr) {
    const p = window.__prevArr;
    for (let k = 0; k < arr.length; k++) {
      const dd = Math.abs(arr[k][0]-p[k][0]) + Math.abs(arr[k][1]-p[k][1]) + Math.abs(arr[k][2]-p[k][2]);
      if (dd > 24) changed++;
      rms += dd*dd;
    }
    changed /= arr.length;
    rms = Math.sqrt(rms/arr.length/3);
  }
  window.__prevArr = arr;
  return { meanRGB: [0,1,2].map(ch => +(arr.reduce((s,a)=>s+a[ch],0)/arr.length).toFixed(2)),
           bCenter: +bmag.toFixed(4), ndcX: +ndc.x.toFixed(4), ndcY: +ndc.y.toFixed(4),
           centroidR: +(sumR/Math.max(sumW,1e-6)).toFixed(2), changedFrac: +changed.toFixed(4), rmsDiff: +rms.toFixed(2) };
}; true`);

const results = [];
let pass = 0, fail = 0;
const check = (ok, label, extra) => { if (ok) pass++; else fail++; results.push((ok ? 'PASS ' : 'FAIL ') + label + (extra !== undefined ? ' (' + JSON.stringify(extra) + ')' : '')); };

// 场景 A：N 极贴面（默认显影模型）
await evaluate(`(()=>{const A=window.__app; A.applyParam('type','bar'); A.applyParam('colorMode',0); A.applyParam('placeMode','north'); A.applyParam('ledPalette',0); A.applyParam('gap',0.05); A.setView('north'); return true;})()`);
await sleep(500);
const northGaps = [0.05, 0.17, 0.40, 0.90];
const nRes = [];
for (let i = 0; i < northGaps.length; i++) {
  await evaluate(`window.__app.applyParam('gap', ${northGaps[i]}); true`);
  await sleep(350);
  const m = await evaluate(`window.__measure()`);
  nRes.push(m);
  if (i > 0) {
    check(m.changedFrac > 0.12 && m.rmsDiff > 8, `N极贴面 gap ${northGaps[i-1]}→${northGaps[i]} 图纹显著自动变化`, { changedFrac: m.changedFrac, rmsDiff: m.rmsDiff });
  }
  check(Math.abs(m.ndcX) < 0.12 && Math.abs(m.ndcY) < 0.12, `N极贴面 gap=${northGaps[i]} 显影膜仍在视口中心（相机刚性跟随）`, { ndcX: m.ndcX, ndcY: m.ndcY });
  const b64 = await evaluate(`document.querySelector('#app canvas').toDataURL('image/png').split(',')[1]`);
  fs.writeFileSync(path.join(SHOTS, `dist_north_gap_${String(northGaps[i]).replace('.','_')}.png`), Buffer.from(b64, 'base64'));
}
// 物理说明：软磁荷核峰值出现在距 N 核 soft/√2≈0.198 处（N 核在 x=0.98*half，膜面在 x=half+gap ⇒ 峰值约在 gap≈0.17）。
// 因此 gap=0.05→0.17 处于软核内部上升段（场强反而增大），越过峰值半径后才进入远场单调下降段。
check(nRes[1].bCenter > nRes[0].bCenter, `软核内部物理效应验证：gap 0.05→0.17 越近软核峰值面 |B| 上升（${nRes[0].bCenter}→${nRes[1].bCenter}）`);
for (const g of [0.22, 0.40, 0.70, 1.10]) {
  await evaluate(`window.__app.applyParam('gap', ${g}); true`);
  await sleep(250);
  const m = await evaluate(`window.__measure()`);
  if (globalThis.__prevMonoB !== undefined) {
    check(m.bCenter < globalThis.__prevMonoB, `越过软核峰值后 gap=${g} 场强随距离单调下降 |B|: ${globalThis.__prevMonoB} → ${m.bCenter}`);
  }
  globalThis.__prevMonoB = m.bCenter;
}

// 场景 B：培养皿液层 plateY（磁铁固定、液层切面高度改变离磁铁远近）
await evaluate(`(()=>{const A=window.__app; A.applyParam('placeMode','dish'); A.applyParam('colorMode',0); A.setView('iso'); A.applyParam('plateY',-2.0); return true;})()`);
await sleep(600);
const dishYs = [-2.0, -1.4, -0.95, -0.5];
const dRes = [];
for (let i = 0; i < dishYs.length; i++) {
  await evaluate(`window.__app.applyParam('plateY', ${dishYs[i]}); true`);
  await sleep(350);
  const m = await evaluate(`window.__measure()`);
  dRes.push(m);
  if (i > 0) {
    check(m.changedFrac > 0.10 && m.rmsDiff > 8, `培养皿液层 plateY ${dishYs[i-1]}→${dishYs[i]} 图纹显著自动变化`, { changedFrac: m.changedFrac, rmsDiff: m.rmsDiff });
  }
  check(Math.abs(m.ndcX) < 0.15 && Math.abs(m.ndcY) < 0.15, `培养皿液层 plateY=${dishYs[i]} 膜中心仍在视口中心`, { ndcX: m.ndcX, ndcY: m.ndcY });
  const b64 = await evaluate(`document.querySelector('#app canvas').toDataURL('image/png').split(',')[1]`);
  fs.writeFileSync(path.join(SHOTS, `dist_dish_y_${String(Math.abs(dishYs[i])).replace('.','_')}.png`), Buffer.from(b64, 'base64'));
}
for (let i = 1; i < dRes.length; i++) {
  check(dRes[i].bCenter > dRes[i-1].bCenter, `培养皿越靠近磁铁场强单调上升 |B|: ${dRes[i-1].bCenter} → ${dRes[i].bCenter}`);
}

// 场景 C：液层固定 plateY=-1.6 完全不动，直接上下移动磁铁（改变磁铁到培养皿切面的距离），固定相机观察
await evaluate(`(()=>{const A=window.__app; A.applyParam('plateY',-1.6); const v=A.V; v.pose.pos.set(0,0.4,0); v.magnetObj.position.set(0,0.4,0); v.applyFilm(); return true;})()`);
await sleep(400);
const magYs = [0.4, 0.0, -0.4, -0.8];
const mRes = [];
for (let i = 0; i < magYs.length; i++) {
  await evaluate(`(()=>{const v=window.__app.V; v.pose.pos.set(0, ${magYs[i]}, 0); v.magnetObj.position.set(0, ${magYs[i]}, 0); v.applyFilm(); return true;})()`);
  await sleep(350);
  const m = await evaluate(`window.__measure()`);
  mRes.push(m);
  if (i > 0) {
    check(m.changedFrac > 0.10 && m.rmsDiff > 8, `固定液层、磁铁高度 ${magYs[i-1]}→${magYs[i]}（距离 ${(-1.6-magYs[i-1]).toFixed(2)}→${(-1.6-magYs[i]).toFixed(2)}）图纹自动变化`, { changedFrac: m.changedFrac, rmsDiff: m.rmsDiff });
  }
  check(Math.abs(m.ndcX) < 0.15 && Math.abs(m.ndcY) < 0.15, `磁铁移动时液层中心画面位置不变（plateY 固定、相机未动）`, { ndcX: m.ndcX, ndcY: m.ndcY });
  const b64 = await evaluate(`document.querySelector('#app canvas').toDataURL('image/png').split(',')[1]`);
  fs.writeFileSync(path.join(SHOTS, `dist_mag_y_${magYs[i] < 0 ? 'm' : ''}${String(Math.abs(magYs[i])).replace('.','_')}.png`), Buffer.from(b64, 'base64'));
}
for (let i = 1; i < mRes.length; i++) {
  check(mRes[i].bCenter > mRes[i-1].bCenter, `磁铁靠近液层时液层膜心场强单调上升 |B|: ${mRes[i-1].bCenter} → ${mRes[i].bCenter}`);
}

check(consoleErrs.length === 0, '全程 0 console.error（无 GLSL 编译错误）', consoleErrs.slice(0, 3));
results.push(`\n数据明细 north: ${JSON.stringify(nRes)}`);
results.push(`数据明细 dish: ${JSON.stringify(dRes)}`);
results.push(`数据明细 magnetY(固定plateY=-1.6): ${JSON.stringify(mRes)}`);
results.push(`\nSUMMARY: passed=${pass} failed=${fail}`);
fs.writeFileSync(path.join(__dirname, 'distance_report.txt'), results.join('\n'), 'utf-8');
console.log(results.join('\n'));

try { ws.close(); } catch (_) {}
try { proc.kill(); } catch (_) {}
setTimeout(() => { try { fs.rmSync(prof, { recursive: true, force: true }); } catch (_) {} process.exit(fail ? 1 : 0); }, 300).unref();
process.exit(fail ? 1 : 0);
