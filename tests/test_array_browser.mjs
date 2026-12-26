// test_array_browser.mjs —— 多磁极阵列论文图 Ferrocell 仿真桌面版验收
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
const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'ferro-array-'));
const logFd = fs.openSync(path.join(__dirname, 'array_qa_chrome.log'), 'w');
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
    window.__stats = function(a){
      let color=0, bright=0, dark=0, n=0;
      for(let i=0;i<a.length;i+=4){
        const r=a[i],g=a[i+1],b=a[i+2], mx=Math.max(r,g,b), mn=Math.min(r,g,b);
        if(mx>110 && mx-mn>65) color++;
        if(r+g+b>560) bright++;
        if(r+g+b<50) dark++;
        n++;
      }
      return {color:+(color/n).toFixed(3),bright:+(bright/n).toFixed(3),dark:+(dark/n).toFixed(3)};
    };
    return true;
  })()`);

  // 1. 初始化 + 程序链接 + 控件全在右浮窗（A18①）
  const init = await evaluate(`(()=>{
    const V=window.__app.V, dock=document.getElementById('cdDock');
    const ctrls=Array.from(document.querySelectorAll('input,button,select'));
    const outside=ctrls.filter(el=>!dock.contains(el)).length;
    const cv=document.querySelector('#app canvas'), r=cv.getBoundingClientRect();
    const progs=(V.renderer.info.programs||[]).map(p=>({name:p.name,ok:p.diagnostics?p.diagnostics.runnable:true}));
    return {ready:!!window.__ready,outside,total:ctrls.length,cRight:Math.round(r.right),dLeft:Math.round(dock.getBoundingClientRect().left),
      errTxt:document.getElementById('errBox').textContent.trim(),progs};
  })()`);
  check(init.ready && init.outside===0 && init.cRight<init.dLeft && init.errTxt==='' && init.progs.length>0 && init.progs.every(p=>p.ok),
    '桌面版初始化正常 + 着色器全部 runnable + 控件全在 #cdDock', { total: init.total, cRight: init.cRight, dLeft: init.dLeft });

  // 2. 一键预设阵列
  await evaluate(`window.__app.presetArray()`);
  await sleep(500);
  const st = await evaluate(`(()=>{
    const V=window.__app.V, u=V.filmMat.uniforms;
    return {type:V.cfg.type,uType:u.uType.value,uPoleN:u.uPoleN.value,uArrayView:u.uArrayView.value,
      ledPalette:u.uLedPalette.value,filmVis:!!(V.activeFilm&&V.activeFilm.visible),
      magnetKids:V.magnetObj.children.length,progs:(V.renderer.info.programs||[]).map(p=>p.diagnostics?p.diagnostics.runnable:true)};
  })()`);
  check(st.type==='array' && st.uType===2 && st.uPoleN===12 && st.uArrayView===1 && st.ledPalette===3 && st.filmVis && st.progs.every(Boolean),
    '一键复现论文多极阵列：12 极 + 论文黑底彩灯 + 显影膜可见 + 着色器 runnable', st);
  const arrStats = await evaluate(`window.__stats(window.__grab())`);
  check(arrStats.color>0.10 && arrStats.bright>0.01 && arrStats.dark>0.02,
    '阵列图纹呈现彩色交织光丝 + 白色亮环 + 黑色圆孔', arrStats);
  await shotCanvas('array_preset_canvas.png');
  await shotFull('array_preset_full.png');

  // 3. 双极ζ分层已移除，阵列纯 Gardi 显影且无残留ζ控件
  const zetaUI = await evaluate(`(()=>{const t=document.getElementById('cdDock').textContent;
    return t.includes('双极ζ') || t.includes('环层密度 k');})()`);
  check(!zetaUI, '阵列模式无残留双极ζ分层控件', { zetaUI });

  // 4. 构型 12→10 极真实改变几何与图纹
  await evaluate(`window.__base = window.__grab()`);
  await evaluate(`window.__app.applyParam('arrayN',10)`); await sleep(400);
  const st10 = await evaluate(`({uPoleN:window.__app.V.filmMat.uniforms.uPoleN.value,arrayN:window.__app.V.cfg.arrayN})`);
  const d10 = await evaluate(`window.__diffGrab(window.__base, window.__grab())`);
  check(st10.uPoleN===10 && st10.arrayN===10 && d10 > 0.03,
    '12 极 ↔ 10 极构型切换真实改变磁极数与图纹', { ...st10, diff: +d10.toFixed(3) });
  await shotCanvas('array_10pole.png');

  // 5. 灯环参数真实驱动判亮
  await evaluate(`window.__app.applyParam('arrayN',12)`); await sleep(350);
  await evaluate(`window.__base = window.__grab()`);
  await evaluate(`window.__app.applyParam('ledN',12)`); await sleep(350);
  const dLed = await evaluate(`window.__diffGrab(window.__base, window.__grab())`);
  check(dLed > 0.05, 'LED 灯数改变真实驱动 Gardi 反射图纹', { diff: +dLed.toFixed(3) });

  // 6. 3D 同源磁力线（阵列模式下沿同一多极 B(r) 积分）
  await evaluate(`window.__app.applyParam('ledN',36); window.__app.applyParam('showLines',true)`); await sleep(400);
  const lines = await evaluate(`({n:window.__app.V.lineGroup.children.length,showLines:window.__app.V.cfg.showLines})`);
  check(lines.n > 0 && lines.showLines, '阵列模式下 3D 磁力线沿同一多极 B(r) 生成', lines);

  // 7. 分屏对比视图跟随主视图 tiltDeg 姿态同步（老师 2026-12-26 反馈专项）
  await evaluate(`window.__app.applyParam('showLines',false);
    Array.from(document.querySelectorAll('button')).find(b=>b.textContent.includes('分屏对比')).click()`);
  await sleep(450);
  await evaluate(`(()=>{ window.__app.applyParam('tiltDeg',0); })()`);
  await sleep(250);
  const q0 = await evaluate(`(()=>{
    const c=document.querySelector('#split .cvL canvas');
    const x=window.__c2||(window.__c2=document.createElement('canvas'));x.width=240;x.height=240;
    x.getContext('2d').drawImage(c,0,0,240,240);return Array.from(x.getContext('2d').getImageData(0,0,240,240).data);
  })()`);
  const fc0 = await evaluate('window.__frameCount');
  await evaluate(`window.__q0 = ${JSON.stringify(q0)}; window.__app.applyParam('tiltDeg',-32)`);
  for (let k = 0; k < 40; k++) { if ((await evaluate('window.__frameCount')) > fc0 + 3) break; await sleep(100); }
  await sleep(150);
  const splitStat = await evaluate(`(()=>{
    const V=window.__app.V, c=document.querySelector('#split .cvL canvas');
    const x=window.__c2||(window.__c2=document.createElement('canvas'));x.width=240;x.height=240;
    const cx=x.getContext('2d');cx.drawImage(c,0,0,240,240);
    const cur=Array.from(cx.getImageData(0,0,240,240).data);
    let ch=0; for(let i=0;i<cur.length;i+=4){if(Math.abs(cur[i]-window.__q0[i])+Math.abs(cur[i+1]-window.__q0[i+1])+Math.abs(cur[i+2]-window.__q0[i+2])>18)ch++;}
    return {diff:+(ch/(cur.length/4)).toFixed(3)};
  })()`).catch(e=>({err:String(e)}));
  check(splitStat.diff !== undefined && splitStat.diff > 0.01,
    '分屏对比磁铁随主视图 tilt° 倾角真实旋转（老师反馈专项）', splitStat);

  check(consoleErrs.length===0 && pageErrs.length===0, '0 console.error / 0 页面异常', { consoleErrs, pageErrs });
  console.log(`ARRAY_BROWSER_TESTS: ${pass}/${pass+fail} PASS`);
} finally {
  try { ws.close(); } catch (_) {}
  try { proc.kill(); } catch (_) {}
  try { fs.closeSync(logFd); } catch (_) {}
}
