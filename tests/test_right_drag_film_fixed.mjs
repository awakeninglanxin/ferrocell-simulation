// test_right_drag_film_fixed.mjs —— 右键按住磁铁直接移磁铁本体 & 培养皿切面世界位置/朝向恒定
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const port = 27900 + Math.floor(Math.random() * 300);
const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'ferro-rd-'));
const logFd = fs.openSync(path.join(__dirname, 'rd_chrome.log'), 'w');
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
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

// 在画布上找一个真正命中磁铁本体的屏幕点（与 __ferroHitMagnet 共用判据）
const findHit = `(()=>{const V=window.__app.V,dom=V.renderer.domElement,r=dom.getBoundingClientRect();
  for(let dy=0;dy<=140;dy+=10){for(let dx=-140;dx<=140;dx+=10){
    const x=r.left+r.width/2+dx,y=r.top+r.height/2+dy;
    if(window.__ferroHitMagnet({target:dom,clientX:x,clientY:y}))return {x,y,dx,dy};
  }}return null;})()`;
const snap = `(()=>{const V=window.__app.V,u=V.filmMat.uniforms;
  const q=new THREE.Quaternion();V.activeFilm.getWorldQuaternion(q);
  return {pos:V.pose.pos.toArray().map(v=>+v.toFixed(5)),
    th:V.controls._tTh,ph:V.controls._tPh,tr:V.controls._tR,
    target:V.controls.target.toArray().map(v=>+v.toFixed(5)),
    tilt:V.cfg.tiltDeg,spin:V.cfg.spinDeg,dragMode:window.__app.isDragMode(),
    nWorld:u.uNWorld.value.toArray().map(v=>+v.toFixed(5)),
    center:u.uCenterWorld.value.toArray().map(v=>+v.toFixed(5)),
    filmPos:V.activeFilm.position.toArray().map(v=>+v.toFixed(5)),
    filmQuat:q.toArray().map(v=>+v.toFixed(5)),
    anchor:V.filmAnchor?V.filmAnchor.toArray().map(v=>+v.toFixed(5)):null,
    owner:window.__ferroDrag.owner};})()`;
const dragRight = (x, y, dx = 110, dy = 60) => `(()=>{const dom=window.__app.V.renderer.domElement;
  const mk=(t,b,bs,X,Y)=>dom.dispatchEvent(new PointerEvent(t,{button:b,buttons:bs,
    clientX:X,clientY:Y,pointerId:171,pointerType:'mouse',bubbles:true,cancelable:true}));
  mk('pointerdown',2,2,${x},${y});
  mk('pointermove',2,2,${x + dx},${y + dy});
  const during=(${snap});
  mk('pointerup',2,0,${x + dx},${y + dy});
  return during;})()`;

