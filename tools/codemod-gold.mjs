// 把 CSS 里硬编码的琥珀金换成球队主色（--amber / --amber2）。
// 用 Node 读写，避免 PowerShell 处理 UTF-8 时把中文注释弄乱。
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CSS_DIR = join(ROOT, 'css');
const DRY = process.argv.includes('--dry');

const rules = [
  // rgba(242,178,60,.16) → color-mix(in srgb, var(--amber) 16%, transparent)
  [/rgba\(\s*242\s*,\s*178\s*,\s*60\s*,\s*([\d.]+)\s*\)/g, (m, a) => {
    const pct = Math.round(Number(a) * 100);
    return `color-mix(in srgb, var(--amber) ${pct}%, transparent)`;
  }],
  // rgba(255,210,122,.5) → 用 amber2
  [/rgba\(\s*255\s*,\s*210\s*,\s*122\s*,\s*([\d.]+)\s*\)/g, (m, a) => {
    const pct = Math.round(Number(a) * 100);
    return `color-mix(in srgb, var(--amber2) ${pct}%, transparent)`;
  }],
  [/rgba\(\s*255\s*,\s*217\s*,\s*142\s*,\s*([\d.]+)\s*\)/g, (m, a) => {
    const pct = Math.round(Number(a) * 100);
    return `color-mix(in srgb, var(--amber2) ${pct}%, transparent)`;
  }],
  // 纯色
  [/#f2b23c/gi, 'var(--amber)'],
  [/#ffd27a/gi, 'var(--amber2)'],
  [/#ffd98e/gi, 'var(--amber2)'],
  [/#c98b22/gi, 'color-mix(in srgb, var(--amber) 72%, #000)'],
  [/#b3761c/gi, 'color-mix(in srgb, var(--amber) 75%, #000)'],
];

let total = 0;
const perFile = [];
for (const name of readdirSync(CSS_DIR)) {
  if (!name.endsWith('.css')) continue;
  const p = join(CSS_DIR, name);
  let text = readFileSync(p, 'utf8');
  const before = text;
  let n = 0;
  for (const [re, rep] of rules) {
    text = text.replace(re, (...args) => { n += 1; return typeof rep === 'function' ? rep(...args) : rep; });
  }
  if (n > 0) {
    perFile.push(`${name}: ${n}`);
    total += n;
    if (!DRY) writeFileSync(p, text);
  }
}
console.log(perFile.join('\n'));
console.log(`共替换 ${total} 处${DRY ? '（dry run，未写入）' : ''}`);
