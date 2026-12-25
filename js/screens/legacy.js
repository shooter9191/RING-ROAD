import {rankFormat,rankTag} from '../ui/rank-format.js';
import {requestOfficialRoster} from '../sim/official-activation.js';
// 王朝结算：15 季（或自己收尾）之后，把穹顶上的球衣换算成分数，可以传排行榜。
import { isRescueScenario, isExpandedSeason, allowsOnlineForFormat } from '../sim/season-format.js';
import { el, toast } from '../ui/dom.js';
import { money } from '../ui/chrome.js';
import { saveState, reserveSaveSlot, pushRecord, newRun, pendingSaveFailure } from '../state.js';
import { confirmNewRun } from '../ui/cover.js';
import { endDynasty, DYNASTY_MAX_SEASONS } from '../dynasty.js';
import { isRankedRun, applyChallenge, CHALLENGE_BY_ID } from '../data/challenges.js';
import { loadBoard, renderBoard } from '../ui/online.js';
import { teamLabel } from '../ui/player.js';
import { uploadRow, uploadProgress, reupload, markUploaded } from '../ui/recover.js';
import { buildDynastyCard, shareCard } from '../ui/share-card.js';
import { raftersScene } from '../ui/rafters.js';
import { pledgePanel } from '../ui/dynasty-pledges.js';
import { capLimit } from '../sim/social.js';
import { checkAchievements } from '../data/achievements.js';
import { paletteOf } from '../data/chain-rewards.js';

export function render(host, app) {
  const run = app.state;
  if (!run) { app.go('title'); return; }
  if (!run.legacy) endDynasty(run);
  checkAchievements(run);
  paint(host, app);
}

