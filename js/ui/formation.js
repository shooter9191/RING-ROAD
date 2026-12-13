import { el } from './dom.js';

// 依次为 1–5 号位。阵型只解释战术意图，核心标记始终读取体系数据。
const SETS = {
  'run-gun': [[90,78],[41,50],[137,36],[62,22],[112,61]],
  'twin-towers': [[90,78],[28,51],[153,51],[65,24],[115,24]],
  grit: [[63,62],[117,62],[90,46],[65,22],[115,22]],
  'pace-space': [[90,81],[19,19],[161,19],[33,64],[147,64]],
  iso: [[30,69],[104,67],[161,25],[18,20],[56,26]],
  motion: [[79,78],[23,44],[150,60],[102,36],[58,24]],
  system: [[86,78],[25,55],[155,55],[64,30],[133,19]],
};
const POS = ['PG', 'SG', 'SF', 'PF', 'C'];

export function formation(sys) {
  const dots = (SETS[sys.id] || SETS.system).map(([x, y], i) => {
    const core = sys.core.includes(POS[i]);
    return `<g transform="translate(${x},${y})" class="${core ? 'sp-star' : ''}">
      <circle r="9"/><text text-anchor="middle" y="3.7">${i + 1}</text>
    </g>`;
  }).join('');
  return el('div.sp-court', { 'aria-hidden': 'true', html: `
    <svg viewBox="0 0 180 94" fill="none">
      <g stroke="currentColor" stroke-width="1.3">
        <path d="M9 4h162v90H9zM65 4v41h50V4M23 4v20a70 61 0 0 0 134 0V4M79 11h22"/>
        <circle cx="90" cy="16" r="4"/><circle cx="90" cy="45" r="15"/>
      </g>${dots}
    </svg>` });
}
