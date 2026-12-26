// scene.js —— 3D 场景、磁铁、显影膜（共享同一 ShaderMaterial，按位置摆放）与磁力线（不重建变换）
function defaultCfg(over) {
  const c = {
    type: 'bar', half: 1.4, M: 2.2, R: 1.3, soft: 0.28,
    cylShape: 'cube', cylHalf: 1.27, cylR: 1.27, cylH: 0.635, showMagnetBody: true, fig4Paper: false,
    placeMode: 'north', gap: 0.16, plateY: -0.95, filmSize: 5.2, discR: 2.2,
    colorMode: 0, gain: 1.0, opacity: 0.96, isoAlpha: 0.10, isoDensity: 6.0,
    ledN: 36, ledRadius: 3.55, ledHeight: 0.55, ledPalette: 3, scatter: 0.018,
    layerMode: 0, reflectMix: 3.4, spiralMix: 0.9, spiralK: 1.85, fieldTwist: 1.0, tiltDeg: 0, spinDeg: 0,
    absorb: 1.1, arrayN: 12, arrayOuter: 1.72, arrayInnerR: 0.80, arrayPoleR: 0.44, arrayView: 1,
    showPlate: true, showLines: false, density: 18, steps: 260, lineOpacity: 0.85, lineGain: 1.0,
    showGlow: false, showGlowFull: true, showGlowWeave: false, glowAz: 28, glowRim: 3.2, glowWidth: 5.5, glowGain: 0.9, glowPalette: 0,
    showLabels: true, bgDark: true
  };
  return Object.assign(c, over || {});
}

function makeLabel(text, color) {
  const c = document.createElement('canvas'); c.width = 96; c.height = 96;
  const x = c.getContext('2d');
  x.fillStyle = color; x.beginPath(); x.arc(48, 48, 40, 0, Math.PI * 2); x.fill();
  x.fillStyle = '#fff'; x.font = 'bold 52px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(text, 48, 51);
  const t = new THREE.CanvasTexture(c);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true }));
  s.scale.set(0.46, 0.46, 0.46);
  return s;
}

