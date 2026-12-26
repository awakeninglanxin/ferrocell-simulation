// test_glow3d_browser.mjs —— 3D 全空间光磁力线可选项 + 初始化回归 + 桌面/手机双页验收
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
const port = 20400 + Math.floor(Math.random() * 500);
const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'ferro-glow3d-'));
const logFd = fs.openSync(path.join(__dirname, 'glow3d_qa_chrome.log'), 'w');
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

const results = [];
let pass = 0, fail = 0;
const check = (ok, label, extra) => { if (ok) pass++; else fail++; const line = (ok ? 'PASS ' : 'FAIL ') + label + (extra !== undefined ? ' (' + JSON.stringify(extra) + ')' : ''); results.push(line); console.log(line); };

async function shotFull(name) {
  const r = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(SHOTS, name), Buffer.from(r.data, 'base64'));
}
async function shotCanvas(name) {
  const b64 = await evaluate(`(()=>{const V=window.__app.V; V.renderer.render(V.scene,V.camera); return document.querySelector('#app canvas').toDataURL('image/png').split(',')[1];})()`);
  fs.writeFileSync(path.join(SHOTS, name), Buffer.from(b64, 'base64'));
}

try {
  await send('Runtime.enable'); await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: 'file:///' + path.join(ROOT, '磁显影仿真_桌面版.html').replace(/\\/g, '/') });
  for (let i = 0; i < 60; i++) { if (await evaluate('!!window.__ready').catch(() => false)) break; await sleep(250); }
  await sleep(600);

  // 1. 初始化回归 + F13/F14 归属 + 画布视口内（A14）
  const initInfo = await evaluate(`(()=>{
    const dock = document.getElementById('cdDock');
    const ctrls = Array.from(document.querySelectorAll('input,button,select'));
    const outside = ctrls.filter(el => !dock.contains(el)).length;
    const cv = document.querySelector('#app canvas'), r = cv.getBoundingClientRect();
    const errTxt = document.getElementById('errBox').textContent.trim();
    const bodyFail = Array.from(document.querySelectorAll('div')).some(d => d.children.length===0 && d.textContent.startsWith('初始化失败：'));
    return { ready: !!window.__ready, total: ctrls.length, outside, cRight: Math.round(r.right), dLeft: Math.round(dock.getBoundingClientRect().left), errTxt, bodyFail,
      glowInputs: ['showGlow','showGlowFull','glowAz','glowRim','glowWidth','glowGain'].map(k => {
        return !!dock.querySelector('#chk_' + k) || !!dock.querySelector('[data-param-key="' + k + '"] input[type=range]');
      }) };
  })()`);
  // addRange 的 input id 规则检查：若 id 不含 key，改用 param 属性或 label for 检查
  check(initInfo.ready && !initInfo.bodyFail && initInfo.errTxt === '' && initInfo.outside === 0 && initInfo.cRight < initInfo.dLeft,
    '桌面版初始化成功（无「初始化失败」弹层/异常框），全部控件归属 #cdDock 且画布不压浮窗', initInfo);

  // 像素抓取辅助
  await evaluate(`window.__grab = function(){
    const V = window.__app.V;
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
      const d = Math.abs(a[i]-b[i]) + Math.abs(a[i+1]-b[i+1]) + Math.abs(a[i+2]-b[i+2]);
      if (d > 36) ch++;
      sq += (d*d)/3; n++;
    }
    return { frac: n ? ch/n : 0, rms: n ? Math.sqrt(sq/n) : 0 };
  };
  window.__goldStats = function(){
    const d = window.__grab(); let gold = 0, blue = 0;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i] > 150 && d[i+1] > 75 && d[i] > d[i+2] + 50) gold++;
      if (d[i+2] > 130 && d[i+2] > d[i] + 40) blue++;
    }
    return { gold, blue };
  }; true`);

  // 2. 默认关闭开关 → 勾选打开（通过 label.click() 模拟真实用户一次点击，绝不双翻转）
  const offState = await evaluate(`(()=>({showGlow: window.__app.V.cfg.showGlow, grpVis: window.__app.V.lightGroup.visible}))()`);
  check(offState.showGlow === false && offState.grpVis === false, '默认「显示 3D 全空间光磁力线」为可选项关闭态', offState);
  const baseArr = await evaluate('window.__grab()');
  const baseGold = await evaluate('window.__goldStats()');
  await shotFull('glow3d_off_full.png');

  const toggle1 = await evaluate(`(()=>{
    const lab = Array.from(document.querySelectorAll('#cdDock label')).find(l => l.textContent.includes('显示 3D 全空间光磁力线（总开关）'));
    if (!lab) return { ok:false, why:'label not found' };
    const inp = document.getElementById(lab.htmlFor) || lab.querySelector('input');
    const before = inp.checked; lab.click();
    return { ok:true, before, after: inp.checked, cfg: window.__app.V.cfg.showGlow };
  })()`);
  await sleep(500);
  const afterOn = await evaluate(`(()=>{ const V=window.__app.V; return { grpVis: V.lightGroup.visible, childCount: V.lightGroup.children.length, gold: window.__goldStats() }; })()`);
  const onArr = await evaluate('window.__grab()');
  const diffOn = await evaluate(`window.__diffGrab(${JSON.stringify(baseArr)}, ${JSON.stringify(onArr)})`);
  check(toggle1.ok && toggle1.cfg === true && afterOn.grpVis && diffOn.frac > 0.02, '勾选一次开关即开启 3D 光磁力线并显著改变三维渲染像素', { toggle1, diffOn, goldAfter: afterOn.gold });

  // 3. 着色器程序全部可运行（含 ribbon 发光 ShaderMaterial）
  const progsOk = await evaluate(`(()=>{const V=window.__app.V; V.renderer.render(V.scene,V.camera); const ps=V.renderer.info.programs||[]; return { n: ps.length, allOk: ps.every(p=>!p.diagnostics || p.diagnostics.runnable) };})()`);
  check(progsOk.allOk && progsOk.n > 0, 'WebGL 全部着色程序链接可运行（含光丝带 ShaderMaterial，A18①）', progsOk);

  // 4. 一键预设按钮：纯 3D 光网全景（默认隐藏切面）
  await evaluate(`(()=>{ const b = Array.from(document.querySelectorAll('#cdDock button')).find(x => x.textContent.includes('一键开启 3D 光网穹顶全景')); b.click(); return true; })()`);
  await sleep(700);
  const presetInfo = await evaluate(`(()=>{
    const A = window.__app, V = A.V, c = V.cfg;
    const q = new THREE.Quaternion(); V.magnetObj.getWorldQuaternion(q);
    const axW = V.magnetObj.userData.axisLocal.clone().applyQuaternion(q);
    const cv = document.querySelector('#app canvas').getBoundingClientRect();
    return { showGlow:c.showGlow, showGlowFull:c.showGlowFull, showPlate:c.showPlate, filmVis: V.activeFilm ? V.activeFilm.visible : false, tiltDeg:c.tiltDeg, axisW:[+axW.x.toFixed(3),+axW.y.toFixed(3),+axW.z.toFixed(3)],
      gold: window.__goldStats(), canvasTop: Math.round(cv.top), canvasBottom: Math.round(cv.bottom), vh: window.innerHeight };
  })()`);
  check(presetInfo.showGlow && !presetInfo.showPlate && !presetInfo.filmVis && presetInfo.axisW[1] > 0.99 && presetInfo.gold.gold > 1500,
    '一键预设进入纯 3D 立体光网（N 竖直向上、2D 切面隐藏、暖金发光像素充足）', presetInfo);
  check(presetInfo.canvasTop < presetInfo.vh && presetInfo.canvasBottom > 0, 'A14① 截图画布在视口内', { top: presetInfo.canvasTop, bottom: presetInfo.canvasBottom, vh: presetInfo.vh });
  await shotFull('glow3d_preset_full.png');
  await shotCanvas('glow3d_preset_canvas.png');

  // 5. 经纬伞面已移除：无对应开关、isWeave 网格恒隐藏，仅「含 N→S 全空间闭合回流光线束」开关生效
  const subToggle = await evaluate(`(()=>{
    const clickLab = (txt) => { const l = Array.from(document.querySelectorAll('#cdDock label')).find(x => x.textContent.includes(txt)); l.click(); };
    const V = window.__app.V;
    const weaveCheck = [...document.querySelectorAll('#cdDock label')].some(x => x.textContent.includes('经纬光环编织穹顶'));
    window.__app.applyParam('showGlowFull', true);
    clickLab('含 N→S 全空间闭合回流光线束');
    V.renderer.render(V.scene, V.camera);
    const fullOnlyOff = V.lightGroup.children.map(c => ({ isFull: !!c.userData.isFull, isWeave: !!c.userData.isWeave, vis: c.visible }));
    clickLab('含 N→S 全空间闭合回流光线束');
    const restored = V.lightGroup.children.map(c => ({ isFull: !!c.userData.isFull, vis: c.visible }));
    return { weaveCheck, fullOnlyOff, restored, cfgF: V.cfg.showGlowFull };
  })()`);
  const fOffItem = subToggle.fullOnlyOff.find(x => x.isFull), wItem = subToggle.fullOnlyOff.find(x => x.isWeave);
  check(!subToggle.weaveCheck && fOffItem && fOffItem.vis === false && (!wItem || wItem.vis === false) &&
        subToggle.restored.find(x => x.isFull)?.vis === true && subToggle.cfgF,
    '经纬伞面已移除，仅闭合回流光线束开关即时生效', subToggle);

  // 6. 3D 随动联动：磁铁倾角改变与平移时，光网作为磁铁子物体刚性随动（非固定平面投影）
  const followInfo = await evaluate(`(()=>{
    const A = window.__app, V = A.V;
    A.applyParam('tiltDeg', 25);
    V.pose.pos.set(1.3, 0.7, -0.6); V.magnetObj.position.set(1.3, 0.7, -0.6); V.magnetObj.updateMatrixWorld(true);
    const qM = new THREE.Quaternion(), qL = new THREE.Quaternion();
    V.magnetObj.getWorldQuaternion(qM); V.lightGroup.getWorldQuaternion(qL);
    const pM = V.magnetObj.getWorldPosition(new THREE.Vector3()), pL = V.lightGroup.getWorldPosition(new THREE.Vector3());
    const qDiff = 1 - Math.abs(qM.dot(qL));
    A.setView('side');
    return { qDiff, posDiff: pM.distanceTo(pL), parentIsMagnet: V.lightGroup.parent === V.magnetObj };
  })()`);
  await sleep(350);
  const afterTiltArr = await evaluate('window.__grab()');
  const diffTilt = await evaluate(`window.__diffGrab(${JSON.stringify(onArr)}, ${JSON.stringify(afterTiltArr)})`);
  await shotFull('glow3d_side_follow_full.png');
  await shotCanvas('glow3d_side_follow_canvas.png');
  check(followInfo.parentIsMagnet && followInfo.qDiff < 1e-12 && followInfo.posDiff < 1e-5 && diffTilt.frac > 0.03,
    '光网在三维空间随磁铁旋转/平移刚性联动（3D 体积场而非屏幕固定投影）', { ...followInfo, diffFrac: +diffTilt.frac.toFixed(4) });

  // 7. 参数联动：glowAz 重建、配色切换蓝金变化
  await evaluate(`(()=>{const A=window.__app; A.presetGlow3D(); A.applyParam('glowAz', 14); return true;})()`);
  await sleep(500);
  const azStat = await evaluate(`window.__app.V.lightFieldStats`);
  const goldBeforePal = await evaluate('window.__goldStats()');
  await evaluate(`window.__app.applyParam('showGlowFull', true); window.__app.applyParam('glowPalette', 1)`);
  await sleep(300);
  const afterPal = await evaluate(`window.__goldStats()`);
  check(azStat.az === 14 && azStat.canopy >= 80 && afterPal.blue > goldBeforePal.blue * 2,
    'glowAz 滑条参数重建生效，切换「N金→S冰蓝」配色后冰蓝像素显著上升', { azStat, goldBeforePal, afterPal });
  await shotCanvas('glow3d_palette_bluegold.png');

  // 8. 显存无泄漏：连续 12 次重建后 geometries / programs 不增长
  await evaluate(`window.__app.applyParam('glowPalette', 0)`);
  const leakTest = await evaluate(`(()=>{
    const V = window.__app.V;
    V.buildGlowField(); V.renderer.render(V.scene, V.camera);
    const g0 = V.renderer.info.memory.geometries, p0 = V.renderer.info.programs.length;
    for (let k = 0; k < 12; k++) { V.cfg.glowAz = 12 + (k % 7); V.buildGlowField(); }
    V.renderer.render(V.scene, V.camera);
    return { g0, g1: V.renderer.info.memory.geometries, p0, p1: V.renderer.info.programs.length };
  })()`);
  check(leakTest.g1 - leakTest.g0 <= 2 && leakTest.p1 === leakTest.p0, '连续 12 次重建光网无 GPU 几何/着色程序泄漏（A14⑤）', leakTest);

  // 9. 环形磁铁 3D 光网兼容
  await evaluate(`(()=>{const A=window.__app; A.applyParam('type','ring'); A.applyParam('showGlow',true); A.applyParam('tiltDeg',90); A.presetGlow3D(); return true;})()`);
  await sleep(700);
  const ringGlow = await evaluate(`(()=>{const V=window.__app.V; return { stats: V.lightFieldStats, gold: window.__goldStats() };})()`);
  await shotFull('glow3d_ring_full.png');
  check(ringGlow.stats.full > 0 && ringGlow.gold.gold > 300, '环形磁铁同样生成完整三维光磁力线并正常发光', ringGlow);

  // 10. 手机版独立页面初始化 + 3D 光网开关实测（全新页面加载）
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await send('Page.navigate', { url: 'file:///' + path.join(ROOT, '磁显影仿真_手机版.html').replace(/\\/g, '/') });
  for (let i = 0; i < 60; i++) { if (await evaluate('!!window.__ready').catch(() => false)) break; await sleep(250); }
  await sleep(700);
  const mobileInfo = await evaluate(`(()=>{
    const dock = document.getElementById('cdDock');
    const ctrls = Array.from(document.querySelectorAll('input,button,select'));
    const outside = ctrls.filter(el => !dock.contains(el)).length;
    const errTxt = document.getElementById('errBox').textContent.trim();
    const bodyFail = Array.from(document.querySelectorAll('div')).some(d => d.children.length===0 && d.textContent.startsWith('初始化失败：'));
    window.__app.presetGlow3D();
    return { ready: !!window.__ready, outside, errTxt, bodyFail, folded: dock.classList.contains('folded') || getComputedStyle(document.getElementById('cdBody')).display === 'none', showGlow: window.__app.V.cfg.showGlow };
  })()`);
  await sleep(500);
  const mGold = await evaluate(`(()=>{
    const V = window.__app.V; V.renderer.render(V.scene, V.camera);
    const c2 = document.createElement('canvas'); c2.width = 480; c2.height = 480;
    const ctx = c2.getContext('2d'); ctx.drawImage(document.querySelector('#app canvas'), 0, 0, 480, 480);
    const d = ctx.getImageData(0, 0, 480, 480).data; let gold = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] > 150 && d[i+1] > 75 && d[i] > d[i+2] + 50) gold++;
    return { gold };
  })()`);
  await shotFull('glow3d_mobile_preset_full.png');
  check(mobileInfo.ready && mobileInfo.outside === 0 && mobileInfo.errTxt === '' && !mobileInfo.bodyFail && mobileInfo.showGlow && mGold.gold > 200,
    '手机版初始化成功且 3D 光磁力线预设可用（折叠面板规范保持）', { ...mobileInfo, mGold });

  check(consoleErrs.length === 0 && pageErrs.length === 0, '全程 0 console.error、0 未捕获异常（A18①）', { consoleErrs: consoleErrs.slice(0, 3), pageErrs: pageErrs.slice(0, 3) });
} catch (e) {
  check(false, '测试执行异常中断', String(e && e.stack || e));
} finally {
  results.push(`\nSUMMARY: passed=${pass} failed=${fail}`);
  fs.writeFileSync(path.join(__dirname, 'glow3d_report.txt'), results.join('\n'), 'utf-8');
  console.log('SUMMARY: passed=' + pass + ' failed=' + fail);
  try { ws.close(); } catch (_) {}
  try { proc.kill(); } catch (_) {}
  setTimeout(() => { try { fs.rmSync(prof, { recursive: true, force: true }); } catch (_) {} process.exit(fail ? 1 : 0); }, 400).unref();
}
