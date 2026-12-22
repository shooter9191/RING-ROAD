// 15场实验的赛季手记只读现成赛果：不发帖、不派奖、不参与排阵、比赛种子或结算。
// 一季的主问题只取上季封存结果；战报只接受同季、同场、同对手、同比分的档案。
import { isExpandedSeason, regularSeasonLength, seasonPhase } from './season-format.js';
import { lastPlayableSeason } from '../data/challenges.js';
import { findTeam } from '../data/teams.js';

const list = a => Array.isArray(a) ? a : [];
const text = s => typeof s === 'string' && s.trim().length > 0;
const count = n => Number.isInteger(n) && n >= 0;
const rank = n => Number.isInteger(n) && n >= 1 && n <= 16;
const round = ['首轮', '半决赛', '总决赛'];
const validResult = g => count(g?.result?.us) && count(g.result.them) && g.result.us !== g.result.them;
const note = (id, title, detail, more) => ({id, title, detail, ...more});
const teamName = id => findTeam(id)?.name || null;
const score = ({us,them}) => us + ' 比 ' + them;
const minutes = sec => sec < 60 ? '不到 1 分钟' : (Math.round(sec / 60 * 10) / 10) + ' 分钟';
const played = p => text(p?.name) && Number.isFinite(p.sec) && p.sec > 0 && count(p.pts);
const byYear = (a,b) => b.year - a.year || a.number - b.number || a.playerId.localeCompare(b.playerId);

function priorQuestion(run, year, picks, facts, oldSeries) {
  const prev = list(run.history).find(h => h?.seasonNo === year - 1 && year > 1);
  if (prev?.champion === true) return note('defend', '还能再捧一次杯吗？', '上季拿了冠军。');
  const rights=Object.values(run.league?.rookieRights || {});
  const origin=picks.find(t=>t.year===year && rights.some(r=>r?.player?.realRookie===true && r.player.id===t.playerId));
  if (origin) {
    const club=teamName(origin.ownerId) || run.season.games.find(g=>g?.oppId===origin.ownerId)?.oppName;
    if (club) {
      let detail=club+'用你送走的首轮，在第 '+origin.number+' 顺位选了'+origin.name+'。';
      const e=facts.find(f=>f.fixture.oppId===origin.ownerId &&
        list(f.box?.players?.them).some(b=>b?.sourceId===origin.playerId && count(b.pts) && Number.isFinite(b.sec) && b.sec>=0));
      if (e) {
        const row=e.box.players.them.find(b=>b.sourceId===origin.playerId);
        detail+=' 第 '+e.no+' 场'+(row.sec>0?'他打了 '+minutes(row.sec)+'，得 '+row.pts+' 分。':'名单上有他，但没有出场。');
      }
      return note('pick-thread','送走的首轮，后来怎么样了？',detail,e?{recapId:e.box.id}:undefined);
    }
  }
  if (prev?.eliminated === true && rank(prev.seed) && prev.seed <= 8 && Number.isInteger(prev.round) && round[prev.round]) {
    let detail='上季止步'+round[prev.round]+'。';
    if (oldSeries) {
      const {oppName,series}=oldSeries;
      detail='上季'+round[prev.round]+'，你们 '+series.us+' 比 '+series.them+' 输给了'+oppName+'。';
      const n=run.season.games.findIndex(g=>g?.oppName===oppName)+1;
      const rematch=facts.find(f=>f.no===n);
      if (rematch) detail+=' 这季再碰，'+score(rematch.result)+(rematch.result.us>rematch.result.them?' 赢了。':' 还是输了。');
      else if (n>run.season.idx) detail+=' 这季第 '+n+' 场再见。';
    }
    return note('advance', prev.round===2?'把最后一轮打回来':'比去年多走一轮',detail);
  }
  if (prev && rank(prev.seed) && prev.seed > 8)
    return note('return', '这次能挤进前八吗？', '上季常规赛排第 ' + prev.seed + '，没赶上季后赛。');
  return note('ticket', year === 1 ? '这套阵容能进前八吗？' : '这季的季后赛门票', '常规赛前八进季后赛。');
}

function sentRookiePicks(run, year) {
  // 只有已经结算的“本队送出的首轮 → 第几顺位 → 实际选中谁”。传闻和当前持签不能替代这条链。
  return list(run.draftFollowupReports).filter(p => p?.kind === 'pick-drafted' && p.round === 1
    && p.direction === 'sent' && p.originalTeamId === 'me' && p.ownerId !== 'me' && text(p.ownerId)
    && count(p.year) && p.year > 0 && p.year <= year && rank(p.number) && text(p.playerId) && text(p.name))
    .sort(byYear);
}

