// test_spin_slider.mjs —— 磁铁整体旋转角 spin° 滑条验收（与「旋转磁铁」按钮共用同一角度）
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const SHOTS = path.join(ROOT, '_shots');
fs.mkdirSync(SHOTS, { recursive: true });

const chromePath = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const port = 26000 + Math.floor(Math.random() * 400);
const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'ferro-spin-'));
const logFd = fs.openSync(path.join(__dirname, 'spin_qa_chrome.log'), 'w');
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
  if (r.exceptionDetails || r.error) throw new Error('EVAL_FAIL: ' + JSON.stringify(r.exceptionDetails || r.error).slice(0, 700));
  return r.result?.value;
};
let pass = 0, fail = 0;
const check = (ok, label, extra) => { if (ok) pass++; else fail++; console.log((ok ? 'PASS ' : 'FAIL ') + label + (extra !== undefined ? ' (' + JSON.stringify(extra) + ')' : '')); };
const shotFull = async (name) => {
  const r = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(SHOTS, name), Buffer.from(r.data, 'base64'));
};

try {
  await send('Runtime.enable'); await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: 'file:///' + path.join(ROOT, '磁显影仿真_桌面版.html').replace(/\\/g, '/') });
  for (let i = 0; i < 60; i++) { if (await evaluate('!!window.__ready').catch(() => false)) break; await sleep(250); }
  await sleep(600);

  // 1. 滑条位置与属性：紧随 tiltDeg 之后、显影膜位置之前
  const meta = await evaluate(`(()=>{
    const rows=[...document.querySelectorAll('#cdDock .p-row')];
    const idx=rows.findIndex(r=>r.dataset.paramKey==='spinDeg');
    const tilt=rows.findIndex(r=>r.dataset.paramKey==='tiltDeg');
    const rng=rows[idx]?.querySelector('input[type=range]');
    const num=rows[idx]?.querySelector('input[type=number]');
    let sib=rows[idx]?.nextElementSibling;
    while(sib && !sib.classList.contains('cd-sec')) sib=sib.nextElementSibling;
    return {idx,tilt,nextTitle:sib?.textContent.slice(0,24),
      min:rng?.min,max:rng?.max,step:rng?.step,numVal:num?.value,
      allInDock:[...document.querySelectorAll('button,input,select')].every(e=>!!e.closest('#cdDock'))};
  })()`);
  check(meta.idx === meta.tilt + 1, 'spinDeg 滑条紧随 tiltDeg 之后', meta);
  check(meta.nextTitle && meta.nextTitle.includes('显影膜位置'), 'spinDeg 位于「显影膜位置」之前', meta.nextTitle);
  check(meta.min === '0' && meta.max === '360' && meta.step === '1', 'spinDeg 范围 0..360 步长 1', meta);
  check(meta.allInDock, '全部交互控件仍在 #cdDock 内');

  // 2. 切到培养皿液层 + 斜视，方便观察整体旋转效果
  await evaluate(`(()=>{const a=window.__app; a.applyParam('placeMode','dish'); a.setView('iso'); a.applyParam('spinDeg',0); return true;})()`);
  await sleep(350);
  const grab = () => evaluate(`(()=>{const V=window.__app.V; V.renderer.render(V.scene,V.camera);
    const c2=window.__c2||(window.__c2=document.createElement('canvas')); c2.width=360;c2.height=360;
    const ctx=c2.getContext('2d',{willReadFrequently:true}); ctx.drawImage(document.querySelector('#app canvas'),0,0,360,360);
    return Array.from(ctx.getImageData(0,0,360,360).data);})()`);
  const diff = (a,b) => { let ch=0; for(let i=0;i<a.length;i+=4){const d=Math.abs(a[i]-b[i])+Math.abs(a[i+1]-b[i+1])+Math.abs(a[i+2]-b[i+2]); if(d>18)ch++;} return +(ch/(a.length/4)).toFixed(4); };
  const img0 = await grab();

  // 3. 拖滑条改变磁铁姿态与画面
  await evaluate(`(()=>{const r=document.querySelector('#cdDock .p-row[data-param-key=spinDeg] input[type=range]');
    r.value='45'; r.dispatchEvent(new Event('input',{bubbles:true})); return true;})()`);
  await sleep(300);
  const st45 = await evaluate(`(()=>{const V=window.__app.V; return {spinDeg:V.cfg.spinDeg,
    q:[V.pose.quat.x,V.pose.quat.y,V.pose.quat.z,V.pose.quat.w],
    mq:[V.magnetObj.quaternion.x,V.magnetObj.quaternion.y,V.magnetObj.quaternion.z,V.magnetObj.quaternion.w],
    slider:document.querySelector('#cdDock .p-row[data-param-key=spinDeg] input[type=range]').value};})()`);
  const img45 = await grab();
  check(st45.spinDeg === 45 && st45.slider === '45', '滑条输入同步配置与显示', st45);
  check(Math.abs(st45.q[1] - Math.sin(22.5*Math.PI/180)) < 1e-4, '四元数为绕世界 Y 轴 45°', st45.q);
  check(st45.q.every((v,i)=>Math.abs(v-st45.mq[i])<1e-6), 'magnetObj 与 pose 姿态一致');
  check(diff(img0,img45) > 0.005, '旋转角变化带来显影画面变化', diff(img0,img45));

  // 4. tiltDeg 与 spinDeg 复合：调倾角不丢旋转角，姿态为 qY(spin)·qZ(tilt)
  await evaluate(`window.__app.applyParam('tiltDeg',30)`);
  await sleep(250);
  const comp = await evaluate(`(()=>{const V=window.__app.V;
    const qZ=new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,0,1),30*Math.PI/180);
    const qY=new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),45*Math.PI/180);
    const exp=qY.multiply(qZ), q=V.pose.quat;
    return {spinDeg:V.cfg.spinDeg,tiltDeg:V.cfg.tiltDeg,
      err:Math.abs(q.x-exp.x)+Math.abs(q.y-exp.y)+Math.abs(q.z-exp.z)+Math.abs(q.w-exp.w)};})()`);
  check(comp.spinDeg === 45 && comp.tiltDeg === 30 && comp.err < 1e-5, 'tilt° 与 spin° 复合旋转正确', comp);

  // 5. 「旋转磁铁」自动旋转驱动同一滑条；手动拖滑条自动暂停
  await evaluate(`(()=>{document.querySelectorAll('#cdDock button').forEach(b=>{if(b.textContent.includes('旋转磁铁'))b.click();});return true;})()`);
  await sleep(900);
  const spinning = await evaluate(`({spin:window.__app.isSpinning(),deg:window.__app.getSpinDeg(),
    slider:+document.querySelector('#cdDock .p-row[data-param-key=spinDeg] input[type=range]').value})`);
  check(spinning.spin && spinning.deg > 45 && Math.abs(spinning.slider - spinning.deg) < 2,
    '自动旋转实时驱动 spinDeg 滑条', spinning);
  await evaluate(`(()=>{const r=document.querySelector('#cdDock .p-row[data-param-key=spinDeg] input[type=range]');
    r.value='120'; r.dispatchEvent(new Event('input',{bubbles:true})); return true;})()`);
  await sleep(300);
  const manual = await evaluate(`({spin:window.__app.isSpinning(),deg:window.__app.getSpinDeg(),
    btn:[...document.querySelectorAll('#cdDock button')].find(b=>b.textContent.includes('旋转磁铁'))?.textContent})`);
  check(!manual.spin && manual.deg === 120 && manual.btn.includes('旋转磁铁'),
    '手动调 spin° 自动暂停旋转并同步按钮', manual);

  // 6. 分屏同步 spin°
  await evaluate(`(()=>{document.querySelectorAll('#cdDock button').forEach(b=>{if(b.textContent.includes('分屏对比'))b.click();});return true;})()`);
  await sleep(500);
  const split = await evaluate(`(()=>{const V=window.__app.V;
    const s=window.__splitCheck || null; return {spinDeg:V.cfg.spinDeg, splitOpen:window.__app.isSplitOpen()};})()`);
  check(split.splitOpen && split.spinDeg === 120, '分屏开启下 spinDeg=120 保持同步', split);
  await evaluate(`(()=>{document.querySelectorAll('#cdDock button').forEach(b=>{if(b.textContent.includes('关闭分屏'))b.click();});return true;})()`);
  await sleep(250);

  await shotFull('spin_slider_qa.png');
  check(consoleErrs.length === 0 && pageErrs.length === 0, '0 console.error / 0 页面异常', { consoleErrs, pageErrs });
} catch (e) {
  fail++; console.log('EXCEPTION ' + (e && e.stack ? e.stack : e));
} finally {
  try { ws.close(); } catch (_) {}
  try { proc.kill('SIGKILL'); } catch (_) {}
  try { fs.closeSync(logFd); } catch (_) {}
  console.log(`RESULT pass=${pass} fail=${fail}`);
  process.exit(fail ? 1 : 0);
}
