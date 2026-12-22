// 穹顶：把退役的球衣挂成一面旗帜墙。点一下，看这件球衣是怎么挂上来的。
// 王朝结算页和数据馆共用这一套。
import { el, modal } from './dom.js';
import { jerseyParts } from '../dynasty.js';
import { POOL_BY_ID } from '../data/players.js';
import { playerFace } from './photo.js';
import { kitThumbnail } from './kit-preview.js';
import { retiredUniform } from '../data/uniforms.js';
import { jerseyKeepsakePanel } from './jersey-keepsake.js';

const SEGMENTS = [
  ['seasons', '季数'],
  ['titles', '冠军'],
  ['points', '队史得分'],
  ['star', '巅峰'],
  ['honors', '个人荣誉'],
];
const HONORS = [
  ['mvps', 'MVP'],
  ['fmvps', '总决赛 MVP'],
  ['allNba', '最佳阵容'],
  ['allstars', '全明星'],
];

/** 旗帜上的名字：短的写全名，长的只留姓氏 */
function flagName(cn) {
  const s = String(cn || '').trim();
  if (s.length <= 5) return s;
  const seg = s.split('·').pop().split('-').pop().trim();
  return seg || s;
}

/**
 * @param jerseys 退役球衣（run.retiredJerseys / run.legacy.rafters）
 * @param color 球队主色；color2 副色；empty 没球衣时的提示
 */
export function raftersScene(jerseys, { run, color = '#f2b23c', color2 = '#1b1f27', empty = '还没有球衣挂上穹顶。' } = {}) {
  const box = el('div.raf');
  box.style.setProperty('--rc', color);
  box.style.setProperty('--rc2', color2);
  if (!jerseys.length) {
    box.classList.add('is-empty');
    box.append(el('p.raf-empty', { text: empty }));
    return box;
  }
  const row = el('div.raf-row');
  jerseys.forEach((j, i) => {
    const flag = el('button.raf-flag');
    flag.type = 'button';
    flag.style.setProperty('--i', String(i));
    flag.setAttribute('aria-label', `${j.cn}，${j.num} 号，效力 ${j.seasons} 季，${j.titles} 座总冠军，评分 ${j.score}`);
    const cloth = el('span.raf-cloth');
    const uniform = retiredUniform(j,run);
    cloth.style.setProperty('--rc',uniform.base);
    cloth.style.setProperty('--rc2',uniform.trim);
    cloth.append(
      kitThumbnail(uniform,j.num),
      el('b.raf-num', { text: '#' + j.num }),
      el('span.raf-name', { text: flagName(j.cn) }),
      el('span.raf-meta', { text: `${j.seasons} 季 · ${j.titles} 冠` }),
      el('em.raf-score', { text: String(j.score) }),
    );
    flag.append(el('i.raf-cable'), cloth);
    flag.onclick = () => showJersey(j,uniform,run);
    row.append(flag);
  });
  box.append(row);
  return box;
}

/** 点开一件球衣：人、队史数据、评分是怎么加出来的 */
function showJersey(j,uniform,run) {
  const p = POOL_BY_ID[j.id] || j;
  const parts = jerseyParts(j);
  const total = Math.max(1, j.score || 0);

  const body = el('div.jd');
  const head = el('div.jd-head');
  head.append(playerFace(p, { cls: 'pd-face', uniform, number:j.num, num: false }));
  const info = el('div.jd-info');
  info.append(el('b', { text: j.cn }));
  info.append(el('span', { text: `${j.pos ? `${j.pos} · ` : ''}${j.num} 号${j.when ? ` · 第 ${j.when} 季挂上穹顶` : ''}` }));
  info.append(el('span', { text:j.kit ? '挂上穹顶时的主场款' : '旧档未记录款式，按当前主场款展示' }));
  head.append(info,kitThumbnail(uniform,j.num,320));
  body.append(head);

  const grid = el('div.jd-grid');
  for (const [k, v] of [['效力', `${j.seasons} 季`], ['总冠军', `${j.titles} 座`], ['队史得分', String(j.pts)], ['巅峰', String(j.peak)]]) {
    const cell = el('div.jd-cell');
    cell.append(el('span', { text: k }), el('b', { text: v }));
    grid.append(cell);
  }
  body.append(grid);
  if (run) body.append(jerseyKeepsakePanel(run, j));

  // 评分拆解：一根条分五段，每段多长就占多少分
  const bar = el('div.jd-bar');
  const legend = el('div.jd-legend');
  SEGMENTS.forEach(([key, label], i) => {
    const v = parts[key] || 0;
    if (v > 0) {
      const seg = el(`i.seg-${i}`);
      seg.style.width = `${((v / total) * 100).toFixed(1)}%`;
      bar.append(seg);
    }
    const item = el('span' + (v > 0 ? '' : '.is-zero'));
    item.append(el(`i.seg-${i}`), document.createTextNode(`${label} ${v}`));
    legend.append(item);
  });
  const totalLine = el('p.jd-total');
  totalLine.append(document.createTextNode('这件球衣的评分 '), el('b', { text: String(j.score) }));
  body.append(totalLine, bar, legend);

  const got = HONORS.filter(([k]) => (j.honors && j.honors[k]) > 0);
  if (got.length) {
    const chips = el('div.jd-honors');
    for (const [k, label] of got) chips.append(el('span', { text: `${label} ×${j.honors[k]}` }));
    body.append(chips);
  }

  modal({ title: '穹顶上的球衣', body, actions: [{ label: '关上', kind: 'btn-primary' }] });
}
