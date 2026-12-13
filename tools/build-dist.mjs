// 打包发布目录：只带运行时需要的文件，不带 tools / data / docs。
// 用法：node tools/build-dist.mjs
import { cpSync, rmSync, mkdirSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = join(ROOT, 'dist');

if (existsSync(DIST)) rmSync(DIST, { recursive: true, force: true });
mkdirSync(DIST, { recursive: true });

for (const item of ['index.html', 'css', 'js', 'assets', 'share.jpg', '_headers']) {
  const src = join(ROOT, item);
  if (!existsSync(src)) { console.error('缺少 ' + item); process.exit(1); }
  cpSync(src, join(DIST, item), { recursive: true });
}

// ---- 构建护栏：防止「某个样式/脚本被写空/截断还能发上线」 ----
// 之前踩过：css/style.css 被整份覆盖成 1KB，页面直接变成无样式 HTML 还照样部署了。
const MIN_BYTES = {
  'css/style.css': 18000,
  'css/screens.css': 12000,
  'css/game.css': 12000,
  'css/offseason.css': 6000,
  'index.html': 4000,
};
const MUST_CONTAIN = {
  'css/style.css': [':root', '.hero-title', '.btn-primary', '.screen'],
  'css/screens.css': ['.bench-strip'],
  'index.html': ['css/style.css', 'screen-title'],
};
let broken = 0;
for (const [rel, min] of Object.entries(MIN_BYTES)) {
  const p = join(DIST, rel);
  if (!existsSync(p)) { console.error('✗ 缺少 ' + rel); broken++; continue; }
  const sizeNow = statSync(p).size;
  if (sizeNow < min) { console.error(`✗ ${rel} 只有 ${sizeNow} 字节（至少应 ${min}）——文件可能被截断`); broken++; }
}
const { readFileSync } = await import('node:fs');
for (const [rel, needles] of Object.entries(MUST_CONTAIN)) {
  const p = join(DIST, rel);
  if (!existsSync(p)) continue;
  const text = readFileSync(p, 'utf8');
  for (const n of needles) {
    if (!text.includes(n)) { console.error(`✗ ${rel} 里找不到 "${n}"——文件内容不完整`); broken++; }
  }
}
// 递归检查二级目录里的界面、引擎与样式，并检查入口和模块引用。
function checkRef(file, ref) {
  if (!ref.startsWith('.') && !/^(css|js|assets)\//.test(ref)) return;
  const target = join(dirname(file), ref.split(/[?#]/)[0]);
  if (!existsSync(target) || !statSync(target).isFile() || !statSync(target).size) {
    console.error(`✗ ${relative(DIST, file)} 引用了缺失或为空的文件 ${ref}`);
    broken++;
  }
}

function checkDir(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) { checkDir(path); continue; }
    if (!/\.(css|js)$/.test(entry.name)) continue;
    if (statSync(path).size < 120) {
      console.error(`✗ ${relative(DIST, path)} 几乎是空文件（${statSync(path).size} 字节）`);
      broken++;
    }
    const pattern = entry.name.endsWith('.js')
      ? /(?:\bfrom\s*|\bimport\s*\(?\s*)['"](\.[^'"]+)['"]/g
      : /url\(\s*['"]?(\.[^'")]+)['"]?\)/g;
    for (const match of readFileSync(path, 'utf8').matchAll(pattern)) checkRef(path, match[1]);
  }
}
for (const dir of ['css', 'js']) checkDir(join(DIST, dir));
const html = join(DIST, 'index.html');
for (const match of readFileSync(html, 'utf8').matchAll(/(?:src|href)="([^"]+)"/g)) {
  checkRef(html, match[1]);
}
if (broken) {
  console.error(`\n构建护栏拦下 ${broken} 个问题，已中止——请检查上面列出的文件。`);
  process.exit(1);
}

function size(dir) {
  let total = 0;
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    const st = statSync(p);
    total += st.isDirectory() ? size(p) : st.size;
  }
  return total;
}

console.log('已生成 dist/ ，总大小 ' + (size(DIST) / 1024).toFixed(0) + ' KB');
console.log('部署命令：node tools/../.tools/cf/node_modules/wrangler/bin/wrangler.js pages deploy dist --project-name ring-road');
