import assert from 'node:assert/strict';
import { test } from 'node:test';
import { POOL } from '../js/data/players.js';
import { newRun, buildSchedule, autoLineup, saveState, loadState } from '../js/state.js';
import { startNextSeason, seedContracts } from '../js/dynasty.js';
import { ensureLeagueRosters, ownedPicks, evaluateTrade, executeTrade } from '../js/sim/trade-market.js';
import { spendTrade, ageMultiplier } from '../js/sim/market.js';
import { setRookieRights } from '../js/sim/real-rookie-draft.js';
import { tradeBalance, suggestTradeSweetener, applyTradeSweetener, setTradeWatch, tradeWatchlist } from '../js/sim/trade-desk-tools.js';
import { tradeJournal } from '../js/sim/trade-journal.js';

function fixture(){
  const r=newRun({seed:424242}); r.phase='season'; r.cap=140;
  r.roster=POOL.slice(0,8).map(p=>({...p,age:25,contract:3,price:5}));
  autoLineup(r);buildSchedule(r);r.season.idx=5;seedContracts(r);ensureLeagueRosters(r);ownedPicks(r,'me');return r;
}
const base={teamId:'ch2007', outIds:['p008'],inIds:['p128']};
test('signed net is not the AI ask; unsigned gap is never used as direction',()=>{
 const r=fixture(), q=evaluateTrade(r,{teamId:'ch1985',outIds:['p006'],inIds:['p047-rookie']});
 const b=tradeBalance(q); assert.deepEqual([b.outValue,b.inValue,b.ask,b.netDifference,b.askDifference,b.accepted],[7.29,7.06,7.41,0.23,-0.12,false]);
});
test('one pick added only to offer, same evaluator, no auto-trade/cut or original mutation',()=>{
 const r=fixture(), snap=structuredClone(r), s=suggestTradeSweetener(r,base);
 assert.deepEqual([s.side,s.kind,s.id,s.before.askDifference,s.after.askDifference],['out','pick','2-R2-me',-0.4,0.02]);
 const p=applyTradeSweetener(r,base,s);
 assert.deepEqual(p.outPickIds,['2-R2-me']);assert.deepEqual(base.outPickIds,undefined);
 assert.ok(evaluateTrade(structuredClone(r),p).ok);assert.deepEqual(r,snap);
});
test('opposite direction: overpay can request a pick, never exceeds ask tolerance',()=>{
 const r=fixture(), p={...base,outPickIds:['2-R1-me']};const s=suggestTradeSweetener(r,p);
 assert.ok(s && s.side==='in' && s.kind==='pick');assert.ok(s.after.askDifference>=0 && s.after.askDifference<s.before.askDifference);
 assert.ok(evaluateTrade(r,applyTradeSweetener(r,p,s)).ok);
});
test('moved, expired, wrong team or changed proposal cannot apply; cap/roster limits and blocked window are not papered over',()=>{
 const r=fixture(),s=suggestTradeSweetener(r,base);
 for(const [k,v] of [['teamId','ch1985'],['outIds',['p006']]])assert.equal(applyTradeSweetener(r,{...base,[k]:v},s),null);
 const pick=r.league.picks.find(p=>p.id===s.id);pick.owner='ch1985';assert.equal(applyTradeSweetener(r,base,s),null);
 pick.owner='me';pick.year=0;assert.equal(applyTradeSweetener(r,base,s),null);
 const r2=fixture();r2.cap=-1000;assert.equal(suggestTradeSweetener(r2,base),null);
 const r3=fixture();r3.trades.count=99;assert.equal(suggestTradeSweetener(r3,base),null);
 const r4=fixture();r4.roster=r4.roster.slice(0,4);assert.equal(suggestTradeSweetener(r4,{...base,outIds:['p001']}),null);
});
test('watch exact editions, movements and retired cards without inventing history',()=>{
 const r=fixture();
 for (const id of ['p141-veteran','p141-rookie']) assert.ok(setTradeWatch(r,id,true));
 const rows=()=>Object.fromEntries(tradeWatchlist(r).map(x=>[x.id,x]));
 assert.equal(rows()['p141-veteran'].teamId,'ch1985');assert.equal(rows()['p141-rookie'].teamId,'ch1993');
 const p=r.league.aiRosters.ch1985.find(p=>p.id==='p141-veteran');
 r.league.aiRosters.ch1985=r.league.aiRosters.ch1985.filter(x=>x.id!==p.id);r.roster.push(p);
 assert.deepEqual([rows()[p.id].status,rows()[p.id].moved],['own',true]);
 r.roster.pop();r.retiredIds=[p.id];assert.equal(rows()[p.id].status,'retired');
 setTradeWatch(r,p.id,false);assert.deepEqual(Object.keys(rows()),['p141-rookie']);
});
test('rookie rights do not alias a historic edition, even with stale market rows',()=>{
 const r=fixture(), orig=r.league.aiRosters.ch1993.find(p=>p.id==='p141-rookie'), id='draft-2-p141';
 setTradeWatch(r,orig.id,true);setRookieRights(r,{...orig,id,personId:'p141',realRookie:true},'ch1985');
 setTradeWatch(r,id,true);const get=id=>tradeWatchlist(r).find(x=>x.id===id);
 assert.equal(get(orig.id).status,'unavailable');assert.equal(get(id).teamId,'ch1985');
 r.league.rookieRights.p141.owner='retired';assert.equal(get(id).status,'retired');
});
test('journal is pre-trade, on success only, independent of buyouts; real next season and save/load preserve it',()=>{
 const r=fixture();assert.deepEqual(tradeJournal(r),[]);
 assert.equal(executeTrade(r,base).done,false);assert.deepEqual(tradeJournal(r),[]);
 const s=suggestTradeSweetener(r,base), p=applyTradeSweetener(r,base,s);setTradeWatch(r,'p128',true);
 const check=executeTrade(r,p);assert.ok(check.done);
 const [j]=tradeJournal(r);assert.deepEqual([j.teamId,j.seasonNo,j.gameIndex,j.balance.outValue,j.balance.netDifference],['ch2007',1,5,check.outValue,tradeBalance(check).netDifference]);
 assert.deepEqual(j.out.map(x=>x.id),['p008','2-R2-me']);assert.equal(j.out[1].owner,'me');assert.equal(j.in[0].id,'p128');
 const frozen=structuredClone(j);r.roster.find(p=>p.id==='p128').overall=1;
 spendTrade(r,[],{buyoutId:'other'});assert.deepEqual(tradeJournal(r),[frozen]);
 startNextSeason(r);assert.equal(r.trades.history.length,0);assert.deepEqual(tradeJournal(r),[frozen]);
 const data=new Map();globalThis.localStorage={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,String(v)),removeItem:k=>data.delete(k),key:i=>[...data.keys()][i],get length(){return data.size;}};
 assert.ok(saveState(r));const l=loadState();assert.deepEqual(tradeJournal(l),[frozen]);assert.ok(tradeWatchlist(l).some(x=>x.id==='p128'&&x.status==='own'));
});

test('bench may beat a pick, but never select a starter, locked player, or automatic cut',()=>{
 const r=fixture(), id=r.lineup.bench.find(id=>id!=='p008'), p=r.roster.find(p=>p.id===id);
 const target=.405;p.overall=70+Math.log(target/ageMultiplier(p.age))/Math.log(1.105);
 const s=suggestTradeSweetener(r,base);assert.equal(s.kind,'player');assert.equal(s.id,id);
 const next=applyTradeSweetener(r,base,s);assert.equal(next.cutIds,undefined);assert.ok(evaluateTrade(r,next).ok);
 p.locked=true;assert.equal(applyTradeSweetener(r,base,s),null);
 r.phase='season';r.season.idx=0;assert.equal(suggestTradeSweetener(r,base),null);
});
