// 单独运行：node tools/audit-opponents-evidence-check.mjs。本地内存榜单，不访问网络。
import assert from 'node:assert/strict';
import { newRun, autoLineup, buildSchedule } from '../js/state.js';
import { activePool, initLeague, seedContracts, runOffseason } from '../js/dynasty.js';
import { ALL_PLAYERS, ALL_BY_ID, personIdOf } from '../js/data/player-editions.js';
import { POOL } from '../js/data/players.js';
import { CHAMPION_TEAMS } from '../js/data/champions.js';
import { findTeam } from '../js/data/teams.js';
import { teamProfile, positionsOf } from '../js/sim/ratings.js';
import { createGame, teamFromSnapshot, makeOpponent, simulate, simulateFull, nextQuarter } from '../js/sim/engine.js';
import { baseThreeTendency } from '../js/sim/shot-tendency.js';
import { captureChallengeLineup, challengePlayer, hasChallengeOrder } from '../js/sim/challenge-lineups.js';
import { opponentProvenance } from '../js/ui/opponent-provenance.js';
import { setRookieRights, developTrackedRookies } from '../js/sim/real-rookie-draft.js';
import { executeTrade, evaluateTrade, ensureLeagueRosters } from '../js/sim/trade-market.js';
import { quickSim } from '../js/screens/season.js';
import { settleGame } from '../js/sim/settle-game.js';
import { almanacGameEntry, recordAlmanacGame } from '../js/sim/almanac.js';
import { gameNews } from '../js/sim/news.js';
import { buzzerEvidence, deficitEvidence } from '../js/sim/score-evidence.js';
import { submitChallenge, fetchChallenges } from '../js/ui/online.js';
import * as teamsApi from '../functions/api/teams.js';
const dateTeam = year => CHAMPION_TEAMS.find(t=>t.year===year);
const clone = structuredClone;
function rosterRun(cards=POOL.slice(0,8),seed=42) {
  const r=newRun({seed}); r.system='twin-towers';r.phase='season';
  r.roster=cards.map(p=>({...clone(p),contract:3,price:6,age:23}));
  initLeague(r); seedContracts(r); autoLineup(r); buildSchedule(r);
  return r;
}
// B3: 同一份出战顺序走柜子、上传、榜单读回和真人对阵；名字相同不是时期证据。
const jordan=ALL_BY_ID['p074-bulls96'];
const archive=rosterRun([jordan,...POOL.slice(0,7)]);
archive.lineup.starters=[5,0,6,2,4].map(i=>archive.roster[i].id);
archive.lineup.bench=[7,1,3].map(i=>archive.roster[i].id);
const ids=[...archive.lineup.starters,...archive.lineup.bench],snapshot=captureChallengeLineup(archive);
assert.deepEqual(snapshot.map(p=>p.id),ids);assert.ok(hasChallengeOrder(snapshot));
runOffseason(archive);
assert.deepEqual(archive.bestSeason.players,snapshot);assert.deepEqual(archive.savedLineups[0].players,snapshot);
assert.deepEqual(JSON.parse(JSON.stringify(archive)).savedLineups[0].players,snapshot.map(p=>JSON.parse(JSON.stringify(p))));
const byId=snapshot.map((p,i)=>challengePlayer(p,i)), j=byId[1];
assert.equal(j.sourceId,jordan.id);assert.deepEqual(j.stats,jordan.stats);assert.deepEqual(j.traits,jordan.traits);
const local=new Map, remote=new Map;
globalThis.localStorage={getItem:k=>local.get(k),setItem:(k,v)=>local.set(k,String(v))};
globalThis.location=new URL('http://127.0.0.1:5178/');
globalThis.fetch=async (url,init)=>{const request=new Request(url,init);assert.equal(new URL(url).pathname,'/api/teams');
  const env={LB:{get:async(k,t)=>t==='json'?JSON.parse(remote.get(k)||'null'):remote.get(k),put:async(k,v)=>remote.set(k,v)}};
  return (request.method==='POST'?teamsApi.onRequestPost:teamsApi.onRequestGet)({request,env});
};
const payload={key:'fixture-archive',name:'时期阵容验收',seasonNo:1,paper:86,w:6,l:4,players:snapshot};
const post=await submitChallenge(payload);assert.ok(post.ok,JSON.stringify(post));
assert.ok((await submitChallenge(payload)).dup);
const entry=(await fetchChallenges()).top[0];assert.equal(entry.id,post.id);
assert.deepEqual(entry.players.map(p=>[p.cn,p.seat]),snapshot.map(p=>[p.cn,p.seat]));
const raw=entry.players[1], oppSnap=teamFromSnapshot(entry).players[1];
assert.equal(oppSnap.sourceId,jordan.id);assert.equal(oppSnap.personId,personIdOf(jordan));assert.deepEqual(raw.stats,jordan.stats);assert.deepEqual(oppSnap.traits,jordan.traits);
assert.equal(baseThreeTendency(oppSnap),baseThreeTendency({...jordan,r:raw.r}));
const old=teamFromSnapshot({name:'旧榜',players:[{cn:jordan.cn,pos:'SG',r:{off:80}}]});
assert.equal(old.players[0].sourceId,undefined);assert.ok(!old.players[0].cn.includes('公牛 96'));
assert.ok(!hasChallengeOrder([{cn:'旧榜'}]));assert.deepEqual(old.players.slice(5).map(p=>p.pos),['PG','SF','C']);
const strips=p=>{const {sourceId,seat,traits,stats,altPos,...was}=p;return was;};
const oldPayload={...payload,key:'',paper:82,players:snapshot.map(strips)};
assert.equal((await submitChallenge(oldPayload)).ok,true);
assert.equal((await submitChallenge({...oldPayload,key:'client-upgraded',players:snapshot})).dup,true);
console.log('✓ B3 真实首发+替补顺序、本地快照、客户端→内存 Pages 榜→挑战对手，时期投射/特征；旧榜不猜时期、不重复入榜');

