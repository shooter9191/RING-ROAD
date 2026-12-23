import {hasLeagueDesk,openingPreview} from '../ui/league-news-data.js';
import {subsidyBuffText} from '../sim/trade-subsidy.js';
import {renderTradeCorrection} from '../ui/official-roster-correction.js';
import {officialTradeRosterIssue} from '../sim/official-trade.js';
import {usesOfficialCourt,previewOfficialOpponent,lockOfficialOpponent} from '../sim/official-court.js';
import { medicalRotationPanel } from '../ui/medical-rotation.js';
import { recordBook, raceBook } from '../ui/franchise-books.js';
import { duelControl } from '../ui/dynasty-duel.js';
import { hasSeasonDesk, stageRail, scheduleGroups, arrangeNext, midseasonPaper, seasonDigest } from '../ui/season15-desk.js';
import { tradeWindowAfter } from '../sim/season-format.js';
import { season15Story } from '../sim/season15-story.js';
import { opponentProvenance } from '../ui/opponent-provenance.js';
// 常规赛：10 场，赛程 + 排名 + 下一场对手 + 赛前侦察。点进去才是临场指挥。
import { el, toast, modal, closeModal } from '../ui/dom.js';
import { appBar, sectionTitle, money } from '../ui/chrome.js';
import { findTeam } from '../data/teams.js';
import { teamProfile, overallOf, posLabel } from '../sim/ratings.js';
import { expandedSettlementBlocked, simulateStandings, saveState, buildSchedule, oppSeed, pendingSaveFailure, afterDurableSave } from '../state.js';
import { leagueHeadlines } from '../sim/league-life.js';
import { makeOpponent, winner, createGame, simulateFull } from '../sim/engine.js';
import { settleGame } from '../sim/settle-game.js';
import { regularBreakOf } from '../sim/regular-break.js';
import { regularGameSeed } from '../sim/regular-game-seed.js';
import { betweenFixtures } from '../ui/between-fixtures.js';
import { goalProgress } from '../sim/season-goals.js';
import { goalPanel } from '../ui/season-goals.js';
import { pledgePanel } from '../ui/dynasty-pledges.js';
import { maybeFirstLossPrompt, seasonSocialHint } from '../ui/social-guide.js';
import { paletteOf } from '../data/chain-rewards.js';
import { guideButton } from '../ui/kit-guide.js';
import { PLANS, PLAN_BY_ID, scoutReport, coachRead, coachStaffForTier, opponentPlanFor } from '../data/scouting.js';
import { attackRoleOf } from '../sim/roles.js';
import {
  DYNASTY_MAX_SEASONS, activePool, prepareGameLineup, rivalOf,
} from '../dynasty.js';
import { isRankedRun, runKind, runLabel } from '../data/challenges.js';
import { marketSummary, fmtFans } from '../sim/social.js';
import { playerName } from '../data/player-editions.js';
import { showHighlights } from '../ui/highlight.js';
import { replayFinalShot } from '../ui/final-shot.js';
import { STORY_GAMES, seasonStory, resolveStory } from '../sim/season-stories.js';
import { isRescueScenario, isExpandedSeason as expandedBatch } from '../sim/season-format.js';
import { playerFace } from '../ui/photo.js';
import { latestGameNews, gameNews } from '../sim/news.js';
import { tradesLeft, tradeLimitReached, regularTradeWindow } from '../sim/market.js';
import { regularRosterMissing, regularFreeAgents, regularFreeAgentPrice, signRegularFreeAgent, signRegularWalkOn } from '../sim/regular-free-agency.js';

export function render(host, app) {
  const run = app.state;
  if (!run) { app.go('title'); return; }
  if (run.phase === 'lineup' || run.phase === 'draft') { app.go(run.phase); return; }
  if (!run.season.games.length && !(expandedBatch(run) && run.season.idx > 0)) buildSchedule(run);
  if (run.regularBreak) { renderBreakReturn(host, app); return; }
  if(renderTradeCorrection(host,app,()=>render(host,app)))return;
  paint(host, app);
  if (!hasSeasonDesk(run)) maybeNewsFlash(run);
}

// 比赛中途不能改写阵容、赛前部署或用快模覆盖同一场；先续战，或显式放弃停点。
function renderBreakReturn(host, app) {
  const run = app.state, cp = regularBreakOf(run);
  const card = el('section.next-game', { 'aria-label':'未完的常规赛' });
  const back = () => app.go('title');
  const actions = el('div.ng-actions');
  if (cp) {
    card.append(el('h2', { text:`第 ${cp.game.q} 节结束 · ${cp.game.score.us} – ${cp.game.score.them}` }),
      el('p.ng-note', { text:`对手：${cp.game.oppName}。比分、体能、换人和节间布置已保存。本场还没计入战绩。` }));
    actions.append(el('button.btn.btn-primary.btn-xl', { text:'回到节间布置', onclick:()=>app.go('game', { gameIndex:run.season.idx }) }));
  } else {
    card.append(el('h2', { text:'这份节间记录不能用于当前场次' }),
      el('p.ng-note', { text:'未按损坏或过期的记录补算比分。可回标题备份，或仅放弃节间记录。' }));
  }
  const discard = () => modal({ title:'放弃这场的节间记录？', body:'本场要从头重打。之前已完成的比赛和王朝存档不会受影响。',
    trapFocus:true, actions:[{ label:'保留记录' }, { label:'放弃节间记录', keepOpen:true, onClick:() => {
      closeModal();
      delete run.regularBreak;
      const rerender = () => { if (app.state === run && app.screen === 'season') app.go('season'); };
      if (saveState(run, {activate:false})) rerender(); else afterDurableSave(run, rerender);
    }}] });
  actions.append(el('button.btn.btn-outline', { text:'放弃并重打', onclick:discard }));
  card.append(actions);
  host.replaceChildren(appBar(run,{step:'常规赛 · 未完场次',onExit:back,exit:{confirm:'回标题',body:'比赛仍保存在最近的节间。'}}),
    el('div.season', {}, [card]));
}

