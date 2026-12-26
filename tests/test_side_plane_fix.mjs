// test_side_plane_fix.mjs —— 老师反馈的「水平 N/S 磁铁 + 培养皿水平切面」图纹错误修复专项验收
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
const port = 19600 + Math.floor(Math.random() * 400);
const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'ferro-side-'));
const logFd = fs.openSync(path.join(__dirname, 'side_qa_chrome.log'), 'w');
const proc = spawn(chromePath, [
  '--headless=new', '--no-first-run', '--no-default-browser-check', '--no-sandbox',
  '--enable-unsafe-swiftshader', '--use-angle=swiftshader',
  '--window-size=1440,900', '--user-data-dir=' + prof, '--remote-debugging-port=' + port, 'about:blank'
], { stdio: ['ignore', logFd, logFd] });

const sleep = ms => new Promise(r => setTimeout(r, ms));
let target = null;
for (let i = 0; i < 60; i++) {
  try { target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(t => t.type === 'page'); if (target) break; } catch (_) {}
  await sleep(250);
}
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r));
let seq = 0; const pend = new Map();
const consoleErrs = [], pageErrs = [];
ws.addEventListener('message', ev => {
  const m = JSON.parse(ev.data);
  if (m.id && pend.has(m.id)) { pend.get(m.id)(m.result || m.error); pend.delete(m.id); }
  else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
    consoleErrs.push(m.params.args.map(a => a.value || a.description || '').join(' ').slice(0, 300));
  } else if (m.method === 'Runtime.exceptionThrown') {
    pageErrs.push(JSON.stringify(m.params.exceptionDetails).slice(0, 300));
  }
});
const send = (method, params = {}) => new Promise(r => { const id = ++seq; pend.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
const evaluate = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails || r.error) throw new Error('EVAL_FAIL: ' + JSON.stringify(r.exceptionDetails || r.error).slice(0, 600));
  return r.result?.value;
};

await send('Runtime.enable'); await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url: 'file:///' + path.join(ROOT, '磁显影仿真_桌面版.html').replace(/\\/g, '/') });
for (let i = 0; i < 60; i++) { if (await evaluate('!!window.__ready')) break; await sleep(250); }
await sleep(700);

// 像素比较辅助（480×480 降采样，非暗背景区域比较；排除磁铁块遮挡）
await evaluate(`window.__grab = function(){
  const V = window.__app.V;
  V.applyFilm();
  V.renderer.render(V.scene, V.camera);
  const glc = document.querySelector('#app canvas');
  const W = 480, H = 480;
  let c2 = window.__c2;
  if (!c2) { c2 = window.__c2 = document.createElement('canvas'); c2.width = W; c2.height = H; }
  const ctx = c2.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(glc, 0, 0, W, H);
  return Array.from(ctx.getImageData(0, 0, W, H).data);
};
window.__diffGrab = function(a, b){
  let ch = 0, sq = 0, n = 0;
  for (let i = 0; i < a.length; i += 4) {
    // 排除深色背景像素（r<35,g<35,b<45）
    if (a[i] < 35 && a[i+1] < 35 && b[i] < 35 && b[i+1] < 35) continue;
    n++;
    const d = Math.abs(a[i]-b[i]) + Math.abs(a[i+1]-b[i+1]) + Math.abs(a[i+2]-b[i+2]);
    if (d > 36) ch++;
    sq += (d*d)/3;
  }
  return { frac: n ? ch/n : 0, rms: n ? Math.sqrt(sq/n) : 0, nPix: n };
}; true`);

const results = [];
let pass = 0, fail = 0;
const check = (ok, label, extra) => { if (ok) pass++; else fail++; results.push((ok ? 'PASS ' : 'FAIL ') + label + (extra !== undefined ? ' (' + JSON.stringify(extra) + ')' : '')); };

async function grabDiff(prev, jsBefore) {
  if (jsBefore) await evaluate(jsBefore);
  await sleep(220);
  const a = prev ? prev.arr : null;
  const b = await evaluate('window.__grab()');
  const d = a ? await evaluate(`window.__diffGrab(${JSON.stringify(a)}, ${JSON.stringify(b)})`) : null;
  return { arr: b, d };
}

