// QA 验收脚本：--headless=new + 独立 mkdtemp profile + 全流日志 + Browser.close（F18 / A16 / A14 / F14）
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const SHOTS = path.join(ROOT, '_shots');
fs.mkdirSync(SHOTS, { recursive: true });

const CHROME_CANDIDATES = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Google/Chrome/Application/chrome.exe') : ''
];
const chromePath = CHROME_CANDIDATES.find(p => p && fs.existsSync(p));
if (!chromePath) { console.error('NO_CHROME_FOUND'); process.exit(2); }

const port = 17300 + Math.floor(Math.random() * 500);
const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'ferrocell-qa-'));
const logStream = fs.createWriteStream(path.join(__dirname, 'qa_chrome.log'));
logStream.write('CHROME=' + chromePath + '\nPROFILE=' + prof + '\nPORT=' + port + '\n');

const proc = spawn(chromePath, [
  '--headless=new', '--no-first-run', '--no-default-browser-check', '--no-sandbox',
  '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--allow-file-access-from-files',
  '--window-size=1440,900', '--user-data-dir=' + prof, '--remote-debugging-port=' + port, 'about:blank'
], { stdio: ['ignore', 'pipe', 'pipe'] });
proc.stdout.on('data', d => logStream.write(d));
proc.stderr.on('data', d => logStream.write(d));

const sleep = ms => new Promise(r => setTimeout(r, ms));
let targetInfo = null;
for (let i = 0; i < 60; i++) {
  try {
    const r = await fetch(`http://127.0.0.1:${port}/json/list`);
    const list = await r.json();
    targetInfo = list.find(t => t.type === 'page');
    if (targetInfo) break;
  } catch (_) {}
  await sleep(300);
}
if (!targetInfo) { logStream.end(); proc.kill(); console.error('NO_CDP_TARGET'); process.exit(3); }

const ws = new WebSocket(targetInfo.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.addEventListener('open', res); ws.addEventListener('error', rej); });

let seq = 0; const pending = new Map();
const errors = [];
ws.addEventListener('message', ev => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) {
    const p = pending.get(m.id); pending.delete(m.id);
    if (m.error) p.reject(new Error(JSON.stringify(m.error))); else p.resolve(m.result);
  } else if (m.method === 'Runtime.exceptionThrown') {
    errors.push(JSON.stringify(m.params.exceptionDetails).slice(0, 400));
  } else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
    // Three.js ShaderMaterial 编译/链接失败只打 console.error，不抛 window.onerror（本次漏检根因）
    errors.push('console.error: ' + (m.params.args || []).map(a => a.value || a.description || '').join(' ').slice(0, 300));
  }
});
function send(method, params = {}) {
  const id = ++seq;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
}
async function evaluate(expr) {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error('EVAL_ERR: ' + JSON.stringify(r.exceptionDetails).slice(0, 500) + '\nEXPR=' + expr.slice(0, 200));
  return r.result.value;
}
async function waitReady() {
  for (let i = 0; i < 80; i++) {
    const ok = await evaluate('!!window.__ready');
    if (ok) return;
    await sleep(250);
  }
  throw new Error('Page __ready timeout');
}
async function shot(name, canvasOnly) {
  await sleep(650); // 等渲染多帧稳定
  let b64;
  if (canvasOnly) {
    b64 = await evaluate(`(()=>{const c=document.querySelector('#app canvas');return c.toDataURL('image/png').split(',')[1];})()`);
  } else {
    const r = await send('Page.captureScreenshot', { format: 'png' });
    b64 = r.data;
  }
  const f = path.join(SHOTS, name);
  fs.writeFileSync(f, Buffer.from(b64, 'base64'));
  return { file: f, bytes: fs.statSync(f).size };
}

await send('Runtime.enable'); await send('Page.enable');
let passed = 0, failed = 0;
const results = [];
function check(cond, label, extra) {
  if (cond) { passed++; results.push('PASS ' + label + (extra !== undefined ? ' (' + extra + ')' : '')); }
  else { failed++; results.push('FAIL ' + label + (extra !== undefined ? ' (' + extra + ')' : '')); }
}

const urlDesk = 'file:///' + path.join(ROOT, '磁显影仿真_桌面版.html').replace(/\\/g, '/');
await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url: urlDesk });
await waitReady();
await sleep(800);

