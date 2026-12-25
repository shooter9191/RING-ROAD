// 标题页资料入口回归：矮屏可以收紧留白，但不能隐藏页脚或其中的入口。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../css/mobile.css', import.meta.url), 'utf8');
for (const [, selector, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
  if (!/#screen-title\s+\.cover-(?:foot|links)\b/.test(selector)) continue;
  assert.doesNotMatch(body, /display\s*:\s*none|visibility\s*:\s*hidden|pointer-events\s*:\s*none|opacity\s*:\s*0(?:\D|$)/,
    `手机样式隐藏了标题页资料入口: ${selector.trim()}`);
}
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
for (const [act, title] of [['codex', '球员图鉴'], ['chain-room', '链上陈列柜'], ['records', '数据馆']]) {
  assert.match(html, new RegExp(`<button data-act="${act}">[\\s\\S]*?<b>${title}</b>`), `标题页缺少 ${title}`);
}
console.log('  ✓ 标题页资料入口在矮屏与横屏样式下保持可见');

assert.doesNotMatch(html, /data-act="mode-expanded15"/, "历史实验档案不再是首页可新建模式");