try {
  await send('Runtime.enable'); await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: 'file:///' + path.join(ROOT, '磁显影仿真_桌面版.html').replace(/\\/g, '/') });
  for (let i = 0; i < 60; i++) { if (await evaluate('!!window.__ready').catch(() => false)) break; await sleep(250); }
  await sleep(600);

  // 1. 默认条形磁铁 + N 极贴面：右键按住磁铁直接移动磁铁本体，切面位置/朝向/相机严格不变
  const hit = await evaluate(findHit);
  check(!!hit, '默认视图能从画布射线命中磁铁本体', hit);
  const b0 = await evaluate(snap);
  const during = await evaluate(dragRight(hit.x, hit.y));
  await sleep(200);
  const b1 = await evaluate(snap);
  check(b0.dragMode === false && dist(b1.pos, b0.pos) > 0.2 &&
        b1.th === b0.th && b1.ph === b0.ph && b1.tr === b0.tr &&
        b1.tilt === b0.tilt && b1.spin === b0.spin &&
        dist(b1.nWorld, b0.nWorld) < 1e-4 && dist(b1.filmQuat, b0.filmQuat) < 1e-4 &&
        dist(b1.filmPos, b0.filmPos) < 1e-4 && dist(b1.center, b0.center) < 1e-4 &&
        b1.anchor !== null && b1.owner === null,
    '右键按住磁铁直接移磁铁：相机/tilt°/spin°/培养皿切面位置与朝向全不变', { b0, b1 });

  // 2. 右键点在空白处：保持原有平移视角功能，磁铁不动
  const p0 = await evaluate(snap);
  const p1 = await evaluate(dragRight(80, 80, 100, 40));
  await sleep(150);
  const p2 = await evaluate(snap);
  check(dist(p2.target, p0.target) > 0.05 && dist(p2.pos, p0.pos) < 1e-4 &&
        dist(p2.filmPos, p0.filmPos) < 1e-4 && p2.owner === null,
    '右键点空白处仍平移视角，磁铁与切面均不动', { t0: p0.target, t1: p2.target, pos0: p0.pos, pos1: p2.pos, owner: p2.owner });

  // 3. 右键拖磁铁与中键互斥（先中键占锁，右键点磁铁不得移动磁铁）
  await evaluate(`(()=>{const A=window.__app,V=A.V,dom=V.renderer.domElement,r=dom.getBoundingClientRect();
    const h=(${findHit});window.__rh=h;
    const mk=(t,b,bs,X,Y)=>dom.dispatchEvent(new PointerEvent(t,{button:b,buttons:bs,clientX:X,clientY:Y,pointerId:172,pointerType:'mouse',bubbles:true,cancelable:true}));
    mk('pointerdown',1,4,h.x,h.y);mk('pointermove',1,4,h.x+60,h.y);})()`);
  const m0 = await evaluate(snap);
  const m1 = await evaluate(`(()=>{const V=window.__app.V,h=window.__rh,dom=V.renderer.domElement;
    const mk=(t,b,bs,X,Y)=>dom.dispatchEvent(new PointerEvent(t,{button:b,buttons:bs,clientX:X,clientY:Y,pointerId:173,pointerType:'mouse',bubbles:true,cancelable:true}));
    mk('pointerdown',2,6,h.x,h.y);mk('pointermove',2,6,h.x+140,h.y+40);
    const s=(${snap});mk('pointerup',1,2,h.x+60,h.y);mk('pointerup',2,0,h.x+140,h.y+40);return s;})()`);
  check(m1.owner === 'middle' && dist(m1.pos, m0.pos) < 1e-4 && Math.abs(m1.spin - m0.spin) > 10,
    '中键先占锁时右键拖磁铁被互斥屏蔽（只改 spin°，磁铁不动）', { m0, m1 });

  // 4. 3 磁铁 × 4 显影膜位置：右键拖磁铁始终切面位置/朝向恒定
  await evaluate(`(()=>{window.__app.resetMagnet();})()`);
  await sleep(150);
  const matrix = [];
  for (const type of ['bar', 'ring', 'array']) {
    await evaluate(`window.__app.applyParam('type','${type}')`);
    for (const pm of ['north', 'south', 'bloch', 'dish']) {
      await evaluate(`(()=>{window.__app.applyParam('placeMode','${pm}');window.__app.setView('iso');})()`);
      await sleep(220);
      const h2 = await evaluate(findHit);
      if (!h2) { matrix.push({ type, pm, hit: false }); continue; }
      const s0 = await evaluate(snap);
      const s1 = await evaluate(dragRight(h2.x, h2.y, 90, 45));
      await sleep(120);
      const s2 = await evaluate(snap);
      const fixed = dist(s2.filmPos, s0.filmPos) < 1e-4 && dist(s2.filmQuat, s0.filmQuat) < 1e-4 &&
                    dist(s2.nWorld, s0.nWorld) < 1e-4 && dist(s2.center, s0.center) < 1e-4;
      matrix.push({ type, pm, hit: true, moved: +dist(s2.pos, s0.pos).toFixed(4), fixed });
    }
  }
  check(matrix.every(m => m.hit && m.moved > 0.1 && m.fixed),
    '3 磁铁 × 4 显影膜位置：右键移磁铁时培养皿切面位置/朝向逐组恒定', matrix);

  // 5. 拖后 gap 滑条仍生效（锚点解除）、resetMagnet 复位磁铁与锚点
  await evaluate(`(()=>{window.__app.applyParam('type','bar');window.__app.applyParam('placeMode','north');window.__app.resetMagnet();})()`);
  await sleep(200);
  const h3 = await evaluate(findHit);
  await evaluate(dragRight(h3.x, h3.y));
  await sleep(150);
  const g0 = await evaluate(snap);
  await evaluate(`(()=>{window.__app.applyParam('gap',0.9);})()`);
  await sleep(150);
  const g1 = await evaluate(snap);
  await evaluate(`(()=>{window.__app.resetMagnet();})()`);
  await sleep(150);
  const r1 = await evaluate(snap);
  check(dist(g1.filmPos, g0.filmPos) > 0.1 && g1.anchor === null &&
        Math.abs(r1.pos[0]) + Math.abs(r1.pos[1]) + Math.abs(r1.pos[2]) < 1e-4 && r1.anchor === null,
    '拖磁铁后 gap 滑条仍生效（解除锚点），resetMagnet 复位磁铁与切面', { g0: g0.filmPos, g1: g1.filmPos, pos: r1.pos, anchor: r1.anchor });

  check(consoleErrs.length === 0 && pageErrs.length === 0, '0 console.error / 0 页面异常', { consoleErrs, pageErrs });
} catch (e) {
  fail++;
  console.log('FAIL 测试异常 ' + (e && e.stack ? e.stack : String(e)));
} finally {
  try { await Promise.race([send('Browser.close'), sleep(2500)]); } catch (_) {}
  proc.kill();
}
console.log('RESULT pass=' + pass + ' fail=' + fail);
process.exit(fail ? 1 : 0);
