// dock.js —— 右侧参数浮窗（SOUL F13 / F14 / N241 / N199 / A12④）
// 判据保证：所有 button/input/select 均在 #cdDock 内；浮窗宽度变化同步 --cd-w 让位，画布不溢出到浮窗下。

const COLOR_MODES = [
  { v: 0, label: 'Ferrocell光丝显影' },
  { v: 1, label: '磁标势等势线Φ' },
  { v: 2, label: '法向漏磁|B·n|' },
  { v: 3, label: '场强|B|' }
];
const PLACE_MODES = [
  { v: 'north', label: 'N极正上方贴面' },
  { v: 'south', label: 'S极正上方贴面' },
  { v: 'bloch', label: 'Bloch中面' },
  { v: 'dish', label: '培养皿液层' }
];

function createDock(appApi) {
  const VIEW_ORDER = ['north', 'south', 'side', 'top', 'iso', 'glow'];
  const dock = document.getElementById('cdDock');
  const body = document.getElementById('cdBody');
  const state = {
    width: window.innerWidth <= 760 ? Math.min(270, Math.round(window.innerWidth * 0.68)) : 300,
    folded: window.innerWidth <= 760,
    viewName: 'north',
    splitTarget: 'main'
  };

  body.innerHTML = '';
  const mkEl = (tag, cls, parent, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    if (parent) parent.appendChild(e);
    return e;
  };
  const secTitle = (t) => mkEl('div', 'cd-sec', body, t);

  function addRange(parent, key, label, min, max, step) {
    const row = mkEl('div', 'p-row', parent);
    row.dataset.paramKey = key;
    const top = mkEl('div', 'p-top', row);
    mkEl('span', 'p-lab', top, label);
    const num = mkEl('input', '', top);
    num.type = 'number'; num.min = min; num.max = max; num.step = step;
    num.value = appApi.getCfg()[key];
    const rng = mkEl('input', '', row);
    rng.type = 'range'; rng.min = min; rng.max = max; rng.step = step;
    rng.value = appApi.getCfg()[key];
    rng.addEventListener('input', () => {
      num.value = rng.value;
      appApi.applyParam(key, parseFloat(rng.value));
    });
    // N241：数字输入口直接输入，与拖滑条走同一 applyParam
    num.addEventListener('change', () => {
      let v = parseFloat(num.value);
      if (!isFinite(v)) v = appApi.getCfg()[key];
      v = Math.max(min, Math.min(max, v));
      num.value = v; rng.value = v;
      appApi.applyParam(key, v);
    });
    row._sync = () => { const v = appApi.getCfg()[key]; rng.value = v; num.value = v; };
    return row;
  }

  function addCheck(parent, key, label) {
    const row = mkEl('div', 'p-row chk', parent);
    row.dataset.paramKey = key;
    const cb = mkEl('input');
    cb.type = 'checkbox'; cb.checked = !!appApi.getCfg()[key]; cb.id = 'chk_' + key;
    const lb = mkEl('label', '', row, label);
    lb.setAttribute('for', cb.id);
    row.insertBefore(cb, lb); // 原生 label[for] 点击一次只触发一次 cb.onchange，禁止再手动翻转
    cb.onchange = () => appApi.applyParam(key, cb.checked);
    row._sync = () => { cb.checked = !!appApi.getCfg()[key]; };
    return row;
  }

  function addBtns(parent, label, items, isOn, onPick, activeProp) {
    const row = mkEl('div', 'p-row', parent);
    if (label) mkEl('div', 'p-top', row, '').appendChild(mkEl('span', 'p-lab', null, label));
    const btns = mkEl('div', 'p-btns', row);
    const list = [];
    items.forEach(it => {
      const b = mkEl('button', isOn(it) ? 'on' : '', btns, it.label);
      b.type = 'button';
      b.dataset.val = String(it.v);
      b.onclick = () => {
        onPick(it.v);
        list.forEach((o, idx) => { o.classList.toggle('on', isOn(items[idx])); });
      };
      list.push(b);
    });
    row._sync = () => list.forEach((b, idx) => b.classList.toggle('on', isOn(items[idx])));
    row._buttons = list;
    return row;
  }

  // ---------- 1. 磁铁模型 ----------
  secTitle('磁铁模型');
  const typeRow = addBtns(body, '', [
    { v: 'bar', label: '条形磁铁' }, { v: 'ring', label: '环形磁铁' },
    { v: 'array', label: '多极阵列(论文图)' }
  ], it => it.v === appApi.getCfg().type, v => appApi.applyParam('type', v), false);
  const halfRow = addRange(body, 'half', '磁体半长 half', 0.8, 2.4, 0.05);
  const barFaceRow = addRange(body, 'barFaceR', '端面磁荷半径（决定两极黑腔大小）', 0.25, 1.25, 0.05);
  const rRow = addRange(body, 'R', '环半径 R', 0.8, 2.2, 0.05);
  // M 仅缩放 |B| 幅值，Gardi 光丝用归一化 B̂ 故 mode 0 下无效 → 随模式显隐
  const mRow = addRange(body, 'M', '磁化强度 M（仅场强/等势线档）', 0.6, 5.0, 0.1);
  addRange(body, 'soft', '极核软化半径（调极斑大小）', 0.12, 0.7, 0.01);
  const arrayRow = addBtns(body, '阵列构型（论文图）', [
    { v: 12, label: '12极 (外6大+内6小)' }, { v: 10, label: '10极 (外6大+内4小)' }
  ], it => it.v === appApi.getCfg().arrayN, v => appApi.applyParam('arrayN', v), false);
  const arrayViewRow = addCheck(body, 'arrayView', '论文黑底彩灯 + 磁极黑圆孔白环');
  const arrayOuterRow = addRange(body, 'arrayOuter', '外圈磁极环半径', 1.2, 2.4, 0.04);
  const arrayPoleRRow = addRange(body, 'arrayPoleR', '外圈磁极半径（黑圆孔大小）', 0.25, 0.7, 0.01);
  const tiltRow = addRange(body, 'tiltDeg', '磁铁倾角 tilt°（0横放 / 90竖直）', -90, 90, 1);
  const spinRow = addRange(body, 'spinDeg', '磁铁旋转角 spin°（对应「旋转磁铁」）', 0, 360, 1);

  // ---------- 2. 显影膜位置 ----------
  secTitle('显影膜位置（培养皿切面）');
  const placeRow = addBtns(body, '', PLACE_MODES, it => it.v === appApi.getCfg().placeMode, v => appApi.applyParam('placeMode', v), false);
  const showPlateRow = addCheck(body, 'showPlate', '显示显影膜');
  const gapRow = addRange(body, 'gap', '磁铁离显影切面距离 gap（±2）', -2.0, 2.0, 0.01);
  const plateYRow = addRange(body, 'plateY', '液层切面高度 plateY（越接近0磁铁越贴近液层）', -2.4, 2.8, 0.05);
  const filmSizeRow = addRange(body, 'filmSize', '显影液直径（培养皿口径）', 2.4, 8.0, 0.2);
  const discRRow = addRange(body, 'discR', '外盘暗环标定半径（曼陀罗盘径）', 1.2, 3.8, 0.05);

  // ---------- 3. 显色模型 ----------
  secTitle('显色模型（公式可切换对比）');
  const cmRow = addBtns(body, '', COLOR_MODES, it => it.v === appApi.getCfg().colorMode, v => appApi.applyParam('colorMode', v), false);
  const bgRow = addBtns(body, '', [{ v: true, label: '深底(显影液色)' }, { v: false, label: '白底' }],
    it => it.v === appApi.getCfg().bgDark, v => appApi.applyParam('bgDark', v), false);
  addRange(body, 'gain', '显影增益', 0.3, 2.2, 0.05);
  addRange(body, 'opacity', '显影膜不透明度', 0.1, 1.0, 0.02);
  const isoDenRow = addRange(body, 'isoDensity', '等势线密度', 1.0, 24.0, 0.5);

  // 动态模式参数区：A12④ 切换模式时重建对应滑块，隐藏/移除失效参数
  const modeHost = mkEl('div', '', body);
  modeHost.id = 'modeParamHost';
  const modeExtraRows = [];
  let lastBuiltCm = null;
  function rebuildModeParams() {
    const cm = appApi.getCfg().colorMode;
    if (lastBuiltCm === cm) return; // 仅在显色模型切换时重建，避免无谓 DOM 抖动
    lastBuiltCm = cm;
    // 清空并重建模式专属控件（杜绝「旧档滑条还挂着、调了没反应」）
    modeExtraRows.length = 0;
    modeHost.innerHTML = '';
    if (cm === 0) {
      mkEl('div', 'cd-sec', modeHost, 'Ferrocell 光丝（Gardi 严格判亮）');
      modeExtraRows.push(addBtns(modeHost, '灯环配色', [
        { v: 0, label: '暖金灯环' }, { v: 1, label: 'RGBY四色' }, { v: 2, label: '冷暖双组' }, { v: 3, label: '论文6色彩灯' }
      ], it => it.v === appApi.getCfg().ledPalette, v => appApi.applyParam('ledPalette', v), false));
      modeExtraRows.push(addRange(modeHost, 'ledN', 'LED 灯环灯数（1=单灯弧线实验）', 1, 48, 1));
      modeExtraRows.push(addRange(modeHost, 'ledRadius', '灯环半径', 1.5, 6.0, 0.05));
      modeExtraRows.push(addRange(modeHost, 'ledHeight', '灯环距液面高度（贴缘→高悬）', 0.15, 5.0, 0.05));
      modeExtraRows.push(addRange(modeHost, 'scatter', '针丝散射宽度 T（光丝锐度）', 0.004, 0.08, 0.002));
      modeExtraRows.push(addRange(modeHost, 'reflectMix', 'Gardi 反射光丝强度', 0.2, 6.0, 0.05));
      modeExtraRows.push(addCheck(modeHost, 'paperDark', '黑底显影（两极纯黑腔）'));
      mkEl('div', 'legend-note', modeHost, 'Gardi 原论文式(2)(3)：针丝长轴沿同一 B=−∇Φ，点亮条件 |B̂·N̂|<T，N̂=normalize((o−p)−(p−L))，逐灯平均（average colors）；与 3D 磁力线严格同源（同一 B(r)）；文献称亮线与磁场约 90° 偏移，受灯位/眼位影响非逐点严格（Ferrocell 官方 / Condens. Matter 2022, 7(1), 28）。');
    } else if (cm === 1) {
      mkEl('div', 'cd-sec', modeHost, '磁标势 Φ_m 等势线（与磁力线正交 90°）');
      mkEl('div', 'legend-note', modeHost, '色阶：橙红 = 正标势（N极侧），蓝 = 负标势（S极侧）；亮线 = Φ 等势线，仅由同一 PhiLocal 计算。');
    } else if (cm === 2) {
      mkEl('div', 'cd-sec', modeHost, '磁光指示膜参数');
      modeExtraRows.push(addRange(modeHost, 'absorb', '微粒吸收系数', 0.2, 4.0, 0.05));
      mkEl('div', 'legend-note', modeHost, '透射率随法向漏磁通 |B·n| 增大而下降（无手搓假黑斑）。');
    } else {
      mkEl('div', 'cd-sec', modeHost, '磁场强度模 |B|');
      mkEl('div', 'legend-note', modeHost, '按 log(1+|B|) 连续色阶显示磁场大小。');
    }
  }

  // ---------- 4. 磁力线 ----------
  secTitle('磁力线（B = −∇Φ 同源）');
  addCheck(body, 'showLines', '显示磁力线');
  const linesDensityRow = addRange(body, 'density', '磁力线根数', 6, 40, 1);
  const linesStepsRow = addRange(body, 'steps', '磁力线积分步数', 60, 500, 10);
  const linesOpacityRow = addRange(body, 'lineOpacity', '磁力线透明度', 0.15, 1.0, 0.05);
  addCheck(body, 'showLabels', 'N/S 极标注');

  // ---------- 4.5 3D 全空间光磁力线（非 2D 投影，独立可开关） ----------
  secTitle('3D 光磁力线（全空间立体 · 非2D投影）');
  addCheck(body, 'showGlow', '显示 3D 全空间光磁力线（总开关）');
  const glowFullRow = addCheck(body, 'showGlowFull', '含 N→S 全空间闭合回流光线束');
  const bGlowPreset = mkEl('button', 'cd-wide-btn', body, '✨ 一键开启 3D 光网穹顶全景（完整包裹）');
  bGlowPreset.type = 'button'; bGlowPreset.style.width = '100%'; bGlowPreset.style.margin = '6px 0 8px'; bGlowPreset.style.padding = '7px 8px';
  bGlowPreset.onclick = () => appApi.presetGlow3D();
  const bSame = mkEl('button', 'cd-wide-btn', body, '🔗 3D+2D 同源对照（同一 B 场）');
  bSame.type = 'button'; bSame.style.width = '100%'; bSame.style.margin = '0 0 8px'; bSame.style.padding = '7px 8px';
  bSame.onclick = () => appApi.presetSameSource();
  const bArray = mkEl('button', 'cd-wide-btn', body, '🌀 一键复现论文多极阵列 Ferrocell 仿真');
  bArray.type = 'button'; bArray.style.width = '100%'; bArray.style.margin = '0 0 8px'; bArray.style.padding = '7px 8px';
  bArray.onclick = () => appApi.presetArray();
  const bDipole = mkEl('button', 'cd-wide-btn', body, '⬛ 一键复现 N/S 左右偶极俯视（两极纯黑腔）');
  bDipole.type = 'button'; bDipole.style.width = '100%'; bDipole.style.margin = '0 0 8px'; bDipole.style.padding = '7px 8px';
  bDipole.onclick = () => appApi.presetDipoleFig4();
  const glowAzRow = addRange(body, 'glowAz', '方位经线根数（3D 环绕密度）', 8, 48, 1);
  const glowRimRow = addRange(body, 'glowRim', '穹顶光网外缘半径', 1.8, 5.0, 0.1);
  const glowWidthRow = addRange(body, 'glowWidth', '光丝辉光宽度 px', 2, 20, 0.5);
  const glowGainRow = addRange(body, 'glowGain', '光丝发光亮度', 0.2, 2.5, 0.05);
  const glowPaletteRow = addBtns(body, '光线配色', [
    { v: 0, label: '参考图暖金' }, { v: 1, label: 'N金→S冰蓝' }
  ], it => it.v === appApi.getCfg().glowPalette, v => appApi.applyParam('glowPalette', v), false);
  mkEl('div', 'legend-note', body, '所有光线沿同一 B=−∇Φ 在三维空间积分成完整 N→S 闭合回流线束（非 2D 投影），随磁铁平移/倾角/自转整体联动；取消「显示显影膜」可看纯 3D 立体光场。');

  // ---------- 5. 视角预设 ----------
  secTitle('视角预设（N207 自动送到眼前）');
  const viewRow = addBtns(body, '', [
    { v: 'north', label: 'N极正视' }, { v: 'south', label: 'S极正视' },
    { v: 'side', label: '侧视' }, { v: 'top', label: '俯视' }, { v: 'iso', label: '斜视' }, { v: 'glow', label: '3D光网仰视' }
  ], it => false, v => { state.viewName = v; appApi.setView(v); }, false);

  // ---------- 6. 交互与分屏（全部在 dock 内） ----------
  secTitle('播放 / 交互控制');
  const targetRow = addBtns(body, '分屏控制目标（左右独立调参）', [
    { v: 'main', label: '主视图' }, { v: 'L', label: '左半' }, { v: 'R', label: '右半' }
  ], it => it.v === state.splitTarget, v => appApi.setSplitTarget(v), false);
  targetRow.style.display = 'none';
  dock._setSplitTarget = (t) => {
    state.splitTarget = t;
    targetRow.style.display = appApi.isSplitOpen() ? '' : 'none';
    targetRow._sync();
  };
  const ctrlBtns = mkEl('div', 'p-btns', body);
  const bSpin = mkEl('button', '', ctrlBtns, '▶ 旋转磁铁'); bSpin.type = 'button';
  const bDrag = mkEl('button', '', ctrlBtns, '✋ 拖动磁铁'); bDrag.type = 'button';
  const ctrlBtns2 = mkEl('div', 'p-btns', body);
  const bSplit = mkEl('button', '', ctrlBtns2, '⚡ 分屏对比'); bSplit.type = 'button';
  const bResetPos = mkEl('button', '', ctrlBtns2, '↺ 复位磁铁'); bResetPos.type = 'button';
  const bResetAll = mkEl('button', '', body, '↺ 恢复全部默认参数'); bResetAll.type = 'button'; bResetAll.style.marginTop = '6px';

  bSpin.onclick = () => { const on = appApi.toggleSpin(); bSpin.classList.toggle('on', on); bSpin.textContent = on ? '⏸ 暂停旋转' : '▶ 旋转磁铁'; };
  dock._syncSpinButton = (on) => { bSpin.classList.toggle('on', !!on); bSpin.textContent = on ? '⏸ 暂停旋转' : '▶ 旋转磁铁'; };
  dock._syncSpinValue = () => { if (spinRow._sync) spinRow._sync(); };
  bDrag.onclick = () => { const on = appApi.toggleDrag(); bDrag.classList.toggle('on', on); };
  bSplit.onclick = () => { const on = appApi.toggleSplit(); bSplit.classList.toggle('on', on); bSplit.textContent = on ? '✕ 关闭分屏' : '⚡ 分屏对比'; };
  bResetPos.onclick = () => appApi.resetMagnet();
  bResetAll.onclick = () => {
    appApi.resetAll();
    syncAllControls();
  };

  // ---------- 折叠 / 展开 / 左缘调宽 ----------
  const head = dock.querySelector('.cd-head');
  const bToggle = document.getElementById('cdToggle');
  bToggle.onclick = () => {
    state.folded = !state.folded;
    applyLayoutWidth();
  };
  const grip = document.getElementById('cdGrip');
  grip.addEventListener('pointerdown', e => {
    if (state.folded) return;
    e.preventDefault();
    const sx = e.clientX, sw = state.width;
    const move = ev => {
      state.width = Math.max(240, Math.min(Math.min(560, window.innerWidth - 120), sw + (sx - ev.clientX)));
      applyLayoutWidth();
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  });

  function applyLayoutWidth() {
    const cssW = state.folded ? '40px' : state.width + 'px';
    document.documentElement.style.setProperty('--cd-w', cssW);
    dock.classList.toggle('folded', state.folded);
    bToggle.textContent = state.folded ? '参\n数' : '—';
    bToggle.title = state.folded ? '展开右侧参数浮窗' : '收起右侧参数浮窗';
    if (appApi.onLayout) appApi.onLayout();
  }

  function syncVisibility() {
    const tp = appApi.getCfg().type;
    halfRow.style.display = tp === 'bar' ? '' : 'none';
    barFaceRow.style.display = tp === 'bar' ? '' : 'none';
    rRow.style.display = tp === 'ring' ? '' : 'none';
    const isArr = tp === 'array';
    arrayRow.style.display = isArr ? '' : 'none';
    arrayViewRow.style.display = isArr ? '' : 'none';
    arrayOuterRow.style.display = isArr ? '' : 'none';
    arrayPoleRRow.style.display = isArr ? '' : 'none';
    const pm = appApi.getCfg().placeMode;
    gapRow.style.display = (pm === 'north' || pm === 'south') ? '' : 'none';
    plateYRow.style.display = pm === 'dish' ? '' : 'none';
    const cm = appApi.getCfg().colorMode;
    const c = appApi.getCfg();
    // A12④：M 只缩放 |B| 幅值；mode 0 用归一化 B̂ 故严格无效，仅 mode 1/2/3 生效
    mRow.style.display = (cm === 0) ? 'none' : '';
    isoDenRow.style.display = (cm === 1 || cm === 2) ? '' : 'none';
    discRRow.style.display = (cm === 0) ? '' : 'none';
    const showLines = !!c.showLines;
    linesDensityRow.style.display = showLines ? '' : 'none';
    linesStepsRow.style.display = showLines ? '' : 'none';
    linesOpacityRow.style.display = showLines ? '' : 'none';
    const showGlow = !!c.showGlow;
    glowFullRow.style.display = showGlow ? '' : 'none';
    glowAzRow.style.display = showGlow ? '' : 'none';
    glowRimRow.style.display = showGlow ? '' : 'none';
    glowWidthRow.style.display = showGlow ? '' : 'none';
    glowGainRow.style.display = showGlow ? '' : 'none';
    glowPaletteRow.style.display = showGlow ? '' : 'none';
    rebuildModeParams();
    modeExtraRows.forEach(r => { if (r._sync) r._sync(); });
  }
  // 只回读数值与按钮高亮，绝不重建 DOM（避免拖动中的滑条被 innerHTML 重建打断）
  function syncValues() {
    body.querySelectorAll('.p-row').forEach(r => { if (r._sync) r._sync(); });
    modeExtraRows.forEach(r => { if (r._sync) r._sync(); });
    viewRow._buttons.forEach((b, i) => b.classList.toggle('on', VIEW_ORDER[i] === state.viewName));
  }
  function syncAllControls() { syncValues(); syncVisibility(); }

  // 对外接口
  dock._syncControls = syncAllControls;
  dock._syncVisibility = syncVisibility;
  dock._syncValues = syncValues;
  dock._applyLayoutWidth = applyLayoutWidth;
  dock._setViewHighlight = (v) => {
    state.viewName = v;
    viewRow._buttons.forEach((b, i) => b.classList.toggle('on', VIEW_ORDER[i] === v));
  };

  applyLayoutWidth();
  syncAllControls();

  window.addEventListener('resize', () => {
    if (!state.folded) state.width = Math.min(state.width, window.innerWidth - 80);
    applyLayoutWidth();
  });

  return dock;
}