async function shotFull(name) {
  const r = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(SHOTS, name), Buffer.from(r.data, 'base64'));
}
async function shotCanvas(name) {
  const b64 = await evaluate(`document.querySelector('#app canvas').toDataURL('image/png').split(',')[1]`);
  fs.writeFileSync(path.join(SHOTS, name), Buffer.from(b64, 'base64'));
}

// 1. 用户图1原场景：条形横放 (tiltDeg=0, y=0)，培养皿 plateY=-0.95，斜视 iso，模式0
await evaluate(`(()=>{const A=window.__app;
  A.applyParam('type','bar'); A.applyParam('placeMode','dish'); A.applyParam('colorMode',0);
  A.applyParam('tiltDeg',0); A.applyParam('plateY',-0.95); A.applyParam('ledPalette',0);
  A.V.pose.pos.set(0,0,0); A.V.magnetObj.position.set(0,0,0);
  A.setView('iso'); return true;})()`);
await sleep(500);
const progState = await evaluate(`(()=>{
  const V = window.__app.V, gl = V.renderer.getContext();
  const progs = V.renderer.info.programs.map(p => ({ name: p.name, ok: p.diagnostics ? p.diagnostics.runnable : true }));
  return { allOk: progs.every(p => p.ok), progs, filmVis: V.activeFilm.visible, filmMatOk: V.filmMat.program ? undefined : undefined };
})()`);
check(progState.allOk && progState.filmVis, 'WebGL 着色程序链接可运行且显影膜可见（A18① 硬判据）', progState.progs);
const s1 = await grabDiff(null);
check(s1.arr && s1.arr.length > 0, '用户原场景 plateY=-0.95 横放条形渲染成功');
await shotFull('fix_s1_dish_user_mix_full.png');
await shotCanvas('fix_s1_dish_user_mix_canvas.png');

// 正对液层俯视（纯公式模式 4，与参考图3直接同视角对比双焦点纹理）
await evaluate(`(()=>{const A=window.__app, V=A.V;
  A.applyParam('colorMode',4);
  const C = new THREE.Vector3(); V.activeFilm.getWorldPosition(C);
  V.controls.target.copy(C);
  V.camera.up.set(0,0,-1);
  V.camera.position.set(C.x, C.y + 7.2, C.z + 0.01);
  V.camera.lookAt(C); V.controls.syncFromCamera();
  V.renderer.render(V.scene,V.camera); return true;})()`);
await sleep(300);
await shotCanvas('fix_s1_topdown_pure_zeta.png');
// 正对俯视也截 mode 0（含 Gardi 光丝）
await evaluate(`(()=>{window.__app.applyParam('colorMode',0); return true;})()`);
await sleep(250);
await shotCanvas('fix_s1_topdown_mix.png');

