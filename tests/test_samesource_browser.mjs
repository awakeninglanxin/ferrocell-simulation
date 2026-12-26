// test_samesource_browser.mjs —— 2D/3D 同源 + 显影层三选一（仅 Ferrocell / 仅双极ζ / 叠加）桌面版验收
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
const port = 21000 + Math.floor(Math.random() * 500);
const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'ferro-samesource-'));
const logFd = fs.openSync(path.join(__dirname, 'samesource_qa_chrome.log'), 'w');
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
const shotCanvas = async (name) => {
  const b64 = await evaluate(`(()=>{const V=window.__app.V; V.renderer.render(V.scene,V.camera); return document.querySelector('#app canvas').toDataURL('image/png').split(',')[1];})()`);
  fs.writeFileSync(path.join(SHOTS, name), Buffer.from(b64, 'base64'));
};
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

  await evaluate(`(()=>{
    window.__grab = function(){
      const V=window.__app.V; V.renderer.render(V.scene,V.camera);
      const W=480,H=480, c2=window.__c2 || (window.__c2=document.createElement('canvas'));
      c2.width=W;c2.height=H; const ctx=c2.getContext('2d',{willReadFrequently:true});
      ctx.drawImage(document.querySelector('#app canvas'),0,0,W,H);
      return Array.from(ctx.getImageData(0,0,W,H).data);
    };
    window.__diffGrab = function(a,b){
      let ch=0; for(let i=0;i<a.length;i+=4){const d=Math.abs(a[i]-b[i])+Math.abs(a[i+1]-b[i+1])+Math.abs(a[i+2]-b[i+2]); if(d>18)ch++;}
      return ch/(a.length/4);
    };
    window.__bright = function(a){let n=0;for(let i=0;i<a.length;i+=4){if(a[i]+a[i+1]+a[i+2]>260)n++;}return n/(a.length/4);};
    return true;
  })()`);

  // 1. 初始化 + 着色器全部可运行（A18①）
  const init = await evaluate(`(()=>{
    const V=window.__app.V, dock=document.getElementById('cdDock');
    const ctrls=Array.from(document.querySelectorAll('input,button,select'));
    const outside=ctrls.filter(el=>!dock.contains(el)).length;
    const cv=document.querySelector('#app canvas'), r=cv.getBoundingClientRect();
    const progs=(V.renderer.info.programs||[]).map(p=>({name:p.name,ok:p.diagnostics?p.diagnostics.runnable:true}));
    return {ready:!!window.__ready,outside,total:ctrls.length,cRight:Math.round(r.right),dLeft:Math.round(dock.getBoundingClientRect().left),
      errTxt:document.getElementById('errBox').textContent.trim(),progs,layerMode:V.cfg.layerMode,reflectMix:V.cfg.reflectMix};
  })()`);
  check(init.ready && init.outside===0 && init.cRight<init.dLeft && init.errTxt==='' && init.progs.length>0 && init.progs.every(p=>p.ok),
    '桌面版初始化成功、0 漏网控件、着色器程序全部 runnable', init);

  // 2. 侧放液层纯 Gardi 显影：双极 ζ 分层已删除，仅保留 LED/散射/反射强度控件
  await evaluate(`(()=>{const A=window.__app; A.applyParam('type','bar'); A.applyParam('placeMode','dish'); A.applyParam('colorMode',0);
    A.applyParam('plateY',-0.95); A.applyParam('tiltDeg',0); A.setView('iso'); return true;})()`);
  await sleep(350);
  const g0 = await evaluate('window.__grab()'); await shotCanvas('same_gardi_dish.png');
  const ui0 = await evaluate(`(()=>{const d=document.getElementById('cdDock');return {
    led:d.textContent.includes('LED 灯环灯数'),
    zeta:d.textContent.includes('环层密度 k') || d.textContent.includes('双极ζ'),
    gardiBtn:[...d.querySelectorAll('button')].some(b=>b.textContent.includes('Ferrocell光丝显影'))};})()`);
  const b0 = await evaluate(`window.__bright(${JSON.stringify(g0)})`);
  check(b0 > 0.01 && ui0.led && !ui0.zeta && ui0.gardiBtn,
    'Ferrocell 光丝显影（纯 Gardi）真实渲染且双极ζ控件已移除', { b0:+b0.toFixed(3), ui0 });

  // 3. 3D+2D 同源对照预设：3D 光网与 2D Gardi 切面同屏
  const same = await evaluate(`(()=>{const A=window.__app; const ok=A.presetSameSource(); const V=A.V;
    return {ok,showGlow:V.cfg.showGlow,showGlowFull:V.cfg.showGlowFull,showGlowWeave:V.cfg.showGlowWeave,
      showPlate:V.cfg.showPlate,filmVis:V.activeFilm?V.activeFilm.visible:false,lines:V.lineGroup.children.length,
      lightMeshes:V.lightMeshes.length};})()`);
  await sleep(450);
  await shotFull('same_preset_3d2d_full.png'); await shotCanvas('same_preset_3d2d_canvas.png');
  check(same.ok && same.showGlow && same.showGlowFull && !same.showGlowWeave && same.showPlate && same.filmVis && same.lines>0 && same.lightMeshes>0,
    '3D+2D 同源对照预设：3D 磁力线、2D Gardi 光丝、显影膜同屏可见', same);

  // 4. 任意姿态/远近距离下纯 Gardi 均真实响应
  await evaluate(`(()=>{const A=window.__app; A.applyParam('showGlow',false); A.applyParam('showLines',false);
    A.applyParam('placeMode','dish'); A.applyParam('tiltDeg',0); A.applyParam('plateY',-0.95); A.setView('iso'); return true;})()`);
  await sleep(300); const base = await evaluate('window.__grab()');
  await evaluate("window.__app.applyParam('plateY',-2.0)"); await sleep(300); const far = await evaluate('window.__grab()');
  await evaluate("(()=>{window.__app.applyParam('plateY',-0.95); window.__app.applyParam('tiltDeg',30);})()"); await sleep(300); const tilt30 = await evaluate('window.__grab()');
  await evaluate("(()=>{window.__app.applyParam('tiltDeg',90); window.__app.applyParam('plateY',-0.5);})()"); await sleep(300); const tilt90 = await evaluate('window.__grab()');
  const df = await evaluate(`window.__diffGrab(${JSON.stringify(base)},${JSON.stringify(far)})`);
  const dt30 = await evaluate(`window.__diffGrab(${JSON.stringify(base)},${JSON.stringify(tilt30)})`);
  const dt90 = await evaluate(`window.__diffGrab(${JSON.stringify(tilt30)},${JSON.stringify(tilt90)})`);
  check(df > 0.08 && dt30 > 0.08 && dt90 > 0.08, '纯 Gardi 层在远近/倾角变化时真实重构', { df:+df.toFixed(3),dt30:+dt30.toFixed(3),dt90:+dt90.toFixed(3) });

  // 5. N 极贴面纯 Gardi 曼陀罗不丢（继承而非删除）
  await evaluate(`(()=>{const A=window.__app; A.applyParam('tiltDeg',0); A.applyParam('placeMode','north'); A.setView('north'); return true;})()`);
  await sleep(350); await shotCanvas('same_gardi_north.png');
  const north = await evaluate(`(()=>{const V=window.__app.V; V.renderer.render(V.scene,V.camera);
    const c=document.createElement('canvas');c.width=240;c.height=240;const x=c.getContext('2d');
    x.drawImage(document.querySelector('#app canvas'),0,0,240,240);
    const d=x.getImageData(0,0,240,240).data; let warm=0, n=0;
    for(let i=0;i<d.length;i+=4){ if(d[i]>150 && d[i]>d[i+2]+35 && d[i+1]>80) warm++; n++; }
    return {warmFrac:+(warm/n).toFixed(3)};})()`);
  check(north.warmFrac > 0.08, 'N 极贴面纯 Gardi 显影正常（暖色曼陀罗光丝覆盖，非裸露红磁铁/空背景）', north);

  // 6. 0 报错
  check(consoleErrs.length === 0 && pageErrs.length === 0, '全程 0 console.error / 0 页面异常', { consoleErrs, pageErrs });
  console.log(`SUMMARY: passed=${pass} failed=${fail}`);
} finally {
  send('Browser.close').catch(() => {});
  ws.close();
  try { proc.kill(); } catch (_) {}
}
process.exit(fail ? 1 : 0);
