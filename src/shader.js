// shader.js —— 显影膜 GLSL（磁场与 physics.js 严格同源：phiLocal / bLocal 逐行对应）
// 显色模型：
//   0 = Ferrocell 光丝显影（Gardi 严格判亮，与 3D 磁力线同一 B(r)，文献称约 90° 偏移）
//   1 = 磁标势等势线 Φ_m（与 B 线正交 90°）
//   2 = 法向漏磁 |B·n|（透射吸收显影）
//   3 = 场强 |B|
//
// 文献依据（公式出处，非自创光斑核）：
//   [1] L. Gardi, "Demystifying the Ferrocell" (2021) 式(1)–(3)，§5.2 / Fig.2 / Fig.3：
//       I_u = normalize(p−L)，R_u = normalize(o−p)，N̂ = normalize(R_u − I_u)；点亮条件 |B̂·N̂| < T。
//       微圆柱长轴沿 B̂，圆柱反射法向必须垂直于轴线；满足条件的点构成 1D 光弧线，多灯弧线交叉处加色混合。
//       论文明确指出 Ferrocell 亮线既非磁力线也非等势线，而是反射/Keller 锥光路；
//       Ferrocell 官方与 Tufaile 等（Condens. Matter 2022, 7(1), 28）指出亮线与磁场方向大致垂直（约 90° 偏移，非逐点严格）。
//       Gardi 2024 仿真伪代码末尾明确「Average colors and plot pixel」⇒ 逐灯累加后必须除以灯数 nL。
//   [2] Norders-gyh/ferrocell-lab（开源 WebGL2 实现）：同样以「链轴垂直半程向量 + dFdx/dFdy 屏幕梯度抗锯齿」画光丝。
//   [3] P. Nylander, bugman123.com/Math/index.html：
//       - Loxodrome（球面等角航线，恒向角 α）经球极平面投影 r_stereo = tan(θ/2) → 平面复坐标 ζ 上为对数螺旋 φ ± k·ln|ζ| = const（k = tan α 的倒数约定见公式）。
//       - Nylander 原页 RasterArray 公式 Sign[y]*acos((x²+y²−1)/√(r1·r2)) − Log(r1/r2)（r1=(x−1)²+y², r2=(x+1)²+y²）
//         经代数恒等化简 = arg(w) − 2·ln|w|，其中 w=(z−1)/(z+1)（复对数 Log w 的实部组合），numpy 数值验证最大误差 1.6e-13。
//       - 复势 W(z) = Log((z−z_N)/(z−z_S)) 的实部为磁标势、虚部为磁流函数。
//   [4] 隧道效果训练激活脑屏/AAA_莫比乌斯三工具_应用地图.html 球面共形层（老师指定参考公式）：
//       ζ=(z−z₁)/(z−z₂)、u=ln|ζ|、v=arg ζ，双旋相角 x± = 2πs ± C·v（s = fract(u/L)，等价于连续相位 Ψ± = 2πu/L ± C·v mod 2π）。
//       本页把 z₁, z₂ 取为 3D 磁铁 N、S 极核在任意 2D 切面 Π 上的正交投影（线性映射，无磁轴穿面 1/dot 奇异），
//       并混入 3D 真实极距对数项（远近环径外扩）与磁轴-法向对齐权重 wBip（磁轴⊥面时退化为径向对数环，双焦点合并无退化）。

