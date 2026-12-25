// 只验证新建、旧档兼容与本机/线上隔离；不连接排行榜。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import * as S from '../js/state.js';
import { currentSpace, spaceURL } from '../js/save-space.js';
import { CHALLENGE_BY_ID, applyChallenge, isRankedRun, runLabel } from '../js/data/challenges.js';
import { checkAchievements, loadUnlocked } from '../js/data/achievements.js';
import { collectKits, kitArchive } from '../js/data/kit-collection.js';
import { bumpDex, loadDex } from '../js/ui/dex.js';
import { startDaily, dailyStatus } from '../js/ui/daily.js';
import { uploadRow, pendingDynasties, reupload } from '../js/ui/recover.js';
import { maybeSubmitPeriod } from '../js/screens/result.js';
const store = new Map();
const posts = [];
globalThis.localStorage = {
  get length() { return store.size; },
  key: i => [...store.keys()][i] ?? null,
  getItem: k => store.get(k) ?? null,
  setItem: (k,v) => store.set(k,String(v)),
  removeItem: k => store.delete(k),
};
const route = experimental => {globalThis.location = new URL('http://127.0.0.1/'+(experimental?'?experiment=15':''));};
test.beforeEach(()=>route(false));
globalThis.fetch = async (url,opt={}) => {
  if (opt.method === 'POST') posts.push(String(url));
  return new Response(JSON.stringify({ok:true,rank:2,top:[],records:[]}), {
    status:200, headers:{'Content-Type':'application/json'},
  });
};
const make = (seed=2) => {
  const run = S.newRun({seed});
  applyChallenge(run, CHALLENGE_BY_ID.standard);
  return run;
};
const experiment = (seed=3) => ({...make(seed), seasonFormat:'expanded15'});

test('无标记老档保持原样；历史实验档仍可识别独立赛制标记', () => {
  store.clear();
  const r = make();
  assert.ok(!Object.hasOwn(r,'seasonFormat'));
  S.buildSchedule(r);
  assert.equal(r.season.games.length,10);
  r.phase='offseason';
  assert.ok(S.saveState(r));
  assert.ok(!Object.hasOwn(S.loadState(),'seasonFormat'));

  route(true);
  const n = S.newRun({mode:'blind',seed:2,seasonFormat:'expanded15'});
  assert.equal(n.seasonFormat,'expanded15');
  assert.ok(!Object.hasOwn(S.newRun({seasonFormat:'other'}),'seasonFormat'));
  assert.ok(!Object.hasOwn(S.newRun({mode:'free',seasonFormat:'expanded15'}),'seasonFormat'));
  applyChallenge(n, CHALLENGE_BY_ID.standard);
  assert.ok(isRankedRun(n),'仍能选秀、交易和打15季的完整王朝');
  assert.match(runLabel(n),/15.*实验/);
  assert.ok(S.reserveSaveSlot(n) && S.saveState(n));
  assert.equal(S.loadState().seasonFormat,'expanded15');
});

test('混合/应急备份仅实验版能读；正式备份仍为v2，不凭10场/休赛期猜赛制', async () => {
  store.clear();
  const o=make(412);
  o.phase='offseason';
  S.buildSchedule(o);
  S.saveState(o);
  const standard=S.exportSaveData();
  assert.equal(standard.formatVersion,2);
  route(true);
  const x=experiment(845);
  x.champion=true;
  assert.ok(S.reserveSaveSlot(x)&&S.saveState(x));

  const backups=[S.exportSaveData(), S.exportUnsavedRun(x)];
  for (const data of backups) {
    assert.notEqual(data.formatVersion,standard.formatVersion);
    assert.equal(data.seasonFormat,'expanded15');
    const parsed=S.parseSaveExport(JSON.stringify(data));
    assert.equal(parsed.ok,true,parsed.error);
    if (process.env.RR15_OLD_STATE) {
      const old=await import(pathToFileURL(process.env.RR15_OLD_STATE));
      const unchanged=JSON.stringify([...store]);
      assert.equal(old.parseSaveExport(JSON.stringify(data)).ok,false);
      assert.equal(JSON.stringify([...store]),unchanged);
    }
    const wronglyLabelled={...data,formatVersion:2};
    delete wronglyLabelled.seasonFormat;
    assert.equal(S.parseSaveExport(JSON.stringify(wronglyLabelled)).ok,false);
  }

  const input=S.parseSaveExport(JSON.stringify(backups[0]));
  assert.equal(S.importSaveData(input.payload).ok,true);
  assert.equal(S.loadState().seasonFormat,'expanded15');
  assert(!kitArchive().has('crown'));
  assert.equal(S.listSaveSlots().find(e=>e.run.seed===412),undefined);
  route(false);
  assert.equal(S.listSaveSlots().find(e=>e.run.seed===412).run.seasonFormat,undefined);
  assert.equal(S.parseSaveExport(JSON.stringify(standard)).ok,true);
});

