import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newRun } from '../js/state.js';
import { seasonTeams } from '../js/data/teams.js';
import { recordGameRecap } from '../js/sim/game-recaps.js';
import { season15Story } from '../js/sim/season15-story.js';

const fixture = (year = 2) => {
  const r = newRun({seed:18326});
  r.seasonFormat = 'expanded15'; r.seasonNo = year; r.phase = 'season';
  r.season.games = seasonTeams(r).map((t,i) => ({id:'g'+(i+1),oppId:t.id,oppName:t.name,home:i%2===0,result:null}));
  r.history = year === 1 ? [] : [{seasonNo:year-1, champion:false, eliminated:true, seed:5, round:1}];
  r.roster = [{id:'rook',cn:'小林',ownDraftSeason:year,contract:3},{id:'vet',cn:'老陈',contract:1}];
  r.league = { picks:[{id:'ours',owner:'me',orig:'me',round:1,year:year+1}] };
  r.gameRecaps=[]; return r;
};
function play(r, us=107, them=100, rows=null) {
  const i=r.season.idx++, f=r.season.games[i];
  f.result = {us,them,win:us>them}; r.season.record[us>them?'w':'l']++;
  const rec = {id:'s'+r.seasonNo+'-r'+(i+1),seasonNo:r.seasonNo,oppName:f.oppName,playoff:false,us,them,
    players:rows || {us:[],them:[]}};
  r.gameRecaps.unshift(rec); return rec;
}
const sent=(r,i=0)=>{const team=r.season.games[i].oppId;
  r.draftFollowupReports=[{ id:'pick-drafted:2-R1-me',kind:'pick-drafted',year:r.seasonNo,
    round:1,number:3,direction:'sent',originalTeamId:'me',ownerId:team,playerId:'hay-rookie',name:'海伍德' }];
  r.league.rookieRights={hay:{owner:team,player:{id:'hay-rookie',cn:'海伍德',realRookie:true,injury:0}}};};
const hookIds=v=>v.hooks.map(x=>x.id);

test('opt-in only, correct stage edges, same season question; serializable and read-only',()=>{
  const r=fixture();const expected=['opening','opening','middle','middle','run-in','run-in','run-in'];
  const slots=[0,4,5,9,10,14,15], ids=new Set();
  for (const [i,k] of slots.entries()){
    while (r.season.idx<k) play(r);
    const saved=JSON.stringify(r), v=season15Story(r);
    assert.equal(v.stage.id,expected[i]);ids.add(v.main.id);
    assert.match(v.main.detail,/半决赛/);
    assert.equal(v.next?.gameNo ?? null,k===15?null:k+1);
    assert.ok(v.highlights.length<=2);assert.ok(v.hooks.length<=3);
    assert.deepEqual(season15Story(JSON.parse(saved)),v);assert.equal(JSON.stringify(r),saved);
  }
  assert.equal(ids.size,1);
  const old=structuredClone(r);delete old.seasonFormat;assert.equal(season15Story(old),null);
  old.seasonFormat='expanded15';old.season.games.length=10;assert.equal(season15Story(old),null);
  assert.equal(season15Story({}),null);
});

test('previous playoff opponent and bubble require present, exact evidence',()=>{
  const r=fixture(), f=r.season.games[0];
  const end={id:'s1-p2-g4',seasonNo:1,oppName:f.oppName,playoff:true,series:{roundIndex:1,gameNo:4,us:1,them:3,finished:true}};
  r.gameRecaps=[end];
  assert.equal(season15Story(r).next.id,'rematch');assert.match(season15Story(r).next.detail,/1\s*[：:比–-]\s*3/);
  end.series.finished=false;assert.notEqual(season15Story(r).next.id,'rematch');
  end.series.finished=true;end.seasonNo=10;assert.notEqual(season15Story(r).next.id,'rematch');
  while(r.season.idx<10)play(r);const opp=r.season.games[10].oppId;
  const ranks=[{id:'me',seed:9},{id:opp,seed:8}];
  assert.match(season15Story(r,{standings:ranks}).next.detail,/第\s*9.*第\s*8/);
  assert.doesNotMatch(season15Story(r).next.detail,/赢下.*(晋级|锁定)/);
});

