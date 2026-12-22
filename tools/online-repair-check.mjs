import { SAVE_KEY } from '../js/state.js';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { newRun, saveState, loadState, reserveSaveSlot, deleteSaveSlot, listSaveSlots, pendingSaveFailure } from '../js/state.js';
import { pendingDynasties, reupload, markUploaded, dynastyUploadKey, uploadRow } from '../js/ui/recover.js';
import { submitScore, submitChallenge } from '../js/ui/online.js';
import * as board from '../functions/api/leaderboard.js';
import * as teams from '../functions/api/teams.js';

if (!globalThis.crypto) globalThis.crypto = webcrypto;
const local = new Map();
globalThis.localStorage = { getItem: k => local.get(k), setItem: (k,v) => local.set(k,v), removeItem: k => local.delete(k) };
globalThis.location = new URL('http://localhost:5178');
const kv = new Map();
const env = { LB: { get: async (k, t) => t === 'json' ? JSON.parse(kv.get(k) ?? 'null') : kv.get(k), put: async (k,v) => kv.set(k,v) } };
const ok = (x = {}) => new Response(JSON.stringify({ok:true, ...x}));
const fail = () => new Response(JSON.stringify({ok:false,msg:'store failed'}), {status:500});
const players = ['PG','SG','SF','PF','C'].map(pos => ({cn:pos, pos}));
const run = newRun({seed:654});
run.legacy = { score:740, seasons:3, titles:1, jerseys:4, best:230 };
run.bestSeason = { seasonNo:2, paper:90, w:7, l:3, players };
reserveSaveSlot(run);
assert.ok(saveState(run));

let scorePosts = 0, teamPosts = 0;
let teamFails = true;
globalThis.fetch = async (url) => {
  if (url.endsWith('/api/leaderboard')) { scorePosts++; return ok({ id:'s', rank:1, top:[] }); }
  if (url.endsWith('/api/teams')) { teamPosts++; return teamFails ? fail() : ok({ id:'t', rank:1, top:[] }); }
  throw new Error('unexpected URL');
};

const p = pendingDynasties()[0];
assert.ok(p, '本地存在未传王朝');
const partial = await reupload(p);
assert.equal(partial.ok, false, '挑战上传失败不能报告整个王朝已上传');
assert.equal(partial.scoreSubmitted,true,'成绩成功单独保留');
assert.equal(partial.challengeSubmitted,false,'阵容失败单独保留');
markUploaded(p,partial,run);
localStorage.setItem('r2r.nick','换名后的经理');
let pending = pendingDynasties();
assert.equal(pending.length,1,'部分上传后仍保留补传入口');
assert.equal(pending[0].scoreSubmitted,true);
assert.equal(pending[0].name,p.name,'部分上传后的经理改名不会更改重试身份');
teamFails = false;
const done = await reupload(pending[0]);
assert.equal(done.ok,true);
assert.equal(scorePosts,1,'补传只重试失败的挑战阵容');
assert.equal(teamPosts,2);
markUploaded(pending[0],done,run);
assert.equal(pendingDynasties().length,0);
assert.equal(loadState().legacySubmitted,true);

// 回调发生时槽已删除并替换：不能把新王朝标为已上传，即便 seed 相同。
const old = { ...p, scoreSubmitted:false, challengeSubmitted:false };
assert.ok(deleteSaveSlot(run.slotId));
const replacement = newRun({seed:run.seed});
replacement.createdAt = run.createdAt + 1;
replacement.legacy = {...run.legacy}; replacement.bestSeason = run.bestSeason;
reserveSaveSlot(replacement);
assert.ok(saveState(replacement));
markUploaded(old,done);
assert.notEqual(loadState().legacySubmitted,true,'旧槽回调不得覆盖另一个王朝');

// 旧 aggregate=true 只证明曾提交成绩，无法证明挑战阵容实际成功。
const legacy = loadState(); legacy.legacySubmitted = true;
assert.ok(saveState(legacy));
assert.equal(pendingDynasties().length,1,'迁移旧存档的未确认挑战上传');
assert.equal(pendingDynasties()[0].scoreSubmitted,true);

const oldSlotPending = pendingDynasties()[0];
const active = newRun({seed:999});
reserveSaveSlot(active);
assert.ok(saveState(active));
markUploaded(oldSlotPending,done,active);
assert.equal(loadState().seed,999,'旧槽回执不改变现有活跃槽');
assert.equal(listSaveSlots().find(e=>e.id===oldSlotPending.slotId).run.legacyChallengeSubmitted,true);

