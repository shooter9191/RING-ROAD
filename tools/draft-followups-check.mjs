import assert from 'node:assert/strict';
import { newRun } from '../js/state.js';
import { draftIntel } from '../js/sim/draft-intel.js';
import { rememberDraftIntel, recordDraftPickTrade, settleDraftFollowups, draftFollowups } from '../js/sim/draft-followups.js';
import { advanceLotteryNight, ensurePickAssets } from '../js/sim/draft-assets.js';
import { seasonTeams } from '../js/data/teams.js';

const fixture = () => newRun({seed: 86});
const rookie = (id, cn, pos) => ({id, cn, pos, age: 20, overall: 80, salary: 3, r: {off: 80}});
const one = rookie('p-a', '新人甲', 'PG');
const two = rookie('p-b', '新人乙', 'C');
const never = rookie('p-z', '没出过镜', 'PG');
const run = fixture();
const [away, shop, third, fourth, fifth, sixth, seventh, eighth, ninth, tenth] = seasonTeams(run).map(t => t.id);
run.draftClasses = {2:[one,two]};
const prior = structuredClone(draftIntel(run));
assert.ok(rememberDraftIntel(run, 2));
assert.equal(rememberDraftIntel(run, 2),false);
assert.deepEqual(draftIntel(run),prior);
assert.deepEqual(draftFollowups(run), []);
assert.ok(!JSON.stringify(run.draftFollowupContext).includes('overall'));
recordDraftPickTrade(run, shop, {inPicks:[
  {id:`2-R1-${away}`,year:2,round:1,orig:away,owner:shop},
  {id:`2-R1-${seventh}`,year:2,round:1,orig:seventh,owner:shop},
],outPicks:[{id:'2-R1-me',year:2,round:1,orig:'me',owner:'me'}]});
const lotteryNight = {
  revealed:0, odds:[], firsts:[away,third,'me',fourth,fifth,sixth,eighth,ninth,tenth,seventh].map((orig,i)=>({
    number:i+1,orig,owner:orig==='me'?shop:[away,seventh].includes(orig)?'me':orig,
  })),
};
const off = run.offseason = {draft:{year:2,log:[],complete:false,lotteryNight},fa:[]};
const beforeSocial = structuredClone(run.social);
assert.equal(settleDraftFollowups(run),false,'opening offseason must not reveal any slot');
assert.ok(advanceLotteryNight(off));
assert.equal(settleDraftFollowups(run),false,'partial ceremony waits for all four results');
assert.ok(advanceLotteryNight(off,{skip:true}));
assert.ok(settleDraftFollowups(run));
assert.deepEqual(draftFollowups(run).map(r=>[r.kind,r.number,r.direction]),[['pick-number',1,'acquired'],['pick-number',3,'sent']]);
assert.equal(draftFollowups(run)[0].sourceTeamId,shop,'source is actual trading counterpart, not original team');
off.draft.log = [
  {pickNo:1,round:1,orig:away,owner:'me',playerId:one.id,cn:one.cn},
  {pickNo:10,round:1,orig:seventh,owner:'me',playerId:never.id,cn:never.cn},
];
off.fa=[{...two,undrafted:true}];
assert.equal(settleDraftFollowups(run),false,'do not publish draft outcomes before completion');
off.draft.complete=true;
assert.ok(settleDraftFollowups(run));
const reports = draftFollowups(run);
assert.equal(reports.filter(r=>r.name===one.cn).length,1,'same pick/player should generate one outcome');
assert.ok(reports.find(r=>r.kind==='pick-drafted'&&r.name===one.cn&&r.number===1));
assert.ok(reports.some(r=>r.kind==='prospect-undrafted'&&r.name===two.cn));
assert.ok(!reports.some(r=>r.name===never.cn),'plain late trade pick and unmentioned prospect produce nothing');
assert.equal(settleDraftFollowups(JSON.parse(JSON.stringify(run))),false,'duplicate after refresh');
assert.deepEqual(run.social,beforeSocial,'no fan/quota/feed mutation');

