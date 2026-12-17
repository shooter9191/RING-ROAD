// 结算：夺冠或者出局，都收尾一次。
import { el, toast, modal } from '../ui/dom.js';
import { confirmNewRun } from '../ui/cover.js';
import { goalPanel, trainingModal } from '../ui/season-goals.js';
import { goalProgress } from '../sim/season-goals.js';
import { teamProfile, overallOf } from '../sim/ratings.js';
import { loadState, saveState, pushRecord, newRun, CAP } from '../state.js';
import { runOffseason } from '../dynasty.js';
import { buildShareCard, shareCard } from '../ui/share-card.js';
import { checkAchievements, loadUnlocked, ACHIEVEMENTS } from '../data/achievements.js';
import {
  markCleared, loadCleared, canContinueDynasty, singleSeasonRun, singleBadge,
  applyChallenge, CHALLENGE_BY_ID,
} from '../data/challenges.js';
import { markBadge } from '../data/badges.js';
import { submitDaily } from '../ui/online.js';
import { loadNick } from '../ui/player.js';
import { recordDaily } from '../ui/daily.js';
import { advanceSocialSeason, marketSummary, capLimit, fmtFans } from '../sim/social.js';
import { seasonNews } from '../sim/news.js';
import { maybeFirstLossPrompt } from '../ui/social-guide.js';
import {
  recordChainResult, loadChain, CHAIN_REWARDS, CHAIN_TITLES, CHAIN_SKINS, CHAIN_BALLS,
} from '../data/chain-rewards.js';
import { openChampionPaper } from '../ui/chain-paper.js';

const ROUND_CN = ['首轮', '半决赛', '总决赛'];

/** 找出我们最后一个打完的系列赛（用于出局文案） */
function lastSeries(run) {
  const b = run.bracket;
  if (!b) return null;
  const round = b.rounds[b.round];
  if (!round) return null;
  const s = round.series.find((x) => x.a === 'me' || x.b === 'me');
  if (!s) return null;
  const myW = s.a === 'me' ? s.w.a : s.w.b;
  const oppW = s.a === 'me' ? s.w.b : s.w.a;
  return { series: s, myW, oppW, roundIndex: b.round, oppId: s.a === 'me' ? s.b : s.a };
}

