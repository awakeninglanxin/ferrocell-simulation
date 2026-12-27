// main.js —— 主控制：applyParam 唯一入口、播放、拖动、分屏、只读结果 HUD
(function () {
  'use strict';

  const errBox = document.getElementById('errBox');
  function showError(msg) {
    if (!errBox) return;
    errBox.style.display = 'block';
    errBox.textContent = '⚠️ 运行错误：' + msg;
  }
  window.onerror = function (msg, src, line, col) {
    showError(msg + ' @' + line + ':' + col);
    return false;
  };

  function toast(msg) {
    let t = document.getElementById('toast');
    if (!t) { t = document.createElement('div'); t.id = 'toast'; document.body.appendChild(t); }
    t.textContent = msg; t.classList.add('show');
    clearTimeout(t._tm); t._tm = setTimeout(() => t.classList.remove('show'), 1700);
  }

  const PLACE_TEXT = { north: 'N极正上方贴面', south: 'S极正上方贴面', bloch: 'Bloch中面', dish: '培养皿水平液层' };
  const COLOR_TEXT = ['Ferrocell光丝显影', '磁标势等势线 Φ_m', '法向漏磁 |B·n|', '场强 |B|'];

  const mainCfg = defaultCfg({ placeMode: 'north', colorMode: 0 });
  let V = null, dock = null;
  let spinMode = false, spinAngle = 0, dragMode = false;
  let splitViews = [], splitOpen = false, splitTarget = 'main';
  let linesTimer = null, glowTimer = null;
  const clock = new THREE.Clock();
  let fpsFrames = 0, fpsTime = 0, lastHudTime = 0;
  window.__frameCount = 0;

  function scheduleLines() {
    clearTimeout(linesTimer);
    linesTimer = setTimeout(() => { if (V) V.buildLines(); }, 110);
  }

  function scheduleGlow() {
    clearTimeout(glowTimer);
    glowTimer = setTimeout(() => { if (V) V.buildGlowField(); }, 130);
  }

  function getTargetView() {
    return splitTarget === 'L' && splitViews[0] ? splitViews[0]
         : splitTarget === 'R' && splitViews[1] ? splitViews[1] : V;
  }
  function setSplitTarget(t) {
    splitTarget = (t === 'L' || t === 'R') ? t : 'main';
    if (dock) { dock._setSplitTarget(splitTarget); dock._syncValues(); dock._syncVisibility(); }
    return splitTarget;
  }
  function getCfg() { return getTargetView().cfg; }

  // 磁铁姿态与培养皿切面彻底解耦：
  //  - 切面朝向 fixedFilmAxis() 为世界固定轴（bar ±X、ring/array ±Y、dish +Y），绝不随 tilt°/spin° 旋转；
  //  - tiltDeg 绕世界 Z 轴倾斜磁铁，spinDeg 绕该固定切面法向自转磁铁；
  //  - 任何磁铁模型下滑 tilt° 或 spin° 只改变 B(r) 与显影图纹，切面本身旋转角度恒定。
  // spinDeg 即「旋转磁铁」按钮背后的角度，手动滑条/中键/自动旋转共用同一角。
  function applyMagnetOrientation(view) {
    const v = view || V, c = v.cfg;
    const qTilt = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), (c.tiltDeg || 0) * Math.PI / 180);
    const spinAxis = v.fixedFilmAxis();
    const qSpin = new THREE.Quaternion().setFromAxisAngle(spinAxis, (c.spinDeg || 0) * Math.PI / 180);
    v.pose.quat.copy(qSpin).multiply(qTilt);
    v.magnetObj.quaternion.copy(v.pose.quat);
    v.magnetObj.updateMatrixWorld(true);
  }

  // 切面世界锚点：拖磁铁时冻结培养皿切面位置/朝向；切类型、显影位置、gap/plateY 或复位时解除
  function clearFilmAnchor() {
    [V, ...splitViews].forEach(v => { if (v) v.filmAnchor = null; });
  }
  function anchorFilms() {
    [V, ...splitViews].forEach(v => {
      if (!v || !v.activeFilm) return;
      v.filmAnchor = new THREE.Vector3();
      v.activeFilm.getWorldPosition(v.filmAnchor);
    });
  }

  function applyParam(key, val) {
    const tv = getTargetView(), c = tv.cfg;
    c[key] = val;
    switch (key) {
      case 'type':
        clearFilmAnchor();
        spinAngle = 0; spinMode = false; c.spinDeg = 0;
        if (val === 'array') {
          // 论文多极阵列：极面正对培养皿、黑底 6 色彩灯反射判亮；保留全部原条形/环形参数
          c.placeMode = 'dish'; c.colorMode = 0; c.layerMode = 0;
          c.ledPalette = 3; c.arrayView = 1; c.plateY = 0.18;
          c.ledRadius = 2.62; c.ledHeight = 0.32; c.reflectMix = 4.2;
          c.gain = 1.15; c.opacity = 0.96; c.showLines = false; c.showGlow = false;
          c.tiltDeg = 0; c.soft = 0.28;
          tv.pose.pos.set(0, 0, 0);
        }
        applyMagnetOrientation(tv);
        tv.buildMagnet();
        tv.buildFilms();
        tv.buildLines();
        tv.buildGlowField();
        tv.setView(val === 'array' ? 'top' : 'north');
        if (dock) dock._setViewHighlight(val === 'array' ? 'top' : 'north');
        if (dock) dock._syncVisibility();
        break;
      case 'arrayN': case 'arrayOuter': case 'arrayInnerR': case 'arrayPoleR': case 'arrayView':
        tv.buildMagnet(); tv.buildFilms(); tv.buildLines(); tv.buildGlowField();
        break;
      case 'half': case 'R': case 'barFaceR':
        tv.buildMagnet(); tv.buildFilms(); tv.buildLines(); tv.buildGlowField();
        if (dock) dock._syncVisibility();
        break;
      case 'paperDark':
        tv.syncFilmUniforms();
        break;
      case 'M': case 'soft': case 'density': case 'steps':
        tv.buildLines(); tv.buildGlowField(); tv.syncFilmUniforms();
        break;
      case 'tiltDeg':
        // 磁铁轴向倾角（绕世界 Z 轴）：0°=水平横放（S左N右），+90°=N 极竖直朝上；姿态变化只动变换矩阵，场采样经 uInvModel 实时同源更新
        applyMagnetOrientation(tv);
        tv.applyFilm();
        break;
      case 'spinDeg':
        // 磁铁绕当前切面法向自转：贴面模式切面角度恒定；dish 模式绕 Y 转使液层图纹变化
        if (spinMode) { spinMode = false; if (dock && dock._syncSpinButton) dock._syncSpinButton(false); }
        spinAngle = (val || 0) * Math.PI / 180;
        applyMagnetOrientation(tv);
        tv.applyFilm();
        break;
      case 'placeMode':
        clearFilmAnchor();
        // 极贴面正视：默认隐去穿镜头的放射磁力线并提高膜不透明度（避免下方磁铁方块硬边透出）；用户仍可手动勾回
        if (val === 'north' || val === 'south') { c.showLines = false; c.opacity = 0.96; }
        else if (val === 'dish' || val === 'bloch') { c.showLines = true; if (c.opacity > 0.95) c.opacity = 0.86; }
        applyMagnetOrientation(tv); // 切面法向改变 → spin° 的旋转轴随之更新
        tv.applyFilm();
        if (val === 'north' || val === 'south') { tv.setView(val); if (dock) dock._setViewHighlight(val); }
        else if (val === 'dish') { tv.setView('iso'); if (dock) dock._setViewHighlight('iso'); }
        else if (val === 'bloch') { tv.setView('side'); if (dock) dock._setViewHighlight('side'); }
        if (dock) dock._syncVisibility(); // A12④：placeMode 改变时同步显隐 gap / plateY 等专属控件
        break;
      case 'layerMode':
        if (dock) dock._syncVisibility();
        break;
      case 'colorMode':
        tv.syncFilmUniforms();
        if (dock) dock._syncVisibility();
        break;
      case 'gap':
      case 'plateY': {
        // 距离远近变化：先解除锚点恢复贴面规则，膜物理位置改变 → 采样到的 B/Φ 改变；相机与 target 同步刚性平移，保持膜在画面中不跑位
        clearFilmAnchor();
        const prevP = new THREE.Vector3();
        if (tv.activeFilm) tv.activeFilm.getWorldPosition(prevP);
        tv.applyFilm();
        const nextP = new THREE.Vector3();
        if (tv.activeFilm) tv.activeFilm.getWorldPosition(nextP);
        const delta = nextP.sub(prevP);
        tv.camera.position.add(delta);
        tv.controls.target.add(delta);
        tv.controls.update();
        break;
      }
      case 'showPlate': case 'filmSize':
        tv.applyFilm();
        break;
      case 'showLines':
        tv.lineGroup.visible = val;
        if (dock) dock._syncVisibility();
        break;
      case 'lineOpacity':
        tv.lineGroup.children.forEach(l => { l.material.opacity = val; });
        break;
      case 'showGlow': case 'showGlowFull': case 'showGlowWeave':
        if (tv.lightGroup && tv.lightGroup.children.length === 0 && c.showGlow) tv.buildGlowField();
        tv.syncFilmUniforms();
        if (dock) dock._syncVisibility();
        break;
      case 'glowAz': case 'glowRim':
        tv.buildGlowField(); break;
      case 'glowPalette':
        tv.buildGlowField(); break;
      case 'showLabels':
        tv.updateLabels(); break;
      case 'bgDark':
        applyBg(tv, val);
        break;
      default:
        tv.syncFilmUniforms();
    }
    tv.applyFilm(); // 确保 uniform 与膜可见状态同步
    if (splitViews.length) syncPoseAndPhysicsFrom(tv, key);
    if (dock) dock._syncValues();
  }

  // 磁铁姿态与物理参数在所有视图间共享；显色模型、灯环配色、LED 灯数、散射阈值等由左右各自独立调参
  const SHARED_PHYS = ['type','half','barFaceR','R','M','soft','tiltDeg','spinDeg','gap','plateY','filmSize','discR',
    'gain','opacity','paperDark','showPlate','showLines','lineOpacity','density','steps','showLabels',
    'arrayN','arrayOuter','arrayInnerR','arrayPoleR','arrayView',
    'showGlow','showGlowFull','showGlowWeave','glowAz','glowRim','glowWidth','glowGain','glowPalette'];
  function syncPoseAndPhysicsFrom(src, key) {
    const c = src.cfg;
    for (const s of [V, ...splitViews]) {
      if (!s || s === src) continue;
      const sc = s.cfg;
      for (const k of SHARED_PHYS) sc[k] = c[k];
      s.pose.pos.copy(src.pose.pos);
      s.pose.quat.copy(src.pose.quat);
      s.magnetObj.position.copy(src.magnetObj.position);
      s.magnetObj.quaternion.copy(src.magnetObj.quaternion);
      s.magnetObj.updateMatrixWorld(true);
      if (key === 'type' || key === 'half' || key === 'barFaceR' || key === 'R' || key === 'arrayN' ||
          key === 'arrayOuter' || key === 'arrayInnerR' || key === 'arrayPoleR') {
        s.buildMagnet(); s.buildFilms(); s.buildLines(); s.buildGlowField();
      } else if (key === 'M' || key === 'soft' || key === 'density' || key === 'steps') {
        s.buildLines(); s.buildGlowField();
      } else if (key === 'glowAz' || key === 'glowRim' || key === 'glowPalette' || key === 'showGlow') {
        s.buildGlowField();
      }
      s.applyFilm();
    }
  }
  function syncSplitFromMain(key) { syncPoseAndPhysicsFrom(V, key); }

  function applyBg(view, dark) {
    const hex = dark ? 0x0d1522 : 0xeef2f7;
    view.scene.background.setHex(hex);
    if (view.scene.fog) view.scene.fog.color.setHex(hex);
  }

  function setView(name) {
    getTargetView().setView(name);
    if (dock) dock._setViewHighlight(name);
  }

  function toggleSpin() {
    spinMode = !spinMode;
    if (spinMode) {
      spinAngle = (V.cfg.spinDeg || 0) * Math.PI / 180;
      if (V.cfg.placeMode !== 'dish') {
        applyParam('placeMode', 'dish'); // 自动切到培养皿液层并转到斜视，保证「有图且看得见动」
      } else {
        setView('iso');
      }
      toast('旋转中：磁铁在培养皿液层下方自转，液层显影与磁力线实时变化');
    } else toast('已暂停旋转');
    return spinMode;
  }

  function toggleDrag() {
    dragMode = !dragMode;
    V.controls.enabled = !dragMode;
    document.getElementById('hintBar').textContent = dragMode
      ? '✋ 拖动磁铁模式：在画面上按住橙色磁铁拖动（再点关闭恢复转视角）'
      : '🖱 左键旋转视角 · 中键水平拖动只调磁铁 spin°（切面角度不变）· 滚轮缩放 · 右键按住磁铁移磁铁（空白处平移，切面固定）';
    return dragMode;
  }

  function openSplitViews() {
    const L = document.querySelector('#split .halfL');
    const R = document.querySelector('#split .halfR');
    if (!L._cv) {
      const c1 = document.createElement('canvas'); // 占位避免 WebGL 多重 canvas 混乱，直接用 div
      L.innerHTML = '<div class="cap">左 · 侧视培养皿液层（Bloch/扇状磁力线）</div><div class="cvL" style="position:absolute;inset:0"></div>';
      R.innerHTML = '<div class="cap">右 · N极正上方贴面（Ferrocell曼陀罗）</div><div class="cvR" style="position:absolute;inset:0"></div>';
      L._cv = true;
      L.addEventListener('pointerdown', () => setSplitTarget('L'));
      R.addEventListener('pointerdown', () => setSplitTarget('R'));
    }
    splitViews = [
      makeView(L.querySelector('.cvL'), defaultCfg({ placeMode: 'dish', type: 'bar', colorMode: 2, filmSize: 6.0, opacity: 0.85, showLines: true }), {}),
      makeView(R.querySelector('.cvR'), defaultCfg({ placeMode: 'north', type: 'bar', colorMode: 0, showLines: false }), {})
    ];
    splitViews[0].setView('side');
    splitViews[1].setView('north');
    syncSplitFromMain('init');
  }

  function toggleSplit() {
    splitOpen = !splitOpen;
    const el = document.getElementById('split');
    if (splitOpen) {
      if (!splitViews.length) openSplitViews();
      el.classList.add('on');
      el.style.display = 'block'; // F16：display none→block 可测
      splitViews.forEach(s => s.resize());
    } else {
      el.classList.remove('on');
      el.style.display = 'none';
      setSplitTarget('main');
    }
    if (dock) dock._setSplitTarget(splitTarget);
    return splitOpen;
  }

  function presetGlow3D() {
    clearFilmAnchor();
    const c = V.cfg;
    c.showGlow = true; c.showGlowFull = true; c.showGlowWeave = false;
    c.tiltDeg = c.type === 'bar' ? 90 : 0; c.spinDeg = 0; c.glowPalette = 0; c.glowGain = 0.65; c.bgDark = true;
    spinAngle = 0; spinMode = false;
    c.placeMode = 'dish'; c.showPlate = false; c.showLines = false;
    c.plateY = -0.95; c.opacity = 0.62;
    V.pose.pos.set(0, 0, 0); V.magnetObj.position.set(0, 0, 0);
    applyMagnetOrientation();
    applyBg(V, true);
    V.buildGlowField();
    V.applyFilm();
    V.setView('glow');
    if (dock) { dock._setViewHighlight('glow'); dock._syncValues(); dock._syncVisibility(); }
    toast('已开启完整 3D 全空间光磁力线包裹（N→S 闭合回流线束 + 经纬伞盖；取消「闭合回流光线束」可只看参考图扁伞）');
    return true;
  }

  function presetSameSource() {
    clearFilmAnchor();
    const c = V.cfg;
    c.colorMode = 0; c.layerMode = 0; c.placeMode = 'dish'; c.showPlate = true;
    c.showLines = true; c.lineOpacity = 0.55;
    c.showGlow = true; c.showGlowFull = true; c.showGlowWeave = false;
    c.tiltDeg = 0; c.spinDeg = 0; c.glowPalette = 1; c.bgDark = true;
    spinAngle = 0; spinMode = false;
    c.reflectMix = 3.4; c.gain = 1.0; c.opacity = 0.78;
    V.pose.pos.set(0, 0, 0); V.magnetObj.position.set(0, 0, 0);
    applyMagnetOrientation();
    applyBg(V, true);
    V.buildLines(); V.buildGlowField(); V.applyFilm();
    V.setView('iso');
    if (dock) { dock._setViewHighlight('iso'); dock._syncValues(); dock._syncVisibility(); }
    toast('3D 光磁力线（沿 B）与 2D Ferrocell 光丝（|B̂·N̂|<T）严格同源：同一 B(r)，文献称两族曲线约 90° 偏移');
    return true;
  }

  function resetMagnet() {
    clearFilmAnchor();
    spinAngle = 0; spinMode = false; V.pose.pos.set(0, 0, 0); V.pose.quat.identity();
    V.magnetObj.position.set(0, 0, 0); V.magnetObj.quaternion.identity();
    V.cfg.tiltDeg = 0; V.cfg.spinDeg = 0;
    V.buildLines(); V.applyFilm();
    V.setView('north');
    if (dock) { dock._setViewHighlight('north'); dock._syncValues(); dock._syncVisibility(); }
    toast('已复位磁铁姿态并切回 N 极贴面视图');
  }

  // Gardi Fig.4 偶极俯视（N/S 左右）：有限端面面磁荷条形磁铁置于水平培养皿下方 + 黑底纯 Gardi 反射光丝
  function presetDipoleFig4() {
    clearFilmAnchor();
    const c = V.cfg;
    c.type = 'bar'; c.half = 1.27; c.barFaceR = 0.65; c.soft = 0.28; c.M = 2.2;
    c.placeMode = 'dish'; c.plateY = 0.85; c.filmSize = 5.2; c.discR = 2.2;
    c.tiltDeg = 0; c.spinDeg = 0;
    c.colorMode = 0; c.paperDark = true; c.ledPalette = 1; c.ledN = 36;
    c.ledRadius = 3.55; c.ledHeight = 0.55; c.scatter = 0.022; c.reflectMix = 3.4; c.gain = 1.0;
    c.opacity = 0.96; c.showPlate = true; c.showLines = false; c.showGlow = false;
    c.showLabels = false; c.bgDark = true;
    spinAngle = 0; spinMode = false;
    V.pose.pos.set(0, 0, 0); V.pose.quat.identity();
    V.magnetObj.position.set(0, 0, 0);
    applyMagnetOrientation();
    V.buildAll();
    V.setView('top');
    if (dock) { dock._setViewHighlight('top'); dock._syncValues(); dock._syncVisibility(); }
    toast('已复现 Gardi Fig.4 偶极俯视：N/S 左右有限端面磁荷，两极纯黑腔 + 彩色反射光弧');
    return true;
  }

  function presetArray() {
    clearFilmAnchor();
    const c = V.cfg;
    c.type = 'array'; c.arrayN = 12; c.arrayOuter = 1.72; c.arrayInnerR = 0.80; c.arrayPoleR = 0.44;
    c.placeMode = 'dish'; c.colorMode = 0; c.layerMode = 0; c.arrayView = 1;
    c.ledPalette = 3; c.ledN = 36; c.ledRadius = 2.62; c.ledHeight = 0.32;
    c.scatter = 0.022; c.reflectMix = 5.0; c.gain = 1.15; c.opacity = 0.96;
    c.plateY = 0.18; c.filmSize = 5.2; c.discR = 2.2; c.tiltDeg = 0; c.spinDeg = 0;
    c.showLines = false; c.showGlow = false; c.showPlate = true; c.showLabels = false;
    spinAngle = 0; spinMode = false;
    V.pose.pos.set(0, 0, 0); V.pose.quat.identity();
    V.magnetObj.position.set(0, 0, 0); V.magnetObj.quaternion.identity();
    V.magnetObj.updateMatrixWorld(true);
    V.buildAll(); V.setView('top');
    if (dock) { dock._setViewHighlight('top'); dock._syncValues(); dock._syncVisibility(); }
    toast('已复现论文多极阵列 Ferrocell 仿真：同一 B=−∇Φ + Gardi 逐灯反射判亮，黑底彩灯 + 可勾「仅/叠加」分层');
    return true;
  }

  function resetAll() {
    clearFilmAnchor();
    spinMode = false; dragMode = false; spinAngle = 0;
    V.pose.pos.set(0, 0, 0); V.pose.quat.identity();
    V.cfg = defaultCfg({ placeMode: 'north' });
    V.buildAll();
    V.lineGroup.children.forEach(l => l.material.opacity = V.cfg.lineOpacity);
    applyBg(V, V.cfg.bgDark);
    V.setView('north');
    if (dock) { dock._setViewHighlight('north'); dock._syncVisibility(); }
    document.getElementById('hintBar').textContent = '🖱 左键旋转视角 · 中键水平拖动只调磁铁 spin°（切面角度不变）· 滚轮缩放 · 右键按住磁铁移磁铁（空白处平移，切面固定）';
    toast('已恢复全部默认参数');
  }

  function onLayout() {
    if (V) V.resize();
    splitViews.forEach(s => s.resize());
  }

  function setupMagnetDrag() {
    const dom = V.renderer.domElement;
    const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
    let plane = new THREE.Plane(), offset = new THREE.Vector3(), hitP = new THREE.Vector3(), dragging = false;
    function setNdc(e) {
      const r = dom.getBoundingClientRect();
      ndc.x = ((e.clientX - r.left) / r.width) * 2 - 1;
      ndc.y = -((e.clientY - r.top) / r.height) * 2 + 1;
    }
    dom.addEventListener('pointerdown', e => {
      // 右键按住磁铁本体可直接移动磁铁（无需开启拖动磁铁模式），点在空白处仍由 MiniOrbit 平移；
      // 左键仅在「拖动磁铁模式」下拖磁铁；中键恒留给 spin° 拖动
      const isRight = e.button === 2, isLeft = e.button === 0 && dragMode;
      if (!isRight && !isLeft) return;
      if (isRight && !window.__ferroHitMagnet(e)) return;
      setNdc(e); ray.setFromCamera(ndc, V.camera);
      const hits = ray.intersectObject(V.magnetObj, true);
      if (!hits.length) return;
      // 右键时 MiniOrbit 已 acquire('right') 且 _mode=null；左键拖动模式下 MiniOrbit disabled
      // pointerdown 必须按「按键名」核对持有者，不能用 isOwner(e)（buttons 位掩码会把同时按下的中键误判为持有者）
      const owner = window.__ferroDrag.owner;
      const ok = (isRight && owner === 'right') || (isLeft && owner === 'left') || (!owner && window.__ferroDrag.acquire(e));
      if (!ok) return;
      anchorFilms(); // 培养皿切面世界位置/朝向冻结：只移动磁铁，切面不动
      dragging = true;
      const n = new THREE.Vector3(); V.camera.getWorldDirection(n);
      plane.setFromNormalAndCoplanarPoint(n, hits[0].point);
      if (ray.ray.intersectPlane(plane, hitP)) offset.subVectors(V.pose.pos, hitP);
      e.preventDefault();
    });
    window.addEventListener('pointermove', e => {
      if (!dragging) return;
      if (!window.__ferroDrag.isOwner(e)) { dragging = false; window.__ferroDrag.clear(); return; }
      setNdc(e); ray.setFromCamera(ndc, V.camera);
      if (ray.ray.intersectPlane(plane, hitP)) {
        V.pose.pos.copy(hitP).add(offset);
        V.pose.pos.x = Math.max(-2.5, Math.min(2.5, V.pose.pos.x));
        V.pose.pos.y = Math.max(-1.5, Math.min(1.8, V.pose.pos.y));
        V.pose.pos.z = Math.max(-2.5, Math.min(2.5, V.pose.pos.z));
        V.magnetObj.position.copy(V.pose.pos);
        V.applyFilm(); // 锚定后切面位置/朝向不变，仅 uModel/uInvModel 与显影图纹变化
        // 物理/姿态共享给分屏视图（显色参数仍各自独立）
        splitViews.forEach(s => { s.pose.pos.copy(V.pose.pos); s.magnetObj.position.copy(V.pose.pos); s.applyFilm(); });
      }
    });
    const up = e => { dragging = false; if (e) window.__ferroDrag.release(e); };
    window.addEventListener('pointerup', up);
    dom.addEventListener('pointerleave', up);
    dom.addEventListener('contextmenu', e => e.preventDefault());
  }

  // 中键拖动：只改磁铁整体旋转角 spin°（水平 0.35°/px）；不旋转 3D 视角、不改 tilt°，培养皿切面角度恒定
  function setupMiddleOrientationDrag() {
    const dom = V.renderer.domElement;
    let mid = null;
    dom.addEventListener('pointerdown', e => {
      if (e.button !== 1) return;
      if (!window.__ferroDrag.acquire(e)) return; // 按键互斥：左键/右键拖动期间不许中键改姿态
      const c = getCfg();
      mid = { x: e.clientX, spin: c.spinDeg || 0 };
    });
    window.addEventListener('pointermove', e => {
      if (!mid) return;
      if (!window.__ferroDrag.isOwner(e)) { mid = null; window.__ferroDrag.clear(); return; }
      const spin = +(((mid.spin + (e.clientX - mid.x) * 0.35) % 360 + 360) % 360).toFixed(1);
      applyParam('spinDeg', spin);
    });
    const up = e => { mid = null; if (e) window.__ferroDrag.release(e); };
    window.addEventListener('pointerup', up);
    dom.addEventListener('pointerleave', up);
  }

  function updateHud() {
    const c = V.cfg;
    const hud = document.getElementById('resHud');
    const placeTxt = PLACE_TEXT[c.placeMode] + (c.placeMode === 'north' || c.placeMode === 'south'
      ? '（gap=' + c.gap.toFixed(2) + '）' : (c.placeMode === 'dish' ? '（plateY=' + c.plateY.toFixed(2) + '）' : ''));
    let fieldTxt = '-', distTxt = '-';
    if (V.activeFilm) {
      const wp = new THREE.Vector3(); V.activeFilm.getWorldPosition(wp);
      const magP = new THREE.Vector3(); V.magnetObj.getWorldPosition(magP);
      distTxt = wp.distanceTo(magP).toFixed(3);
      const lp = wp.applyMatrix4(new THREE.Matrix4().copy(V.magnetObj.matrixWorld).invert());
      const bv = Physics.bLocal(lp.x, lp.y, lp.z, c);
      fieldTxt = Math.sqrt(bv.x * bv.x + bv.y * bv.y + bv.z * bv.z).toFixed(2);
    }
    hud.innerHTML =
      '<div><span class="tagmode">' + ((c.colorMode === 0 ? 'Ferrocell 光丝显影(Gardi严格)' : COLOR_TEXT[c.colorMode]) || '') + '</span></div>' +
      '<div class="rowline"><span>磁铁</span><b>' + (c.type === 'bar' ? '条形 (半长 ' + c.half.toFixed(2) + ')' : (c.type === 'array' ? ('多极阵列 (' + c.arrayN + ' 极)') : '环形 (R=' + c.R.toFixed(2) + ')')) + '</b></div>' +
      '<div class="rowline"><span>显影位置</span><b>' + placeTxt + '</b></div>' +
      '<div class="rowline"><span>距离/场强</span><b>d=' + distTxt + ' |B|=' + fieldTxt + '</b></div>' +
      '<div class="rowline"><span>' + (c.colorMode === 0 ? '显影公式' : '公式同源') + '</span><b>' + (c.colorMode === 0 ? '|B̂·N̂|<T 同一B场' : 'B=−∇Φ') + '</b></div>' +
      '<div class="rowline"><span>渲染</span><b>' + (window.__fpsVal || 60) + ' fps · 线 ' + V.lineGroup.children.length + ' 根</b></div>';
  }

  function animate() {
    requestAnimationFrame(animate);
    const dt = Math.min(0.05, clock.getDelta());
    window.__frameCount++;
    fpsFrames++; fpsTime += dt;
    if (fpsTime >= 0.5) { window.__fpsVal = Math.round(fpsFrames / fpsTime); fpsFrames = 0; fpsTime = 0; }

    V.controls.update();
    if (spinMode) {
      spinAngle += dt * 1.1;
      V.cfg.spinDeg = ((spinAngle * 180 / Math.PI) % 360 + 360) % 360;
      applyMagnetOrientation();
      if (dock && dock._syncSpinValue) dock._syncSpinValue();
      V.applyFilm();
    } else {
      V.applyFilm();
    }
    if (typeof LightField !== 'undefined' && V.cfg.showGlow) LightField.sync(V);
    V.renderer.render(V.scene, V.camera);

    if (splitOpen) {
      splitViews.forEach((s, i) => {
        if (i === 0 && spinMode) {
          s.pose.quat.copy(V.pose.quat);
          s.magnetObj.quaternion.copy(V.pose.quat);
        }
        s.controls.update();
        s.applyFilm();
        s.renderer.render(s.scene, s.camera);
      });
    }
    const now = performance.now();
    if (now - lastHudTime > 350) { lastHudTime = now; updateHud(); }
  }

  function start() {
    V = makeView(document.getElementById('app'), mainCfg, {
      isPrimary: true,
      onPlaceModeChange: (pm) => applyParam('placeMode', pm)
    });
    setupMagnetDrag();
    setupMiddleOrientationDrag();
    dock = createDock({
      getCfg,
      applyParam,
      setView,
      setSplitTarget,
      isSplitOpen: () => splitOpen,
      toggleSpin,
      toggleDrag,
      toggleSplit,
      resetMagnet,
      resetAll,
      presetDipoleFig4,
      presetGlow3D,
      presetSameSource,
      presetArray,
      onLayout
    });
    V.setView('north');
    updateHud();
    animate();

    // 验收测试接口（CDP 驱动）
    window.__app = {
      get V() { return V; },
      get dock() { return dock; },
      getCfg, applyParam, setView, setSplitTarget, toggleSplit, presetDipoleFig4, presetGlow3D, presetSameSource, presetArray, resetMagnet, resetAll,
      getSplitTarget: () => splitTarget,
      getSplitViews: () => splitViews,
      isSpinning: () => spinMode,
      isDragMode: () => dragMode,
      getSpinDeg: () => V.cfg.spinDeg,
      isSplitOpen: () => splitOpen
    };
    window.__ready = true;
  }

  try {
    if (typeof THREE === 'undefined') throw new Error('Three.js 未加载');
    start();
  } catch (e) {
    showError(e && e.stack ? e.stack : String(e));
    const d = document.createElement('div');
    d.style.cssText = 'position:fixed;inset:20px;background:#fff;color:#b91c1c;padding:20px;font:14px monospace;z-index:99999;white-space:pre-wrap';
    d.textContent = '初始化失败：\n' + (e && e.stack ? e.stack : e);
    document.body.appendChild(d);
  }
})();
