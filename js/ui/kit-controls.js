// 球衣界面独用：图标仅作辅助，操作名始终保留可读文字。
import { el } from './dom.js';

const paths = {
  edit: 'm4 13 9-9 3 3-9 9-4 1z M11 6l3 3',
  next: 'm8 5 6 5-6 5',
  zoom: 'M13.5 13.5 18 18 M15.5 9A6.5 6.5 0 1 1 2.5 9a6.5 6.5 0 1 1 13 0',
};
export function kitIcon(name) {
  const ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox','0 0 20 20');
  svg.setAttribute('aria-hidden','true');
  svg.setAttribute('focusable','false');
  svg.classList.add('kr-icon');
  const path = document.createElementNS(ns,'path');
  path.setAttribute('d',paths[name]);
  svg.append(path);
  return svg;
}

// 两个原生按钮共用一个方向状态；点当前面不闪动、不丢焦点，也不改放大倍数。
export function sideSwitch(onChange) {
  const group = el('div.kr-sides', {role:'group', 'aria-label':'球衣朝向'});
  const buttons = ['正面','背面'].map((text,i) => {
    const button = el('button', {type:'button', text, 'aria-pressed':String(i === 0)});
    button.onclick = () => { if (button.getAttribute('aria-pressed') !== 'true') onChange(!!i); };
    group.append(button);
    return button;
  });
  return { group, sync(back) { buttons.forEach((b,i) => b.setAttribute('aria-pressed', String(!!i === !!back))); } };
}
