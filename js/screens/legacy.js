// 王朝结算：50 季（或自己收尾）之后，把穹顶上的球衣换算成分数，可以传排行榜。
import { el, toast } from '../ui/dom.js';
import { money } from '../ui/chrome.js';
import { saveState, loadState, pushRecord, newRun, CAP } from '../state.js';
import { confirmNewRun } from '../ui/cover.js';
import { endDynasty, DYNASTY_MAX_SEASONS, jerseyParts } from '../dynasty.js';
import { fetchTop, submitScore, submitChallenge, renderBoard } from '../ui/online.js';
import { teamLabel } from '../ui/player.js';
import { buildDynastyCard, shareCard } from '../ui/share-card.js';

export function render(host, app) {
  const run = app.state;
  if (!run) { app.go('title'); return; }
  if (!run.legacy) endDynasty(run);
  paint(host, app);
}

function paint(host, app) {
  const run = app.state;
  const L = run.legacy;
  host.innerHTML = '';

  const wrap = el('div.legacy' + (L.score > 0 ? '.has-score' : ''));

  wrap.append(el('p.eyebrow', { html: '<i></i>DYNASTY COMPLETE · 王朝终结' }));

  const head = el('div.lg-head');
  const left = el('div.lg-left');
  left.append(el('h1', { text: run.dynastyEnded && L.seasons < DYNASTY_MAX_SEASONS ? '你给这段王朝收了尾' : '五十年，够了' }));
  left.append(el('p.sub', {
    text: `从扩张队到第 ${L.seasons} 季。穹顶上挂着的每一件球衣，都按「季数×8 + 冠军×55 + 队史得分÷80 + 巅峰≥88 再加 8」算出评分，加起来就是这个分数。`,
  }));
  head.append(left);

  const score = el('div.lg-score');
  score.append(el('span', { text: '穹顶总分' }));
  score.append(el('b', { text: Number(L.score).toLocaleString('zh-CN') }));
  score.append(el('em', { text: L.jerseys ? `${L.jerseys} 件球衣` : '没有球衣退役' }));
  head.append(score);
  wrap.append(head);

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

  // 穹顶
  if (L.rafters.length) {
    const sec = el('section.lg-sec');
    sec.append(el('h2', { text: '穹顶' }));
    const row = el('div.rafters-row');
    for (const j of L.rafters) {
      const card = el('div.rafter-jersey');
      const parts = jerseyParts(j);
      card.append(el('span.rj-num', { text: String(j.num) }));
      card.append(el('b', { text: j.cn }));
      card.append(el('span.rj-meta', { text: `${j.seasons} 季 · ${j.titles} 冠` }));
      card.append(el('span.rj-pts', { text: `队史 ${j.pts} 分` }));
      if (j.parts) {
        const line = el('span.rj-line', {
          text: `${parts.seasons}+${parts.titles}+${parts.points}+${parts.star}+${parts.honors || 0}=${j.score}`,
        });
        line.title = `评分 = 季数×8(${parts.seasons}) + 冠军×55(${parts.titles}) + 队史得分÷80(${parts.points}) + 巅峰≥88(${parts.star}，巅峰 ${j.peak}) + 个人荣誉(${parts.honors || 0})`;
        card.append(line);
      } else {
        card.append(el('span.rj-line', { text: `评分 ${j.score}` }));
      }
      row.append(card);
    }
    sec.append(row);
    wrap.append(sec);
  }

  // 自动上传：不用手动点，名字直接用首页取的那个（「老郑的西雅图猛犸」）
  const form = el('div.lg-upload');
  const name = teamLabel(run) || `${run.team.city}${run.team.name}`;
  const label = el('label', { text: `正在用「${name}」这个名字自动上传成绩` });
  const hint = el('span.lg-hint', { text: '' });
  form.append(label, hint);
  wrap.append(form);

  const board = el('div.lg-board');
  wrap.append(board);

  const isDev = new URLSearchParams(location.search).get('dev') === '1';
  const autoUpload = async () => {
    if (isDev) { hint.textContent = '调试模式：不上传'; fetchTop().then(({ top, online }) => renderBoard(board, { top, online })); return; }
    // 已经传过就不再重复提交，只把榜单拉下来
    if (run.legacySubmitted) {
      hint.textContent = '这个王朝已经上传过了（不会重复占榜）';
      fetchTop().then(({ top, online }) => renderBoard(board, { top, online }));
      return;
    }
    hint.textContent = '上传中…';
    const res = await submitScore({
      // 同一个存档只进榜一次：后端拿这个 key 去重
      key: `${run.seed}|${L.seasons}|${name}`,
      name,
      score: L.score,
      seasons: L.seasons,
      titles: L.titles,
      jerseys: L.jerseys,
      // best = 最高的一件球衣评分（不是球员综合），服务端上限 2000
      best: Math.max(0, Math.min(2000, Math.round(L.best))),
    });
    if (res.ok) {
      // 顺手把「最强赛季阵容」也传进挑战殿堂（同一个名字）
      if (run.bestSeason) {
        await submitChallenge({
          key: `${run.seed}|${run.bestSeason.seasonNo}|${name}`,
          name,
          seasonNo: run.bestSeason.seasonNo,
          paper: Math.round(run.bestSeason.paper),
          w: run.bestSeason.w,
          l: run.bestSeason.l,
          champion: !!run.bestSeason.champion,
          players: run.bestSeason.players,
        });
      }
      run.legacySubmitted = true;
      // 排行榜请求返回时，玩家可能已另开王朝，旧结果不能覆盖新存档。
      const saved = loadState();
      if (saved?.createdAt === run.createdAt && saved?.seed === run.seed) saveState(run);
      hint.textContent = res.dup ? `已经传过了（第 ${res.rank || '?'} 名，不会重复占榜）` : `已上榜${res.rank ? `：第 ${res.rank} 名` : ''}`;
      toast(res.dup ? '这个王朝已经传过了' : '成绩已自动上传', 'good');
      renderBoard(board, { top: res.top, online: true, highlightId: res.id });
      return;
    }
    // 没传上去：绝对不能标记成「已上传」，否则首页的补传入口再也看不到它
    run.legacySubmitted = false;
    if (res.rejected) {
      hint.textContent = `排行榜没接收这次成绩（${res.msg}）。成绩还在本机，可以回首页用「补传」再试。`;
      toast('排行榜没接收：' + res.msg, 'bad');
    } else {
      hint.textContent = `没连上排行榜（${res.msg || '网络不可用'}），成绩只存在本机；回首页可以补传。`;
      toast('没联上网，成绩只存在本机', 'bad');
    }
    renderBoard(board, { top: res.top || [], online: false, highlightId: res.id });
  };
  autoUpload();

  // 结尾
  const bar = el('div.lg-bar');
  const again = el('button.btn.btn-outline', { text: '再开一段王朝' });
  again.onclick = () => confirmNewRun(() => {
    archive(run);
    app.state = newRun({ mode: run.mode || 'blind' });
    app.state.phase = 'team';
    saveState(app.state);
    app.go('team');
  });
  const hall = el('button.btn.btn-outline', { text: '挑战别人的王朝' });
  hall.onclick = () => { archive(run); app.go('challenge'); };
  const share = el('button.btn.btn-outline', { text: '复制成绩' });
  share.onclick = async () => {
    const text = `我在《冠军之路》带了 ${L.seasons} 季王朝：${L.wins} 胜 ${L.losses} 负，${L.titles} 座总冠军，${L.jerseys} 件球衣挂上穹顶，穹顶总分 ${L.score}。\nhttps://ring-road-13k.pages.dev/`;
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
  home.onclick = () => { archive(run); app.go('title'); };
  bar.append(again, hall, share, shareImg, home);
  wrap.append(bar);

  host.append(wrap);
}

function archive(run) {
  if (run.__archived2) return;
  run.__archived2 = true;
  const L = run.legacy || {};
  pushRecord({
    title: run.legacyName || `${run.team.city}${run.team.name}`,
    result: `王朝 ${L.seasons || 0} 季 · ${L.titles || 0} 冠`,
    date: new Date().toLocaleDateString('zh-CN'),
    // 补传时靠它精确定位这一条（没有 ts 就只能整批标记，会把没传上去的也标成已传）
    ts: Date.now(),
    champion: (L.titles || 0) > 0,
    spent: Math.round(((run.baseCap || CAP) - run.cap) * 10) / 10,
    wins: run.career?.w || 0,
    losses: run.career?.l || 0,
    season: L.seasons || 0,
    dynasty: L.score || 0,
    // 存一份完整数据：万一这次没传上去，之后还能从本地补传
    seed: run.seed,
    legacy: {
      score: L.score || 0, seasons: L.seasons || 0, titles: L.titles || 0,
      jerseys: L.jerseys || 0, best: L.best || 0,
    },
    bestSeason: run.bestSeason || null,
    uploaded: !!run.legacySubmitted,
  });
  saveState(run);
}