// 1. 右浮窗 DOM 归属与几何（F13/F14）
const layout = await evaluate(`(()=>{
  const dock=document.getElementById('cdDock');
  const ctrls=[...document.querySelectorAll('input,button,select')];
  const outside=ctrls.filter(el=>!dock.contains(el)).map(el=>el.id||el.outerHTML.slice(0,50));
  const c=document.querySelector('#app canvas');
  const cr=c.getBoundingClientRect(), dr=dock.getBoundingClientRect();
  return {totalCtrl:ctrls.length, outside, cw:cr.width, ch:cr.height,
    cLeft:cr.left,cTop:cr.top,cRight:cr.right,cBottom:cr.bottom, dLeft:dr.left, dW:dr.width,
    vw:innerWidth, vh:innerHeight,
    hudHasCtrl: !!document.querySelector('#resHud input, #resHud button')};
})()`);
check(layout.outside.length === 0, '全部 input/button/select 归属 #cdDock（0 漏网）', layout.totalCtrl + ' 个控件');
check(layout.cRight < layout.dLeft && layout.cLeft >= 0 && layout.cTop >= 0 && layout.cBottom <= layout.vh + 1,
  '画布在视口内且 max(canvas.right) < dock.left（不与浮窗同侧）', `cRight=${layout.cRight}, dLeft=${layout.dLeft}`);
check(!layout.hudHasCtrl, '左上结果牌为纯只读（无 input/button）');

// 2. 默认 N 极贴面截图（整页 + 画布）
const s1 = await shot('01_desktop_north_ferrocell.png', false);
const c1 = await shot('01_canvas.png', true);
// 显影膜必须真实参与渲染：① 无链接失败程序 ② 膜可见 ③ 画面中心像素为暖陶土色而非磁铁红盖或背景
const filmRender = await evaluate(`(()=>{
  const A=window.__app, cv=document.querySelector('#app canvas');
  const t=document.createElement('canvas'); t.width=cv.width; t.height=cv.height;
  const ctx=t.getContext('2d'); ctx.drawImage(cv,0,0);
  const d=ctx.getImageData(Math.floor(cv.width/2)-15, Math.floor(cv.height/2)-15, 30, 30).data;
  let r=0,g=0,b=0; const n=d.length/4;
  for(let i=0;i<d.length;i+=4){ r+=d[i]; g+=d[i+1]; b+=d[i+2]; }
  const progs=A.V.renderer.info.programs||[];
  const badProg=progs.filter(p=>p.diagnostics && p.diagnostics.runnable===false).length;
  return {avg:[Math.round(r/n),Math.round(g/n),Math.round(b/n)], filmVis:!!(A.V.activeFilm&&A.V.activeFilm.visible), progCount:progs.length, badProg};
})()`);
check(filmRender.filmVis && filmRender.badProg === 0 && filmRender.avg[0] > 100 && filmRender.avg[1] > 50 && filmRender.avg[2] > 44 && (filmRender.avg[0] - filmRender.avg[1]) > 20,
  'N极贴面显影膜真实渲染（程序链接正常 + 中心像素暖陶土色而非裸露磁铁红盖/空背景）', JSON.stringify(filmRender));

// 3. 折叠 / 展开（--cd-w 让位与宽度同步）
const foldTest = await evaluate(`(()=>{
  const dock=document.getElementById('cdDock');
  const w0=dock.getBoundingClientRect().width, cr0=document.querySelector('#app canvas').getBoundingClientRect().right;
  document.getElementById('cdToggle').click();
  return new Promise(r=>setTimeout(()=>{
    const w1=dock.getBoundingClientRect().width, cr1=document.querySelector('#app canvas').getBoundingClientRect().right;
    const dr1=dock.getBoundingClientRect().left;
    document.getElementById('cdToggle').click();
    setTimeout(()=>{
      const w2=dock.getBoundingClientRect().width;
      r({w0,w1,w2,cr0,cr1,dr1,okWhenFolded:cr1<=dr1+0.5});
    },120);
  },120));
})()`);
check(foldTest.w1 < foldTest.w0 * 0.4 && foldTest.w2 > 250 && foldTest.okWhenFolded,
  '浮窗收起/展开宽度切换正确且画布让位跟随 --cd-w', JSON.stringify(foldTest));

