// test_fig4_browser.mjs —— Gardi Fig.4 有限体圆柱/方块磁铁 + 本轮界面精简验收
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
const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'ferro-fig4-'));
const logFd = fs.openSync(path.join(__dirname, 'fig4_chrome.log'), 'w');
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
const grab = () => evaluate(`(()=>{const V=window.__app.V;V.renderer.render(V.scene,V.camera);
  const c2=window.__c2||(window.__c2=document.createElement('canvas'));c2.width=360;c2.height=360;
  const ctx=c2.getContext('2d',{willReadFrequently:true});ctx.drawImage(document.querySelector('#app canvas'),0,0,360,360);
  return Array.from(ctx.getImageData(0,0,360,360).data);})()`);
const diff = (a, b) => evaluate(`(()=>{const a=${JSON.stringify(a)},b=${JSON.stringify(b)};let n=0;for(let i=0;i<a.length;i+=4){
  if(Math.abs(a[i]-b[i])+Math.abs(a[i+1]-b[i+1])+Math.abs(a[i+2]-b[i+2])>10)n++;}return +(n/(a.length/4)).toFixed(4);})()`);

try {
  await send('Runtime.enable'); await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: 'file:///' + path.join(ROOT, '磁显影仿真_桌面版.html').replace(/\\/g, '/') });
  for (let i = 0; i < 60; i++) { if (await evaluate('!!window.__ready').catch(() => false)) break; await sleep(250); }
  await sleep(600);

  // 1. 默认参数与界面精简
  const def = await evaluate(`(()=>{const d=document.getElementById('cdDock'), V=window.__app.V;
    const txt=d.textContent, btns=[...d.querySelectorAll('button')].map(b=>b.textContent);
    const gr=d.querySelector('.p-row[data-param-key="gap"] input[type=range]');
    return {palette:V.cfg.ledPalette, gapMin:gr.min, gapMax:gr.max,
      zeta:txt.includes('双极ζ')||txt.includes('环层密度 k'), weave:txt.includes('经纬光环编织穹顶'),
      ferroBtn:btns.some(t=>t==='Ferrocell光丝显影'), fig4Btn:btns.some(t=>t.includes('Gardi Fig.4')),
      cylBtn:btns.some(t=>t.includes('圆柱/方块')),
      progs:(V.renderer.info.programs||[]).map(p=>!!(p.diagnostics&&p.diagnostics.runnable===false))};})()`);
  check(def.palette === 3 && def.gapMin === '-2' && def.gapMax === '2' && !def.zeta && !def.weave &&
        def.ferroBtn && def.fig4Btn && def.cylBtn && def.progs.every(x => !x),
    '默认 6 色彩灯 + gap ±2 + 双极ζ/经纬伞面移除 + 按钮改名 + Gardi Fig.4 入口', def);

  // 2. 一键 Fig.4 预设：有限体方块面磁荷 32 点、uType=3、着色器全 runnable
  await evaluate(`window.__app.presetFig4()`); await sleep(700);
  const st = await evaluate(`(()=>{const V=window.__app.V, u=V.filmMat.uniforms, c=V.cfg;
    return {type:c.type,shape:c.cylShape,uType:u.uType.value,uPoleN:u.uPoleN.value,
      poleTotal:Physics.cylPoles(c).length, plateY:c.plateY, ledN:c.ledN,
      badProg:(V.renderer.info.programs||[]).filter(p=>p.diagnostics&&p.diagnostics.runnable===false).length};})()`);
  check(st.type === 'cyl' && st.shape === 'cube' && st.uType === 3 && st.uPoleN === 32 &&
        st.poleTotal === 32 && st.plateY === 1.05 && st.ledN === 36 && st.badProg === 0,
    'Fig.4 有限体方块磁铁：32 个端面等效面磁荷 + GLSL 同源 + 着色器 runnable', st);

  // 3. CPU 同源：B 与 -∇Φ 数值梯度一致，Gardi 采样全有限
  const phys = await evaluate(`(()=>{const c=window.__app.V.cfg;let maxErr=0;
    for(const p of [[0.2,1.4,0.3],[1.8,1.2,-0.7],[-1.9,1.1,0.5],[0.5,1.05,2.0]]){
      const b=Physics.bLocal(p[0],p[1],p[2],c), e=1e-4;
      const gx=-(Physics.phiLocal(p[0]+e,p[1],p[2],c)-Physics.phiLocal(p[0]-e,p[1],p[2],c))/(2*e);
      const gy=-(Physics.phiLocal(p[0],p[1]+e,p[2],c)-Physics.phiLocal(p[0],p[1]-e,p[2],c))/(2*e);
      const gz=-(Physics.phiLocal(p[0],p[1],p[2]+e,c)-Physics.phiLocal(p[0],p[1],p[2]-e,c))/(2*e);
      maxErr=Math.max(maxErr,Math.hypot(b.x-gx,b.y-gy,b.z-gz));
    }
    const m={t:[0,0,0],q:[0,0,0,1]}, sample=Physics.gardiSample([0,1.05,0],[0,7.65,0.02],[0,1.05,0],[0,0,-1],[-1,0,0],[0,1,0],m,c,{ledN:36,ledRadius:2.62,ledHeight:0.32,scatter:0.022});
    return {maxErr:+maxErr.toExponential(2), acc:sample.acc, finite:Number.isFinite(sample.acc)};})()`);
  check(phys.maxErr < 1e-4 && phys.finite, '圆柱/方块面磁荷 B=−∇Φ 严格解析 + Gardi 采样有限', phys);

  // 4. Fig.4 图样：两极黑孔（左右）+ 中央竖直亮帘
  const fig = await evaluate(`(()=>{const V=window.__app.V;V.renderer.render(V.scene,V.camera);
    const c2=window.__c2||(window.__c2=document.createElement('canvas'));c2.width=360;c2.height=360;
    const ctx=c2.getContext('2d',{willReadFrequently:true});ctx.drawImage(document.querySelector('#app canvas'),0,0,360,360);
    const d=ctx.getImageData(0,0,360,360).data;
    const lum=(fx,fy)=>{const x=Math.round(fx*360),y=Math.round(fy*360),k=(y*360+x)*4;return (d[k]+d[k+1]+d[k+2])/3;};
    const box=(fx0,fy0,fx1,fy1)=>{let s=0,n=0;for(let y=Math.round(fy0*360);y<Math.round(fy1*360);y+=2)for(let x=Math.round(fx0*360);x<Math.round(fx1*360);x+=2){const k=(y*360+x)*4;s+=(d[k]+d[k+1]+d[k+2])/3;n++;}return +(s/n).toFixed(1);};
    return {center:box(0.48,0.30,0.52,0.70), leftHole:box(0.34,0.44,0.38,0.56), rightHole:box(0.62,0.44,0.66,0.56),
      topArc:box(0.44,0.22,0.56,0.28), rim:lum(0.5,0.5)};})()`);
  check(fig.center > fig.leftHole * 1.8 && fig.center > fig.rightHole * 1.8 && fig.topArc > fig.leftHole * 1.3,
    'Fig.4 双黑孔（左右）+ 中央竖直亮帘 + 上方放射光弧', fig);
  await shotFull('fig4_gardi_preview.png');

  // 5. 切圆柱端面（38 个面磁荷）与调半长/半径真实重构图纹
  const gCube = await grab();
  await evaluate(`window.__app.applyParam('cylShape','cylinder')`); await sleep(600);
  const cylSt = await evaluate(`(()=>{const V=window.__app.V;return {uPoleN:V.filmMat.uniforms.uPoleN.value,poleTotal:Physics.cylPoles(V.cfg).length};})()`);
  const gCyl = await grab();
  const dShape = await diff(gCube, gCyl);
  check(cylSt.uPoleN === 38 && cylSt.poleTotal === 38 && dShape > 0.01,
    '方块↔圆柱截面切换（32↔38 面磁荷）真实改变图纹', { ...cylSt, dShape });
  await evaluate(`window.__app.applyParam('cylHalf',1.65)`); await sleep(600);
  const dHalf = await diff(gCyl, await grab());
  check(dHalf > 0.01, '圆柱磁轴半长改变真实重构显影图纹', { dHalf });

  // 6. 3D 磁力线沿同一有限体 B 场积分
  const tan = await evaluate(`(()=>{const A=window.__app,V=A.V,c=V.cfg;
    c.showLines=true; A.applyParam('showLines',true); V.buildLines();
    let sum=0,n=0;
    for(const ln of V.lines){const a=ln.geometry.getAttribute('position');
      for(let i=1;i<a.count;i+=3){const x=a.getX(i),y=a.getY(i),z=a.getZ(i);
        const dx=a.getX(i)-a.getX(i-1),dy=a.getY(i)-a.getY(i-1),dz=a.getZ(i)-a.getZ(i-1),dl=Math.hypot(dx,dy,dz);
        if(dl<1e-4)continue; const b=Physics.bLocal(a.getX(i-1),a.getY(i-1),a.getZ(i-1),c),bm=Math.hypot(b.x,b.y,b.z);
        if(bm<1e-9)continue; sum+=Math.abs((dx*b.x+dy*b.y+dz*b.z)/(dl*bm));n++;}}
    return {lines:V.lines.length,mean:+(sum/n).toFixed(5),n};})()`);
  check(tan.lines > 0 && tan.mean > 0.98, '圆柱/方块 3D 磁力线严格沿同一有限体 B 场', tan);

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