function paint(host, app) {
  const run = app.state;
  const L = run.legacy;
  host.innerHTML = '';

  const wrap = el('div.legacy' + (L.score > 0 ? '.has-score' : ''));
  // 背景水印用球队缩写；旗帜墙用球队主色
  wrap.dataset.wm = run.team.abbr || '';
  const pal = paletteOf(run);
  const primary = pal.primary || '#f2b23c';
  const secondary = pal.secondary || '#1b1f27';

  wrap.append(el('p.eyebrow', { html: '<i></i>王朝终结' }));

  const head = el('div.lg-head');
  const left = el('div.lg-left');
  left.append(el('h1', { text: L.seasons < DYNASTY_MAX_SEASONS ? '你给这段王朝收了尾' : `第 ${L.seasons} 季，王朝落幕` }));
  left.append(el('p.sub', {
    text: `从扩张队到第 ${L.seasons} 季。穹顶上的每一件球衣，都按季数、冠军、队史得分、巅峰和个人荣誉折算成评分，加起来就是穹顶总分。`,
  }));
  head.append(left);

  const score = el('div.lg-score');
  score.append(el('span', { text: '穹顶总分' }));
  score.append(el('b', { text: Number(L.score).toLocaleString('zh-CN') }));
  score.append(el('em', { text: L.jerseys ? `${L.jerseys} 件球衣` : '没有球衣退役' }));
  head.append(score);
  wrap.append(head);

  // 穹顶：先看这面墙，再看下面的数字
  const sec = el('section.lg-sec');
  sec.append(el('h2', { text: '穹顶' }));
  if (L.rafters.length) sec.append(el('p.lg-sec-hint', { text: '点一下旗帜，看这件球衣的来历' }));
  sec.append(raftersScene(L.rafters, {
    run,
    color: primary,
    color2: secondary,
    empty: '这段王朝没有球衣退役。下次多打几年，把传奇留在穹顶上。',
  }));
  wrap.append(sec);

  const chips = el('div.lg-chips');
  const chip = (k, v) => {
    const c = el('div.lg-chip');
    c.append(el('span', { text: k }));
    c.append(el('b', { text: String(v) }));
    return c;
  };
  chips.append(chip('赛季', L.seasons));
  chips.append(chip('战绩', `${L.wins}-${L.losses}`));
  chips.append(chip('总冠军', L.titles));
  chips.append(chip('球衣', L.jerseys));
  chips.append(chip('最高单件', L.best ? `${L.best} 分` : '—'));
  wrap.append(chips);
  const pledge = pledgePanel(run, null, { paper: true });
  if (pledge) wrap.append(pledge);

  // 自动上传：不用手动点，名字直接用首页取的那个（「老郑的西雅图猛犸」）
  const form = el('div.lg-upload');
  const name = run.legacyUploadName || teamLabel(run) || `${run.team.city}${run.team.name}`;
  const label = el('label', { text: run.officialDynasty && !allowsOnlineForFormat(run) ? '正式阵容旧档 · 本机成绩' : isRescueScenario(run) ? '救火经理挑战 · 本机成绩' : isExpandedSeason(run) ? '15 场实验王朝 · 本机成绩' : `正在用「${name}」这个名字自动上传成绩` });
  const hint = el('span.lg-hint', { text: '' });
  form.append(label, hint);
  wrap.append(form);

  const board = el('div.lg-board');
  wrap.append(board);

  const isDev = new URLSearchParams(location.search).get('dev') === '1';
  const autoUpload = async () => {
    if (!allowsOnlineForFormat(run)) { hint.textContent = '本次成绩和阵容只留在这个存档，不进入正式榜或补传队列。'; return; }
    if (isDev) { hint.textContent = '调试模式：不上传'; return loadBoard(board,rankFormat(run)||'unified15'); }
    // 只有标准局进王朝排行榜；自选/挑战等非标准局只在本地留档
    if (!isRankedRun(run)) {
      hint.textContent = '非标准局（自选 / 挑战）不计入王朝排行榜。';
      return loadBoard(board,rankFormat(run)||'unified15');
    }
    const p = uploadRow(run);
    if (uploadProgress(p).ok) {
      hint.textContent = run.bestSeason ? '这个王朝的成绩和阵容已经上传过了（不会重复占榜）' : '这个王朝的成绩已经上传过了（不会重复占榜）';
      return loadBoard(board,rankFormat(run)||'unified15');
    }
    hint.textContent = '上传中…';
    const res = await reupload(p);
    markUploaded(p, res, app.state === run ? run : null);
    if (res.ok) {
      hint.textContent = res.rank ? `已提交：第 ${res.rank} 名` : (run.bestSeason ? '王朝成绩和阵容已提交' : '王朝成绩已提交');
      if (app.state === run) toast(res.dup ? '这个王朝已经传过了' : '王朝上传完成', 'good');
    } else {
      hint.textContent = res.msg + '。可以回首页用「补传」再试。';
      if (app.state === run) toast(res.msg, 'bad');
    }
    const score = res.scoreResult;
    if (score?.ok) {
      renderBoard(board, { format:rankFormat(run),top: score.top, online: true, highlightId: score.id });
    } else if (score && !score.rejected) {
      renderBoard(board, { format:rankFormat(run),top: score.top || [], online: false, highlightId: score.id, note: score.msg });
    } else return loadBoard(board,rankFormat(run)||'unified15');
  };
  autoUpload();

  // 结尾
  const bar = el('div.lg-bar');
  const again = el('button.btn.btn-outline', { text: run.officialDynasty && !allowsOnlineForFormat(run) ? '再开正式十五场王朝' : isRescueScenario(run) ? '回救火挑战首页' : isExpandedSeason(run) ? '再开 15 场实验王朝' : '再开一段王朝' });
  again.onclick = () => confirmNewRun((o = {}) => {
    if (!archive(run)) return false;
    const next = newRun({ mode: run.mode || 'blind', seasonFormat: isExpandedSeason(run) ? run.seasonFormat : 'unified15' });
    applyChallenge(next, CHALLENGE_BY_ID.standard);
    if(next.mode==='blind'&&next.seasonFormat==='unified15'&&!requestOfficialRoster(next))return false;
    next.phase = 'team';
    if (!reserveSaveSlot(next, { replaceSlot: o.replaceSlot })) { toast('6 个存档位都满了，请先选一档覆盖', 'bad'); return false; }
    if (!saveState(next)) { toast('无法保存新局，请检查浏览器存储', 'bad'); return false; }
    app.state = next;
    app.go('team');
    return true;
  });
  if (isRescueScenario(run)) again.onclick=()=>{if(archive(run)){app.state=null;app.go('title');}};
  const hall = el('button.btn.btn-outline', { text: '挑战别人的王朝' });
  hall.hidden=isRescueScenario(run);
  hall.onclick = () => { if (!isRescueScenario(run) && archive(run)) app.go('challenge'); };
  const share = el('button.btn.btn-outline', { text: '复制成绩' });
  share.onclick = async () => {
    const text = (isRescueScenario(run) ? '救火经理挑战（不上榜）｜' : isExpandedSeason(run) ? '15 场实验王朝（不上榜）｜' : '') + `我在《冠军之路》带了 ${L.seasons} 季王朝：${L.wins} 胜 ${L.losses} 负，${L.titles} 座总冠军，${L.jerseys} 件球衣挂上穹顶，穹顶总分 ${L.score}。` + (isExpandedSeason(run) ? '' : '\nhttps://ring-road-13k.pages.dev/');
    try { await navigator.clipboard.writeText(text); toast('已复制', 'good'); } catch (e) { toast('复制失败', 'bad'); }
  };
  const shareImg = el('button.btn.btn-outline', { text: '生成分享图' });
  shareImg.onclick = async () => {
    shareImg.disabled = true;
    try {
      const canvas = await buildDynastyCard(run);
      await shareCard(canvas, 'ring-road-dynasty.png');
      toast('王朝分享图已生成', 'good');
    } catch (e) {
      toast('生成失败，换台设备再试', 'bad');
    }
    shareImg.disabled = false;
  };
  const home = el('button.btn.btn-primary', { text: '回标题' });
  home.onclick = () => { if (archive(run)) app.go('title'); };
  bar.append(again, hall, share, shareImg);
  if (L.jerseys > 6) {
    const wall = el('button.btn.btn-outline', { text: '完整球衣墙' });
    wall.onclick = async () => {
      wall.disabled = true;
      try { await shareCard(await buildDynastyCard(run, true), 'ring-road-rafters.png'); }
      catch { toast('长图生成失败，可以先分享功勋前六', 'bad'); }
      finally { wall.disabled = false; }
    };
    bar.append(wall);
  }
  bar.append(home);
  wrap.append(bar);

  host.append(wrap);
}

