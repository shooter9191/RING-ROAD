// 王朝年鉴：把每一季的战绩、纪录、个人表演和改变赛季的瞬间留下来。
import { el } from '../ui/dom.js';
import { appBar, sectionTitle } from '../ui/chrome.js';
import { almanacSummary } from '../sim/almanac.js';
import { loadChain, clearedStages, CHAIN_REWARDS, CHAIN_TITLES, localDay } from '../data/chain-rewards.js';

const MOMENT_LABEL = {
  clutch: '险胜', heartbreak: '心碎', buzzer: '压哨', show: '爆发', triple: '三双',
};

/** 年鉴里的「链上纪事」章节：只列挑战链通关陈列，点去陈列柜看特刊与纪事。 */
function chainCard(app, from) {
  const chain = loadChain();
  const cleared = clearedStages(chain);
  if (!cleared.length) return null;
  const card = el('section.alm-card.alm-chain');
  card.append(sectionTitle('链上纪事', '点选关卡查看首通阵容和特刊'));
  const list = el('div.alm-chain-list');
  for (const id of cleared) {
    const r = CHAIN_REWARDS[id];
    const st = chain.stages[id];
    const row = el('button.alm-chain-row', {
      type: 'button', onclick: () => app.go('chain', { from: 'almanac', origin: { from }, stage: id }),
    });
    row.style.setProperty('--ring', r.ringColor);
    row.append(
      el('i', { text: r.ringWord }),
      el('b', { text: r.stageName }),
      el('span', { text: `${st.manager || '匿名经理'} 的 ${(st.team?.city || '') + (st.team?.name || '')} · ${localDay(st.clearedAt)} · 常规赛 ${st.record.w}-${st.record.l}` }),
      el('em', { text: CHAIN_TITLES[r.title]?.name || '' }),
    );
    list.append(row);
  }
  card.append(list);
  return card;
}