test('draft selection, actual owner, edition ID and minutes: no reunion for injured, wrong edition, DNP or stale box',()=>{
  const r=fixture();sent(r);r.history=[{seasonNo:1,champion:true}];const right=r.league.rookieRights.hay;
  assert.equal(season15Story(r).next.id,'pick');
  right.owner='fa';assert.notEqual(season15Story(r).next.id,'pick');
  right.owner=r.season.games[0].oppId;right.player.injury=2;assert.notEqual(season15Story(r).next.id,'pick');
  right.player.injury=0;const row={id:'o2',sourceId:'hay-veteran',name:'海伍德',sec:1650,pts:17};
  const rec=play(r,103,100,{us:[],them:[row]});
  const has=()=>season15Story(r).highlights.find(x=>x.id==='pick-box');
  assert.equal(has(),undefined);delete row.sourceId;assert.equal(has(),undefined);
  row.sourceId='hay-rookie';row.sec=0;assert.equal(has(),undefined);
  row.sec=1650;rec.us=104;assert.equal(has(),undefined);rec.us=103;
  assert.match(has().detail,/17\s*分/);assert.equal(has().recapId,'s2-r1');
  // Later transactions/retirement do not rewrite a verified, past appearance.
  right.owner='retired';assert.ok(has());
});

test('self-drafted box survives an outgoing trade, but absent draft, trade or box evidence cannot recreate it',()=>{
  const r=fixture(9), id='p105-rookie', team=r.season.games[6].oppId;
  const rookie=r.roster[0];Object.assign(rookie,{id,cn:'艾弗森'});
  for(let i=0;i<4;i++)play(r);
  const box=play(r,102,93,{us:[{id,name:rookie.cn,sec:1464,pts:12}],them:[]});
  play(r);play(r);
  const highlight=save=>season15Story(save).highlights.find(h=>h.id==='rookie-box');
  const before=highlight(r);
  assert.equal(before.recapId,'s9-r5');assert.match(before.detail,/24.4 分钟，得 12 分/);
  r.roster.shift();
  const move={seasonNo:9,teamId:team,outIds:[id],inIds:['vet2']};
  r.trades={history:[move]};r.league.aiRosters={[team]:[rookie]};
  assert.deepEqual(highlight(JSON.parse(JSON.stringify(r))),before);
  rookie.ownDraftSeason=8;assert.equal(highlight(r),undefined);rookie.ownDraftSeason=9;
  rookie.id='p105-veteran';assert.equal(highlight(r),undefined);rookie.id=id;
  move.outIds=[];assert.equal(highlight(r),undefined);move.outIds=[id];
  move.seasonNo=8;assert.equal(highlight(r),undefined);move.seasonNo=9;
  box.players.us[0].sec=0;assert.equal(highlight(r),undefined);box.players.us[0].sec=1464;
  r.gameRecaps=r.gameRecaps.filter(x=>x!==box);assert.equal(highlight(r),undefined);
});

test('15-game recap keeps exact source only for an opposing real rookie; no 10-game schema change',()=>{
  for(const exp of [false,true]){
    const r=fixture();if(!exp) delete r.seasonFormat;
    const g={rosters:{us:[{id:'u',cn:'主队'}],them:[{id:'o1',cn:'海伍德',sourceId:'hay-rookie',realRookie:true},
      {id:'o2',cn:'同名',sourceId:'ordinary'}]},box:{u:{sec:100,pts:2},o1:{sec:100,pts:2},o2:{sec:0,pts:0}},score:{us:102,them:100},quarters:[]};
    const report=recordGameRecap(r,'s2-r1',{seasonNo:2,oppId:r.season.games[0].oppId,oppName:r.season.games[0].oppName,us:102,them:100,win:true},g);
    assert.equal(report.players.them.find(p=>p.id==='o1').sourceId,exp?'hay-rookie':undefined);
    assert.equal(report.players.them.find(p=>p.id==='o2').sourceId,undefined);
  }
});