test('实验王朝不进正式补传队列，手动补传/每日/每周/正式档案容错均不会写排行榜', async () => {
  store.clear(); posts.length=0;
  const x=experiment(), o=make(80);
  x.legacy={score:999,seasons:5,titles:1};
  x.bestSeason={seasonNo:4,w:10,l:5,players:[]};
  route(true);assert.ok(S.saveState(x));assert.deepEqual(pendingDynasties(),[]);route(false);
  o.legacy={score:15,seasons:1};
  assert.ok(S.reserveSaveSlot(o)&&S.saveState(o));
  assert.deepEqual(pendingDynasties().map(r=>r.seed),[80]);
  assert.equal((await reupload(uploadRow(x))).ok,false);
  assert.equal(posts.length,0);

  for (const type of ['daily','weekly']) {
    const q={...x,seasonNo:type==='daily'?1:5,period:{type,key:'sim-day'}};
    assert.equal(await maybeSubmitPeriod(q,true),undefined);
    assert.equal(startDaily(q),false);
    assert.equal(dailyStatus('sim-day').used,0);
  }
  assert.equal(posts.length,0);
  assert.equal((await reupload(uploadRow(o))).ok,true);
  assert.equal(posts.length,1);
});

test('实验收藏和成就在自己的存档；不会刷新正式图鉴/全局成就/奖品/队史排行榜', () => {
  store.clear();
  const x=experiment(), o=make();
  x.stats.wins=1; x.champion=true; x.phase='result';
  assert.ok(checkAchievements(x).some(a=>a.id==='champion'));
  assert.deepEqual(checkAchievements(x),[]);
  assert.equal(loadUnlocked().includes('champion'),false);
  assert.ok(x.achievements.includes('champion'));
  bumpDex(x,['p042']); collectKits([x]);
  assert.equal(loadDex().p042,undefined);
  assert.equal(kitArchive().size,0);
  assert.ok(S.pushRecord({seasonFormat:'expanded15',champion:true,wins:15,losses:0}));
  assert.deepEqual(S.loadRecords(),[]);

  o.stats.wins=1; o.champion=true;
  checkAchievements(o); bumpDex(o,['p042']); collectKits([o]);
  assert.ok(loadUnlocked().includes('champion'));
  assert.equal(loadDex().p042,1);
  assert.ok(kitArchive().has('crown'));
});

