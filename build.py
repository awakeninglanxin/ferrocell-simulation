# -*- coding: utf-8 -*-
"""
生成器：从 src/ 模块 + 原网页内嵌 three.js/MiniOrbit 生成自包含 HTML（改源码不改输出）。
用法：python build.py
"""
import hashlib
import os
import re

ROOT = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(ROOT, 'src')
ORIG = r'D:/AAA我的文件/元宝聊天存档_侧面磁力线仿真可行性分析_j7QVvRrwSfWI/assets/magnetic_field_3d_desktop_5.html'


def read(p):
    with open(p, 'r', encoding='utf-8') as f:
        return f.read()


def main():
    orig = read(ORIG)
    scripts = re.findall(r'<script[^>]*>(.*?)</script>', orig, re.S)
    three_js, mini_orbit = scripts[0], scripts[1]
    assert 'THREE' in three_js and len(three_js) > 500000
    assert 'class MiniOrbit' in mini_orbit
    # 中键拖动只改磁铁 spin°；右键按住磁铁本体时让位给磁铁平移（由 main.js 处理），其余右键仍平移视角
    old_mb = "}else{this._mode=(e.button===2||e.button===1)?'pan':'rotate';this._last.x=e.clientX;this._last.y=e.clientY;}"
    new_mb = ("}else{if(e.button===1){e.preventDefault();"
              "if(!window.__ferroDrag.acquire(e))return;"
              "this._mode=null;this._last.x=e.clientX;this._last.y=e.clientY;return;}"
              "if(e.button===2){e.preventDefault();"
              "if(!window.__ferroDrag.acquire(e))return;"
              "this._mode=window.__ferroHitMagnet(e)?null:'pan';"
              "this._last.x=e.clientX;this._last.y=e.clientY;return;}"
              "if(!window.__ferroDrag.acquire(e))return;"
              "this._mode='rotate';this._last.x=e.clientX;this._last.y=e.clientY;}")
    assert old_mb in mini_orbit, 'MiniOrbit 鼠标映射未命中'
    mini_orbit = mini_orbit.replace(old_mb, new_mb)
    # 鼠标按键拖动互斥：左/中/右任一时刻只能有一个按键持有拖动权，且 pointermove 校验 buttons 位掩码
    old_mv = "    }else if(this._mode){\n      const dx=e.clientX-this._last.x,dy=e.clientY-this._last.y;"
    new_mv = ("    }else if(this._mode){\n"
              "      if(!window.__ferroDrag.isOwner(e)){this._mode=null;window.__ferroDrag.clear();return;}\n"
              "      const dx=e.clientX-this._last.x,dy=e.clientY-this._last.y;")
    assert old_mv in mini_orbit, 'MiniOrbit _move 未命中'
    mini_orbit = mini_orbit.replace(old_mv, new_mv)
    old_up = "    else this._mode=null;"
    new_up = "    else {this._mode=null;window.__ferroDrag.release(e);}"
    assert old_up in mini_orbit, 'MiniOrbit _up 未命中'
    mini_orbit = mini_orbit.replace(old_up, new_up)
    drag_lock = """
/* 全局鼠标拖动互斥锁：左/中/右不可同时驱动拖动（老师 2026-12-27 要求） */
window.__ferroDrag={
  owner:null,
  bit:{left:1,right:2,middle:4},
  keyOf(e){return e.button===1?'middle':(e.button===2?'right':(e.button===0?'left':null));},
  acquire(e){const k=this.keyOf(e);if(!k)return false;if(this.owner&&this.owner!==k)return false;this.owner=k;return true;},
  isOwner(e){if(!this.owner)return false;const m=this.bit[this.owner];return e.buttons!==undefined&&e.buttons!==0&&(e.buttons&m)!==0;},
  release(e){const k=this.keyOf(e);if(k&&this.owner===k)this.owner=null;},
  clear(){this.owner=null;}
};
/* 右键命中判定：主画布上射线是否打到磁铁本体（与 main.js 磁铁拖动共用同一判据） */
window.__ferroHitMagnet=function(e){
  const V=window.__app&&window.__app.V;
  if(!V||!V.magnetObj||e.target!==V.renderer.domElement)return false;
  const r=V.renderer.domElement.getBoundingClientRect();
  const ndc=new THREE.Vector3(((e.clientX-r.left)/r.width)*2-1,-((e.clientY-r.top)/r.height)*2+1,0.5);
  const ray=new THREE.Raycaster();ray.setFromCamera(ndc,V.camera);
  return ray.intersectObject(V.magnetObj,true).length>0;
};
"""
    mini_orbit = drag_lock + mini_orbit

    style = read(os.path.join(SRC, 'style.css'))
    mods = ['physics.js', 'lightfield_math.js', 'lightfield.js', 'shader.js', 'scene.js', 'dock.js', 'main.js']
    bodies = []
    for m in mods:
        code = read(os.path.join(SRC, m))
        assert '</script' not in code.lower(), m + ' 内含 </script>'
        bodies.append('/* ===== ' + m + ' ===== */\n' + code)
    app_js = '\n\n'.join(bodies)

    shell = """<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>__TITLE__</title>
<style>
__STYLE__
</style>
</head>
<body>
<div id="app"></div>
<div id="resHud"></div>
<div id="hintBar">🖱 左键旋转视角 · 中键水平拖动只调磁铁 spin°（切面角度不变）· 滚轮缩放 · 右键按住磁铁移磁铁（空白处平移）· 培养皿切面固定</div>

<div id="split">
  <div class="half halfL"></div>
  <div class="half halfR"></div>
</div>

<aside id="cdDock" aria-label="参数面板右浮窗">
  <div id="cdGrip" title="左右拖动调整面板宽度"></div>
  <div class="cd-head">
    <div class="txtwrap">参数面板<span class="sub">右浮窗 · 拖左缘调宽</span></div>
    <button id="cdToggle" type="button" title="收起右侧参数浮窗">—</button>
  </div>
  <div class="cd-body" id="cdBody"></div>
  <div class="cd-foot"><span>↕ 可滚动 · 参数全收纳</span><span id="dockCount"></span></div>
</aside>

<div id="toast"></div>
<div id="errBox"></div>

<script>__THREE__</script>
<script>__MINIORBIT__</script>
<script>
__APP_JS__
</script>
</body>
</html>
"""
    # 老师指示（2026-12-26）：以后不更新手机版，只构建桌面版；磁盘上旧手机版文件保留不动
    for key, name in [('磁显影仿真 · 桌面版（N极贴面 / Ferrocell / 右浮窗）', '磁显影仿真_桌面版.html')]:
        html = (shell.replace('__TITLE__', key)
                .replace('__STYLE__', style)
                .replace('__THREE__', three_js)
                .replace('__MINIORBIT__', mini_orbit)
                .replace('__APP_JS__', app_js))
        out = os.path.join(ROOT, name)
        with open(out, 'w', encoding='utf-8', newline='\n') as f:
            f.write(html)
        md5 = hashlib.md5(open(out, 'rb').read()).hexdigest()[:12]
        print('%s : %d bytes, md5=%s' % (name, os.path.getsize(out), md5))

    # 入口页：白底黑字，两个不同 href，无重复链接（A10）
    idx = """<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>磁显影仿真 · 总入口</title>
<style>
body{font-family:"Microsoft YaHei",sans-serif;background:#ffffff;color:#1f2937;max-width:880px;margin:36px auto;padding:0 20px;line-height:1.7}
h1{font-size:22px;margin-bottom:8px}
.card{display:flex;flex-wrap:wrap;gap:16px;margin:22px 0}
a.btn{display:block;flex:1;min-width:240px;border:1px solid #93c5fd;background:#eff6ff;border-radius:10px;padding:16px;text-decoration:none;color:#1e40af}
a.btn b{font-size:17px}
ul{font-size:14px;color:#374151}
code{background:#f3f4f6;padding:1px 5px;border-radius:4px}
</style>
</head>
<body>
<h1>3D 磁显影仿真 · Ferrocell 完善版</h1>
<p>基于老师元宝对话最后一轮（<code>j7QVvRrwSfWI</code>）产物完善：统一 <code>B = −∇Φ</code> 同源公式，N 极正上方贴面曼陀罗，参数面板全部收纳进右侧浮窗（白底、可收起、拖左缘调宽、数字可直接输入）。</p>
<div class="card">
  <a class="btn" href="磁显影仿真_桌面版.html"><b>打开桌面版 →</b><br>宽屏右浮窗 300px，全部滑条与按钮在右侧</a>
</div>
<ul>
  <li><b>显色模型 4 档可切</b>：第 0 档「Ferrocell光丝显影」（Gardi 论文严格判亮 <code>|B̂·N̂|&lt;T</code>，逐灯平均，与 3D 磁力线同一 <code>B(r)</code>）；另有磁标势等势线 Φ_m / 法向漏磁 |B·n| / 场强 |B|。默认论文 6 色彩灯。</li>
  <li><b>显影膜位置 4 档可切</b>：N 极正上方贴面（默认）/ S 极正上方贴面 / Bloch 中面（位于磁铁中心）/ 培养皿水平液层；磁铁远近 <code>gap ±2</code>、位置、倾角 <code>tilt°</code> 与整体旋转 <code>spin°</code> 任意改变均由同一软化磁荷场 <code>B=−∇Φ</code> 连续驱动。</li>
  <li><b>3D 全空间光磁力线（与 2D 严格同源，非投影假线）</b>：沿同一 <code>B=−∇Φ</code> 在三维空间 RK2 积分；3D 光网只保留 N→S 全空间闭合回流光线束；「⚡ 分屏对比」左右可独立切换显色模型、灯环配色与 LED 灯数，物理姿态保持同步。</li>
  <li><b>鼠标按键互斥</b>：左键旋转视角/拖动磁铁，中键水平拖动<b>只调磁铁 <code>spin°</code></b>（不旋转视角、不改变培养皿切面角度、不改 <code>tilt°</code>），同一时刻只允许一个按键持有拖动权。</li>
  <li><b>源码与构建</b>：修改 <code>src/*.js</code> / <code>src/style.css</code> 后运行 <code>python build.py</code> 重新生成，不要直接手改生成的 HTML。</li>
</ul>
</body>
</html>
"""
    with open(os.path.join(ROOT, 'index.html'), 'w', encoding='utf-8', newline='\n') as f:
        f.write(idx)
    print('index.html written')


if __name__ == '__main__':
    main()