test('real, optional next-year hooks clear after rights consumed, renewal, or final season; no invented player result',()=>{
  const r=fixture();
  while (r.season.idx<14) play(r,98,101);
  assert.deepEqual(season15Story(r).hooks,[]);
  play(r,102,103,{us:[{id:'rook',name:'小林',pts:15,sec:1300}],them:[]});
  r.phase='playoffs';let v=season15Story(r);assert.equal(v.hooks.length,3);
  assert.ok(hookIds(v).includes('contract'));assert.ok(hookIds(v).includes('pick'));
  assert.ok(v.highlights.some(h=>h.id==='rookie-box'&&/15\s*分/.test(h.detail)));
  assert.ok(v.highlights.every(x=>!x.recapId||r.gameRecaps.some(g=>g.id===x.recapId)));
  r.roster[1].contract=3;r.league.picks=[];r.offseason={draft:{year:3,complete:true}};r.phase='offseason';
  v=season15Story(r);assert.ok(!hookIds(v).includes('contract')&&!hookIds(v).includes('pick'));
  r.seasonNo=15;assert.deepEqual(season15Story(r).hooks,[]);
});

test('old draft notes, reported rumors, names alone and unearned championships never become evidence',()=>{
  const r=fixture(1);sent(r);const rr=r.draftFollowupReports[0];
  rr.year=9;assert.notEqual(season15Story(r).next.id,'pick');rr.year=1;rr.kind='prospect-drafted';assert.notEqual(season15Story(r).next.id,'pick');
  r.history=[{seasonNo:1,champion:true},{seasonNo:-1,champion:true}];assert.doesNotMatch(season15Story(r).main.detail,/卫冕|上季冠军/);
  r.season.games[0].result={};r.season.idx=1;const v=season15Story(r);assert.ok(!v.highlights.length);
});

test('from pick sale to first box, one story even through injury/transfer; no invented appearance',()=>{
  const r=fixture();sent(r);const id=season15Story(r).main.id;
  assert.equal(id,'pick-thread');assert.match(season15Story(r).main.detail,/第 3 顺位/);
  const player=r.league.rookieRights.hay.player; player.injury=3;
  const box=play(r,109,100,{us:[],them:[{id:'o4',sourceId:player.id,name:'海伍德',sec:0,pts:0}]});
  assert.equal(season15Story(r).main.id,id);assert.doesNotMatch(season15Story(r).main.detail,/打了|交锋|得了/);
  Object.assign(box.players.them[0],{sec:1580,pts:16});assert.match(season15Story(r).main.detail,/16 分/);
  r.league.rookieRights.hay.owner='fa';assert.equal(season15Story(r).main.id,id);
  r.phase='draft';assert.equal(season15Story(r),null);
});
test('same pick box is linked from the main story only; hook details make sense on their own',()=>{
  const r=fixture();sent(r);const box=play(r,103,102,{
    us:[{id:'rook',name:'小林',sec:1300,pts:16}],them:[{id:'o3',sourceId:'hay-rookie',name:'海伍德',sec:1900,pts:12}]});
  const v=season15Story(r);assert.equal(v.main.recapId,box.id);
  assert.match(v.main.detail,/12 分/);assert.ok(!v.highlights.some(h=>h.id==='pick-box'||h.id==='one-shot'));
  assert.ok(v.highlights.some(h=>h.id==='rookie-box'),'same game can still have an independent, local rookie highlight');
  while(r.season.idx<15)play(r);
  r.phase='offseason';r.roster[1].contract=0;r.offseason={expiring:['vet']};r.league.picks=[];
  const h=season15Story(r).hooks;
  assert.match(h.find(x=>x.id==='contract').detail,/老陈/);assert.match(h.find(x=>x.id==='rotation').detail,/小林/);
  assert.ok(h.find(x=>x.id==='opponent').detail.includes(r.season.games[14].oppName));
});
test('archived end-of-series can still support the main line after recent box eviction, without inventing missing games',()=>{
  const r=fixture(),opp=r.season.games[4].oppName;
  const games={};[[104,99],[99,101],[101,110],[98,108]].forEach(([a,b],i)=>{games['s1-p2-g'+(i+1)]=[opp,a,b];});
  r.jerseyGameArchive={games};assert.match(season15Story(r).main.detail,new RegExp(opp));assert.match(season15Story(r).main.detail,/第 5 场/);
  while(r.season.idx<5)play(r);assert.match(season15Story(r).main.detail,/107 比 100/);
  delete games['s1-p2-g2'];assert.doesNotMatch(season15Story(r).main.detail,new RegExp(opp));
});