function paint(host, app) {
  const run = app.state;
  host.innerHTML = '';
  if (expandedBatch(run) && run.season.idx > 0 && !run.season.games[run.season.idx] && expandedSettlementBlocked(run)) {
    const card = el('section.next-game.done', { role: 'alert' });
    card.append(el('h2', { text: '赛季暂时无法结算' }),
      el('p', { text: '这份存档的赛果或最终排名不完整，不能确定是否晋级。当前进度保留，不会补算比分。' }),
      el('p', { text: '如有完整备份，可回标题打开「我的存档」。先导出现有进度，再导入之前的备份。' }),
      el('button.btn.btn-outline', { text: '回标题', onclick: () => app.go('title') }));
    host.append(el('div.season', {}, [card]));
    return;
  }
  const expanded = hasSeasonDesk(run);
  const rows = simulateStandings(run);
  const desk = expanded ? season15Story(run, { standings: rows }) : null;
  const tradeOpen = canTrade(run);
  const story = prepareStory(run);
  const kind = runKind(run);
  const step = kind === 'daily' || kind === 'weekly'
    ? `${kind === 'daily' ? '每日挑战' : '每周冲刺'} · 第 ${run.seasonNo || 1} / ${run.period?.sprint || 1} 季`
    : kind === 'standard'
      ? `常规赛 · 第 ${run.seasonNo || 1} / ${DYNASTY_MAX_SEASONS} 季`
      : `${kind === 'casual' ? '娱乐局' : '挑战'} · 单赛季（${runLabel(run)}）`;
  host.append(appBar(run, {
    step: isRescueScenario(run) ? '救火经理 · ' + step : step,
    right: [
      { href: `${run.season.record.w} 胜 ${run.season.record.l} 负` },
      { label: '阵容', onClick: () => app.go('lineup') },
      { label: '数据', onClick: () => app.go('stats') },
      { label: '社媒', onClick: () => { saveState(run); app.go('social'); } },
      tradeOpen ? { label: expanded ? '交易' : `发起交易 · 剩 ${tradesLeft(run)} 笔`, onClick: () => app.go('trade') } : null,
    ].filter(Boolean),
    onExit: () => { saveState(run); app.go('title'); },
  }));

  const profile = teamProfile(run);
  const wrap = el('div.season' + (expanded ? '.s15-season' : ''));
  if (!expanded && tradeOpen) wrap.append(tradeBanner(run, app));
  const goal = goalPanel(run, () => paint(host, app));
  if (!expanded && goal) wrap.append(goal);
  const lastNews = latestGameNews(run);
  if (!expanded && lastNews) wrap.append(newsCard(run, lastNews));

  // 左：赛程
  const left = el('div.se-main');
  const idx = run.season.idx;
  const next = run.season.games[idx];

  if (isRescueScenario(run) && run.seasonNo === 2 && idx === 7) {
    left.append(el('p.s15-rescue-handover',{text:'你从第 8 场接手。查看半程报告和医务室，再决定是调整轮换还是交易。'}));
  }
  if (expanded && next) left.append(stageRail(run));
  let formStrip;

  // 近 5 场状态条：连胜/连败一眼看出来
  const recent = run.season.games.slice(Math.max(0, idx - 5), idx).filter((g) => g.result);
  if (recent.length) {
    const strip = el('div.se-form');
    strip.append(el('span.sf-label', { text: '近 5 场' }));
    for (const { result } of recent) strip.append(el('i' + (result.win ? '.w' : '.l'), { text: result.win ? '胜' : '负' }));
    const wins = recent.filter((g) => g.result.win).length;
    strip.append(el('b', { text: `${wins}-${recent.length - wins}` }));
    if (expanded) formStrip = strip; else left.append(strip);
  }

  if (next) {
    if (regularRosterMissing(run)) left.append(regularFreeAgencyPanel(run, () => paint(host, app)));
    if (!expanded && story) left.append(storyCard(run, story, host, app));
    const match = nextCard(run, profile, next, host, app, idx);
    if (expanded) {
      const isMidpoint = idx === tradeWindowAfter(run);
      const report = midseasonPaper(run, tradeOpen ? () => app.go('trade') : null);
      const requiredGoal = !goalProgress(run.season) ? goal : null;
      arrangeNext(match, run, desk, {requiredGoal, report:isMidpoint ? report : null});
      left.append(match);
      if (tradeOpen && (!isMidpoint || !report)) left.append(tradeBanner(run, app));
      if (!isMidpoint && report) left.append(report);
      if (story) left.append(storyCard(run, story, host, app));
      if (goal && !requiredGoal) left.append(goal);
      if (formStrip) left.append(formStrip);
    } else left.append(match);
    if(idx===0 && hasLeagueDesk(run)) {
      const first=run.seasonNo===1, closed=run.league.officialSummers?.[run.seasonNo];
      if(first || Number.isInteger(closed?.endSequence)){
        const lead=first ? openingPreview(run)?.top[0] : null;
        const link=el('section.next-game',{'aria-label':'联盟画报'});
        link.append(el('p.ng-note',{text:lead?'开季实力榜头名：'+lead.name+'。'+lead.star.cn+'领衔，球队实力 '+Number(lead.strength.toFixed(2))+'。':'联盟画报已出刊：这个夏天，哪些球队换了人？'}),
          el('button.btn.btn-outline',{text:first?'看联盟实力前瞻':'看上个夏窗的联盟变动',
            onclick:()=>app.go('social',{tab:'league-news',onBack:()=>app.go('season'),backLabel:'‹ 回到下一场'})}));
        left.append(link);
      }
    }
    const socialHint = seasonSocialHint(run, app);
    if (socialHint) left.append(socialHint);
  } else {
    left.append(finishedCard(run, host, app));
    if (expanded) { const digest = seasonDigest(run); if (digest) left.append(digest); }
  }

  const race = raceBook(run, rows);
  if (race) left.append(race);
  const records = recordBook(run, false, app);
  if (records) left.append(records);

  const notes = (run.storyLog || []).filter((r) => r.seasonNo === (run.seasonNo || 1) && r.change?.text);
  if (notes.length) left.append(storyNotes(notes));
  left.append(scheduleList(run, idx));
  const duel = duelControl(run, app);
  if (duel) left.append(duel);
  if (expanded && lastNews) left.append(newsCard(run, lastNews));
  wrap.append(left);

  // 右：球市卡 + 排名
  const side = standings(run, profile, rows);
  const pledge = pledgePanel(run, () => paint(host, app));
  if (pledge) side.prepend(pledge);
  side.insertBefore(marketCard(run, app), side.firstChild);
  wrap.append(side);
  host.append(wrap);
  if (!expanded) maybeFirstLossPrompt(run, app);
}

