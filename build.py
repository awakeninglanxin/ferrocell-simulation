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
    # 中键拖动 = 旋转整个 3D 视角（原版中键是平移，拖动磁铁模式下左键被占用，故中键必须可独立旋转）
    old_mb = "}else{this._mode=(e.button===2||e.button===1)?'pan':'rotate';this._last.x=e.clientX;this._last.y=e.clientY;}"
    new_mb = "}else{if(e.button===1)e.preventDefault();this._mode=(e.button===2)?'pan':'rotate';this._last.x=e.clientX;this._last.y=e.clientY;}"
    assert old_mb in mini_orbit, 'MiniOrbit 鼠标映射未命中'
    mini_orbit = mini_orbit.replace(old_mb, new_mb)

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
<div id="hintBar">🖱 左键/中键旋转视角（中键同时调 tilt°/spin°）· 滚轮缩放 · 右键平移</div>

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
  <li><b>显色模型 5 档可切</b>：默认档「Ferrocell光丝/双极ζ(分层)」内可三选一——仅 Ferrocell 光丝（Gardi 论文严格判亮 |B̂·N̂|&lt;T，逐灯平均，与 3D 磁力线同一 B(r)，文献称约 90° 偏移）/ 仅双极 ζ（莫比乌斯 horocycle 对照）/ 两者叠加；另有磁标势等势线 Φ_m / 法向漏磁 |B·n| / 场强 |B| / 双极ζ复势纯对照。切换时只显示当前层有效的滑条。</li>
  <li><b>显影膜位置 4 档可切</b>：N 极正上方贴面（默认）/ S 极正上方贴面 / Bloch 中面（位于磁铁中心）/ 培养皿水平液层。横放磁铁时液层自动呈 N、S 正下方双涡核 + 相连沙漏带纹理，磁铁远近、位置、倾角（tilt° 滑条）任意改变均由同一 3D→2D 正交投影双极 ζ 公式连续映射、不发散不出错。</li>
  <li><b>3D 全空间光磁力线（与 2D 严格同源，非投影假线）</b>：经线沿同一 B=−∇Φ 在三维空间 RK2 积分，纬环为磁通管同轴截面圆；「✨ 一键开启 3D 光网穹顶全景」纯看立体光网，「🔗 3D+2D 同源对照」同屏叠加 3D 磁力线与 2D Gardi 光丝，直接对照同一 B(r) 驱动的三维场线与二维反射亮线。</li>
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
