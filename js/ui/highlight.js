// 比赛集锦：快速模拟之后，用球场把关键回合演一遍。
// 不改变比赛结果，只做「看完再走」的转播层；可跳过。
import { el, sleep } from './dom.js';
import { createPixelCourt } from './court-pixel.js';
import { Sfx } from './audio.js';

function pickHighlights(g) {
  // 快速模拟现在会留下整场完整回合（含投篮不中、罚球、失误和 seq），
  // 优先用完整回合，老数据退回 g.events。
  const all = (g.highlightEvents || g.events || [])
    .map((e, i) => ({ e, i }))
    .filter(({ e }) => e && e.side && ['make', 'miss', 'ft', 'to'].includes(e.kind));
  if (!all.length) return [];

  const weight = ({ e }) => {
    let n = 0;
    if (e.kind === 'make') n += 4 + (e.pts >= 3 ? 3 : 0);
    if (e.kind === 'ft') n += 1;
    if (e.kind === 'to') n += 2;
    if (/扣|封盖|断|绝杀|压哨|反超/.test(e.text || '')) n += 4;
    return n;
  };

  const picked = all
    .slice()
    .sort((a, b) => weight(b) - weight(a))
    .slice(0, 7)
    .sort((a, b) => a.i - b.i)
    .map(({ e }) => e);

  // 全是打铁就不好看：至少留两个进球
  const makes = picked.filter((e) => e.kind === 'make').length;
  if (makes < 2) {
    for (const { e } of all.slice().reverse()) {
      if (e.kind === 'make' && !picked.includes(e)) picked.push(e);
      if (picked.filter((x) => x.kind === 'make').length >= 2) break;
    }
  }
  return picked.slice(0, 7);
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
  ov.setAttribute('aria-modal', 'true');
  const inner = el('div.hl-inner');

  const head = el('div.hl-head');
  const rec = el('span.hl-rec');
  rec.innerHTML = '<i></i>REC';
  head.append(rec);
  head.append(el('span.hl-title', { text: '精彩集锦' }));
  const finalEl = el('span.hl-final', {
    html: `${usAbbr} <b class="hl-us">–</b> : <b class="hl-them">–</b> ${themAbbr}`,
  });
  head.append(finalEl);
  inner.append(head);

  const courtHost = el('div.hl-court');
  inner.append(courtHost);

  const ticker = el('div.hl-ticker');
  ticker.append(el('span.hl-play', { text: '比赛结束' }));
  ticker.append(el('span.hl-text', { text: '来看看这场的几个关键回合。' }));
  inner.append(ticker);

  const actions = el('div.hl-actions');
  const skip = el('button.btn.btn-outline', { text: '跳到最后' });
  const close = el('button.btn.btn-primary', { text: '关闭' });
  actions.append(skip, close);
  inner.append(actions);

  ov.append(inner);
  document.body.append(ov);
  document.body.classList.add('hl-open');

  const court = createPixelCourt(courtHost, { highlight: true, tall: window.matchMedia('(max-width: 680px)').matches });
  if (court.setPace) court.setPace(1.5);          // 集锦要紧凑：动作放快一点
  if (run.team && run.team.palette) {
    court.setColors(run.team.palette.primary, (team && team.color) || '#888', usAbbr, team && team.color2);
  }
  court.setCenter?.({
    home: !!g.home,
    us: { abbr: run.team.abbr, name: `${run.team.city || ''}${run.team.name || ''}`, color: run.team.palette.primary },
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

  const closeAll = () => {
    if (closed) return;
    stopped = true;
    clearTimers();
    ov.remove();
    document.body.classList.remove('hl-open');
    closed = true;
    if (!finished) {
      finished = true;
      court.cancelPlay();
      court.setPaused(true);
      Sfx.stopAll();
      if (onClose) onClose();
    }
  };

  const finish = (skipped = false) => {
    if (finished) return;
    finished = true;
    clearTimers();
    finalEl.querySelector('.hl-us').textContent = String(g.score.us);
    finalEl.querySelector('.hl-them').textContent = String(g.score.them);
    finalEl.classList.add('is-final');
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
    ticker.querySelector('.hl-play').textContent = PLAY_LABEL[e.kind] || '回合';
    ticker.querySelector('.hl-text').textContent = e.text || '';

    const shot = e.kind === 'to' ? null : {
      side: e.side,
      by: e.by,
      made: e.kind === 'make' || (e.kind === 'ft' && e.pts > 0),
      pts: e.pts || (e.kind === 'ft' ? 1 : 2),
      blocked: /盖掉/.test(e.text || ''),
      ft: e.kind === 'ft',
    };
    if (g.rosters && g.rosters.us && g.rosters.them) {
      // 用这一球当时的场上五人，别拿比赛结束时的阵容去演前面的回合。
      court.update({ us: fiveAtEvent('us', e), them: fiveAtEvent('them', e), stamina: {} });
    }
    let running = false;
    if (e.seq) running = court.directSeq(e.seq, shot);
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
      const busy = !!(s.transition || s.director || s.shot || s.pass || s.loose || (s.queue && s.queue.length));
      if (busy) { timers.push(setTimeout(waitDone, 80)); return; }
      runPlay(i + 1);
    };
    timers.push(setTimeout(waitDone, 60));
  };

  skip.onclick = () => { finish(true); skip.disabled = true; };
  close.onclick = closeAll;
  ov.onclick = (ev) => { if (ev.target === ov) closeAll(); };

  // 开场停半秒再放第一个回合
  timers.push(setTimeout(() => runPlay(0), 550));
  return { close: closeAll };
}