function fixtureFacts(run, year, idx) {
  const recaps = list(run.gameRecaps);
  return run.season.games.slice(0,idx).flatMap((g,i) => {
    if (!validResult(g) || !text(g.oppName)) return [];
    const id = 's' + year + '-r' + (i + 1);
    const box = recaps.find(r => r?.id === id && r.seasonNo === year && r.playoff === false
      && r.oppName === g.oppName && r.us === g.result.us && r.them === g.result.them);
    return [{no:i+1, fixture:g, result:g.result, box}];
  });
}

function priorSeries(run,year) {
  const prior=list(run.history).find(h=>h?.seasonNo===year-1);
  if (year<=1 || prior?.eliminated!==true || prior.champion===true || !rank(prior.seed) || prior.seed>8 ||
      !Number.isInteger(prior.round) || !round[prior.round]) return null;
  const need=prior.round===2?4:3, base='s'+(year-1)+'-p'+(prior.round+1)+'-g';
  const rec=list(run.gameRecaps).find(r=>{
    const s=r?.series;
    return r?.seasonNo===year-1 && r.playoff===true && text(r.oppName) && s?.finished===true
      && s.roundIndex===prior.round && s.them===need && count(s.us) && s.us<need
      && s.gameNo===s.us+s.them && r.id===base+s.gameNo;
  });
  if (rec) return rec;
  // 完整战报最多留20场；旧赛季仍可从代表作资料库逐场对账。少一场或不属于同一对手就不写。
  const archive=run.jerseyGameArchive?.games;
  let opponent=null, us=0,them=0;
  for (let n=1;n<=need*2-1;n++) {
    const row=archive?.[base+n];
    if (!Array.isArray(row) || !text(row[0]) || !count(row[1]) || !count(row[2]) ||
        row[1]===row[2] || (opponent && row[0]!==opponent)) return null;
    opponent=row[0];
    if (row[1]>row[2]) us++; else them++;
    if (us===need || them===need)
      return them===need && !archive[base+(n+1)] ? {oppName:opponent,series:{roundIndex:prior.round,us,them}} : null;
  }
  return null;
}

function nextFixture(run, year, n, stage, standings, picks, facts, oldSeries) {
  const f=run.season.games[n-1];
  if (!f || f.result || !text(f.oppId) || !text(f.oppName)) return null;
  const more={gameNo:n,oppId:f.oppId};
  const last=oldSeries?.oppName===f.oppName?oldSeries:null;
  if (last) return note('rematch', '又碰上了' + f.oppName,
    '上季' + round[last.series.roundIndex] + '，你们 ' + last.series.us + ' 比 ' + last.series.them + ' 输给了' + f.oppName + '。',more);
  const rights=Object.values(run.league?.rookieRights || {});
  const pick=picks.find(p => p.ownerId===f.oppId && rights.some(r => r?.owner===f.oppId
    && r.player?.id===p.playerId && r.player.realRookie===true && !(r.player.injury>0)));
  if (pick) return note('pick', '当年送走的首轮', f.oppName + '用你的第 ' + pick.number + ' 顺位选了' + pick.name + '。他现在仍在这队。',more);
  const me=standings.find(r=>r?.id==='me'), other=standings.find(r=>r?.id===f.oppId);
  if (stage.id==='run-in' && rank(me?.seed) && rank(other?.seed))
    return note('record', '冲刺段的对位', '我们第 ' + me.seed + '，' + f.oppName + '第 ' + other.seed + '。含这场，常规赛还剩 ' + (16-n) + ' 场。',more);
  // 原队与持有人要分开：持有这队的签≠和这队做过交易，不预测尚未举行的乐透。
  const chip=list(run.league?.picks).find(p => p?.round===1 && p.year===year+1 && p.year<=lastPlayableSeason(run)
    && ((p.owner==='me' && p.orig===f.oppId) || (p.orig==='me' && p.owner===f.oppId)));
  if (chip) return note('pick','这场还牵着一枚首轮',
    chip.owner==='me' ? '下届' + f.oppName + '的首轮在你手里，顺位还没定。' : '你下届的首轮现在在' + f.oppName + '手里，顺位还没定。', more);
  if (n===1) return note('opener','揭幕战', (f.home?'主场迎战':'客场挑战') + f.oppName + '，这是新赛季的第一场。',more);
  if (n===15) return note('finish','常规赛收官战', '对' + f.oppName + '打完，十五场的账就齐了。',more);
  const deal=list(run.trades?.history).find(t=>t?.seasonNo===year && t.teamId===f.oppId
    && (list(t.outIds).length || list(t.outPickIds).length) && (list(t.inIds).length || list(t.inPickIds).length));
  if (deal) return note('record','现在轮到交易伙伴了', '你们这个赛季和'+f.oppName+'做过交易，这次在场上见。',more);
  const lastPlayed=facts.at(-1);
  if (lastPlayed && facts.length===n-1) {
    const isWin=e=>e.result.us>e.result.them, w=isWin(lastPlayed);
    let streak=0;
    for (let i=facts.length-1;i>=0 && isWin(facts[i])===w;i--) streak++;
    if (streak>=2) return note('record',w?'连胜能延下去吗？':'先止住连败',
      (w?'已经连赢 ':'已经连输 ')+streak+' 场。下一场'+(f.home?'在主场打':'要作客')+f.oppName+'。',more);
    if (stage.id==='middle') {
      const opening=facts.slice(0,5).filter(isWin).length;
      return note('record','开局五场之后', '前五场 '+opening+' 胜 '+(5-opening)+' 负；调整段轮到'+f.oppName+'。',more);
    }
    return note('record','带着上一场的比分出发','上一场对阵 '+lastPlayed.fixture.oppName+'，'+score(lastPlayed.result)+(w?' 赢了。':' 输了。')+
      '这场'+(f.home?'主场迎战 ':'要作客 ')+f.oppName+'。',more);
  }
  return note('record',stage.label+'段第 '+(n-stage.from+1)+' 场', (f.home?'主场迎战':'客场挑战') + f.oppName + '。',more);
}