function archive(run) {
  if (run.__archived2) return !pendingSaveFailure(run);
  if (!allowsOnlineForFormat(run)) {
    run.__archived2 = true;
    return saveState(run, { activate: false });
  }
  const L = run.legacy || {};
  const recorded = pushRecord({
    ...rankTag(run),
    archiveKey: run.saveInstanceId ? `${run.saveInstanceId}|legacy` : undefined,
    title: run.legacyName || `${run.team.city}${run.team.name}`,
    result: `王朝 ${L.seasons || 0} 季 · ${L.titles || 0} 冠`,
    date: new Date().toLocaleDateString('zh-CN'),
    // 补传时靠它精确定位这一条（没有 ts 就只能整批标记，会把没传上去的也标成已传）
    ts: Date.now(),
    champion: (L.titles || 0) > 0,
    spent: Math.round((capLimit(run) - run.cap) * 10) / 10,
    wins: run.career?.w || 0,
    losses: run.career?.l || 0,
    season: L.seasons || 0,
    dynasty: L.score || 0,
    mode: run.mode,
    challenge: run.challenge && run.challenge.id !== 'standard' ? run.challenge.name : null,
    ranked: isRankedRun(run)&&allowsOnlineForFormat(run),
    // 存一份完整数据：万一这次没传上去，之后还能从本地补传
    seed: run.seed,
    createdAt: run.createdAt,
    saveInstanceId: run.saveInstanceId,
    recoveryOriginId: run.recoveryOriginId,
    onlineKeyId: run.onlineKeyId,
    legacy: {
      score: L.score || 0, seasons: L.seasons || 0, titles: L.titles || 0,
      jerseys: L.jerseys || 0, best: L.best || 0,
    },
    bestSeason: run.bestSeason || null,
    legacyUploadName: run.legacyUploadName,
    legacyScoreSubmitted: uploadProgress(run).scoreSubmitted,
    legacyChallengeSubmitted: uploadProgress(run).challengeSubmitted,
    uploaded: uploadProgress(run).ok,
  });
  if (!recorded) {
    toast('王朝归档失败，当前存档未覆盖。请释放浏览器存储空间后重试。', 'bad');
    return false;
  }
  run.__archived2 = true;
  return saveState(run, { activate: false });
}