// B15/B16 全集而非挑三支：53 个无八人名单的冠军队 ×40 可复现种子 ×3 替补。
const automatic=CHAMPION_TEAMS.filter(t=>t.five.length<8);assert.equal(automatic.length,53);
let samples=0,guardCount=0;
for(const t of automatic)for(let seed=1;seed<=40;seed++){
  const all=makeOpponent(t,ALL_PLAYERS,seed).players, [g,w,b]=all.slice(5);samples+=3;
  guardCount+=all.slice(5).filter(p=>['PG','SG'].includes(p.pos)).length;
  assert.ok(['PG','SG'].includes(g.pos));assert.ok(positionsOf(w).includes('SF'));assert.ok(['PF','C'].includes(b.pos));
  assert.ok(all.slice(5).every(p=>opponentProvenance(p,t)==='模拟轮换'));
  const names=all.map(p=>p.personId).filter(Boolean);assert.equal(new Set(names).size,names.length);
}
// 没有其他合适卡时，真人中锋可以竞争模拟内线席，却不会因为角色没有 sourceId 而挤掉唯一后卫。
const sparseBig={...clone(ALL_BY_ID['p016-rookie']),realRookie:true};let sparseAppearances=0;
for(let seed=0;seed<40;seed++){
  const ps=makeOpponent(dateTeam(1960),[sparseBig],seed).players;
  assert.ok(['PG','SG'].includes(ps[5].pos));assert.ok(positionsOf(ps[6]).includes('SF'));
  if(ps[7].sourceId===sparseBig.id)sparseAppearances++;
}
assert.ok(sparseAppearances>0,'合理的真实新秀仍然能抢到自己的板凳位置');
assert.equal(samples,6360);assert.ok(guardCount>=2120);console.log('✓ B15 53×40：'+samples+' 个席位，其中 '+guardCount+' 个主位置后卫；每张名单都有后场、侧翼和内线替补');
for(const team of [dateTeam(1996),findTeam('chi96')]){
  const full=makeOpponent(team,ALL_PLAYERS,2).players;
  const chosen=full.find(p=>p.personId===personIdOf(jordan));assert.equal(chosen.sourceId,jordan.id);
  assert.equal(opponentProvenance(chosen,team),'同季效力有据');
  const limited=makeOpponent(team,ALL_PLAYERS.filter(p=>p.id!==jordan.id),2).players.find(p=>p.personId===personIdOf(jordan));
  assert.notEqual(limited.sourceId,jordan.id);assert.equal(opponentProvenance(limited,team),'模拟选用');
  assert.deepEqual(makeOpponent(team,[],2).players.slice(5).map(p=>p.pos),['PG','SF','C']);
}
console.log('✓ B16 冠军赛历/传奇模板 96 公牛均优先同队同期乔丹；时代池没有卡不借卡，不宣称历史实录');