// 不靠球衣号码、同名、席位 o0 或当前归属还原过去。对手行没有来源ID或没出场，不写“旧将登场”。
function highlightsOf(run, year, facts, picks, main) {
  const out=[];
  const draftedHere=p=>p?.ownDraftSeason===year && text(p.id);
  const rookies=new Set(list(run.roster).filter(draftedHere).map(p=>p.id));
  // 交易后的卡仍保留本队选秀季标记。与同季成交的送出卡 ID 对账，不把换来过的普通新秀写成自选。
  for (const move of list(run.trades?.history)) {
    if (move?.seasonNo!==year || !text(move.teamId)) continue;
    const sent=list(move.outIds);
    for (const p of list(run.league?.aiRosters?.[move.teamId]))
      if (draftedHere(p) && sent.includes(p.id)) rookies.add(p.id);
  }
  const recent=facts.slice().reverse();
  for (const e of recent) {
    if (main.id==='pick-thread' && main.recapId && main.recapId===e.box?.id) continue; // 这段已在主线读过。
    const p=picks.find(a => a.ownerId===e.fixture.oppId && list(e.box?.players?.them).some(row=>row.sourceId===a.playerId && played(row)));
    if (!p) continue;
    const row=e.box.players.them.find(b=>b.sourceId===p.playerId && played(b));
    out.push(note('pick-box','那枚首轮签选中的人', '第 '+e.no+' 场，'+p.name+'替'+e.fixture.oppName+'打了 '+minutes(row.sec)+'，得 '+row.pts+' 分。',{recapId:e.box.id}));
    break;
  }
  for (const e of recent) {
    const p=list(e.box?.players?.us).filter(x=>played(x) && rookies.has(x.id)).sort((a,b)=>b.pts-a.pts||b.sec-a.sec)[0];
    if (!p) continue;
    out.push(note('rookie-box','自己选的人上了场','第 '+e.no+' 场对'+e.fixture.oppName+'，'+p.name+'打了 '+minutes(p.sec)+'，得 '+p.pts+' 分。',{recapId:e.box.id}));
    break;
  }
  // 已成交对手与筹码只读交易日志。不把身价当作得分，也不把没有分钟的球员称为即战力。
  if (out.length<2) {
    const move=list(run.trades?.history).slice().reverse().find(t=>t?.seasonNo===year && teamName(t.teamId)
      && (list(t.inIds).length || list(t.outIds).length || list(t.inPickIds).length || list(t.outPickIds).length));
    if (move) {
      const assets=(people,assets)=>[people.length ? people.length+' 名球员' : '',assets.length ? assets.length+' 枚签' : ''].filter(Boolean).join('、');
      const give=assets(list(move.outIds),list(move.outPickIds)), get=assets(list(move.inIds),list(move.inPickIds));
      if (give && get) out.push(note('trade','这个赛季做过的交易','和'+teamName(move.teamId)+'成交：送出 '+give+'，换回 '+get+'。'));
    }
  }
  if (out.length<2) {
    const e=recent.find(e=>Math.abs(e.result.us-e.result.them)<=3 && !(main.recapId && main.recapId===e.box?.id) && !out.some(x=>x.recapId && x.recapId===e.box?.id));
    if (e) out.push(note('one-shot','一个球的分差','第 '+e.no+' 场对阵 '+e.fixture.oppName+'，'+score(e.result)+(e.result.us>e.result.them?' 赢了。':' 输了。'),
      e.box?{recapId:e.box.id}:{}));
  }
  return out;
}