// 2. 正对俯视下检验「双涡核确实存在且分居 N、S 正下方」：在切平面网格上计算纯公式亮度场找左右两个亮核团
const fociCheck = await evaluate(`(()=>{
  const V = window.__app.V, c = V.cfg;
  // 用与 shader 同源的 Physics.bipolarPlaneSample 在皿面上采样亮纹能量密度
  const ctr = V.activeFilm.getWorldPosition(new THREE.Vector3());
  const T1 = new THREE.Vector3(1,0,0), T2 = new THREE.Vector3(0,0,1), N = new THREE.Vector3(0,1,0);
  const model = { t: V.pose.pos.toArray(), q: [V.pose.quat.x, V.pose.quat.y, V.pose.quat.z, V.pose.quat.w] };
  // 统计左右两半区 (x>0.3 与 x<-0.3) 高亮峰值质心 x 坐标
  let sumRx=0, wR=0, sumLx=0, wL=0;
  for (let ix=-40; ix<=40; ix++) for (let iz=-40; iz<=40; iz++) {
    const x = ix*0.06, z = iz*0.06;
    if (Math.hypot(x,z) > 2.3) continue;
    const s = Physics.bipolarPlaneSample([x,-0.95,z], [ctr.x,ctr.y,ctr.z], T1.toArray(), T2.toArray(), N.toArray(), model, c);
    // 亮丝近似：cos(psiA) 与 cos(psiB) 峰值
    const bright = Math.pow(Math.max(0, Math.cos(s.psiA)), 8) + Math.pow(Math.max(0, Math.cos(s.psiB)), 8);
    if (x > 0.3) { sumRx += bright*x; wR += bright; }
    if (x < -0.3) { sumLx += bright*x; wL += bright; }
  }
  const cxR = sumRx/Math.max(wR,1e-9), cxL = sumLx/Math.max(wL,1e-9);
  return { cxL: +cxL.toFixed(3), cxR: +cxR.toFixed(3), wBip: s0wBip(), foci: [s0zn(), s0zs()] };
  function s0wBip(){ return Physics.bipolarPlaneSample([0,-0.95,0], [0,-0.95,0], T1.toArray(), T2.toArray(), N.toArray(), model, c).wBip; }
  function s0zn(){ const s=Physics.bipolarPlaneSample([0,-0.95,0], [0,-0.95,0], T1.toArray(), T2.toArray(), N.toArray(), model, c); return [+s.zn[0].toFixed(2), +s.zn[1].toFixed(2)]; }
  function s0zs(){ const s=Physics.bipolarPlaneSample([0,-0.95,0], [0,-0.95,0], T1.toArray(), T2.toArray(), N.toArray(), model, c); return [+s.zs[0].toFixed(2), +s.zs[1].toFixed(2)]; }
})()`);
check(fociCheck.cxL < -0.8 && fociCheck.cxR > 0.8 && fociCheck.wBip > 0.99,
  '皿面亮纹在 S 侧与 N 侧形成两个分离的纹理团核（左核 x<−0.8、右核 x>+0.8）', fociCheck);

// 3. plateY 远近变化（红圈图3对应 y=-2.0）：相邻高度像素显著变化且构图不崩
await evaluate(`(()=>{const A=window.__app;
  A.applyParam('colorMode',0); A.applyParam('placeMode','dish'); A.setView('iso'); A.applyParam('plateY',-2.0); return true;})()`);
await sleep(450);
let prev = await grabDiff(null);
await shotFull('fix_s2_dish_y_m2.0_full.png');
const yDiffs = [];
for (const y of [-1.4, -0.95, -0.5]) {
  const cur = await grabDiff(prev, `window.__app.applyParam('plateY', ${y}); true`);
  yDiffs.push(cur.d);
  prev = cur;
}
await shotFull('fix_s2_dish_y_m0.5_full.png');
check(yDiffs.every(d => d.frac > 0.15 && d.rms > 8), 'plateY -2.0→-1.4→-0.95→-0.5 每档液层图纹像素显著变化', yDiffs.map(d => ({ frac: +d.frac.toFixed(3), rms: +d.rms.toFixed(1) })));

// 4. 磁铁倾角连续变化（红圈图4类倾斜/姿态变化）：tiltDeg 0→30→60→90
await evaluate(`(()=>{const A=window.__app; A.applyParam('placeMode','dish'); A.applyParam('colorMode',0); A.applyParam('plateY',-0.95); A.setView('iso'); A.applyParam('tiltDeg',0); return true;})()`);
await sleep(400);
let pt = await grabDiff(null);
const tDiffs = [];
for (const t of [30, 60, 90]) {
  const cur = await grabDiff(pt, `window.__app.applyParam('tiltDeg', ${t}); true`);
  tDiffs.push(cur.d);
  if (t === 30) await shotFull('fix_s3_dish_tilt30_full.png');
  pt = cur;
}
await shotFull('fix_s4_dish_tilt90_vertical_full.png');
check(tDiffs.every(d => d.frac > 0.12 && d.rms > 8), 'tiltDeg 0→30→60→90° 磁铁倾角改变时液层图纹连续显著重构', tDiffs.map(d => ({ frac: +d.frac.toFixed(3), rms: +d.rms.toFixed(1) })));