function regularFreeAgencyPanel(run, onChange) {
  const section = el('section.tr-buyout', { 'aria-label': '赛季中自由市场补人' });
  section.append(sectionTitle('自由市场 · 补齐名单', `还差 ${regularRosterMissing(run)} 人。补满 8 人前不能继续打常规赛。签约不占交易次数。`));
  const row = el('div.buyout-row');
  section.append(row);
  const apply = (res) => {
    if (!res.ok) { toast(res.msg, 'bad'); return; }
    saveState(run);
    toast('签约完成 · ' + run.roster.length + ' / 8 人', 'good');
    onChange();
  };
  for (const p of regularFreeAgents(run)) {
    const price = regularFreeAgentPrice(run, p);
    const card = el('div.buyout-card.regular-fa-card');
    card.append(el('b', { text: `${posLabel(p)} · ${playerName(p)}` }),
      el('span.bo-meta', { text: `综合 ${p.overall} · ${p.age} 岁 · $${money(price)}M` }),
      el('button.btn.btn-outline.btn-sm', {
        text: '签下', 'aria-label': `签下 ${playerName(p)}`, disabled: price > run.cap,
        onclick: () => apply(signRegularFreeAgent(run, p.id)),
      }));
    row.append(card);
  }
  const fallback = el('div.walkon-box', {}, [el('b', { text: '也可签 $0 落选秀' })]);
  const choices = el('div.wo-row');
  for (const pos of ['PG', 'SG', 'SF', 'PF', 'C']) choices.append(el('button.btn.btn-outline.btn-sm', {
    text: `${pos} · 落选秀`, onclick: () => apply(signRegularWalkOn(run, pos)),
  }));
  fallback.append(choices);
  section.append(fallback);
  return section;
}

/** 只把故事编号放进存档。医务室、阵容或赛程已经变化时以当前实况为准。 */
function prepareStory(run) {
  const story = seasonStory(run);
  const old = run.storyPending;
  if (old?.key !== story?.key || old?.id !== story?.id) {
    run.storyPending = story ? { key: story.key, id: story.id, idx: story.idx, seasonNo: story.seasonNo } : null;
    saveState(run);
  }
  return story;
}

function storyNotes(entries) {
  const note = el('details.match-scout.story-notes');
  note.append(el('summary', { text: `本季更衣室手记 · ${entries.length} 条` }));
  for (const e of entries) {
    note.append(el('p.story-body', { text: `第 ${e.idx + 1} 场前 · ${e.option}：${e.change.text}。` }));
  }
  return note;
}

function storyCard(run, story, host, app) {
  const sec = el('section.story');
  const head = el('div.story-head');
  head.append(el('span.story-tag', { text: story.tag }));
  head.append(el('span.story-when', { text: `第 ${story.idx + 1} 场前` }));
  sec.append(head);
  sec.append(el('h3', { text: story.title }));
  sec.append(el('p.story-body', { text: story.body }));

  const opts = el('div.story-opts');
  for (const opt of story.options) {
    const b = el('button.story-opt');
    b.append(el('b', { text: opt.label }));
    b.append(el('span', { text: opt.change.text }));
    b.onclick = () => {
      if (app.state !== run || !sec.isConnected) return;
      const receipt = resolveStory(run, story, opt.key);
      if (!receipt) {
        paint(host, app);
        return;
      }
      // 只有写盘成功（或用户恢复存档后）才提示“已兑现”。
      saveState(run);
      afterDurableSave(run, () => {
        if (app.state !== run || !host.isConnected || !sec.isConnected) return;
        toast(receipt.change.text, 'good');
        paint(host, app);
      });
    };
    opts.append(b);
  }
  sec.append(opts);
  return sec;
}

// 侦察面板展开状态独立保存：选目标/切换部署都会整页重绘，不能把已展开的面板收起来
const scoutOpen = { key: '', open: false };

