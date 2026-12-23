import {rankFormat,rankTag} from '../ui/rank-format.js';
// 挑战王朝：挑一支别人上传的「最强赛季阵容」，用你的阵容打一场表演赛。
import { allowsOnlineForFormat } from '../sim/season-format.js';
import { loadState } from '../state.js';
import { el, toast, modal } from '../ui/dom.js';
import { appBar } from '../ui/chrome.js';
import { challengePlayer } from '../sim/challenge-lineups.js';
import { playerName } from '../data/player-editions.js';
import { teamProfile, posLabel } from '../sim/ratings.js';
import { fetchChallenges, submitChallenge, fetchRecords } from '../ui/online.js';
import { dynastyUploadKey, uploadRow, markUploaded } from '../ui/recover.js';
import { flushHonors } from '../dynasty.js';
import { loadNick, teamLabel } from '../ui/player.js';

let pickedLineup = 'current'; // current | 0 | 1 | 2
let recordMap = null; // teamId → [records]

export function render(host, app) {
  // 冷启动直达殿堂时只读现有活动档，不换槽、不重建，保留当前进行中的内存进度。
  const run = app.state || (app.state=loadState());
  host.innerHTML = '';
  if (run) flushHonors(run);
  if (pickedLineup !== 'current' && !run?.savedLineups?.[pickedLineup]) pickedLineup = 'current';

  const wrap = el('div.challenge');
  wrap.append(el('p.eyebrow', { html: '<i></i>挑战王朝' }));
  const head = el('div.ch-head');
  head.append(el('h1', { text: '挑战巅峰阵容' }));
  head.append(el('p.sub', {
    text: allowsOnlineForFormat(run) ? '用你的球队迎战其他经理的赛季最佳阵容，按净胜分排名。'
      : '用实验阵容迎战其他经理的球队，只打本机表演赛，不按净胜分排名。',
  }));
  wrap.append(head);

  if (!run || !(run.roster || []).length) {
    const need = el('div.ch-need');
    need.append(el('b', { text: run ? '当前存档还没有可出战的阵容' : '先得有一支球队' }));
    need.append(el('p', { text: run ? '可以回首页继续组队，或在「我的存档」切换到另一支已有球队。' : '挑战要用你自己的阵容。开一局，或者继续上一局，回来就能打。' }));
    const go = el('button.btn.btn-primary', { text: run ? '回首页选存档' : '去开一局' });
    go.onclick = () => app.go('title');
    need.append(go);
    wrap.append(need);
  }

  // 出战阵容：当前 + 历史最强前 3 套
  const lineupBar = el('div.ch-lineups');
  const comparisons = [];
  if (run) {
    lineupBar.append(el('span.cl-label', { text: '出战阵容' }));
    const add = (key, label, meta, best) => {
      const b = el('button.cl-chip' + (pickedLineup === key ? '.is-on' : ''));
      b.append(el('b', { text: label }));
      b.append(el('span', { text: meta }));
      if (best) b.append(el('em', { text: '最强' }));
      b.onclick = () => {
        pickedLineup = key;
        lineupBar.querySelectorAll('.cl-chip').forEach((x) => x.classList.toggle('is-on', x === b));
        comparisons.forEach(paint => paint());
      };
      return b;
    };
    const cur = teamProfile(run);
    lineupBar.append(add('current', '当前阵容', `纸面 ${cur.overall.toFixed(1)}`));
    const saved = run.savedLineups || [];
    saved.forEach((l, i) => {
      lineupBar.append(add(i, `第 ${l.seasonNo} 季`, `纸面 ${Number(l.paper).toFixed(1)} · ${l.w}-${l.l}`, i === 0));
    });
    if (!saved.length) {
      lineupBar.append(el('span.cl-hint', { text: '打过一个赛季后，这里会自动存下你的最强三套阵容。' }));
    }
  }
  wrap.append(lineupBar);

  const list = el('div.ch-list');
  const note = el('p.ch-note', { text: '正在拉取榜单…' });
  wrap.append(list, note);

  const bar = el('div.ch-bar');
  // 阵容会在王朝结束时自动上传，这里只说明一下认谁的名字
  const nickWrap = el('div.ch-nick');
  nickWrap.append(el('span.ch-nick-label', {
    text: !allowsOnlineForFormat(run) ? '实验阵容可打本机表演赛；阵容与胜负都不上榜。' : loadNick()
      ? `你的阵容会在王朝结束时自动进榜，名字用「${loadNick()}的×××猛犸」`
      : '阵容会在王朝结束时自动进榜；还没取名——去首页取一个，会显示「某某的队名」',
  }));
  bar.append(nickWrap);
  const back = el('button.btn.btn-outline', { text: '返回' });
  back.onclick = () => app.go(app.state ? 'season' : 'title');
  bar.append(back);
  wrap.append(bar);
  host.append(wrap);

  const filter=el('select',{'aria-label':'挑战殿堂赛制'},[el('option',{value:'unified15',text:'十五场正式榜'}),el('option',{value:'legacy10',text:'旧十场历史榜'})]);
  filter.value=run ? rankFormat(run)||'unified15':'unified15';list.before(filter);
  filter.onchange=()=>load(list,note,run,app,comparisons,filter.value);
  load(list,note,run,app,comparisons,filter.value);
}