// Plain old save and incomplete skip may have results but lack source/observance.
const old=fixture();old.offseason=structuredClone(run.offseason);
assert.equal(settleDraftFollowups(old,old.offseason,{leaving:true}),false);
assert.equal(old.draftFollowupContext,undefined);
assert.deepEqual(draftFollowups(old),[]);

const skip=fixture();skip.draftClasses={2:[one]};rememberDraftIntel(skip,2);
skip.offseason={draft:{year:2,complete:false,log:[{pickNo:4,round:1,orig:third,owner:third,playerId:one.id,cn:one.cn}]}};
assert.equal(settleDraftFollowups(skip),false);
assert.ok(settleDraftFollowups(skip,skip.offseason,{leaving:true}));
assert.deepEqual(draftFollowups(skip).map(r=>[r.kind,r.number,r.ownerId]),[['prospect-drafted',4,third]]);
assert.equal(skip.draftFollowupContext,undefined,'consumed pre-season context pruned');

const noLottery = fixture();
recordDraftPickTrade(noLottery, shop, {inPicks:[{id:`2-R1-${away}`,year:2,round:1,orig:away,owner:shop}]});
const order = ['me', third, fourth, fifth, sixth, seventh, eighth, ninth, away];
noLottery.offseason = {draft: {year:2, complete:true, slots:order.map(orig=>({round:1,orig,owner:orig===away?'me':orig}))}};
assert.ok(settleDraftFollowups(noLottery));
assert.deepEqual(draftFollowups(noLottery).map(r=>[r.kind,r.number]), [['pick-number',9]], 'non-lottery known order can produce a meaningful report');

console.log('✓ 选秀跟进：公开样本、首轮签交易来源、抽签／跳过、落选证据、防重复、旧档兼容、社媒配额不变');

// Actual matchday trade API -> offseason game board -> next-season workflow.
const { POOL } = await import('../js/data/players.js');
const { initLeague, runOffseason, startNextSeason } = await import('../js/dynasty.js');
const { executeTrade } = await import('../js/sim/trade-market.js');
const { simulateStandings } = await import('../js/state.js');
const game = newRun({seed:4012});
game.seasonNo=4;
game.phase='season';
game.roster=POOL.slice(0,8).map(p=>({...p,price:10,r:{...p.r}}));
initLeague(game);
const ordered=[...simulateStandings(game).filter(r=>r.id!=='me'),{id:'me',me:true}];
game.season.standings=ordered.map((r,i)=>({...r,seed:i+1}));
const target = 'ch1978';
const asset = ensurePickAssets(game).find(p=>p.year===5&&p.orig===target&&p.round===1);
const gives = ensurePickAssets(game).filter(p=>p.orig==='me'&&p.round===1).map(p=>p.id);
const deal={teamId:target,inPickIds:[asset.id],outPickIds:gives};
assert.ok(executeTrade(game,deal).done);
assert.equal(game.draftFollowupContext.picks[asset.id].sourceTeamId,target);
const post = runOffseason(game);
assert.ok(post.draft.lotteryNight);
assert.equal(draftFollowups(game).length,0,'actual initialization must not leak draft order');
const lockedOrder = structuredClone(post.draft.order);
startNextSeason(game); // no clicking through the lottery; should report already determined picks now.
assert.equal(game.seasonNo,5);
assert.ok(draftFollowups(game).some(r=>r.assetId===asset.id&&r.kind==='pick-number'&&r.number===lockedOrder.indexOf(target)+1));
assert.ok(!game.draftFollowupContext?.picks[asset.id]);
assert.ok(game.draftFollowupContext?.picks[gives.find(id=>id.startsWith('6-'))], 'next year’s sent pick context survives');
console.log('✓ 已成交首轮资产 → 实际休赛期乐透 → 跳过直开新季，仍记原始结算且转存下一届交易');