test('统一15场标准模式；首页保留4种正式入口，历史实验只能从存档管理进入并恢复旧档', () => {
  const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
  const saves=readFileSync(new URL('../js/ui/save-slots.js',import.meta.url),'utf8');
  const main=readFileSync(new URL('../js/main.js',import.meta.url),'utf8');
  for(const mode of ['standard','challenge','casual','period']) {
    assert.match(html,new RegExp('data-act="mode-'+mode+'"'));
  }
  assert.match(html,/每季 15 场常规赛/);
  assert.doesNotMatch(html,/data-act="mode-expanded15"|15 场实验王朝/);
  assert.match(saves,/历史实验档案/);assert.match(saves,/location\.assign\(spaceURL\(true\)\)/);
  assert.match(saves,/不新建、不上正式榜/);
  assert.match(main,/历史实验档案 · 仅继续或管理已有实验存档，不上正式榜/);
  assert.doesNotMatch(main,/新开 15 场实验王朝/);
  assert.match(main,/if \(inOfflineSpace\(\) \|\| opts\.seasonFormat === 'expanded15'\) return false/);

  store.clear();route(false);const formal=make(110);formal.phase='team';assert.ok(S.saveState(formal));
  assert.equal(currentSpace(),'main');assert.equal(new URL(spaceURL(true)).search,'?experiment=15');
  route(true);assert.equal(currentSpace(),'experiment');assert.equal(new URL(spaceURL(false)).search,'');
  assert.equal(S.loadState(),null);
  // 旧存档 fixture 而非新开 UI：保持原实验档身份、备份格式和命名空间。
  const old=experiment(220);old.phase='team';assert.ok(S.saveState(old));
  const backup=S.exportSaveData();assert.equal(backup.seasonFormat,'expanded15');S.clearSave();
  const parsed=S.parseSaveExport(JSON.stringify(backup));assert.ok(parsed.ok);assert.ok(S.importSaveData(parsed.payload).ok);
  assert.equal(S.loadState().seed,220);assert.equal(S.loadState().seasonFormat,'expanded15');
  route(false);assert.equal(S.loadState().seed,110);assert.equal(S.listSaveSlots().length,1);
});
test('六槽已满不抢旧档、两种档都可另存；损坏救援的实验备份不降级', async () => {
  store.clear();
  for (let i=1;i<=6;i++) {
    route(true);const r=experiment(i);
    r.heavy='test'.repeat(50000);
    assert.ok(S.reserveSaveSlot(r));assert.ok(S.saveState(r));
  }
  const baseline=JSON.stringify([...store]);
  assert.ok(!S.reserveSaveSlot(experiment(7)));
  assert.equal(JSON.stringify([...store]),baseline);
  const full=S.exportSaveData(), header=JSON.parse(store.get(S.saveDirectoryKey()));
  const broken=S.saveDirectoryKey()+'.body.s1.'+header.slots.find(e=>e.id==='s1').body;
  store.set(broken,'damaged');
  const healthy=S.exportHealthySlots();
  assert.equal(healthy.seasonFormat,'expanded15');
  assert.deepEqual(healthy.slots.filter(s=>s.run).map(s=>s.id),['s2','s3','s4','s5','s6']);
  const preview=S.parseSaveExport(JSON.stringify(full));
  assert.equal(preview.ok,true);assert.equal(preview.rescue,true);assert.equal(preview.experimental,true);
  assert.deepEqual(preview.targets,[{from:'s1',to:'s1'}]);
  assert.equal(S.importSaveData(preview.payload).ok,true);
  assert.equal(S.listSaveSlots().find(e=>e.id==='s2').run.seasonFormat,'expanded15');
  if(process.env.RR15_OLD_STATE) {
    const old=await import(pathToFileURL(process.env.RR15_OLD_STATE));
    const before=JSON.stringify([...store]);assert.equal(old.parseSaveExport(JSON.stringify(healthy)).ok,false);
    assert.equal(JSON.stringify([...store]),before);
  }
});
test('旧档休赛期进入下一年仍 10 场；实验身份跨季/导入/继续不变', async () => {
  const {startNextSeason,initLeague}=await import('../js/dynasty.js');
  for(const seed of [8,29,75]){
    for (const next of [make, experiment]){
      store.clear();route(next===experiment);const r=next(seed);
      initLeague(r);S.buildSchedule(r);r.phase='offseason';
      assert.ok(S.saveState(r));const saved=S.loadState();
      const after=startNextSeason(saved);
      assert.equal(after.seasonNo,2);
      assert.equal(after.seasonFormat,r.seasonFormat);
      assert.ok(S.saveState(after));assert.equal(S.loadState().seasonFormat,r.seasonFormat);
      if(next===make) assert.equal(after.season.games.length,10);
      else assert.equal(after.season.games.length,15);
    }
  }
});
