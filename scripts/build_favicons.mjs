// 由 frontend/public/favicon.svg 產生網站圖示的 PNG 版本（可重複執行，會覆蓋舊檔）。
// 用法：node scripts/build_favicons.mjs
//
// 為什麼需要 PNG：多數瀏覽器分頁直接用 SVG 圖示，但 iPhone「加入主畫面」只吃 PNG（apple-touch-icon），
// 舊瀏覽器也需要 PNG 備援。
//
// 原理：不安裝任何套件，借用電腦上已有的 Chrome／Edge 以「無頭模式」開一個暫存網頁，
// 網頁用 <canvas> 畫出各尺寸圖示、轉成 base64 寫進頁面，再用 --dump-dom 把結果讀回來存檔。
import { readFileSync, writeFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const publicDir = path.join(root, 'frontend', 'public');
const svgPath = path.join(publicDir, 'favicon.svg');

// 要產生的圖示：size＝邊長、pad＝四周留白、bg＝底色（null 為透明）
const ICONS = [
  // iPhone 主畫面圖示：iOS 會把透明處補黑，所以用登入頁的米色當底
  { file: 'apple-touch-icon.png', size: 180, pad: 22, bg: '#f4ebe8' },
  // 分頁小圖示的 PNG 備援
  { file: 'favicon-32.png', size: 32, pad: 1, bg: null },
];

const BROWSERS = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
];
const browser = BROWSERS.find((p) => existsSync(p));
if (!browser) {
  console.error('找不到 Chrome／Edge，無法產生 PNG 圖示');
  process.exit(1);
}

const svg = readFileSync(svgPath, 'utf8');
// 從 viewBox 取長寬比，讓非正方形的圖示等比例置中
const [, , vw, vh] = (svg.match(/viewBox="([^"]+)"/)?.[1] ?? '0 0 1 1').split(/[\s,]+/).map(Number);
const svgDataUrl = `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;

const html = `<!doctype html><meta charset="utf-8"><body><script>
const icons = ${JSON.stringify(ICONS)};
const img = new Image();
img.onload = () => {
  const out = {};
  for (const { file, size, pad, bg } of icons) {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const g = c.getContext('2d');
    if (bg) { g.fillStyle = bg; g.fillRect(0, 0, size, size); }
    const s = (size - pad * 2) / Math.max(${vw}, ${vh});
    const w = ${vw} * s, h = ${vh} * s;
    g.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
    out[file] = c.toDataURL('image/png').split(',')[1];
  }
  document.body.textContent = 'ICONS:' + JSON.stringify(out) + ':END';
};
img.src = ${JSON.stringify(svgDataUrl)};
</script></body>`;

const tmp = mkdtempSync(path.join(tmpdir(), 'puzzleme-favicon-'));
try {
  const htmlPath = path.join(tmp, 'render.html');
  writeFileSync(htmlPath, html);
  const dom = execFileSync(
    browser,
    [
      '--headless=new',
      '--disable-gpu',
      `--user-data-dir=${path.join(tmp, 'profile')}`,
      '--virtual-time-budget=5000',
      '--dump-dom',
      pathToFileURL(htmlPath).href,
    ],
    { encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 },
  );
  const json = dom.match(/ICONS:(\{.*\}):END/s)?.[1];
  if (!json) throw new Error('瀏覽器沒有回傳圖示資料');
  for (const [file, b64] of Object.entries(JSON.parse(json))) {
    const buf = Buffer.from(b64, 'base64');
    writeFileSync(path.join(publicDir, file), buf);
    console.log(`已產生 frontend/public/${file}（${buf.length} bytes）`);
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