// 4. 左缘拖宽（真实 CDP 鼠标拖拽）
const gripRect = await evaluate(`JSON.stringify(document.getElementById('cdGrip').getBoundingClientRect())`).then(JSON.parse);
await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: gripRect.left + 4, y: 300, button: 'left', clickCount: 1 });
await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: gripRect.left - 56, y: 300, button: 'left', buttons: 1 });
await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: gripRect.left - 56, y: 300, button: 'left', clickCount: 1 });
await sleep(200);
const widthAfterDrag = await evaluate(`({dw:document.getElementById('cdDock').getBoundingClientRect().width, cr:document.querySelector('#app canvas').getBoundingClientRect().right, dl:document.getElementById('cdDock').getBoundingClientRect().left})`);
check(Math.abs(widthAfterDrag.dw - (layout.dW + 60)) < 4 && widthAfterDrag.cr < widthAfterDrag.dl,
  '拖左缘手柄 60px 浮窗宽度实时增大且画布同步让位', JSON.stringify(widthAfterDrag));

// 5. 数字输入口 N241 + A12④：M 在光丝档隐藏、在等势线档显示且数字输入与滑条同源
const n241 = await evaluate(`(()=>{
  const A=window.__app, mRow=document.querySelector('.p-row[data-param-key="M"]');
  const hiddenAt0 = mRow.getBoundingClientRect().height === 0;
  A.applyParam('colorMode', 1);
  const shownAt1 = mRow.getBoundingClientRect().height > 0;
  const row=mRow.querySelector('input[type=range]');
  const num=mRow.querySelector('input[type=number]');
  num.value='3.7'; num.dispatchEvent(new Event('change',{bubbles:true}));
  const out={hiddenAt0,shownAt1,cfgM:A.V.cfg.M,rangeVal:row.value};
  A.applyParam('M', 2.2); A.applyParam('colorMode', 0);
  return out;
})()`);
check(n241.hiddenAt0 && n241.shownAt1 && n241.cfgM === 3.7 && Math.abs(parseFloat(n241.rangeVal) - 3.7) < 1e-6,
  'N241 数字输入口与滑条同源同步（且 M 随生效模式显隐）', JSON.stringify(n241));

// 6. 显色模式切换：A12④ 按模式重建参数控件 + 画布像素变化
const modeTest = await evaluate(`(()=>{
  const A=window.__app, c=document.querySelector('#app canvas');
  A.applyParam('M', 2.2);
  // 回 Ferrocell 并恢复灯环参数看默认
  A.applyParam('colorMode', 0);
  const hasLedAt0 = !!document.querySelector('#modeParamHost .p-row[data-param-key="ledHeight"]');
  A.applyParam('colorMode', 2); // 法向漏磁
  const ledStillThereAt2 = !!document.querySelector('#modeParamHost .p-row[data-param-key="ledHeight"]');
  const hasAbsorb = [...document.querySelectorAll('#modeParamHost input[type=range]')].some(i=>i.min==='0.2');
  A.applyParam('colorMode', 1); // 磁标势等势线
  return {hasLedAt0, ledStillThereAt2, hasAbsorb, cm:A.V.cfg.colorMode};
})()`);
await sleep(300);
check(modeTest.hasLedAt0 && !modeTest.ledStillThereAt2 && modeTest.hasAbsorb && modeTest.cm === 1,
  'A12④ 切显色模式后专属滑条重建（Ferrocell 滑条已移除、漏磁滑条出现）', JSON.stringify(modeTest));

// 6b. A12④ 总开关关闭时子控件隐藏（RSI 参数体系自评迭代）
const visTest = await evaluate(`(()=>{
  const A=window.__app, vis=k=>{const r=document.querySelector('.p-row[data-param-key="'+k+'"]');return r?r.getBoundingClientRect().height>0:false;};
  const l0=A.V.cfg.showLines, g0=A.V.cfg.showGlow;
  A.applyParam('showLines',false); A.applyParam('showGlow',false);
  const off={density:vis('density'),steps:vis('steps'),lineOpacity:vis('lineOpacity'),
    glowFull:vis('showGlowFull'),glowAz:vis('glowAz'),glowRim:vis('glowRim'),glowGain:vis('glowGain')};
  A.applyParam('showLines',true); A.applyParam('showGlow',true);
  const on={density:vis('density'),steps:vis('steps'),lineOpacity:vis('lineOpacity'),
    glowFull:vis('showGlowFull'),glowAz:vis('glowAz'),glowRim:vis('glowRim'),glowGain:vis('glowGain')};
  A.applyParam('showLines',l0); A.applyParam('showGlow',g0);
  return {off,on};
})()`);
check(Object.values(visTest.off).every(v=>!v) && Object.values(visTest.on).every(v=>v),
  'A12④ 磁力线/3D光网子控件随总开关显隐（无死参数挂在面板）', JSON.stringify(visTest));