function lineupFor(run) {
  if (pickedLineup === 'current' || !run) return null;
  const l = (run.savedLineups || [])[Number(pickedLineup)];
  if (!l) return null;
  return {
    name: `第 ${l.seasonNo} 季阵容`,
    paper: l.paper,
    players: l.players,
  };
}

const requestSeq=new WeakMap();
function load(list,note,run,app,comparisons,format) {
  const id=(requestSeq.get(list)||0)+1;requestSeq.set(list,id);
  list.textContent='正在拉取榜单…';
  Promise.all([fetchChallenges(format), fetchRecords(undefined,format)]).then(([ch, rec]) => {
    if(requestSeq.get(list)!==id)return;
    const { top, online, msg } = ch;
    recordMap = {};
    for (const r of rec.records || []) {
      (recordMap[r.teamId] = recordMap[r.teamId] || []).push(r);
    }
    list.innerHTML = '';
    if (!online) {
      note.textContent = `挑战殿堂没拉到（${msg || '未联网'}）。稍后再试。`;
      return;
    }
    note.textContent = top.length
      ? (allowsOnlineForFormat(run) ? '点「挑战」直接用选好的阵容开打（表演赛，不计入赛季战绩）。赢了按分差进这支队的名下。' : '可用实验阵容打本机表演赛，不写入这支队的挑战记录。')
      : (allowsOnlineForFormat(run) ? '还没有人上传。你可以做第一个。' : '正式榜暂无可挑战的阵容。');
    if (!top.length) {
      list.append(el('p.ch-empty', { text: allowsOnlineForFormat(run) ? '挑战殿堂还是空的。打完一个王朝，把最强赛季的阵容传上来。' : '实验阵容不上榜；有正式阵容后可来打本机表演赛。' }));
      return;
    }
    for (const [i, entry] of top.entries()) {
      const row = el('div.ch-row');
      row.append(el('span.ch-rank', { text: String(i + 1) }));
      const info = el('div.ch-info');
      const nameRow = el('div.ch-name');
      nameRow.append(el('b', { text: entry.name || '旧榜未留名' }));
      if (entry.champion) nameRow.append(el('em.ch-crown', { text: '冠军季' }));
      info.append(nameRow);
      info.append(el('span.ch-meta', {
        text: `第 ${entry.seasonNo || 1} 季 · ${entry.w || 0}-${entry.l || 0} · 纸面 ${entry.paper || '—'} · ${(entry.players || []).length} 人`,
      }));
      // 战绩：谁赢过它、赢多少
      const best = (recordMap[entry.id] || [])[0];
      if (best) {
        const line = el('span.ch-record');
        line.append(el('i', { text: '战绩' }));
        line.append(el('b', { text: `+${best.margin}` }));
        line.append(el('span', { text: `${best.by || '旧榜未留名'} · ${best.lineName} · ${best.us}-${best.them}` }));
        info.append(line);
      }
      row.append(info);

      const five = (entry.players || []).slice(0, 5);
      const names = el('div.ch-five');
      for (const [seat,p] of five.entries()) names.append(el('span', { text: `${posLabel(p)} ${playerName(challengePlayer(p,seat))}` }));
      row.append(names);

      const cmp = el('div.ch-cmp');
      if (run) {
        const diff = el('span');
        const paint = () => {
          const minePaper = lineupFor(run)?.paper ?? teamProfile(run).overall;
          const d = Math.round((entry.paper || 0) - minePaper);
          diff.className = d >= 0 ? 'bad' : 'good';
          diff.textContent = `${d >= 0 ? '高' : '低'} ${Math.abs(d)}`;
        };
        comparisons.push(paint);
        paint();
        cmp.append(diff);
      }
      row.append(cmp);

      const acts = el('div.ch-acts');
      const recBtn = el('button.btn.btn-ghost.btn-sm', { text: '战绩' });
      recBtn.onclick = () => showRecords(entry);
      const go = el('button.btn.btn-outline.btn-sm', { text: '挑战' });
      go.disabled = !run || !(run.roster || []).length;
      go.onclick = () => {
        const payload = { exhibition: { ...entry, myLineup: lineupFor(run) } };
        app.go('game', payload);
      };
      acts.append(recBtn, go);
      row.append(acts);
      list.append(row);
    }
  });
}