// B5: 正常成交把带伤真人送走，在现队没有出赛时不扣；对阵次数、读档、休赛期都只结一次。
const prospect=ALL_BY_ID['p025-rookie'], pid=personIdOf(prospect);
const r=rosterRun([prospect,...ALL_PLAYERS.filter(p=>p.id===personIdOf(p)&&personIdOf(p)!==pid).slice(0,7)],18326);
const mine=r.roster[0];Object.assign(mine,{realRookie:true,rookie:true,age:22,injury:2,playHurt:false,contract:3,price:6});r.cap=150;setRookieRights(r,mine,'me');
const offer={teamId:'ch2009',outIds:[mine.id],inIds:['p076-veteran']};
assert.ok(evaluateTrade(r,offer).accepted);assert.ok(executeTrade(r,offer).done);
const owner=offer.teamId, stranger=r.season.games.find(f=>f.oppId!==owner).oppId;
const play=(r,id)=>{const f=r.season.games[r.season.idx],t=findTeam(id);Object.assign(f,{oppId:id,oppName:t.name});
  const game=quickSim(r,t,f).g;assert.ok(game);
  return {f,game,appearance:game.rosters.them.find(p=>p.sourceId===mine.id)};};
const saved=JSON.parse(JSON.stringify(r));
const right=r=>r.league.rookieRights[pid];assert.equal(right(saved).owner,owner);
assert.equal(play(r,stranger).appearance,undefined);assert.equal(right(r).player.injury,2);
for(const n of [1,0]){
  assert.ok(!makeOpponent(findTeam(owner),activePool(r,owner),2).players.some(p=>p.personId===pid));
  const {f,game,appearance}=play(r,owner);assert.equal(appearance,undefined);assert.equal(right(r).player.injury,n);
  assert.equal(ensureLeagueRosters(r)[owner].find(p=>p.id===mine.id).injury,n);
  assert.equal(settleGame(r,game,f),null);assert.equal(right(r).player.injury,n);
}
let returned=play(r,owner);assert.ok(returned.appearance);assert.ok(returned.game.box[returned.appearance.id].sec>0);
const age0=right(saved).player.age;runOffseason(saved);const aged=clone(right(saved));assert.equal(aged.player.injury,0);assert.equal(aged.player.age,age0+1);
runOffseason(saved);developTrackedRookies(saved,()=>false);assert.deepEqual(right(saved),aged);
assert.ok(!makeOpponent(findTeam(stranger),activePool(saved,stranger),5).players.some(p=>p.personId===pid));
console.log('✓ B5 实际交易→非现队场次不扣→本队两场伤停→本人技术统计有分钟；跨季康复，无重复年龄/合同结算');