function makeView(container, initCfg, opts) {
  opts = opts || {};
  const bg = initCfg.bgDark ? 0x0d1522 : 0xeef2f7;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(bg);
  scene.fog = new THREE.FogExp2(bg, 0.035);
  const w = Math.max(64, container.clientWidth), h = Math.max(64, container.clientHeight);
  const camera = new THREE.PerspectiveCamera(48, w / h, 0.05, 120);
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
  renderer.setSize(w, h);
  container.appendChild(renderer.domElement);
  const controls = new MiniOrbit(camera, renderer.domElement);
  controls.minDistance = 1.2; controls.maxDistance = 22;
  controls.dampingFactor = 0.1;

  scene.add(new THREE.AmbientLight(0xffffff, 0.75));
  const key = new THREE.DirectionalLight(0xfff0dd, 1.0); key.position.set(4, 6, 5); scene.add(key);
  const rim = new THREE.DirectionalLight(0x99bbff, 0.55); rim.position.set(-4, -3, -4); scene.add(rim);

  const filmMat = mediumMaterial(0);
  const V = {
    container, scene, camera, renderer, controls, filmMat,
    cfg: JSON.parse(JSON.stringify(initCfg)),
    magnetObj: null, lineGroup: new THREE.Group(), lightGroup: null, lightMat: null, lightMeshes: [], plateGroup: null, ledGroup: null,
    pose: { pos: new THREE.Vector3(), quat: new THREE.Quaternion() },
    films: {}, activeFilm: null,
    labels: null,
    onPlaceModeChange: opts.onPlaceModeChange || null,
    onTypeChange: opts.onTypeChange || null,
    isPrimary: !!opts.isPrimary
  };

  V.buildAll = function () {
    this.buildMagnet();
    this.buildFilms();
    this.buildLines();
    this.buildGlowField();
    this.updateLabels();
  };

  V.buildMagnet = function () {
    if (this.magnetObj) {
      this.scene.remove(this.magnetObj);
      disposeTree(this.magnetObj);
    }
    const g = new THREE.Group();
    const bodyMeshes = [];
    const half = this.cfg.half, R = this.cfg.R;
    if (this.cfg.type === 'array') {
      // 多磁极阵列：每个极核一个红 N / 蓝 S 圆柱片（与 GLSL uPolePosQ/uPoleR 逐项对应）
      const poles = Physics.arrayPoles(this.cfg);
      for (const p of poles) {
        const disc = new THREE.Mesh(
          new THREE.CylinderGeometry(p.r, p.r, 0.16, 36),
          new THREE.MeshStandardMaterial({ color: p.q > 0 ? 0xd92626 : 0x2455d6, metalness: 0.2, roughness: 0.45, emissive: p.q > 0 ? 0x4a0804 : 0x041544, emissiveIntensity: 0.45 })
        );
        disc.position.set(p.x, p.y, p.z); g.add(disc); bodyMeshes.push(disc);
      }
      const nP = poles.find(p => p.q > 0), sP = poles.find(p => p.q < 0);
      g.userData.axisLocal = new THREE.Vector3(0, 1, 0);
      g.userData.nTipLocal = new THREE.Vector3(nP.x, nP.y, nP.z);
      g.userData.sTipLocal = new THREE.Vector3(sP.x, sP.y, sP.z);
    } else if (this.cfg.type === 'bar') {
      const body = new THREE.Mesh(
        new THREE.BoxGeometry(half * 2, 0.7, 0.7),
        new THREE.MeshStandardMaterial({ color: 0xd96830, metalness: 0.2, roughness: 0.45, emissive: 0x4a1804, emissiveIntensity: 0.5 })
      );
      g.add(body); bodyMeshes.push(body);
      const nCap = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.71, 0.71), new THREE.MeshBasicMaterial({ color: 0xd92626 }));
      nCap.position.x = half; g.add(nCap); bodyMeshes.push(nCap);
      const sCap = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.71, 0.71), new THREE.MeshBasicMaterial({ color: 0x2455d6 }));
      sCap.position.x = -half; g.add(sCap); bodyMeshes.push(sCap);
      g.userData.axisLocal = new THREE.Vector3(1, 0, 0);
      g.userData.nTipLocal = new THREE.Vector3(half + 0.05, 0, 0);
      g.userData.sTipLocal = new THREE.Vector3(-half - 0.05, 0, 0);
    } else if (this.cfg.type === 'cyl') {
      // 有限体圆柱/方块磁铁（Gardi Fig.4）：磁化沿局部 +x，两端面 x=±cylHalf 为 N/S 极面
      const c = this.cfg, hL = c.cylHalf || 1.27, rC = c.cylR || 1.27, hy = c.cylH || rC * 0.5;
      const isCyl = c.cylShape === 'cylinder';
      const geo = isCyl ? new THREE.CylinderGeometry(rC, rC, hL * 2, 48) : new THREE.BoxGeometry(hL * 2, hy * 2, rC * 2);
      geo.rotateZ(-Math.PI / 2); // 圆柱默认轴沿 y → 转到 x
      const body = new THREE.Mesh(geo,
        new THREE.MeshStandardMaterial({ color: 0xd96830, metalness: 0.2, roughness: 0.45, emissive: 0x4a1804, emissiveIntensity: 0.5 }));
      g.add(body); bodyMeshes.push(body);
      const nCap = isCyl
        ? new THREE.Mesh(new THREE.CylinderGeometry(rC * 1.01, rC * 1.01, 0.06, 48), new THREE.MeshBasicMaterial({ color: 0xd92626 }))
        : new THREE.Mesh(new THREE.BoxGeometry(0.06, hy * 2.02, rC * 2.02), new THREE.MeshBasicMaterial({ color: 0xd92626 }));
      nCap.rotation.z = -Math.PI / 2; nCap.position.x = hL; g.add(nCap); bodyMeshes.push(nCap);
      const sCap = isCyl
        ? new THREE.Mesh(new THREE.CylinderGeometry(rC * 1.01, rC * 1.01, 0.06, 48), new THREE.MeshBasicMaterial({ color: 0x2455d6 }))
        : new THREE.Mesh(new THREE.BoxGeometry(0.06, hy * 2.02, rC * 2.02), new THREE.MeshBasicMaterial({ color: 0x2455d6 }));
      sCap.rotation.z = -Math.PI / 2; sCap.position.x = -hL; g.add(sCap); bodyMeshes.push(sCap);
      g.userData.axisLocal = new THREE.Vector3(1, 0, 0);
      g.userData.nTipLocal = new THREE.Vector3(hL + 0.05, 0, 0);
      g.userData.sTipLocal = new THREE.Vector3(-hL - 0.05, 0, 0);
    } else {
      // 环形磁铁：磁化沿 +y（上 N 下 S），圆环在 xz 平面
      const tor = new THREE.Mesh(
        new THREE.TorusGeometry(R, 0.25, 32, 72),
        new THREE.MeshStandardMaterial({ color: 0xd96830, metalness: 0.2, roughness: 0.45, emissive: 0x4a1804, emissiveIntensity: 0.5 })
      );
      tor.rotation.x = Math.PI / 2; // Torus 默认在 xy 平面 → 转到 xz 平面，轴沿 y
      g.add(tor); bodyMeshes.push(tor);
      const topRing = new THREE.Mesh(new THREE.TorusGeometry(R, 0.08, 12, 72), new THREE.MeshBasicMaterial({ color: 0xd92626 }));
      topRing.rotation.x = Math.PI / 2; topRing.position.y = 0.24; g.add(topRing); bodyMeshes.push(topRing);
      const botRing = new THREE.Mesh(new THREE.TorusGeometry(R, 0.08, 12, 72), new THREE.MeshBasicMaterial({ color: 0x2455d6 }));
      botRing.rotation.x = Math.PI / 2; botRing.position.y = -0.24; g.add(botRing); bodyMeshes.push(botRing);
      g.userData.axisLocal = new THREE.Vector3(0, 1, 0);
      g.userData.nTipLocal = new THREE.Vector3(0, RING_AXIAL_HALF_JS(), 0);
      g.userData.sTipLocal = new THREE.Vector3(0, -RING_AXIAL_HALF_JS(), 0);
    }
    g.userData.bodyMeshes = bodyMeshes;
    g.position.copy(this.pose.pos); g.quaternion.copy(this.pose.quat);
    // 磁力线组作为磁铁子物体：旋转/平移只动父 Group，不重建几何（无泄漏、零卡顿）
    this.lineGroup = new THREE.Group();
    g.add(this.lineGroup);
    this.lightGroup = new THREE.Group();
    this.lightMeshes = [];
    g.add(this.lightGroup);
    this.magnetObj = g;
    this.scene.add(g);
    this.buildLabels();
  };

  function RING_AXIAL_HALF_JS() { return Physics.RING_AXIAL_HALF; }

  V.buildLabels = function () {
    const grp = new THREE.Group();
    const n = makeLabel('N', '#d92626'), s = makeLabel('S', '#2455d6');
    grp.add(n); grp.add(s);
    grp.userData = { n, s };
    this.magnetObj.add(grp);
    this.labels = grp;
    if (this.cfg.type === 'bar' || this.cfg.type === 'cyl') {
      const hx = this.cfg.type === 'cyl' ? (this.cfg.cylHalf || 1.27) * 0.8 : this.cfg.half * 0.8;
      const ry = this.cfg.type === 'cyl' ? (this.cfg.cylH || (this.cfg.cylR || 1.27) * 0.5) + 0.28 : 0.62;
      const rz = this.cfg.type === 'cyl' ? (this.cfg.cylR || 1.27) * 0.25 : 0.28;
      n.position.set(hx, ry, rz); s.position.set(-hx, ry, rz);
    } else {
      const R = this.cfg.R;
      n.position.set(0, 0.52, R + 0.36); s.position.set(0, -0.52, R + 0.36);
    }
    grp.visible = this.cfg.showLabels && this.cfg.type !== 'array';
  };

  V.buildFilms = function () {
    // 清理旧膜（注意 filmMat 是共享的，只销毁 geometry，不销毁 filmMat）
    for (const k in this.films) {
      const m = this.films[k];
      if (m.parent) m.parent.remove(m);
      m.geometry.dispose();
    }
    if (this.plateGroup) { this.scene.remove(this.plateGroup); disposeTree(this.plateGroup); this.plateGroup = null; }
    if (this.ledGroup) { this.scene.remove(this.ledGroup); disposeTree(this.ledGroup); this.ledGroup = null; }
    this.films = {};
    const geo = new THREE.CircleGeometry(0.5, 128); // 圆形显影液层（培养皿截面），直径=scale
    const mk = (name) => {
      const m = new THREE.Mesh(geo, this.filmMat);
      m.name = name; m.renderOrder = 5;
      this.films[name] = m;
      return m;
    };
    mk('north'); mk('south'); mk('bloch'); mk('dish');
    // 所有显影膜放世界系（非磁铁子节点）：膜不动、磁铁动，采样经 uInvModel 变换 ⇒ 转动时纹理真实流动
    Object.keys(this.films).forEach(k => this.scene.add(this.films[k]));

    // 培养皿边缘圈（只在 dish 模式显示）
    const pg = new THREE.Group();
    const ringGeo = new THREE.RingGeometry(0.985, 1.0, 128); // 单位皿缘圈，按 dishR 缩放
    const ringMat = new THREE.MeshBasicMaterial({ color: 0x7ea2d8, transparent: true, opacity: 0.35, side: THREE.DoubleSide });
    const rm = new THREE.Mesh(ringGeo, ringMat); rm.rotation.x = -Math.PI / 2; pg.add(rm);
    this.plateGroup = pg;
    this.scene.add(pg);
    // 多磁极阵列论文图：36 盏 6 色彩灯珠绕盘外缘（与 Gardi 灯环逐项对应）
    const lg = new THREE.Group();
    const ledCols = [0xff2924, 0xffe01f, 0x1febf2, 0xfa2ee0, 0x3359ff, 0x2ef257];
    for (let i = 0; i < 36; i++) {
      lg.add(new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 10),
        new THREE.MeshBasicMaterial({ color: ledCols[i % 6] })));
    }
    this.ledGroup = lg;
    this.scene.add(lg);

    this.applyFilm();
  };

  V.applyFilm = function () {
    const c = this.cfg;
    const pN = this.films.north, pS = this.films.south, pB = this.films.bloch, pD = this.films.dish;
    const size = c.filmSize;
    [pN, pS, pB, pD].forEach(m => { m.visible = false; m.scale.set(size, size, 1); });

    // 磁铁当前轴向与中心（世界系）
    const pos = new THREE.Vector3(); this.magnetObj.getWorldPosition(pos);
    const q = new THREE.Quaternion(); this.magnetObj.getWorldQuaternion(q);
    const axisW = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
    if (c.type === 'ring' || c.type === 'array') axisW.set(0, 1, 0).applyQuaternion(q);
    const halfEff = c.type === 'bar' ? c.half : (c.type === 'cyl' ? (c.cylHalf || 1.27) : (c.type === 'array' ? 0.16 : Physics.RING_AXIAL_HALF));
    const zAxis = new THREE.Vector3(0, 0, 1);

    const placeOnAxis = (m, sign) => {
      const n = axisW.clone().multiplyScalar(sign).normalize();
      m.position.copy(pos).addScaledVector(n, halfEff + c.gap);
      m.quaternion.setFromUnitVectors(zAxis, n); // PlaneGeometry 默认法向 +z → 对准 n
    };
    placeOnAxis(pN, 1);
    placeOnAxis(pS, -1);
    // Bloch 对称中面：过磁铁中心、法向为磁轴（旧版误放在 N 极外侧 half+gap 处与 north 重叠）
    pB.position.copy(pos);
    pB.quaternion.setFromUnitVectors(zAxis, axisW.clone().normalize());
    pD.rotation.set(-Math.PI / 2, 0, 0); pD.position.set(0, c.plateY, 0);

    const active = c.showPlate ? this.films[c.placeMode] : null;
    this.activeFilm = active;
    if (active) active.visible = true;
    if (this.plateGroup) {
      this.plateGroup.visible = c.showPlate && c.placeMode === 'dish';
      this.plateGroup.position.set(0, c.plateY, 0);
      this.plateGroup.scale.set(size * 0.5, 1, size * 0.5);
    }
    if (this.ledGroup) {
      this.ledGroup.visible = c.type === 'array' && !!c.arrayView && c.showPlate && c.placeMode === 'dish';
      if (this.ledGroup.visible) {
        const Nw = new THREE.Vector3(0,1,0), T1 = new THREE.Vector3(0,0,-1), T2 = new THREE.Vector3(-1,0,0);
        this.ledGroup.children.forEach((m, i) => {
          const a = i / this.ledGroup.children.length * Math.PI * 2;
          m.position.copy(pD.position).addScaledVector(T1, Math.cos(a)*c.ledRadius)
            .addScaledVector(T2, Math.sin(a)*c.ledRadius).addScaledVector(Nw, c.ledHeight);
        });
      }
    }
    this.updateLabels();
    this.syncFilmUniforms();
  };

  V.currentFilmNormal = function () {
    const c = this.cfg;
    const q = new THREE.Quaternion(); this.magnetObj.getWorldQuaternion(q);
    let n = new THREE.Vector3(0, 1, 0);
    if (c.placeMode === 'dish') {
      n.set(0, 1, 0);
    } else {
      if (c.type === 'bar') n.set(c.placeMode === 'south' ? -1 : 1, 0, 0);
      else n.set(0, c.placeMode === 'south' ? -1 : 1, 0);
      n.applyQuaternion(q);
    }
    return n.normalize();
  };

  V.syncFilmUniforms = function () {
    const u = this.filmMat.uniforms, c = this.cfg;
    this.magnetObj.updateMatrixWorld(true);
    u.uModel.value.copy(this.magnetObj.matrixWorld);
    u.uInvModel.value.copy(this.magnetObj.matrixWorld).invert();
    if (this.activeFilm) {
      const ctr = new THREE.Vector3(); this.activeFilm.getWorldPosition(ctr);
      u.uCenterWorld.value.copy(ctr);
      const n = this.currentFilmNormal();
      const camDir = new THREE.Vector3().subVectors(this.camera.position, ctr);
      if (camDir.dot(n) < 0) n.negate(); // 始终朝观察侧
      u.uNWorld.value.copy(n);
    }
    u.uType.value = c.type === 'bar' ? 0 : (c.type === 'ring' ? 1 : (c.type === 'cyl' ? 3 : 2));
    if (c.type === 'array' || c.type === 'cyl') {
      const poles = c.type === 'cyl' ? Physics.cylPoles(c) : Physics.arrayPoles(c);
      u.uPoleN.value = Math.min(Physics.ARRAY_MAX, poles.length);
      for (let i = 0; i < u.uPoleN.value; i++) {
        const p = poles[i];
        u.uPolePosQ.value[i].set(p.x, p.y, p.z, p.q);
        u.uPoleR.value[i] = p.r;
      }
      u.uArrayView.value = c.type === 'array' && c.arrayView ? 1 : 0;
    } else {
      u.uPoleN.value = 0; u.uArrayView.value = 0;
    }
    u.uHalf.value = c.type === 'cyl' ? (c.cylHalf || 1.27) : c.half;
    u.uM.value = c.M; u.uR.value = c.R; u.uSoft.value = c.soft;
    u.uColorMode.value = c.colorMode;
    u.uFig4Paper.value = c.fig4Paper ? 1 : 0;
    if (this.magnetObj && this.magnetObj.userData.bodyMeshes) {
      const showBody = c.showMagnetBody !== false;
      for (const m of this.magnetObj.userData.bodyMeshes) m.visible = showBody;
    }
    u.uGain.value = c.gain; u.uOpacity.value = c.opacity;
    u.uIsoAlpha.value = c.isoAlpha; u.uIsoDensity.value = c.isoDensity;
    u.uLedN.value = c.ledN; u.uLedRadius.value = c.ledRadius; u.uLedHeight.value = c.ledHeight;
    u.uLedPalette.value = c.ledPalette; u.uScatter.value = c.scatter;
    u.uLayerMode.value = c.layerMode; u.uReflectMix.value = c.reflectMix; u.uSpiralMix.value = c.spiralMix;
    u.uSpiralK.value = c.spiralK; u.uFieldTwist.value = c.fieldTwist;
    u.uAbsorb.value = c.absorb;
    u.uFilmSize.value = c.filmSize; u.uDiscR.value = c.discR;
    u.uPlaceMode.value = c.placeMode === 'dish' ? 3 : (c.placeMode === 'bloch' ? 2 : (c.placeMode === 'south' ? 1 : 0));
    this.lineGroup.visible = c.showLines;
    this.filmMat.opacity = c.opacity;
    if (typeof LightField !== 'undefined') LightField.sync(this);
  };

  V.buildLines = function () {
    // 先 dispose 旧几何与材质，再重建（A14⑤）
    disposeTree(this.lineGroup);
    while (this.lineGroup.children.length) this.lineGroup.remove(this.lineGroup.children[0]);
    this.lines = [];
    const lines = Physics.traceLines(this.cfg, 5.6);
    for (const pts of lines) {
      const vecs = [], cols = [];
      for (let k = 0; k < pts.length; k++) {
        const p = pts[k];
        vecs.push(new THREE.Vector3(p.x, p.y, p.z));
        // 场强色标：极区暖白橙 → 中场金橙 → 远端蓝紫
        const t = Math.min(1, Math.log(1 + p.b * 4.0) / 3.6);
        const c = new THREE.Color().setHSL(0.62 - t * 0.55, 0.9, 0.55 + 0.12 * t);
        cols.push(c.r, c.g, c.b);
      }
      const g = new THREE.BufferGeometry().setFromPoints(vecs);
      g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
      const m = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: this.cfg.lineOpacity });
      const ln = new THREE.Line(g, m);
      this.lineGroup.add(ln); this.lines.push(ln);
    }
    this.lineGroup.visible = this.cfg.showLines;
  };

  V.buildGlowField = function () {
    if (typeof LightField !== 'undefined') LightField.buildInto(this, this.cfg);
  };

  V.updateLabels = function () {
    // N/S 极贴面正视时隐藏球标，避免 depthTest=false 的 Sprite 叠在曼陀罗图案正中
    if (this.labels) this.labels.visible = this.cfg.showLabels &&
      (this.cfg.placeMode === 'dish' || this.cfg.placeMode === 'bloch');
  };

  V.setView = function (name) {
    const c = this.cfg;
    const axisL = this.magnetObj.userData.axisLocal.clone();
    const q = new THREE.Quaternion(); this.magnetObj.getWorldQuaternion(q);
    const axisW = axisL.clone().applyQuaternion(q).normalize();
    const pos = new THREE.Vector3(); this.magnetObj.getWorldPosition(pos);
    const halfEff = c.type === 'bar' ? c.half : (c.type === 'cyl' ? (c.cylHalf || 1.27) : (c.type === 'array' ? 0.16 : Physics.RING_AXIAL_HALF));
    const filmCenter = pos.clone().addScaledVector(axisW, (name === 'south' ? -1 : 1) * (halfEff + c.gap));
    const halfFovTan = Math.tan(THREE.MathUtils.degToRad(this.camera.fov * 0.5));
    const dist = Math.max(2.2, (c.filmSize * 0.5) / halfFovTan * 1.14);

    if (name === 'north' || name === 'south') {
      // 联动：N/S 极正视时自动把显影膜切到对应极贴面（A12④ 重建参数面板由回调完成）
      const wantPlace = name === 'south' ? 'south' : 'north';
      if (c.placeMode !== wantPlace) {
        if (this.onPlaceModeChange) this.onPlaceModeChange(wantPlace);
        else { c.placeMode = wantPlace; this.applyFilm(); }
      }
      const sign = name === 'south' ? -1 : 1;
      const C = new THREE.Vector3(); this.activeFilm ? this.activeFilm.getWorldPosition(C) : C.copy(filmCenter);
      const camPos = C.clone().addScaledVector(axisW, sign * dist);
      // 保持相机「上」方向稳定
      const up = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
      if (Math.abs(up.dot(axisW)) > 0.95) up.set(0, 0, 1).applyQuaternion(q);
      this.controls.target.copy(C);
      this.camera.up.copy(up);
      this.camera.position.copy(camPos);
      this.camera.lookAt(C);
      this.controls.syncFromCamera();
    } else {
      this.camera.up.set(0, 1, 0);
      if (name === 'glow') {
        // 参考图机位实测：俯视仰角约 26°（椭圆短长比 ~0.45），看到伞顶同心经纬网且磁铁橙身垂下、蓝底可见
        const hT = c.type === 'bar' ? 2.15 : 1.55;
        this.controls.target.set(pos.x, pos.y + hT, pos.z);
        this.camera.position.set(pos.x + 1.6, pos.y + hT + 6.6, pos.z + 12.8);
      } else if (name === 'side') {
        this.camera.position.copy(pos).add(new THREE.Vector3(0, 0.55, 6.6));
        this.controls.target.copy(pos);
      } else if (name === 'top') {
        this.camera.position.set(pos.x, pos.y + 6.2, pos.z + 0.02);
        this.controls.target.copy(pos);
      } else {
        // 培养皿液层斜视：以当前液层中心为靶点，磁铁在其上方画面内；调 plateY 时相机随液层刚性平移，磁铁 visibly 逼近/远离
        if (c.placeMode === 'dish' && this.activeFilm) {
          const C = new THREE.Vector3(); this.activeFilm.getWorldPosition(C);
          this.controls.target.copy(C);
          this.camera.position.copy(C).add(new THREE.Vector3(4.6, 2.8, 5.6));
        } else {
          this.camera.position.copy(pos).add(new THREE.Vector3(4.2, 2.7, 4.6));
          this.controls.target.copy(pos);
        }
      }
      this.camera.lookAt(this.controls.target);
      this.controls.syncFromCamera();
    }
    this.syncFilmUniforms();
  };

  V.resize = function () {
    const w = Math.max(32, this.container.clientWidth), h = Math.max(32, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  V.buildAll();
  V.setView('north'); // 默认开场就是 N 极正上方贴面曼陀罗，直接回应老师最终要求
  return V;
}

function disposeTree(obj) {
  if (!obj) return;
  obj.traverse(function (n) {
    if (n.geometry && typeof n.geometry.dispose === 'function') n.geometry.dispose();
    if (n.material) {
      const mats = Array.isArray(n.material) ? n.material : [n.material];
      mats.forEach(function (m) {
        // 共享显影材质由 V 管理，不随子树销毁
        if (m.uniforms && m.uniforms.uInvModel) return;
        if (m.map && typeof m.map.dispose === 'function') m.map.dispose();
        if (typeof m.dispose === 'function') m.dispose();
      });
    }
  });
}