// 旧记录没有 ts，允许凭完整快照精确标记，同名同分另一条不能被跟着标。
const archivedA = {title:'旧经理',seed:500,legacy:run.legacy,bestSeason:run.bestSeason,uploaded:false};
const archivedB = {...archivedA, seed:501};
localStorage.setItem('r2r.records',JSON.stringify([archivedA,archivedB]));
const archivePending = pendingDynasties().filter(r=>r.from==='record');
assert.equal(archivePending.length,2,'同名同分但另一个王朝不能从补传列表消失');
markUploaded(archivePending[0],done,active);
const archivedRows = JSON.parse(localStorage.getItem('r2r.records'));
assert.equal(archivedRows[0].uploaded,true);
assert.equal(archivedRows[1].uploaded,false);

// 活动档已有尚未保存的玩家操作，联网回执只在内存确认，不能在救援框背后偷偷落盘。
const blocked = loadState();
blocked.legacy={...run.legacy};
blocked.bestSeason=run.bestSeason;
assert.ok(saveState(blocked));
const revBefore=blocked.saveRevision;
blocked.season.idx=5;
const storeItem=localStorage.setItem;
localStorage.setItem=(k,v)=>{if(k===SAVE_KEY) throw Error('full'); storeItem(k,v);};
assert.equal(saveState(blocked),false);
assert.ok(pendingSaveFailure(blocked));
localStorage.setItem=storeItem;
markUploaded(uploadRow(blocked),done,blocked);
assert.ok(pendingSaveFailure(blocked),'联网回执不能在玩家救援时自动清除未存进度保护');
assert.equal(loadState().saveRevision,revBefore,'等待玩家重试前，磁盘进度不能悄悄修改');
assert.equal(loadState().season.idx,0);
assert.equal(blocked.legacySubmitted,true,'回执已确认，可以随用户重试一并保存');
assert.ok(saveState(blocked));
assert.equal(loadState().season.idx,5);
assert.equal(loadState().legacySubmitted,true);

// 真实 handler + 客户端签名，仅内存 KV。
globalThis.fetch = async (url,init) => {
  const request = new Request(url,init);
  const api = url.endsWith('/api/leaderboard') ? board : teams;
  return (request.method === 'POST' ? api.onRequestPost : api.onRequestGet)({request,env});
};
const score = { key:'one', name:'同名经理', score:740, seasons:3, titles:1, jerseys:4, best:230 };
const one = await submitScore(score);
assert.ok(one.ok);
assert.equal((await submitScore(score)).id,one.id);
const sameDevice = await submitScore({...score,key:'same-device-second'});
assert.ok(sameDevice.ok && !sameDevice.dup && sameDevice.id !== one.id);
assert.equal([...kv.entries()].find(([k]) => k.startsWith('rl|score|'))[1], '2', '原存档重复提交不消耗设备配额');
localStorage.setItem('r2r.device','differentdevice000123');
const two = await submitScore({...score,key:'two'});
assert.ok(two.ok && !two.dup && two.id !== one.id,'不同存档即使重名、同分、同季也不能合并');
const t1 = await submitChallenge({key:'t1',name:score.name,seasonNo:2,paper:90,w:7,l:3,players});
assert.ok(t1.ok);
const t2 = await submitChallenge({key:'t2',name:score.name,seasonNo:2,paper:95,w:7,l:3,players:players.map((p,i)=>i<3?p:{...p,cn:p.cn+'2'})});
assert.ok(t2.ok && !t2.dup && t2.id !== t1.id,'不同阵容恰好第一位相同不能合并');
assert.equal((await submitChallenge({key:'t1',name:score.name,seasonNo:2,paper:90,w:7,l:3,players})).id,t1.id);
const legacyTeam = {key:'',name:'旧阵容',seasonNo:9,paper:80,w:6,l:4,players};
assert.ok((await submitChallenge(legacyTeam)).ok);
assert.ok((await submitChallenge(legacyTeam)).dup,'无 key 的旧阵容完整相同仍幂等');
const legacyTeam2 = {...legacyTeam,players:players.map((p,i)=>i<3?p:{...p,cn:p.cn+'3'})};
const legacyOther = await submitChallenge(legacyTeam2);
assert.ok(legacyOther.ok && !legacyOther.dup);
const listed = await teams.onRequestGet({env});
assert.ok((await listed.json()).top.some(t=>t.id===legacyOther.id),'旧阵容读取去重不再误合并相同前三人');
const oldScore = {...score,key:'',name:'旧经理',score:731};
const oldScoreA = await submitScore(oldScore);
assert.ok(oldScoreA.ok);
assert.equal((await submitScore(oldScore)).id,oldScoreA.id);
localStorage.setItem('r2r.device','anotherdevice0000123');
const oldScoreB = await submitScore(oldScore);
assert.ok(oldScoreB.ok && !oldScoreB.dup);
const oldScoreList = (await (await board.onRequestGet({env})).json()).top;
assert.ok(oldScoreList.some(t=>t.id===oldScoreA.id) && oldScoreList.some(t=>t.id===oldScoreB.id),'不同设备的历史无 key 成绩不合并');
// 两局同种子但具备独立提交 ID 的王朝实际走客户端、签名和 mock handler。
const duelA = {...p, onlineKeyId:crypto.randomUUID(), name:'同种子',scoreSubmitted:false,challengeSubmitted:false,bestSeason:null};
const duelB = {...duelA, onlineKeyId:crypto.randomUUID()};
const sameSeedA = await reupload(duelA);
const sameSeedB = await reupload(duelB);
assert.ok(sameSeedA.ok && sameSeedB.ok && sameSeedA.id !== sameSeedB.id);
assert.equal((await reupload({...duelA,name:'更名'})).id,sameSeedA.id,'同一王朝改名或导入后仍使用固定 key');
assert.equal(dynastyUploadKey({seed:777},3,'旧经理'),'777|3|旧经理','旧王朝仍使用原 key');
assert.ok(dynastyUploadKey(duelA,15,'经理').length<=64,'UUID 格式的上传 key 不会被 64 字上限截断');
console.log('✓ 部分上传独立重试、旧槽回调保护、旧上传标记迁移、不同存档同分或同首发不误合并');