/** 挑战链结果块：链环/称号/皮肤/篮球/挑战码/铁链。只展示收藏与外观，没有数值奖励。 */
function chainResultBlock(ev, app) {
  const r = CHAIN_REWARDS[ev.stageId];
  const good = ev.firstClear || ev.reClear || ev.fullClear || ev.echo?.won || ev.gauntlet?.done;
  const box = el('div.res-chain' + (good ? '' : '.is-miss'));
  const head = el('div.res-chain-h');
  let title;
  if (ev.fullClear) title = '四环合印 · 链上宗师';
  else if (ev.gauntlet?.done) title = '铁链四连 · 铁链不坏';
  else if (ev.firstClear) title = `链环${r.numeral}「${r.ringName}」入柜`;
  else if (ev.reClear) title = `链环${r.numeral}「${r.ringName}」再次入柜`;
  else if (ev.echo) title = ev.echo.won ? '挑战码已攻克' : '挑战码未攻克';
  else title = '这一关没通';
  head.append(el('b', { text: title }), el('em', { text: 'CHAIN REWARD · 只加收藏与外观' }));
  box.append(head);

  const lines = [];
  if (ev.firstClear) lines.push(`称号「${CHAIN_TITLES[r.title].name}」、球队皮肤「${CHAIN_SKINS[r.skin].name}」、篮球「${CHAIN_BALLS[r.ball].name}」已解锁；冠军特刊和链上纪事也写好了。`);
  if (ev.fullClear) lines.push('称号「链上宗师」、球队皮肤「链环金」、篮球「链环金球」、冠军特刊合订本和链上宗师证书已解锁。');
  if (ev.reClear) lines.push('首通阵容、特刊和链环保持第一次的样子；这次计入通关次数。');
  if (ev.echo) lines.push(ev.echo.won ? `挑战码 ${ev.echo.code}：已攻克${ev.echo.firstWin ? '（首次）' : ''}，记入挑战回响。` : `挑战码 ${ev.echo.code}：这次没攻克，结果已记入挑战回响，可以再试。`);
  if (ev.gauntlet) {
    if (ev.gauntlet.broken) lines.push(`铁链断了：倒在「${CHAIN_REWARDS[ev.gauntlet.stageId]?.stageName || ''}」。可以到陈列柜重新接上。`);
    else if (ev.gauntlet.done) lines.push('铁链四连通关：称号「铁链不坏」已解锁。');
    else lines.push(`铁链已过 ${ev.gauntlet.index + 1} / 4 关：下一关「${CHAIN_REWARDS[ev.gauntlet.nextStage]?.stageName || ''}」。`);
  }
  if (!lines.length) lines.push('拿到总冠军才算通关；链环、称号、特刊都不会掉。');
  box.append(el('p', { text: lines.join(' ') }));

  const chips = el('div.res-chain-rewards');
  const kindLabel = { title: '称号', skin: '皮肤', ball: '篮球' };
  for (const nr of ev.newRewards || []) chips.append(el('span', { text: `${kindLabel[nr.kind] || '奖励'}「${nr.name}」` }));
  if (ev.fullClear) chips.append(el('span', { text: '链环印' }), el('span', { text: '冠军特刊合订本' }), el('span', { text: '链上宗师证书' }));
  if (ev.gauntlet?.done) chips.append(el('span', { text: '铁链不坏' }));
  if (ev.title) chips.append(el('span', { text: `当前称号「${ev.title.name}」` }));
  if (chips.childElementCount) box.append(chips);

  const acts = el('div.res-chain-acts');
  const bRoom = el('button.btn.btn-primary.btn-sm', { text: '打开链上陈列柜', type: 'button' });
  bRoom.onclick = () => app.go('chain');
  acts.append(bRoom);
  const snap = loadChain().stages[ev.stageId];
  if (snap && good) {
    const bPaper = el('button.btn.btn-outline.btn-sm', { text: '看冠军特刊', type: 'button' });
    bPaper.onclick = () => openChampionPaper(ev.stageId, snap);
    acts.append(bPaper);
  }
  if (ev.gauntlet && !ev.gauntlet.done) {
    const bNext = el('button.btn.btn-outline.btn-sm', { text: ev.gauntlet.broken ? '重新接链' : '打下一关铁链', type: 'button' });
    bNext.onclick = () => app.startChainGauntlet();
    acts.append(bNext);
  }
  box.append(acts);
  return box;
}

