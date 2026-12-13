// 球场渲染：一整块 SVG 全场，十个人站在上面，球会跟着事件飞。
// 不接 canvas —— SVG 缩放清晰、改起来直接，动作用 requestAnimationFrame 就够了。

const W = 1200;
const H = 600;
const FLOOR = { x: 40, y: 40, w: 1120, h: 520 };
const HOOP = {
  right: { x: 1092, y: 300 },
  left: { x: 108, y: 300 },
};

// 进攻站位（打右边篮筐时），按位置分配
const OFF_SPOTS = {
  PG: { x: 680, y: 300 },
  SG: { x: 810, y: 130 },
  SF: { x: 970, y: 70 },
  PF: { x: 810, y: 470 },
  C: { x: 910, y: 330 },
};
// 防守站位：整体往篮下收一点，和进攻位错开，别叠在一起
const DEF_SPOTS = {
  PG: { x: 780, y: 300 },
  SG: { x: 910, y: 170 },
  SF: { x: 1030, y: 120 },
  PF: { x: 910, y: 430 },
  C: { x: 1010, y: 310 },
};

const mirror = (p) => ({ x: W - p.x, y: p.y });

function spotFor(pos, defending, attackRight) {
  const table = defending ? DEF_SPOTS : OFF_SPOTS;
  const p = table[pos] || table.SF;
  return attackRight ? p : mirror(p);
}

function el(tag, attrs = {}) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined) continue;
    node.setAttribute(k, v);
  }
  return node;
}

function posColor(pos) {
  return { PG: '#3f7fd1', SG: '#c0563f', SF: '#c9a03c', PF: '#3f9a72', C: '#8a63c9' }[pos] || '#666';
}

/** 半场图案（右半场），左半场直接镜像 */
function halfCourtPaths() {
  const right = [];
  // 禁区
  right.push(`M1120 200 L917 200 L917 400 L1120 400`);
  // 罚球圈
  right.push(`M917 300 m -77 0 a 77 77 0 1 0 154 0 a 77 77 0 1 0 -154 0`);
  // 三分线：底角直线 + 以篮筐为圆心的弧
  right.push(`M1120 58 L919 58 A 300 300 0 0 0 919 542 L1120 542`);
  // 合理冲撞区
  right.push(`M1092 300 m -58 0 a 58 58 0 0 1 116 0`);
  return right;
}

/**
 * @param {HTMLElement} host 容纳球场的容器
 * @returns {{update:Function, attack:Function, shoot:Function, setPossession:Function, node:SVGElement}}
 */
