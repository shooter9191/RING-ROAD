// 比赛集锦：快速模拟之后，用球场把关键回合演一遍。
// 不改变比赛结果，只做「看完再走」的转播层；可跳过。
import { containDialogFocus, el } from './dom.js';
import { createPixelCourt } from './court-pixel.js';
import { Sfx } from './audio.js';
import { paletteOf } from '../data/chain-rewards.js';
import { matchUniforms } from '../data/uniforms.js';

export function pickHighlights(g) {
  // 快速模拟现在会留下整场完整回合（含投篮不中、罚球、失误和 seq），
  // 优先用完整回合，老数据退回 g.events。
  const all = (g.highlightEvents || g.events || [])
    .map((e, i) => ({ e, i }))
    .filter(({ e }) => e && e.side && ['make', 'miss', 'ft', 'to'].includes(e.kind));
  if (!all.length) return [];

  const weight = ({ e }) => {
    let n = 0;
    if (e.sig) n += 10;
    if (e.kind === 'make') n += 4 + (e.pts >= 3 ? 3 : 0);
    if (e.kind === 'ft') n += 1;
    if (e.kind === 'to') n += 2;
    if (/扣|封盖|断|绝杀|压哨|反超/.test(e.text || '')) n += 4;
    return n;
  };

  // 快速集锦要两队轮流来：每队各取 2 个最亮回合，各自尽量带一个进球。
  const picked = [];
  for (const side of ['us', 'them']) {
    const pool = all.filter(({ e }) => e.side === side).sort((a, b) => weight(b) - weight(a));
    const take = pool.slice(0, 2);
    if (take.length && !take.some(({ e }) => e.kind === 'make')) {
      const make = pool.find(({ e }) => e.kind === 'make');
      if (make && !take.includes(make)) {
        if (take.length >= 2) take[take.length - 1] = make;
        else take.push(make);
      }
    }
    picked.push(...take);
  }
  // 有一边几乎没有回合时，再从另一边补满 4 条。
  if (picked.length < 4) {
    for (const item of all.slice().sort((a, b) => weight(b) - weight(a))) {
      if (picked.length >= 4) break;
      if (!picked.includes(item)) picked.push(item);
    }
  }
  // 各队内部按比赛时间播放，有对方回合可选时就轮换。
  picked.sort((a, b) => a.i - b.i);
  const plays = [];
  while (picked.length) {
    const next = picked.findIndex(({ e }) => e.side !== plays.at(-1)?.side);
    plays.push(picked.splice(Math.max(0, next), 1)[0].e);
  }
  return plays;
}

const PLAY_LABEL = {
  make: '进球',
  miss: '打铁',
  ft: '罚球',
  to: '失误',
};