function nextCard(run, profile, game, host, app, idx) {
  const team = findTeam(game.oppId);
  const card = el('div.next-game');
  card.style.setProperty('--opp', team.color);

  const head = el('div.ng-head');
  head.append(el('span.ng-round', { text: `第 ${run.season.idx + 1} / ${run.season.games.length} 场` }));
  head.append(guideButton({ run, team, home:game.home }));
  if (game.b2b) head.append(el('span.ng-b2b', { text: '背靠背 · 体力 -12%' }));
  card.append(head);

  const body = el('div.ng-body');
  const us = el('div.ng-team');
  us.append(badge(run.team.abbr, paletteOf(run).primary));
  us.append(el('b', { text: `${run.team.city}${run.team.name}` }));
  us.append(el('span', { text: `纸面 ${Math.round(profile.overall)}` }));

  const vs = el('div.ng-vs');
  vs.append(el('span', { text: 'VS' }));
  vs.append(el('em', { text: game.home ? '主场' : '客场' }));

  const officialPreview=usesOfficialCourt(run)?previewOfficialOpponent(run,team):null;
  const shownTeam=officialPreview||team;
  const them = el('div.ng-team.right');
  them.append(badge(team.abbr, team.color));
  them.append(el('b', { text: team.name }));
  them.append(el('span', { text: `纸面 ${Math.round((shownTeam.off + shownTeam.def) / 2)}` }));

  body.append(us, vs, them);
  card.append(body);

  const opp = officialPreview || makeOpponent(team, activePool(run, team.id), oppSeed(run, idx));
  const report = scoutReport(shownTeam, opp.players, profile);
  const note = el('p.ng-note', { text: team.blurb });
  const star = report.stars[0]?.p;
  if (star) note.append(el('em', { text: ` 本场重点盯防：${playerName(star)}（${attackRoleOf(star).name}）` }));
  card.append(note);
  const gp = goalProgress(run.season);
  if (gp) {
    card.append(el('p.ng-goal', {
      text: `本场目标：${gp.goal.name} · ${gp.goal.rule}（当前 ${gp.count}/${gp.goal.target}）`,
    }));
  }

  // 对手叙事：以前交过几次手、赢没赢过、算不算宿敌
  const rec = (run.rivalries || {})[team.id];
  if (rec && rec.meetings) {
    const line = el('p.ng-record');
    line.append(el('i', { text: '交手' }));
    line.append(el('b', { text: `${rec.w} 胜 ${rec.l} 负` }));
    if (rec.streak > 1) line.append(el('span.good', { text: `正在 ${rec.streak} 连胜` }));
    else if (rec.streak < -1) line.append(el('span.bad', { text: `正在 ${-rec.streak} 连败` }));
    else if (rec.last) line.append(el('span', { text: rec.last === 'w' ? '上次赢了' : '上次输了' }));
    const rival = rivalOf(run);
    if (rival && rival.id === team.id && (rec.l > rec.w || rec.meetings >= 3)) {
      line.append(el('em', { text: '· 宿敌' }));
    }
    card.append(line);
  }

  const scoutKey = `${run.seasonNo || 1}:${idx}`;
  const scout = el('details.match-scout', {
    open: scoutOpen.key === scoutKey ? scoutOpen.open : !!game.plan,
  });
  scout.addEventListener('toggle', () => { scoutOpen.key = scoutKey; scoutOpen.open = scout.open; });
  scout.append(el('summary', { text: '赛前侦察与部署' + (game.plan ? ' · 已部署' : '') }),
    scoutPanel(run, team, game, report, profile, host, app, opp.players.slice(5)));
  card.append(scout);

  const hurt = (run.roster || []).filter(p => p.injury > 0);
  const medical = medicalRotationPanel(run, () => paint(host, app));
  if (medical) card.append(medical);

  const actions = el('div.ng-actions');
  const play = el('button.btn.btn-primary.btn-xl', { html: '临场指挥 <svg viewBox="0 0 24 24" width="18" height="18"><path d="M8 5l9 7-9 7z" fill="currentColor"/></svg>' });
  play.onclick = () => {
    if (!goalProgress(run.season)) {
      toast('先从顶部选一个赛季目标');
      document.querySelector('.se-goal')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    app.go('game', { gameIndex: idx });
  };
  const sim = el('button.btn.btn-outline', { text: '快速模拟' });
  sim.onclick = async () => {
    // 连点两下别把同一场算两次
    if (game.result) return;
    if (!goalProgress(run.season)) {
      toast('先从顶部选一个赛季目标');
      document.querySelector('.se-goal')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    sim.disabled = true;
    const res = quickSim(run, team, game);
    const saved = saveState(run);
    const done = () => {
      toast(res.text, res.g && winner(res.g) === 'us' ? 'good' : 'bad');
      if (res.feedback) toast(res.feedback);
      if (game.injuryNote) toast(game.injuryNote, 'bad');
      afterGame(run, host, app);
    };
    if (!saved) {
      afterDurableSave(run, () => { if (app.state === run && app.screen === 'season') done(); });
      return;
    }
    if (res.g) {
      // 看完集锦或跳到最后时播最后一球，关闭集锦直接结算。
      let hl = null;
      const afterHighlight = async () => {
        await replayFinalShot(res.g, run, team);
        done();
      };
      hl = showHighlights(res.g, run, team, {
        onFinish: () => {
          if (hl) hl.close();
          afterHighlight();
        },
        onClose: () => {
          done();
        },
      });
      if (!hl) afterHighlight();
    } else {
      done();
    }
  };
  if (regularRosterMissing(run)||officialTradeRosterIssue(run)) { play.disabled = true; sim.disabled = true; }
  actions.append(play, sim);
  card.append(actions);

  if (isRankedRun(run)) {
    const batchActions = el('div.ng-actions');
    const advance = el('button.btn.btn-outline', {
      'data-fast-forward': '',
      text: fastForwardTarget(run) < run.season.games.length ? '模拟到交易窗口' : '模拟到常规赛结束',
      disabled: hurt.length > 0 || regularRosterMissing(run) > 0,
    });
    advance.onclick = async () => {
      if (advance.disabled || batches.has(run)) return;
      advance.disabled = true;
      const control = new AbortController();
      const stop = () => control.abort();
      const hidden = () => { if (document.hidden) stop(); };
      const isCurrent = () => app.state === run && app.screen === 'season' && advance.isConnected;
      let dialog, count, meter, toTitle = false;
      const wasInert = host.inert;
      function progress({ played, total, wins, losses }) {
        if (!dialog) {
          count = el('p', { role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true' });
          meter = el('progress', { max: total, value: 0, 'aria-label': '本段已保存场数' });
          const body = el('div', {}, [count, meter, el('p.ng-note', {
            text: '每场结束后先保存。场间可以停止，已经打完的场次不会重算。',
          })]);
          host.inert = true; // 暂停背后的单场/阵容操作，保留面板上的停止和离页入口
          dialog = modal({ title: '逐场模拟', body, onClose: stop, actions: [
            { label: '停止快进', kind: 'btn-primary', keepOpen: true, onClick: stop },
            { label: '停止并回标题', keepOpen: true, onClick: () => { toTitle = true; stop(); } },
          ]});
          dialog.box?.setAttribute('role', 'dialog');
          dialog.box?.setAttribute('aria-modal', 'true');
          dialog.box?.setAttribute('aria-label', '逐场模拟');
          dialog.box?.querySelector('button')?.focus({ preventScroll: true });
        }
        count.textContent = `已保存 ${played} / ${total} 场 · ${wins} 胜 ${losses} 负`;
        meter.value = played;
      }
      document.addEventListener('visibilitychange', hidden);
      window.addEventListener('pagehide', stop);
      let result;
      try {
        result = await fastForwardResponsive(run, game, { signal: control.signal, isCurrent, progress });
      } finally {
        document.removeEventListener('visibilitychange', hidden);
        window.removeEventListener('pagehide', stop);
        if (dialog) { dialog.close(); host.inert = wasInert; }
        advance.disabled = false;
      }
      if (!isCurrent() || result.stop === 'left' || result.stop === 'busy') return;
      if (toTitle) { app.go('title'); return; }
      if (result.stop === 'cancelled') {
        afterGame(run, host, app);
        if (!document.hidden && !document.querySelector('#modalRoot.is-open')) host.querySelector('[data-fast-forward]')?.focus({ preventScroll: true });
        toast(`快进已停止 · 已保存 ${result.played} 场`);
        return;
      }
      if (result.stop === 'goal') {
        advance.disabled = false;
        toast('先从顶部选一个赛季目标');
        document.querySelector('.se-goal')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
      }
      if (result.stop === 'story' && !result.played) {
        advance.disabled = false;
        toast('先处理上面的支线抉择');
        document.querySelector('.story')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
      }
      if (result.stop === 'save') {
        // 未写入的那一场只留在内存。写盘成功后再显示完成并推进。
        afterDurableSave(run, () => { if (app.state === run && app.screen === 'season') afterGame(run, host, app); });
        toast(`已保存 ${result.played} 场 · 另有未保存进度，快进已暂停`, 'bad');
        return;
      }
      if (result.stop === 'stale') return;
      if (result.stop === 'unavailable' && !result.played) {
        advance.disabled = false;
        toast('赛程暂时无法继续', 'bad');
        return;
      }
      if (result.played) {
        const stopText = {
          trade: '交易窗口已开启',
          story: '有支线抉择待处理',
          injury: result.injury || '有伤病待处理',
          finished: '常规赛已结束',
          save: '保存失败，快进已暂停',
          unavailable: '赛程暂时无法继续',
        }[result.stop];
        afterGame(run, host, app);
        toast(`已模拟 ${result.played} 场 · ${result.wins} 胜 ${result.losses} 负${stopText ? ' · ' + stopText : ''}`,
          result.stop === 'save' || result.stop === 'injury' ? 'bad' : '');
        return;
      }
      if (result.stop === 'injury') toast('先用单场比赛处理伤停');
    };
    batchActions.append(advance);
    card.append(batchActions, el('p.ng-note', {
      text: hurt.length ? (expandedBatch(run) ? '有伤兵时暂停快进。请决定带伤上或休养，再单场开赛。' : '有伤兵时暂停快进。请先选择本场伤员安排，再单场开赛。')
        : '逐场记账并保存，不播集锦。新伤、支线抉择和交易窗口都会提前暂停。',
    }));
  }

  // 交易窗口：还没开的时候先预告一句
  const windowAfter = tradeWindowAfter(run);
  if (run.season.idx < windowAfter && !tradeLimitReached(run)) {
    card.append(el('p.ng-note.ng-trade-soon', { text: `交易窗口：打完第 ${windowAfter} 场开放。` }));
  }
  return card;
}

/** 赛前侦察 + 赛前部署：一场一次，用不用都不影响长期数值 */
function scoutPanel(run, team, game, report, profile, host, app, bench) {
  const staff = coachStaffForTier(marketSummary(run).tier.id);
  const seed = regularGameSeed(run);
  const hidden = opponentPlanFor(seed, team.style);
  const read = coachRead(hidden.id, seed, staff.id);

  const box = el('div.scout');

  const head = el('div.scout-head');
  head.append(el('span.scout-tag', { text: '教练组解读' }));
  head.append(el('span.scout-meta', { text: `${report.shape} · ${report.edge}` }));
  head.append(el('span.scout-rec', { text: `${staff.name}：更可能是「${read.guessName}」（${read.confidence}）` }));
  box.append(head);
  box.append(el('p.scout-style', {
    text: '教练组解读仅供参考，对手会在节间根据比分调整；社媒档位越高，教练组看得越准。',
  }));
  box.append(el('p.scout-evidence', { text: report.evidence.text }));

  const five = el('div.scout-five');
  for (const p of report.five) {
    const star = report.stars.some((s) => s.p.id === p.id);
    const row = el('div.sf-row' + (star ? '.is-star' : ''));
    row.append(el('span.sf-pos', { text: posLabel(p) }));
    const who = el('b', { text: playerName(p) });
    who.append(el('small.sf-source', { text: opponentProvenance(p, team) }));
    row.append(who);
    row.append(el('span.sf-ovr', { text: String(Math.round(overallOf(p.r))) }));
    five.append(row);
  }
  box.append(five, el('p.scout-style', { text:'这里是本局预计阵容，不是历史首发名单。「同季效力有据」只表示有该期在这支球队效力的记录。' }));
  if (bench.length) {
    const detail=el('details.scout-reserves');
    detail.append(el('summary',{text:`预计替补 · ${bench.length} 人`}));
    for (const p of bench) detail.append(el('p',{text:`${posLabel(p)} · ${p.cn} · ${opponentProvenance(p,team)}`}));
    box.append(detail);
  }

  const style = el('p.scout-style');
  style.innerHTML = `<b>${report.style.text}</b>　${report.style.warn}`;
  box.append(style);

  const row = el('div.plan-row');
  for (const plan of PLANS) {
    const on = game.plan === plan.id;
    const b = el('button.plan' + (on ? '.is-on' : ''));
    const top = el('div.plan-top');
    top.append(el('b', { text: plan.name }));
    b.append(top);
    b.append(el('span.plan-line', { html: `<i>怎么打</i>${plan.desc}` }));
    b.append(el('span.plan-line', { html: `<i>克制谁</i>${plan.hint}` }));
    b.append(el('span.plan-line', { html: `<i>代价</i>${plan.cost}` }));
    // 提速对攻是自己更弱时的自杀选项，别让人踩了才发现
    if (plan.id === 'run-and-gun' && (profile?.overall ?? 0) < (team.off + team.def) / 2) {
      b.append(el('em.plan-warn', { text: '我们纸面更弱，提速会放大差距' }));
    }
    if (plan.id === 'slow-down' && (profile?.overall ?? 0) < (team.off + team.def) / 2) {
      b.append(el('em.plan-warn', { text: '我们纸面更弱，放慢节奏会更难追分' }));
    }
    b.onclick = () => {
      // 快模先结算再播集锦；旧控件即使收到延迟事件也不能改写历史。
      if (app.state !== run || app.screen !== 'season' || game.result || run.season.games[run.season.idx] !== game) return;
      if (game.plan === plan.id) delete game.plan;
      else game.plan = plan.id;
      saveState(run);
      paint(host, app);
    };
    row.append(b);
  }
  box.append(row);

  if (game.plan) {
    const active = PLAN_BY_ID[game.plan];
    box.append(el('p.plan-active', { text: `本场部署：${active.name} · 代价：${active.cost}` }));
  }
  return box;
}

/** 与交易桌、社媒和快进使用同一条已完赛场数规则。 */
export function canTrade(run) {
  return regularTradeWindow(run).open;
}

function tradeBanner(run, app) {
  const band = el('section.trade-window-entry', { 'aria-label': '交易窗口已开启' });
  const remaining = tradesLeft(run);
  const copy = el('div');
  copy.append(el('b', { text: `交易窗口已开启 · 剩 ${remaining} 笔` }),
    el('small', { text: '自己选对手、球员和选秀签。' }));
  const open = el('button.btn.btn-primary', { text: '发起交易', onclick: () => app.go('trade') });
  band.append(copy, open);
  return band;
}

function quickSim(run, team, game) {
  const issue=officialTradeRosterIssue(run);if(issue)return {g:null,text:issue};
  if (run.regularBreak) return { g:null, text:'先回到已保存的节间' };
  if (regularRosterMissing(run)) return { g: null, text: '先去自由市场补齐 8 人' };
  const idx = run.season.idx;
  if (game.result || game !== run.season.games[idx]) return { g: null, text: '请按赛程顺序进行比赛' };
  const officialOpp=usesOfficialCourt(run)?lockOfficialOpponent(run,team,{regularIndex:idx}):null;
  prepareGameLineup(run);
  const useProfile = teamProfile(run);
  const opp = officialOpp||makeOpponent(team, activePool(run, team.id), oppSeed(run, idx));
  const plan = PLAN_BY_ID[game.plan] || null;
  const g = createGame({ run, profile: useProfile, opponent: opp, home: game.home, seed: regularGameSeed(run, idx), plan, fatigue: game.b2b ? 0.12 : 0 });
  simulateFull(g);
  const w = winner(g);
  const { feedback } = settleGame(run, g, game);
  return { g, feedback, text: `${w === 'us' ? '赢' : '输'}了 ${g.score.us}-${g.score.them} · vs ${g.oppName}` };
}

function fastForwardTarget(run) {
  return regularTradeWindow(run).nextStop;
}

/** 下一个还没选过的支线抉择位置；快进不能替玩家跳过它。 */
function nextStoryStop(run) {
  const idx = run.season.idx;
  const logged = new Set((run.storyLog || []).map((x) => x.key));
  return STORY_GAMES.find((g) => g > idx && !logged.has(`${run.seasonNo || 1}:${g}`)) ?? Infinity;
}

// 十五场第7场交易和第8场赛前决定可以相撞。老档仍沿用原有的显式待选凭据。
const batchNeedsDecision = run => run.storyPending || (expandedBatch(run) && seasonStory(run));
const batches = new WeakSet();
const idleBatch = stop => ({ played: 0, wins: 0, losses: 0, stop });

/** 同一个逐场结算器：同步检查和可交互快进均在相同位置存档、停伤病和支线。 */
function* batchSteps(run, start) {
  const result = idleBatch('unavailable');
  const { season } = run || {};
  if (pendingSaveFailure(run)) return { ...result, stop: 'save', pending: 1 };
  if (!season || run.phase !== 'season' || !isRankedRun(run)) return result;
  if (!start || season.games[season.idx] !== start || start.result) return { ...result, stop: 'stale' };
  if (run.regularBreak) return { ...result, stop:'checkpoint' };
  if (regularRosterMissing(run)||officialTradeRosterIssue(run)) return { ...result, stop: 'roster' };
  if (!goalProgress(season)) return { ...result, stop: 'goal' };
  if (batchNeedsDecision(run)) return { ...result, stop: 'story' };
  if ((run.roster || []).some(p => p.injury > 0)) return { ...result, stop: 'injury' };

  const from = season.idx, storyStop = nextStoryStop(run);
  const target = Math.min(fastForwardTarget(run), storyStop), total = target - from;
  let expected = start;
  while (season.idx < target) {
    yield { played: result.played, wins: result.wins, losses: result.losses, total };
    // 每次从事件循环回来都重新核对同一局、同一场，不能拿旧按钮开下一场。
    if (pendingSaveFailure(run)) return { ...result, stop: 'save', pending: 1 };
    const fixture = season.games[season.idx];
    if (run.phase !== 'season' || run.season !== season || season.idx !== from + result.played
        || !fixture || fixture !== expected || fixture.result) return { ...result, stop: 'stale' };
    if (batchNeedsDecision(run)) return { ...result, stop: 'story' };
    if ((run.roster || []).some(p => p.injury > 0)) return { ...result, stop: 'injury' };
    if (regularRosterMissing(run)||officialTradeRosterIssue(run)) return { ...result, stop: 'roster' };
    const opponent = findTeam(fixture.oppId);
    if (!opponent) return result;
    const { g } = quickSim(run, opponent, fixture);
    if (!g) return result;
    if (!saveState(run)) return { ...result, stop: 'save', pending: 1 };
    result.played++;
    if (fixture.result.win) result.wins++;
    else result.losses++;
    if (run.phase !== 'season') return { ...result, stop: 'finished' };
    if (fixture.injuryNote) return { ...result, stop: 'injury', injury: fixture.injuryNote };
    expected = season.games[season.idx];
  }
  if (season.idx === storyStop && season.idx < fastForwardTarget(run)) return { ...result, stop: 'story' };
  return { ...result, stop: target < season.games.length ? 'trade' : 'finished' };
}

export function fastForwardSeason(run, start = run?.season?.games?.[run.season.idx]) {
  if (batches.has(run)) return idleBatch('busy');
  const steps = batchSteps(run, start);
  let next;
  do { next = steps.next(); } while (!next.done);
  return next.value;
}

export async function fastForwardResponsive(run, start = run?.season?.games?.[run.season.idx], {
  signal, isCurrent = () => true, progress = () => {}, yieldTurn = betweenFixtures,
} = {}) {
  if (!run) return idleBatch('unavailable');
  if (batches.has(run)) return idleBatch('busy');
  batches.add(run);
  const steps = batchSteps(run, start);
  try {
    let step = steps.next();
    while (!step.done) {
      const { total, ...saved } = step.value;
      if (!isCurrent()) return { ...saved, stop: 'left' };
      if (signal?.aborted) return { ...saved, stop: 'cancelled' };
      progress({ ...saved, total });
      await yieldTurn(signal);
      if (!isCurrent()) return { ...saved, stop: 'left' };
      if (signal?.aborted) return { ...saved, stop: 'cancelled' };
      step = steps.next();
    }
    return step.value;
  } finally { steps.return(); batches.delete(run); }
}

function afterGame(run, host, app) {
  if (run.phase === 'playoffs') { app.go('bracket'); return; }
  if (run.phase === 'result') { app.go('result'); return; }
  paint(host, app);
}

function scheduleList(run, idx) {
  const sec = el('section.se-sched');
  const grouped = hasSeasonDesk(run) ? scheduleGroups(run) : null;
  sec.append(sectionTitle('赛程', grouped ? '15 场分三段。前八名进季后赛。' : '十场定成败。前八名进季后赛。'));
  const list = el('div.sched-list');
  const gp = goalProgress(run.season);
  run.season.games.forEach((g, i) => {
    const row = el('div.sched-row' + (i === idx ? '.is-next' : '') + (g.result ? (g.result.win ? '.is-win' : '.is-loss') : ''));
    row.append(el('span.sr-idx', { text: String(i + 1).padStart(2, '0') }));
    row.append(el('span.sr-venue', { text: g.home ? '主' : '客' }));
    const opp = el('span.sr-opp');
    opp.append(el('i', { style: { background: g.oppColor } }));
    opp.append(document.createTextNode(g.oppName));
    if (g.b2b) opp.append(el('em.b2b', { text: '背靠背' }));
    if (gp && g.result) {
      const hit = gp.marks[i];
      opp.append(el('em.sr-goal' + (hit ? '.hit' : '.miss'), {
        text: hit ? '✓目标' : '未达标',
        title: `本场目标：${hit ? '达标' : '未达标'}`,
      }));
    }
    row.append(opp);
    row.append(el('span.sr-score', {
      text: g.result ? `${g.result.us} - ${g.result.them}` : (i === idx ? '待战' : '—'),
    }));
    if (g.result) row.append(el('span.sr-tag' + (g.result.win ? '.w' : '.l'), { text: g.result.win ? '胜' : '负' }));
    (grouped ? grouped[Math.floor(i / 5)].list : list).append(row);
  });
  if (grouped) sec.append(...grouped.map(g => g.wrap)); else sec.append(list);
  return sec;
}

/** 赛季页常驻球市卡：粉丝、等级、剩余发帖、这级给什么、下一级解锁什么 */
function marketCard(run, app) {
  const social = marketSummary(run);
  const card = el('section.se-market');
  card.style.setProperty('--c', paletteOf(run).primary);
  const head = el('div.sm-head');
  head.append(el('span', { text: '球市' }));
  head.append(el('b', { text: social.tier.name }));
  card.append(head);
  const line = el('div.sm-fans');
  line.append(el('b', { text: fmtFans(social.followers) }));
  line.append(el('span', { text: social.postsLeft ? `还剩 ${social.postsLeft} 次发帖` : '本季发帖已用完' }));
  card.append(line);
  const track = el('div.soc-progress');
  const fill = el('i');
  fill.style.width = `${Math.max(0, Math.min(100, Math.round(social.progress * 100)))}%`;
  track.append(fill);
  card.append(track);
  card.append(el('p.sm-now', {
    text: `当前：工资帽 ${social.capBonus ? `+$${money(social.capBonus)}M` : '+$0M'} · 续约/自由球员 ${social.discount ? `-${Math.round(social.discount * 100)}%` : '无折扣'} · 主场进攻 +${social.homeBoost.toFixed(1)}${social.tier.starSlots ? ` · 球星引力 ${social.tier.starSlots} 位` : ''}`,
  }));
  if (social.next) {
    const nx = social.next;
    card.append(el('p.sm-next', {
      text: `再涨 ${fmtFans(nx.min - social.followers)} 升「${nx.name}」：工资帽 +$${nx.capBonus}M · 续约/自由球员 -${nx.id}% · 主场 +${(1.2 + nx.id * 0.6).toFixed(1)}${nx.starSlots ? ` · 球星 ${nx.starSlots} 位` : ''}`,
    }));
  } else {
    card.append(el('p.sm-next', { text: '已经站在联盟商业价值的顶端。' }));
  }
  const buffTxt = [];
  const b = social.buffs;
  if (b.team) buffTxt.push(`${b.team.text}（赛前喊话）`);
  if (b.chem) buffTxt.push(`全队默契 ${b.chem.chem}（${b.chem.games} 场）`);
  if (b.trade) buffTxt.push(subsidyBuffText(run,`本季交易 -${Math.round(b.trade.discount * 100)}% 薪资（流言回应）`));
  for (const [id, v] of Object.entries(b.players)) {
    const p = (run.roster || []).find((x) => x.id === id);
    if (p) buffTxt.push(`${playerName(p)} ${v.form > 0 ? '手感 +' : '手感 '}${v.form}（${v.games} 场）`);
  }
  if (buffTxt.length) card.append(el('p.sm-buffs', { text: `生效中：${buffTxt.join(' · ')}` }));
  card.append(el('button.btn.btn-primary.btn-sm.se-market-btn', {
    text: social.postsLeft ? `经营社媒 · 剩 ${social.postsLeft} 次发帖` : '看看社媒',
    onclick: () => { saveState(run); app.go('social'); },
  }));
  return card;
}

function standings(run, profile, tableRows = null) {
  const rows = tableRows || simulateStandings(run);
  const side = el('aside.se-side');
  side.append(sectionTitle('联盟排名', '常规赛结束前八进季后赛'));
  const table = el('div.standings');
  const head = el('div.st-row.st-head');
  head.append(el('span', { text: '#' }), el('span', { text: '球队' }), el('span', { text: '战绩' }), el('span', { text: '近况' }));
  table.append(head);
  for (const r of rows) {
    const row = el('div.st-row' + (r.me ? '.is-me' : ''));
    row.append(el('span.st-seed', { text: String(r.seed) }));
    const nm = el('span.st-name');
    nm.append(el('i', { style: { background: r.color } }));
    nm.append(document.createTextNode(r.name));
    row.append(nm);
    row.append(el('span.st-rec', { text: `${r.w}-${r.l}` }));
    if (r.seed <= 8) row.classList.add('is-playoff');
    const form = r.form || {};
    const f = el('span.st-form' + (form.hot ? '.is-hot' : form.cold ? '.is-cold' : ''), {
      text: form.streak > 0 ? `↑${form.streak} 连胜` : form.streak < 0 ? `↓${-form.streak} 连败` : '—',
      title: form.label || '',
    });
    row.append(f);
    table.append(row);
  }
  side.append(table);
  const news = leagueHeadlines(rows, run.seasonNo || 1);
  if (news.length) {
    const box = el('div.lg-news');
    box.append(el('div.lg-news-title', { text: '联盟动态' }));
    for (const n of news) {
      const item = el('p.lg-news-item');
      item.append(el('b', { text: n.tag }), document.createTextNode(' · ' + n.text));
      box.append(item);
    }
    side.append(box);
  }
  const log = Array.isArray(run.season.gameLog) ? run.season.gameLog.slice(-3).reverse() : [];
  if (log.length) {
    const box = el('div.se-news-feed');
    box.append(el('div.lg-news-title', { text: '赛后快讯' }));
    for (const entry of log) {
      const n = gameNews(run, entry);
      if (!n) continue;
      const item = el('button.se-news-item');
      item.append(el('b', { text: `第 ${entry.no || '—'} 场` }), document.createTextNode(n.lead));
      item.onclick = () => modal({
        title: `第 ${entry.no || '—'} 场 · 赛后快讯`,
        body: newsCard(run, n),
        actions: [{ label: '知道了', kind: 'btn-primary' }],
      });
      box.append(item);
    }
    side.append(box);
  }
  side.append(el('p.st-note', { text: `你现在的纸面实力 ${Math.round(profile.overall)}。${hasSeasonDesk(run) ? '常规赛打 15 场，15 个对手各见一次。' : '常规赛只打 10 场，一场的分量很重。'}` }));
  return side;
}

function newsCard(run, news) {
  const sec = el('section.post-news');
  const head = el('div.pn-head');
  head.append(el('span', { text: '赛后头条' }));
  const e = news.entry || {};
  const star = e.top && run.roster.find(p => p.id === e.top.id);
  if (star) sec.append(playerFace(star, { cls: 'pn-face', num: true, lazy: false, run }));
  head.append(el('em', { text: `第 ${e.no || '—'} 场 · ${e.home ? '主场' : '客场'} vs ${e.oppName || '对手'}` }));
  sec.append(head);
  sec.append(el('h3', { text: news.lead }));
  if (news.briefs?.length) {
    const list = el('div.pn-briefs');
    for (const line of news.briefs) list.append(el('span', { text: line }));
    sec.append(list);
  }
  return sec;
}

/** 只有特别重大的比赛才弹号外；每场只弹一次。 */
export function maybeNewsFlash(run) {
  if (typeof document !== 'undefined' && document.getElementById('modalRoot')?.classList.contains('is-open')) return;
  const news = latestGameNews(run);
  if (!news || !news.big?.length) return;
  const seen = Array.isArray(run.newsSeen) ? run.newsSeen : [];
  const key = `${run.seasonNo || 1}:${news.entry?.no || 'x'}:${news.big.map((b) => b.kind).join(',')}`;
  if (seen.includes(key)) return;
  seen.push(key);
  run.newsSeen = seen.slice(-80);
  saveState(run);

  const body = el('div.news-flash');
  const tags = el('div.nf-tags');
  for (const b of news.big) tags.append(el('span', { text: b.label }));
  body.append(tags);
  body.append(el('p.nf-lead', { text: news.lead }));
  if (news.briefs?.length) {
    const list = el('div.nf-briefs');
    for (const line of news.briefs) list.append(el('span', { text: line }));
    body.append(list);
  }
  modal({ title: '号外', body, actions: [{ label: '知道了', kind: 'btn-primary' }] });
}

function finishedCard(run, host, app) {
  const card = el('div.next-game.done');
  const w = run.season.record.w;
  card.append(el('h2', { text: `常规赛结束：${w} 胜 ${run.season.record.l} 负` }));
  if (run.phase === 'playoffs') {
    card.append(el('p', { text: '你进季后赛了。去看看对阵表。' }));
    const b = el('button.btn.btn-primary.btn-xl', { text: '进入季后赛对阵' });
    b.onclick = () => app.go('bracket');
    card.append(b);
  } else {
    card.append(el('p', { text: '排名不够，这赛季到此为止。' }));
    const b = el('button.btn.btn-outline', { text: '看看结算' });
    b.onclick = () => app.go('result');
    card.append(b);
  }
  void host; void app;
  return card;
}

function badge(text, color) {
  const b = el('div.mini-badge');
  b.style.setProperty('--c', color);
  b.append(el('span', { text }));
  return b;
}

export { quickSim, afterGame };