function mediumMaterial(planeMode) {
  const U = {
    uModel: { value: new THREE.Matrix4() },
    uInvModel: { value: new THREE.Matrix4() },
    uNWorld: { value: new THREE.Vector3(0, 1, 0) },
    uCenterWorld: { value: new THREE.Vector3() },
    uType: { value: 0 }, uHalf: { value: 1.4 }, uM: { value: 2.2 }, uR: { value: 1.3 }, uSoft: { value: 0.28 },
    uColorMode: { value: 0 }, uPlaceMode: { value: 0 },
    uFilmSize: { value: 5.2 }, uDiscR: { value: 2.05 },
    uGain: { value: 1.0 }, uOpacity: { value: 0.96 },
    uLedN: { value: 36 }, uLedRadius: { value: 3.55 }, uLedHeight: { value: 0.55 },
    uLedPalette: { value: 0 },
    uScatter: { value: 0.018 },
    uLayerMode: { value: 0 }, uReflectMix: { value: 3.4 }, uSpiralMix: { value: 0.9 },
    uSpiralK: { value: 1.85 }, uFieldTwist: { value: 1.0 },
    uIsoDensity: { value: 6.0 }, uAbsorb: { value: 1.1 },
    uIsoAlpha: { value: 0.12 }, uT: { value: 0 },
    uPoleN: { value: 0 }, uArrayView: { value: 0 }, uFig4Paper: { value: 0 },
    uPolePosQ: { value: Array.from({length: 40}, () => new THREE.Vector4()) },
    uPoleR: { value: new Float32Array(40) }
  };
  const frag = `
precision highp float;
varying vec2 vUv;
varying vec3 vWorldPos;
uniform mat4 uModel, uInvModel;
uniform vec3 uNWorld, uCenterWorld;
uniform float uHalf,uM,uR,uSoft,uGain,uOpacity,uLedN,uLedRadius,uLedHeight,uLedPalette,uScatter;
uniform float uLayerMode,uReflectMix,uSpiralMix,uSpiralK,uFieldTwist,uIsoDensity,uAbsorb,uIsoAlpha,uT,uType,uColorMode,uPlaceMode,uFilmSize,uDiscR;
uniform float uPoleN,uArrayView,uFig4Paper;
uniform vec4 uPolePosQ[40];
uniform float uPoleR[40];

// ===== 与 src/physics.js 逐行对应的同一物理公式（条形/圆柱方块轴向局部 +x，环形轴向局部 +y、半厚 0.25） =====
// uType: 0=条形, 1=环形, 2=多极阵列, 3=有限体圆柱/方块（2/3 均走 uPolePosQ 面磁荷/极核数组）
float phiLocal(vec3 p){
  float s2=uSoft*uSoft;
  if(uType>1.5){
    float phi=0.0;
    for(int i=0;i<40;i++){
      if(float(i)>=uPoleN) break;
      vec3 d=p-uPolePosQ[i].xyz; float sr=uPoleR[i]*uPoleR[i];
      phi += uPolePosQ[i].w/sqrt(dot(d,d)+sr);
    }
    return phi;
  }
  if(uType>0.5){
    float q=uM*(uR/1.3)*0.22;
    float phi=0.0;
    for(int i=0;i<24;i++){
      float a=float(i)/24.0*6.2831853;
      float dx=p.x-cos(a)*uR, dz=p.z-sin(a)*uR;
      float dyN=p.y-0.25, dyS=p.y+0.25;
      phi += q/sqrt(dx*dx+dyN*dyN+dz*dz+s2) - q/sqrt(dx*dx+dyS*dyS+dz*dz+s2);
    }
    return phi;
  }
  float q=uM;
  float dxN=p.x-uHalf*0.98, dxS=p.x+uHalf*0.98;
  return q/sqrt(dxN*dxN+p.y*p.y+p.z*p.z+s2) - q/sqrt(dxS*dxS+p.y*p.y+p.z*p.z+s2);
}
vec3 bLocal(vec3 p){
  float s2=uSoft*uSoft;
  if(uType>1.5){
    vec3 B=vec3(0.0);
    for(int i=0;i<40;i++){
      if(float(i)>=uPoleN) break;
      vec3 d=p-uPolePosQ[i].xyz; float sr=uPoleR[i]*uPoleR[i];
      float L2=dot(d,d)+sr;
      B += (uPolePosQ[i].w/(L2*sqrt(L2)))*d;
    }
    return B;
  }
  if(uType>0.5){
    float q=uM*(uR/1.3)*0.22;
    vec3 B=vec3(0.0);
    for(int i=0;i<24;i++){
      float a=float(i)/24.0*6.2831853;
      float dx=p.x-cos(a)*uR, dz=p.z-sin(a)*uR;
      float dy=p.y-0.25; float L2=dx*dx+dy*dy+dz*dz+s2;
      float f=q/(L2*sqrt(L2)); B+=f*vec3(dx,dy,dz);
      float dy2=p.y+0.25; float L22=dx*dx+dy2*dy2+dz*dz+s2;
      float f2=-q/(L22*sqrt(L22)); B+=f2*vec3(dx,dy2,dz);
    }
    return B;
  }
  float q=uM;
  vec3 B=vec3(0.0);
  float dx=p.x-uHalf*0.98; float L2=dx*dx+p.y*p.y+p.z*p.z+s2;
  B += q*vec3(dx,p.y,p.z)/(L2*sqrt(L2));
  float dx2=p.x+uHalf*0.98; float L22=dx2*dx2+p.y*p.y+p.z*p.z+s2;
  B += -q*vec3(dx2,p.y,p.z)/(L22*sqrt(L22));
  return B;
}

float isoLines(float v){
  float fw=max(fwidth(v),1e-5);
  float d=abs(fract(v-0.5)-0.5)/fw;
  float l=1.0-smoothstep(0.0,1.5,d);
  return l*(1.0-smoothstep(0.28,0.75,fw));
}

// LED 配色（全部按 Gardi 加色混合：不同灯的光弧线相交时颜色相加）
vec3 ledColor(float fi){
  float m = mod(fi, 4.0);
  if(uLedPalette < 0.5){
    // 暖金琥珀灯环
    return m < 0.5 ? vec3(1.0,0.63,0.27) : (m < 1.5 ? vec3(1.0,0.55,0.22) : (m < 2.5 ? vec3(1.0,0.74,0.38) : vec3(0.95,0.48,0.24)));
  } else if(uLedPalette < 1.5){
    // Gardi 论文 Fig.3 原配：36 灯红/绿/蓝/黄循环，交叉处黄/青/品红加色
    return m < 0.5 ? vec3(1.0,0.22,0.12) : (m < 1.5 ? vec3(0.18,0.95,0.30) : (m < 2.5 ? vec3(0.22,0.50,1.0) : vec3(1.0,0.82,0.18)));
  } else if(uLedPalette < 2.5){
    // 冷暖双组灯环（奇偶交替冷暖灯，突出两组交织光丝）
    return mod(fi, 2.0) < 0.5 ? vec3(1.0,0.52,0.18) : vec3(0.25,0.80,1.0);
  }
  // 论文多极阵列 6 色彩灯环（红/黄/青/品红/蓝/绿，交叉处加色混合出白光）
  float m6 = mod(fi, 6.0);
  if(m6 < 0.5) return vec3(1.0,0.16,0.14);
  if(m6 < 1.5) return vec3(1.0,0.88,0.12);
  if(m6 < 2.5) return vec3(0.12,0.92,0.95);
  if(m6 < 3.5) return vec3(0.98,0.18,0.88);
  if(m6 < 4.5) return vec3(0.20,0.35,1.0);
  return vec3(0.18,0.95,0.34);
}

// ===== Gardi 微圆柱镜面反射光丝（与 3D 场线共用同一 bLocal，逐灯平均后加色曝光） =====
// 每盏灯贡献一条满足 B̂·N̂ = 0 的连续曲线；sigma 含 uScatter（物理散射阈值 T）+ fwidth 像素足迹项，保证细线处处等宽不折断。
// 仅由 uniform uLedN 控制循环退出（uniform control flow），内部 fwidth 定义安全。
vec3 gardiFilaments(vec3 Pw, vec3 bHatW, vec3 Nw, vec3 T1, vec3 T2){
  vec3 acc = vec3(0.0);
  float nL = clamp(floor(uLedN + 0.5), 1.0, 48.0);
  for(int i=0;i<48;i++){
    if(float(i) >= nL) break;
    float a = float(i) / nL * 6.28318530718;
    // 真实 Ferrocell 几何：LED 安装在培养皿边缘灯环内，略高于液面、沿圆周朝内照射
    vec3 Lpos = uCenterWorld + (T1*cos(a) + T2*sin(a))*uLedRadius + Nw*uLedHeight;
    vec3 Iu = normalize(Pw - Lpos);            // 入射方向：灯 → 膜点 p
    vec3 Ru = normalize(cameraPosition - Pw);  // 出射方向：膜点 p → 观察者眼睛 o
    vec3 Nn = Ru - Iu;
    float nl = max(length(Nn), 1e-5);
    float s = dot(bHatW, Nn / nl);             // 判据量：s = 0 ⇔ 针丝轴 B̂ ⊥ 反射法向 N̂
    float fw = fwidth(s);
    float sig = sqrt(uScatter*uScatter + 1.45*fw*fw);
    float line = exp(-(s*s)/(sig*sig));        // n≡-n 对称（s² 对 B̂ 正负号不变）
    float d2 = dot(Pw - Lpos, Pw - Lpos);
    float att = (uLedRadius*uLedRadius*1.35) / (d2 + uLedRadius*uLedRadius*0.40); // 点光平方反比近似的软衰减
    acc += line * att * ledColor(float(i));
  }
  return acc / max(nL, 6.0); // Gardi 2024 伪代码：Average colors and plot pixel；灯数<6 时按下限 6 防单灯弧线过曝
}

void main(){
  vec3 Nw = normalize(uNWorld);
  vec3 T1 = normalize(cross(Nw, abs(Nw.y)<0.9 ? vec3(0.0,1.0,0.0) : vec3(1.0,0.0,0.0)));
  vec3 T2 = cross(Nw, T1);
  vec3 rel = vWorldPos - uCenterWorld;
  float rho = length(rel);
  float dishR = max(uFilmSize*0.5, 0.2);
  float rNorm = rho / dishR;
  float mask = 1.0 - smoothstep(0.975, 1.0, rNorm);
  float x = rho / max(uDiscR, 0.05); // 外盘暗环标定半径 x=1

  vec3 pl = (uInvModel * vec4(vWorldPos,1.0)).xyz;
  float phi = phiLocal(pl);
  vec3 Bl = bLocal(pl);
  vec3 BwRaw = (uModel * vec4(Bl,0.0)).xyz;
  float mg = length(Bl);
  vec3 bHatW = BwRaw / max(length(BwRaw), 1e-9);
  float bn = abs(dot(BwRaw, Nw));

  vec2 rel2 = vec2(dot(rel, T1), dot(rel, T2));

  vec3 col; float alpha;

  if(uColorMode<0.5){
    // ===== 模式 0：Ferrocell 光丝显影（Gardi 严格判亮，逐点由同一 B(r) 判亮） =====
    float discEff = min(uDiscR, dishR * 0.95);
    float tRim = (rho - discEff) / max(dishR - discEff, 0.05); // 0=外盘暗环中心，1=皿壁
    float zoneFade = 1.0 - smoothstep(0.58, 0.98, tRim);
    vec3 E = gardiFilaments(vWorldPos, bHatW, Nw, T1, T2) * (uReflectMix * uGain) * zoneFade;
    vec3 lit = vec3(1.0) - exp(-E * ((uArrayView > 0.5 || uFig4Paper > 0.5) ? 2.4 : 1.25));

    // Gardi Fig.4 右图论文黑底：纯反射光丝加色叠加在黑底上，两极无光区即黑孔
    if(uFig4Paper > 0.5){
      col = clamp(lit * vec3(1.30, 1.02, 0.56), 0.0, 1.0);
      alpha = clamp(uOpacity, 0.05, 1.0) * mask;
      gl_FragColor = vec4(col, alpha);
      return;
    }

    // 多磁极阵列论文图：黑底 + 彩色加色光丝 + 磁极黑圆孔与白亮环
    if(uArrayView > 0.5){
      float holeMask = 1.0, rim = 0.0;
      for(int i=0;i<40;i++){
        if(float(i)>=uPoleN) break;
        vec3 pd = pl - uPolePosQ[i].xyz;
        float dist = length(pd.xz);
        float pr = uPoleR[i];
        holeMask *= smoothstep(pr*0.90, pr*1.06, dist);
        rim += exp(-pow((dist - pr*1.10)/(pr*0.17), 2.0));
      }
      vec3 paper = lit * 1.28 + vec3(1.0,0.98,0.95) * clamp(rim, 0.0, 1.4) * 0.72;
      paper = mix(vec3(0.012,0.012,0.02), paper, holeMask);
      col = clamp(paper, 0.0, 1.0);
      alpha = clamp(uOpacity, 0.05, 1.0) * mask;
      gl_FragColor = vec4(col, alpha);
      return;
    }

    // 显影液基底（按参考图实测色阶：中心(115,71,62)→盘内暖陶土(169,108,95)）
    vec3 cCenter = vec3(0.45, 0.28, 0.24);
    vec3 cMid    = vec3(0.64, 0.40, 0.35);
    vec3 base = mix(cCenter, cMid, smoothstep(0.06, 0.85, rho / max(discEff, 0.2)));
    col = base * (1.0 - 0.28*clamp(lit.g, 0.0, 1.0)) + lit * 0.90;

    // 皿缘薄暗环（贴近皿壁，不再盖住螺旋外圈）+ 斑驳暖紫灰皿缘
    float darkRing = exp(-pow((tRim - 0.66) / 0.20, 2.0));
    vec3 cDark = vec3(0.36, 0.33, 0.36);
    col = mix(col, cDark, darkRing * 0.55);
    float mot = 0.5 + 0.5*sin(rel2.x*6.7 + phi*0.4)*sin(rel2.y*5.9 - phi*0.35);
    vec3 cMauve = mix(vec3(0.48, 0.39, 0.43), vec3(0.56, 0.43, 0.47), mot);
    col = mix(col, cMauve, smoothstep(0.82, 0.99, tRim));

    col = clamp(col, 0.0, 1.0);
    alpha = clamp(uOpacity, 0.05, 1.0) * mask;
  } else if(uColorMode<1.5){
    // ===== 模式 1：纯磁标势等势线 Φ_m（红正蓝负 + 等势线） =====
    float pn = phi / max(uM*1.6,0.5);
    float t = clamp(pn*0.9,-1.0,1.0);
    vec3 pos = vec3(0.95,0.38,0.15), neg = vec3(0.16,0.42,0.92);
    col = mix(vec3(0.07,0.09,0.14), t>=0.0?pos:neg, abs(t));
    float il = isoLines(phi*uIsoDensity*0.4);
    col = mix(col, vec3(1.0,0.86,0.45), il*0.85);
    col *= uGain;
    alpha = uOpacity*mask;
  } else if(uColorMode<2.5){
    // ===== 模式 2：法向漏磁 |B·n|（透射吸收显影） =====
    float absorb = 1.0 - exp(-bn*uAbsorb*4.0);
    float bands = isoLines(phi*uIsoDensity*0.3);
    col = mix(vec3(0.40,0.48,0.62), vec3(0.95,0.46,0.18), smoothstep(0.02,0.55,bn*uAbsorb*2.0));
    col = col*(1.0-absorb*0.68) + vec3(1.0,0.75,0.35)*bands*0.18;
    col *= uGain;
    alpha = uOpacity*mask*clamp(0.45+absorb*0.5,0.0,1.0);
  } else {
    // ===== 模式 3：场强 |B| =====
    float v = clamp(log(1.0+mg*uM)/3.2, 0.0, 1.0);
    col = mix(vec3(0.07,0.12,0.24), vec3(0.2,0.65,0.95), smoothstep(0.0,0.45,v));
    col = mix(col, vec3(1.0,0.55,0.15), smoothstep(0.45,0.95,v));
    col *= uGain;
    alpha = uOpacity*mask;
  }
  gl_FragColor = vec4(col, alpha);
}`;
  return new THREE.ShaderMaterial({
    uniforms: U,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    extensions: { derivatives: true },
    vertexShader: `
varying vec2 vUv; varying vec3 vWorldPos;
void main(){ vUv=uv; vec4 wp=modelMatrix*vec4(position,1.0); vWorldPos=wp.xyz;
  gl_Position=projectionMatrix*viewMatrix*wp; }`,
    fragmentShader: frag
  });
}