// B6: 将同一个比赛用单回合播放和整场快模各打一遍；独立遍历每个回合比分，再与汇总和成就交叉核对。
const season=rosterRun(), opponent=makeOpponent(CHAMPION_TEAMS[30],ALL_PLAYERS,14);
let chosenSeed=34;
const setup=()=>createGame({run:season,profile:teamProfile(season),opponent,seed:chosenSeed});
for(const seed of [34,...Array.from({length:160},(_,i)=>i+1)]){
  chosenSeed=seed;const trial=simulateFull(setup());
  if(trial.score.us>trial.score.them && trial.maxUsDeficit>=12 && deficitEvidence({quarters:trial.quarters}).deficit<12)break;
}
const g=setup();g.autoManageUs=true;let observed=0,iterations=0;
while(g.stage!=='final' && iterations++<900){
  if(g.stage==='break') nextQuarter(g);
  simulate(g,{maxPossessions:1,stopAtClutch:false});observed=Math.max(observed,g.score.them-g.score.us);
}
assert.equal(g.stage,'final');const full=simulateFull(setup());assert.deepEqual(full.score,g.score);
assert.equal(g.maxUsDeficit,observed);assert.equal(full.maxUsDeficit,observed);
const ends=deficitEvidence({quarters:g.quarters});assert.ok(ends.deficit<12 && observed>=12 && g.score.us>g.score.them,`${JSON.stringify(g.score)},max ${observed}, Q ${ends.deficit}`);
settleGame(season,g,season.season.games[0]);const log=season.season.gameLog[0];assert.ok(season.stats.comeback);assert.equal(log.deficit,observed);assert.equal(season.gameRecaps[0].maxUsDeficit,observed);
assert.equal(log.deficitSource,'possessions');assert.equal(ends.deficitSource,'quarters');assert.deepEqual(deficitEvidence({}),{deficit:0});
assert.ok(!/最多/.test(gameNews(season,{...log,deficitSource:'quarters',deficit:12}).big.find(b=>b.kind==='comeback').text));
const losing=rosterRun();settleGame(losing,{...g,score:{us:g.score.them,them:g.score.us}},losing.season.games[0]);assert.ok(!losing.stats.comeback);
console.log('✓ B6 胜场 '+g.score.us+'–'+g.score.them+'，逐球最多落后 '+observed+'、节末最多 '+ends.deficit+'；临场/托管相同、输球不得、老档仅采节末事实');

// B7: 得分方、真实投后比分和最终比分、之前比分、加时/时间齐全才有资格报绝杀。
const shooter=g.rosters.us[0].id,theirs=g.rosters.them[0].id;
function field(us,them,{side='us',clock=.4,q=4,pts=2,andOne=false,otherGameQ=q,at={us,them},...rest}={}){
  return {...g,q:otherGameQ,score:{us,them},lastAttempt:{side,kind:'make',by:side==='us'?shooter:theirs,q,clock,pts,andOne,score:at,...rest}};
}
const samplesLate=[[field(103,100),false],[field(102,100),true],[field(101,100),true],[field(101,102,{side:'them',q:5}),true],
  [field(100,103,{side:'them'}),false],[field(100,101,{side:'us'}),false],[field(101,100,{q:3,otherGameQ:4}),false],
  [field(101,100,{clock:3.1}),false],[field(103,100,{at:{us:101,them:100}}),false],[field(101,100,{andOne:true}),false],[field(101,100,{kind:'miss'}),false]];
for(const [match,yes] of samplesLate){
  const entry=almanacGameEntry(season,match,{}, {won:match.score.us>match.score.them});const n=gameNews(season,entry);
  assert.equal(!!buzzerEvidence(match)?.decisive,yes);assert.equal(n.lead.includes('绝杀'),yes,n.lead);
  assert.equal(n.big.some(b=>b.label.includes('绝杀')),yes);
}
const led=field(103,100);const edge=recordAlmanacGame(season,led,{},{won:true});
assert.deepEqual(edge.buzzerPlay.before,{us:101,them:100});assert.ok(!season.almanac.moments.find(m=>m.kind==='buzzer').text.includes('绝杀'));
const legacy={...edge};delete legacy.buzzerPlay;assert.ok(!JSON.stringify(gameNews(season,legacy).big).includes('绝杀'));
console.log('✓ B7 101–100 扩大为 103–100 仅记压哨命中；真正追平后反超、加时对手绝杀、罚球/追分/旧榜缺证不误报');