function showRecords(entry) {
  const rows = recordMap[entry.id] || [];
  // 榜上的名字是别人填的，走 textContent，别拼进 innerHTML（会被塞脚本）
  const body = el('div');
  if (rows.length) {
    const list = el('div.rec-list');
    rows.forEach((r, i) => {
      const row = el('div.rec-row');
      row.append(el('span', { text: String(i + 1) }));
      row.append(el('b', { text: `+${r.margin}` }));
      row.append(el('span', { text: r.by || '旧榜未留名' }));
      row.append(el('em', { text: `${r.lineName || ''} · ${r.us}-${r.them}` }));
      list.append(row);
    });
    body.append(list);
    body.append(el('p', { style: { color: '#949aa1', fontSize: '11.5px', marginTop: '10px' }, text: '按分差排名，同一套阵容只记最好的一次。' }));
  } else {
    body.append(el('p', { style: { color: '#949aa1' }, text: '还没有人赢过这支王朝。第一个就是你。' }));
  }
  modal({
    title: `${entry.name} 的战绩`,
    body,
    actions: [{ label: '知道了', kind: 'btn-primary' }],
  });
}

async function submitMine(run, app, btn, note) {
  // 自动上传已接管（王朝结算时提交），这里只留一个兜底：手动触发重新提交
  if (!run) { toast('先开一局', 'bad'); return; }
  if (!allowsOnlineForFormat(run)) { toast('实验阵容不上正式榜'); return; }
  const best = run.bestSeason;
  if (!best) { toast('还没有打完过一季，先打一季', 'bad'); return; }
  // 名字在首页取；没取就用队名
  const name = run.legacyUploadName || teamLabel(run) || run.legacyName || `${run.team.city}${run.team.name}`;
  btn.disabled = true;
  note.textContent = '上传中…';
  const res = await submitChallenge({
    ...rankTag(run),
    // 同一个存档、同一个名字只进榜一次（后端按 key 去重）
    key: dynastyUploadKey(run, best.seasonNo, name),
    name,
    seasonNo: best.seasonNo,
    paper: Math.round(best.paper),
    w: best.w,
    l: best.l,
    champion: best.champion,
    players: best.players,
  });
  btn.disabled = false;
  if (!res.ok) {
    note.textContent = res.rejected ? `排行榜没接收：${res.msg}` : `没连上服务器（${res.msg || '网络不可用'}），没传上去。`;
    toast('上传失败', 'bad');
    return;
  }
  if (run.legacy) {
    // 手动补传同样是有效阵容回执，后续王朝补传不必重试这一部分。
    markUploaded(uploadRow(run), {challengeSubmitted: true, uploadName: name}, app.state === run ? run : null);
  }
  if (res.dup) {
    note.textContent = res.rank ? `这套阵容已经在榜上了（第 ${res.rank} 名）` : '这套阵容已经在榜上了';
    toast('同一套阵容不会重复进榜', '');
  } else {
    note.textContent = res.rank ? `已上传：第 ${res.rank} 名` : '已上传';
    toast('最强阵容已经进了挑战殿堂', 'good');
  }
  const list = document.querySelector('.ch-list');
  if (list) load(list, note, run, app);
}