function nextYear(run,year,facts) {
  if (run.dynastyEnded || year>=lastPlayableSeason(run)) return [];
  const out=[], players=list(run.roster), off=run.offseason;
  const pending=new Set(list(off?.expiring));
  const contract=players.filter(p=>text(p?.id)&&text(p.cn)&&(off?pending.has(p.id)&&p.contract<=0:p.contract===1))
    .sort((a,b)=>(run.stats?.players?.[b.id]?.sec||0)-(run.stats?.players?.[a.id]?.sec||0))[0];
  if (contract) out.push(note('contract','还留不留'+contract.cn+'？', off?contract.cn+'的合同已到期，人还在待续名单上。':'这是'+contract.cn+'当前合同的最后一个赛季。'));
  const draft=off?.draft;
  const available=p=>!draft || draft.year!==p.year ||
    (draft.complete!==true && !list(draft.slots).slice(0,Math.max(0,draft.next||0)).some(s=>s?.assetId===p.id));
  const ours=list(run.league?.picks).filter(p=>text(p?.id)&&p.year===year+1 && p.round===1 && p.owner==='me' && available(p));
  const nums=new Set(ours.map(p=>p.id)).size;
  if (nums) out.push(note('pick','下一届选秀桌', '第 '+(year+1)+' 季的首轮签，你手里现在有 '+nums+' 枚。'));
  else {
    const sent=list(run.league?.picks).find(p=>text(p?.id)&&p.year===year+1 && p.round===1 && p.orig==='me' && p.owner!=='me' && teamName(p.owner) && available(p));
    if (sent) out.push(note('pick','送出去的那枚签','本队第 '+(year+1)+' 季的首轮，现在由'+teamName(sent.owner)+'持有。'));
  }
  if (out.length<3) {
    const underContract=new Set(players.filter(p=>p?.ownDraftSeason===year && p.contract>=(off?1:2)).map(p=>p.id));
    for (const e of facts.slice().reverse()) {
      const p=list(e.box?.players?.us).find(row=>played(row) && underContract.has(row.id));
      if (!p) continue;
      out.push(note('rotation',p.name+'下季打几分钟？',p.name+'是自己选的新秀，还有合同。第 '+e.no+' 场对阵 '+e.fixture.oppName+'，他打了 '+minutes(p.sec)+'。'));
      break;
    }
  }
  const last=facts.slice().reverse().find(e=>e.result.us<e.result.them) || facts.at(-1);
  if (last) out.push(note('opponent','下季再碰'+last.fixture.oppName, '这季第 '+last.no+' 场对阵 '+last.fixture.oppName+'，你们 '+score(last.result)+(last.result.us>last.result.them?' 赢了。':' 输了。')));
  return out.slice(0,3);
}

/** 赛季页 / 社媒 / 收官页使用同一份只读资料，standings 可传刚显示的排名；缺排名不预测。 */
export function season15Story(run,{standings}={}) {
  const games=run?.season?.games,idx=run?.season?.idx,year=run?.seasonNo;
  if (!isExpandedSeason(run) || !['season','playoffs','bracket','result','offseason','legacy'].includes(run.phase) || !Array.isArray(games) || games.length!==regularSeasonLength(run)
      || !Number.isInteger(year) || year<1 || !Number.isInteger(idx) || idx<0 || idx>games.length) return null;
  const stage=seasonPhase(run, Math.min(idx+1,games.length));
  const facts=fixtureFacts(run,year,idx), picks=sentRookiePicks(run,year), oldSeries=priorSeries(run,year);
  const main=priorQuestion(run,year,picks,facts,oldSeries);
  const win=facts.filter(e=>e.result.us>e.result.them).length;
  if (idx && facts.length===idx) main.detail += ' '+(idx===15?'十五场打完，':'目前 ') +win+' 胜 '+(idx-win)+' 负。';
  if (idx===15 && rank(run.season.seed)) {
    main.detail+=' 常规赛第 '+run.season.seed+'。';
    if (run.champion===true) main.detail+=main.id==='defend'?' 卫冕成功。':' 最后捧起了冠军奖杯。';
  }
  return {year,stage,main,next:idx<games.length?nextFixture(run,year,idx+1,stage,list(standings ?? run.season.standings),picks,facts,oldSeries):null,
    highlights:highlightsOf(run,year,facts,picks,main),hooks:idx===games.length?nextYear(run,year,facts):[]};
}
