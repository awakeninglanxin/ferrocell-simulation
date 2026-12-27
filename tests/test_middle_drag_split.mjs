// test_middle_drag_split.mjs —— 中键调 tilt°/spin° + 旋转视角、分屏左右独立调参、Fig.4 整套删除验收
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const SHOTS = path.join(ROOT, '_shots');
fs.mkdirSync(SHOTS, { recursive: true });
const port = 27500 + Math.floor(Math.random() * 400);
const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'ferro-ms-'));
const logFd = fs.openSync(path.join(__dirname, 'ms_chrome.log'), 'w');
const proc = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', [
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
const evaluate = async expr => {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails || r.error) throw new Error('EVAL_FAIL: ' + JSON.stringify(r.exceptionDetails || r.error).slice(0, 700));
  return r.result?.value;
};
let pass = 0, fail = 0;
const check = (ok, label, extra) => { if (ok) pass++; else fail++; console.log((ok ? 'PASS ' : 'FAIL ') + label + (extra !== undefined ? ' (' + JSON.stringify(extra) + ')' : '')); };

try {
  await send('Runtime.enable'); await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: 'file:///' + path.join(ROOT, '磁显影仿真_桌面版.html').replace(/\\/g, '/') });
  for (let i = 0; i < 60; i++) { if (await evaluate('!!window.__ready').catch(() => false)) break; await sleep(250); }
  await sleep(600);

  // 1. Fig.4 / 圆柱方块整套删除
  const del = await evaluate(`(()=>{const d=document.getElementById('cdDock').textContent, V=window.__app.V;
    const types=[...document.querySelectorAll('#cdDock .p-row .p-btns button')].map(b=>b.textContent).filter(t=>['条形磁铁','环形磁铁','圆柱/方块(Fig.4)','多极阵列(论文图)'].includes(t));
    return {txtHasCyl:d.includes('圆柱/方块')||d.includes('Gardi Fig.4')||d.includes('图')&&d.includes('截面'),
      fig4Btn:d.includes('一键复现 Gardi Fig.4'), types, uTypeMax:40,
      hasCylPoles:typeof Physics.cylPoles, badProg:(V.renderer.info.programs||[]).filter(p=>p.diagnostics&&p.diagnostics.runnable===false).length};})()`);
  check(!del.txtHasCyl && !del.fig4Btn && del.hasCylPoles === 'undefined' &&
        del.types.includes('条形磁铁') && del.types.includes('环形磁铁') && del.types.includes('多极阵列(论文图)') &&
        !del.types.includes('圆柱/方块(Fig.4)') && del.badProg === 0,
    '整套 Fig.4 圆柱/方块已删除（仅条形/环形/多极阵列）', del);

  // 2. 中键拖动：旋转 3D 视角 + 同步改 tilt° / spin° 滑条
  const before = await evaluate(`(()=>{const V=window.__app.V, u=window.__app.V.filmMat.uniforms;
    return {th:V.controls._tTh, ph:V.controls._tPh, tilt:V.cfg.tiltDeg, spin:V.cfg.spinDeg,
      tiltSlider:document.querySelector('.p-row[data-param-key="tiltDeg"] input[type=number]')?.value,
      spinSlider:document.querySelector('.p-row[data-param-key="spinDeg"] input[type=number]')?.value};})()`);
  await evaluate(`(()=>{const dom=window.__app.V.renderer.domElement, r=dom.getBoundingClientRect();
    const mk=(type,btn,x,y)=>dom.dispatchEvent(new PointerEvent(type,{button:btn,buttons:btn===1?4:1,
      clientX:r.left+x,clientY:r.top+y,pointerId:91,pointerType:'mouse',bubbles:true,cancelable:true}));
    mk('pointerdown',1,420,380);mk('pointermove',1,540,440);mk('pointerup',1,540,440);})()`);
  await sleep(450);
  const after = await evaluate(`(()=>{const V=window.__app.V;
    return {th:V.controls._tTh, ph:V.controls._tPh, tilt:V.cfg.tiltDeg, spin:V.cfg.spinDeg,
      tiltSlider:document.querySelector('.p-row[data-param-key="tiltDeg"] input[type=number]')?.value,
      spinSlider:document.querySelector('.p-row[data-param-key="spinDeg"] input[type=number]')?.value};})()`);
  check(Math.abs(after.th - before.th) > 0.1 && Math.abs(after.ph - before.ph) > 0.05 &&
        Math.abs(after.spin - before.spin) > 20 && Math.abs(after.tilt - before.tilt) > 10 &&
        Number(after.tiltSlider) === after.tilt && Number(after.spinSlider) === after.spin,
    '中键拖动同时旋转 3D 视角 + 改 tilt°/spin° 且滑条实时联动', { before, after });

  // 3. 分屏左右独立调参（显色模型 / 灯环配色 / LED 灯数）
  await evaluate(`(()=>{window.__app.setView('north');window.__app.applyParam('tiltDeg',0);window.__app.toggleSplit();})()`);
  await sleep(400);
  const split = await evaluate(`(()=>{const A=window.__app;
    A.setSplitTarget('L');
    A.applyParam('colorMode',2);A.applyParam('ledPalette',0);A.applyParam('ledN',12);A.applyParam('scatter',0.03);
    A.setSplitTarget('R');
    A.applyParam('colorMode',0);A.applyParam('ledPalette',3);A.applyParam('ledN',36);A.applyParam('scatter',0.018);
    A.applyParam('tiltDeg',25); // 物理姿态仍应左右同步
    const vs=[A.V,...(window.__splitViews||[])];
    return {target:A.getSplitTarget(), cfg:A.getCfg(), targetRowVisible:document.querySelector('#cdDock')?.textContent.includes('分屏控制目标')};})()`);
  const halves = await evaluate(`(()=>{const A=window.__app, el=document.getElementById('split');
    const canvases=[...el.querySelectorAll('canvas')];
    return {n:canvases.length, target:A.getSplitTarget(), colorMode:A.getCfg().colorMode, ledN:A.getCfg().ledN};})()`);
  const afterSplit = await evaluate(`(()=>{const A=window.__app;
    // 通过直接切换目标回读 L / R 的独立参数
    A.setSplitTarget('L'); const L={colorMode:A.getCfg().colorMode,ledPalette:A.getCfg().ledPalette,ledN:A.getCfg().ledN,scatter:A.getCfg().scatter,tiltDeg:A.getCfg().tiltDeg};
    A.setSplitTarget('R'); const R={colorMode:A.getCfg().colorMode,ledPalette:A.getCfg().ledPalette,ledN:A.getCfg().ledN,scatter:A.getCfg().scatter,tiltDeg:A.getCfg().tiltDeg};
    return {L,R};})()`);
  check(split.targetRowVisible && afterSplit.L.colorMode === 2 && afterSplit.L.ledPalette === 0 &&
        afterSplit.L.ledN === 12 && afterSplit.L.scatter === 0.03 &&
        afterSplit.R.colorMode === 0 && afterSplit.R.ledPalette === 3 &&
        afterSplit.R.ledN === 36 && afterSplit.R.scatter === 0.018 &&
        afterSplit.L.tiltDeg === 25 && afterSplit.R.tiltDeg === 25,
    '分屏左右显色模型/灯环配色/灯数/散射独立，物理姿态仍同步', afterSplit);

  check(consoleErrs.length === 0 && pageErrs.length === 0, '0 console.error / 0 页面异常', { consoleErrs, pageErrs });
} finally {
  try { await send('Browser.close'); } catch (_) {}
  proc.kill();
}
console.log('RESULT pass=' + pass + ' fail=' + fail);
process.exit(fail ? 1 : 0);
