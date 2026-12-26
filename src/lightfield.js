// lightfield.js —— 3D 全空间光磁力线发光体渲染（非 2D 切面投影）
// 数据来源：Physics.buildLightFieldData（严格沿同一 B=−∇Φ 积分），几何作为 magnetObj 子节点：
//   磁铁平移 / tiltDeg 倾角 / 自转 spin 只动父 Group，不重建几何、不卡帧、无泄漏（重建前 dispose）。
// 渲染方式：屏幕空间扩宽带状体（ribbon quad）+ 自定义 ShaderMaterial 高斯亮芯/外晕，
//   克服 Windows WebGL gl.lineWidth 恒为 1px 的限制，加法混合 (Additive) 呈现参考图的金色光柱交织穹顶。

function makeLightRibbonMaterial(THREE, glowWidth, glowGain) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uResolution: { value: new THREE.Vector2(1280, 900) },
      uWidthPx: { value: glowWidth },
      uGain: { value: glowGain }
    },
    vertexShader: [
      'attribute vec3 aPrev;',
      'attribute vec3 aNext;',
      'attribute float aSide;',
      'attribute vec3 aColor;',
      'attribute float aBright;',
      'uniform vec2 uResolution;',
      'uniform float uWidthPx;',
      'varying vec3 vColor;',
      'varying float vBright;',
      'varying float vSide;',
      'void main() {',
      '  vec4 cp = projectionMatrix * modelViewMatrix * vec4(position, 1.0);',
      '  vec4 c0 = projectionMatrix * modelViewMatrix * vec4(aPrev, 1.0);',
      '  vec4 c1 = projectionMatrix * modelViewMatrix * vec4(aNext, 1.0);',
      '  vec2 sp = cp.xy / max(cp.w, 0.0001) * uResolution;',
      '  vec2 sp0 = c0.xy / max(c0.w, 0.0001) * uResolution;',
      '  vec2 sp1 = c1.xy / max(c1.w, 0.0001) * uResolution;',
      '  vec2 d0 = sp - sp0, d1 = sp1 - sp;',
      '  float l0 = length(d0), l1 = length(d1);',
      '  vec2 t0 = l0 > 0.0001 ? d0 / l0 : vec2(1.0, 0.0);',
      '  vec2 t1 = l1 > 0.0001 ? d1 / l1 : t0;',
      '  vec2 t = t0 + t1;',
      '  float tl = length(t);',
      '  t = tl > 0.001 ? t / tl : t0;',
      '  vec2 nrm = vec2(-t.y, t.x);',
      '  vec2 off = nrm * aSide * (uWidthPx * 0.5);',
      '  cp.xy += (off / uResolution) * (2.0 * cp.w);',
      '  gl_Position = cp;',
      '  vColor = aColor; vBright = aBright; vSide = aSide;',
      '}'
    ].join('\n'),
    fragmentShader: [
      'uniform float uGain;',
      'varying vec3 vColor;',
      'varying float vBright;',
      'varying float vSide;',
      'void main() {',
      '  float x = vSide;',
      '  float core = exp(-x * x * 30.0) * 1.05;',
      '  float halo = exp(-x * x * 3.5) * 0.24;',
      '  float g = (core + halo) * vBright * uGain;',
      '  gl_FragColor = vec4(vColor * g, 1.0);',
      '}'
    ].join('\n'),
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    depthTest: true,
    side: THREE.DoubleSide
  });
}