// 两条真实模拟分支，唯一差别是一边每场前后翻手记、半程存取；不能动本来要发生的任何一球。
test('3 fixed seeds × 15 games: reading before/after and JSON reload preserves every game, box, injury, pick and fan', async()=>{
  const {ALL_PLAYERS}=await import('../js/data/player-editions.js');
  const {dealHand,pickCard,autoLineup,buildSchedule}=await import('../js/state.js');
  const {seedContracts}=await import('../js/dynasty.js');
  const {quickSim}=await import('../js/screens/season.js');
  const {findTeam}=await import('../js/data/teams.js');
  for (const seed of [53,129,18326]) {
    let a=newRun({seed});a.seasonFormat='expanded15';a.system='twin-towers';
    while (a.roster.length<8) {
      dealHand(a,ALL_PLAYERS);
      const c=a.draft.hand.map((p,i)=>({...p,i})).filter(p=>a.cap-p.price>=(7-a.roster.length)*4).sort((p,q)=>q.price-p.price)[0];
      assert.ok(pickCard(a,ALL_PLAYERS,c.i).ok);
    }
    a.phase='season';a.revealDone=true;autoLineup(a);seedContracts(a);buildSchedule(a);
    // 模块独立测试也可放在 v0.32.2 上运行；整合版实际用它自己生成的15场赛程。
    if(a.season.games.length===10){
      const taken=new Set(a.season.games.map(f=>f.oppId));
      for(const t of seasonTeams(a).filter(t=>!taken.has(t.id))) a.season.games.push({id:'g'+(a.season.games.length+1),oppId:t.id,oppName:t.name,oppAbbr:t.abbr,home:false,result:null});
    }
    assert.equal(a.season.games.length,15);
    let b=structuredClone(a);
    for(let i=0;i<15;i++){
      const f=a.season.games[i],h=b.season.games[i];
      const before=JSON.stringify(b);const pre=season15Story(b);
      assert.equal(pre.next.gameNo,i+1);assert.equal(JSON.stringify(b),before);
      const ga=quickSim(a,findTeam(f.oppId),f).g,gb=quickSim(b,findTeam(h.oppId),h).g;
      assert.deepEqual(gb.score,ga.score);assert.deepEqual(gb.box,ga.box);
      season15Story(b); assert.deepEqual(b.roster,a.roster);assert.deepEqual(b.league.picks,a.league.picks);
      assert.equal(b.cap,a.cap);assert.deepEqual(b.social,a.social);assert.deepEqual(b.season,a.season);assert.deepEqual(b.pledges,a.pledges);
      if(i===6){a=JSON.parse(JSON.stringify(a));b=JSON.parse(JSON.stringify(b));}
    }
    assert.ok(season15Story(b).hooks.length>=1);
  }
});