export function showHighlights(g, run, team, { onFinish, onClose } = {}) {
  const plays = pickHighlights(g);
  if (!plays.length) return null;

  const usAbbr = (run.team && run.team.abbr) || '我方';
  const themAbbr = (team && team.abbr) || '对手';
  const ov = el('div.hl');
  ov.setAttribute('role', 'dialog');
  ov.setAttribute('aria-label', '精彩集锦');
  ov.setAttribute('aria-modal', 'true');
  const inner = el('div.hl-inner');

  const head = el('div.hl-head');
  const possession = el('span.hl-possession');
  const progress = el('b.hl-progress', { text: '1 / ' + plays.length });
  head.append(el('span.hl-title', { text: '精彩集锦' }), progress, possession);
  inner.append(head);

  const courtHost = el('div.hl-court');
  inner.append(courtHost);

  const ticker = el('div.hl-ticker');
  ticker.append(el('span.hl-play', { text: '比赛结束' }));
  ticker.append(el('span.hl-text', { text: '来看看这场的几个关键回合。' }));
  inner.append(ticker);

  const actions = el('div.hl-actions');
  const skip = el('button.btn.btn-outline', { text: '看最后一球' });
  const close = el('button.btn.btn-primary', { text: '直接结算' });
  actions.append(skip, close);
  inner.append(actions);

  ov.append(inner);
  // 画布资源不足时，调用方按「没有集锦」继续末球/结算；还没挂遮罩也没锁滚动。
  let court;
  try { court = createPixelCourt(courtHost, { highlight: true, tall: window.matchMedia('(max-width: 680px)').matches }); }
  catch { return null; }
  const origin = document.activeElement;
  document.body.append(ov);
  document.body.classList.add('hl-open');

  court.setPace(3.0);
  const uniforms = matchUniforms(run, paletteOf(run), team, g.home);
  const color = uniforms.us.base;
  court.setColors(color, uniforms.them.base, usAbbr, team?.color2, uniforms);
  court.setCenter?.({
    home: !!g.home,
    us: { abbr: usAbbr, name: `${run.team?.city || ''}${run.team?.name || ''}`, color: paletteOf(run).primary },
    them: { abbr: (team && team.abbr) || 'OPP', name: (team && team.name) || '对手', color: (team && team.color) || '#888' },
  });
  const onCourt = (side) => {
    const roster = (g.rosters && g.rosters[side]) || [];
    const ids = g.onCourt && g.onCourt[side];
    if (ids && ids.length) return ids.map((id) => roster.find((p) => p.id === id)).filter(Boolean);
    return roster.slice(0, 5);
  };
  const fiveAtEvent = (side, e) => {
    const roster = (g.rosters && g.rosters[side]) || [];
    const ids = (e.onCourt && e.onCourt[side]) || [];
    const five = ids.map((id) => roster.find((p) => p.id === id)).filter(Boolean);
    return five.length ? five : onCourt(side);
  };
  if (g.rosters && g.rosters.us && g.rosters.them) {
    // 只放场上 5 人；g.rosters 里还有替补，全塞进去会重叠
    court.update({ us: onCourt('us'), them: onCourt('them'), stamina: {} });
  }

  let timers = [];
  let stopped = false;
  let finished = false;
  let closed = false;
  const clearTimers = () => { timers.forEach(clearTimeout); timers = []; };

  let releaseFocus;
  const closeAll = () => {
    if (closed) return;
    stopped = true;
    clearTimers();
    closed = true;
    const direct = !finished;
    if (direct) {
      court.cancelPlay();
      court.setPaused(true);
      Sfx.stopAll();
    }
    finished = true;
    court.dispose();
    releaseFocus?.();
    ov.remove();
    if (origin?.isConnected && !origin.disabled) origin.focus({ preventScroll:true });
    document.body.classList.remove('hl-open');
    if (direct) onClose?.();
  };

  const finish = (skipped = false) => {
    if (finished) return;
    finished = true;
    clearTimers();
    possession.textContent = `${usAbbr} ${g.score.us} – ${g.score.them} ${themAbbr}`;
    ticker.querySelector('.hl-play').textContent = '全场结束';
    ticker.querySelector('.hl-text').textContent = '集锦放完了，比分以技术统计为准。';
    court.cancelPlay();
    court.setPaused(true);
    if (skipped) Sfx.stopAll();
    else Sfx.horn?.(0.5);
    if (onFinish) onFinish(skipped);
  };

  const runPlay = (i) => {
    if (stopped) return;
    if (i >= plays.length) { finish(); return; }
    const e = plays[i];
    progress.textContent = (i + 1) + ' / ' + plays.length;
    possession.textContent = (e.side === 'us' ? usAbbr : themAbbr) + ' 进攻';
    ticker.querySelector('.hl-play').textContent = PLAY_LABEL[e.kind] || '回合';
    ticker.querySelector('.hl-text').textContent = e.text || '';

    const shot = e.kind === 'to' ? null : {
      side: e.side,
      by: e.by,
      made: e.kind === 'make' || (e.kind === 'ft' && e.pts > 0),
      pts: e.pts || e.attempt || (e.kind === 'ft' ? 1 : 2),
      blocked: !!e.blocked || /盖掉/.test(e.text || ''),
      sig: e.sig, sigDefender: e.sigDefender, foulerId:e.foulerId, passerId: e.passerId,
      blocker: e.blocker, offensiveBoard: e.offensiveBoard,
      ft: e.kind === 'ft',
    };
    if (g.rosters && g.rosters.us && g.rosters.them) {
      // 用这一球当时的场上五人，别拿比赛结束时的阵容去演前面的回合。
      court.update({ us: fiveAtEvent('us', e), them: fiveAtEvent('them', e), stamina: {} });
    }
    let running = false;
    if (e.deadBall) { // 死球失误只交给对方发球，不演活球抢断。
      court.cutTo(e.side === 'us' ? 'them' : 'us');
      running = true;
    } else if (e.seq && e.stealerId && e.sig) running = court.directSeq({ ...e.seq, sig: e.sig, stealerId: e.stealerId }, shot, { quick: true });
    else if (e.seq) running = court.directSeq(e.seq, shot, { quick: true });
    if (!running) {
      if (e.kind === 'to') {
        court.setPossession(e.side);
        Sfx.whistle?.(0.15);
      } else if (shot && shot.by) {
        // 老数据没有 seq 时退回单球演出
        court.shoot(shot);
        if (e.kind !== 'make' && e.kind !== 'miss') Sfx.tick?.(0.2);
      }
    }
    // 演完这一回合再切下一球，不按固定 1.3 秒硬切。
    const waitDone = () => {
      if (stopped || finished) return;
      const s = court.state || {};
      const busy = !!(s.director || s.shot || s.pass || s.transition?.stealBreak || s.loose?.save || s.loose?.reaction || (s.queue && s.queue.length));
      if (busy) { timers.push(setTimeout(waitDone, 80)); return; }
      runPlay(i + 1);
    };
    timers.push(setTimeout(waitDone, 60));
  };

  skip.onclick = () => { finish(true); skip.disabled = true; };
  close.onclick = closeAll;
  ov.onclick = (ev) => { if (ev.target === ov) closeAll(); };

  releaseFocus = containDialogFocus(ov, { onEscape:closeAll });
  // 开场稍停就放第一个回合
  timers.push(setTimeout(() => runPlay(0), 350));
  return { close: closeAll };
}
