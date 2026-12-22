import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { newRun, autoLineup, buildSchedule, pickCard } from '../js/state.js';
import { CHALLENGE_BY_ID, applyChallenge } from '../js/data/challenges.js';
import { ALL_PLAYERS, personIdOf } from '../js/data/player-editions.js';
import { POOL } from '../js/data/players.js';
import { seasonTeams } from '../js/data/teams.js';
import { seedContracts, recomputeCap, startNextSeason, signingQuote, signPlayer } from '../js/dynasty.js';
import { ensurePickAssets, advanceDraft, finishDraftWithRealRookies } from '../js/sim/draft-assets.js';
import { ensureLeagueRosters, evaluateTrade, executeTrade, ownedPicks, marketPlayer, buildOffers } from '../js/sim/trade-market.js';
import { rememberDraftIntel, draftFollowups } from '../js/sim/draft-followups.js';
import { setRookieRights } from '../js/sim/real-rookie-draft.js';
import { recommendTrades } from '../js/sim/trade-assistant.js';
import { ensureSocial } from '../js/sim/social.js';
import { freeAgentResults } from '../js/ui/offseason-market.js';
import * as tradeScreen from '../js/screens/trade.js';
import { marketFixture } from './pick-value-and-free-market-check.mjs';

const byId=id=>ALL_PLAYERS.find(p=>p.id===id);
export function rulesFixture(kind='late', {seed=5,season=14}={}) {
  if(kind==='draft'){
    const f=marketFixture('ready',4),r=f.run,o=r.offseason,d=o.draft;
    // 共 32 签；前七签已选，玩家只留第八签，后面恰有 24 个 AI 签。
    for(const p of r.league.picks) if(p.year===2) p.owner=p.orig==='me'&&p.round===2 ? f.lo : p.orig;
    [d.slots[0],d.slots[7]]=[d.slots[7],d.slots[0]];
    d.lotteryNight.firsts=d.slots.slice(0,16).map((s,i)=>({orig:s.orig,owner:s.orig,number:i+1}));
    o.rookies=o.rookies.filter(p=>!p.realRookie);advanceDraft(r,o);assert.equal(d.next,7);
    rememberDraftIntel(r,2);return {run:r,team:f.lo};
  }
  const r=newRun({seed});r.phase='season';r.system='twin-towers';r.systemLocked=true;
  if(kind==='challenge')applyChallenge(r,CHALLENGE_BY_ID['no-superstar']);
  r.seasonNo=kind==='late'?season:1;
  r.roster=structuredClone(POOL.filter(p=>p.overall<=85.9 && !['p160','p025','p196'].includes(p.id))
    .sort((a,b)=>b.overall-a.overall).slice(0,kind==='late'?7:8)).map(p=>({...p,age:22,price:8,contract:2}));
  autoLineup(r);buildSchedule(r);seedContracts(r);r.season.idx=5;r.season.record={w:3,l:2};
  const team=seasonTeams(r)[0].id;
  if(kind==='natural-buyout'){recomputeCap(r);return {run:r,team};} // 完整原生成登场表、未改买断池
  r.league.debut=Object.fromEntries(ALL_PLAYERS.map(p=>[p.id,25]));
  r.league.until=Object.fromEntries(ALL_PLAYERS.map(p=>[p.id,15]));
  r.league.aiRosters=Object.fromEntries(seasonTeams(r).map(t=>[t.id,[]]));r.league.rookieRights={};
  if(kind==='late'){
    const target=marketPlayer(r,byId('p196-rookie'));Object.assign(target,{age:35});
    r.league.aiRosters[team]=[target];r.league.debut[target.id]=1;
    for(const year of [season+1,season+2]) for(const orig of ['me',team]){
      const id=year+'-R1-'+orig;if(!r.league.picks.some(p=>p.id===id))r.league.picks.push({id,year,round:1,orig,owner:orig});
    }
  }
  if(kind==='buyout'){
    // 原版已于第1季登场，暮年版本第9季才来；另一张虽已登场但已退场。
    r.league.debut.p160=1;r.league.debut['p160-rookie']=1;r.league.debut['p160-veteran']=9;
    r.league.until['p160-rookie']=0;
  }
  if(kind==='challenge'){
    for(const id of ['p025','p025-veteran','p196'])r.league.debut[id]=1;
    r.league.aiRosters[team]=['p025','p196'].map(id=>marketPlayer(r,byId(id)));
  }
  if(kind==='contract'){
    const p=byId('p160-rookie');setRookieRights(r,{...p,realRookie:true,age:20,price:6.5,contract:2},team);
  }
  recomputeCap(r);return {run:r,team};
}

