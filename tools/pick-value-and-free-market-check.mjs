import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { newRun, autoLineup, buildSchedule } from '../js/state.js';
import { POOL } from '../js/data/players.js';
import { seasonTeams } from '../js/data/teams.js';
import { seedContracts, runOffseason, recomputeCap, signPlayer } from '../js/dynasty.js';
import { ensureLeagueRosters, evaluateTrade, executeTrade } from '../js/sim/trade-market.js';
import { recommendTrades } from '../js/sim/trade-assistant.js';
import { playerTradeValue, pickTradeValue } from '../js/sim/market.js';
import { publicPickMarket } from '../js/sim/public-pick-market.js';
import { freeAgentResults } from '../js/ui/offseason-market.js';

// 两个同种子存档供 Node 和真实浏览器复用；浏览器从首页「继续上一局」进入。
export function marketFixture(kind = 'trade', revealed = 4) {
  const run = newRun({ seed: 424242 });
  run.phase = 'season'; run.system = 'system'; run.systemLocked = true;
  run.roster = structuredClone(POOL.slice(-8)).map(p => ({ ...p, price: 10 }));
  autoLineup(run); buildSchedule(run); seedContracts(run); ensureLeagueRosters(run);
  const teams = ['me', ...seasonTeams(run).map(t => t.id)];
  const hi = teams[1], lo = teams[13];
  const standings = teams.map(id => ({ id, w: id === hi ? 0 : id === lo ? 8 : 4, l: id === hi ? 8 : id === lo ? 0 : 4 }))
    .sort((a,b)=>b.w-a.w).map((row,i)=>({...row,seed:i+1}));
  run.season.idx = 8; run.season.record = { w: 4, l: 4 }; run.season.standings = standings;
  const off = runOffseason(run);
  off.expiring = []; off.step = kind;
  run.roster.forEach((p,i) => { p.contract = 2; p.price = kind === 'fill' ? [5, 15, 18, 20, 20, 20, 20, 20][i] : 10; });
  recomputeCap(run);
  if (kind === 'fill') {
    run.roster[1].locked = true;
    const sample = off.fa.find(p => p.fa && !p.realRookie && !p.freshEntrant) || off.fa[0];
    off.fa = Array.from({length:8}, (_, i) => ({
      ...structuredClone(sample), id: `ops-fa-${i}`, en: `Market Fixture ${i}`,
      cn: i === 6 ? '双能卫七号' : i === 7 ? '双能卫八号' : `内线${i+1}号`,
      personId: `ops-fa-${i}`, pos: i >= 6 ? 'SG' : 'PF', altPos: i >= 6 ? 'PG' : 'C',
      salary: i === 6 ? 7 : i === 7 ? 7.5 : 9 + i, marketStar: false, realRookie: false,
    }));
  } else {
    // 重建公开可控的抽签夹具。首签仍在玩家手里，交易两枚未消耗的签不会倒带或触发 AI 选人。
    run.league.picks = teams.flatMap(orig => [2,3].flatMap(year => [1,2].map(round => ({
      orig, owner: year === 2 && round === 1 && orig === hi ? 'me' : orig, year, round, id: `${year}-R${round}-${orig}`,
    }))));
    const slots = [1, 2].flatMap(round => teams.map(orig => {
      const p = run.league.picks.find(p => p.year === 2 && p.round === round && p.orig === orig);
      return { assetId:p.id, orig, owner:p.owner, round };
    }));
    const firsts = slots.slice(0,16).map((p,i)=>({ orig:p.orig, owner:p.owner, number:i+1 }));
    off.draft = { year:2, order:teams, slots, next:0, log:[], picks:[], complete:false,
      lotteryNight:{ firsts, odds: [], revealed, viewed:revealed === 4, skipped:false } };
    off.rookies = structuredClone(run.draftClasses[2]);
  }
  return { run, hi, lo };
}