const s2 = await shot('02_isopotential_side.png', false);
const c2 = await shot('02_canvas.png', true);
check(s1.bytes > 50000 && c1.bytes > 20000 && Buffer.compare(fs.readFileSync(c1.file), fs.readFileSync(c2.file)) !== 0,
  '画布截图非空且不同模式像素差异明显（非同一张图）', `c1=${c1.bytes}B, c2=${c2.bytes}B`);

// 7. 培养皿液层 + 播放转动（Q10「播放没有图」回归测试）
const spinTest = await evaluate(`(async()=>{
  const A=window.__app, c=document.querySelector('#app canvas');
  A.applyParam('colorMode',0);
  const before=c.toDataURL('image/png');
  // 通过真实按钮点击触发播放
  const btns=[...document.querySelectorAll('#cdDock button')];
  const bSpin=btns.find(b=>b.textContent.includes('旋转磁铁'));
  bSpin.click();
  await new Promise(r=>setTimeout(r,900));
  const after=c.toDataURL('image/png');
  const pm=A.V.cfg.placeMode;
  // 关闭播放恢复静态
  bSpin.click();
  return {spinChanged:before!==after, placeMode:pm, spinningStopped:!A.isSpinning()};
})()`);
check(spinTest.spinChanged && spinTest.placeMode === 'dish' && spinTest.spinningStopped,
  '播放旋转时培养皿显影与磁力线真实变化、自动切到有液层的视角', JSON.stringify(spinTest));
await shot('03_dish_spin_scene.png', false);

// 8. 分屏 overlay 三态（F16）
const splitTest = await evaluate(`(()=>{
  const el=document.getElementById('split'), b=[...document.querySelectorAll('#cdDock button')].find(x=>x.textContent.includes('分屏')||x.textContent.includes('关闭分屏'));
  const d0=getComputedStyle(el).display;
  b.click(); const d1=getComputedStyle(el).display;
  // 关闭后检查正文（浮窗外）依然无按钮
  const b2=[...document.querySelectorAll('#cdDock button')].find(x=>x.textContent.includes('关闭分屏'));
  b2.click(); const d2=getComputedStyle(el).display;
  const all=[...document.querySelectorAll('button,input,select')].filter(e=>!document.getElementById('cdDock').contains(e)).length;
  return {d0,d1,d2, outsideCount:all};
})()`);
check(splitTest.d0 === 'none' && splitTest.d1 !== 'none' && splitTest.d2 === 'none' && splitTest.outsideCount === 0,
  '分屏 overlay display 三态 none→block→none，且开/关后浮窗外按钮数仍为 0', JSON.stringify(splitTest));

// 8.5 A12④ placeMode 显隐同步 + 复选框 label 单击单次翻转（防双翻转）
const uiSync = await evaluate(`(()=>{
  const disp = key => { const r=document.querySelector('.p-row[data-param-key="'+key+'"]'); return r ? getComputedStyle(r).display : 'MISSING'; };
  document.querySelector('#cdDock button[data-val="dish"]').click();
  const dishState = { gap: disp('gap'), plateY: disp('plateY'), place: window.__app.V.cfg.placeMode };
  const s0 = window.__app.V.cfg.showLines;
  document.querySelector('label[for="chk_showLines"]').click();
  const s1 = window.__app.V.cfg.showLines;
  const cbChecked = document.getElementById('chk_showLines').checked;
  document.querySelector('#cdDock button[data-val="north"]').click();
  const northState = { gap: disp('gap'), plateY: disp('plateY') };
  return {dishState, flippedOnce: (s1 === !s0) && (cbChecked === s1), northState};
})()`);
check(uiSync.dishState.place === 'dish' && uiSync.dishState.gap === 'none' && uiSync.dishState.plateY !== 'none' && uiSync.dishState.plateY !== 'MISSING' &&
      uiSync.northState.gap !== 'none' && uiSync.northState.plateY === 'none' && uiSync.flippedOnce,
  'A12④ placeMode 按钮点击同步显隐 gap/plateY，label 单击复选框只翻转一次', JSON.stringify(uiSync));