export function createCourt(host) {
  const svg = el('svg', {
    viewBox: `0 0 ${W} ${H}`,
    class: 'court-svg',
    preserveAspectRatio: 'xMidYMid meet',
    role: 'img',
    'aria-label': '比赛球场',
  });

  const defs = el('defs');
  defs.innerHTML = `
    <linearGradient id="crtWood" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#3a2718"/><stop offset=".45" stop-color="#4a3220"/><stop offset="1" stop-color="#332213"/>
    </linearGradient>
    <linearGradient id="crtLight" x1=".5" y1="0" x2=".5" y2="1">
      <stop offset="0" stop-color="#ffe6bb" stop-opacity=".16"/>
      <stop offset=".55" stop-color="#fff" stop-opacity="0"/>
    </linearGradient>
    <radialGradient id="crtVig" cx=".5" cy=".5" r=".72">
      <stop offset=".55" stop-color="#000" stop-opacity="0"/>
      <stop offset="1" stop-color="#000" stop-opacity=".55"/>
    </radialGradient>
    <linearGradient id="crtUs" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="var(--us-color)" stop-opacity=".05"/>
      <stop offset="1" stop-color="var(--us-color)" stop-opacity=".16"/>
    </linearGradient>
    <linearGradient id="crtThem" x1="1" y1="0" x2="0" y2="0">
      <stop offset="0" stop-color="var(--them-color)" stop-opacity=".05"/>
      <stop offset="1" stop-color="var(--them-color)" stop-opacity=".16"/>
    </linearGradient>
    <radialGradient id="crtBall" cx=".35" cy=".3" r=".8">
      <stop offset="0" stop-color="#ffb066"/><stop offset="1" stop-color="#c65f16"/>
    </radialGradient>
  `;
  svg.append(defs);

  // 地板
  const floor = el('rect', {
    x: FLOOR.x, y: FLOOR.y, width: FLOOR.w, height: FLOOR.h,
    fill: 'url(#crtWood)', rx: 6,
  });
  svg.append(floor);

  // 木纹
  const planks = el('g', { opacity: '.5' });
  for (let y = FLOOR.y; y < FLOOR.y + FLOOR.h; y += 18) {
    planks.append(el('line', {
      x1: FLOOR.x, y1: y, x2: FLOOR.x + FLOOR.w, y2: y,
      stroke: 'rgba(0,0,0,.16)', 'stroke-width': 1.2,
    }));
  }
  svg.append(planks);

  // 两侧半场的队色涂层
  const usHalf = el('rect', { x: 640, y: FLOOR.y, width: 520, height: FLOOR.h, fill: 'url(#crtUs)' });
  const themHalf = el('rect', { x: 40, y: FLOOR.y, width: 520, height: FLOOR.h, fill: 'url(#crtThem)' });
  svg.append(themHalf, usHalf);

  // 线条
  const lines = el('g', {
    fill: 'none', stroke: 'rgba(255,232,196,.34)', 'stroke-width': 3, 'stroke-linecap': 'round',
  });
  lines.append(el('rect', {
    x: FLOOR.x, y: FLOOR.y, width: FLOOR.w, height: FLOOR.h, rx: 6,
  }));
  lines.append(el('line', { x1: 600, y1: FLOOR.y, x2: 600, y2: FLOOR.y + FLOOR.h }));
  lines.append(el('circle', { cx: 600, cy: 300, r: 72 }));
  // 左半场用 transform 镜像整组，避免手写路径
  const rightHalfGroup = el('g');
  for (const d of halfCourtPaths()) rightHalfGroup.append(el('path', { d }));
  lines.append(rightHalfGroup);
  const leftHalfGroup = el('g', { transform: `translate(${W},0) scale(-1,1)` });
  for (const d of halfCourtPaths()) leftHalfGroup.append(el('path', { d }));
  lines.append(leftHalfGroup);
  svg.append(lines);

  // 中圈队标
  const centerMark = el('g', { opacity: '.22' });
  centerMark.append(el('circle', { cx: 600, cy: 300, r: 62, fill: 'none', stroke: 'rgba(255,232,196,.5)', 'stroke-width': 2 }));
  const centerText = el('text', {
    x: 600, y: 306, 'text-anchor': 'middle', fill: 'rgba(255,232,196,.85)',
    'font-size': 34, 'font-weight': 900, 'font-family': 'Barlow Condensed, sans-serif', 'letter-spacing': 2,
  });
  centerMark.append(centerText);
  svg.append(centerMark);

  // 篮筐
  const hoops = el('g');
  for (const side of ['left', 'right']) {
    const h = HOOP[side];
    const dir = side === 'right' ? 1 : -1;
    const g = el('g');
    g.append(el('line', {
      x1: h.x + dir * 26, y1: h.y - 54, x2: h.x + dir * 26, y2: h.y + 54,
      stroke: 'rgba(255,255,255,.65)', 'stroke-width': 5, 'stroke-linecap': 'square',
    }));
    g.append(el('circle', {
      cx: h.x, cy: h.y, r: 11, fill: 'none', stroke: '#e8622c', 'stroke-width': 4,
    }));
    g.append(el('circle', { cx: h.x, cy: h.y, r: 11, fill: 'rgba(232,98,44,.14)' }));
    g.classList.add('hoop-' + side);
    hoops.append(g);
  }
  svg.append(hoops);

  // 球员层
  const tokens = el('g', { class: 'court-tokens' });
  svg.append(tokens);

  // 球
  const ball = el('circle', {
    cx: 0, cy: 0, r: 9, fill: 'url(#crtBall)',
    stroke: 'rgba(0,0,0,.35)', 'stroke-width': 1.5, class: 'court-ball',
  });
  const ballGroup = el('g', { opacity: '0' });
  ballGroup.append(ball);
  svg.append(ballGroup);

  // 暗角 + 顶光
  svg.append(el('rect', { x: FLOOR.x, y: FLOOR.y, width: FLOOR.w, height: FLOOR.h, fill: 'url(#crtVig)', rx: 6, 'pointer-events': 'none' }));
  svg.append(el('rect', { x: FLOOR.x, y: FLOOR.y, width: FLOOR.w, height: 200, fill: 'url(#crtLight)', rx: 6, 'pointer-events': 'none' }));

  host.append(svg);

  /* ---------------- 状态与接口 ---------------- */

  // 窄屏只看进攻半场：整场缩到 175px 高时人是看不清的
  const narrowMedia = window.matchMedia ? window.matchMedia('(max-width: 680px)') : null;
  let narrow = Boolean(narrowMedia && narrowMedia.matches);
  if (narrowMedia && narrowMedia.addEventListener) {
    narrowMedia.addEventListener('change', (e) => { narrow = e.matches; applyView(); });
  }

  const state = {
    us: [],
    them: [],
    attackRight: true,
    tokens: new Map(), // pid -> { g, circle, num, bar, label }
    colors: { us: '#6f2da8', them: '#888' },
    label: 'ME',
    animating: 0,
    shots: 0,
    narrow,
  };

  function applyView() {
    state.narrow = narrow;
    if (narrow) {
      svg.setAttribute('viewBox', state.attackRight ? '600 28 590 544' : '10 28 590 544');
    } else {
      svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    }
    // 只看半场时，中圈队标会被切一半，干脆藏掉
    centerMark.style.display = narrow ? 'none' : '';
  }

  function setCenter(text) {
    centerText.textContent = text || '';
  }

  function setColors(us, them, label) {
    state.colors = { us: us || '#6f2da8', them: them || '#888' };
    state.label = label || state.label;
    svg.style.setProperty('--us-color', state.colors.us);
    svg.style.setProperty('--them-color', state.colors.them);
    setCenter(label || '');
    // 半场涂层跟着队色走
    usHalf.setAttribute('fill', 'url(#crtUs)');
    themHalf.setAttribute('fill', 'url(#crtThem)');
    // 已经画出来的球员圆标也要换色：token 是懒创建的，创建时用的是当时的默认色
    for (const t of state.tokens.values()) {
      if (!t.circle) continue;
      t.circle.setAttribute('fill', t.side === 'us' ? state.colors.us : state.colors.them);
    }
  }

  function makeToken(p, side) {
    const g = el('g', { class: 'ctok ' + side });
    const halo = el('circle', { r: 34, fill: 'rgba(0,0,0,.42)' });
    const ring = el('circle', { r: 30, fill: 'none', stroke: 'rgba(255,255,255,.55)', 'stroke-width': 2.5 });
    const circle = el('circle', { r: 27, fill: side === 'us' ? state.colors.us : state.colors.them });
    const num = el('text', {
      'text-anchor': 'middle', y: 8, fill: '#fff', 'font-size': 22, 'font-weight': 900,
      'font-family': 'Barlow Condensed, sans-serif',
    });
    const barBg = el('rect', { x: -24, y: 36, width: 48, height: 5, rx: 2.5, fill: 'rgba(0,0,0,.5)' });
    const bar = el('rect', { x: -24, y: 36, width: 48, height: 5, rx: 2.5, fill: '#7be0b0' });
    g.append(halo, ring, circle, num, barBg, bar);
    g.style.cursor = 'default';
    return { g, circle, num, bar, ring, pos: p.pos, side };
  }

  function syncTokens(players, side) {
    for (const p of players) {
      // 两队可能有同一个球员（比如你选了乔丹，对手是 91 公牛）：
      // token 的 key 必须带 side，不然会互相覆盖，场上少一个人。
      const key = `${side}:${p.id}`;
      let t = state.tokens.get(key);
      if (!t) {
        t = makeToken(p, side);
        state.tokens.set(key, t);
        tokens.append(t.g);
      }
      t.circle.setAttribute('fill', side === 'us' ? state.colors.us : state.colors.them);
      t.num.textContent = String(p.num ?? '');
      if (t.num.textContent.length > 2) t.num.setAttribute('font-size', '12');
      t.g.setAttribute('data-pos', p.pos);
    }
    // 清掉不在场上的
    const all = new Set();
    for (const p of state.us) all.add(`us:${p.id}`);
    for (const p of state.them) all.add(`them:${p.id}`);
    for (const [key, t] of state.tokens) {
      if (!all.has(key)) {
        t.g.remove();
        state.tokens.delete(key);
      }
    }
  }

  function placeTokens() {
    const attackRight = state.attackRight;
    // 进攻方站进攻位，防守方站防守位；球权一翻两组人一起换半场
    const usDefending = !attackRight;
    const place = (players, defending, side) => {
      const table = defending ? DEF_SPOTS : OFF_SPOTS;
      const order = ['PG', 'SG', 'SF', 'PF', 'C'];
      const used = new Set();
      for (const p of players) {
        const t = state.tokens.get(`${side}:${p.id}`);
        if (!t) continue;
        // 阵容里可能有重复位置（两个中锋/两个前锋），占掉一个位置后顺延到空位
        let key = p.pos;
        if (used.has(key)) key = order.find((k) => !used.has(k)) || key;
        used.add(key);
        const base = table[key] || table.SF;
        const s = attackRight ? { ...base } : mirror(base);
        t.g.setAttribute('transform', `translate(${s.x} ${s.y})`);
        t.g.setAttribute('data-side', side);
        // 进攻方亮、防守方压暗：两队配色撞色时也能一眼分清谁在攻
        const attacking = defending === false;
        t.g.style.opacity = attacking ? '1' : '0.55';
        t.ring.setAttribute('stroke', attacking ? 'rgba(255,255,255,.9)' : 'rgba(255,255,255,.28)');
        t.ring.setAttribute('stroke-dasharray', attacking ? '0' : '5 5');
      }
    };
    place(state.us, usDefending, 'us');
    place(state.them, !usDefending, 'them');
    applyView();
    // 进攻方向的篮筐亮一点
    for (const side of ['left', 'right']) {
      const g = svg.querySelector('.hoop-' + side);
      if (g) g.style.opacity = (side === 'right') === attackRight ? '1' : '0.42';
    }
  }

  function update({ us, them, stamina = {}, attackRight }) {
    if (attackRight !== undefined) state.attackRight = attackRight;
    state.us = us;
    state.them = them;
    syncTokens(us, 'us');
    syncTokens(them, 'them');
    placeTokens();
    for (const [players, side] of [[us, 'us'], [them, 'them']]) {
      for (const p of players) {
        const t = state.tokens.get(`${side}:${p.id}`);
        if (!t) continue;
        const v = stamina[p.id] ?? 1;
        t.bar.setAttribute('width', String(Math.max(0, Math.min(1, v)) * 48));
        t.bar.setAttribute('fill', v > 0.7 ? '#7be0b0' : v > 0.55 ? '#f2d06a' : '#ff8a6a');
      }
    }
  }

  /** 把球放到某个球员旁边（没有动画） */
  function parkBall() {
    const list = state.attackRight ? state.us : state.them;
    const p = list[0];
    const t = p && state.tokens.get(`${state.attackRight ? 'us' : 'them'}:${p.id}`);
    if (!t) { ballGroup.style.opacity = '0'; return; }
    const m = /translate\(([-\d.]+) ([-\d.]+)\)/.exec(t.g.getAttribute('transform') || '');
    if (!m) return;
    ballGroup.setAttribute('transform', `translate(${Number(m[1]) + 36} ${Number(m[2]) - 26})`);
    ballGroup.style.opacity = '1';
  }

  function animateBall(from, to, ms, arc, onDone) {
    const t0 = performance.now();
    const ease = (p) => (p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2);
    function frame(now) {
      const p = Math.min(1, Math.max(0, (now - t0) / ms));
      const e = ease(p);
      const x = from.x + (to.x - from.x) * e;
      const y = from.y + (to.y - from.y) * e - Math.sin(p * Math.PI) * arc;
      ballGroup.setAttribute('transform', `translate(${x} ${y})`);
      if (p < 1) requestAnimationFrame(frame);
      else if (onDone) onDone();
    }
    requestAnimationFrame(frame);
  }

  function rimFlash(side, made) {
    const hoop = HOOP[side];
    const ring = el('circle', {
      cx: hoop.x, cy: hoop.y, r: 12,
      fill: 'none',
      stroke: made ? '#ffd27a' : '#9aa0a6',
      'stroke-width': 3,
    });
    svg.append(ring);
    ring.animate(
      [{ opacity: 0.95, r: 12 }, { opacity: 0, r: made ? 52 : 34 }],
      { duration: made ? 520 : 260, easing: 'ease-out' },
    ).onfinish = () => ring.remove();
  }

  /**
   * 打一次投篮：球从出手球员飞到篮筐，命中亮圈
   * @param {{side:'us'|'them', by?:string, made:boolean, pts?:number}} shot
   */
  function shoot({ side, by, made, pts = 2 }) {
    const attackingRight = side === 'us';
    state.shots = (state.shots || 0) + 1;
    if (state.attackRight !== attackingRight) {
      state.attackRight = attackingRight;
      placeTokens();
    }
    const hoop = attackingRight ? HOOP.right : HOOP.left;
    const list = side === 'us' ? state.us : state.them;
    const shooter = (by && list.find((p) => p.id === by)) || list[0];
    const t = shooter ? state.tokens.get(`${side}:${shooter.id}`) : null;
    let from = { x: 600, y: 300 };
    if (t) {
      const m = /translate\(([-\d.]+) ([-\d.]+)\)/.exec(t.g.getAttribute('transform') || '');
      if (m) from = { x: Number(m[1]), y: Number(m[2]) };
    }
    const target = { x: hoop.x, y: hoop.y };
    const ms = 520 + Math.hypot(target.x - from.x, target.y - from.y) * 0.5;
    ballGroup.style.opacity = '1';
    state.animating++;
    animateBall(from, target, ms, 70, () => {
      state.animating--;
      rimFlash(attackingRight ? 'right' : 'left', made);
      if (made) {
        const mark = el('text', {
          x: hoop.x, y: hoop.y - 30, 'text-anchor': 'middle',
          fill: '#ffd27a', 'font-size': 30, 'font-weight': 900,
          'font-family': 'Barlow Condensed, sans-serif',
        });
        mark.textContent = `+${pts}`;
        svg.append(mark);
        mark.animate([{ opacity: 1, transform: 'translateY(0)' }, { opacity: 0, transform: 'translateY(-26px)' }],
          { duration: 700, easing: 'ease-out' }).onfinish = () => mark.remove();
      }
      // 投完之后球停在篮下，下次事件再飞
      setTimeout(() => { if (state.animating === 0) parkBall(); }, 160);
    });
  }

  function setPossession(side) {
    state.attackRight = side === 'us';
    placeTokens();
    parkBall();
  }

  return { node: svg, setColors, update, shoot, setPossession, state };
}