function checks() {
  const { run:r, hi, lo } = marketFixture('trade',0);
  const p=(team,round=1,year=2)=>r.league.picks.find(p=>p.year===year&&p.orig===team&&p.round===round);
  const quote=(pick,m=publicPickMarket(r))=>pickTradeValue(pick,m);
  const before=structuredClone(r);
  const high=p(hi),low=p(lo);
  const zero=structuredClone(r);zero.offseason=null;zero.season.idx=0;zero.season.standings=[];
  for(const a of r.league.picks)assert.equal(quote(a,publicPickMarket(zero)),a.round===1?1.25:0.42);
  assert.equal(quote(high),1.65);assert.equal(quote(low),0.85);
  assert.equal(quote(p(hi,1,3)),1.49);assert.equal(quote(p(lo,1,3)),0.81);
  for(let games=1;games<=10;games++) for(let w=0;w<=games;w++) {
    const market=publicPickMarket(r,new Map([[hi,{ w,l:games-w }]]));
    assert.ok(quote(p(hi,1,3),market)<quote(high,market),'有战绩且顺位未定时，相同原队远届应有折扣');
  }
  assert.equal(quote({...high,owner:lo}),quote(high),'只按原属队，不按买家');
  assert.deepEqual(r,before);
  const alternative=structuredClone(r);
  [alternative.offseason.draft.lotteryNight.firsts[1].orig,alternative.offseason.draft.lotteryNight.firsts[13].orig]=[lo,hi];
  const deal={teamId:lo,outPickIds:[high.id],inPickIds:[low.id]};
  const hiddenOffer=evaluateTrade(r,deal),altOffer=evaluateTrade(alternative,deal);
  assert.equal(quote(high,publicPickMarket(alternative)),quote(high));
  assert.deepEqual([hiddenOffer.outValue,hiddenOffer.inValue,hiddenOffer.accepted],[altOffer.outValue,altOffer.inValue,altOffer.accepted]);
  // 未翻牌的数组下标不准访问；第一张翻的是第 4 顺位，不是第 1 顺位。
  const night=r.offseason.draft.lotteryNight;
  const firsts=night.firsts;
  night.firsts=new Proxy(firsts,{get(target,key){if(key!=='3')throw Error('读了未公开号码 '+String(key));return target[key];}});
  assert.equal(quote(high),1.65);
  night.revealed=1;assert.equal(quote(high),1.65);
  assert.equal(quote(p(firsts[3].orig)),1.61);
  night.firsts=firsts;night.revealed=4;
  assert.equal(quote(high),1.77);assert.equal(quote(low),0.81);assert.equal(quote(p(hi,2)),0.42);
  const plans=recommendTrades(r,{position:'PF',minOverall:80,outPickIds:[high.id],limit:2});
  assert.ok(plans.length && plans.every(x=>x.outPickIds.includes(high.id)),'真实助手保留高签锚点');
  for(const plan of plans) {
    const ev=evaluateTrade(r,plan);
    assert.deepEqual([plan.outValue,plan.inValue],[ev.outValue,ev.inValue]);
    for(const side of ['out','in']) {
      const v=ev[side+'Players'].reduce((s,p)=>s+playerTradeValue(p),0)+ev[side+'Picks'].reduce((s,p)=>s+quote(p),0);
      assert.equal(plan[side+'Value'],Math.round(v*100)/100);
    }
    const copy=structuredClone(r), end=executeTrade(copy,plan);
    assert.ok(end.done);assert.deepEqual([end.outValue,end.inValue],[plan.outValue,plan.inValue]);
  }
  const ev=evaluateTrade(r,deal);
  const done=executeTrade(r,deal);
  assert.ok(done.done);assert.equal(done.outValue,ev.outValue);assert.equal(done.inValue,ev.inValue);
  assert.equal(p(hi).owner,lo);assert.equal(p(lo).owner,'me');assert.equal(r.trades.count,1);
  assert.deepEqual([quote(p(hi)),quote(p(lo))],[1.77,0.81]);assert.equal(executeTrade(r,deal).done,false);
  console.log('✓ 无战绩 1.25；0–8/8–0 近届 1.65/0.85、远届 1.49/0.81；公开 #2/#14 1.77/0.81；各胜负远届折价、卡/助手/成交同价，不读未翻牌签位');

  const {run:f}=marketFixture('fill');
  const [out,locked]=f.roster;
  const original=structuredClone(f);
  const top=freeAgentResults(f);
  assert.equal(top.total,8);assert.equal(top.players.length,6);
  assert.ok(!top.players.some(p=>p.cn==='双能卫七号'));
  assert.equal(freeAgentResults(f,{all:true}).players.length,8);
  assert.deepEqual(freeAgentResults(f,{position:'PG'}).players.map(p=>p.salary),[7,7.5]);
  assert.equal(freeAgentResults(f,{affordable:true}).needsCut,true);
  assert.equal(freeAgentResults(f,{affordable:true,cutId:locked.id}).needsCut,true);
  const selected=freeAgentResults(f,{position:'PG',affordable:true,cutId:out.id});
  assert.deepEqual(selected.players.map(p=>p.salary),[7]);assert.equal(f.cap,2);
  assert.deepEqual(f,original,'筛选不动存档/名单/签位/工资');
  f.offseason.overCap=true;
  assert.deepEqual(freeAgentResults(f,{position:'PG',affordable:true,cutId:out.id}).players.map(p=>p.salary),[7],'筛选永远按不超帽检查');
  assert.ok(!signPlayer(f,f.offseason.fa.at(-1),{market:true,cutId:out.id}).ok);
  assert.ok(signPlayer(f,selected.players[0],{market:true,cutId:out.id}).ok);assert.equal(f.cap,0);
  assert.equal(freeAgentResults(f,{affordable:true,cutId:out.id}).needsCut,true,'离队者已不存在时，不能沿用原合同释放额');
  const short=structuredClone(original);short.roster.shift();recomputeCap(short);
  assert.deepEqual(freeAgentResults(short,{position:'PG',affordable:true,cutId:locked.id}).players.map(p=>p.salary),[7]);
  console.log('✓ 自由市场全池含副位置/第七人；实际 $2M + 拟换出 $5M：$7 可签、$7.5 不可签；锁定/撤销/过期与空位路径');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) checks();