// 连续 miter 三角带（每条折线 2N 顶点，段间零重叠、无接缝串珠）
function buildRibbonMesh(THREE, lines, mat, colorFn, endFade) {
  let vertCount = 0, idxCount = 0;
  for (const ln of lines) { if (ln.length >= 2) { vertCount += ln.length * 2; idxCount += (ln.length - 1) * 6; } }
  const pos = new Float32Array(vertCount * 3);
  const prv = new Float32Array(vertCount * 3);
  const nxt = new Float32Array(vertCount * 3);
  const col = new Float32Array(vertCount * 3);
  const side = new Float32Array(vertCount);
  const brt = new Float32Array(vertCount);
  const idx = new Uint32Array(idxCount);

  let v = 0, ii = 0;
  for (const ln of lines) {
    const n = ln.length;
    if (n < 2) continue;
    const base = v;
    for (let k = 0; k < n; k++) {
      const P = ln[k], P0 = ln[Math.max(0, k - 1)], P1 = ln[Math.min(n - 1, k + 1)];
      const t = k / (n - 1);
      const fi = endFade > 0 ? Math.min(1, t / endFade) : 1;
      const fo = endFade > 0 ? Math.min(1, (1 - t) / endFade) : 1;
      const br = fi * fo * Math.min(1.25, 0.45 + 0.24 * Math.log(1 + Math.max(0, P[3] || 1)));
      const c = colorFn(P);
      for (let sd = -1; sd <= 1; sd += 2) {
        pos[v * 3] = P[0]; pos[v * 3 + 1] = P[1]; pos[v * 3 + 2] = P[2];
        prv[v * 3] = P0[0]; prv[v * 3 + 1] = P0[1]; prv[v * 3 + 2] = P0[2];
        nxt[v * 3] = P1[0]; nxt[v * 3 + 1] = P1[1]; nxt[v * 3 + 2] = P1[2];
        col[v * 3] = c[0]; col[v * 3 + 1] = c[1]; col[v * 3 + 2] = c[2];
        side[v] = sd; brt[v] = br;
        v++;
      }
    }
    for (let k = 0; k < n - 1; k++) {
      const b = base + k * 2;
      idx[ii++] = b; idx[ii++] = b + 2; idx[ii++] = b + 1;
      idx[ii++] = b + 2; idx[ii++] = b + 3; idx[ii++] = b + 1;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aPrev', new THREE.BufferAttribute(prv, 3));
  geo.setAttribute('aNext', new THREE.BufferAttribute(nxt, 3));
  geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('aSide', new THREE.BufferAttribute(side, 1));
  geo.setAttribute('aBright', new THREE.BufferAttribute(brt, 1));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.raycast = function () {};
  mesh.renderOrder = 12;
  return mesh;
}

const LightField = {
  buildInto: function (V, c) {
    const THREE = window.THREE;
    const grp = V.lightGroup;
    if (!grp) return;
    // 先销毁旧网格与共享材质，防显存泄漏（A14⑤）
    if (V.lightMat) { V.lightMat.dispose(); V.lightMat = null; }
    disposeTree(grp);
    while (grp.children.length) grp.remove(grp.children[0]);
    V.lightMeshes = [];

    if (!c.showGlow) { grp.visible = false; return; }

    const data = Physics.buildLightFieldData(c);
    V.lightFieldStats = data.stats;
    V.lightMat = makeLightRibbonMaterial(THREE, c.glowWidth, c.glowGain);

    const pal = c.glowPalette === 1;
    const isBar = c.type === 'bar';
    const colorFn = (isClosed) => (p) => {
      if (pal) {
        // 沿局部磁轴坐标：N 侧暖金 → S 侧冰蓝（轴向坐标 bar=x, ring=y）
        const ax = isBar ? p[0] : p[1];
        const s = 1 / (1 + Math.exp(-ax * 2.4)); // sigmoid 平滑过渡
        const r = 0.28 + 0.72 * s;
        const g = 0.70;
        const b = 1.0 - 0.74 * s;
        return [r, g, b];
      }
      // 参考图暖金：磁力线亮金，纬环略深琥珀形成层次
      return isClosed ? [1.0, 0.76, 0.32] : [1.0, 0.60, 0.22];
    };

    if (data.fullLines.length) {
      const m = buildRibbonMesh(THREE, data.fullLines, V.lightMat, colorFn(false), 0.05);
      m.userData.isFull = true;
      grp.add(m); V.lightMeshes.push(m);
    }
    if (data.canopyLines.length || data.rings.length) {
      const cg = new THREE.Group();
      if (data.canopyLines.length) cg.add(buildRibbonMesh(THREE, data.canopyLines, V.lightMat, colorFn(true), 0.012));
      if (data.rings.length) cg.add(buildRibbonMesh(THREE, data.rings, V.lightMat, colorFn(false), 0.0));
      cg.userData.isWeave = true;
      grp.add(cg);
    }
    grp.visible = true;
    this.sync(V);
  },

  sync: function (V) {
    const grp = V.lightGroup;
    if (!grp) return;
    const c = V.cfg;
    grp.visible = !!c.showGlow;
    for (const m of (V.lightMeshes || [])) {
      if (m.material && m.material.uniforms) m.material.uniforms.uGain.value = c.glowGain;
    }
    if (V.lightMat) {
      const dpr = V.renderer.getPixelRatio ? V.renderer.getPixelRatio() : 1;
      V.lightMat.uniforms.uWidthPx.value = c.glowWidth * dpr;
      V.lightMat.uniforms.uGain.value = c.glowGain;
      const sz = new THREE.Vector2();
      V.renderer.getDrawingBufferSize(sz);
      V.lightMat.uniforms.uResolution.value.copy(sz);
    }
    // 子组按开关实时显隐，不重建几何（两类网格常驻，勾选即时切换）
    for (const ch of grp.children) {
      if (ch.userData && ch.userData.isWeave) ch.visible = false; // 经纬伞面已移除，只保留 N→S 全空间闭合光磁力线
      else if (ch.userData && ch.userData.isFull) ch.visible = !!c.showGlowFull;
    }
  }
};