export function render(host, app) {
  const run = app.state;
  if (!run) { app.go('title'); return; }
  const champion = !!run.champion;
  const profile = teamProfile(run);
  const socialGain = advanceSocialSeason(run);
  const social = marketSummary(run);

  // 条件链：拿冠军就算通关，记在本机（解锁下一关）
  if (champion && run.challenge && run.challenge.id && run.challenge.id !== 'standard') {
    const before = loadCleared().has(run.challenge.id);
    markCleared(run.challenge.id);
    if (!before) {
      toast(`挑战通关：${run.challenge.name}`, 'good');
      run.challengeCleared = run.challengeCleared || [];
      if (!run.challengeCleared.includes(run.challenge.id)) run.challengeCleared.push(run.challenge.id);
      saveState(run);
    }
  }

  // 挑战链奖励：链环入柜、解锁称号/皮肤/篮球、挑战码回响、铁链推进（只写收藏，不改数值）
  const chainEvents = recordChainResult(run, champion);
  if (chainEvents) saveState(run);

  host.innerHTML = '';
  const wrap = el('div.result' + (champion ? '.is-champ' : ''));
  const seasonLabel = run.seasonNo && run.seasonNo > 1 ? `第 ${run.seasonNo} 季 · ` : '';
  const career = run.career && run.career.seasons > 1
    ? `<br>王朝 ${run.career.seasons} 季累计 ${run.career.w}-${run.career.l}，${run.career.titles} 座奖杯。`
    : '';

  if (champion) {
    const ring = el('div.ring-stage');
    ring.innerHTML = `
      <div class="ring-glow"></div>
      <svg class="ring-svg" viewBox="0 0 200 200" aria-hidden="true">
        <defs>
          <linearGradient id="rg" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stop-color="#ffe9a8"/><stop offset=".45" stop-color="#f2b23c"/><stop offset="1" stop-color="#9c6a12"/>
          </linearGradient>
        </defs>
        <circle cx="100" cy="100" r="64" fill="none" stroke="url(#rg)" stroke-width="13"/>
        <circle cx="100" cy="100" r="64" fill="none" stroke="rgba(255,255,255,.35)" stroke-width="1.5"/>
        <circle cx="100" cy="100" r="52" fill="none" stroke="rgba(255,255,255,.14)" stroke-width="1"/>
        <path d="M100 40 L120 74 L100 108 L80 74 Z" fill="url(#rg)"/>
        <path d="M100 40 L120 74 L100 108 L80 74 Z" fill="none" stroke="rgba(255,255,255,.4)" stroke-width="1.2"/>
        <circle cx="100" cy="74" r="5" fill="#fff8e0" opacity=".9"/>
      </svg>`;
    wrap.append(ring);
    wrap.append(el('p.eyebrow', { html: '<i></i>总冠军' }));
    wrap.append(el('h1', { text: `${seasonLabel}冠军` }));
    wrap.append(el('p.res-sub', {
      html: `${run.team.city}${run.team.name} 拿下了这个赛季的总冠军。<br>八个${run.mode === 'free' ? '自选' : '盲选'}的名字，一路打到了最后一场。${career}`,
    }));
  } else {
    const seed = run.season.seed;
    const missed = typeof seed === 'number' && seed > 8;
    const series = lastSeries(run);
    const roundIndex = series ? series.roundIndex : 0;

    wrap.append(el('p.eyebrow', { html: '<i></i>赛季结束' }));
    wrap.append(el('h1', {
      text: seasonLabel + (missed ? '没能进季后赛' : roundIndex >= 2 ? '总决赛惜败' : `止步${ROUND_CN[roundIndex]}`),
    }));

    let subHtml;
    if (missed) {
      subHtml = `常规赛 ${run.season.record.w} 胜 ${run.season.record.l} 负，排在第 ${seed}。前八名才有票。`;
    } else if (series) {
      const score = `${series.myW}-${series.oppW}`;
      if (roundIndex >= 2) {
        subHtml = `总决赛打到 ${series.myW + series.oppW} 场，${score}。差一场，或者差一个回合。`;
      } else if (roundIndex === 1) {
        subHtml = `半决赛 ${score} 出局。距离总决赛还差一轮。`;
      } else {
        subHtml = `八强 ${score} 出局。这个阵容能走到这里，已经比纸面实力多赢了几场。`;
      }
    } else {
      subHtml = '季后赛出局。这个阵容还差一块拼图。';
    }
    wrap.append(el('p.res-sub', { html: subHtml }));
  }

  // 单赛季玩法（挑战 / 娱乐局）：夺冠才算通关并点亮徽章；没夺冠就是没通关
  const badge = champion ? singleBadge(run) : null;
  const single = singleSeasonRun(run);
  const newBadge = badge ? markBadge(badge.id) : false;
  if (single) {
    const line = el('p.res-badge' + (badge ? '' : '.is-miss'));
    line.textContent = badge
      ? `单赛季通关 · 点亮徽章「${badge.name}」${newBadge ? '（新徽章）' : ''}`
      : '单赛季玩法没有通关：拿到总冠军才算成功。';
    wrap.append(line);
    if (newBadge) toast(`点亮徽章：${badge.name}`, 'good');
  }
  if (chainEvents) wrap.append(chainResultBlock(chainEvents, app));

  // 数据摘要
  const stats = el('div.res-stats');
  const best = run.roster.slice().sort((a, b) => overallOf(b.r) - overallOf(a.r))[0];
  const items = [
    ['常规赛', `${run.season.record.w} - ${run.season.record.l}`],
    ['纸面实力', Math.round(profile.overall)],
    ['体系', profile.system.name],
    ['默契', `${profile.chem >= 0 ? '+' : ''}${profile.chem.toFixed(1)}`],
    ['队内最强', best ? best.cn : '—'],
    ['球迷', fmtFans(social.followers)],
  ];
  for (const [k, v] of items) {
    const cell = el('div.res-cell');
    cell.append(el('span', { text: k }));
    cell.append(el('b', { text: String(v) }));
    stats.append(cell);
  }
  wrap.append(stats);
  if (!socialGain.skipped) {
    const up = socialGain.tier && socialGain.beforeTier && socialGain.tier.id > socialGain.beforeTier.id;
    wrap.append(el('p.res-social', {
      text: `社媒：本季${socialGain.gain >= 0 ? `涨了 ${fmtFans(socialGain.gain)}` : `掉了 ${fmtFans(-socialGain.gain)}`}，现在 ${fmtFans(social.followers)}${up ? ` · 升到「${social.tier.name}」` : `（${social.tier.name}）`}`,
    }));
  }
  if (social.postsLeft > 0) {
    const hint = el('p.res-social-hint', {
      text: `社媒还剩 ${social.postsLeft} 次发帖：赛前喊话拿下一场随机加成，回应流言让本季交易对方承担 8% 薪资。`,
    });
    hint.append(el('button.btn.btn-outline.btn-sm', {
      text: '去社媒',
      onclick: () => { archive(run, champion); app.go('social'); },
    }));
    wrap.append(hint);
  }
  const fixedChallenge = !!(run.period || (run.challenge?.id && run.challenge.id !== 'standard'));
  const modeWord = run.mode === 'free' ? '自选' : run.period?.type === 'daily' ? '每日' : run.period?.type === 'weekly' ? '每周' : '盲选';
  wrap.append(el('p.res-seed', {
    text: `种子 #${run.seed} · ${modeWord}模式 · ${fixedChallenge ? '重开请从标题重新进入同一挑战' : '重开一局会换新种子'}`,
  }));
  const newsItems = seasonNews(run);
  if (newsItems.length) {
    const sec = el('section.res-news');
    sec.append(el('h3', { text: '赛季新闻' }));
    const list = el('div.res-news-list');
    for (const n of newsItems) {
      const item = el('article.res-news-item');
      item.append(el('span', { text: n.tag }), el('p', { text: n.text }));
      list.append(item);
    }
    sec.append(list);
    wrap.append(sec);
  }
  const goal = goalPanel(run, () => render(host, app));
  if (goal) wrap.append(goal);

  // 阵容回顾
  const rosterSec = el('section.res-roster');
  rosterSec.append(el('h3', { text: '这一届的八个人' }));
  const row = el('div.res-cards');
  for (const p of run.roster) {
    const c = el('div.res-card');
    c.append(el('span', { text: p.pos }));
    c.append(el('b', { text: p.cn }));
    c.append(el('em', { text: `$${p.price}M` }));
    row.append(c);
  }
  rosterSec.append(row);
  wrap.append(rosterSec);

  // 成就
  const fresh = checkAchievements(run);
  const all = loadUnlocked();
  const achSec = el('section.res-ach');
  const head = el('div.ach-head');
  head.append(el('h3', { text: '成就' }));
  head.append(el('span', { text: `${all.length} / ${ACHIEVEMENTS.length}` }));
  achSec.append(head);
  if (fresh.length) {
    achSec.append(el('p.ach-fresh', { text: `本次新解锁 ${fresh.length} 个：${fresh.map((a) => a.name).join('、')}` }));
  }
  const achRow = el('div.ach-row');
  for (const a of ACHIEVEMENTS) {
    const on = all.includes(a.id);
    const cell = el('div.ach' + (on ? '.is-on' : ''));
    cell.append(el('i', { text: a.icon }));
    cell.append(el('b', { text: a.name }));
    cell.append(el('span', { text: a.desc }));
    achRow.append(cell);
  }
  achSec.append(achRow);
  wrap.append(achSec);

  // 行动
  const actions = el('div.res-actions');
  // 王朝主线：打完这一季进休赛期，名单和年龄带过去。单赛季玩法 / 每日 1 季 / 每周 5 季到点就结束
  if (canContinueDynasty(run)) {
    const offseasonBtn = el('button.btn.btn-primary.btn-xl', { text: '进入休赛期' });
    const proceed = () => {
      archive(run, champion);
      runOffseason(run);
      saveState(run);
      app.go('offseason');
    };
    offseasonBtn.onclick = () => {
      const progress = goalProgress(run.season);
      if (!progress?.earned || progress.reward) { proceed(); return; }
      modal({
        title: '本季还有一次特训',
        body: '进入休赛期后，这次特训就失效了。',
        actions: [
          { label: '放弃并进入休赛期', onClick: proceed },
          { label: '先去特训', kind: 'btn-primary', keepOpen: true, onClick: () => trainingModal(run, () => render(host, app)) },
        ],
      });
    };
    actions.append(offseasonBtn);
  } else {
    actions.append(el('p.res-endnote', {
      text: single
        ? '这一局到这里结束（单赛季，不计入王朝排行榜）。'
        : `${run.period?.type === 'daily' ? '每日挑战' : '每周冲刺'}打完了，成绩按种子榜计。`,
    }));
  }

  const again = el('button.btn.btn-outline', { text: '重开一局' });
  again.onclick = () => confirmNewRun(() => {
    archive(run, champion);
    // 每日 / 每周 / 挑战赛的种子是固定的，回标题重新入口，别用随机种子顶掉
    if (fixedChallenge) {
      app.state = null;
      app.go('title');
      return;
    }
    app.state = newRun({ mode: run.mode || 'blind' });
    applyChallenge(app.state, CHALLENGE_BY_ID.standard);
    app.state.phase = 'team';
    saveState(app.state);
    app.go('team');
  });
  const share = el('button.btn.btn-outline', { text: '复制战绩' });
  share.onclick = async () => {
    const w = run.season.record.w;
    const l = run.season.record.l;
    const modeWord = run.mode === 'free' ? '自选' : '盲选';
    const line = champion
      ? `我在《冠军之路》用 $${run.baseCap || CAP}M ${modeWord}了一支扩张队，${w} 胜 ${l} 负，最后拿了总冠军。`
      : `我在《冠军之路》用 $${run.baseCap || CAP}M ${modeWord}了一支扩张队，常规赛 ${w} 胜 ${l} 负${run.season.seed <= 8 ? `，季后赛走到第 ${(run.bracket?.round ?? 0) + 1} 轮` : '，没进季后赛'}。`;
    const text = `${line}\n八个人全靠${modeWord}，来组你的一支：https://ring-road-13k.pages.dev/`;
    try {
      await navigator.clipboard.writeText(text);
      toast('战绩已复制，去发给朋友', 'good');
    } catch (e) {
      toast('复制失败，手动选一下吧', 'bad');
    }
  };
  const img = el('button.btn.btn-outline', { text: '保存战绩图' });
  img.onclick = async () => {
    img.disabled = true;
    try {
      const canvas = await buildShareCard(run, champion);
      await shareCard(canvas, `${run.team.abbr || 'ring'}-road-to-the-ring.png`);
      toast('战绩图已生成', 'good');
    } catch (e) {
      toast('生成失败，换台设备再试', 'bad');
    }
    img.disabled = false;
  };

  const statsBtn = el('button.btn.btn-outline', { text: '查看数据' });
  statsBtn.onclick = () => { archive(run, champion); app.go('stats'); };
  const socialBtn = el('button.btn.btn-outline', { text: '球队社媒' });
  socialBtn.onclick = () => { archive(run, champion); app.go('social'); };
  const almanacBtn = el('button.btn.btn-outline', { text: '王朝年鉴' });
  almanacBtn.onclick = () => { archive(run, champion); app.go('almanac'); };
  const home = el('button.btn.btn-outline', { text: '回标题' });
  home.onclick = () => { archive(run, champion); app.state = null; app.go('title'); };
  actions.append(again, img, share, statsBtn, socialBtn, almanacBtn, home);
  wrap.append(actions);
  host.append(wrap);
  archive(run, champion);
  maybeSubmitPeriod(run, champion);
  maybeFirstLossPrompt(run, app);
}