// 5. 纯公式模式 4 在 tilt=30° 与 tilt=90° 截图（检查倾斜双核与竖直单心环）
await evaluate(`(()=>{window.__app.applyParam('colorMode',4); window.__app.applyParam('tiltDeg',30); return true;})()`);
await sleep(300);
await shotCanvas('fix_s5_mode4_tilt30_canvas.png');
await evaluate(`(()=>{window.__app.applyParam('tiltDeg',90); return true;})()`);
await sleep(300);
await shotCanvas('fix_s5_mode4_tilt90_canvas.png');

// 6. 磁铁拖动偏移 + 旋转（水平面内移动/转向）：图纹跟随
await evaluate(`(()=>{const A=window.__app, V=A.V;
  A.applyParam('colorMode',0); A.applyParam('tiltDeg',0);
  V.pose.pos.set(0.8, 0.0, 0.5); V.magnetObj.position.set(0.8, 0.0, 0.5);
  V.pose.quat.setFromAxisAngle(new THREE.Vector3(0,1,0), 0.65);
  V.magnetObj.quaternion.copy(V.pose.quat); V.magnetObj.updateMatrixWorld(true);
  V.applyFilm(); V.renderer.render(V.scene,V.camera); return true;})()`);
await sleep(350);
await shotFull('fix_s6_dragged_rotated_dish_full.png');
await evaluate(`(()=>{window.__app.applyParam('colorMode',4); return true;})()`);
await sleep(250);
await shotCanvas('fix_s6_mode4_dragged_rotated.png');

// 7. Bloch 中面位置修正断言 + N 极贴面回归
const blochInfo = await evaluate(`(()=>{const A=window.__app, V=A.V;
  A.applyParam('tiltDeg',0); A.applyParam('colorMode',0); A.applyParam('placeMode','bloch');
  V.pose.pos.set(0,0,0); V.magnetObj.position.set(0,0,0); V.pose.quat.identity(); V.magnetObj.quaternion.identity();
  V.applyFilm();
  const p = V.activeFilm.getWorldPosition(new THREE.Vector3());
  return { name: V.activeFilm.name, pos: [p.x,p.y,p.z], showLines: V.cfg.showLines };
})()`);
check(blochInfo.name === 'bloch' && Math.hypot(...blochInfo.pos) < 1e-4,
  'Bloch 中面位于磁铁几何中心 (0,0,0) 而非旧版 N 极外侧 (half+gap,0,0)', blochInfo);

await evaluate(`(()=>{const A=window.__app; A.applyParam('placeMode','north'); A.applyParam('colorMode',0); A.setView('north'); return true;})()`);
await sleep(400);
await shotFull('fix_s7_north_face_regression.png');
const northMean = await evaluate(`(()=>{
  const c=document.querySelector('#app canvas'); const ctx=window.__c2.getContext('2d');
  ctx.drawImage(c,0,0,480,480);
  const d=ctx.getImageData(200,200,80,80).data; let r=0,g=0,b=0;
  for(let i=0;i<d.length;i+=4){r+=d[i];g+=d[i+1];b+=d[i+2];}
  const n=d.length/4; return [Math.round(r/n),Math.round(g/n),Math.round(b/n)];
})()`);
check(northMean[0] > 95 && northMean[0] > northMean[1] * 1.2, 'N 极贴面曼陀罗回归检查（中心暖陶土色正常渲染）', { northMean });

check(consoleErrs.length === 0 && pageErrs.length === 0, '全程 0 console.error、0 未捕获异常（含 GLSL 编译）', { consoleErrs: consoleErrs.slice(0,2), pageErrs: pageErrs.slice(0,2) });
results.push(`\nSUMMARY: passed=${pass} failed=${fail}`);
fs.writeFileSync(path.join(__dirname, 'side_fix_report.txt'), results.join('\n'), 'utf-8');
console.log(results.join('\n'));

try { ws.close(); } catch (_) {}
try { proc.kill(); } catch (_) {}
setTimeout(() => { try { fs.rmSync(prof, { recursive: true, force: true }); } catch (_) {} process.exit(fail ? 1 : 0); }, 300).unref();
process.exit(fail ? 1 : 0);
