// 独立实验验收：同一跑法可指向干净的 v0.32.2，对比分节、球员数据、赛程/排名与退役分。
// 只写内存存档；运行时的任何 fetch 都中止。用法：node tools/season15-dynasty-check.mjs expanded15 8 15 [repo]
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const [mode='expanded15',seedArg='2',seasonArg='3',dir=fileURLToPath(new URL('..',import.meta.url))]=process.argv.slice(2);
assert.ok(['expanded15','classic10'].includes(mode));
const count=Number(seedArg), years=Number(seasonArg), expanded=mode==='expanded15', len=expanded?15:10;
assert.ok(Number.isInteger(count)&&count>0&&Number.isInteger(years)&&years>0&&years<=15);
const get=p=>import(pathToFileURL(resolve(dir,p)).href);
globalThis.location=new URL(expanded?'http://127.0.0.1/?experiment=15':'http://127.0.0.1/');
globalThis.document={querySelector:()=>null};
let requests=0;globalThis.fetch=async()=>{requests++;throw Error('online request from offline playtest');};
const S=await get('js/state.js'), D=await get('js/dynasty.js'), B=await get('js/screens/bracket.js');
const {ALL_PLAYERS}=await get('js/data/player-editions.js'),{SYSTEMS}=await get('js/data/systems.js');
const {findTeam}=await get('js/data/teams.js'),{teamProfile}=await get('js/sim/ratings.js');
const {quickSim}=await get('js/screens/season.js'),{fillRoster}=await get('tools/fill-roster.mjs');
const {userDraftSlot}=await get('js/sim/draft-assets.js'),{selectGoal}=await get('js/sim/season-goals.js');
const overall=createHash('sha256'), eat=(...s)=>overall.update(JSON.stringify(s)).update('\n');
const report={mode,seeds:count,years,regular:0,playoffs:0,reloads:0,seasons:0,s2Regular:0,s2Injuries:0,s2RestingPlayerGames:0,regularPoints:0,wins:0,titles:0,legacyScore:0,draftPicks:0,switchedStandings:0,lines:[]};
function checkFormat(run){if(expanded)assert.equal(run.seasonFormat,'expanded15');else assert.ok(!Object.hasOwn(run,'seasonFormat'),'旧/标准档不增赛制标记');}
function persist(r){
  assert.ok(S.saveState(r),'save');const q=S.loadState();assert.ok(q);checkFormat(q);
  assert.deepEqual(q.season.games,r.season.games);assert.deepEqual(q.season.record,r.season.record);
  assert.deepEqual(q.season.halfReport,r.season.halfReport);assert.deepEqual(q.season.midseasonReport,r.season.midseasonReport);
  assert.deepEqual(q.roster.map(p=>p.id),r.roster.map(p=>p.id));report.reloads++;return q;
}
const seats=rows=>rows.map(r=>[r.id,r.seed,r.w,r.l]);
function sampleGame(g,r){eat(g.score,g.quarters,Object.entries(g.box).sort(([a],[b])=>a.localeCompare(b)),r.season.idx);}
for(let n=1;n<=count;n++){
  const m=new Map();globalThis.localStorage={getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k),key:i=>[...m.keys()][i]??null,get length(){return m.size;}};
  const seed=8191*n;
  let r=S.newRun({...expanded&&{seasonFormat:'expanded15'},seed});checkFormat(r);r.system=SYSTEMS[(n-1)%SYSTEMS.length].id;
  while(r.roster.length<8){S.dealHand(r,ALL_PLAYERS);const card=r.draft.hand.map((c,i)=>({...c,i})).filter(c=>r.cap-c.price>=(7-r.roster.length)*4).sort((a,b)=>b.price-a.price)[0];assert.ok(card&&S.pickCard(r,ALL_PLAYERS,card.i).ok);}
  S.autoLineup(r);D.seedContracts(r);S.buildSchedule(r);r.phase='season';assert.ok(S.reserveSaveSlot(r));r=persist(r);
  let seedPO=0;
  for(let year=1;year<=years;year++){
    checkFormat(r);assert.equal(r.seasonNo,year);assert.equal(r.season.games.length,len);assert.equal(new Set(r.season.games.map(g=>g.oppId)).size,len);
    if(expanded)assert.deepEqual(r.season.games.flatMap((g,i)=>g.tradeAfter?[i+1]:[]),[7]);
    assert.ok(selectGoal(r,['wins','attack','defense'][(year-1)%3]));eat(seed,year,r.season.games.map(g=>[g.oppId,g.home,g.b2b,!!g.tradeAfter]),r.roster.map(p=>[p.id,p.r,p.salary]));
    for(let k=0;k<len;k++){
      const fixture=r.season.games[k],opp=findTeam(fixture.oppId),before=S.simulateStandings(r);
      const resting=r.roster.filter(p=>p.injury>0&&!p.playHurt).map(p=>p.id);
      const g=quickSim(r,opp,fixture).g;assert.ok(g);assert.equal(r.season.idx,k+1);assert.deepEqual([g.score.us,g.score.them],[fixture.result.us,fixture.result.them]);
      if(r.roster.length-resting.length>=5)for(const id of resting)assert.ok(!(g.box[id]?.sec>0),'resting player on floor');
      report.regular++;report.regularPoints+=g.score.us;if(year>=2){report.s2Regular++;report.s2Injuries+=Number(!!fixture.injuryNote);report.s2RestingPlayerGames+=resting.length;}
      sampleGame(g,r);
      const rows=S.simulateStandings(r),me=rows.find(x=>x.me);assert.deepEqual([me.w,me.l],[r.season.record.w,r.season.record.l]);
      if(expanded){
        assert.equal(rows.length,16);assert.ok(rows.every(z=>z.w+z.l===k+1));
        assert.equal(rows.reduce((s,z)=>s+z.w,0),(k+1)*8);
        const a=before.find(z=>z.id===opp.id),b=rows.find(z=>z.id===opp.id);
        assert.deepEqual([b.w-a.w,b.l-a.l],g.score.us>g.score.them?[0,1]:[1,0]);report.switchedStandings++;
      }
      eat(seats(rows));if(k===(expanded?6:4))r=persist(r);
    }
    assert.equal(r.phase,r.season.seed<=8?'playoffs':'result');assert.equal(r.season.record.w+r.season.record.l,len);
    while(r.phase==='playoffs'){
      const info=B.currentSeries(r);assert.ok(info);const g=B.quickPlayoffGame(r,findTeam(info.oppId),info,teamProfile(r));assert.ok(B.settleQuickPlayoffGame(r,g,info));report.playoffs++;seedPO++;sampleGame(g,r);
      if(r.rewardPending){B.simOthers(r);if(B.advanceRound(r)){r.champion=r.bracket.champion==='me';r.phase='result';break;}B.applyReward(r,'off');}
    }
    r=persist(r);const off=D.runOffseason(r);report.seasons++;const finish=r.career.w+r.career.l;assert.equal(finish,year*len);
    assert.equal(D.runOffseason(r),off);assert.equal(r.career.w+r.career.l,finish);
    if(year===D.DYNASTY_MAX_SEASONS){assert.equal(off.draft,undefined);break;} // 收官只记事实，没有第16季的市场。
    for(const id of off.expiring.slice()){const p=r.roster.find(x=>x.id===id);if(p&&(p.overall<74||!D.resign(r,id).ok))D.release(r,id);}
    while(userDraftSlot(off)?.owner==='me'){if(!off.rookies.slice(0,8).some(p=>D.signPlayer(r,p,{rookie:true,replace:r.roster.length>=8}).ok))break;report.draftPicks++;}
    fillRoster(r);assert.equal(new Set(r.roster.map(p=>p.id)).size,r.roster.length);
    assert.ok(D.canStartSeason(r).ok);eat(r.career,r.roster.map(p=>[p.id,p.contract,p.salary,p.r]));
    if(year<years){D.startNextSeason(r);r=persist(r);}
  }
  const l=D.endDynasty(r);assert.equal(l.seasons,years);assert.equal(l.wins+l.losses,years*len);
  report.wins+=l.wins;report.titles+=l.titles;report.legacyScore+=l.score;
  const line={seed,regular:years*len,playoffs:seedPO,record:[l.wins,l.losses],titles:l.titles,jerseys:l.jerseys,score:l.score};report.lines.push(line);eat(line);
}
assert.equal(requests,0);report.digest=overall.digest('hex');console.log(JSON.stringify(report));