// S8 名次/出道年代是固定输入；实际 G7 交易、乐透/AI选秀、S9赛程与上场时间不伪造。
test('integrated two-season trade-to-box: real traded firsts include non-lottery picks, without inventing minutes',async()=>{
  const {ALL_PLAYERS,personIdOf}=await import('../js/data/player-editions.js');
  const {autoLineup,buildSchedule}=await import('../js/state.js');
  const {initLeague,seedContracts,runOffseason,startNextSeason,resign,release,canStartSeason}=await import('../js/dynasty.js');
  const {executeTrade}=await import('../js/sim/trade-market.js');
  const {finishDraftOnDeparture}=await import('../js/sim/draft-assets.js');
  const {fillRoster}=await import('./fill-roster.mjs');
  const {quickSim}=await import('../js/screens/season.js');
  const {findTeam}=await import('../js/data/teams.js');
  for(const [seed,id,number,expectBox,rank] of [[5,'p105-rookie',2,true,16],[141,'p036-rookie',4,false,16],[76,'p061-rookie',10,false,7]]){
    const r=newRun({seed});Object.assign(r,{seasonFormat:'expanded15',seasonNo:8,system:'twin-towers',phase:'season'});
    const person=personIdOf(ALL_PLAYERS.find(p=>p.id===id)),team=findTeam('ch2009'),other=seasonTeams(r);
    r.roster=ALL_PLAYERS.filter(p=>p.id===personIdOf(p)&&personIdOf(p)!==person).slice(0,8).map(p=>({...p,price:6,contract:3}));
    autoLineup(r);initLeague(r);for(const p of ALL_PLAYERS)r.league.debut[p.id]=personIdOf(p)===person?9:1;
    seedContracts(r);buildSchedule(r);
    assert.equal(r.season.games.length,15,'正式组合须重现完整赛程和真实签位');
    const ids=other.map(t=>t.id);ids.splice(rank-1,0,'me');
    r.season.standings=ids.map((id,i)=>({id,seed:i+1,w:15-i,l:i}));
    const wins=rank===7?9:2;
    const results=n=>{for(let i=0;i<n;i++)r.season.games[i].result={us:100,them:i<wins?98:105,win:i<wins};r.season.idx=n;r.season.record={w:Math.min(n,wins),l:Math.max(0,n-wins)};};
    results(7);assert.equal(executeTrade(r,{teamId:team.id,outPickIds:['9-R1-me'],inPickIds:['9-R2-'+team.id]}).done,true);
    results(15);r.season.seed=rank;r.eliminated=true;
    const off=runOffseason(r);finishDraftOnDeparture(r);
    const q=off.draft.log.find(x=>x.round===1&&x.orig==='me');assert.deepEqual([q.owner,q.pickNo,q.playerId,q.realRookie],[team.id,number,id,true]);
    for(const pid of [...off.expiring])if(!resign(r,pid).ok)release(r,pid);
    fillRoster(r);assert.ok(canStartSeason(r).ok);startNextSeason(r);
    const next=JSON.parse(JSON.stringify(r)),f=next.season.games.find(x=>x.oppId===team.id);
    const opening=season15Story(next).main;
    assert.equal(opening.id,'pick-thread',q.cn+' at #'+number+' from our own traded first');
    assert.ok(opening.detail.includes('第 '+number+' 顺位选了'+q.cn));
    let game;for(const g of next.season.games){game=quickSim(next,findTeam(g.oppId),g).g;if(g===f)break;}
    const card=game.rosters.them.find(p=>p.sourceId===id),main=season15Story(next).main;
    if(expectBox){const b=game.box[card.id];assert.ok(b.sec>0);assert.ok(main.detail.includes(b.pts+' 分'));assert.equal(main.recapId,'s9-r'+next.season.idx);}
    else {assert.equal(card,undefined);assert.equal(main.recapId,undefined);assert.doesNotMatch(main.detail,/打了|得 \d+ 分|没有出场/);}
  }
});
