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

  // 2. 中键拖动：只改磁铁 spin°，3D 视角与 tilt° / 培养皿切面角度恒定
  const filmSnap = `(()=>{const V=window.__app.V, f=V.activeFilm;
    const q=new THREE.Quaternion(); V.magnetObj.getWorldQuaternion(q);
    const axis=new THREE.Vector3(1,0,0).applyQuaternion(q).normalize();
    return {th:V.controls._tTh, ph:V.controls._tPh, tilt:V.cfg.tiltDeg, spin:V.cfg.spinDeg,
      nWorld:V.filmMat.uniforms.uNWorld.value.toArray().map(v=>+v.toFixed(5)),
      filmQuat:f?f.quaternion.toArray().map(v=>+v.toFixed(5)):null,
      filmPos:f?f.position.toArray().map(v=>+v.toFixed(5)):null,
      axisW:axis.toArray().map(v=>+v.toFixed(5)),
      magQuat:V.magnetObj.quaternion.toArray().map(v=>+v.toFixed(5)),
      tiltSlider:document.querySelector('.p-row[data-param-key="tiltDeg"] input[type=number]')?.value,
      spinSlider:document.querySelector('.p-row[data-param-key="spinDeg"] input[type=number]')?.value};})()`;
  const before = await evaluate(filmSnap);
  await evaluate(`(()=>{const dom=window.__app.V.renderer.domElement, r=dom.getBoundingClientRect();
    const mk=(type,btn,x,y)=>dom.dispatchEvent(new PointerEvent(type,{button:btn,buttons:btn===1?4:1,
      clientX:r.left+x,clientY:r.top+y,pointerId:91,pointerType:'mouse',bubbles:true,cancelable:true}));
    mk('pointerdown',1,420,380);mk('pointermove',1,540,440);mk('pointerup',1,540,440);})()`);
  await sleep(450);
  const after = await evaluate(filmSnap);
  const dist = (a,b) => Math.hypot(...a.map((v,i)=>v-b[i]));
  check(Math.abs(after.th - before.th) < 1e-9 && Math.abs(after.ph - before.ph) < 1e-9 &&
        after.tilt === before.tilt && Math.abs(after.spin - before.spin) > 20 &&
        Number(after.tiltSlider) === after.tilt && Number(after.spinSlider) === after.spin &&
        dist(after.nWorld, before.nWorld) < 1e-4 &&
        dist(after.filmQuat, before.filmQuat) < 1e-4 &&
        dist(after.filmPos, before.filmPos) < 1e-4 &&
        dist(after.axisW, before.axisW) < 1e-4,
    '中键拖动只改磁铁 spin°，3D 视角/tilt°/培养皿切面法向与姿态恒定', { before, after });

  // 2b. 条形磁铁带倾角 tilt=-16（老师截图场景）：中键改 spin° 切面朝向恒定，磁铁本体转动
  await evaluate(`(()=>{const A=window.__app;A.applyParam('tiltDeg',-16);A.applyParam('spinDeg',0);})()`);
  await sleep(250);
  const t0 = await evaluate(filmSnap);
  await evaluate(`(()=>{const dom=window.__app.V.renderer.domElement, r=dom.getBoundingClientRect();
    const mk=(type,btn,x,y)=>dom.dispatchEvent(new PointerEvent(type,{button:btn,buttons:btn===1?4:1,
      clientX:r.left+x,clientY:r.top+y,pointerId:95,pointerType:'mouse',bubbles:true,cancelable:true}));
    mk('pointerdown',1,420,380);mk('pointermove',1,560,440);mk('pointerup',1,560,440);})()`);
  await sleep(350);
  const t1 = await evaluate(filmSnap);
  check(t1.tilt === -16 && Math.abs(t1.spin - t0.spin) > 20 &&
        dist(t1.nWorld, t0.nWorld) < 1e-4 && dist(t1.filmQuat, t0.filmQuat) < 1e-4 &&
        dist(t1.magQuat, t0.magQuat) > 1e-3,
    '条形磁铁带倾角 tilt=-16：中键只转磁铁本体，N 极贴面朝向恒定', { t0, t1 });

  // 2c. 培养皿液层 dish：spin° 绕世界 Y 转磁铁（图纹随动），水平切面法向/位置仍恒定
  await evaluate(`(()=>{const A=window.__app;A.applyParam('placeMode','dish');A.applyParam('tiltDeg',60);A.applyParam('spinDeg',0);})()`);
  await sleep(250);
  const d0 = await evaluate(filmSnap);
  await evaluate(`(()=>{const dom=window.__app.V.renderer.domElement, r=dom.getBoundingClientRect();
    const mk=(type,btn,x,y)=>dom.dispatchEvent(new PointerEvent(type,{button:btn,buttons:btn===1?4:1,
      clientX:r.left+x,clientY:r.top+y,pointerId:96,pointerType:'mouse',bubbles:true,cancelable:true}));
    mk('pointerdown',1,420,380);mk('pointermove',1,560,440);mk('pointerup',1,560,440);})()`);
  await sleep(350);
  const d1 = await evaluate(filmSnap);
  check(Math.abs(d1.spin - d0.spin) > 20 && dist(d1.axisW, d0.axisW) > 0.1 &&
        Math.abs(Math.abs(d1.nWorld[1]) - 1) < 1e-4 && dist(d1.filmPos, d0.filmPos) < 1e-4,
    'dish 液层：中键 spin° 仍驱动磁铁绕 Y 转（图纹变化），水平切面恒定', { d0, d1 });

  // 2d. 任何磁铁模型 × 任一显影膜位置：滑 tilt° / spin° 时培养皿切面本身旋转角度恒定
  const samePlane = (a, b) => Math.abs(a.reduce((s, v, i) => s + v * b[i], 0)) > 0.99999;
  const matrix = [];
  for (const type of ['bar', 'ring', 'array']) {
    for (const pm of ['north', 'south', 'bloch', 'dish']) {
      await evaluate(`(()=>{const A=window.__app;A.applyParam('type','${type}');A.applyParam('placeMode','${pm}');A.applyParam('tiltDeg',0);A.applyParam('spinDeg',0);})()`);
      await sleep(100);
      const s0 = await evaluate(filmSnap);
      const bad = [];
      for (const [k, v] of [['tiltDeg', -35], ['tiltDeg', 29], ['tiltDeg', 75], ['spinDeg', 2.8], ['spinDeg', 120], ['spinDeg', 255]]) {
        await evaluate(`(()=>{window.__app.applyParam('${k}',${v});})()`);
        await sleep(70);
        const s = await evaluate(filmSnap);
        if (!samePlane(s.nWorld, s0.nWorld) || dist(s.filmQuat, s0.filmQuat) > 1e-4) {
          bad.push({ k, v, nWorld: s.nWorld, filmQuat: s.filmQuat });
        }
      }
      matrix.push({ type, pm, baseN: s0.nWorld, baseQ: s0.filmQuat, bad: bad.length, firstBad: bad[0] || null });
    }
  }
  check(matrix.every(m => m.bad === 0), '3 磁铁 × 4 显影膜位置下滑 tilt°/spin° 切面朝向逐位恒定', matrix);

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

  // 4. 鼠标按键互斥：中键先按时左键拖磁铁完全不生效（反之亦然）
  await evaluate(`(()=>{const b=[...document.querySelectorAll('#cdDock button')].find(x=>x.textContent.includes('✋ 拖动磁铁'));
    if(window.__app.isSplitOpen())window.__app.toggleSplit();
    window.__app.setView('north');window.__app.applyParam('tiltDeg',0);window.__app.applyParam('spinDeg',0);
    if(!b.classList.contains('on'))b.click();
    window.__app.applyParam('gap',0.6);})()`);
  await sleep(350);
  const ex1 = await evaluate(`(()=>{const A=window.__app,V=A.V,dom=V.renderer.domElement,r=dom.getBoundingClientRect();
    const mk=(t,btn,bs,x,y)=>dom.dispatchEvent(new PointerEvent(t,{button:btn,buttons:bs,
      clientX:r.left+x,clientY:r.top+y,pointerId:92,pointerType:'mouse',bubbles:true,cancelable:true}));
    const snap=()=>({pos:V.pose.pos.toArray().map(v=>+v.toFixed(4)),tilt:V.cfg.tiltDeg,spin:V.cfg.spinDeg,
      th:V.controls._tTh,ph:V.controls._tPh,owner:window.__ferroDrag.owner});
    const b0=snap();
    mk('pointerdown',1,4,420,380);      // 中键先占锁
    mk('pointerdown',0,5,420,380);      // 左键同时按下（应被拒）
    mk('pointermove',1,5,540,440);      // 中键拖动
    const b1=snap();
    mk('pointerup',1,1,540,440);        // 放中键
    mk('pointerup',0,0,540,440);        // 放左键
    return {b0,b1,ownerAfter:window.__ferroDrag.owner};})()`);
  check(ex1.b1.owner === 'middle' && ex1.ownerAfter === null &&
        Math.abs(ex1.b1.spin - ex1.b0.spin) > 20 && ex1.b1.tilt === ex1.b0.tilt &&
        ex1.b1.th === ex1.b0.th && ex1.b1.ph === ex1.b0.ph &&
        JSON.stringify(ex1.b1.pos) === JSON.stringify(ex1.b0.pos),
    '中键先按时左键拖磁铁被互斥屏蔽（仅中键改 spin°，视角/tilt°/磁铁位置均不变）', ex1);

  const ex2 = await evaluate(`(()=>{const A=window.__app,V=A.V,dom=V.renderer.domElement,r=dom.getBoundingClientRect();
    const mk=(t,btn,bs,x,y)=>dom.dispatchEvent(new PointerEvent(t,{button:btn,buttons:bs,
      clientX:r.left+x,clientY:r.top+y,pointerId:93,pointerType:'mouse',bubbles:true,cancelable:true}));
    const snap=()=>({pos:V.pose.pos.toArray().map(v=>+v.toFixed(4)),tilt:V.cfg.tiltDeg,spin:V.cfg.spinDeg,owner:window.__ferroDrag.owner});
    // 用画面中心射线命中磁铁；取相机投影点确保命中
    const p=V.magnetObj.position.clone().project(V.camera);
    const cx=(p.x*0.5+0.5)*r.width, cy=(-p.y*0.5+0.5)*r.height;
    const b0=snap();
    mk('pointerdown',0,1,cx,cy);        // 左键先占锁拖磁铁
    mk('pointerdown',1,5,cx,cy);        // 中键同时按下（应被拒）
    mk('pointermove',0,5,cx+90,cy+40);  // 左键拖动
    const b1=snap();
    mk('pointerup',0,4,cx+90,cy+40);    // 放左键
    mk('pointerup',1,0,cx+90,cy+40);    // 放中键
    return {b0,b1,cx:+cx.toFixed(1),cy:+cy.toFixed(1),ownerAfter:window.__ferroDrag.owner};})()`);
  check(ex2.b1.owner === 'left' && ex2.ownerAfter === null &&
        ex2.b1.tilt === ex2.b0.tilt && ex2.b1.spin === ex2.b0.spin &&
        JSON.stringify(ex2.b1.pos) !== JSON.stringify(ex2.b0.pos),
    '左键先按时中键改姿态被互斥屏蔽（仅磁铁移动，tilt°/spin° 不变）', ex2);

  const ex3 = await evaluate(`(()=>{const A=window.__app,V=A.V,dom=V.renderer.domElement,r=dom.getBoundingClientRect();
    const b=[...document.querySelectorAll('#cdDock button')].find(x=>x.textContent.includes('✋ 拖动磁铁'));
    if(b.classList.contains('on'))b.click(); // 退出拖动磁铁模式，恢复左键旋转视角
    const mk=(t,btn,bs,x,y)=>dom.dispatchEvent(new PointerEvent(t,{button:btn,buttons:bs,
      clientX:r.left+x,clientY:r.top+y,pointerId:94,pointerType:'mouse',bubbles:true,cancelable:true}));
    const b0={th:V.controls._tTh,tilt:V.cfg.tiltDeg,spin:V.cfg.spinDeg};
    mk('pointerdown',0,1,420,380);mk('pointerdown',1,5,420,380);
    mk('pointermove',0,5,500,380);
    const b1={th:V.controls._tTh,tilt:V.cfg.tiltDeg,spin:V.cfg.spinDeg,owner:window.__ferroDrag.owner};
    mk('pointerup',0,4,500,380);mk('pointerup',1,0,500,380);
    return {b0,b1,ownerAfter:window.__ferroDrag.owner};})()`);
  check(ex3.b1.owner === 'left' && ex3.ownerAfter === null &&
        Math.abs(ex3.b1.th - ex3.b0.th) > 0.1 && ex3.b1.tilt === ex3.b0.tilt && ex3.b1.spin === ex3.b0.spin,
    '左键旋转视角时中键不叠加改姿态（单键独占拖动权）', ex3);

  check(consoleErrs.length === 0 && pageErrs.length === 0, '0 console.error / 0 页面异常', { consoleErrs, pageErrs });
} finally {
  try { await send('Browser.close'); } catch (_) {}
  proc.kill();
}
console.log('RESULT pass=' + pass + ' fail=' + fail);
process.exit(fail ? 1 : 0);