// 上传中只记在当前页面。刷新或退出后可以重试，只有成功才写入存档。
const posting = new WeakSet();

/** 每日（第 1 季）/ 每周（第 5 季）种子榜自动提交 */
export function maybeSubmitPeriod(run, champion) {
  const p = run.period;
  if (!p || !p.key) return;
  if (run.periodPosted?.[p.type] === true || posting.has(run)) return;
  const seasonNo = run.seasonNo || 1;
  if (p.type === 'daily' && seasonNo !== 1) return;
  if (p.type === 'weekly' && seasonNo < 5) return;

  const rec = run.season.record || { w: 0, l: 0 };
  const weekly = p.type === 'weekly';
  // run.career 是在休赛期才累加的：第 5 季结算时它只含前 4 季，得把当前这季补上
  const wins = weekly ? (run.career?.w || 0) + rec.w : rec.w;
  const losses = weekly ? (run.career?.l || 0) + rec.l : rec.l;
  const titles = weekly ? (run.career?.titles || 0) + (champion ? 1 : 0) : (champion ? 1 : 0);
  const score = weekly
    ? Math.round(wins * 40 + titles * 300 + Math.max(0, 25 - losses) * 4)
    : Math.round(wins * 100 + (champion ? 1000 : 0) + Math.max(0, 10 - losses) * 10);
  // 先截断姓名和队名，再按发送值签名。
  const base = run.legacyName || `${run.team.city}${run.team.name}`;
  const nick = loadNick();
  const name = (nick ? `${nick}的${base}` : base).slice(0, 24);
  const team = String(run.team.abbr || '').slice(0, 12);
  const seasons = weekly ? 5 : 1;
  if (!weekly) recordDaily(p.key, score);

  run.periodPosted = run.periodPosted || {};
  posting.add(run);
  return submitDaily({
    period: p.type,
    key: p.key,
    manager: weekly ? undefined : loadNick() || '匿名经理',
    name,
    team,
    score,
    wins,
    losses,
    champion: champion ? 1 : 0,
    seasons,
  }).then((res) => {
    if (!res.ok) {
      toast(`种子榜未提交成功（${res.msg}），成绩留在本地`, 'bad');
      return;
    }
    run.periodPosted[p.type] = true;
    const saved = loadState();
    if (saved?.seed !== run.seed || saved.createdAt !== run.createdAt) return;
    saved.periodPosted = { ...saved.periodPosted, [p.type]: true };
    saveState(saved);
    const label = p.type === 'daily' ? '今日种子榜' : '本周冲刺榜';
    toast(res.rank ? `${label}第 ${res.rank} 名` : `成绩已提交，未进入${label}前 50 名`, 'good');
  }).finally(() => posting.delete(run));
}

function archive(run, champion) {
  if (run.__archived) return;
  run.__archived = true;
  pushRecord({
    title: `${run.team.city}${run.team.name}`,
    result: champion ? '总冠军' : `常规赛 ${run.season.record.w}-${run.season.record.l}`,
    date: new Date().toLocaleDateString('zh-CN'),
    champion: !!champion,
    spent: Math.round((capLimit(run) - run.cap) * 10) / 10,
    wins: run.season.record.w,
    losses: run.season.record.l,
    seed: run.season.seed || null,
    mode: run.mode,
    system: run.system,
    challenge: run.challenge && run.challenge.id !== 'standard' ? run.challenge.name : null,
    season: run.seasonNo || 1,
  });
  saveState(run);
}