export function render(host, app, { from } = {}) {
  host.innerHTML = '';
  const run = app.state;
  if (!run) {
    const head = el('header.alm-simple-head');
    head.append(el('b', { text: '王朝年鉴' }));
    head.append(el('button.btn.btn-ghost.btn-sm', { text: '回标题', onclick: () => app.go('title') }));
    host.append(head);
    const empty = el('div.alm-empty');
    empty.append(el('h2', { text: '还没有王朝' }));
    empty.append(el('p', { text: '开一局盲选，打完第一场常规赛，这里就会开始记你的队史。' }));
    empty.append(el('button.btn.btn-primary', { text: '去开一局', onclick: () => app.go('title') }));
    host.append(empty);
    const collection = chainCard(app, from);
    if (collection) host.append(collection);
    return;
  }

  const target = from || (run.phase === 'playoffs' ? 'bracket' : run.phase);
  host.append(appBar(run, {
    step: '王朝年鉴',
    right: [
      { label: '返回', onClick: () => app.go(target) },
    ],
    onExit: target === 'title' ? null : () => app.go('title'),
  }));

  const s = almanacSummary(run);
  const total = s.seasons.reduce((acc, row) => ({ w: acc.w + (row.w || 0), l: acc.l + (row.l || 0) }), { w: 0, l: 0 });
  const page = el('div.alm-page');
  const hero = el('div.alm-hero');
  const heroCopy = el('div.alm-hero-copy');
  heroCopy.append(el('span.alm-kicker', { text: `第 ${run.seasonNo || 1} 季 · ${run.team?.name || '我们的球队'}` }));
  heroCopy.append(el('h2', { text: '王朝年鉴' }));
  const tagline = !s.gameLog.length
    ? (total.w || total.l ? `王朝累计 ${total.w} 胜 ${total.l} 负` : '第一场还没跳球，队史等你写。')
    : s.bestStreak
      ? `最长连胜 ${s.bestStreak} 场。每一场都算数。`
      : '还没尝过胜利，下一场写进队史。';
  heroCopy.append(el('p', { text: tagline }));
  hero.append(heroCopy);

  if (!s.gameLog.length && !s.moments.length && !total.w && !total.l) {
    const first = run.season?.games?.[0];
    if (first) hero.append(el('p', { text: '揭幕战 · ' + (first.home ? '主场' : '客场') + '对阵 ' + first.oppName }));
    page.append(hero);
    const collection = chainCard(app, from);
    if (collection) page.append(collection);
    host.append(page);
    return;
  }

  const stats = el('div.alm-stats');
  for (const [label, value, sub] of [
    ['赛季', s.seasons.length, `${s.career.titles || 0} 冠`],
    ['常规赛', `${total.w}-${total.l}`, '含本赛季'],
    ['比赛', s.gameLog.length, '本季已记录'],
    ['高光', s.moments.length, '王朝瞬间'],
  ]) {
    const cell = el('div.alm-stat');
    cell.append(el('span', { text: label }));
    cell.append(el('b', { text: String(value) }));
    cell.append(el('em', { text: sub }));
    stats.append(cell);
  }
  hero.append(stats);
  page.append(hero);

  const grid = el('div.alm-grid');
  const collection = chainCard(app, from);
  if (collection) grid.append(collection);

  // 当前赛季：每场比分、核心数据和标签
  const seasonCard = el('section.alm-card');
  seasonCard.append(sectionTitle('本季比赛', '比分 · 最佳球员 · 关键时刻'));
  if (s.gameLog.length) {
    const list = el('div.alm-games');
    for (const g of s.gameLog) {
      const row = el('div.alm-game' + (g.win ? '.is-win' : '.is-loss'));
      const no = el('span.alm-game-no', { text: `${g.playoff ? 'P' : 'G'}${g.no}` });
      const body = el('div.alm-game-main');
      body.append(el('b', { text: `${g.win ? '胜' : '负'} ${g.us}-${g.them} ${g.oppName || '对手'}` }));
      if (g.top) body.append(el('span', { text: `${g.top.cn} ${g.top.pts} 分 ${g.top.reb} 板 ${g.top.ast} 助` }));
      if (g.tripleDouble) body.append(el('em', { text: `三双 · ${g.tripleDouble.cn}` }));
      if (g.close) body.append(el('i', { text: g.margin <= 3 ? '打到最后' : '险胜' }));
      row.append(no, body);
      list.append(row);
    }
    seasonCard.append(list);
    grid.append(seasonCard);
  }

  // 队史纪录
  const recCard = el('section.alm-card');
  recCard.append(sectionTitle('队史纪录', '只会被更大的数字改写'));
  const records = [];
  const r = s.records;
  if (r.teamHigh) records.push(['单场最高分', `${r.teamHigh.us} 分`, `对 ${r.teamHigh.opp} · 第 ${r.teamHigh.seasonNo} 季`]);
  if (r.playerHigh) records.push(['单场个人得分', `${r.playerHigh.pts} 分`, `${r.playerHigh.cn} · 对 ${r.playerHigh.opp}`]);
  if (r.biggestWin) records.push(['最大赢球', `+${r.biggestWin.margin}`, `${r.biggestWin.us}-${r.biggestWin.them} 对 ${r.biggestWin.opp}`]);
  if (r.biggestLoss) records.push(['最惨失利', `-${r.biggestLoss.margin}`, `${r.biggestLoss.us}-${r.biggestLoss.them} 对 ${r.biggestLoss.opp}`]);
  if (s.bestStreak) records.push(['最长连胜', `${s.bestStreak} 场`, '王朝队史']);
  if (s.jerseys) records.push(['退役球衣', `${s.jerseys} 件`, `球衣总评分 ${s.dynastyScore}`]);
  if (!records.length) recCard.append(el('p.alm-muted', { text: '纪录墙还空着。' }));
  else {
    const list = el('div.alm-records');
    for (const [label, value, sub] of records) {
      const row = el('div.alm-record');
      row.append(el('span', { text: label }), el('b', { text: value }), el('em', { text: sub }));
      list.append(row);
    }
    recCard.append(list);
  }
  grid.append(recCard);

  // 高光瞬间
  const momentCard = el('section.alm-card');
  momentCard.append(sectionTitle('王朝瞬间', '记住那些让你拍桌子或拍大腿的球'));
  if (!s.moments.length) momentCard.append(el('p.alm-muted', { text: '还没发生什么值得写进年鉴的瞬间。' }));
  else {
    const list = el('div.alm-moments');
    for (const m of s.moments.slice(0, 12)) {
      const row = el('div.alm-moment');
      row.append(el('b', { text: MOMENT_LABEL[m.kind] || '瞬间' }));
      const body = el('span');
      body.append(el('strong', { text: m.text }));
      body.append(el('small', { text: `第 ${m.seasonNo} 季 · 对 ${m.opp}` }));
      row.append(body);
      list.append(row);
    }
    momentCard.append(list);
  }
  grid.append(momentCard);

  // 历史赛季
  const seasonsCard = el('section.alm-card.alm-seasons');
  seasonsCard.append(sectionTitle('赛季履历', '一季一格'));
  if (!s.seasons.length) seasonsCard.append(el('p.alm-muted', { text: '还没有完成过赛季。' }));
  else {
    for (const sea of s.seasons) {
      const row = el('div.alm-season' + (sea.champion ? '.is-champion' : ''));
      row.append(el('b', { text: `S${sea.seasonNo}` }));
      row.append(el('span', { text: `${sea.w}-${sea.l}` }));
      row.append(el('em', { text: sea.current ? `${sea.result}（当前）` : sea.result }));
      seasonsCard.append(row);
    }
  }
  grid.append(seasonsCard);

  page.append(grid);
  host.append(page);
}