class NodeDouble {
  constructor(tag) { this.tag = tag; this.children = []; this.events = {}; this.classList = {add(){},remove(){}}; this.style = {}; }
  append(...children) { this.children.push(...children); }
  setAttribute() {}
  addEventListener(k,fn) { this.events[k]=fn; }
  read() { return [this.textContent,this.innerHTML,...this.children.map(x=>x.read())].filter(Boolean).join(' '); }
  nodes(tag) { return [this,...this.children.flatMap(x=>x.nodes(tag))].filter(x=>x.tag===tag); }
  set innerHTML(value) { this.html=value; this.children=[]; }
  get innerHTML() { return this.html; }
}
const modalRoot=new NodeDouble('div');
globalThis.Node=NodeDouble;
globalThis.document={ querySelector: sel=>sel==='#modalRoot'?modalRoot:null, body:new NodeDouble('body'), createElement: tag=>new NodeDouble(tag),createTextNode: text=>Object.assign(new NodeDouble('#text'),{textContent:text}), addEventListener(){},removeEventListener(){} };
const { showExhibitionResult } = await import('../js/ui/exhibition-result.js');
let fetchCount=0;
let receive;
globalThis.fetch=async()=>{ fetchCount++; return await new Promise(resolve=>{receive=resolve;}); };
const exhibition={game:{score:{us:100,them:90}},exhibition:{id:'foo',name:'假想对手'},run,profile:{overall:90},app:{go(){}}};
const dialog=showExhibitionResult(exhibition,true);
assert.doesNotMatch(dialog.box.read(),/战绩已记/,'上传尚未返回不能宣称记入战绩');
assert.match(dialog.box.read(),/上传中/);
while (!receive) await new Promise(resolve=>setTimeout(resolve,5));
receive(fail());
await dialog.upload;
assert.match(dialog.box.read(),/未提交|上传失败/);
const retry=dialog.box.nodes('button').find(x=>/重试/.test(x.read()));
assert.ok(retry && !retry.hidden,'失败给出重试入口');
receive=null;
const pendingRetry=retry.events.click();
while (!receive) await new Promise(resolve=>setTimeout(resolve,5));
receive(ok({id:'record'}));
await pendingRetry;
assert.match(dialog.box.read(),/战绩已记/);
assert.equal(fetchCount,2);
const loss=showExhibitionResult(exhibition,false);
assert.doesNotMatch(loss.box.read(),/战绩已记|上传中|上传失败/);
assert.equal(fetchCount,2,'失败的比赛不提交');
console.log('✓ 表演赛上传中、失败重试、服务端确认成功及负场不提交');