// 8.6 已移除双极ζ纯公式档 / 纯 Gardi 光丝 / 单灯闭合弧线 / 距离变化像素断言
const m4Vis = await evaluate(`(()=>{
  const btns=[...document.querySelectorAll('#cdDock button')].map(b=>b.textContent);
  return { mode4:btns.some(t=>t.includes('双极ζ')), mode4Btn:btns.some(t=>t.includes('纯公式')),
    ferroBtn:btns.some(t=>t.includes('Ferrocell光丝显影')),
    weave:btns.some(t=>t.includes('经纬光环编织穹顶')),
    gapRow:document.querySelector('.p-row[data-param-key="gap"] input[type=range]')?.getAttribute('min') + '..' +
           document.querySelector('.p-row[data-param-key="gap"] input[type=range]')?.getAttribute('max'),
    defaultPalette:window.__app.V.cfg.ledPalette };
})()`);
await sleep(300);
check(!m4Vis.mode4 && !m4Vis.mode4Btn && !m4Vis.weave && m4Vis.ferroBtn && m4Vis.gapRow === '-2..2' && m4Vis.defaultPalette === 3,
  '界面精简：双极ζ/经纬伞面已移除、按钮改名、gap 范围 ±2、默认 6 色彩灯', JSON.stringify(m4Vis));

await evaluate(`(()=>{const A=window.__app; A.applyParam('colorMode',0); A.applyParam('spiralMix',0); A.applyParam('reflectMix',1.1); A.setView('north'); return true;})()`);
await shot('07_pure_gardi.png', true);
await evaluate(`(()=>{const A=window.__app; A.applyParam('ledN',1); return true;})()`);
await shot('08_led1_gardi.png', true);
const distPx = await evaluate(`(()=>{
  const A=window.__app, c=document.querySelector('#app canvas');
  A.applyParam('ledN',36); A.applyParam('spiralMix',0.85); A.applyParam('reflectMix',0.75);
  A.applyParam('gap',0.10); A.setView('north');
  A.V.renderer.render(A.V.scene,A.V.camera);
  const p1=c.toDataURL('image/png');
  A.applyParam('gap',0.65);
  A.V.renderer.render(A.V.scene,A.V.camera);
  const p2=c.toDataURL('image/png');
  const wp=A.V.activeFilm.getWorldPosition(new THREE.Vector3()).project(A.V.camera);
  return {differs:p1!==p2, ndcX:+wp.x.toFixed(3), ndcY:+wp.y.toFixed(3), gap:A.V.cfg.gap};
})()`);
check(distPx.differs && Math.abs(distPx.ndcX) < 0.12 && Math.abs(distPx.ndcY) < 0.12,
  '调磁铁离切面距离 gap 0.10→0.65 画布像素自动改变且膜心居中不跑位', JSON.stringify(distPx));

// 9. 手机版窄屏验证（390×844）
const urlMob = 'file:///' + path.join(ROOT, '磁显影仿真_手机版.html').replace(/\\/g, '/');
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
await send('Page.navigate', { url: urlMob });
await waitReady();
await sleep(800);
const mob = await evaluate(`(()=>{
  const dock=document.getElementById('cdDock'), c=document.querySelector('#app canvas').getBoundingClientRect(), d=dock.getBoundingClientRect();
  const out=[...document.querySelectorAll('input,button,select')].filter(e=>!dock.contains(e)).length;
  return {folded:dock.classList.contains('folded'), cRight:c.right, dLeft:d.left, out, dW:d.width, cw:c.width};
})()`);
check(mob.folded && mob.out === 0 && mob.cRight < mob.dLeft, '手机版默认折叠为右侧「参数」窄条，画布铺满剩余宽度', JSON.stringify(mob));
await shot('04_mobile_folded.png', false);
await evaluate(`document.getElementById('cdToggle').click()`);
await sleep(300);
const mobOpen = await evaluate(`(()=>{const d=document.getElementById('cdDock').getBoundingClientRect(),c=document.querySelector('#app canvas').getBoundingClientRect();return {dw:d.width,cr:c.right,dl:d.left};})()`);
check(!mobOpen.folded || mobOpen.dw > 200 && mobOpen.cr < mobOpen.dl, '手机版点开参数后展开抽屉且画布仍不侵入浮窗区', JSON.stringify(mobOpen));
await shot('05_mobile_open.png', false);

check(errors.length === 0, '全流程 0 未捕获运行时异常', errors.join(' | ') || 'none');

const report = results.join('\n') + `\n\nSUMMARY: passed=${passed} failed=${failed}\n`;
fs.writeFileSync(path.join(ROOT, 'tests/qa_report.txt'), report);
console.log(report);

try { await Promise.race([send('Browser.close'), sleep(1200)]); } catch (_) {}
logStream.end();
try { ws.close(); } catch (_) {}
try { if (!proc.killed) proc.kill(); } catch (_) {}
try { fs.rmSync(prof, { recursive: true, force: true }); } catch (_) {}
process.exit(failed ? 1 : 0);
