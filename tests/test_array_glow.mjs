// test_array_glow.mjs —— 多极阵列 3D 全空间光磁力线完整性验收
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
const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'ferro-arrglow-'));
const logFd = fs.openSync(path.join(__dirname, 'array_glow_chrome.log'), 'w');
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
const shotFull = async (name) => { const r = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(SHOTS, name), Buffer.from(r.data, 'base64')); };

try {
  await send('Runtime.enable'); await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: 'file:///' + path.join(ROOT, '磁显影仿真_桌面版.html').replace(/\\/g, '/') });
  for (let i = 0; i < 60; i++) { if (await evaluate('!!window.__ready').catch(() => false)) break; await sleep(250); }
  await sleep(600);

  // 复现老师截图：多极阵列 + 3D 全空间光磁力线全开
  await evaluate(`(()=>{const a=window.__app; a.presetArray(); const c=a.V.cfg;
    c.showGlow=true; c.showGlowFull=true; c.glowWidth=4; c.glowGain=0.65;
    a.V.buildGlowField(); a.setView('glow'); a.V.syncFilmUniforms(); return true;})()`);
  await sleep(700);
  const st = await evaluate(`(()=>{const V=window.__app.V;
    const m=V.lightMeshes.find(x=>x.userData.isFull);
    const pos=m?m.geometry.getAttribute('position'):null;
    let maxR=0,minY=1e9,maxY=-1e9;
    if(pos)for(let i=0;i<pos.count;i++){const x=pos.getX(i),y=pos.getY(i),z=pos.getZ(i);
      const r=Math.hypot(x,y,z); if(r>maxR)maxR=r; if(y<minY)minY=y; if(y>maxY)maxY=y;}
    return {stats:V.lightFieldStats, meshCount:V.lightMeshes.length, verts:pos?pos.count:0,
      maxR:+maxR.toFixed(2), ySpan:+(maxY-minY).toFixed(2), visible:m?m.visible:false};})()`);
  check(st.stats.full >= 300, '阵列 3D 磁力线数量 ≥300（原仅 12 条）', st.stats);
  check(st.maxR >= 3.0 && st.ySpan >= 3.0, '3D 光线真正包裹阵列（径向/上下均展开）', { maxR: st.maxR, ySpan: st.ySpan });
  check(st.verts >= 30000, '3D 光网顶点量充足', st.verts);
  const tang = await evaluate(`(()=>{const V=window.__app.V, c=V.cfg;
    const m=V.lightMeshes.find(x=>x.userData.isFull), pos=m.geometry.getAttribute('position');
    let sum=0,n=0,min=1;
    for(let i=0;i<pos.count-2;i+=2){
      const x=pos.getX(i),y=pos.getY(i),z=pos.getZ(i);
      const dx=pos.getX(i+2)-x,dy=pos.getY(i+2)-y,dz=pos.getZ(i+2)-z;
      const dl=Math.hypot(dx,dy,dz); if(dl<1e-4)continue;
      const b=Physics.bLocal(x,y,z,c), bm=Math.hypot(b.x,b.y,b.z); if(bm<1e-9)continue;
      const cos=Math.abs((dx*b.x+dy*b.y+dz*b.z)/(dl*bm));
      sum+=cos;n++;if(cos<min)min=cos;
    }
    return {mean:+(sum/n).toFixed(5),min:+min.toFixed(4),n};})()`);
  check(tang.mean > 0.98, '阵列 3D 光线严格沿同一 B=−∇Φ 积分（非假线）', tang);
  const px = await evaluate(`(()=>{const V=window.__app.V; V.renderer.render(V.scene,V.camera);
    const c2=window.__c2||(window.__c2=document.createElement('canvas')); c2.width=360;c2.height=360;
    const ctx=c2.getContext('2d',{willReadFrequently:true}); ctx.drawImage(document.querySelector('#app canvas'),0,0,360,360);
    const d=ctx.getImageData(0,0,360,360).data; let gold=0;
    for(let i=0;i<d.length;i+=4){const r=d[i],g=d[i+1],b=d[i+2]; if(r>90&&g>55&&r>b*1.6)gold++;}
    return gold;})()`);
  check(px > 2000, '阵列 3D 金色光网在画面中显著可见', px);
  await shotFull('array_glow_full.png');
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