function checks(baseline=false){
  for(const season of [14,15]){
    const {run:r,team}=rulesFixture('late',{season});
    const groups=ownedPicks(r,'me').map(p=>p.year);
    const ev=executeTrade(r,{teamId:team,outPickIds:[(season+2)+'-R1-me'],inIds:['p196-rookie']});
    console.log('A3 S'+season,'持签届别', [...new Set(groups)],'无后续赛季的签换即战力',ev.done);
    if(!baseline){assert.ok(groups.every(y=>y<=15));assert.equal(ev.done,false);assert.equal(r.trades.count,0);
      if(season===14)assert.ok(executeTrade(r,{teamId:team,outPickIds:['15-R1-me'],inIds:['p196-rookie']}).done,'第15季的合法签仍能成交');
      assert.ok(ensurePickAssets(r,200).every(p=>p.year<=15));}
  }
  if(!baseline){
    // 市场打开之前直接提交旧报价也没用；合法真签的原属和持有人保留。
    const {run:r,team}=rulesFixture('late');
    const genuine=r.league.picks.find(x=>x.id==='15-R2-me');genuine.owner=team;
    for(const [mine,their] of [[['16-R1-me'],[]],[[],['16-R1-'+team]]]){
      const before=JSON.stringify([r.roster,r.cap,r.trades.count || 0]);
      const forced=executeTrade(r,{teamId:team,outIds:mine.length?[]:[r.roster[0].id],inIds:mine.length?['p196-rookie']:[],outPickIds:mine,inPickIds:their});
      assert.equal(forced.done,false);assert.equal(JSON.stringify([r.roster,r.cap,r.trades.count || 0]),before);}
    assert.equal(ownedPicks(r,team).find(p=>p.id===genuine.id)?.owner,team);
    const fresh=({seasonNo=1,...mode}={})=>[...new Set(ensurePickAssets({seasonNo,...mode}).map(p=>p.year))];
    assert.deepEqual(fresh({seasonNo:13}),[14,15]);assert.deepEqual(fresh({seasonNo:14}),[15]);assert.deepEqual(fresh({seasonNo:15}),[]);
    assert.deepEqual(fresh({singleSeason:true}),[]);assert.deepEqual(fresh({period:{type:'daily',sprint:1}}),[]);
    assert.deepEqual(fresh({seasonNo:4,period:{type:'weekly',sprint:5}}),[5]);assert.deepEqual(fresh({seasonNo:5,period:{type:'weekly',sprint:5}}),[]);
    const {run:b}=rulesFixture('buyout',{seed:1}), ids=()=>tradeScreen.buyoutCandidates(b).map(p=>p.id).sort();
    assert.deepEqual(ids(),['p160']);b.seasonNo=8;assert.deepEqual(ids(),['p160']);
    b.seasonNo=9;assert.deepEqual(ids(),['p160','p160-veteran'],'独立时期正好在第9季合法；已退场的新秀仍不进池');
    b.league.until['p160-veteran']=9;b.seasonNo=10;assert.deepEqual(ids(),['p160']);
    delete b.league.debut['p160-veteran'];b.league.debut.p160=9;b.seasonNo=8;assert.deepEqual(ids(),[],'只记录本人时也不能提前');
    b.seasonNo=9;b.draftClasses={10:[{...byId('p160-rookie'),realRookie:true}]};assert.deepEqual(ids(),[],'真人跨时期签约权保留');
    b.draftClasses={};b.retiredIds=['p160'];assert.deepEqual(ids(),[]);
    console.log('B11 人物时期第8/9/10季、退场、旧档回退、未来选秀权和退休保护通过');
  }
  const {run:r}=rulesFixture('draft'),o=r.offseason,d=o.draft,which=Object.keys(r.draftFollowupContext.watched[2]);
  startNextSeason(r);
  const actual=d.log.filter(x=>x.pickNo>8),reports=draftFollowups(r);
  console.log('B12','剩余24个AI签实际执行',actual.length,'已关注的3人后续',reports.length);
  if(!baseline){assert.equal(d.complete,true);assert.equal(actual.length,24);assert.equal(d.log.length,31);assert.ok(!d.log.some(p=>p.owner==='me'));
    assert.equal(reports.length,which.length);for(const report of reports){const p=d.log.find(x=>x.playerId===report.playerId);
      if(p)assert.deepEqual([report.kind,report.ownerId,report.number],['prospect-drafted',p.owner,p.pickNo]);
      else {assert.equal(report.kind,'prospect-undrafted');assert.ok(o.fa.some(p=>p.undrafted&&p.id===report.playerId));}}
    const count=reports.length,originalLog=d.log.length;finishDraftWithRealRookies({...r,offseason:o});
    assert.equal(d.log.length,originalLog);assert.equal(new Set(draftFollowups(r).map(x=>x.id)).size,count);
    const broken={offseason:{draft:{slots:[{}],log:[]}}};finishDraftWithRealRookies(broken);
    assert.deepEqual(broken,{offseason:{draft:{slots:[{}],log:[]}}},'坏档没有合法的游标，不进入循环也不伪造选秀');}
  const {run:c,team}=rulesFixture('challenge'),k=byId('p025');
  const choice={teamId:team,outIds:c.roster.slice(0,3).map(p=>p.id),inIds:[k.id]};
  const signed=signPlayer({...structuredClone(c),roster:c.roster.slice(0,7)},k);
  const ev=executeTrade(c,choice);
  console.log('B13','95.6 贾巴尔交易',ev.done,'直接签约',signed.ok);
  if(!baseline){assert.equal(ev.done,false);assert.equal(signed.ok,false);assert.ok(ev.reasons.some(x=>/赛制|挑战/.test(x)));
    assert.ok(!c.roster.some(p=>p.id===k.id));assert.equal(c.trades.count,0);
    for(const o of buildOffers(c))assert.ok(o.getIds.every(id=>id!==k.id));
    assert.deepEqual(recommendTrades(c,{position:'C',minOverall:90}),[]);
    const eligible=evaluateTrade(c,{teamId:team,outIds:[c.roster[0].id],inIds:['p196']});
    assert.ok(eligible.ok,'同模式普通球员仍有合法报价');
    const r=rulesFixture('challenge').run;const cap=r.cap,oldIds=r.roster.map(p=>p.id);
    r.offseason={picksLeft:1,rookies:[k],fa:[k,{...k,id:'legal-cutoff',personId:'legal-cutoff',overall:85.9}]};
    const cutId=r.roster[0].id;
    for(const options of [{rookie:true,cutId},{market:true,cutId,overCap:true},{replace:true}]){
      assert.equal(signPlayer(r,k,options).ok,false);assert.equal(r.cap,cap);assert.deepEqual(r.roster.map(p=>p.id),oldIds);}
    assert.equal(r.offseason.picksLeft,1);assert.equal(r.offseason.fa.length,2);
    assert.deepEqual(freeAgentResults(r,{all:true}).players.map(p=>p.id),['legal-cutoff']);
    assert.ok(!tradeScreen.buyoutCandidates(r).some(p=>p.overall>85.9));
    const open={...r,roster:r.roster.slice(0,7)};
    assert.ok(signingQuote(open,{...k,overall:85.9}).ok);assert.equal(signingQuote(open,{...k,overall:86}).ok,false);
    const cached=applyChallenge(newRun({seed:22}),CHALLENGE_BY_ID['no-superstar']);
    cached.draft.hand=[{pid:k.id,price:10}];assert.equal(pickCard(cached,[k],0).ok,false);assert.equal(cached.roster.length,0);
    assert.ok(!tradeScreen.tradeCard(r,{fromId:team,giveIds:[cutId],getIds:[k.id]}).card,'旧联盟邀请不展示超限球星');
  }
  const {run:n,team:t}=rulesFixture('contract'),p=ensureLeagueRosters(n)[t].find(x=>x.realRookie);
  const proposal={teamId:t,outIds:[n.roster[0].id],inIds:[p.id]},quote=evaluateTrade(n,proposal),trade=executeTrade(n,proposal);
  assert.ok(trade.done);assert.deepEqual([p.salary,quote.incomingSalary,trade.incoming[0].price,trade.incoming[0].contract],[10,6.5,6.5,2]);
  console.log('B14','市价10，实际报价/成交合同均6.5；球员卡显示另由浏览器核验');
  if(!baseline){
    const {run:r,team}=rulesFixture('contract'),rights=r.league.rookieRights[personIdOf(p)];
    rights.player.price=7;const second={...byId('p196-rookie'),realRookie:true,price:7,contract:1};
    setRookieRights(r,second,team);ensureSocial(r).buffs.trade={season:1,discount:.08};
    const pkg={teamId:team,outIds:r.roster.slice(0,2).map(p=>p.id),inIds:[p.id,second.id]};
    const price=evaluateTrade(r,pkg),deal=executeTrade(r,pkg);
    assert.ok(deal.done);assert.deepEqual(deal.incoming.map(p=>[p.price,p.contract]),[[6.4,2],[6.4,1]]);
    assert.equal(price.incomingSalary,12.8,'折扣逐人取一位小数，报价不能比真实两份合同多 0.1M');
    assert.equal(r.cap,price.left);console.log('B14 流言补贴8%：两份7M原约逐人按92%取整后共12.8M；工资帽与实付一致');}
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href)checks(process.argv.includes('--baseline'));
