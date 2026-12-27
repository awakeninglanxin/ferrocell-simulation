// test_dipole_fig4.mjs —— Gardi Fig.4 N/S 左右偶极俯视：有限端面磁荷 + 黑底纯黑腔 + 彩色反射光弧
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const port = 28300 + Math.floor(Math.random() * 300);
const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'ferro-fig4-'));
const logFd = fs.openSync(path.join(__dirname, 'fig4_chrome.log'), 'w');
const proc = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', [
  '--headless=new', '--no-first-run', '--no-default-browser-check', '--no-sandbox',
  '--enable-unsafe-swiftshader', '--use-angle=swiftshader',
  '--window-size=1440,900', '--user-data-dir=' + prof, '--remote-debugging-port=' + port, 'about:blank'
], { stdio: ['ignore', logFd, logFd] });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let target = null;
for (let i = 0; i < 60; i++) {
  try {
    target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(t => t.type === 'page');
    if (!target) target = (await (await fetch(`http://[::1]:${port}/json/list`)).json()).find(t => t.type === 'page');
    if (target) break;
  } catch (_) {}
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

  // 1. 一键预设：N/S 左右偶极俯视 + 有限端面面磁荷 + 黑底纯 Gardi
  const st = await evaluate(`(()=>{const A=window.__app,V=A.V;
    const ok=A.presetDipoleFig4();
    const c=V.cfg,u=V.filmMat.uniforms;
    const poles=Physics.barFacePoles(c);
    return {ok,type:c.type,placeMode:c.placeMode,colorMode:c.colorMode,paperDark:c.paperDark,
      tiltDeg:c.tiltDeg,spinDeg:c.spinDeg,plateY:c.plateY,barFaceR:c.barFaceR,
      showLines:c.showLines,showGlow:c.showGlow,showLabels:c.showLabels,ledN:c.ledN,ledPalette:c.ledPalette,
      poleN:u.uPoleN.value,poleCount:poles.length,
      firstPole:poles[0],lastPole:poles[poles.length-1],
      uFirst:[u.uPolePosQ.value[0].x,u.uPolePosQ.value[0].y,u.uPolePosQ.value[0].z,u.uPolePosQ.value[0].w],
      uLast:[u.uPolePosQ.value[37].x,u.uPolePosQ.value[37].y,u.uPolePosQ.value[37].z,u.uPolePosQ.value[37].w],
      uPaperDark:u.uPaperDark.value,filmPos:V.activeFilm.position.toArray().map(v=>+v.toFixed(4)),
      nWorld:u.uNWorld.value.toArray().map(v=>+v.toFixed(4)),
      bPole:Physics.bLocal(0,c.plateY,0,c)};})()`);
  await sleep(350);
  check(st.ok && st.type === 'bar' && st.placeMode === 'dish' && st.colorMode === 0 &&
        st.paperDark === true && st.uPaperDark === 1 && st.tiltDeg === 0 && st.spinDeg === 0 &&
        st.plateY > 0 && !st.showLines && !st.showGlow && !st.showLabels &&
        st.ledN === 36 && st.nWorld[1] === 1 && st.filmPos[1] === st.plateY &&
        st.poleCount === 38 && st.poleN === 38 &&
        Math.abs(st.uFirst[0] - st.firstPole.x) < 1e-5 && Math.abs(st.uFirst[3] - st.firstPole.q) < 1e-5 &&
        Math.abs(st.uLast[0] - st.lastPole.x) < 1e-5 && Math.abs(st.uLast[3] - st.lastPole.q) < 1e-5,
    'Fig.4 预设：条形磁铁 N/S 左右水平、膜在磁铁上方、黑底纯 Gardi、38 端面磁荷 CPU/GLSL 同源', st);

  // 2. 端面半宽 barFaceR 真实改变 B 场与极核（不是死控件）
  const sens = await evaluate(`(()=>{const A=window.__app,V=A.V,c=V.cfg;
    const b0=Physics.bLocal(0,c.plateY,0,c), p0=[...V.filmMat.uniforms.uPolePosQ.value[12].toArray()];
    A.applyParam('barFaceR',0.95);
    const b1=Physics.bLocal(0,c.plateY,0,c), p1=[...V.filmMat.uniforms.uPolePosQ.value[12].toArray()];
    A.applyParam('barFaceR',0.65);
    return {db:Math.hypot(b1.x-b0.x,b1.y-b0.y,b1.z-b0.z),dp:Math.hypot(p1[1]-p0[1],p1[2]-p0[2])};})()`);
  check(sens.db > 1e-3 && sens.dp > 0.05, '端面磁荷半宽 barFaceR 真实改变 B 场与 GPU 极核', sens);

  // 3. 画布像素取证：左右两极纯黑腔 + 中央竖直光扇 + 环绕彩色光弧
  await sleep(400);
  const px = await evaluate(`(()=>{const V=window.__app.V,gl=V.renderer.getContext(),dom=V.renderer.domElement;
    V.renderer.render(V.scene,V.camera); // 确保 readPixels 对应当前 paperDark 帧
    const r=dom.getBoundingClientRect(), W=dom.width,H=dom.height, sx=W/r.width, sy=H/r.height;
    const sample=(x,y,z)=>{const p=new THREE.Vector3(x,y,z).project(V.camera);
      const cx=Math.round((p.x*0.5+0.5)*W), cy=Math.round((-p.y*0.5+0.5)*H);
      const buf=new Uint8Array(4);gl.readPixels(cx,cy,1,1,gl.RGBA,gl.UNSIGNED_BYTE,buf);
      return {cx,cy,rgb:[buf[0],buf[1],buf[2]]};};
    const y=V.cfg.plateY;
    const corner=(()=>{const b=new Uint8Array(4);gl.readPixels(5,5,1,1,gl.RGBA,gl.UNSIGNED_BYTE,b);return [...b];})();
    return {paperDark:V.cfg.paperDark,uPaperDark:V.filmMat.uniforms.uPaperDark.value,canvas:[W,H],corner,voidL:sample(-1.18,y,0),voidR:sample(1.18,y,0),center:sample(0,y,0),
      arcTL:sample(-1.65,y,0.72),arcBR:sample(1.65,y,-0.72),arcTR:sample(1.65,y,0.72)};})()`);
  const lum = o => (o.rgb[0] + o.rgb[1] + o.rgb[2]) / 3;
  const chroma = o => Math.max(...o.rgb) - Math.min(...o.rgb);
  check(Math.abs(px.voidL.cx + px.voidR.cx - px.canvas[0]) < 30 && Math.abs(px.voidL.cy - px.voidR.cy) < 10 &&
        lum(px.voidL) < 28 && lum(px.voidR) < 28 &&
        lum(px.center) > lum(px.voidL) + 8 &&
        Math.max(lum(px.arcTL), lum(px.arcBR), lum(px.arcTR)) > 40 &&
        Math.max(chroma(px.arcTL), chroma(px.arcBR), chroma(px.arcTR)) > 15,
    '左右两极出现纯黑腔、中央竖直光扇与环绕彩色光弧', px);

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
