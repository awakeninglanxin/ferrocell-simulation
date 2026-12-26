// 快速单张/多场景截图工具（无头、独立 profile）：node tests/snap.mjs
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
const port = 18000 + Math.floor(Math.random() * 800);
const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'ferro-snap-'));
const proc = spawn(chromePath, [
  '--headless=new', '--no-first-run', '--no-default-browser-check', '--no-sandbox',
  '--enable-unsafe-swiftshader', '--use-angle=swiftshader',
  '--window-size=1440,900', '--user-data-dir=' + prof, '--remote-debugging-port=' + port, 'about:blank'
], { stdio: 'ignore' });

const sleep = ms => new Promise(r => setTimeout(r, ms));
let target = null;
for (let i = 0; i < 50; i++) {
  try { target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(t => t.type === 'page'); if (target) break; } catch (_) {}
  await sleep(300);
}
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r));
let seq = 0; const pend = new Map();
ws.addEventListener('message', ev => { const m = JSON.parse(ev.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m.result || m.error); pend.delete(m.id); } });
const send = (method, params = {}) => new Promise(r => { const id = ++seq; pend.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
const evaluate = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails || (r.error)) {
    console.error('EVAL_FAIL:', JSON.stringify(r.exceptionDetails || r.error).slice(0, 600));
    throw new Error('evaluate exception');
  }
  return r.result?.value;
};

await send('Runtime.enable'); await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url: 'file:///' + path.join(ROOT, '磁显影仿真_桌面版.html').replace(/\\/g, '/') });
for (let i = 0; i < 60; i++) { if (await evaluate('!!window.__ready')) break; await sleep(250); }
await sleep(600);

// 自定义动作列表（外部通过 argv[2] 传 JSON 文件或内置诊断）
const jobs = JSON.parse(fs.readFileSync(process.argv[2] || path.join(__dirname, 'snap_jobs.json'), 'utf-8'));
for (const j of jobs) {
  await evaluate(`(async()=>{const A=window.__app; ${j.js}; return true;})()`);
  await sleep(j.wait || 650);
  const b64 = j.canvasOnly
    ? await evaluate(`document.querySelector('#app canvas').toDataURL('image/png').split(',')[1]`)
    : (await send('Page.captureScreenshot', { format: 'png' })).data;
  fs.writeFileSync(path.join(SHOTS, j.name), Buffer.from(b64, 'base64'));
  console.log('SNAP', j.name);
}
try { ws.close(); } catch (_) {}
try { proc.kill(); } catch (_) {}
setTimeout(() => { try { fs.rmSync(prof, { recursive: true, force: true }); } catch (_) {} process.exit(0); }, 300).unref();
process.exit(0);
